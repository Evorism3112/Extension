// Регрессия v2.34.3: «Обращение клиента» (F2 1 1) проставляет «Результат» = «Завершить задание»
// в созданном «Запросе клиента». Проверка по исходнику, без зависимостей.
// Запуск: node test/client-request-result.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

const start = src.indexOf('async function ttmMacroClientRequestFillInner');
const end = src.indexOf('// ---------- Форма создания тикета');
const body = src.slice(start, end);

check('макрос обращения передаёт resultOption', body.includes("resultOption: 'Завершить задание'"));
check('поиск варианта тоже «Завершить задание»', body.includes("resultSearchText: 'Завершить задание'"));
check('старый resultOption: null убран', !body.includes('resultOption: null'));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
