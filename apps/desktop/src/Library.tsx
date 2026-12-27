import {
  addLink, addPdf, checkPdf, createSerialQueue, deletePdf, describeLibraryEvent, displayTitle, extractionState, fileLost, FileNotFoundError,
  isFileMissing, ITEM_KIND_LABELS, ITEM_KINDS, itemDetail, listLibrary, PDF_HEAD_BYTES, pdfUrl, removeItem,
  requestExtraction, sendPdf, TITLE_MAX, titleFromFile,
  type Extraction, type ExtractionState, type ItemKind, type LibraryChange, type LibraryItem, type LocalFailure,
} from '@life-rpg/module-estudos'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { openUrl } from './openUrl.ts'
import type { ModuleScreen } from './screens.ts'
import { supabase } from './supabase.ts'

const PAGE = 8
/** Uma extração por vez neste app; veja `createSerialQueue`. */
const enqueue = createSerialQueue()
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

async function checkFile(file: File) {
  checkPdf(file.size, new Uint8Array(await file.slice(0, PDF_HEAD_BYTES).arrayBuffer()))
}

const putFile = (file: File) => async (url: string) =>
  (await fetch(url, { method: 'PUT', body: file, headers: { 'content-type': 'application/pdf' } })).status

interface Props {
  items: readonly LibraryItem[]
  extractions: readonly Extraction[]
  onChange(change: LibraryChange): Promise<void>
  onSync(): Promise<void>
}

export function Library({ items, extractions, onChange, onSync }: Props) {
  const [adding, setAdding] = useState(false)
  const [shown, setShown] = useState(PAGE)
  /** O que está em andamento em cada material: "Enviando…", "Excluindo…". */
  const [busy, setBusy] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  /** Arquivos cujo envio falhou, para tentar de novo sem escolher outra vez. Somem ao fechar o app. */
  const files = useRef(new Map<string, File>())
  /** Extrações pedidas neste aparelho: a que espera a vez, a em andamento ou a falha que só ele viu. */
  const [attempts, setAttempts] = useState<Record<string, LocalFailure | 'waiting' | 'running'>>({})
  const list = listLibrary(items)
  const results = new Map(extractions.map((e) => [e.id, e]))

  const waiting = list.some((i) => extractionState(i, results.get(i.id), new Date()).kind === 'processing')
  useEffect(() => {
    // Extração pedida em outro aparelho, ou antes de fechar o app: confere até terminar ou vencer o prazo.
    if (!waiting) return
    const timer = setInterval(() => void onSync(), 20_000)
    return () => clearInterval(timer)
  }, [waiting, onSync])

  async function run(item: LibraryItem, label: string, action: () => Promise<void>) {
    setBusy((b) => ({ ...b, [item.id]: label }))
    setErrors(({ [item.id]: _, ...rest }) => rest)
    try {
      await action()
    } catch (e) {
      setErrors((all) => ({ ...all, [item.id]: messageOf(e) }))
    }
    setBusy(({ [item.id]: _, ...rest }) => rest)
  }

  /** Só depois de o material estar no servidor. Uma falha aqui nunca mexe nele. */
  async function extract(item: LibraryItem) {
    if (item.kind === 'video') return
    const attemptId = crypto.randomUUID()
    setAttempts((all) => ({ ...all, [item.id]: 'waiting' }))
    let failure: LocalFailure | null = null
    try {
      await enqueue(() => {
        setAttempts((all) => ({ ...all, [item.id]: 'running' }))
        return requestExtraction(supabase!, item.id, attemptId)
      })
    } catch (e) {
      failure = { attemptId, message: messageOf(e) }
    }
    await onSync()
    setAttempts(({ [item.id]: _, ...rest }) => (failure ? { ...rest, [item.id]: failure } : rest))
  }

  const send = (item: LibraryItem, file: File) =>
    run(item, 'Enviando o arquivo…', async () => {
      await checkFile(file)
      files.current.set(item.id, file)
      const change = await sendPdf(supabase!, item, file.size, putFile(file))
      files.current.delete(item.id)
      void onChange(change).then(() => extract(change.item))
    })

  const open = (item: LibraryItem) =>
    run(item, 'Abrindo…', async () => {
      try {
        await openUrl(item.url ?? (await pdfUrl(supabase!, item.id)))
      } catch (e) {
        if (e instanceof FileNotFoundError) void onChange(fileLost(item, new Date()))
        throw e
      }
    })

  function remove(item: LibraryItem) {
    if (!window.confirm(`Excluir "${item.title}" da biblioteca?${item.kind === 'pdf' ? ' O arquivo será apagado do servidor.' : ''}`)) return
    void run(item, 'Excluindo…', async () => {
      // O arquivo sai primeiro: se falhar, o material continua na lista para tentar de novo.
      if (item.kind === 'pdf') await deletePdf(supabase!, item.id)
      files.current.delete(item.id)
      void onChange(removeItem(item, new Date()))
    })
  }

  return (
    <section>
      <h2>Biblioteca</h2>
      {adding ? (
        <ItemForm onChange={onChange} onSend={send} onLink={extract} onClose={() => setAdding(false)} />
      ) : (
        <div className="actions">
          <button onClick={() => setAdding(true)}>Guardar material</button>
        </div>
      )}

      {list.length === 0 && !adding && <p className="muted">Nenhum material guardado ainda.</p>}
      <ul className="library">
        {list.slice(0, shown).map((item) => {
          const doing = busy[item.id]
          const missing = isFileMissing(item)
          const kept = files.current.get(item.id)
          const extraction = results.get(item.id)
          const title = displayTitle(item, extraction)
          const attempt = attempts[item.id]
          return (
            <li key={item.id}>
              <div className="material">
                <div>
                  <span className="name">{title}</span>
                  <p className="muted">{itemDetail(item)}</p>
                </div>
                {!missing && (
                  <button className="link" disabled={doing !== undefined} aria-label={`Abrir ${title}`} onClick={() => void open(item)}>
                    Abrir
                  </button>
                )}
                <button className="link" disabled={doing !== undefined} aria-label={`Excluir ${title}`} onClick={() => remove(item)}>
                  Excluir
                </button>
              </div>
              {doing && <p className="muted" role="status">{doing}</p>}
              {missing && !doing && (
                <div className="missing">
                  <span className="late">Arquivo não enviado: este PDF ainda não está no servidor.</span>
                  {kept && <button className="link" onClick={() => void send(item, kept)}>Tentar de novo</button>}
                  <label className="link">
                    Escolher o PDF
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      aria-label={`Escolher o PDF de ${item.title}`}
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ''
                        if (file) void send(item, file)
                      }}
                    />
                  </label>
                </div>
              )}
              {errors[item.id] && <p className="error" role="alert">{errors[item.id]}</p>}
              {!missing && (
                <Chapters
                  title={title}
                  pending={typeof attempt === 'string' ? attempt : null}
                  state={extractionState(item, extraction, new Date(), typeof attempt === 'string' ? undefined : attempt)}
                  onExtract={() => void extract(item)}
                />
              )}
            </li>
          )
        })}
      </ul>
      {list.length > shown && (
        <div className="actions spaced">
          <button className="link" onClick={() => setShown(shown + 20)}>Mostrar mais ({list.length - shown})</button>
        </div>
      )}
    </section>
  )
}

interface ChaptersProps {
  title: string
  pending: 'waiting' | 'running' | null
  state: ExtractionState
  onExtract(): void
}

/** Estado da extração e capítulos. Os títulos vêm do material: só entram como texto, nunca como HTML. */
function Chapters({ title, pending, state, onExtract }: ChaptersProps) {
  const failed = state.kind === 'failed'
  return (
    <div className="extraction">
      {pending === 'waiting' ? (
        <p className="muted" role="status">Na fila: uma extração por vez…</p>
      ) : pending === 'running' || state.kind === 'processing' ? (
        <p className="muted" role="status">Extraindo título, capítulos e texto…</p>
      ) : (
        <>
          <p className={failed ? 'late' : 'muted'} role={failed ? 'alert' : undefined}>{state.message}</p>
          {state.action && (
            <button
              className="link"
              aria-label={`${state.action === 'retry' ? 'Tentar de novo a extração de' : 'Extrair capítulos de'} ${title}`}
              onClick={onExtract}
            >
              {state.action === 'retry' ? 'Tentar de novo' : 'Extrair capítulos'}
            </button>
          )}
        </>
      )}
      {state.chapters.length > 0 && (
        <details>
          <summary aria-label={`Ver capítulos de ${title}`}>Ver capítulos</summary>
          <ol>
            {state.chapters.map((chapter, i) => (
              <li key={i} style={{ paddingLeft: (chapter.level - 1) * 16 }}>
                <span>{chapter.title}</span>
                {chapter.page !== null && <span className="muted">p. {chapter.page}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  )
}

interface FormProps {
  onChange(change: LibraryChange): Promise<void>
  onLink(item: LibraryItem): Promise<void>
  onSend(item: LibraryItem, file: File): Promise<void>
  onClose(): void
}

function ItemForm({ onChange, onLink, onSend, onClose }: FormProps) {
  // O id nasce com o formulário: enviar duas vezes grava o mesmo material.
  const [id] = useState(() => crypto.randomUUID())
  const [kind, setKind] = useState<ItemKind>('pdf')
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    try {
      if (kind === 'pdf') {
        if (!file) throw new Error('Escolha o PDF.')
        await checkFile(file)
        const change = addPdf({ title: title.trim() || titleFromFile(file.name), size: file.size }, id, new Date())
        // O cadastro vai antes do arquivo: se o envio falhar, o material fica na lista com o aviso.
        void onChange(change)
        void onSend(change.item, file)
      } else {
        const change = addLink({ kind, title, url }, id, new Date())
        void onChange(change).then(() => onLink(change.item))
      }
      onClose()
    } catch (failure) {
      setError(messageOf(failure))
    }
  }

  return (
    <form className="panel" onSubmit={(e) => void submit(e)} aria-label="Novo material" noValidate>
      <div className="fields">
        <label>
          Tipo
          <select value={kind} onChange={(e) => setKind(e.target.value as ItemKind)}>
            {ITEM_KINDS.map((k) => <option key={k} value={k}>{ITEM_KIND_LABELS[k]}</option>)}
          </select>
        </label>
        {kind === 'pdf' ? (
          <label>
            Arquivo (até 50 MB)
            <input type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
        ) : (
          <label>
            Link
            <input type="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
          </label>
        )}
      </div>
      <label>
        Título (opcional)
        <input
          maxLength={TITLE_MAX}
          placeholder={kind === 'pdf' ? (file ? titleFromFile(file.name) : 'O nome do arquivo') : 'O endereço do link'}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit">Guardar</button>
        <button type="button" className="link" onClick={onClose}>Cancelar</button>
      </div>
    </form>
  )
}

export const libraryScreen: ModuleScreen = {
  describe: (event, { library }) => describeLibraryEvent(event, library),
  Section: ({ life }) => (
    <Library
      items={life.data.library}
      extractions={life.data.extractions}
      onChange={({ item, events }) => life.commit('library', item, events)}
      onSync={life.syncNow}
    />
  ),
}
