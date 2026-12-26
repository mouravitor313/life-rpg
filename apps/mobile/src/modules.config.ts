import { createRegistry } from '@life-rpg/core';
import { demo } from '@life-rpg/module-demo';
import { gtd } from '@life-rpg/module-gtd';
import { habitos } from '@life-rpg/module-habitos';
import { missoes } from '@life-rpg/module-missoes';

/** Módulos ligados neste app. Mantenha a mesma lista no desktop e no celular. */
export const registry = createRegistry([demo, habitos, gtd, missoes]);
