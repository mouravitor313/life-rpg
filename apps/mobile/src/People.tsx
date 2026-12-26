import type { LifeEvent } from '@life-rpg/core';
import {
  DATE_LABEL_MAX,
  DATES_MAX,
  describeLast,
  describePersonEvent,
  doneToday,
  draftOf,
  EMPTY_PERSON,
  historyByPerson,
  HOW_MET_MAX,
  interact,
  INTERACTION_KINDS,
  KIND_LABELS,
  kindLabel,
  NAME_MAX,
  NOTES_MAX,
  savePerson,
  setArchived,
  showDate,
  undoInteraction,
  type HistoryEntry,
  type ImportantDate,
  type Interaction,
  type InteractionKind,
  type Person,
  type PersonDraft,
} from '@life-rpg/module-pessoas';
import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ModuleScreen } from './screens';
import type { LifeRpg } from './useLifeRpg';

/** Interações mostradas no celular; a tela inteira é uma rolagem só. */
const HISTORY_SHOWN = 30;

const showInstant = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

interface Props {
  people: readonly Person[];
  interactions: readonly Interaction[];
  events: readonly LifeEvent[];
  /** Registra a interação de hoje ou, se já houver uma igual, a desfaz. */
  onToggle(person: Person, kind: InteractionKind, done: HistoryEntry | undefined): Promise<void>;
  onSave(person: Person): Promise<void>;
}

export function People({ people, interactions, events, onToggle, onSave }: Props) {
  const [editing, setEditing] = useState<Person | 'new' | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const now = new Date();
  const history = historyByPerson(events, interactions);
  const active = people
    .filter((p) => p.archivedAt === null)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const archived = people.filter((p) => p.archivedAt !== null);

  const row = (p: Person) => {
    const entries = history.get(p.id) ?? [];
    const expanded = open === p.id;
    return (
      <View key={p.id} style={styles.person}>
        <Pressable
          onPress={() => setOpen(expanded ? null : p.id)}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={p.name}
          accessibilityHint="Mostra o histórico"
        >
          <Text style={styles.name}>{p.name}</Text>
          <Text style={styles.muted}>{describeLast(entries, now)}</Text>
        </Pressable>
        <View style={styles.chips}>
          {INTERACTION_KINDS.map((kind) => {
            const done = doneToday(entries, kind, now);
            return (
              <Pressable
                key={kind}
                style={[styles.chip, done && styles.chipOn]}
                onPress={() => void onToggle(p, kind, done)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: done !== undefined }}
                accessibilityLabel={`${KIND_LABELS[kind]} com ${p.name}`}
                accessibilityHint={done ? 'Desfaz o registro de hoje' : 'Registra hoje'}
              >
                <Text style={done ? styles.chipTextOn : styles.chipText}>
                  {done ? '✓ ' : ''}
                  {KIND_LABELS[kind]}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {expanded && <Details person={p} entries={entries} onEdit={() => setEditing(p)} />}
      </View>
    );
  };

  return (
    <View>
      <Text style={styles.section}>PESSOAS</Text>
      {active.length === 0 && editing === null && (
        <Text style={styles.muted}>Ninguém cadastrado ainda. Comece por alguém importante.</Text>
      )}
      {active.map(row)}

      {editing === null ? (
        <Pressable style={styles.secondary} onPress={() => setEditing('new')} accessibilityRole="button">
          <Text style={styles.secondaryText}>Nova pessoa</Text>
        </Pressable>
      ) : (
        <PersonForm
          key={editing === 'new' ? 'new' : editing.id}
          person={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={onSave}
        />
      )}

      {archived.length > 0 && <Text style={styles.section}>PESSOAS ARQUIVADAS</Text>}
      {archived.map((p) => (
        <View key={p.id} style={styles.line}>
          <Text style={[styles.muted, styles.grow]}>{p.name}</Text>
          <Pressable
            onPress={() => void onSave(setArchived(p, false, new Date()))}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={`Reativar ${p.name}`}
          >
            <Text style={styles.link}>Reativar</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

function Details({ person, entries, onEdit }: { person: Person; entries: readonly HistoryEntry[]; onEdit(): void }) {
  return (
    <View style={styles.details}>
      {person.howMet !== '' && <Text style={styles.muted}>Como conheci: {person.howMet}</Text>}
      {person.dates.map((d, i) => (
        <Text key={i} style={styles.muted}>
          {d.label}: {showDate(d.date)}
        </Text>
      ))}
      {person.notes !== '' && <Text style={styles.muted}>{person.notes}</Text>}
      {entries.length === 0 && <Text style={styles.muted}>Nenhuma interação registrada.</Text>}
      {entries.slice(0, HISTORY_SHOWN).map((e) => (
        <View key={e.id} style={styles.line}>
          <Text style={[styles.text, styles.grow]}>{kindLabel(e.kind)}</Text>
          <Text style={styles.muted}>{showInstant(e.occurredAt)}</Text>
        </View>
      ))}
      {entries.length > HISTORY_SHOWN && (
        <Text style={styles.muted}>Mostrando as {HISTORY_SHOWN} mais recentes de {entries.length}.</Text>
      )}
      <Pressable onPress={onEdit} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Editar ${person.name}`}>
        <Text style={styles.link}>Editar</Text>
      </Pressable>
    </View>
  );
}

function PersonForm({ person, onClose, onSave }: { person: Person | null; onClose(): void; onSave(p: Person): Promise<void> }) {
  const [draft, setDraft] = useState<PersonDraft>(() => (person ? draftOf(person) : EMPTY_PERSON));
  const [error, setError] = useState<string | null>(null);
  const change = (part: Partial<PersonDraft>) => setDraft((d) => ({ ...d, ...part }));
  const changeDate = (index: number, part: Partial<ImportantDate>) =>
    change({ dates: draft.dates.map((d, i) => (i === index ? { ...d, ...part } : d)) });

  function submit() {
    try {
      void onSave(savePerson(draft, person ?? { id: randomUUID() }, new Date()));
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.name}>{person ? `Editar ${person.name}` : 'Nova pessoa'}</Text>
      <Text style={styles.label}>Nome</Text>
      <TextInput
        style={styles.input}
        value={draft.name}
        onChangeText={(name) => change({ name })}
        maxLength={NAME_MAX}
        accessibilityLabel="Nome da pessoa"
      />

      <Text style={styles.label}>Como conheci (opcional)</Text>
      <TextInput
        style={styles.input}
        value={draft.howMet}
        onChangeText={(howMet) => change({ howMet })}
        maxLength={HOW_MET_MAX}
        accessibilityLabel="Como conheci"
      />

      <Text style={styles.label}>Datas importantes (o ano é opcional)</Text>
      {draft.dates.map((d, i) => (
        <View key={i} style={styles.date}>
          <TextInput
            style={[styles.input, styles.grow]}
            value={d.label}
            onChangeText={(label) => changeDate(i, { label })}
            placeholder="Aniversário"
            placeholderTextColor="#8a99a8"
            maxLength={DATE_LABEL_MAX}
            accessibilityLabel={`O que é a data ${i + 1}`}
          />
          <TextInput
            style={[styles.input, styles.dateValue]}
            value={d.date}
            onChangeText={(date) => changeDate(i, { date })}
            placeholder="DD/MM"
            placeholderTextColor="#8a99a8"
            keyboardType="numbers-and-punctuation"
            maxLength={10}
            accessibilityLabel={`Dia e mês da data ${i + 1}, com ano opcional`}
          />
          <Pressable
            onPress={() => change({ dates: draft.dates.filter((_, j) => j !== i) })}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={`Remover data ${d.label || i + 1}`}
          >
            <Text style={styles.link}>Tirar</Text>
          </Pressable>
        </View>
      ))}
      {draft.dates.length < DATES_MAX && (
        <Pressable
          onPress={() => change({ dates: [...draft.dates, { label: '', date: '' }] })}
          hitSlop={12}
          accessibilityRole="button"
        >
          <Text style={styles.link}>Adicionar data</Text>
        </Pressable>
      )}

      <Text style={styles.label}>Notas</Text>
      <TextInput
        style={[styles.input, styles.multiline]}
        value={draft.notes}
        onChangeText={(notes) => change({ notes })}
        maxLength={NOTES_MAX}
        multiline
        accessibilityLabel="Notas"
      />

      {error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
      <Pressable style={styles.primary} onPress={submit} accessibilityRole="button">
        <Text style={styles.primaryText}>Salvar</Text>
      </Pressable>
      <View style={styles.footer}>
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
          <Text style={styles.link}>Cancelar</Text>
        </Pressable>
        {person && (
          <Pressable
            onPress={() => {
              void onSave(setArchived(person, true, new Date()));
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
  text: { color: '#e8edf2', fontSize: 15 },
  error: { color: '#ff8f8f', fontSize: 14, marginTop: 12 },
  link: { color: '#8a99a8', fontSize: 14, textDecorationLine: 'underline' },
  grow: { flex: 1 },
  person: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#2a3542' },
  name: { color: '#e8edf2', fontSize: 16, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  chip: { borderWidth: 1, borderColor: '#2a3542', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 12 },
  chipOn: { borderColor: '#5fd4a0' },
  chipText: { color: '#8a99a8', fontSize: 14 },
  chipTextOn: { color: '#5fd4a0', fontSize: 14, fontWeight: '600' },
  details: { marginTop: 12, gap: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 6 },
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
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  date: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  dateValue: { width: 118 },
  primary: { backgroundColor: '#5fd4a0', borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 20 },
  primaryText: { color: '#0b1410', fontSize: 16, fontWeight: '600' },
  secondary: { borderColor: '#5fd4a0', borderWidth: 1, borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  secondaryText: { color: '#5fd4a0', fontSize: 16, fontWeight: '600' },
  footer: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 },
});

export const personActions = ({ history, record, save, commit }: LifeRpg) => ({
  toggle: (person: Person, kind: InteractionKind, done: HistoryEntry | undefined) => {
    if (done) return record(undoInteraction(person.id, done.id, new Date()));
    const { item, events } = interact(person.id, kind, new Date(), history());
    return commit('interactions', item, events);
  },
  save: (person: Person) => save('people', person),
});

export const peopleScreen: ModuleScreen = {
  describe: (event, { people, interactions }) => describePersonEvent(event, people, interactions),
  Section({ life }) {
    const actions = personActions(life);
    return (
      <People
        people={life.data.people}
        interactions={life.data.interactions}
        events={life.events}
        onToggle={actions.toggle}
        onSave={actions.save}
      />
    );
  },
};
