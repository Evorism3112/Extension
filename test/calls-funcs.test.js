// Юнит-тесты чистых функций панели «Звонки» (вариант A: маска, умная вставка, подсказки).
// Запуск: node test/calls-funcs.test.js
// Функции извлекаются из ../content.js напрямую — тест не требует браузера и chrome.* API.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
function extract(name) {
  const m = src.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n}'));
  if (!m) throw new Error('Не найдена функция ' + name);
  return m[0];
}
const norm = src.match(/const ttmNorm = .*/);
const issueTypes = src.match(/const TTM_REG_ISSUE_TYPES = [\s\S]*?\n};/);
vm.runInThisContext([norm[0], issueTypes[0], extract('ttmCustomIssueFor'), extract('callsMaskPhone'), extract('callsSmartParse'), extract('callsSuggestCategory'), extract('ttmRegIssueFor'), extract('ttmRegServiceFor')].join('\n\n'));

let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = got === want;
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (ok ? '' : ` → got "${got}", want "${want}"`));
}

// Маска номера
eq('mask 10 цифр', callsMaskPhone('9123456789'), '+7 (912) 345-67-89');
eq('mask 8-ка', callsMaskPhone('89123456789'), '+7 (912) 345-67-89');
eq('mask +7', callsMaskPhone('+7 (912) 345-67-89'), '+7 (912) 345-67-89');
eq('mask идемпотентна', callsMaskPhone(callsMaskPhone('9123456789')), '+7 (912) 345-67-89');
eq('mask частичная', callsMaskPhone('912'), '+7 (912)');
eq('mask 4 цифры', callsMaskPhone('9123'), '+7 (912) 3');
eq('mask пустая', callsMaskPhone(''), '');
eq('mask лишние цифры', callsMaskPhone('89123456789999'), '+7 (912) 345-67-89');

// Умная вставка
const p = callsSmartParse('Иванов Иван +7 (912) 345-67-89 доб. 123, ООО «Ромашка», г. Екатеринбург, ул. Малышева 51');
eq('parse имя', p.name, 'Иванов Иван');
eq('parse номер', p.phone, '+7 (912) 345-67-89');
eq('parse доб.', p.ext, '123');
eq('parse организация', p.org, 'ООО «Ромашка»');
eq('parse адрес', p.address, 'г. Екатеринбург, ул. Малышева 51');
const p2 = callsSmartParse('89123456789 Петров');
eq('parse номер без имени впереди', p2.phone, '89123456789');
eq('parse имя после номера не берём', p2.name, '');
const p3 = callsSmartParse('просто текст без данных');
eq('parse пусто', p3.phone + p3.name + p3.org + p3.address, '');

// Подсказка категории
eq('suggest интернет', callsSuggestCategory('не работает интернет, нет линка'), 'Интернет');
eq('suggest телефон', callsSuggestCategory('не проходят входящие звонки, нет гудка'), 'Телефон');
eq('suggest vpn', callsSuggestCategory('упал ip vpn туннель'), 'IP VPN');
eq('suggest wifi', callsSuggestCategory('вайфай не раздаёт'), 'Wi-Fi');
eq('suggest ватс', callsSuggestCategory('не работает виртуальная атс'), 'ВАТС');
eq('suggest ватс кратко', callsSuggestCategory('ватс: не проходят звонки'), 'ВАТС');
eq('suggest пусто', callsSuggestCategory('уточнить статус заявки'), '');

// Маппинг категории звонка на «Причину обращения» регистрации ТТ
eq('reg Wi-Fi тип', ttmRegServiceFor('Wi-Fi').type, 'ОТТ');
eq('reg Wi-Fi вид', ttmRegServiceFor('Wi-Fi').subtype, 'Wi-Fi Hotspot');
eq('reg Wi-Fi skipIssue', ttmRegServiceFor('Wi-Fi').skipIssue, true);
eq('reg ВАТС тип', ttmRegServiceFor('ВАТС').type, 'ОТТ');
eq('reg ВАТС вид', ttmRegServiceFor('ВАТС').subtype, 'Виртуальная АТС');
eq('reg ВАТС алиас', ttmRegServiceFor('ВАТС').subtypeAliases.includes('ВАТС 2'), true);
eq('reg ВАТС поиск', ttmRegServiceFor('ВАТС').subtypeSearch, 'АТС');
eq('reg Интернет не сломан', ttmRegServiceFor('Интернет').subtype, 'Выделенный доступ в интернет (корпоративные клиенты)');
eq('reg неизвестная категория', ttmRegServiceFor('Другое'), null);

// Тип обращения (существующая логика ttmRegIssueFor, используемая подсказкой)
eq('issue нет линка', ttmRegIssueFor('нет линка на порту', 'internet'), 'Недоступность услуги');
eq('issue кабель', ttmRegIssueFor('кабель перебит экскаватором', 'internet'), 'Физическое повреждение линии');
eq('issue скорость', ttmRegIssueFor('скорость упала в 10 раз', 'internet'), 'Уменьшение скорости');
eq('issue vpn прерывания', ttmRegIssueFor('периодические обрывы туннеля', 'vpn'), 'Периодические прерывания');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
