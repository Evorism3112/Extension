// Регрессия v2.35.0: меню F2 → 1 = ровно 1 Закрытие, 2 Автоподтверждение, 3 Клиент не отвечает;
// «Обращение клиента» и «Повторное обращение» из группы убраны. Проверка по исходнику.
// Запуск: node test/f2-menu-list.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

const start = src.indexOf('const TTM_MACRO_GROUPS');
const end = src.indexOf("name: '📝 Заполнить в ТТМ'");
const group1 = src.slice(start, end);

const names = [...group1.matchAll(/\{ name: '([^']+)'/g)].map(m => m[1]);
// v2.60.17: четвёртый пункт — «Согласовать ожидание» (три результата одним пунктом)
check('четыре пункта', names.length === 4);
check('1 — Закрытие', /Закрытие/.test(names[0] || ''));
check('2 — Автоподтверждение', /Автоподтверждение/.test(names[1] || ''));
check('3 — Клиент не отвечает', /Клиент не отвечает/.test(names[2] || ''));
check('4 — Согласовать ожидание', /Согласовать ожидание/.test(names[3] || ''));
check('обращения клиента в группе нет', !group1.includes('Обращение клиента'));
check('повторного обращения в группе нет', !group1.includes('Повторное обращение'));
check('макрос автоподтверждения существует', src.includes('async function ttmMacroAutoConfirm'));
// v2.59.0: фраза автоподтверждения по телефону — «клиент не берет длительное время»,
// по почте — только текст письма; результат «Автоподтверждение клиентом»
check('автоподтверждение = сценарий закрытия с фразой «клиент не берет длительное время»',
  src.includes("phrase: 'клиент не берет длительное время'") && src.includes('async function ttmMacroConfirmClosure(opts = {})'));
check('закрытие по умолчанию со своей фразой', src.includes("opts.phrase || 'согласовано закрытие заявки'"));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
