// Регрессия v2.41.0: контактные номера в «Звонках» (панель и calls.html) показывают
// оператора связи при наведении — тем же механизмом, что теги «Проблемного номера».
// Проверка по исходнику, без зависимостей. Запуск: node test/phone-operator-hover.test.js
const fs = require('fs');
const path = require('path');
const shared = fs.readFileSync(path.join(__dirname, '..', 'shared.js'), 'utf8');
const content = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const calls = fs.readFileSync(path.join(__dirname, '..', 'calls.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

const start = shared.indexOf('function ttmWirePhoneOperatorHover');
const end = shared.indexOf('// Теги телефонов');
const body = shared.slice(start, end);
check('хелпер наведения на поле номера существует', start !== -1 && end > start);
check('повторное навешивание исключено', body.includes('dataset.ttmPhoneHover'));
check('оператор берётся тем же путём, что у тегов (ttmPhoneOperatorHover)', body.includes('ttmPhoneOperatorHover({ value: inputEl.value.trim() })'));
check('запрос только по полному номеру (10–11 цифр)', body.includes('digits.length < 10 || digits.length > 11'));
check('задержка против случайного наведения + токен от устаревших ответов', body.includes('}, 250);') && body.includes('ttmTagTipToken'));
check('уход мыши скрывает подсказку', body.includes("addEventListener('mouseleave', () => ttmTagTipHide())"));
check('стили всплывашки подключаются', body.includes('ttmEnsureIdTagsStyle()'));

check('панель: наведение навешано на cf-phone1/2/3', content.includes("['cf-phone1', 'cf-phone2', 'cf-phone3'].forEach(id => ttmWirePhoneOperatorHover(document.getElementById(id)))"));
check('окно calls.html: наведение навешано на f-phone1/2/3', calls.includes("['f-phone1', 'f-phone2', 'f-phone3'].forEach(id => ttmWirePhoneOperatorHover(document.getElementById(id)))"));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);