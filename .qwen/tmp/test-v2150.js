const fs = require('fs');
const vm = require('vm');
const src = fs.readFileSync('/home/evgeniy/Documents/GitHub/Extension/shared.js', 'utf8');
const ctx = { console, setTimeout, clearTimeout, navigator: {}, chrome: { storage: { local: { get: () => {}, set: () => {} }, onChanged: { addListener: () => {} } } } };
vm.createContext(ctx);
vm.runInContext(src + '\n;globalThis.__exp = { TTM_ID_TYPES, TTM_CHANGELOG };', ctx);
ctx.TTM_ID_TYPES = ctx.__exp.TTM_ID_TYPES;
ctx.TTM_CHANGELOG = ctx.__exp.TTM_CHANGELOG;

let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : (fail++, console.log('FAIL: ' + name)); };

// Дописка в комментарий
const base = { info: 'Интернет', name: 'Иван', issue: 'нет линка' };
const full = ctx.ttmBuildCallText({ ...base, append: 'клиент просит перезвонить после 15:00' });
t('дописка в конце', full.endsWith('\nклиент просит перезвонить после 15:00'));
t('шаблон не тронут', full.includes('1. Кто обратился: Иван') && full.includes('11. Перезагрузка оборудования:'));
t('без допки — без хвоста', ctx.ttmBuildCallText(base) === full.split('\n').slice(0, -1).join('\n'));
t('пустая дописка игнорируется', ctx.ttmBuildCallText({ ...base, append: '   ' }) === ctx.ttmBuildCallText(base));

// Вход + дописка
const entry = ctx.ttmBuildCallText({ info: 'Вход', name: 'Иван', callerphone: '9123456789', 'entry-comment': 'уточнил статус', append: 'доп строка' });
t('вход с допкой', entry === 'ВХ Иван 9123456789 - уточнил статус\nдоп строка');

// IP-теги
t('тип IP в списке', ctx.TTM_ID_TYPES.includes('IP'));
t('слово ip → IP', ctx.ttmIdTypeFromWord('ip') === 'IP' && ctx.ttmIdTypeFromWord('IP:') === 'IP');
const parsed = ctx.ttmParseIdTags('IP 192.168.1.1');
t('подписанный IP', parsed.length === 1 && parsed[0].type === 'IP' && parsed[0].value === '192.168.1.1');
const guessed = ctx.ttmParseIdTags('192.168.0.10');
t('IP без подписи угадывается', guessed.length === 1 && guessed[0].type === 'IP');
const mixed = ctx.ttmParseIdTags('ИНН 7707083893; IP 10.0.0.1; Логин ivanov');
t('смешанные теги', mixed.length === 3 && mixed[0].type === 'ИНН' && mixed[1].type === 'IP' && mixed[2].type === 'Логин');
t('формат обратно', ctx.ttmFormatIdTags(mixed) === 'ИНН 7707083893; IP 10.0.0.1; Логин ivanov');
t('старые типы не сломались', ctx.ttmIdGuessType('7707083893') === 'ИНН' && ctx.ttmIdGuessType('510012345678') === 'ЛС' && ctx.ttmIdGuessType('ivanov') === 'Логин');

// Несколько адресов и точки L2 VPN
const multi = ctx.ttmBuildCallText({ info: 'Интернет', address: 'г. А, ул. 1', address2: 'г. Б, ул. 2' });
t('адреса через ;', multi.includes('5. Адрес предоставления услуги: г. А, ул. 1; г. Б, ул. 2'));
const l2 = ctx.ttmBuildCallText({ info: 'L2 VPN', address: 'г. А, ул. 1', address2: 'г. Б, ул. 2' });
t('L2 точки А/Б', l2.includes('5. Адрес предоставления услуги: Точка А: г. А, ул. 1; Точка Б: г. Б, ул. 2'));
const l2one = ctx.ttmBuildCallText({ info: 'L2 VPN', address: 'г. А, ул. 1' });
t('L2 одна точка подписана', l2one.includes('Точка А: г. А, ул. 1'));
t('пустой адрес не попадает', !ctx.ttmBuildCallText({ info: 'Интернет', address: 'г. А', address2: '   ' }).includes('; '));
t('три адреса', ctx.ttmBuildCallText({ info: 'Интернет', address: 'а1', address2: 'а2', address3: 'а3' }).includes('а1; а2; а3'));

// Журнал и версия
t('есть запись 2.16.0', ctx.TTM_CHANGELOG[0].v === '2.16.0' && ctx.TTM_CHANGELOG[0].items.length === 4);
t('есть запись 2.15.1', ctx.TTM_CHANGELOG[1].v === '2.15.1' && ctx.TTM_CHANGELOG[1].items.length === 2);
t('есть запись 2.15.0', ctx.TTM_CHANGELOG[2].v === '2.15.0' && ctx.TTM_CHANGELOG[2].items.length === 3);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
