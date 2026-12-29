// Тест парсера писем msg-parser.js: синтетический .msg (OLE2/CFBF, mini-стрим и обычный),
// .eml (quoted-printable/base64/multipart) и обрезка переписки до последнего ответа.
// Запуск: node test/msg-parser.test.js
const fs = require('fs');
const path = require('path');
eval(fs.readFileSync(path.join(__dirname, '..', 'msg-parser.js'), 'utf8'));

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

// ---- сборка синтетического .msg (CFBF, сектор 512) ----
function buildMsg(body, subject, bodyInMini, dateMs) {
  const S = 512;
  const enc = (s) => { const b = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { b[i * 2] = s.charCodeAt(i) & 255; b[i * 2 + 1] = s.charCodeAt(i) >> 8; } return b; };
  const bodyB = enc(body), subjB = enc(subject);
  const nSubjMini = Math.ceil(subjB.length / 64);
  const nBodyMini = Math.ceil(bodyB.length / 64);
  // PR_CLIENT_SUBMIT_TIME (0039/0040) — FILETIME, 8 байт, всегда в mini-стриме
  const dateB = dateMs != null ? (() => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(dateMs) * 10000n + 116444736000000000n, true); return b; })() : null;
  const dateStart = nSubjMini + (bodyInMini ? nBodyMini : 0);
  const bodySectors = Math.ceil(bodyB.length / S);
  const total = bodyInMini ? 4 : 4 + bodySectors;
  const out = new Uint8Array((total + 1) * S);
  const dv = new DataView(out.buffer);
  const w32 = (off, v) => dv.setUint32(off, v >>> 0, true);
  [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1].forEach((b, i) => out[i] = b);
  dv.setUint16(26, 3, true); dv.setUint16(28, 0xFFFE, true);
  dv.setUint16(30, 9, true); dv.setUint16(32, 6, true);
  w32(44, 1); w32(48, 1); w32(56, 4096);
  w32(60, 3); w32(64, 1); w32(68, 0xFFFFFFFE); w32(72, 0);
  for (let i = 0; i < 109; i++) w32(76 + i * 4, i === 0 ? 0 : 0xFFFFFFFF);
  const fat = new Array(S / 4).fill(0xFFFFFFFF);
  fat[0] = 0xFFFFFFFD; fat[1] = 0xFFFFFFFE; fat[2] = 0xFFFFFFFE; fat[3] = 0xFFFFFFFE;
  if (!bodyInMini) for (let i = 0; i < bodySectors; i++) fat[4 + i] = i === bodySectors - 1 ? 0xFFFFFFFE : 5 + i;
  fat.forEach((v, i) => w32(S + i * 4, v));
  const dirOff = 2 * S;
  const entry = (idx, name, type, start, size) => {
    const off = dirOff + idx * 128;
    const nb = enc(name + '\0');
    out.set(nb, off);
    dv.setUint16(off + 64, nb.length, true);
    out[off + 66] = type; out[off + 67] = 1;
    w32(off + 68, 0xFFFFFFFF); w32(off + 72, 0xFFFFFFFF); w32(off + 76, 0xFFFFFFFF);
    w32(off + 116, start);
    dv.setBigUint64(off + 120, BigInt(size), true);
  };
  entry(0, 'Root Entry', 5, 2, S);
  entry(1, '__substg1.0_0037001F', 2, 0, subjB.length);
  entry(2, '__substg1.0_1000001F', 2, bodyInMini ? nSubjMini : 4, bodyB.length);
  if (dateB) entry(3, '__substg1.0_00390040', 2, dateStart, 8);
  out.set(subjB, 3 * S);
  if (bodyInMini) out.set(bodyB, 3 * S + nSubjMini * 64);
  else out.set(bodyB, 5 * S);
  if (dateB) out.set(dateB, 3 * S + dateStart * 64);
  const mf = new Array(S / 4).fill(0xFFFFFFFF);
  for (let i = 0; i < nSubjMini; i++) mf[i] = i === nSubjMini - 1 ? 0xFFFFFFFE : i + 1;
  if (bodyInMini) for (let i = 0; i < nBodyMini; i++) mf[nSubjMini + i] = i === nBodyMini - 1 ? 0xFFFFFFFE : nSubjMini + i + 1;
  if (dateB) mf[dateStart] = 0xFFFFFFFE;
  mf.forEach((v, i) => w32(4 * S + i * 4, v));
  return out.buffer;
}
const fileLike = (name, buf) => ({ name, size: buf.byteLength, arrayBuffer: async () => buf });

(async () => {
  // .msg: маленький поток (mini-стрим)
  {
    const body = 'Добрый день!\nПроблема актуальна.\n';
    const buf = buildMsg(body, 'Тема письма', true);
    const r = ttmMsgParseBuffer(buf);
    check('msg mini: тело разобрано', !!r && r.body === body);
    check('msg mini: тема разобрана', !!r && r.subject === 'Тема письма');
  }
  // .msg: большой поток (обычная FAT-цепочка, >4096)
  {
    const body = 'Строка ответа. '.repeat(700); // ~10500 байт в UTF-16
    const buf = buildMsg(body, 'Длинное письмо', false);
    const r = ttmMsgParseBuffer(buf);
    check('msg fat: длинное тело разобрано', !!r && r.body === body);
  }
  // .msg через ttmMsgParseFile + обрезка переписки
  {
    const body = 'Коллеги, просьба уточнить сроки.\n________________________________\n\nFrom: a@b.ru\nDate: x\nTo: c@d.ru\n\nСтарый текст';
    const buf = buildMsg(body, 'RE: Тема', true);
    const r = await ttmMsgParseFile(fileLike('letter.msg', buf));
    check('msg file: обрезано до последнего ответа', !!r && r.body === 'Коллеги, просьба уточнить сроки.');
  }
  // не-письмо → null
  {
    const r = await ttmMsgParseFile(fileLike('doc.pdf', new Uint8Array([1, 2, 3, 4]).buffer));
    check('не-письмо → null', r === null);
  }

  // ---- v2.60.18: время прихода письма ----
  check('filetime: FILETIME → ms epoch', ttmMsgFiletimeToMs(116444736000000000n + 10000000n) === 1000);
  {
    const when = Date.parse('2026-12-29T13:00:00+03:00');
    const buf = buildMsg('Ответ.', 'Тема', true, when);
    const r = ttmMsgParseBuffer(buf);
    check('msg: дата из PR_CLIENT_SUBMIT_TIME (0039)', !!r && r.date === when);
    const f = await ttmMsgParseFile(fileLike('letter.msg', buf));
    check('msg file: дата проходит через ttmMsgParseFile', !!f && f.date === when);
    const noDate = ttmMsgParseBuffer(buildMsg('Ответ.', 'Тема', true));
    check('msg без даты — null', !!noDate && noDate.date == null);
  }
  {
    const raw = 'Subject: T\r\nDate: Tue, 29 Dec 2026 13:00:00 +0300\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nОтвет.';
    const r = await ttmMsgParseFile(fileLike('letter.eml', new TextEncoder().encode(raw).buffer));
    check('eml: дата из заголовка Date', !!r && r.date === Date.parse('Tue, 29 Dec 2026 13:00:00 +0300'));
  }

  // ---- обрезка переписки ----
  check('trim: От:', ttmMsgTrimReply('Ответ клиенту.\n\nОт: Иванов\nОтправлено: вчера\nКому: нам\n\nЦитата') === 'Ответ клиенту.');
  check('trim: From:', ttmMsgTrimReply('Reply text.\n\nFrom: Ivanov\nSent: yesterday\n\nOld') === 'Reply text.');
  check('trim: Original Message', ttmMsgTrimReply('Ответ.\n\n-----Original Message-----\nFrom: x') === 'Ответ.');
  check('trim: Исходное сообщение', ttmMsgTrimReply('Ответ.\n\n-----Исходное сообщение-----\nОт: x') === 'Ответ.');
  check('trim: писал(а)', ttmMsgTrimReply('Ответ.\n\n01.12.2026, 10:00, Иванов писал(а):\n> старое') === 'Ответ.');
  check('trim: On wrote', ttmMsgTrimReply('Reply.\n\nOn Mon, Dec 1, 2026 at 10:00 AM Ivanov <a@b> wrote:\n> old') === 'Reply.');
  check('trim: цитата с >', ttmMsgTrimReply('Ответ.\n> цитата\n> ещё') === 'Ответ.');
  check('trim: плашка внешнего отправителя', ttmMsgTrimReply('Письмо отправлено внешним отправителем. Не переходите по ссылкам!\n\nДобрый день!\nПроблема актуальна') === 'Добрый день!\nПроблема актуальна');
  check('trim: только цитата → не пустота', ttmMsgTrimReply('> только цитата').length > 0);
  check('trim: без маркеров → весь текст', ttmMsgTrimReply('Просто текст письма.') === 'Просто текст письма.');

  // ---- HTML → текст ----
  check('html: теги и переносы', ttmMsgHtmlToText('<p>Первая</p><p>Вторая<br>строка</p>') === 'Первая\nВторая\nстрока');
  check('html: сущности', ttmMsgHtmlToText('<div>a &amp; b &lt;tag&gt; &nbsp;x</div>') === 'a & b <tag>  x');

  // ---- .eml ----
  {
    const qp = 'Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n=D0=9E=D1=82=D0=B2=D0=B5=D1=82=20=D0=BA=D0=BB=D0=B8=D0=B5=D0=BD=D1=82=D1=83\r\n\r\nFrom: old@x.ru\r\n\r\n=D1=81=D1=82=D0=B0=D1=80=D0=BE=D0=B5';
    const r = await ttmMsgParseFile(fileLike('letter.eml', new TextEncoder().encode(qp).buffer));
    check('eml: quoted-printable + обрезка', !!r && r.body === 'Ответ клиенту');
  }
  {
    const b64 = Buffer.from('Ответ по базе64.\n\nОт: старый@x.ru\n\nцитата', 'utf8').toString('base64');
    const raw = 'Subject: Test\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + b64;
    const r = await ttmMsgParseFile(fileLike('letter.eml', new TextEncoder().encode(raw).buffer));
    check('eml: base64 + обрезка', !!r && r.body === 'Ответ по базе64.');
  }
  {
    const raw = 'Subject: Multi\r\nContent-Type: multipart/alternative; boundary="BOUND"\r\n\r\n--BOUND\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nТекстовая часть\r\n\r\nFrom: x@y\r\n\r\nстарое\r\n--BOUND\r\nContent-Type: text/html\r\n\r\n<p>HTML часть</p>\r\n--BOUND--';
    const r = await ttmMsgParseFile(fileLike('letter.eml', new TextEncoder().encode(raw).buffer));
    check('eml: multipart берёт text/plain', !!r && r.body === 'Текстовая часть');
  }

  // ---- компактный текст: без пустых/пробельных строк и пробелов по краям ----
  check('tidy: пустые строки убраны', ttmMsgTidyText('Добрый день!\n\n\nПроблема актуальна\n \nКоллеги, сроки?') === 'Добрый день!\nПроблема актуальна\nКоллеги, сроки?');
  check('tidy: пробелы по краям строк убраны', ttmMsgTidyText('  Строка один  \n\tСтрока два\t') === 'Строка один\nСтрока два');
  check('tidy: неразрывные пробелы тоже', ttmMsgTidyText('Текст\u00A0\n\u00A0\nЕщё') === 'Текст\nЕщё');
  {
    const body = 'Добрый день!\n\n \nПроблема актуальна\n\nКоллеги, просьба уточнить сроки. \n________________________________\n\nFrom: a@b.ru\n\nстарое';
    const buf = buildMsg(body, 'RE: Тема', true);
    const r = await ttmMsgParseFile(fileLike('letter.msg', buf));
    check('msg file: итог компактный, без дыр', !!r && r.body === 'Добрый день!\nПроблема актуальна\nКоллеги, просьба уточнить сроки.');
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
