import { HABIT_CHECKED, type Habit } from '@life-rpg/module-habitos';
import * as Notifications from 'expo-notifications';
import { useEffect, useMemo, useRef, useState } from 'react';

const CHANNEL = 'habitos';
const CATEGORY = 'habito'; // sem ":" nem "-": o Expo não aceita na categoria
const DONE = 'feito';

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
  const base = { hour, minute, channelId: CHANNEL, delivery: 'alarmClock' } as const;
  if (habit.frequency.kind !== 'weekdays') {
    return [{ ...base, type: Notifications.SchedulableTriggerInputTypes.DAILY }];
  }
  return habit.frequency.weekdays.map((day) => ({
    ...base,
    type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
    weekday: day + 1, // no Expo, 1 é domingo
  }));
}

/** Refaz a agenda do zero: mais simples do que descobrir o que mudou, e o resultado é o mesmo. */
async function schedule(habits: readonly Habit[]): Promise<string | null> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  const wanted = withReminder(habits);
  if (wanted.length === 0) return null;

  // O Android só mostra o pedido de permissão depois que existe um canal.
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Lembretes de hábitos',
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
          data: { type: HABIT_CHECKED, habitId: habit.id },
        },
        trigger,
      });
    }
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

/** Mantém os lembretes iguais aos hábitos e trata o botão "Feito". Devolve um aviso para a tela, se houver. */
export function useHabitReminders(
  habits: readonly Habit[],
  onCheck: (habit: Habit) => Promise<void>,
): string | null {
  const [warning, setWarning] = useState<string | null>(null);

  // Só reagenda quando algo do lembrete muda, e não a cada sincronização.
  const key = useMemo(
    () => JSON.stringify(withReminder(habits).map((h) => [h.id, h.name, h.reminderTime, h.frequency])),
    [habits],
  );
  const latest = useRef({ habits, onCheck });
  latest.current = { habits, onCheck };

  useEffect(() => {
    let alive = true;
    exclusive(() => schedule(latest.current.habits)).then(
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
      const habit = latest.current.habits.find((h) => h.id === content.data?.['habitId']);
      // Marcar é idempotente no dia, então receber a mesma resposta duas vezes não duplica.
      if (habit) void latest.current.onCheck(habit);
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
