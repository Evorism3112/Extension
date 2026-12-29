// shared.js — общие помощники для content script, попапа, окна звонков и быстрого поиска.
// Подключается ПЕРВЫМ (manifest content_scripts и <script> в html-страницах расширения),
// поэтому всё объявленное здесь доступно остальным файлам как глобальные функции.

// Экранирование для вставки данных в innerHTML. Всё, что пришло из ТТМ или введено руками
// (статусы, имена клиентов, ФИО, номера), идёт только через неё: раньше символ «<» в названии
// клиента ломал вёрстку, а на странице это ещё и дыра для внедрения HTML
function ttmEsc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// Безопасный URL для href: только http(s) и относительные ссылки внутри ТТМ
function ttmSafeUrl(url) {
  const u = String(url || '').trim();
  if (!u) return '#';
  if (/^https?:\/\//i.test(u) || u.startsWith('#') || u.startsWith('/')) return ttmEsc(u);
  return '#';
}

// Цвет для style="" — только #hex / rgb()/rgba() / имя цвета, иначе пусто
function ttmSafeColor(color) {
  const c = String(color || '').trim();
  return /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]{3,20})$/i.test(c) ? c : '';
}

// ============ Общая блокировка записи в chrome.storage ============
// Саму очередь держит фоновый скрипт (одна на всё расширение). Здесь — только клиент.
// Если фон недоступен (перезагрузка расширения), работаем без блокировки, как раньше.
function ttmWithStorageLock(fn) {
  return new Promise((resolve) => {
    let finished = false;
    const run = (token) => {
      const done = () => {
        if (finished) return;
        finished = true;
        if (token != null) {
          try { chrome.runtime.sendMessage({ action: 'lockRelease', token }).catch(() => {}); } catch (e) { /* ignore */ }
        }
        resolve();
      };
      try { fn(done); } catch (e) { console.error('[TTM] storage lock:', e); done(); }
    };
    try {
      chrome.runtime.sendMessage({ action: 'lockAcquire' })
        .then((r) => run(r && r.token != null ? r.token : null))
        .catch(() => run(null));
    } catch (e) {
      run(null);
    }
  });
}

// Атомарное «прочитал → изменил → записал».
// mutator(data) возвращает { set: {...}, after: () => {} } или null, если писать нечего
function ttmLockedUpdate(defaults, mutator) {
  return ttmWithStorageLock((done) => {
    chrome.storage.local.get(defaults, (data) => {
      let res = null;
      try { res = mutator(data); } catch (e) { console.error('[TTM] lockedUpdate:', e); }
      const finish = () => {
        done();
        if (res && res.after) { try { res.after(); } catch (e) { console.error('[TTM]', e); } }
      };
      if (!res || !res.set) { finish(); return; }
      chrome.storage.local.set(res.set, finish);
    });
  });
}

// Отметить событие журнала прочитанным/непрочитанным и пересчитать счётчик
function ttmSetEventRead(logId, read) {
  return ttmLockedUpdate({ changeLog: [] }, (data) => {
    const updated = (data.changeLog || []).map(ev => ev.logId === logId ? { ...ev, read } : ev);
    return { set: { changeLog: updated, unreadCount: updated.filter(ev => !ev.read).length } };
  });
}

function ttmMarkAllEventsRead() {
  return ttmLockedUpdate({ changeLog: [] }, (data) => {
    const updated = (data.changeLog || []).map(ev => ev.read ? ev : { ...ev, read: true });
    return { set: { changeLog: updated, unreadCount: 0 } };
  });
}

// Добавить/убрать тикеты из избранного. op: 'add' | 'remove' | 'toggle'
function ttmUpdateFavorites(ids, op, after) {
  const list = (Array.isArray(ids) ? ids : [ids]).map(x => String(x).replace(/\D/g, '')).filter(Boolean);
  return ttmLockedUpdate({ favoriteTickets: [] }, (data) => {
    const current = (data.favoriteTickets || []).map(String);
    let next = current.slice();
    list.forEach(id => {
      const has = next.includes(id);
      if ((op === 'add' || op === 'toggle') && !has) next.push(id);
      else if ((op === 'remove' || op === 'toggle') && has) next = next.filter(x => x !== id);
    });
    const changed = next.length !== current.length || next.some((x, i) => x !== current[i]);
    return {
      set: changed ? { favoriteTickets: next } : null,
      after: () => after && after(next, current)
    };
  });
}

// Сколько тикетов закрыто (по журналу переходов и по явной отметке закрытия макросом)
function countClosedTickets(data, closeTypes, sinceMs) {
  const set = new Set();
  (data.changeLog || []).forEach(ev => {
    if (ev.changeType === 'status' && closeTypes.includes((ev.toStatus || '').toLowerCase()) &&
        (!sinceMs || (ev.capturedAt && ev.capturedAt >= sinceMs))) set.add(String(ev.ticketId));
  });
  (data.closedLog || []).forEach(r => {
    if (!sinceMs || (r.at && r.at >= sinceMs)) set.add(String(r.ticket));
  });
  return set.size;
}

// Телефон без ведущей 7/8: «+7 (912) 345-67-89» → «9123456789». Для поиска совпадений
function ttmPhoneDigits(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  return d.length === 11 && (d[0] === '7' || d[0] === '8') ? d.slice(1) : d;
}

// ============ Текст комментария звонка — один шаблон для панели на странице и окна «Звонки» ============
// formatPhone — как печатать номер (на странице ТТМ — без ведущей 7, в окне — как ввели)
function ttmFormatCallContacts(v, formatPhone) {
  const fmt = formatPhone || ((p) => p);
  const parts = [];
  [1, 2, 3].forEach(n => {
    const phone = v['phone' + n];
    if (!phone) return;
    let entry = fmt(phone);
    if (v['ext' + n]) entry += ` доб.${v['ext' + n]}`;
    // Контакт 1 = сам обратившийся (номер совпадает) — подставляем его имя, если своё не вписали
    const name = v['name' + n] || (n === 1 && v.name && ttmPhoneDigits(phone) === ttmPhoneDigits(v.callerphone) ? v.name : '');
    if (name) entry += ` - ${name}`;
    parts.push(entry);
  });
  // Отдельных контактов не вписали — берём номер обратившегося
  if (!parts.length && v.callerphone) {
    parts.push(fmt(v.callerphone) + (v.name ? ` - ${v.name}` : ''));
  }
  return parts.join('; ');
}

// «Вход» — строка для задания «Запрос клиента»: «ВХ <имя> <номер> - <комментарий>»
function ttmBuildEntryText(v, formatPhone) {
  const fmt = formatPhone || ((p) => p);
  const comment = (v['entry-comment'] || '').trim() || 'Уточнил статус заявки';
  const who = [(v.name || '').trim(), v.callerphone ? fmt(v.callerphone) : ''].filter(Boolean).join(' ');
  return `ВХ ${who ? who + ' ' : ''}- ${comment}`;
}

function ttmBuildCallText(v, formatPhone) {
  // «Дописать в комментарий» — свой текст оператора в конец, сам шаблон выше не меняется
  const extra = String(v.append || '').trim();
  const withAppend = (text) => extra ? text + '\n' + extra : text;
  // «Вход» — короткий сценарий, просто одна строка комментария
  if (v.info === 'Вход') return withAppend(ttmBuildEntryText(v, formatPhone));

  const isPhone = v.info === 'Телефон' || v.info === 'ВАТС';
  // Несколько адресов перечисляются через «; », а у L2 VPN это точки А и Б, между которыми связь
  const addresses = [v.address, v.address2, v.address3].map(a => String(a || '').trim()).filter(Boolean);
  const addressText = v.info === 'L2 VPN'
    ? addresses.map((a, i) => `${i === 0 ? 'Точка А' : 'Точка Б'}: ${a}`).join('; ')
    : addresses.join('; ');
  const lines = [
    v.info || 'Обращение',
    `1. Кто обратился: ${v.name || ''}`,
    `2. Категория: ${v.info || ''}`,
    `3. Суть проблемы: ${v.issue || ''}`,
    `4. Организация: ${v.org || ''}`,
    `5. Адрес предоставления услуги: ${addressText}`,
    `6. Время возникновения: ${v.issuetime || ''}`,
    `7. Доп информация: ${v.identifier || ''}`,
    `8. Контактный номер: ${ttmFormatCallContacts(v, formatPhone)}`,
    `9. График работы: ${v.schedule || ''}`,
    `10. ЭП: ${v.power || ''}`
  ];
  if (isPhone) {
    const pp = v.phoneproblem || '';
    lines.push(`11. Проблемный номер: ${pp}${pp ? ` (${pp.length} символов)` : ''}`);
    lines.push(`12. Наличие Мини АТС: ${v.pbxcheck || ''}`);
    lines.push(`13. Проводилась ли проверка ТА: ${v.tacheck || ''}`);
    lines.push(`14. Принадлежность номера к ВАТС: ${v.vats || ''}`);
  } else {
    // Единый шаблон «Интернет» для всех категорий кроме «Телефон»
    lines.push(`11. Перезагрузка оборудования: ${v.reboot || ''}`);
  }
  return withAppend(lines.join('\n'));
}

// Номер и имя обратившегося сами дублируются в «Контакт 1», пока его не правили руками —
// чтобы «→ Вставить в ТТМ» сразу работал. prefix: 'cf-' (панель на странице) или 'f-' (окно)
function ttmWireCallerMirror(prefix, onChange) {
  const pairs = [['callerphone', 'phone1'], ['name', 'name1']];
  pairs.forEach(([src, dst]) => {
    const s = document.getElementById(prefix + src);
    const d = document.getElementById(prefix + dst);
    if (!s || !d) return;
    let lastMirrored = d.value;
    s.addEventListener('input', () => {
      if (!d.value || d.value === lastMirrored) {
        d.value = s.value;
        lastMirrored = s.value;
        if (onChange) onChange();
      }
    });
  });
}

// ============ Горячие клавиши (переназначаются в настройках) ============
// Сочетание хранится как { ctrl, alt, shift, meta, code }. code — физическая клавиша
// (KeyQ, F2, Digit1…), поэтому сочетание работает в любой раскладке: Ctrl+Q = Ctrl+Й.
// null — сочетание отключено.
// «Быстрый поиск» — особый: это команда Chrome (работает в любой вкладке, даже не на ТТМ),
// поменять её может только сам Chrome на странице chrome://extensions/shortcuts —
// из настроек открываем туда.

const TTM_QUICK_SEARCH_COMMAND = 'open-quick-search';

const TTM_HOTKEY_DEFAULTS = {
  callsPanel: { ctrl: true, alt: false, shift: false, meta: false, code: 'KeyQ' },
  macroMenu: { ctrl: false, alt: false, shift: false, meta: false, code: 'F2' },
  notifPanel: { ctrl: true, alt: false, shift: true, meta: false, code: 'KeyY' },
  markAllRead: { ctrl: true, alt: false, shift: true, meta: false, code: 'KeyU' }
};

const TTM_HOTKEY_META = [
  { id: 'quickSearch', title: 'Быстрый поиск ТТ и входящий звонок', desc: 'Панель поиска поверх любой страницы', chrome: true },
  { id: 'callsPanel', title: 'Панель «Звонки»', desc: 'Открыть/закрыть на странице ТТМ' },
  { id: 'macroMenu', title: 'Меню макросов', desc: 'Шаблоны комментариев, закрытие заявки и т.д.' },
  { id: 'notifPanel', title: 'Панель уведомлений', desc: 'Открыть/закрыть ленту изменений' },
  { id: 'markAllRead', title: 'Отметить всё прочитанным', desc: 'Все события в ленте' }
];

// Сочетания, которые Chrome не отдаёт странице — назначать их бессмысленно
const TTM_HOTKEY_RESERVED = ['Ctrl+T', 'Ctrl+W', 'Ctrl+N', 'Ctrl+Shift+N', 'Ctrl+Shift+T', 'Ctrl+Shift+W', 'Ctrl+Tab', 'Ctrl+Shift+Tab', 'Alt+F4', 'Ctrl+F4'];

function ttmHotkeyKeyName(code) {
  if (!code) return '';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return 'Num' + code.slice(6);
  const names = {
    Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
    Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Space: 'Пробел',
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Enter: 'Enter', Insert: 'Ins',
    Delete: 'Del', Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn'
  };
  return names[code] || code;
}

function ttmHotkeyLabel(hk) {
  if (!hk || !hk.code) return '';
  const parts = [];
  if (hk.ctrl) parts.push('Ctrl');
  if (hk.alt) parts.push('Alt');
  if (hk.shift) parts.push('Shift');
  if (hk.meta) parts.push('Win');
  parts.push(ttmHotkeyKeyName(hk.code));
  return parts.join('+');
}

function ttmHotkeyFromEvent(e) {
  if (!e || !e.code || /^(Control|Alt|Shift|Meta|OS)(Left|Right)?$/.test(e.code)) return null;
  return { ctrl: !!e.ctrlKey, alt: !!e.altKey, shift: !!e.shiftKey, meta: !!e.metaKey, code: e.code };
}

function ttmHotkeyMatch(e, hk) {
  return !!hk && !!hk.code && e.code === hk.code &&
    !!e.ctrlKey === !!hk.ctrl && !!e.altKey === !!hk.alt &&
    !!e.shiftKey === !!hk.shift && !!e.metaKey === !!hk.meta;
}

// Почему сочетание нельзя назначить (или '' если можно)
function ttmHotkeyProblem(hk) {
  if (!hk) return '';
  const isFKey = /^F([1-9]|1[0-2])$/.test(hk.code);
  if (!isFKey && !hk.ctrl && !hk.alt && !hk.meta) return 'Нужен Ctrl или Alt (или клавиша F1–F12), иначе будет мешать печатать';
  if (TTM_HOTKEY_RESERVED.includes(ttmHotkeyLabel(hk))) return 'Это сочетание Chrome оставляет себе';
  return '';
}

function ttmHotkeysFromStorage(raw) {
  const out = {};
  Object.keys(TTM_HOTKEY_DEFAULTS).forEach(id => {
    const v = raw && Object.prototype.hasOwnProperty.call(raw, id) ? raw[id] : undefined;
    out[id] = v === undefined ? { ...TTM_HOTKEY_DEFAULTS[id] } : (v && v.code ? v : null);
  });
  return out;
}

function ttmLoadHotkeys(cb) {
  chrome.storage.local.get({ hotkeys: {} }, (d) => cb(ttmHotkeysFromStorage(d.hotkeys)));
}

// Текущее сочетание быстрого поиска (команда Chrome). Со страницы ТТМ chrome.commands
// недоступен — спрашиваем фон
function ttmGetQuickSearchShortcut(cb) {
  const pick = (list) => {
    const c = (list || []).find(x => x.name === TTM_QUICK_SEARCH_COMMAND);
    cb(c ? (c.shortcut || '') : '');
  };
  if (chrome.commands && chrome.commands.getAll) {
    chrome.commands.getAll(pick);
  } else {
    try {
      chrome.runtime.sendMessage({ action: 'getCommands' }).then(r => pick(r && r.commands)).catch(() => cb(''));
    } catch (e) { cb(''); }
  }
}

function ttmOpenShortcutsPage() {
  try { chrome.runtime.sendMessage({ action: 'openShortcutsPage' }).catch(() => {}); } catch (e) { /* ignore */ }
}

function ttmEnsureHotkeyStyle() {
  if (document.getElementById('ttm-hk-style')) return;
  const st = document.createElement('style');
  st.id = 'ttm-hk-style';
  st.textContent = `
    .ttm-hk-list{display:flex;flex-direction:column;gap:6px}
    .ttm-hk-row{display:flex;align-items:center;gap:10px;padding:7px 9px;border-radius:8px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07)}
    .ttm-hk-text{flex:1;min-width:0}
    .ttm-hk-title{font-size:12.5px;font-weight:600;color:#e6e8eb}
    .ttm-hk-desc{font-size:11px;color:#98a1ac;margin-top:2px}
    .ttm-hk-warn{font-size:11px;color:#d4b062;margin-top:3px}
    .ttm-hk-key{min-width:96px;padding:5px 10px;border-radius:6px;border:1px solid rgba(255,255,255,0.16);background:#262b33;color:#e6e8eb;font:600 12px/1.2 Consolas,'JetBrains Mono',monospace;cursor:pointer;text-align:center;white-space:nowrap}
    .ttm-hk-key:hover{border-color:#5b8def}
    .ttm-hk-key.capturing{border-color:#5b8def;background:rgba(91,141,239,0.15);font-family:inherit;font-weight:500}
    .ttm-hk-key.off{color:#98a1ac;font-weight:500}
    .ttm-hk-reset{background:transparent;border:none;color:#98a1ac;cursor:pointer;font-size:14px;padding:2px 4px}
    .ttm-hk-reset:hover{color:#e6e8eb}
    .ttm-hk-hint{font-size:11px;color:#98a1ac;margin-top:4px;line-height:1.4}
  `;
  (document.head || document.documentElement).appendChild(st);
}

// Блок настроек горячих клавиш. Клик по сочетанию → нажать новое; Esc — отмена,
// Backspace/Delete — отключить; ↺ — вернуть по умолчанию
function ttmRenderHotkeySettings(container) {
  if (!container) return;
  ttmEnsureHotkeyStyle();

  chrome.storage.local.get({ hotkeys: {} }, (d) => {
    const stored = { ...(d.hotkeys || {}) };
    const current = ttmHotkeysFromStorage(stored);

    ttmGetQuickSearchShortcut((quickShortcut) => {
      container.innerHTML = '';
      const list = document.createElement('div');
      list.className = 'ttm-hk-list';

      TTM_HOTKEY_META.forEach(meta => {
        const row = document.createElement('div');
        row.className = 'ttm-hk-row';
        const hk = meta.chrome ? null : current[meta.id];
        const label = meta.chrome ? (quickShortcut || 'не назначено') : (hk ? ttmHotkeyLabel(hk) : 'отключено');

        let warn = '';
        if (!meta.chrome && hk) {
          const lbl = ttmHotkeyLabel(hk);
          const dup = TTM_HOTKEY_META.find(m => !m.chrome && m.id !== meta.id && current[m.id] && ttmHotkeyLabel(current[m.id]) === lbl);
          if (dup) warn = `Совпадает с: ${dup.title}`;
          else if (quickShortcut && quickShortcut.replace(/\s/g, '') === lbl) warn = 'Совпадает с быстрым поиском — сработает только поиск';
        }

        row.innerHTML = `
          <div class="ttm-hk-text">
            <div class="ttm-hk-title">${ttmEsc(meta.title)}</div>
            <div class="ttm-hk-desc">${ttmEsc(meta.desc)}</div>
            ${warn ? `<div class="ttm-hk-warn">⚠ ${ttmEsc(warn)}</div>` : ''}
          </div>
          <button type="button" class="ttm-hk-key${(meta.chrome ? !quickShortcut : !hk) ? ' off' : ''}" title="${meta.chrome ? 'Открыть настройки сочетаний Chrome' : 'Нажмите, затем нужное сочетание'}">${ttmEsc(label)}</button>
          ${meta.chrome ? '' : '<button type="button" class="ttm-hk-reset" title="По умолчанию">↺</button>'}`;

        const keyBtn = row.querySelector('.ttm-hk-key');
        if (meta.chrome) {
          keyBtn.addEventListener('click', ttmOpenShortcutsPage);
        } else {
          keyBtn.addEventListener('click', () => {
            if (window.__ttmHotkeyCapturing) return;
            window.__ttmHotkeyCapturing = true;
            keyBtn.classList.add('capturing');
            keyBtn.textContent = 'Нажмите сочетание…';
            const done = (value) => {
              window.removeEventListener('keydown', onKey, true);
              window.__ttmHotkeyCapturing = false;
              if (value !== undefined) {
                stored[meta.id] = value;
                chrome.storage.local.set({ hotkeys: stored }, () => ttmRenderHotkeySettings(container));
              } else {
                ttmRenderHotkeySettings(container);
              }
            };
            const onKey = (e) => {
              e.preventDefault();
              e.stopPropagation();
              e.stopImmediatePropagation();
              if (e.code === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) { done(undefined); return; }
              if ((e.code === 'Backspace' || e.code === 'Delete') && !e.ctrlKey && !e.altKey) { done(null); return; }
              const next = ttmHotkeyFromEvent(e);
              if (!next) return; // нажат только модификатор — ждём основную клавишу
              const problem = ttmHotkeyProblem(next);
              if (problem) {
                keyBtn.textContent = ttmHotkeyLabel(next) + ' — нельзя';
                keyBtn.title = problem;
                return;
              }
              done(next);
            };
            window.addEventListener('keydown', onKey, true);
          });
          row.querySelector('.ttm-hk-reset').addEventListener('click', () => {
            delete stored[meta.id];
            chrome.storage.local.set({ hotkeys: stored }, () => ttmRenderHotkeySettings(container));
          });
        }
        list.appendChild(row);
      });

      const hint = document.createElement('div');
      hint.className = 'ttm-hk-hint';
      hint.textContent = 'Нажмите на сочетание и введите новое. Esc — отмена, Backspace — отключить. Сочетания работают в любой раскладке. Быстрый поиск меняется в настройках Chrome — откроются по клику.';
      container.appendChild(list);
      container.appendChild(hint);
    });
  });
}

// ============ Быстрый поиск ТТ — общий компонент ============
// Используется во встроенной панели на странице ТТМ (Alt+Q) и в запасном отдельном окне
// quick.html (когда открытой вкладки ТТМ с расширением нет). Ищет по истории звонков,
// избранному и журналу изменений.

function ttmQsBuildIndex(data) {
  const byTicket = new Map();
  const get = (ticket) => {
    const id = String(ticket || '').replace(/\D/g, '');
    if (!id) return null;
    if (!byTicket.has(id)) {
      byTicket.set(id, { ticket: id, name: '', phones: [], client: '', status: '', issue: '', date: '', fav: false, record: null, ts: 0 });
    }
    return byTicket.get(id);
  };

  (data.callLog || []).forEach(r => {
    const e = get(r.ticket);
    if (!e) return;
    if (!e.record || (r.updatedAt || 0) > (e.record.updatedAt || 0)) e.record = r;
    e.name = e.name || r.name || '';
    e.client = e.client || r.org || '';
    e.issue = e.issue || r.issue || r['entry-comment'] || '';
    e.date = e.date || [r.date, r.time].filter(Boolean).join(' ');
    [r.callerphone, r.phone1, r.phone2, r.phone3].forEach(p => { if (p && !e.phones.includes(p)) e.phones.push(p); });
    e.ts = Math.max(e.ts, r.updatedAt || 0);
  });

  (data.changeLog || []).forEach(ev => {
    const e = get(ev.ticketId);
    if (!e) return;
    e.client = e.client || ev.client || '';
    if (!e.status) e.status = ev.toStatus || '';
    e.ts = Math.max(e.ts, ev.capturedAt || 0);
  });

  (data.favoriteTickets || []).forEach(id => {
    const e = get(id);
    if (e) e.fav = true;
  });

  return Array.from(byTicket.values());
}

function ttmQsScore(e, q, qDigits) {
  let score = 0;
  if (qDigits.length >= 3) {
    if (e.ticket === qDigits) score += 100;
    else if (e.ticket.startsWith(qDigits)) score += 60;
    else if (e.ticket.includes(qDigits)) score += 40;
    if (e.phones.some(p => ttmPhoneDigits(p).includes(ttmPhoneDigits(qDigits)))) score += 50;
  }
  const words = q.toLowerCase().split(/\s+/).filter(w => w && !/^\d+$/.test(w));
  if (words.length) {
    const hay = [e.name, e.client, e.issue, e.status].join(' ').toLowerCase();
    if (words.every(w => hay.includes(w))) score += 30 + (e.name.toLowerCase().startsWith(words[0]) ? 10 : 0);
    else return 0;
  }
  return score;
}

function ttmQsHighlight(text, q) {
  const raw = String(text || '');
  const words = q.split(/\s+/).filter(w => w.length >= 2).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return ttmEsc(raw);
  // режем по совпадениям на сыром тексте и экранируем каждый кусок отдельно —
  // иначе подсветка могла попасть внутрь &amp;/&lt; и сломать разметку
  const re = new RegExp(`(${words.join('|')})`, 'gi');
  return raw.split(re).map((part, i) => i % 2 ? `<mark>${ttmEsc(part)}</mark>` : ttmEsc(part)).join('');
}

const TTM_QS_CSS = `
    .ttm-qs{--qs-bg:#1f2329;--qs-surface:#262b33;--qs-border:#363c46;--qs-text:#e6e8eb;--qs-muted:#98a1ac;--qs-accent:#5b8def;
      display:flex;flex-direction:column;background:var(--qs-bg);color:var(--qs-text);
      font:13px/1.4 'Segoe UI','Inter','Roboto',system-ui,sans-serif;text-align:left}
    .ttm-qs *{box-sizing:border-box}
    .ttm-qs-head{padding:12px 14px 10px;border-bottom:1px solid var(--qs-border)}
    .ttm-qs-title{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
    .ttm-qs-title b{font-size:14px;font-weight:600}
    .ttm-qs-kbd{font:11px/1 Consolas,monospace;color:var(--qs-muted);border:1px solid var(--qs-border);border-radius:4px;padding:3px 5px;cursor:pointer}
    .ttm-qs-input{width:100%;background:var(--qs-surface);border:1px solid var(--qs-border);border-radius:6px;color:var(--qs-text);font-size:15px;padding:9px 11px;outline:none;font-family:inherit}
    .ttm-qs-input:focus{border-color:var(--qs-accent)}
    .ttm-qs-opts{display:flex;align-items:center;justify-content:space-between;margin-top:8px;color:var(--qs-muted);font-size:12px}
    .ttm-qs-opts label{display:flex;align-items:center;gap:6px;cursor:pointer;user-select:none}
    .ttm-qs-opts input{accent-color:var(--qs-accent);margin:0}
    .ttm-qs-newcall{background:transparent;border:1px solid var(--qs-border);color:var(--qs-text);border-radius:6px;padding:4px 9px;font:inherit;font-size:12px;cursor:pointer}
    .ttm-qs-newcall:hover{border-color:var(--qs-accent)}
    .ttm-qs-results{flex:1;overflow-y:auto;padding:6px;min-height:0}
    .ttm-qs-section{font-size:11px;color:var(--qs-muted);padding:8px 8px 4px}
    .ttm-qs-item{display:flex;align-items:center;gap:10px;padding:8px 9px;border-radius:6px;cursor:pointer;border:1px solid transparent}
    .ttm-qs-item:hover{background:var(--qs-surface)}
    .ttm-qs-item.sel{background:rgba(91,141,239,0.14);border-color:rgba(91,141,239,0.35)}
    .ttm-qs-tt{font-family:Consolas,'JetBrains Mono',monospace;font-weight:600;font-size:13px;min-width:74px}
    .ttm-qs-main{flex:1;min-width:0}
    .ttm-qs-l1{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ttm-qs-l2{font-size:11.5px;color:var(--qs-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ttm-qs-tag{font-size:10.5px;color:#c9a24a;border:1px solid rgba(201,162,74,0.4);border-radius:4px;padding:1px 5px}
    .ttm-qs mark{background:rgba(91,141,239,0.28);color:inherit;border-radius:2px}
    .ttm-qs-empty{color:var(--qs-muted);text-align:center;padding:28px 10px}
    .ttm-qs-foot{border-top:1px solid var(--qs-border);padding:7px 14px;color:var(--qs-muted);font-size:11.5px;display:flex;flex-wrap:wrap;gap:4px 14px}
    .ttm-qs-foot b{color:var(--qs-text);font-weight:600}
    .ttm-qs-results::-webkit-scrollbar{width:8px}.ttm-qs-results::-webkit-scrollbar-thumb{background:var(--qs-border);border-radius:4px}
  `;

// target — document (по умолчанию) или shadowRoot панели на чужом сайте
// Номер заказа CMS: «xx-xxxxxx» (две цифры, дефис, цифры). Допускаем пробелы и длинное тире
function ttmParseCms(q) {
  const m = String(q || '').trim().match(/^(\d{2})\s*[-–—]\s*(\d{5,8})$/);
  return m ? `${m[1]}-${m[2]}` : null;
}

function ttmEnsureQuickSearchStyle(target) {
  const t = target || document;
  if (t.getElementById ? t.getElementById('ttm-qs-style') : t.querySelector('#ttm-qs-style')) return;
  const st = document.createElement('style');
  st.id = 'ttm-qs-style';
  st.textContent = TTM_QS_CSS;
  (t === document ? (document.head || document.documentElement) : t).appendChild(st);
}

// root — пустой контейнер. handlers: onChoose(entry, { openCall, here }), onNewCall(), onClose()
// Возвращает { focus(), destroy() }
function ttmMountQuickSearch(root, handlers, styleTarget) {
  ttmEnsureQuickSearchStyle(styleTarget);
  root.classList.add('ttm-qs');
  root.innerHTML = `
    <div class="ttm-qs-head">
      <div class="ttm-qs-title"><b>Поиск ТТ</b><span class="ttm-qs-kbd" title="Изменить сочетание">Alt+Q</span></div>
      <input class="ttm-qs-input" type="text" autocomplete="off" spellcheck="false" placeholder="Номер ТТ, CMS (xx-xxxxxx), телефон, имя или организация">
      <div class="ttm-qs-opts">
        <label><input type="checkbox" class="ttm-qs-opencall" checked> Сразу открыть входящий звонок</label>
        <button type="button" class="ttm-qs-newcall" title="Ctrl+Enter">Звонок без ТТ</button>
      </div>
    </div>
    <div class="ttm-qs-results"></div>
    <div class="ttm-qs-foot">
      <span><b>Enter</b> открыть</span><span><b>Shift+Enter</b> в этой вкладке</span><span><b>↑↓</b> выбор</span><span><b>Ctrl+Enter</b> звонок без ТТ</span><span><b>Esc</b> закрыть</span>
    </div>`;

  if (handlers.noHere) {
    // не на ТТМ «открыть в этой вкладке» не бывает — убираем подсказку
    const hereHint = Array.from(root.querySelectorAll('.ttm-qs-foot span')).find(x => /Shift\+Enter/.test(x.textContent));
    if (hereHint) hereHint.remove();
  }
  const input = root.querySelector('.ttm-qs-input');
  const resultsEl = root.querySelector('.ttm-qs-results');
  const openCallBox = root.querySelector('.ttm-qs-opencall');
  const kbd = root.querySelector('.ttm-qs-kbd');
  let index = [];
  let shown = [];
  let selected = 0;

  const markSelected = () => {
    shown.forEach((x, i) => x.el.classList.toggle('sel', i === selected));
    const cur = shown[selected];
    if (cur) cur.el.scrollIntoView({ block: 'nearest' });
  };

  const choose = (e, here) => {
    if (!e) return;
    if (e.cms) {
      // CMS → «Создание ТТ» с поиском по номеру заказа (делает фон + вкладка ТТМ)
      chrome.runtime.sendMessage({ action: 'openCmsSearch', cms: e.cms }).catch(() => {});
      handlers.onClose();
      return;
    }
    handlers.onChoose(e, { openCall: openCallBox.checked, here: !!here });
  };

  const render = () => {
    const q = input.value.trim();
    const qDigits = q.replace(/\D/g, '');
    resultsEl.innerHTML = '';
    shown = [];
    let list;
    if (!q) {
      list = index.slice().sort((a, b) => (b.fav - a.fav) || (b.ts - a.ts)).slice(0, 25);
    } else {
      list = index.map(e => ({ e, s: ttmQsScore(e, q, qDigits) }))
        .filter(x => x.s > 0)
        .sort((a, b) => (b.s - a.s) || (b.e.ts - a.e.ts))
        .slice(0, 30)
        .map(x => x.e);
    }
    // Номер заказа CMS (xx-xxxxxx) — первым пунктом поиск заказа на «Создании ТТ»
    const cms = ttmParseCms(q);
    if (cms) list.unshift({ cms, ticket: cms, name: '', phones: [], client: '', status: '', issue: '', date: '', fav: false, record: null, direct: true });
    // Полный номер ТТ, которого нет в истории — первым пунктом «открыть как есть»
    if (/^\d{8}$/.test(qDigits) && qDigits === q.replace(/\s/g, '') && !list.some(e => e.ticket === qDigits)) {
      list.unshift({ ticket: qDigits, name: '', phones: [], client: '', status: '', issue: '', date: '', fav: false, record: null, direct: true });
    }
    if (!list.length) {
      resultsEl.innerHTML = `<div class="ttm-qs-empty">${q ? 'Ничего не найдено. Введите 8-значный номер ТТ, чтобы открыть его напрямую' : 'Истории пока нет. Введите номер ТТ'}</div>`;
      return;
    }
    if (!q) {
      const head = document.createElement('div');
      head.className = 'ttm-qs-section';
      head.textContent = 'Избранное и последние звонки';
      resultsEl.appendChild(head);
    }
    if (selected >= list.length) selected = 0;
    list.forEach((e, i) => {
      const item = document.createElement('div');
      item.className = 'ttm-qs-item' + (i === selected ? ' sel' : '');
      const line1 = e.cms ? 'Найти заказ на «Создании ТТ»' : (e.direct ? 'Открыть тикет' : (e.name || e.client || e.status || 'Без имени'));
      const line2 = e.cms ? 'Откроет «Создание ТТ», впишет номер заказа и нажмёт «Найти»' : e.direct ? 'нет в истории' : [e.phones[0] || '', e.client && e.client !== line1 ? e.client : '', e.issue || e.status || '', e.date || ''].filter(Boolean).join(' · ');
      item.innerHTML = `
        <span class="ttm-qs-tt">${e.cms ? `<span style="font-size:10px;color:#98a1ac;display:block;line-height:1">CMS</span>${ttmEsc(e.cms)}` : ttmQsHighlight(e.ticket, qDigits)}</span>
        <div class="ttm-qs-main"><div class="ttm-qs-l1">${ttmQsHighlight(line1, q)}</div><div class="ttm-qs-l2">${ttmQsHighlight(line2, q)}</div></div>
        ${e.fav ? '<span class="ttm-qs-tag">★</span>' : ''}`;
      item.addEventListener('mouseenter', () => { selected = i; markSelected(); });
      item.addEventListener('click', (ev) => choose(e, ev.shiftKey));
      resultsEl.appendChild(item);
      shown.push({ el: item, e });
    });
  };

  input.addEventListener('input', () => { selected = 0; render(); });
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation(); // горячие клавиши страницы ТТМ не должны срабатывать при вводе
    if (ev.key === 'ArrowDown') { ev.preventDefault(); selected = Math.min(selected + 1, shown.length - 1); markSelected(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); selected = Math.max(selected - 1, 0); markSelected(); }
    else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); handlers.onNewCall(); }
    else if (ev.key === 'Enter') {
      ev.preventDefault();
      const cur = shown[selected];
      if (cur) choose(cur.e, ev.shiftKey);
      else if (!input.value.trim()) handlers.onNewCall();
    } else if (ev.key === 'Escape') { ev.preventDefault(); handlers.onClose(); }
  });
  // Вставили номер с пробелами/дефисами — оставляем только цифры
  // Вставили номер ТТ с пробелами («1234 5678») — убираем пробелы. Дефис НЕ трогаем: «12-345678» —
  // это номер заказа CMS (раньше дефис стирался, и CMS превращался в номер ТТ)
  input.addEventListener('paste', () => setTimeout(() => {
    const v = input.value.trim();
    if (ttmParseCms(v)) {
      input.value = ttmParseCms(v);
    } else if (/^[\d\s]{8,11}$/.test(v) && v.replace(/\D/g, '').length === 8) {
      input.value = v.replace(/\D/g, '');
    } else {
      return;
    }
    selected = 0;
    render();
  }, 0));
  root.querySelector('.ttm-qs-newcall').addEventListener('click', () => handlers.onNewCall());
  openCallBox.addEventListener('change', () => chrome.storage.local.set({ quickOpenCall: openCallBox.checked }));
  kbd.addEventListener('click', ttmOpenShortcutsPage);
  ttmGetQuickSearchShortcut((sc) => { kbd.textContent = sc || 'не назначено'; });

  chrome.storage.local.get({ callLog: [], changeLog: [], favoriteTickets: [], quickOpenCall: true }, (data) => {
    openCallBox.checked = data.quickOpenCall !== false;
    index = ttmQsBuildIndex(data);
    render();
  });
  render();

  return {
    focus() { input.focus(); input.select(); },
    destroy() { root.innerHTML = ''; }
  };
}

// ============ Название организации по ИНН / ЛС (через Dataport) ============
// Разбор поля «ИНН / ЛС / Логин / ПП / Идентификатор»: подписанные ИНН и ЛС берём как есть,
// голые числа — по контрольной сумме ИНН (10/12 цифр), остальное длиной 6–15 цифр — как ЛС
function ttmInnValid(inn) {
  const d = String(inn || '').split('').map(Number);
  const check = (len, w) => (w.reduce((s, x, i) => s + x * d[i], 0) % 11) % 10 === d[len];
  if (d.length === 10) return check(9, [2, 4, 10, 3, 5, 9, 4, 6, 8]);
  if (d.length === 12) return check(10, [7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) && check(11, [3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]);
  return false;
}

function ttmParseClientIds(text) {
  const t = String(text || '');
  const labeledInn = t.match(/инн\D{0,5}(\d{10}|\d{12})(?!\d)/i);
  if (labeledInn) return { inn: labeledInn[1] };
  const labeledLs = t.match(/(?:л\s*\/?\s*с|лс|лиц\S*\s*сч\S*)\D{0,5}(\d[\d\s-]{4,18}\d)/i);
  const numbers = (t.match(/\d[\d\s-]*\d/g) || []).map(n => n.replace(/\D/g, '')).filter(n => n.length >= 6);
  const lsNumber = labeledLs ? labeledLs[1].replace(/\D/g, '') : '';
  // ИНН надёжнее (сразу название, без лишнего запроса); число, подписанное как ЛС, за ИНН не считаем
  const inn = numbers.find(n => n !== lsNumber && ttmInnValid(n));
  if (inn) return { inn };
  if (lsNumber) return { account: lsNumber };
  const account = numbers.find(n => n.length <= 15);
  return account ? { account } : null;
}

// ============ Строки выдачи MRTG: роутер + интерфейс (порт) ============
// MRTG search.fcgi?q=<CMS-заказ>|<S…> отдаёт таблицу интерфейсов роутеров. Берём все строки
// (не только BPE): блоки MRTG-хелпера в карточке ТТ показывают каждый роутер и порт отдельно.
// Разбираем регуляркой, а не DOMParser: формат таблицы фиксированный, а парсер нужен и фону
function ttmParseMrtgRows(html) {
  const decode = (s) => String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
  const rows = [];
  const seen = new Set();
  const take = (ifHtml, descrHtml) => {
    const links = Array.from(ifHtml.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)).map(x => decode(x[1]));
    if (links.length < 2) return;
    const router = links[0];
    const iface = links[links.length - 1];
    const key = router + '|' + iface;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({ router, iface, descr: decode(descrHtml) });
  };
  const src = String(html || '');
  const rowRe = /<tr><td class="ifname">([\s\S]*?)<\/td>\s*<td class="descr">([\s\S]*?)<\/td>\s*<\/tr>/g;
  let m;
  while ((m = rowRe.exec(src))) take(m[1], m[2]);
  // Запасной разбор: живая выдача может отличаться атрибутами/пробелами у td и отсутствием tr-обвязки
  if (!rows.length) {
    const looseRe = /<td[^>]*class="ifname"[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*class="descr"[^>]*>([\s\S]*?)<\/td>/g;
    while ((m = looseRe.exec(src))) take(m[1], m[2]);
  }
  return rows;
}

// Терминация из шапки дашборда Grafana: текст-панель пишет «… m7-bpe6.msk.ip.rostelecom.ru [ae6.6947]».
// Работает по видимому тексту страницы (в сессии пользователя), а не по сырому HTML приложения
function ttmParseGrafanaTermination(text) {
  const terms = [];
  const seen = new Set();
  const re = /([a-z0-9][a-z0-9-]*-bpe\d*\.[a-z0-9.-]*rostelecom\.ru)\s*\[([^\]\n]+)\]/gi;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const key = m[1] + '|' + m[2].trim();
    if (seen.has(key)) continue;
    seen.add(key);
    terms.push({ router: m[1], iface: m[2].trim(), descr: '' });
  }
  return terms;
}

// ============ Идентификаторы клиента тегами: ИНН / ЛС / Логин / ПП / Договор / IP ============
// В форме видно теги, а в само поле (то, что уходит в комментарий и историю) пишется строка
// «ИНН 7707083893; ЛС 510012345678; Логин ivanov». Старые записи без подписей тоже разбираются
const TTM_ID_TYPES = ['ИНН', 'ЛС', 'Логин', 'ПП', 'Договор', 'IP', 'TG', 'ПРМОН', 'ГП_СПД', 'Домен'];

// Префикс при копировании значения тега: в СЕР/CEP только три формата —
// «TG:534585», «ПРМОН-67924920», «ГП_СПД-9812246»
const TTM_ID_COPY_PREFIX = { 'ПРМОН': 'ПРМОН-', 'ГП_СПД': 'ГП_СПД-', 'TG': 'TG:' };

function ttmIdTypeFromWord(w) {
  const t = String(w || '').toLowerCase().replace(/[.:№#]/g, '');
  if (t === 'инн') return 'ИНН';
  if (t === 'лс' || t === 'л/с' || t === 'лицевой' || t === 'лицсчет' || t === 'лицсчёт') return 'ЛС';
  if (t === 'логин' || t === 'login') return 'Логин';
  if (t === 'пп') return 'ПП';
  if (t === 'договор' || t === 'дог' || t === 'д-р') return 'Договор';
  if (t === 'ip' || t === 'айпи' || t === 'ип') return 'IP';
  if (t === 'tg' || t === 'тг') return 'TG';
  if (t === 'прмон' || t === 'прмон-') return 'ПРМОН';
  if (t === 'гп_спд' || t === 'гп_спд-') return 'ГП_СПД';
  if (t === 'домен' || t === 'domain') return 'Домен';
  return null;
}

// «ПРМОН-67924920» / «ГП_СПД-9812246» / «TG:534585» одним токеном — узнаём с префиксом,
// значение храним без него
function ttmIdPrefixed(w) {
  const m = String(w || '').match(/^(прмон|гп_спд|тг|tg)[:\-\s]*(\d+)$/i);
  if (!m) return null;
  const type = /прмон/i.test(m[1]) ? 'ПРМОН' : /гп_спд/i.test(m[1]) ? 'ГП_СПД' : 'TG';
  return { type, value: m[2] };
}

// Тип без подписи — по самому значению: цифры с верной контрольной суммой ИНН → ИНН,
// прочие цифры → ЛС, четыре группы через точку → IP, имя с точками (домен ВАТС) → Домен,
// прочие буквы → логин
function ttmIdGuessType(value) {
  const v = String(value || '').trim();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return 'IP';
  if (/^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)+$/i.test(v) && /[a-z]/i.test(v)) return 'Домен';
  const digits = v.replace(/[\s-]/g, '');
  if (/^\d+$/.test(digits)) return ttmInnValid(digits) ? 'ИНН' : 'ЛС';
  return 'Логин';
}

function ttmParseIdTags(text) {
  const tags = [];
  const parts = String(text || '').split(/[;,\n]+/).map(x => x.trim()).filter(Boolean);
  parts.forEach(part => {
    // номер, продиктованный группами («5100 1234 5678»), — одно значение, а не три
    const joined = part.replace(/\b(\d{2,4})\s+(?=\d{2,4}\b)/g, '$1');
    // внутри части может быть «ИНН 123 ЛС 456» через пробел
    const words = joined.split(/\s+/);
    let pendingType = null;
    words.forEach(w => {
      const t = ttmIdTypeFromWord(w);
      if (t) { pendingType = t; return; }
      const clean = w.replace(/^[:№#]+/, '');
      if (!clean) return;
      const pref = ttmIdPrefixed(clean);
      if (pref) { tags.push(pref); pendingType = null; return; }
      tags.push({ type: pendingType || ttmIdGuessType(clean), value: clean });
      pendingType = null;
    });
  });
  return tags;
}

function ttmFormatIdTags(tags) {
  return tags.map(t => `${t.type} ${t.value}`).join('; ');
}

// Что можно искать в Dataport: сначала все ИНН, потом все ЛС
function ttmClientIdCandidates(text) {
  const tags = ttmParseIdTags(text);
  const out = [];
  const seen = new Set();
  tags.filter(t => t.type === 'ИНН').forEach(t => {
    const d = t.value.replace(/\D/g, '');
    if ((d.length === 10 || d.length === 12) && !seen.has('i' + d)) { seen.add('i' + d); out.push({ inn: d }); }
  });
  tags.filter(t => t.type === 'ЛС').forEach(t => {
    const d = t.value.replace(/\D/g, '');
    if (d.length >= 5 && !seen.has('a' + d)) { seen.add('a' + d); out.push({ account: d }); }
  });
  return out;
}

// TG/ПРМОН/ГП_СПД из идентификаторов звонка — для поиска CEP после «Связать СИ»:
// TG дописывается к запросу тегом («номер, TG:534585»), номера ПРМОН (подпись клиентского
// инцидента) и ГП_СПД (групповая авария) пробуются отдельными вариантами наравне с номером аварии
function ttmCepFromIdTags(text) {
  const out = { tags: [], numbers: [] };
  ttmParseIdTags(text).forEach(t => {
    if (t.type === 'TG' && t.value && !out.tags.includes('TG:' + t.value)) out.tags.push('TG:' + t.value);
    if ((t.type === 'ПРМОН' || t.type === 'ГП_СПД') && t.value && !out.numbers.includes(t.value)) out.numbers.push(t.value);
  });
  return out;
}

// Всплывашка над тегом (оператор телефона и т.п.): одна на страницу, fixed-позиция у чипа.
// pointer-events:none — не перехватывает мышь, скрывается по mouseleave
let ttmTagTipEl = null;
let ttmTagTipTimer = null;
let ttmTagTipToken = 0;

function ttmTagTipShow(anchor, html) {
  if (!anchor || !anchor.isConnected) return;
  if (!ttmTagTipEl) {
    ttmTagTipEl = document.createElement('div');
    ttmTagTipEl.className = 'ttm-tag-tip';
    document.body.appendChild(ttmTagTipEl);
  }
  ttmTagTipEl.innerHTML = html;
  ttmTagTipEl.style.display = 'block';
  const r = anchor.getBoundingClientRect();
  const tw = ttmTagTipEl.offsetWidth, th = ttmTagTipEl.offsetHeight;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), Math.max(8, window.innerWidth - tw - 8));
  let top = r.top - th - 8;
  if (top < 8) top = r.bottom + 8;
  ttmTagTipEl.style.left = left + 'px';
  ttmTagTipEl.style.top = top + 'px';
}

function ttmTagTipHide() {
  ttmTagTipToken++;
  clearTimeout(ttmTagTipTimer);
  if (ttmTagTipEl) ttmTagTipEl.style.display = 'none';
}

// Подсказка при наведении на тег телефона: оператор + регион через фон
// (htmlweb.ru → kody.su → офлайн-таблица DEF-кодов, с кэшем)
function ttmPhoneOperatorHover(tag) {
  return chrome.runtime.sendMessage({ action: 'lookupPhoneOperator', phone: tag.value }).then(r => {
    if (!r) return '<span class="ttm-tip-dim">Нет ответа от фона</span>';
    if (r.status === 'invalid') return '<span class="ttm-tip-dim">Похоже, это не номер телефона</span>';
    if (r.status !== 'ok') return '<span class="ttm-tip-dim">Оператор не определён' + (r.message ? ': ' + ttmEsc(r.message) : '') + '</span>';
    const lines = ['<b>' + ttmEsc(r.operator || '—') + '</b>' + (r.region ? ' · ' + ttmEsc(r.region) : '')];
    if (r.operatorFull && r.operatorFull !== r.operator) lines.push('<span class="ttm-tip-dim">' + ttmEsc(r.operatorFull) + '</span>');
    if (r.mnp === true) lines.push('<span class="ttm-tip-dim">Номер перенесён' + (r.mnpOperator ? ' → ' + ttmEsc(r.mnpOperator) : '') + '</span>');
    else if (r.mnp === false) lines.push('<span class="ttm-tip-dim">Номер не перенесён</span>');
    const srcName = r.source === 'htmlweb' ? 'htmlweb.ru' : r.source === 'def' ? 'по коду DEF · офлайн' : r.source === 'abc' ? 'по коду ABC · офлайн' : 'kody.su';
    lines.push('<span class="ttm-tip-dim">' + srcName + (r.cached ? ' · из кэша' : '') + '</span>');
    if (r.source === 'def') lines.push('<span class="ttm-tip-dim">без учёта переноса номера</span>');
    else if (r.source === 'abc') lines.push('<span class="ttm-tip-dim">городской номер</span>');
    return lines.join('<br>');
  }).catch(() => '<span class="ttm-tip-dim">Не удалось получить данные</span>');
}

// Подсказка оператора на обычном поле номера (контакты «Звонков»): как на тегах
// «Проблемного номера» — наведение с задержкой, оператор + регион через фон
// (htmlweb.ru → kody.su → офлайн DEF, с кэшем). Поведение поля не меняется: ввод, маска
// и умная вставка работают как раньше
function ttmWirePhoneOperatorHover(inputEl) {
  if (!inputEl || inputEl.dataset.ttmPhoneHover) return;
  inputEl.dataset.ttmPhoneHover = '1';
  ttmEnsureIdTagsStyle(); // стили всплывашки .ttm-tag-tip живут там
  inputEl.addEventListener('mouseenter', () => {
    const digits = (inputEl.value || '').replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 11) return; // не полный номер — не дёргаем фон
    clearTimeout(ttmTagTipTimer);
    const token = ++ttmTagTipToken;
    // задержка — не дёргать запрос, когда мышь просто проезжает мимо поля
    ttmTagTipTimer = setTimeout(() => {
      ttmTagTipShow(inputEl, '<span class="ttm-tip-dim">Определяем…</span>');
      Promise.resolve(ttmPhoneOperatorHover({ value: inputEl.value.trim() })).then(html => {
        if (token === ttmTagTipToken) ttmTagTipShow(inputEl, html);
      }).catch(() => {
        if (token === ttmTagTipToken) ttmTagTipShow(inputEl, '<span class="ttm-tip-dim">Не удалось получить данные</span>');
      });
    }, 250);
  });
  inputEl.addEventListener('mouseleave', () => ttmTagTipHide());
}

// Теги телефонов («Проблемный номер»): несколько номеров через «; », у каждого при наведении —
// оператор. В отличие от ИНН-тегов пробел внутри значения легален («+7 916 123-45-67»),
// поэтому пробел не завершает ввод, а тип один и кнопки типов нет
function ttmParsePhoneTags(text) {
  return String(text || '').split(/[;,\n]+/).map(x => x.trim()).filter(Boolean)
    .map(v => ({ type: 'Тел', value: v }));
}

function ttmFormatPhoneTags(tags) {
  return tags.map(t => t.value).join('; ');
}

const TTM_PHONE_TAG_OPTS = {
  types: ['Тел'],
  parse: ttmParsePhoneTags,
  format: ttmFormatPhoneTags,
  placeholder: 'Номер… Enter — добавить',
  hover: ttmPhoneOperatorHover,
  tagAction: { icon: '☁️', title: 'Проверить, ВАТС ли это (CloudPBX)', run: (t, chip) => callsCloudPbxCheck(t.value, chip) }
};

// ============ CloudPBX: «ВАТС или нет» по проблемному номеру ============
// Менеджеры CloudPBX (под логином оператора): фильтр «Номер входящей линии» → «Найти» →
// таблица с колонкой «Домен». Домен найден — номер ВАТС. Сначала фоновый запрос (p1 → p2),
// при неудаче — вкладка менеджера с автопоиском (cloudpbx.js). Вердикт — в cloudPbxLast
// (строка под полем «Проблемный номер»), кэш cloudPbxCache на 7 дней.
const CLOUDPBX_MANAGERS = ['https://managerp1.cloudpbx.rt.ru', 'https://managerp2.cloudpbx.rt.ru'];
const CLOUDPBX_CACHE_TTL = 7 * 24 * 3600 * 1000;

// Номер входящей линии в менеджере — 10 цифр (4951234567); +7/8 отбрасываем
function cloudPbxNormalizeNumber(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && /^[78]/.test(d)) d = d.slice(1);
  return d.length === 10 ? d : '';
}

// v: 2 — кэш после починки фильтрации (v2.60.16): старые вердикты, снятые с полной
// таблицы доменов, не считаются свежими и перепроверяются
function cloudPbxCacheFresh(entry, now) {
  return !!entry && entry.v === 2 && typeof entry.at === 'number' && (now - entry.at) < CLOUDPBX_CACHE_TTL;
}

// Первая строка выдачи с доменом в первой колонке («Домен»): непустая, без пробелов, с точкой
function cloudPbxPickDomain(rows) {
  for (const cells of rows || []) {
    const d = String((cells && cells[0]) || '').trim();
    if (d && d.includes('.') && !/\s/.test(d)) return d;
  }
  return null;
}

// Форма фильтра менеджера: поле «Номер входящей линии» — input#domain_extnum (сверено по
// боевой разметке), запасной вариант — подпись «Номер входящей линии» и её input (label[for],
// соседняя ячейка за подписью или следующий input в строке). Кнопка отправки — «Найти».
function cloudPbxFindFilterForm(doc) {
  let input = doc.getElementById('domain_extnum') || doc.querySelector('input[name="domain_extnum"]');
  if (input) {
    const form = input.closest('form');
    if (form) {
      const btns = Array.from(form.querySelectorAll('input[type="submit"], button[type="submit"], button:not([type])'));
      const submit = btns.find(b => /найти/i.test(b.value || b.textContent || '')) || btns[0] || null;
      return { form, input, submit };
    }
  }
  const lab = Array.from(doc.querySelectorAll('label, td, th, span, div'))
    .find(el => el.children.length === 0 && /номер\s+входящей\s+линии/i.test((el.textContent || '').trim()));
  if (!lab) return null;
  if (lab.htmlFor) input = doc.getElementById(lab.htmlFor);
  if (!input && lab.querySelector) input = lab.querySelector('input[type="text"], input:not([type])');
  if (!input) {
    const cell = lab.closest('td, th');
    const next = cell && cell.nextElementSibling;
    if (next) input = next.matches('input') ? next : next.querySelector('input[type="text"], input:not([type])');
  }
  if (!input) {
    const row = lab.closest('tr');
    if (row) input = Array.from(row.querySelectorAll('input[type="text"], input:not([type])'))
      .find(i => lab.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING);
  }
  if (!input) return null;
  const form = input.closest('form');
  if (!form) return null;
  const btns = Array.from(form.querySelectorAll('input[type="submit"], button[type="submit"], button:not([type])'));
  const submit = btns.find(b => /найти/i.test(b.value || b.textContent || '')) || btns[0] || null;
  return { form, input, submit };
}

// Менеджер иногда показывает промежуточную страницу со кнопкой «Вход»
// (<input type="submit" id="btn" value="Вход">) — без её нажатия фильтр не появится.
// Возвращает кнопку входа или null
function cloudPbxEntryButton(doc) {
  const b = doc.getElementById('btn');
  if (b && /вход/i.test(b.value || b.textContent || '')) return b;
  return doc.querySelector('input[type="submit"][value="Вход"]') || null;
}

// Страница ЛОГИНА менеджера (форма login_form с полями login/password, сверено по
// admin_login.htm): это НЕ межстраничный «Вход». Жать «Вход» с пустыми полями бесполезно —
// сервер вернёт login обратно (моргание). Нужен ручной вход оператора, затем фильтр сам.
function cloudPbxIsLoginPage(doc) {
  return !!doc.querySelector('input[type="password"], form#login_form, input#password');
}

// Выдача менеджера: таблица с заголовком «Домен», строки данных — все tr кроме шапки
function cloudPbxReadResults(doc) {
  for (const t of Array.from(doc.querySelectorAll('table'))) {
    const head = t.querySelector('tr');
    if (!head || !/домен/i.test(head.textContent || '')) continue;
    const rows = Array.from(t.querySelectorAll('tr')).slice(1)
      .map(tr => Array.from(tr.querySelectorAll('td, th')).map(c => (c.textContent || '').trim()))
      .filter(cells => cells.length && cells.some(c => c));
    const domain = cloudPbxPickDomain(rows);
    return { tableFound: true, found: !!domain, domain: domain || '' };
  }
  return { tableFound: false, found: false, domain: '' };
}

// Снимок выдачи менеджера: строки первой таблицы «Домен» + маркер «нет данных».
// Менеджер показывает полную таблицу доменов ещё ДО фильтра — без снимка до отправки
// «Найти» любая строка полной таблицы считалась бы «ВАТС» для любого номера
function cloudPbxResultsSignature(doc) {
  const parts = [];
  for (const t of Array.from(doc.querySelectorAll('table'))) {
    const head = t.querySelector('tr');
    if (!head || !/домен/i.test(head.textContent || '')) continue;
    parts.push(Array.from(t.querySelectorAll('tr')).map(tr => (tr.textContent || '').replace(/\s+/g, ' ').trim()).join('|'));
    break;
  }
  if (/не\s+найдено|нет\s+данных|ничего\s+не\s+найдено/i.test((doc.body && doc.body.textContent) || '')) parts.push('empty');
  return parts.join('#');
}

// Состояние релея в общем файле (режим «без скрипта"): {checks: {number: …}, workers: {name: …}}.
// Чистая функция: возвращает {out, dirty} — ответ операции и нужно ли записать файл.
// Та же семантика, что у cloudpbx-relay.py: heartbeat исполнителя, адресные проверки, TTL
function cloudPbxRelayStateOp(s, op, arg, now) {
  s.checks = s.checks || {};
  s.workers = s.workers || {};
  for (const k of Object.keys(s.checks)) if (now - (s.checks[k].at || 0) > 600000) delete s.checks[k];
  for (const k of Object.keys(s.workers)) if (now - (s.workers[k].at || 0) > 120000) delete s.workers[k];
  let out = null, dirty = false;
  if (op === 'pending') {
    s.workers[arg.worker] = { name: arg.worker, at: now }; dirty = true;
    out = { checks: Object.values(s.checks).filter(c => c.status === 'pending' && (!c.target || c.target === arg.worker)) };
  } else if (op === 'check') {
    s.checks[arg.number] = { number: arg.number, at: now, status: 'pending', result: null, target: arg.target || '' };
    dirty = true; out = { ok: true };
  } else if (op === 'result-get') {
    const c = s.checks[arg.number];
    out = { status: c ? c.status : 'unknown', result: c ? c.result : null };
  } else if (op === 'result-post') {
    const c = s.checks[arg.number] || (s.checks[arg.number] = { number: arg.number, at: now, status: 'pending', result: null });
    c.status = 'done'; c.at = now;
    c.result = { found: arg.found, domain: arg.domain, manager: arg.manager, error: arg.error, worker: arg.worker };
    dirty = true; out = { ok: true };
  } else if (op === 'workers') {
    out = { workers: Object.values(s.workers).map(w => ({ name: w.name, ago: Math.round((now - w.at) / 1000), online: now - w.at <= 30000 })) };
  }
  return { out, dirty };
}

// Имя браузера для релея: исполнитель представляется им, в настройках — выбор браузера
function cloudPbxBrowserName() {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  if (/YaBrowser\//.test(ua)) return 'Яндекс';
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\//.test(ua)) return 'Opera';
  if (/Chrome\//.test(ua)) return 'Chrome';
  return 'Браузер';
}

// ============ Релей-файл: оконный File System Access (общий для ТТМ и менеджера) ============
// Service worker не умеет File System Access — файл читает/пишет окно страницы. Движок живёт
// в shared.js, поэтому работает и в панели ТТМ (content.js), и на странице менеджера
// (cloudpbx.js): второму браузеру вкладка ТТМ не нужна, достаточно страницы менеджера.
// Handle хранится в IndexedDB страницы; фон пересылает операции сообщением cpxFileOp.
let cpxFileHandle = null;
function cpxPageDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('ttm-cloudpbx-relay-page', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function cpxLoadHandle() {
  try {
    const db = await cpxPageDb();
    cpxFileHandle = await new Promise((res, rej) => {
      const t = db.transaction('kv').objectStore('kv').get('relayFile');
      t.onsuccess = () => res(t.result || null);
      t.onerror = () => rej(t.error);
    });
  } catch (e) { cpxFileHandle = null; }
  return cpxFileHandle;
}
async function cpxStoreHandle(h) {
  cpxFileHandle = h;
  const db = await cpxPageDb();
  return new Promise((res, rej) => {
    const t = db.transaction('kv', 'readwrite').objectStore('kv').put(h, 'relayFile');
    t.onsuccess = () => res(true);
    t.onerror = () => rej(t.error);
  });
}
async function cpxClearHandle() {
  cpxFileHandle = null;
  const db = await cpxPageDb();
  return new Promise((res, rej) => {
    const t = db.transaction('kv', 'readwrite').objectStore('kv').delete('relayFile');
    t.onsuccess = () => res(true);
    t.onerror = () => rej(t.error);
  });
}
async function cpxRead() {
  const h = cpxFileHandle;
  if (!h) return null;
  const perm = h.queryPermission ? await h.queryPermission({ mode: 'readwrite' }) : 'granted';
  if (perm !== 'granted') return { noperm: true };
  let text;
  try { text = await (await h.getFile()).text(); } catch (e) { return null; }
  if (!text.trim()) return { checks: {}, workers: {} }; // новый пустой файл — создаём структуру сами
  try { const j = JSON.parse(text); return j && typeof j === 'object' ? j : null; } catch (e) { return null; }
}
async function cpxWrite(s) {
  const h = cpxFileHandle;
  if (!h) return false;
  try { const w = await h.createWritable(); await w.write(JSON.stringify(s)); await w.close(); return true; } catch (e) { return false; }
}
async function cpxOp(op, arg) {
  if (!cpxFileHandle) return { nofile: true };
  const s = await cpxRead();
  if (s === null) return null; // файл в момент чужой записи — пропускаем такт
  if (s.noperm) return { noperm: true };
  let r = cloudPbxRelayStateOp(s, op, arg || {}, Date.now());
  if (r.dirty) {
    const fresh = await cpxRead(); // оба браузера пишут файл — применяем к свежему состоянию
    if (fresh && !fresh.noperm) { r = cloudPbxRelayStateOp(fresh, op, arg || {}, Date.now()); await cpxWrite(fresh); }
    else await cpxWrite(s);
  }
  return r.out;
}
function cpxFileEngineStart() {
  if (window.__cpxFileEngine) return;
  window.__cpxFileEngine = true;
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.action !== 'cpxFileOp') return;
    cpxOp(msg.op, msg.arg).then(out => sendResponse(out || { nofile: true }));
    return true;
  });
  // цикл исполнителя: опрашиваем файл (heartbeat), найденные проверки отдаём фону выполнять
  setInterval(async () => {
    if (!cpxFileHandle) return;
    const d = await chrome.storage.local.get({ featureFlags: {} });
    if (!(d.featureFlags && d.featureFlags.cloudPbxRelayWorker)) return;
    const r = await cpxOp('pending', { worker: cloudPbxBrowserName() });
    if (!r || !Array.isArray(r.checks)) return;
    for (const c of r.checks) {
      const number = cloudPbxNormalizeNumber(c.number);
      if (number) chrome.runtime.sendMessage({ action: 'cloudPbxWorkerRun', number }).catch(() => {});
    }
  }, 5000);
  cpxLoadHandle();
}
// только в окне страницы (в service worker через importScripts window нет — движок не нужен)
if (typeof window !== 'undefined' && typeof document !== 'undefined') cpxFileEngineStart();

function cloudPbxVerdictHtml(r) {
  if (!r) return '';
  if (r.pending) return '🔎 CloudPBX: проверяю номер ' + ttmEsc(r.number) + '…';
  if (r.error) return '⚠️ CloudPBX: ' + ttmEsc(r.error);
  const via = r.source === 'relay' && r.worker ? ' · через ' + ttmEsc(r.worker) : '';
  if (r.found) return '☁️ ВАТС: домен <b>' + ttmEsc(r.domain) + '</b> · ' + ttmEsc(r.manager || '')
    + (r.source === 'tab' ? ' (вкладка)' : r.source === 'cache' ? ' (кэш)' : '') + via;
  return '☁️ CloudPBX: номер ' + ttmEsc(r.number) + ' не найден' + (r.manager ? ' · ' + ttmEsc(r.manager) : '') + via;
}

// Кнопка ☁️ на теге проблемного номера: проверка именно этого номера
function callsCloudPbxCheck(raw, chip) {
  const number = cloudPbxNormalizeNumber(raw);
  if (!number) {
    if (chip) { ttmTagTipShow(chip, '⚠️ Нужен 10-значный номер (например 4951234567)'); setTimeout(ttmTagTipHide, 2500); }
    return;
  }
  if (chip) { ttmTagTipShow(chip, '🔎 Проверяю ' + ttmEsc(number) + ' в CloudPBX…'); setTimeout(ttmTagTipHide, 2500); }
  chrome.runtime.sendMessage({ action: 'cloudPbxCheck', number }).catch(() => {});
}

// Вердикт под полем «Проблемный номер»: показываем, если результат про один из номеров поля
function cloudPbxBindVerdict(inputEl, verdictEl) {
  if (!inputEl || !verdictEl) return;
  const update = (r) => {
    const nums = ttmParsePhoneTags(inputEl.value).map(t => cloudPbxNormalizeNumber(t.value)).filter(Boolean);
    if (r && nums.includes(r.number)) { verdictEl.innerHTML = cloudPbxVerdictHtml(r); verdictEl.style.display = ''; }
    else { verdictEl.innerHTML = ''; verdictEl.style.display = 'none'; }
  };
  const refresh = () => chrome.storage.local.get({ cloudPbxLast: null }, d => update(d.cloudPbxLast));
  refresh();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.cloudPbxLast) update(changes.cloudPbxLast.newValue);
  });
  inputEl.addEventListener('input', refresh);
}

// Клик колесом по ИНН-тегу: кладём pendingInnSearch и открываем создание ТТ (как 🔍 по адресу).
// Уже открытая вкладка создания переиспользуется: watcher переключит «Искать по» на ИНН и впишет его
function ttmOpenInnSearch(inn, anchor) {
  const digits = String(inn || '').replace(/\D/g, '');
  if (!digits) return;
  const origin = (location.hostname === 'localhost' || location.hostname === '127.0.0.1') ? location.origin : 'https://www.ttm.rt.ru';
  chrome.storage.local.set({ pendingInnSearch: { inn: digits, at: Date.now() } }, () => {
    chrome.runtime.sendMessage({ action: 'openTicketTab', url: origin + '/#/tickets/createticket', prefer: '/tickets/createticket' }).catch(() => {});
  });
  if (anchor) {
    ttmTagTipShow(anchor, '🔎 Открываю создание ТТ — поиск по ИНН ' + ttmEsc(digits));
    setTimeout(ttmTagTipHide, 1500);
  }
}

// Поле-теги поверх обычного input (сам input прячется, но остаётся источником значения —
// черновик, история, шаблон комментария работают как раньше). Ввод: значение → Enter, запятая,
// точка с запятой или пробел. Можно сначала сказать тип: «лс 123…», «логин ivanov», или нажать
// кнопку типа. Клик по типу на теге — сменить тип; ✕ — убрать; Backspace в пустом вводе — убрать
// последний; ПКМ по тегу — редактировать значение на месте (не переписывать заново).
// opts (необязательно): { types, parse, format, placeholder, hover(tag)→Promise<html> } —
// так поле телефонов переиспользует этот же механизм со своим парсером и подсказкой оператора
function ttmMountIdTags(inputEl, opts) {
  if (!inputEl || inputEl.dataset.ttmTags) return;
  inputEl.dataset.ttmTags = '1';
  ttmEnsureIdTagsStyle();
  opts = opts || {};
  const types = opts.types || TTM_ID_TYPES;
  const parse = opts.parse || ttmParseIdTags;
  const format = opts.format || ttmFormatIdTags;
  const isId = !opts.types; // штатное поле ИНН/ЛС: слова-типы и завершение ввода пробелом
  // TG/ПРМОН/ГП_СПД в ряду кнопок типов не нужны — они узнаются по префиксу при вводе
  // («TG:534585», «ПРМОН-67924920»); в настройках CEP ряд типов остаётся (там он весь смысл поля)
  const rowTypes = isId ? types.filter(t => !TTM_ID_COPY_PREFIX[t]) : types;

  const box = document.createElement('div');
  box.className = 'ttm-tags';
  box.innerHTML = `
    ${rowTypes.length > 1 ? `<div class="ttm-tags-types">${rowTypes.map(t => `<button type="button" class="ttm-tags-typebtn" data-type="${t}">${t}</button>`).join('')}</div>` : ''}
    <div class="ttm-tags-field">
      <span class="ttm-tags-list"></span>
      <span class="ttm-tags-pending"></span>
      <input type="text" class="ttm-tags-input" placeholder="${opts.placeholder || 'ИНН, ЛС, логин… Enter — добавить'}">
    </div>`;
  inputEl.style.display = 'none';
  inputEl.parentNode.insertBefore(box, inputEl.nextSibling);

  const listEl = box.querySelector('.ttm-tags-list');
  const typed = box.querySelector('.ttm-tags-input');
  const pendingEl = box.querySelector('.ttm-tags-pending');
  let tags = parse(inputEl.value);
  let pendingType = null;

  const setPending = (t) => {
    pendingType = t;
    pendingEl.textContent = t ? t + ':' : '';
    pendingEl.style.display = t ? '' : 'none';
    box.querySelectorAll('.ttm-tags-typebtn').forEach(b => b.classList.toggle('on', b.dataset.type === t));
  };

  const write = () => {
    inputEl.value = format(tags);
    inputEl.dispatchEvent(new Event('input', { bubbles: true })); // черновик, предпросмотр, поиск организации
  };

  // ПКМ по тегу — правка значения на месте: Enter/клик мимо — сохранить, Esc — отменить
  const startEdit = (i) => {
    const t = tags[i];
    const chip = listEl.children[i];
    if (!t || !chip || chip.querySelector('.ttm-tag-edit')) return;
    ttmTagTipHide();
    const valEl = chip.querySelector('.ttm-tag-val');
    if (!valEl) return; // чип-префикс без значения — править нечего, тип меняется кнопкой типа
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'ttm-tag-edit';
    inp.value = t.value;
    inp.size = Math.max(8, Math.min(30, t.value.length + 2));
    valEl.replaceWith(inp);
    inp.focus(); inp.select();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      const v = inp.value.trim();
      if (save && v) t.value = v;
      render(); write();
    };
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('contextmenu', (e) => e.preventDefault());
  };

  const render = () => {
    ttmTagTipHide(); // чипы пересоздаются — старая подсказка могла бы остаться висеть
    listEl.innerHTML = '';
    tags.forEach((t, i) => {
      const chip = document.createElement('span');
      const ti = types.indexOf(t.type);
      chip.className = 'ttm-tag ttm-tag-' + (ti >= 0 ? ti : 0);
      const valTitle = 'Клик — скопировать' + (TTM_ID_COPY_PREFIX[t.type] ? ' ' + TTM_ID_COPY_PREFIX[t.type] + t.value : '')
        + ' · ПКМ — редактировать' + (t.type === 'ИНН' ? ' · колесо — создать ТТ по ИНН' : '');
      // кнопка типа показывает префикс копирования («ПРМОН-», «TG:») — видно, что встанет перед номером
      const typeLabel = TTM_ID_COPY_PREFIX[t.type] || t.type;
      // чипы-префиксы без значения («ПРМОН-») показывают только тип — номер не нужен
      chip.innerHTML = `${types.length > 1 ? `<button type="button" class="ttm-tag-type" title="Сменить тип">${ttmEsc(typeLabel)}</button>` : ''}${t.value ? `<span class="ttm-tag-val" title="${ttmEsc(valTitle)}">${ttmEsc(t.value)}</span>` : ''}${opts.tagAction && t.value ? `<button type="button" class="ttm-tag-act" title="${ttmEsc(opts.tagAction.title || '')}">${opts.tagAction.icon || '☁️'}</button>` : ''}<button type="button" class="ttm-tag-x" title="Убрать">✕</button>`;
      const actBtn = chip.querySelector('.ttm-tag-act');
      if (actBtn) actBtn.addEventListener('click', (e) => { e.stopPropagation(); opts.tagAction.run(t, chip); });
      const valEl = chip.querySelector('.ttm-tag-val');
      if (valEl) {
        valEl.addEventListener('click', () => {
          navigator.clipboard.writeText((TTM_ID_COPY_PREFIX[t.type] || '') + t.value).then(() => {
            valEl.textContent = '✓ скопировано';
            chip.classList.add('ttm-tag-copied');
            setTimeout(() => { valEl.textContent = t.value; chip.classList.remove('ttm-tag-copied'); }, 900);
          }).catch(() => {});
        });
        // Клик колесом по ИНН — создать ТТ и искать по этому ИНН (открытая вкладка создания подхватится)
        chip.addEventListener('mousedown', (e) => { if (e.button === 1 && t.type === 'ИНН') e.preventDefault(); });
        valEl.addEventListener('auxclick', (e) => {
          if (e.button !== 1 || t.type !== 'ИНН') return;
          e.preventDefault();
          ttmOpenInnSearch(t.value, chip);
        });
      }
      const typeBtn = chip.querySelector('.ttm-tag-type');
      if (typeBtn) typeBtn.addEventListener('click', () => {
        t.type = types[(types.indexOf(t.type) + 1) % types.length];
        render(); write();
      });
      chip.querySelector('.ttm-tag-x').addEventListener('click', () => {
        tags.splice(i, 1);
        render(); write(); typed.focus();
      });
      chip.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        startEdit(i);
      });
      if (opts.hover) {
        chip.addEventListener('mouseenter', () => {
          clearTimeout(ttmTagTipTimer);
          const token = ++ttmTagTipToken;
          // задержка — не дёргать запрос, когда мышь просто проезжает мимо тега
          ttmTagTipTimer = setTimeout(() => {
            ttmTagTipShow(chip, '<span class="ttm-tip-dim">Определяем…</span>');
            Promise.resolve(opts.hover(t)).then(html => {
              if (token === ttmTagTipToken) ttmTagTipShow(chip, html);
            }).catch(() => {
              if (token === ttmTagTipToken) ttmTagTipShow(chip, '<span class="ttm-tip-dim">Не удалось получить данные</span>');
            });
          }, 250);
        });
        chip.addEventListener('mouseleave', () => ttmTagTipHide());
      }
      listEl.appendChild(chip);
    });
  };

  // Добавить то, что набрано (может быть несколько значений сразу: «ИНН 770… ЛС 510…»)
  const commit = () => {
    const raw = typed.value.trim();
    // emptyValue: чипы-префиксы без значения («ПРМОН-») — выбрал тип кнопкой и Enter
    if (!raw) {
      if (!opts.emptyValue || !pendingType) return false;
      if (tags.some(t => t.type === pendingType && !t.value)) return false;
      tags = tags.concat({ type: pendingType, value: '' });
      typed.value = '';
      setPending(null);
      render(); write();
      return true;
    }
    let added = parse(raw);
    if (pendingType && added.length) added[0] = { ...added[0], type: pendingType };
    if (!added.length) return false;
    added = added.filter(a => !tags.some(t => t.value === a.value && t.type === a.type));
    tags = tags.concat(added);
    typed.value = '';
    setPending(null);
    render(); write();
    return true;
  };

  typed.addEventListener('keydown', (e) => {
    e.stopPropagation(); // горячие клавиши страницы не нужны, пока печатаем
    if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
      if (typed.value.trim()) { e.preventDefault(); commit(); }
      else if (e.key !== 'Enter') e.preventDefault();
    } else if (e.key === ' ' && isId) {
      const word = typed.value.trim();
      const t = ttmIdTypeFromWord(word);
      if (t) { e.preventDefault(); typed.value = ''; setPending(t); }        // «лс» + пробел → тип
      else if (word && !/\s/.test(typed.value)) { e.preventDefault(); commit(); } // значение + пробел → тег
    } else if (e.key === 'Backspace' && !typed.value) {
      if (pendingType) setPending(null);
      else if (tags.length) { tags.pop(); render(); write(); }
    }
  });
  typed.addEventListener('blur', () => { commit(); });
  typed.addEventListener('paste', () => setTimeout(commit, 0));
  box.querySelector('.ttm-tags-field').addEventListener('mousedown', (e) => {
    if (e.target === e.currentTarget || e.target === listEl) { e.preventDefault(); typed.focus(); }
  });
  box.querySelectorAll('.ttm-tags-typebtn').forEach(b => b.addEventListener('mousedown', (e) => {
    e.preventDefault(); // фокус остаётся в поле ввода
    setPending(pendingType === b.dataset.type ? null : b.dataset.type);
    typed.focus();
  }));

  // Значение поменяли программно (загрузка из истории, черновик из другой вкладки, «Сброс») —
  // перечитываем теги. Вызывается из callsSetValues / setFormValues
  inputEl._ttmTagsSync = () => {
    tags = parse(inputEl.value);
    typed.value = '';
    setPending(null);
    render();
  };

  setPending(null);
  render();
}

function ttmSyncIdTags(inputEl) {
  if (inputEl && inputEl._ttmTagsSync) inputEl._ttmTagsSync();
}

function ttmEnsureIdTagsStyle() {
  if (document.getElementById('ttm-tags-style')) return;
  const st = document.createElement('style');
  st.id = 'ttm-tags-style';
  st.textContent = `
    .ttm-tags{display:flex;flex-direction:column;gap:5px}
    .ttm-tags-types{display:flex;gap:4px;flex-wrap:wrap}
    .ttm-tags-typebtn{background:transparent;border:1px solid rgba(255,255,255,0.14);color:#aab3bd;border-radius:5px;padding:1px 8px;font:500 11px/1.6 inherit;cursor:pointer}
    .ttm-tags-typebtn:hover{border-color:#5b8def;color:#e6e8eb}
    .ttm-tags-typebtn.on{background:rgba(91,141,239,0.18);border-color:#5b8def;color:#e6e8eb}
    .ttm-tags-field{display:flex;flex-wrap:wrap;align-items:center;gap:5px;min-height:34px;padding:4px 6px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(24,27,32,0.85);cursor:text}
    .ttm-tags-field:focus-within{border-color:#5b8def}
    .ttm-tags-list{display:contents}
    .ttm-tag{display:inline-flex;align-items:center;border-radius:6px;background:#2d333c;border:1px solid rgba(255,255,255,0.1);font-size:12px;color:#e6e8eb;overflow:hidden;max-width:100%}
    .ttm-tag-type{border:none;background:rgba(91,141,239,0.22);color:#c5d5f8;font:600 10.5px/1 inherit;padding:5px 6px;cursor:pointer}
    .ttm-tag-1 .ttm-tag-type{background:rgba(90,169,119,0.22);color:#b8e0c6}
    .ttm-tag-2 .ttm-tag-type{background:rgba(201,162,74,0.22);color:#e6d3a3}
    .ttm-tag-3 .ttm-tag-type{background:rgba(183,122,152,0.22);color:#e3c3d3}
    .ttm-tag-4 .ttm-tag-type{background:rgba(152,161,172,0.22);color:#d0d5db}
    .ttm-tag-5 .ttm-tag-type{background:rgba(94,196,196,0.22);color:#bfe3e3}
    .ttm-tag-val{padding:3px 6px;font-family:Consolas,'JetBrains Mono',monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}
    .ttm-tag-val:hover{background:rgba(255,255,255,0.07);color:#fff}
    .ttm-tag-copied .ttm-tag-val{color:#7cbf95}
    .ttm-tag-x{border:none;background:transparent;color:#98a1ac;cursor:pointer;padding:3px 6px 3px 2px;font-size:11px}
    .ttm-tag-x:hover{color:#d46b6b}
    .ttm-tag-act{border:none;background:transparent;cursor:pointer;padding:3px 2px;font-size:11px;opacity:.7}
    .ttm-tag-act:hover{opacity:1}
    .ttm-tags-pending{font-size:11.5px;font-weight:600;color:#9db8f5}
    .ttm-tags-input{flex:1;min-width:120px;border:none !important;outline:none;background:transparent !important;color:#e6e8eb;font-size:13px;padding:3px 2px !important;box-shadow:none !important}
    .ttm-tag-edit{border:none;outline:none;background:rgba(91,141,239,0.18);color:#fff;font-family:Consolas,'JetBrains Mono',monospace;font-size:12px;padding:3px 6px;border-radius:4px;max-width:220px}
    .ttm-tag-tip{position:fixed;z-index:2147483000;display:none;max-width:320px;background:#1f2329;border:1px solid rgba(255,255,255,0.16);border-radius:8px;padding:7px 10px;font-size:12px;line-height:1.5;color:#e6e8eb;box-shadow:0 8px 24px rgba(0,0,0,0.5);pointer-events:none;text-align:left}
    .ttm-tag-tip b{color:#fff}
    .ttm-tip-dim{color:#98a1ac;font-size:11px}
  `;
  (document.head || document.documentElement).appendChild(st);
}

// idEl — поле ИНН/ЛС, orgEl — «Название организации», hintEl — строка подсказки под полем.
// Организация подставляется сама, если поле пустое (или там то, что подставили мы же);
// иначе — предложение «подставить». isEnabled() — выключатель из настроек
function ttmWireOrgLookup({ idEl, orgEl, hintEl, isEnabled }) {
  if (!idEl || !orgEl || !hintEl || idEl.dataset.ttmOrgLookup) return;
  idEl.dataset.ttmOrgLookup = '1';
  let timer = null;
  let lastKey = '';
  let autoFilled = '';
  let seq = 0;
  let waitingAuth = false;
  let lastName = '';

  const setHint = (text, cls, action) => {
    hintEl.textContent = text;
    hintEl.className = 'ttm-org-hint' + (cls ? ' ' + cls : '');
    if (action) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ttm-org-hint-btn';
      b.textContent = action.label;
      b.addEventListener('click', (e) => { e.preventDefault(); action.run(); });
      hintEl.appendChild(document.createTextNode(' '));
      hintEl.appendChild(b);
    }
  };
  const fillOrg = (name) => {
    orgEl.value = name;
    autoFilled = name;
    orgEl.dispatchEvent(new Event('input', { bubbles: true })); // черновик + предпросмотр
  };

  // Перебираем ВСЕ ИНН, потом все ЛС из поля, пока Dataport не найдёт организацию. Раньше брался
  // только один идентификатор: назвали ИНН, потом ЛС — и если по первому пусто, второй не искался
  const lookupOne = (ids) => chrome.runtime.sendMessage({ action: 'lookupOrg', query: ids }).catch(() => null);
  const idLabel = (ids) => ids.inn ? `ИНН ${ids.inn}` : `ЛС ${ids.account}`;

  const run = async (force) => {
    if (isEnabled && !isEnabled()) { setHint('', ''); return; }
    const list = ttmClientIdCandidates(idEl.value);
    if (!list.length) { lastKey = ''; setHint('', ''); return; }
    const key = list.map(idLabel).join('|');
    if (key === lastKey && !force) {
      // те же ИНН/ЛС, а организацию стёрли — подставим уже найденное без нового запроса
      if (lastName && !orgEl.value.trim()) fillOrg(lastName);
      return;
    }
    lastName = '';
    lastKey = key;
    const my = ++seq;

    for (const ids of list) {
      setHint(`Ищу организацию в Dataport по ${idLabel(ids)}…`, 'busy');
      const r = await lookupOne(ids);
      if (my !== seq) return; // пока ждали, поле уже поменяли
      if (!r) continue;
      if (r.status === 'ok') {
        lastName = r.name;
        const label = `Dataport (${idLabel(ids)}): ${r.name}${r.inn && !ids.inn ? `, ИНН ${r.inn}` : ''}`;
        const cur = orgEl.value.trim();
        if (!cur || cur === autoFilled || cur === r.name) {
          if (cur !== r.name) fillOrg(r.name);
          setHint('✓ ' + label, 'ok');
        } else {
          setHint(label, 'ok', { label: 'Подставить', run: () => { fillOrg(r.name); setHint('✓ ' + label, 'ok'); } });
        }
        return;
      }
      if (r.status === 'noauth') {
        lastKey = ''; // после входа в Dataport повторим тот же запрос
        waitingAuth = true;
        setHint('Чтобы подставлять организацию, войдите в Dataport — расширение подхватит доступ.', 'warn', {
          label: 'Открыть Dataport',
          run: () => { window.open('https://dataport.rt.ru/', '_blank'); lastKey = ''; }
        });
        return;
      }
      if (r.status === 'error') {
        lastKey = '';
        setHint(`Dataport недоступен: ${r.message || 'ошибка'}`, 'warn', { label: 'Повторить', run: () => run(true) });
        return;
      }
      // notfound — пробуем следующий идентификатор
    }
    setHint(`Dataport: ничего не найдено по ${list.map(idLabel).join(', ')}`, 'muted');
  };

  idEl.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => run(false), 700); });
  idEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(timer); run(true); } });
  idEl.addEventListener('paste', () => { clearTimeout(timer); timer = setTimeout(() => run(false), 50); });
  // Вошли в Dataport (в соседней вкладке) — сразу повторяем поиск, если ждали доступ
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.dataportToken && changes.dataportToken.newValue && waitingAuth) {
      waitingAuth = false;
      run(true);
    }
  });
  // Поле очистили/сменили запись программно (загрузка из истории, «Сброс»)
  orgEl.addEventListener('input', () => { if (orgEl.value !== autoFilled) autoFilled = ''; });

  if (!document.getElementById('ttm-org-hint-style')) {
    const st = document.createElement('style');
    st.id = 'ttm-org-hint-style';
    st.textContent = `
      .ttm-org-hint{font-size:11px;min-height:14px;margin-top:3px;line-height:1.4;color:#98a1ac}
      .ttm-org-hint.ok{color:#7cbf95;font-weight:600}
      .ttm-org-hint.warn{color:#d4b062}
      .ttm-org-hint.busy{color:#98a1ac}
      .ttm-org-hint-btn{background:transparent;border:1px solid rgba(255,255,255,0.2);color:#e6e8eb;border-radius:5px;padding:1px 7px;font:inherit;font-weight:500;cursor:pointer;margin-left:2px}
      .ttm-org-hint-btn:hover{border-color:#5b8def}`;
    (document.head || document.documentElement).appendChild(st);
  }
}

// ============ Панель поиска поверх любой страницы ============
// Рисуется внутри Shadow DOM: стили сайта не ломают панель, а её стили — сайт.
// Повторный вызов закрывает панель. handlers — как у ttmMountQuickSearch (onClose не нужен)
function ttmToggleQuickSearchOverlay(handlers) {
  const existing = document.getElementById('ttm-qs-host');
  if (existing) { existing.remove(); return false; }

  const host = document.createElement('div');
  host.id = 'ttm-qs-host';
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
  const shadow = host.attachShadow({ mode: 'open' });
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.28);display:flex;justify-content:center;align-items:flex-start;padding-top:10vh;';
  const box = document.createElement('div');
  box.style.cssText = 'width:540px;max-width:calc(100vw - 32px);height:min(560px,76vh);border-radius:10px;overflow:hidden;box-shadow:0 18px 48px rgba(0,0,0,0.45),0 0 0 1px rgba(255,255,255,0.08);display:flex;';
  const root = document.createElement('div');
  root.style.cssText = 'flex:1;min-width:0;';
  box.appendChild(root);
  wrap.appendChild(box);
  shadow.appendChild(wrap);
  (document.body || document.documentElement).appendChild(host);

  const close = () => host.remove();
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  const qs = ttmMountQuickSearch(root, {
    onChoose: (entry, opts) => { close(); handlers.onChoose(entry, opts); },
    onNewCall: () => { close(); handlers.onNewCall(); },
    onClose: close,
    noHere: !!handlers.noHere
  }, shadow);
  setTimeout(() => qs.focus(), 0);
  return true;
}

// ============ Что нового ============
// Список изменений по версиям — показывается после обновления (уведомление + окно на ТТМ)
// и на странице whatsnew.html. Новые версии — СВЕРХУ
// ============ Адреса в «Звонках»: регион/МРФ и нормализация (общее для панели и окна calls.html) ============
const CITY_TO_REGION = {
  'майкоп': 'Республика Адыгея', 'горно-алтайск': 'Республика Алтай',
  'уфа': 'Республика Башкортостан', 'стерлитамак': 'Республика Башкортостан',
  'улан-удэ': 'Республика Бурятия', 'заиграево': 'Республика Бурятия', 'махачкала': 'Республика Дагестан',
  'магас': 'Республика Ингушетия', 'назрань': 'Республика Ингушетия',
  'нальчик': 'Кабардино-Балкарская Республика', 'элиста': 'Республика Калмыкия',
  'черкесск': 'Карачаево-Черкесская Республика', 'петрозаводск': 'Республика Карелия',
  'сыктывкар': 'Республика Коми', 'симферополь': 'Республика Крым',
  'керчь': 'Республика Крым', 'йошкар-ола': 'Республика Марий Эл',
  'саранск': 'Республика Мордовия', 'якутск': 'Республика Саха (Якутия)',
  'владикавказ': 'Республика Северная Осетия — Алания', 'казань': 'Республика Татарстан',
  'набережные челны': 'Республика Татарстан', 'нижнекамск': 'Республика Татарстан',
  'кызыл': 'Республика Тыва', 'ижевск': 'Удмуртская Республика',
  'абакан': 'Республика Хакасия', 'грозный': 'Чеченская Республика',
  'чебоксары': 'Чувашская Республика', 'новочебоксарск': 'Чувашская Республика',
  'барнаул': 'Алтайский край', 'бийск': 'Алтайский край',
  'чита': 'Забайкальский край', 'петропавловск-камчатский': 'Камчатский край',
  'краснодар': 'Краснодарский край', 'сочи': 'Краснодарский край', 'новороссийск': 'Краснодарский край',
  'армавир': 'Краснодарский край', 'красноярск': 'Красноярский край', 'норильск': 'Красноярский край',
  'пермь': 'Пермский край', 'березники': 'Пермский край',
  'владивосток': 'Приморский край', 'находка': 'Приморский край', 'уссурийск': 'Приморский край',
  'ставрополь': 'Ставропольский край', 'пятигорск': 'Ставропольский край', 'кисловодск': 'Ставропольский край',
  'хабаровск': 'Хабаровский край', 'комсомольск-на-амуре': 'Хабаровский край',
  'благовещенск': 'Амурская область', 'архангельск': 'Архангельская область', 'северодвинск': 'Архангельская область',
  'астрахань': 'Астраханская область', 'белгород': 'Белгородская область', 'старый оскол': 'Белгородская область',
  'брянск': 'Брянская область', 'владимир': 'Владимирская область', 'ковров': 'Владимирская область',
  'волгоград': 'Волгоградская область', 'волжский': 'Волгоградская область',
  'вологда': 'Вологодская область', 'череповец': 'Вологодская область',
  'воронеж': 'Воронежская область', 'иваново': 'Ивановская область',
  'иркутск': 'Иркутская область', 'братск': 'Иркутская область', 'ангарск': 'Иркутская область',
  'калининград': 'Калининградская область', 'калуга': 'Калужская область', 'обнинск': 'Калужская область',
  'кемерово': 'Кемеровская область', 'новокузнецк': 'Кемеровская область',
  'киров': 'Кировская область', 'кострома': 'Костромская область', 'курган': 'Курганская область',
  'курск': 'Курская область', 'гатчина': 'Ленинградская область',
  'липецк': 'Липецкая область', 'елец': 'Липецкая область', 'магадан': 'Магаданская область',
  'подольск': 'Московская область', 'балашиха': 'Московская область', 'химки': 'Московская область',
  'королёв': 'Московская область', 'мытищи': 'Московская область', 'люберцы': 'Московская область',
  'мурманск': 'Мурманская область', 'нижний новгород': 'Нижегородская область', 'дзержинск': 'Нижегородская область',
  'великий новгород': 'Новгородская область', 'новосибирск': 'Новосибирская область',
  'омск': 'Омская область', 'оренбург': 'Оренбургская область', 'орск': 'Оренбургская область',
  'орёл': 'Орловская область', 'пенза': 'Пензенская область', 'псков': 'Псковская область',
  'ростов-на-дону': 'Ростовская область', 'таганрог': 'Ростовская область', 'шахты': 'Ростовская область',
  'рязань': 'Рязанская область', 'самара': 'Самарская область', 'тольятти': 'Самарская область',
  'саратов': 'Саратовская область', 'энгельс': 'Саратовская область', 'ершов': 'Саратовская область',
  'балаково': 'Саратовская область', 'балашов': 'Саратовская область', 'вольск': 'Саратовская область',
  'пугачёв': 'Саратовская область', 'ртищево': 'Саратовская область',
  'южно-сахалинск': 'Сахалинская область', 'екатеринбург': 'Свердловская область', 'нижний тагил': 'Свердловская область',
  'смоленск': 'Смоленская область', 'тамбов': 'Тамбовская область', 'тверь': 'Тверская область',
  'томск': 'Томская область', 'тула': 'Тульская область', 'новомосковск': 'Тульская область',
  'тюмень': 'Тюменская область', 'ульяновск': 'Ульяновская область',
  'челябинск': 'Челябинская область', 'магнитогорск': 'Челябинская область',
  'ярославль': 'Ярославская область', 'рыбинск': 'Ярославская область',
  'москва': 'Москва', 'санкт-петербург': 'Санкт-Петербург', 'спб': 'Санкт-Петербург', 'питер': 'Санкт-Петербург',
  'севастополь': 'Севастополь', 'биробиджан': 'Еврейская автономная область',
  'нарьян-мар': 'Ненецкий автономный округ', 'ханты-мансийск': 'Ханты-Мансийский автономный округ — Югра',
  'сургут': 'Ханты-Мансийский автономный округ — Югра', 'нижневартовск': 'Ханты-Мансийский автономный округ — Югра',
  'анадырь': 'Чукотский автономный округ', 'салехард': 'Ямало-Ненецкий автономный округ',
  'новый уренгой': 'Ямало-Ненецкий автономный округ', 'ноябрьск': 'Ямало-Ненецкий автономный округ'
};

function callsFindRegionByCity(text) {
  if (!text || text.trim().length < 3) return null;
  const lower = text.toLowerCase();
  for (const city in CITY_TO_REGION) {
    if (lower.includes(city)) return CITY_TO_REGION[city];
  }
  return null;
}

// Карта "регион → МРФ" (макрорегиональный филиал) — по внутренней таблице.
// Москва, Санкт-Петербург и Чукотский автономный округ в исходной таблице отсутствовали —
// оставлены без МРФ намеренно, а не по ошибке
const REGION_TO_MRF_CODE = {
  'Архангельская область': 'СЗ', 'Вологодская область': 'СЗ', 'Калининградская область': 'СЗ',
  'Ленинградская область': 'СЗ', 'Ненецкий автономный округ': 'СЗ', 'Новгородская область': 'СЗ',
  'Псковская область': 'СЗ', 'Республика Карелия': 'СЗ', 'Республика Коми': 'СЗ', 'Мурманская область': 'СЗ',

  'Белгородская область': 'Центр', 'Брянская область': 'Центр', 'Владимирская область': 'Центр',
  'Воронежская область': 'Центр', 'Ивановская область': 'Центр', 'Калужская область': 'Центр',
  'Костромская область': 'Центр', 'Курская область': 'Центр', 'Липецкая область': 'Центр',
  'Орловская область': 'Центр', 'Рязанская область': 'Центр',
  'Смоленская область': 'Центр', 'Тамбовская область': 'Центр', 'Тверская область': 'Центр',
  'Тульская область': 'Центр', 'Ярославская область': 'Центр',

  'Астраханская область': 'ЮГ', 'Волгоградская область': 'ЮГ', 'Севастополь': 'ЮГ',
  'Кабардино-Балкарская Республика': 'ЮГ', 'Краснодарский край': 'ЮГ', 'Республика Адыгея': 'ЮГ',
  'Республика Дагестан': 'ЮГ', 'Республика Ингушетия': 'ЮГ', 'Республика Калмыкия': 'ЮГ',
  'Карачаево-Черкесская Республика': 'ЮГ', 'Республика Крым': 'ЮГ',
  'Республика Северная Осетия — Алания': 'ЮГ', 'Ростовская область': 'ЮГ',
  'Ставропольский край': 'ЮГ', 'Чеченская Республика': 'ЮГ',

  'Алтайский край': 'Сибирь', 'Забайкальский край': 'Сибирь', 'Иркутская область': 'Сибирь',
  'Кемеровская область': 'Сибирь', 'Красноярский край': 'Сибирь', 'Новосибирская область': 'Сибирь',
  'Омская область': 'Сибирь', 'Республика Алтай': 'Сибирь', 'Республика Бурятия': 'Сибирь',
  'Республика Тыва': 'Сибирь', 'Республика Хакасия': 'Сибирь', 'Томская область': 'Сибирь',

  'Кировская область': 'Волга', 'Нижегородская область': 'Волга', 'Оренбургская область': 'Волга',
  'Пензенская область': 'Волга', 'Республика Башкортостан': 'Волга', 'Республика Марий Эл': 'Волга',
  'Республика Мордовия': 'Волга', 'Республика Татарстан': 'Волга', 'Самарская область': 'Волга',
  'Саратовская область': 'Волга', 'Удмуртская Республика': 'Волга', 'Ульяновская область': 'Волга',
  'Чувашская Республика': 'Волга',

  'Курганская область': 'Урал', 'Пермский край': 'Урал', 'Свердловская область': 'Урал',
  'Тюменская область': 'Урал', 'Ханты-Мансийский автономный округ — Югра': 'Урал',
  'Челябинская область': 'Урал', 'Ямало-Ненецкий автономный округ': 'Урал',

  'Амурская область': 'ДВ', 'Еврейская автономная область': 'ДВ', 'Камчатский край': 'ДВ',
  'Магаданская область': 'ДВ', 'Приморский край': 'ДВ', 'Республика Саха (Якутия)': 'ДВ',
  'Сахалинская область': 'ДВ', 'Хабаровский край': 'ДВ'
};

// Полная подпись по коду - "система" (Аргус/УТР) + "МРФ" + название, как в самой таблице
const MRF_LABELS = {
  'СЗ': 'Аргус МРФ СЗ', 'Центр': 'УТР МРФ Центр', 'ЮГ': 'Аргус МРФ ЮГ',
  'Сибирь': 'УТР МРФ Сибирь', 'Волга': 'Аргус МРФ Волга', 'Урал': 'Аргус МРФ Урал', 'ДВ': 'УТР МРФ ДВ'
};

// Москва и Московская область — отдельно от общей таблицы МРФ, у них свои прямые метки
const REGION_SPECIAL_LABELS = {
  'Москва': 'АСРЗ',
  'Московская область': 'АСОЗ'
};

function callsRegionToMrf(regionName) {
  if (!regionName) return null;
  if (REGION_SPECIAL_LABELS[regionName]) return REGION_SPECIAL_LABELS[regionName];
  const code = REGION_TO_MRF_CODE[regionName];
  return code ? MRF_LABELS[code] : null;
}

// Нормализация адреса для поиска услуги в ТТМ: ВСЕГДА «город улица дом» через пробел,
// в каком бы порядке части ни пришли («дом улица город», «г. Город, ул. Улица, д. Дом»…).
// Без запятых, без типа улицы (шоссе/ул./пр-т…), без корпуса/строения (87к1 → 87) и квартиры,
// без региона/района, ё → е. Пример: «Москва, Щёлковское шоссе, 87к1» → «Москва Щелковское 87»
function callsNormalizeAddressForSearch(addr) {
  let s = String(addr || '').replace(/ё/g, 'е').replace(/Ё/g, 'Е').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  // дробь дома: «4 / 1» → «4/1» — иначе токены разъезжаются и дом оказывается в середине улицы
  s = s.replace(/(\d+)\s*\/\s*(\d+)/g, '$1/$2');
  // корпус/строение при доме: «87к1», «87 к1», «87 стр1», «87к1с2» → «87»
  s = s.replace(/(\d+)\s*(?:к|корп|корпус|стр|строение|с)\.?\s*\d+(?:\s*(?:к|корп|корпус|стр|строение|с)\.?\s*\d+)*/gi, '$1');
  // квартира: «12 кв 5» / «12 квартира 5» → «12» (\b не работает с кириллицей — без него)
  s = s.replace(/(?:кв|квартира)\.?\s*\d+/gi, '').replace(/\s+/g, ' ').trim();
  // буква дома отдельно («дом 5 а») — приклеиваем к цифре, иначе она уезжает в улицу («а 5»)
  s = s.replace(/(\d+)\s+([а-яa-z])(?=\s|$)/gi, '$1$2');

  // дом: сначала ищем «д. 12»/«дом 12» (с буквой и дробью: «5а», «4/1»), иначе первое число в строке
  let house = '', houseFirst = false;
  const hm = s.match(/(?:^|\s)(?:д|дом)\.?\s*(\d+(?:\/\d+)?[а-яa-z]?)(?=\s|$)/i);
  if (hm) {
    house = hm[1];
    houseFirst = hm.index === 0;
    s = (s.slice(0, hm.index) + ' ' + s.slice(hm.index + hm[0].length)).replace(/\s+/g, ' ').trim();
  } else {
    const toks = s.split(' ');
    const i = toks.findIndex(t => /^\d+(?:\/\d+)?[а-яa-z]?$/i.test(t));
    if (i >= 0) { house = toks[i]; houseFirst = i === 0; toks.splice(i, 1); s = toks.join(' '); }
  }
  house = house.toLowerCase();

  // город: словарь в любом месте строки, иначе «г. X»/«город X», иначе по позиции —
  // строка начиналась с дома («дом улица город») — город последний, иначе первый
  let city = '';
  const cut = (idx, len) => { s = (s.slice(0, idx) + ' ' + s.slice(idx + len)).replace(/\s+/g, ' ').trim(); };
  const lower = s.toLowerCase();
  const cities = Object.keys(CITY_TO_REGION).sort((a, b) => b.length - a.length);
  for (const c of cities) {
    const esc = c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
    const m = lower.match(new RegExp('(^|[^а-яa-z])' + esc + '([^а-яa-z]|$)', 'i'));
    if (m) {
      const lead = m[1] ? m[1].length : 0;
      const len = m[0].length - lead - (m[2] ? m[2].length : 0);
      city = s.slice(m.index + lead, m.index + lead + len); // из исходной строки — с регистром
      cut(m.index + lead, len);
      break;
    }
  }
  if (!city) {
    const gm = s.match(/(?:^|\s)(?:г|гор|город)\.?\s+([а-яa-z-]+)(?=\s|$)/i);
    if (gm) {
      city = gm[1];
      cut(gm.index, gm[0].length);
    } else if (s) {
      const toks = s.split(' ');
      city = houseFirst && toks.length > 1 ? toks.pop() : toks.shift();
      s = toks.join(' ');
    }
  }

  // улица: всё оставшееся минус район/регион и типы улиц («Аксайский район», «Бурятия», «ул.»…)
  s = s.replace(/(?:[а-яa-z-]+\s+)?(?:район|р-н)(?=\s|$)/gi, ' ');
  s = s.replace(/(?:[а-яa-z-]+\s+)?(?:городской|муниципальный)\s+округ(?=\s|$)/gi, ' ');
  const regions = Object.keys(REGION_TO_MRF_CODE).concat(['Московская область', 'Ленинградская область']);
  const shorts = [];
  for (const r of regions) if (r.indexOf('Республика ') === 0) shorts.push(r.slice('Республика '.length));
  for (const r of regions.concat(shorts).sort((a, b) => b.length - a.length)) {
    const esc = r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
    s = s.replace(new RegExp('(^|[^а-яa-z])' + esc + '([^а-яa-z]|$)', 'gi'), ' ');
  }
  const types = new Set(['шоссе', 'шосе', 'шос', 'улица', 'ул', 'проспект', 'пр-т', 'просп', 'пр', 'переулок', 'пер', 'бульвар', 'б-р', 'площадь', 'пл', 'тупик', 'тракт', 'проезд', 'пр-д', 'набережная', 'наб', 'аллея', 'линия', 'км', 'километр', 'микрорайон', 'мкр', 'квартал', 'кв-л', 'деревня', 'дер', 'село', 'поселок', 'пос', 'станица', 'ст-ца', 'хутор', 'аул', 'разъезд', 'рзд', 'станция', 'ст', 'слобода', 'городок', 'г', 'гор', 'город', 'д', 'дом', 'область', 'край', 'республика', 'автономный', 'округ', 'ао', 'район', 'р-н', 'городской', 'муниципальный']);
  const street = s.split(' ').filter(tok => tok && !types.has(tok.toLowerCase().replace(/\.$/, ''))).join(' ');
  return [city, street, house].filter(Boolean).join(' ');
}

// Подсказка Яндекса приходит в порядке сервиса (город улица дом, иногда с регионом).
// Исправления опечаток применяем, но части выстраиваем в порядке ввода оператора:
// «дом улица город» так и останется. Регион/страну из подсказки убираем — в адресе звонка они ни к чему
function callsReorderAddressLike(suggestion, original) {
  const parts = String(suggestion || '').split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length < 2) return String(suggestion || '').trim();
  const norm = (t) => String(t || '').toLowerCase().replace(/ё/g, 'е').replace(/\s*\/\s*/g, '/').replace(/[^a-zа-я0-9/]+/gi, ' ').trim();
  const isRegion = (p) => /^(россия|.*область|.*край|республика\s.*|.*район|.*округ)$/i.test(p);
  const kept = parts.filter(p => !isRegion(p));
  if (!kept.length) return String(suggestion || '').trim();
  const origTokens = norm(original).split(' ').filter(Boolean);
  const nums = (t) => (t.match(/\d+/g) || []).join('/');
  const lev = (a, b) => {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > 2) return 3;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  };
  // позиция части в вводе: точное слово, номер дома или исправленное опечаткой слово (до 2 букв разницы)
  const pos = (p) => {
    let best = Infinity;
    norm(p).split(' ').forEach(w => {
      if (!w) return;
      origTokens.forEach((o, i) => {
        if (o === w || (nums(w) && nums(w) === nums(o)) || (w.length >= 5 && o.length >= 5 && lev(w, o) <= 2)) best = Math.min(best, i);
      });
    });
    return best;
  };
  return kept.map((p, i) => ({ p, i, k: pos(p) }))
    .sort((a, b) => a.k - b.k || a.i - b.i)
    .map(x => x.p).join(', ');
}

// ============ Новогоднее оформление: снег и гирлянда в панели и окне ============
// По умолчанию — в сезон (1 дек — 15 янв); флаг nyDecor ('on'/'off') перебивает сезон
function callsNySeason(d) {
  d = d || new Date();
  const m = d.getMonth();
  return m === 11 || (m === 0 && d.getDate() <= 15);
}
function callsNyEnabled(flag, d) {
  if (flag === 'on') return true;
  if (flag === 'off') return false;
  return callsNySeason(d);
}
function callsNyGreeting(d) {
  d = d || new Date();
  return d.getMonth() === 11 ? 'С наступающим ' + (d.getFullYear() + 1) + ' годом!' : 'С Новым ' + d.getFullYear() + ' годом!';
}
// Склонение «день/дня/дней» и текст плашки: до 1 янв — остаток дней, 1–15 янв — поздравление
function callsNyDaysWord(n) {
  const a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return 'день';
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return 'дня';
  return 'дней';
}
function callsNyDaysText(now) {
  now = now || new Date();
  const y = now.getFullYear();
  if (now.getMonth() === 0 && now.getDate() <= 15) return 'С Новым ' + y + ' годом!';
  const days = Math.ceil((new Date(y + 1, 0, 1) - now) / 86400000);
  return 'До Нового года осталось ' + days + ' ' + callsNyDaysWord(days);
}
// Интенсивность снега: снежинок на слой, жёсткий кап 60 — больше браузеру не даём
function callsNySnowCount(v) {
  const n = Math.round(Number(v));
  return Math.max(6, Math.min(60, Number.isFinite(n) ? n : 18));
}
const TTM_NY_CSS = `
.ttm-ny-snow{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:70;}
.ttm-ny-snow-fixed{position:fixed;}
.ttm-ny-snow span{position:absolute;top:0;color:#e8f4ff;text-shadow:0 0 6px rgba(150,200,255,.75);animation:ttm-ny-fall linear infinite;will-change:transform;}
@keyframes ttm-ny-fall{0%{transform:translate3d(0,-40px,0) rotate(0deg);}25%{transform:translate3d(14px,calc(var(--drop,100vh)*0.25 - 40px),0) rotate(40deg);}50%{transform:translate3d(-10px,calc(var(--drop,100vh)*0.5 - 40px),0) rotate(80deg);}75%{transform:translate3d(12px,calc(var(--drop,100vh)*0.75 - 40px),0) rotate(120deg);}100%{transform:translate3d(0,var(--drop,100vh),0) rotate(160deg);}}
.ttm-ny-garland{position:absolute;left:0;right:0;top:0;height:12px;display:flex;justify-content:space-around;align-items:flex-start;pointer-events:none;border-top:2px solid rgba(140,160,180,.45);z-index:71;}
.ttm-ny-garland i{width:7px;height:7px;border-radius:50%;margin-top:2px;animation:ttm-ny-blink 1.4s ease-in-out infinite alternate;}
.ttm-ny-garland i:nth-child(5n+1){background:#ff6b6b;box-shadow:0 0 8px #ff6b6b;}
.ttm-ny-garland i:nth-child(5n+2){background:#ffd75b;box-shadow:0 0 8px #ffd75b;}
.ttm-ny-garland i:nth-child(5n+3){background:#6bff8f;box-shadow:0 0 8px #6bff8f;}
.ttm-ny-garland i:nth-child(5n+4){background:#5b9bff;box-shadow:0 0 8px #5b9bff;}
.ttm-ny-garland i:nth-child(5n+5){background:#ff5bd0;box-shadow:0 0 8px #ff5bd0;}
@keyframes ttm-ny-blink{from{opacity:.35;}to{opacity:1;}}
#ttm-ny-frame{position:fixed;inset:0;pointer-events:none;z-index:71;border:2px solid #00e5ff;box-shadow:0 0 12px #00e5ff, inset 0 0 12px #00e5ff;}
#ttm-ny-banner{position:fixed;top:0;left:50%;transform:translate(-50%,0);transition:transform .35s ease;z-index:71;display:flex;flex-direction:column;align-items:center;pointer-events:none;}
#ttm-ny-banner.up{transform:translate(-50%,calc(-100% + 20px));}
#ttm-ny-banner .ttm-ny-banner-card{pointer-events:auto;background:#f5f7fa;color:#1b2129;font:600 13px/1.3 'Inter','Segoe UI',Roboto,system-ui,sans-serif;padding:8px 18px;border-radius:0 0 12px 12px;box-shadow:0 6px 18px rgba(0,0,0,.35);display:flex;gap:8px;align-items:center;white-space:nowrap;}
#ttm-ny-banner .ttm-ny-banner-card .ttm-ny-flake{color:#2b8fd4;font-size:15px;}
#ttm-ny-banner .ttm-ny-banner-handle{pointer-events:auto;width:46px;height:20px;background:#f5f7fa;color:#1b2129;border:none;border-radius:0 0 8px 8px;cursor:pointer;font-size:10px;line-height:1;box-shadow:0 4px 12px rgba(0,0,0,.3);}
#ttm-ny-color-btn{position:fixed;right:10px;bottom:10px;z-index:72;width:28px;height:28px;border-radius:50%;border:1px solid #333d49;background:rgba(21,26,33,.85);color:#dfe6ee;cursor:pointer;font-size:14px;line-height:1;}
#ttm-ny-color-menu{position:fixed;right:10px;bottom:44px;z-index:72;display:none;flex-wrap:wrap;gap:6px;width:132px;padding:8px;background:#151a21;border:1px solid #262e39;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.5);}
#ttm-ny-color-menu.open{display:flex;}
#ttm-ny-color-menu button{width:24px;height:24px;border-radius:50%;border:2px solid transparent;cursor:pointer;}
#ttm-ny-color-menu button.sel{border-color:#f1f5f9;}
#ttm-ny-color-menu .ttm-ny-snow-row{display:flex;align-items:center;gap:6px;width:100%;color:#9aa7b4;font-size:11px;margin-top:2px;}
#ttm-ny-color-menu .ttm-ny-snow-row input{flex:1;min-width:0;}
#ttm-ny-color-menu .ttm-ny-snow-row b{color:#dfe6ee;font-size:11px;min-width:18px;text-align:right;}
#ttm-ny-color-menu .ttm-ny-opt{display:flex;align-items:center;gap:6px;width:100%;color:#9aa7b4;font-size:11px;cursor:pointer;}
#ttm-ny-color-menu .ttm-ny-opt input{accent-color:#5b9bff;}
`;
function callsNyStyle(doc) {
  if (doc.getElementById('ttm-ny-css')) return;
  const st = doc.createElement('style');
  st.id = 'ttm-ny-css';
  st.textContent = TTM_NY_CSS;
  (doc.head || doc.documentElement).appendChild(st);
}
// При resize меняем дальность падения снега в контейнерах (редко, с задержкой);
// слушатель один на документ, а не на каждый слой снега
function callsNyWatchResize(doc) {
  if (doc.__ttmNyResizeWatch) return;
  doc.__ttmNyResizeWatch = true;
  let t = 0;
  doc.defaultView.addEventListener('resize', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      doc.querySelectorAll('.ttm-ny-snow:not(.ttm-ny-snow-fixed)').forEach(s => {
        s.style.setProperty('--drop', (s.parentElement.clientHeight + 60) + 'px');
      });
    }, 300);
  });
}
// Снег поверх root и гирлянда по шапке. opts: { on, fixed, count, snow, garland }.
// on=false (мастер темы выключен) снимает всё; snow/garland=false гасят только своё.
// fixed — для окна calls.html и страницы, где body скроллится: снег fixed на viewport
function callsNyApply(root, header, opts) {
  opts = opts || {};
  const on = opts.on !== false;
  const doc = root.ownerDocument;
  callsNyStyle(doc);
  root.querySelectorAll('.ttm-ny-snow').forEach(el => el.remove());
  if (header) header.querySelectorAll('.ttm-ny-garland').forEach(el => el.remove());
  if (!on) return;
  if (opts.snow !== false) {
    const snow = doc.createElement('div');
    snow.className = 'ttm-ny-snow' + (opts.fixed ? ' ttm-ny-snow-fixed' : '');
    snow.setAttribute('aria-hidden', 'true');
    // дальность падения — в --drop: для fixed-снега vh (сам подстроится под resize),
    // для панели — высота контейнера; анимация только transform, без layout
    snow.style.setProperty('--drop', opts.fixed ? '110vh' : (root.clientHeight + 60) + 'px');
    callsNyWatchResize(doc);
    for (let i = 0; i < callsNySnowCount(opts.count); i++) {
      const f = doc.createElement('span');
      f.textContent = ['❄', '❅', '✻'][i % 3];
      f.style.left = (Math.random() * 100).toFixed(1) + '%';
      f.style.fontSize = Math.round(8 + Math.random() * 8) + 'px';
      f.style.animationDuration = (7 + Math.random() * 8).toFixed(1) + 's';
      f.style.animationDelay = (-Math.random() * 15).toFixed(1) + 's';
      f.style.opacity = (0.35 + Math.random() * 0.5).toFixed(2);
      snow.appendChild(f);
    }
    root.appendChild(snow);
  }
  if (header && opts.garland !== false) {
    if (!header.style.position) header.style.position = 'relative';
    const g = doc.createElement('div');
    g.className = 'ttm-ny-garland';
    g.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 16; i++) {
      const b = doc.createElement('i');
      b.style.animationDelay = (i * 0.18).toFixed(2) + 's';
      g.appendChild(b);
    }
    header.appendChild(g);
  }
}

const TTM_CHANGELOG = [
  { v: '2.60.18', date: '29.12.2026', items: [
    'Письмо на регистрации теперь заполняет и шаг 2 (Интернет/VPN, тип обращения): расширение спрашивает услугу (если не определена из звонка) и «Тип обращения» (Недоступность (пост фактум), Недоступность, …) и само заполняет пустые поля, когда шаг 2 появится. Время прихода письма достаётся из .msg/.eml: если письмо пришло более 40 минут назад — сообщение «письмо просрочено» (только в ТТМ) и пост фактум в вопросе'
  ] },
  { v: '2.60.17', date: '29.12.2026', items: [
    'F2 → «🤝 Согласовать ожидание»: один пункт с выбором трёх результатов — «Ожидание проверки/мониторинг со стороны клиента», «Ожидание информации/диагностики от клиента», «Административный/коммерческий вопрос. Передача менеджеру КБ». Работает как «Клиент не отвечает»: на любой принятой задаче (не ожидание/согласование — сначала «Требуется ожидание»), результат, «Время приостановки» (спрашивается каждый раз: 1/4/24 часа или своё) и «ВЫПОЛНИТЬ» сам. Комментарий вписываешь сам: пустой — «+», результат и время ставятся, но «ВЫПОЛНИТЬ» не жмётся'
  ] },
  { v: '2.60.16', date: '29.12.2026', items: [
    'Починена проверка «ВАТС или нет»: менеджер показывает полную таблицу доменов ещё до фильтра, и расширение читало её до применения «Найти» — любой номер становился «ВАТС». Теперь выдача принимается, только если она изменилась относительно снимка до «Найти» или перезагруженная страница несёт следы фильтра (номер в URL / эхо в поле фильтра); неизменённая полная таблица результатом не считается. Старые вердикты из кэша перепроверяются',
    'MRTG/Grafana больше не вызываются сами: синие блоки терминации — кнопка «нет связи», клик подгружает терминацию. Тумблер «Автозагрузка MRTG/Grafana» в ⚙ возвращает прежнюю автозагрузку'
  ] },
  { v: '2.60.15', date: '29.12.2026', items: [
    'CEP: надпись «ТТ с номером … не привязано ни одному инциденту :(» больше не ждёт 10 секунд — как только появилась (или сменилась надписью с другим номером), сразу пробуется следующий вариант запроса',
    'CEP: номер аварии при вставке в поле поиска обрезается от пробелов по сторонам',
    'Привязка ГП/СИ: если номер уже стоит в «Зависим от СИ» на момент запуска, макрос не открывает лупу/диалог — сразу берёт номер и ищет аварию в СЕР/CEP'
  ] },
  { v: '2.60.14', date: '28.12.2026', items: [
    'Привязка ГП/СИ: галочку аварии больше не выбираем автоматически — макрос просто просит «проставь аварию сам, заполни постобработку и нажми Сохранить», и продолжает сам после твоего «Сохранить»',
    'CEP: на карточке аварии расширение переходит по ссылкам подразделений (Сеть доступа → Транспорт → Ядро и т.д., href #/alarm/…/overview) до листовой аварии, где есть форма комментария. Там ставит точку «Родитель» (если есть) и вставляет комментарий — раньше комментарий не вставлялся, потому что не было перехода до листовой карточки'
  ] },
  { v: '2.60.13', date: '28.12.2026', items: [
    'Привязка ГП/СИ: если галочка аварии не встала автоматически, макрос больше не сдаётся — просит отметить её вручную, заполнить «Настройку постобработки» и нажать «Сохранить», и продолжает сам после твоего «Сохранить» (ждёт номер в «Зависим от СИ», затем комментарий СЕР и CEP). После «Сохранить» расширение всегда продолжает автоматически'
  ] },
  { v: '2.60.12', date: '28.12.2026', items: [
    'Комментарий СЕР теперь вставляется на карточке АВАРИИ, которую СЕР открывает после CEP-поиска (раньше писался на исходной карточке, где формы комментария ещё нет, — и не вставлялся). Данные комментария ждут в задании и заполняются, как только на карточке аварии появляется форма: «Клиентский инцидент» + комментарий + номер ТТ. Комментарий пишется после отметки чекбокса и перепроверяется — React больше не сбрасывает его при перерисовке'
  ] },
  { v: '2.60.11', date: '28.12.2026', items: [
    'Комментарий СЕР из данных ТТМ: VIP теперь по плашке ТТМ — есть VIP → «// VIP», нет → «// не VIP», не определился → флаг не ставим (раньше неизвестный считался VIP). Пробелы до и после каждого // — части комментария разделяются: «ТТ 123 // РВБ // ЭП есть // VIP // Требуется решение СИ // SLA 1ч». Организация, ЭП и SLA по-прежнему берутся из карточки ТТМ'
  ] },
  { v: '2.60.10', date: '28.12.2026', items: [
    'CEP: когда авария нашлась, расширение сразу открывает её карточку — жмёт кнопку «открыть» (иконка OpenInNewIcon) у первого пункта выдачи, а не просто пишет «нашёл»',
    'Галочка аварии в ТТМ жмётся надёжнее: по очереди label → inner-container → скрытый input (сверено по реальной разметке mat-checkbox), после каждого клика проверяется, что галочка встала'
  ] },
  { v: '2.60.9', date: '28.12.2026', items: [
    'Поиск аварии в CEP перебирает номер аварии с каждым префиксом ПО ОЧЕРЕДИ отдельными поисками: ПРМОН-номер → TG:номер → ГП_СПД-номер → голый номер (больше не смешивает всё в один запрос). Каждый поиск запускается нажатием лупы — на боевом CEP это кнопка с иконкой SearchOutlinedIcon без подписи, раньше она не находилась и поиск не стартовал',
    'Привязка аварии: поддержан диалог «Групповые события» — там нет галочки, авария выбирается кликом по ссылке-номеру (берётся строка с самой поздней датой окончания). В диалоге с чекбоксом Material-галочка теперь жмётся по label (надёжнее, чем по скрытому input)'
  ] },
  { v: '2.60.8', date: '28.12.2026', items: [
    'Страница «Вход» менеджера оказалась формой логина (логин/пароль) — расширение больше не жмёт её с пустыми полями (это и вызывало моргание). Теперь на странице логина подсказка «войди вручную»: один раз вводишь логин/пароль менеджера во втором браузере, дальше проверка ВАТС идёт сама. Межстраничный «Вход» без полей логина по-прежнему нажимается автоматически'
  ] },
  { v: '2.60.7', date: '28.12.2026', items: [
    'Второму браузеру больше не нужна вкладка ТТМ (ТТМ не работает в двух вкладках): файловый релей и панель настройки живут прямо на странице менеджера CloudPBX. Открой менеджер во втором браузере — внизу справа панель «☁️ Релей ТТМ»: там «📂 Открыть файл», тумблер «Исполнитель релея» и статус. Достаточно только ссылок менеджера',
    'Страница «Вход» больше не моргает: кнопка нажимается не чаще раза в 5 секунд и через отправку формы (requestSubmit), без двойной отправки'
  ] },
  { v: '2.60.6', date: '28.12.2026', items: [
    'Починка файлового релея: файл теперь читает и пишет сам браузер в окне страницы (service worker не умеет File System Access — из-за этого файл оставался пустым). Второй браузер открывает существующий файл кнопкой «📂 Открыть» — без запроса на перезапись; первый создаёт «🆕 Создать». Важно: во втором браузере должна быть открыта вкладка ТТМ (или стенд) — там работает обмен с файлом'
  ] },
  { v: '2.60.5', date: '28.12.2026', items: [
    'Починка файлового релея: выбор файла во втором браузере больше не затирает данные первого (раньше каждый при выборе записывал пустую структуру). Фон терпимо читает файл в момент чужой записи (не сбрасывает его) и перечитывает свежее состояние прямо перед своей записью — такты обоих браузеров не теряются'
  ] },
  { v: '2.60.4', date: '28.12.2026', items: [
    '☁️ Релей отслеживает подключённые браузеры: каждый исполнитель (Яндекс, Edge, Chrome, Opera — определяется сам) отмечается в релее при опросе. В настройках ⚙ → «Функции и автоматизация» → «☁️ Браузер для проверки» видно, кто подключён, и можно выбрать, через какой браузер делать проверку (или «Авто» — любой). Проверка уходит только выбранному браузеру; в вердикте видно, через какой браузер проверено («через Edge»)',
    '☁️ Релей без скрипта: если не можешь запустить cloudpbx-relay.py — в настройках «📁 Релей без скрипта (общий файл)» выбери один и тот же файл в обоих браузерах (например на рабочем столе). Проверки и результаты ходят через файл, Python не нужен. После перезапуска браузера может понадобиться кнопка «Разрешить» доступ к файлу; ✕ возвращает режим скрипта'
  ] },
  { v: '2.60.3', date: '28.12.2026', items: [
    '☁️ Проверка ВАТС сама проходит промежуточную страницу менеджера «Вход» (кнопка input#btn): и фоновый запрос, и скрытая вкладка нажимают её автоматически и продолжают поиск — раньше проверка на такой странице останавливалась'
  ] },
  { v: '2.60.2', date: '28.12.2026', items: [
    '☁️ Проверка ВАТС умеет работать через второй браузер: запусти cloudpbx-relay.py (python3, без зависимостей), поставь расширение во второй браузер (например Яндекс) и включи там ⚙ → «Функции и автоматизация» → «Исполнитель релея». Если в основном браузере нет логина менеджера, проверка сама уходит во второй браузер под его логином, вердикт возвращается в панель. Адрес релея меняется в настройках (по умолчанию http://127.0.0.1:8767)',
    '☁️ Запасные вкладки менеджера больше не перетягивают фокус: открываются скрыто (неактивными), а после чтения выдачи созданная вкладка закрывается сама — таблица загружена, вкладка удалена. Своя открытая вкладка менеджера не трогается; тумблер «Оставлять вкладку менеджера» в настройках отключает автозакрытие'
  ] },
  { v: '2.60.1', date: '28.12.2026', items: [
    'Оператор связи определяется точнее: номер в kody.su/htmlweb всегда уходит с кодом страны (+7…, 8 заменяется на 7) — раньше 10 цифр без семёрки kody иногда определял криво. Старый кэш оператора помечен версией и больше не отдаёт неверные ответы (вроде «Испании»), закэшированные до исправления, — номер перезапрашивается'
  ] },
  { v: '2.60.0', date: '28.12.2026', items: [
    '☁️ Проверка «ВАТС или нет» по проблемному номеру: кнопка ☁️ на каждом теге «Проблемного номера» в панели и окне «Звонки» проверяет номер в менеджерах CloudPBX (managerp1/p2) по «Номеру входящей линии» (точное поле domain_extnum). Поиск идёт сразу на обоих сайтах параллельно: сначала фоновый запрос под твоим логином; не вышло — открываются вкладки менеджеров, номер вписывается в фильтр сам, «Найти» нажимается сам, выдача читается сама. Домен найден на любом из двух — «☁️ ВАТС: домен …», иначе «номер не найден». Вердикт под полем, кэш на 7 дней, категория звонка не меняется'
  ] },
  { v: '2.59.1', date: '28.12.2026', items: [
    'Починка «как почту» при регистрации по письму: после «Сохранить и продолжить» заполнение больше не стартует раньше времени. Раньше ожидание срабатывало на поле комментария, которое есть ещё на текущем шаге, — куратор/канал не успевали появиться, текст письма расходовался в старое поле, и «как почту» заполнялось через раз. Теперь ждём именно поле канала следующего шага (до 20 с), даём форме дорисоваться, заполняем и проверяем канал — до 3 попыток. Если не вышло — предупреждение с подсказкой нажать «Заполнить почта», а не тишина. Работает и при авто-нажатии, и когда «Сохранить и продолжить» жмёшь сам'
  ] },
  { v: '2.59.0', date: '28.12.2026', items: [
    'Комментарий при закрытии по телефону: в окне «✅ Закрытие заявки» (F2 → 1) под именем появилось поле «Комментарий (необязательно)». Твой текст дописывается после стандартной фразы: «8912… - Иван согласовано закрытие заявки. Клиент подтвердил, услуга работает». Пусто — всё как раньше. Enter в имени ведёт в комментарий, Ctrl+Enter — закрыть. Только в телефонном режиме: в «По почте» и в «Обращении клиента» поля нет',
    'Автоподтверждение (F2 → 1 → 2) теперь выбирает «Результат» = «Автоподтверждение клиентом» вместо «Решение инцидента подтверждено предст. клиента». По телефону комментарий — «8912… - Иван клиент не берет длительное время» (вместо «автоподтверждение»). По почте — только текст письма: брось .msg/.eml или вставь текст, стандартных фраз и запасного текста нет, пустое поле не даёт закрыть. Поля «Комментарий» в окне автоподтверждения нет — оно только у закрытия'
  ] },
  { v: '2.57.0', date: '26.12.2026', items: [
    'Свои причины поломки в «Звонках»: кнопка ＋ у кнопок «Сути проблемы» открывает редактор — своя формулировка («Тишина в трубке», «Потеря пакетов») с привязкой к стандартному «Типу обращения» ТТМ. Клик (ЛКМ) по своей кнопке ставит твой текст в «Суть проблемы», а на регистрации ТТ выбирается привязанный тип, а не угадывается по словам. ПКМ по своей кнопке — сразу её правка; «Сохранить» закрывает редактор. Причины хранятся по категориям: Интернет, VPN, Телефон/ВАТС. Тумблер «Свои причины поломки» в ⚙ → «Функции и автоматизация»',
    'Адаптивный список кнопок «Сути проблемы»: чем чаще нажимаешь кнопку, тем выше она стоит — частые причины поднимаются наверх, и стандартные названия ТТМ, и свои причины. Счётчики общие для всех вкладок',
    'Кнопка … перед ＋: на виду только шесть частых кнопок «Сути проблемы» (выбранная видна всегда), весь список причин — под …, повторный клик сворачивает. Ряд кнопок больше не разрастается на пол-экрана',
    'Адрес в «Звонках» больше не ломается при поиске услуги (🔍): дробь дома «4 / 1» собирается в «4/1», отдельная буква приклеивается к дому («дом 5 а» → «5а», а не «а 5» в улице), порядок «город улица дом» соблюдается. Подсказки ✏️ (Яндекс) исправляют опечатки, но части адреса сохраняют в твоём порядке («дом улица город» так и останется); регион/страна из подсказки не подставляются',
    'Новые теги в «ИНН / ЛС / Логин / ПП / Договор / IP»: TG («TG:534585»), ПРМОН («ПРМОН-67924920») и Домен для ВАТС («vats.example.ru»). Узнаются с префиксом и без, по слову-подписи и по значению; клик по тегу копирует в формате CEP/СЕР — «TG:534585», «ПРМОН-67924920»',
    'Клик колесом по ИНН-тегу: открывается создание ТТ (уже открытая вкладка создания переиспользуется, новая не плодится), «Искать по» переключается на ИНН — даже если там стоял адрес, — вписывается кликнутый ИНН и нажимается «Найти». Как поиск по CMS/адресу, клиента выбирает оператор'
  ] },
  { v: '2.58.0', date: '26.12.2026', items: [
    'Тег в CEP = префикс ПЕРЕД номером: «TG:», «ПРМОН-», «ГП_СПД-» (и свои). Поиск после «Связать СИ» строит запросы как «TG:534585, ПРМОН-62436486»: тег перед номером, префиксы подписи подставляются перед номером аварии и перед номерами ПРМОН/ГП_СПД из идентификаторов звонка (они пробуются отдельными вариантами), номер для TG берётся из звонка. Поиск перебирает варианты, пока не найдёт',
    'Настройки CEP (⚙ → «CEP — поиск аварии») — одно поле-теги, как ИНН/ЛС: чипы-префиксы «TG:», «ПРМОН-», «ГП_СПД-» (кнопка типа + Enter — добавить, ✕ — убрать), свой префикс дописывается вводом + Enter и становится кнопкой типа. В поле идентификаторов звонка кнопка типа у TG/ПРМОН/ГП_СПД показывает префикс («ПРМОН-», «TG:», «ГП_СПД-») — видно, что встанет перед номером; добавлен тип ГП_СПД. Кнопки TG/ПРМОН/ГП_СПД из ряда типов поля убраны — они узнаются по префиксу при вводе, ряд не засоряется'
  ] },
  { v: '2.56.0', date: '24.12.2026', items: [
    '🎚 Новогодняя тема: общий тумблер «🎄 Новогоднее оформление» плюс отдельные переключатели для каждой функции — «❄ Снег», «💡 Гирлянда», «💠 Неоновая рамка», «📋 Плашка До НГ». Общий выключает всё сразу, отдельные гасят только своё. Переключатели есть в настройках панели и в меню 🎨 на странице ТТМ; окно «Звонки» подхватывает само. Настройки синхронизируются между вкладками, открытое меню 🎨 при перестроении не закрывается'
  ] },
  { v: '2.55.1', date: '24.12.2026', items: [
    'Панели «Звонки», «Уведомления» и «Настройки» с выезжающего язычка у края открываются только кликом по кнопке (повторный клик — закрыть). Наведение больше не открывает панели и не сворачивает их — случайные открытия, когда ведёшь мышь мимо, убраны. Наведение на язычок по-прежнему выдвигает меню, перетаскивание и 📌 закрепление работают как раньше'
  ] },
  { v: '2.55.0', date: '24.12.2026', items: [
    '❄ Интенсивность снега: ползунок «снежинок на слой» от 6 до 60 (по умолчанию 18) — в меню 🎨 на странице ТТМ и в настройках панели «Звонки»; окно подхватывает само. Максимум 60 зашит в коде как жёсткий кап — больше не поставится, чтобы не грузить браузер. Смена интенсивности пересобирает только снег, меню не закрывается'
  ] },
  { v: '2.54.1', date: '24.12.2026', items: [
    'Оптимизация новогоднего оформления: снег теперь падает чистым transform (композитор браузера, без layout/paint на main-thread), дальность падения подстраивается под контейнер; мигание гирлянды в шапке — только opacity. Интервалов, наблюдателей DOM и опросов страницы у оформления нет вообще; в скрытой вкладке браузер не рисует кадры'
  ] },
  { v: '2.54.0', date: '24.12.2026', items: [
    '❄ Белая плашка сверху по центру ТТМ: «До Нового года осталось N дней» (с правильным склонением: день/дня/дней; с 1 по 15 янв — «С Новым годом!»). Плашка задвигается вверх за белый язычок ▲ и выезжает обратно по ▼ — состояние запоминается. Дни пересчитываются при возврате во вкладку, без интервалов. Гуся убрали совсем. Неоновая рамка с меню 🎨 и снег остаются'
  ] },
  { v: '2.53.0', date: '24.12.2026', items: [
    '💠 Вместо гирлянды сверху — тонкая неоновая рамка по всем четырём сторонам ТТМ с мягким свечением; цвет выбирается в меню 🎨 (кнопка справа внизу, 8 неоновых цветов, выбор запоминается). По нижней кромке бегает маленький гусь в новогодней шапке — лапки перебирают, тело покачивается. Гирлянда сверху убрана. Всё по-прежнему лёгкое: CSS-анимации transform, без интервалов и опросов DOM; снег остаётся'
  ] },
  { v: '2.52.0', date: '24.12.2026', items: [
    '❄ Снег поверх всего ТТМ — как в «Звонках», только на всю страницу, плюс гирлянда с мигающими лампочками по верхней кромке сайта. Карточку «ДО НОВОГО ГОДА ОСТАЛОСЬ» с надписью и отсчётом убрали совсем — она мешала. Оформлению страницы не нужны интервалы и опросы DOM: снег и мигание — чистые CSS-анимации, гирлянда — статичный SVG (перестраивается только при resize окна с задержкой). Живёт по тому же флагу 🎄'
  ] },
  { v: '2.51.0', date: '24.12.2026', items: [
    '🎇 Виджет «ДО НОВОГО ГОДА ОСТАЛОСЬ» поверх ТТМ: гирлянда с проволом и мигающими лампочками + отсчёт дней/часов/минут/секунд до 1 января (убран в 2.52.0 по просьбе оператора — надпись мешала)'
  ] },
  { v: '2.50.0', date: '24.12.2026', items: [
    '🎄 Новогоднее настроение: снег над панелью и окном «Звонки», гирлянда из 15 мигающих огоньков по шапке, 🎄 и поздравление в заголовке. По умолчанию включено в сезон (1 дек — 15 янв); переключатель «🎄 Новогоднее оформление» в настройках панели и кнопка 🎄 в шапке окна перебивают сезон в обе стороны. Оформление не кликабельно и не мешает работе'
  ] },
  { v: '2.49.1', date: '24.12.2026', items: [
    'Нормализация адреса для «Услуги по адресу» понимает любой порядок частей: «дом улица город», «г. Город, ул. Улица, д. Дом», «ул. Улица, дом, город» — всегда собирает «город улица дом». Лишнее убирается: регион/область/район, тип улицы (шоссе/ул./пр-т…), корпус/строение (87к1 → 87), квартира, слова «г./город/д./дом», ё → е. Формат дополнительно проверяется при вводе в поиск ТТМ — адрес из звонка не попадает в поиск «как есть»'
  ] },
  { v: '2.49.0', date: '24.12.2026', items: [
    '«Услуга по адресу» теперь работает как поиск по CMS: на шаге 1 «Создания ТТ» само выбирается «Искать по: Адрес услуги/проекта», адрес в формате «город улица дом» вписывается в поле поиска и нажимается «Найти» — список услуг/проектов по адресу выбирает оператор. Раньше расширение ждало поле «Адрес» на шаге 2 и вписывало адрес туда: вариант из списка не выбирался, и адрес не вставлялся'
  ] },
  { v: '2.48.0', date: '23.12.2026', items: [
    'Отдельное окно «Звонки» теперь полноценное, как панель: мастер на 4 шага (1 Кто звонит → 2 Проблема → 3 Контакты → 4 Подтверждение, переключатель «Шаги/Форма») и кнопки «📞 Заполнить Звонок» / «📧 Заполнить почта». Заполнение заявки активно только на шаге 4 «Подтверждение» — защита от случайного клика во время звонка. Кнопки заполнения из окна шлют команду в открытую вкладку ТТМ (через фон): заполняют группу, куратора, канал и комментарий на странице тикета'
  ] },
  { v: '2.47.0', date: '23.12.2026', items: [
    'Отдельное окно «Звонки» (calls.html) — адресные функции как в панели: подсказка регион/МРФ под каждым адресом, кнопка 🗺 (Яндекс.Карты), исправление опечаток (подсказки Яндекса) и кнопка 🔍 «Услуга по адресу» (открывает создание ТТ с нормализованным адресом «город улица дом»). Общие хелперы (словари городов/регионов, нормализация) перенесены в shared.js — панель и окно используют один код'
  ] },
  { v: '2.46.1', date: '23.12.2026', items: [
    'Починена маска номера +7 (XXX) XXX-XX-XX: цифры «в скобках» и у дефисов теперь стираются Backspace/Delete сразу — раньше стирался символ оформления («)», пробел, «-»), маска его возвращала, и цифру нельзя было удалить, пока не нажмёшь стрелку влево. Курсор больше не прыгает в конец при правке в середине номера'
  ] },
  { v: '2.46.0', date: '23.12.2026', items: [
    'Мастер звонка стал 4-шаговым: 1 Кто звонит → 2 Проблема → 3 Контакты → 4 Подтверждение. Заполнение заявки («📞 Заполнить Звонок», «📧 Заполнить почта», Ctrl+Enter и F2) теперь активно ТОЛЬКО на шаге 4 «Подтверждение» — защита от случайного клика во время звонка на контактах или раньше. На шаге 4 — предпросмотр комментария и кнопки заполнения; если попробовать заполнить раньше, подскажет дойти до конца мастера'
  ] },
  { v: '2.45.1', date: '23.12.2026', items: [
    '«Услуга по адресу»: в поиске остаётся только «город улица дом» — регион и область перед городом теперь убираются («Бурятия, Заиграево, ул. Серова, 24» → «Заиграево Серова 24», «Московская область, Подольск, ул. Ленина, 5» → «Подольск Ленина 5»). Город определяется по словарю, Москва/Санкт-Петербург не трогаются. Заиграево добавлен в словарь городов (заодно работает подсказка региона)'
  ] },
  { v: '2.45.0', date: '23.12.2026', items: [
    'Кнопка 🔍 у адреса в «Звонках» — «Услуга по адресу»: открывает создание ТТ и сама вписывает адрес в поле «Адрес», когда оно появится (оператор выбирает тип услуги). Адрес нормализуется в формат поиска «город улица дом»: «Москва, Щёлковское шоссе, 87к1» → «Москва Щелковское 87» — без запятых, без типа улицы (шоссе/ул./пр-т…), без корпуса/строения (87к1→87) и квартиры, ё→е. Если поле адреса не появилось за 3 минуты — подскажет вписать вручную'
  ] },
  { v: '2.44.0', date: '23.12.2026', items: [
    'Адреса в «Звонках» (панель): подсказка региона/МРФ теперь под всеми полями адреса (второй, третий, точки А/Б L2 VPN), а не только под первым. У каждого адреса кнопка 🗺 — открыть в Яндекс.Картах, чтобы проверить адрес глазами. Исправление опечаток: после паузы в наборе Яндекс suggest-geo (без API-ключа) подсказывает исправленный вариант («Щилковское» → «Щёлковское шоссе, Москва») — клик по подсказке подставляет его. Подсказка появляется, только если вариант отличается от введённого'
  ] },
  { v: '2.43.0', date: '23.12.2026', items: [
    'Городские номера тоже определяются: онлайн (htmlweb/kody) отдаёт оператора и город (например 495 → Ростелеком · Москва). Добавлен офлайн-запас по ABC-коду города — Москва (495/499), Санкт-Петербург (812), Улан-Удэ (3012), Екатеринбург, Новосибирск, Казань и другие крупные коды: если все онлайн-сервисы недоступны, покажет город и регион с пометкой «городской номер · по коду ABC · офлайн». Оператора по городскому коду не угадываем — в городе их несколько'
  ] },
  { v: '2.42.0', date: '23.12.2026', items: [
    'Определение оператора связи стало надёжным: kody.su с общим ключом часто исчерпывал лимит (100 запросов/сутки) и «не работал». Теперь цепочка источников: htmlweb.ru (рабочий, оператор + регион + перенос номера) → kody.su → офлайн-таблица DEF-кодов «большой четвёрки» (МТС/МегаФон/Билайн/Tele2). Если все онлайн-сервисы недоступны, оператор определится по коду DEF прямо офлайн — с пометкой «без учёта переноса номера». В подсказке видно, откуда данные (htmlweb.ru / kody.su / по коду DEF · офлайн). Запросы с таймаутом — зависший сервис не вешает подсказку'
  ] },
  { v: '2.41.2', date: '23.12.2026', items: [
    'Поиск аварии в CEP исправлен: страница открывается на первой вкладке («По ID в CEP»), а номер ищется на второй — теперь расширение само переходит на «По номеру Trouble Ticket\'а» и ждёт поле номера. Убрано ложное «нашёл аварию»: индикатор «Загружаю информацию по событию» больше не считается результатом, успех — только реальный список под «Вот что удалось найти» (раньше засчитывались любые списки на странице). Поиск ждёт выдачи до 10 секунд на вариант запроса'
  ] },
  { v: '2.41.1', date: '23.12.2026', items: [
    '«Привязать ГП/СИ → СЕР»: исправлено «несколько строк без дат окончания» — дата в таблице ГП/ПР дорисовывается позже самой строки, теперь макрос подождёт её до 3 секунд. Парсер даты стал терпимее к форматам («23.12.2026, 12:04», «23.12.2026 г. 12:04», склеенные без пробела). Кандидаты с датами по-прежнему пишутся в консоль: [TTM Macro] ГП/ПР кандидаты'
  ] },
  { v: '2.41.0', date: '23.12.2026', items: [
    'Контактные номера в «Звонках» теперь показывают оператора связи: наведи мышью на номер контакта (в панели и в отдельном окне) — всплывёт оператор, регион и переносился ли номер (kody.su, с кэшем). Как на тегах «Проблемного номера». Ввод номера не меняется: маска, умная вставка и «→ ТТМ» работают как раньше'
  ] },
  { v: '2.40.0', date: '23.12.2026', items: [
    '«Запрос клиента»: при открытии задания расширение сразу выбирает «Результат» = «Завершить задание» (сайт больше не подставляет его сам). Срабатывает по клику, без постоянного опроса страницы — чтобы не грузить ТТМ. Если результат уже выбран или оператор сам открыл список — не вмешивается; каждую карточку обрабатывает один раз. Тумблер в ⚙ → «Автоматизация»: «„Запрос клиента“ → „Завершить задание“». «Вход» → «Записать в „Запрос клиента“» тоже теперь выбирает результат явно'
  ] },
  { v: '2.39.0', date: '22.12.2026', items: [
    '«Привязать ГП/СИ → СЕР» теперь проходит реальный путь сайта: после «Связать с СИ» открывается диалог «Связать с СИ» — макрос сам переходит на вкладку «ГП/ПР» и отмечает строку с самой поздней «Дата окончания» (из двух аварий берётся та, что действует дольше). «Настройку постобработки» заполняет оператор и жмёт «Сохранить» — макрос ждёт до 5 минут, затем читает номер из «Зависим от СИ», ставит «+», заполняет СЕР и открывает поиск CEP. «Отмена» в диалоге отменяет привязку. Раньше макрос искал несуществующий селект аварии и просил вписать номер в CEP вручную'
  ] },
  { v: '2.38.1', date: '22.12.2026', items: [
    'Исправлена опечатка в макросе «Привязать ГП/СИ → СЕР»: пункт «Результат» на сайте называется «Связать с СИ», а расширение искало «Связать СИ» (без «с») и не находило его. Теперь выбирается «Связать с СИ», старое написание оставлено запасным вариантом. Тестовые стенды обновлены под реальное название пункта'
  ] },
  { v: '2.38.0', date: '22.12.2026', items: [
    'Новая вкладка «🔌 MAC» в панели звонков: вводишь MAC-адрес (достаточно первых 6 hex-символов) — показывает производителя по OUI (metroethernet.ru), результат кэшируется на 30 дней',
    '«Проблемный номер» теперь тегами, как ИНН/ЛС: можно сохранить несколько номеров, при наведении на тег — оператор и регион (kody.su, с учётом переноса номера, кэш 30 дней). Работает и в отдельном окне звонков',
    'ПКМ по любому тегу (ИНН/ЛС и телефоны) — редактирование значения на месте: Enter — сохранить, Esc — отменить. Больше не нужно убирать тег и переписывать заново из-за опечатки',
    'Панель звонков больше не сворачивается во время автозаполнения: программные клики макросов по странице не считаются «кликом мимо»',
    'Страховка от утечки памяти: наблюдатели за панелями (лента уведомлений, выезжающий язычок) отключаются, если панель удалили и пересоздали — старые отсоединённые DOM-узлы больше не удерживаются в памяти'
  ] },
  { v: '2.37.0', date: '21.12.2026', items: [
    'Комментарий для СЕР теперь собирается из данных ТТМ («Об инциденте»): организация — из строки «Организация:» блока данных (запас — блок «Клиент» в сайдбаре), ЭП — из «ЭП: Да/Нет», VIP — из «Категория клиента» (Стандарт → без VIP), SLA — из «Осталось SLA» (запас — «Срок SLA»). Раньше организация/ЭП/VIP были захардкожены (РВБ/есть/VIP), SLA пустой. Что собрано — пишется в консоль ([TTM Macro] данные для СЕР)',
    'Новый тестовый стенд linksi-test.html: проверка макроса «Связать СИ» — карточка ТТМ с селектами результата/аварии, блок данных и сайдбар с управлением (организация/ЭП/категория/SLA), кнопки открытия карточки СЕР и поиска CEP, живая панель проверки (результат, «+», авария, «ВЫПОЛНИТЬ» не нажато, ожидаемый комментарий СЕР) и лог'
  ] },
  { v: '2.36.0', date: '21.12.2026', items: [
    'Выезжающий язычок 📞/🔔/⚙ у правого края экрана: наведи — выедет, наведи на кнопку — откроется панель («Звонки», «Уведомления», «Настройки»), увёл мышь — панель свернулась; клик по кнопке — закрепить открытой. Не зависит от шапки ТТМ: работает, даже если после обновления сайта кнопок в тулбаре тикета нет. Отключается в настройках («Выезжающий язычок у края экрана»)',
    'Счётчик непрочитанных уведомлений теперь и на язычке 🔔 у края экрана',
    'Язычок перемещается: перетащи вверх/вниз вдоль края или утащи к другому краю экрана — позиция запоминается; двойной клик по язычку — вернуть в центр правого края',
    'Исправлен выбор «Связать СИ» в поле «Результат» после обновления сайта: пункты списка ищутся и как mat-option, и как mat-mdc-option; если одиночный клик не применяет значение — клик повторяется полной последовательностью мыши (mousedown/mouseup/click) и Enter. Что найдено и почему не выбралось — пишется в консоль ([TTM Select])',
    'После привязки аварии («Связать СИ») расширение открывает CEP (#/alarm/search) и само ищет аварию: сначала просто номер, затем номер с префиксами подписи (подпись бывает и просто номером); к каждому варианту дописываются теги из настроек (формат CEP «номер, теги», например «ПРМОН-586372, TG:534585»). Новое в ⚙ → «CEP — поиск аварии»: URL поиска, теги, префиксы подписи; тумблер «CEP после привязки аварии». На странице поиска CEP есть кнопка «🔎 Найти аварию (ТТМ)» для ручного запуска',
    'Закрытие сразу: в окне «Закрытие заявки» убрана галочка «Когда файл прикрепится — нажать ВЫПОЛНИТЬ и ДА» — кнопка «Закрыть» закрывает сразу (и по телефону, и по почте). Письмо, брошенное в любое место окна (даже в режиме «По телефону»), само включает режим «По почте»',
    'Галочки контактов из письма: пауза после последней строки уменьшена с 4 до 1.5 с (скан чаще, общий лимит 12 с) — «Сохранить» и доводка регистрации начинаются быстрее',
    '«Как почту» после «Сохранить и продолжить» заполняется надёжнее: ждём и поле комментария тоже, проверяем что канал E-mail реально встал, при неудаче повтор; работает и когда кнопку нажал оператор сам',
    'Новый тестовый стенд closure-test.html: закрытие по телефону/почте и регистрация по письму с логом действий расширения (хаб «Экраны» → «Закрытие / письмо — стенд»)'
  ] },
  { v: '2.35.2', date: '10.12.2026', items: [
    'Ускорена регистрация по письму: простой после простановки галочек 4 с вместо 20, колокольчики гасятся быстрее (повторные клики через 0.5 с, опрос 0.15 с, лимит 6 с)',
    'После «Сохранить и продолжить» заполнение как почту ждёт реального появления полей следующего шага (куратор/подразделение/канал, до 8 с), а не стартует через фиксированную паузу — раньше поля ещё не отрисовались и заполнение молча не находило их'
  ] },
  { v: '2.35.1', date: '10.12.2026', items: [
    '«Автоподтверждение» (F2 → 1 → 2) теперь полностью как закрытие: окошко телефон/имя или письмо (текст последнего ответа сам достаётся из .msg/.eml), тот же результат и «ВЫПОЛНИТЬ» с «ДА». Отличие одно: в комментарии по телефону пишется «… автоподтверждение» вместо «согласовано закрытие заявки»'
  ] },
  { v: '2.35.0', date: '10.12.2026', items: [
    'Меню F2 → 1 теперь ровно три пункта: 1 «✅ Закрытие заявки», 2 «🤖 Автоподтверждение», 3 «📵 Клиент не отвечает». «Обращение клиента» и «Повторное обращение» из меню убраны',
    'Новый макрос «Автоподтверждение»: на открытой принятой задаче подтверждения (приоритет типу «…подтверждение…») вписывает «+» в пустой комментарий, результат оставляет как стоит и жмёт «ВЫПОЛНИТЬ» (с «ДА», если спросит). Нет открытой принятой задачи — предупреждение, ничего не нажимается'
  ] },
  { v: '2.34.3', date: '10.12.2026', items: [
    '«Обращение клиента» (F2 → 1 → 1): в созданном «Запросе клиента» теперь сам выбирается «Результат» = «Завершить задание», затем «ВЫПОЛНИТЬ» как раньше. Если вариант не нашёлся — предупреждение выбрать вручную'
  ] },
  { v: '2.34.2', date: '10.12.2026', items: [
    'Починен пропуск шага «Требуется ожидание»: раньше объединённый F2 1 2 смотрел на ЛЮБЫЕ задания со словом «ожидание» на тикете (старое «Ожидание провайдера» тоже считалось) и пропускал создание. Теперь смотрим только на ПРИНЯТУЮ открытую задачу: если она сама не ожидание — «Требуется ожидание» проставляется на ней, затем «ВЫПОЛНИТЬ И ПРИНЯТЬ» и недозвон'
  ] },
  { v: '2.34.1', date: '10.12.2026', items: [
    'F2 1 2 работает ТОЛЬКО с принятой задачей (открытая форма комментария, без кнопки «Принять в работу»). Непринятые и закрытые задания не трогаем: если принятого с открытой формой нет — предупреждение «прими задание и повтори», ничего не нажимается'
  ] },
  { v: '2.34.0', date: '10.12.2026', items: [
    'Остался только F2 → 1 → 2 (объединённый): сначала «Требуется ожидание», потом «Клиент не отвечает». Отдельный пункт F2 1 5 убран',
    'Важное: после простановки результата «Требуется ожидание» жмётся отдельная кнопка «ВЫПОЛНИТЬ И ПРИНЯТЬ» (она сама принимает следующее задание), а не просто «ВЫПОЛНИТЬ». Если такой кнопки нет — запасной путь: «ВЫПОЛНИТЬ» + «Принять в работу»'
  ] },
  { v: '2.33.2', date: '10.12.2026', items: [
    'F2 1 5 / F2 1 2: если задание уже ПРИНЯТО и форма открыта — работает прямо с ней (не трогает шапку и не принимает заново): «+» в комментарий, результат «Требуется ожидание», «ВЫПОЛНИТЬ», «Принять в работу». Запасной селектор поля «Результат» внутри карточки, если основной qa-id не совпал'
  ] },
  { v: '2.33.1', date: '10.12.2026', items: [
    'Вернул отдельный пункт F2 → 1 → 5 «⏳ Требуется ожидание» — чтобы можно было проверить шаг создания ожидания отдельно от недозвона (F2 1 2 остался объединённым). Добавлены уведомления по шагам: форма открыта → результат выбран (с названием) → «ВЫПОЛНИТЬ» → «Принять»; причина отказа селекта пишется в консоль и в предупреждение'
  ] },
  { v: '2.33.0', date: '10.12.2026', items: [
    'F2 → 1 → 2 объединён: сначала «Требуется ожидание» (если на тикете нет ожидания — открыть последнее задание, «+» в комментарий, результат «Требуется ожидание», «ВЫПОЛНИТЬ», «Принять в работу»), затем сразу «Клиент не отвечает» (текст Н/О, результат, время 1 час, «ВЫПОЛНИТЬ»). Если ожидание уже есть — шаг создания пропускается, закрытое ожидание просто открывается',
    'Отдельный пункт «⏳ Требуется ожидание» (F2 1 5) убран — он теперь часть F2 1 2; пункты меню 1-4 на месте'
  ] },
  { v: '2.32.1', date: '10.12.2026', items: [
    'F2 → 1 → 5: «Требуется ожидание» теперь проставляется как значение поля «Результат» (выпадающий список), а не чекбоксом — затем «+» в комментарии, «ВЫПОЛНИТЬ» и «Принять в работу». Если селект не нашёлся — запасной поиск чекбокса/пункта, иначе предупреждение выбрать самому'
  ] },
  { v: '2.32.0', date: '10.12.2026', items: [
    'Новый пункт меню F2 → 1 → 5 «⏳ Требуется ожидание»: в текущей заявке открывает последнее задание, выбирает «Требуется ожидание», вписывает «+» в пустой комментарий, жмёт «ВЫПОЛНИТЬ» и «Принять в работу». Если что-то не нашлось — предупреждение, что нажать самому',
    'Авто-создание «Ожидания» из F2 → 1 → 2 убрано — недозвон снова работает как раньше (только открытое «Ожидание»); создание ожидания теперь отдельным пунктом F2 → 1 → 5 по явному нажатию'
  ] },
  { v: '2.31.0', date: '10.12.2026', items: [
    'Кнопка пути статусов («⏭ КНО» и др.) убрана — сценарий переехал в макрос F2 → 1 → 2 («Клиент не отвечает»)',
    'F2 → 1 → 2 теперь сам проверяет, есть ли на тикете задание «Ожидание»: если нет — открывает последнее задание, выбирает «Требуется ожидание», вписывает «+» в пустой комментарий и жмёт «ВЫПОЛНИТЬ» (если спросит подтверждение — «ДА»); после появления «Ожидания» продолжает как раньше: текст Н/О, «Результат», время приостановки, «ВЫПОЛНИТЬ». Если «Ожидание» есть, но форма закрыта — открывает его карточку. Непринятое последнее задание принимает, чтобы открыть форму'
  ] },
  { v: '2.30.0', date: '10.12.2026', items: [
    'Путь статусов теперь с любого типа задания: Диагностика, Подтверждение и тд — кнопка «⏭ КНО» входит в цепочку через КНО. При переводе в КНО расширение само: выбирает «Требуется ожидание», вписывает «+» в пустой комментарий, жмёт «Выполнить», затем «Принять в работу» (эти две кнопки разрешены тобой только в этом сценарии) и ждёт смену типа',
    'Если какая-то кнопка шага не нашлась/не активна — предупреждение, что нажать самому; остальные шаги продолжаются. На заданиях внутри цепочки переходы как раньше (КНО → Н/О → Согласование → Ожидание → Ожидание клиента → КНО)'
  ] },
  { v: '2.29.1', date: '10.12.2026', items: [
    'Путь статусов: при переводе в КНО расширение само выбирает «Требуется ожидание» (чекбокс/пункт, который показывает ТТМ), а дальше делает как раньше — ждёт смену типа и сообщает результат. Подтверждающие кнопки по-прежнему не нажимаются'
  ] },
  { v: '2.29.0', date: '10.12.2026', items: [
    'Путь статусов задания: на карточках цепочки КНО → Н/О → Согласование → Ожидание → Ожидание клиента → КНО (замкнутая) появляется кнопка «⏭ следующий статус». Один клик — задание переводится в следующий статус через ⋮ меню; расширение ждёт смену типа и сообщает результат. Если ТТМ просит комментарий/подтверждение — подтверждаешь сам',
    'Кнопка показывается только на заданиях из цепочки (тип узнаётся по названию, включая «Клиент Н/О» и «Клиент не отвечает»); на остальных заданиях её нет. Тумблер «Кнопка пути статусов» в ⚙ → «Перетаскивание файлов»'
  ] },
  { v: '2.28.5', date: '10.12.2026', items: [
    'ОПМ: кнопки «Запрос ОПМ» и «Ответ ОПМ» нажимаются только один раз за открытие окна — после нажатия кнопка гаснет с галочкой, повторный клик не добавляет второй заголовок. При новом открытии окна кнопки снова активны'
  ] },
  { v: '2.28.4', date: '08.12.2026', items: [
    'ОПМ: разделитель теперь подчёркивает КАЖДЫЙ заголовок — «Ответ ОПМ -------------------------» и «Запрос ОПМ -------------------------», текст раздела идёт под его заголовком. Так сразу видно, где запрос, а где ответ (раньше разделитель ставился только между разделами)'
  ] },
  { v: '2.28.3', date: '08.12.2026', items: [
    'Починено белое окно ОПМ: стили окон макросов подключаются лениво, и окно ОПМ не подключало их само — если до него не открывалось окно закрытия и не было уведомлений, оно показывалось белым и «в потоке» страницы. Теперь окно ОПМ подключает стили само при открытии — всегда тёмное, по центру, как закрытие'
  ] },
  { v: '2.28.2', date: '08.12.2026', items: [
    'MRTG/Grafana больше не открываются без остановки: заявки ищутся ПО ОЧЕРЕДИ (открыл 3 тикета — поиск идёт по одному, а не всеми сразу), фоновые вкладки MRTG/Grafana открываются только ОДНОЙ парой за раз — следующая пара ждёт, пока предыдущая разобрана и закрыта',
    'Если разбор не удался, интервал повторных попыток растёт: 10 → 20 → 40 → 60 минут (раньше вкладки могли открываться каждые 10 минут бесконечно); успешный разбор сбрасывает счётчик'
  ] },
  { v: '2.28.1', date: '08.12.2026', items: [
    'Окно ОПМ теперь выглядит один в один как окно «Закрыть по почте»: тёмная тема, такие же поля, строки файлов с размером и крестиком, подсветка зоны перетаскивания (раньше окно было белым — стили не применялись)',
    'Текст письма для комментария стал компактным: убраны пустые и пробельные строки («дыры» между строками из Outlook) и пробелы по краям строк — во всех сценариях: ОПМ, закрытие по почте, регистрация'
  ] },
  { v: '2.28.0', date: '08.12.2026', items: [
    'Регистрация по письму доводится до конца сама: после сохранения контактов из письма расширение гасит колокольчики (уведомления) ДОБАВЛЕННЫХ контактов — делает их перечёркнутыми; узнаёт их по адресам из письма, чужие контакты не трогает. Затем жмёт «СОХРАНИТЬ И ПРОДОЛЖИТЬ» (когда кнопка станет активной) и заполняет регистрацию как почту: куратор, канал E-mail и комментарий из письма',
    'Тумблер «Доводить регистрацию по письму» в ⚙ → «Перетаскивание файлов». Если колокольчик погасить не удалось или кнопка шага не активна — предупреждение, что сделать вручную'
  ] },
  { v: '2.27.0', date: '08.12.2026', items: [
    'Окно ОПМ: бросил письмо (.msg/.eml) на задачу «Ожидание провайдера» — открывается окно «комментарий + письмо», как при закрытии по почте, но задача НЕ закрывается. Текст письма (последний ответ) сам подставляется в комментарий; письмо прикрепится к задаче',
    'Кнопки «Запрос ОПМ» и «Ответ ОПМ» подписывают раздел перед комментарием: пустое поле → заголовок; текст письма → заголовок перед ним; уже подписанный раздел → новый заголовок + строка ------------------------- между разделами. «Отправить» кладёт письмо и комментарий в форму задания — «Добавить» нажимаешь сам',
    'Тумблер «Окно ОПМ для ожидания провайдера» в ⚙ → «Перетаскивание файлов». Форма комментария теперь открывается и через скрепку принятого задания (запасной путь, если в меню нет пункта «Добавить комментарий»)'
  ] },
  { v: '2.26.3', date: '08.12.2026', items: [
    'Письмо к непринятому заданию: если комментарий в форме пустой, расширение вписывает «+» — кнопка «Добавить» перестаёт быть заблокированной, и можно сразу нажать её самому, чтобы письмо прикрепилось. Написанный тобой комментарий не трогается; «Добавить» расширение по-прежнему НЕ нажимает'
  ] },
  { v: '2.26.2', date: '08.12.2026', items: [
    'Исправлено «письмо в непринятую задачу только со второго раза»: после прошлого рефакторинга проверка имени файла ссылалась на удалённую функцию и падала с ошибкой сразу отправки — сценарий обрывался молча. Теперь проверка работает, а если Angular не успел привязать обработчик к только что созданному полю (первое открытие формы), файл отправляется в поле повторно до 3 раз',
    'Ожидание формы комментария увеличено до 15 с (при первом открытии ТТМ догружает модуль), любая неожиданная ошибка прикрепления показывает уведомление с причиной, а не обрывает сценарий молча'
  ] },
  { v: '2.26.1', date: '08.12.2026', items: [
    '«Заполнить почта»: шаблон панели в комментарий больше НЕ вставляется — это почта. Вставляется только текст брошенного письма (последний ответ); письма не было — комментарий остаётся пустым/как есть'
  ] },
  { v: '2.26.0', date: '08.12.2026', items: [
    '«Заполнить почта» теперь вставляет комментарий, как «Заполнить Звонок»: если на регистрацию бросали письмо — вставляется его последний ответ (без форматирования), иначе шаблон панели. Текст письма сохраняется при броске, даже если поля комментария тогда ещё не было — вставится при «Заполнить почта». Уже вставленное не дублируется, правки оператора не перетираются',
    'После автоотметки контактов из письма расширение само нажимает «Сохранить» в «Создании контакта» (по твоему разрешению) — тост «💾 Контакты из письма сохранены». Тумблер «Сохранять контакты после галочек» в ⚙ → «Перетаскивание файлов». Остальные подтверждающие кнопки по-прежнему не нажимаются',
    'Бросок письма на регистрацию распознаётся и когда форма регистрации внутри iframe (по полю комментария, а не только по адресу страницы)'
  ] },
  { v: '2.25.1', date: '08.12.2026', items: [
    'Галочки контактов из письма теперь работают и на РЕГИСТРАЦИИ («Создание ТТ»): поиск таблицы контактов был привязан к атрибутам карточки тикета (префикс ttm-ticket-), а на регистрации они другие — таблица не находилась и галочки молча не ставились. Теперь поиск идёт по общей части атрибута на любой странице, а модалка «Создание контакта» узнаётся ещё и по заголовку'
  ] },
  { v: '2.25.0', date: '08.12.2026', items: [
    'Текст письма сам вставляется в комментарий при закрытии по почте: добавил .msg/.eml в окне «Закрыть по почте» — последний ответ письма (без цитированной переписки и без форматирования) в поле комментария. Комментарий сверяешь и подтверждаешь сам — авто-«ВЫПОЛНИТЬ» для письма из файла выключается',
    'Регистрация по почте: бросил письмо на страницу «Создание ТТ» — последний ответ без форматирования вставляется в комментарий регистрации (то же поле, куда «Заполнить Звонок» вставляет текст звонка). Написанное тобой не стирается — текст дописывается в конец; сам файл при этом принимает ТТМ для контактов из письма',
    'Парсер .msg (Outlook) и .eml: берётся только конечный текст — всё ниже «От:/From:/-----Original Message-----/… писал(а):» и разделителей Outlook отрезается; системная плашка «Письмо отправлено внешним отправителем» убирается. Тумблер «Текст письма в комментарий» в ⚙ → «Перетаскивание файлов»'
  ] },
  { v: '2.24.3', date: '08.12.2026', items: [
    'Исправлено: письмо к НЕпринятому заданию прикреплялось только со второго броска. Причина — гонка: диалог «Добавить комментарий» создаётся синхронно внутри клика по пункту меню, а снимок «какие поля файла уже есть» делался после клика и уже включал новый диалог — поиск нового поля ничего не находил. Теперь снимок делается до клика, а форма дополнительно ищется по заголовку диалога (работает и при повторном броске с уже открытой формой)',
    'Сразу после броска на непринятое задание появляется уведомление «📎 Открываю Добавить комментарий и кладу файл…» — видно, что расширение работает, а не висит'
  ] },
  { v: '2.24.2', date: '07.12.2026', items: [
    'Галочки контактов из письма: главный сценарий — «Создание контакта» → «Выбрать из письма». Бросил письмо в зону «Добавьте либо перенесите файлы сюда» — расширение ждёт таблицу контактов (до 20 секунд, ТТМ разбирает письмо не сразу) и отмечает все адреса, кроме rt.ru. Раньше автоотметка была подключена только к прикреплению файла к заданию, а в создании контакта молчала',
    'Автоотметка больше не молчит при неудаче: если таблица контактов не появилась или галочки в ней не нашлись — будет предупреждение с причиной; если всё уже отмечено — «галочки уже стоят». Подробности каждого решения — в консоли (F12), строки «📎 контакт из письма»'
  ] },
  { v: '2.24.1', date: '07.12.2026', items: [
    'Галочки контактов из письма теперь проставляются и когда письмо прикреплено ВРУЧНУЮ (скрепкой, через выбор файла или вставку) — не только когда файл бросили на задание. Расширение следит за появлением таблицы «Выбрать из письма» и отмечает контакты, кроме rt.ru, как только таблица появилась; ручную правку галочек по-прежнему не перетирает'
  ] },
  { v: '2.24.0', date: '07.12.2026', items: [
    'После прикрепления письма расширение само проставляет галочки в таблице контактов «Выбрать из письма» — КРОМЕ адресов на rt.ru: внутренние адреса Ростелекома в контакты не берём (если такой адрес оказался отмечен — галочка снимается). Работает во всех сценариях прикрепления: скрепка принятого задания, ⋮ → «Добавить комментарий» непринятого и «Закрыть по почте». Строки появляются по мере разбора письма — расширение подхватывает их несколько секунд; каждую строку трогает один раз, ручную правку не перетирает. Тумблер «Галочки контактов из письма» в ⚙ → «Перетаскивание файлов»',
    'Тестовый стенд: в форме комментария появилась таблица «Выбрать из письма» с тремя контактами (два @x5.ru и один @rt.ru) — после прикрепления файла видно, какие галочки расширение проставило'
  ] },
  { v: '2.23.1', date: '07.12.2026', items: [
    'Исправлено прикрепление письма к НЕпринятому заданию: форма «Добавить комментарий» (⋮) открывалась, но файл не кладался — поиск поля файла шёл только внутри карточки. Теперь форма ищется и в карточке, и в диалоге/оверлее; если поле файла не отреагировало, расширение открывает скрепку внутри формы и кладёт файл туда (запасной путь — имитация перетаскивания на зону загрузки). «ПРИНЯТЬ В РАБОТУ», «Прикрепить»/«Загрузить», «Добавить» и «ВЫПОЛНИТЬ» по-прежнему НЕ нажимаются — комментарий пишешь и подтверждаешь сам. Кнопка «ПРИНЯТЬ В РАБОТУ» дополнительно защищена явной блокировкой: любой клик сценария по ней отклоняется',
    'Тестовый стенд: переключатель «форма комментария в диалоге» — сценарий непринятого задания проверяется в обоих вариантах открытия формы'
  ] },
  { v: '2.23.0', date: '07.12.2026', items: [
    'MRTG-хелпер в карточке ТТ вместо чипа «🔚 BPE · порт»: зелёные блоки — интерфейс услуги из «Сервисов» (первое слово, второе слово и остаток описания копируются по клику отдельно, с подтверждением ✓). Если описание не видно на странице, расширение само открывает «Сервисы» в скрытой копии карточки и берёт его оттуда',
    'Синие блоки — все роутеры и порты из выдачи MRTG (не только BPE): имя роутера и порт копируются по клику отдельно, в подсказке — полное имя роутера и описание (RD). Много строк — блоки переносятся, а не ломают тулбар',
    'Надёжность прежняя: фоновый запрос MRTG с cookies; при стене авторизации — НЕактивные вкладки MRTG/Grafana в твоей сессии, блоки обновляются сами; данные из вкладок хранятся 6 часов. Тумблер «Кнопки в тулбаре ТТМ» выключает и блоки хелпера'
  ] },
  { v: '2.22.0', date: '05.12.2026', items: [
    'Оптимизатор браузера (Chrome / Edge): в настройках попапа — тумблер «Выгружать неактивные вкладки из памяти». Вкладка без доступа дольше порога (15 мин — 2 часа) выгружается из RAM, клик по ней перезагружает её. ТТМ, MRTG, Grafana, Dataport и рабочие домены защищены всегда; закреплённые, звучащие и активные вкладки не трогаются. Можно добавить свои сайты в список исключений',
    'Поиск дублей вкладок: кнопка «Найти дубли вкладок» показывает одинаковые страницы и предлагает закрыть лишние — остаётся активная или последняя использованная',
    'Оптимизатор выключен по умолчанию и запрашивает разрешение «tabs» только при включении — на обновление расширения это не влияет'
  ] },
  { v: '2.21.1', date: '05.12.2026', items: [
    'Исправлен рост потребления памяти в долго открытой вкладке ТТМ: звук уведомлений теперь играет через один общий аудиоконтекст, а не создаёт новый на каждый сигнал — старые контексты не освобождались и копились в памяти',
    'Кэш состояний задач чистится и при сканировании страницы: записи, которых не было 30 дней, удаляются (раньше это делал только фоновый API-опрос)',
    'История звонков ограничена 2000 записей: самые старые вытесняются новыми, журнал больше не растёт бесконечно'
  ] },
  { v: '2.21.0', date: '01.12.2026', items: [
    'Терминация грузится в фоне по-настоящему: если прямой запрос MRTG упирается в авторизацию, фон открывает НЕактивные вкладки MRTG и Grafana (твоя сессия), term.js разбирает там BPE и порт и закрывает вкладки сам; чип пишет «загружаю…» и обновляется автоматически. Используются оба источника, MRTG в приоритете (у него есть RD)',
    'Фоновый запрос MRTG повторяется с cookies через chrome.cookies (SameSite иногда не пускает их из фона); осиротевшие фоновые вкладки подметаются автоматически'
  ] },
  { v: '2.20.1', date: '01.12.2026', items: [
    'Чип терминации: BPE и порт копируются отдельно — клик по имени BPE (m7-bpe6) копирует BPE, клик по порту (ae6.6947) копирует порт, с подтверждением ✓. Клик по 🔚 открывает MRTG, «+N» листает терминации: копируется та, что показана сейчас'
  ] },
  { v: '2.20.0', date: '01.12.2026', items: [
    'Кнопка Grafana убрана: BPE и порт выводятся в чипе терминации из любой открытой вкладки MRTG или Grafana — страница сама разбирает свою выдачу / шапку дашборда в твоей сессии и передаёт чипу, без фоновых запросов и проблем с авторизацией. Кликнул по чипу (открылся MRTG) — BPE и порт сразу появились в чипе',
    'Чип терминации обновляется сам: как только вкладка MRTG/Grafana разобрала терминацию, чип на ТТМ меняется без перезагрузки; данные из вкладок хранятся 6 часов'
  ] },
  { v: '2.19.1', date: '01.12.2026', items: [
    'Исправлено «BPE не найден»: теперь чип различает причины — «войди в MRTG» (редирект на авторизацию), «нет связи» (ошибка запроса) и собственно «BPE не найден» (MRTG ответил таблицей без BPE); причина и число строк — в подсказке. Пустой ответ больше не кэшируется на 10 минут, парсер терпимее к отличиям живой разметки MRTG'
  ] },
  { v: '2.19.0', date: '01.12.2026', items: [
    'Рядом с чипом терминации появился чип «📈 Grafana»: открывает мониторинг заказа из ссылки «Мониторинг Grafana» (она стоит рядом с MRTG в «Внешних системах»). В шапке дашборда Grafana пишутся те же BPE и порт, что в MRTG — удобно сверить терминацию и посмотреть трафик одним кликом'
  ] },
  { v: '2.18.0', date: '01.12.2026', items: [
    'Перетаскивание файла на непринятое задание (висит «ПРИНЯТЬ В РАБОТУ», скрепки нет): блок подсвечивается янтарной рамкой с другой подсказкой, контактное «Добавить» не нажимается. После отпускания расширение открывает ⋮ → «Добавить комментарий» и кладёт файл в открывшуюся форму — не нажимая «ПРИНЯТЬ В РАБОТУ», «Добавить», «Загрузить» и «ВЫПОЛНИТЬ»: комментарий пишешь и подтверждаешь сам',
    'Тестовый стенд: мок непринятого задания с меню ⋮ и формой комментария — новый сценарий прикрепления можно проверить локально'
  ] },
  { v: '2.17.1', date: '01.12.2026', items: [
    'Макрос «📵 Клиент не отвечает (ожидание 1 час)»: перед вставкой маленький запрос «сколько раз не ответил?» — 1 / 2 / 3 (цифра или клик, Esc — отмена). Счётчик добавляется в комментарий: «номер - имя Н/О 2», сразу видно, какая по счёту попытка дозвона'
  ] },
  { v: '2.17.0', date: '01.12.2026', items: [
    'Терминация услуги рядом с ⭐ и 🔔 в карточке ТТ: чип «🔚 BPE · порт» (например m7-bpe6 · ae6.6947). Данные берутся из MRTG-ссылки панели «Внешние системы» — строки выдачи с BPE-роутерами; если терминаций несколько, чип показывает «+N», а подсказка при наведении — все точки с RD. Клик по чипу открывает MRTG. Ответ кэшируется на 10 минут',
    'Тестовый стенд: в карточке ТТ появился блок «Внешние системы» с MRTG-ссылкой и локальная копия выдачи MRTG (mrtg-test.html) — терминацию можно проверить без доступа к боевой системе'
  ] },
  { v: '2.16.0', date: '01.12.2026', items: [
    'Несколько адресов: плюсик у «Адреса предоставления услуги» открывает второй и третий адрес (как у контактов). В комментарии они перечисляются через «; », в выгрузке Excel — в одной ячейке. Черновик и история хранят все адреса',
    'L2 VPN — две точки подключения: поля называются «Точка А (первая точка)» и «Точка Б (вторая точка)», вторая видна всегда. В комментарии: «Точка А: …; Точка Б: …» — сразу видно, между чем организована связь',
    'Добавленные контакты 2 и 3 больше не ломают строку в компактном виде: номер, имя, добавочный и «→ ТТМ» стоят в одну линию, как у первого контакта',
    'Подписи полей выровнены: «Электропитание», «Принадлежность ВАТС», «Мини АТС: проверка/перезагрузка» (полные названия — в подсказке при наведении), кнопки Да/Нет компактнее; поля ввода в парных строках стоят на одной линии даже при переносе подписи'
  ] },
  { v: '2.15.1', date: '01.12.2026', items: [
    'Текст в панели «Звонки» крупнее и контрастнее: подписи полей, сами поля, чипы категорий, кнопки и предпросмотр комментария — читать легче. Компактный режим в настройках остался прежним',
    '«Проблемный номер» (Телефон / ВАТС) теперь стоит сразу после «Сути проблемы», а не в нижнем блоке телефонии — заполняется по порядку разговора. В мастере — на шаге 2 «Проблема»'
  ] },
  { v: '2.15.0', date: '01.12.2026', items: [
    '«Дописать в комментарий»: под предпросмотром появилось поле для своего текста — он добавляется в конец комментария при копировании, «Заполнить Звонок» и «Запрос клиента». Текст шаблона выше — только чтение, стереть его нельзя. Работает и в панели на странице, и в отдельном окне «Звонки», сохраняется в черновике',
    'Док-режим панели «Звонки»: кнопка 🧲 в шапке прикрепляет панель к правому краю экрана на всю высоту, либо просто перетащи панель к любому краю — она прилипнет сама. Страница ТТМ не сдвигается, панель поверх. Повторный клик по 🧲 или двойной клик по шапке — обратно в плавающий вид; выбор запоминается',
    'Теги идентификаторов: новый тип «IP» — понимает «192.168.1.1» и без подписи. Клик по значению тега (ИНН, ЛС, логин, ПП, договор, IP) копирует его в буфер обмена — удобно вставить в поиск ТТМ'
  ] },
  { v: '2.14.1', date: '30.11.2026', items: [
    'Текстовые макросы работают заметно быстрее: паузы перед «ВЫПОЛНИТЬ» и «ДА» сокращены с 2 секунд до 0.7, окна «тишины» после вставки текста, выбора «Результата» и переключателей — примерно вдвое. Типичный макрос (вставка → результат → выполнение → подтверждение) экономит около 4 секунд',
    'Надёжность прежняя: все проверки значений, повторные попытки и перепроверка кнопки перед нажатием остались — ускорены только паузы, а не контроль'
  ] },
  { v: '2.14.0', date: '30.11.2026', items: [
    'Новая категория «ВАТС» в панели звонков — телефонный шаблон (проблемный номер, мини-АТС, проверка ТА). Автозаполнение «Причины обращения» на регистрации ТТ дополнено: Wi-Fi → ОТТ / Wi-Fi Hotspot, ВАТС → ОТТ / Виртуальная АТС (как в ТТМ). «Тип обращения» для ОТТ-услуг оператор выбирает сам',
    'Как только на форме создания ТТ (Интернет) появляется адрес — блок после адреса заполняется сам, без F2: технология «Оптика», интерфейс «GigabitEthernet», единицы «Кб/с», тип канала «Основной», скорость / CE / PE — прочерк. Не перебивает ввод: ждёт паузу и ухода курсора из адреса. Отключается в настройках («Автозаполнение после адреса»)'
  ] },
  { v: '2.13.0', date: '30.11.2026', items: [
    'Панель «Звонки» выглядит просторнее: шире (470 px), крупнее поля и кнопки, текст больше не обрезается — длинные названия проблем переносятся на вторую строку. Заполненность — цветная шкала с чипами недостающих полей, шаги мастера — отдельные блоки-кнопки',
    'Умная вставка в «Звонках»: кнопка 📋 у номера ТТ разбирает строку «Иванов Иван +7… доб. 123, ООО «Ромашка», г. Екатеринбург…» по пустым полям — имя, номер, добавочный, организация и адрес. Уже введённое руками не перетирается',
    'Маска номера: +7 (XXX) XXX-XX-XX прямо при вводе, зелёная рамка и ✓ когда все 11 цифр на месте — в «Номере обратившегося» и контактах 1–3',
    'Подсказка категории по «Сути проблемы»: подходящая категория подсвечивается оранжевым, рядом — «Тип обращения» как в ТТМ («нет линка» → Недоступность услуги, «кабель перебит» → Физическое повреждение линии). Клик по подсказке применяет категорию',
    'VIP-бейдж в шапке «Звонков»: если введённый ТТ помечен VIP в журнале мониторинга — сразу видно, что клиент особенный',
    'Ctrl+Enter в виде «Форма»: сразу «Заполнить Звонок» — куратор и комментарий на странице ТТМ, без мыши',
    'Проверка шагов в мастере: шаг 1 не пустит дальше без категории и номера обратившегося (минимум 10 цифр), шаг 2 — без «Сути проблемы». Ошибка трясёт нужное поле и ставит в него курсор',
    'Сводка в шагах — кликабельные чипы (👤 имя·номер / 🌐 категория·суть / 📱 контакт·график): назад — свободно, вперёд — только через проверку. Прыжок по кнопкам шагов тоже проверяет заполнение',
    'Новые тумблеры в ⚙ → «Функции и автоматизация»: «Умная вставка в звонок», «Маска телефонного номера», «Подсказка категории из сути», «VIP-бейдж в звонках»'
  ] },
  { v: '2.12.0', date: '27.11.2026', items: [
    '«Причина обращения» на регистрации ТТ заполняется сама из панели «Звонки»: Интернет → «Интернет» / «Выделенный доступ в интернет (корпоративные клиенты)», IP VPN и L2 VPN → «VPN» / нужный вид. «Тип обращения» — по «Сути проблемы»',
    'Трогаются только пустые поля и только один раз: если поменял или очистил сам — расширение не вмешивается. Если в панели звонок по другому ТТ — тоже ничего не делает. Отключается в настройках («Причина обращения из звонка»)',
    'Вместо категории «ВПН» — две: «IP VPN» и «L2 VPN»',
    'Кнопки «Суть проблемы» для Интернета и VPN названы как в ТТМ (Недоступность услуги, Уменьшение скорости, Ухудшение QoS, Периодические прерывания…). Свободный текст тоже понимается: «нет линка» → Недоступность услуги, «скорость упала» → Уменьшение скорости и т.п.'
  ] },
  { v: '2.11.2', date: '27.11.2026', items: [
    'Панель «Звонки» компактнее: уже (430 вместо 510 px), меньше кнопки, поля и отступы — та же форма занимает примерно на четверть меньше по высоте. Кнопка «Вставить в ТТМ» у контакта стала маленькой «→ ТТМ» в той же строке',
    'Крупный вид можно вернуть: настройки → «Компактная панель звонков»'
  ] },
  { v: '2.11.1', date: '27.11.2026', items: [
    'Заполнение стало заметно быстрее: группа → куратор → канал примерно в 2 раза, макрос формы тикета (технология, интерфейс, скорость, CE/PE) — в 2–2,5 раза. Порядок и проверка каждого значения остались',
    'Если нужный пункт уже виден в открывшемся списке, расширение выбирает его сразу, без поиска; не ждёт, пока закроется прошлый список, и не путает «волну» от клика и тикающие таймеры с загрузкой страницы'
  ] },
  { v: '2.11.0', date: '27.11.2026', items: [
    'Форма звонка — два вида на выбор: «Форма» (всё на одном экране) и «Шаги» (1 Кто звонит → 2 Проблема → 3 Контакты). Переключается кнопкой «Шаги / Форма» в шапке панели или в настройках; введённое при переключении не теряется',
    'В шагах: Enter — следующий шаг, сверху строка «Интернет · Имя · Организация» с кнопкой «Изменить». «Вход» по-прежнему заполняется на одном экране',
    '«Номер обратившегося» теперь есть у всех типов и сам переносится в первый контакт. Если номер уже звонил — видно, кто это и по какому ТТ: «Подставить данные» или «Это «Вход» по ТТ …»',
    '«Суть проблемы» — частые причины кнопками (список собирается из твоих же прошлых звонков), «Время возникновения» — «Только что», «Сегодня утром», «Со вчера»',
    'Перезагрузка, ЭП, мини-АТС, проверка ТА, ВАТС — кнопки Да / Нет / ? рядом с полем (текст можно по-прежнему вписать руками)',
    'Перед кнопками видно, сколько заполнено и чего не хватает — клик по названию ставит курсор в это поле. В шапке — таймер звонка'
  ] },
  { v: '2.10.2', date: '27.11.2026', items: [
    'Макрос «🌐 Форма тикета: технология, интерфейс, скорость, CE/PE» заполняет поля строго по порядку: ждёт, пока форма пересчитает зависимые поля, проверяет каждое значение и в конце перепроверяет всё ещё раз — сброшенное при пересчёте заполняет заново',
    'Прочерк в «Скорость», CE и PE вписывается как при ручном вводе (фокус → ввод → уход из поля), повторный запуск поверх идущего игнорируется'
  ] },
  { v: '2.10.1', date: '27.11.2026', items: [
    'Исправлено: «Вход» → «Запрос клиента» создавал задание, но не вписывал текст. Теперь расширение ждёт карточку до 15 с (раньше 5), находит её по самой карточке «Запрос клиента», а не по «новому полю» (его сбивали поля панели «Звонки»)',
    'Если ТТМ перерисовал карточку и стёр вписанный текст — расширение замечает это и вписывает заново. То же для макроса «Обращение клиента» в меню F2'
  ] },
  { v: '2.10.0', date: '26.11.2026', items: [
    'Файл можно бросить на любое место блока задания, а не только на скрепку: блок подсвечивается, файл прикрепляется сам, вместе с нажатием «Загрузить»',
    'После обновления показывается, что поменялось: уведомление Chrome и это окно на странице ТТМ. Полный список — в меню расширения → «Что нового»'
  ] },
  { v: '2.9.2', date: '26.11.2026', items: [
    'Исправлена ложная ошибка «выбрал «call_made…», но значение не встало» при закрытии: значки в списках ТТМ больше не мешают сравнению',
    'Проверка, что значение встало в поле, стала гибче и ждёт дольше — на случай, если ТТМ подлагивает'
  ] },
  { v: '2.9.1', date: '26.11.2026', items: [
    'При вставке номера CMS (12-345678) в поиск Alt+Q дефис больше не стирается'
  ] },
  { v: '2.9.0', date: '26.11.2026', items: [
    'ИНН / ЛС / Логин / ПП / Договор — тегами: тип определяется сам или словом («лс 5100…»), клик по типу меняет его',
    'Поиск организации перебирает все ИНН, потом все ЛС, пока Dataport не найдёт'
  ] },
  { v: '2.8.0', date: '26.11.2026', items: [
    'Поиск по CMS (xx-xxxxxx): открывает «Создание ТТ», вписывает номер заказа и жмёт «Найти»'
  ] },
  { v: '2.7.0', date: '26.11.2026', items: [
    'Поиск Alt+Q открывается поверх любого сайта, не только ТТМ',
    'Звонок по номеру ТТ из поиска сразу открывается как «Вход» с именем и номером из прошлого звонка'
  ] },
  { v: '2.6.2', date: '26.11.2026', items: [
    '«📵 Клиент не отвечает»: сначала результат «Клиент не отвечает на звонки/электронные письма», потом приостановка 1 час'
  ] },
  { v: '2.6.1', date: '26.11.2026', items: [
    '«ВЫПОЛНИТЬ» и «ДА» нажимаются без спешки: расширение ждёт, пока ТТМ дорисует форму, и проверяет, что действие принято'
  ] },
  { v: '2.6.0', date: '26.11.2026', items: [
    'Группа → куратор → канал → комментарий заполняются строго по порядку с проверкой; если куратора нет в группе — предупреждение'
  ] },
  { v: '2.5.0', date: '26.11.2026', items: [
    '«Вход» записывается в «Запрос клиента»: «ВХ имя номер - комментарий»'
  ] },
  { v: '2.4.0', date: '26.11.2026', items: [
    'Название организации по ИНН или ЛС из Dataport'
  ] },
  { v: '2.3.1', date: '26.11.2026', items: [
    'Закрытие по почте: после вставки письма сам нажимает «Загрузить»',
    'Поиск ТТ открывается панелью прямо на странице'
  ] },
  { v: '2.2.1', date: '26.11.2026', items: [
    'Горячие клавиши переназначаются в настройках; быстрый поиск — Alt+Q',
    '«Организация» вернулась во все категории, у «Входа» вместо неё — номер'
  ] },
  { v: '2.1.0', date: '26.11.2026', items: [
    'Быстрый поиск ТТ и входящий звонок, закрытие по почте с файлом, спокойная тема',
    'Исправлена фоновая проверка после «сна» расширения и потеря событий при одновременной записи'
  ] }
];

function ttmVersionCmp(a, b) {
  const pa = String(a || '0').split('.').map(Number), pb = String(b || '0').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

// Изменения после версии from (не включая её) до to включительно
function ttmChangesSince(from, to) {
  return TTM_CHANGELOG.filter(e => (!from || ttmVersionCmp(e.v, from) > 0) && (!to || ttmVersionCmp(e.v, to) <= 0));
}

function ttmChangelogHtml(entries) {
  return entries.map(e => `
    <div class="ttm-wn-ver"><b>v${ttmEsc(e.v)}</b>${e.date ? ` <span>${ttmEsc(e.date)}</span>` : ''}</div>
    <ul class="ttm-wn-list">${e.items.map(i => `<li>${ttmEsc(i)}</li>`).join('')}</ul>`).join('');
}

const TTM_WN_CSS = `
  .ttm-wn-ver{margin:12px 0 4px;font-size:13px;color:#e6e8eb}
  .ttm-wn-ver span{color:#98a1ac;font-size:11.5px;margin-left:6px}
  .ttm-wn-list{margin:0;padding-left:18px;color:#c9cfd6;font-size:12.5px;line-height:1.5}
  .ttm-wn-list li{margin:3px 0}
`;
