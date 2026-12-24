// Регрессия v2.36.0: выезжающий язычок 📞/🔔/⚙ у правого края экрана.
// После обновления сайта кнопки в тулбаре тикета пропали (селекторы .toolbar-row /
// .quick-access__button-list не находятся) — язычок должен работать независимо от них:
// жить в document.body; с v2.55.1 панели открываются ТОЛЬКО кликом по кнопке
// (повторный клик — закрыть), наведение лишь выдвигает меню. Проверка по исходнику.
// Запуск: node test/edge-launcher.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const shared = fs.readFileSync(path.join(__dirname, '..', 'shared.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

const start = src.indexOf('// ============ Выезжающий язычок у края экрана');
const end = src.indexOf('function ensureFavoriteToolbarButton');
const body = src.slice(start, end);
check('блок язычка существует', start !== -1 && end > start);

// Флаг функции + тумблер в настройках
check('флаг edgeLauncher в DEFAULT_FEATURE_FLAGS', /edgeLauncher:\s*true/.test(src));
check('тумблер edgeLauncher в настройках (FEATURE_ITEMS_META)', src.includes("{ key: 'edgeLauncher'"));
check('выключение флага убирает язычок', src.includes("document.getElementById('ttm-edge-launcher')?.remove()"));

// Независимость от шапки ТТМ
const ensureStart = body.indexOf('function ensureEdgeLauncher');
const ensureBody = body.slice(ensureStart, body.indexOf('function updateToolbarBellBadge'));
check('язычок создаётся только в главном фрейме на ТТМ', ensureBody.includes('!IS_TOP_FRAME || !isTtmSite() || !FEATURE_FLAGS.edgeLauncher'));
check('язычок живёт в document.body (не в тулбаре сайта)', ensureBody.includes('document.body.appendChild(launcher)'));
check('создание не зависит от селекторов шапки (.toolbar-row / .quick-access)', !ensureBody.includes('.toolbar-row') && !ensureBody.includes('.quick-access'));
check('повторный вызов не плодит дубликаты', ensureBody.includes("if (document.getElementById('ttm-edge-launcher')) return"));
check('три кнопки: звонки, уведомления, настройки', body.includes("kind: 'calls'") && body.includes("kind: 'notif'") && body.includes("kind: 'settings'"));

// v2.55.1: панели открываются только кликом; наведение выдвигает меню, но не трогает панели
check('наведение на язычок только выдвигает меню', ensureBody.includes("launcher.addEventListener('mouseenter', () => launcher.classList.add('expanded'));"));
check('у кнопок язычка нет открытия по наведению', !ensureBody.includes("btn.addEventListener('mouseenter'"));
check('клик по кнопке переключает панель', ensureBody.includes('edgeOpenPanel(kind);'));
check('edgeOpenPanel — простое переключение active', body.includes("edgeSetPanelActive(panel, kind, !panel.classList.contains('active'));"));
check('уход мыши с язычка сворачивает меню, но не панели', !ensureBody.includes('edgeScheduleClose'));
check('hover-механизм удалён (таймеры/наблюдатели/отметки)', !body.includes('edgeHoverTimer') && !body.includes('edgeWatchPanel') && !body.includes('edgePanelWatchers') && !body.includes('edgeHover'));

// Владение панелью звонков между вкладками — как у тулбарной кнопки
const setActive = body.slice(body.indexOf('function edgeSetPanelActive'), body.indexOf('// Панели открываются ТОЛЬКО кликом'));
check('открытие звонков отмечает владение (callsPanelOwner)', setActive.includes('chrome.storage.local.set({ callsPanelOwner: CALLS_INSTANCE_ID })'));
check('закрытие звонков снимает владение', setActive.includes("chrome.storage.local.remove('callsPanelOwner')"));

// Интеграция
check('refreshToolbarButtons пересоздаёт язычок', /function refreshToolbarButtons\(\)[\s\S]{0,400}ensureEdgeLauncher\(\)/.test(src));
check('init создаёт язычок сразу', /function init\(\)[\s\S]{0,600}ensureEdgeLauncher\(\)/.test(src));
check('клик по язычку не считается «кликом мимо» панелей', src.includes("closest('#ttm-mock-switcher, #ttm-edge-launcher,"));
check('язычок исключён из поиска полей комментария (TTM_OWN_UI_SEL)', /TTM_OWN_UI_SEL = '[^']*#ttm-edge-launcher/.test(src));
check('счётчик непрочитанных обновляется и на язычке', /function updateToolbarBellBadge[\s\S]{0,700}ttm-edge-bell-badge/.test(src));

// Перемещение язычка (v2.36.0)
check('язычок перетаскивается за полоску (mousedown на tab)', ensureBody.includes("tab.addEventListener('mousedown'"));
check('позиция и край запоминаются (edgeLauncherPos)', ensureBody.includes('chrome.storage.local.set({ edgeLauncherPos: { side, top } })'));
check('сохранённая позиция восстанавливается', ensureBody.includes('chrome.storage.local.get({ edgeLauncherPos: null }'));
check('утащить за середину экрана — другой край (left)', ensureBody.includes("ev.clientX < window.innerWidth / 2 ? 'left' : 'right'"));
check('двойной клик — сброс в центр правого края', ensureBody.includes("tab.addEventListener('dblclick'") && ensureBody.includes("chrome.storage.local.remove('edgeLauncherPos')"));
check('во время перетаскивания язычок не сворачивается', ensureBody.includes('if (edgeDragging) return'));

// Версия и «Что нового» (язычок вышел в 2.37.0 — версия не должна быть ниже релиза)
check('версия манифеста не ниже 2.37.0', manifest.version.localeCompare('2.37.0', undefined, { numeric: true }) >= 0);
check('записи 2.36.0 и 2.37.0 в TTM_CHANGELOG', shared.includes("{ v: '2.36.0'") && shared.includes("{ v: '2.37.0'"));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
