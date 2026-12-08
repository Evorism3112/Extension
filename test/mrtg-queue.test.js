// Тест очереди поиска MRTG (lookupMrtgQueued): заявки ищутся по очереди, а не все сразу;
// ошибка одного поиска не ломает очередь. Запуск: node test/mrtg-queue.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
const start = src.indexOf('let ttmMrtgQueue = Promise.resolve();');
const end = src.indexOf('async function lookupMrtg');
if (start < 0 || end < 0) { console.error('не нашёл очередь в background.js'); process.exit(1); }
const queueCode = src.slice(start, end);

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  // три параллельных запроса выполняются строго по очереди
  {
    const order = [];
    global.lookupMrtg = async (url) => {
      order.push('start:' + url);
      await sleep(25);
      order.push('end:' + url);
      return { status: 'ok', rows: [] };
    };
    eval(queueCode);
    await Promise.all([lookupMrtgQueued('q1'), lookupMrtgQueued('q2'), lookupMrtgQueued('q3')]);
    check('очередь: q1 → q2 → q3, без параллельности',
      order.join('|') === 'start:q1|end:q1|start:q2|end:q2|start:q3|end:q3');
  }
  // ошибка одного поиска не ломает очередь
  {
    const order = [];
    global.lookupMrtg = async (url) => {
      order.push(url);
      if (url === 'bad') throw new Error('упс');
      return { status: 'ok', rows: [] };
    };
    eval(queueCode);
    const results = await Promise.allSettled([lookupMrtgQueued('a'), lookupMrtgQueued('bad'), lookupMrtgQueued('b')]);
    check('очередь: ошибка не ломает следующие запросы', order.join('|') === 'a|bad|b' && results[2].status === 'fulfilled');
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
