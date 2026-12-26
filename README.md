# life-rpg

Sistema pessoal de "vida como RPG": um dashboard para desktop (Windows) e um app Android que registram hábitos, tarefas (GTD), missões da vida real, corpo (caminhada, peso, treino, alimentação), finanças, estudos, carreira, pessoas, mídia e músicas ouvidas, e convertem tudo em atributos, XP, níveis e missões.

Uso de uma pessoa só. Não é um produto: não há multiusuário nem metas de escala. O que importa é ser **modular**, para receber novos subaplicativos a cada release.

> Nome provisório. A identidade visual é original: jogos de mundo aberto servem só de referência de mecânicas (atributos que sobem com o uso, missões com objetivos, percentual de conclusão).

## Estado

Fase 1 em andamento, com pendências da Fase 0. Stack decidida em 24/12/2026: Expo + Tauri + Supabase.

Pronto: monorepo, núcleo (eventos, motor de XP, missões) com testes, projeto no Supabase com a migration do núcleo aplicada, e os dois apps com login, registro de eventos reais, cache local e fila de envio para quando não há rede. Módulos prontos: `habitos`, `gtd` e `missoes`, ainda sem teste no celular.

Falta na Fase 0: guardar a sessão no cofre do sistema, reinstalar o APK com a gravação do `xp_ledger` e gerar o instalador do desktop. Detalhes em [docs/roadmap.md](docs/roadmap.md).

## Como rodar

```
pnpm install
pnpm test
pnpm dev:desktop
```

Antes, copie `.env.example` para `.env.local` em `apps/desktop` e em `apps/mobile` e preencha o endereço e a chave publicável do projeto Supabase.

```
pnpm --filter @life-rpg/mobile android
```

## Documentos

| Documento | Conteúdo |
|---|---|
| [docs/arquitetura.md](docs/arquitetura.md) | Stack, componentes, modelo de dados, contrato de módulo, segurança, sync |
| [docs/sistema-rpg.md](docs/sistema-rpg.md) | Atributos, XP, níveis, missões, medalhas, percentual de conclusão |
| [docs/user-stories.md](docs/user-stories.md) | User stories e fluxos por módulo |
| [docs/roadmap.md](docs/roadmap.md) | Fases de execução e critérios de saída |
| [docs/pesquisa/spotify.md](docs/pesquisa/spotify.md) | API do Spotify em dezembro/2026 |
| [docs/pesquisa/projetos-parecidos.md](docs/pesquisa/projetos-parecidos.md) | Projetos de inspiração |
| [docs/pesquisa/stack.md](docs/pesquisa/stack.md) | Comparação de stacks e bancos |

## Estrutura

```
apps/
  desktop/        Dashboard: Vite + React, empacotado com Tauri 2
  mobile/         Android: Expo (React Native)
packages/
  core/           Núcleo: eventos, motor de XP, registro de módulos, schemas Zod
  data/           Acesso ao Supabase, cache local e fila de saída
  modules/        Um pacote por subaplicativo (`habitos`, `gtd`, `missoes` e `demo`, o molde)
supabase/
  migrations/     SQL versionado (núcleo e módulos)
  functions/      Edge Functions (OAuth e coletor do Spotify, ingestão de arquivos)
docs/             Arquitetura, roadmap, user stories, pesquisa
```
