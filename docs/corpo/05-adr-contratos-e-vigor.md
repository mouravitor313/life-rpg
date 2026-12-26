# ADR — Contratos, dados de saúde e Vigor do módulo `corpo`

Aceito em 26/12/2026, na issue `[C01]`. Vale para `[C02]` a `[C12]`. Onde os documentos 01 a 04 divergirem, este vence.

## Decisões

1. **Medição fica em tabela; evento só diz que algo aconteceu.** `events` não aceita alteração nem exclusão. Por isso peso, total de passos, cargas e refeições ficam em tabelas `corpo_*`, e nenhum valor desses vai no evento. É o mesmo critério usado para o Spotify.
2. **Nenhuma regra conhece o peso.** O motor de XP só recebe o evento, que não traz o valor. Premiar perda de peso fica impossível pelo contrato, não só proibido.
3. **Ids determinísticos** para tudo o que vem de fora ou é derivado. Reimportar grava a mesma linha e o mesmo evento.
4. **Exclusão vira marca**, com os valores apagados. A marca impede que a reimportação traga o registro de volta.
5. **O núcleo não muda.** `corpo` usa `defineModule`, `payload.undoes`, `dailyCap`, `createEventStore` e `createTableStore` como já são.

## Eventos

`module` é sempre `corpo`. Os nomes de `docs/user-stories.md` foram mantidos.

| Tipo | Payload | Chave do id | `occurredAt` | `source` |
|---|---|---|---|---|
| `weight.logged` | `{ recordId }` | `recordId` | horário da pesagem | `manual`, `health-connect` ou `import` (BLE) |
| `steps.daily` | `{ day, milestone }` | `day`, `milestone` | hoje: hora da leitura; dia passado: `<day>T15:00:00Z` | `health-connect` ou `manual` |
| `walk.completed` | `{ recordId }` | `recordId` | fim da caminhada | `health-connect` ou `manual` |
| `workout.completed` | `{ recordId }` | `recordId` | fim do treino | `manual` |
| `meal.logged` | `{ recordId }` | `recordId` | horário da refeição | `manual` |
| `body.event-voided` | `{ undoes }` | id do evento anulado | agora | `system` |

```ts
const RecordRef = z.object({ recordId: z.uuid() })

const STEP_MILESTONES = [4000, 8000, 12000] as const

const events = {
  'weight.logged': RecordRef,
  'steps.daily': z.object({
    day: z.iso.date(),
    milestone: z.union([z.literal(4000), z.literal(8000), z.literal(12000)]),
  }),
  'walk.completed': RecordRef,
  'workout.completed': RecordRef,
  'meal.logged': RecordRef,
  'body.event-voided': z.object({ undoes: z.uuid() }),
}
```

- **Passos:** há um evento por marco atingido no dia, não um por leitura. Um dia com 9.000 passos tem dois eventos (4.000 e 8.000). Dia abaixo de 4.000 fica só na tabela.
- **Caminhada:** só gera evento com 10 minutos ou mais.
- **`15:00Z`** é meio-dia em São Paulo (13h se houver horário de verão), então o evento cai sempre no dia certo do teto.
- **`body.event-voided`** é o único tipo de anulação do módulo. O núcleo já ignora o evento anulado e retira o XP.

### Ids

```ts
recordId = uuid(`${ownerId}|${kind}|${source}|${externalId}`)          // peso, caminhada
recordId = uuid(`${ownerId}|steps|${source}|${day}|${timeZone}`)       // passos do dia
eventId  = uuid(`${ownerId}|${type}|${key}|${attempt}`)
voidId   = uuid(`${ownerId}|body.event-voided|${undoneEventId}`)
```

- `uuid` é o hash de 128 bits em formato UUID v8 já usado em `gtdEvent` (`packages/modules/gtd/src/manifest.ts`). Um módulo não importa outro: `[C02]` cria a sua cópia em `corpo`, sem alterar a do `gtd`.
- `ownerId` é o id do usuário da sessão, passado pelo app. Ele entra na chave porque o `id` é chave primária da tabela inteira: sem ele, duas contas com o mesmo dia colidiriam.
- `externalId` é o `metadata.id` do Health Connect. O app de origem não entra na chave, porque o aviso de exclusão do Health Connect traz só o id.
- **Registro manual** usa um UUID aleatório, gerado quando o formulário abre. Tocar duas vezes em salvar não duplica. A exceção é o total manual de passos, que usa a chave do dia.
- `attempt` começa em 0 e é o primeiro cujo evento ainda não foi anulado, como em `checkId` de `habitos`. Precisa do histórico completo (`store.events()`), não do que passou por `effectiveEvents`.

## Registros

Toda fonte vira esta entrada, validada por Zod (`[C02]`):

```ts
type RecordSource = 'manual' | 'health-connect' | 'ble'

interface RecordBase {
  id: string                  // recordId
  source: RecordSource
  externalId: string | null   // nulo no manual
  sourceApp: string | null    // pacote de origem, só para mostrar
  basis: 'measured' | 'estimated'
  correctedAt: string | null  // correção feita por você
  deletedAt: string | null
  updatedAt: string
}
interface WeightRecord extends RecordBase {
  measuredAt: string | null; kg: number | null
  revisions: { measuredAt: string; kg: number; replacedAt: string }[]
}
interface StepsRecord extends RecordBase {
  day: string; timeZone: string; count: number | null; readAt: string | null
  revisions: { count: number; replacedAt: string }[]
}
interface WalkRecord extends RecordBase {
  startedAt: string | null; endedAt: string | null
  revisions: { startedAt: string; endedAt: string; replacedAt: string }[]
}
interface BodySettings {
  id: string                          // uuid(`${ownerId}|settings`)
  weightGoalKg: number | null         // só a linha de meta do gráfico
  healthConnectSince: string | null   // consentimento; nulo = não importar
  updatedAt: string
}
```

- Valor nulo só existe em registro excluído. Fora disso, dado ausente é **ausência de linha**, nunca zero. Total de passos igual a zero no Health Connect é tratado como ausente.
- Unidades guardadas: kg, passos, horários ISO com fuso. A conversão acontece na entrada.
- O dia é sempre `localDay(…, DEFAULT_TIME_ZONE)`, o fuso do app inteiro, mesmo em viagem. A coluna `timeZone` registra qual foi usado.
- Treino (`[C07]`) e refeição (`[C08]`) seguem `RecordBase`. As colunas próprias são definidas nessas issues; nota da refeição, calorias, cargas e repetições ficam na tabela.
- Composição corporal fica fora até `[C10]` mostrar quais campos existem.

| Tabela | Criada em |
|---|---|
| `corpo_weights`, `corpo_steps`, `corpo_settings` | `[C03]` |
| tabelas de treino | `[C07]` |
| `corpo_meals` | `[C08]` |
| `corpo_walks` | issue de caminhadas, ainda não criada (veja "Lacuna") |

### Mais de uma fonte

- **Passos:** vale um total por dia. O manual vence o Health Connect; os dois nunca são somados.
- **Peso:** duas pesagens iguais são legítimas e ficam as duas. Nada é unido por valor.
- **BLE (`[C11]`):** com a balança direta ligada, o app deixa de importar do Health Connect o peso publicado pelo app da balança. É escolha de fonte, não comparação de valores.

## Revisão, exclusão e retenção

**Correção sua.** Atualiza a mesma linha, guarda o valor anterior em `revisions` e preenche `correctedAt`. Daí em diante a importação não altera mais a linha.

**Mudança na origem.** Se o conteúdo é igual, não grava nada. Se mudou, atualiza a linha e guarda o anterior em `revisions`. Em passos, o total é **substituído, nunca somado**, e só vai para `revisions` se a leitura anterior já era de um dia encerrado; o total de hoje muda a toda hora.

**Efeito nos eventos.** A correção só gera evento quando muda o que conta:

| Mudança | Eventos |
|---|---|
| Valor do peso | nenhum |
| Horário, no mesmo dia | nenhum |
| Horário, para outro dia | anula o antigo e cria outro |
| Passos sobem e cruzam um marco | cria o marco |
| Passos descem abaixo de um marco | anula o marco |
| Caminhada cai para menos de 10 min | anula |
| Registro excluído | anula o evento dele |

**Exclusão de um registro**, por você ou pela origem: preenche `deletedAt`, apaga os valores e o `revisions`, e mantém id, fonte e, em passos, o dia. A importação não ressuscita registro excluído. Só um aviso explícito de exclusão do Health Connect exclui; sumir da leitura não basta, porque pode ser permissão ou falha.

**Retenção.** Os registros ficam até você apagar; não há expiração automática. Não se guarda a resposta bruta do Health Connect nem identificador de aparelho, e nenhum valor vai para log ou mensagem de erro.

**Consentimento e revogação.** A tela de `[C04]` avisa, antes de pedir a permissão, que os dados vão para a sua conta no Supabase. Aceitar grava `healthConnectSince`. Revogar a permissão interrompe as leituras e não apaga nada. Desconectar no app volta `healthConnectSince` para nulo.

**Apagar os dados do Corpo.** Apaga de fato as linhas das tabelas `corpo_*` no servidor e limpa o cache e a fila locais. Como `corpo_settings` vai junto, nada é reimportado sem novo consentimento. Os eventos e o XP permanecem, sem nenhuma medida: dizem só que houve pesagem, treino ou refeição naquele horário e quais marcos de passos foram atingidos. Apagar também esses eventos só é possível no painel do Supabase. Sincronize o outro aparelho antes: uma edição parada na fila dele seria reenviada.

## Vigor

Todas as regras são de Vigor e ficam no manifesto do módulo (`[C09]`).

| Regra | Evento | XP | Teto por dia |
|---|---|---|---|
| `treino` | `workout.completed` | 40 | 40 |
| `caminhada` | `walk.completed` | 20 | 20 |
| `passos` | `steps.daily` | 10 por marco | 30 |
| `refeicao` | `meal.logged` | 5 | 15 |
| `pesagem` | `weight.logged` | 5 | 5 |

O máximo é 110 por dia, perto do teto de 100 que os hábitos têm em cada atributo. O treino mantém os 40 XP do módulo `demo`.

- **Pesagem rende por ter sido registrada**, com o mesmo XP para qualquer valor, subindo ou descendo. A meta de peso não gera evento, XP, missão automática nem medalha.
- Nota da refeição, calorias, carga e volume não mudam o XP. Premiá-los seria premiar o número digitado.
- Passar do teto não perde nada: o registro e o evento existem e contam para missões.
- Passos e caminhada podem contar o mesmo passeio. É aceito; os tetos limitam o efeito.
- **Histórico importado não rende XP.** O Health Connect entrega até 30 dias anteriores à permissão. Eles entram nas tabelas, mas a importação só gera evento a partir do dia de `healthConnectSince`. Isso evita vários níveis de Vigor de uma vez e é reversível: com ids determinísticos, os eventos podem ser criados depois.

Os números são ponto de partida e podem mudar em `[A06]`, porque o ledger é recalculável.

**Missões.** Fontes para `objectiveSources.ts` dos dois apps: treino, caminhada, refeição registrada, pesagem registrada e "Dia com 4.000 / 8.000 / 12.000 passos" (`match: { milestone: 8000 }`). Não há fonte de valor de peso.

## Pontos de integração

Conferidos no código em 26/12/2026.

| Onde | O que existe | Como `corpo` usa |
|---|---|---|
| `packages/core/src/module.ts` | `defineModule`, `createRegistry` | manifesto; tipo de evento é único entre módulos |
| `packages/core/src/events.ts` | `EVENT_SOURCES`, `effectiveEvents` | `health-connect` já existe; BLE usa `import`, sem mudar o núcleo nem o `check` do banco |
| `packages/core/src/xp.ts` | `scoreEvents`, `localDay`, `DEFAULT_TIME_ZONE` | teto por regra e dia de `occurredAt`; não há teto por módulo |
| `packages/data/src/store.ts` | `record(...eventos)` | grava local antes da rede; tudo ou nada na validação; recalcula o ledger ao anular |
| `packages/data/src/table.ts` | `createTableStore`, `TableSpec` | uma loja por tabela; a última escrita vence |
| `apps/*/src/useLifeRpg.ts` | `commit(save, eventos)` | grava linha e eventos juntos e descarta evento já conhecido. A `[N03]` está generalizando este arquivo |
| `apps/*/src/modules.config.ts` | `registry` | acrescentar `corpo` nos dois apps |

**Função central do módulo**, pura, usada por importação, registro manual, correção e exclusão:

```ts
/** Eventos que faltam criar ou anular para este registro. Vazio se já está certo. */
eventsFor(record, history: readonly LifeEvent[], ctx: { ownerId: string; since: string | null; now: Date }): LifeEvent[]
```

- Quem chama é **quem gravou o registro**, na mesma ação, e só para ele. Não rode sobre a tabela inteira ao abrir: um cache desatualizado anularia eventos certos do outro aparelho.
- Em passos, `record` é o que vale no dia (manual, se houver).
- `since` só limita registro com `source: 'health-connect'`; a anulação não depende dele.
- Registro **ausente** nunca anula evento.
- Chame `eventsFor` também quando a releitura não mudou a linha: isso repõe um evento perdido se o app fechou no meio.

**Lacunas de `packages/data` para `[C03]`:**
- `TableStore.save` grava um item e faz um envio. A importação precisa salvar vários de uma vez.
- Não há exclusão física. "Apagar os dados do Corpo" precisa dela, e de `grant delete` nas tabelas `corpo_*` (as de `habitos` não têm). A exclusão de um registro não precisa: é um `save`.

**Leitura do Health Connect (`[C04]` e `[C05]`):**
- Peso: guarde um token de mudanças **só para peso**, obtido antes da primeira leitura completa. O token vence em 30 dias; vencido, releia a janela de 30 dias.
- Passos: agregado por dia de São Paulo, relendo os últimos 7 dias a cada sincronização.
- Token e hora da última leitura são estado do aparelho, não vão para o Supabase. Avance o token só depois de gravar os registros localmente.

## Transição do `demo.workout-completed`

O histórico fica como está. Nenhum evento é convertido, copiado ou anulado. Em `[C09]`:

1. O botão "Treino de 50 min" sai dos dois apps e dá lugar ao registro de treino. Se `[C07]` ainda não estiver pronta, o botão fica até lá.
2. **O módulo `demo` continua no `registry`**, com o schema e a regra `demo/treino` intactos. A ficha é calculada na hora a partir do `registry`: tirar o módulo sumiria com o XP antigo da tela, embora ele continuasse no banco. O texto "sai quando `corpo` e `estudos` existirem" vale para os botões, não para o manifesto.
3. Em `objectiveSources.ts`, "Treino" passa a apontar para `workout.completed`.
4. **Missão aberta que conta `demo.workout-completed`** precisa continuar avançando. Ao calcular missões, e só aí, o app acrescenta à lista uma cópia de cada `workout.completed` com o tipo `demo.workout-completed`. A cópia nunca vai para `record` nem para `scoreEvents`. Cada objetivo conta um tipo só, então nada conta em dobro.
5. O rótulo do evento antigo no histórico continua.

O `demo.study-session` segue a mesma receita em `[E04]`.

## Conflitos resolvidos

| Documento | Dizia | Fica |
|---|---|---|
| `user-stories.md`, C6 | a correção é um evento novo | a correção revisa o registro; só há evento se mudar o que conta |
| `user-stories.md`, C1 | `steps.daily`, sem definição | um evento por marco do dia |
| `sistema-rpg.md` | Vigor por "peso dentro da meta" | Vigor por pesagem registrada |
| `sistema-rpg.md` | missão de exemplo "Chegar a 80 kg" | "Treinar 3 vezes por semana até março" |
| `03`, contrato conceitual | `health_connect`, `sourceRecordId` | `health-connect`, como em `EVENT_SOURCES`; `externalId` |
| `03`, eventos | correções geram eventos compensatórios | só exclusão ou mudança do que conta |
| `04`, `T01` a `T10` | numeração própria | vale a das issues, `[C01]` a `[C12]` |

## Lacuna

A história C1 pede caminhadas automáticas, mas `[C04]` e `[C05]` cobrem só peso e passos. O contrato de `walk.completed` está pronto; falta uma issue para ler sessões de caminhada do Health Connect, com a permissão própria. Até ela existir, a regra `caminhada` fica sem eventos.

## Consequências

- O histórico de peso depende das tabelas, não dos eventos. Perder a tabela perde as medidas, mas não o XP.
- Edições do mesmo registro em dois aparelhos sem internet seguem a última escrita; uma revisão pode se perder.
- Missão já concluída continua concluída mesmo que um evento dela seja anulado depois, como em `habitos`.
- Mudar os marcos de passos exige versão nova do schema que ainda aceite os antigos, e os dois apps atualizados.
