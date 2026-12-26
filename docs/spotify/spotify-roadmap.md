# Fase 5 — Spotify: plano de execução

Data de referência: 26/12/2026. Complementa `docs/roadmap.md`, S1–S4 e `docs/pesquisa/spotify.md`. Uso pessoal, sem multiusuário. Não pressupõe autorização para armazenar ou analisar dados da API.

> **Decisão vigente:** o risco de termos do ranking pessoal e da guarda do histórico foi aceito em 26/12/2026 (DEC-2026-12-26-04, em [arquitetura.md](../arquitetura.md)). O Gate 0 continua valendo para definir quais dados guardar, por quanto tempo e como apagá-los. Se ele concluir por não guardar histórico, a decisão precisa ser revista antes de S2 e S3.

## Gate 0 — viabilidade e política
- [ ] Ler os termos e a política vigentes e os anunciados para 07/01/2027; registrar decisão sobre histórico, retenção, agregações pessoais e gamificação. A seção III.13 proíbe análise do conteúdo e métricas derivadas; não presumir que uso pessoal ou exportação autoriza rankings. A III.2 proíbe manipulação de reproduções e a III.14 restringe IA. Solicitar esclarecimento escrito se necessário.
- [ ] Verificar conta Premium do dono, app Personal, usuário autorizado e redirect URI no Dashboard.
- [ ] Solicitar Extended streaming history na página de privacidade. Tratar arquivo como dado pessoal, fora do Git e de ferramentas de IA.
- [ ] Fazer chamadas reais locais com credenciais próprias, sem compartilhar respostas: verificar recently-played, paginação, atraso, campos, escopos e limites. Registrar apenas resultados técnicos sem conteúdo pessoal.
- [ ] Definir quais dados e operações são permitidos para API e, separadamente, para exportação pessoal. Se não houver base clara para rankings/XP/armazenamento, manter desligados; entregar conexão e consulta permitida, ou entrada manual independente.

## S1 — conexão
- [ ] Criar app Personal; configurar secrets e callback HTTPS no Supabase. Authorization Code no servidor; state de uso único, expiração e vínculo à sessão do dono. Não colocar tokens em apps ou logs.
- [ ] Persistir autorização original, expiração estimada, refresh token rotativo e status em armazenamento privado acessível só ao servidor. Renovar sob exclusão mútua; usar expires_in, preservar refresh anterior se não houver novo. Não estender prazo original ao renovar.
- [ ] Expor status e botão conectar/desconectar no desktop e mobile; tratar invalid_grant, revogação e falhas. Avisar por volta do dia 170 (dez dias antes de seis meses, conforme Dashboard); reconectar explicitamente.
- [ ] Desconectar interrompe coleta e elimina dados pessoais Spotify abrangidos pela política em até cinco dias; definir exclusão de caches e derivados e tratamento de backups antes de coletar. Não gravar conteúdo Spotify em events imutáveis.

## S2 — importação (condicionada ao gate)
- [ ] Criar importador local com prévia, seleção de arquivos, validação e relatório de erros. Não enviar JSON bruto ao servidor; excluir arquivos temporários após uso. Respeitar consentimento e política aplicável também à exportação.
- [ ] Normalizar timestamps, URI, duração efetiva e origem; aceitar campos ausentes e episódios conforme escopo. Separar registros de áudio e vídeo para não duplicar.
- [ ] Idempotência por identidade determinística do registro, preservando repetições legítimas. Importar novamente sem duplicar. Reconciliar sobreposição com API sem inventar duração; manter conflitos para revisão.
- [ ] Testar com fixtures sintéticas: arquivo inválido, fuso, duplicação, reprodução repetida, sessão privada e dados incompletos. Não versionar dados reais.

## S3 — coleta e visualização (condicionada ao gate)
- [ ] Edge Function agendada a cada 10 min via pg_cron/pg_net; autenticação interna, segredo no Vault, lock e cursor persistido. Paginar e sobrepor janela para atraso; avançar checkpoint apenas após persistência. Monitorar lacunas, falhas e última coleta.
- [ ] GET recently-played com user-read-recently-played; tratar 401, 403, 429 (Retry-After e QUOTA_EXCEEDED), timeout e backoff. Não prometer histórico completo: endpoint limitado e pode haver atrasos ou lacunas.
- [ ] Armazenar somente dados permitidos e necessários, com origem e retenção definida. RLS em toda tabela nova, acesso restrito ao dono; credenciais e escrita de coleta apenas no servidor. Não expor tokens ao cliente.
- [ ] Se autorizado, rankings por período, calendário e duração: distinguir ms_played da exportação de duração da faixa na API; não somar duração como tempo real ouvido. Mostrar cobertura e fuso. Caso contrário, usar apenas recursos oficiais permitidos, como top pessoal via endpoint, sem métricas derivadas.
- [ ] Mostrar atribuição e links para Spotify quando exibir conteúdo; UI original. Não enviar conteúdo a IA.

## S4 — reconexão e RPG
- [ ] Aviso de reconexão com data calculada a partir da autorização, e estado de coleta pausada. Missão opcional apenas se compatível com política; nunca premiar quantidade de plays, minutos ou repetição de músicas.
- [ ] Se houver evento de manutenção, usar payload mínimo sem conteúdo Spotify, sem XP por reprodução e com idempotência. Avaliar se evento é necessário; preferir status mutável para conexão.
- [ ] Testar expiração, revogação, desconexão, falhas de rede e retomada; pnpm typecheck e pnpm test. Conferir desktop e Android.

## Saída
Conexão e reconexão funcionais, coleta permitida com lacunas visíveis, importação idempotente quando autorizada e visualização dentro dos limites validados. Se o histórico/rankings não forem autorizados, registrar bloqueio explícito e ajustar S2/S3 antes de marcar a fase concluída.

## Referências
- https://developer.spotify.com/personal/documentation/policy
- https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers
- https://developer.spotify.com/personal/documentation/web-api/reference/get-recently-played
- https://developer.spotify.com/blog/2026-06-18-refresh-token-expiration
- https://support.spotify.com/us/article/understanding-my-data/
