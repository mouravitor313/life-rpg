import { bodyDay, toKg } from '@life-rpg/module-corpo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import * as HealthConnect from 'react-native-health-connect';
import {
  describeBodyEvent, ImportError, loadImportState, openImport, readOptions, settingsOf, type ImportState,
} from './bodyImport';
import { BodyHistory } from './BodyHistory';
import { HISTORY_DAYS, isEmpty, readHealthConnect, type BodyKind, type BodyReading, type HealthStatus } from './healthConnect';
import type { ModuleScreen } from './screens';

const KIND_LABELS: Record<BodyKind, string> = { Weight: 'peso', Steps: 'passos' };

const showInstant = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

interface Props {
  /** Desde quando você aceitou importar (`healthConnectSince`); nulo = ainda não aceitou. */
  since: string | null;
  /** O que este aparelho guarda entre uma leitura e outra. */
  importState(): ImportState;
  /** Guarda o aceite, ou nulo ao desconectar. */
  onConsent(since: string | null): Promise<void>;
  /** Chamada antes de ler. O que ela devolve grava a leitura e diz quantos registros vieram inválidos. */
  onReading(): (reading: BodyReading, missing: readonly BodyKind[]) => Promise<number>;
}

/** Só texto próprio: a mensagem original poderia citar um valor de saúde. */
const explain = (failure: unknown, fallback: string) => (failure instanceof ImportError ? failure.message : fallback);

/** Lê ao abrir, ao voltar para o app e quando pedido, sempre só depois do aceite. */
function useHealthConnect(props: Props) {
  const [status, setStatus] = useState<HealthStatus | null>(null);
  const [lastReadAt, setLastReadAt] = useState(() => props.importState().readAt);
  const [refused, setRefused] = useState(0);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const alive = useRef(true);
  const latest = useRef(props);
  latest.current = props;

  /** `consent` é o aceite que ainda está sendo guardado; nada é gravado antes dele. */
  const run = useCallback(async (ask: boolean, consent?: Promise<void>) => {
    // O próprio pedido de permissão tira o app da frente e o devolve; sem isto, haveria duas leituras.
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const now = new Date();
      const save = latest.current.onReading();
      const next = await readHealthConnect(HealthConnect, { now, ask, ...readOptions(latest.current.importState(), now) });
      await consent;
      if (!alive.current) return;
      setStatus(next);
      if (next.kind !== 'connected') return;
      const invalid = await save(next.reading, next.missing);
      if (!alive.current) return;
      setRefused(invalid);
      setLastReadAt(latest.current.importState().readAt);
    } catch (failure) {
      if (alive.current) {
        setStatus({ kind: 'error', message: explain(failure, 'Não foi possível guardar neste aparelho. Tente de novo.') });
      }
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const accepted = props.since !== null;
  useEffect(() => {
    if (!accepted) return;
    void run(false);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void run(false);
    });
    return () => sub.remove();
  }, [accepted, run]);

  const accept = () => {
    // O pedido começa antes do aceite chegar à tela, para a leitura automática não passar na frente.
    const consent = props.onConsent(new Date().toISOString());
    consent.catch(() => {}); // `run` mostra a falha
    void run(true, consent);
  };
  const disconnect = async () => {
    try {
      await props.onConsent(null);
      setStatus(null);
    } catch (failure) {
      setStatus({ kind: 'error', message: explain(failure, 'Não foi possível desconectar. Tente de novo.') });
    }
  };
  return { status, lastReadAt, refused, busy, run, accept, disconnect };
}

export function Body(props: Props) {
  const { status, lastReadAt, refused, busy, run, accept, disconnect } = useHealthConnect(props);

  if (props.since === null) {
    return (
      <View>
        <Text style={styles.section}>CORPO</Text>
        <View style={styles.panel}>
          <Text style={styles.name}>Ler peso e passos do Health Connect</Text>
          <Text style={styles.body}>
            O app lê suas pesagens e o total de passos de cada dia, a partir dos {HISTORY_DAYS} dias anteriores à permissão.
            Esses dados de saúde vão para a sua conta no Supabase, fora deste celular.
          </Text>
          <Text style={styles.body}>
            O app só lê: nunca escreve nem apaga nada no Health Connect. Na próxima tela, o Android pede a sua permissão.
          </Text>
          {status?.kind === 'error' && <Text style={[styles.error, styles.spaced]}>{status.message}</Text>}
          <Pressable
            style={[styles.primary, busy && styles.disabled]}
            disabled={busy}
            onPress={accept}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy, busy }}
          >
            <Text style={styles.primaryText}>{busy ? 'Conectando…' : 'Aceitar e continuar'}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const denied = status?.kind === 'denied';
  const partial = status?.kind === 'connected' && status.missing.length > 0;
  return (
    <View>
      <Text style={styles.section}>CORPO</Text>
      <View style={styles.panel}>
        <View accessibilityLiveRegion="polite">
          <Status status={status} />
        </View>
        {lastReadAt && <Text style={styles.muted}>Última leitura: {showInstant(lastReadAt)}</Text>}
        {refused > 0 && (
          <Text style={styles.muted}>
            {refused === 1 ? '1 registro veio inválido e não foi guardado.' : `${refused} registros vieram inválidos e não foram guardados.`}
          </Text>
        )}

        <Pressable
          style={[styles.secondary, busy && styles.disabled]}
          disabled={busy}
          onPress={() => void run(denied || partial)}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy, busy }}
        >
          <Text style={styles.secondaryText}>
            {busy ? 'Lendo…' : denied || partial ? 'Pedir permissão de novo' : 'Ler agora'}
          </Text>
        </Pressable>
        <View style={styles.footer}>
          {status !== null && status.kind !== 'unavailable' && (
            <Pressable onPress={() => HealthConnect.openHealthConnectSettings()} hitSlop={12} accessibilityRole="button">
              <Text style={styles.link}>Abrir o Health Connect</Text>
            </Pressable>
          )}
          <Pressable
            onPress={() => void disconnect()}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityHint="Para de ler, sem apagar o que já foi guardado. A permissão do Android continua até você tirá-la no Health Connect."
          >
            <Text style={styles.link}>Desconectar</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function Status({ status }: { status: HealthStatus | null }) {
  if (status === null) return <Text style={styles.name}>Consultando o Health Connect…</Text>;
  switch (status.kind) {
    case 'unavailable':
      return (
        <>
          <Text style={styles.name}>Health Connect indisponível</Text>
          <Text style={styles.body}>
            {status.needsUpdate
              ? 'Instale ou atualize o Health Connect pela Play Store e volte aqui.'
              : 'Este aparelho não oferece o Health Connect.'}
          </Text>
        </>
      );
    case 'denied':
      return (
        <>
          <Text style={styles.name}>Permissão negada</Text>
          <Text style={styles.body}>
            Nada está sendo lido. Se o pedido não abrir mais, libere peso e passos para o life-rpg no Health Connect.
          </Text>
        </>
      );
    case 'error':
      return <Text style={styles.error}>{status.message}</Text>;
    case 'connected':
      return <Connected reading={status.reading} missing={status.missing} />;
  }
}

function Connected({ reading, missing }: { reading: BodyReading; missing: readonly BodyKind[] }) {
  const weight = reading.weights.at(-1);
  const today = reading.steps.find((s) => s.day === bodyDay(reading.readAt));
  return (
    <>
      <Text style={styles.name}>{isEmpty(reading) ? 'Conectado, sem dados' : 'Conectado'}</Text>
      {missing.length > 0 && (
        <Text style={styles.body}>Sem permissão para {missing.map((kind) => KIND_LABELS[kind]).join(' e ')}.</Text>
      )}
      {isEmpty(reading) ? (
        <Text style={styles.body}>
          Nenhum dado recente encontrado. Confira se o app da balança ou de passos envia dados ao Health Connect.
        </Text>
      ) : (
        <>
          {!missing.includes('Weight') && (
            <Text style={styles.body}>
              {weight?.value != null
                ? `Última pesagem: ${toKg(weight.value, weight.unit).toLocaleString('pt-BR')} kg, em ${showInstant(weight.measuredAt)}`
                : `Nenhuma pesagem nos últimos ${HISTORY_DAYS} dias.`}
            </Text>
          )}
          {!missing.includes('Steps') && (
            <Text style={styles.body}>
              {today?.count != null ? `Passos hoje: ${today.count.toLocaleString('pt-BR')}` : 'Sem passos registrados hoje.'}
            </Text>
          )}
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  section: { color: '#8a99a8', fontSize: 12, letterSpacing: 1.5, marginTop: 32, marginBottom: 8 },
  panel: { backgroundColor: '#182028', borderColor: '#2a3542', borderWidth: 1, borderRadius: 10, padding: 16 },
  name: { color: '#e8edf2', fontSize: 16, fontWeight: '600' },
  body: { color: '#e8edf2', fontSize: 14, lineHeight: 20, marginTop: 8 },
  muted: { color: '#8a99a8', fontSize: 13, marginTop: 8 },
  error: { color: '#ff8f8f', fontSize: 14 },
  spaced: { marginTop: 12 },
  link: { color: '#8a99a8', fontSize: 14, textDecorationLine: 'underline' },
  primary: { backgroundColor: '#5fd4a0', borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  primaryText: { color: '#0b1410', fontSize: 16, fontWeight: '600' },
  secondary: { borderColor: '#5fd4a0', borderWidth: 1, borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  secondaryText: { color: '#5fd4a0', fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.6 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 },
});

export const bodyScreen: ModuleScreen = {
  describe: describeBodyEvent,
  Section({ life }) {
    return (
      <>
        <Body
          since={settingsOf(life.data, life.ownerId)?.healthConnectSince ?? null}
          importState={() => loadImportState(localStorage, life.ownerId)}
          onConsent={(since) => openImport(life, localStorage).saveConsent(since)}
          onReading={() => openImport(life, localStorage).save}
        />
        <BodyHistory life={life} />
      </>
    );
  },
};
