# Módulo Rádio — especificação e plano de implementação

## Objetivo
Ouvir emissoras pela internet no Android e controlar a reprodução junto ao mapa, com favoritos sincronizados e funcionamento independente do módulo de navegação.

## Escopo MVP
- Buscar por nome, país (BR), estado (Rio de Janeiro) e tags; ordenar por popularidade.
- Listar nome, logo opcional, tags e estado de disponibilidade conhecido.
- Reproduzir, pausar, trocar emissora, mostrar carregamento e erro.
- Favoritar e remover favoritos; cache local da lista e sincronização offline.
- Mini player no mapa e controles de mídia na notificação/tela bloqueada.
- Descobrir emissoras próximas quando houver coordenadas; não confundir sede com alcance FM.

## Arquitetura
- `packages/modules/radio`: schemas Zod, tipos, regras puras, manifesto se necessário.
- `apps/mobile`: telas, adaptador de áudio nativo e serviço de reprodução em segundo plano.
- `apps/desktop`: catálogo/favoritos e player web opcional; verificar CORS e codecs.
- `packages/data`: persistência de favoritos e cache seguindo os stores existentes.
- `supabase/migrations`: tabela `radio_favorites` com identificador da estação, nome e URL de referência, owner e RLS; revisar convenções reais antes de implementar.
- Radio Browser: https://www.radio-browser.info/ e https://api.radio-browser.info/ . Usar servidores disponíveis, User-Agent identificável, timeout, cache e tratamento de falhas. Não assumir que todo registro tem URL válida.
- Preferir `url_resolved`, validar esquema HTTP(S), lidar com redirecionamentos, streams indisponíveis e codecs. Evitar proxy de áudio e não retransmitir conteúdo. Verificar direitos de uso das emissoras.
- Avaliar `expo-audio` e suporte real a background/controles de mídia na versão instalada; se insuficiente, avaliar biblioteca nativa com development build. Testar APK de release no aparelho.

## Dados e eventos
Favoritos são estado sincronizado, não eventos de XP. Cache do catálogo pode expirar. Histórico de escuta é opcional, com consentimento, e não deve gerar um evento por segundo. Se habilitado, definir `radio.listening.completed` com UUID de sessão, duração e timestamp, sem localização. Sem XP no MVP. Não duplicar sessões em retries. Não gravar credenciais ou URLs privadas em logs.

## UX e falhas
- Player único por app; pausar ao perder foco de áudio conforme plataforma; tratar chamadas, fones e interrupções.
- Falha de rede: mostrar erro, permitir retry manual e trocar emissora; não fingir reprodução.
- Offline: favoritos em cache disponíveis, áudio ao vivo exige internet.
- Respeitar permissões e políticas de áudio em segundo plano do Android.
- Não garantir metadados de música; ICY e HLS dependem da emissora e do player.

## Tarefas e critérios
- [ ] Validar endpoints e amostras de emissoras brasileiras; definir contrato e testes de parsing.
- [ ] Implementar catálogo com paginação, timeout e estados vazio/erro.
- [ ] Implementar favoritos local-first, RLS e sincronização idempotente.
- [ ] Implementar player e controles de mídia; validar tela bloqueada e interrupções no Android.
- [ ] Integrar mini player à tela de mapa sem importar o módulo de navegação.
- [ ] Testar perda de rede, stream inválido, troca rápida e retomada.
- [ ] Aceite: ouvir uma rádio no Galaxy com tela bloqueada, alternar mapa e player e recuperar favoritos após sincronização.
