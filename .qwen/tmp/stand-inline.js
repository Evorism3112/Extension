
'use strict';
/* =========================================================================
   Тестовый стенд НТТМ — имитация страниц ttm.rt.ru для расширения
   «Мониторинг ТТМ». Структура и селекторы повторяют реальный ТТМ:
   - реестр:  [data-qa-id="task-list-table"], tr[data-qa-id^="task-list-table-row-"],
              ячейки .cdk-column-*, пагинатор .mat-paginator-navigation-next
   - карточка: .task-card > .incident-card#ticket__<dbId>, .task__* элементы,
              куратор [data-qa-id$="-sidebar-panel-client-responsibility-item-curator-id"] p,
              «Статус» в mat-list-item, .quick-access__button-list для ⭐ расширения
   - регистрация: [data-qa-id="client-ticket-create-form"], шаг client-registration-step-2,
              mat-select с data-qa-id ticket-issue-*, кнопки complete-btn / complete-and-assign-btn,
              снекбар .mat-snack-bar-container с номером и кнопкой «Отменить»
   ========================================================================= */

const TASK_TYPES = ['Диагностика', 'Ожидание', 'Ожидание ГП/ПР', 'Решение', 'Автоподтверждение', 'Запрос клиента', 'Ожидание оценки LP', 'Выезд инженера'];
const TICKET_STATUSES = ['В работе', 'Зарегистрирован', 'Закрыт', 'Отменён'];
const MARKERS = [
  { cls: 'color-new', label: 'Новое (синий)' },
  { cls: 'color-waiting', label: 'Ожидание (розовый)' },
  { cls: 'color-ttm_rule2', label: 'Правило 2 (оранжевый)' },
  { cls: 'color-ttm_solve_op', label: 'Решение ОП (бирюзовый)' }
];

const STATE = {
  page: 0,
  pageSize: 5,
  hintVisible: true,
  tickets: {
    '24208416': {
      status: 'В работе', curator: 'Панченко Е.И.',
      client: 'ООО «Ромашка»', address: 'г. Екатеринбург, ул. Малышева, 51',
      created: '27.11.2026 09:42', service: 'Wi-Fi Hotspot',
      tasks: [
        { dbId: '900001', suffix: '-01-02', type: 'Диагностика', taskStatus: 'В работе', executor: 'Сидоров А.В.', unit: 'НТП КЕУЗК', time: '-02:15', red: true, marker: 'color-new', vip: false, critical: 'Отсутствует', closeCode: '' },
        { dbId: '900002', suffix: '-01-03', type: 'Ожидание', taskStatus: 'В очереди', executor: 'Кузнецов Д.М.', unit: 'НТП КЕУЗК', time: '01:30', red: false, marker: 'color-waiting', vip: false, critical: 'Отсутствует', closeCode: '' }
      ]
    },
    '24279801': {
      status: 'В работе', curator: 'Панченко Е.И.',
      client: 'АО «Вектор»', address: 'г. Москва, Пресненская наб., 12',
      created: '30.11.2026 08:20', service: 'ВАТС',
      tasks: [
        { dbId: '900010', suffix: '-01-01', type: 'Решение', taskStatus: 'В работе', executor: 'Сидоров А.В.', unit: 'НТП КЕУЗК', time: '-25:10', red: true, marker: 'color-ttm_solve_op', vip: true, critical: 'Отсутствует', closeCode: '' },
        { dbId: '900011', suffix: '-01-02', type: 'Ожидание ГП/ПР', taskStatus: 'В очереди', executor: 'Морозова Е.А.', unit: 'ЦУС Москва', time: '03:00', red: false, marker: 'color-ttm_rule2', vip: false, critical: 'Отсутствует', closeCode: '' },
        { dbId: '900012', suffix: '-02-01', type: 'Запрос клиента', taskStatus: 'В очереди', executor: 'Панченко Е.И.', unit: 'НТП КЕУЗК', time: '00:45', red: false, marker: 'color-new', vip: false, critical: 'Отсутствует', closeCode: '' }
      ]
    },
    '24300123': {
      status: 'Зарегистрирован', curator: 'Панченко Е.И.',
      client: 'ИП Смирнов А.А.', address: 'г. Пермь, ул. Ленина, 7',
      created: '29.11.2026 14:05', service: 'Интернет',
      tasks: [
        { dbId: '900020', suffix: '-01-01', type: 'Автоподтверждение', taskStatus: 'В работе', executor: 'Волков П.С.', unit: 'НТП КЕУЗК', time: '-00:35', red: true, marker: 'color-new', vip: false, critical: 'Критичный', closeCode: '' },
        { dbId: '900021', suffix: '-01-02', type: 'Диагностика', taskStatus: 'В очереди', executor: 'Сидоров А.В.', unit: 'НТП КЕУЗК', time: '02:20', red: false, marker: 'color-waiting', vip: false, critical: 'Отсутствует', closeCode: 'Автозакрытие. Некорректные данные вызова СКК' }
      ]
    }
  },
  reg: { number: '24208416', type: '', subtype: '', issue: '' }
};

const ISSUE_OPTIONS = {
  internet: ['Недоступность услуги (пост фактум)', 'Недоступность услуги', 'Уменьшение скорости', 'Ухудшение QoS', 'Физическое повреждение линии', 'Физическая неисправность оборудования', 'Предиктив/деградация канала', 'КРП'],
  vpn: ['Недоступность услуги (пост фактум)', 'Недоступность услуги', 'Уменьшение скорости', 'Скорость не соответствует заявленной', 'Периодические прерывания', 'Потеря пакетов', 'Ухудшение QoS', 'Накопление ошибок на порту', 'Физическое повреждение линии', 'Физическая неисправность оборудования', 'Выяснение причин недоступности', 'Запрос консультационного характера', 'Предиктив/деградация канала', 'КРП'],
  other: ['Недоступность услуги', 'Ухудшение QoS', 'Запрос консультационного характера', 'КРП']
};
const SERVICE_TYPES = ['ОТТ', 'Интернет', 'VPN', 'Телефония', 'Wi-Fi Hotspot', 'ВАТС', 'ЦОД'];
const SUBTYPES = {
  'Интернет': ['Выделенный доступ в интернет (корпоративные клиенты)', 'Доступ в интернет (частные клиенты)'],
  'VPN': ['IP VPN', 'L2 VPN'],
  'ОТТ': ['Wi-Fi Hotspot', 'Виртуальная АТС'],
  'Телефония': ['Телефония'],
  'Wi-Fi Hotspot': ['Wi-Fi Hotspot'],
  'ВАТС': ['ВАТС'],
  'ЦОД': ['Аренда стойки', 'Аренда сервера']
};
function issueGroupFor(type) {
  if (type === 'VPN') return 'vpn';
  if (type === 'Интернет') return 'internet';
  return 'other';
}

/* ================= Роутер ================= */
function route() {
  const h = location.hash || '';
  const edit = h.match(/editticket;id=(\d+)/);
  const create = h.match(/createticket;id=(\d+)/);
  if (edit) return { view: 'ticket', id: edit[1] };
  if (create) return { view: 'create', id: create[1] };
  return { view: 'tasks', id: null };
}
function taskUrl(ticketId, dbId) {
  return `${location.origin}/#/tickets/editticket;id=${ticketId};type=1;taskId=${dbId}?tab=tasks`;
}
function allRows() {
  const rows = [];
  Object.keys(STATE.tickets).forEach(tid => {
    STATE.tickets[tid].tasks.forEach(t => rows.push({ tid, t }));
  });
  return rows;
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ================= Вид: реестр «Задания» ================= */
function renderTasks() {
  const rows = allRows();
  const pages = Math.max(1, Math.ceil(rows.length / STATE.pageSize));
  if (STATE.page >= pages) STATE.page = pages - 1;
  const start = STATE.page * STATE.pageSize;
  const pageRows = rows.slice(start, start + STATE.pageSize);

  const trs = pageRows.map((r, i) => {
    const t = r.t;
    const full = r.tid + t.suffix;
    return `
    <tr data-qa-id="task-list-table-row-${start + i}">
      <td class="cdk-column-taskNumber"><a href="${esc(taskUrl(r.tid, t.dbId))}">${esc(full)}</a></td>
      <td class="cdk-column-taskStatus">${esc(t.taskStatus)}</td>
      <td class="cdk-column-taskType">${esc(t.type)}</td>
      <td class="cdk-column-executor">${esc(t.executor)}</td>
      <td class="cdk-column-curatorUser">${esc(STATE.tickets[r.tid].curator)}</td>
      <td class="cdk-column-execUnit">${esc(t.unit)}</td>
      <td class="cdk-column-client">${esc(STATE.tickets[r.tid].client)}</td>
      <td class="cdk-column-address">${esc(STATE.tickets[r.tid].address)}</td>
      <td class="cdk-column-ksOla${t.red ? ' red' : ''}">${esc(t.time)}</td>
      <td class="cdk-column-vip">${t.vip ? '<span class="badge-vip">VIP</span>' : ''}</td>
      <td class="cdk-column-isCritical">${t.critical !== 'Отсутствует' ? `<span class="badge-crit">${esc(t.critical)}</span>` : 'Отсутствует'}</td>
    </tr>`;
  }).join('');

  document.getElementById('view').innerHTML = `
    <div class="page-title">Задания <span class="sub">реестр · ${rows.length} шт. · страница ${STATE.page + 1} из ${pages}</span></div>
    ${STATE.hintVisible ? `
    <div class="hint" id="hint">
      <button class="close-hint" id="close-hint" title="Скрыть">✕</button>
      <b>Как тестировать расширение на этом стенде:</b>
      <ol>
        <li>Открой <b>«Карточку ТТ»</b> и нажми <b>⭐</b> (кнопка расширения в блоке.quick-access) — тикет попадёт в избранное. Только избранные тикеты сканируются.</li>
        <li>Вернись в <b>«Реестр»</b> — строки избранного тикета попадут в мониторинг.</li>
        <li>Меняй <b>тип задания / просрочку</b> в панели стенда справа → через ~5 сек событие появится в 🔔 (или нажми 🔄 в панели уведомлений для мгновенного скана).</li>
        <li>Исполнитель по умолчанию <b>не Панченко</b> — поэтому переходы дают звук/уведомление. «Запрос клиента» скрыт фильтром, «Ожидание оценки LP» убирает тикет из избранного.</li>
      </ol>
    </div>` : ''}
    <div class="card">
      <div class="table-wrap">
        <table data-qa-id="task-list-table">
          <thead>
            <tr>
              <th>Номер задания</th><th>Статус</th><th>Тип задания</th><th>Исполнитель</th><th>Куратор</th>
              <th>Подразделение</th><th>Клиент</th><th>Адрес</th><th>КС OLA</th><th>VIP</th><th>Критичность</th>
            </tr>
          </thead>
          <tbody>${trs}</tbody>
        </table>
      </div>
      <div class="mat-paginator">
        <span>${rows.length ? start + 1 : 0} – ${Math.min(start + STATE.pageSize, rows.length)} из ${rows.length}</span>
        <button type="button" class="mat-paginator-navigation-prev" ${STATE.page === 0 ? 'disabled' : ''} title="Предыдущая страница">‹</button>
        <button type="button" class="mat-paginator-navigation-next" ${STATE.page >= pages - 1 ? 'disabled' : ''} title="Следующая страница">›</button>
      </div>
    </div>`;

  const next = document.querySelector('.mat-paginator-navigation-next');
  const prev = document.querySelector('.mat-paginator-navigation-prev');
  if (next) next.addEventListener('click', () => { STATE.page++; renderView(); });
  if (prev) prev.addEventListener('click', () => { STATE.page = Math.max(0, STATE.page - 1); renderView(); });
  const closeHint = document.getElementById('close-hint');
  if (closeHint) closeHint.addEventListener('click', () => { STATE.hintVisible = false; renderView(); });
}

/* ================= Мок непринятого задания: ⋮ → «Добавить комментарий» → форма с файлом ================= */
// Расширение кладёт файл в эту форму, ничего не подтверждая; имя файла появляется в списке формы
document.addEventListener('click', (e) => {
  const menuBtn = e.target.closest('#ttm-stand-menu-btn');
  if (menuBtn) {
    e.stopPropagation();
    let ov = document.querySelector('.cdk-overlay-container');
    if (!ov) { ov = document.createElement('div'); ov.className = 'cdk-overlay-container'; document.body.appendChild(ov); }
    ov.querySelectorAll('.ttm-stand-menu').forEach(m => m.remove());
    const r = menuBtn.getBoundingClientRect();
    const menu = document.createElement('div');
    menu.className = 'mat-menu-panel ttm-stand-menu';
    menu.style.cssText = `position:fixed;left:${r.left - 140}px;top:${r.bottom + 4}px;z-index:1000005;background:#262b33;border:1px solid #3a404b;border-radius:8px;padding:4px;min-width:180px;box-shadow:0 8px 24px rgba(0,0,0,0.5);`;
    menu.innerHTML = '<button type="button" class="mat-menu-item" style="display:block;width:100%;text-align:left;background:none;border:none;color:#e6e8eb;padding:8px 10px;font-size:13px;cursor:pointer;">Добавить комментарий</button>' +
      '<button type="button" class="mat-menu-item" data-cancel="1" style="display:block;width:100%;text-align:left;background:none;border:none;color:#98a1ac;padding:8px 10px;font-size:13px;cursor:pointer;">Отмена</button>';
    ov.appendChild(menu);
    return;
  }
  const item = e.target.closest('.ttm-stand-menu .mat-menu-item');
  if (item) {
    const menu = item.closest('.ttm-stand-menu');
    menu.remove();
    if (item.dataset.cancel) return;
    const card = document.querySelector('.task-card[data-qa-id$="-tasks-19-0"]');
    if (!card || card.querySelector('.ttm-stand-comment-form')) return;
    const form = document.createElement('div');
    form.className = 'ttm-stand-comment-form';
    form.style.cssText = 'margin-top:10px;padding:10px;border:1px solid #3a404b;border-radius:8px;background:#20242b;display:flex;flex-direction:column;gap:8px;';
    form.innerHTML = '<textarea placeholder="Комментарий (пишешь сам)" style="min-height:60px;background:#1b1e23;border:1px solid #3a404b;border-radius:6px;color:#e6e8eb;padding:6px;font-size:13px;"></textarea>' +
      '<input type="file" multiple>' +
      '<div class="ttm-stand-file-list" style="font-size:12px;color:#9fd1b0;"></div>' +
      '<button type="button" style="align-self:flex-start;">Добавить</button>';
    form.querySelector('input[type="file"]').addEventListener('change', (ev) => {
      form.querySelector('.ttm-stand-file-list').textContent = Array.from(ev.target.files).map(f => '📎 ' + f.name).join(', ');
    });
    card.querySelector('.incident-card').appendChild(form);
    return;
  }
  if (e.target.closest('#ttm-stand-pickup')) {
    e.target.textContent = 'СТЕНД: принятие не нажималось расширением — проверь, что кнопка осталась нетронутой';
    e.target.disabled = true;
  }
});

/* ================= Вид: карточка тикета ================= */
function renderTicket(id) {
  const tk = STATE.tickets[id];
  if (!tk) {
    document.getElementById('view').innerHTML = `<div class="card">Тикет ${esc(id)} не найден на стенде. <a href="#/tasks">← В реестр</a></div>`;
    return;
  }
  const cards = tk.tasks.map(t => {
    const full = id + t.suffix;
    const statusText = t.closeCode || t.type;
    return `
    <div class="task-card">
      <div class="incident-card" id="ticket__${esc(t.dbId)}">
        <div class="task-top">
          <span class="task__marker ${esc(t.marker)}"></span>
          <span class="task__task-number">${esc(full)}</span>
          <span class="task__type-name">${esc(t.type)}</span>
          <span class="task__time${t.red ? ' red' : ''}">${esc(t.time)}</span>
        </div>
        <div class="task-meta">
          <span>Исполнитель: <b class="task__executor-name">${esc(t.executor)}</b></span>
          <span>Подразделение: <b class="task__executor-role-name">${esc(t.unit)}</b></span>
          <span>Статус задания: <b>${esc(t.taskStatus)}</b></span>
        </div>
        <div class="task-ola">OLA: <span data-qa-id="task-header-ola">${esc(t.time)}</span></div>
        ${t.closeCode ? `
        <div class="task-close-code">
          <span class="task__executor-close-code-name">${esc(t.closeCode)}</span>
          <span data-qa-id="task-header-close-code-name" style="display:none;">${esc(t.closeCode)}</span>
        </div>` : ''}
      </div>
    </div>`;
  }).join('');

  document.getElementById('view').innerHTML = `
    <div class="page-title">Тикет ${esc(id)} <span class="sub">${esc(tk.service)} · ${esc(tk.client)}</span></div>
    <div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
      <div style="font-size:13px;color:#6a7280;">Панель быстрого доступа ТТМ — сюда расширение вставляет ⭐ избранное и 🔕 mute:</div>
      <div class="quick-access__button-list"></div>
    </div>
    <div class="ticket-layout">
      <div>
        <div class="card">
          <p class="sidebar-title">Информация</p>
          <mat-list class="mat-list mat-list-base">
            <mat-list-item class="mat-list-item"><span class="mat-list-text"><small class="mat-line">Тип инцидента</small><p class="mat-line">Клиентский</p></span></mat-list-item>
            <mat-list-item class="mat-list-item"><span class="mat-list-text"><small class="mat-line">Номер инцидента</small><p class="mat-line">${esc(id)}</p></span></mat-list-item>
            <mat-list-item class="mat-list-item"><span class="mat-list-text"><small class="mat-line">Дата создания</small><p class="mat-line">${esc(tk.created)}</p></span></mat-list-item>
            <mat-list-item class="mat-list-item"><span class="mat-list-text"><small class="mat-line">Статус</small><p class="mat-line"><span>${esc(tk.status)}</span></p></span></mat-list-item>
          </mat-list>
        </div>
        ${cards}
        <div class="task-card" data-qa-id="ticket-${esc(id)}-tasks-19-0">
          <div class="incident-card" data-qa-id="ticket-${esc(id)}-tasks-19-0-card">
            <div class="task-top">
              <span class="task__task-number">${esc(id)}-02-01</span>
              <span class="task__type-name" data-qa-id="ticket-${esc(id)}-tasks-19-0-header-type-name">Ожидание провайдера (не принято)</span>
              <button type="button" data-qa-id="task-action-menu-open-btn" id="ttm-stand-menu-btn" title="Меню задания" style="margin-left:auto;background:none;border:none;color:#6a7280;font-size:16px;cursor:pointer;">⋮</button>
            </div>
            <div class="task-meta"><span>Исполнитель не назначен</span><span>В очереди</span></div>
            <button type="button" data-qa-id="ticket-${esc(id)}-tasks-19-0-pick-up-btn" id="ttm-stand-pickup" style="margin-top:8px;">ПРИНЯТЬ В РАБОТУ</button>
          </div>
        </div>
      </div>
      <div>
        <div class="card">
          <p class="sidebar-title">Ответственные</p>
          <div data-qa-id="ticket-sidebar-panel-client-responsibility-item-curator-id">
            <small style="display:block;font-size:11.5px;color:#9aa1ab;font-weight:600;">Куратор</small>
            <p style="margin:2px 0 0;font-size:14px;font-weight:600;">${esc(tk.curator)}</p>
          </div>
        </div>
        <div class="card">
          <p class="sidebar-title">Внешние системы</p>
          <mat-list class="mat-list mat-list-base">
            <mat-list-item class="mat-list-item"><span class="mat-list-text"><small class="mat-line">Информация о трафике MRTG</small><a target="_blank" class="mat-line" href="http://localhost:8765/mrtg-test.html?q=20-278408|324803" data-qa-id="ticket-${esc(id)}-sidebar-panel-external-systems-block-mrtg-link"><u>MRTG</u></a></span></mat-list-item>
          </mat-list>
        </div>
        <div class="card">
          <p class="sidebar-title">Клиент</p>
          <div style="font-size:13px;line-height:1.6;">
            <b>${esc(tk.client)}</b><br>${esc(tk.address)}
          </div>
        </div>
      </div>
    </div>`;
}

/* ================= Фейковые mat-select (как Angular Material) ================= */
let openPanel = null; // { pane, trigger, onSelect }
function closeSelectPanel() {
  if (openPanel) { openPanel.pane.remove(); openPanel = null; }
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSelectPanel(); });
document.addEventListener('click', (e) => {
  if (openPanel && !openPanel.pane.contains(e.target) && !openPanel.trigger.contains(e.target)) closeSelectPanel();
}, true);

function createMatSelect({ qa, placeholder, options, value, disabled, onSelect }) {
  const el = document.createElement('mat-select');
  el.setAttribute('role', 'combobox');
  el.setAttribute('tabindex', '0');
  el.setAttribute('data-qa-id', qa);
  el.setAttribute('aria-owns', 'panel-' + qa);
  el.setAttribute('aria-disabled', disabled ? 'true' : 'false');
  el.className = 'mat-select';
  let current = value || '';
  let opts = options.slice();
  let isDisabled = !!disabled;

  function paint() {
    el.innerHTML = `
      <div class="mat-select-trigger">
        <div class="mat-select-value">
          ${current
            ? `<span class="mat-select-value-text"><mat-select-trigger><span>${esc(current)}</span></mat-select-trigger></span>`
            : `<span class="mat-select-placeholder">${esc(placeholder)}</span>`}
        </div>
        <div class="mat-select-arrow-wrapper"><div class="mat-select-arrow"></div></div>
      </div>`;
    el.setAttribute('aria-disabled', isDisabled ? 'true' : 'false');
  }
  paint();

  function open() {
    if (isDisabled) return;
    closeSelectPanel();
    const pane = document.createElement('div');
    pane.className = 'cdk-overlay-pane';
    const rect = el.getBoundingClientRect();
    pane.style.left = Math.max(8, rect.left) + 'px';
    pane.style.top = (rect.bottom + 4) + 'px';
    pane.style.width = Math.max(rect.width, 260) + 'px';
    const panel = document.createElement('div');
    panel.className = 'mat-select-panel';
    panel.id = 'panel-' + qa;
    panel.setAttribute('role', 'listbox');
    panel.innerHTML = `
      <div class="mat-select-search"><input type="text" class="mat-select-search-input" placeholder="Поиск" autocomplete="off"></div>
      <div class="opts"></div>`;
    const optsWrap = panel.querySelector('.opts');
    function paintOptions(filter) {
      const f = (filter || '').toLowerCase();
      optsWrap.innerHTML = opts
        .filter(o => !f || o.toLowerCase().includes(f))
        .map(o => `<mat-option role="option" class="mat-option mat-focus-indicator" data-value="${esc(o)}"><span class="mat-option-text">${esc(o)}</span></mat-option>`)
        .join('') || '<mat-option class="mat-option mat-option-disabled"><span class="mat-option-text">Нет результатов</span></mat-option>';
      optsWrap.querySelectorAll('mat-option[data-value]').forEach(op => {
        op.addEventListener('click', () => {
          current = op.getAttribute('data-value');
          paint();
          closeSelectPanel();
          if (onSelect) onSelect(current);
        });
      });
    }
    paintOptions('');
    panel.querySelector('.mat-select-search-input').addEventListener('input', (e) => paintOptions(e.target.value));
    pane.appendChild(panel);
    document.getElementById('overlay-container').appendChild(pane);
    openPanel = { pane, trigger: el };
    panel.querySelector('.mat-select-search-input').focus();
  }
  el.addEventListener('click', open);
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });

  return {
    el,
    setValue(v) { current = v || ''; paint(); },
    setOptions(list) { opts = list.slice(); },
    setDisabled(d) { isDisabled = !!d; paint(); },
    getValue() { return current; }
  };
}

/* ================= Вид: регистрация ТТ ================= */
let regSelects = null;
function renderCreate(id) {
  STATE.reg.number = id;
  const tk = STATE.tickets[id];
  document.getElementById('view').innerHTML = `
    <div class="page-title">Создание ТТ <span class="sub">форма регистрации · номер ${esc(id)}</span></div>
    <div data-qa-id="client-ticket-create-form" class="rt-content">
      <div class="card">
        <mat-list class="mat-list mat-list-base">
          <mat-list-item class="mat-list-item"><span class="mat-list-text"><small class="mat-line">Тип инцидента</small><p class="mat-line">Клиентский</p></span></mat-list-item>
          <mat-list-item class="mat-list-item"><span class="mat-list-text"><small class="mat-line">Номер инцидента</small><p class="mat-line" id="reg-number">${esc(id)}</p></span></mat-list-item>
          <mat-list-item class="mat-list-item"><span class="mat-list-text"><small class="mat-line">Дата создания</small><p class="mat-line">${esc(tk ? tk.created : '30.11.2026 12:00')}</p></span></mat-list-item>
          <mat-list-item class="mat-list-item"><span class="mat-list-text"><small class="mat-line">Статус</small><p class="mat-line">В работе</p></span></mat-list-item>
        </mat-list>
      </div>
      <div class="stepper">
        <div class="step done"><span class="num">✓</span>Поиск клиента/услуги/проекта</div>
        <div class="step active"><span class="num">2</span>Проверка данных</div>
        <div class="step"><span class="num">3</span>Контактная информация</div>
        <div class="step"><span class="num">4</span>Завершение регистрации</div>
      </div>
      <mat-card data-qa-id="client-registration-step-2" class="mat-card">
        <mat-card-title class="mat-card-title">Причина обращения</mat-card-title>
        <div class="reg-grid">
          <mat-form-field class="mat-form-field">
            <span class="field-label">Тип услуги <span class="req">*</span></span>
            <span id="slot-type"></span>
          </mat-form-field>
          <mat-form-field class="mat-form-field">
            <span class="field-label">Вид услуги <span class="req">*</span></span>
            <span id="slot-subtype"></span>
          </mat-form-field>
          <mat-form-field class="mat-form-field">
            <span class="field-label">Тип обращения <span class="req">*</span></span>
            <span id="slot-issue"></span>
          </mat-form-field>
        </div>
        <div class="reg-actions">
          <button type="button" class="btn btn-secondary" id="reg-save-continue">Сохранить и продолжить</button>
          <button type="button" class="btn btn-primary" data-qa-id="complete-btn">ЗАРЕГИСТРИРОВАТЬ</button>
          <button type="button" class="btn btn-primary" data-qa-id="complete-and-assign-btn" style="background:#5b8def;">ЗАРЕГИСТРИРОВАТЬ И ПРИНЯТЬ</button>
        </div>
        <div class="stand-note" style="color:#9aa1ab;margin-top:12px;">
          Автозаполнение «Причина обращения» (regIssueAuto) сработает, если в панели «Звонки» (Ctrl+Q)
          есть черновик звонка с категорией «Интернет» / «IP VPN» / «L2 VPN» и заполненной «Сутью проблемы»,
          а номер ТТ в звонке совпадает с номером здесь (или не указан).
        </div>
      </mat-card>
      <mat-card data-qa-id="order-address-form" class="mat-card">
        <mat-card-title class="mat-card-title">Адрес и параметры канала</mat-card-title>
        <div style="margin-bottom:12px;">
          <span class="field-label">Адрес предоставления услуги <span class="req">*</span></span>
          <input type="text" class="reg-input" data-qa-id="order-address-input" id="stand-addr" placeholder="г. Екатеринбург, ул. Малышева, 51">
        </div>
        <div class="reg-grid">
          <mat-form-field class="mat-form-field"><span class="field-label">Технология</span><span id="slot-tech"></span></mat-form-field>
          <mat-form-field class="mat-form-field"><span class="field-label">Интерфейс</span><span id="slot-iface"></span></mat-form-field>
          <mat-form-field class="mat-form-field"><span class="field-label">Единицы скорости</span><span id="slot-measure"></span></mat-form-field>
          <mat-form-field class="mat-form-field"><span class="field-label">Тип канала</span><span id="slot-channel"></span></mat-form-field>
        </div>
        <div class="reg-grid" style="margin-top:12px;">
          <mat-form-field class="mat-form-field"><span class="field-label">Скорость</span><input type="text" class="reg-input" data-qa-id="speed-value-input" placeholder="−"></mat-form-field>
          <mat-form-field class="mat-form-field"><span class="field-label">CE</span><input type="text" class="reg-input" data-qa-id="ip-address-ce-input" placeholder="−"></mat-form-field>
          <mat-form-field class="mat-form-field"><span class="field-label">PE</span><input type="text" class="reg-input" data-qa-id="ip-address-pe-input" placeholder="−"></mat-form-field>
        </div>
        <div class="stand-note" style="color:#9aa1ab;margin-top:12px;">
          📍 Как только адрес заполнен и курсор ушёл из поля (~1.5 сек) — расширение само заполняет этот блок:
          «Оптика» / «GigabitEthernet» / «Кб/с» / «Основной», скорость / CE / PE — «-».
          Тот же макрос, что F2 → «Форма тикета», но без клавиш (флаг «Автозаполнение после адреса»).
        </div>
      </mat-card>
    </div>`;

  const typeSel = createMatSelect({
    qa: 'ticket-issue-ticket-issue-type-select-search',
    placeholder: 'Тип услуги', options: SERVICE_TYPES, value: STATE.reg.type,
    onSelect(v) {
      STATE.reg.type = v; STATE.reg.subtype = ''; STATE.reg.issue = '';
      subtypeSel.setValue('');
      subtypeSel.setOptions(SUBTYPES[v] || []);
      subtypeSel.setDisabled(!v);
      issueSel.setValue('');
      issueSel.setOptions(ISSUE_OPTIONS[issueGroupFor(v)]);
      issueSel.setDisabled(true);
    }
  });
  const subtypeSel = createMatSelect({
    qa: 'ticket-issue-ticket-issue-subtype-select-search',
    placeholder: 'Вид услуги', options: SUBTYPES[STATE.reg.type] || [], value: STATE.reg.subtype,
    disabled: !STATE.reg.type,
    onSelect(v) {
      STATE.reg.subtype = v; STATE.reg.issue = '';
      issueSel.setValue('');
      issueSel.setDisabled(!v);
    }
  });
  const issueSel = createMatSelect({
    qa: 'ticket-issue-ticket-issue-issue-select-search',
    placeholder: 'Тип обращения', options: ISSUE_OPTIONS[issueGroupFor(STATE.reg.type)], value: STATE.reg.issue,
    disabled: !STATE.reg.subtype,
    onSelect(v) { STATE.reg.issue = v; }
  });
  document.getElementById('slot-type').appendChild(typeSel.el);
  document.getElementById('slot-subtype').appendChild(subtypeSel.el);
  document.getElementById('slot-issue').appendChild(issueSel.el);
  regSelects = { typeSel, subtypeSel, issueSel };

  const addrSelects = [
    ['slot-tech', 'order-address-technology-select-select-search', 'Технология', ['Оптика', 'Медь', 'Радиоканал']],
    ['slot-iface', 'point2-interface-select-select-search', 'Интерфейс', ['GigabitEthernet', 'FastEthernet', 'Ethernet']],
    ['slot-measure', 'speed-measure-select-select-search', 'Единицы', ['Кб/с', 'Мб/с', 'Гб/с']],
    ['slot-channel', 'channel-type-select-select-search', 'Тип канала', ['Основной', 'Резервный']]
  ];
  addrSelects.forEach(([slot, qa, placeholder, options]) => {
    const s = createMatSelect({ qa, placeholder, options, value: '' });
    document.getElementById(slot).appendChild(s.el);
  });

  document.getElementById('reg-save-continue').addEventListener('click', () => showSnackbar('Данные шага 2 сохранены (демо)'));
  document.querySelector('[data-qa-id="complete-btn"]').addEventListener('click', () => finishRegistration(id, false));
  document.querySelector('[data-qa-id="complete-and-assign-btn"]').addEventListener('click', () => finishRegistration(id, true));
}

function showSnackbar(text, withCancel) {
  document.querySelectorAll('snack-bar-container').forEach(n => n.remove());
  const sb = document.createElement('snack-bar-container');
  sb.className = 'mat-snack-bar-container';
  sb.innerHTML = `<div>${esc(text)}</div>` + (withCancel ? '<button type="button">Отменить</button>' : '');
  document.body.appendChild(sb);
  const cancel = sb.querySelector('button');
  if (cancel) cancel.addEventListener('click', () => sb.remove());
  setTimeout(() => sb.remove(), 8000);
  return sb;
}

function finishRegistration(id, andAssign) {
  showSnackbar(`Инцидент ${id} зарегистрирован${andAssign ? ' и принят в работу' : ''}`, true);
  setTimeout(() => {
    location.hash = `#/tickets/editticket;id=${id};type=1;taskId=${(STATE.tickets[id] && STATE.tickets[id].tasks[0].dbId) || '900001'}?tab=tasks`;
  }, 900);
}

/* ================= Панель стенда ================= */
function standSection(title, inner) {
  return `<div class="stand-section"><div class="sec-title">${title}</div>${inner}</div>`;
}
function renderStand() {
  const r = route();
  const body = document.getElementById('stand-body');
  let html = '';

  if (r.view === 'tasks') {
    html += standSection('Быстрые сценарии', `
      <div class="stand-btns">
        <button class="stand-btn" id="sc-overdue">⏰ Просрочка −25:00 (уровень 3)</button>
        <button class="stand-btn" id="sc-cycle">🔀 Сменить типы у всех</button>
        <button class="stand-btn" id="sc-close">✅ Код закрытия первому</button>
      </div>
      <div class="stand-note">Скан страницы: пассивный — через ~5 сек после изменений (не чаще раза в 15 сек). Кнопка 🔄 в панели уведомлений расширения сканирует сразу, включая все страницы пагинатора.</div>`);
    html += standSection('Задания (все страницы)', allRows().map(({ tid, t }) => `
      <div class="stand-row">
        <div class="row-title">${esc(tid + t.suffix)}</div>
        <div class="stand-grid">
          <label>Тип
            <select data-act="type" data-tid="${tid}" data-db="${t.dbId}">${TASK_TYPES.map(x => `<option${x === t.type ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>
          </label>
          <label>Статус
            <select data-act="taskStatus" data-tid="${tid}" data-db="${t.dbId}">${['В работе', 'В очереди', 'Закрыт'].map(x => `<option${x === t.taskStatus ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>
          </label>
          <label>OLA / время
            <input type="text" data-act="time" data-tid="${tid}" data-db="${t.dbId}" value="${esc(t.time)}">
          </label>
          <label class="check"><input type="checkbox" data-act="red" data-tid="${tid}" data-db="${t.dbId}"${t.red ? ' checked' : ''}> просрочка (red)</label>
          <label class="check"><input type="checkbox" data-act="vip" data-tid="${tid}" data-db="${t.dbId}"${t.vip ? ' checked' : ''}> VIP</label>
          <label>Критичность
            <select data-act="critical" data-tid="${tid}" data-db="${t.dbId}">${['Отсутствует', 'Критичный'].map(x => `<option${x === t.critical ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>
          </label>
        </div>
      </div>`).join(''));
  }

  if (r.view === 'ticket' && STATE.tickets[r.id]) {
    const tk = STATE.tickets[r.id];
    html += standSection('Тикет ' + esc(r.id), `
      <div class="stand-row"><div class="stand-grid">
        <label>Куратор
          <input type="text" data-act="curator" data-tid="${r.id}" value="${esc(tk.curator)}">
        </label>
        <label>Статус тикета
          <select data-act="ticketStatus" data-tid="${r.id}">${TICKET_STATUSES.map(x => `<option${x === tk.status ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>
        </label>
      </div></div>
      <div class="stand-note">⭐ расширения появляется в блоке quick-access сверху страницы. Пустой куратор = скан пропускается («ещё не прогрузилось»).</div>`);
    html += standSection('Задания тикета', tk.tasks.map(t => `
      <div class="stand-row">
        <div class="row-title">${esc(r.id + t.suffix)}</div>
        <div class="stand-grid">
          <label>Тип
            <select data-act="type" data-tid="${r.id}" data-db="${t.dbId}">${TASK_TYPES.map(x => `<option${x === t.type ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>
          </label>
          <label>Исполнитель
            <input type="text" data-act="executor" data-tid="${r.id}" data-db="${t.dbId}" value="${esc(t.executor)}">
          </label>
          <label>OLA / время
            <input type="text" data-act="time" data-tid="${r.id}" data-db="${t.dbId}" value="${esc(t.time)}">
          </label>
          <label class="check"><input type="checkbox" data-act="red" data-tid="${r.id}" data-db="${t.dbId}"${t.red ? ' checked' : ''}> просрочка (red)</label>
          <label>Маркер
            <select data-act="marker" data-tid="${r.id}" data-db="${t.dbId}">${MARKERS.map(m => `<option value="${m.cls}"${m.cls === t.marker ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</select>
          </label>
          <label class="check"><input type="checkbox" data-act="closeCode" data-tid="${r.id}" data-db="${t.dbId}"${t.closeCode ? ' checked' : ''}> код закрытия</label>
        </div>
      </div>`).join(''));
  }

  if (r.view === 'create') {
    html += standSection('Регистрация', `
      <div class="stand-row"><div class="stand-grid">
        <label>Номер инцидента
          <input type="text" id="stand-reg-number" value="${esc(STATE.reg.number)}">
        </label>
      </div>
      <div class="stand-btns" style="margin-top:6px;">
        <button class="stand-btn" id="stand-reg-apply">Применить номер</button>
        <button class="stand-btn" id="stand-reg-reset">Сбросить selects</button>
      </div></div>
      <div class="stand-note">«ЗАРЕГИСТРИРОВАТЬ» → расширение само добавит номер в избранное (autoFavoriteRegister), покажется снекбар с кнопкой «Отменить» (она убирает из избранного), затем переход в карточку тикета.</div>`);
  }

  html += standSection('Навигация', `
    <div class="stand-btns">
      <button class="stand-btn" data-go="#/tasks">Реестр</button>
      <button class="stand-btn" data-go="#/tickets/editticket;id=24208416;type=1;taskId=900001?tab=tasks">ТТ 24208416</button>
      <button class="stand-btn" data-go="#/tickets/editticket;id=24279801;type=1;taskId=900010?tab=tasks">ТТ 24279801</button>
      <button class="stand-btn" data-go="#/tickets/createticket;id=24208416">Регистрация</button>
    </div>`);

  body.innerHTML = html;
  wireStand(body);
}

function findTask(tid, db) {
  const tk = STATE.tickets[tid];
  return tk ? tk.tasks.find(t => t.dbId === db) : null;
}
function wireStand(body) {
  body.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { location.hash = b.getAttribute('data-go'); }));

  body.querySelectorAll('[data-act]').forEach(inp => {
    const ev = inp.type === 'checkbox' || inp.tagName === 'SELECT' ? 'change' : 'input';
    inp.addEventListener(ev, () => {
      const act = inp.getAttribute('data-act');
      const tid = inp.getAttribute('data-tid');
      const db = inp.getAttribute('data-db');
      if (act === 'curator') { STATE.tickets[tid].curator = inp.value; renderView(); return; }
      if (act === 'ticketStatus') { STATE.tickets[tid].status = inp.value; renderView(); return; }
      const t = findTask(tid, db);
      if (!t) return;
      if (act === 'red' || act === 'vip') t[act] = inp.checked;
      else if (act === 'closeCode') t.closeCode = inp.checked ? 'Автозакрытие. Некорректные данные вызова СКК' : '';
      else t[act] = inp.value;
      renderView();
    });
  });

  const scOverdue = body.querySelector('#sc-overdue');
  if (scOverdue) scOverdue.addEventListener('click', () => {
    const rows = allRows();
    if (!rows.length) return;
    rows[0].t.time = '-25:00'; rows[0].t.red = true;
    renderView(); renderStand();
  });
  const scCycle = body.querySelector('#sc-cycle');
  if (scCycle) scCycle.addEventListener('click', () => {
    allRows().forEach(({ t }) => {
      const i = TASK_TYPES.indexOf(t.type);
      t.type = TASK_TYPES[(i + 1) % 6]; // первые 6 типов, без скрытых/авто-избранного
    });
    renderView(); renderStand();
  });
  const scClose = body.querySelector('#sc-close');
  if (scClose) scClose.addEventListener('click', () => {
    const rows = allRows();
    if (!rows.length) return;
    rows[0].t.closeCode = rows[0].t.closeCode ? '' : 'Автозакрытие. Некорректные данные вызова СКК';
    renderView(); renderStand();
  });

  const regApply = body.querySelector('#stand-reg-apply');
  if (regApply) regApply.addEventListener('click', () => {
    const v = (document.getElementById('stand-reg-number').value || '').replace(/\D/g, '').slice(0, 8);
    if (v.length !== 8) { alert('Нужно 8 цифр номера инцидента'); return; }
    location.hash = `#/tickets/createticket;id=${v}`;
  });
  const regReset = body.querySelector('#stand-reg-reset');
  if (regReset) regReset.addEventListener('click', () => {
    STATE.reg.type = ''; STATE.reg.subtype = ''; STATE.reg.issue = '';
    renderView();
  });
}

/* ================= Общий рендер ================= */
function renderView() {
  closeSelectPanel();
  const r = route();
  if (r.view === 'ticket') renderTicket(r.id);
  else if (r.view === 'create') renderCreate(r.id);
  else renderTasks();
  document.querySelectorAll('#nav a').forEach(a => {
    a.classList.toggle('active', a.getAttribute('data-nav') === (r.view === 'tasks' ? 'tasks' : r.view === 'ticket' ? 'ticket' : 'create'));
  });
}
window.addEventListener('hashchange', () => { renderView(); renderStand(); });

document.getElementById('stand-head').addEventListener('click', () => {
  const stand = document.getElementById('test-stand');
  stand.classList.toggle('collapsed');
  document.getElementById('stand-arrow').textContent = stand.classList.contains('collapsed') ? '▸' : '▾';
});

if (!location.hash) location.hash = '#/tasks';
renderView();
renderStand();
