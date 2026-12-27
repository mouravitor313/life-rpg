import type { LifeEvent } from '@life-rpg/core';
import type { ChangePlan, KeyValueStore } from '@life-rpg/data';
import {
  deleteImported,
  eventsFor,
  MEAL_LOGGED,
  normalizeSteps,
  normalizeWeight,
  planImport,
  recordId,
  settingsId,
  STEPS_DAILY,
  WALK_COMPLETED,
  WEIGHT_LOGGED,
  WORKOUT_COMPLETED,
  type BodySettings,
  type StepsRecord,
  type WeightRecord,
} from '@life-rpg/module-corpo';
import { HISTORY_DAYS, STEPS_DAYS, type BodyKind, type BodyReading, type ReadOptions } from './healthConnect';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Só deste aparelho; não vai para o Supabase. */
export interface ImportState {
  /** Os dados da conta já foram baixados aqui ao menos uma vez. */
  synced: boolean;
  /** Última leitura gravada. */
  readAt: string | null;
  stepsReadAt: string | null;
  weightToken: string | null;
}

const EMPTY: ImportState = { synced: false, readAt: null, stepsReadAt: null, weightToken: null };
const stateKey = (ownerId: string) => `life-rpg.${ownerId}.corpo.health-connect`;

export function loadImportState(kv: KeyValueStore, ownerId: string): ImportState {
  try {
    return { ...EMPTY, ...(JSON.parse(kv.getItem(stateKey(ownerId)) ?? '{}') as Partial<ImportState>) };
  } catch {
    return EMPTY; // sem cursor, a próxima leitura relê tudo
  }
}

function updateImportState(kv: KeyValueStore, ownerId: string, change: Partial<ImportState>) {
  kv.setItem(stateKey(ownerId), JSON.stringify({ ...loadImportState(kv, ownerId), ...change }));
}

export const clearImportState = (kv: KeyValueStore, ownerId: string) =>
  kv.setItem(stateKey(ownerId), JSON.stringify(EMPTY));

/** A primeira leitura de passos traz 30 dias; as outras, os 7 últimos e o tempo sem abrir o app. */
export function readOptions({ stepsReadAt, weightToken }: ImportState, now: Date): Omit<ReadOptions, 'now'> {
  const gap = stepsReadAt === null ? HISTORY_DAYS : Math.ceil((now.getTime() - Date.parse(stepsReadAt)) / DAY_MS);
  return { weightToken, stepsDays: Math.min(HISTORY_DAYS, STEPS_DAYS + Math.max(0, gap)) };
}

/** Falha com texto próprio, que pode ir para a tela. */
export class ImportError extends Error {}

export interface BodyData {
  weights: WeightRecord[];
  steps: StepsRecord[];
  bodySettings: BodySettings[];
}

/** A parte do app que a importação usa; `useLifeRpg` atende. */
export interface ImportTarget {
  ownerId: string;
  commitMany<K extends keyof BodyData>(
    table: K,
    plan: (data: BodyData, history: readonly LifeEvent[]) => ChangePlan<BodyData[K][number]>,
  ): Promise<void>;
  /** Verdadeiro se o servidor respondeu. */
  syncNow(): Promise<boolean>;
}

/**
 * PROBLEMA: sair da conta com uma leitura em andamento gravava peso, evento e cursor depois da
 * limpeza, e deixava dados de saúde no aparelho.
 * SOLUÇÃO: abra uma por leitura, antes de ler. Se `clear()` rodar no meio, ela recusa toda gravação,
 * dos registros ao cursor. O componente montado não serve de sinal: ele sobrevive a `clear()`.
 * PROVA: a conferência e a gravação local acontecem no mesmo passo síncrono, sem brecha entre elas.
 * Testes em "sair da conta durante a leitura".
 * FONTES: review do PR 76, achado em `bodyImport.ts:128`.
 */
export function openImport(life: ImportTarget & { clearCount(): number }, kv: KeyValueStore) {
  const opened = life.clearCount();
  const check = () => {
    if (life.clearCount() !== opened) throw new ImportError('Você saiu da conta durante a leitura. Nada mais foi guardado.');
  };
  const target: ImportTarget = {
    ownerId: life.ownerId,
    syncNow: () => life.syncNow(),
    async commitMany(table, plan) {
      check();
      await life.commitMany(table, plan);
    },
  };
  const guarded: KeyValueStore = {
    getItem: (key) => kv.getItem(key),
    setItem(key, value) {
      check();
      kv.setItem(key, value);
    },
  };
  return {
    saveConsent: (since: string | null) => saveConsent(since, target, guarded),
    save: (reading: BodyReading, missing: readonly BodyKind[]) => importReading(reading, missing, target, guarded),
  };
}

const SYNC_WAIT_MS = 10_000;

/**
 * Baixa antes de gravar, para não passar por cima de correção ou exclusão feita no outro aparelho.
 * Sem rede, segue com o que está aqui, desde que a conta já tenha sido baixada uma vez.
 */
async function catchUp({ ownerId, syncNow }: ImportTarget, kv: KeyValueStore): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), SYNC_WAIT_MS);
  });
  const online = await Promise.race([syncNow().catch(() => false), timeout]);
  clearTimeout(timer);
  if (loadImportState(kv, ownerId).synced) return;
  if (online) updateImportState(kv, ownerId, { synced: true });
  else {
    throw new ImportError('Conecte à internet: neste aparelho, a primeira importação precisa baixar os seus dados antes.');
  }
}

export const settingsOf = (data: Pick<BodyData, 'bodySettings'>, ownerId: string) =>
  data.bodySettings.find((s) => s.id === settingsId(ownerId));

/** Guarda o aceite, ou nulo ao desconectar. Aceite já dado, em outro aparelho por exemplo, mantém a data. */
export async function saveConsent(since: string | null, target: ImportTarget, kv: KeyValueStore): Promise<void> {
  if (since !== null) await catchUp(target, kv);
  await target.commitMany('bodySettings', (data) => {
    const current = settingsOf(data, target.ownerId);
    const currentSince = current?.healthConnectSince ?? null;
    if (since === null ? currentSince === null : currentSince !== null) return { records: [], events: [] };
    const next: BodySettings = {
      id: settingsId(target.ownerId),
      weightGoalKg: current?.weightGoalKg ?? null,
      healthConnectSince: since,
      updatedAt: new Date().toISOString(),
    };
    return { records: [next], events: [] };
  });
}

/**
 * Grava a leitura e só então avança o cursor: falhou no meio, a próxima relê tudo, e os ids
 * determinísticos evitam a duplicação. Devolve quantos registros vieram inválidos.
 */
export async function importReading(
  reading: BodyReading,
  missing: readonly BodyKind[],
  target: ImportTarget,
  kv: KeyValueStore,
): Promise<number> {
  await catchUp(target, kv);
  const { ownerId } = target;
  const now = new Date(reading.readAt);

  let refused = 0;
  const normalize = <I, R>(inputs: readonly I[], toRecord: (input: I, ctx: { ownerId: string; now: Date }) => R | null) =>
    inputs.flatMap((input): R[] => {
      try {
        const record = toRecord(input, { ownerId, now });
        return record === null ? [] : [record];
      } catch {
        refused++; // um registro inválido não impede os outros
        return [];
      }
    });
  const weights = normalize(reading.weights, normalizeWeight);
  const steps = normalize(reading.steps, normalizeSteps);
  const deleted = new Set(reading.deletedWeights.map((id) => recordId(ownerId, 'weight', 'health-connect', id)));

  // Conferido na hora de gravar: você pode ter desconectado durante a leitura.
  let consented = true;
  const withConsent =
    <T>(plan: (data: BodyData, history: readonly LifeEvent[], since: string) => ChangePlan<T>) =>
    (data: BodyData, history: readonly LifeEvent[]): ChangePlan<T> => {
      const since = settingsOf(data, ownerId)?.healthConnectSince ?? null;
      consented = since !== null;
      return since === null ? { records: [], events: [] } : plan(data, history, since);
    };

  await target.commitMany('weights', withConsent((data, history, since) => {
    const ctx = { ownerId, since, now };
    const plan = planImport(data.weights, weights, history, ctx);
    // PROBLEMA: o aviso de exclusão vem uma vez só. Se o evento da pesagem não estava no histórico
    // naquela hora (fila enviada, download falhou), ele nunca era anulado.
    // SOLUÇÃO: os já excluídos passam por aqui em toda importação; `deleteImported` não os altera.
    // PROVA: com o histórico completo, `eventsFor` repõe a anulação uma vez e depois devolve vazio.
    // Teste "anula depois o evento que faltava no histórico quando o aviso chegou".
    // FONTES: ADR 05, "Registro excluído: anula o evento dele"; review do PR 76.
    const warned = data.weights.filter(
      (r) => deleted.has(r.id) || (r.source === 'health-connect' && r.deletedAt !== null),
    );
    const gone = warned.map((r) => deleteImported(r, now));
    return {
      records: [...plan.records, ...gone.filter((r, i) => r !== warned[i])],
      events: [...plan.events, ...gone.flatMap((r) => eventsFor(r, history, ctx))],
    };
  }));
  if (consented) {
    await target.commitMany('steps', withConsent((data, history, since) =>
      planImport(data.steps, steps, history, { ownerId, since, now })));
  }
  if (!consented) return 0;

  updateImportState(kv, ownerId, {
    readAt: reading.readAt,
    ...(!missing.includes('Weight') && { weightToken: reading.weightToken }),
    ...(!missing.includes('Steps') && { stepsReadAt: reading.readAt }),
  });
  return refused;
}

/** Texto do evento no histórico. Nenhum evento traz medida, só o marco de passos. */
export function describeBodyEvent({ type, payload }: LifeEvent): string | null {
  switch (type) {
    case WEIGHT_LOGGED:
      return 'Pesagem registrada';
    case STEPS_DAILY:
      return `Dia com ${Number(payload['milestone']).toLocaleString('pt-BR')} passos`;
    case WALK_COMPLETED:
      return 'Caminhada concluída';
    case WORKOUT_COMPLETED:
      return 'Treino concluído';
    case MEAL_LOGGED:
      return 'Refeição registrada';
    default:
      return null;
  }
}
