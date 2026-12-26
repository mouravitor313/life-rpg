# Sistema de RPG

Desenho original. Jogos de mundo aberto e apps como Habitica e LifeUp servem de referência de mecânica; fontes em [pesquisa/projetos-parecidos.md](pesquisa/projetos-parecidos.md).

## Princípios

1. **Registrar tem que custar segundos.** O que puder vir sozinho (passos, peso, músicas) vem sozinho.
2. **Nada de punição.** Não existe "morrer" nem perder nível. Punição por falha é o principal motivo de abandono relatado no Habitica.
3. **XP é consequência, não botão.** Só eventos reais geram XP.
4. **Tudo é recalculável.** Os números vêm do histórico de eventos; mudar uma regra não perde nada.

## Atributos

Sobem com o uso, como nos jogos em que correr aumenta o fôlego.

| Atributo | Alimentado por |
|---|---|
| Vigor | Passos, caminhadas, treinos, pesagem registrada (nunca o valor do peso), alimentação registrada |
| Mente | Sessões de estudo, mini-missões de roadmap, livros técnicos |
| Ofício | Marcos de carreira, projetos concluídos, competências |
| Riqueza | Aportes na poupança, meses dentro do orçamento |
| Vínculos | Interações com pessoas, contatos mantidos em dia |
| Cultura | Livros, filmes, séries, descobertas musicais |
| Disciplina | Hábitos, sequências, caixa de entrada zerada, revisão semanal |

Cada atributo tem nível próprio de 1 a 100. O **nível do personagem** é a soma ponderada dos atributos.

**Ferrugem em vez de punição:** um atributo sem nenhum evento por 14 dias fica "enferrujado" e mostra um selo. Ele não perde nível; o primeiro evento de volta rende XP em dobro e tira o selo. Ajustável por atributo.

## XP e níveis

- XP por evento = base da regra × dificuldade (1 fácil, 2 média, 3 difícil, 5 épica).
- Curva: XP para o nível n = 100 × n^1,5. Os primeiros níveis vêm rápido e os altos exigem meses.
- Teto diário por regra, para evitar inflação (marcar o mesmo hábito dez vezes não rende dez vezes).

## Missões

| Tipo | Exemplo | Origem |
|---|---|---|
| Principal | "Treinar 3 vezes por semana até março", "Mudar de cargo", "Reserva de 6 meses" | Você cria; tem etapas |
| Secundária | "Terminar o livro X", "Roadmap de Rust, capítulo 3" | Você ou um módulo |
| Diária | "8.000 passos", "Caixa de entrada zerada" | Gerada pelos módulos |
| Contato | "Falar com Fulano este mês" | Módulo `pessoas` |

- Uma missão tem **objetivos obrigatórios** e **opcionais**. Os opcionais rendem bônus: até metade a mais de XP.
- Objetivos são cumpridos por eventos sempre que possível: "3 treinos na semana" se marca sozinho quando o terceiro treino é registrado. O que o app não registra é marcado à mão.
- Missões principais se dividem em etapas, e cada etapa pode ser uma missão secundária.

## Medalhas

Só em atividades que se repetem (semana de treinos, mês de orçamento, sequência de hábito), nunca em missões únicas. Bronze, prata e ouro conforme o quanto da meta foi atingido. Assim há sempre algo para melhorar na próxima rodada.

## Percentual de conclusão

Uma tela de "100%" por período (ano ou trimestre), com pesos por grupo:

| Grupo | Peso sugerido |
|---|---|
| Missões principais | 40% |
| Corpo | 15% |
| Estudos e carreira | 20% |
| Finanças | 15% |
| Vida (pessoas, cultura) | 10% |

Cada linha pede parte da coleção ("20 de 30 livros da lista"), para o 100% ser alcançável.

## Moeda e recompensas

Completar missões rende **créditos**. Você cadastra recompensas reais com preço (um jogo, um jantar, um dia de folga) e as compra com créditos. Entra numa fase posterior; fica desligado até lá.

## O que fica de fora

Itens, equipamentos, pets, grupos e qualquer colecionável. As avaliações dizem que pesam e pouco ajudam no longo prazo.
