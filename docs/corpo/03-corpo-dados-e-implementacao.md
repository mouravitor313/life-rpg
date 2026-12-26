# Corpo — contrato, persistência e tarefas

> Contratos, exclusão e regras de Vigor foram decididos no [ADR](05-adr-contratos-e-vigor.md). Onde houver diferença, ele vence.

## Integração com o projeto
Seguir `docs/arquitetura.md`, `docs/sistema-rpg.md` e o contrato de módulos existente. Proposta: `packages/modules/corpo` para schemas e regras puras; `apps/mobile` para integrações nativas; `packages/data` para persistência e fila; `apps/desktop` para visualização; migrations em `supabase/migrations`. Ajustar nomes à implementação real.

## Contrato conceitual (não é migration pronta)
```json
{
  "schemaVersion": 1,
  "kind": "weight",
  "value": 80.2,
  "unit": "kg",
  "measuredAt": "2026-12-26T12:00:00-03:00",
  "source": "health_connect",
  "sourceRecordId": "example-id",
  "sourceApp": "example.package"
}
```
Valores ilustrativos. Identidade do usuário vem da sessão, não de campo confiável do cliente. Para passos, usar intervalo diário e fuso; para treino, início/fim e tipo. Campos opcionais de composição devem ter unidades explícitas e origem. Distinguir dados medidos e estimados.

## Eventos e sincronização
- Adaptadores convertem dados em entradas validadas por Zod; núcleo recebe eventos imutáveis.
- Chave de idempotência por usuário, origem e ID externo; para agregados, por fonte, dia e fuso. Persistir chave de importação e revisão de forma transacional para resistir a retries.
- Não deduplicar somente por peso: duas pesagens iguais podem ser legítimas. Se BLE e Health Connect representarem a mesma pesagem, preferir uma fonte configurada ou conciliar explicitamente.
- Correções e exclusões da origem geram eventos compensatórios/revisões, sem editar eventos antigos. Definir política de retenção e exclusão definitiva de dados pessoais separadamente.
- Reutilizar fila offline e mecanismo de XP existentes. XP por ação elegível, não por quantidade de peso perdido; recomputar sem duplicar em reimportação.
- RLS por usuário, consentimento antes de enviar dados ao Supabase, transporte seguro, sem dados de saúde em logs. Revogar permissão interrompe novas leituras; oferecer controle de dados já sincronizados.

## Checklist
- [ ] Confirmar contrato de eventos e regras de Vigor.
- [ ] Criar schemas, testes de normalização e adaptadores simulados.
- [ ] Implementar leitura Health Connect e tela de permissões no Android.
- [ ] Implementar importação idempotente, fila e reconciliação de alterações.
- [ ] Criar telas de histórico e gráficos desktop; entrada manual.
- [ ] Testar em aparelho real: permissões negadas/revogadas, offline, reinício, duplicatas, fuso e sincronização.
- [ ] Validar XP e RLS com conta real.
- [ ] Investigar BLE em épico separado, condicionado ao modelo.

## Trecho sugerido para `docs/roadmap.md`
Na Fase 2 — Corpo, detalhar: Health Connect (peso e passos, importação idempotente, permissões e sync offline); gráficos e registros manuais; composição corporal quando disponível. Criar subépico opcional de balança OKOK BLE após prova de conceito. Saída: peso e passos sincronizados sem duplicação, gráficos e Vigor funcionando; BLE não bloqueia a fase.
