// Регрессия v2.36.0: «Связать СИ» не выбиралась после обновления сайта — в поиске
// искала, но пункт не применялся. Причина: пункты могли стать mat-mdc-option (MDC),
// а одиночный .click() по пункту перестал применять значение. Выбор должен искать
// оба тега и пробовать клик → полная мышь → Enter, с диагностикой в консоль.
// Проверка по исходнику. Запуск: node test/select-option.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const stand = fs.readFileSync(path.join(__dirname, 'nttm-test.html'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

const start = src.indexOf('async function ttmSelectMatOption');
const end = src.indexOf('const TTM_SEL_CURATOR_UNIT');
const body = src.slice(start, end);
check('функция выбора существует', start !== -1 && end > start);

// Поиск пунктов обоих поколений разметки
check('селектор пунктов покрывает mat-option и mat-mdc-option', /TTM_OPTION_SEL = 'mat-option, mat-mdc-option'/.test(src));
check('в функции не осталось поиска только mat-option', !body.includes("querySelectorAll('mat-option')") && !body.includes("querySelector('mat-option')"));
check('фильтр доступности учитывает MDC-disabled классы', src.includes('mat-mdc-option-disabled') && src.includes('mdc-list-item--disabled'));

// Надёжное применение значения
check('первый клик пробует обычный .click()', body.includes('optionEl.click()'));
check('запас: полная последовательность мыши mousedown/mouseup/click', body.includes("['mousedown', 'mouseup', 'click']"));
check('запас: клик по тексту пункта (mat-option-text / mdc-list-item__primary-text)', body.includes('.mat-option-text, .mdc-list-item__primary-text'));
check('запас: Enter по пункту', body.includes("key: 'Enter'") && body.includes('optionEl.dispatchEvent'));
check('между попытками ждём реальное применение значения', body.includes('sameValue() ? true : null'));
check('диагностика в консоль [TTM Select]', body.includes('[TTM Select] Пункт найден') && body.includes('[TTM Select] Значение не встало'));

// Макрос привязки ГП/СИ
check('«Связать с СИ» ждёт список дольше (maxAttempts 50), старое написание — запас', src.includes("['Связать с СИ', 'Связать СИ'], null, 'Связать с СИ', resolve, { maxAttempts: 50 })"));

// Стенд: обёртки как в боевом ТТМ + MDC-режим
check('стенд: data-qa-id на обёртке app-rt-mat-select-search (как в боевом)', stand.includes("resWrap.setAttribute('data-qa-id'") && stand.includes('result-group-0-rule-id-select-search'));
check('стенд: переключатель MDC-разметки списков', stand.includes('id="stand-mdc"') && stand.includes('window.standMdcOptions'));
check('стенд: пункты рендерятся как mat-mdc-option в MDC-режиме', stand.includes("mdc ? 'mat-mdc-option' : 'mat-option'"));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
