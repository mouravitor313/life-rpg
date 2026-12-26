import { bodyDay, toKg } from '@life-rpg/module-corpo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import * as HealthConnect from 'react-native-health-connect';
import { BodyHistory } from './BodyHistory';
import { HISTORY_DAYS, isEmpty, readHealthConnect, type BodyKind, type BodyReading, type HealthStatus } from './healthConnect';
import type { ModuleScreen } from './screens';

const KIND_LABELS: Record<BodyKind, string> = { Weight: 'peso', Steps: 'passos' };

const showInstant = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

interface Props {
  /** Desde quando você aceitou importar (`healthConnectSince`); nulo = ainda não aceitou. */
  since: string | null;
  /** Guarda o aceite, ou nulo ao desconectar. */
  onConsent(since: string | null): void | Promise<void>;
  /** Recebe cada leitura para gravar. Sem ela, a tela avisa que nada é guardado. */
  onReading?: (reading: BodyReading) => Promise<void>;
}

/** Lê ao abrir, ao voltar para o app e quando pedido, sempre só depois do aceite. */
function useHealthConnect({ since, onReading }: Pick<Props, 'since' | 'onReading'>) {
  const [status, setStatus] = useState<HealthStatus | null>(null);
  const [lastReadAt, setLastReadAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const alive = useRef(true);
  const save = useRef(onReading);
  save.current = onReading;

  const run = useCallback(async (ask: boolean) => {
    // O próprio pedido de permissão tira o app da frente e o devolve; sem isto, haveria duas leituras.
    if (running.current) return;
    running.current = true;
    setBusy(true);
    let next = await readHealthConnect(HealthConnect, { now: new Date(), ask });
    if (alive.current && next.kind === 'connected') {
      setLastReadAt(next.reading.readAt);
      try {
        await save.current?.(next.reading);
      } catch {
        next = { kind: 'error', message: 'A leitura funcionou, mas não foi guardada. Tente de novo.' };
      }
    }
    running.current = false;
    if (!alive.current) return;
    setStatus(next);
    setBusy(false);
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const accepted = since !== null;
  useEffect(() => {
    if (!accepted) return;
    void run(false);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void run(false);
    });
    return () => sub.remove();
  }, [accepted, run]);

  const reset = () => {
    setStatus(null);
    setLastReadAt(null);
  };
  return { status, lastReadAt, busy, run, reset };
}

export function Body({ since, onConsent, onReading }: Props) {
  const { status, lastReadAt, busy, run, reset } = useHealthConnect({ since, onReading });

  if (since === null) {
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
          <Pressable
            style={styles.primary}
            onPress={() => {
              // O pedido começa antes do aceite chegar à tela, para a leitura automática não passar na frente.
              void run(true);
              void onConsent(new Date().toISOString());
            }}
            accessibilityRole="button"
          >
            <Text style={styles.primaryText}>Aceitar e continuar</Text>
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
        {!onReading && <Text style={styles.muted}>Nesta versão a leitura só aparece aqui; nada é guardado nem enviado.</Text>}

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
            disabled={busy}
            onPress={() => {
              reset();
              void onConsent(null);
            }}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityHint="Para de ler. A permissão do Android continua até você tirá-la no Health Connect."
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
  link: { color: '#8a99a8', fontSize: 14, textDecorationLine: 'underline' },
  primary: { backgroundColor: '#5fd4a0', borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  primaryText: { color: '#0b1410', fontSize: 16, fontWeight: '600' },
  secondary: { borderColor: '#5fd4a0', borderWidth: 1, borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  secondaryText: { color: '#5fd4a0', fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.6 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 },
});

export const bodyScreen: ModuleScreen = {
  describe: () => null,
  Section({ life }) {
    // Provisório até a [C05]: o aceite vale só enquanto o app está aberto e nenhuma leitura é gravada.
    const [since, setSince] = useState<string | null>(null);
    return (
      <>
        <Body since={since} onConsent={setSince} />
        <BodyHistory life={life} />
      </>
    );
  },
};
