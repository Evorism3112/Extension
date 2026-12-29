// Регрессия v2.60.17: F2 → «🤝 Согласовать ожидание» — три результата одним пунктом
// (проверка/мониторинг со стороны клиента, информация/диагностика от клиента, передача
// менеджеру КБ), работает как КНО, но комментарий оператор вписывает сам: пустой — «+»,
// результат и время ставятся, «ВЫПОЛНИТЬ» не жмётся; непустой — макрос жмёт сам.
// Время приостановки спрашивается каждый раз (1/4/24 часа / своё). Проверка по исходнику.
// Запуск: node test/agree-waiting.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

const start = src.indexOf('async function ttmMacroAgreeWaiting');
const end = src.indexOf('// "Подтвердил закрытие"');
const body = src.slice(start, end);
check('макрос существует', start !== -1 && end > start);

// Три результата — точные названия из списка «Результат» боевого ТТМ
check('результат: ожидание проверки/мониторинг со стороны клиента', body.includes('Ожидание проверки/мониторинг со стороны клиента'));
check('результат: ожидание информации/диагностики от клиента', body.includes('Ожидание информации/диагностики от клиента'));
check('результат: административный/коммерческий вопрос, передача менеджеру КБ', body.includes('Административный/коммерческий вопрос. Передача менеджеру КБ'));
check('выбор результата — мини-меню (пихнули в 1 пункт)', body.includes('ttmMacroPickOption') && body.includes('RESULTS.map(r => r.name)'));

// Время спрашивается каждый раз + своё время в формате ЧЧ:ММ
check('время: 1/4/24 часа + своё', body.includes("['1 час', '4 часа', '24 часа', 'Своё время…']") && body.includes("['01:00', '04:00', '24:00']"));
check('своё время: ввод ЧЧ:ММ с валидацией', body.includes('ttmMacroPrompt') && /\^\\d\{1,2\}:\\d\{2\}\$/.test(body));

// Как КНО: любая принятая открытая задача; не ожидание/согласование — «Требуется ожидание»
check('как КНО: последняя принятая открытая задача', body.includes('acceptedOpen[acceptedOpen.length - 1]') && body.includes('-pick-up-btn'));
check('не ожидание/согласование — создаём «Требуется ожидание»', body.includes('/ожидани|согласован/i') && body.includes('await ttmMacroEnsureWaitingTask()'));

// Комментарий оператора: пустой — «+» и НЕ жмём; непустой — жмём сами
check('пустой комментарий — «+»', body.includes('ttmMacroControlIsEmpty(editor)') && body.includes('ttmPlusIfEmptyComment(card)'));
check('пустой комментарий — результат и время ставятся, ВЫПОЛНИТЬ не жмётся', body.indexOf('if (commentEmpty) {') > body.indexOf('ttmMacroSetWaitingTime') && body.includes('Впиши комментарий сам и нажми «ВЫПОЛНИТЬ»'));
check('непустой комментарий — ВЫПОЛНИТЬ сам', body.includes('await ttmMacroSubmitCardSafely(card'));
check('время — общий helper с КНО', body.includes('ttmMacroSetWaitingTime(card, waitTime, true)') && src.includes('async function ttmMacroSetWaitingTime'));
check('КНО тоже использует общий helper времени', src.includes('const timeSet = await ttmMacroSetWaitingTime(card, waitTime, !!resultOption)'));

// Пункт меню подключён
check('меню F2: пункт вызывает ttmMacroAgreeWaiting', src.includes("run: () => ttmMacroAgreeWaiting()"));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
