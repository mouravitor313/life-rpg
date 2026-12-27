import {
  AVERAGE_DAYS, axisDays, formatCount, formatKg, kgText, lastFilled, positionOf, readStepsDay, readWeightDay, showBodyDay,
  showShortDay, SOURCE_LABELS, sourcesIn, speakReadout,
  type Readout, type Scale, type StepsChart, type WeightChart,
} from '@life-rpg/module-corpo'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'

const HEIGHT = 190
const PLOT = { top: 18, bottom: 26, left: 52, right: 10 }
const MAX_BAR = 24

interface Geometry {
  width: number
  x(index: number): number
  y(value: number): number
  /** Largura reservada a cada dia. */
  band: number
}

interface FrameProps {
  label: string
  unit: string
  readouts: readonly Readout[]
  scale: Scale
  tick(value: number): string
  legend?: ReactNode
  children(geometry: Geometry): ReactNode
}

/** Moldura comum: leitura do dia, eixos e escolha do dia por mouse ou teclado. */
function ChartFrame({ label, unit, readouts, scale, tick, legend, children }: FrameProps) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0))
    if (box.current) observer.observe(box.current)
    return () => observer.disconnect()
  }, [])

  const last = readouts.length - 1
  const index = Math.min(picked ?? lastFilled(readouts), last)
  const current = readouts[index]!
  const band = Math.max(width - PLOT.left - PLOT.right, 0) / readouts.length
  const geometry: Geometry = {
    width,
    band,
    x: (i) => PLOT.left + band * (i + 0.5),
    y: (value) => PLOT.top + (1 - positionOf(value, scale)) * (HEIGHT - PLOT.top - PLOT.bottom),
  }

  function point(e: PointerEvent<HTMLDivElement>) {
    const at = e.clientX - e.currentTarget.getBoundingClientRect().left - PLOT.left
    if (band > 0) setPicked(Math.max(0, Math.min(last, Math.floor(at / band))))
  }
  function key(e: KeyboardEvent) {
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: last }[e.key]
    if (next === undefined) return
    e.preventDefault()
    setPicked(Math.max(0, Math.min(last, next)))
  }

  return (
    <figure className="chart">
      <figcaption>{label} <span className="muted">({unit})</span></figcaption>
      <div className="readout">
        <span className="muted">{showBodyDay(current.day)}</span>
        {current.lines.length === 0 && <span className="muted">Sem dado</span>}
        {current.lines.map((line, i) => (
          <span key={i}>
            <i className={`key ${line.source ?? 'average'}`} /> <strong>{line.value}</strong> <span className="muted">{line.label}</span>
          </span>
        ))}
      </div>
      <div
        ref={box}
        className="plot"
        role="slider"
        tabIndex={0}
        aria-label={`${label}, dia a dia`}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={index}
        aria-valuetext={speakReadout(current)}
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={() => setPicked(null)}
        onBlur={() => setPicked(null)}
        onKeyDown={key}
      >
        {width > 0 && (
          <svg width={width} height={HEIGHT} aria-hidden="true">
            {scale.ticks.map((value) => (
              <g key={value}>
                <line className="grid" x1={PLOT.left} x2={width - PLOT.right} y1={geometry.y(value)} y2={geometry.y(value)} />
                <text x={PLOT.left - 8} y={geometry.y(value)} dy="0.32em" textAnchor="end">{tick(value)}</text>
              </g>
            ))}
            {axisDays(readouts.length).map((i, at) => (
              <text key={i} x={at === 0 ? PLOT.left : at === 2 ? width - PLOT.right : geometry.x(i)} y={HEIGHT - 6} textAnchor={(['start', 'middle', 'end'] as const)[at]}>
                {showShortDay(readouts[i]!.day)}
              </text>
            ))}
            <line className="cursor" x1={geometry.x(index)} x2={geometry.x(index)} y1={PLOT.top} y2={HEIGHT - PLOT.bottom} />
            {children(geometry)}
          </svg>
        )}
      </div>
      <div className="legend muted">
        {sourcesIn(readouts).map((source) => (
          <span key={source}><i className={`key ${source}`} /> {SOURCE_LABELS[source]}</span>
        ))}
        {legend}
      </div>
    </figure>
  )
}

/** Um ponto por pesagem, a média móvel em linha e a meta tracejada. */
export function WeightPlot({ chart, goalKg }: { chart: WeightChart; goalKg: number | null }) {
  if (!chart.scale) return <p className="muted">Nenhuma pesagem neste período.</p>
  return (
    <ChartFrame
      label="Peso"
      unit="kg"
      readouts={chart.days.map(readWeightDay)}
      scale={chart.scale}
      tick={kgText}
      legend={
        <>
          <span><i className="key average" /> Média de {AVERAGE_DAYS} dias</span>
          {goalKg !== null && <span><i className="key goal" /> Meta: {formatKg(goalKg)}</span>}
        </>
      }
    >
      {({ x, y, width }) => (
        <>
          {goalKg !== null && <line className="goal" x1={PLOT.left} x2={width - PLOT.right} y1={y(goalKg)} y2={y(goalKg)} />}
          {chart.segments.map(([from, to]) => (
            <line key={from} className="average" x1={x(from)} y1={y(chart.days[from]!.average!)} x2={x(to)} y2={y(chart.days[to]!.average!)} />
          ))}
          {chart.days.flatMap(({ weights }, i) =>
            weights.map((w) => <circle key={w.id} className={w.source} cx={x(i)} cy={y(w.kg)} r={4} />),
          )}
        </>
      )}
    </ChartFrame>
  )
}

/** Uma barra por dia com dado; dia sem dado não tem barra. */
export function StepsPlot({ chart }: { chart: StepsChart }) {
  if (!chart.scale) return <p className="muted">Nenhum total de passos neste período.</p>
  return (
    <ChartFrame label="Passos por dia" unit="passos" readouts={chart.days.map(readStepsDay)} scale={chart.scale} tick={formatCount}>
      {({ x, y, band }) => {
        const w = Math.max(Math.min(band - (band < 6 ? 1 : 2), MAX_BAR), 1)
        return chart.days.map(({ day, total }, i) => {
          if (!total) return null
          // Zero digitado é um total de verdade: fica um traço na base, diferente de não ter dado.
          const h = Math.max(y(0) - y(total.record.count), 2)
          const r = Math.min(4, w / 2, h)
          const left = x(i) - w / 2
          return (
            <path
              key={day}
              className={total.record.source}
              d={`M${left} ${y(0)}v${r - h}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`}
            />
          )
        })
      }}
    </ChartFrame>
  )
}
