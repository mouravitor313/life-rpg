import { createSupabaseTable } from '@life-rpg/data';
import {
  bodySettingsTable,
  CHART_RANGES,
  describeRevisions,
  describeSteps,
  describeWeight,
  draftOfSteps,
  draftOfWeight,
  formatKg,
  formatSteps,
  kgText,
  listSteps,
  listWeights,
  relativeDay,
  removeSteps,
  removeWeight,
  saveSteps,
  saveWeight,
  saveWeightGoal,
  settingsToEdit,
  showBodyDay,
  stepsChart,
  weightChart,
  type ChartRange,
  type LiveSteps,
  type LiveWeight,
} from '@life-rpg/module-corpo';
import { randomUUID } from 'expo-crypto';
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { StepsPlot, WeightPlot } from './BodyCharts';
import { supabase } from './supabase';
import { useSession, type LifeRpg } from './useLifeRpg';

const PAGE = 3;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Última pesagem, passos, gráficos e registro manual. Lê do aparelho, então funciona sem internet. */
export function BodyHistory({ life }: { life: LifeRpg }) {
  const { session } = useSession(supabase!);
  return session && <History life={life} ownerId={session.user.id} />;
}

interface FormProps {
  life: LifeRpg;
  ownerId: string;
  onClose(): void;
}

/** Lido na hora de gravar: o histórico precisa ser o completo e o mais recente. */
const contextOf = (life: LifeRpg, ownerId: string) => ({
  ownerId,
  since: life.data.bodySettings[0]?.healthConnectSince ?? null,
  now: new Date(),
  history: life.history(),
});

function History({ life, ownerId }: { life: LifeRpg; ownerId: string }) {
  const { weights, steps, bodySettings } = life.data;
  const [range, setRange] = useState<ChartRange>(30);
  const [editing, setEditing] = useState<string | null>(null);
  const now = new Date();
  const weightList = listWeights(weights);
  const stepsList = listSteps(steps);
  const weight = weightList[0];
  const latest = stepsList[0];
  const goalKg = bodySettings[0]?.weightGoalKg ?? null;
  const form = { life, ownerId, onClose: () => setEditing(null) };

  return (
    <View>
      <View style={styles.tiles}>
        <Tile
          label="Última pesagem"
          value={weight ? formatKg(weight.kg) : '—'}
          detail={weight ? describeWeight(weight) : 'Nenhuma pesagem registrada.'}
        />
        <Tile
          label={`Passos ${latest ? (relativeDay(latest.day, now) ?? `em ${showBodyDay(latest.day)}`) : 'por dia'}`}
          value={latest ? formatSteps(latest.record.count) : '—'}
          detail={latest ? describeSteps(latest.record) : 'Nenhum total registrado.'}
        />
      </View>

      {editing === 'new-weight' ? (
        <WeightForm {...form} record={null} />
      ) : editing === 'new-steps' ? (
        <StepsForm {...form} record={null} />
      ) : editing === 'goal' ? (
        <GoalForm {...form} />
      ) : (
        <>
          <View style={styles.buttons}>
            <Pressable style={styles.secondary} onPress={() => setEditing('new-weight')} accessibilityRole="button">
              <Text style={styles.secondaryText}>Registrar peso</Text>
            </Pressable>
            <Pressable style={styles.secondary} onPress={() => setEditing('new-steps')} accessibilityRole="button">
              <Text style={styles.secondaryText}>Registrar passos</Text>
            </Pressable>
          </View>
          <View style={styles.more}>
            <Link
              label={goalKg === null ? 'Definir meta de peso' : `Meta: ${formatKg(goalKg)}. Editar`}
              onPress={() => setEditing('goal')}
            />
          </View>
        </>
      )}

      <View style={styles.chips}>
        {CHART_RANGES.map((days) => (
          <Pressable
            key={days}
            style={[styles.chip, range === days && styles.chipOn]}
            onPress={() => setRange(days)}
            accessibilityRole="button"
            accessibilityLabel={`Gráficos de ${days} dias`}
            accessibilityState={{ selected: range === days }}
          >
            <Text style={range === days ? styles.chipTextOn : styles.chipText}>{days} dias</Text>
          </Pressable>
        ))}
      </View>
      <WeightPlot chart={weightChart(weights, goalKg, range, now)} goalKg={goalKg} />
      <StepsPlot chart={stepsChart(steps, range, now)} />

      <Records title="Pesagens" items={weightList}>
        {(w) =>
          editing === w.id ? (
            <WeightForm {...form} record={w} />
          ) : (
            <Measure
              value={formatKg(w.kg)}
              detail={describeWeight(w)}
              revisions={describeRevisions(w)}
              onEdit={() => setEditing(w.id)}
            />
          )
        }
      </Records>
      <Records title="Passos por dia" items={stepsList.map((s) => ({ ...s, id: s.record.id }))}>
        {({ day, record, replaced }) =>
          editing === record.id ? (
            <StepsForm {...form} record={record} />
          ) : (
            <Measure
              value={`${showBodyDay(day)}: ${formatSteps(record.count)}`}
              detail={describeSteps(record)}
              note={replaced && `Vale no lugar do total do Health Connect (${formatSteps(replaced.count)}).`}
              revisions={describeRevisions(record)}
              onEdit={() => setEditing(record.id)}
            />
          )
        }
      </Records>
    </View>
  );
}

function Link({ label, onPress }: { label: string; onPress(): void }) {
  return (
    <Pressable onPress={onPress} hitSlop={12} accessibilityRole="button">
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

function Tile({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <View style={styles.tile} accessible>
      <Text style={styles.muted}>{label}</Text>
      <Text style={styles.big}>{value}</Text>
      <Text style={styles.muted}>{detail}</Text>
    </View>
  );
}

interface RecordsProps<T> {
  title: string;
  items: readonly T[];
  children(item: T): ReactNode;
}

function Records<T extends { id: string }>({ title, items, children }: RecordsProps<T>) {
  const [shown, setShown] = useState(PAGE);
  if (items.length === 0) return null;
  return (
    <View style={styles.records}>
      <Text style={styles.name}>{title}</Text>
      {items.slice(0, shown).map((item) => (
        <View key={item.id}>{children(item)}</View>
      ))}
      {items.length > shown && (
        <View style={styles.more}>
          <Link label={`Mostrar mais (${items.length - shown})`} onPress={() => setShown(shown + 20)} />
        </View>
      )}
    </View>
  );
}

interface MeasureProps {
  value: string;
  detail: string;
  note?: string | null;
  revisions: readonly string[];
  onEdit(): void;
}

function Measure({ value, detail, note, revisions, onEdit }: MeasureProps) {
  return (
    <Pressable style={styles.row} onPress={onEdit} accessibilityRole="button" accessibilityHint="Abre a correção">
      <View style={styles.info}>
        <Text style={styles.name}>{value}</Text>
        <Text style={styles.muted}>{detail}</Text>
        {note && <Text style={styles.muted}>{note}</Text>}
        {revisions.map((text, i) => (
          <Text key={i} style={styles.muted}>Valor anterior: {text}</Text>
        ))}
      </View>
      <Text style={styles.link}>Corrigir</Text>
    </Pressable>
  );
}

function Field({ label, ...input }: { label: string } & TextInputProps) {
  return (
    <>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={styles.input} placeholderTextColor="#8a99a8" accessibilityLabel={label} {...input} />
    </>
  );
}

interface ShellProps {
  hint: string;
  submitLabel: string;
  onSubmit(): void | Promise<void>;
  onClose(): void;
  onRemove?: (() => void) | undefined;
  children: ReactNode;
}

/** Moldura dos formulários: mostra o erro e só fecha quando deu para gravar. */
function FormShell({ hint, submitLabel, onSubmit, onClose, onRemove, children }: ShellProps) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function attempt(action: () => void | Promise<void>) {
    setBusy(true);
    try {
      await action();
      onClose();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }
  const confirmRemove = (remove: () => void) =>
    Alert.alert('Excluir registro', 'Os valores dele, inclusive os anteriores, são apagados.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: () => void attempt(remove) },
    ]);

  return (
    <View style={styles.panel}>
      <Text style={styles.muted}>{hint}</Text>
      {children}
      {error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
      <Pressable
        style={[styles.primary, busy && styles.disabled]}
        disabled={busy}
        onPress={() => void attempt(onSubmit)}
        accessibilityRole="button"
        accessibilityState={{ disabled: busy, busy }}
      >
        <Text style={styles.primaryText}>{submitLabel}</Text>
      </Pressable>
      <View style={styles.footer}>
        <Link label="Cancelar" onPress={() => !busy && onClose()} />
        {onRemove && <Link label="Excluir" onPress={() => confirmRemove(onRemove)} />}
      </View>
    </View>
  );
}

function WeightForm({ life, ownerId, onClose, record }: FormProps & { record: LiveWeight | null }) {
  // O id nasce com o formulário: tocar duas vezes em salvar grava a mesma pesagem.
  const [id] = useState(() => record?.id ?? randomUUID());
  const [draft, setDraft] = useState(() => {
    const initial = draftOfWeight(record, new Date());
    return { ...initial, day: showBodyDay(initial.day) };
  });
  const change = (part: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...part }));
  return (
    <FormShell
      hint={record ? 'O valor atual fica guardado como anterior.' : 'Fica marcado como registro manual.'}
      submitLabel={record ? 'Salvar correção' : 'Registrar peso'}
      onClose={onClose}
      onSubmit={() => {
        const saved = saveWeight(draft, id, life.data.weights, contextOf(life, ownerId));
        void life.commit('weights', saved.record, saved.events);
      }}
      onRemove={
        record
          ? () => {
              const removed = removeWeight(record, contextOf(life, ownerId));
              void life.commit('weights', removed.record, removed.events);
            }
          : undefined
      }
    >
      <Field label="Peso (kg)" value={draft.kg} onChangeText={(kg) => change({ kg })} placeholder="0,0" keyboardType="decimal-pad" autoFocus />
      <Field label="Dia" value={draft.day} onChangeText={(day) => change({ day })} placeholder="DD/MM/AAAA" keyboardType="numbers-and-punctuation" maxLength={10} />
      <Field label="Hora" value={draft.time} onChangeText={(time) => change({ time })} placeholder="HH:MM" keyboardType="numbers-and-punctuation" maxLength={5} />
    </FormShell>
  );
}

function StepsForm({ life, ownerId, onClose, record }: FormProps & { record: LiveSteps | null }) {
  const [draft, setDraft] = useState(() => {
    const initial = draftOfSteps(record, new Date());
    return { ...initial, day: showBodyDay(initial.day) };
  });
  return (
    <FormShell
      hint={
        record
          ? `Total de ${showBodyDay(record.day)}. O valor atual fica guardado como anterior.`
          : 'O total manual vale no lugar do importado naquele dia; os dois não são somados.'
      }
      submitLabel={record ? 'Salvar correção' : 'Registrar passos'}
      onClose={onClose}
      onSubmit={() => {
        const saved = saveSteps(draft, record, life.data.steps, contextOf(life, ownerId));
        void life.commit('steps', saved.record, saved.events);
      }}
      onRemove={
        record
          ? () => {
              const removed = removeSteps(record, life.data.steps, contextOf(life, ownerId));
              void life.commit('steps', removed.record, removed.events);
            }
          : undefined
      }
    >
      <Field label="Total de passos do dia" value={draft.count} onChangeText={(count) => setDraft((d) => ({ ...d, count }))} placeholder="0" keyboardType="number-pad" autoFocus />
      {!record && (
        <Field label="Dia" value={draft.day} onChangeText={(day) => setDraft((d) => ({ ...d, day }))} placeholder="DD/MM/AAAA" keyboardType="numbers-and-punctuation" maxLength={10} />
      )}
    </FormShell>
  );
}

function GoalForm({ life, ownerId, onClose }: FormProps) {
  const settings = life.data.bodySettings[0];
  const [text, setText] = useState(() => (settings?.weightGoalKg == null ? '' : kgText(settings.weightGoalKg)));
  return (
    <FormShell
      hint="É só uma linha no gráfico: não gera XP. Deixe vazio para tirar."
      submitLabel="Salvar meta"
      onClose={onClose}
      onSubmit={async () => {
        const current = await settingsToEdit(settings, () => createSupabaseTable(supabase!, bodySettingsTable).list());
        void life.save('bodySettings', saveWeightGoal(text, current, { ownerId, now: new Date() }));
      }}
    >
      <Field label="Meta (kg)" value={text} onChangeText={setText} placeholder="Sem meta" keyboardType="decimal-pad" autoFocus />
    </FormShell>
  );
}

const styles = StyleSheet.create({
  muted: { color: '#8a99a8', fontSize: 13 },
  name: { color: '#e8edf2', fontSize: 16, fontWeight: '600' },
  big: { color: '#e8edf2', fontSize: 24, fontWeight: '600', marginVertical: 4 },
  link: { color: '#8a99a8', fontSize: 14, textDecorationLine: 'underline' },
  error: { color: '#ff8f8f', fontSize: 14, marginTop: 12 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 16 },
  tile: { flexGrow: 1, flexBasis: 150, backgroundColor: '#182028', borderColor: '#2a3542', borderWidth: 1, borderRadius: 10, padding: 14 },
  buttons: { flexDirection: 'row', gap: 12, marginTop: 16 },
  secondary: { flex: 1, borderColor: '#5fd4a0', borderWidth: 1, borderRadius: 8, paddingVertical: 14, paddingHorizontal: 8, alignItems: 'center' },
  secondaryText: { color: '#5fd4a0', fontSize: 15, fontWeight: '600', textAlign: 'center' },
  more: { marginTop: 16, alignItems: 'flex-start' },
  chips: { flexDirection: 'row', gap: 8, marginTop: 24 },
  chip: { borderWidth: 1, borderColor: '#2a3542', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10 },
  chipOn: { borderColor: '#5fd4a0' },
  chipText: { color: '#8a99a8', fontSize: 14 },
  chipTextOn: { color: '#5fd4a0', fontSize: 14, fontWeight: '600' },
  records: { marginTop: 28 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#2a3542' },
  info: { flex: 1, gap: 2 },
  panel: { backgroundColor: '#182028', borderColor: '#2a3542', borderWidth: 1, borderRadius: 10, padding: 16, marginTop: 16 },
  label: { color: '#8a99a8', fontSize: 13, marginTop: 16, marginBottom: 6 },
  input: {
    backgroundColor: '#101418',
    borderColor: '#2a3542',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    color: '#e8edf2',
    fontSize: 16,
  },
  primary: { backgroundColor: '#5fd4a0', borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 20 },
  primaryText: { color: '#0b1410', fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.6 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 },
});
