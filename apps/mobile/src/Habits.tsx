import { ATTRIBUTES, type LifeEvent } from '@life-rpg/core';
import {
  checkEvent,
  checksByHabit,
  describeFrequency,
  describeStreak,
  DIFFICULTIES,
  EMPTY_DRAFT,
  HABIT_CHECKED,
  isDueToday,
  saveDraft,
  setArchived,
  streakOf,
  today,
  uncheckEvent,
  WEEKDAY_LABELS,
  type Frequency,
  type Habit,
  type HabitDraft,
} from '@life-rpg/module-habitos';
import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { LABELS } from './labels';
import type { ModuleScreen } from './screens';
import type { LifeRpg } from './useLifeRpg';

const NO_DAYS: ReadonlySet<string> = new Set();

interface Props {
  habits: readonly Habit[];
  events: readonly LifeEvent[];
  onCheck(habit: Habit): Promise<void>;
  onUncheck(habit: Habit): Promise<void>;
  onSave(habit: Habit): Promise<void>;
}

export function Habits({ habits, events, onCheck, onUncheck, onSave }: Props) {
  const [editing, setEditing] = useState<Habit | 'new' | null>(null);
  const now = today(new Date());
  const checks = checksByHabit(events);
  const daysOf = (h: Habit) => checks.get(h.id) ?? NO_DAYS;

  const active = habits
    .filter((h) => h.archivedAt === null)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const due = active.filter((h) => isDueToday(h.frequency, daysOf(h), now));
  const others = active.filter((h) => !due.includes(h));
  const archived = habits.filter((h) => h.archivedAt !== null);

  const row = (h: Habit) => {
    const days = daysOf(h);
    const done = days.has(now);
    return (
      <View key={h.id} style={styles.habit}>
        <Pressable
          style={[styles.check, done && styles.checkDone]}
          onPress={() => void (done ? onUncheck(h) : onCheck(h))}
          hitSlop={8}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: done }}
          accessibilityLabel={h.name}
          accessibilityHint={done ? 'Desfaz a marcação de hoje' : 'Marca como feito hoje'}
        >
          <Text style={styles.checkMark}>{done ? '✓' : ''}</Text>
        </Pressable>
        <Pressable
          style={styles.info}
          onPress={() => setEditing(h)}
          accessibilityRole="button"
          accessibilityLabel={`Editar ${h.name}`}
        >
          <Text style={styles.name}>{h.name}</Text>
          <Text style={styles.muted}>
            {describeFrequency(h.frequency)}
            {h.reminderTime ? ` · ${h.reminderTime}` : ''}
          </Text>
        </Pressable>
        <Text style={styles.muted}>{describeStreak(streakOf(h.frequency, days, now))}</Text>
      </View>
    );
  };

  return (
    <View>
      <Text style={styles.section}>HÁBITOS DE HOJE</Text>
      {active.length === 0 && editing === null && (
        <Text style={styles.muted}>Nenhum hábito ainda. Crie o primeiro.</Text>
      )}
      {active.length > 0 && due.length === 0 && <Text style={styles.muted}>Nada previsto para hoje.</Text>}
      {due.map(row)}
      {others.length > 0 && <Text style={styles.section}>OUTROS HÁBITOS</Text>}
      {others.map(row)}

      {editing === null ? (
        <Pressable style={styles.secondary} onPress={() => setEditing('new')} accessibilityRole="button">
          <Text style={styles.secondaryText}>Novo hábito</Text>
        </Pressable>
      ) : (
        <HabitForm
          key={editing === 'new' ? 'new' : editing.id}
          habit={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={onSave}
        />
      )}

      {archived.length > 0 && <Text style={styles.section}>ARQUIVADOS</Text>}
      {archived.map((h) => (
        <View key={h.id} style={styles.habit}>
          <Text style={[styles.muted, styles.info]}>{h.name}</Text>
          <Pressable
            onPress={() => void onSave(setArchived(h, false, new Date()))}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={`Reativar ${h.name}`}
          >
            <Text style={styles.link}>Reativar</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const FREQUENCIES: { label: string; start: Frequency }[] = [
  { label: 'Todos os dias', start: { kind: 'daily' } },
  { label: 'Dias da semana', start: { kind: 'weekdays', weekdays: [1, 2, 3, 4, 5] } },
  { label: 'N por semana', start: { kind: 'weekly', times: 3 } },
];

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress(): void }) {
  return (
    <Pressable
      style={[styles.chip, on && styles.chipOn]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
    >
      <Text style={on ? styles.chipTextOn : styles.chipText}>{label}</Text>
    </Pressable>
  );
}

/** Aceita "730", "0730" e "7:30"; o resto segue como está e a validação recusa. */
function parseTime(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const match = /^(\d{1,2}):?(\d{2})$/.exec(trimmed);
  return match ? `${match[1]?.padStart(2, '0')}:${match[2]}` : trimmed;
}

function HabitForm({ habit, onClose, onSave }: { habit: Habit | null; onClose(): void; onSave(h: Habit): Promise<void> }) {
  const [draft, setDraft] = useState<HabitDraft>(() =>
    habit
      ? {
          name: habit.name,
          frequency: habit.frequency,
          reminderTime: habit.reminderTime,
          difficulty: habit.difficulty,
          attribute: habit.attribute,
        }
      : EMPTY_DRAFT,
  );
  const [time, setTime] = useState(habit?.reminderTime ?? '');
  const [error, setError] = useState<string | null>(null);
  const change = (part: Partial<HabitDraft>) => setDraft((d) => ({ ...d, ...part }));
  const { frequency } = draft;

  function submit() {
    try {
      const complete = { ...draft, reminderTime: parseTime(time) };
      void onSave(saveDraft(complete, habit ?? { id: randomUUID() }, new Date()));
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.label}>Nome</Text>
      <TextInput
        style={styles.input}
        value={draft.name}
        onChangeText={(name) => change({ name })}
        maxLength={80}
        accessibilityLabel="Nome do hábito"
      />

      <Text style={styles.label}>Frequência</Text>
      <View style={styles.chips}>
        {FREQUENCIES.map((f) => (
          <Chip
            key={f.label}
            label={f.label}
            on={frequency.kind === f.start.kind}
            onPress={() => change({ frequency: f.start })}
          />
        ))}
      </View>
      {frequency.kind === 'weekdays' && (
        <View style={styles.chips}>
          {WEEKDAY_LABELS.map((label, day) => {
            const on = frequency.weekdays.includes(day);
            const weekdays = on ? frequency.weekdays.filter((d) => d !== day) : [...frequency.weekdays, day];
            return <Chip key={label} label={label} on={on} onPress={() => change({ frequency: { kind: 'weekdays', weekdays } })} />;
          })}
        </View>
      )}
      {frequency.kind === 'weekly' && (
        <View style={styles.chips}>
          {[1, 2, 3, 4, 5, 6, 7].map((times) => (
            <Chip
              key={times}
              label={`${times}×`}
              on={frequency.times === times}
              onPress={() => change({ frequency: { kind: 'weekly', times } })}
            />
          ))}
        </View>
      )}

      <Text style={styles.label}>Dificuldade</Text>
      <View style={styles.chips}>
        {DIFFICULTIES.map((d) => (
          <Chip key={d.value} label={d.label} on={draft.difficulty === d.value} onPress={() => change({ difficulty: d.value })} />
        ))}
      </View>

      <Text style={styles.label}>Atributo</Text>
      <View style={styles.chips}>
        {ATTRIBUTES.map((a) => (
          <Chip key={a} label={LABELS[a]} on={draft.attribute === a} onPress={() => change({ attribute: a })} />
        ))}
      </View>

      <Text style={styles.label}>Lembrete (opcional)</Text>
      <TextInput
        style={styles.input}
        value={time}
        onChangeText={setTime}
        placeholder="07:30"
        placeholderTextColor="#8a99a8"
        keyboardType="numbers-and-punctuation"
        maxLength={5}
        accessibilityLabel="Horário do lembrete"
      />

      {error && <Text style={styles.error}>{error}</Text>}
      <Pressable style={styles.primary} onPress={submit} accessibilityRole="button">
        <Text style={styles.primaryText}>Salvar</Text>
      </Pressable>
      <View style={styles.footer}>
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
          <Text style={styles.link}>Cancelar</Text>
        </Pressable>
        {habit && (
          <Pressable
            onPress={() => {
              void onSave(setArchived(habit, true, new Date()));
              onClose();
            }}
            hitSlop={12}
            accessibilityRole="button"
          >
            <Text style={styles.link}>Arquivar</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { color: '#8a99a8', fontSize: 12, letterSpacing: 1.5, marginTop: 32, marginBottom: 8 },
  muted: { color: '#8a99a8', fontSize: 13 },
  error: { color: '#ff8f8f', fontSize: 14, marginTop: 12 },
  link: { color: '#8a99a8', fontSize: 14, textDecorationLine: 'underline' },
  habit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#2a3542',
  },
  info: { flex: 1 },
  name: { color: '#e8edf2', fontSize: 16, fontWeight: '600' },
  check: {
    width: 36,
    height: 36,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#8a99a8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkDone: { backgroundColor: '#5fd4a0', borderColor: '#5fd4a0' },
  checkMark: { color: '#0b1410', fontSize: 18, fontWeight: '700' },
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  chip: { borderWidth: 1, borderColor: '#2a3542', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10 },
  chipOn: { borderColor: '#5fd4a0' },
  chipText: { color: '#8a99a8', fontSize: 14 },
  chipTextOn: { color: '#5fd4a0', fontSize: 14, fontWeight: '600' },
  primary: { backgroundColor: '#5fd4a0', borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 20 },
  primaryText: { color: '#0b1410', fontSize: 16, fontWeight: '600' },
  secondary: { borderColor: '#5fd4a0', borderWidth: 1, borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  secondaryText: { color: '#5fd4a0', fontSize: 16, fontWeight: '600' },
  footer: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 },
});

export const habitActions = ({ history, record, save }: LifeRpg) => ({
  check: (habit: Habit) => record(checkEvent(habit, new Date(), history())),
  uncheck: async (habit: Habit) => {
    const undo = uncheckEvent(habit, new Date(), history());
    if (undo) await record(undo);
  },
  save: (habit: Habit) => save('habits', habit),
});

export const habitsScreen: ModuleScreen = {
  describe: (event, { habits }) =>
    event.type === HABIT_CHECKED
      ? (habits.find((h) => h.id === event.payload['habitId'])?.name ?? 'Hábito feito')
      : null,
  Section({ life }) {
    const actions = habitActions(life);
    return (
      <Habits
        habits={life.data.habits}
        events={life.events}
        onCheck={actions.check}
        onUncheck={actions.uncheck}
        onSave={actions.save}
      />
    );
  },
};
