// Тест пути статусов задания (ttmStatusPathNext): цепочка КНО → Н/О → Согласование →
// Ожидание → Ожидание клиента → КНО (замкнутая); чужие типы не в цепочке.
// Запуск: node test/status-path.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const start = src.indexOf('const TTM_STATUS_PATH');
const end = src.indexOf('function ensureStatusPathButtons');
eval(src.slice(start, end));

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };
const next = (t) => { const n = ttmStatusPathNext(t); return n ? n.key : null; };

check('КНО → Н/О', next('КНО') === 'Н/О');
check('Клиент Н/О → Согласование', next('Клиент Н/О') === 'Согласование');
check('Клиент не отвечает → Согласование', next('Клиент не отвечает') === 'Согласование');
check('Согласование → Ожидание', next('Согласование') === 'Ожидание');
check('Ожидание → Ожидание клиента', next('Ожидание') === 'Ожидание клиента');
check('Ожидание клиента → КНО (замкнутая)', next('Ожидание клиента') === 'КНО');
check('регистр не важен', next('согласование') === 'Ожидание');
check('Ожидание провайдера → вход через КНО', next('Ожидание провайдера') === 'КНО');
check('Ожидание ГП/ПР → вход через КНО', next('Ожидание ГП/ПР') === 'КНО');
check('Диагностика → вход через КНО', next('Диагностика') === 'КНО');
check('Подтверждение клиентом → вход через КНО', next('Подтверждение клиентом') === 'КНО');
check('пусто — кнопки нет', next('') === null && next(null) === null);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
