// Регрессия v2.60.18: письмо на регистрации → шаг 2 (Интернет/VPN, тип обращения).
// Время прихода письма > 40 минут — тост «письмо просрочено» ТОЛЬКО в ТТМ (в комментарий
// не пишется) и пост фактум в вопросе; услуга из звонка или спросить; тип обращения
// спросить; шаг 2 заполняется когда появится, только пустые поля. Проверка по исходнику.
// Запуск: node test/letter-reg-step2.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const parser = fs.readFileSync(path.join(__dirname, '..', 'msg-parser.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

// Парсер достаёт время: .msg FILETIME (0039/0E06), .eml Date
check('parser: FILETIME helper', parser.includes('function ttmMsgFiletimeToMs'));
check('parser: msg дата 0039 + запас 0E06', parser.includes("propDate('0039') || propDate('0E06')"));
check('parser: eml дата из Date', parser.includes('/^Date:\\s*([^\\n]+)/im'));
check('parser: date в результате ttmMsgParseFile', parser.includes('date: parsed.date || null'));

const start = src.indexOf('async function ttmRegLetterStep2');
const end = src.indexOf('// Шаг 2 появляется без перезагрузки');
const body = src.slice(start, end);
check('поток существует', start !== -1 && end > start);
check('порог просрочки — 40 минут', src.includes('const TTM_LETTER_STALE_MS = 40 * 60 * 1000'));
check('просрочено — тост в ТТМ с временем прихода', body.includes('Письмо просрочено') && body.includes('ttmMacroToast') && body.includes('больше 40'));
check('просрочено — только сообщение, в комментарий не пишется', !body.includes('ttmMacroFillQuill') && !body.includes('ttmRegLetterText ='));
check('услуга: из звонка, иначе спросить Интернет/IP VPN/L2 VPN', body.includes('ttmRegServiceFor(v.info)') && body.includes("['Интернет', 'IP VPN', 'L2 VPN']"));
check('тип обращения: спрашиваем список ТТМ, пост фактум в вопросе при просрочке', body.includes('TTM_REG_ISSUE_TYPES[svc.group]') && body.includes('пост фактум?'));
check('отмена вопроса — страницу не трогаем', (body.match(/if \(si === null\) return;/g) || []).length === 1 && (body.match(/if \(ii === null\) return;/g) || []).length === 1);
check('выбор кладётся в pending и применяется', body.includes('ttmRegLetterPending = { svc, issueName, ticket'));

const apStart = src.indexOf('async function ttmRegLetterApplyPending');
const apBody = src.slice(apStart, src.indexOf('setInterval', apStart));
check('apply: ждёт видимый шаг 2', apBody.includes('client-registration-step-2') && apBody.includes('offsetParent === null'));
check('apply: не мешает открытым панелям выбора', apBody.includes('ttmSelectOpenPanels().length'));
check('apply: общий заполнялка только пустых полей', apBody.includes('ttmRegFillServiceIssue(step, p.svc, p.issueName)'));
check('интервал регистрации применяет pending письма', src.includes('ttmRegLetterApplyPending().catch'));
check('хук: бросок письма на регистрации запускает поток', src.includes('ttmRegLetterStep2(parsed)'));
check('звонок и письмо используют общую заполнялку шага 2', src.includes('const { done, problems } = await ttmRegFillServiceIssue(step, svc, issueName)') && src.includes('async function ttmRegFillServiceIssue'));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
