/* ============================================
   Зеница — service worker (Manifest V3)
   Следит за расписанием перерывов и открывает
   страницу упражнений, когда пришло время
   ============================================ */

const ALARM_NAME = 'zenitsa-break';

// Настройки по умолчанию (совпадают с popup.js и exercise.js)
const DEFAULTS = {
  interval: 60,                          // минут между перерывами
  remindersEnabled: true,                // автоматические напоминания вкл/выкл
  catColor: 'blue',
  exercises: ['walk', 'blink', 'eight', 'squint', 'palming'],
};

/* Пересоздаём будильник с учётом интервала и выключателя.
   В MV3 service worker «спит», поэтому таймер держит именно
   chrome.alarms — браузер сам разбудит расширение в нужный момент. */
async function scheduleAlarm() {
  await chrome.alarms.clear(ALARM_NAME);

  const { interval, remindersEnabled } = await chrome.storage.sync.get(DEFAULTS);

  // Напоминания выключены пользователем — будильника нет вообще
  if (!remindersEnabled) return;

  chrome.alarms.create(ALARM_NAME, {
    periodInMinutes: Math.max(1, Number(interval) || DEFAULTS.interval),
  });
}

// При установке/обновлении: заполнить настройки по умолчанию и запланировать будильник
chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.sync.get(DEFAULTS);
  await chrome.storage.sync.set(current); // записывает только отсутствующие ключи
  await scheduleAlarm();
});

// При запуске браузера: восстановить расписание (будильники не всегда переживают перезапуск)
chrome.runtime.onStartup.addListener(() => {
  scheduleAlarm();
});

// Пользователь поменял интервал или выключатель в popup — пересоздаём будильник
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && (changes.interval || changes.remindersEnabled)) {
    scheduleAlarm();
  }
});

/* Открываем страницу упражнений — но ТОЛЬКО одну:
   если вкладка зарядки уже открыта, новую не создаём,
   а просто переключаемся на существующую. Пока её не закроют,
   следующая не откроется — никаких «100 вкладок зарядок». */
async function openExercisePage(query) {
  const pageUrl = chrome.runtime.getURL('exercise.html');
  const existing = await chrome.tabs.query({ url: pageUrl + '*' });

  if (existing.length > 0) {
    const tab = existing[0];
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId) await chrome.windows.update(tab.windowId, { focused: true });
    return;
  }

  chrome.tabs.create({ url: pageUrl + query });
}

// Сообщения от popup:
//  - manual-break: пользователь сделал перерыв — сбрасываем таймер,
//    чтобы следующее напоминание пришло через ПОЛНЫЙ интервал
//  - open-exercise: открыть страницу упражнений (через общий «одно окно»)
chrome.runtime.onMessage.addListener((message) => {
  if (!message || !message.type) return;
  if (message.type === 'zenitsa:manual-break') {
    scheduleAlarm();
  }
  if (message.type === 'zenitsa:open-exercise' && typeof message.query === 'string') {
    openExercisePage(message.query);
  }
});

// Будильник сработал: открываем вкладку с ПОЛНОЙ СЕРИЕЙ всех включённых
// упражнений (страница сама возьмёт список из настроек и покажет их
// друг за другом). Параметр auto=1 говорит странице, что это автонапоминание.
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  openExercisePage('?auto=1');
});
