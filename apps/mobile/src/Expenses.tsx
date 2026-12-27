import {
  ACCOUNT_MAX,
  activeAccounts,
  CATEGORIES,
  categoryLabel,
  describeBudgetEvent,
  describeDepositEvent,
  describeExpenseEvent,
  DESCRIPTION_MAX,
  draftOfExpense,
  emptyExpense,
  formatCents,
  listExpenses,
  monthTotal,
  parseDay,
  removeExpense,
  saveExpense,
  showDay,
  today,
  type Account,
  type Expense,
  type ExpenseChange,
  type ExpenseDraft,
} from '@life-rpg/module-financas';
import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Budget } from './Budget';
import { Savings } from './Savings';
import type { ModuleScreen } from './screens';
import type { LifeRpg } from './useLifeRpg';

const PAGE = 5;

type OnChange = (change: ExpenseChange) => Promise<void>;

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

interface Props {
  expenses: readonly Expense[];
  accounts: readonly Account[];
  onChange: OnChange;
}

export function Expenses({ expenses, accounts, onChange }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const list = listExpenses(expenses);
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'Conta não encontrada';

  const form = (expense: Expense | null) => (
    <ExpenseForm
      key={expense?.id ?? 'new'}
      expense={expense}
      expenses={expenses}
      accounts={accounts}
      onChange={onChange}
      onClose={() => setEditing(null)}
    />
  );

  return (
    <View>
      <Text style={styles.section}>GASTOS</Text>
      <Text style={styles.muted}>Este mês: {formatCents(monthTotal(expenses, today(new Date())))}</Text>

      {editing === 'new' ? (
        form(null)
      ) : (
        <Pressable style={styles.secondary} onPress={() => setEditing('new')} accessibilityRole="button">
          <Text style={styles.secondaryText}>Lançar gasto</Text>
        </Pressable>
      )}

      {list.slice(0, shown).map((e) =>
        editing === e.id ? (
          form(e)
        ) : (
          <Pressable
            key={e.id}
            style={styles.row}
            onPress={() => setEditing(e.id)}
            accessibilityRole="button"
            accessibilityLabel={`Editar gasto de ${formatCents(e.amountCents)}, ${e.description || categoryLabel(e.category)}, ${showDay(e.spentOn)}`}
          >
            <View style={styles.info}>
              <Text style={styles.name}>{e.description || categoryLabel(e.category)}</Text>
              <Text style={styles.muted}>
                {[showDay(e.spentOn), e.description && categoryLabel(e.category), accountName(e.accountId)]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            <Text style={styles.amount}>{formatCents(e.amountCents)}</Text>
          </Pressable>
        ),
      )}
      {list.length > shown && (
        <Pressable style={styles.more} onPress={() => setShown(shown + 20)} hitSlop={12} accessibilityRole="button">
          <Text style={styles.link}>Mostrar mais ({list.length - shown})</Text>
        </Pressable>
      )}
    </View>
  );
}

interface FormProps extends Props {
  expense: Expense | null;
  onClose(): void;
}

function ExpenseForm({ expense, expenses, accounts, onChange, onClose }: FormProps) {
  // O id nasce com o formulário: tocar duas vezes em "Lançar" grava o mesmo gasto.
  const [id] = useState(() => expense?.id ?? randomUUID());
  const [draft, setDraft] = useState<ExpenseDraft>(() =>
    expense ? draftOfExpense(expense, randomUUID()) : emptyExpense(randomUUID(), expenses, accounts, new Date()),
  );
  const [day, setDay] = useState(() => showDay(draft.spentOn));
  const [error, setError] = useState<string | null>(null);
  const change = (part: Partial<ExpenseDraft>) => setDraft((d) => ({ ...d, ...part }));
  const options = activeAccounts(accounts);
  const current = accounts.find((a) => a.id === draft.accountId);
  if (current && !options.includes(current)) options.push(current);
  const knownCategory = CATEGORIES.some((c) => c.id === draft.category);

  function submit() {
    try {
      const complete = { ...draft, spentOn: parseDay(day) };
      void onChange(saveExpense(complete, expense ?? { id }, accounts, new Date()));
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function remove(target: Expense) {
    Alert.alert('Excluir gasto', `Excluir o gasto de ${formatCents(target.amountCents)}?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: () => {
          void onChange(removeExpense(target, new Date()));
          onClose();
        },
      },
    ]);
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.label}>Valor (R$)</Text>
      <TextInput
        style={[styles.input, styles.amountInput]}
        value={draft.amount}
        onChangeText={(amount) => change({ amount })}
        placeholder="0,00"
        placeholderTextColor="#8a99a8"
        keyboardType="decimal-pad"
        autoFocus={expense === null}
        accessibilityLabel="Valor em reais"
      />

      <Text style={styles.label}>Categoria</Text>
      <View style={styles.chips}>
        {CATEGORIES.map((c) => (
          <Chip key={c.id} label={c.label} on={draft.category === c.id} onPress={() => change({ category: c.id })} />
        ))}
        {draft.category !== null && !knownCategory && <Chip label={draft.category} on onPress={() => {}} />}
      </View>

      <Text style={styles.label}>Conta</Text>
      <View style={styles.chips}>
        {options.map((a) => (
          <Chip key={a.id} label={a.name} on={draft.accountId === a.id} onPress={() => change({ accountId: a.id })} />
        ))}
        <Chip label="Nova conta" on={draft.accountId === null} onPress={() => change({ accountId: null })} />
      </View>
      {draft.accountId === null && (
        <TextInput
          style={styles.input}
          value={draft.newAccount.name}
          onChangeText={(name) => change({ newAccount: { ...draft.newAccount, name } })}
          placeholder="Banco, cartão, carteira…"
          placeholderTextColor="#8a99a8"
          maxLength={ACCOUNT_MAX}
          accessibilityLabel="Nome da nova conta"
        />
      )}

      <Text style={styles.label}>Dia</Text>
      <TextInput
        style={styles.input}
        value={day}
        onChangeText={setDay}
        placeholder="DD/MM/AAAA"
        placeholderTextColor="#8a99a8"
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        accessibilityLabel="Dia do gasto"
      />

      <Text style={styles.label}>Descrição (opcional)</Text>
      <TextInput
        style={styles.input}
        value={draft.description}
        onChangeText={(description) => change({ description })}
        maxLength={DESCRIPTION_MAX}
        accessibilityLabel="Descrição"
      />

      {error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
      <Pressable style={styles.primary} onPress={submit} accessibilityRole="button">
        <Text style={styles.primaryText}>{expense ? 'Salvar' : 'Lançar'}</Text>
      </Pressable>
      <View style={styles.footer}>
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
          <Text style={styles.link}>Cancelar</Text>
        </Pressable>
        {expense && (
          <Pressable onPress={() => remove(expense)} hitSlop={12} accessibilityRole="button">
            <Text style={styles.link}>Excluir</Text>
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#2a3542',
  },
  info: { flex: 1 },
  name: { color: '#e8edf2', fontSize: 16, fontWeight: '600' },
  amount: { color: '#e8edf2', fontSize: 15, fontVariant: ['tabular-nums'] },
  more: { marginTop: 16, alignSelf: 'flex-start' },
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
  amountInput: { fontSize: 24, fontWeight: '600' },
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

const applyExpense =
  ({ commit, save }: LifeRpg) =>
  async ({ account, expense, events }: ExpenseChange) => {
    await Promise.all([account && save('accounts', account), commit('expenses', expense, events)]);
  };

export const expensesScreen: ModuleScreen = {
  describe: (event, { expenses, deposits, goals }) =>
    describeExpenseEvent(event, expenses) ?? describeBudgetEvent(event) ?? describeDepositEvent(event, deposits, goals),
  Section: ({ life }) => (
    <>
      <Expenses expenses={life.data.expenses} accounts={life.data.accounts} onChange={applyExpense(life)} />
      <Budget life={life} />
      <Savings life={life} />
    </>
  ),
};
