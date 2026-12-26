import { complete, upcomingReminders, type Change, type GtdItem } from '@life-rpg/module-gtd';
import type { Habit } from '@life-rpg/module-habitos';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef, useState } from 'react';

const HABITS_CHANNEL = 'habitos';
const TASKS_CHANNEL = 'tarefas';
const CATEGORY = 'habito'; // sem ":" nem "-": o Expo não aceita na categoria
const DONE = 'feito';
/** O Android recusa mais de 500 alarmes por app; sobra espaço para os hábitos. */
const MAX_TASK_ALARMS = 300;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const withReminder = (habits: readonly Habit[]) =>
  habits.filter((h) => h.archivedAt === null && h.reminderTime !== null);

function triggersFor(habit: Habit): Notifications.SchedulableNotificationTriggerInput[] {
  const [hour = 0, minute = 0] = (habit.reminderTime ?? '').split(':').map(Number);
  // `alarmClock` não é adiado pela economia de bateria do fabricante.
  const base = { hour, minute, channelId: HABITS_CHANNEL, delivery: 'alarmClock' } as const;
  if (habit.frequency.kind !== 'weekdays') {
    return [{ ...base, type: Notifications.SchedulableTriggerInputTypes.DAILY }];
  }
  return habit.frequency.weekdays.map((day) => ({
    ...base,
    type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
    weekday: day + 1, // no Expo, 1 é domingo
  }));
}

/** Próximos lembretes de tarefas, do mais cedo para o mais tarde. */
function taskAlarms(items: readonly GtdItem[], now: Date) {
  return items
    .flatMap((item) => upcomingReminders(item, now).map((at) => ({ item, at })))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(0, MAX_TASK_ALARMS);
}

/** Refaz a agenda do zero: mais simples do que descobrir o que mudou, e o resultado é o mesmo. */
async function schedule(habits: readonly Habit[], items: readonly GtdItem[]): Promise<string | null> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  const wanted = withReminder(habits);
  const alarms = taskAlarms(items, new Date());
  if (wanted.length === 0 && alarms.length === 0) return null;

  // O Android só mostra o pedido de permissão depois que existe um canal.
  await Notifications.setNotificationChannelAsync(HABITS_CHANNEL, {
    name: 'Lembretes de hábitos',
    importance: Notifications.AndroidImportance.HIGH,
  });
  await Notifications.setNotificationChannelAsync(TASKS_CHANNEL, {
    name: 'Lembretes de tarefas',
    importance: Notifications.AndroidImportance.HIGH,
  });
  await Notifications.setNotificationCategoryAsync(CATEGORY, [{ identifier: DONE, buttonTitle: 'Feito' }]);
  const { granted } = await Notifications.requestPermissionsAsync();
  if (!granted) return 'Lembretes desligados: permita as notificações do life-rpg nos ajustes do Android.';

  for (const habit of wanted) {
    for (const trigger of triggersFor(habit)) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: habit.name,
          body: 'Hora do hábito.',
          categoryIdentifier: CATEGORY,
          data: { habitId: habit.id },
        },
        trigger,
      });
    }
  }
  for (const { item, at } of alarms) {
    // A agenda leva um tempo; o que venceu nesse meio não pode ser agendado no passado.
    if (Date.parse(at) <= Date.now()) continue;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: item.title,
        body: item.waitingFor ? `Aguardando: ${item.waitingFor}` : 'Lembrete de tarefa.',
        // Projeto só fecha quando as ações acabam, então o aviso dele não tem o botão "Feito".
        ...(item.list === 'project' ? {} : { categoryIdentifier: CATEGORY }),
        data: { itemId: item.id, at },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(at),
        channelId: TASKS_CHANNEL,
        delivery: 'alarmClock',
      },
    });
  }
  return null;
}

// Uma agenda por vez: duas ao mesmo tempo duplicariam os lembretes.
let queue: Promise<unknown> = Promise.resolve();
function exclusive<R>(run: () => Promise<R>): Promise<R> {
  const result = queue.then(run);
  queue = result.catch(() => {});
  return result;
}

export function cancelReminders(): Promise<void> {
  return exclusive(() => Notifications.cancelAllScheduledNotificationsAsync());
}

interface Options {
  habits: readonly Habit[];
  items: readonly GtdItem[];
  onCheck(habit: Habit): Promise<void>;
  onChange(change: Change): Promise<void>;
}

/** Mantém os lembretes iguais aos hábitos e tarefas e trata o botão "Feito". Devolve um aviso para a tela, se houver. */
export function useReminders({ habits, items, onCheck, onChange }: Options): string | null {
  const [warning, setWarning] = useState<string | null>(null);

  // Só reagenda quando algum lembrete muda (ou uma data passa), e não a cada sincronização.
  const key = JSON.stringify([
    withReminder(habits).map((h) => [h.id, h.name, h.reminderTime, h.frequency]),
    taskAlarms(items, new Date()).map(({ item, at }) => [item.id, item.title, item.list, item.waitingFor, at]),
  ]);
  const latest = useRef({ habits, items, onCheck, onChange });
  latest.current = { habits, items, onCheck, onChange };

  useEffect(() => {
    let alive = true;
    exclusive(() => schedule(latest.current.habits, latest.current.items)).then(
      (message) => alive && setWarning(message),
      (e: unknown) => alive && setWarning(`Lembretes não agendados: ${e instanceof Error ? e.message : String(e)}`),
    );
    return () => {
      alive = false;
    };
  }, [key]);

  useEffect(() => {
    const handle = (response: Notifications.NotificationResponse) => {
      if (response.actionIdentifier !== DONE) return;
      const { identifier, content } = response.notification.request;
      const { habitId, itemId, at } = content.data ?? {};
      const habit = latest.current.habits.find((h) => h.id === habitId);
      // Marcar é idempotente no dia, então receber a mesma resposta duas vezes não duplica.
      if (habit) void latest.current.onCheck(habit);
      const item = latest.current.items.find((i) => i.id === itemId);
      // Se a tarefa já avançou para uma data depois deste aviso, ele já foi atendido.
      const current =
        item?.completedAt === null && item.list !== 'trash' && item.list !== 'project' && item.remindAt !== null &&
        Date.parse(item.remindAt) <= Date.parse(String(at));
      if (item && current) void latest.current.onChange(complete(item, latest.current.items, new Date()));
      Notifications.clearLastNotificationResponse();
      void Notifications.dismissNotificationAsync(identifier);
    };
    // O toque pode ter aberto o app, antes de existir quem escutasse.
    const last = Notifications.getLastNotificationResponse();
    if (last) handle(last);
    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    return () => sub.remove();
  }, []);

  return warning;
}
