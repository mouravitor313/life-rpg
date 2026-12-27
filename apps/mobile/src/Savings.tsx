import {
  describeProgress,
  draftOfDeposit,
  draftOfGoal,
  formatCents,
  goalsProgress,
  GOAL_NAME_MAX,
  parseDay,
  removeDeposit,
  saveDeposit,
  saveGoal,
  SAVINGS_DAILY_CAP,
  SAVINGS_XP,
  setGoalClosed,
  showDay,
  type Deposit,
  type DepositChange,
  type Goal,
  type GoalProgress,
} from '@life-rpg/module-financas';
import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import type { LifeRpg } from './useLifeRpg';

const PAGE = 5;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

type OnDeposit = (change: DepositChange) => void;
type OnGoal = (goal: Goal) => void;

function Link({ label, hint, onPress }: { label: string; hint?: string; onPress(): void }) {
  return (
    <Pressable onPress={onPress} hitSlop={12} accessibilityRole="button" accessibilityLabel={hint ?? label}>
      <Text style={styles.link}>{label}</Text>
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

/** Metas de poupança: progresso, aportes e encerramento. */
export function Savings({ life }: { life: LifeRpg }) {
  const [creating, setCreating] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const all = goalsProgress(life.data.goals, life.data.deposits, new Date());
  const active = all.filter((p) => p.goal.closedAt === null);
  const closed = all.filter((p) => p.goal.closedAt !== null);
  const saveGoalItem: OnGoal = (goal) => void life.save('goals', goal);
  const applyDeposit: OnDeposit = ({ deposit, events }) => void life.commit('deposits', deposit, events);

  return (
    <View>
      <Text style={styles.section}>METAS DE POUPANÇA</Text>
      <Text style={styles.muted}>
        Cada aporte rende {SAVINGS_XP} XP de Riqueza, até {SAVINGS_DAILY_CAP} por dia.
      </Text>
      {creating ? (
        <GoalForm goal={null} onSave={saveGoalItem} onClose={() => setCreating(false)} />
      ) : (
        <Pressable style={styles.secondary} onPress={() => setCreating(true)} accessibilityRole="button">
          <Text style={styles.secondaryText}>Criar meta</Text>
        </Pressable>
      )}
      {active.map((p) => (
        <GoalItem key={p.goal.id} progress={p} onGoal={saveGoalItem} onDeposit={applyDeposit} />
      ))}
      {closed.length > 0 && (
        <View style={styles.more}>
          <Link
            label={showClosed ? 'Esconder metas encerradas' : `Metas encerradas (${closed.length})`}
            onPress={() => setShowClosed(!showClosed)}
          />
        </View>
      )}
      {showClosed &&
        closed.map(({ goal, savedCents }) => (
          <View key={goal.id} style={styles.row}>
            <View style={styles.info}>
              <Text style={styles.name}>{goal.name}</Text>
              <Text style={styles.muted}>
                {formatCents(savedCents)} de {formatCents(goal.targetCents)}
              </Text>
            </View>
            <Link
              label="Reabrir"
              hint={`Reabrir ${goal.name}`}
              onPress={() => saveGoalItem(setGoalClosed(goal, false, new Date()))}
            />
          </View>
        ))}
    </View>
  );
}

function GoalItem({ progress, onGoal, onDeposit }: { progress: GoalProgress; onGoal: OnGoal; onDeposit: OnDeposit }) {
  /** `goal`, `new` ou o id do aporte em edição. */
  const [editing, setEditing] = useState<string | null>(null);
  /** Quantos aportes mostrar; zero = lista fechada. */
  const [shown, setShown] = useState(0);
  const { goal, deposits, savedCents, percent, late } = progress;
  const stop = () => setEditing(null);

  function close() {
    Alert.alert('Encerrar meta', `Encerrar "${goal.name}"? Os aportes e o XP ficam, e dá para reabrir.`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Encerrar', onPress: () => onGoal(setGoalClosed(goal, true, new Date())) },
    ]);
  }

  return (
    <View style={styles.goal}>
      <View accessible style={styles.summary}>
        <View style={styles.head}>
          <Text style={styles.name}>{goal.name}</Text>
          <Text style={styles.muted}>
            {formatCents(savedCents)} de {formatCents(goal.targetCents)} · {percent}%
          </Text>
        </View>
        <View style={styles.bar}>
          <View style={[styles.barFill, { width: `${percent}%` }]} />
        </View>
        <Text style={late ? styles.late : styles.muted}>{describeProgress(progress)}</Text>
      </View>

      {editing === 'goal' && <GoalForm goal={goal} onSave={onGoal} onClose={stop} />}
      {editing === 'new' && <DepositForm goal={goal} deposit={null} onChange={onDeposit} onClose={stop} />}
      {editing !== 'goal' && editing !== 'new' && (
        <>
          <Pressable
            style={styles.secondary}
            onPress={() => setEditing('new')}
            accessibilityRole="button"
            accessibilityLabel={`Registrar aporte em ${goal.name}`}
          >
            <Text style={styles.secondaryText}>Registrar aporte</Text>
          </Pressable>
          <View style={styles.between}>
            <Link label="Editar meta" hint={`Editar meta ${goal.name}`} onPress={() => setEditing('goal')} />
            {deposits.length > 0 && (
              <Link
                label={shown > 0 ? 'Esconder aportes' : `Aportes (${deposits.length})`}
                onPress={() => setShown(shown > 0 ? 0 : PAGE)}
              />
            )}
            <Link label="Encerrar" hint={`Encerrar meta ${goal.name}`} onPress={close} />
          </View>
        </>
      )}

      {deposits.slice(0, shown).map((d) =>
        editing === d.id ? (
          <DepositForm key={d.id} goal={goal} deposit={d} onChange={onDeposit} onClose={stop} />
        ) : (
          <Pressable
            key={d.id}
            style={styles.row}
            onPress={() => setEditing(d.id)}
            accessibilityRole="button"
            accessibilityLabel={`Editar aporte de ${formatCents(d.amountCents)} em ${showDay(d.depositedOn)}`}
          >
            <Text style={[styles.muted, styles.info]}>{showDay(d.depositedOn)}</Text>
            <Text style={styles.amount}>{formatCents(d.amountCents)}</Text>
          </Pressable>
        ),
      )}
      {shown > 0 && deposits.length > shown && (
        <View style={styles.more}>
          <Link label={`Mostrar mais (${deposits.length - shown})`} onPress={() => setShown(shown + 20)} />
        </View>
      )}
    </View>
  );
}

function GoalForm({ goal, onSave, onClose }: { goal: Goal | null; onSave: OnGoal; onClose(): void }) {
  // O id nasce com o formulário: tocar duas vezes em "Criar" grava a mesma meta.
  const [id] = useState(() => goal?.id ?? randomUUID());
  const [start] = useState(() => draftOfGoal(goal));
  const [name, setName] = useState(start.name);
  const [target, setTarget] = useState(start.target);
  const [due, setDue] = useState(() => (start.dueOn === '' ? '' : showDay(start.dueOn)));
  const [error, setError] = useState<string | null>(null);

  function submit() {
    try {
      onSave(saveGoal({ name, target, dueOn: parseDay(due) }, goal ?? { id }, new Date()));
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <View style={styles.panel}>
      <Field label="Nome" value={name} onChangeText={setName} maxLength={GOAL_NAME_MAX} placeholder="Reserva, viagem…" />
      <Field label="Valor-alvo (R$)" value={target} onChangeText={setTarget} placeholder="0,00" keyboardType="decimal-pad" />
      <Field
        label="Prazo"
        value={due}
        onChangeText={setDue}
        placeholder="DD/MM/AAAA"
        keyboardType="numbers-and-punctuation"
        maxLength={10}
      />
      {error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
      <Pressable style={styles.primary} onPress={submit} accessibilityRole="button">
        <Text style={styles.primaryText}>{goal ? 'Salvar meta' : 'Criar'}</Text>
      </Pressable>
      <View style={styles.between}>
        <Link label="Cancelar" onPress={onClose} />
      </View>
    </View>
  );
}

interface DepositFormProps {
  goal: Goal;
  deposit: Deposit | null;
  onChange: OnDeposit;
  onClose(): void;
}

function DepositForm({ goal, deposit, onChange, onClose }: DepositFormProps) {
  // O id nasce com o formulário: tocar duas vezes em "Registrar" grava o mesmo aporte, com um evento só.
  const [id] = useState(() => deposit?.id ?? randomUUID());
  const [start] = useState(() => draftOfDeposit(deposit, new Date()));
  const [amount, setAmount] = useState(start.amount);
  const [day, setDay] = useState(() => showDay(start.depositedOn));
  const [error, setError] = useState<string | null>(null);

  function submit() {
    try {
      onChange(saveDeposit({ amount, depositedOn: parseDay(day) }, deposit ?? { id }, goal, new Date()));
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  function remove(target: Deposit) {
    Alert.alert('Excluir aporte', `Excluir o aporte de ${formatCents(target.amountCents)}? O XP do dia será recalculado.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: () => {
          onChange(removeDeposit(target, new Date()));
          onClose();
        },
      },
    ]);
  }

  return (
    <View style={styles.panel}>
      <Field
        label="Valor (R$)"
        value={amount}
        onChangeText={setAmount}
        placeholder="0,00"
        keyboardType="decimal-pad"
        autoFocus={deposit === null}
      />
      <Field
        label="Dia do aporte"
        value={day}
        onChangeText={setDay}
        placeholder="DD/MM/AAAA"
        keyboardType="numbers-and-punctuation"
        maxLength={10}
      />
      {error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
      <Pressable style={styles.primary} onPress={submit} accessibilityRole="button">
        <Text style={styles.primaryText}>{deposit ? 'Salvar aporte' : 'Registrar'}</Text>
      </Pressable>
      <View style={styles.between}>
        <Link label="Cancelar" onPress={onClose} />
        {deposit && <Link label="Excluir" onPress={() => remove(deposit)} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { color: '#8a99a8', fontSize: 12, letterSpacing: 1.5, marginTop: 32, marginBottom: 8 },
  muted: { color: '#8a99a8', fontSize: 13 },
  name: { color: '#e8edf2', fontSize: 16, fontWeight: '600' },
  amount: { color: '#e8edf2', fontSize: 15, fontVariant: ['tabular-nums'] },
  late: { color: '#e0a84a', fontSize: 13 },
  error: { color: '#ff8f8f', fontSize: 14, marginTop: 12 },
  link: { color: '#8a99a8', fontSize: 14, textDecorationLine: 'underline' },
  goal: { paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: '#2a3542' },
  summary: { gap: 6 },
  head: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  bar: { height: 8, backgroundColor: '#2a3542', borderRadius: 4, overflow: 'hidden' },
  barFill: { height: 8, backgroundColor: '#5fd4a0' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  info: { flex: 1 },
  more: { marginTop: 16, alignItems: 'flex-start' },
  between: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, marginTop: 18 },
  panel: { backgroundColor: '#182028', borderColor: '#2a3542', borderWidth: 1, borderRadius: 10, padding: 16, marginTop: 16 },
  label: { color: '#8a99a8', fontSize: 13, marginTop: 12, marginBottom: 6 },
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
  secondary: { borderColor: '#5fd4a0', borderWidth: 1, borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  secondaryText: { color: '#5fd4a0', fontSize: 16, fontWeight: '600' },
});
