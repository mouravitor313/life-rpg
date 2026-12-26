# Pesquisa: API do Spotify (24/12/2026)

**[V]** = lido hoje em página oficial. **[NV]** = comunidade, terceiros ou conhecimento anterior. As páginas foram lidas por resumo automático e **nenhuma chamada real foi feita**: confirme na prática antes de depender de um detalhe.

## Autorização
- **[V]** Com servidor que guarda o segredo, o fluxo é Authorization Code. PKCE é para apps que não conseguem guardar segredo.
- **[V]** Endereço de retorno: HTTPS obrigatório; HTTP só em `http://127.0.0.1:<porta>` ou `[::1]`. **`localhost` não é aceito.** A comparação é exata.
- **[V]** Access token dura 1 hora. **O refresh token expira 180 dias após a autorização**, e renovar o access token não estende o prazo (apps novos desde 18/06/2026, existentes desde 20/07/2026). Ao expirar, vem `400 invalid_grant`: refazer o login.
- **[V]** A resposta de renovação às vezes traz um refresh token novo; se trouxer, o antigo deixa de valer.

## Níveis de acesso
- **[V]** "Development mode" virou **Personal tier** e "Extended quota" virou **Business tier** (08/12/2026).
- **[V]** Personal: uso pessoal, dono + 5 usuários, **dono precisa de Premium**. Até 25 Client IDs por conta; a cota é por conta.
- **[V]** Business exige empresa registrada e aprovação. Não se aplica.
- **[V]** A documentação não fala em prazo nem em remoção de apps no Personal. **[NV]** Sem Premium, relatos de erro 403.
- **[V]** Novos termos e política valem a partir de 07/01/2027.

## Endpoints
| Endpoint | Scope | Notas |
|---|---|---|
| `GET /me/player/recently-played` | `user-read-recently-played` | **[V]** máximo 50; `after`/`before` em ms; traz `played_at`; sem podcasts |
| `GET /me/top/{artists,tracks}` | `user-top-read` | **[V]** cerca de 4 semanas, 6 meses, 1 ano |
| `GET /me/player/currently-playing` | `user-read-currently-playing` | **[V]** |
| `GET /me/tracks`, `/me/albums` | `user-library-read` | **[V]** |
| `GET /me/playlists`, `/playlists/{id}/items` | `playlist-read-private` | **[V]** `/tracks` virou `/items` |

- **[V]** Consultas em lote de faixas, álbuns e artistas foram removidas em fevereiro e devolvidas ao Personal em dezembro/2026.
- **[V]** Artista: `followers` e `popularity` removidos; **`genres` não aparece mais na referência**. Tratar gêneros como indisponíveis.
- **[V]** Bloqueados para apps novos desde 27/11/2024: audio-features, audio-analysis, recomendações, artistas relacionados, prévias de 30 s.
- **[NV]** Um play conta após cerca de 30 s; o endpoint não devolve o tempo ouvido.

## Limites
- **[V]** 429 traz `Retry-After`. Há um segundo tipo, `"reason":"QUOTA_EXCEEDED"`, que **não** deve ser repetido automaticamente.
- Coleta segura (cálculo nosso): 50 plays de 30 s cabem em 25 minutos, então consultar a cada 5 a 10 minutos sobra.

## Termos e política (vigentes em 07/01/2027)
- **[V]** Política III.13: não analisar o conteúdo do Spotify nem criar métricas de audiência derivadas. **Rankings pessoais esbarram na letra disso.**
- **[V]** Não guardar conteúdo do Spotify indefinidamente.
- **[V]** Proibido alimentar modelo de IA ou "ferramenta de desenvolvimento assistida por IA" com conteúdo do Spotify. Na prática: não colar respostas da API em assistentes.
- **[V]** Atribuição e link para o Spotify; a interface não pode parecer a do Spotify; o segredo não vai em APK.

## Histórico antigo
- **[V]** A exportação "Extended streaming history" cobre a vida toda da conta, em JSON, com tempo tocado, URI, plataforma, motivo de início e fim, e sessão privada.
- **[NV]** Campos `ts`, `ms_played`, `spotify_track_uri`; arquivos `Streaming_History_Audio_*.json`; prazo de até 30 dias.
- **[NV]** Last.fm `user.getRecentTracks` como fonte complementar; usar junto com a API gera duplicatas.

## Lições de projetos abertos **[NV]**
- multi-scrobbler: o `recently-played` pode atrasar minutos ou horas; troca de aparelho faz perder plays.
- your_spotify: importar a exportação **antes** de ligar o coletor evita duplicatas.

## Fontes
- https://developer.spotify.com/documentation/web-api/concepts/authorization
- https://developer.spotify.com/documentation/web-api/concepts/redirect_uri
- https://developer.spotify.com/blog/2026-06-18-refresh-token-expiration
- https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers
- https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers
- https://developer.spotify.com/documentation/web-api/concepts/rate-limits
- https://developer.spotify.com/blog/2026-07-23-web-api-quota-updates
- https://developer.spotify.com/personal/documentation/web-api/references/changes/december-2026
- https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide
- https://developer.spotify.com/blog/2024-11-27-changes-to-the-web-api
- https://developer.spotify.com/documentation/web-api/reference/get-recently-played
- https://developer.spotify.com/personal/documentation/web-api/reference/get-an-artist
- https://developer.spotify.com/policy
- https://developer.spotify.com/terms
- https://support.spotify.com/us/article/understanding-my-data/
- https://github.com/Yooooomi/your_spotify
- https://docs.multi-scrobbler.app/configuration/sources/spotify
