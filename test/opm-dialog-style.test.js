// Регрессия «белое окно ОПМ» (v2.28.3): окно ОБЯЗАНО само инжектировать стили макросов
// (ttmMacroEnsureStyle) ДО показа — иначе, если до него не было тостов/окна закрытия,
// окно белое и «в потоке» страницы. Проверка по исходнику, без зависимостей.
// Запуск: node test/opm-dialog-style.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

const start = src.indexOf('function ttmMacroOpmDialog');
const end = src.indexOf('async function ttmMacroEmailClosure');
const body = src.slice(start, end);

const ensureAt = body.indexOf('ttmMacroEnsureStyle()');
const appendAt = body.indexOf('document.body.appendChild(backdrop)');
check('окно ОПМ вызывает ttmMacroEnsureStyle', ensureAt !== -1);
check('стили инжектируются ДО показа окна', ensureAt !== -1 && appendAt !== -1 && ensureAt < appendAt);
check('у контейнера окна есть id ttm-macro-dialog (стили привязаны к id)', body.includes('id="ttm-macro-dialog"'));

// кнопки Запрос/Ответ ОПМ — одноразовые за открытие окна (v2.28.5)
check('кнопки ОПМ одноразовые: есть блокировка повторного клика', body.includes('if (btn.disabled) return;') && body.includes('btn.disabled = true;'));

// окно закрытия тоже должно инжектировать стили само (эталон поведения)
const closeStart = src.indexOf('function ttmMacroAskPhoneAndName');
const closeBody = src.slice(closeStart, closeStart + 6000);
check('окно закрытия инжектирует стили (эталон)', closeBody.includes('ttmMacroEnsureStyle()'));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
