# AGENTS.md — life-rpg

App pessoal de um usuário só (desktop + Android + Supabase). Regras do portfólio em `..\AGENTS.md`; em conflito, este arquivo vence.

## Antes de codar
- Leia `docs/arquitetura.md` (contrato de módulo) e a fase atual em `docs/roadmap.md`.
- Idioma: documentação e textos de interface em português; identificadores de código em inglês.

## Regras
- **Módulos não se importam entre si.** Um módulo fala com o resto só por eventos (`packages/core`). Dependência direta entre `packages/modules/*` é erro.
- **XP só nasce de evento.** Nenhuma tela grava XP direto; ela emite um evento e o motor pontua.
- **Toda tabela nova tem RLS ligado** e política restrita ao dono, na mesma migration que cria a tabela.
- **Merge feito, Supabase atualizado.** Depois de cada merge na `main`, aplique as migrations e publique as Edge Functions dele no Supabase do projeto, sem pedir de novo (DEC-2026-12-26-09). Uma migration por vez, e o arquivo passa a ter a versão registrada no banco. PR aberto não entra no banco real, e migration que apaga dados existentes ainda precisa de confirmação.
- **Segredos nunca nos clientes.** Client secret e refresh token do Spotify e a chave secreta do Supabase vivem só nas Edge Functions. Nada de `.env*` no Git.
- **Dados do Spotify não vão para assistente de IA.** Os termos do Spotify proíbem colar respostas da API em ferramenta de IA. Para testes, use fixtures sintéticas em `packages/modules/spotify/fixtures/`.
- **Registros criados no Android levam UUID gerado no cliente** e são gravados por upsert idempotente.
- Identidade visual original: não copiar nome, arte, fontes nem telas de jogos existentes.

## Comandos
Na raiz, com pnpm:
- `pnpm install`: dependências de todo o monorepo.
- `pnpm test`: testes (núcleo, dados, módulos e Edge Functions).
- `pnpm typecheck`: tipos em todos os pacotes.
- `pnpm dev:desktop`: dashboard no navegador, em http://localhost:5173.
- `pnpm --filter @life-rpg/desktop tauri dev`: dashboard na janela do Tauri.
- `pnpm build:installer`: gera o instalador do dashboard para Windows em `apps/desktop/src-tauri/target/release/bundle/nsis/` (fora do Git). Instala por usuário, sem administrador. Exige `apps/desktop/.env.local` só com a URL e a chave publicável do Supabase; sem isso, ou com outra variável `VITE_`, o comando falha.
- `pnpm --filter @life-rpg/mobile export:android`: empacota o JavaScript do Android (não exige JDK).
- `pnpm --filter @life-rpg/mobile android`: gera e instala o APK (exige JDK 17, Android SDK e celular conectado).
- Em `apps/mobile/android`, `.\gradlew.bat assembleRelease "-PreactNativeArchitectures=arm64-v8a"`: gera só o APK, em `app/build/outputs/apk/release/`. Se a pasta não existir, ou se `app.json` ou os pacotes nativos mudaram, antes rode `npx expo prebuild --platform android` em `apps/mobile`.
- `node scripts/github/sync.mjs`: cria no GitHub as issues de `scripts/github/tasks.mjs` que ainda não existem. Não altera as existentes; o estado das tarefas é o do GitHub.

Antes de entregar: `pnpm typecheck` e `pnpm test` passando.
