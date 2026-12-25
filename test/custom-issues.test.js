// Юнит-тесты своих причин поломки: привязка к «Типу обращения» ТТМ и адаптивный список кнопок.
// Запуск: node test/custom-issues.test.js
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
vm.runInThisContext([norm[0], issueTypes[0], extract('ttmCustomIssueFor'), extract('ttmRegIssueFor'), extract('callsMergeIssueList')].join('\n\n'));

let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = got === want;
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (ok ? '' : ` → got "${got}", want "${want}"`));
}

const custom = [
  { text: 'Тишина в трубке', ttmType: 'Недоступность услуги', group: 'phone' },
  { text: 'Потеря пакетов', ttmType: 'Ухудшение QoS', group: 'internet' },
  { text: 'Нет линка', ttmType: '', group: 'internet' } // без привязки — угадывание по словам
];

// Привязка своей причины важнее угадывания по ключевым словам
eq('своя причина телефон', ttmRegIssueFor('Тишина в трубке', 'phone', custom), 'Недоступность услуги');
eq('своя причина интернет', ttmRegIssueFor('Потеря пакетов', 'internet', custom), 'Ухудшение QoS');
eq('своя причина с продолжением', ttmRegIssueFor('Тишина в трубке, клиент не слышит собеседника', 'phone', custom), 'Недоступность услуги');
eq('ttmCustomIssueFor префикс', ttmCustomIssueFor('потеря пакетов на канале', 'internet', custom), 'Ухудшение QoS');
eq('без привязки — по словам', ttmRegIssueFor('Нет линка на порту', 'internet', custom), 'Недоступность услуги');
eq('чужая группа не мешает', ttmRegIssueFor('Тишина в трубке', 'internet', custom), '');
eq('пустой текст', ttmCustomIssueFor('', 'internet', custom), '');
eq('нет своих — пусто', ttmCustomIssueFor('Потеря пакетов', 'internet', []), '');

// Длинная формулировка выигрывает у короткой
const nested = [
  { text: 'Потеря', ttmType: 'Ухудшение QoS', group: 'internet' },
  { text: 'Потеря пакетов', ttmType: 'Периодические прерывания', group: 'internet' }
];
eq('длинный префикс важнее', ttmRegIssueFor('Потеря пакетов вечером', 'internet', nested), 'Периодические прерывания');

// Регрессия: без своих причин работает прежнее угадывание
eq('регрессия нет линка', ttmRegIssueFor('нет линка на порту', 'internet'), 'Недоступность услуги');
eq('регрессия кабель', ttmRegIssueFor('кабель перебит экскаватором', 'internet'), 'Физическое повреждение линии');
eq('регрессия vpn прерывания', ttmRegIssueFor('периодические обрывы туннеля', 'vpn'), 'Периодические прерывания');
eq('регрессия vpn потеря пакетов', ttmRegIssueFor('потеря пакетов', 'vpn'), 'Потеря пакетов');

// Адаптивный список: частые наверх, при равных кликах порядок сохраняется
const defaults = ['Недоступность услуги', 'Уменьшение скорости', 'Ухудшение QoS'];
eq('частая своя наверх', callsMergeIssueList(defaults, ['Тишина'], [], { 'тишина': { n: 5 } }).join('|'),
  'Тишина|Недоступность услуги|Уменьшение скорости|Ухудшение QoS');
eq('частый стандарт наверх', callsMergeIssueList(defaults, ['Тишина'], [], { 'ухудшение qos': { n: 3 }, 'тишина': { n: 1 } }).join('|'),
  'Ухудшение QoS|Тишина|Недоступность услуги|Уменьшение скорости');
eq('равные клики — порядок', callsMergeIssueList(defaults, ['Тишина'], ['Своё частое'], { 'тишина': { n: 2 }, 'недоступность услуги': { n: 2 } }).join('|'),
  'Недоступность услуги|Тишина|Уменьшение скорости|Ухудшение QoS|Своё частое');
eq('без кликов — порядок', callsMergeIssueList(defaults, ['Тишина'], ['Своё частое'], {}).join('|'),
  'Недоступность услуги|Уменьшение скорости|Ухудшение QoS|Тишина|Своё частое');
eq('дубли убираются', callsMergeIssueList(defaults, ['недоступность услуги', 'Тишина'], [], {}).join('|'),
  'Недоступность услуги|Уменьшение скорости|Ухудшение QoS|Тишина');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
