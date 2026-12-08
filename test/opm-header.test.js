// Тест подписей разделов окна ОПМ (ttmOpmApplyHeader): заголовок перед комментарием,
// разделитель ------------------------- между «Запрос ОПМ» и «Ответ ОПМ».
// Запуск: node test/opm-header.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const start = src.indexOf('const TTM_OPM_SEPARATOR');
const end = src.indexOf('function ttmCardIsWaitingProvider');
eval(src.slice(start, end));

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

const SEP = '-------------------------';

check('пустое поле → заголовок', ttmOpmApplyHeader('', 'Запрос ОПМ') === 'Запрос ОПМ\n');
check('пробелы → заголовок', ttmOpmApplyHeader('   \n ', 'Ответ ОПМ') === 'Ответ ОПМ\n');
check('текст письма → заголовок перед ним', ttmOpmApplyHeader('Добрый день!\nПроблема актуальна', 'Ответ ОПМ') === 'Ответ ОПМ\nДобрый день!\nПроблема актуальна');
check('второй раздел → разделитель между', ttmOpmApplyHeader('Запрос ОПМ\nтекст запроса', 'Ответ ОПМ') === 'Ответ ОПМ\n\n' + SEP + '\nЗапрос ОПМ\nтекст запроса');
check('обратный порядок → разделитель между', ttmOpmApplyHeader('Ответ ОПМ\nтекст ответа', 'Запрос ОПМ') === 'Запрос ОПМ\n\n' + SEP + '\nОтвет ОПМ\nтекст ответа');
check('регистр заголовка распознаётся', ttmOpmApplyHeader('ответ опм\nтекст', 'Запрос ОПМ').includes(SEP));
check('разделитель ровно 25 дефисов', SEP.length === 25 && /^-+$/.test(SEP));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
