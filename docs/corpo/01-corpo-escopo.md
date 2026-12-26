# Corpo — escopo e requisitos

## Objetivo
Registrar peso e atividade física com o mínimo de digitação, alimentar gráficos e integrar o módulo de corpo ao motor de eventos e Vigor do Life RPG. Complementa a Fase 2 de `docs/roadmap.md`; não substitui o roadmap.

## Entregas
- MVP: leitura autorizada de peso e passos via Health Connect no Android, histórico e sincronização offline com desktop.
- Em seguida: caminhadas, registro manual de treino e alimentação leve, gráficos de peso e volume de treino.
- Opcional: composição corporal e balança BLE direta, após identificação do modelo e validação do protocolo.
- Entrada manual sempre disponível, identificada como manual.

## Histórias propostas (alinhar IDs com docs/user-stories.md)
- Como usuário, autorizo apenas os dados que quero importar e posso revogar acesso.
- Como usuário, vejo a última pesagem e passos por dia, inclusive offline.
- Como usuário, vejo origem e horário de cada medição e posso corrigir registros sem apagar o histórico.
- Como usuário, recebo XP por ações elegíveis sem duplicação ao sincronizar.
- Como usuário, acompanho tendências sem que oscilações de peso gerem punição ou recompensas automáticas.

## Critérios de saída
- Peso e passos chegam do celular e aparecem no desktop após sincronização.
- Reimportar não duplica eventos ou XP; revogação e ausência de dados são tratadas.
- Gráficos mostram unidades, datas e origem; dados ausentes não viram zero.
- Testes de importação, offline, reconciliação e regras de XP passam.
- BLE não bloqueia a entrega do MVP.
