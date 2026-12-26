import {
  barPercent,
  budgetMonths,
  categoryLabel,
  closeMonth,
  describeResult,
  draftOfLimits,
  formatCents,
  monthLabel,
  resultXp,
  saveLimits,
  type BudgetLine,
  type BudgetMonth,
  type LimitsDraft,
} from '@life-rpg/module-financas';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { LifeRpg } from './useLifeRpg';

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Link({ label, disabled = false, onPress }: { label: string; disabled?: boolean; onPress(): void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
    >
      <Text style={[styles.link, disabled && styles.disabled]}>{label}</Text>
    </Pressable>
  );
}

/** Orçamento do mês: limites por categoria, barras e fechamento. */
export function Budget({ life }: { life: LifeRpg }) {
  const { expenses, budgets } = life.data;
  // Nulo = mês atual, para a tela virar o mês sozinha se ficar aberta.
  const [chosen, setChosen] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const months = budgetMonths({ expenses, budgets, events: life.events }, new Date());
  const index = months.findIndex((m) => m.month === chosen);
  const at = index < 0 ? months.length - 1 : index;
  const view = months[at]!;
  const isCurrent = at === months.length - 1;
  const waiting = months.filter((m) => m !== view && (m.status === 'ready' || m.status === 'changed'));

  function show(month: BudgetMonth | undefined) {
    setChosen(month === undefined || month === months.at(-1) ? null : month.month);
    setEditing(false);
    setError(null);
  }

  async function close() {
    try {
      setError(null);
      // Histórico lido na hora do toque: um segundo toque já encontra o mês fechado.
      const events = closeMonth(view.month, { expenses, budgets, events: life.history() }, new Date());
      for (const event of events) await life.record(event);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <View>
      <Text style={styles.section}>ORÇAMENTO</Text>
      <Text style={styles.name} accessibilityLiveRegion="polite">{monthLabel(view.month)}</Text>
      <Text style={styles.muted}>Gasto no mês: {formatCents(view.spentCents)}</Text>
      {months.length > 1 && (
        <View style={styles.between}>
          <Link label="Mês anterior" disabled={at === 0} onPress={() => show(months[at - 1])} />
          <Link label="Próximo mês" disabled={isCurrent} onPress={() => show(months[at + 1])} />
        </View>
      )}

      {waiting.map((m) => (
        <View key={m.month} style={styles.notice}>
          <Text style={styles.muted}>
            {m.status === 'ready'
              ? `O orçamento de ${monthLabel(m.month)} pode ser fechado.`
              : `Os gastos de ${monthLabel(m.month)} mudaram depois do fechamento.`}
          </Text>
          <Link label={`Ver ${monthLabel(m.month)}`} onPress={() => show(m)} />
        </View>
      ))}

      <Closing view={view} onClose={close} />
      {error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}

      {isCurrent && editing ? (
        <LimitsForm life={life} onClose={() => setEditing(false)} />
      ) : (
        <>
          {view.result.budgeted === 0 && <Text style={styles.muted}>Nenhuma categoria com limite neste mês.</Text>}
          {view.lines.map((l) => <Line key={l.category} line={l} />)}
          {isCurrent && (
            <Pressable style={styles.secondary} onPress={() => setEditing(true)} accessibilityRole="button">
              <Text style={styles.secondaryText}>
                {view.result.budgeted === 0 ? 'Definir limites' : 'Editar limites'}
              </Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}

function Line({ line }: { line: BudgetLine }) {
  const { spentCents, limitCents } = line;
  const over = limitCents !== null && spentCents > limitCents;
  return (
    <View style={styles.line} accessible>
      <View style={styles.lineHead}>
        <Text style={styles.name}>{categoryLabel(line.category)}</Text>
        <Text style={styles.muted}>
          {formatCents(spentCents)} {limitCents === null ? '· sem limite' : `de ${formatCents(limitCents)}`}
        </Text>
      </View>
      {limitCents !== null && (
        <>
          <View style={styles.bar}>
            <View style={[styles.barFill, over && styles.barOver, { width: `${barPercent(line)}%` }]} />
          </View>
          <Text style={over ? styles.over : styles.muted}>
            {over
              ? `Passou ${formatCents(spentCents - limitCents)} do limite`
              : `Resta ${formatCents(limitCents - spentCents)}`}
          </Text>
        </>
      )}
    </View>
  );
}

function Closing({ view, onClose }: { view: BudgetMonth; onClose(): Promise<void> }) {
  const { status, result, closed } = view;
  if (status === 'current' || status === 'unbudgeted') return null;
  if (status === 'closed') return <Text style={styles.muted}>Mês fechado: {describeResult(closed ?? result)}.</Text>;
  const xp = resultXp(result);
  return (
    <View style={styles.panel}>
      {closed && (
        <Text style={styles.text}>
          Os gastos mudaram depois do fechamento. Resultado registrado: {describeResult(closed)}.
        </Text>
      )}
      <Text style={styles.text}>
        {closed ? 'Resultado agora: ' : ''}
        {describeResult(result)}.{' '}
        {xp > 0 ? `Rende ${xp} XP de Riqueza.` : 'Não rende XP: só um mês com todas dentro do limite rende.'}
      </Text>
      <Pressable style={styles.primary} onPress={() => void onClose()} accessibilityRole="button">
        <Text style={styles.primaryText}>{closed ? 'Refazer fechamento' : `Fechar ${monthLabel(view.month)}`}</Text>
      </Pressable>
    </View>
  );
}

function LimitsForm({ life, onClose }: { life: LifeRpg; onClose(): void }) {
  const [draft, setDraft] = useState<LimitsDraft>(() => draftOfLimits(life.data.budgets, new Date()));
  const [error, setError] = useState<string | null>(null);

  function submit() {
    try {
      for (const budget of saveLimits(draft, life.data.budgets, new Date())) void life.save('budgets', budget);
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.muted}>
        Limite por mês, em reais. Vale deste mês em diante; deixe vazio para não ter limite.
      </Text>
      {Object.entries(draft).map(([category, text]) => (
        <View key={category} style={styles.field}>
          <Text style={styles.fieldLabel}>{categoryLabel(category)}</Text>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={(value) => setDraft((d) => ({ ...d, [category]: value }))}
            placeholder="Sem limite"
            placeholderTextColor="#8a99a8"
            keyboardType="decimal-pad"
            accessibilityLabel={`Limite de ${categoryLabel(category)}, em reais`}
          />
        </View>
      ))}
      {error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
      <Pressable style={styles.primary} onPress={submit} accessibilityRole="button">
        <Text style={styles.primaryText}>Salvar limites</Text>
      </Pressable>
      <View style={styles.between}>
        <Link label="Cancelar" onPress={onClose} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { color: '#8a99a8', fontSize: 12, letterSpacing: 1.5, marginTop: 32, marginBottom: 8 },
  muted: { color: '#8a99a8', fontSize: 13 },
  text: { color: '#e8edf2', fontSize: 15, marginBottom: 6 },
  name: { color: '#e8edf2', fontSize: 16, fontWeight: '600' },
  error: { color: '#ff8f8f', fontSize: 14, marginTop: 12 },
  link: { color: '#8a99a8', fontSize: 14, textDecorationLine: 'underline' },
  disabled: { opacity: 0.4, textDecorationLine: 'none' },
  between: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16, marginBottom: 8 },
  notice: { gap: 8, marginTop: 12, alignItems: 'flex-start' },
  line: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#2a3542', gap: 6 },
  lineHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  bar: { height: 8, backgroundColor: '#2a3542', borderRadius: 4, overflow: 'hidden' },
  barFill: { height: 8, backgroundColor: '#5fd4a0' },
  barOver: { backgroundColor: '#e0a84a' },
  over: { color: '#e0a84a', fontSize: 13 },
  panel: { backgroundColor: '#182028', borderColor: '#2a3542', borderWidth: 1, borderRadius: 10, padding: 16, marginTop: 16 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  fieldLabel: { color: '#e8edf2', fontSize: 15, flex: 1 },
  input: {
    flex: 1,
    backgroundColor: '#101418',
    borderColor: '#2a3542',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#e8edf2',
    fontSize: 16,
  },
  primary: { backgroundColor: '#5fd4a0', borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  primaryText: { color: '#0b1410', fontSize: 16, fontWeight: '600' },
  secondary: { borderColor: '#5fd4a0', borderWidth: 1, borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  secondaryText: { color: '#5fd4a0', fontSize: 16, fontWeight: '600' },
});
