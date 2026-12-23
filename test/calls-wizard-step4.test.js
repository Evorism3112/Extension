// Регрессия v2.46.0: мастер звонка стал 4-шаговым (1 Кто звонит → 2 Проблема → 3 Контакты →
// 4 Подтверждение). Заполнение заявки («Заполнить Звонок»/«почта», Ctrl+Enter, F2) активно
// ТОЛЬКО на шаге 4 — защита от случайного клика во время звонка на контактах или раньше.
// Проверка по исходнику. Запуск: node test/calls-wizard-step4.test.js
const fs = require('fs');
const path = require('path');
const content = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

check('4-й шаг «Подтверждение» в прогрессе', content.includes('data-go="4"><i></i><span>4 · Подтверждение</span>'));
check('CSS: на шаге 4 видно только data-wz="4"', content.includes('[data-step="4"] [data-wz]:not([data-wz="4"]){display:none !important}'));
check('кнопки заполнения перенесены на шаг 4', content.includes('<div class="ttm-calls-btnrow ttm-calls-hide-entry" data-wz="4">'));
check('предпросмотр комментария на шаге 4', content.includes('id="cf-preview-card" data-wz="4"'));
check('блок готовности на шаге 4', content.includes('id="cf-ready" data-wz="4"'));
check('предел шагов мастера = 4', content.includes('Math.max(1, Math.min(4, Number(step) || 1))'));
check('Enter не переключает дальше шага 4', content.includes('if (Number(panel.dataset.step || 1) >= 4) return;'));
check('«Далее» скрыто на шаге 4 (последний)', content.includes('#ttm-calls-panel[data-step="4"] #cf-wz-next{display:none}'));

// Защита заполнения: только шаг 4 в режиме мастера
const fStart = content.indexOf('async function callsFillCuratorAndComment');
const fBody = content.slice(fStart, fStart + 900);
check('заполнение блокируется раньше шага 4 в мастере', fBody.includes('callsIsWizard()') && fBody.includes("Number(fillPanel.dataset.step || 1) < 4") && fBody.includes('шаге 4 «Подтверждение»'));
check('шаблон «Вход» не блокируется', fBody.includes("fillPanel.dataset.template !== 'entry'"));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);