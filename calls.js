// calls.js — форма регистрации звонка/заявки, аналог формы из Звонки.xlsm,
// но с хранением в chrome.storage.local вместо Excel-листа

const FIELD_IDS = [
  'ticket', 'name', 'org', 'callerphone', 'info', 'issue', 'phoneproblem', 'address',
  'address2', 'address3',
  'identifier', 'issuetime', 'schedule', 'pbxcheck',
  'tacheck', 'vats', 'reboot', 'power', 'entry-comment',
  'phone1', 'name1', 'ext1', 'phone2', 'name2', 'ext2', 'phone3', 'name3', 'ext3',
  'append'
];

function getFormValues() {
  const values = {};
  FIELD_IDS.forEach(id => {
    values[id] = (document.getElementById('f-' + id).value || '').trim();
  });
  return values;
}

function setFormValues(values) {
  FIELD_IDS.forEach(id => {
    const el = document.getElementById('f-' + id);
    if (!el) return;
    const val = values[id] || '';
    if (id === 'info' && val && !Array.from(el.options).some(o => o.value === val)) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = val;
      el.appendChild(opt);
    }
    el.value = val;
  });
  ttmSyncIdTags(document.getElementById('f-identifier'));
  ttmSyncIdTags(document.getElementById('f-phoneproblem'));
  // Раскрываем дополнительные адреса, если в загруженной записи они есть
  if (values.address2) document.getElementById('f-address-2').style.display = 'flex';
  if (values.address3) document.getElementById('f-address-3').style.display = 'flex';
  applyFieldVisibility(); // category могла смениться программно - .value не вызывает событие change сама

  const row2 = document.getElementById('f-contact-2');
  const row3 = document.getElementById('f-contact-3');
  const addBtn = document.getElementById('f-add-contact');
  row2.style.display = (values.phone2 || values.name2) ? 'flex' : 'none';
  row3.style.display = (values.phone3 || values.name3) ? 'flex' : 'none';
  addBtn.style.display = (row2.style.display !== 'none' && row3.style.display !== 'none') ? 'none' : '';
}

let draftSaveTimer = null;

function scheduleDraftSave() {
  clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(saveDraft, 500);
}

function saveDraft() {
  const values = getFormValues();
  const hasAnyValue = Object.values(values).some(v => v);
  if (!hasAnyValue) {
    chrome.storage.local.remove('callDraft');
    return;
  }
  chrome.storage.local.set({ callDraft: values });
}

function clearDraft() {
  clearTimeout(draftSaveTimer);
  chrome.storage.local.remove('callDraft');
}

function clearForm() {
  setFormValues({});
  clearDraft();
  document.getElementById('f-ticket').focus();
  showStatus('', '');
}

function showStatus(text, cls) {
  const el = document.getElementById('status-msg');
  el.textContent = text;
  el.className = 'status-msg' + (cls ? ' ' + cls : '');
}

// ---- Адреса: регион/МРФ и исправление опечаток (общие хелперы — в shared.js) ----
let regionLookupOn = true;
let addrRegionTimer = null;
let addrRegionSeq = 0;
function wireAddressRegion(inputId, hintId) {
  const input = document.getElementById(inputId);
  const hint = document.getElementById(hintId);
  if (!input || !hint) return;
  input.addEventListener('input', () => {
    if (!regionLookupOn) { hint.textContent = ''; clearTimeout(addrRegionTimer); return; }
    hint.textContent = callsRegionToMrf(callsFindRegionByCity(input.value)) || '';
    clearTimeout(addrRegionTimer);
    const query = input.value.trim();
    if (query.length < 5) return;
    addrRegionTimer = setTimeout(() => {
      const seq = ++addrRegionSeq;
      hint.textContent = '🔎 Уточняю регион...';
      chrome.runtime.sendMessage({ action: 'lookupRegion', query }).then(r => {
        if (seq !== addrRegionSeq) return;
        const region = (r && r.region) || callsFindRegionByCity(query);
        const mrf = callsRegionToMrf(region);
        hint.textContent = mrf || (region ? region + ' (МРФ не определён)' : 'Регион не найден');
      }).catch(() => {
        if (seq !== addrRegionSeq) return;
        hint.textContent = callsRegionToMrf(callsFindRegionByCity(query)) || '';
      });
    }, 800);
  });
}

function wireAddressSuggest(inputId, suggestId) {
  const input = document.getElementById(inputId);
  const box = document.getElementById(suggestId);
  if (!input || !box) return;
  let timer = null, seq = 0;
  const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/gi, ' ').trim();
  const hide = () => { box.innerHTML = ''; box.style.display = 'none'; };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 6) { hide(); return; }
    timer = setTimeout(() => {
      const mySeq = ++seq;
      chrome.runtime.sendMessage({ action: 'suggestAddress', query: q }).then(r => {
        if (mySeq !== seq) return;
        // исправления Яндекса — в порядке ввода оператора, а не в порядке сервиса
        const list = ((r && r.suggestions) || []).map(s => callsReorderAddressLike(s, input.value)).filter(s => norm(s) !== norm(q)).slice(0, 3);
        if (!list.length) { hide(); return; }
        box.innerHTML = '';
        box.style.display = 'flex';
        list.forEach(s => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'addr-suggest-item';
          b.textContent = '✏️ ' + s;
          b.title = 'Исправить адрес на этот вариант';
          b.addEventListener('click', () => {
            input.value = s;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            hide();
            input.focus();
          });
          box.appendChild(b);
        });
      }).catch(hide);
    }, 700);
  });
  input.addEventListener('blur', () => setTimeout(hide, 250));
}

// Показываем поля, специфичные для категории: «Телефон» — отдельно как есть (ТА/АТС/ВАТС),
// «Вход» — короткий комментарий, всё остальное (Интернет, Телевизор, ВПН и т.д.) — единый шаблон «Интернет»
function applyFieldVisibility() {
  const category = document.getElementById('f-info').value;
  const isPhone = category === 'Телефон' || category === 'ВАТС';
  const isEntry = category === 'Вход';
  const isInternetTemplate = !isPhone && !isEntry;

  document.querySelectorAll('.cat-phone').forEach(el => {
    el.style.display = isPhone ? '' : 'none';
  });
  document.querySelectorAll('.cat-internet').forEach(el => {
    el.style.display = isInternetTemplate ? '' : 'none';
  });

  // "Вход" - короткий сценарий (например, уточнили статус заявки), не полноценная регистрация:
  // показываем только поле комментария, обычные поля прячем
  document.querySelectorAll('.cat-entry').forEach(el => {
    el.style.display = isEntry ? '' : 'none';
  });
  document.querySelectorAll('.hide-entry').forEach(el => {
    el.style.display = isEntry ? 'none' : '';
  });

  document.body.setAttribute('data-template', isPhone ? 'phone' : (isEntry ? 'entry' : 'internet'));
  document.querySelectorAll('.cat-chip').forEach(chip => {
    chip.classList.toggle('active', chip.getAttribute('data-cat') === category);
  });
  const tplPill = document.getElementById('tpl-pill');
  if (tplPill) {
    if (isPhone) tplPill.textContent = '☎️ Шаблон: Телефон';
    else if (isEntry) tplPill.textContent = '📥 Режим: Вход';
    else tplPill.textContent = category && category !== 'Интернет'
      ? `🌐 Интернет · ${category}`
      : '🌐 Шаблон: Интернет';
  }

  if (isEntry) {
    const entryField = document.getElementById('f-entry-comment');
    if (entryField && !entryField.value.trim()) {
      entryField.value = 'Уточнил статус заявки';
    }
  }

  // Адреса: у L2 VPN всегда две точки (А и Б, между которыми связь), у остальных категорий
  // второй/третий адрес добавляется плюсиком и держится, пока в нём есть текст
  const isL2 = category === 'L2 VPN';
  const addrLabel = document.getElementById('f-address-label');
  if (addrLabel) addrLabel.textContent = isL2 ? 'Точка А (первая точка)' : 'Адрес предоставления услуги';
  const addr2Label = document.getElementById('f-address2-label');
  if (addr2Label) addr2Label.textContent = isL2 ? 'Точка Б (вторая точка)' : 'Второй адрес';
  const addrRow2 = document.getElementById('f-address-2');
  const addrRow3 = document.getElementById('f-address-3');
  const addAddrBtn = document.getElementById('f-add-address');
  if (addrRow2 && addrRow3) {
    if (isL2) {
      addrRow2.style.display = 'flex';
      addrRow3.style.display = 'none';
    } else {
      if (!document.getElementById('f-address2').value.trim()) addrRow2.style.display = 'none';
      if (!document.getElementById('f-address3').value.trim()) addrRow3.style.display = 'none';
    }
    if (addAddrBtn) {
      addAddrBtn.style.display = (!isL2 && (addrRow2.style.display === 'none' || addrRow3.style.display === 'none')) ? '' : 'none';
    }
  }

  updatePreview();
}

function updatePreview() {
  const pre = document.getElementById('preview-text');
  if (!pre) return;
  const values = getFormValues();
  const full = ttmBuildCallText(values);
  const extra = (values.append || '').trim();
  // В предпросмотре — только текст шаблона (он неудаляемый), дописка живёт в своём поле ниже
  pre.textContent = extra ? ttmBuildCallText({ ...values, append: '' }) : full;
  const meta = document.getElementById('preview-meta');
  if (meta) {
    const lines = full ? full.split('\n').length : 0;
    meta.textContent = `${lines} стр. · ${full.length} симв.${extra ? ' · + дописка' : ''}`;
  }
}

function buildTicketUrl(ticketId) {
  const origin = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? window.location.origin
    : 'https://www.ttm.rt.ru';
  return `${origin}/#/tickets/editticket;id=${ticketId};type=1`;
}

function openTicketTab(url) {
  chrome.runtime.sendMessage({ action: 'openTicketTab', url }).catch(() => {
    window.open(url, '_blank');
  });
}

// ---------- Сохранение (upsert по номеру ТТ — если уже есть запись с таким тикетом, обновляем её) ----------

function saveCall() {
  const values = getFormValues();

  if (!values.ticket || !/^\d{8}$/.test(values.ticket)) {
    showStatus('⚠️ Укажите номер ТТ — ровно 8 цифр', 'err');
    document.getElementById('f-ticket').focus();
    return;
  }
  if (!values.name) {
    showStatus('⚠️ Укажите имя обратившегося', 'err');
    document.getElementById('f-name').focus();
    return;
  }

  chrome.storage.local.get({ callLog: [] }, (data) => {
    const log = data.callLog || [];
    const now = new Date();
    const idx = log.findIndex(r => r.ticket === values.ticket);

    const record = {
      ...values,
      date: idx > -1 ? log[idx].date : now.toLocaleDateString('ru-RU'),
      time: idx > -1 ? log[idx].time : now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
      updatedAt: now.getTime()
    };

    if (idx > -1) {
      log[idx] = record;
    } else {
      log.unshift(record); // новые — сверху
    }
    if (log.length > 2000) log.length = 2000; // история не растёт бесконечно: старые записи вытесняются

    chrome.storage.local.set({ callLog: log }, () => {
      showStatus(idx > -1 ? '✅ Запись обновлена' : '✅ Сохранено', 'ok');
      renderHistory(log);
      renderAutocomplete(log);
      clearDraft();

      // Очищаем форму под следующий звонок - статус "Сохранено" не трогаем
      setFormValues({});
      document.getElementById('f-ticket').focus();
    });
  });
}

// ---------- Поиск по номеру ТТ — подставляет данные из истории в форму ----------

function findByTicket() {
  const ticket = document.getElementById('f-ticket').value.trim();
  if (!ticket) {
    showStatus('⚠️ Сначала введите номер ТТ для поиска', 'err');
    return;
  }

  chrome.storage.local.get({ callLog: [] }, (data) => {
    const found = (data.callLog || []).find(r => r.ticket === ticket);
    if (found) {
      setFormValues(found);
      showStatus('✅ Найдено, данные подставлены', 'ok');
    } else {
      showStatus('Такого номера в истории нет — можно заполнить как новую запись', '');
    }
  });
}

function openCurrentTicket() {
  const ticket = document.getElementById('f-ticket').value.trim();
  if (!ticket) {
    showStatus('⚠️ Сначала укажите номер ТТ', 'err');
    return;
  }
  openTicketTab(buildTicketUrl(ticket));
}

// ---------- Копирование в формате нумерованного сценария (как в чек-листе оператора) ----------

function formatContacts(v) {
  return ttmFormatCallContacts(v);
}

function buildCopyText() {
  return ttmBuildCallText(getFormValues());
}

function copyToClipboard() {
  const text = buildCopyText();
  navigator.clipboard.writeText(text).then(() => {
    showStatus('✅ Скопировано в буфер обмена', 'ok');
  }).catch(() => {
    showStatus('⚠️ Не удалось скопировать — скопируйте вручную', 'err');
  });
}

// «📞 Заполнить Звонок» / «📧 Заполнить почта» из отдельного окна: окно не видит страницу
// ТТМ, поэтому шлёт готовый текст комментария и канал в фон → фон пересылает в вкладку ТТМ
function fillFromWindow(channel) {
  if (callsWizardOn() && wzStep < 4) { showStatus('⚠️ Заполнение заявки — на шаге 4 «Подтверждение». Дойди до конца мастера', 'err'); return; }
  const commentText = buildCopyText();
  const ticket = (document.getElementById('f-ticket').value || '').trim();
  if (!ticket) { showStatus('⚠️ Укажи номер ТТ — на какой странице заполнять', 'err'); return; }
  showStatus('🔄 Заполняю заявку на странице ТТМ…', '');
  chrome.runtime.sendMessage({ action: 'fillCallFromWindow', channel, commentText, ticket }).then(r => {
    if (r && r.ok) showStatus('✅ Группа, куратор, канал и комментарий заполнены на странице ТТМ', 'ok');
    else showStatus('⚠️ ' + ((r && r.problems) || ['нет ответа от вкладки ТТМ']).join(' · '), 'err');
  }).catch(() => showStatus('⚠️ Не удалось связаться с вкладкой ТТМ', 'err'));
}

// ---- Мастер на 4 шага (как в панели): заполнение заявки только на шаге 4 ----
const WZ_FIELD_STEP = {
  'f-name': 1, 'f-org': 1, 'f-callerphone': 1, 'f-entry-comment': 1,
  'f-identifier': 2, 'f-address': 2, 'f-issue': 2, 'f-phoneproblem': 2, 'f-issuetime': 2,
  'f-schedule': 3, 'f-power': 3
};
let wzStep = 1;
function callsWizardOn() { return document.body.dataset.layout === 'wizard'; }
function wzTag() {
  Object.entries(WZ_FIELD_STEP).forEach(([id, n]) => {
    const el = document.getElementById(id);
    const f = el && el.closest('.field');
    if (f) f.dataset.wz = n;
  });
  const c1 = document.getElementById('f-contact-1');
  const cf = c1 && c1.closest('.field');
  if (cf) cf.dataset.wz = 3;
  document.querySelectorAll('.tpl-card').forEach(el => el.dataset.wz = 2);
  const tr = document.querySelector('.ticket-row'); if (tr) tr.dataset.wz = 1;
  const cb = document.querySelector('.cat-box'); if (cb) cb.dataset.wz = 1;
  const pv = document.getElementById('preview-card'); if (pv) pv.dataset.wz = 4;
  ['btn-fill-call', 'btn-fill-email'].forEach(id => { const b = document.getElementById(id); if (b) b.dataset.wz = 4; });
}
function wzRender() {
  const on = callsWizardOn();
  document.querySelectorAll('[data-wz]').forEach(el => {
    el.classList.toggle('wz-hide', on && Number(el.dataset.wz) !== wzStep);
  });
  document.querySelectorAll('.wz-stepbtn').forEach(b => {
    const n = Number(b.dataset.go);
    b.classList.toggle('cur', on && n === wzStep);
    b.classList.toggle('done', on && n < wzStep);
  });
  const back = document.getElementById('wz-back'); if (back) back.style.visibility = wzStep === 1 ? 'hidden' : 'visible';
  const next = document.getElementById('wz-next'); if (next) next.style.display = wzStep === 4 ? 'none' : '';
  const hint = document.getElementById('wz-hint'); if (hint) hint.style.visibility = wzStep === 4 ? 'hidden' : 'visible';
}
function wzGo(n) { wzStep = Math.max(1, Math.min(4, Number(n) || 1)); wzRender(); }
function wzNext() {
  if (wzStep === 1 && !document.getElementById('f-info').value) { showStatus('⚠️ Выбери тип обращения', 'err'); return; }
  if (wzStep === 2 && document.body.dataset.template !== 'entry') {
    const issue = document.getElementById('f-issue');
    if (issue && !issue.value.trim()) { showStatus('⚠️ Опиши суть проблемы', 'err'); return; }
  }
  showStatus('', '');
  wzGo(wzStep + 1);
}
function wzInit() {
  wzTag();
  chrome.storage.local.get({ featureFlags: {} }, (d) => {
    const on = !!(d.featureFlags && d.featureFlags.callsWizard);
    document.body.dataset.layout = on ? 'wizard' : 'form';
    const t = document.getElementById('wz-toggle'); if (t) t.textContent = on ? 'Форма' : 'Шаги';
    wzRender();
  });
  const t = document.getElementById('wz-toggle');
  if (t) t.addEventListener('click', () => {
    const on = !callsWizardOn();
    document.body.dataset.layout = on ? 'wizard' : 'form';
    t.textContent = on ? 'Форма' : 'Шаги';
    chrome.storage.local.get({ featureFlags: {} }, (d) => {
      const ff = d.featureFlags || {}; ff.callsWizard = on;
      chrome.storage.local.set({ featureFlags: ff });
    });
    wzRender();
  });
  document.querySelectorAll('.wz-stepbtn').forEach(b => b.addEventListener('click', () => {
    const n = Number(b.dataset.go);
    if (n > wzStep) wzNext(); else wzGo(n);
  }));
  const back = document.getElementById('wz-back'); if (back) back.addEventListener('click', () => wzGo(wzStep - 1));
  const next = document.getElementById('wz-next'); if (next) next.addEventListener('click', wzNext);
}

// ---------- История звонков ----------

// Сколько разных тикетов закрыто: переходы статуса в «закрывающие» типы из журнала изменений
// + закрытия, которые отметил сам макрос «Подтвердил закрытие» (closedLog). Один тикет - один раз

function renderStats() {
  const container = document.getElementById('stats-content');
  if (!container) return;

  const todayStr = new Date().toLocaleDateString('ru-RU');
  const todayMidnight = new Date();
  todayMidnight.setHours(0, 0, 0, 0);
  const todayMidnightMs = todayMidnight.getTime();

  chrome.storage.local.get({
    callLog: [], changeLog: [], closedLog: [], favoriteTickets: [],
    autoUnfavoriteTypes: ['ожидание оценки lp', 'закрыт']
  }, (data) => {
    const log = data.callLog || [];
    const callsToday = log.filter(r => r.date === todayStr).length;
    const callsTotal = log.length;

    const byCategory = {};
    log.forEach(r => {
      const cat = r.info || 'Не указано';
      byCategory[cat] = (byCategory[cat] || 0) + 1;
    });
    const categoryRows = Object.entries(byCategory)
      .sort((a, b) => b[1] - a[1])
      .map(([cat, count]) => `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #333;"><span style="color:#ccc;">${ttmEsc(cat)}</span><span style="color:#eee;font-weight:600;">${count}</span></div>`)
      .join('');

    const closeTypes = (data.autoUnfavoriteTypes || []).map(t => t.toLowerCase());
    const changeLog = data.changeLog || [];
    const closedToday = countClosedTickets(data, closeTypes, todayMidnightMs);
    const closedTotal = countClosedTickets(data, closeTypes, 0);

    const favoriteCount = (data.favoriteTickets || []).length;

    const todayLogs = log.filter(r => r.date === todayStr);
    const todayCallBtn = todayLogs.filter(r => r.viaChannel === 'Телефон').length;
    const todayEmailBtn = todayLogs.filter(r => r.viaChannel === 'E-mail').length;
    const byCatToday = {};
    todayLogs.forEach(r => {
      const cat = r.info || 'Без категории';
      byCatToday[cat] = (byCatToday[cat] || 0) + 1;
    });
    const catTodayText = Object.entries(byCatToday)
      .sort((a, b) => b[1] - a[1])
      .map(([c, n]) => `${c} — ${n}`)
      .join(', ');

    container.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;">
        <button type="button" id="btn-copy-shift-summary" class="btn-primary">📋 Скопировать итоги смены (${todayStr})</button>
        <span id="shift-copy-status" style="font-size:12px;color:#34d399;font-weight:600;"></span>
      </div>
      <div class="stats-grid">
        <div class="stat-card" style="--stat-c:#10b981;">
          <div class="stat-val">${callsToday}</div>
          <div class="stat-lbl">обращений сегодня</div>
        </div>
        <div class="stat-card" style="--stat-c:#fbbf24;">
          <div class="stat-val">${closedToday}</div>
          <div class="stat-lbl">тикетов закрыто сегодня</div>
        </div>
        <div class="stat-card" style="--stat-c:#e2e8f0;">
          <div class="stat-val">${callsTotal}</div>
          <div class="stat-lbl">обращений всего</div>
        </div>
        <div class="stat-card" style="--stat-c:#38bdf8;">
          <div class="stat-val">${closedTotal}</div>
          <div class="stat-lbl">закрыто всего</div>
        </div>
      </div>
      <div style="margin-bottom:14px;font-size:13px;color:#e2e8f0;">⭐ Сейчас в избранном: <b style="color:#fbbf24;">${favoriteCount}</b></div>
      ${categoryRows ? `<div><div style="font-weight:700;margin-bottom:6px;color:#f8fafc;">Звонки по категориям</div><div style="font-size:13px;color:#cbd5e1;">${categoryRows}</div></div>` : ''}
    `;

    const copyBtn = document.getElementById('btn-copy-shift-summary');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        const lines = [
          `📊 Итоги смены за ${todayStr}`,
          `• Обращений сегодня: ${callsToday}` + (todayCallBtn || todayEmailBtn ? ` (📞 Звонок: ${todayCallBtn} · 📧 Почта: ${todayEmailBtn})` : ''),
          `• Тикетов закрыто сегодня: ${closedToday}`,
          `• Сейчас в избранном: ${favoriteCount}`
        ];
        if (catTodayText) lines.push(`• По категориям за сегодня: ${catTodayText}`);
        navigator.clipboard.writeText(lines.join('\n')).then(() => {
          const st = document.getElementById('shift-copy-status');
          if (st) {
            st.textContent = '✅ Скопировано!';
            setTimeout(() => { if (st) st.textContent = ''; }, 2500);
          }
        });
      });
    }
  });
}

function exportHistoryCsv() {
  chrome.storage.local.get({ callLog: [] }, (data) => {
    const log = data.callLog || [];
    if (!log.length) {
      showStatus('⚠️ История звонков пуста — нечего выгружать', 'err');
      return;
    }

    const headers = ['Номер ТТ', 'Дата', 'Время', 'Кто обратился', 'Категория', 'Организация', 'Номер обратившегося',
      'Адрес', 'Суть проблемы', 'Время возникновения', 'Идентификатор', 'Номер 1', 'Имя 1',
      'Доб. 1', 'Номер 2', 'Имя 2', 'Доб. 2', 'Номер 3', 'Имя 3', 'Доб. 3', 'График работы', 'ЭП'];

    const csvEscape = (v) => `"${String(v || '').replace(/"/g, '""')}"`;

    const rows = log.map(r => [
      r.ticket, r.date, r.time, r.name, r.info, r.org, r.callerphone,
      [r.address, r.address2, r.address3].filter(Boolean).join('; '), r.issue, r.issuetime,
      r.identifier, r.phone1, r.name1, r.ext1, r.phone2, r.name2, r.ext2, r.phone3, r.name3,
      r.ext3, r.schedule, r.power
    ].map(csvEscape).join(';'));

    const csv = '\uFEFF' + headers.map(csvEscape).join(';') + '\n' + rows.join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `звонки-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showStatus(`✅ Выгружено ${log.length} записей`, 'ok');
  });
}

function renderHistory(log) {
  const container = document.getElementById('history-list');
  const query = (document.getElementById('hist-search').value || '').toLowerCase().trim();

  const filtered = query
    ? log.filter(r =>
        (r.ticket || '').includes(query) ||
        (r.name || '').toLowerCase().includes(query) ||
        (r.issue || '').toLowerCase().includes(query)
      )
    : log;

  container.innerHTML = '';

  if (!filtered.length) {
    container.innerHTML = `<div class="empty-hist">${log.length ? 'Ничего не найдено' : '📭 Звонков пока нет'}</div>`;
    return;
  }

  filtered.forEach(record => {
    const item = document.createElement('div');
    item.className = 'history-item';
    item.innerHTML = `
      <span class="history-ticket">${ttmEsc(record.ticket)}</span>
      <span class="history-name">${ttmEsc(record.name)}</span>
      <span class="history-issue">${ttmEsc(record.issue)}</span>
      <span class="history-date">${ttmEsc(record.date)} ${ttmEsc(record.time)}</span>
      <span class="history-open" title="Открыть тикет">↗</span>
      <span class="history-del" title="Удалить запись">🗑</span>
    `;

    item.addEventListener('click', (e) => {
      if (e.target.closest('.history-open, .history-del')) return;
      setFormValues(record);
      showStatus('Запись загружена в форму для редактирования', '');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    item.querySelector('.history-open').addEventListener('click', (e) => {
      e.stopPropagation();
      openTicketTab(buildTicketUrl(record.ticket));
    });

    item.querySelector('.history-del').addEventListener('click', (e) => {
      e.stopPropagation();
      if (!confirm(`Удалить запись по тикету ${record.ticket}?`)) return;
      chrome.storage.local.get({ callLog: [] }, (data) => {
        const updated = (data.callLog || []).filter(r => r.ticket !== record.ticket);
        chrome.storage.local.set({ callLog: updated }, () => {
          renderHistory(updated);
          renderAutocomplete(updated);
        });
      });
    });

    container.appendChild(item);
  });
}

// Подсказки для полей "Категория"/"Тема обращения" — из того, что уже вводили раньше
// (упрощённый аналог динамического листа "Problems" из исходной Excel-книги)
function renderAutocomplete(log) {
  const issueSet = new Set();
  log.forEach(r => {
    if (r.issue) issueSet.add(r.issue);
  });

  const dlIssue = document.getElementById('dl-issue');
  dlIssue.innerHTML = Array.from(issueSet).map(v => `<option value="${ttmEsc(v)}">`).join('');
}

// ---------- Инициализация ----------

document.addEventListener('DOMContentLoaded', () => {
  chrome.storage.local.get({ callLog: [], callDraft: null }, (data) => {
    renderHistory(data.callLog || []);
    renderAutocomplete(data.callLog || []);
    if (data.callDraft) {
      setFormValues(data.callDraft);
      showStatus('Восстановлен несохранённый черновик', '');
    }
  });

  renderStats();
  applyFieldVisibility(); // применяем сразу - при пустой категории оба блока скрыты

  document.getElementById('btn-save').addEventListener('click', saveCall);
  document.getElementById('btn-copy').addEventListener('click', copyToClipboard);
  document.getElementById('btn-fill-call').addEventListener('click', () => fillFromWindow('Телефон'));
  document.getElementById('btn-fill-email').addEventListener('click', () => fillFromWindow('E-mail'));
  document.getElementById('btn-find').addEventListener('click', findByTicket);
  document.getElementById('btn-open-ticket').addEventListener('click', openCurrentTicket);
  document.getElementById('btn-clear').addEventListener('click', clearForm);
  document.getElementById('f-info').addEventListener('change', () => { applyFieldVisibility(); scheduleDraftSave(); });
  document.querySelectorAll('.cat-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const cat = chip.getAttribute('data-cat') || '';
      const sel = document.getElementById('f-info');
      if (sel) {
        sel.value = cat;
        applyFieldVisibility();
        scheduleDraftSave();
      }
    });
  });
  document.getElementById('hist-search').addEventListener('input', () => {
    chrome.storage.local.get({ callLog: [] }, (data) => renderHistory(data.callLog || []));
  });

  document.getElementById('export-csv').addEventListener('click', exportHistoryCsv);

  document.getElementById('f-add-contact').addEventListener('click', () => {
    const row2 = document.getElementById('f-contact-2');
    const row3 = document.getElementById('f-contact-3');
    const addBtn = document.getElementById('f-add-contact');
    if (row2.style.display === 'none') {
      row2.style.display = 'flex';
      if (row3.style.display !== 'none') addBtn.style.display = 'none';
    } else if (row3.style.display === 'none') {
      row3.style.display = 'flex';
      addBtn.style.display = 'none';
    }
  });

  // "+" у адреса — раскрывает второй, потом третий адрес (у L2 VPN вторая точка видна всегда)
  document.getElementById('f-add-address').addEventListener('click', () => {
    const row2 = document.getElementById('f-address-2');
    const row3 = document.getElementById('f-address-3');
    const addBtn = document.getElementById('f-add-address');
    if (row2.style.display === 'none') {
      row2.style.display = 'flex';
      document.getElementById('f-address2').focus();
    } else if (row3.style.display === 'none') {
      row3.style.display = 'flex';
      addBtn.style.display = 'none';
      document.getElementById('f-address3').focus();
    }
  });

  // Автосохранение черновика и обновление предпросмотра при вводе в любое поле формы
  FIELD_IDS.forEach(id => {
    const el = document.getElementById('f-' + id);
    if (el) el.addEventListener('input', () => {
      updatePreview();
      scheduleDraftSave();
    });
  });
  ttmWireCallerMirror('f-', () => { updatePreview(); scheduleDraftSave(); });
  let orgLookupOn = true;
  chrome.storage.local.get({ featureFlags: {} }, (d) => {
    orgLookupOn = !(d.featureFlags && d.featureFlags.orgLookup === false);
    regionLookupOn = !(d.featureFlags && d.featureFlags.regionLookup === false);
  });
  ttmMountIdTags(document.getElementById('f-identifier'));
  // «Проблемный номер» — тегами, как ИНН/ЛС: несколько номеров, ПКМ — правка,
  // при наведении — оператор и регион (kody.su через фон, с кэшем), ☁️ — проверка ВАТС
  ttmMountIdTags(document.getElementById('f-phoneproblem'), TTM_PHONE_TAG_OPTS);
  cloudPbxBindVerdict(document.getElementById('f-phoneproblem'), document.getElementById('f-cloudpbx-verdict'));
  // Контактные номера: при наведении — оператор и регион, как на тегах «Проблемного номера»
  ['f-phone1', 'f-phone2', 'f-phone3'].forEach(id => ttmWirePhoneOperatorHover(document.getElementById(id)));
  // Адреса: регион/МРФ, Яндекс.Карты, исправление опечаток и «Услуга по адресу» — как в панели
  wireAddressRegion('f-address', 'f-region-hint');
  wireAddressRegion('f-address2', 'f-region-hint2');
  wireAddressRegion('f-address3', 'f-region-hint3');
  wireAddressSuggest('f-address', 'f-addr-suggest1');
  wireAddressSuggest('f-address2', 'f-addr-suggest2');
  wireAddressSuggest('f-address3', 'f-addr-suggest3');
  document.querySelectorAll('.addr-map').forEach(btn => btn.addEventListener('click', () => {
    const inp = document.getElementById(btn.getAttribute('data-addr'));
    const addr = inp ? inp.value.trim() : '';
    if (!addr) { showStatus('Сначала впиши адрес', 'err'); return; }
    window.open('https://yandex.ru/maps/?text=' + encodeURIComponent(addr + ', Россия'), '_blank');
  }));
  document.querySelectorAll('.addr-service').forEach(btn => btn.addEventListener('click', () => {
    const inp = document.getElementById(btn.getAttribute('data-addr'));
    const raw = inp ? inp.value.trim() : '';
    if (!raw) { showStatus('Сначала впиши адрес', 'err'); return; }
    const addr = callsNormalizeAddressForSearch(raw);
    if (!addr) { showStatus('Не удалось разобрать адрес', 'err'); return; }
    chrome.storage.local.set({ pendingAddressSearch: { address: addr, at: Date.now() } }, () => {
      openTicketTab('https://www.ttm.rt.ru/#/tickets/createticket');
      showStatus('🔍 Открываю создание ТТ — найду услугу по адресу «' + addr + '»', 'ok');
    });
  }));
  ttmWireOrgLookup({
    idEl: document.getElementById('f-identifier'),
    orgEl: document.getElementById('f-org'),
    hintEl: document.getElementById('f-org-hint'),
    isEnabled: () => orgLookupOn
  });
  wzInit();

  const previewToggle = document.getElementById('preview-toggle');
  const previewPre = document.getElementById('preview-text');
  const previewArrow = document.getElementById('preview-arrow');
  if (previewToggle && previewPre) {
    previewToggle.addEventListener('click', () => {
      const opening = previewPre.style.display === 'none';
      previewPre.style.display = opening ? '' : 'none';
      if (previewArrow) previewArrow.textContent = opening ? '▾' : '▸';
    });
  }

  // Enter в поле номера ТТ — сразу ищем совпадение в истории
  document.getElementById('f-ticket').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') findByTicket();
  });
});

// Живое обновление, если запись сохранили из другого открытого окна этой же страницы
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.callLog) {
    renderHistory(changes.callLog.newValue || []);
    renderAutocomplete(changes.callLog.newValue || []);
    renderStats();
  }

  if (areaName === 'local' && changes.changeLog) {
    renderStats();
  }

  // Та же синхронизация черновика между вкладками, что и во встроенной панели на странице -
  // не перебиваем ввод, если человек прямо сейчас печатает в этом же окне
  if (areaName === 'local' && changes.callDraft) {
    const activeEl = document.activeElement;
    const isTypingInForm = activeEl && activeEl.id && activeEl.id.startsWith('f-');
    if (!isTypingInForm) {
      setFormValues(changes.callDraft.newValue || {});
    }
  }

  if (areaName === 'local' && (changes.nyDecor || changes.nySnow || changes.nyGarland || changes.nySnowCount)) callsNyRender();
});

// Новогоднее оформление окна: снег fixed на весь viewport, гирлянда по шапке, 🎄 в бейдже
function callsNyRender() {
  chrome.storage.local.get({ nyDecor: null, nySnowCount: 18, nySnow: true, nyGarland: true }, (d) => {
    const on = callsNyEnabled(d.nyDecor);
    callsNyApply(document.body, document.querySelector('.top-header'), { on, fixed: true, count: d.nySnowCount, snow: d.nySnow, garland: d.nyGarland });
    const badge = document.querySelector('.title-badge');
    if (badge) badge.textContent = on ? '🎄' : '📞';
    const btn = document.getElementById('ny-toggle');
    if (btn) {
      btn.classList.toggle('off', !on);
      btn.title = on ? callsNyGreeting() + ' Клик — выключить оформление' : 'Включить новогоднее оформление (снег и гирлянда)';
    }
    document.title = (on ? '🎄 ' : '') + 'Звонки — Мониторинг ТТМ';
  });
}
document.getElementById('ny-toggle').addEventListener('click', () => {
  chrome.storage.local.get({ nyDecor: null }, (d) => {
    chrome.storage.local.set({ nyDecor: callsNyEnabled(d.nyDecor) ? 'off' : 'on' });
  });
});
callsNyRender();
