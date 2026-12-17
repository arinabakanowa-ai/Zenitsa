/* ============================================
   Зеница — логика всплывающего окна (popup)
   Настройки  → chrome.storage.sync
   Очки       → chrome.storage.local (не сбрасываются)
   Звания и цвета кота разблокируются очками
   ============================================ */

(() => {
  'use strict';

  const DEFAULTS = {
    interval: 60,
    remindersEnabled: true,
    catColor: 'blue',
    exercises: ['walk', 'blink', 'eight', 'squint', 'palming'],
  };

  // За одно выполненное упражнение даётся столько очков
  const POINTS_PER_EXERCISE = 10;

  /* Звания: min — порог очков, next — верхняя граница полосы прогресса.
     next у последнего уровня = null: полоса просто полная. */
  const LEVELS = [
    { min: 0,   title: 'Новичок',                next: 100 },
    { min: 100, title: 'Защитник глаз 1 уровня', next: 500 },
    { min: 500, title: 'Мастер зрения',          next: null },
  ];

  /* Цвета кота и пороги разблокировки (в очках).
     Порядок важен: голубой — стартовый, золотой — самый редкий,
     открывается последним. */
  const CAT_COLORS = [
    { id: 'blue',   label: 'Голубой', need: 0   },
    { id: 'ginger', label: 'Рыжий',   need: 100 },
    { id: 'green',  label: 'Зелёный', need: 300 },
    { id: 'pink',   label: 'Розовый', need: 500 },
    { id: 'golden', label: 'Золотой', need: 700 },
  ];

  const TIPS = [
    'Люди моргают в 3–4 раза реже, когда смотрят в экран, поэтому глаза быстрее устают.',
    'Правило 20-20-20: каждые 20 минут смотрите 20 секунд на объект в 6 метрах от вас.',
    'Редкое моргание — главная причина сухости глаз при работе за компьютером.',
    'Даже 30 секунд разминки снимают спазм фокусировки и помогают глазам расслабиться.',
    'Мягкий пастельный свет вокруг экрана снижает контрастную нагрузку на зрение.',
  ];

  // --- Элементы окна ---
  const remindersToggle = document.getElementById('reminders-toggle');
  const intervalSelect  = document.getElementById('interval-select');
  const colorBox        = document.getElementById('color-radios');
  const exerciseChecks  = Array.from(document.querySelectorAll('input[name="exercise"]'));
  const energyFill      = document.getElementById('energy-fill');
  const energyLabel     = document.getElementById('energy-label');
  const pointsCount     = document.getElementById('points-count');
  const doneCount       = document.getElementById('done-count');
  const levelTitle      = document.getElementById('level-title');
  const tipText         = document.getElementById('tip-text');
  const breakNowBtn     = document.getElementById('break-now-btn');

  // Выбранный цвет помним между перерисовками списка
  let currentColor = DEFAULTS.catColor;

  /* --- Какое звание соответствует количеству очков --- */
  function levelFor(points) {
    let result = LEVELS[0];
    for (const level of LEVELS) {
      if (points >= level.min) result = level;
    }
    return result;
  }

  /* --- Отрисовка прогресса: звание, полоса, цифры --- */
  function renderProgress(points) {
    const level = levelFor(points);
    levelTitle.textContent = `Звание: ${level.title}`;

    const idx = LEVELS.indexOf(level);
    const nextLevel = LEVELS[idx + 1] || null;

    if (level.next === null) {
      // Максимальное звание — полоса просто полная
      energyFill.style.width = '100%';
      energyLabel.textContent = `${points} очков — высшее звание!`;
    } else {
      // Полоса показывает, сколько пройдено пути до СЛЕДУЮЩЕГО звания.
      // Пример: 250 очков → (250-100)/(500-100) = 37,5% пути от «Защитника» к «Мастеру»
      const pct = Math.min(100, Math.round(((points - level.min) / (level.next - level.min)) * 100));
      energyFill.style.width = pct + '%';
      energyLabel.textContent = nextLevel
        ? `${level.title}: ${points} / ${level.next}`
        : `${points} / ${level.next}`;
    }

    pointsCount.textContent = String(points);
    doneCount.textContent = String(Math.floor(points / POINTS_PER_EXERCISE));
  }

  /* --- Отрисовка цветов кота: доступен/заблокирован --- */
  function renderColors(points) {
    colorBox.innerHTML = '';

    CAT_COLORS.forEach((color) => {
      const unlocked = points >= color.need;

      const label = document.createElement('label');
      label.className = 'radio' + (unlocked ? '' : ' radio--locked');

      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'cat-color';
      input.value = color.id;
      input.disabled = !unlocked;                       // заблокированный нажать нельзя
      input.checked = color.id === currentColor && unlocked;
      label.appendChild(input);

      const swatch = document.createElement('span');
      swatch.className = `swatch swatch--${color.id}`;
      label.appendChild(swatch);

      label.appendChild(document.createTextNode(' ' + color.label));

      if (!unlocked) {
        const lock = document.createElement('span');
        lock.className = 'radio__lock';
        lock.textContent = '🔒';
        label.appendChild(lock);

        const hint = document.createElement('span');
        hint.className = 'radio__hint';
        hint.textContent = `Откроется на ${color.need} очках`;
        label.appendChild(hint);
      } else {
        input.addEventListener('change', saveSettings);
      }

      colorBox.appendChild(label);
    });
  }

  /* --- Полная отрисовка по количеству очков --- */
  function render(points) {
    renderProgress(points);
    renderColors(points);
  }

  /* --- Сохранение настроек.
         Фоновый скрипт сам подхватит новый интервал/выключатель
         через storage.onChanged, отдельно его дергать не нужно. --- */
  async function saveSettings() {
    let exercises = exerciseChecks.filter((c) => c.checked).map((c) => c.value);

    // Защита: хотя бы одно упражнение должно остаться включённым
    if (exercises.length === 0) {
      exerciseChecks[0].checked = true;
      exercises = [exerciseChecks[0].value];
    }

    const checkedColor = colorBox.querySelector('input[name="cat-color"]:checked');
    const color = checkedColor ? checkedColor.value : currentColor;

    await chrome.storage.sync.set({
      interval: Number(intervalSelect.value),
      remindersEnabled: remindersToggle.checked,
      catColor: color,
      exercises,
    });
  }

  /* --- Инициализация: читаем storage и заполняем форму --- */
  async function init() {
    const [sync, local] = await Promise.all([
      chrome.storage.sync.get(DEFAULTS),
      chrome.storage.local.get({ points: 0 }),
    ]);

    currentColor = sync.catColor;
    remindersToggle.checked = sync.remindersEnabled;
    intervalSelect.value = String(sync.interval);
    exerciseChecks.forEach((c) => { c.checked = sync.exercises.includes(c.value); });

    render(local.points || 0);

    // Совет дня — случайный факт при каждом открытии окна
    tipText.textContent = TIPS[Math.floor(Math.random() * TIPS.length)];

    // События формы
    remindersToggle.addEventListener('change', saveSettings);
    intervalSelect.addEventListener('change', saveSettings);
    exerciseChecks.forEach((c) => c.addEventListener('change', saveSettings));

    // Ручной перерыв: открываем гимнастику вручную (?manual=1 — очки НЕ начисляются).
    // Таймер при этом сбрасываем: перерыв уже сделан, поэтому следующее
    // напоминание должно прийти через полный интервал, а не «догонять» старое.
    breakNowBtn.addEventListener('click', () => {
      // Открытие идёт через background: там живёт защита «одно окно» —
      // если вкладка зарядки уже открыта, новая не создаётся
      chrome.runtime.sendMessage({
        type: 'zenitsa:open-exercise',
        query: '?manual=1',
      });
      chrome.runtime.sendMessage({ type: 'zenitsa:manual-break' });
    });

    // Если упражнение выполнили на странице — очков станет больше:
    // пересчитываем звание, полосу и (вдруг!) разблокировку цвета кота
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.points) {
        render(changes.points.newValue || 0);
      }
    });
  }

  init();
})();
