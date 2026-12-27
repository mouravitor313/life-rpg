import { createRegistry } from '@life-rpg/core';
import { bodySettingsTable, corpo, stepsTable, weightsTable } from '@life-rpg/module-corpo';
import { demo } from '@life-rpg/module-demo';
import { estudos, extractionsTable, libraryTable } from '@life-rpg/module-estudos';
import { accountsTable, budgetsTable, depositsTable, expensesTable, financas, goalsTable } from '@life-rpg/module-financas';
import { gtd, gtdTable } from '@life-rpg/module-gtd';
import { habitos, habitsTable } from '@life-rpg/module-habitos';
import { missoes, questsTable } from '@life-rpg/module-missoes';
import { interactionsTable, peopleTable, pessoas } from '@life-rpg/module-pessoas';

/** Módulos ligados neste app. Mantenha a mesma lista no desktop e no celular. */
export const registry = createRegistry([demo, habitos, gtd, missoes, financas, pessoas, corpo, estudos]);

/** Tabelas dos módulos ligados. O nome à esquerda é o que as telas usam em `life.data`. */
export const tables = {
  habits: habitsTable,
  items: gtdTable,
  quests: questsTable,
  accounts: accountsTable,
  expenses: expensesTable,
  budgets: budgetsTable,
  goals: goalsTable,
  deposits: depositsTable,
  people: peopleTable,
  interactions: interactionsTable,
  weights: weightsTable,
  steps: stepsTable,
  bodySettings: bodySettingsTable,
  library: libraryTable,
  extractions: extractionsTable,
};
