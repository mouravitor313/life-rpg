# Roadmap

Cada fase termina num estado **usável no dia a dia**. As durações são estimativas para desenvolvimento com agentes e revisão sua, em tempo parcial. Visão geral ilustrada: [visao-geral/roadmap.pdf](visao-geral/roadmap.pdf).

**No GitHub:** cada fase é uma [milestone](https://github.com/mouravitor313/life-rpg/milestones), cada tarefa é uma [issue](https://github.com/mouravitor313/life-rpg/issues) e o andamento fica no [Kanban do projeto LifeRPG](https://github.com/users/mouravitor313/projects/2). Os códigos entre colchetes abaixo, como `[C01]`, são o começo do título da issue. O estado das tarefas com código vale o do GitHub.

## Faça já, fora do código

- `[S03]` **Pedir a exportação "Extended streaming history"** na página de privacidade do Spotify. Pode levar até 30 dias e é a base do histórico de músicas.
- Decidir os quatro pontos de "Decisões pendentes" em [arquitetura.md](arquitetura.md).

## Fase 0 — Fundação (cerca de 1 semana)

Feito em 24/12/2026:
- [x] Monorepo com pnpm; `apps/desktop`, `apps/mobile`, `packages/core`, `packages/modules/demo`. O Turborepo fica para quando o build pesar.
- [x] Núcleo: eventos, registro de módulos, motor de XP, níveis e missões, com 16 testes.
- [x] Migration do núcleo (`events`, `xp_ledger`, `quests`, `quest_objectives`) com RLS. Aplicada em 24/12/2026.
- [x] Casca do desktop (React + Vite + Tauri) e do Android (Expo) com a ficha do personagem em dados de exemplo.

Falta:
- [x] Projeto `life-rpg` no Supabase (organização pessoal, plano grátis, São Paulo), com a migration do núcleo aplicada e RLS ativo nas quatro tabelas. `pg_cron` e `pg_net` estão disponíveis e o Vault já vem instalado.
- [x] Conta de usuário criada no painel do Supabase.
- [ ] Criar os buckets privados quando o módulo de estudos chegar (`[E01]`, na Fase 4).
- [x] Login nos dois apps e gravação de eventos reais, com cache local e fila de saída (`packages/data`, 10 testes). Feito em 24/12/2026.
- [x] Teste de ponta a ponta com a conta real: login no desktop e no celular e sincronização entre os dois. Feito em 26/12/2026.
- [x] `[N01]` Guardar a sessão no cofre do sistema.
- [x] Gravar o `xp_ledger` no banco (`packages/data/src/ledger.ts`). Conferido com a conta real pelo desktop em 26/12/2026.
- [x] APK novo instalado por USB no Galaxy S24 em 26/12/2026, por cima do anterior, com tudo o que está pronto até o desfazer de hábito. Abre sem erro.
- [x] Gravação do `xp_ledger` pelo celular conferida no Supabase em 26/12/2026, inclusive a retirada do XP ao desfazer.
- [x] JDK 17 e Android SDK (`C:\Android\Sdk`) instalados; APK de release arm64 instalado por USB no Galaxy S24 em 26/12/2026; abre na tela de login.
- [ ] `[N02]` Instalador do desktop.
- [ ] `[N03]` Ligar módulos aos apps por lista, para desenvolver módulos em paralelo sem conflito.
- [x] Repositório público no GitHub, em 26/12/2026 (DEC-2026-12-26-06, que substitui a DEC-2026-12-26-01).

Suspenso até segunda ordem (decisão de 26/12/2026; não fazer sem pedido explícito):
- Desligar o cadastro de novos usuários no Supabase (DEC-2026-12-26-02).
- Backup do Supabase, inclusive o semanal por `pg_dump` (DEC-2026-12-26-03).

**Saída:** os dois apps abrem, entram na conta e gravam um evento de teste que aparece no outro.

## Fase 1 — Personagem, hábitos e GTD (2 semanas)

- Tela do personagem, atributos, histórico de XP, missões.
- Módulo `habitos` com lembretes e sequências. Em 26/12/2026:
  - [x] Cadastro, marcação, sequências e XP nos dois apps; mapa do ano no desktop. Migration aplicada.
  - [x] Lembretes e botão "Feito" conferidos no celular em 26/12/2026.
  - [x] Desfazer a marcação de hoje feita por engano, nos dois apps, tocando nela de novo. Conferido no celular em 26/12/2026.
- Módulo `gtd`. Em 26/12/2026:
  - [x] Captura, processamento, listas, contextos, projetos, repetição e revisão semanal nos dois apps. Migration aplicada. Fluxo conferido no desktop com um servidor de teste.
  - [x] No celular: compartilhar, processar e concluir tarefa, com o XP conferido no Supabase em 26/12/2026.
  - [ ] `[H01]` Conferir no celular o aviso de um lembrete de tarefa (há um marcado para 28/12/2026, 8h).
  - [x] Na revisão semanal, a estrela de prioridade virou a missão "Prioridades da semana", nos dois apps. Falta conferir no celular (`[H02]`).
- Módulo `missoes`. Em 26/12/2026:
  - [x] Criar, acompanhar, concluir, abandonar e retomar missões nos dois apps, com etapas e objetivos opcionais. Sem migration nova. Fluxo conferido no desktop com um servidor de teste.
  - [ ] `[H03]` Conferir no celular a conclusão de uma missão e o XP dela. Criar e editar já foram conferidos em 26/12/2026.
- [x] Histórico de XP por atributo (N3), nos dois apps: tocar num atributo abre os lançamentos por dia, com o evento de origem. Fluxo conferido no desktop com um servidor de teste em 26/12/2026 e no celular em 26/12/2026.
- [x] Cache local e fila de saída no Android.

**Saída:** você usa o app todos os dias para hábitos e tarefas, inclusive sem internet. Histórias N1–N3, H1–H3, G1–G5.

## Fase 2 — Corpo (1 a 2 semanas)

Documentos: [escopo](corpo/01-corpo-escopo.md), [Health Connect e BLE](corpo/02-health-connect-e-ble.md), [dados](corpo/03-corpo-dados-e-implementacao.md), [arquitetura e fluxo](corpo/04-corpo-arquitetura-e-fluxo.md), [ADR de contratos e Vigor](corpo/05-adr-contratos-e-vigor.md).

- **2.1 Fundação**
  - [ ] `[C01]` Contratos de evento, regras de Vigor e pontos de integração (ADR).
  - [ ] `[C02]` Schemas Zod e normalização de unidades, origem e campos ausentes.
  - [ ] `[C03]` Persistência, fila de saída e importação idempotente.
- **2.2 Health Connect**
  - [ ] `[C04]` Adaptador Android e permissões.
  - [ ] `[C05]` Importação de peso e passos, com revisões e exclusões.
- **2.3 Experiência**
  - [ ] `[C06]` Histórico, gráficos e registro manual.
  - [ ] `[C07]` Treino de academia.
  - [ ] `[C08]` Alimentação simplificada.
- **2.4 RPG**
  - [ ] `[C09]` Vigor e XP por ação elegível, sem recompensar perda de peso.
- **2.5 Balança BLE (opcional, não bloqueia a fase)**
  - [ ] `[C10]` Pesquisa da balança OKOK e prova de conceito.
  - [ ] `[C11]` Adaptador BLE, só se a pesquisa mostrar benefício.
- **2.6 Validação**
  - [ ] `[C12]` Testes offline, sincronização, privacidade e aparelho real.

**Saída:** peso e passos importados e sincronizados sem duplicação, histórico disponível no desktop e Vigor funcionando. Histórias C1–C6.

## Fase 3 — Finanças (1 semana)

- [x] `[F01]` Lançar gastos, com categorias e contas, nos dois apps. Falta aplicar a migration e conferir no celular.
- [x] `[F02]` Orçamento mensal por categoria, com fechamento do mês, nos dois apps. Falta aplicar a migration e conferir no celular.
- [x] `[F03]` Metas de poupança, com aportes e progresso, nos dois apps. Falta aplicar a migration e conferir no celular.
- [ ] `[F04]` Importação de extrato em CSV.

**Saída:** um mês fechado com orçamento e uma meta de poupança ativa. Histórias F1–F4.

## Fase 4 — Estudos, notas e carreira (2 semanas)

- [ ] `[E01]` Biblioteca com upload de PDF, links e vídeos, em buckets privados.
- [ ] `[E02]` Função `ingest`: título, sumário e texto do material.
- [ ] `[E03]` Roadmap de um material, com mini-missões.
- [ ] `[E04]` Sessões de estudo cronometradas.
- [ ] `[E05]` Roadmap de aprendizado por tema.
- [ ] `[E06]` Notas em markdown com busca.
- [ ] `[E07]` Conquistas e competências de carreira.

**Saída:** um livro em PDF virou roadmap e você concluiu etapas dele. Histórias E1–E4, NT1, CA1–CA2.

## Fase 5 — Spotify (1 semana)

Documentos: [plano de execução](spotify/spotify-roadmap.md), [desenho técnico](spotify/spotify-architecture.md), [pesquisa da API](pesquisa/spotify.md).

O risco de termos já foi aceito (DEC-2026-12-26-04). O Gate 0 define o que guardar, por quanto tempo e como apagar; importação, coleta e rankings esperam por ele.

- **Gate 0: viabilidade e política**
  - [ ] `[S01]` Definir dados permitidos, retenção e exclusão, com os termos de 07/01/2027.
  - [ ] `[S02]` Conferir a conta Premium, criar o app Personal e o endereço de retorno.
  - [ ] `[S03]` Pedir a exportação "Extended streaming history".
  - [ ] `[S04]` Validar a API com chamadas reais, sem compartilhar respostas.
- **S1: conexão**
  - [ ] `[S05]` Login OAuth no servidor e renovação do token.
  - [ ] `[S06]` Status, conectar e reconectar nos dois apps.
  - [ ] `[S07]` Desconectar e apagar os dados em até cinco dias.
- **S2: importação (depende do gate)**
  - [ ] `[S08]` Importador local da exportação, sem duplicar.
- **S3: coleta e visualização (depende do gate)**
  - [ ] `[S09]` Coletor a cada 10 minutos, com cursor e lacunas visíveis.
  - [ ] `[S10]` Rankings, calendário e gráficos, dentro do que o gate permitir.
- **S4: reconexão e RPG**
  - [ ] `[S11]` Aviso por volta do dia 170 e retomada da coleta. Nenhum XP por reprodução.

**Saída:** conexão e reconexão funcionando, coleta com lacunas visíveis, importação idempotente e visualização dentro dos limites do gate. Se o gate não autorizar histórico ou rankings, registrar o bloqueio e ajustar S2 e S3. Histórias S1–S5.

## Fase 6 — Mídia e pessoas (1 semana)

- [ ] `[M01]` Livros, filmes e séries.
- [ ] `[P01]` Pessoas e interações.
- [ ] `[P02]` Frequência de contato e missões de contato.

**Saída:** histórias M1, P1–P3.

## Fase 7 — Acabamento (contínuo)

- [ ] `[A01]` Tela de percentual de conclusão.
- [ ] `[A02]` Medalhas.
- [ ] `[A03]` Ferrugem dos atributos.
- [ ] `[A04]` Widget na tela inicial do Android.
- [ ] `[A05]` Créditos e loja de recompensas.
- [ ] `[A06]` Ajuste das regras de XP com base em três meses de dados.

## Fase 8 — Rádio e navegação (opcional)

Documentos: [plano](roadmap-radio-gps.md), [rádio](radio.md), [GPS e mapa](gps.md). Dois módulos independentes, `radio` e `navegacao`, que só se encontram na tela do app.

- **A: prova de conceito**
  - [ ] `[R01]` Mapa Google e satélite no APK de release.
  - [ ] `[R02]` Rádios brasileiras com a tela bloqueada.
  - [ ] `[R03]` Custos, permissões e limites dos provedores.
- **B: rádio**
  - [ ] `[R04]` Catálogo do Radio Browser.
  - [ ] `[R05]` Player e controles de mídia.
  - [ ] `[R06]` Favoritos sincronizados.
- **C: mapa**
  - [ ] `[R07]` Mapa com GPS em primeiro plano.
  - [ ] `[R08]` Rádios próximas e mini player no mapa.
  - [ ] `[R09]` Validação em deslocamento e sem rede.
- **D: depois do MVP**
  - [ ] `[R10]` Sessões de passeio.
  - [ ] `[R11]` Resumo de passeios no desktop e missões.
  - [ ] `[R12]` Avaliar rotas e navegação guiada.
  - [ ] `[R13]` Histórico de escuta e metadados.

**Saída (A a C):** ouvir rádio com a tela bloqueada, recuperar os favoritos no outro aparelho e usar mapa e rádio juntos em deslocamento. Histórias R1–R3 e NV1–NV3.

## Depois (ideias de módulos)

Sono, humor e diário, viagens, metas anuais, importadores (Goodreads, Trakt, Last.fm), resumo semanal gerado por IA a partir dos seus eventos (sem dados do Spotify, por causa dos termos).

## Ordem e dependências

A Fase 0 e a Fase 1 são pré-requisito de todas. Da 2 à 6 e na 8 a ordem é livre: cada uma é um módulo isolado, então troque conforme o que mais quiser acompanhar primeiro.
