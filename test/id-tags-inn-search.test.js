// Теги TG / ПРМОН / Домен в поле идентификаторов и клик колесом по ИНН → поиск по ИНН на создании ТТ.
// Запуск: node test/id-tags-inn-search.test.js
// Функции извлекаются из ../shared.js напрямую — тест не требует браузера и chrome.* API.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const shared = fs.readFileSync(path.join(__dirname, '..', 'shared.js'), 'utf8');
const content = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const bg = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');

function extract(name) {
  const m = shared.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n}'));
  if (!m) throw new Error('Не найдена функция ' + name);
  return m[0];
}
const block = shared.slice(shared.indexOf('const TTM_ID_TYPES'), shared.indexOf('function ttmFormatIdTags'));
vm.runInThisContext([extract('ttmInnValid'), block, extract('ttmFormatIdTags')].join('\n\n'));

let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = got === want;
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (ok ? '' : ` → got "${got}", want "${want}"`));
}
function deep(name, got, want) { eq(name, JSON.stringify(got), JSON.stringify(want)); }

// Новые типы в списке кнопок
eq('типы содержат TG', TTM_ID_TYPES.includes('TG'), true);
eq('типы содержат ПРМОН', TTM_ID_TYPES.includes('ПРМОН'), true);
eq('типы содержат Домен', TTM_ID_TYPES.includes('Домен'), true);
eq('типы содержат ГП_СПД', TTM_ID_TYPES.includes('ГП_СПД'), true);

// Слова-типы
eq('слово tg', ttmIdTypeFromWord('tg'), 'TG');
eq('слово тг', ttmIdTypeFromWord('тг'), 'TG');
eq('слово прмон-', ttmIdTypeFromWord('прмон-'), 'ПРМОН');
eq('слово гп_спд', ttmIdTypeFromWord('гп_спд'), 'ГП_СПД');
eq('слово домен', ttmIdTypeFromWord('домен'), 'Домен');

// Префиксные значения одним токеном
deep('ПРМОН-67924920', ttmIdPrefixed('ПРМОН-67924920'), { type: 'ПРМОН', value: '67924920' });
deep('TG:534585', ttmIdPrefixed('TG:534585'), { type: 'TG', value: '534585' });
deep('ГП_СПД-9812246', ttmIdPrefixed('ГП_СПД-9812246'), { type: 'ГП_СПД', value: '9812246' });
eq('без префикса — null', ttmIdPrefixed('7707083893'), null);

// Разбор строки поля
deep('префиксы в строке', ttmParseIdTags('ПРМОН-67924920; TG:534585'),
  [{ type: 'ПРМОН', value: '67924920' }, { type: 'TG', value: '534585' }]);
deep('подписанные через пробел', ttmParseIdTags('прмон 67924920 tg 534585'),
  [{ type: 'ПРМОН', value: '67924920' }, { type: 'TG', value: '534585' }]);
deep('домен подписанный', ttmParseIdTags('домен vats.example.ru'), [{ type: 'Домен', value: 'vats.example.ru' }]);
eq('домен без подписи', ttmIdGuessType('vats.example.ru'), 'Домен');
eq('IP не стал доменом', ttmIdGuessType('192.168.1.1'), 'IP');
eq('логин не стал доменом', ttmIdGuessType('ivanov'), 'Логин');
eq('ИНН по контрольной сумме', ttmIdGuessType('7707083893'), 'ИНН');

// Круговой рейс: формат → разбор сохраняет типы
const round = ttmParseIdTags(ttmFormatIdTags(ttmParseIdTags('ПРМОН-67924920; TG:534585; Домен vats.example.ru')));
deep('круговой рейс', round.map(t => t.type), ['ПРМОН', 'TG', 'Домен']);

// Префиксы при копировании — формат CEP/СЕР
eq('копия ПРМОН', TTM_ID_COPY_PREFIX['ПРМОН'] + '67924920', 'ПРМОН-67924920');
eq('копия TG', TTM_ID_COPY_PREFIX['TG'] + '534585', 'TG:534585');
eq('копия ГП_СПД', TTM_ID_COPY_PREFIX['ГП_СПД'] + '9812246', 'ГП_СПД-9812246');

// Проводка: колесо по ИНН, watcher на создании ТТ, открытая вкладка переиспользуется
const ok = (name, cond) => { if (cond) pass++; else fail++; console.log((cond ? 'PASS' : 'FAIL') + ' ' + name); };
ok('колесо (auxclick button 1) по ИНН', shared.includes("e.button !== 1 || t.type !== 'ИНН'") && shared.includes('ttmOpenInnSearch(t.value, chip)'));
ok('ttmOpenInnSearch кладёт pendingInnSearch', shared.includes('pendingInnSearch: { inn: digits, at: Date.now() }'));
ok('просит переиспользовать открытое создание', shared.includes("prefer: '/tickets/createticket'"));
ok('фон учитывает prefer', bg.includes('preferPattern') && bg.includes('openOrFocusTicketTab(request.url, request.prefer)'));
ok('watcher ИНН на createticket', content.includes('function checkPendingInnSearch') && content.includes("chrome.storage.local.get({ pendingInnSearch: null }"));
ok('watcher выбирает ИНН в «Искать по»', content.includes("ttmSelectMatOption(TTM_SEL_CMS_ATTR, { match: ['ИНН'], search: 'ИНН'"));
ok('watcher вписывает ИНН и жмёт Найти', content.includes('ttmMacroFillControl(field, inn)') && content.includes('Ищу клиента по ИНН'));
ok('watcher запускается по hashchange и интервалу', content.includes("window.addEventListener('hashchange', () => checkPendingInnSearch())") && content.includes('setInterval(() => checkPendingInnSearch(), 2000)'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
