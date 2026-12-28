// Регрессия v2.42.0: определение оператора телефона стало надёжным — цепочка источников
// htmlweb.ru (рабочий) → kody.su API → kody.su HTML → офлайн-таблица DEF-кодов.
// kody с ключом 'test' часто исчерпывает лимит (100/сутки) — теперь есть запасные пути.
// Проверка по исходнику + функциональный прогон офлайн-таблицы и маппинга имён.
// Запуск: node test/phone-operator-sources.test.js
const fs = require('fs');
const path = require('path');
const bg = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
const shared = fs.readFileSync(path.join(__dirname, '..', 'shared.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

// Цепочка источников в фоне
const start = bg.indexOf('async function lookupPhoneOperator');
const end = bg.indexOf('// fetch с таймаутом');
const body = bg.slice(start, end);
check('htmlweb — первый источник', body.includes('lookupPhoneHtmlweb(digits)'));
check('порядок: htmlweb → kody API → kody HTML → офлайн DEF',
  body.indexOf('lookupPhoneHtmlweb') < body.indexOf('lookupPhoneKodyApi')
  && body.indexOf('lookupPhoneKodyApi') < body.indexOf('lookupPhoneKodyHtml')
  && body.indexOf('lookupPhoneKodyHtml') < body.indexOf('lookupPhoneDefOffline'));
check('офлайн-запас только после отказа онлайна и не кэшируется', body.includes('offline: true') && body.indexOf('offline: true') > body.indexOf('phoneOperatorCache: Object.fromEntries'));
check('htmlweb URL', bg.includes('https://htmlweb.ru/json/mnp/phone/'));
check('таймаут запроса (не вешает подсказку)', bg.includes('function fetchPhoneTimeout') && bg.includes('AbortController'));
check('источник помечается (htmlweb/kody/def)', bg.includes("source: 'htmlweb'") && bg.includes("source: 'kody'") && bg.includes("source: 'def'"));
// v2.60.1: онлайн-источникам номер уходит с кодом страны — 10 цифр без 7/8 kody определял криво
check('нормализация: 10 цифр → 7+10', body.includes("if (digits.length === 10) digits = '7' + digits;"));
check('нормализация: 8 → 7', body.includes("digits[0] === '8') digits = '7' + digits.slice(1)"));
check('не 11 цифр после нормализации → invalid', body.includes("if (digits.length !== 11) return { status: 'invalid' };"));
check('kody HTML: number=+<11 цифр с 7>', bg.includes("body: 'number=' + encodeURIComponent('+' + digits)"));
check('кэш v2: старые записи без версии игнорируются', body.includes('cached.v === 2') && body.includes('const stored = { ...result, v: 2, at: Date.now() };'));

// Функциональный прогон: вытаскиваем самодостаточные функции из фона и исполняем
const brandSrc = bg.slice(bg.indexOf('function phoneBrandName'), bg.indexOf('async function lookupPhoneKodyApi'));
const defSrc = bg.slice(bg.indexOf('const PHONE_DEF_OPERATORS'), bg.indexOf('// Разбор HTML-выдачи kody.su/check-tel'));
let api = null;
try { api = new Function(brandSrc + '\n' + defSrc + '\nreturn { phoneBrandName, lookupPhoneDefOffline, lookupPhoneAbcOffline };')(); } catch (e) { console.log('ошибка извлечения функций:', e.message); }
check('функции извлекаются и исполняются', !!api);
if (api) {
  const { phoneBrandName, lookupPhoneDefOffline, lookupPhoneAbcOffline } = api;
  check('brand MTC → МТС', phoneBrandName('MTC') === 'МТС');
  check('brand MegaFon → МегаФон', phoneBrandName('MegaFon') === 'МегаФон');
  check('brand Beeline → Билайн', phoneBrandName('Beeline') === 'Билайн');
  check('brand Tele2 → Tele2', phoneBrandName('Tele2') === 'Tele2');
  check('кириллический brand «Ростелеком» → как есть', phoneBrandName('Ростелеком') === 'Ростелеком');
  check('неизвестный brand → используется как есть', phoneBrandName('xxx') === 'xxx');
  const op = (d) => { const r = lookupPhoneDefOffline(d); return r ? r.operator : null; };
  check('DEF 916 → МТС', op('79161234567') === 'МТС');
  check('DEF 985 → МТС', op('79851234567') === 'МТС');
  check('DEF 926 → МегаФон', op('79261234567') === 'МегаФон');
  check('DEF 965 → Билайн', op('79651234567') === 'Билайн');
  check('DEF 900 → Tele2', op('79001234567') === 'Tele2');
  check('DEF 902 (смешанный) → не угадываем', op('79021234567') === null);
  check('DEF 999 (не в таблице) → не угадываем', op('79991234567') === null);
  check('городской 495 через DEF → null (это ABC)', op('74951234567') === null);
  check('10 цифр без кода страны (916…) → МТС', op('9161234567') === 'МТС');
  const abc = (d) => lookupPhoneAbcOffline(d);
  check('ABC 495 → Москва (городской)', abc('74951234567') && abc('74951234567').operator === 'Москва' && abc('74951234567').fixed === true);
  check('ABC 499 → Москва', abc('74991234567') && abc('74991234567').operator === 'Москва');
  check('ABC 812 → Санкт-Петербург', abc('78121234567') && abc('78121234567').operator === 'Санкт-Петербург');
  check('ABC 3012 (4 цифры) → Улан-Удэ', abc('73012123456') && abc('73012123456').operator === 'Улан-Удэ');
  check('ABC 3012 → регион Бурятия', abc('73012123456') && abc('73012123456').region === 'Бурятия');
  check('мобильный 916 через ABC → null', abc('79161234567') === null);
  check('ABC неизвестный код → null', abc('73999123456') === null);
}

// Подсказка показывает источник и оговорку для офлайна
check('тултип: имя источника htmlweb/def/abc/kody', shared.includes("r.source === 'htmlweb' ? 'htmlweb.ru'") && shared.includes("'по коду DEF · офлайн'") && shared.includes("'по коду ABC · офлайн'"));
check('тултип: оговорка «без учёта переноса номера» для DEF', shared.includes('без учёта переноса номера'));
check('тултип: пометка «городской номер» для ABC', shared.includes('городской номер'));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);