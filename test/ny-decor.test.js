// Регрессия v2.50.0: новогоднее оформление (снег + гирлянда + 🎄) в панели и окне «Звонки».
// Сезон по умолчанию 1 дек — 15 янв, флаг nyDecor ('on'/'off') перебивает сезон;
// переключатели: настройка панели cf-ny-decor и кнопка ny-toggle в шапке окна.
// Запуск: node test/ny-decor.test.js
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const shared = fs.readFileSync(path.join(root, 'shared.js'), 'utf8');
const content = fs.readFileSync(path.join(root, 'content.js'), 'utf8');
const callsJs = fs.readFileSync(path.join(root, 'calls.js'), 'utf8');
const callsHtml = fs.readFileSync(path.join(root, 'calls.html'), 'utf8');

let failed = 0;
function check(name, ok) {
  console.log((ok ? 'PASS' : 'FAIL') + ' — ' + name);
  if (!ok) failed++;
}

const nySrc = shared.slice(shared.indexOf('// ============ Новогоднее оформление'), shared.indexOf('const TTM_CHANGELOG'));
check('блок оформления найден в shared.js', nySrc.length > 0);
const ny = new Function(nySrc + '\nreturn { callsNySeason, callsNyEnabled, callsNyGreeting, callsNyCountdown };')();

// Сезон: 1 дек — 15 янв включительно
check('сезон: 1 дек включён', ny.callsNySeason(new Date(2026, 11, 1)) === true);
check('сезон: 31 дек включён', ny.callsNySeason(new Date(2026, 11, 31)) === true);
check('сезон: 15 янв включён', ny.callsNySeason(new Date(2027, 0, 15)) === true);
check('сезон: 16 янв выключен', ny.callsNySeason(new Date(2027, 0, 16)) === false);
check('сезон: летом выключен', ny.callsNySeason(new Date(2027, 6, 1)) === false);

// Флаг перебивает сезон в обе стороны
check('флаг on включает летом', ny.callsNyEnabled('on', new Date(2027, 6, 1)) === true);
check('флаг off выключает в сезон', ny.callsNyEnabled('off', new Date(2026, 11, 24)) === false);
check('без флага в сезон включено', ny.callsNyEnabled(null, new Date(2026, 11, 24)) === true);
check('без флага летом выключено', ny.callsNyEnabled(null, new Date(2027, 6, 1)) === false);

// Поздравление: до НГ — «С наступающим», после — «С Новым»
check('поздравление в дек: С наступающим 2027', ny.callsNyGreeting(new Date(2026, 11, 24)) === 'С наступающим 2027 годом!');
check('поздравление в янв: С Новым 2027', ny.callsNyGreeting(new Date(2027, 0, 1)) === 'С Новым 2027 годом!');

// Оформление: один style на документ, снег и гирлянда снимаются при on=false
check('CSS вставляется один раз (guard по id)', nySrc.includes("doc.getElementById('ttm-ny-css')"));
check('снег и гирлянда удаляются перед применением', nySrc.includes("root.querySelectorAll('.ttm-ny-snow').forEach(el => el.remove())") && nySrc.includes("header.querySelectorAll('.ttm-ny-garland').forEach(el => el.remove())"));
check('оформление не кликабельно (pointer-events:none)', nySrc.includes('pointer-events:none'));

// Панель: настройка + применение + синхронизация между вкладками
check('панель: переключатель cf-ny-decor в настройках', content.includes('id="cf-ny-decor"'));
check('панель: флаг пишется как on/off', content.includes("chrome.storage.local.set({ nyDecor: nyCb.checked ? 'on' : 'off' })"));
check('панель: callsApplyNyDecor вызывается при создании панели', content.includes('document.body.appendChild(panel);\n  callsApplyNyDecor();'));
check('панель: 🎄 в шапке и поздравление в title', content.includes("icon.textContent = on ? '🎄' : '📞'") && content.includes('callsNyGreeting()'));
check('панель: перерисовка по storage.onChanged', content.includes('changes.nyDecor) { callsApplyNyDecor(); ttmNyWidgetRender(); }'));

// Отсчёт до НГ (v2.51.0): чистая функция callsNyCountdown
const c1 = ny.callsNyCountdown(new Date(2026, 11, 24, 12, 0, 0));
check('отсчёт в дек: mode count и год 2027', c1.mode === 'count' && c1.year === 2027);
check('отсчёт: 24 дек 12:00 → 7 дней 12 часов 0 минут', c1.d === 7 && c1.h === 12 && c1.m === 0 && c1.s === 0);
const c2 = ny.callsNyCountdown(new Date(2026, 11, 31, 23, 59, 59));
check('отсчёт: 31 дек 23:59:59 → 0 дней 0 часов 0 минут 1 секунда', c2.d === 0 && c2.h === 0 && c2.m === 0 && c2.s === 1);
const c3 = ny.callsNyCountdown(new Date(2027, 0, 1));
check('1 янв: режим greet с годом 2027', c3.mode === 'greet' && c3.year === 2027);
const c4 = ny.callsNyCountdown(new Date(2027, 0, 15, 23, 0, 0));
check('15 янв: ещё greet', c4.mode === 'greet');

// Виджет поверх ТТМ: лёгкий (тик 1 с, пауза в скрытой вкладке и в свёрнутом виде)
check('виджет: тик раз в секунду', content.includes('setInterval(ttmNyWidgetTick, 1000)'));
check('виджет: не тикает в скрытой вкладке и свёрнутым', content.includes('if (!w || document.hidden || w.classList.contains(\'collapsed\')) return;'));
check('виджет: пишет только изменившиеся цифры', content.includes("if (el && el.textContent !== t) el.textContent = t;"));
check('виджет: ниже панелей (z-index 999990)', shared.includes('#ttm-ny-widget{position:fixed;top:70px;right:16px;width:560px;max-width:calc(100vw - 32px);z-index:999990;'));
check('виджет: сворачивание хранится в nyWidgetCollapsed', content.includes('chrome.storage.local.set({ nyWidgetCollapsed: collapsed })'));
check('виджет: следует флагу nyDecor', content.includes('changes.nyDecor) { callsApplyNyDecor(); ttmNyWidgetRender(); }'));
check('виджет: гирлянда — статичный SVG, мигание только opacity', shared.includes('@keyframes ttm-ny-bulbblink{from{opacity:.45;}to{opacity:1;}}') && content.includes('<svg class="ttm-ny-wire" viewBox="0 0 560 64"'));

// Окно: кнопка в шапке, снег fixed, синхронизация
check('окно: кнопка ny-toggle в шапке', callsHtml.includes('id="ny-toggle"'));
check('окно: стиль выключенной кнопки', callsHtml.includes('#ny-toggle.off'));
check('окно: callsNyRender со снегом fixed', callsJs.includes('callsNyApply(document.body, document.querySelector(\'.top-header\'), on, true)'));
check('окно: клик по 🎄 переключает флаг', callsJs.includes("chrome.storage.local.set({ nyDecor: callsNyEnabled(d.nyDecor) ? 'off' : 'on' })"));
check('окно: перерисовка по storage.onChanged', callsJs.includes('changes.nyDecor) callsNyRender();'));

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);