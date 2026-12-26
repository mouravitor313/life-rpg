import { ATTRIBUTES, type LifeEvent, type QuestKind } from '@life-rpg/core';
import type { Habit } from '@life-rpg/module-habitos';
import {
  abandonQuest,
  closedQuests,
  completeQuest,
  dayOf,
  describeQuestEvent,
  draftOfQuest,
  emptyObjective,
  emptyQuest,
  isQuietQuestEvent,
  KIND_LABELS,
  lastDay,
  MANUAL_KINDS,
  openQuests,
  parentOptions,
  parseDay,
  pickSource,
  saveQuest,
  showDay,
  sourceKey,
  TITLE_MAX,
  toggleObjective,
  viewQuest,
  type ObjectiveDraft,
  type ObjectiveSource,
  type QuestChange,
  type QuestDraft,
  type QuestRecord,
  type QuestView,
} from '@life-rpg/module-missoes';
import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { LABELS } from './labels';
import { objectiveSources } from './objectiveSources';
import type { ModuleScreen } from './screens';
import type { LifeRpg } from './useLifeRpg';

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

type OnChange = (change: QuestChange) => Promise<void>;

function Chip({ label, on = false, onPress }: { label: string; on?: boolean; onPress(): void }) {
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

function Link({ label, onPress }: { label: string; onPress(): void }) {
  return (
    <Pressable onPress={onPress} hitSlop={12} accessibilityRole="button">
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

interface Props {
  quests: readonly QuestRecord[];
  habits: readonly Habit[];
  events: readonly LifeEvent[];
  onChange: OnChange;
}

export function Quests({ quests, habits, events, onChange }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = new Date();
  const views = quests.map((q) => viewQuest(q, quests, events, now));
  const open = openQuests(views);
  const closed = closedQuests(views);
  const sources = objectiveSources(habits);

  /** Executa uma ação do módulo; se ela for recusada, mostra o motivo. */
  function act(action: () => QuestChange) {
    try {
      void onChange(action());
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const form = (quest: QuestRecord | null) => (
    <QuestForm
      key={quest?.id ?? 'new'}
      quest={quest}
      quests={quests}
      sources={sources}
      onChange={onChange}
      onClose={() => setEditing(null)}
    />
  );

  const card = (view: QuestView) => {
    const { quest, status, steps, reward } = view;
    if (editing === quest.id) return form(quest);
    const parent = quests.find((q) => q.id === quest.parentId);
    const totalSteps = steps.done + steps.open;
    const details = [
      KIND_LABELS[quest.kind],
      LABELS[quest.attribute],
      `${reward} XP`,
      parent && `etapa de ${parent.title}`,
      Date.parse(quest.startsAt) > now.getTime() && `começa em ${showDay(dayOf(quest.startsAt))}`,
      quest.endsAt && `até ${showDay(lastDay(quest.endsAt))}`,
    ].filter(Boolean);
    return (
      <View key={quest.id} style={[styles.panel, status === 'ready' && styles.ready]}>
        <Text style={styles.title}>{quest.title}</Text>
        <Text style={styles.muted}>{details.join(' · ')}</Text>
        {quest.objectives.map((o, i) => {
          const progress = view.objectives[i];
          const done = progress?.done ?? false;
          return (
            <View key={o.id} style={styles.objective}>
              {o.eventType === null ? (
                <Pressable
                  style={[styles.check, done && styles.checkDone]}
                  onPress={() => act(() => toggleObjective(view, o.id, new Date()))}
                  hitSlop={8}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: done }}
                  accessibilityLabel={o.title}
                >
                  <Text style={styles.checkMark}>{done ? '✓' : ''}</Text>
                </Pressable>
              ) : (
                <Text style={[styles.count, done && styles.done]}>
                  {progress?.current ?? 0}/{o.target}
                </Text>
              )}
              <Text style={[styles.text, done && styles.done]}>
                {o.title}
                {o.optional ? ' (opcional)' : ''}
              </Text>
            </View>
          );
        })}
        {totalSteps > 0 && (
          <Text style={styles.muted}>
            Etapas concluídas: {steps.done} de {totalSteps}
          </Text>
        )}
        {status === 'ready' && (
          <Pressable style={styles.primary} onPress={() => act(() => completeQuest(view, new Date()))} accessibilityRole="button">
            <Text style={styles.primaryText}>Concluir missão ({reward} XP)</Text>
          </Pressable>
        )}
        <View style={styles.footer}>
          <Link label="Editar" onPress={() => setEditing(quest.id)} />
          {status === 'active' && <Link label="Abandonar" onPress={() => act(() => abandonQuest(view, new Date()))} />}
        </View>
      </View>
    );
  };

  return (
    <View>
      <Text style={styles.section}>MISSÕES</Text>
      {error && <Text style={styles.error}>{error}</Text>}
      {open.length === 0 && editing === null && <Text style={styles.muted}>Nenhuma missão em andamento.</Text>}
      {open.map(card)}

      {editing === 'new' ? (
        form(null)
      ) : (
        <Pressable style={styles.secondary} onPress={() => setEditing('new')} accessibilityRole="button">
          <Text style={styles.secondaryText}>Nova missão</Text>
        </Pressable>
      )}

      {closed.length > 0 && (
        <View style={styles.after}>
          <Link
            label={showClosed ? 'Esconder encerradas' : `Encerradas (${closed.length})`}
            onPress={() => setShowClosed(!showClosed)}
          />
        </View>
      )}
      {showClosed &&
        closed.map(({ quest, status }) =>
          editing === quest.id ? (
            form(quest)
          ) : (
            <View key={quest.id} style={styles.closed}>
              <View style={styles.info}>
                <Text style={styles.name}>{quest.title}</Text>
                <Text style={styles.muted}>
                  {status === 'done'
                    ? `concluída em ${showDay(dayOf(quest.completedAt ?? quest.updatedAt))}`
                    : `encerrada em ${showDay(lastDay(quest.endsAt ?? quest.updatedAt))}, sem concluir`}
                </Text>
              </View>
              {status === 'ended' && <Link label="Retomar" onPress={() => setEditing(quest.id)} />}
            </View>
          ),
        )}
    </View>
  );
}

interface FormProps {
  quest: QuestRecord | null;
  quests: readonly QuestRecord[];
  sources: readonly ObjectiveSource[];
  onChange: OnChange;
  onClose(): void;
}

function QuestForm({ quest, quests, sources, onChange, onClose }: FormProps) {
  const [draft, setDraft] = useState<QuestDraft>(() => (quest ? draftOfQuest(quest) : emptyQuest(randomUUID(), new Date())));
  const [start, setStart] = useState(() => showDay(draft.startDay));
  const [end, setEnd] = useState(() => (draft.endDay === null ? '' : showDay(draft.endDay)));
  const [error, setError] = useState<string | null>(null);
  const change = (part: Partial<QuestDraft>) => setDraft((d) => ({ ...d, ...part }));
  const changeObjective = (id: string, edit: (o: ObjectiveDraft) => ObjectiveDraft) =>
    setDraft((d) => ({ ...d, objectives: d.objectives.map((o) => (o.id === id ? edit(o) : o)) }));
  const parents = parentOptions(quests, quest?.id ?? null, new Date());
  const currentParent = quests.find((q) => q.id === draft.parentId);
  if (currentParent && !parents.includes(currentParent)) parents.push(currentParent);
  const kinds: QuestKind[] = [...MANUAL_KINDS];
  if (!kinds.includes(draft.kind)) kinds.push(draft.kind);

  function submit() {
    try {
      const complete = { ...draft, startDay: parseDay(start) ?? '', endDay: parseDay(end) };
      void onChange(saveQuest(complete, quest ?? { id: randomUUID() }, quests, new Date()));
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.label}>Missão</Text>
      <TextInput
        style={styles.input}
        value={draft.title}
        onChangeText={(title) => change({ title })}
        maxLength={TITLE_MAX}
        accessibilityLabel="Título da missão"
      />

      <Text style={styles.label}>Tipo</Text>
      <View style={styles.chips}>
        {kinds.map((k) => (
          <Chip key={k} label={KIND_LABELS[k]} on={draft.kind === k} onPress={() => change({ kind: k })} />
        ))}
      </View>

      <Text style={styles.label}>Atributo</Text>
      <View style={styles.chips}>
        {ATTRIBUTES.map((a) => (
          <Chip key={a} label={LABELS[a]} on={draft.attribute === a} onPress={() => change({ attribute: a })} />
        ))}
      </View>

      {draft.kind !== 'principal' && parents.length > 0 && (
        <>
          <Text style={styles.label}>Etapa de</Text>
          <View style={styles.chips}>
            <Chip label="Nenhuma" on={draft.parentId === null} onPress={() => change({ parentId: null })} />
            {parents.map((p) => (
              <Chip key={p.id} label={p.title} on={draft.parentId === p.id} onPress={() => change({ parentId: p.id })} />
            ))}
          </View>
        </>
      )}

      <View style={styles.dates}>
        <View style={styles.info}>
          <Text style={styles.label}>Conta a partir de</Text>
          <TextInput
            style={styles.input}
            value={start}
            onChangeText={setStart}
            placeholder="DD/MM/AAAA"
            placeholderTextColor="#8a99a8"
            keyboardType="numbers-and-punctuation"
            maxLength={10}
            accessibilityLabel="Conta a partir de"
          />
        </View>
        <View style={styles.info}>
          <Text style={styles.label}>Prazo (opcional)</Text>
          <TextInput
            style={styles.input}
            value={end}
            onChangeText={setEnd}
            placeholder="DD/MM/AAAA"
            placeholderTextColor="#8a99a8"
            keyboardType="numbers-and-punctuation"
            maxLength={10}
            accessibilityLabel="Prazo"
          />
        </View>
      </View>

      {draft.objectives.map((o, i) => {
        const key = sourceKey(o);
        return (
          <View key={o.id} style={styles.objectiveForm}>
            <Text style={styles.name}>Objetivo {i + 1}</Text>
            <Text style={styles.label}>Como avança</Text>
            <View style={styles.chips}>
              <Chip label="Marcado à mão" on={key === ''} onPress={() => changeObjective(o.id, (old) => pickSource(old, '', sources))} />
              {sources.map((s) => (
                <Chip
                  key={sourceKey(s)}
                  label={s.label}
                  on={key === sourceKey(s)}
                  onPress={() => changeObjective(o.id, (old) => pickSource(old, sourceKey(s), sources))}
                />
              ))}
            </View>
            {o.eventType !== null && (
              <>
                <Text style={styles.label}>Quantas vezes</Text>
                <TextInput
                  style={styles.input}
                  value={o.target === 0 ? '' : String(o.target)}
                  onChangeText={(text) => changeObjective(o.id, (old) => ({ ...old, target: Number(text.replace(/\D/g, '')) }))}
                  keyboardType="number-pad"
                  maxLength={3}
                  accessibilityLabel={`Quantas vezes, objetivo ${i + 1}`}
                />
              </>
            )}
            <Text style={styles.label}>Título do objetivo</Text>
            <TextInput
              style={styles.input}
              value={o.title}
              onChangeText={(title) => changeObjective(o.id, (old) => ({ ...old, title }))}
              maxLength={TITLE_MAX}
              accessibilityLabel={`Título do objetivo ${i + 1}`}
            />
            <View style={[styles.chips, styles.after]}>
              <Chip label="Obrigatório" on={!o.optional} onPress={() => changeObjective(o.id, (old) => ({ ...old, optional: false }))} />
              <Chip label="Opcional (bônus)" on={o.optional} onPress={() => changeObjective(o.id, (old) => ({ ...old, optional: true }))} />
            </View>
            {draft.objectives.length > 1 && (
              <Link
                label={`Remover objetivo ${i + 1}`}
                onPress={() => change({ objectives: draft.objectives.filter((x) => x.id !== o.id) })}
              />
            )}
          </View>
        );
      })}
      <Pressable
        style={styles.secondary}
        onPress={() => change({ objectives: [...draft.objectives, emptyObjective(randomUUID())] })}
        accessibilityRole="button"
      >
        <Text style={styles.secondaryText}>Adicionar objetivo</Text>
      </Pressable>

      {error && <Text style={styles.error}>{error}</Text>}
      <Pressable style={styles.primary} onPress={submit} accessibilityRole="button">
        <Text style={styles.primaryText}>Salvar</Text>
      </Pressable>
      <View style={styles.footer}>
        <Link label="Cancelar" onPress={onClose} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { color: '#8a99a8', fontSize: 12, letterSpacing: 1.5, marginTop: 32, marginBottom: 8 },
  title: { color: '#e8edf2', fontSize: 18, fontWeight: '700', marginBottom: 4 },
  muted: { color: '#8a99a8', fontSize: 13 },
  error: { color: '#ff8f8f', fontSize: 14, marginTop: 12 },
  link: { color: '#8a99a8', fontSize: 14, textDecorationLine: 'underline' },
  after: { marginTop: 14 },
  text: { color: '#e8edf2', fontSize: 15, flex: 1 },
  done: { color: '#5fd4a0' },
  info: { flex: 1 },
  name: { color: '#e8edf2', fontSize: 16, fontWeight: '600' },
  panel: { backgroundColor: '#182028', borderColor: '#2a3542', borderWidth: 1, borderRadius: 10, padding: 16, marginTop: 16 },
  ready: { borderColor: '#5fd4a0' },
  objective: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8 },
  count: { color: '#e8edf2', fontSize: 15, minWidth: 36, textAlign: 'center' },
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
  closed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#2a3542',
  },
  objectiveForm: { borderTopWidth: 1, borderTopColor: '#2a3542', marginTop: 20, paddingTop: 16 },
  dates: { flexDirection: 'row', gap: 8 },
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

export const applyQuest = ({ commit }: LifeRpg) => ({ quest, events }: QuestChange) => commit('quests', quest, events);

export const questsScreen: ModuleScreen = {
  describe: (event, { quests }) => describeQuestEvent(event, quests),
  isQuiet: isQuietQuestEvent,
  Section: ({ life }) => (
    <Quests quests={life.data.quests} habits={life.data.habits} events={life.events} onChange={applyQuest(life)} />
  ),
};
