# Roadmap — Rádio e navegação

No roadmap principal, é a **Fase 8** (issues `[R01]` a `[R13]`).

Proposta de nova fase opcional após a fundação e a fase 1. Não renumerar fases existentes sem necessidade. Referências: `docs/roadmap.md`, `docs/arquitetura.md`, `docs/radio.md`, `docs/gps.md`.

## Fase A — Prova de conceito
- [ ] Validar Expo/React Native Maps no Android de release, chave Google e satélite.
- [ ] Validar streams de rádios brasileiras e áudio com tela bloqueada.
- [ ] Conferir custos, permissões, compatibilidade e limites dos provedores.

## Fase B — Rádio
- [ ] Catálogo Radio Browser com filtros e tratamento de erros.
- [ ] Player, controles de mídia, favoritos e cache local.
- [ ] Sincronização de favoritos com RLS e testes de reconexão.
- Saída: ouvir rádio com tela bloqueada e recuperar favoritos no outro aparelho.

## Fase C — Mapa
- [ ] GPS em primeiro plano, mapa normal/satélite, centralização e permissões.
- [ ] Rádios próximas com coordenadas e mini player.
- [ ] Testar GPS sem rede e comportamento quando mapa/stream indisponíveis.
- Saída: usar mapa e rádio simultaneamente no Android durante deslocamento.

## Fase D — Opcional
- [ ] Sessões de passeio com início/pausa/fim, localização em segundo plano e privacidade.
- [ ] Resumo no desktop e integração por eventos com missões, sem coordenadas no ledger.
- [ ] Avaliar rotas e navegação guiada, custos e cobertura antes de contratar.
- [ ] Histórico de escuta opcional e metadados quando disponíveis.

## Regras de integração
Manter módulos independentes; UI compartilhada apenas na composição do app. Reusar `packages/core`, `packages/data`, Zod e fila de saída. Não registrar posição contínua em `events`. Não criar FastAPI para o MVP. Não gerar XP por ouvir rádio ou velocidade. Desktop pode oferecer favoritos e resumos sem GPS. Testar offline, sincronização idempotente, permissões e RLS. Revisar convenções existentes antes de migrations.

## Inserção no roadmap principal
Adicionar ao final de `docs/roadmap.md` uma seção de fase opcional com link para este documento. A ordem é livre após fases 0 e 1; não altera as fases já concluídas.
