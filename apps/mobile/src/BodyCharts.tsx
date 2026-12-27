import {
  AVERAGE_DAYS,
  axisDays,
  formatCount,
  formatKg,
  kgText,
  lastFilled,
  positionOf,
  readStepsDay,
  readWeightDay,
  showBodyDay,
  showShortDay,
  SOURCE_LABELS,
  sourcesIn,
  speakReadout,
  type Readout,
  type Scale,
  type StepsChart,
  type WeightChart,
} from '@life-rpg/module-corpo';
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';

const HEIGHT = 190;
const PLOT = { top: 18, bottom: 26, left: 48, right: 6 };
const MAX_BAR = 24;
const DASH = { on: 6, off: 4 };
const SOURCE_COLORS = { 'health-connect': '#3fae80', manual: '#5b8fd6', ble: '#c07a3a' } as const;

interface Geometry {
  width: number;
  x(index: number): number;
  y(value: number): number;
  /** Largura reservada a cada dia. */
  band: number;
}

interface FrameProps {
  label: string;
  unit: string;
  readouts: readonly Readout[];
  scale: Scale;
  tick(value: number): string;
  legend?: ReactNode;
  children(geometry: Geometry): ReactNode;
}

/** Moldura comum: leitura do dia, eixos e escolha do dia por toque ou leitor de tela. */
function ChartFrame({ label, unit, readouts, scale, tick, legend, children }: FrameProps) {
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);

  const last = readouts.length - 1;
  const index = Math.min(picked ?? lastFilled(readouts), last);
  const current = readouts[index]!;
  const band = Math.max(width - PLOT.left - PLOT.right, 0) / readouts.length;
  const geometry: Geometry = {
    width,
    band,
    x: (i) => PLOT.left + band * (i + 0.5),
    y: (value) => PLOT.top + (1 - positionOf(value, scale)) * (HEIGHT - PLOT.top - PLOT.bottom),
  };

  const pick = (i: number) => setPicked(Math.max(0, Math.min(last, i)));
  const touch = (e: GestureResponderEvent) => {
    if (band > 0) pick(Math.floor((e.nativeEvent.locationX - PLOT.left) / band));
  };

  return (
    <View style={styles.chart}>
      <Text style={styles.title}>
        {label} <Text style={styles.muted}>({unit})</Text>
      </Text>
      <View style={styles.readout}>
        <Text style={styles.muted}>{showBodyDay(current.day)}</Text>
        {current.lines.length === 0 && <Text style={styles.muted}>Sem dado</Text>}
        {current.lines.map((line, i) => (
          <View key={i} style={styles.item}>
            <View style={line.source ? [styles.key, { backgroundColor: SOURCE_COLORS[line.source] }] : styles.averageKey} />
            <Text style={styles.value}>{line.value}</Text>
            <Text style={styles.muted}>{line.label}</Text>
          </View>
        ))}
      </View>
      <View
        style={styles.plot}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={touch}
        onResponderMove={touch}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${label}, dia a dia`}
        accessibilityValue={{ text: speakReadout(current) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => pick(index + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
      >
        {width > 0 && (
          // Sem receber toque: a posição do toque tem de ser a do gráfico, e não a de uma barra.
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {scale.ticks.map((value) => (
              <View key={value}>
                <View style={[styles.grid, { top: geometry.y(value) }]} />
                <Text style={[styles.axis, styles.tick, { top: geometry.y(value) - 8 }]}>{tick(value)}</Text>
              </View>
            ))}
            <View style={styles.days}>
              {axisDays(readouts.length).map((i) => (
                <Text key={i} style={styles.axis}>{showShortDay(readouts[i]!.day)}</Text>
              ))}
            </View>
            <View style={[styles.cursor, { left: geometry.x(index) }]} />
            {children(geometry)}
          </View>
        )}
      </View>
      <View style={styles.legend}>
        {sourcesIn(readouts).map((source) => (
          <View key={source} style={styles.item}>
            <View style={[styles.key, { backgroundColor: SOURCE_COLORS[source] }]} />
            <Text style={styles.muted}>{SOURCE_LABELS[source]}</Text>
          </View>
        ))}
        {legend}
      </View>
    </View>
  );
}

/** Reta entre dois pontos: uma barra fina girada em torno do próprio centro. */
function Segment({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  const length = Math.hypot(x2 - x1, y2 - y1);
  return (
    <View
      style={[
        styles.segment,
        {
          width: length,
          left: (x1 + x2 - length) / 2,
          top: (y1 + y2) / 2 - 1,
          transform: [{ rotate: `${Math.atan2(y2 - y1, x2 - x1)}rad` }],
        },
      ]}
    />
  );
}

function Dashes({ width, top }: { width: number; top: number }) {
  const count = Math.max(Math.ceil(width / (DASH.on + DASH.off)), 0);
  return (
    <View style={[styles.dashes, { width, top: top - 0.75 }]}>
      {Array.from({ length: count }, (_, i) => <View key={i} style={styles.dash} />)}
    </View>
  );
}

/** Um ponto por pesagem, a média móvel em linha e a meta tracejada. */
export function WeightPlot({ chart, goalKg }: { chart: WeightChart; goalKg: number | null }) {
  if (!chart.scale) return <Text style={[styles.muted, styles.chart]}>Nenhuma pesagem neste período.</Text>;
  return (
    <ChartFrame
      label="Peso"
      unit="kg"
      readouts={chart.days.map(readWeightDay)}
      scale={chart.scale}
      tick={kgText}
      legend={
        <>
          <View style={styles.item}>
            <View style={styles.averageKey} />
            <Text style={styles.muted}>Média de {AVERAGE_DAYS} dias</Text>
          </View>
          {goalKg !== null && (
            <View style={styles.item}>
              <View style={styles.goalKey}>
                <View style={styles.dash} />
                <View style={styles.dash} />
              </View>
              <Text style={styles.muted}>Meta: {formatKg(goalKg)}</Text>
            </View>
          )}
        </>
      }
    >
      {({ x, y, width }) => (
        <>
          {goalKg !== null && <Dashes width={width - PLOT.left - PLOT.right} top={y(goalKg)} />}
          {chart.segments.map(([from, to]) => (
            <Segment
              key={from}
              x1={x(from)}
              y1={y(chart.days[from]!.average!)}
              x2={x(to)}
              y2={y(chart.days[to]!.average!)}
            />
          ))}
          {chart.days.flatMap(({ weights }, i) =>
            weights.map((w) => (
              <View
                key={w.id}
                style={[styles.dot, { left: x(i) - 6, top: y(w.kg) - 6, backgroundColor: SOURCE_COLORS[w.source] }]}
              />
            )),
          )}
        </>
      )}
    </ChartFrame>
  );
}

/** Uma barra por dia com dado; dia sem dado não tem barra. */
export function StepsPlot({ chart }: { chart: StepsChart }) {
  if (!chart.scale) return <Text style={[styles.muted, styles.chart]}>Nenhum total de passos neste período.</Text>;
  return (
    <ChartFrame
      label="Passos por dia"
      unit="passos"
      readouts={chart.days.map(readStepsDay)}
      scale={chart.scale}
      tick={formatCount}
    >
      {({ x, y, band }) => {
        const width = Math.max(Math.min(band - (band < 6 ? 1 : 2), MAX_BAR), 1);
        return chart.days.map(({ day, total }, i) => {
          if (!total) return null;
          // Zero digitado é um total de verdade: fica um traço na base, diferente de não ter dado.
          const height = Math.max(y(0) - y(total.record.count), 2);
          const radius = Math.min(4, width / 2, height);
          return (
            <View
              key={day}
              style={{
                position: 'absolute',
                left: x(i) - width / 2,
                top: y(0) - height,
                width,
                height,
                backgroundColor: SOURCE_COLORS[total.record.source],
                borderTopLeftRadius: radius,
                borderTopRightRadius: radius,
              }}
            />
          );
        });
      }}
    </ChartFrame>
  );
}

const styles = StyleSheet.create({
  chart: { marginTop: 24 },
  title: { color: '#e8edf2', fontSize: 16, fontWeight: '600' },
  muted: { color: '#8a99a8', fontSize: 13, fontWeight: '400' },
  value: { color: '#e8edf2', fontSize: 15, fontWeight: '600' },
  readout: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 14, rowGap: 4, minHeight: 24, marginTop: 6 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  key: { width: 10, height: 10, borderRadius: 3 },
  averageKey: { width: 16, height: 2, backgroundColor: '#e8edf2' },
  goalKey: { flexDirection: 'row', gap: DASH.off },
  plot: { height: HEIGHT, marginTop: 4 },
  grid: { position: 'absolute', left: PLOT.left, right: PLOT.right, height: 1, backgroundColor: '#2a3542' },
  axis: { color: '#8a99a8', fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  tick: { position: 'absolute', left: 0, width: PLOT.left - 8, textAlign: 'right' },
  days: {
    position: 'absolute',
    left: PLOT.left,
    right: PLOT.right,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  cursor: { position: 'absolute', top: PLOT.top, bottom: PLOT.bottom, width: 1, backgroundColor: '#8a99a8', opacity: 0.6 },
  segment: { position: 'absolute', height: 2, borderRadius: 1, backgroundColor: '#e8edf2' },
  dashes: { position: 'absolute', left: PLOT.left, flexDirection: 'row', gap: DASH.off, overflow: 'hidden' },
  dash: { width: DASH.on, height: 1.5, backgroundColor: '#8a99a8' },
  dot: { position: 'absolute', width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#101418' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginTop: 6 },
});
