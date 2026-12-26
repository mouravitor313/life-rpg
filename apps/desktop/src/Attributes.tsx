import { ATTRIBUTES, xpHistory, type Attribute, type CharacterSheet, type XpEntry } from '@life-rpg/core'
import { useMemo, useState } from 'react'
import { LABELS } from './labels.ts'

const DAYS_PER_PAGE = 14

const formatDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('pt-BR', { dateStyle: 'medium', timeZone: 'UTC' })

interface Props {
  sheet: CharacterSheet
  ledger: readonly XpEntry[]
  /** Nome do evento que gerou o lançamento. */
  describe: (eventId: string) => string
}

export function Attributes({ sheet, ledger, describe }: Props) {
  const [open, setOpen] = useState<Attribute | null>(null)
  return (
    <section>
      <h2>Atributos</h2>
      <ul className="attributes">
        {ATTRIBUTES.map((a) => {
          const attr = sheet.attributes[a]
          const span = attr.xpIntoLevel + attr.xpToNext
          const pct = span === 0 ? 100 : Math.round((attr.xpIntoLevel / span) * 100)
          return (
            <li key={a}>
              <div className="attribute">
                <button
                  className="name"
                  aria-expanded={open === a}
                  aria-label={`${LABELS[a]}: histórico de XP`}
                  onClick={() => setOpen(open === a ? null : a)}
                >
                  {LABELS[a]}
                </button>
                <span className="lvl">Nv {attr.level}</span>
                <div className="bar" role="progressbar" aria-label={LABELS[a]} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                  <div style={{ width: `${pct}%` }} />
                </div>
                <span className="muted xp">{attr.xpToNext > 0 ? `faltam ${attr.xpToNext} XP` : 'máximo'}</span>
              </div>
              {open === a && <History attribute={a} totalXp={attr.totalXp} ledger={ledger} describe={describe} />}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function History({ attribute, totalXp, ledger, describe }: Pick<Props, 'ledger' | 'describe'> & { attribute: Attribute; totalXp: number }) {
  const [limit, setLimit] = useState(DAYS_PER_PAGE)
  const days = useMemo(() => xpHistory(ledger, attribute), [ledger, attribute])

  if (days.length === 0) return <p className="muted history">Nenhum XP em {LABELS[attribute]} ainda.</p>
  return (
    <div className="history">
      <p className="muted">{totalXp} XP no total</p>
      {days.slice(0, limit).map((d) => (
        <div key={d.day}>
          <h4>
            <span>{formatDay(d.day)}</span>
            <span>+{d.total} XP</span>
          </h4>
          <ul>
            {d.entries.map((e) => (
              <li key={`${e.eventId}|${e.rule}`}>
                <span>{describe(e.eventId)}</span>
                <span className="muted">+{e.amount}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {days.length > limit && (
        <button className="link" onClick={() => setLimit(limit + DAYS_PER_PAGE)}>Mostrar dias anteriores</button>
      )}
    </div>
  )
}
