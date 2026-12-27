# Arquitetura

Atualizado em 26/12/2026. Fontes e comparações em [pesquisa/stack.md](pesquisa/stack.md).

## Resposta curta

- **É viável** ter o app Android e o dashboard de desktop, com a mesma base de dados e boa parte do código em comum.
- Tudo em **TypeScript**: Expo (React Native) no Android, React + Vite empacotado com Tauri 2 no Windows, e **Supabase** (Postgres, arquivos, login, tarefas agendadas) como fonte da verdade.
- O sistema é um **núcleo pequeno** (eventos, motor de XP, missões) e **módulos** que se plugam nele. Cada subaplicativo novo é um módulo; o núcleo não muda.

## Stack recomendada

| Camada | Escolha | Por quê |
|---|---|---|
| Android | Expo SDK 58 (React Native 0.88), build de desenvolvimento | Única opção em TypeScript com módulos mantidos para Health Connect, alarmes, widget e "compartilhar para o app" |
| Desktop | Vite + React + Tauri 2.13 | Leve, instalador para Windows, Rust já está instalado na máquina |
| Banco | Supabase (Postgres) | Relacional, com arquivos, login, cron e cofre de segredos num serviço só, a custo zero |
| Arquivos | Supabase Storage, buckets privados | PDFs e anexos; limite de 50 MB por arquivo e 1 GB no plano grátis |
| Tarefas agendadas | `pg_cron` + Edge Functions | Coletor do Spotify e rotinas diárias sem servidor próprio |
| Cache offline no Android | `expo-sqlite` + fila de saída | Registrar sem internet e enviar depois |
| Saúde | `react-native-health-connect` 5.x | Passos, peso e treinos sem digitar |
| Lembretes | `expo-notifications` com entrega `alarmClock` | Não é adiado pela economia de bateria do fabricante |
| Monorepo | pnpm workspaces, Zod (Turborepo quando o build pesar) | Tipos e regras compartilhados entre os dois clientes |
| Gráficos | Recharts; ECharts para heatmaps | Padrão do ecossistema React |

**Segunda opção:** uma única aplicação React empacotada com Capacitor (Android) e Tauri (desktop). Entrega mais rápida, porque a interface é uma só, mas widget e Health Connect ficam em plugins de terceiros. Vale trocar se o widget for dispensável.

**Descartadas:** Tauri também no Android (plugins móveis ainda em versão 0.x), Flutter e Kotlin Multiplatform (bons, mas fora do TypeScript), PocketBase (repositório arquivado em outubro/2026).

## Componentes

```
 Android (Expo)                      Desktop (Tauri + React)
 registro rápido, lembretes,         dashboard, gráficos, biblioteca,
 Health Connect, widget              roadmaps, revisão semanal
   | SQLite local + fila de saída       | sempre online
   +---------------+--------------------+
                   | HTTPS, sessão de um único usuário
        +----------v-----------------------------------+
        | Supabase                                     |
        |  Postgres: eventos, XP, tabelas dos módulos  |
        |  Storage:  PDFs e anexos (privado)           |
        |  Auth:     1 conta, cadastro desligado       |
        |  pg_cron -> Edge Functions                   |
        |     spotify-poll   (a cada 10 min)           |
        |     daily-tick     (sequências, decaimento)  |
        |     ingest         (extrai texto de PDF/link)|
        +----------------------+-----------------------+
                               | OAuth, segredo só aqui
                        API do Spotify
```

## Núcleo

Três conceitos, e nada além disso:

1. **Evento.** Tudo o que acontece vira uma linha em `events` (só inserção): `id` (UUID do cliente), `module`, `type`, `occurred_at`, `payload` (JSON validado por Zod), `source` (`manual`, `health-connect`, `spotify-api`, `import`).
2. **Motor de XP.** Lê eventos e aplica as regras declaradas pelos módulos. O resultado vai para `xp_ledger` (`event_id`, `attribute`, `amount`, `rule`). Nível e atributos são sempre **calculados** a partir do ledger, então dá para mudar uma regra e recalcular tudo. Cada aparelho grava o XP ao enviar um evento e, a cada sincronização, corrige o ledger conforme as regras atuais. Ele não apaga lançamentos de tipos de evento que não conhece (módulo desligado ou app desatualizado). Ao mudar o valor de uma regra, atualize os dois apps: versões diferentes regravam o valor uma da outra.
3. **Missões.** `quests` e `quest_objectives`. Um objetivo é cumprido por um evento que casa com um filtro (por exemplo, "3 eventos `workout.completed` nesta semana"). Qualquer módulo pode gerar missões.

**Desfazer** também é um evento: o que traz `payload.undoes` anula o evento com aquele id, do mesmo módulo. `effectiveEvents` tira os dois, e só o resultado chega às telas, às missões e ao motor de XP.

O desenho de atributos, níveis e medalhas está em [sistema-rpg.md](sistema-rpg.md).

## Contrato de módulo

Cada subaplicativo é uma pasta em `packages/modules/<id>` que exporta um manifesto:

```ts
export const habitos = defineModule({
  id: 'habitos',
  version: '1.0.0',
  events: { 'habit.checked': HabitCheckedSchema /* schema Zod */ },
  xpRules: [
    { id: 'feito-disciplina', on: 'habit.checked', attribute: 'disciplina', dailyCap: 100,
      xp: (e) => 10 * e.payload.difficulty },
  ],
})
```

O que fica fora do manifesto, por enquanto:
- **Migrations** em `supabase/migrations/`, com tabelas de prefixo `<id>_`, porque é onde a CLI do Supabase procura.
- **Tabelas do módulo:** ele exporta uma descrição (nome, colunas, conversão) e o app a liga por `createTableGroup` (`packages/data`), que cuida de cache, fila de saída e envio.
- **Telas** em cada app (`apps/*/src`), e modelos de missão e tarefas agendadas quando o primeiro módulo precisar.

Regras do contrato:
- Um módulo **não importa outro**. Eles se enxergam só por eventos.
- As tabelas do módulo guardam o estado dele; o evento é a ponte para XP e missões.
- Ligar um módulo segue o passo a passo abaixo. Desligar esconde as telas e para as regras, sem apagar dados.
- Cada release pode trazer módulos novos sem tocar em `packages/core`.

### Ligar um módulo novo

Em cada app, sem mexer em `useLifeRpg.ts` nem em `App.tsx`:

1. Acrescente o pacote ao `package.json` do app (`"@life-rpg/module-<id>": "workspace:*"`), rode `pnpm install` e aplique as migrations do módulo.
2. Em `src/modules.config.ts`, inclua o manifesto em `registry` e, se o módulo tiver tabelas, cada descrição em `tables`. O nome dado ali é o que as telas usam em `life.data.<nome>`. A chave local vem do nome da tabela no banco: depois de publicado, não o mude.
3. Crie `src/<Modulo>.tsx` com a tela e exporte um `ModuleScreen`: `Section` (recebe `life`), `describe` (texto do evento, ou nulo) e, se houver eventos que não vão ao histórico, `isQuiet`.
4. Inclua esse objeto em `SCREENS`, em `src/screens.ts`, na posição em que a tela deve aparecer.
5. Se missões puderem contar os eventos do módulo, acrescente-os a `src/objectiveSources.ts`.

Para gravar, a tela usa `life`:
- `commit('<nome>', item, eventos)`: estado e eventos juntos. É o caminho normal; evento já registrado, com o mesmo id, não vai de novo.
- `save('<nome>', item)`: só o estado. `record(evento)`: só um evento.

Leitura: `life.events` traz os eventos que valem; `life.history()`, o histórico completo, com os desfeitos.

### Módulo `habitos`

- `habitos_habits` guarda só o cadastro. As marcações são os eventos `habit.checked`; sequências e mapa do ano são calculados a partir deles.
- O id do evento é derivado do hábito e do dia: marcar duas vezes, ou em dois aparelhos sem internet, não duplica XP.
- Dificuldade e atributo vão copiados no evento: editar o hábito não muda o XP já ganho. Hábito é arquivado, nunca apagado.
- Tocar de novo no hábito marcado desfaz a marcação de hoje, com o evento `habit.unchecked`: saem o dia, a sequência e o XP. Dias anteriores não se desfazem.
- Marcar outra vez depois de desfazer gera um id novo, derivado também do número de vezes já desfeitas no dia.
- Limite conhecido: missão já concluída com a ajuda da marcação continua concluída. Um app sem esta versão ainda mostra a marcação desfeita; atualize os dois.

### Módulo `gtd`

- Tudo é um item de `gtd_items` em alguma lista: `inbox`, `next`, `calendar`, `waiting`, `project`, `someday`, `reference` ou `trash`. Projeto também é item, e as ações apontam para ele. Nada é apagado: descartar é mover para `trash`.
- As ações (`capture`, `saveItem`, `complete`, `discard`…) são funções puras que devolvem o item e os eventos gerados. O app grava os dois, primeiro no aparelho.
- O id de cada evento é derivado do fato (tarefa, repetição, dia, semana). Refazer, reabrir e concluir de novo, ou agir em dois aparelhos sem internet, não duplica XP.
- XP: tarefa rende 10 × dificuldade no atributo escolhido; caixa zerada, 20 em Disciplina, uma vez por dia; projeto, 50 em Ofício; revisão semanal, 50 em Disciplina. Capturar e processar não rendem.
- Tarefa que se repete não fecha: concluir avança para o próximo horário. O Android agenda os próximos 14 avisos de cada uma e os renova quando o app abre.
- "Compartilhar para o app" usa `expo-sharing` só para texto e links, sem baixar a página do link.
- As prioridades da semana são objetivos de uma missão (veja `missoes`), não um campo da tarefa. A coluna `focus` de `gtd_items`, da antiga estrela, ficou sem uso.
- Provisório: `reference` guarda o que depois irá para `notas` ou `estudos`.

### Módulo `missoes`

- Usa as tabelas `quests` e `quest_objectives` do núcleo. No aparelho, a missão e os objetivos são um item só; no banco, `createSupabaseTable` grava as duas tabelas (opção `children`).
- Objetivo avança por evento (tipo, filtro no payload e quantidade, dentro do prazo) ou é marcado à mão. O progresso nunca é gravado: é calculado dos eventos.
- A lista do que dá para contar fica em `src/objectiveSources.ts` de cada app, porque um módulo não conhece os eventos do outro. Módulo novo acrescenta suas linhas ali.
- A missão fica "pronta" quando os objetivos obrigatórios estão cumpridos e não há etapa aberta. Concluir é um toque, para dar tempo de cumprir os opcionais antes.
- XP: principal 150, secundária 50, diária 15, contato 20; cumprir todos os opcionais rende metade a mais. O id do evento `quest.completed` é o da missão, então concluir em dois aparelhos não duplica XP.
- Abandonar é encerrar o prazo agora. Missão encerrada volta ao editar o prazo; nada é apagado.
- **Missão da semana:** pôr uma tarefa como prioridade cria a missão "Prioridades da semana" (secundária, 7 dias de prazo) ou acrescenta um objetivo a ela. É uma missão só, de 50 XP, para não render 50 XP por tarefa. O id vem da segunda-feira da semana. Quem liga tarefa e missão é o app (`taskSource`).
- Limite conhecido: prioridade descartada, ou reaberta depois de já ter rendido XP, não se cumpre sozinha; tire-a editando a missão.

### Módulo `financas`

- `financas_expenses` guarda os gastos e `financas_accounts`, as contas. Valor é sempre um inteiro em centavos, da digitação ao banco; `parseAmount` lê os dígitos sem passar por fração.
- O evento `expense.logged` leva **só o id do gasto**. Eventos não podem ser editados nem apagados, então valor, descrição, categoria e conta ficam na tabela. O histórico busca o valor lá.
- O id do gasto nasce com o formulário e é também o id do evento: tocar duas vezes, corrigir ou reenviar a fila não duplica.
- Excluir preenche `deleted_at` e registra `expense.removed`, que desfaz o lançamento. Conta é arquivada, nunca apagada.
- Gastar não rende XP: Riqueza vem de poupar e de fechar o mês no orçamento.
- Categorias são uma lista fixa no código (`CATEGORIES`). O banco aceita ids novos, então criar uma não exige migration, e um app desatualizado ainda a lê.
- `account_id` não tem chave estrangeira: cada tabela tem a sua fila, e o gasto feito sem internet pode chegar antes da conta nova.
- Limite conhecido: gasto excluído num aparelho e corrigido em outro sem internet pode voltar à lista, com o evento desfeito.
- **Orçamento:** `financas_budgets` guarda o limite de uma categoria a partir de um mês, até a linha seguinte dela. Só dá para mudar do mês atual em diante; limite nulo é categoria sem limite. O id vem da categoria e do mês.
- Fechar o mês é um toque, depois que ele acaba, e registra `budget.month.closed` com o mês e duas contagens: categorias com limite e quantas ficaram dentro. O evento não leva valores nem nomes de categoria. O id vem do mês, então fechar duas vezes, ou em dois aparelhos, não duplica.
- XP: 100 em Riqueza se todas as categorias com limite ficaram dentro dele; senão, o mês fecha sem XP. Categoria sem limite não conta.
- **Gasto lançado, corrigido ou excluído depois do fechamento:** as barras e os totais mudam na hora; o evento e o XP, não. Se o resultado seria outro, a tela avisa e oferece "Refazer fechamento", que desfaz o anterior (`budget.month.reopened`) e registra um novo, com id derivado do número de vezes já desfeitas.
- **Metas de poupança:** `financas_goals` guarda nome, valor-alvo e prazo; `financas_deposits`, os aportes. O progresso não é gravado: é a soma dos aportes.
- O evento `savings.deposit` leva **só os ids** do aporte e da meta, e tem o id do próprio aporte: tocar duas vezes ou reenviar não duplica. O aporte não muda de meta.
- XP: 20 em Riqueza por aporte, qualquer que seja o valor, até 60 por dia (`SAVINGS_XP` e `SAVINGS_DAILY_CAP`). O dia do teto é o do registro, não o informado no aporte.
- Corrigir um aporte muda o progresso, não o XP. Excluir preenche `deleted_at` e registra `savings.deposit-removed`, que desfaz o evento: saem o progresso e o XP.
- Meta é encerrada (`closed_at`), nunca apagada: sai da lista ativa e não recebe aportes. Aportes e XP ficam, e dá para reabrir. Encerrar não gera evento.
- `goal_id` não tem chave estrangeira, pelo mesmo motivo de `account_id`. Aporte sem meta neste aparelho fica fora da tela até ela chegar.
- Limites conhecidos: não há retirada; missão já concluída com a ajuda de um aporte excluído continua concluída; aporte excluído num aparelho e corrigido em outro sem internet pode voltar, com o evento desfeito.

### Módulo `pessoas`

- `pessoas_people` guarda o cadastro: nome, como conheci, datas importantes (o ano é opcional) e notas. Pessoa é arquivada, nunca apagada pelo app.
- O histórico vem dos eventos `person.interaction`. O payload só leva `personId`, porque eventos não podem ser apagados; o schema recusa campo a mais.
- O tipo da interação (encontro, ligação ou mensagem) fica em `pessoas_interactions`, na linha com o mesmo id do evento. A linha de uma interação desfeita continua na tabela; quem conta são os eventos.
- Um toque registra; tocar de novo desfaz o registro de hoje, com `person.interaction-undone`. O id é derivado da pessoa, do tipo e do dia: vale uma interação de cada tipo por pessoa por dia.
- XP: 10 em Vínculos por interação, até 50 por dia.
- `pessoas_interactions.person_id` não tem chave estrangeira: as tabelas são enviadas em paralelo, e a interação pode chegar ao banco antes da pessoa.

### Módulo `corpo`

Contratos e motivos no [ADR](corpo/05-adr-contratos-e-vigor.md). O que já existe:

- `corpo_weights` e `corpo_steps` guardam as medidas; `corpo_settings`, a meta de peso e o consentimento do Health Connect. Nos apps: `weights`, `steps` e `bodySettings`. Nenhuma medida vai em evento, log ou mensagem de erro.
- Importar: `planImport` recebe o que está na tabela e o que foi lido, e devolve só os registros a gravar e os eventos a registrar. Repetir a leitura devolve listas vazias.
- Digitar ou corrigir: `applyManual`. Excluir: `deleteRecord`, ou `deleteImported` quando o aviso vem da origem. Depois, `eventsFor` diz quais eventos criar ou anular.
- Passos: `effectiveSteps` escolhe o total do dia. O digitado vence o do Health Connect, e é esse registro que vai para `eventsFor`.
- Registro corrigido por você não muda mais com a importação, nem quando a origem o exclui.
- Vários itens de uma vez: `group.saveMany`, uma gravação local e um envio. "Apagar os dados do Corpo": `group.removeAll(['bodySettings', 'weights', 'steps'])`, com os ajustes primeiro, para nada ser reimportado se parar no meio. Precisa de rede. Nos apps, `life.commitMany` grava registros e eventos juntos; o `removeAll` ainda não está exposto. O botão que o usar deve chamar também `clearImportState` (abaixo) no Android.
- Health Connect (`apps/mobile/src/bodyImport.ts`): lê ao abrir, ao voltar para o app e pelo botão. Cada leitura sincroniza antes, relê 30 dias de peso e busca mudanças e exclusões pelo cursor. Passos: 30 dias na primeira vez; depois, os 7 últimos mais o tempo sem abrir o app.
- O cursor e a hora da última leitura ficam só no aparelho e avançam depois da gravação local. Se algo falhar no meio, a próxima leitura refaz tudo sem duplicar. Sair da conta zera o cursor; desconectar não.
- Um aparelho que nunca baixou a conta não importa nada: gravaria por cima de correções feitas em outro.

### Módulo `estudos`

- `estudos_items` guarda a biblioteca: PDF, artigo ou vídeo. Artigo e vídeo são só o link, HTTP ou HTTPS. O PDF, de até 50 MB, fica no bucket privado `estudos`, em `<id do dono>/<id do material>.pdf`; o banco não guarda o caminho.
- O PDF só abre por URL assinada, criada na hora para o dono e válida por 5 minutos. No desktop, links e PDFs abrem no navegador padrão (`tauri-plugin-opener`, só para http e https).
- O cadastro do PDF vai antes do arquivo, com `file_uploaded_at` nulo. Enquanto o servidor não confirma o envio, a tela mostra "Arquivo não enviado" nos dois apps e não oferece "Abrir". Sem internet ou interrompido, o envio não continua sozinho: toque em "Tentar de novo" ou, se o app fechou, escolha o PDF outra vez.
- Reenviar substitui o arquivo, porque a tentativa anterior pode ter chegado sem a resposta voltar. Se o arquivo sumir do servidor, abrir devolve o material a "não enviado".
- O evento `library.item.added` leva **só o id do material** e tem esse mesmo id. No PDF, ele só sai depois da confirmação do envio. Guardar material não rende XP: Mente vem de estudar.
- Excluir apaga o arquivo, o que exige internet, preenche `deleted_at` e registra `library.item.removed`, que desfaz a entrada.
- Limite conhecido: material excluído num aparelho durante o envio em outro pode voltar à lista.
- **Extração:** a Edge Function `ingest` lê o PDF ou o artigo e grava título, capítulos e texto em `estudos_extractions`, linha com o mesmo id do material. Ela nunca escreve em `estudos_items` nem no arquivo: falha na extração não alcança o material. Vídeo não é extraído.
- A função age com o token do usuário, então valem o RLS e as políticas do bucket. Não usa a chave secreta.
- Capítulos são uma lista em ordem de leitura, `{ title, level, page }`: `level` 1 é capítulo e 2 em diante, seção dentro dele; `page` começa em 1 e é nula em artigo ou se o PDF não informa. Vêm do sumário embutido no PDF ou dos subtítulos (h1 a h3) da página; sem isso, a lista fica vazia.
- O texto fica só no banco (`content`, até 1 milhão de caracteres); os apps não o baixam. É conteúdo de terceiros: exiba sempre como texto puro, nunca como HTML.
- Estados: `processing`, `ready` e `error`, este com `error_code`. `processing` há mais de 3 minutos é extração interrompida. Cada pedido leva um `attempt_id`, e só a tentativa mais recente grava.
- Cada app faz uma extração por vez, em fila: juntas, elas dividem a mesma CPU no servidor e perdem o texto.
- "Tentar de novo" aparece em erro, em interrupção e quando o texto ficou incompleto. A nova tentativa que falha não apaga o resultado anterior: capítulos podem existir também em `error` e `processing`. Trocar o arquivo começa do zero.
- **Limites do plano grátis:** 256 MB e 2 s de CPU. PDF acima de 40 MB fica guardado, mas não é extraído. O texto de um livro longo não cabe na CPU: os capítulos são gravados primeiro, e o texto para depois de 1 s de leitura (`text_stop` = `time`) ou em 1 milhão de caracteres (`size`). A tela diz a página e se repetir ajuda.
- **Links:** só HTTP e HTTPS nas portas padrão, até 10 MB, 20 s e 5 redirecionamentos. A cada salto, a função resolve o nome, recusa se houver endereço que não seja público e conecta no próprio endereço conferido. Link que leva a um PDF é lido como PDF.
- Excluir o material apaga o que foi extraído dele, por gatilho no banco.

## Módulos previstos

| Módulo | O que guarda | Fonte de dados |
|---|---|---|
| `habitos` | Hábitos, marcações, sequências | Manual |
| `missoes` | Missões, objetivos, etapas | Manual; depois, também geradas por outros módulos |
| `gtd` | Caixa de entrada, próximas ações, projetos, aguardando, algum dia, lembretes | Manual, compartilhar do Android |
| `corpo` | Passos, caminhadas, peso, treinos, refeições | Health Connect + manual |
| `financas` | Gastos, receitas, metas de poupança | Manual, importação de CSV |
| `estudos` | Biblioteca (PDF, artigo, vídeo), roadmaps, mini-missões, sessões | Upload, link |
| `carreira` | Marcos, competências, conquistas, metas | Manual |
| `pessoas` | Contatos, interações, lembrete de manter contato | Manual |
| `midia` | Livros, filmes, séries, progresso, notas | Manual |
| `notas` | Anotações em markdown ligadas a qualquer item | Manual |
| `spotify` | Plays, catálogo local, rankings (conforme o Gate 0) | API + exportação de histórico |
| `radio` (opcional) | Emissoras favoritas | Radio Browser |
| `navegacao` (opcional) | Nada por padrão; passeios no futuro | GPS do aparelho |

Desenho detalhado: [corpo](corpo/04-corpo-arquitetura-e-fluxo.md) e o [ADR dos seus contratos](corpo/05-adr-contratos-e-vigor.md), [spotify](spotify/spotify-architecture.md), [radio](radio.md) e [navegacao](gps.md).

## Sincronização

Sem motor de sync no início: para uma pessoa com dois aparelhos ele traz mais risco do que resolve.

- **Desktop:** sempre online, lê e grava direto no Supabase.
- **Android:** grava primeiro no SQLite local e numa fila de saída; quando há rede, envia por upsert. O UUID vem do cliente, então reenviar não duplica.
- **Conflito:** a última escrita vence. Eventos nunca são editados, só inseridos, o que elimina quase todos os conflitos.
- **Se o offline virar dor:** migrar o Android para PowerSync, que já tem SDK estável para React Native.

## Segurança

"Sem autenticação" aqui significa sem tela de cadastro, não sem proteção. O mínimo que é de fato seguro:

1. **Uma conta** no Supabase Auth, com cadastro de novos usuários **desligado**. Você entra uma vez em cada aparelho. A sessão fica no cofre do sistema (`expo-secure-store` no Android, Gerenciador de Credenciais do Windows no desktop), dividida em partes por causa do limite de tamanho por valor. Só o dashboard aberto no navegador usa o `localStorage`, sem cifra.
2. **RLS em todas as tabelas**, com política "só o dono lê e escreve". Buckets de arquivos privados, acessados por URL assinada.
3. **Clientes só com a chave publicável.** A chave secreta do Supabase e os segredos do Spotify ficam nos segredos das Edge Functions. Nada disso vai no APK nem no Git.
4. **Backup:** o plano grátis não tem backup automático. Um `pg_dump` semanal agendado no PC, cifrado, mais a exportação dos arquivos.
5. Uma chave fixa embutida no APK seria mais fraca do que isso e foi descartada.

## Spotify

Detalhes em [pesquisa/spotify.md](pesquisa/spotify.md), [desenho técnico](spotify/spotify-architecture.md) e [plano](spotify/spotify-roadmap.md). As tabelas, a retenção e a exclusão serão fechadas no Gate 0 do plano. Conteúdo do Spotify não vai para `events` nem `xp_ledger`, que não podem ser apagados. O que molda o desenho:

- **Fluxo:** Authorization Code com segredo, feito por uma Edge Function. Os aplicativos nunca veem o token. O endereço de retorno é o HTTPS da própria função.
- **Coleta:** `recently-played` devolve só as 50 últimas faixas e não traz podcasts nem tempo ouvido. O coletor roda a cada 10 minutos, com cursor no último `played_at`.
- **Tabela de plays:** só inserção, chave única `(track_id, played_at)`, coluna `source`.
- **Histórico antigo:** vem da exportação "Extended streaming history" da página de privacidade, que traz o tempo ouvido de verdade. **Peça a exportação já**; pode levar até 30 dias.
- **Reautorização a cada 180 dias:** desde junho/2026 o refresh token expira 180 dias após o login, sem renovação. O app guarda a data e avisa com dez dias de antecedência (vira uma missão).
- **Exige Spotify Premium** na conta dona do app.
- **Gêneros, audio-features e popularidade não estão mais disponíveis.** Os rankings usam só plays, faixas, álbuns e artistas.
- O módulo fica atrás de uma interface própria: a API mudou cinco vezes em 2026.

### Risco de termos de uso

A política de desenvolvedor do Spotify (item III.13, vigente em 07/01/2027) proíbe "analisar o conteúdo do Spotify" e criar métricas de audiência derivadas, e os termos proíbem guardar esse conteúdo indefinidamente. Um ranking pessoal esbarra na letra dessas cláusulas. Projetos abertos fazem isso há anos, mas o Spotify pode revogar o app. Duas formas de reduzir o risco:

- Basear os rankings na **exportação de privacidade** (são os seus dados pessoais, fora da API) e usar a API só para manter o histórico em dia.
- Manter o app privado, sem distribuir, com atribuição e link para o Spotify nas telas.

Risco aceito em 26/12/2026 (DEC-2026-12-26-04). O Gate 0 do [plano](spotify/spotify-roadmap.md) ainda define o que guardar, por quanto tempo e como apagar.

## Decisões pendentes

1. ~~Stack~~: decidida em 24/12/2026, Expo + Tauri + Supabase.
2. ~~Supabase~~: projeto `life-rpg` criado em 24/12/2026 na organização pessoal, plano grátis, região `sa-east-1`.
3. ~~Spotify~~: risco de termos aceito em 26/12/2026 (DEC-2026-12-26-04).
4. **Nome** do projeto (`life-rpg` é provisório).

## Riscos conhecidos

- Duas interfaces (React Native e web) para manter; a lógica é compartilhada, as telas não.
- `expo-widgets` no Android é recente (SDK 58); o widget fica para o fim do roadmap.
- `react-native-health-connect` 6 exige React Native 0.89 (SDK 59, ainda em beta); fixar a linha 5.x.
- Plano grátis do Supabase pausa o projeto após 1 semana sem atividade. O coletor deve mantê-lo ativo, mas isso não foi confirmado.
- O build nativo do Android no Windows esbarra no limite de 260 caracteres por caminho. Por isso o pnpm usa `nodeLinker: hoisted` e o SDK fica em `C:\Android\Sdk`.
