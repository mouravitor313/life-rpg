import type { LifeEvent } from '@life-rpg/core';
import type { ComponentType } from 'react';
import { bodyScreen } from './Body';
import { demoScreen } from './Demo';
import { expensesScreen } from './Expenses';
import { gtdScreen } from './Gtd';
import { habitsScreen } from './Habits';
import { libraryScreen } from './Library';
import { peopleScreen } from './People';
import { questsScreen } from './Quests';
import type { LifeData, LifeRpg } from './useLifeRpg';

/** O que um módulo mostra neste app. Cada um exporta o seu no próprio arquivo de tela. */
export interface ModuleScreen {
  Section: ComponentType<{ life: LifeRpg }>;
  /** Texto do evento no histórico, ou nulo se o evento não é deste módulo. */
  describe(event: LifeEvent, data: LifeData): string | null;
  /** Eventos que não aparecem em "Últimos registros". */
  isQuiet?(event: LifeEvent): boolean;
}

/** Módulos na ordem em que aparecem na tela. */
export const SCREENS: readonly ModuleScreen[] = [questsScreen, habitsScreen, gtdScreen, expensesScreen, peopleScreen, bodyScreen, libraryScreen, demoScreen];

export function describeEvent(event: LifeEvent, data: LifeData): string {
  for (const screen of SCREENS) {
    const text = screen.describe(event, data);
    if (text !== null) return text;
  }
  return event.type;
}

export const isQuiet = (event: LifeEvent) => SCREENS.some((screen) => screen.isQuiet?.(event) ?? false);
