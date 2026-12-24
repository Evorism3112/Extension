// Регрессия v2.48.0: отдельное окно calls.html стало полноценным как панель — мастер на
// 4 шага (заполнение только на шаге 4) и кнопки «Заполнить Звонок/почта» (команда шлётся
// в вкладку ТТМ через фон). Проверка по исходнику. Запуск: node test/calls-window-full.test.js
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'calls.html'), 'utf8');
const calls = fs.readFileSync(path.join(__dirname, '..', 'calls.js'), 'utf8');
const content = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const bg = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

// Мастер в окне
check('окно: переключатель Шаги/Форма', html.includes('id="wz-toggle"'));
check('окно: 4 шага в прогрессе', html.includes('data-go="4"') && html.includes('4 · Подтверждение'));
check('окно: навигация назад/далее', html.includes('id="wz-back"') && html.includes('id="wz-next"'));
check('окно: логика мастера (wzInit/wzTag/wzGo)', calls.includes('function wzInit') && calls.includes('function wzTag') && calls.includes('function wzGo'));
check('окно: предел шагов = 4', calls.includes('Math.max(1, Math.min(4, Number(n) || 1))'));
check('окно: поля помечены шагами (1/2/3)', calls.includes("'f-name': 1") && calls.includes("'f-address': 2") && calls.includes("'f-schedule': 3"));
check('окно: предпросмотр и кнопки заполнения — шаг 4', calls.includes("if (pv) pv.dataset.wz = 4") && calls.includes("['btn-fill-call', 'btn-fill-email'].forEach"));
check('окно: заполнение блокируется раньше шага 4', calls.includes('callsWizardOn() && wzStep < 4'));

// Кнопки заполнения из окна → вкладка ТТМ
check('окно: кнопки Заполнить Звонок/почта', html.includes('id="btn-fill-call"') && html.includes('id="btn-fill-email"'));
check('окно: fillFromWindow шлёт fillCallFromWindow', calls.includes("action: 'fillCallFromWindow'") && calls.includes('function fillFromWindow'));
check('окно: кнопки привязаны к fillFromWindow', calls.includes("fillFromWindow('Телефон')") && calls.includes("fillFromWindow('E-mail')"));
check('фон: пересылает fillCallFromWindow в вкладку ТТМ', bg.includes("request.action === 'fillCallFromWindow'") && bg.includes('chrome.tabs.sendMessage(target.id, request'));
check('ТТМ: обработчик fillCallFromWindow заполняет куратора/канал/комментарий', content.includes("msg.action !== 'fillCallFromWindow'") && content.includes('ttmFillCuratorAndUnit()'));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);