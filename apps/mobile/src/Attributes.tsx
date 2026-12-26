import { ATTRIBUTES, xpHistory, type Attribute, type CharacterSheet, type XpEntry } from '@life-rpg/core';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LABELS } from './labels';

const DAYS_PER_PAGE = 7;

const formatDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('pt-BR', { dateStyle: 'medium', timeZone: 'UTC' });

interface Props {
  sheet: CharacterSheet;
  ledger: readonly XpEntry[];
  /** Nome do evento que gerou o lançamento. */
  describe: (eventId: string) => string;
}

export function Attributes({ sheet, ledger, describe }: Props) {
  const [open, setOpen] = useState<Attribute | null>(null);
  return (
    <>
      <Text style={styles.section}>ATRIBUTOS</Text>
      {ATTRIBUTES.map((a) => {
        const attr = sheet.attributes[a];
        const span = attr.xpIntoLevel + attr.xpToNext;
        const pct = span === 0 ? 100 : Math.round((attr.xpIntoLevel / span) * 100);
        return (
          <View key={a} style={styles.attribute}>
            <Pressable
              onPress={() => setOpen(open === a ? null : a)}
              accessibilityRole="button"
              accessibilityState={{ expanded: open === a }}
              accessibilityLabel={`${LABELS[a]}, nível ${attr.level}: histórico de XP`}
            >
              <View style={styles.row}>
                <Text style={styles.name}>{LABELS[a]}</Text>
                <Text style={styles.text}>Nv {attr.level}</Text>
              </View>
              <View style={styles.bar}>
                <View style={[styles.barFill, { width: `${pct}%` }]} />
              </View>
            </Pressable>
            {open === a && <History attribute={a} totalXp={attr.totalXp} ledger={ledger} describe={describe} />}
          </View>
        );
      })}
    </>
  );
}

function History({ attribute, totalXp, ledger, describe }: Pick<Props, 'ledger' | 'describe'> & { attribute: Attribute; totalXp: number }) {
  const [limit, setLimit] = useState(DAYS_PER_PAGE);
  const days = useMemo(() => xpHistory(ledger, attribute), [ledger, attribute]);

  if (days.length === 0) return <Text style={styles.muted}>Nenhum XP em {LABELS[attribute]} ainda.</Text>;
  return (
    <View style={styles.history}>
      <Text style={styles.muted}>{totalXp} XP no total</Text>
      {days.slice(0, limit).map((d) => (
        <View key={d.day} style={styles.day}>
          <View style={styles.row}>
            <Text style={styles.muted}>{formatDay(d.day)}</Text>
            <Text style={styles.muted}>+{d.total} XP</Text>
          </View>
          {d.entries.map((e) => (
            <View key={`${e.eventId}|${e.rule}`} style={styles.row}>
              <Text style={[styles.text, styles.label]}>{describe(e.eventId)}</Text>
              <Text style={styles.text}>+{e.amount}</Text>
            </View>
          ))}
        </View>
      ))}
      {days.length > limit && (
        <Pressable onPress={() => setLimit(limit + DAYS_PER_PAGE)} accessibilityRole="button" hitSlop={12}>
          <Text style={styles.link}>Mostrar dias anteriores</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { color: '#8a99a8', fontSize: 12, letterSpacing: 1.5, marginTop: 32, marginBottom: 8 },
  attribute: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#2a3542' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
  name: { color: '#e8edf2', fontSize: 15, fontWeight: '600' },
  text: { color: '#e8edf2', fontSize: 15 },
  label: { flex: 1, paddingRight: 12 },
  muted: { color: '#8a99a8', fontSize: 13, marginTop: 4 },
  bar: { height: 8, backgroundColor: '#2a3542', borderRadius: 4, overflow: 'hidden', marginTop: 6 },
  barFill: { height: 8, backgroundColor: '#5fd4a0' },
  history: { marginTop: 8 },
  day: { marginTop: 8 },
  link: { color: '#8a99a8', fontSize: 14, textDecorationLine: 'underline', marginTop: 12 },
});
