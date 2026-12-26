import { bodyDay, type StepsInput, type WeightInput } from '@life-rpg/module-corpo';
import type { RecordResult } from 'react-native-health-connect';

/**
 * Só as funções de leitura da biblioteca. As de escrita e exclusão ficam de fora do tipo
 * de propósito: o app nunca escreve no Health Connect.
 */
export type HealthConnectClient = Pick<
  typeof import('react-native-health-connect'),
  'getSdkStatus' | 'initialize' | 'getGrantedPermissions' | 'requestPermission' | 'readRecords' | 'aggregateRecord' | 'getChanges'
>;

export type BodyKind = 'Weight' | 'Steps';
const KINDS: readonly BodyKind[] = ['Weight', 'Steps'];

/** O Health Connect só entrega os 30 dias anteriores à permissão. */
export const HISTORY_DAYS = 30;
/** Dias de passos relidos a cada vez: relógio e outros apps enviam dados com atraso. */
export const STEPS_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
// Valores de `SdkAvailabilityStatus`. Importar a constante carregaria o módulo nativo nos testes.
const SDK_UPDATE_REQUIRED = 2;
const SDK_AVAILABLE = 3;

export interface BodyReading {
  /** Pesagens da janela e as mudadas desde o cursor, da mais antiga para a mais nova. */
  weights: WeightInput[];
  /** Ids de origem que o Health Connect avisou terem sido excluídos. */
  deletedWeights: string[];
  /** Cursor da próxima leitura; nulo sem permissão para peso. Guarde só depois de gravar a leitura. */
  weightToken: string | null;
  /** Um total por dia de São Paulo, do mais antigo para o mais novo. Dia sem passos não aparece. */
  steps: StepsInput[];
  readAt: string;
}

export type HealthStatus =
  | { kind: 'unavailable'; needsUpdate: boolean }
  | { kind: 'denied' }
  /** `missing` traz o que ficou sem permissão; o resto foi lido. */
  | { kind: 'connected'; reading: BodyReading; missing: BodyKind[] }
  | { kind: 'error'; message: string };

export const isEmpty = (reading: BodyReading) => reading.weights.length === 0 && reading.steps.length === 0;

/** Primeiro instante do dia em São Paulo, qualquer que seja o fuso do aparelho. */
function dayStart(day: string): Date {
  let at = Date.parse(`${day}T00:00:00Z`);
  while (bodyDay(new Date(at).toISOString()) !== day) at += HOUR_MS;
  return new Date(at);
}

const shiftDay = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

function toWeightInput({ time, weight, metadata }: RecordResult<'Weight'>): WeightInput {
  // Sem id não há como reconhecer a pesagem na próxima leitura; ela entraria em dobro.
  if (!metadata?.id) throw new Error('Pesagem sem id de origem.');
  return {
    source: 'health-connect',
    externalId: metadata.id,
    sourceApp: metadata.dataOrigin || null,
    measuredAt: time,
    value: weight.inGrams,
    unit: 'g',
    basis: 'measured',
  };
}

interface WeightChanges {
  changed: WeightInput[];
  deleted: string[];
  token: string;
}

/** Mudanças desde o cursor; sem cursor, só cria um. Nulo se o cursor não vale mais. */
async function readChanges(client: HealthConnectClient, cursor: string | null): Promise<WeightChanges | null> {
  const changed: WeightInput[] = [];
  const deleted: string[] = [];
  let token = cursor;
  for (;;) {
    let page;
    try {
      page = await client.getChanges(token === null ? { recordTypes: ['Weight'] } : { changesToken: token });
    } catch (failure) {
      if (token !== null && codeOf(failure) === 'ARGUMENT_VALIDATION_ERROR') return null;
      throw failure;
    }
    if (page.changesTokenExpired) return null;
    changed.push(...page.upsertionChanges.map(({ record }) => toWeightInput(record as RecordResult<'Weight'>)));
    deleted.push(...page.deletionChanges.map((d) => d.recordId));
    token = page.nextChangesToken;
    if (!page.hasMore) return { changed, deleted, token };
  }
}

/**
 * O cursor traz exclusões e mudanças antigas; a janela de 30 dias é relida sempre, como
 * sobreposição, e cobre o cursor vencido. O cursor vem antes da janela: o que mudar entre
 * os dois aparece na próxima vez.
 */
async function readWeights(client: HealthConnectClient, now: Date, cursor: string | null) {
  const changes = (await readChanges(client, cursor)) ?? (await readChanges(client, null));
  if (!changes) throw new Error('O Health Connect não criou o cursor de mudanças.');
  const byId = new Map(
    [...changes.changed, ...(await readWindow(client, now))].map((w) => ['externalId' in w ? w.externalId : w.id, w]),
  );
  for (const id of changes.deleted) byId.delete(id);
  const weights = [...byId.values()].sort((a, b) => Date.parse(a.measuredAt) - Date.parse(b.measuredAt));
  return { weights, deletedWeights: changes.deleted, weightToken: changes.token };
}

async function readWindow(client: HealthConnectClient, now: Date): Promise<WeightInput[]> {
  const weights: WeightInput[] = [];
  let pageToken: string | undefined;
  do {
    const page = await client.readRecords('Weight', {
      timeRangeFilter: {
        operator: 'between',
        startTime: new Date(now.getTime() - HISTORY_DAYS * DAY_MS).toISOString(),
        endTime: now.toISOString(),
      },
      ascendingOrder: true,
      ...(pageToken ? { pageToken } : {}),
    });
    weights.push(...page.records.map(toWeightInput));
    pageToken = page.pageToken || undefined;
  } while (pageToken);
  return weights;
}

/**
 * Um agregado por dia: só o agregado do Health Connect evita contar o mesmo passo no celular
 * e no relógio. O agrupamento por período da biblioteca usa o fuso do aparelho, que em viagem
 * não é o de São Paulo; por isso cada dia é pedido com início e fim explícitos.
 */
async function readSteps(client: HealthConnectClient, now: Date, days: number): Promise<StepsInput[]> {
  const readAt = now.toISOString();
  const today = bodyDay(readAt);
  const wanted = Array.from({ length: days }, (_, i) => shiftDay(today, i - days + 1));
  const totals = await Promise.all(
    wanted.map((day) =>
      client.aggregateRecord({
        recordType: 'Steps',
        timeRangeFilter: {
          operator: 'between',
          startTime: dayStart(day).toISOString(),
          endTime: day === today ? readAt : dayStart(shiftDay(day, 1)).toISOString(),
        },
      }),
    ),
  );
  return totals.flatMap((total, i): StepsInput[] => {
    // A biblioteca devolve zero quando não há dado: é ausência, não um dia parado.
    if (!total.COUNT_TOTAL) return [];
    const [app, ...others] = total.dataOrigins;
    return [{
      source: 'health-connect',
      sourceApp: others.length === 0 && app ? app : null, // com vários apps, nenhum é "a" origem
      day: wanted[i]!,
      count: total.COUNT_TOTAL,
      readAt,
      basis: 'measured',
    }];
  });
}

const codeOf = (failure: unknown) => (failure as { code?: unknown } | null)?.code;

/** Texto próprio, sem repetir a mensagem original: ela pode citar um valor de saúde. */
function explain(failure: unknown): string {
  switch (codeOf(failure)) {
    case 'RATE_LIMIT_EXCEEDED':
      return 'O Health Connect limitou as leituras por agora. Tente de novo mais tarde.';
    case 'DATA_SYNC_IN_PROGRESS':
      return 'O Health Connect está atualizando os dados. Tente de novo em alguns minutos.';
    default:
      return 'Não foi possível ler o Health Connect. Tente de novo.';
  }
}

export interface ReadOptions {
  now: Date;
  /** Abre o pedido de permissão do Android se faltar alguma. Só depois do aviso na tela. */
  ask?: boolean;
  /** Dias de passos a ler, contando hoje. A primeira importação usa `HISTORY_DAYS`. */
  stepsDays?: number;
  /** Cursor guardado da última leitura de peso. */
  weightToken?: string | null;
}

/**
 * Confere disponibilidade e permissão e lê o que estiver liberado. A permissão é conferida
 * em toda leitura, porque pode ser retirada fora do app. Não lança erro nem registra log.
 */
export async function readHealthConnect(
  client: HealthConnectClient,
  { now, ask = false, stepsDays = STEPS_DAYS, weightToken = null }: ReadOptions,
): Promise<HealthStatus> {
  try {
    const sdk = await client.getSdkStatus();
    if (sdk !== SDK_AVAILABLE) return { kind: 'unavailable', needsUpdate: sdk === SDK_UPDATE_REQUIRED };
    await client.initialize();

    const findMissing = async () => {
      const granted = await client.getGrantedPermissions();
      return KINDS.filter((kind) => !granted.some((p) => p.accessType === 'read' && p.recordType === kind));
    };
    let missing = await findMissing();
    if (ask && missing.length > 0) {
      await client.requestPermission(missing.map((recordType) => ({ accessType: 'read', recordType })));
      missing = await findMissing();
    }
    if (missing.length === KINDS.length) return { kind: 'denied' };

    const [weight, steps] = await Promise.all([
      missing.includes('Weight')
        ? { weights: [], deletedWeights: [], weightToken: null }
        : readWeights(client, now, weightToken),
      missing.includes('Steps') ? [] : readSteps(client, now, stepsDays),
    ]);
    return { kind: 'connected', reading: { ...weight, steps, readAt: now.toISOString() }, missing };
  } catch (failure) {
    // Permissão retirada entre a conferência e a leitura.
    if (codeOf(failure) === 'PERMISSION_ERROR') return { kind: 'denied' };
    return { kind: 'error', message: explain(failure) };
  }
}
