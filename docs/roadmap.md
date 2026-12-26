# Roadmap

Cada fase termina num estado **usável no dia a dia**. As durações são estimativas para desenvolvimento com agentes e revisão sua, em tempo parcial. Quando o repositório for para o GitHub, cada fase vira um épico e as tarefas viram issues independentes.

## Faça já, fora do código

- **Pedir a exportação "Extended streaming history"** na página de privacidade do Spotify. Pode levar até 30 dias e é a base do histórico de músicas.
- Decidir os quatro pontos de "Decisões pendentes" em [arquitetura.md](arquitetura.md).

## Fase 0 — Fundação (cerca de 1 semana)

Feito em 24/12/2026:
- [x] Monorepo com pnpm; `apps/desktop`, `apps/mobile`, `packages/core`, `packages/modules/demo`. O Turborepo fica para quando o build pesar.
- [x] Núcleo: eventos, registro de módulos, motor de XP, níveis e missões, com 16 testes.
- [x] Migration do núcleo (`events`, `xp_ledger`, `quests`, `quest_objectives`) com RLS. Aplicada em 24/12/2026.
- [x] Casca do desktop (React + Vite + Tauri) e do Android (Expo) com a ficha do personagem em dados de exemplo.

Falta:
- [x] Projeto `life-rpg` no Supabase (organização pessoal, plano grátis, São Paulo, ref `bjgxdleiyplzjnhotrmk`), com a migration do núcleo aplicada e RLS ativo nas quatro tabelas. `pg_cron` e `pg_net` estão disponíveis e o Vault já vem instalado.
- [x] Conta de usuário criada no painel do Supabase.
- [ ] Criar os buckets privados quando o módulo de estudos chegar.
- [x] Login nos dois apps e gravação de eventos reais, com cache local e fila de saída (`packages/data`, 10 testes). Feito em 24/12/2026.
- [x] Teste de ponta a ponta com a conta real: login no desktop e no celular e sincronização entre os dois. Feito em 26/12/2026.
- [ ] Guardar a sessão no cofre do sistema (hoje fica no armazenamento local do app, sem cifra).
- [x] Gravar o `xp_ledger` no banco (`packages/data/src/ledger.ts`). Conferido com a conta real pelo desktop em 26/12/2026.
- [ ] Reinstalar o APK no celular com a gravação do `xp_ledger`. Adiado em 26/12/2026: primeiro mais funcionalidades, depois um APK novo (DEC-2026-12-26-05).
- [x] JDK 17 e Android SDK (`C:\Android\Sdk`) instalados; APK de release arm64 instalado por USB no Galaxy S24 em 26/12/2026; abre na tela de login.
- [ ] Instalador do desktop.

Suspenso até segunda ordem (decisão de 26/12/2026; não fazer sem pedido explícito):
- Subir o repositório para o GitHub (DEC-2026-12-26-01).
- Desligar o cadastro de novos usuários no Supabase (DEC-2026-12-26-02).
- Backup do Supabase, inclusive o semanal por `pg_dump` (DEC-2026-12-26-03).

**Saída:** os dois apps abrem, entram na conta e gravam um evento de teste que aparece no outro.

## Fase 1 — Personagem, hábitos e GTD (2 semanas)

- Tela do personagem, atributos, histórico de XP, missões.
- Módulo `habitos` com lembretes e sequências. Em 26/12/2026:
  - [x] Cadastro, marcação, sequências e XP nos dois apps; mapa do ano no desktop. Migration aplicada.
  - [ ] Conferir no celular os lembretes e o botão "Feito". Código pronto, mas depende do APK novo (DEC-2026-12-26-05). Antes de gerar o APK, rode `npx expo prebuild --platform android`: entraram um plugin e uma permissão.
  - [x] Desfazer a marcação de hoje feita por engano, nos dois apps, tocando nela de novo. Falta conferir no celular, com o APK novo.
- Módulo `gtd`. Em 26/12/2026:
  - [x] Captura, processamento, listas, contextos, projetos, repetição e revisão semanal nos dois apps. Migration aplicada. Fluxo conferido no desktop com um servidor de teste.
  - [ ] Conferir no celular a tela, os lembretes de tarefas e o "compartilhar para o app". Código pronto, mas depende do APK novo (DEC-2026-12-26-05); o `expo prebuild` do item acima também cobre o `expo-sharing`.
  - [x] Na revisão semanal, a estrela de prioridade virou a missão "Prioridades da semana", nos dois apps. Falta conferir no celular, com o APK novo.
- Módulo `missoes`. Em 26/12/2026:
  - [x] Criar, acompanhar, concluir, abandonar e retomar missões nos dois apps, com etapas e objetivos opcionais. Sem migration nova. Fluxo conferido no desktop com um servidor de teste.
  - [ ] Conferir a tela no celular; depende do APK novo (DEC-2026-12-26-05).
- [x] Histórico de XP por atributo (N3), nos dois apps: tocar num atributo abre os lançamentos por dia, com o evento de origem. Fluxo conferido no desktop com um servidor de teste em 26/12/2026; falta conferir no celular, com o APK novo (DEC-2026-12-26-05).
- [x] Cache local e fila de saída no Android.

**Saída:** você usa o app todos os dias para hábitos e tarefas, inclusive sem internet. Histórias N1–N3, H1–H3, G1–G5.

## Fase 2 — Corpo (1 a 2 semanas)

- Health Connect: passos, caminhadas, peso.
- Treinos de academia e registro leve de alimentação.
- Gráficos de peso e de volume de treino no desktop.

**Saída:** passos e peso entram sozinhos; Vigor sobe sem digitação. Histórias C1–C4.

## Fase 3 — Finanças (1 semana)

- Gastos, categorias, orçamento mensal, metas de poupança, importação de CSV.

**Saída:** um mês fechado com orçamento e uma meta de poupança ativa. Histórias F1–F4.

## Fase 4 — Estudos, notas e carreira (2 semanas)

- Biblioteca com upload de PDF, links e vídeos; função `ingest`.
- Roadmaps com mini-missões; sessões de estudo cronometradas.
- Notas em markdown com busca; conquistas e competências de carreira.

**Saída:** um livro em PDF virou roadmap e você concluiu etapas dele. Histórias E1–E4, NT1, CA1–CA2.

## Fase 5 — Spotify (1 semana)

- Login pelo servidor, coletor a cada 10 minutos, importador da exportação.
- Rankings e gráficos; aviso de reconexão aos 170 dias.

**Saída:** histórico completo importado e rankings batendo com o que você lembra. Histórias S1–S4.

## Fase 6 — Mídia e pessoas (1 semana)

- Livros, filmes e séries; contatos, interações e missões de contato.

**Saída:** histórias M1, P1–P3.

## Fase 7 — Acabamento (contínuo)

- Tela de percentual de conclusão, medalhas, ferrugem dos atributos.
- Widget na tela inicial do Android.
- Créditos e loja de recompensas.
- Ajuste das regras de XP com base em três meses de dados.

## Depois (ideias de módulos)

Sono, humor e diário, viagens, metas anuais, importadores (Goodreads, Trakt, Last.fm), resumo semanal gerado por IA a partir dos seus eventos (sem dados do Spotify, por causa dos termos).

## Ordem e dependências

A Fase 0 e a Fase 1 são pré-requisito de todas. Da 2 à 6 a ordem é livre: cada uma é um módulo isolado, então troque conforme o que mais quiser acompanhar primeiro.
