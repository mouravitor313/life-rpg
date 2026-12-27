# User stories e fluxos

Formato: a história, depois o fluxo em passos e o evento que ela emite (é o evento que gera XP e avança missões). "Fase" aponta para [roadmap.md](roadmap.md).

## Núcleo (Fase 1)

**N1. Ver meu personagem.** Quero abrir o app e ver nível, atributos e missões ativas, para saber onde estou.
- Fluxo: abrir → tela inicial com nível, sete atributos em barras, missões do dia, últimos eventos.

**N2. Criar uma missão.** Quero criar uma missão com objetivos, para transformar uma meta em etapas.
- Fluxo: Nova missão → tipo e atributo → objetivos (cada um com um filtro de evento ou marcação manual) → objetivos opcionais → prazo.
- Evento: `quest.created`; ao concluir, `quest.completed`.

**N3. Ver o que me rendeu XP.** Quero o histórico de XP, para confiar nos números.
- Fluxo: tocar num atributo → lista de lançamentos com o evento de origem.

**N4. Percentual de conclusão.** Quero uma tela de 100% do período, para ver o todo.

## Hábitos (Fase 1)

**H1. Marcar um hábito em um toque.** No Android, quero marcar da tela inicial ou da notificação.
- Fluxo: notificação no horário → botão "Feito" → grava local → envia quando houver rede.
- Evento: `habit.checked`; para desfazer a marcação do dia, tocar de novo (`habit.unchecked`).

**H2. Criar hábito.** Nome, frequência (diária, dias da semana, N por semana), horário do lembrete, dificuldade, atributo.

**H3. Ver sequências.** No desktop, um mapa de calor do ano por hábito.

## GTD (Fase 1)

**G1. Capturar sem pensar.** Quero jogar qualquer coisa na caixa de entrada em dois toques, inclusive compartilhando um link de outro app.
- Fluxo: botão flutuante ou "Compartilhar → life-rpg" → texto → salvo na caixa de entrada.
- Evento: `inbox.captured`.

**G2. Processar a caixa de entrada.** Para cada item: é acionável? Não → lixo, referência (vira nota ou item da biblioteca) ou algum dia. Sim → menos de 2 minutos? faça; senão vira próxima ação (com contexto), projeto, aguardando ou agenda com lembrete.
- Evento: `inbox.processed`; ao zerar, `inbox.zero`.

**G3. Próximas ações por contexto.** Listas "computador", "rua", "casa", "ligações".
- Evento: `task.completed`.

**G4. Lembretes.** Data e hora, com repetição; a notificação chega mesmo com economia de bateria.

**G5. Revisão semanal guiada.** Um roteiro: zerar caixa de entrada, revisar projetos, aguardando, algum dia, e escolher as missões da semana.
- Evento: `review.weekly.completed`.

## Corpo (Fase 2)

Payloads, ids e regras de XP: [ADR do Corpo](corpo/05-adr-contratos-e-vigor.md). Os eventos não levam medidas; elas ficam nas tabelas do módulo.

**C1. Passos e caminhadas automáticos.** Quero que os passos e as caminhadas venham do Health Connect, sem digitar.
- Fluxo: permissão uma vez → sincronização ao abrir o app e por botão; em segundo plano só se o Android permitir e você autorizar.
- Eventos: `steps.daily`, um por marco do dia (4.000, 8.000 e 12.000 passos), e `walk.completed`.

**C2. Peso.** Da balança via Health Connect ou digitado; gráfico com média móvel e a meta.
- Evento: `weight.logged`, que rende o mesmo XP para qualquer valor.

**C3. Treino de academia.** Escolho o treino do dia, registro séries, carga e repetições; o app mostra o que fiz da última vez.
- Evento: `workout.completed`.

**C4. Alimentação.** Registro leve: refeição, foto opcional, nota de 1 a 3 de qualidade; calorias são opcionais.
- Evento: `meal.logged`.

**C5. Controlar o que é importado.** Autorizo só os dados que quero, vejo o estado da conexão e posso revogar.
- Fluxo: tela de conexão → pedir permissão de peso e passos → ver última leitura, sem dados, negado ou erro.

**C6. Conferir e corrigir uma medição.** Vejo a origem e o horário de cada registro e corrijo sem apagar o histórico.
- A correção revisa o registro e guarda o valor anterior. Se mudar o que conta (outro dia, um marco de passos, exclusão), o evento antigo é anulado por `body.event-voided`. Reimportar não duplica XP.

## Finanças (Fase 3)

**F1. Lançar um gasto em segundos.** Valor, categoria, conta.
- Evento: `expense.logged`, só com o id do gasto.

**F2. Orçamento mensal por categoria.** Barras de gasto contra o limite.
- Evento no fim do mês: `budget.month.closed`. Rende 100 XP de Riqueza com todas as categorias dentro do limite; a medalha vem na A02.

**F3. Metas de poupança.** "Cofrinhos" com valor-alvo e prazo; cada aporte avança a missão.
- Evento: `savings.deposit`, só com os ids do aporte e da meta. Rende 20 XP de Riqueza, até 60 por dia.

**F4. Importar extrato em CSV**, com regras de categorização.

## Estudos e biblioteca (Fase 4)

**E1. Guardar material.** Subo um PDF ou colo o link de um artigo ou vídeo, e ele entra na biblioteca com título, tipo e texto extraído.
- Fluxo: upload ou link → função `ingest` extrai título e sumário → item na biblioteca.
- Evento: `library.item.added`.

**E2. Gerar o roadmap de um material.** A partir do sumário do PDF, dos capítulos do vídeo ou de seções que eu defino, o app cria uma missão com uma mini-missão por parte.
- Fluxo: item → "Criar roadmap" → revisar as etapas sugeridas → confirmar.

**E3. Estudar e marcar progresso.** Inicio uma sessão cronometrada ligada a uma etapa; ao terminar, marco a etapa e escrevo uma nota.
- Eventos: `study.session.completed`, `roadmap.step.completed`.

**E4. Roadmap de aprendizado por tema.** Um grafo de tópicos (por exemplo, "Market making") que junta vários materiais.

## Notas (Fase 4)

**NT1. Anotar em qualquer lugar.** Notas em markdown ligadas a um material, missão, pessoa ou livro, com busca.

## Carreira (Fase 4)

**CA1. Registrar conquistas.** Entregas, promoções, certificações, com data e evidência.
- Evento: `career.milestone`.

**CA2. Mapa de competências.** Cada competência tem nível e está ligada a roadmaps de estudo.

## Spotify (Fase 5)

**S1. Conectar a conta.** No desktop, "Conectar Spotify" abre o login; o token fica só no servidor.

**S2. Importar meu histórico.** Escolho os arquivos da exportação de privacidade, vejo uma prévia e o app importa sem duplicar. O JSON bruto não sai do aparelho. Depende do Gate 0.

**S3. Ver rankings.** Top faixas, artistas e álbuns por semana, mês, ano e todo o período; horas ouvidas; mapa de calor por hora e dia. Depende do Gate 0; horas ouvidas só com o tempo real da exportação, nunca com a duração da faixa.

**S4. Ser avisado para reconectar.** Dez dias antes de o acesso expirar (180 dias), recebo um aviso com a data e, se o Gate 0 permitir, uma missão "Reconectar o Spotify". A coleta pausada fica visível.

**S5. Desconectar.** Paro a coleta e os dados do Spotify são apagados em até cinco dias.

## Mídia (Fase 6)

**M1. Acompanhar livros, filmes e séries.** Estados "quero", "em andamento", "concluído"; progresso por página ou episódio; nota e resenha.
- Eventos: `media.progress`, `media.finished`.

## Pessoas (Fase 6)

**P1. Cadastrar pessoas.** Nome, como conheci, datas importantes, notas.

**P2. Registrar interações.** "Almocei com Fulano", em um toque.
- Evento: `person.interaction`.

**P3. Manter contato.** Defino a frequência por pessoa; o app gera a missão de contato quando o prazo vence.

## Rádio (Fase 8, opcional)

**R1. Achar uma emissora.** Busco por nome, estado e tags e vejo se ela está disponível.

**R2. Ouvir com a tela bloqueada.** Toco, pauso e troco de emissora pelo app, pela notificação ou pela tela bloqueada. Sem rede, o app mostra o erro e deixa tentar de novo.

**R3. Guardar favoritos.** Favorito uma emissora e a encontro no outro aparelho. Não rende XP.

## Navegação (Fase 8, opcional)

**NV1. Ver onde estou.** Mapa normal ou satélite com minha posição, a precisão e um botão para centralizar. Sem permissão, o mapa continua utilizável.

**NV2. Rádio no mapa.** Vejo emissoras próximas e controlo o player sem sair do mapa.

**NV3. Registrar um passeio (depois do MVP).** Inicio, pauso e encerro uma caminhada ou pedalada.
- Evento: `navigation.trip.completed`, sem coordenadas.
