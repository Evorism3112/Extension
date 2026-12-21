// Регрессия v2.36.0: закрытие сразу (без галочки авто-ВЫПОЛНИТЬ), письмо в окне само
// включает «По почте», быстрее галочки контактов, надёжное «как почту» после
// «Сохранить и продолжить» (в т.ч. при ручном нажатии). Проверка по исходнику.
// Запуск: node test/closure-flow.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const stand = fs.readFileSync(path.join(__dirname, 'closure-test.html'), 'utf8');
const catalog = fs.readFileSync(path.join(__dirname, 'reference-catalog.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

// Окно закрытия: галочки нет, кнопка «Закрыть», закрытие сразу
const dlgStart = src.indexOf('function ttmMacroAskPhoneAndName');
const dlgBody = src.slice(dlgStart, src.indexOf('function ttmMacroClientRequestFillInner'));
check('окно закрытия существует', dlgStart !== -1);
check('галочка авто-ВЫПОЛНИТЬ убрана из окна', !dlgBody.includes('ttm-macro-autosubmit') && !dlgBody.includes('emailCloseAutoSubmit'));
check('кнопка окна называется «Закрыть» (okLabel)', src.includes("okLabel: 'Закрыть'") && dlgBody.includes("${okLabel || 'Продолжить'}"));
check('закрытие по почте сразу: autoSubmit: true', dlgBody.includes('autoSubmit: true'));
check('письмо, брошенное в окно, само включает «По почте» (drop)', dlgBody.includes("if (activeMode !== 'email') setMode('email')"));
check('dragover принимает файлы в любом режиме окна', dlgBody.includes("Array.from(e.dataTransfer.types || []).includes('Files')"));
check('текст письма больше не снимает автозакрытие', !dlgBody.includes('autoSubmitBox'));

// Галочки контактов: быстрее
check('пауза после последней строки 1.5 с (expectLetter)', src.includes('const idleLimit = expectLetter ? 1500 : 1200'));
check('общий лимит 12 с', src.includes('const hardLimit = expectLetter ? 12000 : 10000'));
check('скан контактов чаще (400 мс)', /if \(Date\.now\(\) - lastProgress > idleLimit \|\| Date\.now\(\) - started > hardLimit\) finish\(\);\s*\}, 400\);/.test(src));

// «Как почту»: ожидание комментария, проверка канала, повтор, ручной клик
check('функция ttmRegFillAsEmailAfterNext существует', src.includes('async function ttmRegFillAsEmailAfterNext'));
check('ждём и поле комментария тоже', /ttmRegFillAsEmailAfterNext[\s\S]{0,700}petition-reason-close-comment-input/.test(src));
check('канал проверяется и заполнение повторяется при неудаче', /ttmRegFillAsEmailAfterNext[\s\S]{0,1400}\/e-\?mail\/i\.test\(chVal\)/.test(src));
check('ручной клик «Сохранить и продолжить» тоже заполняет как почту', /e\.isTrusted[\s\S]{0,400}save-and-next-btn[\s\S]{0,500}ttmRegFillAsEmailAfterNext/.test(src));
check('авто-нажатие помечает кнопку (без двойного запуска)', src.includes("nextBtn.dataset.ttmRegFlow = '1'"));

// Тестовый стенд
check('стенд closure-test.html: карточка с результатом и целевым подразделением', stand.includes('result-group-0-rule-id-select-search') && stand.includes('result-group-0-target-unit-id-select-search'));
check('стенд: ВЫПОЛНИТЬ → подтверждение с ДА', stand.includes('-submit-btn') && stand.includes('confirm-dialog-accept-btn'));
check('стенд: скрепка + Загрузить (исчезает после загрузки)', stand.includes('attach-file-btn') && stand.includes('Загрузить'));
check('стенд: регистрация — контакты, галочки, колокольчики, save-and-next', stand.includes('contact-from-file-email-cell') && stand.includes('contact-actionsave-btn') && stand.includes('contacts-subscribe-contact-') && stand.includes('save-and-next-btn'));
check('стенд: шаг «как почту» — куратор/канал/комментарий', stand.includes('ticket-curator-curator-unit-id-select-search') && stand.includes('petition-reason-delivery-type-select-select-search') && stand.includes('petition-reason-close-comment-input'));
check('стенд добавлен в хаб экранов', catalog.includes('closure-test.html'));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
