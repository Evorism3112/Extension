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

// Терминация из MRTG (на реальной сохранённой выдаче)
const mrtgHtml = fs.readFileSync('/home/evgeniy/Documents/GitHub/Extension/test/mrtg-test.html', 'utf8');
const terms = ctx.ttmParseMrtgTermination(mrtgHtml);
t('MRTG: две BPE-строки', terms.length === 2);
t('BPE1 роутер+порт', terms[0] && terms[0].router === 'm7-bpe6.msk.ip.rostelecom.ru' && terms[0].iface === 'ae6.6947');
t('BPE2 роутер+порт', terms[1] && terms[1].router === 'spbr-bpe11.sz.ip.rostelecom.ru' && terms[1].iface === 'xe-11/0/0.4069');
t('RD в описании', terms[0] && terms[0].descr.includes('RD: 10.150.232.1:3483'));
t('не-BPE отфильтрованы', !terms.some(x => /bras|ngr/.test(x.router)));
t('пустой html → пусто', ctx.ttmParseMrtgTermination('').length === 0);
const looseHtml = '<table><tbody><td class="ifname" width="15%"><a href="x">m7-bpe6.msk.ip.rostelecom.ru</a> <br> <a href="y">ae6.6947</a></td> \n <td class="descr" align="left"><strong> RD: 1.2.3.4:1</strong></td></tbody></table>';
const looseTerms = ctx.ttmParseMrtgTermination(looseHtml);
t('запасной разбор живой разметки', looseTerms.length === 1 && looseTerms[0].iface === 'ae6.6947' && looseTerms[0].descr.includes('RD: 1.2.3.4:1'));

// Терминация из шапки Grafana
const gTerms = ctx.ttmParseGrafanaTermination('Корпоративный центр ИКС 5 =//= 142000, Московская обл. =//= IP_VPN_WZ m7-bpe6.msk.ip.rostelecom.ru [ae6.6947] No data');
t('grafana BPE+порт', gTerms.length === 1 && gTerms[0].router === 'm7-bpe6.msk.ip.rostelecom.ru' && gTerms[0].iface === 'ae6.6947');
t('grafana без дублей', ctx.ttmParseGrafanaTermination('m7-bpe6.msk.ip.rostelecom.ru [ae6.6947] m7-bpe6.msk.ip.rostelecom.ru [ae6.6947]').length === 1);
t('grafana пусто', ctx.ttmParseGrafanaTermination('No data').length === 0);

// Журнал и версия
t('есть запись 2.21.0', ctx.TTM_CHANGELOG[0].v === '2.21.0' && ctx.TTM_CHANGELOG[0].items.length === 2);
t('есть запись 2.20.1', ctx.TTM_CHANGELOG[1].v === '2.20.1' && ctx.TTM_CHANGELOG[1].items.length === 1);
t('есть запись 2.20.0', ctx.TTM_CHANGELOG[2].v === '2.20.0' && ctx.TTM_CHANGELOG[2].items.length === 2);
t('есть запись 2.19.1', ctx.TTM_CHANGELOG[3].v === '2.19.1' && ctx.TTM_CHANGELOG[3].items.length === 1);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
