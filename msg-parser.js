// msg-parser.js — текст письма из .msg (Outlook, OLE2/CFBF) и .eml для вставки в комментарий.
// Правило пользователя: брать КОНЕЧНЫЙ текст (последний ответ), а не всю переписку —
// цитированная история ниже маркеров «От:/From:/-----Original Message-----/… писал(а):»
// отрезается. Форматирование не сохраняем — только простой текст с переносами строк.
// Чистые функции без DOM/chrome — парсер тестируется в node на реальных письмах.

// HTML тела письма → простой текст (переносы строк сохраняем, теги и стили убираем)
function ttmMsgHtmlToText(html) {
  let s = String(html || '');
  s = s.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(p|div|tr|li|h[1-6]|table|blockquote)>/gi, '\n');
  s = s.replace(/<li[^>]*>/gi, '• ');
  s = s.replace(/<[^>]+>/g, '');
  s = s.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
  return s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Обрезать переписку до последнего ответа: всё, что начинается с маркера цитирования
// (заголовки пересылки, разделители Outlook, строки «>»), отбрасываем
function ttmMsgTrimReply(text) {
  const t = String(text || '').replace(/\r\n?/g, '\n');
  const markers = [
    /^\s*-{2,}\s*(Original Message|Исходное сообщение|Пересылаемое сообщение|Forwarded message)/im,
    /^\s*From:\s+\S/m,                    // Outlook (англ.): From / Sent / To / Subject
    /^\s*От:\s+\S/m,                      // Outlook (рус.): От / Отправлено / Кому / Тема
    /^\s*On .{3,120} wrote:\s*$/im,       // Gmail и др. (англ.)
    /^\s*.{3,120} писал\(а\):\s*$/im,     // Gmail и др. (рус.)
    /^\s*_{10,}\s*$/m,                    // разделитель Outlook
    /^\s*>{1,}/m                          // цитата с «>»
  ];
  let cut = t.length;
  for (const re of markers) {
    const m = re.exec(t);
    if (m && m.index < cut) cut = m.index;
  }
  let head = t.slice(0, cut).trim();
  // системные предупреждения почтовика в начале — не текст клиента, убираем
  const warn = /^(Внимание!?\s*)?(Письмо отправлено внешним отправителем[^\n]*|CAUTION:?\s*This email originated from outside[^\n]*|\[External\][^\n]*)\n+/i;
  for (let i = 0; i < 3 && warn.test(head); i++) head = head.replace(warn, '').trim();
  // если письмо целиком состоит из цитаты — лучше отдать весь текст, чем пустоту
  return head || t.trim();
}

// FILETIME .msg (100-нс интервалы от 1601-01-01) → миллисекунды epoch; мусор → null
function ttmMsgFiletimeToMs(ft) {
  const ms = Number((ft - 116444736000000000n) / 10000n);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

// .msg — составной файл OLE2 (CFBF): заголовок, FAT, каталог, потоки свойств.
// Тело письма: PR_BODY (1000) текст или PR_BODY_HTML (1013); маленькие потоки (<4096)
// лежат в mini-стриме корневого элемента и адресуются через mini FAT
function ttmMsgParseBuffer(buf) {
  const u8 = new Uint8Array(buf);
  if (u8.length < 512) return null;
  const sig = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
  for (let i = 0; i < 8; i++) if (u8[i] !== sig[i]) return null;
  const dv = new DataView(buf);
  const sectorSize = 1 << dv.getUint16(30, true);
  const miniSize = 1 << dv.getUint16(32, true);
  const miniCutoff = dv.getUint32(56, true);
  const firstDir = dv.getUint32(48, true);
  const firstMiniFat = dv.getUint32(60, true);
  const numMiniFat = dv.getUint32(64, true);
  const firstDifat = dv.getUint32(68, true);
  const numDifat = dv.getUint32(72, true);
  const FREE = 0xFFFFFFFF, END = 0xFFFFFFFE;
  const sectOff = (s) => (s + 1) * sectorSize;

  // DIFAT: первые 109 адресов FAT в заголовке, остальные — в цепочке DIFAT-секторов
  const fatSectors = [];
  for (let i = 0; i < 109; i++) {
    const s = dv.getUint32(76 + i * 4, true);
    if (s === FREE || s === END) break;
    fatSectors.push(s);
  }
  const perDifat = sectorSize / 4 - 1;
  let difat = firstDifat;
  for (let k = 0; k < numDifat && difat !== END && difat !== FREE; k++) {
    const off = sectOff(difat);
    if (off + sectorSize > u8.length) break;
    for (let i = 0; i < perDifat; i++) {
      const s = dv.getUint32(off + i * 4, true);
      if (s === FREE || s === END) break;
      fatSectors.push(s);
    }
    difat = dv.getUint32(off + perDifat * 4, true);
  }

  const fat = new Uint32Array(fatSectors.length * (sectorSize / 4));
  fatSectors.forEach((s, idx) => {
    const off = sectOff(s);
    for (let i = 0; i < sectorSize / 4; i++) fat[idx * (sectorSize / 4) + i] = dv.getUint32(off + i * 4, true);
  });
  const chain = (start) => {
    const out = [];
    let s = start, guard = 0;
    while (s !== END && s !== FREE && s < fat.length && guard++ < 200000) { out.push(s); s = fat[s]; }
    return out;
  };
  const readChain = (start, size) => {
    const sectors = chain(start);
    const out = new Uint8Array(size != null ? size : sectors.length * sectorSize);
    let pos = 0;
    for (const s of sectors) {
      const off = sectOff(s);
      const n = Math.min(sectorSize, out.length - pos);
      if (n <= 0 || off + n > u8.length) break;
      out.set(u8.subarray(off, off + n), pos);
      pos += n;
    }
    return out;
  };

  // каталог: записи по 128 байт, имя UTF-16, тип (5=root, 2=поток), старт и размер
  const dirData = readChain(firstDir);
  const entries = [];
  for (let off = 0; off + 128 <= dirData.length; off += 128) {
    const nameLen = new DataView(dirData.buffer, dirData.byteOffset + off, 128).getUint16(64, true);
    if (nameLen < 2 || nameLen > 64) continue;
    let name = '';
    for (let i = 0; i + 2 < nameLen; i += 2) name += String.fromCharCode(dirData[off + i] | (dirData[off + i + 1] << 8));
    const d2 = new DataView(dirData.buffer, dirData.byteOffset + off, 128);
    entries.push({ name, type: dirData[off + 66], start: d2.getUint32(116, true), size: Number(d2.getBigUint64(120, true)) });
  }
  const root = entries.find(e => e.type === 5);
  const miniStream = root && root.size > 0 ? readChain(root.start, root.size) : null;
  let miniFat = null;
  if (miniStream && firstMiniFat !== END && firstMiniFat !== FREE && numMiniFat > 0) {
    const mf = readChain(firstMiniFat, numMiniFat * sectorSize);
    miniFat = new Uint32Array(mf.length / 4);
    for (let i = 0; i < miniFat.length; i++) miniFat[i] = mf[i * 4] | (mf[i * 4 + 1] << 8) | (mf[i * 4 + 2] << 16) | (mf[i * 4 + 3] << 24);
  }
  const readStream = (e) => {
    if (e.size < miniCutoff && e.type !== 5 && miniStream && miniFat) {
      const out = new Uint8Array(e.size);
      let s = e.start, pos = 0, guard = 0;
      while (s !== END && s !== FREE && s < miniFat.length && pos < e.size && guard++ < 200000) {
        const off = s * miniSize;
        const n = Math.min(miniSize, e.size - pos);
        if (off + n > miniStream.length) break;
        out.set(miniStream.subarray(off, off + n), pos);
        pos += n;
        s = miniFat[s];
      }
      return out;
    }
    return readChain(e.start, e.size);
  };
  const decode = (bytes, unicode) => unicode
    ? new TextDecoder('utf-16le').decode(bytes)
    : new TextDecoder('windows-1251').decode(bytes);
  const prop = (tag, type) => entries.find(e => e.name === '__substg1.0_' + tag + type);
  const propText = (tag) => {
    const u = prop(tag, '001F');
    if (u) return decode(readStream(u), true).replace(/\0+$/, '');
    const a = prop(tag, '001E');
    if (a) return decode(readStream(a), false).replace(/\0+$/, '');
    return '';
  };

  // время отправки/доставки: PR_CLIENT_SUBMIT_TIME (0039) / PR_MESSAGE_DELIVERY_TIME (0E06), FILETIME
  const propDate = (tag) => {
    const e = prop(tag, '0040');
    if (!e || e.size < 8) return null;
    const b = readStream(e);
    if (b.length < 8) return null;
    return ttmMsgFiletimeToMs(new DataView(b.buffer, b.byteOffset, b.byteLength).getBigUint64(0, true));
  };
  let body = propText('1000'); // PR_BODY — простой текст
  if (!body.trim()) {
    let html = propText('1013'); // PR_BODY_HTML
    if (!html.trim()) {
      const bin = prop('1013', '0102');
      if (bin) html = new TextDecoder('utf-8').decode(readStream(bin));
    }
    if (html.trim()) body = ttmMsgHtmlToText(html);
  }
  if (!body.trim()) return null;
  return {
    subject: propText('0037'),
    from: propText('0042') || propText('0C1A'),
    date: propDate('0039') || propDate('0E06'),
    body: body.replace(/\0+$/, '')
  };
}

// .eml — MIME: заголовки + тело; multipart берём первую text/plain (или text/html) часть,
// декодируем quoted-printable / base64
function ttmMsgParseEml(raw) {
  const norm = String(raw || '').replace(/\r\n?/g, '\n');
  const decodePart = (headers, body) => {
    const enc = ((headers.match(/^Content-Transfer-Encoding:\s*([^\n]+)/im) || [])[1] || '').trim().toLowerCase();
    if (enc === 'base64') {
      try {
        const bin = atob(body.replace(/\s+/g, ''));
        const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
        return new TextDecoder('utf-8').decode(bytes);
      } catch (e) { return body; }
    }
    if (enc === 'quoted-printable') {
      const s = body.replace(/=\n/g, '');
      const bytes = [];
      for (let i = 0; i < s.length; i++) {
        if (s[i] === '=' && /^[0-9a-f]{2}$/i.test(s.slice(i + 1, i + 3))) {
          bytes.push(parseInt(s.slice(i + 1, i + 3), 16));
          i += 2;
        } else bytes.push(s.charCodeAt(i) & 0xFF);
      }
      return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
    }
    return body;
  };
  const splitHeaders = (s) => {
    const i = s.indexOf('\n\n');
    return i >= 0 ? [s.slice(0, i), s.slice(i + 2)] : [s, ''];
  };
  const [headers, bodyRaw] = splitHeaders(norm);
  const subject = ((headers.match(/^Subject:\s*([^\n]+)/im) || [])[1] || '').trim();
  const from = ((headers.match(/^From:\s*([^\n]+)/im) || [])[1] || '').trim();
  const dateHdr = ((headers.match(/^Date:\s*([^\n]+)/im) || [])[1] || '').trim();
  const dateMs = dateHdr ? Date.parse(dateHdr) : NaN;
  const date = Number.isFinite(dateMs) ? dateMs : null;
  const ct = (headers.match(/^Content-Type:\s*([^\n;]+)/im) || [])[1] || '';
  let body = '';
  if (/multipart\//i.test(ct)) {
    const b = (headers.match(/boundary="?([^"\n;]+)"?/i) || [])[1];
    if (b) {
      const parts = bodyRaw.split('--' + b).slice(1);
      const pick = parts.find(p => /Content-Type:\s*text\/plain/i.test(p)) || parts.find(p => /Content-Type:\s*text\/html/i.test(p));
      if (pick) {
        const [ph, pb] = splitHeaders(pick.replace(/^\n+/, ''));
        body = /text\/html/i.test(ph) ? ttmMsgHtmlToText(decodePart(ph, pb)) : decodePart(ph, pb);
      }
    }
  } else if (/text\/html/i.test(ct)) {
    body = ttmMsgHtmlToText(decodePart(headers, bodyRaw));
  } else {
    body = decodePart(headers, bodyRaw);
  }
  if (!body.trim()) return null;
  return { subject, from, date, body };
}

// Компактный текст для комментария: в письмах Outlook много пустых и пробельных строк
// («дыры» между строками) и пробелы на концах — для комментария ТТМ убираем их совсем
function ttmMsgTidyText(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(l => l.replace(/^[ \t\u00A0]+|[ \t\u00A0]+$/g, ''))
    .filter(l => l.length > 0)
    .join('\n')
    .trim();
}

// Файл письма → { subject, from, body } с уже обрезанным до последнего ответа текстом.
// Не письмо / не удалось разобрать → null
async function ttmMsgParseFile(file) {
  try {
    if (!file || typeof file.arrayBuffer !== 'function') return null;
    const name = String(file.name || '').toLowerCase();
    const buf = await file.arrayBuffer();
    const u8 = new Uint8Array(buf);
    const isOle = u8.length > 8 && u8[0] === 0xD0 && u8[1] === 0xCF && u8[2] === 0x11 && u8[3] === 0xE0;
    let parsed = null;
    if (isOle || name.endsWith('.msg')) parsed = ttmMsgParseBuffer(buf);
    else if (name.endsWith('.eml') || /^from |^return-path:|^received:/im.test(new TextDecoder('utf-8').decode(u8.subarray(0, Math.min(512, u8.length))))) {
      parsed = ttmMsgParseEml(new TextDecoder('utf-8').decode(buf));
    }
    if (!parsed || !parsed.body || !parsed.body.trim()) return null;
    return { subject: parsed.subject || '', from: parsed.from || '', date: parsed.date || null, body: ttmMsgTidyText(ttmMsgTrimReply(parsed.body)) };
  } catch (e) {
    console.warn('[TTM] разбор письма:', e);
    return null;
  }
}
