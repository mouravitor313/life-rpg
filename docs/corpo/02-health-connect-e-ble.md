# Integração Android: Health Connect e balança

## Health Connect
Implementar adaptador no `apps/mobile`, com ponte nativa compatível com a versão Expo do projeto. Validar biblioteca e build Android real antes de fixar dependência. Não pressupor suporte do OKOK International: conferir permissões e dados efetivamente publicados no aparelho.

1. Verificar disponibilidade do Health Connect e versão do Android.
2. Declarar e solicitar apenas leitura de peso e passos inicialmente; incluir sessões de exercício e composição corporal somente quando usados.
3. Ler em páginas e janelas de tempo; registrar cursor e sobreposição para recuperar atrasos. Usar mudanças/exclusões quando disponíveis e reconciliar reimportações.
4. Para passos, preferir agregação do Health Connect para evitar somar fontes sobrepostas. Definir fuso do dia e tratar mudanças retroativas como revisão do total diário.
5. Iniciar sincronização ao abrir app e por botão; background apenas se suportado e autorizado. Histórico ampliado requer permissão específica.
6. Mostrar estado: conectado, indisponível, permissão negada, sem dados, última sincronização e erro recuperável.
7. Não escrever de volta no Health Connect no MVP; evitar ciclos de importação.

## Balança OKOK
1. Identificar marca/modelo e verificar documentação ou bibliotecas públicas compatíveis.
2. Testar se OKOK publica peso e composição no Health Connect; se suficiente, não implementar BLE.
3. Se necessário, realizar prova de conceito com dispositivo próprio: verificar serviços GATT, dados transmitidos e comportamento durante pesagem, respeitando permissões e sem assumir protocolo universal.
4. Implementar adaptador isolado, conexão sob demanda, cancelamento, timeout, reconexão e liberação de recursos. Evitar disputa com OKOK pela conexão.
5. Validar peso e unidades contra visor e app em várias pesagens. Documentar quais campos são medidos, estimados pelo app ou indisponíveis. Não inventar composição corporal a partir de peso.
6. Testar permissões Bluetooth conforme versão Android e dispositivo físico. Não registrar identificadores ou payloads sensíveis em logs.
7. Se protocolo não for compatível ou não expuser os dados, manter registro manual e Health Connect para outras fontes.

## Referências
- https://developer.android.com/health-and-fitness/health-connect
- https://developer.android.com/health-and-fitness/health-connect/get-started
- https://developer.android.com/develop/connectivity/bluetooth/ble/overview
