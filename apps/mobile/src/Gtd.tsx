import { ATTRIBUTES, type LifeEvent } from '@life-rpg/core';
import {
  capture,
  complete,
  CONTEXT_LABELS,
  CONTEXTS,
  describeGtdEvent,
  DESTINATIONS,
  discard,
  draftOf,
  EMPTY_ITEM,
  isOpen,
  isOverdue,
  isQuietEvent,
  isReviewed,
  isStuck,
  LIST_LABELS,
  NOTES_MAX,
  openActions,
  openIn,
  parseReminder,
  REPEAT_LABELS,
  REPEATS,
  reminderParts,
  restore,
  REVIEW_STEPS,
  reviewEvent,
  saveItem,
  TASK_DIFFICULTIES,
  TITLE_MAX,
  type Change,
  type Context,
  type GtdItem,
  type ItemDraft,
  type List,
} from '@life-rpg/module-gtd';
import { toggleWeekly, weeklyQuest } from '@life-rpg/module-missoes';
import { randomUUID } from 'expo-crypto';
import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { LABELS } from './labels';
import { taskSource, tasksIn } from './objectiveSources';
import { applyQuest } from './Quests';
import type { ModuleScreen } from './screens';
import type { LifeRpg } from './useLifeRpg';

const VIEWS = ['inbox', 'next', 'calendar', 'waiting', 'project', 'someday', 'reference'] as const satisfies readonly List[];
type OpenList = (typeof VIEWS)[number];
type ViewId = OpenList | 'review' | 'closed';

const EMPTY_TEXT: Record<OpenList, string> = {
  inbox: 'Caixa de entrada vazia.',
  next: 'Nenhuma próxima ação.',
  calendar: 'Nada na agenda.',
  waiting: 'Você não está esperando ninguém.',
  project: 'Nenhum projeto aberto.',
  someday: 'Nada guardado para algum dia.',
  reference: 'Nenhuma referência guardada.',
};

const showDate = (iso: string) => {
  const { date, time } = reminderParts(iso);
  return `${date} ${time}`;
};
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

type OnChange = (change: Change) => Promise<void>;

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

/** Botão flutuante: um toque abre, outro salva na caixa de entrada. */
export function CaptureButton({ onChange }: { onChange: OnChange }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  function save() {
    try {
      void onChange(capture(text, randomUUID(), new Date()));
      setText('');
      setError(null);
      setOpen(false);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <>
      <Pressable
        style={styles.fab}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Capturar na caixa de entrada"
      >
        <Text style={styles.fabText}>+</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
          <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Fechar" />
          <View style={styles.sheet}>
            <Text style={styles.label}>O que está na sua cabeça?</Text>
            <TextInput
              style={[styles.input, styles.multiline]}
              value={text}
              onChangeText={setText}
              autoFocus
              multiline
              maxLength={NOTES_MAX}
              accessibilityLabel="Texto da captura"
            />
            {error && <Text style={styles.error}>{error}</Text>}
            <Pressable style={styles.primary} onPress={save} accessibilityRole="button">
              <Text style={styles.primaryText}>Salvar</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

interface Props {
  items: readonly GtdItem[];
  events: readonly LifeEvent[];
  /** Tarefas que estão na missão da semana. */
  priorities: ReadonlySet<string>;
  onChange: OnChange;
  /** Lança erro se a missão da semana não puder mudar. */
  onPriority(item: GtdItem): Promise<void>;
  onReview(): Promise<void>;
}

export function Gtd({ items, events, priorities, onChange, onPriority, onReview }: Props) {
  const [view, setView] = useState<ViewId>('inbox');
  const [context, setContext] = useState<Context | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = new Date();
  const reviewed = isReviewed(events, now);

  /** Executa uma ação do módulo; se ela for recusada, mostra o motivo. */
  function act(action: () => Change) {
    try {
      void onChange(action());
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  /** Põe ou tira a tarefa da missão da semana. */
  function prioritize(item: GtdItem) {
    try {
      void onPriority(item);
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  function open(next: ViewId) {
    setView(next);
    setEditing(null);
    setError(null);
  }

  const row = (item: GtdItem) => {
    const inbox = item.list === 'inbox';
    const project = items.find((p) => p.id === item.projectId && isOpen(p));
    const actions = item.list === 'project' ? openActions(items, item.id).length : 0;
    const late = isOverdue(item, now);
    const stuck = item.list === 'project' && isStuck(items, item.id);
    const details = [
      item.context && CONTEXT_LABELS[item.context],
      item.waitingFor && `de ${item.waitingFor}`,
      project && `projeto ${project.title}`,
      item.list === 'project' && (actions === 0 ? 'nenhum item aberto' : `${actions} ${actions === 1 ? 'item aberto' : 'itens abertos'}`),
      item.repeat && REPEAT_LABELS[item.repeat],
    ].filter(Boolean);
    return (
      <View key={item.id}>
        <View style={styles.task}>
          {!inbox && item.list !== 'someday' && item.list !== 'reference' && (
            <Pressable
              style={[styles.check, actions > 0 && styles.disabled]}
              disabled={actions > 0}
              onPress={() => act(() => complete(item, items, new Date()))}
              hitSlop={8}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: false, disabled: actions > 0 }}
              accessibilityLabel={`Concluir ${item.title}`}
            />
          )}
          <Pressable
            style={styles.info}
            onPress={() => setEditing(editing === item.id ? null : item.id)}
            accessibilityRole="button"
            accessibilityLabel={`${inbox ? 'Processar' : 'Editar'} ${item.title}`}
          >
            <Text style={styles.name}>{item.title}</Text>
            {item.notes !== '' && (
              <Text style={styles.muted} numberOfLines={2}>
                {item.notes}
              </Text>
            )}
            {item.remindAt && (
              <Text style={late ? styles.late : styles.muted}>
                {late ? 'atrasado, ' : ''}
                {showDate(item.remindAt)}
              </Text>
            )}
            {details.length > 0 && <Text style={styles.muted}>{details.join(' · ')}</Text>}
            {stuck && <Text style={styles.late}>sem próxima ação</Text>}
          </Pressable>
          {item.list === 'next' && (
            <Pressable
              style={[styles.chip, priorities.has(item.id) && styles.chipOn]}
              onPress={() => prioritize(item)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityState={{ selected: priorities.has(item.id) }}
              accessibilityLabel={`Missão da semana: ${item.title}`}
            >
              <Text style={priorities.has(item.id) ? styles.chipTextOn : styles.chipText}>
                {priorities.has(item.id) ? '✓ Na missão' : '+ Missão'}
              </Text>
            </Pressable>
          )}
        </View>
        {editing === item.id && (
          <ItemForm item={item} items={items} onChange={onChange} onClose={() => setEditing(null)} />
        )}
      </View>
    );
  };

  const list = (name: OpenList) => {
    const all = openIn(items, name, priorities);
    const shown = name === 'next' && context && view === 'next' ? all.filter((i) => i.context === context) : all;
    if (shown.length > 0) return shown.map(row);
    return <Text style={styles.muted}>{all.length > 0 ? 'Nada neste contexto.' : EMPTY_TEXT[name]}</Text>;
  };

  return (
    <View>
      <Text style={styles.section}>TAREFAS</Text>
      <View style={styles.chips}>
        {VIEWS.map((v) => {
          const count = openIn(items, v).length;
          return <Chip key={v} label={count > 0 ? `${LIST_LABELS[v]} (${count})` : LIST_LABELS[v]} on={view === v} onPress={() => open(v)} />;
        })}
        <Chip label={reviewed ? 'Revisão semanal ✓' : 'Revisão semanal'} on={view === 'review'} onPress={() => open('review')} />
        <Chip label="Encerrados" on={view === 'closed'} onPress={() => open('closed')} />
      </View>

      {error && <Text style={styles.error}>{error}</Text>}

      {view === 'next' && (
        <>
          <Text style={styles.label}>Contexto</Text>
          <View style={styles.chips}>
            <Chip label="Todos" on={context === null} onPress={() => setContext(null)} />
            {CONTEXTS.map((c) => (
              <Chip key={c} label={CONTEXT_LABELS[c]} on={context === c} onPress={() => setContext(c)} />
            ))}
          </View>
        </>
      )}

      {view === 'review' ? (
        <Review reviewed={reviewed} inboxCount={openIn(items, 'inbox').length} list={list} onFinish={onReview} />
      ) : view === 'closed' ? (
        <Closed items={items} onRestore={(i) => act(() => restore(i, new Date()))} />
      ) : (
        list(view)
      )}

      {view !== 'review' && view !== 'closed' && view !== 'inbox' &&
        (editing === 'new' ? (
          <ItemForm key={view} item={null} start={view} items={items} onChange={onChange} onClose={() => setEditing(null)} />
        ) : (
          <Pressable style={styles.secondary} onPress={() => setEditing('new')} accessibilityRole="button">
            <Text style={styles.secondaryText}>Adicionar em {LIST_LABELS[view].toLowerCase()}</Text>
          </Pressable>
        ))}
    </View>
  );
}

function Closed({ items, onRestore }: { items: readonly GtdItem[]; onRestore(item: GtdItem): void }) {
  const closed = items
    .filter((i) => !isOpen(i))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, 30);
  if (closed.length === 0) return <Text style={styles.muted}>Nada concluído nem descartado ainda.</Text>;
  return closed.map((i) => (
    <View key={i.id} style={styles.task}>
      <View style={styles.info}>
        <Text style={styles.name}>{i.title}</Text>
        <Text style={styles.muted}>
          {i.list === 'trash' ? 'no lixo' : `concluído em ${showDate(i.completedAt ?? i.updatedAt)}`}
        </Text>
      </View>
      <Pressable
        onPress={() => onRestore(i)}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={`${i.list === 'trash' ? 'Recuperar' : 'Reabrir'} ${i.title}`}
      >
        <Text style={styles.link}>{i.list === 'trash' ? 'Recuperar' : 'Reabrir'}</Text>
      </Pressable>
    </View>
  ));
}

interface ReviewProps {
  reviewed: boolean;
  inboxCount: number;
  list(name: OpenList): ReactNode;
  onFinish(): Promise<void>;
}

function Review({ reviewed, inboxCount, list, onFinish }: ReviewProps) {
  const [index, setIndex] = useState(0);
  const step = REVIEW_STEPS[index];
  if (reviewed) {
    return <Text style={styles.muted}>Revisão desta semana concluída. A próxima abre na segunda-feira.</Text>;
  }
  if (!step) return null;
  const last = index === REVIEW_STEPS.length - 1;
  const blocked = inboxCount > 0 && (step.id === 'inbox' || last);
  return (
    <View>
      <Text style={styles.stepTitle}>{step.title}</Text>
      <Text style={styles.muted}>
        Passo {index + 1} de {REVIEW_STEPS.length}. {step.hint}
      </Text>
      {list(step.id)}
      <Pressable
        style={[styles.primary, blocked && styles.disabled]}
        disabled={blocked}
        onPress={() => (last ? void onFinish() : setIndex(index + 1))}
        accessibilityRole="button"
      >
        <Text style={styles.primaryText}>{last ? 'Concluir revisão (50 XP)' : 'Próximo passo'}</Text>
      </Pressable>
      {blocked && <Text style={[styles.muted, styles.after]}>Falta zerar a caixa de entrada.</Text>}
      {index > 0 && (
        <Pressable style={styles.after} onPress={() => setIndex(index - 1)} hitSlop={12} accessibilityRole="button">
          <Text style={styles.link}>Voltar</Text>
        </Pressable>
      )}
    </View>
  );
}

interface FormProps {
  item: GtdItem | null;
  start?: List;
  items: readonly GtdItem[];
  onChange: OnChange;
  onClose(): void;
}

const DAY_CHIPS = [
  { label: 'Hoje', days: 0 },
  { label: 'Amanhã', days: 1 },
  { label: 'Em 7 dias', days: 7 },
];

function ItemForm({ item, start = 'next', items, onChange, onClose }: FormProps) {
  const inbox = item?.list === 'inbox';
  const [draft, setDraft] = useState<ItemDraft>(() =>
    item ? { ...draftOf(item), list: inbox ? 'next' : item.list } : { ...EMPTY_ITEM, list: start },
  );
  const [initial] = useState(() => (item?.remindAt ? reminderParts(item.remindAt) : { date: '', time: '' }));
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [error, setError] = useState<string | null>(null);
  const change = (part: Partial<ItemDraft>) => setDraft((d) => ({ ...d, ...part }));
  const { list } = draft;
  const projects = openIn(items, 'project').filter((p) => p.id !== item?.id);
  const scored = list === 'next' || list === 'calendar' || list === 'waiting';

  function run(action: () => Change) {
    try {
      void onChange(action());
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  function submit() {
    run(() => {
      const now = new Date();
      const untouched = date === initial.date && time === initial.time;
      const remindAt = untouched ? draft.remindAt : parseReminder(date, time, now);
      const repeat = remindAt === null ? null : draft.repeat;
      return saveItem({ ...draft, remindAt, repeat }, item ?? { id: randomUUID() }, items, now);
    });
  }

  function pickDay(days: number) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    setDate(reminderParts(d.toISOString()).date);
  }

  return (
    <View style={styles.panel}>
      {inbox && (
        <View style={styles.chips}>
          <Chip label="Menos de 2 minutos: já fiz" onPress={() => run(() => complete(item, items, new Date()))} />
          <Chip label="Não serve: lixo" onPress={() => run(() => discard(item, items, new Date()))} />
        </View>
      )}
      <Text style={styles.label}>O que é</Text>
      <TextInput
        style={styles.input}
        value={draft.title}
        onChangeText={(title) => change({ title })}
        maxLength={TITLE_MAX}
        accessibilityLabel="O que é"
      />

      <Text style={styles.label}>Destino</Text>
      <View style={styles.chips}>
        {DESTINATIONS.map((d) => (
          <Chip key={d.value} label={d.label} on={list === d.value} onPress={() => change({ list: d.value })} />
        ))}
      </View>

      {list === 'next' && (
        <>
          <Text style={styles.label}>Contexto</Text>
          <View style={styles.chips}>
            <Chip label="Qualquer lugar" on={draft.context === null} onPress={() => change({ context: null })} />
            {CONTEXTS.map((c) => (
              <Chip key={c} label={CONTEXT_LABELS[c]} on={draft.context === c} onPress={() => change({ context: c })} />
            ))}
          </View>
        </>
      )}

      {list === 'waiting' && (
        <>
          <Text style={styles.label}>Aguardando quem ou o quê</Text>
          <TextInput
            style={styles.input}
            value={draft.waitingFor ?? ''}
            onChangeText={(waitingFor) => change({ waitingFor })}
            maxLength={120}
            accessibilityLabel="Aguardando quem ou o quê"
          />
        </>
      )}

      {list !== 'project' && projects.length > 0 && (
        <>
          <Text style={styles.label}>Projeto</Text>
          <View style={styles.chips}>
            <Chip label="Nenhum" on={draft.projectId === null} onPress={() => change({ projectId: null })} />
            {projects.map((p) => (
              <Chip key={p.id} label={p.title} on={draft.projectId === p.id} onPress={() => change({ projectId: p.id })} />
            ))}
          </View>
        </>
      )}

      <Text style={styles.label}>{list === 'calendar' ? 'Data e hora' : 'Lembrete (opcional)'}</Text>
      <View style={styles.chips}>
        {DAY_CHIPS.map((d) => (
          <Chip key={d.label} label={d.label} onPress={() => pickDay(d.days)} />
        ))}
        {date !== '' && (
          <Chip
            label="Sem data"
            onPress={() => {
              setDate('');
              setTime('');
            }}
          />
        )}
      </View>
      <View style={styles.dateRow}>
        <TextInput
          style={[styles.input, styles.dateInput]}
          value={date}
          onChangeText={setDate}
          placeholder="DD/MM/AAAA"
          placeholderTextColor="#8a99a8"
          keyboardType="numbers-and-punctuation"
          maxLength={10}
          accessibilityLabel="Data do lembrete"
        />
        <TextInput
          style={[styles.input, styles.timeInput]}
          value={time}
          onChangeText={setTime}
          placeholder="09:00"
          placeholderTextColor="#8a99a8"
          keyboardType="numbers-and-punctuation"
          maxLength={5}
          accessibilityLabel="Horário do lembrete"
        />
      </View>
      {date !== '' && list !== 'project' && (
        <View style={[styles.chips, styles.after]}>
          <Chip label="não repete" on={draft.repeat === null} onPress={() => change({ repeat: null })} />
          {REPEATS.map((r) => (
            <Chip key={r} label={REPEAT_LABELS[r]} on={draft.repeat === r} onPress={() => change({ repeat: r })} />
          ))}
        </View>
      )}

      {scored && (
        <>
          <Text style={styles.label}>Dificuldade</Text>
          <View style={styles.chips}>
            {TASK_DIFFICULTIES.map((d) => (
              <Chip key={d.value} label={d.label} on={draft.difficulty === d.value} onPress={() => change({ difficulty: d.value })} />
            ))}
          </View>
          <Text style={styles.label}>Atributo</Text>
          <View style={styles.chips}>
            {ATTRIBUTES.map((a) => (
              <Chip key={a} label={LABELS[a]} on={draft.attribute === a} onPress={() => change({ attribute: a })} />
            ))}
          </View>
        </>
      )}

      <Text style={styles.label}>Notas</Text>
      <TextInput
        style={[styles.input, styles.multiline]}
        value={draft.notes}
        onChangeText={(notes) => change({ notes })}
        multiline
        maxLength={NOTES_MAX}
        accessibilityLabel="Notas"
      />

      {error && <Text style={styles.error}>{error}</Text>}
      <Pressable style={styles.primary} onPress={submit} accessibilityRole="button">
        <Text style={styles.primaryText}>Salvar</Text>
      </Pressable>
      <View style={styles.footer}>
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
          <Text style={styles.link}>Cancelar</Text>
        </Pressable>
        {item && !inbox && (
          <Pressable onPress={() => run(() => discard(item, items, new Date()))} hitSlop={12} accessibilityRole="button">
            <Text style={styles.link}>Mover para o lixo</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { color: '#8a99a8', fontSize: 12, letterSpacing: 1.5, marginTop: 32, marginBottom: 8 },
  stepTitle: { color: '#e8edf2', fontSize: 18, fontWeight: '700', marginTop: 12, marginBottom: 4 },
  muted: { color: '#8a99a8', fontSize: 13 },
  late: { color: '#e0a84a', fontSize: 13 },
  error: { color: '#ff8f8f', fontSize: 14, marginTop: 12 },
  link: { color: '#8a99a8', fontSize: 14, textDecorationLine: 'underline' },
  after: { marginTop: 14 },
  disabled: { opacity: 0.4 },
  task: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#2a3542',
  },
  info: { flex: 1 },
  name: { color: '#e8edf2', fontSize: 16, fontWeight: '600' },
  check: { width: 36, height: 36, borderRadius: 8, borderWidth: 2, borderColor: '#8a99a8' },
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
  multiline: { minHeight: 88, maxHeight: 220, textAlignVertical: 'top' },
  dateRow: { flexDirection: 'row', gap: 8 },
  dateInput: { flex: 1 },
  timeInput: { width: 96 },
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
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 36,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#5fd4a0',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
  },
  fabText: { color: '#0b1410', fontSize: 32, lineHeight: 36, fontWeight: '600' },
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#000000aa' },
  sheet: { backgroundColor: '#182028', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20, paddingBottom: 36 },
});

export const applyGtd = ({ commit }: LifeRpg) => ({ item, events }: Change) => commit('items', item, events);

export const gtdScreen: ModuleScreen = {
  describe: (event, { items }) => describeGtdEvent(event, items),
  isQuiet: isQuietEvent,
  Section({ life }) {
    const { items, quests } = life.data;
    return (
      <Gtd
        items={items}
        events={life.events}
        priorities={tasksIn(weeklyQuest(quests, new Date()))}
        onChange={applyGtd(life)}
        onPriority={(item) => applyQuest(life)(toggleWeekly(taskSource(item), randomUUID(), quests, new Date()))}
        onReview={() => life.record(reviewEvent(new Date()))}
      />
    );
  },
};
