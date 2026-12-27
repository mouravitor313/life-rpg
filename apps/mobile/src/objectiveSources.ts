import { LIBRARY_ITEM_ADDED } from '@life-rpg/module-estudos';
import { EXPENSE_LOGGED, SAVINGS_DEPOSIT } from '@life-rpg/module-financas';
import {
  INBOX_ZERO, PROJECT_COMPLETED, REVIEW_COMPLETED, TASK_COMPLETED, type GtdItem,
} from '@life-rpg/module-gtd';
import { HABIT_CHECKED, type Habit } from '@life-rpg/module-habitos';
import type { ObjectiveSource, QuestRecord } from '@life-rpg/module-missoes';

/** Concluir uma tarefa específica: é o que a missão da semana conta. */
export const taskSource = (item: GtdItem): ObjectiveSource => ({
  label: item.title,
  eventType: TASK_COMPLETED,
  match: { itemId: item.id },
})

/** Ids das tarefas que estão na missão. */
export const tasksIn = (quest: QuestRecord | null): ReadonlySet<string> =>
  new Set(
    (quest?.objectives ?? []).flatMap((o) =>
      o.eventType === TASK_COMPLETED && typeof o.match?.['itemId'] === 'string' ? [o.match['itemId']] : [],
    ),
  )

/** O que um objetivo pode contar. Fica no app porque os módulos não se conhecem. Mantenha igual no desktop e no celular. */
export function objectiveSources(habits: readonly Habit[]): ObjectiveSource[] {
  return [
    ...habits
      .filter((h) => h.archivedAt === null)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      .map((h) => ({ label: `Hábito: ${h.name}`, eventType: HABIT_CHECKED, match: { habitId: h.id } })),
    { label: 'Qualquer hábito', eventType: HABIT_CHECKED, match: null },
    { label: 'Tarefa concluída', eventType: TASK_COMPLETED, match: null },
    { label: 'Projeto concluído', eventType: PROJECT_COMPLETED, match: null },
    { label: 'Caixa de entrada zerada', eventType: INBOX_ZERO, match: null },
    { label: 'Revisão semanal', eventType: REVIEW_COMPLETED, match: null },
    { label: 'Gasto lançado', eventType: EXPENSE_LOGGED, match: null },
    { label: 'Aporte na poupança', eventType: SAVINGS_DEPOSIT, match: null },
    { label: 'Material na biblioteca', eventType: LIBRARY_ITEM_ADDED, match: null },
    { label: 'Treino', eventType: 'demo.workout-completed', match: null },
    { label: 'Sessão de estudo', eventType: 'demo.study-session', match: null },
  ];
}
