import { createRegistry, effectiveEvents, type LifeEvent } from '@life-rpg/core';
import { commitMany, createEventStore, createTableGroup, type KeyValueStore } from '@life-rpg/data';
import {
  applyManual, bodySettingsTable, corpo, normalizeWeight, settingsId, stepsTable, weightsTable, type WeightRecord,
} from '@life-rpg/module-corpo';
import { FAKE_OWNER, fakeHealthConnect } from '@life-rpg/module-corpo/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  clearImportState, describeBodyEvent, ImportError, importReading, loadImportState, openImport, readOptions, saveConsent,
  type ImportTarget,
} from './bodyImport';
import type { BodyKind, BodyReading } from './healthConnect';

// Tudo aqui é fictício.
const DAY1 = '2026-03-10T15:00:00.000Z';
const DAY2 = '2026-03-11T15:00:00.000Z';
const DAY3 = '2026-03-12T15:00:00.000Z';
const tables = { weights: weightsTable, steps: stepsTable, bodySettings: bodySettingsTable };
const registry = createRegistry([corpo]);

function reading(
  readAt: string, data: Parameters<typeof fakeHealthConnect>[0], over: Partial<BodyReading> = {},
): BodyReading {
  const { weights, steps } = fakeHealthConnect(data, readAt);
  return { weights, steps, deletedWeights: [], weightToken: `cursor-${readAt}`, readAt, ...over };
}
const weight = (id: string, grams = 1000, time = '2026-03-10T10:00:00Z') => ({ id, time, grams });

/** Um aparelho com as lojas de verdade; o servidor pode ser dividido entre dois. */
function server() {
  const rows = new Map<string, Map<string, { id: string }>>();
  const of = (table: string) => rows.get(table) ?? rows.set(table, new Map()).get(table)!;
  const events = new Map<string, LifeEvent>();
  return { of, events, online: true, eventsDownload: true };
}

function device(remote = server()) {
  const data = new Map<string, string>();
  /** Chave cuja gravação local falha, como em um aparelho sem espaço. */
  const broken = { key: '' };
  const kv: KeyValueStore = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      if (broken.key && k.endsWith(broken.key)) throw new Error('sem espaço');
      data.set(k, v);
    },
  };
  const net = <R>(run: () => R) => async () => {
    if (!remote.online) throw new Error('sem rede');
    return run();
  };
  const store = createEventStore({
    kv, registry, namespace: FAKE_OWNER,
    remote: {
      list: net(() => {
        if (!remote.eventsDownload) throw new Error('download falhou');
        return [...remote.events.values()];
      }),
      push: (list) => net(() => list.forEach((e) => remote.events.has(e.id) || remote.events.set(e.id, e)))(),
      listLedger: async () => [], upsertLedger: async () => {}, removeLedger: async () => {},
    },
  });
  const group = createTableGroup(tables, {
    kv, namespace: FAKE_OWNER,
    remote: ({ table }) => ({
      list: net(() => [...remote.of(table).values()]),
      push: (items) => net(() => items.forEach((i) => remote.of(table).set(i.id, i)))(),
      removeAll: net(() => remote.of(table).clear()),
    }),
  });
  const target: ImportTarget = {
    ownerId: FAKE_OWNER,
    async commitMany(table, plan) {
      // O tipo do item é o mesmo; o TypeScript não o reconhece com a tabela ainda genérica.
      await (await commitMany(store, group, table, plan as never)).sending;
    },
    syncNow: async () => [await store.sync(), ...(await group.sync())].every((r) => r.online),
  };
  return {
    remote, kv, broken, store, group, target,
    accept: (at = DAY1) => saveConsent(at, target, kv),
    read: (r: BodyReading, missing: BodyKind[] = []) => importReading(r, missing, target, kv),
    state: () => loadImportState(kv, FAKE_OWNER),
    types: () => effectiveEvents(store.events()).map((e) => e.type),
  };
}

describe('importar várias vezes', () => {
  it('não duplica registros nem eventos, no aparelho e no servidor', async () => {
    const d = device();
    await d.accept();
    const data = { weights: [weight('a'), weight('b')], steps: [{ day: '2026-03-10', total: 9000 }] };
    await d.read(reading(DAY1, data));
    const before = JSON.stringify([d.group.items(), d.store.events()]);
    for (let i = 0; i < 3; i++) await d.read(reading(DAY1, data));

    expect(JSON.stringify([d.group.items(), d.store.events()])).toBe(before);
    expect(d.group.items()).toMatchObject({ weights: [{ externalId: 'a' }, { externalId: 'b' }], steps: [{ count: 9000 }] });
    expect(d.types().sort()).toEqual(['steps.daily', 'steps.daily', 'weight.logged', 'weight.logged']);
    expect([d.remote.of('corpo_weights').size, d.remote.of('corpo_steps').size, d.remote.events.size]).toEqual([2, 1, 4]);
  });

  it('total de um dia passado é revisado, não somado, e o marco perdido é anulado', async () => {
    const d = device();
    await d.accept();
    const total = (n: number) => ({ steps: [{ day: '2026-03-10', total: n }] });
    await d.read(reading(DAY1, total(5000)));
    await d.read(reading(DAY2, total(9000)));
    expect(d.group.items().steps).toMatchObject([{ count: 9000, revisions: [] }]);
    await d.read(reading(DAY3, total(6000)));
    expect(d.group.items().steps).toMatchObject([{ count: 6000, revisions: [{ count: 9000 }] }]);
    expect(effectiveEvents(d.store.events()).map((e) => e.payload['milestone'])).toEqual([4000]);
  });

  it('histórico anterior ao aceite entra na tabela, sem evento', async () => {
    const d = device();
    await d.accept();
    await d.read(reading(DAY1, { weights: [weight('velha', 1000, '2026-02-20T10:00:00Z')] }));
    expect(d.group.items().weights).toHaveLength(1);
    expect(d.types()).toEqual([]);
  });
});

describe('falha no meio', () => {
  // Cada chave é uma gravação local: pesos, eventos, passos e o próprio cursor.
  it.each(['corpo_weights.outbox', `${FAKE_OWNER}.outbox`, 'corpo_steps.outbox', 'health-connect'])(
    'ao gravar %s: o cursor não avança e a releitura completa tudo',
    async (key) => {
      const data = { weights: [weight('a')], steps: [{ day: '2026-03-10', total: 9000 }] };
      const whole = device();
      await whole.accept();
      await whole.read(reading(DAY1, data));

      const d = device();
      await d.accept();
      await d.target.syncNow();
      const before = d.state();
      d.broken.key = key;
      await expect(d.read(reading(DAY1, data))).rejects.toThrow();
      d.broken.key = '';
      expect(d.state()).toEqual(before);
      expect(readOptions(d.state(), new Date(DAY1))).toEqual({ weightToken: null, stepsDays: 30 });

      await d.read(reading(DAY1, data));
      expect(d.group.items().weights).toEqual(whole.group.items().weights);
      expect(d.group.items().steps).toEqual(whole.group.items().steps);
      expect(d.store.events()).toEqual(whole.store.events());
      expect(d.state().weightToken).toBe(`cursor-${DAY1}`);
    },
  );

  it('sem rede grava no aparelho, avança o cursor e envia depois', async () => {
    const d = device();
    await d.accept();
    d.remote.online = false;
    await d.read(reading(DAY1, { weights: [weight('a')] }));
    expect(d.state()).toMatchObject({ weightToken: `cursor-${DAY1}`, readAt: DAY1 });
    expect(d.remote.of('corpo_weights').size).toBe(0);
    d.remote.online = true;
    await d.target.syncNow();
    expect([d.remote.of('corpo_weights').size, d.remote.events.size]).toEqual([1, 1]);
  });

  it('servidor que não responde não prende a importação', async () => {
    const d = device();
    await d.accept();
    vi.useFakeTimers();
    try {
      const saving = importReading(
        reading(DAY1, { weights: [weight('a')] }), [], { ...d.target, syncNow: () => new Promise(() => {}) }, d.kv,
      );
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await saving).toBe(0);
    } finally {
      vi.useRealTimers();
    }
    expect(d.group.items().weights).toHaveLength(1);
  });

  it('registro inválido é contado, sem impedir os outros', async () => {
    const d = device();
    await d.accept();
    expect(await d.read(reading(DAY1, { weights: [weight('ruim', -5), weight('boa')] }))).toBe(1);
    expect(d.group.items().weights).toMatchObject([{ externalId: 'boa' }]);
  });
});

describe('exclusão na origem', () => {
  it('apaga a medida, anula o evento e não volta', async () => {
    const d = device();
    await d.accept();
    await d.read(reading(DAY1, { weights: [weight('a')] }));
    const notice = reading(DAY2, {}, { deletedWeights: ['a', 'nunca-vista'] });
    await d.read(notice);
    await d.read(notice);
    await d.read(reading(DAY3, { weights: [weight('a')] }));
    expect(d.group.items().weights).toMatchObject([{ externalId: 'a', kg: null, deletedAt: DAY2 }]);
    expect(d.types()).toEqual([]);
    expect(d.store.events()).toHaveLength(2);
  });

  it('anula depois o evento que faltava no histórico quando o aviso chegou', async () => {
    const d = device();
    await d.accept();
    d.remote.online = false;
    await d.read(reading(DAY1, { weights: [weight('a')] }));
    // A rede volta instável: a fila de eventos sai, mas o histórico não desce.
    d.remote.online = true;
    d.remote.eventsDownload = false;
    await d.read(reading(DAY2, {}, { deletedWeights: ['a'] }));
    expect(d.store.events()).toEqual([]);

    d.remote.eventsDownload = true;
    await d.read(reading(DAY3, {}));
    await d.read(reading(DAY3, {}));
    expect(d.types()).toEqual([]);
    expect(d.store.events()).toHaveLength(2); // a pesagem e uma anulação só
    expect(d.group.items().weights).toMatchObject([{ kg: null, deletedAt: DAY2 }]);
  });

  it('sumir da leitura, sem aviso, não exclui', async () => {
    const d = device();
    await d.accept();
    await d.read(reading(DAY1, { weights: [weight('a')] }));
    await d.read(reading(DAY2, {}));
    expect(d.group.items().weights).toMatchObject([{ kg: 1, deletedAt: null }]);
  });

  it('não altera o que você corrigiu, nem se a correção foi em outro aparelho', async () => {
    const phone = device();
    await phone.accept();
    await phone.read(reading(DAY1, { weights: [weight('a')] }));

    const desktop = device(phone.remote);
    await desktop.target.syncNow();
    const [current] = desktop.group.items().weights as [WeightRecord];
    const typed = normalizeWeight(
      { source: 'manual', id: current.id, measuredAt: current.measuredAt!, value: 2, unit: 'kg', basis: 'measured' },
      { ownerId: FAKE_OWNER, now: new Date(DAY2) },
    )!;
    await desktop.group.save('weights', applyManual(current, typed, new Date(DAY2)));

    await phone.read(reading(DAY2, { weights: [weight('a', 3000)] }));
    await phone.read(reading(DAY3, {}, { deletedWeights: ['a'] }));
    expect(phone.group.items().weights).toMatchObject([{ kg: 2, deletedAt: null }]);
  });
});

describe('consentimento', () => {
  const since = (d: ReturnType<typeof device>) => d.group.items().bodySettings[0]?.healthConnectSince;

  it('desconectar volta para nulo, para de gravar e não apaga nada', async () => {
    const d = device();
    await d.accept();
    await d.read(reading(DAY1, { weights: [weight('a')] }));
    await saveConsent(null, d.target, d.kv);
    expect(since(d)).toBeNull();
    const before = d.state();
    await d.read(reading(DAY2, { weights: [weight('a'), weight('b')], steps: [{ day: '2026-03-11', total: 9000 }] }));
    expect(d.group.items()).toMatchObject({ weights: [{ externalId: 'a', kg: 1 }], steps: [] });
    expect(d.state()).toEqual(before);
  });

  it('mantém a meta de peso e a data do aceite que já valia', async () => {
    const d = device();
    const goal = { id: settingsId(FAKE_OWNER), weightGoalKg: 1, healthConnectSince: null, updatedAt: DAY1 };
    d.remote.of('corpo_settings').set(goal.id, goal);
    await d.accept(DAY1); // o aparelho ainda não tinha baixado a meta
    await d.accept(DAY2);
    expect(d.group.items().bodySettings).toMatchObject([{ weightGoalKg: 1, healthConnectSince: DAY1 }]);
  });

  it('sem nunca ter baixado a conta, não grava por cima do que está no servidor', async () => {
    const d = device();
    d.remote.online = false;
    await expect(d.accept()).rejects.toBeInstanceOf(ImportError);
    expect(d.group.pendingCount()).toBe(0);
  });
});

describe('sair da conta durante a leitura', () => {
  const data = { weights: [weight('a')], steps: [{ day: '2026-03-10', total: 9000 }] };

  /** Aparelho conectado, com `clear()` igual ao do app. */
  async function signedIn() {
    const d = device();
    await d.accept();
    let clears = 0;
    const life = { ...d.target, clearCount: () => clears };
    const signOut = () => {
      clears++;
      d.store.clear();
      d.group.clear();
      clearImportState(d.kv, FAKE_OWNER);
    };
    const nothingKept = () => {
      expect(d.group.items()).toMatchObject({ weights: [], steps: [] });
      expect(d.store.events()).toEqual([]);
      expect(d.state()).toEqual({ synced: false, readAt: null, stepsReadAt: null, weightToken: null });
    };
    return { d, life, signOut, nothingKept };
  }

  it('enquanto espera a sincronização: nada é gravado', async () => {
    const { d, life, signOut, nothingKept } = await signedIn();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const syncNow = async () => {
      await held;
      return d.target.syncNow(); // o download em curso regrava o cache, com o aceite
    };
    const saving = openImport({ ...life, syncNow }, d.kv).save(reading(DAY1, data), []);
    signOut();
    release();
    await expect(saving).rejects.toBeInstanceOf(ImportError);
    expect(d.group.items().bodySettings).toHaveLength(1);
    nothingKept();
  });

  it('enquanto lê o Health Connect, ou entre uma gravação e outra: nada mais é gravado', async () => {
    const { d, life, signOut, nothingKept } = await signedIn();
    const { save } = openImport(life, d.kv);
    signOut();
    await expect(save(reading(DAY1, data), [])).rejects.toBeInstanceOf(ImportError);
    nothingKept();

    const other = await signedIn();
    const leaving: typeof other.life = {
      ...other.life,
      async commitMany(table, plan) {
        await other.life.commitMany(table, plan);
        other.signOut();
      },
    };
    await expect(openImport(leaving, other.d.kv).save(reading(DAY1, data), [])).rejects.toBeInstanceOf(ImportError);
    other.nothingKept();
  });

  it('uma leitura começada depois grava normalmente', async () => {
    const { d, life, signOut } = await signedIn();
    signOut();
    expect(await openImport(life, d.kv).save(reading(DAY1, data), [])).toBe(0);
    expect(d.group.items().weights).toHaveLength(1);
  });
});

describe('o que o aparelho guarda', () => {
  it('sem permissão para um tipo, só o outro avança', async () => {
    const d = device();
    await d.accept();
    await d.read(reading(DAY1, {}));
    await d.read(reading(DAY2, {}, { weightToken: null }), ['Weight']);
    expect(d.state()).toMatchObject({ weightToken: `cursor-${DAY1}`, stepsReadAt: DAY2, readAt: DAY2 });
    await d.read(reading(DAY3, {}), ['Steps']);
    expect(d.state()).toMatchObject({ weightToken: `cursor-${DAY3}`, stepsReadAt: DAY2, readAt: DAY3 });
  });

  it('passos: 30 dias na primeira vez; depois, 7 mais o tempo sem abrir o app', () => {
    const days = (stepsReadAt: string | null) =>
      readOptions({ synced: true, readAt: null, weightToken: null, stepsReadAt }, new Date(DAY3)).stepsDays;
    expect([days(null), days(DAY3), days(DAY1), days('2026-01-01T00:00:00Z')]).toEqual([30, 7, 9, 30]);
  });

  it('sair da conta zera o cursor; estado ilegível também relê tudo', async () => {
    const d = device();
    await d.accept();
    await d.read(reading(DAY1, {}));
    clearImportState(d.kv, FAKE_OWNER);
    expect(d.state()).toEqual({ synced: false, readAt: null, stepsReadAt: null, weightToken: null });
    expect(loadImportState({ getItem: () => '{', setItem: () => {} }, FAKE_OWNER)).toEqual(d.state());
  });
});

it('todo evento do Corpo tem texto, menos a anulação, que não aparece no histórico', () => {
  const texts = Object.keys(corpo.events).map((type) => [
    type, describeBodyEvent({ type, payload: { milestone: 8000 } } as unknown as LifeEvent),
  ]);
  expect(texts.filter(([, text]) => text === null)).toEqual([['body.event-voided', null]]);
  expect(Object.fromEntries(texts)['steps.daily']).toBe('Dia com 8.000 passos');
  expect(describeBodyEvent({ type: 'habit.checked', payload: {} } as unknown as LifeEvent)).toBeNull();
});
