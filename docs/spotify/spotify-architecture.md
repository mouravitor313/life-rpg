# Desenho técnico proposto — Spotify

Documento complementar, não implementação. Revisar `docs/arquitetura.md`, `docs/sistema-rpg.md` e `AGENTS.md` antes de codar. Identificadores em inglês; interface e documentação em português.

## Componentes
- `packages/modules/spotify`: manifesto, schemas Zod, tipos e funções puras de apresentação/normalização quando permitido; fixtures exclusivamente sintéticas. Não importar outros módulos.
- `apps/desktop` e `apps/mobile`: conexão, status, reconexão e telas permitidas; registrar módulo em ambos. Cache de dados Spotify apenas se necessário e permitido; não usar fila offline genérica para segredos.
- `supabase/functions/spotify-*`: início OAuth autenticado, callback, refresh, poll e disconnect. Callback valida state de uso único e vínculo ao dono; cron usa autenticação interna. Segredos no servidor, nunca em variáveis públicas ou APK.
- `supabase/migrations`: tabelas prefixadas `spotify_`, RLS e políticas na mesma migration. Usar Vault ou mecanismo privado apropriado para tokens; tabelas de credenciais não acessíveis ao cliente. Não usar service role no app.

## Modelo conceitual (validar antes de criar)
| Entidade | Conteúdo mínimo | Observação |
|---|---|---|
| spotify_connection | owner, status, authorized_at, expires_at, referência ao segredo | tokens em área privada; expor somente status seguro |
| spotify_sync_state | owner, cursor, last_success_at, erro sanitizado | lock com prazo; não avançar em falha |
| spotify_plays | owner, source, source_key, played_at, track_uri opcional, ms_played opcional | somente se permitido; retenção e exclusão explícitas |
| spotify_imports | owner, import_id, contagens, status | sem JSON bruto ou nomes de arquivos sensíveis |

Não criar tabelas de histórico antes de resolver a política. Definir TTL, limpeza e exclusão em cascata conforme fonte e autorização. Não presumir que exportação elimina restrições. Não copiar conteúdo Spotify para `events` ou `xp_ledger`, pois o núcleo é append-only e pode conflitar com exclusão. Se necessário, usar evento operacional sem conteúdo pessoal Spotify, após avaliação.

## Coleta
1. Cron aciona função autenticada; adquirir lock por conexão e verificar status.
2. Renovar access token quando necessário; em invalid_grant descartar credenciais e solicitar reconexão. Atualizar refresh token atomicamente quando retornado.
3. Consultar recentemente reproduzidas com cursor e janela de sobreposição; percorrer páginas conforme resposta. Registrar atraso e lacunas; não garantir cobertura integral.
4. Persistir apenas dados permitidos, deduplicar e avançar cursor após sucesso. Repetir execução deve ser seguro. Tratar 429 comum com Retry-After; quota excedida requer pausa e intervenção, não loop.
5. Liberar lock; registrar métricas operacionais sem tokens, URIs ou payloads pessoais.

## Importação e reconciliação
Ler arquivos no cliente e validar com limites de tamanho. Usar prévia e confirmação. Exportação e API têm granularidade e timestamps diferentes: validar semântica em fixtures e dados locais. Chave estável por registro de origem, com tratamento de ocorrências idênticas legítimas. Não usar só track + dia. Para sobreposição entre fontes, reconciliar por URI e janela temporal conservadora; manter origem e ambiguidades, não apagar automaticamente. Testar importação repetida, API antes/depois da importação e músicas repetidas em sequência. Se não for possível reconciliar com segurança, apresentar conflito ou separar fontes.

## Estatísticas e RPG
Top pessoal oficial: consultar `/me/top/{type}` com `user-top-read`; não equivale a contagens por período de calendário. Histórico recente: `user-read-recently-played`. Não usar endpoints de áudio ou recomendações como dependência. Para métricas locais, exigir validação explícita da política; duração da faixa não é tempo ouvido. Não usar dados Spotify em IA, nem premiar plays ou automatizar reprodução. Eventos e XP são opcionais e não devem conter dados que precisem ser apagados.

## Segurança e privacidade
State de OAuth de uso único, validação de sessão e redirect exato; TLS; segredo e refresh só no servidor. RLS em tabelas novas, acesso mínimo, logs sem dados sensíveis. Desconectar: parar cron para a conta, revogar localmente, excluir dados e caches abrangidos dentro do prazo da política (atualmente cinco dias após desconexão na política anunciada para janeiro); documentar backups e testar exclusão. Não usar respostas reais em testes ou assistentes.

## Referências
- https://developer.spotify.com/personal/documentation/policy
- https://developer.spotify.com/personal/documentation/web-api/concepts/authorization
- https://developer.spotify.com/blog/2026-06-18-refresh-token-expiration
- https://developer.spotify.com/personal/documentation/web-api/references/changes/december-2026
