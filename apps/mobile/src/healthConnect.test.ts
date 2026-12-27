import { normalizeSteps, normalizeWeight } from '@life-rpg/module-corpo';
import { FAKE_OWNER } from '@life-rpg/module-corpo/testing';
import { describe, expect, it, vi } from 'vitest';
import { isEmpty, readHealthConnect, type HealthConnectClient } from './healthConnect';

// Tudo aqui é fictício.
const NOW = new Date('2026-03-10T15:00:00Z');
const APP = 'app.exemplo.saude';
const read = (recordType: string) => ({ accessType: 'read', recordType });
const BOTH = [read('Weight'), read('Steps')];

interface Fake {
  sdk?: number;
  granted?: object[];
  /** O que fica liberado depois do pedido. */
  afterAsk?: object[];
  pages?: { records: object[]; pageToken?: string }[];
  /** Total por início do intervalo. */
  steps?: Record<string, { COUNT_TOTAL: number; dataOrigins: string[] }>;
  /** Resposta por cursor; o pedido sem cursor usa a chave vazia. */
  changes?: Record<string, object>;
}

const change = (over: object = {}) => ({
  upsertionChanges: [], deletionChanges: [], nextChangesToken: 'novo', changesTokenExpired: false, hasMore: false, ...over,
});

function fakeClient({ sdk = 3, granted = BOTH, afterAsk = granted, pages = [{ records: [] }], steps = {}, changes = {} }: Fake = {}) {
  let current = granted;
  const client = {
    getSdkStatus: vi.fn(async () => sdk),
    initialize: vi.fn(async () => true),
    getGrantedPermissions: vi.fn(async () => current),
    requestPermission: vi.fn(async (_wanted: object[]) => (current = afterAsk)),
    readRecords: vi.fn(async (_type: string, options: { pageToken?: string }) => pages[Number(options.pageToken ?? 0)]),
    aggregateRecord: vi.fn(async (request: { timeRangeFilter: { startTime: string; endTime: string } }) =>
      steps[request.timeRangeFilter.startTime] ?? { COUNT_TOTAL: 0, dataOrigins: [] }),
    getChanges: vi.fn(async ({ changesToken = '' }: { changesToken?: string }) => changes[changesToken] ?? change()),
  };
  return { ...client, api: client as unknown as HealthConnectClient };
}

const weighing = (id: string, time: string, inGrams: number) => ({
  time, weight: { inGrams }, metadata: { id, dataOrigin: APP },
});

async function connected(fake: ReturnType<typeof fakeClient>, now = NOW, stepsDays?: number) {
  const status = await readHealthConnect(fake.api, { now, ...(stepsDays ? { stepsDays } : {}) });
  if (status.kind !== 'connected') throw new Error(`esperava conectado, veio ${status.kind}`);
  return status;
}

describe('disponibilidade e permissão', () => {
  it.each([[1, false], [2, true]])('situação %i do SDK é indisponível', async (sdk, needsUpdate) => {
    const fake = fakeClient({ sdk });
    expect(await readHealthConnect(fake.api, { now: NOW, ask: true })).toEqual({ kind: 'unavailable', needsUpdate });
    expect(fake.requestPermission).not.toHaveBeenCalled();
  });

  it('sem permissão não lê nem abre o pedido por conta própria', async () => {
    const fake = fakeClient({ granted: [] });
    expect(await readHealthConnect(fake.api, { now: NOW })).toEqual({ kind: 'denied' });
    expect(fake.requestPermission).not.toHaveBeenCalled();
    expect(fake.readRecords).not.toHaveBeenCalled();
    expect(fake.aggregateRecord).not.toHaveBeenCalled();
  });

  it('pede só leitura de peso e passos', async () => {
    const fake = fakeClient({ granted: [], afterAsk: BOTH });
    expect((await readHealthConnect(fake.api, { now: NOW, ask: true })).kind).toBe('connected');
    expect(fake.requestPermission.mock.calls).toEqual([[BOTH]]);
  });

  it('pedido recusado fica negado', async () => {
    const fake = fakeClient({ granted: [], afterAsk: [] });
    expect(await readHealthConnect(fake.api, { now: NOW, ask: true })).toEqual({ kind: 'denied' });
  });

  it('com permissão parcial lê só o liberado; permissão de escrita não conta', async () => {
    const fake = fakeClient({ granted: [read('Steps'), { accessType: 'write', recordType: 'Weight' }] });
    expect((await connected(fake)).missing).toEqual(['Weight']);
    expect(fake.readRecords).not.toHaveBeenCalled();
    expect(fake.aggregateRecord).toHaveBeenCalled();
  });

  it('permissão retirada durante a leitura vira negado', async () => {
    const fake = fakeClient();
    fake.readRecords.mockRejectedValue(Object.assign(new Error('x'), { code: 'PERMISSION_ERROR' }));
    expect(await readHealthConnect(fake.api, { now: NOW })).toEqual({ kind: 'denied' });
  });
});

describe('erro', () => {
  it('não repete a mensagem original', async () => {
    const fake = fakeClient();
    fake.readRecords.mockRejectedValue(new Error('valor 12345 recusado'));
    const status = await readHealthConnect(fake.api, { now: NOW });
    expect(status.kind).toBe('error');
    expect(JSON.stringify(status)).not.toContain('12345');
  });
});

describe('peso', () => {
  it('lê todas as páginas dos últimos 30 dias e entrega o que o módulo corpo aceita', async () => {
    const fake = fakeClient({
      pages: [
        { records: [weighing('a', '2026-03-01T10:00:00Z', 1000)], pageToken: '1' },
        { records: [weighing('b', '2026-03-02T10:00:00Z', 2000)] },
      ],
    });
    const { reading } = await connected(fake);
    expect(reading.weights.map((w) => normalizeWeight(w, { ownerId: FAKE_OWNER, now: NOW }))).toMatchObject([
      { externalId: 'a', kg: 1, sourceApp: APP, measuredAt: '2026-03-01T10:00:00.000Z' },
      { externalId: 'b', kg: 2 },
    ]);
    expect(fake.readRecords.mock.calls[0]![1]).toMatchObject({
      timeRangeFilter: { startTime: '2026-02-08T15:00:00.000Z', endTime: '2026-03-10T15:00:00.000Z' },
    });
  });

  it('pesagem sem id não entra', async () => {
    const fake = fakeClient({ pages: [{ records: [{ ...weighing('', '2026-03-01T10:00:00Z', 1000) }] }] });
    expect((await readHealthConnect(fake.api, { now: NOW })).kind).toBe('error');
  });
});

describe('cursor de mudanças de peso', () => {
  const readWith = async (fake: ReturnType<typeof fakeClient>, weightToken: string | null) => {
    const status = await readHealthConnect(fake.api, { now: NOW, weightToken });
    if (status.kind !== 'connected') throw new Error(`esperava conectado, veio ${status.kind}`);
    return status.reading;
  };
  const upsert = (...args: Parameters<typeof weighing>) => ({ record: weighing(...args) });

  it('sem cursor, cria um só para peso antes de ler a janela', async () => {
    const fake = fakeClient();
    expect((await readWith(fake, null)).weightToken).toBe('novo');
    expect(fake.getChanges.mock.calls).toEqual([[{ recordTypes: ['Weight'] }]]);
    expect(fake.getChanges.mock.invocationCallOrder[0]).toBeLessThan(fake.readRecords.mock.invocationCallOrder[0]!);
  });

  it('junta todas as páginas de mudanças à janela, sem repetir nem trazer o excluído', async () => {
    const fake = fakeClient({
      pages: [{ records: [weighing('b', '2026-03-02T10:00:00Z', 2000)] }],
      changes: {
        t1: change({
          upsertionChanges: [upsert('b', '2026-03-02T10:00:00Z', 1999), upsert('x', '2026-03-03T10:00:00Z', 3000)],
          nextChangesToken: 't2', hasMore: true,
        }),
        t2: change({
          upsertionChanges: [upsert('antiga', '2026-01-02T10:00:00Z', 1000)],
          deletionChanges: [{ recordId: 'x' }], nextChangesToken: 't3',
        }),
      },
    });
    const reading = await readWith(fake, 't1');
    expect(reading.weights).toMatchObject([{ externalId: 'antiga' }, { externalId: 'b', value: 2000 }]);
    expect(reading).toMatchObject({ deletedWeights: ['x'], weightToken: 't3' });
  });

  it('cursor vencido ou recusado é trocado, e a janela é relida', async () => {
    const pages = [{ records: [weighing('a', '2026-03-01T10:00:00Z', 1000)] }];
    const expired = fakeClient({ pages, changes: { velho: change({ changesTokenExpired: true, nextChangesToken: '' }) } });
    expect(await readWith(expired, 'velho')).toMatchObject({ weightToken: 'novo', weights: [{ externalId: 'a' }] });

    const refused = fakeClient({ pages });
    refused.getChanges.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'ARGUMENT_VALIDATION_ERROR' }));
    expect(await readWith(refused, 'velho')).toMatchObject({ weightToken: 'novo', weights: [{ externalId: 'a' }] });
  });

  it('falha passageira não troca o cursor: as exclusões se perderiam', async () => {
    const fake = fakeClient();
    fake.getChanges.mockRejectedValue(Object.assign(new Error('x'), { code: 'RATE_LIMIT_EXCEEDED' }));
    expect((await readHealthConnect(fake.api, { now: NOW, weightToken: 't1' })).kind).toBe('error');
    expect(fake.getChanges).toHaveBeenCalledTimes(1);
  });

  it('sem permissão para peso, não toca no cursor', async () => {
    const fake = fakeClient({ granted: [read('Steps')] });
    expect((await readWith(fake, 't1')).weightToken).toBeNull();
    expect(fake.getChanges).not.toHaveBeenCalled();
  });
});

describe('passos', () => {
  const ranges = (fake: ReturnType<typeof fakeClient>) =>
    fake.aggregateRecord.mock.calls.map(([r]) => [r.timeRangeFilter.startTime, r.timeRangeFilter.endTime]);

  it('agrega por dia de São Paulo, e hoje vai até agora', async () => {
    const fake = fakeClient({
      steps: {
        '2026-03-09T03:00:00.000Z': { COUNT_TOTAL: 10, dataOrigins: [APP] },
        '2026-03-10T03:00:00.000Z': { COUNT_TOTAL: 20, dataOrigins: [APP, 'app.exemplo.relogio'] },
      },
    });
    const { reading } = await connected(fake);
    expect(ranges(fake)).toHaveLength(7);
    expect(ranges(fake).slice(-2)).toEqual([
      ['2026-03-09T03:00:00.000Z', '2026-03-10T03:00:00.000Z'],
      ['2026-03-10T03:00:00.000Z', '2026-03-10T15:00:00.000Z'],
    ]);
    // Os outros cinco dias vieram zerados: são ausência, não registro.
    expect(reading.steps.map((s) => normalizeSteps(s, { ownerId: FAKE_OWNER, now: NOW }))).toMatchObject([
      { day: '2026-03-09', count: 10, sourceApp: APP },
      { day: '2026-03-10', count: 20, sourceApp: null },
    ]);
  });

  it('depois das 21h em São Paulo o dia ainda é o de lá, não o UTC', async () => {
    const fake = fakeClient();
    await connected(fake, new Date('2026-03-11T01:30:00Z'), 1);
    expect(ranges(fake)).toEqual([['2026-03-10T03:00:00.000Z', '2026-03-11T01:30:00.000Z']]);
  });

  it('respeita o horário de verão que São Paulo já teve', async () => {
    const fake = fakeClient();
    await connected(fake, new Date('2018-11-04T15:00:00Z'), 2);
    expect(ranges(fake)).toEqual([
      ['2018-11-03T03:00:00.000Z', '2018-11-04T03:00:00.000Z'],
      ['2018-11-04T03:00:00.000Z', '2018-11-04T15:00:00.000Z'],
    ]);
  });

  it('sem peso nem passos, a leitura é vazia', async () => {
    expect(isEmpty((await connected(fakeClient())).reading)).toBe(true);
  });
});
