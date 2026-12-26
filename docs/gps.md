# Módulo Navegação — GPS e mapa

## Objetivo
Mapa com posição atual, modo satélite e acompanhamento durante deslocamentos, integrado visualmente ao rádio. Não é inicialmente um navegador curva a curva.

## MVP
- Android: solicitar localização em uso com explicação; mostrar posição, precisão e botão centralizar.
- Mapa normal e satélite; orientação quando disponível; modo seguir e pan manual.
- Mostrar emissoras próximas com coordenadas válidas (opcional se catálogo incompleto).
- Player compacto integrado por composição de UI; não criar dependência entre módulos.
- Sem permissão: mapa utilizável sem posição; sem GPS: mostrar estado e última posição com horário.
- Sem internet: GPS pode funcionar, mas mapa, rádio e rotas dependem de rede/cache permitido.

## Stack
- `expo-location` para localização; `react-native-maps` com provedor Google no Android, compatível com SDK Expo instalado. Alternativa avaliar MapLibre com fornecedor de tiles licenciado.
- Configurar Google Cloud, chave restrita por package e certificado, faturamento e alertas; conferir preços e quotas antes de ativar. Não presumir que rotas, Places ou Navigation SDK sejam gratuitos.
- Fontes: https://docs.expo.dev/versions/latest/sdk/location/ ; https://docs.expo.dev/versions/latest/sdk/map-view/ ; https://developers.google.com/maps/billing-and-pricing/pricing
- GPS é do aparelho; mapas são camada visual. Não requer servidor Python.
- Rotas e instruções curva a curva ficam para fase posterior, com avaliação de provedores, modos bicicleta e cobertura local. Não prometer navegação offline.

## Arquitetura
- `packages/modules/navegacao`: tipos e funções puras para distância, filtros e sessões; manifesto se necessário.
- `apps/mobile`: mapa, permissões, localização e UI de navegação.
- `packages/data`: somente dados persistentes escolhidos; não sincronizar cada ponto GPS.
- `apps/desktop`: futuro resumo de trajetos, não GPS contínuo.
- Integração de rádio por composição na camada do app, sem importação entre módulos.
- Coordenadas WGS84, latitude/longitude validadas; timestamps e precisão em metros. Ignorar amostras antigas ou imprecisas; calcular distância com filtros para ruído.

## Privacidade e energia
- Localização em primeiro plano no MVP; background apenas em sessão iniciada explicitamente, com permissões e serviço/notificação exigidos pelo Android.
- Atualizações adaptativas por tempo/distância, sem polling constante em repouso; parar watchers ao sair/encerrar.
- Não enviar coordenadas ao backend por padrão. Busca de rádio por proximidade pode ser local ou enviar área aproximada com consentimento.
- Histórico de trajetos opcional, desligado por padrão; definir retenção, exclusão e proteção antes de habilitar. Não registrar residência automaticamente.
- Mapas e satélite podem enviar dados ao provedor; informar usuário e revisar termos.

## Fase posterior: passeios
- Iniciar/pausar/encerrar sessão de caminhada ou bicicleta; distância, duração, trajeto local opcional.
- Definir evento `navigation.trip.completed` apenas após confirmação e critérios mínimos; UUID estável, sem pontos GPS no evento.
- Evitar XP por velocidade ou distância sem limites; se houver XP, definir regras e deduplicação nos dois apps.
- Avaliar rotas, instruções e custo separadamente; testar deslocamentos reais com segurança.

## Tarefas e aceite
- [ ] Prova de conceito de mapa Google e satélite no APK de release; validar chave e faturamento.
- [ ] Permissão em uso, localização, centralização, precisão e erros.
- [ ] Marcadores de rádios com coordenadas e filtro por distância.
- [ ] Mini player sobre mapa; manter mapa utilizável se rádio falhar.
- [ ] Testar em ambiente externo, permissão negada, GPS desligado e rede ausente.
- [ ] Avaliar background e consumo de bateria antes de gravar trajetos.
- [ ] Aceite: mapa acompanha posição real, alterna satélite e ruas e mantém player funcional.
