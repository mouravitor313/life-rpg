# life-rpg

Sistema pessoal de "vida como RPG": um dashboard para desktop (Windows) e um app Android que registram hábitos, tarefas (GTD), missões da vida real, corpo (caminhada, peso, treino, alimentação), finanças, estudos, carreira, pessoas, mídia e músicas ouvidas, e convertem tudo em atributos, XP, níveis e missões.

Uso de uma pessoa só. Não é um produto: não há multiusuário nem metas de escala. O que importa é ser **modular**, para receber novos subaplicativos a cada release.

> Nome provisório. A identidade visual é original: jogos de mundo aberto servem só de referência de mecânicas (atributos que sobem com o uso, missões com objetivos, percentual de conclusão).

## O que já funciona

- **Hábitos:** cadastro, marcação e desfazer, sequências, mapa do ano no desktop e lembretes no Android com botão "Feito".
- **Tarefas (GTD):** captura, processamento, listas, projetos, repetição, lembretes, revisão semanal e "compartilhar para o app" no Android.
- **Missões:** etapas, objetivos opcionais, progresso contado pelos registros e prioridades da semana.
- **Personagem:** sete atributos com nível próprio e histórico do que rendeu XP.
- **Sem internet:** tudo é gravado primeiro no aparelho e enviado quando a rede volta.

Como funciona: cada ação vira um **evento**, que nunca é editado nem apagado, e o XP é sempre calculado a partir dos eventos. Mudar uma regra é só recalcular o histórico.

## Roadmap

Cada fase termina num estado usável no dia a dia. Tarefas e critérios de saída em [docs/roadmap.md](docs/roadmap.md).

| Fase | Entrega | Situação |
|---|---|---|
| 0. Fundação | Monorepo, núcleo, banco, login, sincronização e casca dos dois apps | Quase pronta |
| 1. Personagem, hábitos e GTD | Atributos, histórico de XP, hábitos, tarefas e missões | Em testes no celular |
| 2. Corpo | Passos e peso pelo Health Connect, treinos, alimentação e gráficos | A fazer |
| 3. Finanças | Gastos, orçamento mensal, metas de poupança e importação de CSV | A fazer |
| 4. Estudos, notas e carreira | Biblioteca, roadmaps de estudo, notas em markdown e conquistas | A fazer |
| 5. Spotify | Histórico de músicas, rankings e gráficos | A fazer |
| 6. Mídia e pessoas | Livros, filmes, séries, contatos e interações | A fazer |
| 7. Acabamento | Percentual de conclusão, medalhas, widget e recompensas | Contínua |

As fases 0 e 1 são pré-requisito das outras; da 2 à 6 a ordem é livre.

**Falta nas fases 0 e 1:**
- [ ] Conferir no celular o aviso de tarefa, as prioridades da semana e a conclusão de uma missão
- [ ] Guardar a sessão no cofre do sistema
- [ ] Instalador do desktop

## Como rodar

Você precisa de um projeto próprio no [Supabase](https://supabase.com), com as migrations de `supabase/migrations/` aplicadas e um usuário criado no painel.

1. Copie `.env.example` para `.env.local` em `apps/desktop` e em `apps/mobile` e preencha o endereço e a chave publicável do projeto.
2. Instale, teste e abra o dashboard em http://localhost:5173:

```
pnpm install
pnpm test
pnpm dev:desktop
```

3. Para o Android (exige JDK 17, Android SDK e um celular conectado):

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
docs/             Arquitetura, roadmap, user stories, pesquisa
```
