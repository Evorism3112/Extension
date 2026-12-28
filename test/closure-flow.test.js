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

// v2.59.0: поле «Комментарий» в телефонном режиме окна закрытия (в «По почте» и
// автоподтверждении его нет); комментарий дописывается после стандартной фразы.
// Автоподтверждение выбирает «Результат» = «Автоподтверждение клиентом»
check('окно принимает commentField и рисует поле комментария', dlgBody.includes('commentField') && dlgBody.includes('id="ttm-macro-comment"'));
check('поле комментария только в телефонной панели (до email-панели)', /ttm-macro-phone-pane[\s\S]*?ttm-macro-comment[\s\S]*?ttm-macro-email-pane/.test(dlgBody));
check('окно возвращает comment из телефонного режима', dlgBody.includes("comment: commentInput ? commentInput.value.trim() : ''"));
check('Enter в имени ведёт в комментарий, Ctrl+Enter в комментарии — закрыть', dlgBody.includes('else if (commentInput) commentInput.focus();') && /commentInput\.addEventListener\('keydown'[\s\S]{0,220}ctrlKey[\s\S]{0,120}submit\(\)/.test(dlgBody));
check('закрытие просит поле комментария (кроме автоподтверждения)', src.includes('commentField: opts.commentField !== false'));
check('комментарий дописывается после стандартной фразы', src.includes('if (answer.comment) text += `. ${answer.comment}`'));
check('«Результат» закрытия можно переопределить через opts', src.includes("resultOption: opts.resultOption || 'Решение инцидента подтверждено предст. клиента'"));
const acStart = src.indexOf('async function ttmMacroAutoConfirm');
const acBody = src.slice(acStart, src.indexOf('function ttmMacroRecordClosedTicket'));
check('автоподтверждение: окно без поля комментария', acBody.includes('commentField: false'));
check('автоподтверждение: результат «Автоподтверждение клиентом»', acBody.includes("resultOption: 'Автоподтверждение клиентом'") && acBody.includes("resultSearchText: 'Автоподтверждение'"));
check('автоподтверждение по телефону: фраза «клиент не берет длительное время»', acBody.includes("phrase: 'клиент не берет длительное время'") && !acBody.includes("phrase: 'автоподтверждение'"));
check('автоподтверждение по почте: только текст письма (emailTextRequired)', acBody.includes('emailTextRequired: true') && src.includes('emailTextRequired: !!opts.emailTextRequired'));
check('окно: пустой текст письма не даёт закрыть при emailTextRequired', dlgBody.includes('if (emailTextRequired && !emailText)'));
check('окно: при emailTextRequired нет пресетов стандартных фраз', dlgBody.includes("${emailTextRequired ? '' : `<div class=\"ttm-macro-presets\">"));
check('стенд closure-test.html: вариант «Автоподтверждение клиентом» в селекте', stand.includes('Автоподтверждение клиентом'));

// Галочки контактов: быстрее
check('пауза после последней строки 1.5 с (expectLetter)', src.includes('const idleLimit = expectLetter ? 1500 : 1200'));
check('общий лимит 12 с', src.includes('const hardLimit = expectLetter ? 12000 : 10000'));
check('скан контактов чаще (400 мс)', /if \(Date\.now\(\) - lastProgress > idleLimit \|\| Date\.now\(\) - started > hardLimit\) finish\(\);\s*\}, 400\);/.test(src));

// «Как почту»: ожидание следующего шага, проверка канала, повторы, ручной клик.
// v2.59.1: ждём ИМЕННО поле канала (маркер следующего шага), а не комментарий — он есть
// ещё на текущем шаге, и заполнение стартовало до перехода, срываясь через раз
check('функция ttmRegFillAsEmailAfterNext существует', src.includes('async function ttmRegFillAsEmailAfterNext'));
const afStart = src.indexOf('async function ttmRegFillAsEmailAfterNext');
const afBody = src.slice(afStart, src.indexOf('// Оператор САМ нажал'));
check('ждём поле канала следующего шага (до 20 с)', /ttmMacroWaitFor\([\s\S]{0,160}ttmSelectTrigger\(TTM_SEL_CHANNEL\)[\s\S]{0,120}20000/.test(afBody));
check('ожидание больше не срабатывает на поле комментария текущего шага', !afBody.includes('petition-reason-close-comment-input'));
check('форма ждёт тишины перед заполнением (ttmWaitUiSettled)', afBody.includes('ttmWaitUiSettled'));
check('канал проверяется, до 3 попыток заполнения', afBody.includes('attempt <= 3') && /e-\?mail\/i\.test\(chVal\)/.test(afBody));
check('при неудаче предупреждение, а не тишина', afBody.includes('не появился за 20 с') && afBody.includes('не встал — проверь шаг'));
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
