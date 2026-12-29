// Регрессия v2.36.0: макрос «Связать СИ» (F2 → «🔗 Привязать ГП/СИ → СЕР»):
// выбирает «Результат» = «Связать с СИ», ставит «+» в комментарий, читает номер аварии
// из ЗНАЧЕНИЯ селекта (не плейсхолдера), шлёт связку в СЕР и открывает поиск CEP.
// «ВЫПОЛНИТЬ» НЕ нажимает. Проверка по исходнику + стенд linksi-test.html.
// v2.39.0: номер аварии берётся из диалога «Связать с СИ» (вкладка «ГП/ПР», строка
// с самой поздней «Дата окончания»; постобработку и «Сохранить» делает оператор).
// Запуск: node test/linksi-flow.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const stand = fs.readFileSync(path.join(__dirname, 'linksi-test.html'), 'utf8');
const catalog = fs.readFileSync(path.join(__dirname, 'reference-catalog.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

const start = src.indexOf('async function ttmMacroLinkGpSi');
const end = src.indexOf('let ttmMacroMoOutageBusy');
const body = src.slice(start, end);
check('макрос существует', start !== -1 && end > start);

// Шаги макроса
check('номер ТТ берётся из URL карточки', body.includes('location.href.match(/;id=(\\d+)/)'));
check('нужно открытое поле комментария (иначе предупреждение)', body.includes('ttmMacroFindCommentEditor()') && body.includes('прими задачу и повтори'));
check('Результат = «Связать с СИ» через общий надёжный выбор', body.includes("callsSelectMatOption(resultSelector, ['Связать с СИ', 'Связать СИ']"));
check('селект результата ищется по обёртке result-group…rule-id-select-search', body.includes('[data-qa-id$="-rule-id-select-search"] mat-select'));
check('«+» в пустой комментарий', body.includes("ttmMacroFillControl(editor, '+')"));
check('запасной поиск аварии в карточке (если диалог не открылся)', body.includes('.mat-select-value-text, .mat-mdc-select-value-text') && body.includes("if (acc && !/\\d/.test(acc)) acc = ''"));
check('связка уходит в СЕР (serLinkFromTtm)', body.includes("action: 'serLinkFromTtm'"));
check('после привязки открывается поиск CEP (cepSearchFromTtm)', body.includes("action: 'cepSearchFromTtm'"));
check('без номера аварии CEP не открывается, есть предупреждение', body.includes('Номер аварии не определился'));
check('«ВЫПОЛНИТЬ» макрос НЕ нажимает (нет кликов submit/complete)', !/submit-btn|complete-btn/.test(body.replace(/«ВЫПОЛНИТЬ»[^']*/g, '')) && !body.includes('.click()'));

// Путь через диалог «Связать с СИ» (v2.39.0): вкладка «ГП/ПР» → строка с самой поздней
// «Дата окончания» → постобработку и «Сохранить» делает оператор → номер из «Зависим от СИ»
const hStart = src.indexOf('async function ttmMacroLinkSiViaDialog');
const hBody = src.slice(hStart, start);
check('хелпер диалога существует (до макроса)', hStart !== -1 && hStart < start);
check('диалог ищется по компоненту ttm-ticket-edit-link-network-ticket', hBody.includes('ttm-ticket-edit-link-network-ticket'));
check('запас: диалог открывает кнопка поиска у «Зависим от СИ»', hBody.includes('-linked-tt-number-search-btn'));
// v2.60.14: авто-выбор строки/галочки убран — оператор проставляет аварию сам и жмёт «Сохранить»
check('аварию НЕ выбираем автоматически (нет авто-галочки/клике по строке)', !hBody.includes('mat-checkbox-checked') && !hBody.includes('b.end > a.end'));
check('просим проставить аварию вручную и «Сохранить» — продолжаем', hBody.includes('Проставь аварию сам'));
check('номер берётся из «Зависим от СИ» после «Сохранить»', hBody.includes('-linked-tt-number-input'));
// v2.60.15: номер уже в «Зависим от СИ» на момент запуска — лупу/диалог не открываем, сразу ok
check('номер уже есть — лупу не открываем, сразу поиск в СЕР/CEP', hBody.includes('alreadyVal') && hBody.indexOf('alreadyVal') < hBody.indexOf('ttmMacroWaitFor(findDlg') && hBody.includes("return { status: 'ok', acc: alreadyVal }"));
check('закрытие без сохранения / таймаут прерывают привязку', hBody.includes('закрыт без сохранения') && hBody.includes("'cancelled'"));
check('макрос ждёт хелпер и прерывается при отмене', body.includes('await ttmMacroLinkSiViaDialog(cardQa)') && body.includes("link.status === 'cancelled'"));

// Комментарий СЕР — из данных ТТМ (v2.36.0): организация/ЭП из блока данных, VIP/SLA из сайдбара
check('сборщик данных ttmCollectSerCommentData существует', src.includes('function ttmCollectSerCommentData'));
const colStart = src.indexOf('function ttmCollectSerCommentData');
const colBody = src.slice(colStart, src.indexOf('async function ttmMacroLinkGpSi'));
check('организация и ЭП — из .comment__text построчно (<p>)', colBody.includes('.comment__text') && colBody.includes("el.querySelectorAll('p')") && /Организация:\\s\*\(\[\^\\n\]\+\)/.test(colBody) && /ЭП:\\s\*\(Да\|Нет\)/i.test(colBody));
check('запасной источник организации — блок «Клиент» сайдбара', colBody.includes('-sidebar-panel-client-block-link'));
check('VIP — из «Категория клиента» (Стандарт → не VIP)', colBody.includes("sidebarVal('Категория клиента')") && /vip\|вип/i.test(colBody));
check('SLA — «Осталось SLA», запас «Срок SLA»', colBody.includes("sidebarVal('Осталось SLA')") && colBody.includes("sidebarVal('Срок SLA')"));
check('макрос шлёт реальные данные, а не хардкод', body.includes('type: serType, sla: serSla, ep: serEp, vip: serVip') && !body.includes("type: 'РВБ', sla: '', ep: true, vip: true"));
check('ненайденные организация/ЭП — значения по умолчанию', body.includes("cd.type || 'РВБ'") && body.includes('cd.ep === null ? true : cd.ep'));
check('VIP не определился (null) — сохраняем null, флаг не ставим', body.includes('const serVip = cd.vip;'));
// формат комментария СЕР (v2.60.11): пробелы до/после //, VIP/не VIP явно, null — без флага
const serSrc = fs.readFileSync(path.join(__dirname, '..', 'ser.js'), 'utf8');
const bcFn = new Function(serSrc.slice(serSrc.indexOf('function buildComment'), serSrc.indexOf('// Поле номера ТТ появляется')) + '\nreturn buildComment;')();
check('комментарий: пробелы до и после каждого //', bcFn({ tt: '123', type: 'РВБ', ep: true, vip: true, needSi: true, sla: '1ч' }) === 'ТТ 123 // РВБ // ЭП есть // VIP // Требуется решение СИ // SLA 1ч');
check('комментарий: VIP явно', bcFn({ tt: '123', type: 'РВБ', vip: true }).includes(' // VIP // '));
check('комментарий: не VIP явно', bcFn({ tt: '123', type: 'РВБ', vip: false }).includes(' // не VIP // '));
check('комментарий: VIP не определился — флага нет', !bcFn({ tt: '123', type: 'РВБ', vip: null }).includes('VIP'));
// v2.60.12: комментарий пишется на карточке АВАРИИ СЕР (отложенное задание pendingSerComment),
// а не на исходной карточке, где формы ещё нет; комментарий ПОСЛЕ отметки CLI (React не сбрасывает)
const bgSrc = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
check('фон: кладёт данные комментария в pendingSerComment', bgSrc.includes('pendingSerComment: {') && bgSrc.includes('tt: request.tt'));
check('фон: нет формы — не ошибка, задание заполнится на карточке аварии', bgSrc.includes('ok: true, pending: true'));
check('ser: отложенное заполнение checkPendingSerComment + опрос', serSrc.includes('function checkPendingSerComment') && serSrc.includes('setInterval(checkPendingSerComment, 1500)'));
check('ser: ждёт форму комментария (CLI + textarea) до 10 с', serSrc.includes('for (let i = 0; i < 40 && (!cli || !ta); i++)'));
check('ser: комментарий пишется ПОСЛЕ отметки CLI и перепроверяется', serSrc.indexOf('cli.input.click()') < serSrc.indexOf('setReactValue(ta, comment)') && serSrc.includes('ta.value !== comment'));
check('ser: после заполнения убирает pendingSerComment', serSrc.includes("chrome.storage.local.remove('pendingSerComment')"));
check('ser: поле ТТ не путается с textarea комментария', serSrc.includes("if (el.tagName === 'TEXTAREA') continue;"));
check('ТТМ: тост для отложенного заполнения (на карточке аварии)', src.includes('res.ok && res.pending') && src.includes('встанет на карточке аварии'));
check('галочку не выбираем автоматически — просим проставить аварию вручную и «Сохранить», продолжаем', src.includes('Проставь аварию сам (галочка/номер), заполни «Настройку постобработки» и нажми «Сохранить» — продолжу сам'));

// Стенд
check('стенд: карточка с результатом и полем «Зависим от СИ» (как в боевом)', stand.includes('result-group-0-rule-id-select-search') && stand.includes('-linked-tt-number-input') && stand.includes('-linked-tt-number-search-btn'));
check('стенд: диалог «Связать с СИ» с вкладками и таблицей ГП/ПР', stand.includes('ttm-ticket-edit-link-network-ticket') && stand.includes('ГП/ПР') && stand.includes('cdk-column-dateEnd') && stand.includes('cdk-column-extGlobalCaseNumber'));
check('стенд: две строки ГП/ПР, поздняя дата у 9812246 (12:04 > 12:00)', stand.includes('9812568') && stand.includes('9812246') && stand.includes('23.12.2026 12:00') && stand.includes('23.12.2026 12:04'));
check('стенд: «Сохранить» переносит номер в «Зависим от СИ», «Отмена» закрывает', stand.includes('dlg-save') && stand.includes('inp.value=num') && stand.includes('dlg-cancel'));
check('стенд: блок данных comment__text (Организация/ЭП) и сайдбар (Категория клиента/Осталось SLA)', stand.includes('comment__text') && stand.includes('Организация:') && stand.includes('Категория клиента') && stand.includes('Осталось SLA'));
check('стенд: управление данными (организация/ЭП/категория/SLA) и ожидаемый комментарий', stand.includes('id="d-org"') && stand.includes('id="d-ep"') && stand.includes('id="d-cat"') && stand.includes('id="d-sla"') && stand.includes('Ожидаемый комментарий СЕР'));
check('стенд: опции «Связать с СИ» и демо-аварии', stand.includes("'Связать с СИ'") && stand.includes('62436486') && stand.includes('ПРМОН-67924920'));
check('стенд: поле аварии появляется после выбора «Связать с СИ»', stand.includes("val==='Связать с СИ'?'':'none'"));
check('стенд: панель проверки (результат, +, авария, ВЫПОЛНИТЬ не нажато)', stand.includes('Результат = «Связать с СИ»') && stand.includes('«ВЫПОЛНИТЬ» НЕ нажато'));
check('стенд: кнопки открытия карточки СЕР и поиска CEP', stand.includes('/ser-test.html#/event/') && stand.includes('/ser-test.html#/alarm/search'));
check('стенд добавлен в хаб экранов', catalog.includes('linksi-test.html'));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
