// popup.js
let updateInterval = null;

// Открываем тикет через фоновый скрипт — если он уже открыт в какой-то вкладке,
// просто переключаемся на неё вместо того, чтобы плодить дубли
function openTicketTab(url) {
  chrome.runtime.sendMessage({ action: 'openTicketTab', url }).catch(() => {
    window.open(url, '_blank');
  });
}

// Кэш избранных тикетов для отображения звёздочек в ленте — отдельный от рабочей копии
// формы настроек (currentFavoriteTickets), чтобы не путать сохранённое с незавершённым редактированием
let favoriteTicketsCache = [];
let mutedEscalationCache = [];
let staleApiTicketsCache = [];

// Цвета типов задания — по классам hl-* из самого ТТМ (pink/teal/orange подтверждены точно,
// остальные — разумное приближение). Реальный scraped-цвет (ev.markerColor) в приоритете
// Цвета типов задания — точные значения из встроенного <style> самого ТТМ (body.hl-enabled .hl-*)
// "Диагностика" сюда не входит: у неё нет статичного цвета, только класс blink5 (анимация мигания)
const TYPE_COLORS = {
  'Решение': '#ff657c',                     // hl-pink
  'Решение ГП/ПР Аргус': '#ff657c',         // hl-pink
  'Решение сетевого ТТ': '#ff657c',         // hl-pink
  'Ожидание': '#ff845c',                    // hl-orange
  'Ожидание ГП/ПР': '#ff845c',              // hl-orange
  'Ожидание оценки LP': '#9b61f1',          // hl-purple
  'Ожидание провайдера': '#1db743',         // hl-green
  'Провайдер': '#1db743',                   // hl-green
  'Ожидание решения в СТП': '#87ceeb',      // hl-skyblue
  'Автоподтверждение клиентом': '#00b899',  // hl-teal
  'Подтверждение клиентом': '#00b899',      // hl-teal
  'Проверка': '#ff8b34'                     // hl-lightorange
};
function colorForType(typeName) {
  if (!typeName) return null;
  const clean = String(typeName).trim();
  if (TYPE_COLORS[clean]) return TYPE_COLORS[clean];
  const lower = clean.toLowerCase();
  const foundKey = Object.keys(TYPE_COLORS).find(k => k.toLowerCase() === lower);
  if (foundKey) return TYPE_COLORS[foundKey];
  if (['в очереди', 'в работе', 'нет статуса', 'нет типа', 'диагностика'].includes(lower)) return null;
  return '#5b8def';
}

function hexToRgba(hex, alpha) {
  const clean = (hex || '#5b8def').replace('#', '');
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const CATEGORY_LABELS = {
  new: { text: 'НОВАЯ', icon: '🆕', color: '#5aa977' },
  status: { text: 'ПЕРЕХОД', icon: '🔁', color: '#2e76fa' },
  escalation: { text: 'ПРОСРОЧКА', icon: '⏰', color: '#d46060' }
};

function markEventRead(logId, read) {
  ttmSetEventRead(logId, read).then(() => updateUI());
}

function markAllRead() {
  ttmMarkAllEventsRead().then(() => updateUI());
}

let selectedTicketsPopup = new Set();

function buildBulkActionBarPopup() {
  const bar = document.createElement('div');
  bar.id = 'ttm-bulk-bar';
  bar.className = 'ttm-bulk-bar';
  bar.innerHTML = `
    <span class="ttm-bulk-count">Выбрано: ${selectedTicketsPopup.size}</span>
    <button class="ttm-bulk-btn" id="ttm-bulk-read">✓ Прочитано</button>
    <button class="ttm-bulk-btn" id="ttm-bulk-unfav">☆ Убрать из избранного</button>
    <button class="ttm-bulk-btn ttm-bulk-cancel" id="ttm-bulk-cancel">✕</button>
  `;
  bar.querySelector('#ttm-bulk-read').addEventListener('click', bulkMarkReadPopup);
  bar.querySelector('#ttm-bulk-unfav').addEventListener('click', bulkRemoveFavoritesPopup);
  bar.querySelector('#ttm-bulk-cancel').addEventListener('click', () => {
    selectedTicketsPopup.clear();
    updateUI();
  });
  return bar;
}

function updateBulkBarPopup() {
  const contentArea = document.getElementById('panel-content');
  if (!contentArea) return;
  let bar = document.getElementById('ttm-bulk-bar');

  if (selectedTicketsPopup.size === 0) {
    if (bar) bar.remove();
    return;
  }

  if (!bar) {
    bar = buildBulkActionBarPopup();
    contentArea.insertBefore(bar, contentArea.firstChild);
  } else {
    bar.querySelector('.ttm-bulk-count').textContent = `Выбрано: ${selectedTicketsPopup.size}`;
  }
}

function bulkMarkReadPopup() {
  const ids = Array.from(selectedTicketsPopup);
  ttmLockedUpdate({ changeLog: [] }, (data) => {
    const updated = (data.changeLog || []).map(ev => ids.includes(String(ev.ticketId)) ? { ...ev, read: true } : ev);
    return {
      set: { changeLog: updated, unreadCount: updated.filter(ev => !ev.read).length },
      after: () => { selectedTicketsPopup.clear(); updateUI(); }
    };
  });
}

function bulkRemoveFavoritesPopup() {
  const ids = Array.from(selectedTicketsPopup);
  ttmUpdateFavorites(ids, 'remove', () => selectedTicketsPopup.clear());
}

let hideReadOnlyPopup = true; // по умолчанию скрыто - кнопка 🙈 раскрывает полную историю

// Краткая сводка за смену - звонков сегодня и тикетов, закрывшихся сегодня. Статистика
// приблизительная, не бухгалтерская точность: старые события до введения capturedAt в них
// просто не попадут в подсчёт "закрыто сегодня", это ожидаемо и не критично
// Сколько разных тикетов закрыто: переходы статуса в «закрывающие» типы из журнала изменений
// + закрытия, которые отметил сам макрос «Подтвердил закрытие» (closedLog). Один тикет - один раз

function renderShiftSummary() {
  const el = document.getElementById('shift-summary');
  if (!el) return;

  const todayStr = new Date().toLocaleDateString('ru-RU');
  const todayMidnight = new Date();
  todayMidnight.setHours(0, 0, 0, 0);
  const todayMidnightMs = todayMidnight.getTime();

  chrome.storage.local.get({ callLog: [], changeLog: [], closedLog: [], autoUnfavoriteTypes: ['ожидание оценки lp', 'закрыт'] }, (data) => {
    const callsToday = (data.callLog || []).filter(r => r.date === todayStr).length;

    const closeTypes = (data.autoUnfavoriteTypes || []).map(t => t.toLowerCase());
    const closedToday = countClosedTickets(data, closeTypes, todayMidnightMs);

    if (callsToday === 0 && closedToday === 0) {
      el.textContent = '';
      return;
    }
    el.textContent = `Сегодня: ${callsToday} звонков, ${closedToday} тикетов закрыто`;
  });
}

function updateUI() {
  const contentArea = document.getElementById('panel-content');
  if (!contentArea) return;

  renderShiftSummary();

  chrome.storage.local.get({ changeLog: [] }, (data) => {
    const log = data.changeLog || [];
    console.log("[Popup] Загружено событий журнала:", log.length);

    contentArea.innerHTML = '';

    if (log.length === 0) {
      contentArea.innerHTML = '<div class="empty">📭 Изменений пока нет</div>';
      return;
    }

    let visible = log.slice(0, 80);
    if (hideReadOnlyPopup) visible = visible.filter(ev => !ev.read);

    if (!visible.length) {
      contentArea.innerHTML = '<div class="empty">🙈 Непрочитанного не осталось</div>';
      return;
    }

    // Группируем по тикету — переходы одного тикета видны как единая история,
    // порядок групп по свежести (log уже newest-first), внутри группы — тоже новые сверху
    const groups = new Map();
    visible.forEach(ev => {
      if (!groups.has(ev.ticketId)) groups.set(ev.ticketId, []);
      groups.get(ev.ticketId).push(ev);
    });

    selectedTicketsPopup.forEach(id => { if (!groups.has(id)) selectedTicketsPopup.delete(id); });

    if (selectedTicketsPopup.size > 0) {
      contentArea.appendChild(buildBulkActionBarPopup());
    }

    // Тикеты с активным OLA-таймером - наверх, независимо от времени события
    const groupEntries = Array.from(groups.entries());
    groupEntries.sort((a, b) => {
      const aHasOla = !!a[1][0].olaTimer;
      const bHasOla = !!b[1][0].olaTimer;
      if (aHasOla === bHasOla) return 0;
      return aHasOla ? -1 : 1;
    });

    groupEntries.forEach(([ticketId, groupEvents]) => {
      contentArea.appendChild(buildTicketGroup(ticketId, groupEvents));
    });
  });
}

function toggleFavoriteFromFeed(ticketId, starEl) {
  ttmUpdateFavorites(ticketId, 'toggle', (next) => {
    const nowFav = next.includes(String(ticketId));
    if (starEl) {
      starEl.textContent = nowFav ? '⭐' : '☆';
      starEl.classList.toggle('active', nowFav);
      starEl.title = nowFav ? 'Убрать из избранного' : 'Добавить в избранное';
    }
  });
}

function toggleMuteFromFeed(ticketId, muteEl) {
  chrome.storage.local.get({ mutedEscalationTickets: [] }, (data) => {
    const list = (data.mutedEscalationTickets || []).map(String);
    const idx = list.indexOf(String(ticketId));
    const nowMuted = idx === -1;
    if (idx > -1) {
      list.splice(idx, 1);
    } else {
      list.push(String(ticketId));
    }
    chrome.storage.local.set({ mutedEscalationTickets: list }, () => {
      mutedEscalationCache = list;
      if (muteEl) {
        muteEl.textContent = nowMuted ? '🔕' : '🔔';
        muteEl.classList.toggle('active', nowMuted);
        muteEl.title = nowMuted ? 'Просрочка приглушена — нажми, чтобы включить обратно' : 'Приглушить просрочку для этого тикета';
      }
    });
  });
}

function buildTicketGroup(ticketId, events) {
  const group = document.createElement('div');
  group.className = 'ttm-ticket-group';

  const latestEv = events[0];
  group.style.borderLeftColor = ttmSafeColor(latestEv.markerColor) || colorForType(latestEv.toStatus) || '#5a5a5a';

  const badge = latestEv.vip ? '<span class="ttm-badge-vip">VIP</span>' : (latestEv.isCritical ? '<span class="ttm-badge-critical">⚠</span>' : '');
  const olaBadge = latestEv.olaTimer ? `<span class="ttm-badge-ola" title="OLA — снимок на момент последней проверки (${ttmEsc(latestEv.timestamp)}), не тикает в реальном времени">⏱ ${ttmEsc(latestEv.olaTimer)}</span>` : '';
  const orgBadge = latestEv.organization ? `<span class="ttm-badge-org" title="Подразделение">${ttmEsc(latestEv.organization)}</span>` : '';
  const isFav = favoriteTicketsCache.includes(String(ticketId));
  const closedByDom = latestEv.closeCode; // может прийти в changeLog из скана страницы (content.js)
  const closedByApiMiss = isFav && staleApiTicketsCache.includes(String(ticketId));
  const staleBadge = closedByDom
    ? `<span class="ttm-badge-stale" title="Код закрытия задачи: «${ttmEsc(closedByDom)}»">⚠ Задача закрыта, проверьте</span>`
    : closedByApiMiss
      ? `<span class="ttm-badge-stale" title="Тикет давно не появляется в ответе фонового API — вероятно, все его задачи закрылись, но это предположение, не подтверждено напрямую">⚠ Задача закрыта, проверьте</span>`
      : '';
  const countLabel = events.length > 1 ? `<span class="ttm-group-count">${events.length} изм.</span>` : '';
  const isMuted = mutedEscalationCache.includes(String(ticketId));
  const isSelected = selectedTicketsPopup.has(String(ticketId));

  const header = document.createElement('div');
  header.className = 'ttm-group-header';
  header.innerHTML = `
    <input type="checkbox" class="ttm-group-select" ${isSelected ? 'checked' : ''} title="Выбрать для массового действия">
    <span class="ttm-group-star ${isFav ? 'active' : ''}" title="${isFav ? 'Убрать из избранного' : 'Добавить в избранное'}">${isFav ? '⭐' : '☆'}</span>
    <span class="ttm-group-mute ${isMuted ? 'active' : ''}" title="${isMuted ? 'Просрочка приглушена — нажми, чтобы включить обратно' : 'Приглушить просрочку для этого тикета'}">${isMuted ? '🔕' : '🔔'}</span>
    <a class="task-link" href="${ttmSafeUrl(latestEv.url)}" target="_blank">#${ttmEsc(ticketId)}</a>
    ${countLabel}
    ${badge}
    ${orgBadge}
    ${olaBadge}
    ${staleBadge}
    <span class="task-time">${ttmEsc(latestEv.timestamp || '--:--')}</span>
  `;
  header.querySelector('.ttm-group-select').addEventListener('click', (e) => e.stopPropagation());
  header.querySelector('.ttm-group-select').addEventListener('change', (e) => {
    const id = String(ticketId);
    if (e.target.checked) selectedTicketsPopup.add(id);
    else selectedTicketsPopup.delete(id);
    updateBulkBarPopup();
  });
  header.querySelector('a').addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openTicketTab(latestEv.url);
  });
  header.querySelector('.ttm-group-star').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleFavoriteFromFeed(ticketId, header.querySelector('.ttm-group-star'));
  });
  header.querySelector('.ttm-group-mute').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMuteFromFeed(ticketId, header.querySelector('.ttm-group-mute'));
  });
  header.addEventListener('click', (e) => {
    if (e.target.closest('a, .ttm-group-star, .ttm-group-mute, .ttm-group-select')) return;
    openTicketTab(latestEv.url);
  });
  group.appendChild(header);

  const timeline = document.createElement('div');
  timeline.className = 'ttm-group-timeline';
  events.forEach(ev => timeline.appendChild(buildTimelineItem(ev)));
  group.appendChild(timeline);

  return group;
}

function buildTimelineItem(ev) {
  const item = document.createElement('div');
  item.className = 'ttm-timeline-item' + (ev.read ? ' ttm-read' : ' ttm-unread');

  const cat = CATEGORY_LABELS[ev.changeType] || CATEGORY_LABELS.status;

  const toColor = ttmSafeColor(ev.markerColor) || colorForType(ev.toStatus);
  const toSpan = `<span${toColor ? ` style="color:${toColor};font-weight:600"` : ''}>${ttmEsc(ev.toStatus)}</span>`;

  let changeText;
  if (ev.changeType === 'new' || ev.changeType === 'escalation') {
    changeText = toSpan;
  } else {
    const fromColor = colorForType(ev.fromStatus);
    const fromSpan = `<span${fromColor ? ` style="color:${fromColor};font-weight:600"` : ''}>${ttmEsc(ev.fromStatus)}</span>`;
    changeText = `${fromSpan} → ${toSpan}`;
  }

  const readIcon = ev.read ? '✓' : '○';

  item.innerHTML = `
    <div class="ttm-timeline-dot" style="background:${cat.color}"></div>
    <div class="ttm-timeline-body">
      <div class="ttm-timeline-top">
        <span class="ttm-change-category" style="color:${cat.color};border-color:${cat.color};background:${hexToRgba(cat.color, 0.15)}">${cat.icon} ${cat.text}</span>
        <span class="task-time">${ttmEsc(ev.timestamp || '--:--')}</span>
      </div>
      <div class="ttm-change-text">
        <span class="ttm-read-dot">${readIcon}</span>${changeText}${ev.client ? ' · ' + ttmEsc(ev.client) : ''}
      </div>
    </div>
  `;

  // Вся строка целиком (кроме номера тикета в шапке группы — тот отдельно открывает тикет) —
  // клик в любом месте переключает прочитано/непрочитано
  item.title = ev.read ? 'Отметить непрочитанным' : 'Отметить прочитанным';
  item.addEventListener('click', (e) => {
    e.stopPropagation();
    markEventRead(ev.logId, !ev.read);
  });

  return item;
}

// ============ Настройки: кого мониторить, что скрывать, когда молчать ============

let currentCurators = []; // [{ name, id }]

function parseCommaList(value) {
  return value.split(',').map(s => s.trim()).filter(Boolean);
}

function renderCuratorChips() {
  const container = document.getElementById('curatorChips');
  container.innerHTML = '';

  currentCurators.forEach((c, idx) => {
    const chip = document.createElement('div');
    chip.className = 'curator-chip';

    const warn = c.id ? '' : '<span class="chip-warn" title="Нет UUID — не будет учитываться в фоновом опросе API, только на открытых страницах">⚠</span>';
    chip.innerHTML = `<span class="chip-name">${ttmEsc(c.name)}</span>${warn}<span class="remove-chip" data-idx="${idx}">✕</span>`;

    chip.querySelector('.remove-chip').addEventListener('click', () => {
      currentCurators.splice(idx, 1);
      renderCuratorChips();
    });

    container.appendChild(chip);
  });
}

function addCurator(name, id) {
  const cleanName = (name || '').trim();
  if (!cleanName) return;

  const exists = currentCurators.some(c => (id && c.id === id) || (!id && c.name === cleanName));
  if (exists) return;

  currentCurators.push({ name: cleanName, id: (id || '').trim() });
  renderCuratorChips();
}

// ---------- Скрываемые статусы: чипы + выбор из текущих видимых статусов ----------

let currentHiddenStatuses = []; // строки в исходном регистре (сравнение везде идёт в lowercase)

function renderHiddenStatusChips() {
  const container = document.getElementById('hiddenStatusChips');
  container.innerHTML = '';

  currentHiddenStatuses.forEach((status, idx) => {
    const chip = document.createElement('div');
    chip.className = 'curator-chip';
    chip.innerHTML = `<span class="chip-name">${ttmEsc(status)}</span><span class="remove-chip" data-idx="${idx}">✕</span>`;

    chip.querySelector('.remove-chip').addEventListener('click', () => {
      currentHiddenStatuses.splice(idx, 1);
      renderHiddenStatusChips();
    });

    container.appendChild(chip);
  });
}

function addHiddenStatus(status) {
  const clean = (status || '').trim();
  if (!clean) return;

  const exists = currentHiddenStatuses.some(s => s.toLowerCase() === clean.toLowerCase());
  if (exists) return;

  currentHiddenStatuses.push(clean);
  renderHiddenStatusChips();
}

// ---------- Тикеты, отслеживаемые вручную (независимо от списка кураторов) ----------

let currentFavoriteTickets = [];

function renderFavoriteTicketsChips() {
  const container = document.getElementById('favoriteTicketsChips');
  if (!container) return;
  container.innerHTML = '';

  currentFavoriteTickets.forEach((ticket, idx) => {
    const chip = document.createElement('div');
    chip.className = 'curator-chip';
    chip.innerHTML = `<span class="chip-name">${ttmEsc(ticket)}</span><span class="remove-chip" data-idx="${idx}">✕</span>`;

    chip.querySelector('.remove-chip').addEventListener('click', () => {
      currentFavoriteTickets.splice(idx, 1);
      renderFavoriteTicketsChips();
    });

    container.appendChild(chip);
  });
}

function addFavoriteTicket(ticket) {
  const clean = (ticket || '').trim().replace(/\D/g, ''); // оставляем только цифры
  if (!clean || clean.length !== 8) return false;

  if (currentFavoriteTickets.includes(clean)) return false;

  currentFavoriteTickets.push(clean);
  renderFavoriteTicketsChips();
  return true;
}

// ---------- Автоудаление из избранного при переходе в конкретный тип ----------

let currentAutoUnfavoriteTypes = [];

function renderAutoUnfavoriteChips() {
  const container = document.getElementById('autoUnfavoriteChips');
  if (!container) return;
  container.innerHTML = '';

  currentAutoUnfavoriteTypes.forEach((type, idx) => {
    const chip = document.createElement('div');
    chip.className = 'curator-chip';
    chip.innerHTML = `<span class="chip-name">${ttmEsc(type)}</span><span class="remove-chip" data-idx="${idx}">✕</span>`;

    chip.querySelector('.remove-chip').addEventListener('click', () => {
      currentAutoUnfavoriteTypes.splice(idx, 1);
      renderAutoUnfavoriteChips();
    });

    container.appendChild(chip);
  });
}

function addAutoUnfavoriteType(type) {
  const clean = (type || '').trim();
  if (!clean) return false;

  const exists = currentAutoUnfavoriteTypes.some(t => t.toLowerCase() === clean.toLowerCase());
  if (exists) return false;

  currentAutoUnfavoriteTypes.push(clean);
  renderAutoUnfavoriteChips();
  return true;
}

// ---------- Игнорировать переход именно В конкретный тип (задача продолжает отслеживаться) ----------

let currentIgnoreTransitionTypes = [];

function renderIgnoreTransitionChips() {
  const container = document.getElementById('ignoreTransitionChips');
  if (!container) return;
  container.innerHTML = '';

  currentIgnoreTransitionTypes.forEach((type, idx) => {
    const chip = document.createElement('div');
    chip.className = 'curator-chip';
    chip.innerHTML = `<span class="chip-name">${ttmEsc(type)}</span><span class="remove-chip" data-idx="${idx}">✕</span>`;

    chip.querySelector('.remove-chip').addEventListener('click', () => {
      currentIgnoreTransitionTypes.splice(idx, 1);
      renderIgnoreTransitionChips();
    });

    container.appendChild(chip);
  });
}

function addIgnoreTransitionType(type) {
  const clean = (type || '').trim();
  if (!clean) return false;

  const exists = currentIgnoreTransitionTypes.some(t => t.toLowerCase() === clean.toLowerCase());
  if (exists) return false;

  currentIgnoreTransitionTypes.push(clean);
  renderIgnoreTransitionChips();
  return true;
}

// Свой выпадающий список внутри DOM попапа (не нативный <select>) — нативные select
// в маленьких попапах расширений иногда обрезаются/перекрываются окном попапа.
// Список подсказок собираем из статусов И типов, которые встречались в журнале изменений
function setupStatusPicker() {
  const input = document.getElementById('statusPickerInput');
  const resultsBox = document.getElementById('statusPickerResults');
  if (!input || !resultsBox) return;

  function showOptions() {
    const term = input.value.trim().toLowerCase();

    chrome.storage.local.get({ changeLog: [] }, (data) => {
      const log = data.changeLog || [];
      const hiddenLower = currentHiddenStatuses.map(s => s.toLowerCase());

      const distinctStatuses = [...new Set(log.map(ev => ev.toStatus).filter(Boolean))]
        .filter(s => !hiddenLower.includes(s.toLowerCase()))
        .filter(s => !term || s.toLowerCase().includes(term))
        .sort();

      const distinctTypes = [...new Set(log.map(ev => ev.typeName).filter(Boolean))]
        .filter(s => !hiddenLower.includes(s.toLowerCase()))
        .filter(s => !term || s.toLowerCase().includes(term))
        .sort();

      resultsBox.innerHTML = '';

      if (!distinctStatuses.length && !distinctTypes.length) {
        resultsBox.innerHTML = '<div class="curator-search-empty">Пока нечего предложить — статусы/типы появятся, когда мониторинг что-то найдёт</div>';
        resultsBox.classList.add('active');
        return;
      }

      const addGroup = (label, items) => {
        if (!items.length) return;
        const header = document.createElement('div');
        header.className = 'curator-search-empty';
        header.style.fontWeight = 'bold';
        header.style.textTransform = 'uppercase';
        header.style.fontSize = '10px';
        header.textContent = label;
        resultsBox.appendChild(header);

        items.forEach(s => {
          const item = document.createElement('div');
          item.className = 'curator-search-item';
          item.textContent = s;
          item.addEventListener('click', () => {
            addHiddenStatus(s);
            input.value = '';
            resultsBox.classList.remove('active');
            resultsBox.innerHTML = '';
          });
          resultsBox.appendChild(item);
        });
      };

      addGroup('Статусы', distinctStatuses);
      addGroup('Типы', distinctTypes);

      resultsBox.classList.add('active');
    });
  }

  input.addEventListener('focus', showOptions);
  input.addEventListener('input', showOptions);

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#statusPickerInput, #statusPickerResults')) {
      resultsBox.classList.remove('active');
    }
  });
}

// ---------- Свои шаблоны сообщений (меню F2 -> "Сообщения коллегам") ----------

function renderCustomTemplates(templates) {
  const list = document.getElementById('customTemplatesList');
  if (!templates.length) {
    list.innerHTML = '<div style="font-size:12px; color:#777;">Своих шаблонов пока нет — готовые «Выезд», «ДЭФИР», «ВЫЕЗД (ЗЛТП)» и «МО авария» в меню остаются всегда.</div>';
    return;
  }
  list.innerHTML = templates.map((t, i) => `
    <div style="display:flex; align-items:center; gap:8px; background:#2a2a2a; border-radius:6px; padding:6px 10px;">
      <div style="flex:1; min-width:0;">
        <div style="font-size:13px; color:#eee;">${ttmEsc(t.name)}</div>
        <div style="font-size:11px; color:#999; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${ttmEsc(t.text)}</div>
      </div>
      <span class="template-delete" data-idx="${i}" style="cursor:pointer; color:#c95656; font-size:16px; flex-shrink:0;" title="Удалить">✕</span>
    </div>
  `).join('');
  list.querySelectorAll('.template-delete').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.idx);
      chrome.storage.local.get({ customMacroTemplates: [] }, (data) => {
        const updated = (data.customMacroTemplates || []).filter((_, i) => i !== idx);
        chrome.storage.local.set({ customMacroTemplates: updated }, () => renderCustomTemplates(updated));
      });
    });
  });
}

function loadCustomTemplates() {
  chrome.storage.local.get({ customMacroTemplates: [] }, (data) => renderCustomTemplates(data.customMacroTemplates || []));
}

function addCustomTemplate() {
  const nameInput = document.getElementById('newTemplateName');
  const textInput = document.getElementById('newTemplateText');
  const name = nameInput.value.trim();
  const text = textInput.value.trim();
  if (!name || !text) return;
  chrome.storage.local.get({ customMacroTemplates: [] }, (data) => {
    const updated = [...(data.customMacroTemplates || []), { name, text }];
    chrome.storage.local.set({ customMacroTemplates: updated }, () => {
      renderCustomTemplates(updated);
      nameInput.value = '';
      textInput.value = '';
    });
  });
}

const DEFAULT_FEATURE_FLAGS = {
  dragContactEmail: true,
  dragAttachFile: true,
  autoFavoriteRegister: true,
  macroF2: true,
  hotkeyCtrlQ: true,
  regionLookup: true,
  orgLookup: true,
  callsWizard: false,
  callsCompact: true,
  regIssueAuto: true,
  soundAlerts: true,
  browserNotifications: true,
  toolbarButtons: true,
  closeOnOutsideClick: true
};

function applyFeatureFlagsToPopupUI(raw) {
  const flags = { ...DEFAULT_FEATURE_FLAGS, ...(raw && typeof raw === 'object' ? raw : {}) };
  document.querySelectorAll('.ff-toggle[data-ff-key]').forEach(cb => {
    const key = cb.getAttribute('data-ff-key');
    cb.checked = flags[key] === true || (flags[key] !== false && DEFAULT_FEATURE_FLAGS[key] !== false);
  });
}

function readFeatureFlagsFromPopupUI() {
  const flags = { ...DEFAULT_FEATURE_FLAGS };
  document.querySelectorAll('.ff-toggle[data-ff-key]').forEach(cb => {
    const key = cb.getAttribute('data-ff-key');
    flags[key] = cb.checked;
  });
  return flags;
}

function playPopupTestSound(urgent) {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const vol = Math.max(0.05, Math.min(1, (Number(document.getElementById('soundVolumeRange')?.value) || 30) / 100));
    const style = document.getElementById('soundStyleSelect')?.value || 'classic';
    const tone = (freq, startOffset, duration = 0.45, wave = 'sine', gainMult = 1) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = freq;
      osc.type = wave;
      const start = ctx.currentTime + startOffset;
      const peak = Math.max(0.015, Math.min(1, vol * gainMult));
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.005, start + duration);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    };
    if (style === 'soft') {
      if (urgent) { tone(659.25, 0, 0.3, 'triangle', 0.9); tone(880, 0.14, 0.35, 'triangle', 1); tone(1046.5, 0.28, 0.45, 'triangle', 1); }
      else { tone(523.25, 0, 0.35, 'triangle', 0.85); tone(659.25, 0.14, 0.45, 'triangle', 0.9); }
    } else if (style === 'chime') {
      if (urgent) { tone(1046.5, 0, 0.35, 'sine', 0.9); tone(1567.98, 0.06, 0.4, 'sine', 0.65); tone(1046.5, 0.26, 0.35, 'sine', 0.9); tone(1567.98, 0.32, 0.45, 'sine', 0.7); }
      else { tone(880, 0, 0.4, 'sine', 0.85); tone(1318.5, 0.08, 0.5, 'sine', 0.65); }
    } else {
      if (urgent) { tone(1300, 0, 0.45, 'sine', 1); tone(1300, 0.24, 0.45, 'sine', 1); }
      else { tone(800, 0, 0.48, 'sine', 1); }
    }
  } catch (e) {}
}

function loadSettingsIntoForm() {
  chrome.storage.local.get({
    curators: null,
    curatorNames: null,
    curatorUserIds: null,
    curatorName: '',
    curatorUserId: '',
    hiddenStatuses: null,
    favoriteTickets: [],
    autoUnfavoriteTypes: ['Ожидание оценки LP'],
    ignoreEscalation: true,
    ignoreTransitionTypes: [],
    batchNotificationsEnabled: false,
    batchIntervalMinutes: 10,
    checkIntervalMinutes: 1,
    autoCheckEnabled: true,
    quietHoursEnabled: false,
    quietHoursStart: 22,
    quietHoursEnd: 8,
    featureFlags: DEFAULT_FEATURE_FLAGS,
    soundVolume: 0.3,
    soundStyle: 'classic',
    autoCuratorName: 'Панченко',
    autoCuratorUnit: 'НТП КЕУЗК',
    departurePhone: '+7-800-181-18-44',
    departureExt: '0000',
    departureCurator: ''
  }, (data) => {
    if (data.curators && data.curators.length) {
      currentCurators = data.curators;
    } else if (data.curatorNames && data.curatorNames.length) {
      currentCurators = data.curatorNames.map((name, i) => ({
        name,
        id: (data.curatorUserIds && data.curatorUserIds[i]) || ''
      }));
    } else if (data.curatorName) {
      currentCurators = [{ name: data.curatorName, id: data.curatorUserId || '' }];
    } else {
      currentCurators = [];
    }
    renderCuratorChips();

    currentHiddenStatuses = (data.hiddenStatuses && data.hiddenStatuses.length) ? data.hiddenStatuses : ['запрос клиента'];
    renderHiddenStatusChips();

    currentFavoriteTickets = (data.favoriteTickets || []).map(String);
    renderFavoriteTicketsChips();

    currentAutoUnfavoriteTypes = (data.autoUnfavoriteTypes && data.autoUnfavoriteTypes.length)
      ? data.autoUnfavoriteTypes
      : ['Ожидание оценки LP'];
    renderAutoUnfavoriteChips();

    currentIgnoreTransitionTypes = data.ignoreTransitionTypes || [];
    renderIgnoreTransitionChips();
    document.getElementById('ignoreEscalationCheckbox').checked = !!data.ignoreEscalation;

    document.getElementById('batchNotificationsCheckbox').checked = !!data.batchNotificationsEnabled;
    document.getElementById('batchIntervalSelect').value = String(data.batchIntervalMinutes || 10);

    document.getElementById('checkIntervalSelect').value = String(data.checkIntervalMinutes || 1);
    document.getElementById('quietHoursEnabled').checked = !!data.quietHoursEnabled;
    document.getElementById('quietHoursStart').value = data.quietHoursStart;
    document.getElementById('quietHoursEnd').value = data.quietHoursEnd;

    applyAutoCheckState(data.autoCheckEnabled !== false);
    applyFeatureFlagsToPopupUI(data.featureFlags);
    const volPct = Math.round(Math.max(0.05, Math.min(1, typeof data.soundVolume === 'number' ? data.soundVolume : 0.3)) * 100);
    const volRange = document.getElementById('soundVolumeRange');
    const volLabel = document.getElementById('soundVolumeLabel');
    if (volRange) volRange.value = String(volPct);
    if (volLabel) volLabel.textContent = `${volPct}%`;
    const styleSel = document.getElementById('soundStyleSelect');
    if (styleSel) styleSel.value = data.soundStyle || 'classic';
    const acName = document.getElementById('autoCuratorNameInput');
    const acUnit = document.getElementById('autoCuratorUnitInput');
    if (acName) acName.value = data.autoCuratorName || 'Панченко';
    if (acUnit) acUnit.value = data.autoCuratorUnit || 'НТП КЕУЗК';
    const depPhone = document.getElementById('departurePhoneInput');
    const depExt = document.getElementById('departureExtInput');
    const depCur = document.getElementById('departureCuratorInput');
    if (depPhone) depPhone.value = data.departurePhone || '+7-800-181-18-44';
    if (depExt) depExt.value = typeof data.departureExt === 'string' ? data.departureExt : '0000';
    if (depCur) depCur.value = data.departureCurator || '';
  });
}

function saveSettings() {
  const statusEl = document.getElementById('settingsStatus');

  const hiddenStatuses = currentHiddenStatuses.map(s => s.toLowerCase());
  const ignoreEscalation = document.getElementById('ignoreEscalationCheckbox').checked;
  const batchNotificationsEnabled = document.getElementById('batchNotificationsCheckbox').checked;
  const batchIntervalMinutes = parseInt(document.getElementById('batchIntervalSelect').value, 10) || 10;
  const checkIntervalMinutes = parseInt(document.getElementById('checkIntervalSelect').value, 10) || 1;
  const quietHoursEnabled = document.getElementById('quietHoursEnabled').checked;
  const quietHoursStart = Math.min(23, Math.max(0, parseInt(document.getElementById('quietHoursStart').value, 10) || 0));
  const quietHoursEnd = Math.min(23, Math.max(0, parseInt(document.getElementById('quietHoursEnd').value, 10) || 0));
  const featureFlags = readFeatureFlagsFromPopupUI();
  const soundVolume = Math.max(0.05, Math.min(1, (Number(document.getElementById('soundVolumeRange')?.value) || 30) / 100));
  const soundStyle = document.getElementById('soundStyleSelect')?.value || 'classic';
  const autoCuratorName = (document.getElementById('autoCuratorNameInput')?.value || '').trim() || 'Панченко';
  const autoCuratorUnit = (document.getElementById('autoCuratorUnitInput')?.value || '').trim() || 'НТП КЕУЗК';
  const departurePhone = (document.getElementById('departurePhoneInput')?.value || '').trim() || '+7-800-181-18-44';
  const departureExt = (document.getElementById('departureExtInput')?.value || '').trim();
  const departureCurator = (document.getElementById('departureCuratorInput')?.value || '').trim();

  chrome.storage.local.set({
    curators: currentCurators,
    hiddenStatuses: hiddenStatuses.length ? hiddenStatuses : ['запрос клиента'],
    favoriteTickets: currentFavoriteTickets,
    autoUnfavoriteTypes: currentAutoUnfavoriteTypes,
    ignoreEscalation,
    ignoreTransitionTypes: currentIgnoreTransitionTypes,
    batchNotificationsEnabled,
    batchIntervalMinutes,
    checkIntervalMinutes,
    quietHoursEnabled,
    quietHoursStart,
    quietHoursEnd,
    featureFlags,
    soundVolume,
    soundStyle,
    autoCuratorName,
    autoCuratorUnit,
    departurePhone,
    departureExt,
    departureCurator
  }, () => {
    statusEl.textContent = '✅ Сохранено';
    statusEl.style.color = '#5b8def';
    setTimeout(() => { statusEl.textContent = ''; }, 2000);
  });
}

// ---------- Переключатель автопроверки (сохраняется сразу, без кнопки "Сохранить") ----------

function applyAutoCheckState(enabled) {
  const toggle = document.getElementById('autoCheckToggle');
  const label = document.getElementById('autoCheckLabel');
  const indicator = document.getElementById('statusIndicator');

  if (toggle) toggle.checked = enabled;
  if (label) label.textContent = enabled ? 'Автопроверка включена' : 'Автопроверка выключена';
  if (indicator) indicator.classList.toggle('paused', !enabled);
}

// Поиск пользователей ТТМ по ФИО/логину/почте через фоновый скрипт (API самого ТТМ)
let curatorSearchDebounce = null;

function setupCuratorSearch() {
  const input = document.getElementById('curatorSearchInput');
  const resultsBox = document.getElementById('curatorSearchResults');

  input.addEventListener('input', (e) => {
    const term = e.target.value.trim();
    clearTimeout(curatorSearchDebounce);

    if (term.length < 3) {
      resultsBox.classList.remove('active');
      resultsBox.innerHTML = '';
      return;
    }

    curatorSearchDebounce = setTimeout(() => {
      chrome.runtime.sendMessage({ action: 'searchUsers', query: term }, (response) => {
        resultsBox.innerHTML = '';

        if (!response || response.status !== 'ok') {
          const msg = response ? response.message : 'нет ответа от фонового скрипта';
          resultsBox.innerHTML = `<div class="curator-search-empty">⚠️ ${ttmEsc(msg)}</div>`;
          resultsBox.classList.add('active');
          return;
        }

        if (!response.results.length) {
          resultsBox.innerHTML = '<div class="curator-search-empty">Никого не найдено</div>';
          resultsBox.classList.add('active');
          return;
        }

        response.results.forEach(u => {
          const item = document.createElement('div');
          item.className = 'curator-search-item' + (u.isActive ? '' : ' inactive');
          item.innerHTML = `<div class="csi-name">${ttmEsc(u.name)}${u.isActive ? '' : ' (неактивен)'}</div><div class="csi-login">${ttmEsc(u.login)}</div>`;

          item.addEventListener('click', () => {
            addCurator(u.name, u.id);
            input.value = '';
            resultsBox.classList.remove('active');
            resultsBox.innerHTML = '';
          });

          resultsBox.appendChild(item);
        });

        resultsBox.classList.add('active');
      });
    }, 400);
  });

  // Клик мимо результатов поиска — закрываем выпадающий список
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.curator-search-wrap')) {
      resultsBox.classList.remove('active');
    }
  });
}

// ============ Оптимизатор браузера (секция настроек в попапе) ============
let optimizerWhitelist = [];

function optimizerStatus(text, isErr) {
  const el = document.getElementById('optimizerStatus');
  if (!el) return;
  el.textContent = text || '';
  el.style.color = isErr ? '#d46060' : '#5b8def';
}

function optimizerSaveSettings() {
  chrome.runtime.sendMessage({
    action: 'optimizerSaveSettings',
    idleMinutes: Number(document.getElementById('optimizerIdleSelect').value) || 30,
    whitelist: optimizerWhitelist
  });
}

function optimizerRenderWhitelist() {
  const box = document.getElementById('optimizerWhitelistChips');
  if (!box) return;
  box.innerHTML = '';
  optimizerWhitelist.forEach((domain, i) => {
    const chip = document.createElement('span');
    chip.className = 'curator-chip';
    const name = document.createElement('span');
    name.className = 'chip-name';
    name.textContent = domain;
    const rm = document.createElement('span');
    rm.className = 'remove-chip';
    rm.title = 'Убрать';
    rm.textContent = '✕';
    rm.addEventListener('click', () => {
      optimizerWhitelist.splice(i, 1);
      optimizerRenderWhitelist();
      optimizerSaveSettings();
    });
    chip.appendChild(name);
    chip.appendChild(rm);
    box.appendChild(chip);
  });
}

function optimizerRenderDups(groups) {
  const box = document.getElementById('optimizerDupsList');
  if (!box) return;
  box.innerHTML = '';
  if (!groups.length) {
    optimizerStatus('Дублей вкладок не найдено');
    return;
  }
  optimizerStatus(`Найдено групп дублей: ${groups.length}`);
  groups.forEach(g => {
    const row = document.createElement('div');
    row.className = 'ff-row';
    row.style.cursor = 'default';
    const text = document.createElement('div');
    text.className = 'ff-text';
    const title = document.createElement('div');
    title.className = 'ff-title';
    title.textContent = g.title;
    title.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    const desc = document.createElement('div');
    desc.className = 'ff-desc';
    desc.textContent = `${g.count} вкл. · ${g.url}`;
    desc.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    text.appendChild(title);
    text.appendChild(desc);
    const btn = document.createElement('button');
    btn.className = 'btn-add-manual';
    btn.style.whiteSpace = 'nowrap';
    btn.textContent = `Закрыть ${g.closeIds.length}`;
    btn.title = 'Оставить одну вкладку (активную или последнюю использованную), остальные закрыть';
    btn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'optimizerCloseTabs', tabIds: g.closeIds }, () => {
        chrome.runtime.sendMessage({ action: 'optimizerFindDuplicates' }, (resp) => optimizerRenderDups((resp && resp.groups) || []));
      });
    });
    row.appendChild(text);
    row.appendChild(btn);
    box.appendChild(row);
  });
}

// Для выгрузки и поиска дублей нужны URL всех вкладок — это опциональное разрешение «tabs»,
// запрашиваем только по явному действию пользователя (тумблер / кнопка), не при обновлении
async function optimizerEnsureTabsPermission() {
  const has = await chrome.permissions.contains({ permissions: ['tabs'] });
  if (has) return true;
  try {
    return await chrome.permissions.request({ permissions: ['tabs'] });
  } catch (e) {
    return false;
  }
}

function initOptimizer() {
  const toggle = document.getElementById('optimizerEnabled');
  const idleSel = document.getElementById('optimizerIdleSelect');
  if (!toggle || !idleSel) return;

  chrome.storage.local.get({ optimizerEnabled: false, optimizerIdleMinutes: 30, optimizerWhitelist: [], optimizerStats: null }, (d) => {
    toggle.checked = !!d.optimizerEnabled;
    idleSel.value = String(d.optimizerIdleMinutes || 30);
    optimizerWhitelist = Array.isArray(d.optimizerWhitelist) ? d.optimizerWhitelist.slice() : [];
    optimizerRenderWhitelist();
    if (d.optimizerStats && d.optimizerStats.total) {
      optimizerStatus(`Выгружено вкладок за всё время: ${d.optimizerStats.total}`);
    }
  });

  toggle.addEventListener('change', async () => {
    if (toggle.checked && !(await optimizerEnsureTabsPermission())) {
      toggle.checked = false;
      optimizerStatus('Без разрешения «tabs» оптимизатор не видит URL вкладок и не может выгружать', true);
      return;
    }
    chrome.runtime.sendMessage({ action: 'optimizerSetEnabled', enabled: toggle.checked }, () => {
      optimizerStatus(toggle.checked ? 'Оптимизатор включён — проверка каждые 5 минут' : 'Оптимизатор выключен');
    });
  });

  idleSel.addEventListener('change', optimizerSaveSettings);

  const wlInput = document.getElementById('optimizerWhitelistInput');
  const wlAdd = () => {
    const v = (wlInput.value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!v) return;
    if (!optimizerWhitelist.includes(v)) optimizerWhitelist.push(v);
    wlInput.value = '';
    optimizerRenderWhitelist();
    optimizerSaveSettings();
  };
  document.getElementById('optimizerWhitelistAdd').addEventListener('click', wlAdd);
  wlInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') wlAdd(); });

  document.getElementById('optimizerRunNow').addEventListener('click', () => {
    if (!toggle.checked) {
      optimizerStatus('Сначала включи оптимизатор тумблером выше', true);
      return;
    }
    chrome.runtime.sendMessage({ action: 'optimizerRunNow' }, (resp) => {
      if (resp && typeof resp.discarded === 'number') {
        optimizerStatus(resp.discarded ? `Выгружено вкладок: ${resp.discarded}` : 'Подходящих вкладок нет — все активны, защищены или не достигли порога');
      } else {
        optimizerStatus('Не удалось выполнить выгрузку', true);
      }
    });
  });

  document.getElementById('optimizerFindDups').addEventListener('click', async () => {
    if (!(await optimizerEnsureTabsPermission())) {
      optimizerStatus('Без разрешения «tabs» не видно URL вкладок — дубли не найти', true);
      return;
    }
    chrome.runtime.sendMessage({ action: 'optimizerFindDuplicates' }, (resp) => optimizerRenderDups((resp && resp.groups) || []));
  });
}

// Инициализация
document.addEventListener('DOMContentLoaded', () => {
  console.log("[Popup] Popup загружен");
  chrome.storage.local.get({ favoriteTickets: [], mutedEscalationTickets: [], staleApiTickets: [] }, (data) => {
    favoriteTicketsCache = (data.favoriteTickets || []).map(String);
    mutedEscalationCache = (data.mutedEscalationTickets || []).map(String);
    staleApiTicketsCache = (data.staleApiTickets || []).map(String);
    updateUI();
  });
  // Раньше тут был setInterval(updateUI, 2000) — слепой опрос раз в 2 секунды, даже если
  // ничего не менялось. Убрал: ниже уже есть storage.onChanged, который реагирует именно
  // тогда, когда журнал реально обновился (это и есть теневое/пассивное слежение вместо опроса)
  loadSettingsIntoForm();
  setupCuratorSearch();
  setupStatusPicker();
  initOptimizer();

  // Ручное добавление куратора по ФИО/UUID (когда поиск недоступен)
  document.getElementById('addManualCurator').addEventListener('click', () => {
    const name = document.getElementById('manualNameInput').value.trim();
    const id = document.getElementById('manualUuidInput').value.trim();
    if (!name) return;
    addCurator(name, id);
    document.getElementById('manualNameInput').value = '';
    document.getElementById('manualUuidInput').value = '';
  });

  // Добавление скрываемого статуса вручную (для статуса, которого сейчас не видно в списке)
  document.getElementById('addManualStatus').addEventListener('click', () => {
    const input = document.getElementById('manualStatusInput');
    if (input.value.trim()) {
      addHiddenStatus(input.value);
      input.value = '';
    }
  });

  // Добавление тикета в отслеживаемые вручную
  document.getElementById('addFavoriteTicket').addEventListener('click', () => {
    const input = document.getElementById('favoriteTicketInput');
    const statusEl = document.getElementById('settingsStatus');
    const ok = addFavoriteTicket(input.value);
    if (ok) {
      input.value = '';
    } else if (input.value.trim()) {
      statusEl.textContent = '⚠️ Номер тикета — ровно 8 цифр';
      statusEl.style.color = '#d46060';
      setTimeout(() => { statusEl.textContent = ''; }, 2000);
    }
  });

  // Добавление типа для автоудаления из избранного
  document.getElementById('addAutoUnfavorite').addEventListener('click', () => {
    const input = document.getElementById('autoUnfavoriteInput');
    if (input.value.trim()) {
      addAutoUnfavoriteType(input.value);
      input.value = '';
    }
  });

  // Добавление игнорируемого типа перехода
  document.getElementById('addIgnoreTransition').addEventListener('click', () => {
    const input = document.getElementById('ignoreTransitionInput');
    if (input.value.trim()) {
      addIgnoreTransitionType(input.value);
      input.value = '';
    }
  });

  // Переключатель автопроверки — сохраняется сразу, без кнопки "Сохранить"
  document.getElementById('autoCheckToggle').addEventListener('change', (e) => {
    const enabled = e.target.checked;
    applyAutoCheckState(enabled);
    chrome.storage.local.set({ autoCheckEnabled: enabled });
  });

  // Открыть попап как отдельное плавающее окно (удобно держать постоянно на экране/втором мониторе)
  document.getElementById('openStandaloneWindow').addEventListener('click', () => {
    chrome.windows.create({
      url: chrome.runtime.getURL('popup.html'),
      type: 'popup',
      width: 420,
      height: 640
    });
  });

  document.getElementById('open-calls').addEventListener('click', () => {
    chrome.windows.create({
      url: chrome.runtime.getURL('calls.html'),
      type: 'popup',
      width: 960,
      height: 760
    });
  });

  // Экспорт настроек в JSON-файл
  document.getElementById('exportSettings').addEventListener('click', () => {
    chrome.storage.local.get({
      curators: [],
      hiddenStatuses: ['запрос клиента'],
      checkIntervalMinutes: 1,
      autoCheckEnabled: true,
      quietHoursEnabled: false,
      quietHoursStart: 22,
      quietHoursEnd: 8,
      favoriteTickets: [],
      mutedEscalationTickets: [],
      autoUnfavoriteTypes: ['ожидание оценки lp', 'закрыт'],
      ignoreEscalation: true,
      ignoreTransitionTypes: [],
      batchNotificationsEnabled: false,
      batchIntervalMinutes: 15,
      featureFlags: DEFAULT_FEATURE_FLAGS,
      soundVolume: 0.3,
      soundStyle: 'classic',
      autoCuratorName: 'Панченко',
      autoCuratorUnit: 'НТП КЕУЗК',
      departurePhone: '+7-800-181-18-44',
      departureExt: '0000',
      departureCurator: '',
      customMacroTemplates: [],
      optimizerEnabled: false,
      optimizerIdleMinutes: 30,
      optimizerWhitelist: []
    }, (data) => {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ttm-monitor-settings.json';
      a.click();
      URL.revokeObjectURL(url);
    });
  });

  // Импорт настроек из JSON-файла
  document.getElementById('importSettingsBtn').addEventListener('click', () => {
    document.getElementById('importSettingsFile').click();
  });

  document.getElementById('importSettingsFile').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = JSON.parse(reader.result);
        chrome.storage.local.set(imported, () => {
          loadSettingsIntoForm();
          const statusEl = document.getElementById('settingsStatus');
          statusEl.textContent = '✅ Настройки импортированы';
          statusEl.style.color = '#5b8def';
          setTimeout(() => { statusEl.textContent = ''; }, 2000);
        });
      } catch (err) {
        const statusEl = document.getElementById('settingsStatus');
        statusEl.textContent = '⚠️ Не удалось прочитать файл настроек';
        statusEl.style.color = '#d46060';
      }
    };
    reader.readAsText(file);
    e.target.value = ''; // сбрасываем, чтобы можно было выбрать тот же файл повторно
  });

  // Кнопка очистки журнала
  const clearBtn = document.getElementById('clear-all');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (confirm('Очистить весь журнал изменений?')) {
        chrome.storage.local.set({ changeLog: [], taskStateCache: {}, unreadCount: 0 }, () => {
          updateUI();
          chrome.action.setBadgeText({ text: '' });
        });
      }
    });
  }

  // Кнопка "Отметить всё прочитанным"
  const markAllBtn = document.getElementById('mark-all-read');
  if (markAllBtn) {
    markAllBtn.addEventListener('click', () => {
      markAllRead();
      chrome.action.setBadgeText({ text: '' });
    });
  }

  // Кнопка "Скрыть прочитанное" / "Показать историю"
  const hideReadBtn = document.getElementById('hideread-filter');
  if (hideReadBtn) {
    hideReadBtn.addEventListener('click', (e) => {
      hideReadOnlyPopup = !hideReadOnlyPopup;
      e.currentTarget.classList.toggle('active', hideReadOnlyPopup);
      e.currentTarget.title = hideReadOnlyPopup ? 'Показать историю (включая прочитанное)' : 'Скрыть прочитанное';
      updateUI();
    });
  }

  // Переключение панели настроек
  document.getElementById('toggle-settings').addEventListener('click', () => {
    document.getElementById('settingsPanel').classList.toggle('active');
  });

  document.getElementById('saveSettings').addEventListener('click', saveSettings);
  document.querySelectorAll('.ff-toggle[data-ff-key]').forEach(cb => {
    cb.addEventListener('change', () => {
      chrome.storage.local.set({ featureFlags: readFeatureFlagsFromPopupUI() });
    });
  });
  const volRange = document.getElementById('soundVolumeRange');
  const volLabel = document.getElementById('soundVolumeLabel');
  if (volRange) {
    volRange.addEventListener('input', () => {
      if (volLabel) volLabel.textContent = `${volRange.value}%`;
    });
    volRange.addEventListener('change', () => {
      chrome.storage.local.set({ soundVolume: Number(volRange.value) / 100 });
      playPopupTestSound(false);
    });
  }
  const styleSel = document.getElementById('soundStyleSelect');
  if (styleSel) {
    styleSel.addEventListener('change', () => {
      chrome.storage.local.set({ soundStyle: styleSel.value });
      playPopupTestSound(false);
    });
  }
  document.getElementById('testSoundNormal')?.addEventListener('click', () => playPopupTestSound(false));
  document.getElementById('testSoundVip')?.addEventListener('click', () => playPopupTestSound(true));
  document.getElementById('addTemplateBtn').addEventListener('click', addCustomTemplate);
  loadCustomTemplates();

  // Кнопка принудительной проверки — не ждать таймер, сразу дёрнуть API
  const forceCheckBtn = document.getElementById('forceCheck');
  if (forceCheckBtn) {
    forceCheckBtn.addEventListener('click', () => {
      forceCheckBtn.disabled = true;
      const original = forceCheckBtn.textContent;
      forceCheckBtn.textContent = '⏳ Проверяю...';

      chrome.runtime.sendMessage({ action: 'forceCheck' }, () => {
        forceCheckBtn.textContent = '✅ Проверено';
        setTimeout(() => {
          forceCheckBtn.textContent = original;
          forceCheckBtn.disabled = false;
        }, 1500);
      });
    });
  }

});

window.addEventListener('unload', () => {
  if (updateInterval) clearInterval(updateInterval);
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;

  if (changes.changeLog) {
    console.log("[Popup] Журнал изменился, обновляю UI");
    updateUI();
  }

  if (changes.callLog) {
    renderShiftSummary(); // новый звонок сохранён - обновляем счётчик сразу, без полной перерисовки ленты
  }

  if (changes.favoriteTickets) {
    favoriteTicketsCache = (changes.favoriteTickets.newValue || []).map(String);
    updateUI(); // перерисовываем звёздочки в ленте актуальным состоянием
  }

  if (changes.mutedEscalationTickets) {
    mutedEscalationCache = (changes.mutedEscalationTickets.newValue || []).map(String);
    updateUI();
  }

  if (changes.staleApiTickets) {
    staleApiTicketsCache = (changes.staleApiTickets.newValue || []).map(String);
    updateUI();
  }

  if (changes.featureFlags) {
    applyFeatureFlagsToPopupUI(changes.featureFlags.newValue);
  }
});
// Горячие клавиши: тот же блок, что и в панели ⚙ на странице ТТМ
ttmRenderHotkeySettings(document.getElementById('hotkeysSettings'));

// «Что нового» — список изменений по версиям; значок подсвечен, пока свежие изменения не просмотрены
(() => {
  const btn = document.getElementById('whats-new');
  if (!btn) return;
  btn.title = `Что нового (v${chrome.runtime.getManifest().version})`;
  btn.addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('whatsnew.html') }));
  chrome.storage.local.get({ whatsNew: null }, (d) => {
    if (d.whatsNew && !d.whatsNew.seen) btn.classList.add('active');
  });
})();
