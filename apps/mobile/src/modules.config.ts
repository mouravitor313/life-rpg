import { createRegistry } from '@life-rpg/core';
import { demo } from '@life-rpg/module-demo';
import { accountsTable, expensesTable, financas } from '@life-rpg/module-financas';
import { gtd, gtdTable } from '@life-rpg/module-gtd';
import { habitos, habitsTable } from '@life-rpg/module-habitos';
import { missoes, questsTable } from '@life-rpg/module-missoes';

/** Módulos ligados neste app. Mantenha a mesma lista no desktop e no celular. */
export const registry = createRegistry([demo, habitos, gtd, missoes, financas]);

/** Tabelas dos módulos ligados. O nome à esquerda é o que as telas usam em `life.data`. */
export const tables = {
  habits: habitsTable,
  items: gtdTable,
  quests: questsTable,
  accounts: accountsTable,
  expenses: expensesTable,
};
