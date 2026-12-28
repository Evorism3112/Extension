// ============ Настройки (переопределяются через попап расширения ⚙) ============

let MY_NAMES = []; // "моё имя" — ФИО, используется ТОЛЬКО чтобы понять, что изменение сделал ты сам
let HIDDEN_STATUSES = ['запрос клиента']; // статусы, которые не показываем и не уведомляем по ним
let FAVORITE_TICKETS = []; // единственный критерий, что отслеживать — номера тикетов из избранного

// Тип, при переходе В который тикет сам убирается из избранного
let AUTO_UNFAVORITE_TYPES = ['ожидание оценки lp'];

function isAutoUnfavoriteType(typeName) {
  if (!typeName) return false;
  return AUTO_UNFAVORITE_TYPES.includes(typeName.trim().toLowerCase());
}

// Тикеты, для которых просрочку игнорируем именно на этом конкретном тикете
let MUTED_ESCALATION_TICKETS = new Set(); // Set - мгновенная проверка вместо перебора

function isMutedEscalation(ticketId) {
  return !!ticketId && MUTED_ESCALATION_TICKETS.has(String(ticketId));
}
let IGNORE_ESCALATION = false;    // не логировать усиление просрочки вообще
let IGNORE_TRANSITION_TYPES = []; // не логировать переход ИМЕННО в эти типы

function isIgnoredTransitionType(typeName) {
  if (!typeName) return false;
  const lower = typeName.trim().toLowerCase();
  return IGNORE_TRANSITION_TYPES.some(t => t.toLowerCase() === lower);
}
let CHECK_INTERVAL_MINUTES = 1; // как часто опрашивать API в фоне
let AUTO_CHECK_ENABLED = true; // общий выключатель автоматической проверки (и API, и DOM-пинг)
let QUIET_HOURS_ENABLED = false;
let QUIET_HOURS_START = 22; // час начала тишины (0-23, локальное время браузера)
let QUIET_HOURS_END = 8;    // час конца тишины
let BATCH_NOTIFICATIONS_ENABLED = false; // пакетный режим: собирать изменения и уведомлять дайджестом
let BATCH_INTERVAL_MINUTES = 10;         // раз в сколько минут отправлять дайджест
let BROWSER_NOTIFICATIONS_ENABLED = true; // системные всплывающие уведомления браузера
let SOUND_ALERTS_ENABLED = true;          // звуковые сигналы оповещений

// Релей CloudPBX между браузерами (cloudpbx-relay.py); объявлен до loadSettings — он его читает
const CLOUDPBX_RELAY_DEFAULT = 'http://127.0.0.1:8767';

const API_BASE = "https://www.ttm.rt.ru/nttm-web-gateway/api/task/page";
const USER_SEARCH_BASE = "https://www.ttm.rt.ru/nttm-web-gateway/api/user/page";
const API_CHECK_ALARM = "ttm-api-check";
const BATCH_FLUSH_ALARM = "ttm-batch-flush";
const TASKS_LIST_URL = "https://www.ttm.rt.ru/#/tasks";
const TTM_TAB_PATTERNS = ["*://www.ttm.rt.ru/*", "*://rt.ru/*", "*://rt.company.ru/*", "*://localhost/*", "*://127.0.0.1/*"];

function matchesMyNames(text) {
  if (!text) return false;
  return MY_NAMES.some(name => name && text.includes(name));
}

const DOM_CHECK_INTERVAL = 30000; // 30 секунд — для старого DOM-триггера открытых вкладок
let isMonitoring = false;
let domMonitorIntervalId = null;
let lastCheckTime = 0;

// JWT-токен авторизации API — сервер ТТМ требует заголовок Authorization: Bearer <токен>,
// который content script находит в localStorage/sessionStorage открытой вкладки и передаёт сюда.
let cachedAuthToken = null;
let cachedTokenExpiresAt = null; // мс с эпохи, из поля exp токена
let tokenWarningSentAt = null;   // чтобы не спамить предупреждением об истечении токена
let tokenIssueNotifiedAt = null; // чтобы не спамить уведомлением о реальном отказе (нет токена / 401)
let favoritesRecheckTimer = null;
let DATAPORT_TOKEN = null; // токен Dataport (dataport.rt.ru) — для поиска организации по ИНН/ЛС

// Соответствие notificationId -> URL для перехода по клику на системное уведомление
// Карта живёт и в памяти, и в chrome.storage.session: после сна воркера память пустая, и клик
// по уведомлению раньше открывал общий список заданий вместо нужного тикета
const notificationTargets = new Map();
const notificationTargetsApi = {
  set(id, url) {
    notificationTargets.set(id, url);
    try { chrome.storage.session.set({ ['nt:' + id]: url }); } catch (e) { /* старый Chrome */ }
  },
  get(id, cb) {
    if (notificationTargets.has(id)) { cb(notificationTargets.get(id)); return; }
    try {
      chrome.storage.session.get('nt:' + id, (d) => cb((d && d['nt:' + id]) || null));
    } catch (e) { cb(null); }
  },
  delete(id) {
    notificationTargets.delete(id);
    try { chrome.storage.session.remove('nt:' + id); } catch (e) { /* ignore */ }
  }
};

function loadSettings(callback) {
  chrome.storage.local.get({
    ttmAuthToken: null,
    ttmAuthTokenExpiresAt: null,
    dataportToken: null,
    curators: null,               // теперь это "моё имя" — только для isSelf, не для отбора тикетов
    curatorNames: null,           // старый формат — для миграции
    hiddenStatuses: null,
    favoriteTickets: [],
    autoUnfavoriteTypes: ['ожидание оценки lp'],
    mutedEscalationTickets: [],
    ignoreEscalation: true,
    ignoreTransitionTypes: [],
    checkIntervalMinutes: 1,
    autoCheckEnabled: true,
    batchNotificationsEnabled: false,
    batchIntervalMinutes: 10,
    quietHoursEnabled: false,
    quietHoursStart: 22,
    quietHoursEnd: 8,
    cloudPbxRelayUrl: CLOUDPBX_RELAY_DEFAULT,
    cloudPbxBrowserTarget: '',
    featureFlags: null
  }, (data) => {
    cachedAuthToken = data.ttmAuthToken;
    DATAPORT_TOKEN = data.dataportToken || null;
    cachedTokenExpiresAt = data.ttmAuthTokenExpiresAt;

    let curators = data.curators;
    if (!curators || !curators.length) {
      curators = (data.curatorNames && data.curatorNames.length)
        ? data.curatorNames.map(name => ({ name }))
        : [];
    }
    MY_NAMES = curators.map(c => c.name).filter(Boolean);

    HIDDEN_STATUSES = (data.hiddenStatuses && data.hiddenStatuses.length)
      ? data.hiddenStatuses
      : ['запрос клиента'];

    FAVORITE_TICKETS = (data.favoriteTickets || []).map(String);
    AUTO_UNFAVORITE_TYPES = (data.autoUnfavoriteTypes && data.autoUnfavoriteTypes.length)
      ? data.autoUnfavoriteTypes.map(t => t.toLowerCase())
      : ['ожидание оценки lp'];
    MUTED_ESCALATION_TICKETS = new Set((data.mutedEscalationTickets || []).map(String));
    IGNORE_ESCALATION = !!data.ignoreEscalation;
    IGNORE_TRANSITION_TYPES = data.ignoreTransitionTypes || [];
    BATCH_NOTIFICATIONS_ENABLED = !!data.batchNotificationsEnabled;
    BATCH_INTERVAL_MINUTES = data.batchIntervalMinutes || 10;

    CHECK_INTERVAL_MINUTES = data.checkIntervalMinutes || 1;
    AUTO_CHECK_ENABLED = data.autoCheckEnabled !== false; // по умолчанию включено
    QUIET_HOURS_ENABLED = !!data.quietHoursEnabled;
    QUIET_HOURS_START = typeof data.quietHoursStart === 'number' ? data.quietHoursStart : 22;
    QUIET_HOURS_END = typeof data.quietHoursEnd === 'number' ? data.quietHoursEnd : 8;
    const ff = data.featureFlags && typeof data.featureFlags === 'object' ? data.featureFlags : {};
    BROWSER_NOTIFICATIONS_ENABLED = ff.browserNotifications !== false;
    SOUND_ALERTS_ENABLED = ff.soundAlerts !== false;
    CLOUDPBX_RELAY_URL = data.cloudPbxRelayUrl || CLOUDPBX_RELAY_DEFAULT;
    CLOUDPBX_RELAY_WORKER = ff.cloudPbxRelayWorker === true;
    CLOUDPBX_KEEP_TAB = ff.cloudPbxKeepTab === true;
    CLOUDPBX_BROWSER_TARGET = data.cloudPbxBrowserTarget || '';

    if (callback) callback();
  });
}

function isHiddenStatus(status, typeName) {
  const normalizedStatus = status ? status.trim().toLowerCase() : '';
  const normalizedType = typeName ? typeName.trim().toLowerCase() : '';
  return (normalizedStatus && HIDDEN_STATUSES.includes(normalizedStatus))
    || (normalizedType && HIDDEN_STATUSES.includes(normalizedType));
}

function isQuietHoursNow() {
  if (!QUIET_HOURS_ENABLED) return false;
  const hour = new Date().getHours();
  if (QUIET_HOURS_START === QUIET_HOURS_END) return false;
  if (QUIET_HOURS_START < QUIET_HOURS_END) {
    return hour >= QUIET_HOURS_START && hour < QUIET_HOURS_END;
  }
  return hour >= QUIET_HOURS_START || hour < QUIET_HOURS_END; // диапазон через полночь
}

// ============ Бейдж на иконке расширения — показывает НЕПРОЧИТАННЫЕ события ============

function updateBadgeFromUnread(count) {
  if (count > 0) {
    chrome.action.setBadgeText({ text: String(count) });
    chrome.action.setBadgeBackgroundColor({ color: '#a04dff' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

// Настройки могли поменять через попап, пока service worker уже был запущен — подхватываем сразу
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;

  if (changes.curators) {
    const curators = changes.curators.newValue || [];
    MY_NAMES = curators.map(c => c.name).filter(Boolean);
    console.log('[TTM Background] ⚙️ "Моё имя" обновлено:', MY_NAMES);
  }

  if (changes.hiddenStatuses) {
    HIDDEN_STATUSES = changes.hiddenStatuses.newValue || ['запрос клиента'];
    console.log('[TTM Background] ⚙️ Скрытые статусы обновлены:', HIDDEN_STATUSES);
  }

  if (changes.favoriteTickets) {
    FAVORITE_TICKETS = (changes.favoriteTickets.newValue || []).map(String);
    // Несколько щелчков звёздочкой подряд — один запрос к API, а не по запросу на каждый
    clearTimeout(favoritesRecheckTimer);
    if (AUTO_CHECK_ENABLED) favoritesRecheckTimer = setTimeout(checkForNewTasksViaApi, 1500);
  }

  if (changes.autoUnfavoriteTypes) {
    AUTO_UNFAVORITE_TYPES = (changes.autoUnfavoriteTypes.newValue || []).map(t => t.toLowerCase());
    console.log('[TTM Background] ⚙️ Типы автоудаления из избранного обновлены:', AUTO_UNFAVORITE_TYPES);
  }

  if (changes.mutedEscalationTickets) {
    MUTED_ESCALATION_TICKETS = new Set((changes.mutedEscalationTickets.newValue || []).map(String));
    console.log('[TTM Background] ⚙️ Тикеты с приглушённой просрочкой обновлены:', MUTED_ESCALATION_TICKETS);
  }

  if (changes.ignoreEscalation) {
    IGNORE_ESCALATION = !!changes.ignoreEscalation.newValue;
    console.log('[TTM Background] ⚙️ Игнорирование эскалации:', IGNORE_ESCALATION ? 'включено' : 'выключено');
  }

  if (changes.ignoreTransitionTypes) {
    IGNORE_TRANSITION_TYPES = changes.ignoreTransitionTypes.newValue || [];
    console.log('[TTM Background] ⚙️ Игнорируемые переходы в тип обновлены:', IGNORE_TRANSITION_TYPES);
  }

  if (changes.checkIntervalMinutes) {
    CHECK_INTERVAL_MINUTES = changes.checkIntervalMinutes.newValue || 1;
    console.log('[TTM Background] ⚙️ Интервал проверки обновлён:', CHECK_INTERVAL_MINUTES, 'мин');
    ensureApiAlarm();
  }

  if (changes.autoCheckEnabled) {
    AUTO_CHECK_ENABLED = changes.autoCheckEnabled.newValue !== false;
    console.log('[TTM Background] ⚙️ Автопроверка:', AUTO_CHECK_ENABLED ? 'включена' : 'выключена');
    if (AUTO_CHECK_ENABLED) {
      startMonitoring();
      ensureApiAlarm();
      checkForNewTasksViaApi();
    } else {
      stopMonitoring();
      chrome.alarms.clear(API_CHECK_ALARM);
    }
  }

  if (changes.quietHoursEnabled) QUIET_HOURS_ENABLED = !!changes.quietHoursEnabled.newValue;
  if (changes.quietHoursStart) QUIET_HOURS_START = changes.quietHoursStart.newValue;
  if (changes.quietHoursEnd) QUIET_HOURS_END = changes.quietHoursEnd.newValue;
  if (changes.featureFlags) {
    const ff = changes.featureFlags.newValue && typeof changes.featureFlags.newValue === 'object' ? changes.featureFlags.newValue : {};
    BROWSER_NOTIFICATIONS_ENABLED = ff.browserNotifications !== false;
    SOUND_ALERTS_ENABLED = ff.soundAlerts !== false;
    CLOUDPBX_RELAY_WORKER = ff.cloudPbxRelayWorker === true;
    CLOUDPBX_KEEP_TAB = ff.cloudPbxKeepTab === true;
  }

  if (changes.cloudPbxRelayUrl) CLOUDPBX_RELAY_URL = changes.cloudPbxRelayUrl.newValue || CLOUDPBX_RELAY_DEFAULT;
  if (changes.cloudPbxBrowserTarget) CLOUDPBX_BROWSER_TARGET = changes.cloudPbxBrowserTarget.newValue || '';

  if (changes.batchNotificationsEnabled) {
    BATCH_NOTIFICATIONS_ENABLED = !!changes.batchNotificationsEnabled.newValue;
    console.log('[TTM Background] ⚙️ Пакетный режим уведомлений:', BATCH_NOTIFICATIONS_ENABLED ? 'включён' : 'выключен');
    applyBatchAlarmState();
  }

  if (changes.batchIntervalMinutes) {
    BATCH_INTERVAL_MINUTES = changes.batchIntervalMinutes.newValue || 10;
    console.log('[TTM Background] ⚙️ Интервал дайджеста обновлён:', BATCH_INTERVAL_MINUTES, 'мин');
    if (BATCH_NOTIFICATIONS_ENABLED) applyBatchAlarmState();
  }

  // Оптимизатор мог включиться не только сообщением из попапа, но и импортом настроек
  if (changes.optimizerEnabled) {
    console.log('[TTM Background] 🧹 Оптимизатор:', changes.optimizerEnabled.newValue ? 'включён' : 'выключен');
    ensureOptimizerAlarm();
  }

  // Журнал изменился (например, из content script) — держим бейдж иконки в актуальном состоянии
  if (changes.unreadCount) {
    updateBadgeFromUnread(changes.unreadCount.newValue || 0);
  }
});

// MV3: service worker засыпает через ~30 сек простоя и просыпается заново на каждый будильник
// или сообщение. loadSettings асинхронный, а слушатели событий срабатывают СРАЗУ после
// выполнения верхнего уровня скрипта — раньше будильник успевал отработать с пустым списком
// избранного и без токена, и фоновая проверка молча падала. Теперь все обработчики ждут этот промис
let settingsReadyResolve;
const settingsReady = new Promise((resolve) => { settingsReadyResolve = resolve; });
loadSettings(() => {
  settingsReadyResolve();
  applyBatchAlarmState();
  ensureApiAlarm();
  ensureOptimizerAlarm();
});

// Будильник проверки создаём ТОЛЬКО если его нет или сменился интервал: chrome.alarms.create
// с тем же именем сбрасывает отсчёт, а service worker просыпается каждую минуту
function ensureAlarm(name, periodInMinutes) {
  chrome.alarms.get(name, (existing) => {
    if (!existing || existing.periodInMinutes !== periodInMinutes) {
      chrome.alarms.create(name, { periodInMinutes });
    }
  });
}

function ensureApiAlarm() {
  if (AUTO_CHECK_ENABLED) ensureAlarm(API_CHECK_ALARM, CHECK_INTERVAL_MINUTES);
  else chrome.alarms.clear(API_CHECK_ALARM);
}

// ============ Общая блокировка записи в хранилище ============
// Журнал (changeLog), кэш состояний и избранное меняют сразу несколько участников: фон, каждая
// вкладка ТТМ и попап, по схеме «прочитал → изменил → записал». Без очереди две одновременные
// записи затирали друг друга (терялись события и отметки «прочитано»). Блокировка живёт здесь,
// остальные берут её сообщением lockAcquire/lockRelease; авто-снятие через 5 сек на случай,
// если вкладку закрыли посреди записи
const storageLockQueue = [];
let storageLockHeld = null;
let storageLockSeq = 0;

function pumpStorageLock() {
  if (storageLockHeld || !storageLockQueue.length) return;
  const next = storageLockQueue.shift();
  const token = ++storageLockSeq;
  storageLockHeld = { token, timer: setTimeout(() => releaseStorageLock(token), 5000) };
  next(token);
}

function acquireStorageLock() {
  return new Promise((resolve) => {
    storageLockQueue.push(resolve);
    pumpStorageLock();
  });
}

function releaseStorageLock(token) {
  if (storageLockHeld && storageLockHeld.token === token) {
    clearTimeout(storageLockHeld.timer);
    storageLockHeld = null;
    pumpStorageLock();
  }
}

// mutator(data) -> { set: {...}, after: () => {} } | null
function lockedUpdate(defaults, mutator) {
  return acquireStorageLock().then((token) => new Promise((resolve) => {
    const finish = (after) => {
      releaseStorageLock(token);
      resolve();
      if (after) { try { after(); } catch (e) { console.error('[TTM Background]', e); } }
    };
    chrome.storage.local.get(defaults, (data) => {
      let res = null;
      try { res = mutator(data); } catch (e) { console.error('[TTM Background] lockedUpdate:', e); }
      if (!res || !res.set) { finish(res && res.after); return; }
      chrome.storage.local.set(res.set, () => finish(res.after));
    });
  }));
}

// shared.js нужен фону ради списка изменений (TTM_CHANGELOG) для уведомления «Что нового»
try { importScripts('shared.js'); } catch (e) { console.warn('[TTM Background] shared.js не загрузился:', e); }

// Подметаем осиротевшие фоновые вкладки терминации (фон мог умереть до закрытия вкладки):
// метка ttmterm=<timestamp>, убираем только те, что висят дольше 90 с
chrome.tabs.query({ url: '*://*/*ttmterm=*' }, (tabs) => {
  (tabs || []).forEach(t => {
    const m = (t.url || '').match(/ttmterm=(\d+)/);
    if (m && Date.now() - Number(m[1]) > 90000) chrome.tabs.remove(t.id).catch(() => {});
  });
});

// ============ Что нового ============
// После установки/обновления: системное уведомление (клик → страница со списком изменений)
// и пометка для окна на странице ТТМ, которое покажется один раз
function announceWhatsNew(details) {
  const current = chrome.runtime.getManifest().version;
  if (details.reason === 'update' && details.previousVersion === current) return; // перезагрузка без смены версии
  if (details.reason !== 'install' && details.reason !== 'update') return;
  const from = details.reason === 'update' ? details.previousVersion : null;
  const changes = typeof ttmChangesSince === 'function' ? ttmChangesSince(from, current) : [];
  chrome.storage.local.set({ whatsNew: { from, to: current, at: Date.now(), seen: false } });

  const firstItems = (changes[0] ? changes[0].items : []).slice(0, 2).map(t => '• ' + t.split(':')[0].slice(0, 90)).join('\n');
  chrome.notifications.create('ttm-whatsnew', {
    type: 'basic',
    iconUrl: 'icon128.png',
    title: details.reason === 'install' ? `Мониторинг ТТМ v${current} установлен` : `Мониторинг ТТМ обновлён до v${current}`,
    message: (firstItems || 'Нажмите, чтобы посмотреть, что нового') + (changes.length > 1 ? `\n…и ещё изменения в ${changes.length - 1} верс.` : ''),
    contextMessage: 'Нажмите — «Что нового»',
    priority: 1
  });
}

chrome.runtime.onInstalled.addListener((details) => {
  console.log("[TTM Background] 📦 Расширение установлено/обновлено");
  announceWhatsNew(details);

  // Одноразовая миграция: включаем "Игнорировать усиление просрочки" сразу при этом обновлении,
  // даже если раньше было явно выключено. Флаг migratedIgnoreEscalation защищает от повторного
  // принудительного включения при каждом будущем обновлении - если человек потом сам выключит,
  // это уже не будет перезаписываться. loadSettings() запускаем ТОЛЬКО после миграции,
  // иначе есть риск прочитать старое значение раньше, чем миграция его перезапишет
  chrome.storage.local.get({ migratedIgnoreEscalation: false, migratedAutoUnfavoriteClosed: false, autoUnfavoriteTypes: ['ожидание оценки lp'] }, (m) => {
    const proceed = () => {
      loadSettings(() => {
        applyBatchAlarmState();
        if (AUTO_CHECK_ENABLED) {
          startMonitoring();
          ensureApiAlarm();
          checkForNewTasksViaApi();
        } else {
          console.log('[TTM Background] ⏸️ Автопроверка выключена в настройках');
        }
      });
    };

    const migrations = {};
    let needsMigration = false;

    if (!m.migratedIgnoreEscalation) {
      migrations.ignoreEscalation = true;
      migrations.migratedIgnoreEscalation = true;
      needsMigration = true;
    }

    // Разовая миграция: добавляем "закрыт" в список автоудаления из избранного, если его там
    // ещё нет - заявки, у которых статус стал "Закрыт", теперь сами будут сниматься с отслеживания
    if (!m.migratedAutoUnfavoriteClosed) {
      const types = m.autoUnfavoriteTypes || [];
      if (!types.map(t => t.toLowerCase()).includes('закрыт')) {
        migrations.autoUnfavoriteTypes = [...types, 'закрыт'];
      }
      migrations.migratedAutoUnfavoriteClosed = true;
      needsMigration = true;
    }

    if (needsMigration) {
      chrome.storage.local.set(migrations, () => {
        console.log('[TTM Background] ⚙️ Разовые миграции применены:', migrations);
        proceed();
      });
    } else {
      proceed();
    }
  });
});

chrome.runtime.onStartup.addListener(() => {
  console.log("[TTM Background] 🚀 Chrome запущен");
  loadSettings(() => {
    applyBatchAlarmState();
    if (AUTO_CHECK_ENABLED) {
      startMonitoring();
      ensureApiAlarm();
      checkForNewTasksViaApi();
    } else {
      console.log('[TTM Background] ⏸️ Автопроверка выключена в настройках');
    }
  });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  settingsReady.then(() => {
    if (alarm.name === API_CHECK_ALARM && AUTO_CHECK_ENABLED) {
      checkForNewTasksViaApi();
      // setInterval DOM-пинга умирает вместе с усыплённым воркером — пингуем вкладку и отсюда
      triggerPageRefresh();
    }
    if (alarm.name === BATCH_FLUSH_ALARM && BATCH_NOTIFICATIONS_ENABLED) {
      flushBatchNotifications();
    }
    if (alarm.name === OPTIMIZER_ALARM) {
      runOptimizerSweep();
    }
  });
});

// ============ Клик по системному уведомлению — открывает соответствующий тикет ============

function openOrFocusTicketTab(targetUrl, preferPattern) {
  const match = (targetUrl || '').match(/;id=(\d+)/);
  const ticketId = match ? match[1] : null;

  chrome.tabs.query({ url: TTM_TAB_PATTERNS }, (tabs) => {
    // prefer — переиспользовать открытую вкладку с этим фрагментом URL (например создание ТТ),
    // а не плодить новые: поиск по ИНН из звонка должен подхватиться уже открытой формой
    const existing = ticketId
      ? tabs.find(t => t.url && t.url.includes(`;id=${ticketId}`))
      : (preferPattern ? tabs.find(t => t.url && t.url.includes(preferPattern)) : null);

    if (existing) {
      chrome.tabs.update(existing.id, { active: true });
      chrome.windows.update(existing.windowId, { focused: true });
    } else {
      chrome.tabs.create({ url: targetUrl });
    }
  });
}

// ============ CloudPBX: «ВАТС или нет» по проблемному номеру ============
// Поиск сразу на обоих менеджерах параллельно, фоновым запросом под cookies оператора.
// Не вышло (логин/форма/выдача не распознаны) — релей: второй браузер (расширение в режиме
// «исполнитель») выполняет проверку под своим логином. Нет релея/исполнителя — скрытые
// вкладки менеджеров с автопоиском (cloudpbx.js): неактивные, созданные нами закрываются
// после чтения выдачи. Вердикт — в cloudPbxLast, кэш на 7 дней.
const CLOUDPBX_PENDING = 'pendingCloudPbxSearch';
let CLOUDPBX_RELAY_URL = CLOUDPBX_RELAY_DEFAULT;
let CLOUDPBX_RELAY_WORKER = false; // этот браузер — исполнитель релея (второй браузер)
let CLOUDPBX_KEEP_TAB = false;     // не закрывать созданные вкладки после чтения
let CLOUDPBX_BROWSER_TARGET = '';  // через какой браузер проверять ('' = любой подключённый)
const cloudPbxWorkerBusy = new Set(); // номера, взятые с релея этим браузером
const cloudPbxDelegated = new Set();  // номера, отданные этим браузером в релей

function cloudPbxPublish(r) {
  chrome.storage.local.set({ cloudPbxLast: { ...r, at: Date.now() } });
}

function cloudPbxRelayGet(path) {
  return fetchPhoneTimeout(CLOUDPBX_RELAY_URL + path, {}, 2500)
    .then(r => r.ok ? r.json() : null).catch(() => null);
}

function cloudPbxRelayPost(path, body) {
  return fetchPhoneTimeout(CLOUDPBX_RELAY_URL + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  }, 2500).then(r => r.ok ? r.json() : null).catch(() => null);
}

// ---- Релей без скрипта: общий файл на диске (File System Access API) ----
// Оба браузера выбирают один и тот же файл в настройках — проверки и результаты ходят
// через него, Python не нужен. Handle хранится в IndexedDB фона; разрешение на запись
// спрашивается в настройках (нужен жест пользователя). Нет файла — релей-скрипт по HTTP.
function cpxOpenDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('ttm-cloudpbx-relay', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function cpxGetHandle() {
  try {
    const db = await cpxOpenDb();
    return await new Promise((res, rej) => {
      const t = db.transaction('kv').objectStore('kv').get('relayFile');
      t.onsuccess = () => res(t.result || null);
      t.onerror = () => rej(t.error);
    });
  } catch (e) { return null; }
}

async function cpxSetHandle(h) {
  const db = await cpxOpenDb();
  return new Promise((res, rej) => {
    const t = db.transaction('kv', 'readwrite').objectStore('kv').put(h, 'relayFile');
    t.onsuccess = () => res(true);
    t.onerror = () => rej(t.error);
  });
}

async function cpxFileRead() {
  const h = await cpxGetHandle();
  if (!h) return null;
  const perm = h.queryPermission ? await h.queryPermission({ mode: 'readwrite' }) : 'granted';
  if (perm !== 'granted') return { noperm: true };
  let text;
  try { text = await (await h.getFile()).text(); } catch (e) { return null; }
  if (!text.trim()) return { checks: {}, workers: {} }; // новый пустой файл — фон создаст структуру сам
  try {
    const j = JSON.parse(text);
    return j && typeof j === 'object' ? j : null;
  } catch (e) { return null; } // файл в момент записи другим браузером — пропускаем такт, не затираем
}

async function cpxFileWrite(s) {
  const h = await cpxGetHandle();
  if (!h) return false;
  try { const w = await h.createWritable(); await w.write(JSON.stringify(s)); await w.close(); return true; }
  catch (e) { return false; }
}

// Единый API релея: файловый режим (если выбран файл) или HTTP-скрипт
async function cpxRelayOp(op, arg) {
  const h = await cpxGetHandle();
  if (h) {
    const s = await cpxFileRead();
    if (s === null) return null; // файл занят записью другого браузера — следующий такт
    if (s.noperm) return { noperm: true };
    let r = cloudPbxRelayStateOp(s, op, arg || {}, Date.now());
    if (r.dirty) {
      // оба браузера пишут один файл: перечитываем свежее состояние и применяем операцию
      // к нему прямо перед записью — иначе такт другого браузера потерялся бы
      const fresh = await cpxFileRead();
      if (fresh && !fresh.noperm) {
        r = cloudPbxRelayStateOp(fresh, op, arg || {}, Date.now());
        await cpxFileWrite(fresh);
      } else {
        await cpxFileWrite(s);
      }
    }
    return r.out;
  }
  if (op === 'pending') return cloudPbxRelayGet('/pending?worker=' + encodeURIComponent(arg.worker));
  if (op === 'check') return cloudPbxRelayPost('/check', arg);
  if (op === 'result-get') return cloudPbxRelayGet('/result?number=' + encodeURIComponent(arg.number));
  if (op === 'result-post') return cloudPbxRelayPost('/result', arg);
  if (op === 'workers') return cloudPbxRelayGet('/workers');
  return null;
}

function cloudPbxFinish(number, res, relay) {
  if (res.error) {
    cloudPbxPublish({ number, error: res.error });
  } else {
    const entry = { number, found: !!res.found, domain: res.domain || '', manager: res.manager || '', source: res.source || 'bg', at: Date.now() };
    cloudPbxPublish(entry);
    chrome.storage.local.get({ cloudPbxCache: {} }, d => {
      const c = d.cloudPbxCache || {};
      c[number] = { found: entry.found, domain: entry.domain, manager: entry.manager, at: entry.at };
      const keys = Object.keys(c);
      if (keys.length > 300) keys.sort((a, b) => c[a].at - c[b].at).slice(0, keys.length - 300).forEach(k => delete c[k]);
      chrome.storage.local.set({ cloudPbxCache: c });
    });
  }
  chrome.storage.local.remove(CLOUDPBX_PENDING);
  if (relay) cpxRelayOp('result-post', { number, found: !!res.found, domain: res.domain || '', manager: res.manager || '', error: res.error || '', worker: cloudPbxBrowserName() });
}

async function cloudPbxFetchSearch(origin, number) {
  try {
    const resp = await fetch(origin + '/admin/', { credentials: 'include' });
    if (!resp.ok) return { ok: false, err: 'HTTP ' + resp.status };
    if (new URL(resp.url).origin !== origin) return { ok: false, err: 'редирект на логин' };
    let baseUrl = resp.url;
    let doc = new DOMParser().parseFromString(await resp.text(), 'text/html');
    let f = cloudPbxFindFilterForm(doc);
    if (!f) {
      // промежуточная страница «Вход»: жмём кнопку (отправляем её форму) и читаем следующую
      const entry = cloudPbxEntryButton(doc);
      const entryForm = entry && entry.closest('form');
      if (entryForm) {
        const ed = new URLSearchParams();
        entryForm.querySelectorAll('input[type="hidden"]').forEach(i => { if (i.name) ed.append(i.name, i.value || ''); });
        if (entry.name) ed.append(entry.name, entry.value || 'Вход');
        const em = (entryForm.getAttribute('method') || 'get').toLowerCase();
        const et = new URL(entryForm.getAttribute('action') || baseUrl, baseUrl);
        let er;
        if (em === 'post') {
          er = await fetch(et, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: ed.toString() });
        } else {
          et.search = ed.toString();
          er = await fetch(et, { credentials: 'include' });
        }
        if (er.ok && new URL(er.url).origin === origin) {
          baseUrl = er.url;
          doc = new DOMParser().parseFromString(await er.text(), 'text/html');
          f = cloudPbxFindFilterForm(doc);
        }
      }
    }
    if (!f) return { ok: false, err: 'форма фильтра не найдена' };
    const data = new URLSearchParams();
    f.form.querySelectorAll('input[type="hidden"]').forEach(i => { if (i.name) data.append(i.name, i.value || ''); });
    if (f.input.name) data.append(f.input.name, number);
    if (f.submit && f.submit.name) data.append(f.submit.name, f.submit.value || 'Найти');
    const method = (f.form.getAttribute('method') || 'get').toLowerCase();
    const target = new URL(f.form.getAttribute('action') || baseUrl, baseUrl);
    let r2;
    if (method === 'post') {
      r2 = await fetch(target, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: data.toString() });
    } else {
      target.search = data.toString();
      r2 = await fetch(target, { credentials: 'include' });
    }
    if (!r2.ok) return { ok: false, err: 'HTTP ' + r2.status };
    if (new URL(r2.url).origin !== origin) return { ok: false, err: 'редирект на логин' };
    const doc2 = new DOMParser().parseFromString(await r2.text(), 'text/html');
    const res = cloudPbxReadResults(doc2);
    if (res.tableFound) return { ok: true, found: res.found, domain: res.domain };
    if (/не\s+найдено|нет\s+данных|ничего\s+не\s+найдено/i.test((doc2.body && doc2.body.textContent) || '')) return { ok: true, found: false, domain: '' };
    return { ok: false, err: 'выдача не распознана' };
  } catch (e) {
    return { ok: false, err: (e && e.message) || String(e) };
  }
}

async function cloudPbxCheck(number) {
  number = cloudPbxNormalizeNumber(number);
  if (!number) return;
  const d = await chrome.storage.local.get({ cloudPbxCache: {} });
  const hit = (d.cloudPbxCache || {})[number];
  if (cloudPbxCacheFresh(hit, Date.now())) { cloudPbxPublish({ ...hit, number, source: 'cache' }); return; }
  cloudPbxPublish({ number, pending: true });
  // ищем сразу на обоих менеджерах параллельно
  const results = await Promise.all(CLOUDPBX_MANAGERS.map(o => cloudPbxFetchSearch(o, number)));
  const foundIdx = results.findIndex(r => r.ok && r.found);
  if (foundIdx >= 0) {
    cloudPbxFinish(number, { found: true, domain: results[foundIdx].domain, manager: new URL(CLOUDPBX_MANAGERS[foundIdx]).hostname, source: 'bg' });
    return;
  }
  const failedOrigins = CLOUDPBX_MANAGERS.filter((o, i) => !results[i].ok);
  if (!failedOrigins.length) { cloudPbxFinish(number, { found: false, manager: 'p1+p2', source: 'bg' }); return; }
  // релей: отдаём проверку второму браузеру, где оператор залогинен в менеджере
  // (target — выбранный в настройках браузер; пусто — любой подключённый)
  const posted = await cpxRelayOp('check', { number, target: CLOUDPBX_BROWSER_TARGET });
  if (posted && posted.ok) {
    cloudPbxDelegated.add(number);
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 2000));
      const st = await cpxRelayOp('result-get', { number });
      if (st && st.status === 'done' && st.result) {
        cloudPbxDelegated.delete(number);
        cloudPbxFinish(number, { ...st.result, source: 'relay' });
        return;
      }
    }
    cloudPbxDelegated.delete(number);
    console.log('[TTM Background] ☁️ релей не вернул результат за 20 с — открываю скрытые вкладки');
  }
  failedOrigins.forEach(o => console.log('[TTM Background] ☁️ фоновый запрос не вышел (' + results[CLOUDPBX_MANAGERS.indexOf(o)].err + ') — открываю вкладку', o));
  cloudPbxOpenTabs(number, failedOrigins, false);
}

// Вкладки менеджеров с автопоиском — сразу на всех сайтах, где фоновый запрос не вышел.
// Открываются НЕактивными (фокус не уходит); созданные нами вкладки закрываются после
// чтения выдачи, свою открытую вкладку оператора не трогаем.
// pendingCloudPbxSearch — карта origin → {number, stage, at}: каждая вкладка ведёт свою запись
async function cloudPbxOpenTabs(number, origins, relay) {
  const entries = {};
  origins.forEach(o => { entries[o] = { number, stage: 'fill', at: Date.now() }; });
  await chrome.storage.local.set({
    [CLOUDPBX_PENDING]: entries,
    cloudPbxTabState: { number, expected: origins.map(o => new URL(o).hostname), results: {}, openedTabs: {}, relay: !!relay, at: Date.now() }
  });
  for (const origin of origins) {
    const tabs = await chrome.tabs.query({ url: origin + '/*' });
    let createdId = null;
    if (tabs && tabs[0]) await chrome.tabs.update(tabs[0].id, { url: origin + '/admin/', active: false });
    else { const t = await chrome.tabs.create({ url: origin + '/admin/', active: false }); createdId = t && t.id; }
    if (createdId != null) {
      const d = await chrome.storage.local.get({ cloudPbxTabState: null });
      const st = d.cloudPbxTabState;
      if (st && st.number === number) {
        st.openedTabs[new URL(origin).hostname] = createdId;
        await chrome.storage.local.set({ cloudPbxTabState: st });
      }
    }
  }
}

// Ответ вкладки менеджера. Домен найден на любом — сразу вердикт ВАТС. Пусто/ошибка —
// копим в cloudPbxTabState; когда ответили все ожидаемые сайты: ошибка где-то — вердикт
// «не удалось проверить», иначе «не найден». Стенд (localhost) — один сайт, без ожидания p2.
// Созданную нами вкладку закрываем сразу после её ответа (выдача прочитана)
function cloudPbxOnTabResult(req, tabId) {
  const number = cloudPbxNormalizeNumber(req.number);
  if (!number) return;
  const manager = String(req.manager || '');
  chrome.storage.local.get({ cloudPbxTabState: null }, d => {
    let st = d.cloudPbxTabState;
    if (!st || st.number !== number) st = { number, expected: [manager], results: {}, openedTabs: {}, relay: false, at: Date.now() };
    if (tabId != null && Object.values(st.openedTabs || {}).includes(tabId) && !CLOUDPBX_KEEP_TAB) {
      chrome.tabs.remove(tabId).catch(() => {});
    }
    if (req.found) {
      chrome.storage.local.remove('cloudPbxTabState');
      cloudPbxFinish(number, { found: true, domain: req.domain, manager, source: 'tab' }, st.relay);
      return;
    }
    st.results[manager] = { found: false, domain: '', error: req.error || '' };
    if (!st.expected.every(m => st.results[m])) { chrome.storage.local.set({ cloudPbxTabState: st }); return; }
    chrome.storage.local.remove('cloudPbxTabState');
    const errs = st.expected.filter(m => st.results[m].error);
    if (errs.length) cloudPbxFinish(number, { error: 'не удалось проверить: ' + errs.join(', ') }, st.relay);
    else cloudPbxFinish(number, { found: false, manager: st.expected.join('+'), source: 'tab' }, st.relay);
  });
}

// Исполнитель релея (второй браузер): забирает проверки из релея и выполняет под своим
// логином — сначала фоновым запросом, при неудаче скрытыми вкладками; результат — в релей
async function cloudPbxWorkerTick() {
  if (!CLOUDPBX_RELAY_WORKER) return;
  // опрос = heartbeat: релей видит, какие браузеры подключены, и отдаёт только их проверки
  const d = await cpxRelayOp('pending', { worker: cloudPbxBrowserName() });
  if (!d || !Array.isArray(d.checks)) return;
  for (const c of d.checks) {
    const number = cloudPbxNormalizeNumber(c.number);
    if (!number || cloudPbxWorkerBusy.has(number) || cloudPbxDelegated.has(number)) continue;
    const st = await chrome.storage.local.get({ cloudPbxTabState: null });
    if (st.cloudPbxTabState && st.cloudPbxTabState.number === number) continue;
    cloudPbxWorkerBusy.add(number);
    cloudPbxWorkerRun(number).finally(() => cloudPbxWorkerBusy.delete(number));
  }
}

async function cloudPbxWorkerRun(number) {
  const results = await Promise.all(CLOUDPBX_MANAGERS.map(o => cloudPbxFetchSearch(o, number)));
  const foundIdx = results.findIndex(r => r.ok && r.found);
  if (foundIdx >= 0) {
    cloudPbxFinish(number, { found: true, domain: results[foundIdx].domain, manager: new URL(CLOUDPBX_MANAGERS[foundIdx]).hostname, source: 'relay' }, true);
    return;
  }
  const failedOrigins = CLOUDPBX_MANAGERS.filter((o, i) => !results[i].ok);
  if (!failedOrigins.length) { cloudPbxFinish(number, { found: false, manager: 'p1+p2', source: 'relay' }, true); return; }
  cloudPbxOpenTabs(number, failedOrigins, true);
}

setInterval(cloudPbxWorkerTick, 5000);

chrome.notifications.onClicked.addListener((notificationId) => {
  if (notificationId === 'ttm-whatsnew') {
    chrome.tabs.create({ url: chrome.runtime.getURL('whatsnew.html') });
    chrome.notifications.clear(notificationId);
    return;
  }
  notificationTargetsApi.get(notificationId, (url) => {
    openOrFocusTicketTab(url || TASKS_LIST_URL);
    chrome.notifications.clear(notificationId);
    notificationTargetsApi.delete(notificationId);
  });
});

function createTaskNotification(title, message, targetUrl) {
  if (!BROWSER_NOTIFICATIONS_ENABLED) return;
  const id = `ttm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  notificationTargetsApi.set(id, targetUrl || TASKS_LIST_URL);
  chrome.notifications.create(id, {
    type: 'basic',
    iconUrl: 'icon128.png',
    title,
    message,
    priority: 2
  });
  setTimeout(() => notificationTargetsApi.delete(id), 60 * 60 * 1000); // не даём карте расти бесконечно
}

// ============ Уведомление об изменениях (журнал, не "снимок текущего состояния") ============
// Один или несколько тикетов сменили статус/появились/эскалировались — показываем конкретику:
// "21953317: ГП → Решение". Больше 4 штук в теле уведомления не показываем, сворачиваем в "и ещё N"

const MAX_NOTIFICATION_ITEMS = 4;

function formatChangeItem(ev) {
  const badge = ev.vip ? '👑 ' : (ev.isCritical ? '⚠️ ' : '');
  const title = `${badge}${ev.ticketId || ''}${ev.taskSuffix || ''}`.slice(0, 40);

  let message;
  if (ev.changeType === 'new') {
    message = `Новая — ${ev.toStatus}`;
  } else if (ev.changeType === 'escalation') {
    message = `Просрочка усиливается — ${ev.toStatus}`;
  } else {
    message = `${ev.fromStatus || '—'} → ${ev.toStatus}`;
  }
  if (ev.client) message += ` · ${ev.client}`;

  return { title, message: message.slice(0, 90) };
}

// ============ Пакетный режим: копим события и уведомляем одним дайджестом раз в N минут ============

function queueBatchEvents(events) {
  lockedUpdate({ pendingBatchEvents: [] }, (data) => {
    // ограничиваем очередь — дайджест на тысячу строк всё равно никто не прочитает
    const updated = (data.pendingBatchEvents || []).concat(events).slice(-200);
    return { set: { pendingBatchEvents: updated } };
  });
}

// ============ Единый диспетчер уведомлений и звука (антидубль между вкладками и API) ============
// Главная причина повторного звука при переключении вкладок: раньше background слал playSound
// ВО ВСЕ открытые вкладки и во все фреймы разом, а content.js дополнительно играл звук и слал
// своё уведомление. Теперь ВСЕ оповещения и звук идут через одну точку с дедупликацией по ключу
// события и проигрываются ровно ОДИН раз в ОДНОЙ (предпочтительно активной) вкладке (frameId: 0).

const NOTIFY_DEDUPE_TTL_MS = 15 * 60 * 1000; // 15 минут не повторяем уведомление/звук по тому же переходу
const SOUND_COOLDOWN_MS = 2500;              // защита от двойного бипа при одновременных событиях
let lastSoundPlayedAt = 0;

function eventAlertKey(ev) {
  return `${String(ev.ticketId || '')}|${ev.changeType || ''}|${String(ev.toStatus || '').trim().toLowerCase()}`;
}

function dedupeAlertEvents(events, callback) {
  if (!events || !events.length) {
    callback([]);
    return;
  }
  const now = Date.now();
  let fresh = [];
  lockedUpdate({ recentNotifiedAlerts: {} }, (data) => {
    const map = { ...(data.recentNotifiedAlerts || {}) };
    // Чистим протухшие записи
    Object.keys(map).forEach(k => {
      if (!map[k] || now - map[k] > NOTIFY_DEDUPE_TTL_MS) delete map[k];
    });

    const seenInBatch = new Set();
    events.forEach(ev => {
      const key = eventAlertKey(ev);
      if (seenInBatch.has(key)) return;
      seenInBatch.add(key);
      if (map[key] && (now - map[key] < NOTIFY_DEDUPE_TTL_MS)) {
        console.log(`[TTM Background] 🔇 Дубль оповещения пропущен: ${key}`);
        return;
      }
      map[key] = now;
      fresh.push(ev);
    });

    return { set: { recentNotifiedAlerts: map }, after: () => callback(fresh) };
  });
}

function playSoundOnceOnBestTab(urgent) {
  if (!SOUND_ALERTS_ENABLED) return;
  if (isQuietHoursNow()) {
    console.log('[TTM Background] 🌙 Тихие часы — звук пропущен');
    return;
  }
  const now = Date.now();
  if (now - lastSoundPlayedAt < SOUND_COOLDOWN_MS) {
    console.log('[TTM Background] 🔇 Кулдаун звука — повтор пропущен');
    return;
  }
  lastSoundPlayedAt = now;

  chrome.tabs.query({
    url: TTM_TAB_PATTERNS
  }, async (tabs) => {
    if (!tabs || !tabs.length) return;
    // Приоритет: активная вкладка в фокусированном окне -> любая активная -> любая загруженная
    const sorted = [...tabs].sort((a, b) => {
      const score = (t) => (t.active ? 4 : 0) + (t.status === 'complete' ? 2 : 0) + (!t.discarded ? 1 : 0);
      return score(b) - score(a);
    });

    for (const tab of sorted) {
      if (tab.discarded) continue;
      try {
        const resp = await chrome.tabs.sendMessage(tab.id, { action: 'playSound', urgent: !!urgent }, { frameId: 0 });
        if (resp && resp.played) {
          console.log(`[TTM Background] 🔔 Звук воспроизведён ровно на одной вкладке #${tab.id}`);
          return;
        }
      } catch (e) {
        // вкладка могла быть не готова — пробуем следующую
      }
    }
  });
}

function dispatchAlerts(events, { bypassDedupe = false } = {}) {
  const sendNow = (list) => {
    if (!list.length) return;
    createChangeNotification(list);
    const urgent = list.some(e => e.vip || e.isCritical);
    playSoundOnceOnBestTab(urgent);
  };
  if (bypassDedupe) {
    sendNow(events || []);
  } else {
    dedupeAlertEvents(events, sendNow);
  }
}

function flushBatchNotifications() {
  lockedUpdate({ pendingBatchEvents: [] }, (data) => {
    const pending = data.pendingBatchEvents || [];
    if (!pending.length) return null;
    return {
      set: { pendingBatchEvents: [] },
      after: () => dispatchAlerts(pending, { bypassDedupe: true })
    };
  });
}

function applyBatchAlarmState() {
  if (BATCH_NOTIFICATIONS_ENABLED) {
    ensureAlarm(BATCH_FLUSH_ALARM, BATCH_INTERVAL_MINUTES);
  } else {
    chrome.alarms.clear(BATCH_FLUSH_ALARM);
    // Выключили пакетный режим — то, что уже накопилось, отправляем сразу одним разом,
    // а не молча теряем
    flushBatchNotifications();
  }
}

function createChangeNotification(events) {
  if (!BROWSER_NOTIFICATIONS_ENABLED) return;
  if (!events || !events.length) return;

  const shown = events.slice(0, MAX_NOTIFICATION_ITEMS);
  const overflow = events.length - shown.length;

  let summaryWord = 'изменений';
  if (events.length === 1) summaryWord = 'изменение';
  else if (events.length >= 2 && events.length <= 4) summaryWord = 'изменения';
  let summary = `${events.length} ${summaryWord}`;
  if (overflow > 0) summary += ` · и ещё ${overflow}`;

  const id = `ttm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const targetUrl = events.length === 1 ? events[0].url : TASKS_LIST_URL;
  notificationTargetsApi.set(id, targetUrl);

  const options = {
    type: 'basic',
    iconUrl: 'icon128.png',
    title: 'Уведомления ТТМ',
    message: summary,
    priority: 2
  };

  if (shown.length === 1) {
    // Одно изменение — сразу показываем суть в теле, без списка
    const item = formatChangeItem(shown[0]);
    options.message = `${item.title} — ${item.message}`;
  } else if (shown.length > 1) {
    // Несколько изменений — тип "список", Chrome сам красиво отрисует пункты
    options.type = 'list';
    options.items = shown.map(formatChangeItem);
  }

  chrome.notifications.create(id, options, () => {
    if (chrome.runtime.lastError) {
      // На некоторых платформах тип 'list' не поддерживается — подстрахуемся обычным уведомлением
      chrome.notifications.create(id, {
        type: 'basic',
        iconUrl: 'icon128.png',
        title: 'Уведомления ТТМ',
        message: summary,
        priority: 2
      });
    }
  });

  setTimeout(() => notificationTargetsApi.delete(id), 60 * 60 * 1000);
}

// ============ Старый механизм: пинок открытых вкладок ТТМ для DOM-сканирования ============
// Оставлен как резервный канал. Тоже подчиняется общему выключателю автопроверки.

function startMonitoring() {
  if (isMonitoring) return;
  isMonitoring = true;
  console.log("[TTM Background] ✅ DOM-мониторинг активирован");

  setTimeout(triggerPageRefresh, 5000);
  domMonitorIntervalId = setInterval(triggerPageRefresh, DOM_CHECK_INTERVAL);
}

function stopMonitoring() {
  isMonitoring = false;
  if (domMonitorIntervalId) {
    clearInterval(domMonitorIntervalId);
    domMonitorIntervalId = null;
  }
  console.log("[TTM Background] ⏸️ DOM-мониторинг остановлен");
}

function triggerPageRefresh() {
  const now = Date.now();
  if (now - lastCheckTime < 10000) return;
  lastCheckTime = now;

  chrome.tabs.query({
    active: true,
    url: TTM_TAB_PATTERNS
  }, (tabs) => {
    tabs.forEach(tab => {
      if (!tab.discarded) {
        chrome.tabs.sendMessage(tab.id, { action: "refreshData" }, { frameId: 0 }).catch(() => {});
      }
    });
  });
}

// ============ Поиск пользователей ТТМ по ФИО/логину/почте (для настроек кураторов) ============

function buildFiqlNamePart(field, term) {
  const safe = term.replace(/'/g, "\\'"); // на случай апострофов в имени
  return `${field}=='*${safe}*'`;
}

async function searchTtmUsers(term) {
  if (!cachedAuthToken) {
    throw new Error('нет токена авторизации — откройте вкладку ТТМ хотя бы раз');
  }

  const trimmed = (term || '').trim();
  if (!trimmed) return [];

  const query = [
    buildFiqlNamePart('login', trimmed),
    buildFiqlNamePart('name', trimmed),
    buildFiqlNamePart('email', trimmed)
  ].join(',');

  const url = `${USER_SEARCH_BASE}?filterFiqlQuery=${encodeURIComponent(query)}&paged=true&size=20`;

  const response = await fetch(url, {
    method: 'GET',
    credentials: 'include',
    headers: {
      'Accept': 'application/json',
      'Authorization': `Bearer ${cachedAuthToken}`
    }
  });

  if (response.status === 401) {
    cachedAuthToken = null;
    cachedTokenExpiresAt = null;
    chrome.storage.local.remove(['ttmAuthToken', 'ttmAuthTokenExpiresAt']);
    throw new Error('токен истёк — откройте вкладку ТТМ заново');
  }

  if (!response.ok) {
    throw new Error(`API вернул статус ${response.status}`);
  }

  const data = await response.json();
  return (data.content || []).map(u => ({
    id: u.id,
    name: u.name || [u.lastName, u.firstName, u.middleName].filter(Boolean).join(' '),
    login: u.login || u.personalEmail || '',
    isActive: !!u.isActive
  }));
}

// ============ Прямой запрос к API ТТМ, без открытой вкладки ============

function decodeJwtExpiry(token) {
  try {
    const payloadPart = token.split('.')[1];
    const json = JSON.parse(atob(payloadPart.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof json.exp === 'number' ? json.exp * 1000 : null;
  } catch (e) {
    return null;
  }
}

async function fetchTasksPage(page, size, payload) {
  if (!cachedAuthToken) {
    throw new Error('нет токена авторизации — откройте вкладку ТТМ хотя бы раз, чтобы расширение его подхватило');
  }

  const url = `${API_BASE}?page=${page}&size=${size}&sort=id,desc&ticketTypeId=1`;

  const response = await fetch(url, {
    method: "POST",
    credentials: "include", // используем куки текущей сессии в браузере
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json",
      "Authorization": `Bearer ${cachedAuthToken}`
    },
    body: JSON.stringify(payload)
  });

  if (response.status === 401) {
    // Токен протух — сбрасываем кэш, чтобы не долбить API бесполезными запросами
    // до следующего визита на страницу ТТМ (там content script найдёт свежий токен)
    cachedAuthToken = null;
    cachedTokenExpiresAt = null;
    chrome.storage.local.remove(['ttmAuthToken', 'ttmAuthTokenExpiresAt']);
    throw new Error('TTM API вернул статус 401 (токен истёк) — откройте вкладку ТТМ заново');
  }

  if (!response.ok) {
    throw new Error(`TTM API вернул статус ${response.status}`);
  }

  return response.json();
}

// ВНИМАНИЕ: имя поля "troubleTicket.id" — предположение по аналогии с полем для куратора,
// которое было подтверждено реальным сетевым запросом раньше (а для фильтра по номеру тикета —
// нет). Если избранные тикеты не подтягиваются через фоновый API — поймай в DevTools реальный
// запрос ТТМ с фильтром "Тикет №" и пришли, поправим имя поля здесь
function buildFavoriteTicketsPayload() {
  return [{
    id: "ticketId",
    field: "troubleTicket.id",
    searchOperation: "IN",
    values: FAVORITE_TICKETS,
    includeNullValues: false,
    filterFieldType: 1,
    addPredicate: null,
    addPredicateType: null,
    addPredicateValue: null
  }];
}

async function fetchAllTasksFromApiWithPayload(payload) {
  const PAGE_SIZE = 200;
  let page = 0;
  let all = [];
  let totalPages = 1;
  const MAX_PAGES = 50; // защита от зацикливания

  do {
    const data = await fetchTasksPage(page, PAGE_SIZE, payload);
    const content = data.content || [];
    all = all.concat(content);

    if (typeof data.totalPages === 'number') {
      totalPages = data.totalPages;
    } else {
      totalPages = content.length < PAGE_SIZE ? page + 1 : page + 2;
    }
    page++;
  } while (page < totalPages && page < MAX_PAGES);

  return all;
}

async function fetchAllTasksFromApi() {
  if (!FAVORITE_TICKETS.length) {
    throw new Error('избранных тикетов пока нет — добавь хотя бы один (звёздочкой на странице тикета или в настройках ⚙)');
  }

  return fetchAllTasksFromApiWithPayload(buildFavoriteTicketsPayload());
}

function buildTaskUrl(ticketId, dbId) {
  return `https://www.ttm.rt.ru/#/tickets/editticket;id=${ticketId};type=1;taskId=${dbId}?tab=tasks`;
}

function mapApiTask(t) {
  const ticketId = String(t.ticketId);
  const dbId = String(t.taskId || t.id);
  const fullTaskNumber = t.taskNumber || dbId;
  const taskSuffix = fullTaskNumber.startsWith(ticketId) ? fullTaskNumber.slice(ticketId.length) : '';
  // Обрезаем пробелы у типа/статуса — иначе при сравнении с DOM-сканом (там уже .trim())
  // одна и та же задача считается "сменившей тип" из-за лишних пробелов по краям в ответе API
  const apiTaskType = (t.taskType || '').trim();
  const status = (t.taskStatus || '').trim() || apiTaskType || 'Нет статуса';
  const olaOrSla = t.ksOla || t.ksSla || '';
  const overdue = typeof olaOrSla === 'string' && olaOrSla.trim().startsWith('-');

  return {
    dbId,
    id: ticketId,
    taskSuffix,
    fullTaskNumber,
    ticketNumber: ticketId,
    typeName: apiTaskType,
    executorName: t.executor || '—',
    curatorName: t.curatorUser || '',
    organization: t.execUnit || '',
    client: t.client || '',
    address: t.address || '',
    status,
    solution: apiTaskType,
    time: olaOrSla,
    overdue,
    olaTimer: t.ksOla || null, // именно OLA, не SLA - для закрепления срочных наверх ленты
    vip: t.vip && String(t.vip).toLowerCase() === 'vip' ? 'VIP' : '',
    isCritical: t.isCritical && String(t.isCritical).toLowerCase() !== 'отсутствует' ? t.isCritical : '',
    url: buildTaskUrl(ticketId, dbId)
  };
}

function nowTimeStr() {
  return new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// Парсим строку вида "-410:31" (часы:минуты просрочки) в количество минут
function parseOverdueMinutes(timeStr) {
  if (!timeStr) return 0;
  const trimmed = String(timeStr).trim();
  if (!trimmed.startsWith('-')) return 0;
  const match = trimmed.replace('-', '').match(/^(\d+):(\d+)/);
  if (!match) return 0;
  return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
}

// 0 — не просрочено/меньше часа, 1 — от часа, 2 — от 6 часов, 3 — от суток
function getEscalationLevel(overdueMinutes) {
  if (overdueMinutes >= 1440) return 3;
  if (overdueMinutes >= 360) return 2;
  if (overdueMinutes >= 60) return 1;
  return 0;
}

// ============ Сравнение с прошлым состоянием и запись в журнал изменений ============
// Тот же принцип, что и в content.js: полный "снимок" не храним, только служебный кэш
// ticketId (8 цифр) -> {type, escalationLevel} для сравнения, и сам журнал уже случившихся
// изменений. Кэш и журнал общие для DOM- и API-путей (ключи storage одни и те же), поэтому
// одно и то же изменение не залогируется дважды, даже если его увидели оба источника почти
// одновременно. Отслеживаем именно ТИКЕТ, а не отдельное подзадание внутри него

function diffAndLogApi(newTasks, callback) {
  return lockedUpdate({ taskStateCache: {}, changeLog: [], unreadCount: 0 }, (data) => {
    const cache = { ...(data.taskStateCache || {}) };
    const log = data.changeLog || [];
    const newEvents = [];
    const stamp = nowTimeStr();

    // Сравниваем и показываем переходы ТИПА задания (Решение/Диагностика/Автоподтверждение и т.д.),
    // а не служебный статус "В очереди"/"В работе" — тип содержательнее для журнала изменений
    const makeEvent = (t, changeType, fromType) => ({
      logId: `${t.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ticketId: t.id,
      dbId: t.dbId,
      changeType,
      fromStatus: fromType,
      toStatus: t.typeName || t.status || 'Нет типа',
      markerColor: t.markerColor || null,
      vip: t.vip || '',
      isCritical: t.isCritical || '',
      client: t.client || '',
      url: t.url,
      timestamp: stamp,
      capturedAt: Date.now(),
      read: false,
      olaTimer: t.olaTimer || null,
      organization: t.organization || '',
      isSelf: matchesMyNames(t.executorName)
    });

    const ticketsToUnfavorite = [];
    let cacheChanged = false; // пишем в storage только если реально что-то поменялось

    newTasks.forEach(t => {
      const overdueMinutes = parseOverdueMinutes(t.time);
      const newLevel = getEscalationLevel(overdueMinutes);
      // Ключ кэша теперь тикет+подзадача (dbId), а не только тикет — см. подробный комментарий
      // в content.js diffAndLog(), тот же самый фикс "пинг-понга" между типами подзадач
      // ВАЖНО: taskSuffix, не dbId — см. подробный комментарий в content.js diffAndLog()
      const cacheKey = t.taskSuffix ? `${t.id}::${t.taskSuffix}` : t.id;
      const prev = cache[cacheKey];
      const currentType = t.typeName || t.status || 'Нет типа';
      const currentIsSelf = matchesMyNames(t.executorName);

      if (!prev) {
        newEvents.push(makeEvent(t, 'new', null));
        // Тикет только что попал в кэш и УЖЕ сидит в типе-триггере автоудаления - снимаем сразу
        if (isAutoUnfavoriteType(currentType)) {
          console.log(`[TTM Background] 🔍 Автоудаление (ветка "новая"): тикет ${t.id}, тип "${currentType}" — совпадение, ставлю на удаление из избранного`);
          ticketsToUnfavorite.push(String(t.id));
        }
      } else if (prev.type && prev.type !== currentType) {
        // Проверяем куратора и в новом состоянии, и в том, что было ДО перехода —
        // например, куратор сам довёл задачу до "Автоподтверждение клиентом" (исполнитель — он),
        // а дальше система сама переводит её в "Ожидание оценки LP" (исполнитель уже пустой) —
        // это всё ещё его собственное действие, уведомлять не нужно
        if (!isIgnoredTransitionType(currentType)) {
          const ev = makeEvent(t, 'status', prev.type);
          ev.isSelf = currentIsSelf || !!prev.wasSelf;
          newEvents.push(ev);
        }
        if (isAutoUnfavoriteType(currentType)) {
          console.log(`[TTM Background] 🔍 Автоудаление (ветка "переход"): тикет ${t.id}, "${prev.type}" → "${currentType}" — совпадение, ставлю на удаление из избранного`);
          ticketsToUnfavorite.push(String(t.id));
        }
      } else if (!IGNORE_ESCALATION && !isMutedEscalation(t.id) && newLevel > 0 && !(prev.escalationLevel > 0)) {
        // Только один раз, при первом переходе в просрочку - не на каждое повышение уровня
        const ev = makeEvent(t, 'escalation', null);
        ev.isSelf = currentIsSelf || !!prev.wasSelf;
        newEvents.push(ev);
      }

      if (!prev || prev.type !== currentType || prev.escalationLevel !== newLevel || prev.wasSelf !== currentIsSelf) {
        cacheChanged = true;
      }
      cache[cacheKey] = {
        type: currentType,
        escalationLevel: newLevel,
        wasSelf: currentIsSelf,
        closeCode: (prev && prev.closeCode) || null,
        updatedAt: Date.now(),
        source: 'api'
      };
    });

    // Кэш состояний раньше рос бесконечно (по записи на каждое задание, которое когда-либо
    // видели). Записи, которые не обновлялись 30 дней, удаляем
    const staleBefore = Date.now() - 30 * 24 * 60 * 60 * 1000;
    Object.keys(cache).forEach(k => {
      if (cache[k] && cache[k].updatedAt && cache[k].updatedAt < staleBefore) {
        delete cache[k];
        cacheChanged = true;
      }
    });

    // Ничего реально не поменялось — не пишем в storage. Фоновый опрос идёт периодически
    // (раз в 1-30 минут) на КАЖДОЙ проверке — лишняя запись тут триггерила бы storage.onChanged
    // на всех открытых вкладках и в попапе разом, хотя показывать нечего
    if (!newEvents.length && !cacheChanged) {
      return { after: () => callback([], log, data.unreadCount) };
    }

    const MAX_LOG = 300;
    // Журнал хранит только ТЕКУЩЕЕ состояние: по каждому тикету - одно последнее событие
    // (предыдущие записи по тому же тикету вытесняются новым переходом)
    let updatedLog = log;
    if (newEvents.length) {
      const seen = new Set();
      updatedLog = [...newEvents, ...log].filter(e => {
        const id = String(e.ticketId || '');
        if (!id) return true;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      }).slice(0, MAX_LOG);
    }
    const updatedUnread = updatedLog.filter(e => !e.read).length;

    return {
      set: { taskStateCache: cache, changeLog: updatedLog, unreadCount: updatedUnread },
      after: () => {
        callback(newEvents, updatedLog, updatedUnread);
        if (ticketsToUnfavorite.length) removeFromFavoritesBg(ticketsToUnfavorite);
      }
    };
  });
}

function removeFromFavoritesBg(ticketIds) {
  lockedUpdate({ favoriteTickets: [] }, (data) => {
    const list = (data.favoriteTickets || []).map(String);
    const filtered = list.filter(id => !ticketIds.includes(id));
    if (filtered.length === list.length) return null;
    return {
      set: { favoriteTickets: filtered },
      after: () => console.log('[TTM Background] ⭐ Автоматически убраны из избранного:', ticketIds)
    };
  });
}

function maybeWarnAboutTokenExpiry() {
  if (!cachedTokenExpiresAt) return;

  const msLeft = cachedTokenExpiresAt - Date.now();
  const twoHours = 2 * 60 * 60 * 1000;

  if (msLeft > 0 && msLeft < twoHours) {
    const alreadyWarnedRecently = tokenWarningSentAt && (Date.now() - tokenWarningSentAt < twoHours);
    if (!alreadyWarnedRecently) {
      tokenWarningSentAt = Date.now();
      const hoursLeft = Math.max(1, Math.round(msLeft / (60 * 60 * 1000)));
      createTaskNotification(
        'Уведомления ТТМ',
        `Токен авторизации скоро истечёт (~${hoursLeft} ч). Откройте вкладку ТТМ, чтобы обновить его.`,
        TASKS_LIST_URL
      );
    }
  }
}

async function checkForNewTasksViaApi() {
  try {
    console.log('[TTM Background] 🌐 Запрос к API ТТМ...');
    const rawTasks = await fetchAllTasksFromApi();

    const rawMapped = rawTasks.map(mapApiTask);
    const filtered = rawMapped.filter(t => !isHiddenStatus(t.status, t.typeName));

    // ЭВРИСТИКА "давно не виден в API" (вариант 2): API отдаёт, судя по всему, не "все задачи
    // по этим тикетам", а что-то вроде "мои активные назначенные задания" - тикет, у которого
    // не осталось действий, ЖДУЩИХ человека (например, "Ожидание оценки LP" висит на исполнителе
    // "Landing Page", это автоматика), просто пропадает из ответа целиком, хотя физически ещё
    // существует. Тихо снимать с избранного по этому признаку — рискованно (можно ошибиться и
    // потерять отслеживание того, что ещё реально важно), поэтому только ПОМЕЧАЕМ как "возможно
    // устарел" после MISS_THRESHOLD проверок подряд без единого упоминания тикета в ответе API -
    // окончательное решение (снять с избранного или нет) остаётся за человеком
    const MISS_THRESHOLD = 30; // ~30 минут при интервале опроса в минуту
    const presentTicketIds = new Set(rawMapped.map(t => String(t.id)));

    chrome.storage.local.get({ apiMissCounts: {} }, (missData) => {
      const missCounts = missData.apiMissCounts || {};
      const staleTickets = [];

      FAVORITE_TICKETS.forEach(ticketId => {
        const id = String(ticketId);
        if (presentTicketIds.has(id)) {
          delete missCounts[id]; // снова виден - счётчик сбрасывается полностью
        } else {
          missCounts[id] = (missCounts[id] || 0) + 1;
          if (missCounts[id] >= MISS_THRESHOLD) staleTickets.push(id);
        }
      });

      // Чистим счётчики тикетов, которых уже нет в избранном - нет смысла хранить бесконечно
      Object.keys(missCounts).forEach(id => {
        if (!FAVORITE_TICKETS.includes(id)) delete missCounts[id];
      });

      chrome.storage.local.set({ apiMissCounts: missCounts, staleApiTickets: staleTickets }, () => {
        if (staleTickets.length) {
          console.log('[TTM Background] ⚠️ Давно не видны в ответе API (⩾' + MISS_THRESHOLD + ' проверок подряд), возможно устарели:', staleTickets);
        }
      });
    });

    await diffAndLogApi(filtered, (newEvents, updatedLog, unreadCount) => {
      console.log(`[TTM Background] 📊 API: событий ${newEvents.length}, в журнале ${updatedLog.length}, непрочитано ${unreadCount}`);
      updateBadgeFromUnread(unreadCount);
      chrome.storage.local.set({ lastUpdateTime: Date.now() });

      // Свои же изменения (исполнитель = сам куратор) — в журнал попадают, но без звука/уведомления
      const notifyEvents = newEvents.filter(e => !e.isSelf);

      if (notifyEvents.length) {
        if (BATCH_NOTIFICATIONS_ENABLED) {
          dedupeAlertEvents(notifyEvents, (fresh) => {
            if (fresh.length) queueBatchEvents(fresh);
          });
        } else {
          dispatchAlerts(notifyEvents);
        }
      }
    });

    maybeWarnAboutTokenExpiry();
  } catch (err) {
    console.error('[TTM Background] ❌ Ошибка запроса к API ТТМ:', err.message);

    const isTokenIssue = err.message.includes('токен') || err.message.includes('401');
    if (isTokenIssue) {
      const twoHours = 2 * 60 * 60 * 1000;
      const alreadyNotifiedRecently = tokenIssueNotifiedAt && (Date.now() - tokenIssueNotifiedAt < twoHours);
      if (!alreadyNotifiedRecently) {
        tokenIssueNotifiedAt = Date.now();
        createTaskNotification(
          'Уведомления ТТМ',
          'Фоновый мониторинг остановлен: токен авторизации истёк или не найден. Откройте вкладку ТТМ, чтобы возобновить.',
          TASKS_LIST_URL
        );
      }
    }
  }
}

// ============ Быстрый поиск ТТ (по умолчанию Alt+Q, меняется в chrome://extensions/shortcuts) ============
// Маленькое окно поверх любой вкладки Chrome: поиск по номеру ТТ, телефону, имени или клиенту
// в истории звонков, избранном и журнале. Выбор → открывается тикет и сразу панель
// «Входящий звонок» на нём. Повторное нажатие сочетания при открытом окне — просто фокус на нём

let quickWindowId = null;

function isTtmUrl(url) {
  return /^https?:\/\/(www\.ttm\.rt\.ru|rt\.ru|rt\.company\.ru|localhost|127\.0\.0\.1)(:\d+)?\//.test(url || '');
}

// Alt+Q: панель поиска поверх ТЕКУЩЕЙ вкладки, какой бы сайт там ни был.
//  • вкладка ТТМ — панель рисует наш content script (там же открываются звонки);
//  • любой другой сайт — вставляем панель через activeTab + scripting (доступ к странице Chrome
//    даёт только на момент нажатия сочетания), тикет потом откроется во вкладке ТТМ;
//  • служебные страницы Chrome (chrome://, новая вкладка, магазин расширений) Chrome трогать не
//    даёт — там как раньше: переключаемся на вкладку ТТМ, а если её нет — маленькое окно поиска
function showQuickSearch() {
  const tryTab = (tab) => chrome.tabs.sendMessage(tab.id, { action: 'showQuickSearch' }, { frameId: 0 })
    .then(r => !!(r && r.ok)).catch(() => false);

  const injectInto = async (tab) => {
    try {
      const [{ result: hasShared } = {}] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => typeof ttmToggleQuickSearchOverlay === 'function'
      });
      if (!hasShared) await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['shared.js'] });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['qs_inject.js'] });
      return true;
    } catch (e) {
      console.log('[TTM Background] панель поиска на эту страницу не вставить:', e.message);
      return false;
    }
  };

  chrome.tabs.query({ active: true, lastFocusedWindow: true }, async (activeTabs) => {
    const active = activeTabs && activeTabs[0];
    if (active) {
      if (isTtmUrl(active.url) && await tryTab(active)) return;
      if (!isTtmUrl(active.url) && await injectInto(active)) return;
    }

    chrome.tabs.query({ url: TTM_TAB_PATTERNS }, async (tabs) => {
      const best = (tabs || []).filter(t => !t.discarded && (!active || t.id !== active.id))
        .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
      if (best) {
        await chrome.tabs.update(best.id, { active: true });
        await chrome.windows.update(best.windowId, { focused: true });
        if (await tryTab(best)) return;
      }
      openQuickSearchWindow();
    });
  });
}

function openQuickSearchWindow() {
  const create = () => {
    const width = 460;
    const height = 540;
    chrome.windows.getLastFocused({}, (last) => {
      const opts = { url: chrome.runtime.getURL('quick.html'), type: 'popup', width, height, focused: true };
      if (last && typeof last.left === 'number' && typeof last.width === 'number') {
        opts.left = Math.max(0, Math.round(last.left + (last.width - width) / 2));
        opts.top = Math.max(0, Math.round((last.top || 0) + 90));
      }
      chrome.windows.create(opts, (w) => {
        quickWindowId = w ? w.id : null;
        try { chrome.storage.session.set({ quickWindowId }); } catch (e) { /* ignore */ }
      });
    });
  };

  const focusOrCreate = (id) => {
    if (!id) { create(); return; }
    chrome.windows.get(id, (w) => {
      if (chrome.runtime.lastError || !w) { create(); return; }
      chrome.windows.update(id, { focused: true });
    });
  };

  if (quickWindowId) { focusOrCreate(quickWindowId); return; }
  try {
    chrome.storage.session.get('quickWindowId', (d) => focusOrCreate(d && d.quickWindowId));
  } catch (e) { create(); }
}

chrome.windows.onRemoved.addListener((id) => {
  if (id === quickWindowId) quickWindowId = null;
});

// CMS (номер заказа) → страница «Создание ТТ»: поиск по номеру заказа. Задание кладём в storage,
// вкладка ТТМ сама впишет номер и нажмёт «Найти» (свежая — при загрузке, открытая — сразу).
// Уже открытую «Создание ТТ» переиспользуем, иначе открываем новую на том же адресе ТТМ
function openCmsSearch(cms) {
  if (!cms) return;
  const pending = { cms, at: Date.now(), id: Math.random().toString(36).slice(2) };
  chrome.storage.local.set({ pendingCmsSearch: pending }, () => {
    chrome.tabs.query({ url: TTM_TAB_PATTERNS }, (tabs) => {
      const list = (tabs || []).filter(t => !t.discarded).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
      const create = list.find(t => /#\/tickets\/createticket/.test(t.url || ''));
      if (create) {
        chrome.tabs.update(create.id, { active: true });
        chrome.windows.update(create.windowId, { focused: true });
        return;
      }
      let origin = 'https://www.ttm.rt.ru';
      try { if (list[0] && list[0].url) origin = new URL(list[0].url).origin; } catch (e) { /* ignore */ }
      chrome.tabs.create({ url: `${origin}/#/tickets/createticket` });
    });
  });
}

// Открыть тикет (или уже открытую с ним вкладку) и сразу показать там панель звонка.
// Задание кладём в storage: свежая вкладка подхватит его при загрузке, уже открытая —
// через storage.onChanged. Без номера ТТ — панель на последней активной вкладке ТТМ
function openTicketWithCallPanel(ticket, record) {
  const cleanTicket = String(ticket || '').replace(/\D/g, '');
  const pending = { ticket: cleanTicket, record: record || null, at: Date.now(), id: Math.random().toString(36).slice(2) };
  chrome.storage.local.set({ pendingQuickCall: pending }, () => {
    chrome.tabs.query({ url: TTM_TAB_PATTERNS }, (tabs) => {
      const best = (tabs || []).filter(t => !t.discarded).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
      if (cleanTicket) {
        // Тот же адрес ТТМ, где человек уже работает (боевой или тестовый стенд)
        let origin = 'https://www.ttm.rt.ru';
        try { if (best && best.url) origin = new URL(best.url).origin; } catch (e) { /* ignore */ }
        openOrFocusTicketTab(`${origin}/#/tickets/editticket;id=${cleanTicket};type=1`);
        return;
      }
      if (best) {
        chrome.tabs.update(best.id, { active: true });
        chrome.windows.update(best.windowId, { focused: true });
      } else {
        chrome.tabs.create({ url: TASKS_LIST_URL });
      }
    });
  });
}

// ============ Название организации по ИНН или ЛС (Dataport) ============
// API взято из кода самого Dataport (dataport.rt.ru):
//  • ЛС → ИНН:        GET /api/dataport/detail/cdi-service?account=<ЛС>  → { inn } или inn === "NOT_FOUND"
//  • ИНН → название:  GET /api/factor/company-suggestions?company=<ИНН>&count=5 → { suggestions: [{ value, data: { name, inn, address } }] }
//  • запасной путь:   GET /api/dataport/dashboard/by-inn?inn=<ИНН> (компании) / /api/spark/v2/company-detail/card-ip?params=<ИНН> (ИП)
// Авторизация — Bearer-токен Dataport; его забирает dataport.js, когда человек заходит на dataport.rt.ru

const DATAPORT_API = 'https://dataport.rt.ru/api';
const ORG_CACHE_TTL = 14 * 24 * 60 * 60 * 1000;

function isValidInn(inn) {
  const d = String(inn || '').split('').map(Number);
  const check = (len, weights) => (weights.reduce((sum, w, i) => sum + w * d[i], 0) % 11) % 10 === d[len];
  if (d.length === 10) return check(9, [2, 4, 10, 3, 5, 9, 4, 6, 8]);
  if (d.length === 12) {
    return check(10, [7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) && check(11, [3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]);
  }
  return false;
}

async function dataportGet(path) {
  if (!DATAPORT_TOKEN) {
    const d = await chrome.storage.local.get({ dataportToken: null });
    DATAPORT_TOKEN = d.dataportToken;
  }
  if (!DATAPORT_TOKEN) {
    const err = new Error('нет входа в Dataport');
    err.noauth = true;
    throw err;
  }
  const res = await fetch(DATAPORT_API + path, {
    credentials: 'include',
    headers: { 'Accept': 'application/json', 'Authorization': `Bearer ${DATAPORT_TOKEN}` }
  });
  if (res.status === 401 || res.status === 403) {
    DATAPORT_TOKEN = null;
    chrome.storage.local.remove('dataportToken');
    const err = new Error('вход в Dataport истёк');
    err.noauth = true;
    throw err;
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Dataport ответил ${res.status}`);
  const text = await res.text();
  try { return JSON.parse(text); } catch (e) { return text; }
}

// Первое похожее на название поле в ответе (структуру дашборда вживую не видели)
function pickOrgName(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 3) return '';
  for (const k of ['shortName', 'short_name', 'companyName', 'name', 'fullName', 'full_name']) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim().length > 1) return v.trim();
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object') {
      const found = pickOrgName(Array.isArray(v) ? v[0] : v, depth + 1);
      if (found) return found;
    }
  }
  return '';
}

async function orgNameByInn(inn) {
  const sug = await dataportGet(`/factor/company-suggestions?company=${encodeURIComponent(inn)}&count=5`);
  const list = (sug && sug.suggestions) || [];
  const hit = list.find(s => s && s.data && String(s.data.inn) === inn) || null;
  if (hit) return { name: (hit.data.name || hit.value || '').trim(), address: hit.data.address || '' };

  // подсказки ничего не дали — пробуем карточку компании / ИП
  try {
    const card = inn.length === 12
      ? await dataportGet(`/spark/v2/company-detail/card-ip?params=${encodeURIComponent(inn)}`)
      : await dataportGet(`/dataport/dashboard/by-inn?inn=${encodeURIComponent(inn)}`);
    const name = pickOrgName(card);
    if (name) return { name, address: '' };
  } catch (e) {
    if (e.noauth) throw e;
  }
  return null;
}

async function innByAccount(account) {
  const r = await dataportGet(`/dataport/detail/cdi-service?account=${encodeURIComponent(account)}`);
  const inn = r && typeof r === 'object' ? String(r.inn || '') : '';
  return inn && inn !== 'NOT_FOUND' ? inn : null;
}

// query: { inn } или { account }
async function lookupOrganization(query) {
  const inn = query && query.inn ? String(query.inn).replace(/\D/g, '') : '';
  const account = query && query.account ? String(query.account).replace(/\s/g, '') : '';
  const key = inn ? `inn:${inn}` : `ls:${account}`;
  if (!inn && !account) return { status: 'notfound' };

  const { orgLookupCache = {} } = await chrome.storage.local.get({ orgLookupCache: {} });
  const cached = orgLookupCache[key];
  if (cached && Date.now() - cached.at < ORG_CACHE_TTL) return { status: 'ok', ...cached, cached: true };

  try {
    let foundInn = inn;
    if (!foundInn) {
      foundInn = await innByAccount(account);
      if (!foundInn) return { status: 'notfound', what: 'ЛС' };
    }
    const org = await orgNameByInn(foundInn);
    if (!org || !org.name) return { status: 'notfound', what: 'ИНН', inn: foundInn };

    const result = { name: org.name, inn: foundInn, address: org.address || '', at: Date.now() };
    // кэш: последние 500 запросов
    const entries = Object.entries({ ...orgLookupCache, [key]: result })
      .sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 500);
    chrome.storage.local.set({ orgLookupCache: Object.fromEntries(entries) });
    return { status: 'ok', ...result };
  } catch (e) {
    if (e.noauth) return { status: 'noauth', message: e.message };
    return { status: 'error', message: e.message };
  }
}

// ============ Производитель по MAC (OUI) и оператор по номеру телефона ============
// Content script не может сходить на metroethernet.ru / kody.su со страницы ТТМ (CORS),
// поэтому ходим из фона. Кэш долгий: OUI-база и операторы меняются редко.

const OUI_CACHE_TTL = 30 * 24 * 60 * 60 * 1000; // 30 дней
const PHONE_OP_CACHE_TTL = 30 * 24 * 60 * 60 * 1000; // 30 дней

// MAC → производитель. metroethernet.ru/tools/oui/find отдаёт HTML-таблицу с классами
// tools-oui-vendor / tools-oui-mac / tools-oui-address. Разбираем регуляркой (как MRTG),
// чтобы не зависеть от DOMParser в service worker
async function lookupOui(mac) {
  const raw = String(mac || '').trim();
  const hex = raw.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (hex.length < 6) return { status: 'invalid', message: 'Нужно минимум 6 hex-символов MAC' };
  const oui = hex.slice(0, 6);

  const { ouiCache = {} } = await chrome.storage.local.get({ ouiCache: {} });
  const cached = ouiCache[oui];
  if (cached && Date.now() - cached.at < OUI_CACHE_TTL) return { status: 'ok', ...cached, cached: true };

  try {
    const res = await fetch('https://metroethernet.ru/tools/oui/find', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'address=' + encodeURIComponent(raw)
    });
    if (!res.ok) return { status: 'error', message: 'HTTP ' + res.status };
    const html = await res.text();
    const cell = (cls) => {
      const m = html.match(new RegExp('class="' + cls + '"[^>]*>([\\s\\S]*?)</td>'));
      return m ? m[1] : '';
    };
    const decode = (s) => String(s || '')
      .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
      .replace(/[ \t]+/g, ' ').replace(/\n\s*\n/g, '\n').trim();
    const vendor = decode(cell('tools-oui-vendor'));
    if (!vendor) return { status: 'notfound' };
    const result = {
      vendor,
      oui: decode(cell('tools-oui-mac')) || oui,
      address: decode(cell('tools-oui-address')),
      at: Date.now()
    };
    const entries = Object.entries({ ...ouiCache, [oui]: result })
      .sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 300);
    chrome.storage.local.set({ ouiCache: Object.fromEntries(entries) });
    return { status: 'ok', ...result };
  } catch (e) {
    return { status: 'error', message: e.message };
  }
}

// Номер телефона → оператор + регион. Цепочка источников (каждый следующий — если предыдущий
// недоступен/исчерпал лимит): htmlweb.ru (рабочий JSON-API, оператор+регион+перенос) →
// kody.su API (ключ 'test' — 100 запросов/сутки, свой ключ в storage.kodyApiKey) →
// kody.su HTML check-tel (без ключа) → офлайн-таблица DEF-кодов (всегда доступна, но без
// учёта переноса номера). Кэш по последним 10 цифрам — оператор у номера меняется редко
async function lookupPhoneOperator(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 11 && digits[0] === '8') digits = '7' + digits.slice(1);
  // онлайн-источникам (kody.su, htmlweb) нужен полный номер с кодом страны:
  // 10 цифр без 7/8 kody иногда определяет криво (+912… вместо +7912…)
  if (digits.length === 10) digits = '7' + digits;
  if (digits.length !== 11) return { status: 'invalid' };
  const key = digits.slice(-10);

  const { phoneOperatorCache = {}, kodyApiKey = 'test' } = await chrome.storage.local.get({ phoneOperatorCache: {}, kodyApiKey: 'test' });
  const cached = phoneOperatorCache[key];
  // v2 — запрос с кодом страны. Записи без версии могли закэшировать неверный ответ
  // («Испания» и т.п.) на номер без 7/8 — игнорируем их и перезапрашиваем правильно
  if (cached && cached.v === 2 && Date.now() - cached.at < PHONE_OP_CACHE_TTL) return { status: 'ok', ...cached, cached: true };

  let result = await lookupPhoneHtmlweb(digits);
  if (!result) result = await lookupPhoneKodyApi(digits, kodyApiKey);
  if (!result) result = await lookupPhoneKodyHtml(digits);

  if (result && result.operator) {
    const stored = { ...result, v: 2, at: Date.now() };
    const entries = Object.entries({ ...phoneOperatorCache, [key]: stored })
      .sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 300);
    chrome.storage.local.set({ phoneOperatorCache: Object.fromEntries(entries) });
    return { status: 'ok', ...stored };
  }

  // все онлайн-источники молчат — офлайн-запас по коду (мобильный DEF или городской ABC;
  // не кэшируем: при появлении сети онлайн-источник должен уточнить оператора с учётом переноса)
  const def = lookupPhoneDefOffline(digits) || lookupPhoneAbcOffline(digits);
  if (def) return { status: 'ok', ...def, offline: true };
  return { status: 'notfound' };
}

// fetch с таймаутом — зависший запрос не должен вешать подсказку оператора
function fetchPhoneTimeout(url, opts, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || 8000);
  return fetch(url, { ...(opts || {}), signal: ctrl.signal }).finally(() => clearTimeout(t));
}

// htmlweb.ru — рабочий бесплатный JSON-API (лимит запросов на IP). oper.brand даёт привычное
// имя оператора, region.name — регион; поле mnp учитываем, если сервис его вернул
async function lookupPhoneHtmlweb(digits) {
  try {
    const res = await fetchPhoneTimeout('https://htmlweb.ru/json/mnp/phone/' + digits);
    if (!res.ok) return null;
    const j = await res.json();
    if (!j || j.status !== 200 || !j.oper) return null;
    const name = j.oper.name || '';
    const operator = phoneBrandName(j.oper.brand) || name;
    if (!operator) return null;
    return {
      operator,
      operatorFull: name,
      region: (j.region && j.region.name) || '',
      mnp: typeof j.mnp === 'boolean' ? j.mnp : null,
      mnpOperator: '',
      source: 'htmlweb'
    };
  } catch (e) { return null; }
}

// Привычные имена операторов из brand htmlweb (MTC/Tele2/…); кириллический бренд
// (например «Ростелеком» у городских) отдаём как есть, неизвестный латинский — тоже как есть
function phoneBrandName(brand) {
  const b = String(brand || '').trim();
  const low = b.toLowerCase();
  if (low === 'mtc' || low === 'mts') return 'МТС';
  if (low === 'megafon') return 'МегаФон';
  if (low === 'beeline') return 'Билайн';
  if (low === 'tele2' || low === 't2') return 'Tele2';
  if (low === 'rostelecom' || low === 'rt') return 'Ростелеком';
  return b;
}

async function lookupPhoneKodyApi(digits, kodyApiKey) {
  try {
    const res = await fetchPhoneTimeout('https://www.kody.su/api/v2.1/search.json?q=' + digits + '&key=' + encodeURIComponent(kodyApiKey || 'test'));
    if (!res.ok) return null;
    const j = await res.json();
    const n = j && j.success && Array.isArray(j.numbers) ? j.numbers[0] : null;
    if (n && n.success && n.operator) {
      return {
        operator: n.operator,
        operatorFull: n.operator_full || '',
        region: n.region || '',
        mnp: !!n.bdpn,
        mnpOperator: n.bdpn_operator || '',
        source: 'kody'
      };
    }
  } catch (e) { /* API недоступен/лимит — пробуем другие источники */ }
  return null;
}

async function lookupPhoneKodyHtml(digits) {
  try {
    const res = await fetchPhoneTimeout('https://www.kody.su/check-tel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'number=' + encodeURIComponent('+' + digits)
    });
    if (res.ok) {
      const r = parseKodyTelHtml(await res.text());
      if (r && r.operator) return { ...r, source: 'kody' };
    }
  } catch (e) { /* HTML-путь недоступен */ }
  return null;
}

// Офлайн-запас: распространённые DEF-коды «большой четвёрки». Только когда все онлайн-источники
// недоступны. Точность — по коду DEF, БЕЗ учёта переноса номера (MNP), поэтому результат
// помечается источником 'def' и оговоркой в подсказке. Городские номера офлайн не определяем
const PHONE_DEF_OPERATORS = [
  [[910, 919], 'МТС'], [[980, 989], 'МТС'],
  [[920, 929], 'МегаФон'], [[930, 939], 'МегаФон'],
  [[960, 969], 'Билайн'], [[903, 903], 'Билайн'], [[905, 906], 'Билайн'], [[909, 909], 'Билайн'],
  [[900, 901], 'Tele2'], [[904, 904], 'Tele2'], [[908, 908], 'Tele2'],
  [[950, 953], 'Tele2'], [[991, 996], 'Tele2']
];
function lookupPhoneDefOffline(digits) {
  let code = 0;
  if (digits.length === 11 && digits[0] === '7' && digits[1] === '9') code = +digits.slice(1, 4);
  else if (digits.length === 10 && digits[0] === '9') code = +digits.slice(0, 3);
  else return null;
  for (const [[a, b], op] of PHONE_DEF_OPERATORS) {
    if (code >= a && code <= b) {
      return { operator: op, operatorFull: '', region: '', mnp: null, mnpOperator: '', source: 'def' };
    }
  }
  return null;
}

// Офлайн-запас для городских номеров: ABC-код → город/регион. Коды географические и
// стабильные, поэтому город определяется надёжно; оператора по коду не угадываем
// (в городе их несколько) — показываем город как основную информацию. Только когда
// все онлайн-источники недоступны. Коды разной длины (3 и 4 цифры) — совпадение по префиксу,
// длинные коды проверяем раньше коротких
const PHONE_ABC_CODES = [
  ['495', 'Москва', 'Москва'], ['499', 'Москва', 'Москва'],
  ['496', 'Московская область', 'Московская область'], ['498', 'Московская область', 'Московская область'],
  ['812', 'Санкт-Петербург', 'Санкт-Петербург'],
  ['343', 'Екатеринбург', 'Свердловская область'],
  ['383', 'Новосибирск', 'Новосибирская область'],
  ['3812', 'Омск', 'Омская область'],
  ['846', 'Самара', 'Самарская область'], ['848', 'Тольятти', 'Самарская область'],
  ['863', 'Ростов-на-Дону', 'Ростовская область'],
  ['831', 'Нижний Новгород', 'Нижегородская область'],
  ['843', 'Казань', 'Татарстан'],
  ['351', 'Челябинск', 'Челябинская область'],
  ['342', 'Пермь', 'Пермский край'],
  ['347', 'Уфа', 'Башкортостан'],
  ['861', 'Краснодар', 'Краснодарский край'], ['862', 'Сочи', 'Краснодарский край'],
  ['391', 'Красноярск', 'Красноярский край'],
  ['3952', 'Иркутск', 'Иркутская область'],
  ['3022', 'Чита', 'Забайкальский край'],
  ['3012', 'Улан-Удэ', 'Бурятия'],
  ['423', 'Владивосток', 'Приморский край'],
  ['4212', 'Хабаровск', 'Хабаровский край'],
  ['3852', 'Барнаул', 'Алтайский край'],
  ['3452', 'Тюмень', 'Тюменская область'],
  ['3412', 'Ижевск', 'Удмуртия'],
  ['8452', 'Саратов', 'Саратовская область'],
  ['8412', 'Пенза', 'Пензенская область'],
  ['8332', 'Киров', 'Кировская область'],
  ['3652', 'Симферополь', 'Крым'],
  ['8672', 'Владикавказ', 'Северная Осетия'],
  ['8722', 'Махачкала', 'Дагестан']
];
function lookupPhoneAbcOffline(digits) {
  let rest = '';
  if (digits.length === 11 && digits[0] === '7') rest = digits.slice(1);
  else if (digits.length === 10) rest = digits;
  else return null;
  if (rest[0] === '9') return null; // мобильные — через DEF-таблицу
  const codes = PHONE_ABC_CODES.slice().sort((a, b) => b[0].length - a[0].length);
  for (const [code, city, region] of codes) {
    if (rest.startsWith(code)) {
      return { operator: city, operatorFull: '', region, mnp: null, mnpOperator: '', source: 'abc', fixed: true };
    }
  }
  return null;
}

// Разбор JSONP-ответа Яндекс suggest-geo: suggest.apply([запрос, [варианты], …]).
// Вариант — ["maps", [куски…]]; кусок — строка или ["hl", текст] (подсвеченное совпадение).
// Склеиваем куски в полную строку адреса («Щёлковское шоссе, Москва»)
function parseYandexSuggest(text) {
  const m = String(text || '').match(/suggest\.apply\(([\s\S]*)\)\s*;?\s*$/);
  if (!m) return [];
  let data;
  try { data = JSON.parse(m[1]); } catch (e) { return []; }
  const items = Array.isArray(data) && Array.isArray(data[1]) ? data[1] : [];
  const out = [];
  for (const it of items) {
    const parts = Array.isArray(it) && Array.isArray(it[1]) ? it[1] : [];
    let s = '';
    for (const p of parts) s += Array.isArray(p) ? (p[1] || '') : (p || '');
    s = s.replace(/\s+/g, ' ').trim();
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= 5) break;
  }
  return out;
}

// Разбор HTML-выдачи kody.su/check-tel (запасной путь без API-ключа). Формат фиксированный:
// мобильный — «Код сотового оператора: <strong>МТС [Москва]</strong>» + «Номер (не) перенесен»,
// городской — «Код города <strong>Москва</strong>» + «Оператор: <b>Ростелеком</b>»
function parseKodyTelHtml(html) {
  const src = String(html || '');
  const start = src.indexOf('Результат распознавания');
  if (start < 0) return null;
  const block = src.slice(start, start + 4000);
  const text = block
    .replace(/<[^>]+>/g, ' ')
    .replace(/&mdash;/g, '—').replace(/&nbsp;/g, ' ').replace(/&laquo;/g, '«').replace(/&raquo;/g, '»')
    .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

  const operatorMobile = (block.match(/Код сотового оператора:\s*(?:<br>)?\s*<strong>([\s\S]*?)<\/strong>/) || [])[1];
  const operatorFixed = (block.match(/Оператор:\s*<b>([\s\S]*?)<\/b>/) || [])[1];
  const city = (block.match(/Код города\s*<strong>([\s\S]*?)<\/strong>/) || [])[1];
  const country = (block.match(/Страна:\s*<strong>([\s\S]*?)<\/strong>/) || [])[1];
  const clean = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').replace(/[,،]\s*$/, '').trim();

  let operator = '', region = '';
  if (operatorMobile) {
    const m = clean(operatorMobile).match(/^(.*?)\s*\[([^\]]+)\]/);
    if (m) { operator = m[1].trim(); region = m[2].trim(); }
    else operator = clean(operatorMobile);
  } else if (operatorFixed) {
    operator = clean(operatorFixed);
    region = clean(city);
  }
  if (!operator) {
    // заголовок «+7 (…) … — МТС» / «— Москва, Россия»: берём то, что после тире
    const head = (text.match(/—\s*([^—]+?)(?:\s*Страна:|$)/) || [])[1];
    if (head) operator = head.trim();
  }
  if (!operator) return null;
  const mnp = /Номер перенесен/i.test(text) ? true : (/Номер не перенесен/i.test(text) ? false : null);
  return { operator, operatorFull: '', region: region || clean(city), country: clean(country), mnp, mnpOperator: '' };
}

// ============ Строки MRTG (роутеры + порты) для блоков MRTG-хелпера ============
// Content script не может сходить на mrtg.ip.rt.ru со страницы ТТМ (CORS), поэтому ходим из фона
// с cookies корпоративной сессии. Кэш на 10 минут — терминация меняется редко
const TERM_CACHE_TTL = 10 * 60 * 1000;
// Строки, разобранные на самой вкладке MRTG/Grafana (term.js), живут дольше: они из сессии пользователя
const TERM_TAB_TTL = 6 * 60 * 60 * 1000;
// Не открывать фоновые вкладки чаще раза в 10 минут на один заказ; при неудачах интервал
// растёт (10 → 20 → 40 → 60 минут), чтобы MRTG/Grafana не открывались без остановки
const TERM_TAB_ATTEMPT_TTL = 10 * 60 * 1000;
const TERM_TAB_MAX_BACKOFF = 60 * 60 * 1000;
// Заявки ищутся ПО ОЧЕРЕДИ (очередь), фоновые вкладки — только одна пара за раз:
// следующая пара ждёт, пока term.js разберёт и закроет предыдущую
let ttmMrtgQueue = Promise.resolve();
let ttmTermTabsPending = 0;
const TERM_TAB_PAIR_TIMEOUT = 60000;
const TERM_TAB_PAIR_WAIT = 45000;

function lookupMrtgQueued(url, grafanaUrl) {
  const run = ttmMrtgQueue.then(() => lookupMrtg(url, grafanaUrl));
  ttmMrtgQueue = run.catch(() => {});
  return run;
}

async function lookupMrtg(url, grafanaUrl) {
  let q = '';
  try { q = new URL(url).searchParams.get('q') || ''; } catch (e) { q = ''; }
  if (!q) return { status: 'notfound' };

  const { termLookupCache = {}, termByQuery = {}, termTabFails = {} } = await chrome.storage.local.get({ termLookupCache: {}, termByQuery: {}, termTabFails: {} });
  const tab = termByQuery[q];
  if (tab && tab.terms && tab.terms.length && Date.now() - tab.at < TERM_TAB_TTL) {
    if (termTabFails[q]) chrome.storage.local.set({ termTabFails: { ...termTabFails, [q]: 0 } }); // успех — сброс неудач
    return { status: 'ok', rows: tab.terms, source: tab.source };
  }
  const cached = termLookupCache[q];
  if (cached && cached.rows && cached.rows.length && Date.now() - cached.at < TERM_CACHE_TTL) {
    return { status: 'ok', rows: cached.rows, source: 'mrtg', cached: true };
  }

  // Запрос MRTG: сначала как есть, потом с cookies вручную (SameSite может не пускать их из фона)
  const attempt = async (withCookies) => {
    const headers = {};
    if (withCookies) {
      try {
        const cookies = await chrome.cookies.getAll({ url });
        if (cookies.length) headers.Cookie = cookies.map(c => `${c.name}=${c.value}`).join('; ');
      } catch (e) { /* нет разрешения cookies — пробуем без них */ }
    }
    const res = await fetch(url, { credentials: 'include', headers });
    if (!res.ok) return { status: 'error', message: `MRTG HTTP ${res.status}` };
    const html = await res.text();
    const rowCount = (html.match(/class="ifname"/g) || []).length;
    // Стена авторизации: редирект на чужой хост или страница входа без таблицы
    const wall = !rowCount && (
      new URL(res.url).hostname !== new URL(url).hostname ||
      /login|password|sso|авторизац|sign\s*in|auth|вход/i.test(html)
    );
    if (wall) return { status: 'noauth', message: 'MRTG требует авторизации' };
    const rows = ttmParseMrtgRows(html);
    console.log('[TTM Background] MRTG', q, '| cookies:', withCookies, '| строк:', rowCount, '| разобрано:', rows.length);
    return { status: 'ok', rows, rowCount };
  };

  try {
    let r = await attempt(false);
    if (!r.rows || !r.rows.length) {
      const r2 = await attempt(true);
      if (r2.rows && r2.rows.length) r = r2;
      else if (r.status === 'ok' && r2.status !== 'ok') r = r2;
    }
    if (r.rows && r.rows.length) {
      const result = { rows: r.rows, at: Date.now() };
      const entries = Object.entries({ ...termLookupCache, [q]: result })
        .sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 200);
      chrome.storage.local.set({ termLookupCache: Object.fromEntries(entries) });
      return { status: 'ok', rows: r.rows, source: 'mrtg' };
    }
    // Фон не смог (авторизация/пусто) — открываем НЕактивные фоновые вкладки MRTG и Grafana:
    // там сессия пользователя, term.js разберёт страницу и закроет вкладку сам, блоки обновятся live
    if (r.status === 'error') return r;
    const { termTabAttempts = {} } = await chrome.storage.local.get({ termTabAttempts: {} });
    const fails = termTabFails[q] || 0;
    const backoff = Math.min(TERM_TAB_MAX_BACKOFF, TERM_TAB_ATTEMPT_TTL * Math.pow(2, fails));
    if (Date.now() - (termTabAttempts[q] || 0) < backoff) return r;
    // ждём, пока разберётся предыдущая пара вкладок — не открываем несколько пар сразу
    const waitStart = Date.now();
    while (ttmTermTabsPending > 0 && Date.now() - waitStart < TERM_TAB_PAIR_WAIT) {
      await new Promise(res => setTimeout(res, 400));
    }
    chrome.storage.local.set({
      termTabAttempts: { ...termTabAttempts, [q]: Date.now() },
      termTabFails: { ...termTabFails, [q]: fails + 1 }
    });
    const mark = (u) => u + (u.includes('?') ? '&' : '?') + 'ttmterm=' + Date.now();
    chrome.tabs.create({ url: mark(url), active: false });
    if (grafanaUrl) chrome.tabs.create({ url: mark(grafanaUrl), active: false });
    ttmTermTabsPending = grafanaUrl ? 2 : 1;
    setTimeout(() => { ttmTermTabsPending = 0; }, TERM_TAB_PAIR_TIMEOUT); // страховка, если termDone не пришёл
    console.log('[TTM Background] открыл фоновые вкладки MRTG/Grafana для', q, '| неудач подряд:', fails + 1);
    return { status: 'pending', rows: [] };
  } catch (e) {
    return { status: 'error', message: e.message };
  }
}

// ============ Оптимизатор браузера: выгрузка неактивных вкладок + дубли ============
// В Chrome/Edge есть встроенная экономия памяти, но она не знает наши рабочие домены.
// Модуль выгружает вкладки через chrome.tabs.discard по своим правилам: ТТМ и рабочие сайты
// не трогаются никогда, закреплённые/звучащие/активные — тоже. Включается в попапе, по умолчанию выключен.

const OPTIMIZER_ALARM = 'ttm-optimizer';
const OPTIMIZER_CHECK_MINUTES = 5;
// Рабочие домены защищены всегда: мониторинг и вспомогательные страницы не должны терять content script
const OPTIMIZER_PROTECTED_SUFFIXES = ['rt.ru', 'rt.company.ru'];
const OPTIMIZER_PROTECTED_HOSTS = ['localhost', '127.0.0.1'];

function optimizerHostProtected(hostname, whitelist) {
  const h = (hostname || '').toLowerCase();
  if (!h) return true; // нет хоста — не трогаем
  if (OPTIMIZER_PROTECTED_HOSTS.includes(h)) return true;
  if (OPTIMIZER_PROTECTED_SUFFIXES.some(s => h === s || h.endsWith('.' + s))) return true;
  return (whitelist || []).some(w => {
    const d = String(w || '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    return d && (h === d || h.endsWith('.' + d));
  });
}

function ensureOptimizerAlarm() {
  chrome.storage.local.get({ optimizerEnabled: false }, (d) => {
    if (d.optimizerEnabled) ensureAlarm(OPTIMIZER_ALARM, OPTIMIZER_CHECK_MINUTES);
    else chrome.alarms.clear(OPTIMIZER_ALARM);
  });
}

async function runOptimizerSweep() {
  const cfg = await chrome.storage.local.get({ optimizerEnabled: false, optimizerIdleMinutes: 30, optimizerWhitelist: [] });
  if (!cfg.optimizerEnabled) return { discarded: 0 };
  const idleMs = Math.max(5, Number(cfg.optimizerIdleMinutes) || 30) * 60 * 1000;
  const tabs = await chrome.tabs.query({});
  const now = Date.now();
  let discarded = 0;
  for (const tab of tabs) {
    if (tab.active || tab.pinned || tab.audible || tab.discarded) continue;
    const url = tab.url || '';
    if (!/^https?:\/\//i.test(url)) continue; // chrome://, страницы расширений и т.п. — не трогаем
    let host = '';
    try { host = new URL(url).hostname; } catch (e) { continue; }
    if (optimizerHostProtected(host, cfg.optimizerWhitelist)) continue;
    // lastAccessed есть в Chrome 121+/Edge; если браузер не сообщил — не выгружаем вслепую
    if (typeof tab.lastAccessed !== 'number') continue;
    if (now - tab.lastAccessed < idleMs) continue;
    try {
      await chrome.tabs.discard(tab.id);
      discarded++;
    } catch (e) { /* вкладка уже закрылась или не выгружается — пропускаем */ }
  }
  if (discarded) {
    const st = await chrome.storage.local.get({ optimizerStats: { total: 0, lastAt: 0, lastCount: 0 } });
    const stats = st.optimizerStats || { total: 0, lastAt: 0, lastCount: 0 };
    await chrome.storage.local.set({ optimizerStats: { total: (stats.total || 0) + discarded, lastAt: now, lastCount: discarded } });
    console.log(`[TTM Optimizer] 🧹 Выгружено вкладок: ${discarded}`);
  }
  return { discarded };
}

// Дубли: http(s)-вкладки с одинаковым URL. Оставляем активную, иначе — последнюю использованную
async function optimizerFindDuplicates() {
  const tabs = await chrome.tabs.query({});
  const byUrl = new Map();
  for (const tab of tabs) {
    const url = tab.url || '';
    if (!/^https?:\/\//i.test(url)) continue;
    if (!byUrl.has(url)) byUrl.set(url, []);
    byUrl.get(url).push(tab);
  }
  const groups = [];
  byUrl.forEach((list, url) => {
    if (list.length < 2) return;
    const keep = list.slice().sort((a, b) => (b.active - a.active) || ((b.lastAccessed || 0) - (a.lastAccessed || 0)))[0];
    groups.push({
      url,
      title: keep.title || url,
      count: list.length,
      keepId: keep.id,
      closeIds: list.filter(t => t.id !== keep.id).map(t => t.id)
    });
  });
  return groups;
}

// ============ Горячие клавиши ============

chrome.commands.onCommand.addListener((command) => {
  if (command === 'open-quick-search' || command === 'quick-search') {
    showQuickSearch();
    return;
  }
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (!tab || !tab.id) return;
    // Отправляем в content script активной вкладки - если это не страница ТТМ, там просто
    // некому будет слушать это сообщение, отправка тихо ни на что не повлияет
    chrome.tabs.sendMessage(tab.id, { action: 'hotkey', command }).catch(() => {});
  });
});

// ============ Слушаем сообщения от content script и попапа ============

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // Блокировку выдаём сразу, не дожидаясь настроек — она от них не зависит
  if (request.action === 'lockAcquire') {
    acquireStorageLock().then((token) => sendResponse({ token }));
    return true;
  }
  if (request.action === 'lockRelease') {
    releaseStorageLock(request.token);
    sendResponse({ status: 'ok' });
    return false;
  }
  settingsReady.then(() => handleRuntimeMessage(request, sender, sendResponse));
  return true; // все ответы ниже — асинхронные
});

function handleRuntimeMessage(request, sender, sendResponse) {
  if (request.action === 'dataportToken') {
    // приходит только со страницы dataport.rt.ru (dataport.js)
    if (sender && sender.url && /^https:\/\/dataport\.rt\.ru\//.test(sender.url)) {
      DATAPORT_TOKEN = request.token || null;
      chrome.storage.local.set({ dataportToken: DATAPORT_TOKEN });
    }
    sendResponse({ status: 'ok' });
    return true;
  }
  if (request.action === 'lookupOrg') {
    lookupOrganization(request.query || '')
      .then(sendResponse)
      .catch((err) => sendResponse({ status: 'error', message: err.message }));
    return true;
  }
  if (request.action === 'lookupOui') {
    lookupOui(request.mac || '')
      .then(sendResponse)
      .catch((err) => sendResponse({ status: 'error', message: err.message }));
    return true;
  }
  if (request.action === 'lookupPhoneOperator') {
    lookupPhoneOperator(request.phone || '')
      .then(sendResponse)
      .catch((err) => sendResponse({ status: 'error', message: err.message }));
    return true;
  }
  if (request.action === 'fetchMRTG') {
    // MRTG-хелпер (mrtg-helper.js): все строки выдачи MRTG для синих блоков в карточке ТТ.
    // Через очередь: несколько открытых заявок ищутся по очереди, а не все сразу
    lookupMrtgQueued(request.url || '', request.grafanaUrl || '')
      .then((r) => {
        if (r.status === 'ok') sendResponse({ success: true, rows: r.rows || [], source: r.source || 'mrtg' });
        else if (r.status === 'pending') sendResponse({ success: false, pending: true });
        else if (r.status === 'noauth') sendResponse({ success: false, noauth: true, message: r.message });
        else if (r.status === 'notfound') sendResponse({ success: true, rows: [] });
        else sendResponse({ success: false, error: r.message || 'запрос MRTG не удался' });
      })
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }
  if (request.action === 'serLinkFromTtm') {
    // Привязка ГП/СИ, запущенная из ТТМ: находим открытую карточку СЕР (ser.js отвечает
    // на serPing только там, где есть чекбокс «Клиентский инцидент») и передаём заполнение.
    chrome.tabs.query({}, async (tabs) => {
      const cand = (tabs || []).filter(t => /10\.144\.198\.132|\.rt\.ru|localhost|127\.0\.0\.1/.test(t.url || ''));
      for (const t of cand) {
        const ping = await new Promise(res => chrome.tabs.sendMessage(t.id, { action: 'serPing' }, r => res(chrome.runtime.lastError ? null : r)));
        if (ping && ping.ok) {
          chrome.tabs.update(t.id, { active: true });
          chrome.tabs.sendMessage(t.id, {
            action: 'serLinkSi', tt: request.tt, type: request.type, sla: request.sla,
            ep: request.ep, vip: request.vip, needSi: request.needSi
          }, r => sendResponse(chrome.runtime.lastError ? { ok: false } : (r || { ok: false })));
          return;
        }
      }
      sendResponse({ ok: false, message: 'Не нашёл открытую карточку СЕР — открой её и повтори' });
    });
    return true;
  }
  if (request.action === 'cepSearchFromTtm') {
    // После привязки аварии в ТТМ: открываем поиск CEP и кладём задание в storage —
    // ser.js на странице поиска подхватит его и сам впишет номер/подпись (+ теги из настроек)
    chrome.storage.local.get({ cepSearchUrl: '', cepPrefixes: 'TG:, ПРМОН-, ГП_СПД-' }, (cfg) => {
      const stand = sender.tab && /localhost|127\.0\.0\.1/.test(sender.tab.url || '');
      const url = (cfg.cepSearchUrl || '').trim()
        || (stand ? 'http://localhost:8765/ser-test.html#/alarm/search' : 'https://10.144.198.132/cep/prod/#/alarm/search');
      // тег = префикс перед номером; номер для TG берётся из звонка, префиксы — из настроек
      const tg = (Array.isArray(request.callTags) ? request.callTags : []).find(t => /^TG:\d+$/i.test(t)) || '';
      const numbers = (Array.isArray(request.callNumbers) ? request.callNumbers : []).map(String).filter(Boolean);
      chrome.storage.local.set({
        pendingCepSearch: {
          acc: String(request.acc || ''), tt: String(request.tt || ''),
          tg, prefixes: cfg.cepPrefixes || '', numbers, at: Date.now()
        }
      }, () => {
        chrome.tabs.create({ url });
        sendResponse({ ok: true, url });
      });
    });
    return true;
  }
  if (request.action === 'termDone') {
    // term.js разобрал фоновую вкладку (или сдался) — закрываем её, чтобы не копились;
    // освобождаем очередь вкладок: следующая пара может открываться
    ttmTermTabsPending = Math.max(0, ttmTermTabsPending - 1);
    if (sender.tab && sender.tab.id && /ttmterm=\d+/.test(sender.tab.url || '')) {
      chrome.tabs.remove(sender.tab.id).catch(() => {});
    }
    sendResponse({ status: 'ok' });
    return true;
  }

  if (request.action === 'getCommands') {
    chrome.commands.getAll((commands) => sendResponse({ commands }));
    return true;
  }
  if (request.action === 'openShortcutsPage') {
    // Сочетание команды Chrome меняется только там — расширение само переназначить его не может
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
    sendResponse({ status: 'ok' });
    return true;
  }

  if (request.action === 'openCmsSearch') {
    openCmsSearch(request.cms || '');
    sendResponse({ status: 'ok' });
    return true;
  }

  if (request.action === 'openQuickCall') {
    openTicketWithCallPanel(request.ticket || '', request.record || null);
    sendResponse({ status: 'ok' });
    return true;
  }

  if (request.action === 'openTicketTab') {
    openOrFocusTicketTab(request.url, request.prefer);
    sendResponse({ status: 'ok' });
    return true;
  }

  // CloudPBX: проверка «ВАТС или нет» по проблемному номеру (кнопка ☁️ на теге номера)
  if (request.action === 'cloudPbxCheck') {
    cloudPbxCheck(String(request.number || ''));
    sendResponse({ status: 'ok' });
    return true;
  }

  // Список браузеров-исполнителей, подключённых к релею (для выбора в настройках)
  if (request.action === 'cloudPbxWorkers') {
    cpxRelayOp('workers').then(d => sendResponse({ workers: (d && d.workers) || [], noperm: !!(d && d.noperm) }));
    return true;
  }

  // Релей-файл: выбор/статус/разрешение/сброс (handle приходит из настроек — там жест пользователя)
  if (request.action === 'cloudPbxSetRelayFile') {
    cpxSetHandle(request.handle).then(ok => sendResponse({ ok })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (request.action === 'cloudPbxGetRelayFile') {
    cpxGetHandle().then(h => sendResponse({ handle: h || null }));
    return true;
  }
  if (request.action === 'cloudPbxRelayFileStatus') {
    cpxGetHandle().then(async h => {
      if (!h) return sendResponse({ hasFile: false });
      const perm = h.queryPermission ? await h.queryPermission({ mode: 'readwrite' }) : 'granted';
      sendResponse({ hasFile: true, name: h.name, perm });
    });
    return true;
  }
  if (request.action === 'cloudPbxClearRelayFile') {
    (async () => {
      const db = await cpxOpenDb();
      await new Promise((res, rej) => {
        const t = db.transaction('kv', 'readwrite').objectStore('kv').delete('relayFile');
        t.onsuccess = res; t.onerror = rej;
      });
      sendResponse({ ok: true });
    })().catch(() => sendResponse({ ok: false }));
    return true;
  }

  // Результат автопоиска из вкладки менеджера (cloudpbx.js); sender.tab.id — чтобы
  // закрыть созданную нами вкладку после чтения выдачи
  if (request.action === 'cloudPbxTabResult') {
    cloudPbxOnTabResult(request, sender && sender.tab ? sender.tab.id : null);
    sendResponse({ status: 'ok' });
    return true;
  }

  if (request.action === 'openCallsWindow') {
    chrome.windows.create({
      url: chrome.runtime.getURL('calls.html'),
      type: 'popup',
      width: 960,
      height: 760
    });
    sendResponse({ status: 'ok' });
    return true;
  }

  // Заполнение заявки из отдельного окна calls.html: пересылаем команду в вкладку ТТМ
  // (предпочитаем вкладку с этим тикетом, иначе любую открытую карточку ТТМ)
  if (request.action === 'fillCallFromWindow') {
    const ticket = String(request.ticket || '').trim();
    chrome.tabs.query({ url: TTM_TAB_PATTERNS }, (tabs) => {
      const editTabs = tabs.filter(t => /editticket/.test(t.url || ''));
      let target = ticket ? editTabs.find(t => (t.url || '').includes('id=' + ticket)) : null;
      if (!target) target = editTabs[0] || tabs[0];
      if (!target) { sendResponse({ ok: false, problems: ['Нет открытой вкладки ТТМ — открой тикет'] }); return; }
      chrome.tabs.sendMessage(target.id, request, { frameId: 0 }, (resp) => {
        if (chrome.runtime.lastError || !resp) sendResponse({ ok: false, problems: ['Вкладка ТТМ не ответила — обнови страницу ТТМ (F5)'] });
        else sendResponse(resp);
      });
    });
    return true;
  }

  if (request.action === 'forceRefresh') {
    // Кнопка "Обновить" в панели теперь дёргает не только скан текущей страницы (это делает
    // сам content.js), но и полный фоновый API-опрос по ВСЕМ избранным тикетам сразу,
    // не дожидаясь расписания alarm (раз в минуту) - самое полезное, что может делать эта кнопка
    checkForNewTasksViaApi()
      .then(() => sendResponse({ status: 'ok' }))
      .catch((err) => sendResponse({ status: 'error', error: err.message }));
    return true; // ответ асинхронный
  }

  if (request.action === 'lookupRegion') {
    const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=ru&limit=1&q=${encodeURIComponent(request.query || '')}`;
    fetch(url, { headers: { 'Accept-Language': 'ru' } })
      .then(res => res.json())
      .then(results => {
        const addr = results && results[0] && results[0].address;
        const region = addr && (addr.state || addr.region);
        sendResponse({ region: region || null });
      })
      .catch((err) => {
        console.warn('[TTM Background] ⚠️ Геокодер недоступен:', err.message);
        sendResponse({ region: null, error: err.message });
      });
    return true; // ответ асинхронный
  }

  // Подсказки-исправления адреса через Яндекс suggest-geo (без API-ключа): узнаёт улицу
  // даже с опечаткой («Щилковское» → «Щёлковское»). Ответ — JSONP suggest.apply([...])
  if (request.action === 'suggestAddress') {
    const q = String(request.query || '').trim();
    if (q.length < 5) { sendResponse({ suggestions: [] }); return true; }
    const url = 'https://suggest-maps.yandex.ru/suggest-geo?part=' + encodeURIComponent(q)
      + '&lang=ru_RU&search_type=all&origin=maps';
    fetchPhoneTimeout(url, { headers: { 'Accept-Language': 'ru' } }, 8000)
      .then(res => res.text())
      .then(text => sendResponse({ suggestions: parseYandexSuggest(text) }))
      .catch(() => sendResponse({ suggestions: [] }));
    return true;
  }

  if (request.action === "authToken" && request.token) {
    const isNewToken = request.token !== cachedAuthToken;
    cachedAuthToken = request.token;
    cachedTokenExpiresAt = decodeJwtExpiry(request.token);
    tokenWarningSentAt = null; // новый токен — сбрасываем флаг предупреждения об истечении
    tokenIssueNotifiedAt = null; // и флаг уведомления о реальном отказе тоже

    chrome.storage.local.set({
      ttmAuthToken: request.token,
      ttmAuthTokenExpiresAt: cachedTokenExpiresAt
    });

    if (isNewToken) {
      console.log('[TTM Background] 🔑 Получен новый токен авторизации от вкладки');
      if (AUTO_CHECK_ENABLED) checkForNewTasksViaApi();
    }
    sendResponse({ status: "ok" });
    return true;
  }

  if (request.action === "forceCheck") {
    console.log('[TTM Background] 🔁 Принудительная проверка по запросу из попапа');
    checkForNewTasksViaApi()
      .then(() => sendResponse({ status: "ok" }))
      .catch((err) => sendResponse({ status: "error", error: err.message }));
    return true; // ответ асинхронный
  }

  if (request.action === "searchUsers") {
    searchTtmUsers(request.query)
      .then(results => sendResponse({ status: "ok", results }))
      .catch(err => sendResponse({ status: "error", message: err.message }));
    return true; // ответ асинхронный
  }

  if (request.action === 'optimizerSetEnabled') {
    chrome.storage.local.set({ optimizerEnabled: !!request.enabled }, () => {
      ensureOptimizerAlarm();
      sendResponse({ status: 'ok' });
    });
    return true;
  }
  if (request.action === 'optimizerSaveSettings') {
    chrome.storage.local.set({
      optimizerIdleMinutes: Number(request.idleMinutes) || 30,
      optimizerWhitelist: Array.isArray(request.whitelist) ? request.whitelist : []
    }, () => sendResponse({ status: 'ok' }));
    return true;
  }
  if (request.action === 'optimizerRunNow') {
    runOptimizerSweep()
      .then(sendResponse)
      .catch(err => sendResponse({ status: 'error', message: err.message }));
    return true;
  }
  if (request.action === 'optimizerFindDuplicates') {
    optimizerFindDuplicates()
      .then(groups => sendResponse({ groups }))
      .catch(() => sendResponse({ groups: [] }));
    return true;
  }
  if (request.action === 'optimizerCloseTabs') {
    const ids = (request.tabIds || []).filter(id => typeof id === 'number');
    chrome.tabs.remove(ids)
      .then(() => sendResponse({ status: 'ok' }))
      .catch(err => sendResponse({ status: 'error', message: err.message }));
    return true;
  }

  if (request.action === "dataUpdated") {
    // content script уже сам записал изменения в общий журнал (chrome.storage) —
    // здесь только обновляем бейдж иконки и показываем уведомление по присланным событиям
    const events = request.events || [];
    console.log(`[TTM Background] 📊 DOM: получено событий: ${events.length}`);

    chrome.storage.local.get({ unreadCount: 0 }, (data) => {
      updateBadgeFromUnread(data.unreadCount || 0);
    });

    if (events.length) {
      if (BATCH_NOTIFICATIONS_ENABLED) {
        dedupeAlertEvents(events, (fresh) => {
          if (fresh.length) queueBatchEvents(fresh);
        });
      } else {
        dispatchAlerts(events);
      }
    }
  }

  sendResponse({ status: "ok" });
  return true;
}
