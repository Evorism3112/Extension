// Регрессия v2.50.0/v2.52.0: новогоднее оформление (снег + гирлянда + 🎄) в панели и окне
// «Звонки» + снег и гирлянда поверх всего ТТМ (без карточки с надписью и отсчётом).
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
const ny = new Function(nySrc + '\nreturn { callsNySeason, callsNyEnabled, callsNyGreeting, callsNyDaysWord, callsNyDaysText, callsNySnowCount };')();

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
check('снег падает только transform (композитор, без layout)', nySrc.includes('@keyframes ttm-ny-fall{0%{transform:translate3d(0,-40px,0)') && !nySrc.includes('0%{top:-6%'));
check('дальность падения --drop задаётся на контейнер', nySrc.includes("snow.style.setProperty('--drop', opts.fixed ? '110vh' : (root.clientHeight + 60) + 'px')"));
check('мигание гирлянды — только opacity', nySrc.includes('@keyframes ttm-ny-blink{from{opacity:.35;}to{opacity:1;}}'));
check('в shared нет интервалов/наблюдателей/rAF', !/setInterval|MutationObserver|requestAnimationFrame/.test(nySrc));

// Панель: настройка + применение + синхронизация между вкладками
check('панель: переключатель cf-ny-decor в настройках', content.includes('id="cf-ny-decor"'));
check('панель: флаг пишется как on/off', content.includes("chrome.storage.local.set({ nyDecor: e.target.checked ? 'on' : 'off' })"));
check('панель: callsApplyNyDecor вызывается при создании панели', content.includes('document.body.appendChild(panel);\n  callsApplyNyDecor();'));
check('панель: 🎄 в шапке и поздравление в title', content.includes("icon.textContent = on ? '🎄' : '📞'") && content.includes('callsNyGreeting()'));
check('панель: перерисовка по storage.onChanged (мастер+подтумблеры)', content.includes('changes.nyDecor || changes.nySnow || changes.nyGarland || changes.nyFrame || changes.nyBanner || changes.nySnowCount') && content.includes('ttmNyPageDecor(true);') && content.includes('callsNySyncSettings();'));

// Текст плашки: склонение дней и остаток до НГ (v2.54.0)
check('склонение: 1 день, 2 дня, 5 дней', ny.callsNyDaysWord(1) === 'день' && ny.callsNyDaysWord(2) === 'дня' && ny.callsNyDaysWord(5) === 'дней');
check('склонение: 11 дней, 21 день, 22 дня, 111 дней', ny.callsNyDaysWord(11) === 'дней' && ny.callsNyDaysWord(21) === 'день' && ny.callsNyDaysWord(22) === 'дня' && ny.callsNyDaysWord(111) === 'дней');
check('плашка: 31 дек 23:00 → остался 1 день', ny.callsNyDaysText(new Date(2026, 11, 31, 23, 0, 0)) === 'До Нового года осталось 1 день');
check('плашка: 24 дек 12:00 → 8 дней (ceil)', ny.callsNyDaysText(new Date(2026, 11, 24, 12, 0, 0)) === 'До Нового года осталось 8 дней');
check('плашка: 1 янв → поздравление', ny.callsNyDaysText(new Date(2027, 0, 1)) === 'С Новым 2027 годом!');

// v2.52.0: карточки с надписью и отсчётом больше нет — только снег и гирлянда поверх ТТМ
check('отсчёт и карточка удалены из shared', !shared.includes('function callsNyCountdown') && !shared.includes('.ttm-ny-card'));
check('виджет с надписью удалён из content', !content.includes('ttm-ny-widget') && !content.includes('ttmNyWidgetTick'));
check('никаких интервалов у оформления', !content.includes('setInterval(ttmNyWidgetTick') && !content.includes('nyWidgetCollapsed'));

// Снег поверх всего ТТМ + гирлянда по верхней кромке, лёгкие
check('снег на весь viewport (fixed)', content.includes('callsNyApply(host, null, { on: true, fixed: true, count: snowN, snow: d.nySnow })'));
// Интенсивность снега (v2.55.0): ползунок 6–60, жёсткий кап в коде
check('кап интенсивности: 0→6, 999→60, 18→18, 36→36', ny.callsNySnowCount(0) === 6 && ny.callsNySnowCount(999) === 60 && ny.callsNySnowCount(18) === 18 && ny.callsNySnowCount('36') === 36);
check('кап: мусор→18 по умолчанию', ny.callsNySnowCount(undefined) === 18 && ny.callsNySnowCount('abc') === 18);
check('callsNyApply ограничивает count через callsNySnowCount', nySrc.includes('for (let i = 0; i < callsNySnowCount(opts.count); i++)'));
// v2.56.0: мастер темы + отдельные тумблеры функций
check('мастер выключает всё оформление', nySrc.includes('if (!on) return;'));
check('подфлаги гасят только своё (снег/гирлянда)', nySrc.includes('if (opts.snow !== false)') && nySrc.includes('if (header && opts.garland !== false)'));
check('панель: отдельные тумблеры снег/гирлянда/рамка/плашка', content.includes("{ key: 'nySnow'") && content.includes("{ key: 'nyGarland'") && content.includes("{ key: 'nyFrame'") && content.includes("{ key: 'nyBanner'") && content.includes('data-ny-key="${it.key}"'));
check('меню 🎨: те же подтумблеры', content.includes('data-ny-key="nySnow"') && content.includes('data-ny-key="nyGarland"') && content.includes('data-ny-key="nyFrame"') && content.includes('data-ny-key="nyBanner"'));
check('рамка и плашка строятся по своим флагам', content.includes('d.nyFrame !== false ?') && content.includes('d.nyBanner !== false ?'));
check('окно уважает nySnow/nyGarland', callsJs.includes('snow: d.nySnow, garland: d.nyGarland'));
check('ползунки 6–60 в меню страницы и настройках панели', content.includes('id="ttm-ny-snow-range" min="6" max="60"') && content.includes('id="cf-ny-snow" min="6" max="60"'));
check('запись nySnowCount тоже через кап', content.includes('chrome.storage.local.set({ nySnowCount: callsNySnowCount(snowRange.value) })'));
check('интенсивность синхронизируется: панель+страница+окно', content.includes('changes.nySnowCount') && callsJs.includes('changes.nySnowCount)) callsNyRender();'));
check('пересборка страницы сохраняет открытое меню 🎨', content.includes('function ttmNyPageDecor(preserveMenuOpen)') && content.includes("if (wasOpen) menu.classList.add('open');"));
check('гирлянда сверху удалена (v2.53.0)', !shared.includes('.ttm-ny-wire') && !content.includes('ttmNyGarlandSvg') && !content.includes('ttmNyPageResize'));
check('неоновая рамка по всем сторонам, не кликается', shared.includes('#ttm-ny-frame{position:fixed;inset:0;pointer-events:none;z-index:71;'));
check('гусь удалён (v2.54.0)', !content.includes('ttmNyGooseSvg') && !shared.includes('ttm-ny-goose'));
check('белая плашка сверху с надписью', shared.includes('#ttm-ny-banner .ttm-ny-banner-card{pointer-events:auto;background:#f5f7fa;') && content.includes('id="ttm-ny-banner-text"'));
check('плашка задвигается вверх за ручку', shared.includes('#ttm-ny-banner.up{transform:translate(-50%,calc(-100% + 20px));}') && content.includes("handle.textContent = up ? '▼' : '▲';"));
check('состояние плашки хранится в nyBannerUp', content.includes('chrome.storage.local.set({ nyBannerUp: up })') && content.includes('changes.nyBannerUp'));
check('дни пересчитываются при возврате во вкладку, без интервала', content.includes("window.addEventListener('focus', ttmNyBannerUpdate)") && content.includes("document.addEventListener('visibilitychange', ttmNyBannerUpdate)") && !content.includes('setInterval(ttmNyBannerUpdate'));
check('меню цвета 🎨 и флаг nyNeonColor', content.includes('TTM_NY_NEON') && content.includes('ttm-ny-color-menu') && content.includes('chrome.storage.local.set({ nyNeonColor: b.getAttribute(\'data-c\') })'));
check('цвет рамки синхронизируется через storage', content.includes('changes.nyNeonColor) ttmNySetColor('));
check('оформление страницы следует мастеру и подтумблерам', content.includes('ttmNyPageDecor(true);'));

// Окно: кнопка в шапке, снег fixed, синхронизация
check('окно: кнопка ny-toggle в шапке', callsHtml.includes('id="ny-toggle"'));
check('окно: стиль выключенной кнопки', callsHtml.includes('#ny-toggle.off'));
check('окно: callsNyRender со снегом fixed', callsJs.includes('callsNyApply(document.body, document.querySelector(\'.top-header\'), { on, fixed: true, count: d.nySnowCount, snow: d.nySnow, garland: d.nyGarland })'));
check('окно: клик по 🎄 переключает флаг', callsJs.includes("chrome.storage.local.set({ nyDecor: callsNyEnabled(d.nyDecor) ? 'off' : 'on' })"));
check('окно: перерисовка по storage.onChanged', callsJs.includes('changes.nyDecor || changes.nySnow || changes.nyGarland || changes.nySnowCount)) callsNyRender();'));

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);