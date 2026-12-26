# Corpo — arquitetura, roadmap e fluxo de tarefas

> Contratos, exclusão e regras de Vigor foram decididos no [ADR](05-adr-contratos-e-vigor.md). Onde houver diferença, ele vence.

## 1. Decisão arquitetural

O módulo Corpo recebe registros normalizados de fontes independentes. Health Connect é a primeira integração; BLE direto é opcional e depende do modelo. Não exigir OKOK nem BLE para concluir a fase. Manter o motor RPG independente de Android, Bluetooth e SDKs nativos.

```mermaid
flowchart TD
  HC[Health Connect] --> A[Adaptador Android HC]
  B[Balança BLE] --> C[Adaptador BLE opcional]
  M[Entrada manual] --> N[Normalização e validação]
  A --> N
  C --> N
  N --> L[Persistência local e fila]
  L --> S[Sincronização Supabase]
  L --> E[Eventos do módulo Corpo]
  S --> D[Desktop e histórico]
  E --> R[Motor RPG / Vigor]
```

O diagrama é conceitual: alinhar a ordem transacional de eventos, fila e persistência ao mecanismo existente antes de implementar. Não criar um segundo motor de eventos.

## 2. Responsabilidades

| Camada | Responsabilidade |
|---|---|
| Mobile Android | Permissões, leitura Health Connect, conexão BLE, estados de sincronização |
| Adaptadores | Converter formatos externos em entradas comuns, sem regras de XP |
| Corpo compartilhado | Schemas Zod, unidades, validação, origem, regras de revisão |
| Persistência e sync | Reutilizar armazenamento local, fila, idempotência e Supabase |
| Motor RPG | Aplicar regras de Vigor e XP a ações elegíveis sem duplicação |
| Desktop | Consultar histórico e gráficos; não depender de APIs Android |

Caminhos candidatos: `apps/mobile`, `packages/modules/corpo`, `packages/data`, `apps/desktop`, `supabase/migrations`. Confirmar nomes e contratos no repositório antes de criar arquivos. Expo Go pode não suportar os módulos nativos; validar development build.

## 3. Fluxos

### Health Connect
1. Verificar disponibilidade e permissões; solicitar leitura de peso e passos.
2. Ler registros paginados e agregados de passos por dia/fuso.
3. Normalizar unidades, origem, ID e horário; validar e persistir localmente.
4. Enfileirar sincronização com chave idempotente; processar revisões e exclusões.
5. Atualizar histórico e eventos elegíveis sem duplicar XP.
6. Exibir status, última leitura e falhas; respeitar revogação. Background e histórico ampliado são opcionais e dependem de permissões.

### Balança
1. Identificar modelo e testar se OKOK exporta dados úteis ao Health Connect.
2. Se necessário, validar protocolo BLE do dispositivo próprio em prova de conceito.
3. Implementar conexão sob demanda, timeout e liberação; comparar resultados com visor e app.
4. Mapear somente campos disponíveis, distinguindo medição de estimativa.
5. Usar o mesmo pipeline de normalização. Se ambas as fontes representarem a mesma pesagem, escolher fonte preferida ou reconciliar explicitamente.

### Offline e conflitos
Persistir entrada e intenção de sincronização de forma consistente com a infraestrutura existente. Repetir envio sem criar duplicatas. Usar ID externo por usuário e origem; agregados por fonte, dia e fuso. Não deduplicar por valor de peso. Definir política de revisão, exclusão e retenção de dados antes da publicação.

## 4. Roadmap — substituição sugerida da seção Fase 2

### Fase 2 — Corpo
- [ ] 2.1 Fundação: contratos, schemas, eventos e persistência.
- [ ] 2.2 Health Connect: disponibilidade, permissões, peso, passos e importação idempotente.
- [ ] 2.3 Experiência: histórico, gráficos, registro manual, treinos e alimentação simplificada.
- [ ] 2.4 RPG: regras de Vigor e XP por ações elegíveis, sem recompensar perda de peso.
- [ ] 2.5 Balança BLE (opcional): identificar modelo, validar protocolo e integrar se houver benefício.
- [ ] 2.6 Validação: testes offline, sincronização, privacidade e aparelho real.

**Saída:** peso e passos importados e sincronizados sem duplicação, histórico disponível no desktop e Vigor funcionando. BLE direto não bloqueia a fase.

Documentos: [escopo](01-corpo-escopo.md), [integrações](02-health-connect-e-ble.md), [dados](03-corpo-dados-e-implementacao.md).

## 5. Fluxo de tarefas e dependências

| ID | Tarefa | Depende de | Aceite |
|---|---|---|---|
| T01 | Inspecionar contratos existentes e definir ADR | — | Interfaces e pontos de integração documentados |
| T02 | Schemas e normalização | T01 | Testes de unidades, origem e campos ausentes |
| T03 | Persistência, fila e idempotência | T02 | Reimportação e retry não duplicam |
| T04 | Adaptador Health Connect e permissões | T01 | Leitura em Android real; negação tratada |
| T05 | Importação de peso e passos | T03, T04 | Dados locais e revisões corretos |
| T06 | Histórico, gráficos e entrada manual | T02, T03 | Visualização com dados simulados e reais |
| T07 | Vigor e XP | T03, T05 | Ações elegíveis sem duplicação |
| T08 | Sync e testes ponta a ponta | T05, T06, T07 | Offline, reconexão e desktop validados |
| T09 | Pesquisa OKOK e prova BLE | T01 | Modelo, campos e viabilidade documentados |
| T10 | Adaptador BLE opcional | T02, T09 | Leitura validada e reconciliação com HC |

```mermaid
flowchart TD
  T01 --> T02 --> T03 --> T05 --> T07 --> T08
  T01 --> T04 --> T05
  T03 --> T06 --> T08
  T01 --> T09 --> T10
  T02 --> T10
```

T04 e T02 podem ocorrer em paralelo após T01. T06 pode começar com fixtures após T02. T09 não bloqueia o MVP. Integrar T10 apenas após validar protocolo e necessidade.

## 6. Critérios transversais

- Permissões mínimas, revogação e estados sem dados visíveis.
- RLS por usuário e consentimento para sincronizar dados de saúde; não registrar payloads sensíveis em logs.
- Testar fuso, alterações retroativas, duplicatas, falhas de rede, reinício e exclusões.
- Não tratar ausência como zero nem confundir massa magra com muscular.
- Atualizar documentação e testes a cada tarefa; não marcar concluído sem validação.
