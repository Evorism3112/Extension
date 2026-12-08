// Тест подписей разделов окна ОПМ (ttmOpmApplyHeader): каждый раздел начинается строкой
// «Заголовок -------------------------» — видно, где запрос, а где ответ.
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
const REQ = 'Запрос ОПМ ' + SEP;
const RESP = 'Ответ ОПМ ' + SEP;

check('пустое поле → строка-заголовок', ttmOpmApplyHeader('', 'Запрос ОПМ') === REQ + '\n');
check('пробелы → строка-заголовок', ttmOpmApplyHeader('   \n ', 'Ответ ОПМ') === RESP + '\n');
check('текст письма → заголовок над ним', ttmOpmApplyHeader('Добрый день!\nПроблема актуальна', 'Ответ ОПМ') === RESP + '\nДобрый день!\nПроблема актуальна');
check('второй раздел → свой заголовок над старым', ttmOpmApplyHeader(REQ + '\nтекст запроса', 'Ответ ОПМ') === RESP + '\n' + REQ + '\nтекст запроса');
check('обратный порядок', ttmOpmApplyHeader(RESP + '\nтекст ответа', 'Запрос ОПМ') === REQ + '\n' + RESP + '\nтекст ответа');
check('заголовки обоих разделов видны в итоге', ttmOpmApplyHeader(REQ + '\nтекст', 'Ответ ОПМ').includes(RESP) && ttmOpmApplyHeader(REQ + '\nтекст', 'Ответ ОПМ').includes(REQ));
check('разделитель ровно 25 дефисов', SEP.length === 25 && /^-+$/.test(SEP));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
