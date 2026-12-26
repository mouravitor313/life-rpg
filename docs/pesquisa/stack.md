# Pesquisa: stack (24/12/2026)

Versões conferidas hoje em páginas oficiais, salvo quando marcado como não verificado.

## Clientes
| Opção | Health Connect | Notificações e widget | Código em comum com o desktop | Veredito |
|---|---|---|---|---|
| Web + Capacitor 8.5 + Tauri | Plugin comunitário (`@capgo/capacitor-health`) | Alarme exato pede permissão; widget só por terceiros | Máximo: uma interface | Segunda opção |
| Tauri 2 também no Android | Nenhum plugin encontrado | Plugins em versão 0.x | Máximo | Descartada |
| **Expo SDK 58 / React Native 0.88** | `react-native-health-connect`, ativo | Entrega `alarmClock`; widget Android oficial (novo) | Lógica sim, telas não | **Recomendada** |
| Flutter 3.50 | Pacote `health` 14, maduro | `home_widget` | Total, em Dart | Boa, fora do TypeScript |
| Kotlin Multiplatform | Nativo | Nativo | Total, em Kotlin | Mais lenta para este perfil |

- Segundo plano no Expo: mínimo de 15 minutos, não exato, não roda com o app encerrado. Serve para sincronizar saúde, não para lembretes.
- Sem loja: APK por Gradle local ou `eas build --local`, instalado direto no aparelho.
- `react-native-health-connect` 6.0 exige React Native 0.89 (SDK 59, em beta desde 16/12). Ficar na linha 5.x.
- Desktop: Tauri 2.13 (07/12/2026).

## Dados
**Supabase, plano grátis:** 500 MB de banco, 1 GB de arquivos, 50 MB por arquivo, 2 projetos ativos, pausa após 1 semana sem atividade, **sem backup automático**. Não confirmado: `pg_cron`, `pg_net` e Vault no plano grátis.

| Alternativa local-first | Estado |
|---|---|
| PowerSync | SDK React Native estável; Tauri em alpha. Caminho de evolução se o offline apertar |
| Zero | Estável desde março/2026; exige hospedar um servidor |
| TanStack DB | 1.0 ainda em candidata |
| Turso Sync | Estabilidade não confirmada; Supabase anunciou a compra da Turso em 10/2026 |
| PocketBase | Repositório arquivado em 26/10/2026. Evitar |

**Servidor em casa + Tailscale:** o mais privado, mas depende de um PC sempre ligado e de você operar backup e atualização.

## Onde rodar o coletor do Spotify
| Onde | Limite no plano grátis |
|---|---|
| **Supabase `pg_cron` + Edge Function** | Recomendado: segredo e banco no mesmo lugar |
| Cloudflare Workers Cron | 5 gatilhos por conta |
| Vercel Hobby | No máximo a cada 15 minutos, com variação de 15 |
| GitHub Actions | Costuma atrasar (não verificado) |

Atenção: o `pg_net` guarda a chave decifrada na fila até enviar a requisição; não criar papéis extras de leitura no banco.

## Segurança sem tela de login
Uma conta no Supabase Auth com cadastro desligado, RLS em todas as tabelas, buckets privados, clientes só com a chave publicável. Chave fixa no APK é mais fraca.

## Schema e gráficos
- Migrations em SQL pelo Supabase CLI, tipos gerados por `supabase gen types`, Zod no núcleo.
- Drizzle 1.0 ainda em candidata; usar só se precisar de query builder no servidor.
- Recharts como padrão, ECharts para heatmaps (versões não verificadas).

## Fontes
- https://supabase.com/pricing.md
- https://supabase.com/docs/guides/platform/free-project-pausing
- https://supabase.com/docs/guides/functions/schedule-functions
- https://expo.dev/changelog/sdk-58.md
- https://expo.dev/changelog/sdk-59-beta.md
- https://docs.expo.dev/versions/latest/sdk/background-task/
- https://github.com/matinzd/react-native-health-connect/releases
- https://v2.tauri.app/blog/tauri-2.13/
- https://ionic.io/blog/capacitor-8-5-released
- https://pub.dev/packages/health
- https://docs.powersync.com/resources/feature-status.md
- https://zero.rocicorp.dev/docs/release-notes
- https://github.com/pocketbase/pocketbase/releases
- https://tailscale.com/pricing
- https://developers.cloudflare.com/workers/platform/limits/
- https://vercel.com/docs/schedules
- https://orm.drizzle.team/docs/latest-releases
