import {
  addLink,
  addPdf,
  checkPdf,
  createSerialQueue,
  deletePdf,
  describeLibraryEvent,
  displayTitle,
  extractionState,
  fileLost,
  FileNotFoundError,
  isFileMissing,
  ITEM_KIND_LABELS,
  ITEM_KINDS,
  itemDetail,
  listLibrary,
  PDF_HEAD_BYTES,
  pdfUrl,
  removeItem,
  requestExtraction,
  sendPdf,
  TITLE_MAX,
  titleFromFile,
  type Extraction,
  type ExtractionState,
  type ItemKind,
  type LibraryChange,
  type LibraryItem,
  type LocalFailure,
} from '@life-rpg/module-estudos';
import { randomUUID } from 'expo-crypto';
import { getDocumentAsync } from 'expo-document-picker';
import { File, FileMode, UploadType } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ModuleScreen } from './screens';
import { supabase } from './supabase';

const PAGE = 5;
/** Uma extração por vez neste app; veja `createSerialQueue`. */
const enqueue = createSerialQueue();
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface Picked {
  name: string;
  file: File;
}

/** Abre o seletor do Android. A cópia no cache do app continua legível se for preciso tentar de novo. */
async function pickPdf(): Promise<Picked | null> {
  const result = await getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
  const asset = result.assets?.[0];
  return asset ? { name: asset.name, file: new File(asset.uri) } : null;
}

async function checkFile(file: File) {
  const handle = file.open(FileMode.ReadOnly);
  try {
    checkPdf(file.size, await handle.readBytes(Math.min(PDF_HEAD_BYTES, file.size)));
  } finally {
    handle.close();
  }
}

/** Envia direto do disco: um PDF de 50 MB não passa pela memória do JavaScript. */
const putFile = (file: File) => async (url: string) => {
  const { status } = await file.upload(url, {
    httpMethod: 'PUT',
    uploadType: UploadType.BINARY_CONTENT,
    headers: { 'content-type': 'application/pdf' },
  });
  return status;
};

/** Apaga a cópia do cache. Se não der, o Android a limpa quando faltar espaço. */
function discard(file: File | undefined) {
  try {
    file?.delete();
  } catch {
    // Já não existe.
  }
}

interface Props {
  items: readonly LibraryItem[];
  extractions: readonly Extraction[];
  onChange(change: LibraryChange): Promise<void>;
  /** O resultado não importa aqui: a lista se atualiza sozinha. */
  onSync(): Promise<unknown>;
}

export function Library({ items, extractions, onChange, onSync }: Props) {
  const [adding, setAdding] = useState(false);
  const [shown, setShown] = useState(PAGE);
  /** O que está em andamento em cada material: "Enviando…", "Excluindo…". */
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** Arquivos cujo envio falhou, para tentar de novo sem escolher outra vez. Somem ao fechar o app. */
  const files = useRef(new Map<string, File>());
  /** Extrações pedidas neste aparelho: a que espera a vez, a em andamento ou a falha que só ele viu. */
  const [attempts, setAttempts] = useState<Record<string, LocalFailure | 'waiting' | 'running'>>({});
  const list = listLibrary(items);
  const results = new Map(extractions.map((e) => [e.id, e]));

  const waiting = list.some((i) => extractionState(i, results.get(i.id), new Date()).kind === 'processing');
  useEffect(() => {
    // Extração pedida em outro aparelho, ou antes de fechar o app: confere até terminar ou vencer o prazo.
    if (!waiting) return;
    const timer = setInterval(() => void onSync(), 20_000);
    return () => clearInterval(timer);
  }, [waiting, onSync]);

  async function run(item: LibraryItem, label: string, action: () => Promise<void>) {
    setBusy((b) => ({ ...b, [item.id]: label }));
    setErrors(({ [item.id]: _, ...rest }) => rest);
    try {
      await action();
    } catch (e) {
      setErrors((all) => ({ ...all, [item.id]: messageOf(e) }));
    }
    setBusy(({ [item.id]: _, ...rest }) => rest);
  }

  /** Só depois de o material estar no servidor. Uma falha aqui nunca mexe nele. */
  async function extract(item: LibraryItem) {
    if (item.kind === 'video') return;
    const attemptId = randomUUID();
    setAttempts((all) => ({ ...all, [item.id]: 'waiting' }));
    let failure: LocalFailure | null = null;
    try {
      await enqueue(() => {
        setAttempts((all) => ({ ...all, [item.id]: 'running' }));
        return requestExtraction(supabase!, item.id, attemptId);
      });
    } catch (e) {
      failure = { attemptId, message: messageOf(e) };
    }
    await onSync();
    setAttempts(({ [item.id]: _, ...rest }) => (failure ? { ...rest, [item.id]: failure } : rest));
  }

  const send = (item: LibraryItem, file: File) =>
    run(item, 'Enviando o arquivo… Mantenha o app aberto.', async () => {
      await checkFile(file);
      files.current.set(item.id, file);
      const change = await sendPdf(supabase!, item, file.size, putFile(file));
      files.current.delete(item.id);
      discard(file);
      void onChange(change).then(() => extract(change.item));
    });

  const pickAndSend = async (item: LibraryItem) => {
    try {
      const picked = await pickPdf();
      if (picked) await send(item, picked.file);
    } catch (e) {
      setErrors((all) => ({ ...all, [item.id]: messageOf(e) }));
    }
  };

  const open = (item: LibraryItem) =>
    run(item, 'Abrindo…', async () => {
      try {
        await Linking.openURL(item.url ?? (await pdfUrl(supabase!, item.id)));
      } catch (e) {
        if (e instanceof FileNotFoundError) void onChange(fileLost(item, new Date()));
        throw e;
      }
    });

  function remove(item: LibraryItem) {
    const detail = item.kind === 'pdf' ? ' O arquivo será apagado do servidor.' : '';
    Alert.alert('Excluir material', `Excluir "${item.title}" da biblioteca?${detail}`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: () =>
          void run(item, 'Excluindo…', async () => {
            // O arquivo sai primeiro: se falhar, o material continua na lista para tentar de novo.
            if (item.kind === 'pdf') await deletePdf(supabase!, item.id);
            discard(files.current.get(item.id));
            files.current.delete(item.id);
            void onChange(removeItem(item, new Date()));
          }),
      },
    ]);
  }

  return (
    <View>
      <Text style={styles.section}>BIBLIOTECA</Text>
      {adding ? (
        <ItemForm onChange={onChange} onSend={send} onLink={extract} onClose={() => setAdding(false)} />
      ) : (
        <Pressable style={styles.secondary} onPress={() => setAdding(true)} accessibilityRole="button">
          <Text style={styles.secondaryText}>Guardar material</Text>
        </Pressable>
      )}

      {list.length === 0 && !adding && <Text style={styles.empty}>Nenhum material guardado ainda.</Text>}
      {list.slice(0, shown).map((item) => {
        const doing = busy[item.id];
        const missing = isFileMissing(item);
        const kept = files.current.get(item.id);
        const extraction = results.get(item.id);
        const title = displayTitle(item, extraction);
        const attempt = attempts[item.id];
        return (
          <View key={item.id} style={styles.item}>
            <Text style={styles.name}>{title}</Text>
            <Text style={styles.muted}>{itemDetail(item)}</Text>
            {missing && !doing && (
              <Text style={styles.late}>Arquivo não enviado: este PDF ainda não está no servidor.</Text>
            )}
            {errors[item.id] && (
              <Text style={styles.error} accessibilityLiveRegion="polite">
                {errors[item.id]}
              </Text>
            )}
            {doing ? (
              <Text style={styles.muted} accessibilityLiveRegion="polite">
                {doing}
              </Text>
            ) : (
              <View style={styles.actions}>
                {!missing && <Action label="Abrir" title={item.title} onPress={() => void open(item)} />}
                {missing && kept && <Action label="Tentar de novo" title={item.title} onPress={() => void send(item, kept)} />}
                {missing && <Action label="Escolher o PDF" title={item.title} onPress={() => void pickAndSend(item)} />}
                <Action label="Excluir" title={item.title} onPress={() => remove(item)} />
              </View>
            )}
            {!missing && (
              <Chapters
                title={title}
                pending={typeof attempt === 'string' ? attempt : null}
                state={extractionState(item, extraction, new Date(), typeof attempt === 'string' ? undefined : attempt)}
                onExtract={() => void extract(item)}
              />
            )}
          </View>
        );
      })}
      {list.length > shown && (
        <Pressable style={styles.more} onPress={() => setShown(shown + 20)} hitSlop={12} accessibilityRole="button">
          <Text style={styles.link}>Mostrar mais ({list.length - shown})</Text>
        </Pressable>
      )}
    </View>
  );
}

function Action({ label, title, onPress }: { label: string; title: string; onPress(): void }) {
  return (
    <Pressable onPress={onPress} hitSlop={12} accessibilityRole="button" accessibilityLabel={`${label}: ${title}`}>
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

interface ChaptersProps {
  title: string;
  pending: 'waiting' | 'running' | null;
  state: ExtractionState;
  onExtract(): void;
}

/** Estado da extração e capítulos encontrados. */
function Chapters({ title, pending, state, onExtract }: ChaptersProps) {
  const [open, setOpen] = useState(false);
  const waiting =
    pending === 'waiting'
      ? 'Na fila: uma extração por vez…'
      : pending === 'running' || state.kind === 'processing'
        ? 'Extraindo título, capítulos e texto…'
        : null;
  return (
    <View style={styles.extraction}>
      <Text style={!waiting && state.kind === 'failed' ? styles.late : styles.muted} accessibilityLiveRegion="polite">
        {waiting ?? state.message}
      </Text>
      {!waiting && state.action && (
        <Action
          label={state.action === 'retry' ? 'Tentar extrair de novo' : 'Extrair capítulos'}
          title={title}
          onPress={onExtract}
        />
      )}
      {state.chapters.length > 0 && (
        <Action label={open ? 'Esconder capítulos' : 'Ver capítulos'} title={title} onPress={() => setOpen(!open)} />
      )}
      {open &&
        state.chapters.map((chapter, i) => (
          <View key={i} style={[styles.chapter, { paddingLeft: (chapter.level - 1) * 16 }]}>
            <Text style={styles.chapterTitle}>{chapter.title}</Text>
            {chapter.page !== null && <Text style={styles.muted}>p. {chapter.page}</Text>}
          </View>
        ))}
    </View>
  );
}

interface FormProps {
  onLink(item: LibraryItem): Promise<void>;
  onChange(change: LibraryChange): Promise<void>;
  onSend(item: LibraryItem, file: File): Promise<void>;
  onClose(): void;
}

function ItemForm({ onChange, onLink, onSend, onClose }: FormProps) {
  // O id nasce com o formulário: tocar duas vezes em "Guardar" grava o mesmo material.
  const [id] = useState(() => randomUUID());
  const [kind, setKind] = useState<ItemKind>('pdf');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [picked, setPicked] = useState<Picked | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose() {
    setError(null);
    try {
      const next = await pickPdf();
      if (!next) return;
      discard(picked?.file);
      setPicked(next);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  async function submit() {
    try {
      if (kind === 'pdf') {
        if (!picked) throw new Error('Escolha o PDF.');
        await checkFile(picked.file);
        const draft = { title: title.trim() || titleFromFile(picked.name), size: picked.file.size };
        const change = addPdf(draft, id, new Date());
        // O cadastro vai antes do arquivo: se o envio falhar, o material fica na lista com o aviso.
        void onChange(change);
        void onSend(change.item, picked.file);
      } else {
        const change = addLink({ kind, title, url }, id, new Date());
        void onChange(change).then(() => onLink(change.item));
        discard(picked?.file);
      }
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  function cancel() {
    discard(picked?.file);
    onClose();
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.label}>Tipo</Text>
      <View style={styles.chips}>
        {ITEM_KINDS.map((k) => (
          <Pressable
            key={k}
            style={[styles.chip, kind === k && styles.chipOn]}
            onPress={() => setKind(k)}
            accessibilityRole="button"
            accessibilityState={{ selected: kind === k }}
          >
            <Text style={kind === k ? styles.chipTextOn : styles.chipText}>{ITEM_KIND_LABELS[k]}</Text>
          </Pressable>
        ))}
      </View>

      {kind === 'pdf' ? (
        <>
          <Text style={styles.label}>Arquivo (até 50 MB)</Text>
          <Pressable style={styles.file} onPress={() => void choose()} accessibilityRole="button">
            <Text style={styles.secondaryText}>{picked ? picked.name : 'Escolher o PDF'}</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={styles.label}>Link</Text>
          <TextInput
            style={styles.input}
            value={url}
            onChangeText={setUrl}
            placeholder="https://"
            placeholderTextColor="#8a99a8"
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Link"
          />
        </>
      )}

      <Text style={styles.label}>Título (opcional)</Text>
      <TextInput
        style={styles.input}
        value={title}
        onChangeText={setTitle}
        maxLength={TITLE_MAX}
        placeholder={kind === 'pdf' ? 'O nome do arquivo' : 'O endereço do link'}
        placeholderTextColor="#8a99a8"
        accessibilityLabel="Título"
      />

      {error && (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
      <Pressable style={styles.primary} onPress={() => void submit()} accessibilityRole="button">
        <Text style={styles.primaryText}>Guardar</Text>
      </Pressable>
      <Pressable style={styles.more} onPress={cancel} hitSlop={12} accessibilityRole="button">
        <Text style={styles.link}>Cancelar</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { color: '#8a99a8', fontSize: 12, letterSpacing: 1.5, marginTop: 32, marginBottom: 8 },
  muted: { color: '#8a99a8', fontSize: 13 },
  empty: { color: '#8a99a8', fontSize: 13, marginTop: 12 },
  late: { color: '#e0a84a', fontSize: 13 },
  error: { color: '#ff8f8f', fontSize: 14, marginTop: 8 },
  link: { color: '#8a99a8', fontSize: 14, textDecorationLine: 'underline' },
  item: { paddingVertical: 12, gap: 4, borderBottomWidth: 1, borderBottomColor: '#2a3542' },
  name: { color: '#e8edf2', fontSize: 16, fontWeight: '600' },
  extraction: { gap: 8, marginTop: 4, alignItems: 'flex-start' },
  chapter: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, alignSelf: 'stretch' },
  chapterTitle: { color: '#e8edf2', fontSize: 14, flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 24, marginTop: 8 },
  more: { marginTop: 18, alignSelf: 'flex-start' },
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
  file: { borderColor: '#5fd4a0', borderWidth: 1, borderRadius: 8, padding: 12, alignItems: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: '#2a3542', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10 },
  chipOn: { borderColor: '#5fd4a0' },
  chipText: { color: '#8a99a8', fontSize: 14 },
  chipTextOn: { color: '#5fd4a0', fontSize: 14, fontWeight: '600' },
  primary: { backgroundColor: '#5fd4a0', borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 20 },
  primaryText: { color: '#0b1410', fontSize: 16, fontWeight: '600' },
  secondary: { borderColor: '#5fd4a0', borderWidth: 1, borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  secondaryText: { color: '#5fd4a0', fontSize: 16, fontWeight: '600' },
});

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
};
