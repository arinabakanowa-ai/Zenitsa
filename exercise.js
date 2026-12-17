/* ============================================
   Зеница — логика страницы упражнений (v3)
   Гимнастика идёт ПОСЛЕДОВАТЕЛЬНО: включённые в
   настройках упражнения показываются друг за
   другом, каждое — свою длительность, на весь
   экран. Кнопка «Я выполнил(а)» разблокируется
   только ПОСЛЕ того, как пройдена вся серия.

   Упражнения:
     walk    — слежка за котом (ходьба по сцене)
     blink   — синхронное моргание (open/closed)
     eight   — восьмёрка глазами (кот рисует траекторию, летая
               и разворачиваясь по направлению движения)
     squint  — жмурки (кот зажмуривается — повторяем за ним)
     palming — пальминг (сначала разогреваем ладони, потом отдых
               под ними)

   Цвета кота: blue, ginger, green, pink, golden (золотой — редчайший,
   открывается последним). У каждого цвета полный набор поз:
   sit, walk1, walk2, fly, open, closed, squint — настоящие цветные
   картинки, перекраска фильтром больше не нужна.

   Очки: +10 за нажатие «Я выполнил(а)» после ПОЛНОЙ
   серии. Строго один раз за вкладку.
   ?auto=1   — автонапоминание (бейдж)
   ?manual=1 — ручной перерыв (бейдж, очки НЕ начисляются)
   ?mode=X   — показать только одно упражнение (для тестов)

   Новое в v2.3:
   - Стартовый экран: серия запускается только кнопкой «Начать зарядку»
   - Ходьба: кот двигается через JS (rAF), доходит до края, РАЗВОРАЧИВАЕТСЯ
     (зеркально через scaleX) и идёт обратно
   - Восьмёрка: сцена разворачивается на ВЕСЬ экран, траектория — от края
     до края, кот (летает, cat_blue_fly.png) не обрезается рамками
   - Новые коты: розовый/лавандовый/серебряный открываются очками,
     у сидячих котов есть настоящие цветные картинки
   ============================================ */

(() => {
  'use strict';

  // --- Элементы страницы ---
  const img            = document.getElementById('cat-img');
  const fallback       = document.getElementById('cat-fallback');
  const stage          = document.getElementById('stage');
  const stepEl         = document.getElementById('exercise-step');
  const titleEl        = document.getElementById('exercise-title');
  const textEl         = document.getElementById('exercise-text');
  const doneBtn        = document.getElementById('done-btn');
  const doneHint       = document.getElementById('done-hint');
  const doneMsg        = document.getElementById('done-msg');
  const nextBtn        = document.getElementById('next-btn');
  const actionsRow     = document.getElementById('actions-row');
  const startScreen    = document.getElementById('start-screen');
  const startBtn       = document.getElementById('start-btn');
  const autoBadge      = document.getElementById('auto-badge');
  const seqFill        = document.getElementById('seq-fill');
  const seqLabel       = document.getElementById('seq-label');
  const palmingTimerEl = document.getElementById('palming-timer');

  // --- Настройки по умолчанию (совпадают с popup.js и background.js) ---
  const DEFAULTS = {
    catColor: 'blue',
    exercises: ['walk', 'blink', 'eight', 'squint', 'palming'],
  };

  const POINTS_PER_EXERCISE = 10;    // столько очков даётся за всю серию
  const PALMING_SECONDS     = 30;    // длительность пальминга
  const WARMUP_SECONDS      = 10;    // разогрев ладоней перед пальмингом

  // --- Длительность каждого упражнения в миллисекундах ---
  const MODE_DURATION = {
    walk:    25000,                    // кот проходит сцену ~3 раза
    blink:   20000,                    // серия быстрых морганий
    eight:   30000,                    // восьмёрка в обе стороны
    squint:  20000,                    // ~8 жмурок
    palming: (WARMUP_SECONDS + PALMING_SECONDS) * 1000,
  };

  // --- Звания (как в popup.js): нужны для сообщения после выполнения ---
  const LEVELS = [
    { min: 0,   title: 'Новичок'                },
    { min: 100, title: 'Защитник глаз 1 уровня' },
    { min: 500, title: 'Мастер зрения'          },
  ];

  function levelTitle(points) {
    let title = LEVELS[0].title;
    for (const level of LEVELS) {
      if (points >= level.min) title = level.title;
    }
    return title;
  }

  /* Цвет кота — для запасного эмодзи, если картинка не найдена.
     Сами картинки теперь цветные для каждого цвета (фильтр не нужен). */
  const TINT_CLASS = {
    blue:   'tint-blue',
    ginger: 'tint-ginger',
    green:  'tint-green',
    golden: 'tint-golden',
    pink:   'tint-pink',
  };

  // --- Таймеры всех режимов ---
  let blinkTimer    = null;  // id setInterval моргания
  let blinkTimeout  = null;  // id setTimeout возврата к открытым глазам
  let squintTimer   = null;  // id setInterval жмурок
  let squintTimeout = null;  // id setTimeout возврата от жмурок
  let walkTimer     = null;  // id setInterval смены кадров ходьбы
  let rafId         = null;  // id requestAnimationFrame (восьмёрка)
  let palmingInt    = null;  // id setInterval обратного отсчёта пальминга
  let advanceTimer  = null;  // id setTimeout автоперехода к следующему упражнению
  let walkStepOn    = false; // какой сейчас кадр шага (1 или 2)
  let catColor      = DEFAULTS.catColor;
  let currentMode   = 'walk';
  let pointsCounted = false; // очки за эту вкладку уже начислены?
  let isManual      = false; // ручной запуск (?manual=1) — очки НЕ начисляются

  // --- Последовательность упражнений ---
  let sequence = [];         // список режимов к показу (в порядке прохождения)
  let seqIndex = 0;          // номер текущего упражнения
  let isAuto   = false;      // запущено одно упражнение через ?mode= (тест)

  /* Имена файлов кота. У каждого цвета ПОЛНЫЙ набор поз
     (картинки лежат рядом с exercise.html):
       cat_{цвет}_sit.png     — сидящий кот
       cat_{цвет}_walk1.png   — первый кадр шага
       cat_{цвет}_walk2.png   — второй кадр шага
       cat_{цвет}_fly.png     — летящий кот («Восьмёрка»)
       cat_{цвет}_open.png    — морда с открытыми глазами
       cat_{цвет}_closed.png  — морда с закрытыми глазами
       cat_{цвет}_squint.png  — морда с зажмуренными глазами («Жмурки»)
     Если файла нет — показывается запасной эмодзи нужного цвета. */
  const catSrc = {
    sit:        (c) => `cat_${c}_sit.png`,
    fly:        (c) => `cat_${c}_fly.png`,
    walkFrame1: (c) => `cat_${c}_walk1.png`,
    walkFrame2: (c) => `cat_${c}_walk2.png`,
    faceOpen:   (c) => `cat_${c}_open.png`,
    faceClosed: (c) => `cat_${c}_closed.png`,
    faceSquint: (c) => `cat_${c}_squint.png`,
  };

  const WALK_LEG_MS = 8000;   // один проход через сцену (туда или обратно)

  // CSS-классы кота для каждого режима (задают позицию и анимацию)
  const MODE_CLASS = {
    walk:    'cat--walking',
    blink:   'cat--face',
    eight:   'cat--free',
    squint:  'cat--face',   // жмурки — та же крупная морда, меняется лицо
    palming: 'cat--calm',
  };

  // Порядок показа = порядку чекбоксов в настройках popup
  const MODE_ORDER = ['walk', 'blink', 'eight', 'squint', 'palming'];

  // Заголовки и инструкции
  const MODE_META = {
    walk: {
      title: 'Слежка за котом',
      text: 'Следите взглядом за котом, не поворачивая головы. Глаза ' +
            'двигаются плавно, без рывков. Кот дойдёт до края, развернётся ' +
            'и пойдёт обратно.',
    },
    blink: {
      title: 'Синхронное моргание',
      text: 'Кот моргает — вы моргаете вместе с ним. Движение мягкое, ' +
            'без напряжения. Повторяем 10–15 раз.',
    },
    eight: {
      title: 'Восьмёрка',
      text: 'Кот летает по большой восьмёрке на весь экран — проведите ' +
            'ей глазами от края до края, голову не двигая. Затем можно ' +
            'повторить в другую сторону.',
    },
    squint: {
      title: 'Жмурки',
      text: 'Кот зажмуривается — зажмуривайтесь вместе с ним на ' +
            'мгновение, затем снова откройте глаза. Повторяем 8–10 раз.',
    },
    palming: {
      title: 'Пальминг',
      text: 'Сначала разогрейте ладони: потрите их друг о друга. ' +
            ' Затем мягко прикройте ими глаза (не давить!) ' +
            'и отдыхайте под тёплыми ладонями.',
    },
  };

  /* ============================================
     Защита от 404: проверяем, загрузилась ли картинка.
     Если файла нет — прячем <img> и показываем блок
     с эмодзи, чтобы вёрстка не сломалась.
     ============================================ */
  function guardImage(imageEl, fallbackEl) {
    const showFallback = () => {
      imageEl.classList.add('cat--hidden');
      fallbackEl.hidden = false;
    };

    /* Событие error шлётся и при ЧЕСТНОМ 404, и при ПРЕРЫВАНИИ загрузки
       (когда src сменили до того, как файл догрузился — так делает setMode
       на старте). Поэтому решение откладываем на тик: показываем эмодзи
       только если файл тот же и так и не загрузился. */
    imageEl.addEventListener('error', () => {
      const failedSrc = imageEl.getAttribute('src');
      setTimeout(() => {
        const stillBroken = imageEl.complete && imageEl.naturalWidth === 0;
        const sameFile = imageEl.getAttribute('src') === failedSrc;
        if (stillBroken && sameFile) showFallback();
      }, 0);
    });

    // Картинка уже загрузилась ДО навешивания обработчика и с ошибкой
    if (imageEl.complete && imageEl.naturalWidth === 0 && imageEl.getAttribute('src')) {
      showFallback();
    }

    imageEl.addEventListener('load', () => {
      imageEl.classList.remove('cat--hidden');
      fallbackEl.hidden = true;
    });
  }

  /* ============================================
     Останавливаем ВСЕ таймеры сразу — иначе анимации
     старого упражнения накладываются на новое
     ============================================ */
  function stopAllTimers() {
    clearInterval(blinkTimer);
    clearTimeout(blinkTimeout);
    clearInterval(squintTimer);
    clearTimeout(squintTimeout);
    clearInterval(walkTimer);
    clearInterval(palmingInt);
    clearTimeout(advanceTimer);
    if (rafId !== null) cancelAnimationFrame(rafId);
    blinkTimer = null;
    blinkTimeout = null;
    squintTimer = null;
    squintTimeout = null;
    walkTimer = null;
    palmingInt = null;
    advanceTimer = null;
    rafId = null;
    palmingTimerEl.hidden = true;
  }

  /* ============================================
     Моргание: теперь чуть быстрее — цикл занимает
     1,5 секунды (было 2), глаза закрыты ~0,2 с.
     open -> closed -> open
     ============================================ */
  const BLINK_INTERVAL_MS = 1500;
  const BLINK_CLOSED_MS   = 200;

  function startBlinking() {
    const closed = new Image();
    closed.src = catSrc.faceClosed(catColor);   // предзагрузка

    blinkTimer = setInterval(() => {
      img.src = catSrc.faceClosed(catColor);    // кот моргнул

      blinkTimeout = setTimeout(() => {
        img.src = catSrc.faceOpen(catColor);    // и снова открыл глаза
      }, BLINK_CLOSED_MS);
    }, BLINK_INTERVAL_MS);
  }

  /* ============================================
     Жмурки: кот зажмуривается подольше, чем при
     обычном моргании — держим «жмур» 0,9 с,
     цикл — 2,5 с. open -> squint -> open
     ============================================ */
  const SQUINT_INTERVAL_MS = 2500;
  const SQUINT_HOLD_MS     = 900;

  function startSquinting() {
    const squint = new Image();
    squint.src = catSrc.faceSquint(catColor);   // предзагрузка

    squintTimer = setInterval(() => {
      img.src = catSrc.faceSquint(catColor);    // кот зажмурился

      squintTimeout = setTimeout(() => {
        img.src = catSrc.faceOpen(catColor);    // снова открыл глаза
      }, SQUINT_HOLD_MS);
    }, SQUINT_INTERVAL_MS);
  }

  /* ============================================
     Ходьба: две фотографии разного движения.
     Позицию каждый кадр считает JS (rAF): кот идёт слева направо,
     доходит до края, РАЗВОРАЧИВАЕТСЯ (картинка зеркалится через
     scaleX, т.к. кот на рисунке смотрит влево) и идёт обратно.
     «Шаг» получается переключением кадров walk1 <-> walk2
     каждые ~280 мс.
     ============================================ */
  function startWalking() {
    const frame2 = new Image();
    frame2.src = catSrc.walkFrame2(catColor);   // предзагрузка

    // Покадровая смена кадров шага
    walkStepOn = false;
    walkTimer = setInterval(() => {
      walkStepOn = !walkStepOn;
      img.src = walkStepOn
        ? catSrc.walkFrame2(catColor)
        : catSrc.walkFrame1(catColor);
    }, 280);

    // Пользователь просил уважать системную настройку уменьшения
    // движения — кот просто стоит по центру (позицию задаёт CSS)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    let startTs = null;
    const tick = (ts) => {
      if (startTs === null) startTs = ts;
      const el   = ts - startTs;
      const leg  = Math.floor(el / WALK_LEG_MS);        // номер прохода
      const frac = (el % WALK_LEG_MS) / WALK_LEG_MS;    // прогресс прохода
      const forward = leg % 2 === 0;

      // 0 → 1 на нечётном проходе, 1 → 0 на чётном (движение назад)
      const p = forward ? frac : 1 - frac;

      const w  = stage.clientWidth;
      const cw = img.offsetWidth || w * 0.3;

      // От полностью за левым краем до полностью за правым
      const x = -cw + p * (w + cw);

      /* Кот на картинке смотрит влево. Идём вправо — зеркалим,
         идём влево — оригинал. Так кот «разворачивается» на краях */
      const flip = forward ? -1 : 1;
      img.style.transform = `translate(${x}px, 0) scaleX(${flip})`;

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  }

  /* ============================================
     Восьмёрка: летящий кот плавно движется по траектории
     x = sin t, y = sin 2t (горизонтальная восьмёрка).
     Сцена разворачивается на ВЕСЬ экран, амплитуды считаются
     от РЕАЛЬНОГО размера кота — поэтому восьмёрка идёт от края
     до края и кот нигде не обрезается рамками.

     ПОВОРОТ: кот разворачивается по направлению полёта — угол
     берём из вектора скорости (производных траектории), а картинка
     изначально смотрит влево, поэтому добавляем 180°. Чтобы кот
     не дёргался на крутых виражах, угол каждый кадр плавно
     догоняет целевой (lerp).
     ============================================ */
  function startEight() {
    let startTs = null;
    let currentAngle = 0;   // текущий угол поворота (для плавного доворота)

    const tick = (ts) => {
      if (startTs === null) startTs = ts;
      const t = (ts - startTs) / 1000;
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      const cw = img.offsetWidth  || w * 0.3;
      const ch = img.offsetHeight || h * 0.3;

      // Центр области, где кот может оказаться целиком
      const cx = Math.max(0, (w - cw) / 2);
      const cy = Math.max(0, (h - ch) / 2);

      // sin ∈ [-1, 1] → x ∈ [cx−cx·0.98, cx+cx·0.98]: от края до края,
      // 2% запаса — чтобы даже рамка не касалась края окна
      const k = t * 0.9;
      const x = cx + cx * 0.98 * Math.sin(k);
      const y = cy + cy * 0.94 * Math.sin(2 * k) / 1.15;

      // Вектор скорости (производные по t):
      //   dx/dt = cx·0.98·cos(k)·0.9
      //   dy/dt = cy·0.94·cos(2k)·2·0.9/1.15
      const dx = cx * 0.98 * Math.cos(k) * 0.9;
      const dy = cy * 0.94 * Math.cos(2 * k) * 2 * 0.9 / 1.15;

      // atan2(dy, dx) — куда кот летит; +180° — картинка смотрит влево
      const target = Math.atan2(dy, dx) * 180 / Math.PI + 180;

      // Плавный доворот: берём кратчайшую дугу до целевого угла
      let diff = target - currentAngle;
      diff = ((diff + 180) % 360 + 360) % 360 - 180;
      currentAngle += diff * 0.08;

      img.style.transformOrigin = '50% 50%';
      img.style.transform = `translate(${x}px, ${y}px) rotate(${currentAngle}deg)`;
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  }

  /* ============================================
     Пальминг: два этапа.
     1) Разогрев — потрите ладони друг о друга (отсчёт WARMUP_SECONDS)
     2) Отдых — тёплые ладоны на глазах (отсчёт PALMING_SECONDS)
     По окончании — пауза 1,5 с на сообщение и переход дальше
     ============================================ */
  function startPalming() {
    let left = WARMUP_SECONDS;
    let phase = 'warmup';
    palmingTimerEl.textContent = `Разогрейте ладони — ${left} сек (трите друг о друга)`;
    palmingTimerEl.hidden = false;

    palmingInt = setInterval(() => {
      left -= 1;

      if (phase === 'warmup' && left <= 0) {
        // Ладоны тёплые — переходим к отдыху
        phase = 'rest';
        left = PALMING_SECONDS;
        palmingTimerEl.textContent = 'Ладони прикрывают глаза — отдыхайте. Осталось 30 сек';
        return;
      }

      if (phase === 'rest' && left <= 0) {
        clearInterval(palmingInt);
        palmingInt = null;
        palmingTimerEl.textContent = 'Всё! Медленно уберите ладони и откройте глаза.';
        advanceTimer = setTimeout(advance, 1500);
        return;
      }

      palmingTimerEl.textContent = phase === 'warmup'
        ? `Разогрейте ладони — ${left} сек (трите друг о друга)`
        : `Осталось ${left} сек — глаза отдыхают`;
    }, 1000);
  }

  /* ============================================
     Отрисовка одного упражнения (без смены прогресса)
     ============================================ */
  function setMode(mode) {
    currentMode = mode;

    stopAllTimers();

    // Снимаем старые CSS-классы режима и вешаем новый
    Object.values(MODE_CLASS).forEach((cls) => img.classList.remove(cls));
    img.classList.add(MODE_CLASS[mode]);
    img.style.transform = ''; // у восьмёрки/ходьбы мог остаться inline-transform

    // Восьмёрка идёт на ВЕСЬ экран: сцена разворачивается поверх страницы
    stage.classList.toggle('stage--fullscreen', mode === 'eight');

    // Стартовый кадр
    img.src = (mode === 'walk')   ? catSrc.walkFrame1(catColor)
            : (mode === 'blink')  ? catSrc.faceOpen(catColor)
            : (mode === 'eight')  ? catSrc.fly(catColor)
            : (mode === 'squint') ? catSrc.faceOpen(catColor)
            :                       catSrc.sit(catColor);

    // Картинки теперь настоящие цветные — фильтры не нужны,
    // но подкрасим запасной эмодзи под выбранный цвет
    applyColor(catColor);

    // Анимация режима
    if (mode === 'walk')    startWalking();
    if (mode === 'blink')   startBlinking();
    if (mode === 'eight')   startEight();
    if (mode === 'squint')  startSquinting();
    if (mode === 'palming') startPalming();

    // Текст карточки
    titleEl.textContent = MODE_META[mode].title;
    textEl.textContent  = MODE_META[mode].text;
    img.alt = `Кот-помощник: ${MODE_META[mode].title}`;

    // Автопереход к следующему упражнению (пальминг переключает сам)
    if (mode !== 'palming') {
      advanceTimer = setTimeout(advance, MODE_DURATION[mode]);
    }
  }

  /* ============================================
     Прогресс последовательности: полоса и счётчик
     ============================================ */
  function renderProgress() {
    const total = sequence.length;
    const done  = Math.min(seqIndex, total);

    seqFill.style.width = Math.round((done / total) * 100) + '%';

    if (done >= total) {
      seqLabel.textContent = 'Все упражнения пройдены!';
    } else {
      seqLabel.textContent = `Упражнение ${done + 1} из ${total}` +
        (isAuto ? '' : ` · ${MODE_META[sequence[done]].title}`);
    }
  }

  /* ============================================
     Показ текущего упражнения из sequence
     ============================================ */
  function playCurrent() {
    renderProgress();
    stepEl.textContent = `Зарядка для глаз · шаг ${seqIndex + 1}`;
    setMode(sequence[seqIndex]);
  }

  /* ============================================
     Переход к следующему упражнению.
     Если серия закончилась — разблокируем кнопку.
     ============================================ */
  function advance() {
    stopAllTimers();
    seqIndex += 1;

    if (seqIndex >= sequence.length) {
      finishSequence();
    } else {
      playCurrent();
    }
  }

  /* ============================================
     Серия пройдена: кнопка «Я выполнил(а)» активна
     ============================================ */
  function finishSequence() {
    renderProgress();
    stepEl.textContent = 'Зарядка для глаз';
    titleEl.textContent = 'Готово!';
    textEl.textContent  = 'Глаза поблагодарят вас. Подтвердите выполнение — и очки ваши.';

    nextBtn.hidden = true;                    // переходить дальше некуда
    doneBtn.disabled = false;                 // главное: кнопка разблокирована
    doneHint.hidden = true;

    // Кот просто сидит и мурлычет
    Object.values(MODE_CLASS).forEach((cls) => img.classList.remove(cls));
    img.classList.add(MODE_CLASS.palming);
    img.style.transform = '';
    stage.classList.remove('stage--fullscreen');
    img.src = catSrc.sit(catColor);
    applyColor(catColor);
  }

  /* ============================================
     Кнопка «Я выполнил(а)»: +10 очков.
     Доступна только после ПОЛНОЙ серии и срабатывает
     строго один раз за вкладку.
     ============================================ */
  function initDoneButton() {
    doneBtn.addEventListener('click', async () => {
      if (pointsCounted) return;   // защита от спама кликами
      pointsCounted = true;
      doneBtn.disabled = true;

      // РУЧНОЙ РЕЖИМ: очки не начисляем — иначе можно накликать звания спамом
      // кнопкой из popup. Просто хвалим и закрываем вкладку.
      if (isManual) {
        doneMsg.textContent = 'Отличная тренировка! Очки начисляются только за перерывы по таймеру.';
        doneMsg.hidden = false;
        setTimeout(closeTab, 1800);
        return;
      }

      const record = {
        exercise: sequence.join('+'),
        completedAt: new Date().toISOString(),
      };

      // Очки живут в chrome.storage.local — popup читает их оттуда же.
      let total = POINTS_PER_EXERCISE;
      try {
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          const { points = 0 } = await chrome.storage.local.get({ points: 0 });
          total = points + POINTS_PER_EXERCISE;
          await chrome.storage.local.set({
            points: total,
            lastExercise: record,
          });
        } else {
          // Запасной вариант, если страницу открыли просто как файл
          total = Number(localStorage.getItem('zenitsa:points') || 0) + POINTS_PER_EXERCISE;
          localStorage.setItem('zenitsa:points', String(total));
          localStorage.setItem('zenitsa:lastExercise', JSON.stringify(record));
        }
      } catch (e) {
        console.warn('Зеница: не удалось сохранить результат', e);
      }

      doneMsg.textContent = `+${POINTS_PER_EXERCISE} очков! Всего: ${total} · ` +
                            `Звание: «${levelTitle(total)}»`;
      doneMsg.hidden = false;

      // Даём пару секунд прочитать сообщение — и закрываем вкладку
      setTimeout(closeTab, 1800);
    });
  }

  // Закрываем текущую вкладку (страницы расширения закрываются через tabs API)
  function closeTab() {
    try {
      if (typeof chrome !== 'undefined' && chrome.tabs?.getCurrent) {
        chrome.tabs.getCurrent((tab) => {
          if (tab && tab.id) chrome.tabs.remove(tab.id);
        });
        return;
      }
    } catch (e) { /* ignore */ }
    window.close();
  }

  /* ============================================
     Картинки кота теперь цветные для каждого цвета,
     поэтому сюда осталась только подкраска запасного
     эмодзи (на случай 404) — сам <img> фильтрами
     не трогаем.
     ============================================ */
  function applyColor(color) {
    Object.values(TINT_CLASS).forEach((cls) => fallback.classList.remove(cls));
    fallback.classList.add(TINT_CLASS[color] || TINT_CLASS.blue);
  }

  /* ============================================
     Стартовый экран: гимнастика НЕ начинается сама —
     кот сидит и ждёт, серия запускается кнопкой
     ============================================ */
  function showIntro() {
    stopAllTimers();

    stepEl.textContent = 'Зеница';
    titleEl.textContent = 'Перерыв для глаз';
    textEl.textContent  = 'Кот подготовил серию из ' + sequence.length +
      ' упражнений. Займёт около двух минут — начинайте, когда будете готовы.';

    Object.values(MODE_CLASS).forEach((cls) => img.classList.remove(cls));
    img.classList.add(MODE_CLASS.palming);   // кот спокойно сидит
    img.style.transform = '';
    stage.classList.remove('stage--fullscreen');
    img.src = catSrc.sit(catColor);
    applyColor(catColor, true);
    img.alt = 'Кот-помощник Зеницы';

    seqFill.style.width = '0%';
    seqLabel.textContent = 'Нажмите «Начать зарядку», когда будете готовы';

    // Кнопки серии скрыты до старта — нельзя пропустить или «выполнить» ничего
    actionsRow.hidden = true;
    doneHint.hidden = true;
    startScreen.hidden = false;
  }

  /* ============================================
     Инициализация
     ============================================ */
  async function init() {
    // 1) Читаем настройки (цвет кота, включённые упражнения)
    let settings = DEFAULTS;
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
        settings = await chrome.storage.sync.get(DEFAULTS);
      }
    } catch (e) {
      // Страницу открыли как обычный файл — работаем с настройками по умолчанию
    }
    catColor = settings.catColor || DEFAULTS.catColor;

    // 2) Режимы: бейджи автонапоминания и ручного перерыва
    const params = new URLSearchParams(location.search);
    if (params.get('auto') === '1') {
      autoBadge.textContent = '🔔 Перерыв по таймеру — выполните всю серию и получите очки.';
      autoBadge.hidden = false;
    }
    if (params.get('manual') === '1') {
      isManual = true;
      autoBadge.textContent = '🐾 Ручной перерыв — очки за него не начисляются. Просто позаботьтесь о глазах!';
      autoBadge.hidden = false;
    }

    // 3) Защита от 404 на старте
    guardImage(img, fallback);

    // 4) Собираем последовательность:
    //    ?mode=X  → только это упражнение (для тестов)
    //    иначе    → все ВКЛЮЧЁННЫЕ в настройках, в порядке чекбоксов
    const single = params.get('mode');
    const enabled = (Array.isArray(settings.exercises) && settings.exercises.length)
      ? settings.exercises
      : DEFAULTS.exercises;

    if (single && MODE_META[single]) {
      sequence = [single];
      isAuto = true;
    } else {
      sequence = MODE_ORDER.filter((m) => enabled.includes(m));
      if (!sequence.length) sequence = [...DEFAULTS.exercises];
    }

    // 5) Кнопки
    nextBtn.addEventListener('click', advance);   // вручную перейти к следующему
    initDoneButton();

    // Кнопка «Начать зарядку» — только после неё стартует серия
    startBtn.addEventListener('click', () => {
      startScreen.hidden = true;
      actionsRow.hidden = false;
      doneHint.hidden = false;
      seqIndex = 0;
      playCurrent();
    });

    // 6) Показываем стартовый экран (без автозапуска)
    showIntro();
  }

  init();
})();
