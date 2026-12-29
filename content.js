// content.js
console.log("[TTM Content] ✅ Скрипт загружен");

// all_frames теперь включён в манифесте (форма регистрации может рендериться внутри iframe) —
// но кнопку/панель/обычное сканирование всё равно делаем только в главном окне, а не в каждом
// вложенном фрейме, чтобы не плодить дубликаты UI и лишние параллельные сканирования
const IS_TOP_FRAME = window.top === window.self;

// Уникальный ID именно этого запуска content.js (своя вкладка) - нужен, чтобы понимать,
// эта ли вкладка открыла панель звонков, когда флаг "кто сейчас открыл" меняется в storage
const CALLS_INSTANCE_ID = Math.random().toString(36).slice(2) + Date.now();
// Горячие клавиши на странице ТТМ — переназначаются в настройках (⚙ → «Горячие клавиши»)
let HOTKEYS = ttmHotkeysFromStorage({});
ttmLoadHotkeys((h) => { HOTKEYS = h; });

// ============ Флаги функций (можно включать/отключать в настройках) ============
const DEFAULT_FEATURE_FLAGS = {
  dragContactEmail: true,     // Перетаскивание файла → «Добавить» контакт и вкладка «Выбрать из письма»
  dragAttachFile: true,       // Файл, брошенный на блок задания, прикрепляется к нему сам
  fileContactChecks: true,    // После прикрепления письма отмечает контакты из таблицы, кроме адресов rt.ru
  letterTextAutoFill: true,   // Текст письма (.msg/.eml) сам вставляется в комментарий: закрытие по почте и регистрация
  contactAutoSave: true,      // После автоотметки контактов из письма сам нажимает «Сохранить» в «Создании контакта»
  opmDialog: true,            // Письмо на задачу «Ожидание провайдера» → окно ОПМ: комментарий + письмо, Запрос/Ответ ОПМ
  regLetterAutoFinish: true,  // Регистрация по письму: после контактов погасить их колокольчики, «Сохранить и продолжить», заполнить как почту
  autoFavoriteRegister: true, // Автодобавление нового тикета в избранное при регистрации
  macroF2: true,              // Меню быстрых макросов по клавише F2
  hotkeyCtrlQ: true,          // Горячая клавиша Ctrl+Q для панели звонков
  regionLookup: true,         // Подсказка МРФ / региона по адресу в форме звонка
  orgLookup: true,            // Название организации по ИНН/ЛС из Dataport
  callsWizard: false,         // Форма звонка по шагам (1 Кто звонит → 2 Проблема → 3 Контакты → 4 Подтверждение)
  callsCompact: true,         // Компактная панель звонков: меньше кнопки, поля и отступы
  callsSmartPaste: true,      // Умная вставка: строка «ФИО +7… доб.…, ООО…, г.…» разбирается по полям
  callsPhoneMask: true,       // Маска +7 (XXX) XXX-XX-XX при вводе номеров, ✓ при 11 цифрах
  callsIssueSuggest: true,    // Подсказка категории и «Типа обращения» по тексту сути проблемы
  callsCustomIssues: true,    // Свои причины поломки с привязкой к «Типу обращения» ТТМ, адаптивный список
  callsVipBadge: true,        // VIP-бейдж в шапке панели звонков, если ТТ помечен VIP в мониторинге
  regIssueAuto: true,         // «Причина обращения» на регистрации ТТ — сама из панели «Звонки»
  addrAutoFill: true,         // Блок после адреса на создании ТТ (Интернет) — сам, без F2
  soundAlerts: true,          // Звуковые сигналы оповещений
  browserNotifications: true, // Системные всплывающие уведомления браузера
  toolbarButtons: true,       // Встроенные кнопки расширения в тулбаре ТТМ
  mrtgAutoLoad: false,        // Автозагрузка MRTG/Grafana: выкл — кнопка «нет связи», клик подгружает терминацию
  edgeLauncher: true,         // Выезжающий язычок 📞/🔔/⚙ у правого края экрана (не зависит от шапки ТТМ)
  cepAutoSearch: true,        // После привязки аварии открывать CEP и искать аварию по номеру/подписи
  clientRequestAutoResult: true, // При открытии «Запроса клиента» сразу выбирать «Результат» = «Завершить задание» (по клику, без опроса)
  closeOnOutsideClick: true   // Сворачивать панели при клике вне окна
};

let FEATURE_FLAGS = { ...DEFAULT_FEATURE_FLAGS };
let SOUND_VOLUME = 0.3;
let SOUND_STYLE = 'classic'; // 'classic' | 'soft' | 'chime'
let AUTO_CURATOR_NAME = 'Панченко';
let AUTO_CURATOR_UNIT = 'НТП КЕУЗК';
let DEPARTURE_PHONE = '+7-800-181-18-44';
let DEPARTURE_EXT = '0000';
let DEPARTURE_CURATOR = '';

function getUnitMatchConfig() {
  const unit = (AUTO_CURATOR_UNIT || 'НТП КЕУЗК').trim() || 'НТП КЕУЗК';
  const words = unit.split(/\s+/).filter(Boolean);
  const search = words.length > 1 ? words[words.length - 1] : unit;
  const matches = [unit];
  if (search !== unit) matches.push(search);
  if (/кеузк/i.test(unit)) matches.push('KEY3');
  return { matchTexts: matches, label: unit, searchText: search };
}

const FEATURE_ITEMS_META = [
  {
    group: '📎 Перетаскивание файлов',
    items: [
      { key: 'dragContactEmail', title: 'Перетаскивание → «Выбрать из письма»', desc: 'При перетаскивании файла на страницу сам открывает «Добавить контакт» и вкладку «Выбрать из письма»' },
      { key: 'dragAttachFile', title: 'Перетаскивание файла на задание', desc: 'Бросьте файл на любое место блока задания — прикрепится сам, вместе с нажатием «Загрузить»' },
      { key: 'fileContactChecks', title: 'Галочки контактов из письма', desc: 'Бросил письмо в «Создание контакта» → «Выбрать из письма» (или прикрепил к заданию) — сам отмечает контакты, кроме адресов на rt.ru; если не получилось — покажет предупреждение' },
      { key: 'letterTextAutoFill', title: 'Текст письма в комментарий', desc: 'Письмо .msg/.eml в окне «Закрыть по почте» или брошенное на регистрацию — последний ответ без форматирования сам вставляется в комментарий; при закрытии подтверждаешь сам' },
      { key: 'contactAutoSave', title: 'Сохранять контакты после галочек', desc: 'После автоотметки контактов из письма сам нажимает «Сохранить» в «Создании контакта» (разрешено тобой); выключи — будешь жать сам' },
      { key: 'opmDialog', title: 'Окно ОПМ для ожидания провайдера', desc: 'Письмо на задачу «Ожидание провайдера» — окно комментарий+письмо с кнопками «Запрос ОПМ»/«Ответ ОПМ» и разделителем -------------------------; задача не закрывается, «Добавить» жмёшь сам' },
      { key: 'regLetterAutoFinish', title: 'Доводить регистрацию по письму', desc: 'После сохранения контактов из письма на регистрации: гасит колокольчики добавленных контактов (перечёркнутые), жмёт «Сохранить и продолжить» и заполняет как почту — куратор, канал E-mail, комментарий из письма' }
    ]
  },
  {
    group: '⚡ Автоматизация и горячие клавиши',
    items: [
      { key: 'autoFavoriteRegister', title: 'Авто-избранное при регистрации', desc: 'Автоматически добавляет тикет в избранное после нажатия «Зарегистрировать»' },
      { key: 'macroF2', title: 'Меню макросов по горячей клавише', desc: 'Сочетание меняется в разделе «Горячие клавиши» (по умолчанию F2)' },
      { key: 'hotkeyCtrlQ', title: 'Горячая клавиша панели «Звонки»', desc: 'Сочетание меняется в разделе «Горячие клавиши» (по умолчанию Ctrl+Q)' },
      { key: 'regionLookup', title: 'Подсказка МРФ по адресу', desc: 'Определяет регион и МРФ при вводе адреса в форме звонка' },
      { key: 'orgLookup', title: 'Организация по ИНН / ЛС', desc: 'Подставляет название организации из Dataport (нужен вход на dataport.rt.ru)' },
      { key: 'callsWizard', title: 'Пошаговая форма звонка', desc: 'Четыре коротких шага вместо одной длинной формы: проверка заполнения на каждом шаге, сводка-чипы для возврата. Заполнение заявки — только на шаге 4 «Подтверждение» (защита от случайного клика во время звонка). Переключается и кнопкой «Шаги / Форма» в шапке панели' },
      { key: 'callsCompact', title: 'Компактная панель звонков', desc: 'Меньше кнопки, поля и отступы — панель уже и ниже. Выключи, чтобы вернуть крупный вид' },
      { key: 'callsSmartPaste', title: 'Умная вставка в звонок', desc: 'Кнопка 📋 у номера ТТ: вставь строку «ФИО +7… доб.…, ООО…, г.…» — имя, номер, добавочный, организация и адрес разложатся по пустым полям' },
      { key: 'callsPhoneMask', title: 'Маска телефонного номера', desc: 'Номера форматируются в +7 (XXX) XXX-XX-XX прямо при вводе, зелёная рамка и ✓ когда все 11 цифр на месте' },
      { key: 'callsIssueSuggest', title: 'Подсказка категории из сути', desc: 'По тексту «Сути проблемы» подсвечивает подходящую категорию и предлагает «Тип обращения» — клик по подсказке применяет категорию' },
      { key: 'callsCustomIssues', title: 'Свои причины поломки', desc: 'Кнопка ＋ у кнопок «Сути проблемы»: своя формулировка («Тишина в трубке», «Потеря пакетов») с привязкой к стандартному «Типу обращения» ТТМ — на регистрации выбирается привязанный тип. Список адаптивный: часто нажимаемые кнопки поднимаются наверх' },
      { key: 'callsVipBadge', title: 'VIP-бейдж в звонках', desc: 'Если введённый ТТ помечен VIP в журнале мониторинга — золотой бейдж в шапке панели «Звонки»' },
      { key: 'regIssueAuto', title: 'Причина обращения из звонка', desc: 'На регистрации ТТ сама ставит Тип услуги, Вид услуги и Тип обращения по категории и «Сути проблемы» — только в пустые поля' },
      { key: 'addrAutoFill', title: 'Автозаполнение после адреса', desc: 'Как только на создании ТТ (Интернет) появился адрес — сама заполняет технологию «Оптика», интерфейс «GigabitEthernet», единицы «Кб/с», тип канала «Основной», скорость / CE / PE — прочерк (тот же макрос, что F2 → «Форма тикета»)' },
      { key: 'cepAutoSearch', title: 'CEP после привязки аварии', desc: 'После «Связать с СИ» открывает поиск CEP и ищет аварию по номеру и подписи (префиксы подписи и теги, дописываемые к номеру, — в ⚙ → «CEP — поиск аварии»)' },
      { key: 'clientRequestAutoResult', title: '«Запрос клиента» → «Завершить задание»', desc: 'При открытии задания «Запрос клиента» сам выбирает «Результат» = «Завершить задание». Срабатывает по клику, без постоянного опроса страницы; если результат уже выбран — не трогает' }
    ]
  },
  {
    group: '🔔 Интерфейс и оповещения',
    items: [
      { key: 'soundAlerts', title: 'Звуковые оповещения', desc: 'Звуковой сигнал при появлении новых событий и просрочек' },
      { key: 'browserNotifications', title: 'Всплывающие уведомления', desc: 'Системные пуш-уведомления браузера поверх окон' },
      { key: 'closeOnOutsideClick', title: 'Закрывать панели кликом мимо', desc: 'Сворачивать открытые панели уведомлений и звонков при клике по странице ТТМ' },
      { key: 'toolbarButtons', title: 'Кнопки 🔔/📞/⭐ в тулбаре ТТМ', desc: 'Показывать колокольчик, звонок, звёздочку и mute в шапке ТТМ (кнопка ⚙️ остаётся)' },
      { key: 'mrtgAutoLoad', defOff: true, title: 'Автозагрузка MRTG/Grafana', desc: 'Выключено: синие блоки терминации не вызывают MRTG/Grafana сами — кнопка «нет связи», клик подгружает терминацию. Включи — терминация грузится сама при открытии карточки (при стене авторизации — фоновые вкладки MRTG/Grafana)' },
      { key: 'edgeLauncher', title: 'Выезжающий язычок у края экрана', desc: '📞/🔔/⚙ у края экрана: наведи — выедет, клик по кнопке — откроется панель (повторный клик — закроет); наведение панели не открывает. Язычок перетаскивается вверх/вниз и к другому краю (двойной клик — сброс). Работает, даже если после обновления сайта кнопок в шапке нет' }
    ]
  },
  {
    group: '☁️ CloudPBX — проверка ВАТС',
    items: [
      { key: 'cloudPbxRelayWorker', defOff: true, title: 'Исполнитель релея (второй браузер)', desc: 'Этот браузер забирает проверки из релея (cloudpbx-relay.py) и выполняет их под своим логином менеджера. Включи во втором браузере (например Яндекс), где залогинен менеджер; в основном браузере не нужно' },
      { key: 'cloudPbxKeepTab', defOff: true, title: 'Оставлять вкладку менеджера', desc: 'Не закрывать созданную для проверки вкладку после чтения выдачи. По умолчанию вкладки скрытые (фокус не уходит) и закрываются сами; своя открытая вкладка не трогается' }
    ]
  }
];

function applyFeatureFlags(raw) {
  FEATURE_FLAGS = { ...DEFAULT_FEATURE_FLAGS, ...(raw && typeof raw === 'object' ? raw : {}) };
  if (!FEATURE_FLAGS.toolbarButtons) {
    document.querySelectorAll('.ttm-toolbar-bell-btn, .ttm-toolbar-call-btn, .ttm-fav-toolbar-btn, .ttm-mute-toolbar-btn, #plugin-interface-container').forEach(el => el.remove());
  } else if (typeof refreshToolbarButtons === 'function') {
    refreshToolbarButtons();
  }
  if (!FEATURE_FLAGS.edgeLauncher) {
    document.getElementById('ttm-edge-launcher')?.remove();
  } else if (typeof ensureEdgeLauncher === 'function') {
    ensureEdgeLauncher();
  }
  syncFeatureTogglesUI();
  if (typeof callsApplyLayout === 'function') callsApplyLayout();
  const spBtn = document.getElementById('cf-smart-paste');
  if (spBtn) spBtn.style.display = FEATURE_FLAGS.callsSmartPaste ? '' : 'none';
  if (!FEATURE_FLAGS.callsSmartPaste) document.getElementById('cf-paste-box')?.classList.remove('on');
  if (!FEATURE_FLAGS.callsPhoneMask) {
    document.querySelectorAll('#ttm-calls-panel .ttm-phone-ok').forEach(el => el.classList.remove('ttm-phone-ok'));
    document.querySelectorAll('#ttm-calls-panel .ttm-phone-check').forEach(el => { el.textContent = ''; });
  }
  if (FEATURE_FLAGS.callsCustomIssues === false) document.getElementById('cf-issue-editor')?.classList.remove('on');
  if (typeof callsRenderIssueChips === 'function') callsRenderIssueChips();
  if (typeof callsUpdateIssueSuggest === 'function') callsUpdateIssueSuggest();
  if (typeof callsCheckVipBadge === 'function') callsCheckVipBadge();
}

function saveFeatureFlag(key, value) {
  FEATURE_FLAGS[key] = !!value;
  chrome.storage.local.set({ featureFlags: { ...FEATURE_FLAGS } });
  applyFeatureFlags(FEATURE_FLAGS);
}

function syncFeatureTogglesUI() {
  const defOff = new Set(FEATURE_ITEMS_META.flatMap(g => g.items.filter(i => i.defOff).map(i => i.key)));
  document.querySelectorAll('.ttm-ff-checkbox[data-ff-key]').forEach(cb => {
    const key = cb.getAttribute('data-ff-key');
    cb.checked = defOff.has(key) ? FEATURE_FLAGS[key] === true : FEATURE_FLAGS[key] !== false;
    const badge = cb.closest('.ttm-ff-row')?.querySelector('.ttm-ff-state');
    if (badge) {
      badge.textContent = cb.checked ? 'ВКЛ' : 'ВЫКЛ';
      badge.classList.toggle('is-off', !cb.checked);
    }
  });
}

// Файловый движок релея (cpxFileHandle, cpxOp, цикл исполнителя) — в shared.js: он общий
// для панели ТТМ и страницы менеджера, второму браузеру вкладка ТТМ не нужна.

function renderFeatureTogglesInto(container) {
  if (!container) return;
  container.innerHTML = `
    <div class="ttm-ff-wrap">
      <div class="ttm-ff-top">
        <div class="ttm-ff-top-title">🎛️ Функции и автоматизация</div>
        <div class="ttm-ff-top-sub">Изменения применяются мгновенно и синхронизируются с настройками расширения</div>
      </div>
      ${FEATURE_ITEMS_META.map(sec => `
        <div class="ttm-ff-group">
          <div class="ttm-ff-group-title">${sec.group}</div>
          ${sec.items.map(item => {
            const on = item.defOff ? FEATURE_FLAGS[item.key] === true : FEATURE_FLAGS[item.key] !== false;
            return `
              <label class="ttm-ff-row">
                <div class="ttm-ff-info">
                  <div class="ttm-ff-name">${item.title} <span class="ttm-ff-state ${on ? '' : 'is-off'}">${on ? 'ВКЛ' : 'ВЫКЛ'}</span></div>
                  <div class="ttm-ff-desc">${item.desc}</div>
                </div>
                <span class="ttm-ff-switch">
                  <input type="checkbox" class="ttm-ff-checkbox" data-ff-key="${item.key}" ${on ? 'checked' : ''}>
                  <span class="ttm-ff-slider"></span>
                </span>
              </label>`;
          }).join('')}
        </div>
      `).join('')}
    </div>
  `;
  container.querySelectorAll('.ttm-ff-checkbox[data-ff-key]').forEach(cb => {
    cb.addEventListener('change', () => {
      saveFeatureFlag(cb.getAttribute('data-ff-key'), cb.checked);
    });
  });

  // Новогоднее оформление — отдельный флаг nyDecor ('on'/'off'), не булев featureFlags:
  // без флага действует сезон (1 дек — 15 янв), флаг перебивает сезон в обе стороны
  const nyRow = document.createElement('label');
  nyRow.className = 'ttm-ff-row';
  nyRow.innerHTML = `
    <div class="ttm-ff-info">
      <div class="ttm-ff-name">🎄 Новогоднее оформление <span class="ttm-ff-state" id="cf-ny-state"></span></div>
      <div class="ttm-ff-desc">Общий тумблер темы: снег, гирлянда, рамка, плашка и 🎄. По умолчанию — с 1 дек по 15 янв; переключатель перебивает сезон. Выключен — гаснет всё</div>
    </div>
    <span class="ttm-ff-switch"><input type="checkbox" id="cf-ny-decor"><span class="ttm-ff-slider"></span></span>`;
  container.querySelector('.ttm-ff-wrap').appendChild(nyRow);
  container.querySelector('#cf-ny-decor').addEventListener('change', (e) => chrome.storage.local.set({ nyDecor: e.target.checked ? 'on' : 'off' }));

  // Отдельные тумблеры функций темы: гасят только своё, мастер выключает всё
  const NY_SUB_ITEMS = [
    { key: 'nySnow', title: '❄ Снег', desc: 'Снежинки на странице ТТМ, в панели и окне «Звонки»' },
    { key: 'nyGarland', title: '💡 Гирлянда', desc: 'Гирлянда по шапке панели и окна «Звонки»' },
    { key: 'nyFrame', title: '💠 Неоновая рамка', desc: 'Рамка по краям страницы ТТМ и меню цвета 🎨' },
    { key: 'nyBanner', title: '📋 Плашка «До НГ»', desc: 'Белая плашка сверху с остатком дней до Нового года' }
  ];
  NY_SUB_ITEMS.forEach(it => {
    const row = document.createElement('label');
    row.className = 'ttm-ff-row';
    row.innerHTML = `
      <div class="ttm-ff-info">
        <div class="ttm-ff-name">${it.title} <span class="ttm-ff-state" id="cf-${it.key}-state"></span></div>
        <div class="ttm-ff-desc">${it.desc}</div>
      </div>
      <span class="ttm-ff-switch"><input type="checkbox" id="cf-${it.key}" data-ny-key="${it.key}"><span class="ttm-ff-slider"></span></span>`;
    container.querySelector('.ttm-ff-wrap').appendChild(row);
    row.querySelector('input').addEventListener('change', (e) => chrome.storage.local.set({ [it.key]: e.target.checked }));
  });

  // Интенсивность снега: ползунок 6–60 снежинок на слой (кап в callsNySnowCount)
  const snowRow = document.createElement('label');
  snowRow.className = 'ttm-ff-row';
  snowRow.innerHTML = `
    <div class="ttm-ff-info">
      <div class="ttm-ff-name">❄ Интенсивность снега <span class="ttm-ff-state" id="cf-ny-snow-val"></span></div>
      <div class="ttm-ff-desc">Снежинок на слой: от 6 до 60. Максимум ограничен, чтобы не грузить браузер</div>
    </div>
    <span style="display:flex;align-items:center;"><input type="range" id="cf-ny-snow" min="6" max="60" step="6" style="width:110px;"></span>`;
  container.querySelector('.ttm-ff-wrap').appendChild(snowRow);
  const snowRange = snowRow.querySelector('#cf-ny-snow');
  const snowVal = snowRow.querySelector('#cf-ny-snow-val');
  snowRange.addEventListener('input', () => { snowVal.textContent = snowRange.value; });
  snowRange.addEventListener('change', () => chrome.storage.local.set({ nySnowCount: callsNySnowCount(snowRange.value) }));

  // Адрес релея CloudPBX (cloudpbx-relay.py) — куда стучится проверка, если свой запрос не вышел
  const relayRow = document.createElement('label');
  relayRow.className = 'ttm-ff-row';
  relayRow.innerHTML = `
    <div class="ttm-ff-info">
      <div class="ttm-ff-name">☁️ Адрес релея CloudPBX</div>
      <div class="ttm-ff-desc">Для проверки во втором браузере: запусти cloudpbx-relay.py и включи там «Исполнитель релея». По умолчанию http://127.0.0.1:8767</div>
    </div>
    <span style="display:flex;align-items:center;"><input type="text" id="cf-cloudpbx-relay-url" style="width:170px;font-size:12px;" placeholder="http://127.0.0.1:8767"></span>`;
  container.querySelector('.ttm-ff-wrap').appendChild(relayRow);
  const relayInput = relayRow.querySelector('#cf-cloudpbx-relay-url');
  chrome.storage.local.get({ cloudPbxRelayUrl: 'http://127.0.0.1:8767' }, d => { relayInput.value = d.cloudPbxRelayUrl || ''; });
  relayInput.addEventListener('change', () => chrome.storage.local.set({ cloudPbxRelayUrl: relayInput.value.trim() || 'http://127.0.0.1:8767' }));

  // Через какой браузер проверять: список исполнителей, подключённых к релею (heartbeat).
  // «Авто» — любой подключённый; выбранный браузер хранится в cloudPbxBrowserTarget
  const browserRow = document.createElement('label');
  browserRow.className = 'ttm-ff-row';
  browserRow.innerHTML = `
    <div class="ttm-ff-info">
      <div class="ttm-ff-name">☁️ Браузер для проверки <span class="ttm-ff-state" id="cf-cloudpbx-workers-state"></span></div>
      <div class="ttm-ff-desc">Куда отдавать проверку, если в этом браузере нет логина менеджера. «Авто» — любой подключённый. Список обновляется при открытии настроек</div>
    </div>
    <span style="display:flex;align-items:center;"><select id="cf-cloudpbx-browser" style="width:170px;font-size:12px;"></select></span>`;
  container.querySelector('.ttm-ff-wrap').appendChild(browserRow);
  const browserSel = browserRow.querySelector('#cf-cloudpbx-browser');
  const workersState = browserRow.querySelector('#cf-cloudpbx-workers-state');
  const fillBrowsers = () => {
    chrome.runtime.sendMessage({ action: 'cloudPbxWorkers' }, (resp) => {
      const ws = (resp && resp.workers) || [];
      chrome.storage.local.get({ cloudPbxBrowserTarget: '' }, d => {
        const cur = d.cloudPbxBrowserTarget || '';
        const opts = ['<option value="">Авто (любой подключённый)</option>'];
        ws.forEach(w => opts.push(`<option value="${ttmEsc(w.name)}">${ttmEsc(w.name)}${w.online ? '' : ' (offline)'}</option>`));
        if (cur && !ws.some(w => w.name === cur)) opts.push(`<option value="${ttmEsc(cur)}">${ttmEsc(cur)} (не подключён)</option>`);
        browserSel.innerHTML = opts.join('');
        browserSel.value = cur;
        const online = ws.filter(w => w.online).map(w => w.name);
        workersState.textContent = online.length ? 'подключены: ' + online.join(', ') : 'нет подключённых';
        workersState.classList.toggle('is-off', !online.length);
      });
    });
  };
  browserSel.addEventListener('change', () => chrome.storage.local.set({ cloudPbxBrowserTarget: browserSel.value }));
  fillBrowsers();

  // Релей без скрипта: общий файл на диске. Первый браузер «Создать», второй «Открыть»
  // (showOpenFilePicker не просит перезаписать существующий файл). Python не нужен
  const fileRow = document.createElement('label');
  fileRow.className = 'ttm-ff-row';
  fileRow.innerHTML = `
    <div class="ttm-ff-info">
      <div class="ttm-ff-name">📁 Релей без скрипта (общий файл) <span class="ttm-ff-state" id="cf-cloudpbx-file-state"></span></div>
      <div class="ttm-ff-desc">Первый браузер: «Создать» файл (например на рабочем столе). Второй браузер: «Открыть» тот же файл — перезаписи не будет. Проверки ходят через файл, Python не нужен. ✕ — вернуться к скрипту</div>
    </div>
    <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
      <button type="button" class="ttm-calls-btn" id="cf-cloudpbx-file-new">🆕 Создать</button>
      <button type="button" class="ttm-calls-btn" id="cf-cloudpbx-file-open">📂 Открыть</button>
      <button type="button" class="ttm-calls-btn" id="cf-cloudpbx-file-perm" style="display:none;">Разрешить</button>
      <button type="button" class="ttm-calls-btn" id="cf-cloudpbx-file-clear" style="display:none;" title="Вернуться к релею-скрипту">✕</button>
    </span>`;
  container.querySelector('.ttm-ff-wrap').appendChild(fileRow);
  const fileState = fileRow.querySelector('#cf-cloudpbx-file-state');
  const permBtn = fileRow.querySelector('#cf-cloudpbx-file-perm');
  const clearBtn = fileRow.querySelector('#cf-cloudpbx-file-clear');
  const refreshFileState = async () => {
    if (!cpxFileHandle) await cpxLoadHandle();
    if (!cpxFileHandle) {
      fileState.textContent = 'режим: скрипт';
      fileState.classList.remove('is-off');
      permBtn.style.display = 'none'; clearBtn.style.display = 'none';
      return;
    }
    clearBtn.style.display = '';
    const perm = cpxFileHandle.queryPermission ? await cpxFileHandle.queryPermission({ mode: 'readwrite' }) : 'granted';
    if (perm === 'granted') {
      fileState.textContent = cpxFileHandle.name + ' · доступ есть';
      fileState.classList.remove('is-off');
      permBtn.style.display = 'none';
    } else {
      fileState.textContent = cpxFileHandle.name + ' · нужно разрешение';
      fileState.classList.add('is-off');
      permBtn.style.display = '';
    }
  };
  const noPicker = () => callsShowStatus('⚠️ Браузер не поддерживает выбор файла — используй cloudpbx-relay.py', 'err');
  fileRow.querySelector('#cf-cloudpbx-file-new').addEventListener('click', async () => {
    if (!window.showSaveFilePicker) return noPicker();
    try {
      const h = await window.showSaveFilePicker({
        suggestedName: 'cloudpbx-relay.json',
        types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }]
      });
      await cpxStoreHandle(h); // пустой новый файл заполнится сам при первой операции
      refreshFileState();
    } catch (e) { /* отмена — ничего не делаем */ }
  });
  fileRow.querySelector('#cf-cloudpbx-file-open').addEventListener('click', async () => {
    if (!window.showOpenFilePicker) return noPicker();
    try {
      const hs = await window.showOpenFilePicker({
        multiple: false,
        types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }]
      });
      if (hs && hs[0]) { await cpxStoreHandle(hs[0]); refreshFileState(); }
    } catch (e) { /* отмена — ничего не делаем */ }
  });
  permBtn.addEventListener('click', async () => {
    if (cpxFileHandle && cpxFileHandle.requestPermission) {
      await cpxFileHandle.requestPermission({ mode: 'readwrite' });
      refreshFileState();
    }
  });
  clearBtn.addEventListener('click', async () => { await cpxClearHandle(); refreshFileState(); });
  refreshFileState();
  callsNySyncSettings();
}

// Синхронизация тумблеров темы в настройках панели с storage (мастер + подфункции + интенсивность)
function callsNySyncSettings() {
  chrome.storage.local.get({ nyDecor: null, nySnow: true, nyGarland: true, nyFrame: true, nyBanner: true, nySnowCount: 18 }, (d) => {
    const on = callsNyEnabled(d.nyDecor);
    const master = document.getElementById('cf-ny-decor');
    if (master) master.checked = on;
    const st = document.getElementById('cf-ny-state');
    if (st) { st.textContent = on ? 'ВКЛ' : 'ВЫКЛ'; st.classList.toggle('is-off', !on); }
    ['nySnow', 'nyGarland', 'nyFrame', 'nyBanner'].forEach(k => {
      const cb = document.getElementById('cf-' + k);
      const badge = document.getElementById('cf-' + k + '-state');
      const v = d[k] !== false;
      if (cb) cb.checked = v;
      if (badge) { badge.textContent = v ? 'ВКЛ' : 'ВЫКЛ'; badge.classList.toggle('is-off', !v); }
    });
    const n = callsNySnowCount(d.nySnowCount);
    const r = document.getElementById('cf-ny-snow');
    const val = document.getElementById('cf-ny-snow-val');
    if (r) r.value = n;
    if (val) val.textContent = n;
  });
}

// Снег/гирлянда/🎄 в панели «Звонки»: мастер nyDecor + подтумблеры nySnow/nyGarland
function callsApplyNyDecor() {
  const panel = document.getElementById('ttm-calls-panel');
  if (!panel) return;
  chrome.storage.local.get({ nyDecor: null, nySnowCount: 18, nySnow: true, nyGarland: true }, (d) => {
    const on = callsNyEnabled(d.nyDecor);
    const header = panel.querySelector('.ttm-calls-header');
    callsNyApply(panel, header, { on, count: d.nySnowCount, snow: d.nySnow, garland: d.nyGarland });
    const icon = panel.querySelector('.ttm-calls-title-icon');
    if (icon) icon.textContent = on ? '🎄' : '📞';
    if (header) header.title = (on ? callsNyGreeting() + ' ' : '') + 'Перетащите за шапку (двойной клик — сбросить позицию)';
  });
}
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (changes.nyNeonColor) ttmNySetColor(changes.nyNeonColor.newValue || '#00e5ff');
  // мастер и подтумблеры и интенсивность: пересобираем панель и страницу
  // (открытое меню 🎨 сохраняем), синхронизируем тумблеры в настройках
  if (changes.nyDecor || changes.nySnow || changes.nyGarland || changes.nyFrame || changes.nyBanner || changes.nySnowCount) {
    callsApplyNyDecor();
    ttmNyPageDecor(true);
    callsNySyncSettings();
  }
  if (changes.nyBannerUp) {
    const b = document.getElementById('ttm-ny-banner');
    const h = b && b.querySelector('.ttm-ny-banner-handle');
    if (b && h) {
      const up = !!changes.nyBannerUp.newValue;
      b.classList.toggle('up', up);
      h.textContent = up ? '▼' : '▲';
    }
  }
});

// ============ Снег, неоновая рамка и плашка «До НГ» поверх всего ТТМ (лёгкие) ============
// Рамка — fixed border+glow по всем сторонам, цвет из меню 🎨 (nyNeonColor);
// подтумблеры nySnow/nyGarland/nyFrame/nyBanner гасят только своё, мастер nyDecor — всё;
// без интервалов и опросов DOM: всё анимируется compositor'ом
const TTM_NY_NEON = ['#00e5ff', '#ff2d95', '#39ff6a', '#ffb300', '#b26bff', '#ff5b5b', '#5b9bff', '#f5f7fa'];
// Плашка «До Нового года осталось N дней»: дни меняются раз в сутки, поэтому
// пересчитываем при возврате во вкладку, а не интервалом
function ttmNyBannerUpdate() {
  const el = document.getElementById('ttm-ny-banner-text');
  if (!el) return;
  const t = callsNyDaysText();
  if (el.textContent !== t) el.textContent = t;
}
window.addEventListener('focus', ttmNyBannerUpdate);
document.addEventListener('visibilitychange', ttmNyBannerUpdate);
function ttmNySetColor(hex) {
  const f = document.getElementById('ttm-ny-frame');
  if (f) {
    f.style.borderColor = hex;
    f.style.boxShadow = '0 0 12px ' + hex + ', inset 0 0 12px ' + hex;
  }
  document.querySelectorAll('#ttm-ny-color-menu button').forEach(b => b.classList.toggle('sel', b.getAttribute('data-c') === hex));
}
function ttmNyPageDecor(preserveMenuOpen) {
  const old = document.getElementById('ttm-ny-page');
  const wasOpen = !!(preserveMenuOpen && old && old.querySelector('#ttm-ny-color-menu.open'));
  if (old) old.remove();
  if (!IS_TOP_FRAME || !isTtmSite()) return;
  chrome.storage.local.get({ nyDecor: null, nyNeonColor: '#00e5ff', nyBannerUp: false, nySnowCount: 18, nySnow: true, nyGarland: true, nyFrame: true, nyBanner: true }, (d) => {
    if (!callsNyEnabled(d.nyDecor) || document.getElementById('ttm-ny-page')) return;
    const snowN = callsNySnowCount(d.nySnowCount);
    const host = document.createElement('div');
    host.id = 'ttm-ny-page';
    host.innerHTML = `
      ${d.nyFrame !== false ? '<div id="ttm-ny-frame"></div>' : ''}
      ${d.nyBanner !== false ? `<div id="ttm-ny-banner"${d.nyBannerUp ? ' class="up"' : ''}>
        <div class="ttm-ny-banner-card"><span class="ttm-ny-flake">❄</span><span id="ttm-ny-banner-text">${callsNyDaysText()}</span></div>
        <button type="button" class="ttm-ny-banner-handle" title="Свернуть/развернуть плашку">${d.nyBannerUp ? '▼' : '▲'}</button>
      </div>` : ''}
      <button type="button" id="ttm-ny-color-btn" title="Настройки новогодней темы: цвет, снег, функции">🎨</button>
      <div id="ttm-ny-color-menu">
        ${d.nyFrame !== false ? TTM_NY_NEON.map(c => `<button type="button" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('') : ''}
        ${d.nySnow !== false ? `<label class="ttm-ny-snow-row">❄<input type="range" id="ttm-ny-snow-range" min="6" max="60" step="6" value="${snowN}" title="Снежинок на слой (6–60)"><b id="ttm-ny-snow-val">${snowN}</b></label>` : ''}
        <label class="ttm-ny-opt"><input type="checkbox" data-ny-key="nySnow" ${d.nySnow !== false ? 'checked' : ''}> Снег</label>
        <label class="ttm-ny-opt"><input type="checkbox" data-ny-key="nyGarland" ${d.nyGarland !== false ? 'checked' : ''}> Гирлянда в «Звонках»</label>
        <label class="ttm-ny-opt"><input type="checkbox" data-ny-key="nyFrame" ${d.nyFrame !== false ? 'checked' : ''}> Неоновая рамка</label>
        <label class="ttm-ny-opt"><input type="checkbox" data-ny-key="nyBanner" ${d.nyBanner !== false ? 'checked' : ''}> Плашка «До НГ»</label>
      </div>`;
    document.body.appendChild(host);
    callsNyApply(host, null, { on: true, fixed: true, count: snowN, snow: d.nySnow });
    ttmNySetColor(d.nyNeonColor || '#00e5ff');
    const snowRange = host.querySelector('#ttm-ny-snow-range');
    const snowVal = host.querySelector('#ttm-ny-snow-val');
    if (snowRange) {
      snowRange.addEventListener('input', () => { snowVal.textContent = snowRange.value; });
      snowRange.addEventListener('change', () => chrome.storage.local.set({ nySnowCount: callsNySnowCount(snowRange.value) }));
    }
    const banner = host.querySelector('#ttm-ny-banner');
    const handle = host.querySelector('.ttm-ny-banner-handle');
    if (banner && handle) {
      handle.addEventListener('click', () => {
        const up = !banner.classList.contains('up');
        banner.classList.toggle('up', up);
        handle.textContent = up ? '▼' : '▲';
        chrome.storage.local.set({ nyBannerUp: up });
      });
    }
    const menu = host.querySelector('#ttm-ny-color-menu');
    host.querySelector('#ttm-ny-color-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      menu.classList.toggle('open');
    });
    menu.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-c]');
      if (!b) return;
      e.stopPropagation();
      chrome.storage.local.set({ nyNeonColor: b.getAttribute('data-c') });
    });
    menu.querySelectorAll('input[data-ny-key]').forEach(cb => {
      cb.addEventListener('change', () => chrome.storage.local.set({ [cb.getAttribute('data-ny-key')]: cb.checked }));
    });
    if (wasOpen) menu.classList.add('open');
  });
}
// клик мимо меню закрывает его; слушатель один на страницу, не на каждый рендер
document.addEventListener('click', (e) => {
  const menu = document.getElementById('ttm-ny-color-menu');
  if (menu && !e.target.closest('#ttm-ny-color-menu') && !e.target.closest('#ttm-ny-color-btn')) menu.classList.remove('open');
});
ttmNyPageDecor();

if (isTtmSite()) {
  try {
    chrome.storage.local.get({
      featureFlags: DEFAULT_FEATURE_FLAGS,
      soundVolume: 0.3,
      soundStyle: 'classic',
      autoCuratorName: 'Панченко',
      autoCuratorUnit: 'НТП КЕУЗК',
      departurePhone: '+7-800-181-18-44',
      departureExt: '0000',
      departureCurator: ''
    }, (d) => {
      applyFeatureFlags(d.featureFlags);
      if (typeof d.soundVolume === 'number' && !isNaN(d.soundVolume)) SOUND_VOLUME = Math.max(0.05, Math.min(1, d.soundVolume));
      if (d.soundStyle) SOUND_STYLE = d.soundStyle;
      if (typeof d.autoCuratorName === 'string' && d.autoCuratorName.trim()) AUTO_CURATOR_NAME = d.autoCuratorName.trim();
      if (typeof d.autoCuratorUnit === 'string' && d.autoCuratorUnit.trim()) AUTO_CURATOR_UNIT = d.autoCuratorUnit.trim();
      if (typeof d.departurePhone === 'string' && d.departurePhone.trim()) DEPARTURE_PHONE = d.departurePhone.trim();
      if (typeof d.departureExt === 'string') DEPARTURE_EXT = d.departureExt.trim();
      if (typeof d.departureCurator === 'string') DEPARTURE_CURATOR = d.departureCurator.trim();
    });
  } catch (e) {}
}

let isReadyToNotify = false;
setTimeout(() => { isReadyToNotify = true; console.log("[TTM Content] ✅ Уведомления активированы"); }, 10000);

// КРИТИЧНО: без проверки isTtmSite() это спрашивало бы разрешение на уведомления
// от лица ЛЮБОГО открытого сайта (content_scripts матчит все http(s)-страницы) —
// пользователь мог увидеть системный запрос "example.com хочет присылать уведомления"
// на сайте, вообще не связанном с ТТМ
if (IS_TOP_FRAME && isTtmSite() && Notification.permission === "default") {
  Notification.requestPermission();
}

let lastContentRenderAt = Date.now(); // время последнего реального обновления DOM ТТМ на этой вкладке

// Один AudioContext на всю вкладку: раньше каждый сигнал создавал новый и не закрывал его —
// живые контексты держат аудиотред и буферы, GC их не собирает, и память вкладки росла с каждым звонком
let ttmSharedAudioCtx = null;

function playAlertSound(urgent, opts = {}) {
  if (!opts.force && !FEATURE_FLAGS.soundAlerts) return false;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return false;
    if (!ttmSharedAudioCtx || ttmSharedAudioCtx.state === 'closed') ttmSharedAudioCtx = new AudioContextClass();
    const audioContext = ttmSharedAudioCtx;
    if (audioContext.state === 'suspended') {
      if (opts.force) {
        audioContext.resume().catch(() => {});
      } else {
        console.log("[TTM Content] 🔇 Звук заблокирован политикой браузера. Нужен клик по странице.");
        return false;
      }
    }

    const vol = Math.max(0.02, Math.min(1, typeof opts.volume === 'number' ? opts.volume : SOUND_VOLUME));
    const style = opts.style || SOUND_STYLE || 'classic';

    const tone = (freq, startOffset, duration = 0.45, wave = 'sine', gainMult = 1) => {
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      osc.connect(gain);
      gain.connect(audioContext.destination);
      osc.frequency.value = freq;
      osc.type = wave;
      const start = audioContext.currentTime + startOffset;
      const peak = Math.max(0.015, Math.min(1, vol * gainMult));
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.005, start + duration);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    };

    if (style === 'soft') {
      if (urgent) {
        tone(659.25, 0, 0.3, 'triangle', 0.9);
        tone(880, 0.14, 0.35, 'triangle', 1);
        tone(1046.5, 0.28, 0.45, 'triangle', 1);
      } else {
        tone(523.25, 0, 0.35, 'triangle', 0.85);
        tone(659.25, 0.14, 0.45, 'triangle', 0.9);
      }
    } else if (style === 'chime') {
      if (urgent) {
        tone(1046.5, 0, 0.35, 'sine', 0.9);
        tone(1567.98, 0.06, 0.4, 'sine', 0.65);
        tone(1046.5, 0.26, 0.35, 'sine', 0.9);
        tone(1567.98, 0.32, 0.45, 'sine', 0.7);
      } else {
        tone(880, 0, 0.4, 'sine', 0.85);
        tone(1318.5, 0.08, 0.5, 'sine', 0.65);
      }
    } else {
      // classic
      if (urgent) {
        tone(1300, 0, 0.45, 'sine', 1);
        tone(1300, 0.24, 0.45, 'sine', 1);
      } else {
        tone(800, 0, 0.48, 'sine', 1);
      }
    }

    console.log(`[TTM Content] 🔔 Звуковой сигнал воспроизведён (${style}, vol=${Math.round(vol * 100)}%${urgent ? ', VIP' : ''})`);
    return true;
  } catch (err) {
    console.error("[TTM Content] ❌ Ошибка воспроизведения звука:", err);
    return false;
  }
}

// ============ Плавающая кнопка + панель-журнал изменений ============
// Новая архитектура: расширение больше не хранит "текущий снимок" всех тикетов.
// Вместо этого хранится ЖУРНАЛ ИЗМЕНЕНИЙ (кто во что перешёл) — компактно и без дашборда.

// ============ Перетаскивание панелей за шапку (с сохранением позиции) + закрепление 📌 ============
// dockBtn (опционально) — док-режим: панель прикрепляется к левому/правому краю экрана на всю
// высоту поверх страницы (контент ТТМ не сдвигается). Включается кнопкой или перетаскиванием
// к краю экрана; состояние запоминается между перезагрузками
function setupPanelDragAndPin(panel, handle, pinBtn, key, dockBtn) {
  if (!panel || !handle) return;

  let dockSide = null;

  const saveDock = (side) => {
    chrome.storage.local.get({ panelDock: {} }, (d) => {
      const map = { ...(d.panelDock || {}) };
      if (side) map[key] = side; else delete map[key];
      chrome.storage.local.set({ panelDock: map });
    });
  };

  const updateDockBtn = () => {
    if (!dockBtn) return;
    dockBtn.classList.toggle('docked', !!dockSide);
    dockBtn.title = dockSide
      ? 'Открепить от края экрана (вернуть плавающую панель)'
      : 'Док-режим: прикрепить к краю экрана на всю высоту (или просто перетащи панель к краю)';
  };

  const clearDockStyles = () => {
    panel.classList.remove('ttm-panel-docked');
    panel.style.height = '';
    panel.style.maxHeight = '';
    panel.style.borderRadius = '';
    panel.style.bottom = '';
  };

  const applyDock = (side, save = true, restorePos = true) => {
    dockSide = side || null;
    if (dockSide) {
      panel.classList.add('ttm-panel-docked');
      panel.style.top = '0';
      panel.style.bottom = '0';
      panel.style.height = '100vh';
      panel.style.maxHeight = 'none';
      panel.style.borderRadius = '0';
      panel.style.left = dockSide === 'left' ? '0' : 'auto';
      panel.style.right = dockSide === 'right' ? '0' : 'auto';
    } else {
      clearDockStyles();
      if (restorePos) {
        chrome.storage.local.get({ panelPositions: {} }, (d) => {
          const pos = d.panelPositions && d.panelPositions[key];
          if (pos) applyPos(pos);
          else { panel.style.left = ''; panel.style.top = ''; panel.style.right = ''; panel.style.bottom = ''; }
        });
      }
    }
    updateDockBtn();
    if (save) saveDock(dockSide);
  };

  if (dockBtn) {
    dockBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      applyDock(dockSide ? null : 'right');
    });
  }

  const clampPos = (left, top) => {
    const w = panel.offsetWidth || 460;
    const h = Math.min(panel.offsetHeight || 400, 140);
    const maxL = Math.max(8, window.innerWidth - w - 8);
    const maxT = Math.max(8, window.innerHeight - h - 8);
    return {
      left: Math.min(maxL, Math.max(8, Math.round(left))),
      top: Math.min(maxT, Math.max(8, Math.round(top)))
    };
  };

  const applyPos = (pos) => {
    if (!pos || typeof pos.left !== 'number' || typeof pos.top !== 'number') return;
    const c = clampPos(pos.left, pos.top);
    panel.style.left = c.left + 'px';
    panel.style.top = c.top + 'px';
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
  };

  const resetPos = () => {
    panel.style.left = '';
    panel.style.top = '';
    panel.style.right = '';
    panel.style.bottom = '';
    chrome.storage.local.get({ panelPositions: {} }, (d) => {
      const map = { ...(d.panelPositions || {}) };
      delete map[key];
      chrome.storage.local.set({ panelPositions: map });
    });
  };

  // Восстанавливаем сохранённую позицию, состояние закрепления и док-режим
  chrome.storage.local.get({ panelPositions: {}, pinnedPanels: {}, panelDock: {} }, (d) => {
    if (d.panelPositions && d.panelPositions[key]) applyPos(d.panelPositions[key]);
    const isPinned = !!(d.pinnedPanels && d.pinnedPanels[key]);
    panel.dataset.pinned = isPinned ? '1' : '0';
    if (pinBtn) {
      pinBtn.classList.toggle('pinned', isPinned);
      pinBtn.title = isPinned ? 'Открепить панель (снова будет закрываться кликом мимо)' : 'Закрепить панель поверх ТТМ (не закрывать кликом мимо)';
    }
    if (dockBtn && d.panelDock && d.panelDock[key]) applyDock(d.panelDock[key], false);
  });

  if (pinBtn) {
    pinBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = panel.dataset.pinned !== '1';
      panel.dataset.pinned = next ? '1' : '0';
      pinBtn.classList.toggle('pinned', next);
      pinBtn.title = next ? 'Открепить панель (снова будет закрываться кликом мимо)' : 'Закрепить панель поверх ТТМ (не закрывать кликом мимо)';
      chrome.storage.local.get({ pinnedPanels: {} }, (d) => {
        const map = { ...(d.pinnedPanels || {}), [key]: next };
        chrome.storage.local.set({ pinnedPanels: map });
      });
    });
  }

  // Двойной клик по шапке возвращает панель в исходный угол (и снимает док-режим)
  handle.addEventListener('dblclick', (e) => {
    if (e.target.closest('button, input, select, textarea, a, label')) return;
    if (dockSide) applyDock(null, true, false);
    resetPos();
  });

  let dragging = false;
  let startX = 0, startY = 0, origLeft = 0, origTop = 0;

  handle.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('button, input, select, textarea, a, label')) return;
    const rect = panel.getBoundingClientRect();
    if (dockSide) {
      // Тянем из дока — открепляем, панель остаётся под курсором и едет за ним
      dockSide = null;
      clearDockStyles();
      updateDockBtn();
      saveDock(null);
    }
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    origLeft = rect.left;
    origTop = rect.top;
    panel.classList.add('ttm-panel-dragging');
    panel.style.left = rect.left + 'px';
    panel.style.top = rect.top + 'px';
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const c = clampPos(origLeft + (e.clientX - startX), origTop + (e.clientY - startY));
    panel.style.left = c.left + 'px';
    panel.style.top = c.top + 'px';
  });

  document.addEventListener('mouseup', (e) => {
    if (!dragging) return;
    dragging = false;
    panel.classList.remove('ttm-panel-dragging');
    // Бросили у края экрана — прилипает доком к этому краю
    if (dockBtn) {
      const edge = 28;
      if (e.clientX <= edge) { applyDock('left'); return; }
      if (e.clientX >= window.innerWidth - edge) { applyDock('right'); return; }
    }
    const left = parseInt(panel.style.left, 10);
    const top = parseInt(panel.style.top, 10);
    if (!isNaN(left) && !isNaN(top)) {
      chrome.storage.local.get({ panelPositions: {} }, (d) => {
        const map = { ...(d.panelPositions || {}), [key]: { left, top } };
        chrome.storage.local.set({ panelPositions: map });
      });
    }
  });

  window.addEventListener('resize', () => {
    if (dockSide) return; // док и так привязан к краю и растянут по высоте
    if (panel.style.left && panel.style.top) {
      applyPos({ left: parseInt(panel.style.left, 10), top: parseInt(panel.style.top, 10) });
    }
  });
}

function createPanel() {
  if (document.getElementById('ttm-float-panel')) return;
  const style = document.createElement('style');
  style.textContent = `
    #ttm-float-panel{
      position:fixed;bottom:24px;right:24px;width:560px;max-width:calc(100vw - 32px);max-height:76vh;
      background:rgba(31,35,41, 0.96);
      
      border-radius:12px;
      box-shadow:0 24px 64px rgba(0,0,0,0.68), 0 0 0 1px rgba(255,255,255,0.08), inset 0 1px 0 rgba(255,255,255,0.08);
      z-index:999998;display:none;flex-direction:column;overflow:hidden;border:none;
      font-family:'Inter','Segoe UI','Roboto',system-ui,-apple-system,sans-serif;
      animation:ttm-slide-in 0.26s cubic-bezier(0.16, 1, 0.3, 1);
    }
    #ttm-float-panel.active{display:flex !important;visibility:visible !important;opacity:1 !important;}
    @keyframes ttm-slide-in{from{opacity:0;transform:translateY(18px) scale(0.97)}to{opacity:1;transform:translateY(0) scale(1)}}
    .ttm-panel-header{
      background:rgba(91,141,239,0.12);
      padding:12px 14px;display:flex;justify-content:space-between;align-items:center;gap:12px;
      border-bottom:1px solid rgba(255,255,255,0.08);flex-shrink:0;position:relative;
    }
    .ttm-header-right{display:flex;align-items:center;gap:6px;flex-shrink:0}
    .ttm-panel-title{
      color:#f8fafc;font-size:14.5px;font-weight:700;letter-spacing:-0.01em;
      display:flex;align-items:center;gap:9px;min-width:0;
    }
    .ttm-panel-title-stack{display:flex;flex-direction:column;gap:2px;min-width:0}
    .ttm-panel-title-row{display:flex;align-items:center;gap:7px;white-space:nowrap;line-height:1.15}
    .ttm-last-update{
      font-size:10.5px;font-weight:500;color:rgba(148,163,184,0.82);font-variant-numeric:tabular-nums;
      white-space:nowrap;line-height:1.1;
    }
    .ttm-last-update:empty{display:none}
    .ttm-panel-title-badge{
      display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:10px;
      background:rgba(91,141,239,0.28);
      border:1px solid rgba(142,174,243,0.4);box-shadow:none;font-size:14px;flex-shrink:0;
    }
    .ttm-status-dot{
      width:8px;height:8px;background:#5b8def;border-radius:50%;
      box-shadow:0 0 0 3px rgba(255,255,255,0.08);
      flex-shrink:0;
    }
    .ttm-status-dot.ttm-live{background:#5aa977;box-shadow:0 0 0 3px rgba(255,255,255,0.08);}
    .ttm-status-dot.ttm-bg-only{background:#c9a24a;box-shadow:0 0 0 3px rgba(255,255,255,0.08);animation:none}
    @keyframes ttm-pulse-dot{0%,100%{opacity:1;transform:scale(1)}50%{opacity:0.55;transform:scale(0.88)}}
    .ttm-panel-actions{display:flex;align-items:center;gap:5px;flex-shrink:0}
    .ttm-btn-refresh,.ttm-btn-clear,.ttm-btn-close,.ttm-btn-markall,.ttm-btn-important,.ttm-btn-hideread,.ttm-btn-settings{
      background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);color:#e2e8f0;
      width:28px;height:28px;border-radius:8px;cursor:pointer;font-size:13px;padding:0;
      display:flex;align-items:center;justify-content:center;flex-shrink:0;
      transition:background 0.16s ease,border-color 0.16s ease,color 0.16s ease,box-shadow 0.16s ease,transform 0.16s ease;
    }
    .ttm-btn-refresh:hover,.ttm-btn-markall:hover,.ttm-btn-clear:hover{
      background:rgba(91,141,239,0.22);border-color:rgba(142,174,243,0.55);color:#fff;
      box-shadow:none;
    }
    .ttm-btn-important{color:#d4b062;border-color:rgba(212,176,98,0.28);}
    .ttm-btn-important.active{
      background:#c9a24a;border-color:#d4b062;color:#0f172a;
      box-shadow:none;
    }
    .ttm-btn-important:hover{
      background:#c9a24a;border-color:#d4b062;color:#0f172a;
      box-shadow:none;
    }
    .ttm-btn-hideread.active{
      background:rgba(148,163,184,0.24);border-color:rgba(203,213,225,0.45);color:#fff;
    }
    .ttm-btn-hideread:hover{
      background:rgba(148,163,184,0.32);border-color:rgba(203,213,225,0.55);color:#fff;
      
    }
    .ttm-btn-close{color:#e0a0a0;border-color:rgba(212,107,107,0.25);}
    .ttm-btn-close:hover{
      background:#c95656;border-color:#c95656;color:#fff;
      box-shadow:none;
    }
    .ttm-btn-refresh.rotating{animation:ttm-rotate 0.85s linear infinite}
    .ttm-btn-refresh.cooldown{opacity:0.35;cursor:not-allowed;transform:none !important}
    @keyframes ttm-rotate{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
    .ttm-panel-content{padding:12px 14px;overflow-y:auto;flex:1;min-height:0;display:flex;flex-direction:column;gap:10px}
    .ttm-panel-content::-webkit-scrollbar{width:6px}
    .ttm-panel-content::-webkit-scrollbar-track{background:transparent}
    .ttm-panel-content::-webkit-scrollbar-thumb{background:rgba(91,141,239,0.3);border-radius:999px}
    .ttm-panel-content::-webkit-scrollbar-thumb:hover{background:rgba(91,141,239,0.55)}
    .ttm-empty{
      text-align:center;color:rgba(148,163,184,0.75);padding:44px 20px;font-size:13px;
      background:rgba(255,255,255,0.02);border:1px dashed rgba(255,255,255,0.08);border-radius:14px;
    }
    .ttm-ticket-group{
      background:rgba(38,43,51,0.85);
      border:1px solid rgba(255,255,255,0.08);border-left:3px solid #5b8def;
      border-radius:12px;overflow:hidden;flex-shrink:0;
      box-shadow:0 4px 16px rgba(0,0,0,0.25);transition:border-color 0.2s ease,box-shadow 0.2s ease;
    }
    .ttm-ticket-group:hover{border-color:rgba(142,174,243,0.35);box-shadow:0 8px 24px rgba(0,0,0,0.35);}
    .ttm-group-header{
      display:flex;align-items:center;gap:8px;padding:10px 12px;cursor:pointer;
      background:rgba(255,255,255,0.03);border-bottom:1px solid rgba(255,255,255,0.06);
      transition:background 0.15s ease;flex-wrap:wrap;
    }
    .ttm-group-header:hover{background:rgba(91,141,239,0.1)}
    .ttm-group-count{
      font-size:11px;font-weight:600;color:#cbd5e1;background:rgba(255,255,255,0.08);
      padding:2px 9px;border-radius:999px;white-space:nowrap;border:1px solid rgba(255,255,255,0.08);
    }
    .ttm-group-timeline{display:flex;flex-direction:column}
    .ttm-timeline-item{display:flex;gap:10px;padding:10px 12px;transition:background 0.15s ease;flex-shrink:0;cursor:pointer}
    .ttm-timeline-item:hover{background:rgba(91,141,239,0.1)}
    .ttm-timeline-item:not(:last-child){border-bottom:1px dashed rgba(255,255,255,0.07)}
    .ttm-timeline-dot{width:9px;height:9px;border-radius:50%;margin-top:5px;flex-shrink:0;box-shadow:0 0 0 3px rgba(255,255,255,0.08)}
    .ttm-timeline-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
    .ttm-timeline-top{display:flex;align-items:center;gap:8px}
    .ttm-read-dot{display:inline-block;margin-right:6px;opacity:0.75}
    .ttm-timeline-item.ttm-read{opacity:0.5}
    .ttm-timeline-item.ttm-read:hover{opacity:0.88}
    .ttm-change-link{
      font-weight:700;font-family:'JetBrains Mono','Fira Code','Courier New',monospace;
      font-size:14px;color:#8eaef3;text-decoration:none;letter-spacing:0.02em;
    }
    .ttm-change-link:hover{color:#d6e2fb;text-decoration:underline}
    .ttm-change-time{margin-left:auto;font-size:11px;color:rgba(148,163,184,0.75);font-family:'JetBrains Mono','Courier New',monospace;white-space:nowrap}
    .ttm-change-text{font-size:13px;color:rgba(241,245,249,0.9);line-height:1.45;word-break:break-word}
    .ttm-badge-vip{background:#c9a24a;color:#0f172a;font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;white-space:nowrap;box-shadow:none}
    .ttm-badge-critical{background:rgba(201,86,86,0.18);color:#d46b6b;font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;white-space:nowrap;border:1px solid rgba(201,86,86,0.35)}
    .ttm-badge-ola{background:rgba(201,86,86,0.22);color:#e0a0a0;font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;white-space:nowrap;border:1px solid rgba(201,86,86,0.45)}
    .ttm-badge-org{background:rgba(183,122,152,0.15);color:#c48aa8;font-size:10px;font-weight:600;padding:2px 8px;border-radius:999px;white-space:nowrap;border:1px solid rgba(183,122,152,0.3)}
    .ttm-badge-verified{background:rgba(90,169,119,0.14);color:#7cbf95;font-size:10px;font-weight:600;padding:2px 8px;border-radius:999px;white-space:nowrap;border:1px solid rgba(90,169,119,0.3)}
    .ttm-badge-stale{background:rgba(201,162,74,0.16);color:#d4b062;font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;white-space:nowrap;border:1px solid rgba(201,162,74,0.38)}
    .ttm-change-category{font-size:10px;font-weight:700;padding:3px 9px;border-radius:999px;border:1px solid;white-space:nowrap;letter-spacing:0.3px}
    .ttm-fav-toolbar-btn mat-icon{transition:all 0.2s ease}
    .ttm-fav-toolbar-btn.ttm-fav-active mat-icon{color:#d4b062 !important;}
    .ttm-mute-toolbar-btn.ttm-mute-active mat-icon{color:#d46b6b !important;}
    .ttm-toolbar-bell-btn,.ttm-toolbar-call-btn,.ttm-toolbar-settings-btn{
      position:relative;display:inline-flex;align-items:center;border-radius:10px;
      transition:all 0.2s cubic-bezier(0.16,1,0.3,1);
    }
    .ttm-toolbar-bell-btn:hover{background:rgba(91,141,239,0.16);box-shadow:none;}
    .ttm-toolbar-call-btn:hover{background:rgba(90,169,119,0.16);box-shadow:none;}
    .ttm-toolbar-settings-btn:hover{background:rgba(91,141,239,0.16);box-shadow:none;}
    .ttm-toolbar-settings-btn:hover mat-icon{transform:rotate(45deg)}
    .ttm-toolbar-bell-btn mat-icon{color:#8eaef3 !important;}
    .ttm-toolbar-call-btn mat-icon{color:#7cbf95 !important;}
    .ttm-toolbar-settings-btn mat-icon{color:#5b8def !important;transition:transform 0.28s cubic-bezier(0.16,1,0.3,1)}
    #ttm-settings-panel{
      position:fixed;top:56px;right:24px;width:470px;max-width:calc(100vw - 32px);max-height:84vh;
      background:rgba(31,35,41,0.97);
      
      border-radius:12px;
      box-shadow:0 26px 70px rgba(0,0,0,0.72), 0 0 0 1px rgba(255,255,255,0.08), inset 0 1px 0 rgba(255,255,255,0.09);
      z-index:999999;display:flex;flex-direction:column;overflow:hidden;border:none;
      font-family:'Inter','Segoe UI','Roboto',system-ui,-apple-system,sans-serif;color:#f1f5f9;
      opacity:0;visibility:hidden;pointer-events:none;transform:translateY(-12px) scale(0.96);
      transition:opacity 0.22s cubic-bezier(0.16,1,0.3,1),transform 0.24s cubic-bezier(0.16,1,0.3,1),visibility 0.22s;
    }
    #ttm-settings-panel.active{opacity:1 !important;visibility:visible !important;pointer-events:auto !important;transform:translateY(0) scale(1) !important;}
    .ttm-sp-header{
      background:rgba(91,141,239,0.14);
      padding:13px 16px;display:flex;justify-content:space-between;align-items:center;gap:10px;
      border-bottom:1px solid rgba(255,255,255,0.08);flex-shrink:0;
    }
    .ttm-sp-title{display:flex;align-items:center;gap:9px;font-size:15px;font-weight:700;color:#f8fafc}
    .ttm-sp-title-icon{
      display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9px;
      background:rgba(91,141,239,0.28);
      border:1px solid rgba(91,141,239,0.45);box-shadow:none;font-size:14px;
    }
    .ttm-sp-reset{
      background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);color:#cbd5e1;
      border-radius:8px;padding:5px 9px;font-size:11px;font-weight:600;cursor:pointer;transition:all 0.16s ease;
    }
    .ttm-sp-reset:hover{background:rgba(91,141,239,0.2);border-color:rgba(91,141,239,0.5);color:#fff}
    .ttm-sp-body{padding:12px 14px 16px;overflow-y:auto;flex:1;min-height:0;display:flex;flex-direction:column;gap:10px}
    .ttm-sp-body::-webkit-scrollbar{width:6px}
    .ttm-sp-body::-webkit-scrollbar-track{background:transparent}
    .ttm-sp-body::-webkit-scrollbar-thumb{background:rgba(91,141,239,0.32);border-radius:999px}
    .ttm-toolbar-bell-badge{
      position:absolute;top:2px;right:2px;background:#c95656;color:#fff;
      font-size:9px;font-weight:700;min-width:15px;height:15px;border-radius:999px;display:none;
      align-items:center;justify-content:center;padding:0 4px;pointer-events:none;
      box-shadow:none;font-family:'Inter','Roboto',sans-serif;
    }
    .ttm-toolbar-live-dot{
      position:absolute;bottom:4px;right:4px;width:8px;height:8px;border-radius:50%;
      background:#c9a24a;border:1.5px solid #0f172a;pointer-events:none;
    }
    .ttm-toolbar-live-dot.ttm-live{background:#5aa977;box-shadow:none}
    .ttm-group-star{cursor:pointer;font-size:16px;line-height:1;opacity:0.6;transition:all 0.15s ease;flex-shrink:0}
    .ttm-group-star:hover{opacity:1;}
    .ttm-group-star.active{opacity:1;color:#d4b062;}
    .ttm-group-mute{cursor:pointer;font-size:15px;line-height:1;opacity:0.5;transition:all 0.15s ease;flex-shrink:0}
    .ttm-group-mute:hover{opacity:1;}
    .ttm-group-mute.active{opacity:1}
    .ttm-group-select{cursor:pointer;width:15px;height:15px;flex-shrink:0;accent-color:#5b8def}
    .ttm-bulk-bar{
      display:flex;align-items:center;gap:8px;padding:10px 12px;
      background:rgba(91,141,239,0.14);border:1px solid rgba(142,174,243,0.4);
      border-radius:12px;margin-bottom:2px;flex-wrap:wrap;flex-shrink:0;
    }
    .ttm-bulk-count{font-size:12px;font-weight:600;color:#d6e2fb;white-space:nowrap;margin-right:2px}
    .ttm-bulk-btn{
      background:rgba(255,255,255,0.08);color:#fff;border:1px solid rgba(255,255,255,0.15);
      border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;white-space:nowrap;
      transition:all 0.15s ease;
    }
    .ttm-bulk-btn:hover{background:#4a7bd8;border-color:#5b8def;box-shadow:none}
    .ttm-bulk-cancel{margin-left:auto;background:transparent;border:none;font-size:16px;padding:2px 6px;opacity:0.65;color:#fff}
    .ttm-bulk-cancel:hover{opacity:1;background:rgba(255,255,255,0.1)}
    .ttm-btn-settings.active{
      background:rgba(91,141,239,0.28);border-color:rgba(142,174,243,0.6);color:#fff;
      box-shadow:none;
    }
    .ttm-btn-settings:hover{
      background:rgba(91,141,239,0.28);border-color:rgba(142,174,243,0.6);color:#fff;
      box-shadow:none;
    }
    .ttm-ff-wrap{display:flex;flex-direction:column;gap:10px}
    .ttm-ff-top{padding:2px 2px 6px;border-bottom:1px solid rgba(255,255,255,0.07)}
    .ttm-ff-top-title{font-size:13.5px;font-weight:700;color:#f8fafc}
    .ttm-ff-top-sub{font-size:11px;color:#94a3b8;margin-top:3px}
    .ttm-ff-group{
      background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.075);
      border-radius:12px;padding:9px 11px;display:flex;flex-direction:column;gap:8px;
    }
    .ttm-ff-group-title{font-size:10px;font-weight:700;color:#94a3b8}
    .ttm-ff-row{
      display:flex;align-items:center;justify-content:space-between;gap:12px;
      padding:6px 8px;border-radius:9px;cursor:pointer;
      background:rgba(24,27,32,0.45);border:1px solid rgba(255,255,255,0.05);
      transition:border-color 0.16s ease,background 0.16s ease;
    }
    .ttm-ff-row:hover{background:rgba(255,255,255,0.055);border-color:rgba(91,141,239,0.32)}
    .ttm-ff-info{flex:1;min-width:0}
    .ttm-ff-name{font-size:12px;font-weight:600;color:#f1f5f9;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
    .ttm-ff-desc{font-size:10.5px;color:#94a3b8;margin-top:2px;line-height:1.35}
    .ttm-ff-state{
      font-size:9px;font-weight:700;letter-spacing:0.04em;padding:1px 6px;border-radius:999px;
      background:rgba(90,169,119,0.18);color:#7cbf95;border:1px solid rgba(90,169,119,0.35);
    }
    .ttm-ff-state.is-off{background:rgba(148,163,184,0.14);color:#94a3b8;border-color:rgba(148,163,184,0.28)}
    .ttm-ff-switch{position:relative;display:inline-block;width:38px;height:21px;flex-shrink:0}
    .ttm-ff-switch input{opacity:0;width:0;height:0;position:absolute}
    .ttm-ff-slider{
      position:absolute;inset:0;border-radius:999px;background:rgba(148,163,184,0.26);
      border:1px solid rgba(255,255,255,0.12);transition:all 0.2s cubic-bezier(0.16,1,0.3,1);
    }
    .ttm-ff-slider::before{
      content:'';position:absolute;left:2px;top:2px;width:15px;height:15px;border-radius:50%;
      background:#e2e8f0;box-shadow:0 2px 5px rgba(0,0,0,0.4);transition:transform 0.2s cubic-bezier(0.16,1,0.3,1);
    }
    .ttm-ff-switch input:checked + .ttm-ff-slider{
      background:#5aa977;border-color:transparent;
      box-shadow:none;
    }
    .ttm-ff-switch input:checked + .ttm-ff-slider::before{transform:translateX(17px);background:#fff}
    .ttm-draggable-header{cursor:grab;user-select:none}
    .ttm-draggable-header:active{cursor:grabbing}
    .ttm-panel-dragging{transition:none !important;box-shadow:0 32px 84px rgba(0,0,0,0.82), 0 0 0 1.5px rgba(255,255,255,0.08) !important}
    .ttm-btn-pin{
      background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);color:#94a3b8;
      width:28px;height:28px;border-radius:8px;cursor:pointer;font-size:12.5px;padding:0;
      display:flex;align-items:center;justify-content:center;flex-shrink:0;
      transition:all 0.16s ease;
    }
    .ttm-btn-pin:hover{background:rgba(212,176,98,0.16);border-color:rgba(212,176,98,0.45);color:#e3cf9a;}
    .ttm-btn-pin.pinned{
      background:rgba(201,162,74,0.28);
      border-color:#d4b062;color:#d4b062;box-shadow:none;
    }
    .ttm-preview-card{
      background:rgba(24,27,32,0.72);border:1px solid rgba(var(--c-accent-rgb,16,185,129),0.28);
      border-radius:12px;margin:8px 0 4px;overflow:hidden;
    }
    .ttm-preview-head{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding:8px 11px;cursor:pointer;user-select:none;
      background:rgba(var(--c-accent-rgb,16,185,129),0.08);
      border-bottom:1px solid rgba(255,255,255,0.06);
      font-size:12px;font-weight:700;color:#cbd5e1;
      transition:background 0.15s ease;
    }
    .ttm-preview-head:hover{background:rgba(var(--c-accent-rgb,16,185,129),0.14);color:#fff}
    .ttm-preview-meta{font-size:10px;font-weight:600;color:rgba(148,163,184,0.85);margin-left:auto;font-variant-numeric:tabular-nums}
    .ttm-preview-copy{
      background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.14);color:#e2e8f0;
      border-radius:6px;padding:2px 7px;font-size:10.5px;cursor:pointer;transition:all 0.15s ease;
    }
    .ttm-preview-copy:hover{background:rgba(var(--c-accent-rgb,16,185,129),0.3);color:#fff}
    .ttm-preview-pre{
      margin:0;padding:9px 11px;max-height:175px;overflow-y:auto;
      font-family:'JetBrains Mono','Fira Code',Consolas,'Courier New',monospace;
      font-size:12.5px;line-height:1.5;color:#dbe2ea;white-space:pre-wrap;word-break:break-word;
    }
    .ttm-preview-pre::-webkit-scrollbar{width:5px}
    .ttm-preview-pre::-webkit-scrollbar-thumb{background:rgba(var(--c-accent-rgb,16,185,129),0.35);border-radius:999px}
    .ttm-preview-append{padding:8px 11px 10px;border-top:1px dashed rgba(var(--c-accent-rgb,16,185,129),0.3);background:rgba(var(--c-accent-rgb,16,185,129),0.045)}
    .ttm-preview-append label{display:block;font-size:11.5px;font-weight:700;color:#cbd5e1;margin-bottom:5px;cursor:default}
    .ttm-preview-append label span{font-weight:400;color:rgba(148,163,184,0.75)}
    .ttm-preview-append textarea{
      width:100%;min-height:44px;resize:vertical;background:rgba(24,27,32,0.8);
      border:1px solid rgba(255,255,255,0.11);border-radius:9px;padding:7px 10px;
      color:#f8fafc;font-size:13px;font-family:inherit;line-height:1.4;
      transition:border-color 0.16s ease,box-shadow 0.16s ease;
    }
    .ttm-preview-append textarea:focus{outline:none;border-color:var(--c-accent);box-shadow:0 0 0 3px rgba(var(--c-accent-rgb),0.2)}
    .ttm-panel-docked{box-shadow:0 0 60px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.08) !important}
    .ttm-btn-pin.docked{background:rgba(91,141,239,0.28);border-color:#5b8def;color:#9db8f5}
    .ttm-btn-pin.docked:hover{background:rgba(91,141,239,0.4);border-color:#5b8def;color:#c5d5f8}
  `;

  const floatPanel = document.createElement('div');
  floatPanel.id = 'ttm-float-panel';
  floatPanel.innerHTML = '<div class="ttm-panel-header ttm-draggable-header" title="Перетащите за шапку (двойной клик — сбросить позицию)"><div class="ttm-panel-title"><span class="ttm-panel-title-badge">🔔</span><div class="ttm-panel-title-stack"><div class="ttm-panel-title-row"><span class="ttm-status-dot" id="ttm-status-dot" title="Проверка..."></span><span>Уведомления ТТМ</span></div><span class="ttm-last-update" id="ttm-last-update"></span></div></div><div class="ttm-header-right"><div class="ttm-panel-actions"><button class="ttm-btn-important" id="ttm-important-filter" title="Показать только важные (VIP/критичные)">⭐</button><button class="ttm-btn-hideread active" id="ttm-hideread-filter" title="Показать историю (включая прочитанное)">🙈</button><button class="ttm-btn-markall" id="ttm-mark-all" title="Отметить всё прочитанным">✓</button><button class="ttm-btn-refresh" id="ttm-refresh" title="Обновить">🔄</button><button class="ttm-btn-settings" id="ttm-settings-toggle" title="Настройки функций">⚙️</button><button class="ttm-btn-pin" id="ttm-pin-notif" title="Закрепить панель поверх ТТМ (не закрывать кликом мимо)">📌</button><button class="ttm-btn-clear" id="ttm-clear" title="Очистить журнал">🗑️</button><button class="ttm-btn-close" id="ttm-close">✕</button></div></div></div><div class="ttm-panel-content" id="ttm-panel-content"><div class="ttm-empty">📭 Загрузка...</div></div><div class="ttm-panel-content" id="ttm-float-settings-drawer" style="display:none;"></div>';

  document.body.appendChild(style);
  document.body.appendChild(floatPanel);
  setupPanelDragAndPin(floatPanel, floatPanel.querySelector('.ttm-panel-header'), document.getElementById('ttm-pin-notif'), 'notif');

  document.getElementById('ttm-settings-toggle').addEventListener('click', (e) => {
    const btn = e.currentTarget;
    const feedEl = document.getElementById('ttm-panel-content');
    const drawerEl = document.getElementById('ttm-float-settings-drawer');
    const opening = drawerEl.style.display === 'none';
    if (opening) {
      renderFeatureTogglesInto(drawerEl);
      feedEl.style.display = 'none';
      drawerEl.style.display = 'flex';
    } else {
      drawerEl.style.display = 'none';
      feedEl.style.display = 'flex';
    }
    btn.classList.toggle('active', opening);
  });

  document.getElementById('ttm-close').addEventListener('click', () => {
    floatPanel.classList.remove('active');
  });

  document.getElementById('ttm-mark-all').addEventListener('click', () => {
    markAllRead();
  });

  document.getElementById('ttm-important-filter').addEventListener('click', (e) => {
    showImportantOnly = !showImportantOnly;
    e.currentTarget.classList.toggle('active', showImportantOnly);
    renderChangeFeed(lastRenderedEvents);
  });

  document.getElementById('ttm-hideread-filter').addEventListener('click', (e) => {
    hideReadOnly = !hideReadOnly;
    e.currentTarget.classList.toggle('active', hideReadOnly);
    e.currentTarget.title = hideReadOnly ? 'Показать историю (включая прочитанное)' : 'Скрыть прочитанное';
    renderChangeFeed(lastRenderedEvents);
  });

  document.getElementById('ttm-refresh').addEventListener('click', (e) => {
    const btn = e.currentTarget;
    if (btn.disabled) return; // ещё не прошла минута с прошлого клика

    btn.classList.add('rotating');

    const lastUpdateEl = document.getElementById('ttm-last-update');
    if (lastUpdateEl) lastUpdateEl.textContent = '🔄 Проверяю...';

    // Раньше кнопка обновляла только то, что видно на текущей странице — если ты не на
    // реестре "Задания" или карточке тикета, клик визуально ничего не делал, отсюда и вопрос
    // "зачем она нужна". Теперь она ещё и дёргает полный фоновый API-опрос по ВСЕМ избранным
    // тикетам сразу, не дожидаясь расписания (раз в минуту) — независимо от того, какая
    // страница сейчас открыта. Метка "Обновлено" сама покажет актуальное время, когда оба
    // источника отработают (это происходит автоматически через storage.onChanged)
    runScan(true);
    chrome.runtime.sendMessage({ action: 'forceRefresh' }).catch(() => {});

    setTimeout(() => btn.classList.remove('rotating'), 800);

    // Минутная блокировка кнопки — чаще реально проверять бессмысленно (у Chrome и так
    // минимальный интервал фонового опроса — минута), а лишние клики только сбивали бы
    // с толку, будто что-то происходит заново, хотя предыдущая проверка ещё не завершилась
    btn.disabled = true;
    btn.classList.add('cooldown');
    let secondsLeft = 60;
    btn.title = `Обновить (доступно через ${secondsLeft} сек)`;
    const cooldownTimer = setInterval(() => {
      secondsLeft--;
      if (secondsLeft <= 0) {
        clearInterval(cooldownTimer);
        btn.disabled = false;
        btn.classList.remove('cooldown');
        btn.title = 'Обновить';
        // Проверка (и фоновая, и на странице) за эту минуту наверняка уже отработала —
        // принудительно перерисовываем ленту, чтобы бейджи "✓ Проверено, без изменений"
        // у всех избранных тикетов обновились сразу, а не ждали случайного следующего события
        renderChangeFeed(lastRenderedEvents);
      } else {
        btn.title = `Обновить (доступно через ${secondsLeft} сек)`;
      }
    }, 1000);
  });

  document.getElementById('ttm-clear').addEventListener('click', () => {
    if (confirm('Очистить весь журнал изменений?')) {
      chrome.storage.local.set({ changeLog: [], taskStateCache: {}, unreadCount: 0 }, () => {
        renderChangeFeed([]);
        updateBadge(0);
      });
    }
  });

  chrome.storage.local.get({ changeLog: [], unreadCount: 0, lastUpdateTime: null }, (data) => {
    renderChangeFeed(data.changeLog || []);
    updateBadge(data.unreadCount || 0);
    renderLastUpdateLabel(data.lastUpdateTime);
  });
}

// ============ Встроенная панель "Звонки" — та же форма, что в calls.html, но прямо на странице,
// не отдельным окном (как у похожего инструмента с ОПМ/ТП/Выезд/Эскалации на скриншоте) ============

const CALLS_FIELD_IDS = [
  'ticket', 'name', 'org', 'callerphone', 'info', 'issue', 'phoneproblem', 'address',
  'address2', 'address3',
  'identifier', 'issuetime', 'schedule', 'pbxcheck',
  'tacheck', 'vats', 'reboot', 'power', 'entry-comment',
  'phone1', 'name1', 'ext1', 'phone2', 'name2', 'ext2', 'phone3', 'name3', 'ext3',
  'append'
];

// Карта "город → регион" — только для справочной подсказки самому оператору
// (клиент часто называет город, но не регион). НЕ часть данных формы
// Словари городов/регионов, подсказка МРФ и нормализация адреса — в shared.js (общие с окном calls.html)

function createCallsPanel() {
  if (document.getElementById('ttm-calls-panel')) return;

  const style = document.createElement('style');
  style.textContent = `
    #ttm-calls-panel{
      --c-accent:#5aa977;--c-accent-2:#5aa977;--c-accent-rgb:90,169,119;
      position:fixed;top:56px;right:24px;width:510px;max-width:calc(100vw - 32px);max-height:86vh;
      background:rgba(31,35,41, 0.96);
      
      border-radius:12px;
      box-shadow:0 18px 48px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.08);
      z-index:999997;display:flex;flex-direction:column;overflow:hidden;border:none;
      font-family:'Inter','Segoe UI','Roboto',system-ui,-apple-system,sans-serif;color:#f1f5f9;
      opacity:0;visibility:hidden;pointer-events:none;
      transform:translateY(-12px) scale(0.96);
      transition:opacity 0.22s cubic-bezier(0.16,1,0.3,1),transform 0.24s cubic-bezier(0.16,1,0.3,1),visibility 0.22s,box-shadow 0.3s ease;
    }
    #ttm-calls-panel[data-template="phone"]{--c-accent:#5b8def;--c-accent-2:#4a7bd8;--c-accent-rgb:91,141,239;}
    #ttm-calls-panel[data-template="entry"]{--c-accent:#c9a24a;--c-accent-2:#c08a3e;--c-accent-rgb:201,162,74;}
    #ttm-calls-panel.active{opacity:1 !important;visibility:visible !important;pointer-events:auto !important;transform:translateY(0) scale(1) !important;}

    .ttm-calls-header{
      background:rgba(255,255,255,0.03);
      padding:13px 16px;display:flex;justify-content:space-between;align-items:center;gap:10px;
      border-bottom:1px solid rgba(255,255,255,0.08);flex-shrink:0;
    }
    .ttm-calls-title{
      color:#f8fafc;font-size:16px;font-weight:700;letter-spacing:-0.01em;
      display:flex;align-items:center;gap:9px;min-width:0;
    }
    .ttm-calls-title-icon{
      display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9px;
      background:rgba(var(--c-accent-rgb),0.28);
      border:1px solid rgba(var(--c-accent-rgb),0.45);
      box-shadow:none;font-size:14px;flex-shrink:0;
    }
    .ttm-calls-tpl-pill{
      font-size:10px;font-weight:700;letter-spacing:0.03em;padding:3px 9px;border-radius:999px;
      background:rgba(var(--c-accent-rgb),0.16);color:var(--c-accent);
      border:1px solid rgba(var(--c-accent-rgb),0.38);white-space:nowrap;
      min-width:0;overflow:hidden;text-overflow:ellipsis;flex-shrink:1;
      transition:all 0.25s ease;
    }
    .ttm-calls-close{
      background:rgba(255,255,255,0.05);border:1px solid rgba(212,107,107,0.28);color:#e0a0a0;
      width:28px;height:28px;border-radius:9px;cursor:pointer;font-size:13px;
      display:flex;align-items:center;justify-content:center;transition:all 0.18s ease;flex-shrink:0;
    }
    .ttm-calls-close:hover{background:#c95656;border-color:#c95656;color:#fff;box-shadow:none}

    .ttm-calls-tabs{
      display:flex;gap:5px;padding:10px 14px 8px;flex-shrink:0;
      background:rgba(0,0,0,0.18);border-bottom:1px solid rgba(255,255,255,0.06);
    }
    .ttm-calls-tab{
      flex:1;background:rgba(255,255,255,0.04);color:rgba(203,213,225,0.72);
      border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:7px 8px;
      font-size:12px;font-weight:600;cursor:pointer;font-family:inherit;
      transition:all 0.18s cubic-bezier(0.16,1,0.3,1);white-space:nowrap;
    }
    .ttm-calls-tab:hover:not(.active){background:rgba(255,255,255,0.08);color:#f8fafc;border-color:rgba(255,255,255,0.14)}
    .ttm-calls-tab.active{
      background:var(--c-accent);color:#ffffff;
      border-color:transparent;font-weight:700;
      box-shadow:none;
    }
    #ttm-calls-panel[data-template="phone"] .ttm-calls-tab.active{color:#fff;}

    .ttm-calls-body{padding:12px 14px 14px;overflow-y:auto;flex:1;min-height:0}
    .ttm-calls-body::-webkit-scrollbar,.ttm-calls-hist::-webkit-scrollbar{width:6px}
    .ttm-calls-body::-webkit-scrollbar-track,.ttm-calls-hist::-webkit-scrollbar-track{background:transparent}
    .ttm-calls-body::-webkit-scrollbar-thumb,.ttm-calls-hist::-webkit-scrollbar-thumb{background:rgba(var(--c-accent-rgb),0.32);border-radius:999px}
    .ttm-calls-body::-webkit-scrollbar-thumb:hover,.ttm-calls-hist::-webkit-scrollbar-thumb:hover{background:rgba(var(--c-accent-rgb),0.58)}

    .ttm-calls-section{
      background:rgba(255,255,255,0.032);border:1px solid rgba(255,255,255,0.075);
      border-radius:13px;padding:11px 12px 8px;margin-bottom:10px;
      box-shadow:inset 0 1px 0 rgba(255,255,255,0.04);
      transition:border-color 0.25s ease,background 0.25s ease;
    }
    .ttm-calls-section-head{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      font-size:11px;font-weight:700;
      color:rgba(148,163,184,0.9);margin-bottom:9px;
    }
    .ttm-calls-section-tpl-internet{
      border-left:3px solid #5aa977;
      background:rgba(90,169,119,0.07);
    }
    .ttm-calls-section-tpl-phone{
      border-left:3px solid #5b8def;
      background:rgba(91,141,239,0.08);
    }
    .ttm-calls-section-tpl-entry{
      border-left:3px solid #c9a24a;
      background:rgba(201,162,74,0.09);
    }

    .ttm-cat-groups{display:flex;flex-direction:column;gap:7px;margin-bottom:4px}
    .ttm-cat-group-label{font-size:11.5px;font-weight:700;color:rgba(148,163,184,0.8);margin-bottom:4px;display:flex;align-items:center;gap:6px}
    .ttm-cat-group-label .dot-int{width:6px;height:6px;border-radius:50%;background:#5aa977;box-shadow:none}
    .ttm-cat-group-label .dot-phn{width:6px;height:6px;border-radius:50%;background:#5b8def;box-shadow:none}
    .ttm-cat-chips{display:flex;flex-wrap:wrap;gap:5px}
    .ttm-cat-chip{
      background:rgba(38,43,51,0.72);color:#cbd5e1;border:1px solid rgba(255,255,255,0.1);
      border-radius:9px;padding:6px 10px;font-size:12.5px;font-weight:600;cursor:pointer;
      font-family:inherit;display:inline-flex;align-items:center;gap:5px;
      transition:all 0.16s cubic-bezier(0.16,1,0.3,1);
    }
    .ttm-cat-chip:hover{background:rgba(255,255,255,0.1);color:#fff;border-color:rgba(255,255,255,0.22)}
    .ttm-cat-chip.active{
      background:#5aa977;color:#ffffff;border-color:transparent;
      font-weight:700;box-shadow:none;
    }
    .ttm-cat-chip.ttm-cat-chip-phone{border-color:rgba(91,141,239,0.28);color:#c5d5f8;}
    .ttm-cat-chip.ttm-cat-chip-phone:hover{border-color:rgba(91,141,239,0.6);background:rgba(91,141,239,0.14);}
    .ttm-cat-chip.ttm-cat-chip-phone.active{
      background:#5b8def;color:#fff;border-color:transparent;
      box-shadow:none;
    }
    .ttm-cat-chip.ttm-cat-chip-entry{border-color:rgba(201,162,74,0.28);color:#e3cf9a;}
    .ttm-cat-chip.ttm-cat-chip-entry:hover{border-color:rgba(201,162,74,0.6);background:rgba(201,162,74,0.14);}
    .ttm-cat-chip.ttm-cat-chip-entry.active{
      background:#c9a24a;color:#ffffff;border-color:transparent;
      box-shadow:none;
    }

    .ttm-calls-field{display:flex;flex-direction:column;gap:4px;margin-bottom:8px}
    .ttm-calls-field label{font-size:12px;font-weight:600;color:rgba(203,213,225,0.85);}
    .ttm-calls-field input,.ttm-calls-field select,.ttm-calls-field textarea{
      background:rgba(24,27,32,0.78);border:1px solid rgba(255,255,255,0.11);border-radius:9px;
      padding:8px 11px;color:#f8fafc;font-size:13.5px;font-family:inherit;
      transition:border-color 0.16s ease,box-shadow 0.16s ease,background 0.16s ease;
    }
    .ttm-calls-field input::placeholder{color:rgba(148,163,184,0.45)}
    .ttm-calls-field input:hover,.ttm-calls-field select:hover{border-color:rgba(255,255,255,0.22);background:rgba(28,31,37,0.9)}
    .ttm-calls-field input:focus,.ttm-calls-field select:focus,.ttm-calls-field textarea:focus{
      outline:none;border-color:var(--c-accent);background:rgba(28,31,37,0.96);
      box-shadow:0 0 0 3px rgba(var(--c-accent-rgb),0.2);
    }
    #cf-ticket{font-family:'JetBrains Mono','Fira Code','Courier New',monospace;font-weight:700;font-size:15px;letter-spacing:0.04em;color:#9fd1b0}
    #ttm-calls-panel[data-template="phone"] #cf-ticket{color:#9db8f5}
    .ttm-calls-entry-auto{display:flex;align-items:center;gap:7px;font-size:11.5px;color:#aab3bd;margin:-2px 2px 8px;cursor:pointer}
    .ttm-calls-entry-auto input{accent-color:#5b8def;margin:0}
    #cf-region-hint{font-size:11px;color:#7cbf95;min-height:14px;font-weight:600;margin-top:2px}
    .cf-region-hint{font-size:11px;color:#7cbf95;min-height:14px;font-weight:600;margin-top:2px}
    .ttm-calls-addr-row{display:flex;gap:6px;align-items:center}
    .ttm-calls-addr-row input{flex:1;min-width:0}
    .cf-addr-map{flex:0 0 auto;padding:6px 9px;font-size:13px;line-height:1}
    .cf-addr-suggest{display:none;flex-wrap:wrap;gap:4px;margin-top:3px}
    .cf-addr-suggest-item{background:rgba(90,169,119,0.12);color:#9fd4b0;border:1px solid rgba(90,169,119,0.3);border-radius:7px;padding:3px 8px;font-size:11.5px;cursor:pointer;font-family:inherit;text-align:left;line-height:1.3}
    .cf-addr-suggest-item:hover{background:rgba(90,169,119,0.24)}

    /* Поля в строке выравниваются по низу: даже если подпись перенеслась, поля ввода стоят на одной линии */
    .ttm-calls-row{display:flex;gap:8px;align-items:flex-end}
    .ttm-calls-row .ttm-calls-field{flex:1;min-width:0}
    .ttm-calls-subaddr{flex-direction:column;gap:4px;margin-top:6px}

    .ttm-calls-btnrow{
      display:grid;grid-template-columns:1fr 1fr;gap:7px;margin:10px 0 6px;
    }
    .ttm-calls-btnrow-sub{
      display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:6px;
    }
    .ttm-calls-btn{
      background:rgba(255,255,255,0.06);color:#e2e8f0;border:1px solid rgba(255,255,255,0.12);
      border-radius:9px;padding:8px 10px;font-size:12.5px;font-weight:600;cursor:pointer;
      font-family:inherit;display:inline-flex;align-items:center;justify-content:center;gap:5px;
      white-space:normal;line-height:1.25;text-align:center;min-width:0;
      transition:all 0.16s cubic-bezier(0.16,1,0.3,1);
    }
    .ttm-calls-btnrow.ttm-calls-cat-entry{grid-template-columns:1fr}
    .ttm-calls-btn:hover{background:rgba(255,255,255,0.12);border-color:rgba(255,255,255,0.24);color:#fff;}
    .ttm-calls-btn:active{transform:scale(0.97)}
    .ttm-calls-btn-primary{
      background:#5aa977;border-color:transparent;color:#fff;
      box-shadow:none;
    }
    .ttm-calls-btn-primary:hover{background:#7cbf95;box-shadow:none}
    .ttm-calls-btn-call{
      background:#4a7bd8;border-color:transparent;color:#fff;
      padding:9px 10px;font-size:13px;font-weight:700;
      box-shadow:none;
    }
    .ttm-calls-btn-call:hover{background:#5b8def;box-shadow:none}
    .ttm-calls-btn-email{
      background:#b07a35;border-color:transparent;color:#fff;
      padding:9px 10px;font-size:13px;font-weight:700;
      box-shadow:none;
    }
    .ttm-calls-btn-email:hover{background:#c08a3e;box-shadow:none}

    .ttm-calls-status{
      font-size:12.5px;font-weight:600;min-height:16px;margin-top:4px;padding:0 2px;
      transition:color 0.2s ease;
    }
    .ttm-calls-status.ok{color:#7cbf95}
    .ttm-calls-status.err{color:#d46b6b}

    .ttm-calls-hist{margin-top:2px}
    .ttm-calls-hist-title{
      font-size:10.5px;font-weight:700;
      color:rgba(148,163,184,0.85);margin-bottom:9px;
    }
    .ttm-calls-hist-item{
      display:flex;align-items:center;gap:8px;
      background:rgba(255,255,255,0.035);border:1px solid rgba(255,255,255,0.08);
      border-radius:11px;padding:8px 10px;margin-bottom:6px;cursor:pointer;font-size:12px;
      transition:all 0.16s cubic-bezier(0.16,1,0.3,1);
    }
    .ttm-calls-hist-item:hover{
      border-color:rgba(var(--c-accent-rgb),0.55);background:rgba(var(--c-accent-rgb),0.09);
      
    }
    .ttm-calls-hist-ticket{
      font-weight:700;font-family:'JetBrains Mono','Courier New',monospace;color:var(--c-accent);
      background:rgba(var(--c-accent-rgb),0.12);padding:2px 7px;border-radius:6px;font-size:11.5px;
    }
    .ttm-calls-hist-cat{
      font-size:10px;font-weight:700;padding:2px 7px;border-radius:999px;white-space:nowrap;
      background:rgba(90,169,119,0.14);color:#9fd1b0;border:1px solid rgba(90,169,119,0.3);
    }
    .ttm-calls-hist-cat.is-phone{background:rgba(91,141,239,0.14);color:#9db8f5;border-color:rgba(91,141,239,0.32)}
    .ttm-calls-hist-cat.is-entry{background:rgba(201,162,74,0.14);color:#dcc282;border-color:rgba(201,162,74,0.32)}
    .ttm-calls-hist-name{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#f1f5f9;font-weight:500}

    .ttm-calls-contact-row{display:flex;gap:5px;margin-bottom:5px}
    .ttm-calls-contact-block{
      margin-bottom:7px;padding:7px;border-radius:10px;
      background:rgba(0,0,0,0.22);border:1px solid rgba(255,255,255,0.06);
    }
    .ttm-calls-contact-block .cf-phone-insert{
      width:100%;text-align:center;box-sizing:border-box;padding:5px 8px;font-size:11px;
      background:rgba(var(--c-accent-rgb),0.12);border-color:rgba(var(--c-accent-rgb),0.32);color:var(--c-accent);
    }
    .ttm-calls-contact-block .cf-phone-insert:hover{
      background:rgba(var(--c-accent-rgb),0.24);border-color:var(--c-accent);color:#fff;
    }
    #cf-add-contact{
      display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;
      border-radius:6px;background:rgba(var(--c-accent-rgb),0.18);color:var(--c-accent);
      border:1px solid rgba(var(--c-accent-rgb),0.38);margin-left:6px;cursor:pointer;
      font-weight:700;font-size:12px;vertical-align:middle;transition:all 0.15s ease;
    }
    #cf-add-contact:hover{background:var(--c-accent);color:#ffffff;}
    .ttm-stats-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-bottom:14px}
    .ttm-stat-card{
      background:rgba(255,255,255,0.035);border:1px solid rgba(255,255,255,0.08);
      border-radius:12px;padding:12px 10px;text-align:center;position:relative;overflow:hidden;
    }
    .ttm-stat-card::before{content:'';position:absolute;top:0;left:0;right:0;height:2px;background:var(--stat-c, #5aa977);opacity:0.85}
    .ttm-stat-val{font-size:26px;font-weight:700;line-height:1.15;color:var(--stat-c, #f8fafc);font-variant-numeric:tabular-nums}
    .ttm-stat-lbl{font-size:11px;color:#94a3b8;margin-top:4px;font-weight:500}
    .ttm-stat-bar-row{margin-bottom:8px}
    .ttm-stat-bar-top{display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px;color:#e2e8f0}
    .ttm-stat-bar-track{height:6px;background:rgba(255,255,255,0.07);border-radius:999px;overflow:hidden}
    .ttm-stat-bar-fill{height:100%;border-radius:999px;background:#5aa977}
    .ttm-stat-bar-fill.is-phone{background:#5b8def}
    .ttm-stat-bar-fill.is-entry{background:#c9a24a}

    /* ---- Звонок: быстрые кнопки, Да/Нет, готовность, узнавание номера ---- */
    .ttm-calls-timer{font:600 11px 'JetBrains Mono',ui-monospace,monospace;color:#9fd1b0;border:1px solid rgba(124,191,149,0.35);border-radius:6px;padding:1px 6px;font-variant-numeric:tabular-nums}
    .ttm-layout-btn{height:28px;padding:0 9px;border-radius:8px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.05);color:#d7dce2;font:600 11px inherit;font-family:inherit;cursor:pointer}
    .ttm-layout-btn:hover{background:rgba(255,255,255,0.1);color:#fff}
    .ttm-quick-chips{display:flex;flex-wrap:wrap;gap:5px}
    .ttm-quick-chips:empty{display:none}
    .ttm-qchip{background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.12);color:#c9cfd6;border-radius:12px;padding:4px 10px;font:500 12.5px inherit;font-family:inherit;cursor:pointer;max-width:100%;white-space:normal;text-align:left;line-height:1.3}
    .ttm-qchip:hover{border-color:rgba(91,141,239,0.6);color:#fff}
    .ttm-qchip.active{border-color:#5b8def;background:rgba(91,141,239,0.16);color:#fff}
    .ttm-qchip-own{border-color:rgba(201,162,74,0.55);color:#e8d5a4}
    .ttm-qchip-add{color:#9db8f5;border-style:dashed;padding:4px 9px}
    .ttm-qchip-more{color:#98a1ac;padding:4px 9px}
    .ttm-qchip-extra{display:none}
    #cf-issue-chips.expanded .ttm-qchip-extra{display:inline-block}
    .ttm-qchip-extra.active{display:inline-block}
    .ttm-issue-editor-list{display:flex;flex-direction:column;gap:4px;margin-bottom:6px}
    .ttm-issue-editor-list:empty{display:none}
    .ttm-issue-editor-item{display:flex;align-items:center;gap:6px;font-size:12px;color:#c9cfd6}
    .ttm-issue-editor-item .ttm-issue-editor-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ttm-issue-editor-item .ttm-issue-editor-link{color:#98a1ac;font-size:11px;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ttm-issue-editor-item button{background:none;border:none;color:#9db8f5;cursor:pointer;font-size:13px;padding:2px 4px}
    .ttm-issue-editor-item button:hover{color:#fff}
    .ttm-issue-editor-item button.ttm-issue-editor-del{color:#d48a8a}
    .ttm-issue-editor-form input,.ttm-issue-editor-form select{width:100%;background:rgba(24,27,32,0.78);border:1px solid rgba(255,255,255,0.12);border-radius:7px;color:#f8fafc;font:12px 'Segoe UI',Arial,sans-serif;padding:6px 8px;outline:none;box-sizing:border-box}
    .ttm-issue-editor-form input:focus,.ttm-issue-editor-form select:focus{border-color:#5b8def}
    .ttm-issue-editor-form select option,.ttm-issue-editor-form select optgroup{background:#181b20;color:#f8fafc}
    .ttm-issue-editor-row{display:flex;gap:6px;margin-top:6px}
    .ttm-time-row{display:flex;flex-direction:column;gap:5px}
    .ttm-yn-label{display:flex !important;align-items:center;justify-content:space-between;gap:8px}
    .ttm-yn{display:inline-flex;border:1px solid rgba(255,255,255,0.14);border-radius:7px;overflow:hidden;flex-shrink:0;text-transform:none}
    .ttm-yn button{background:transparent;border:none;color:#c9cfd6;padding:2px 7px;font:500 11.5px inherit;font-family:inherit;cursor:pointer}
    .ttm-yn button+button{border-left:1px solid rgba(255,255,255,0.14)}
    .ttm-yn button:hover{background:rgba(255,255,255,0.08);color:#fff}
    .ttm-yn button.on-yes{background:rgba(90,169,119,0.25);color:#c9ecd5}
    .ttm-yn button.on-no{background:rgba(212,96,96,0.22);color:#f1c4c4}
    .ttm-yn button.on-unk{background:rgba(201,162,74,0.2);color:#ecdcae}
    .ttm-ready{font-size:12px;color:#98a1ac;margin:2px 2px 10px;line-height:1.5}
    .ttm-ready:empty{display:none}
    .ttm-ready.is-ok{color:#9fd1b0;font-weight:600}
    .ttm-ready a{color:#9db8f5;cursor:pointer;text-decoration:none;border-bottom:1px dashed rgba(157,184,245,0.5)}
    .ttm-ready a:hover{color:#c5d5f8}
    .ttm-ready .ttm-meter{display:flex;align-items:center;gap:8px;margin:2px 0 6px}
    .ttm-ready .ttm-meter-track{flex:1;height:6px;background:rgba(255,255,255,0.08);border-radius:999px;overflow:hidden}
    .ttm-ready .ttm-meter-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#c9a24a,#5aa977);transition:width .3s ease}
    .ttm-ready .ttm-meter-fill.is-full{background:#5aa977}
    .ttm-ready .ttm-meter-num{font:700 11px 'JetBrains Mono',Consolas,monospace;color:#98a1ac;font-variant-numeric:tabular-nums}
    .ttm-ready .ttm-miss-chips{display:flex;flex-wrap:wrap;gap:4px}
    .ttm-ready a.ttm-miss-chip{background:rgba(201,162,74,0.12);border:1px solid rgba(201,162,74,0.35);color:#d4b062;border-radius:999px;padding:2px 9px;font-size:10.5px;font-weight:600;cursor:pointer;text-decoration:none}
    .ttm-ready a.ttm-miss-chip:hover{background:rgba(201,162,74,0.25);color:#ecdcae}
    .ttm-ready .ttm-ready-ok{font-size:11.5px}
    .ttm-known-caller{background:rgba(91,141,239,0.08);border:1px solid rgba(91,141,239,0.3);border-radius:9px;padding:8px 10px;margin:-2px 0 10px;font-size:12px;color:#c5d5f8;display:flex;flex-direction:column;gap:6px}
    .ttm-known-caller b{color:#e6e8eb;font-weight:600}
    .ttm-known-caller .kc-sub{color:#98a1ac}
    .ttm-known-caller .kc-btns{display:flex;gap:6px;flex-wrap:wrap}
    .ttm-known-caller button{background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.14);color:#e6e8eb;border-radius:7px;padding:4px 9px;font:600 11.5px inherit;font-family:inherit;cursor:pointer}
    .ttm-known-caller button:hover{background:rgba(91,141,239,0.18);border-color:#5b8def}
    .ttm-known-caller button.kc-entry{border-color:rgba(201,162,74,0.5);color:#ecdcae}

    /* ---- Пошаговый вид ---- */
    .ttm-wz-progress,.ttm-wz-summary,.ttm-wz-nav{display:none}
    #ttm-calls-panel[data-layout="wizard"]:not([data-template="entry"]) .ttm-wz-progress{display:flex;gap:6px;margin:0 0 10px}
    .ttm-wz-stepbtn{flex:1;display:flex;flex-direction:column;gap:5px;background:#262b33;border:1px solid #363c46;border-radius:9px;padding:7px 6px 6px;cursor:pointer;text-align:center;font-family:inherit;min-width:0;transition:all .16s ease}
    .ttm-wz-stepbtn:hover{border-color:rgba(91,141,239,0.5)}
    .ttm-wz-stepbtn i{display:block;height:3px;border-radius:2px;background:rgba(255,255,255,0.12)}
    .ttm-wz-stepbtn span{font-size:11.5px;font-weight:600;color:#98a1ac;line-height:1.25}
    .ttm-wz-stepbtn.done{border-color:rgba(90,169,119,0.4)}
    .ttm-wz-stepbtn.done i{background:#5aa977}
    .ttm-wz-stepbtn.done span{color:#9fd1b0}
    .ttm-wz-stepbtn.cur{background:rgba(91,141,239,0.16);border-color:#5b8def}
    .ttm-wz-stepbtn.cur i{background:#5b8def}
    .ttm-wz-stepbtn.cur span{color:#fff;font-weight:700}
    #ttm-calls-panel[data-layout="wizard"]:not([data-template="entry"]):not([data-step="1"]) .ttm-wz-summary{display:flex;align-items:center;justify-content:space-between;gap:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);border-radius:9px;padding:6px 6px 6px 10px;margin:0 0 10px;font-size:12px;color:#c9cfd6}
    .ttm-wz-summary span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
    .ttm-wz-summary button{background:none;border:none;color:#9db8f5;font:600 12px inherit;font-family:inherit;cursor:pointer;padding:3px 6px;flex-shrink:0}
    #ttm-calls-panel[data-layout="wizard"]:not([data-template="entry"]) .ttm-wz-nav{display:flex;align-items:center;gap:8px;margin:4px 0 10px}
    .ttm-wz-nav-hint{flex:1;text-align:right;font-size:11px;color:#6f7782}
    #ttm-calls-panel[data-step="1"] #cf-wz-back{visibility:hidden}
    #ttm-calls-panel[data-step="4"] #cf-wz-next{display:none}
    #ttm-calls-panel[data-step="4"] .ttm-wz-nav-hint{visibility:hidden}
    #ttm-calls-panel[data-layout="wizard"]:not([data-template="entry"]) .ttm-wz-hide{display:none !important}
    #ttm-calls-panel[data-layout="wizard"]:not([data-template="entry"])[data-step="3"] .ttm-wz-client{display:none !important}
    #ttm-calls-panel[data-layout="wizard"]:not([data-template="entry"])[data-step="1"] [data-wz]:not([data-wz="1"]),
    #ttm-calls-panel[data-layout="wizard"]:not([data-template="entry"])[data-step="2"] [data-wz]:not([data-wz="2"]),
    #ttm-calls-panel[data-layout="wizard"]:not([data-template="entry"])[data-step="3"] [data-wz]:not([data-wz="3"]),
    #ttm-calls-panel[data-layout="wizard"]:not([data-template="entry"])[data-step="4"] [data-wz]:not([data-wz="4"]){display:none !important}

    /* ---- Компактный вид (по умолчанию): просторнее, текст вмещается ---- */
    #ttm-calls-panel[data-density="compact"]{width:470px;font-size:12.5px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-header{padding:9px 12px;gap:7px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-title{font-size:14px;gap:7px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-title-icon{width:24px;height:24px;font-size:12.5px;border-radius:8px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-tpl-pill{font-size:10px;padding:2px 8px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-header button{width:26px;height:26px;font-size:12px;border-radius:8px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-header .ttm-layout-btn{width:auto;height:26px;padding:0 9px;font-size:11px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-timer{font-size:10.5px;padding:1px 6px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-tabs{padding:7px 12px 5px;gap:5px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-tab{padding:6px 8px;font-size:11.5px;border-radius:8px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-body{padding:10px 12px 12px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-section{padding:9px 10px 5px;margin-bottom:8px;border-radius:11px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-section-head{margin-bottom:7px;font-size:10px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-field{gap:3px;margin-bottom:7px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-field label{font-size:11px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-field input,
    #ttm-calls-panel[data-density="compact"] .ttm-calls-field select,
    #ttm-calls-panel[data-density="compact"] .ttm-calls-field textarea{padding:6px 9px;font-size:12.5px;border-radius:8px}
    #ttm-calls-panel[data-density="compact"] #cf-ticket{font-size:13px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-row{gap:7px}
    #ttm-calls-panel[data-density="compact"] .ttm-cat-groups{gap:5px;margin-bottom:3px}
    #ttm-calls-panel[data-density="compact"] .ttm-cat-group-label{font-size:10.5px;margin-bottom:4px}
    #ttm-calls-panel[data-density="compact"] .ttm-cat-chips{gap:5px}
    #ttm-calls-panel[data-density="compact"] .ttm-cat-chip{padding:4px 9px;font-size:11.5px;border-radius:8px;gap:5px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-btn{padding:6px 10px;font-size:11.5px;border-radius:8px;gap:5px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-btn-call,
    #ttm-calls-panel[data-density="compact"] .ttm-calls-btn-email{padding:8px 10px;font-size:12px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-btnrow{gap:6px;margin:8px 0 5px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-btnrow-sub{gap:5px;margin-bottom:5px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-status{font-size:11.5px;min-height:15px;margin-top:3px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-contact-block{display:flex;align-items:center;gap:5px;margin-bottom:5px;padding:0;border:none;background:none}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-contact-row{flex:1;min-width:0;margin:0;gap:5px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-contact-row input{padding:6px 8px;font-size:12.5px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-contact-block .cf-phone-insert{width:auto;flex-shrink:0;margin:0;padding:6px 9px;white-space:nowrap}
    #ttm-calls-panel[data-density="compact"] .ttm-preview-card{margin-bottom:8px}
    #ttm-calls-panel[data-density="compact"] .ttm-preview-head{padding:6px 9px;font-size:11.5px}
    #ttm-calls-panel[data-density="compact"] .ttm-preview-pre{font-size:11px;padding:7px 9px;max-height:160px}
    #ttm-calls-panel[data-density="compact"] .ttm-preview-append{padding:6px 9px 8px}
    #ttm-calls-panel[data-density="compact"] .ttm-preview-append textarea{min-height:36px;font-size:11.5px;padding:5px 8px}
    #ttm-calls-panel[data-density="compact"] .ttm-qchip{padding:3px 9px;font-size:11.5px}
    #ttm-calls-panel[data-density="compact"] .ttm-yn button{padding:2px 8px;font-size:11px}
    #ttm-calls-panel[data-density="compact"] .ttm-ready{font-size:11.5px;margin:0 2px 8px}
    #ttm-calls-panel[data-density="compact"] .ttm-known-caller{padding:7px 9px;gap:5px;font-size:12px;margin:0 0 8px}
    #ttm-calls-panel[data-density="compact"] .ttm-known-caller button{padding:4px 8px;font-size:11px}
    #ttm-calls-panel[data-density="compact"] .ttm-wz-progress{margin-bottom:8px}
    #ttm-calls-panel[data-density="compact"] .ttm-wz-summary{padding:5px 6px 5px 9px;margin-bottom:8px;font-size:12px}
    #ttm-calls-panel[data-density="compact"] .ttm-wz-nav{margin:4px 0 8px}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-entry-auto{font-size:11.5px;margin:-1px 2px 6px}
    #ttm-calls-panel[data-density="compact"] .ttm-tags-typebtn{padding:2px 7px;font-size:11px}
    #ttm-calls-panel[data-density="compact"] .ttm-tags-field{padding:4px 6px;min-height:30px}
    #ttm-calls-panel[data-density="compact"] .ttm-tags-input{font-size:12.5px;min-height:0;line-height:1.3}
    #ttm-calls-panel[data-density="compact"] .ttm-tags-field{min-height:30px !important}
    #ttm-calls-panel[data-density="compact"] .ttm-org-hint:empty,
    #ttm-calls-panel[data-density="compact"] #cf-region-hint:empty{min-height:0;margin:0}
    #ttm-calls-panel[data-density="compact"] .cf-region-hint:empty{min-height:0;margin:0}
    #ttm-calls-panel[data-density="compact"] .ttm-calls-hist-item{padding:5px 8px;margin-bottom:4px;font-size:11.5px}
    /* --- Быстрый ввод: умная вставка, маска номера, подсказка категории, VIP --- */
    .ttm-paste-box{display:none;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.12);border-radius:9px;padding:8px;margin:0 0 9px}
    .ttm-paste-box.on{display:block}
    .ttm-paste-box textarea{width:100%;background:rgba(24,27,32,0.78);border:1px solid rgba(255,255,255,0.12);border-radius:7px;color:#f8fafc;font:12px 'Segoe UI',Arial,sans-serif;padding:7px 9px;resize:vertical;min-height:52px;outline:none;box-sizing:border-box}
    .ttm-paste-box textarea:focus{border-color:#5b8def}
    .ttm-paste-actions{display:flex;gap:6px;margin-top:6px}
    #ttm-calls-panel input.ttm-phone-ok{border-color:rgba(90,169,119,0.6) !important}
    .ttm-phone-check{color:#7cbf95;font-size:11px;font-weight:700;margin-left:5px}
    .ttm-cat-chip.ttm-suggest{border-color:#ffb37a !important;color:#ffd9b8 !important;animation:ttm-suggest-pulse 1.2s ease infinite}
    @keyframes ttm-suggest-pulse{0%,100%{box-shadow:0 0 0 2px rgba(255,179,122,0.28)}50%{box-shadow:0 0 0 5px rgba(255,179,122,0.1)}}
    .ttm-issue-suggest{display:none;font-size:12px;color:#ffb37a;margin-top:4px;cursor:pointer;line-height:1.4}
    .ttm-issue-suggest.on{display:block}
    .ttm-issue-suggest:hover{color:#ffd9b8;text-decoration:underline}
    .ttm-calls-vip{display:none;background:#c9a24a;color:#0f172a;font-size:10px;font-weight:800;padding:2px 8px;border-radius:999px;white-space:nowrap;flex-shrink:0}
    .ttm-calls-vip.on{display:inline-block}
    .ttm-kbd-hint{font-size:10.5px;color:#6f7782;margin-left:auto;white-space:nowrap}
    .ttm-calls-btnrow-sub .ttm-kbd-hint{grid-column:1 / -1;margin-left:0;text-align:right;margin-top:-2px}
    .ttm-kbd-hint kbd{background:#262b33;border:1px solid #363c46;border-radius:4px;padding:1px 5px;font-family:Consolas,monospace;font-size:10px}
    #ttm-calls-panel[data-layout="wizard"] .ttm-kbd-hint{display:none}
    /* --- Мастер: сводка-чипы и тряска при ошибке валидации --- */
    #cf-wz-summary-text{display:flex;flex-wrap:wrap;gap:5px;flex:1;min-width:0;white-space:normal;overflow:visible}
    .ttm-wz-chip{background:#262b33;border:1px solid #363c46;color:#c9cfd6;border-radius:999px;padding:3px 10px;font:500 11px 'Segoe UI',Arial,sans-serif;cursor:pointer;max-width:100%;white-space:normal;text-align:left;line-height:1.3}
    .ttm-wz-chip:hover{border-color:#5b8def;color:#fff}
    .ttm-shake{animation:ttm-shake 0.35s ease}
    @keyframes ttm-shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-5px)}75%{transform:translateX(5px)}}
    #ttm-calls-panel[data-density="compact"] .ttm-paste-box{padding:6px;margin-bottom:6px}
    #ttm-calls-panel[data-density="compact"] .ttm-wz-chip{padding:1px 7px;font-size:10.5px}
  `;
  document.body.appendChild(style);

  const panel = document.createElement('div');
  panel.id = 'ttm-calls-panel';
  panel.setAttribute('data-template', 'internet');
  panel.innerHTML = `
    <div class="ttm-calls-header ttm-draggable-header" title="Перетащите за шапку (двойной клик — сбросить позицию)">
      <div class="ttm-calls-title">
        <span class="ttm-calls-title-icon">📞</span>
        <span>Звонки</span>
        <span class="ttm-calls-tpl-pill" id="cf-template-pill">🌐 Шаблон: Интернет</span>
        <span class="ttm-calls-timer" id="cf-call-timer" title="Длительность заполнения звонка" style="display:none;"></span>
        <span class="ttm-calls-vip" id="cf-vip-badge" title="VIP-клиент (по данным мониторинга ТТМ)">VIP</span>
      </div>
      <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
        <button type="button" class="ttm-layout-btn" id="cf-layout-toggle" title="Вид формы: одной формой или по шагам">Шаги</button>
        <button type="button" class="ttm-btn-pin" id="cf-dock-calls" title="Док-режим: прикрепить к краю экрана на всю высоту (или просто перетащи панель к краю)">🧲</button>
        <button type="button" class="ttm-btn-pin" id="cf-pin-calls" title="Закрепить панель поверх ТТМ">📌</button>
        <button type="button" class="ttm-btn-settings" id="cf-settings-toggle" title="Настройки функций" style="width:28px;height:28px;">⚙️</button>
        <button class="ttm-calls-close" id="ttm-calls-close" title="Закрыть">✕</button>
      </div>
    </div>
    <div class="ttm-calls-tabs">
      <button type="button" class="ttm-calls-tab active" id="cf-tab-btn-form">📝 Форма</button>
      <button type="button" class="ttm-calls-tab" id="cf-tab-btn-history">📜 История</button>
      <button type="button" class="ttm-calls-tab" id="cf-tab-btn-stats">📊 Статистика</button>
      <button type="button" class="ttm-calls-tab" id="cf-tab-btn-favs">⭐ Избранное</button>
      <button type="button" class="ttm-calls-tab" id="cf-tab-btn-mac">🔌 MAC</button>
    </div>
    <div class="ttm-calls-body">
      <div id="cf-tab-form">

        <div class="ttm-wz-progress" id="cf-wz-progress">
          <button type="button" class="ttm-wz-stepbtn" data-go="1"><i></i><span>1 · Кто звонит</span></button>
          <button type="button" class="ttm-wz-stepbtn" data-go="2"><i></i><span>2 · Проблема</span></button>
          <button type="button" class="ttm-wz-stepbtn" data-go="3"><i></i><span>3 · Контакты</span></button>
          <button type="button" class="ttm-wz-stepbtn" data-go="4"><i></i><span>4 · Подтверждение</span></button>
        </div>
        <div class="ttm-wz-summary" id="cf-wz-summary">
          <span id="cf-wz-summary-text"></span>
          <button type="button" id="cf-wz-edit">Изменить</button>
        </div>

        <div class="ttm-calls-section" data-wz="1">
          <div class="ttm-calls-field">
            <label>Номер ТТ</label>
            <div style="display:flex;gap:6px;">
              <input type="text" id="cf-ticket" placeholder="8-значный номер тикета" style="flex:1;min-width:0;">
              <button type="button" class="ttm-calls-btn" id="cf-smart-paste" style="flex-shrink:0;" title="Умная вставка: разобрать строку «ФИО +7… доб.…, ООО…, г.…» по полям">📋</button>
              <button type="button" class="ttm-calls-btn" id="cf-open" style="flex-shrink:0;">↗ Открыть</button>
            </div>
          </div>
          <div class="ttm-paste-box" id="cf-paste-box">
            <textarea id="cf-paste-text" placeholder="Вставь строку, например: Иванов Иван +7 (912) 345-67-89 доб. 123, ООО «Ромашка», г. Екатеринбург, ул. Малышева 51"></textarea>
            <div class="ttm-paste-actions">
              <button type="button" class="ttm-calls-btn ttm-calls-btn-primary" id="cf-paste-parse">Разобрать по полям</button>
              <button type="button" class="ttm-calls-btn" id="cf-paste-cancel">Отмена</button>
            </div>
          </div>

          <div class="ttm-calls-field" style="margin-bottom:4px;">
            <label>Категория обращения</label>
            <select id="cf-info" style="display:none;">
              <option value="">— не выбрано —</option>
              <option value="Интернет">Интернет</option>
              <option value="Телевизор">Телевизор</option>
              <option value="IP VPN">IP VPN</option>
              <option value="L2 VPN">L2 VPN</option>
              <option value="ВПН">ВПН</option>
              <option value="Видеонаблюдение">Видеонаблюдение</option>
              <option value="Wi-Fi">Wi-Fi</option>
              <option value="Другое">Другое</option>
              <option value="Телефон">Телефон</option>
              <option value="ВАТС">ВАТС</option>
              <option value="Вход">Вход</option>
            </select>
            <div class="ttm-cat-groups">
              <div>
                <div class="ttm-cat-group-label"><span class="dot-int"></span>Единый шаблон «Интернет»</div>
                <div class="ttm-cat-chips">
                  <button type="button" class="ttm-cat-chip" data-cat="Интернет">🌐 Интернет</button>
                  <button type="button" class="ttm-cat-chip" data-cat="Телевизор">📺 Телевизор</button>
                  <button type="button" class="ttm-cat-chip" data-cat="IP VPN">🔐 IP VPN</button>
                  <button type="button" class="ttm-cat-chip" data-cat="L2 VPN">🔗 L2 VPN</button>
                  <button type="button" class="ttm-cat-chip" data-cat="Видеонаблюдение">📹 Видео</button>
                  <button type="button" class="ttm-cat-chip" data-cat="Wi-Fi">📶 Wi-Fi</button>
                  <button type="button" class="ttm-cat-chip" data-cat="Другое">⚙️ Другое</button>
                </div>
              </div>
              <div>
                <div class="ttm-cat-group-label"><span class="dot-phn"></span>Отдельно</div>
                <div class="ttm-cat-chips">
                  <button type="button" class="ttm-cat-chip ttm-cat-chip-phone" data-cat="Телефон">☎️ Телефон</button>
                  <button type="button" class="ttm-cat-chip ttm-cat-chip-phone" data-cat="ВАТС">🏢 ВАТС</button>
                  <button type="button" class="ttm-cat-chip ttm-cat-chip-entry" data-cat="Вход">📥 Вход</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="ttm-calls-section ttm-wz-client">
          <div class="ttm-calls-section-head ttm-wz-hide"><span>👤 Клиент и обращение</span></div>
          <div class="ttm-calls-row" data-wz="1">
            <div class="ttm-calls-field">
              <label>Номер обратившегося</label>
              <input type="text" id="cf-callerphone" placeholder="+7 ..." inputmode="tel">
            </div>
            <div class="ttm-calls-field">
              <label>Имя обратившегося</label>
              <input type="text" id="cf-name" placeholder="ФИО / имя">
            </div>
          </div>
          <div id="cf-known-caller" class="ttm-known-caller" data-wz="1" style="display:none;"></div>

          <div class="ttm-calls-field ttm-calls-cat-entry" data-wz="1" style="display:none;">
            <label>Комментарий</label>
            <input type="text" id="cf-entry-comment">
          </div>

          <div class="ttm-calls-field ttm-calls-hide-entry" data-wz="1">
            <label>ИНН / ЛС / Логин / ПП / Договор / IP</label>
            <input type="text" id="cf-identifier">
            <div id="cf-org-hint" class="ttm-org-hint"></div>
          </div>
          <div class="ttm-calls-field ttm-calls-hide-entry" data-wz="1">
            <label>Название организации</label>
            <input type="text" id="cf-org" placeholder="ООО / ИП ...">
          </div>

          <div class="ttm-calls-field ttm-calls-hide-entry" data-wz="2">
            <label>Суть проблемы</label>
            <input type="text" id="cf-issue" list="cf-dl-issue">
            <datalist id="cf-dl-issue"></datalist>
            <div class="ttm-quick-chips" id="cf-issue-chips"></div>
            <div class="ttm-paste-box ttm-issue-editor" id="cf-issue-editor">
              <div class="ttm-issue-editor-list" id="cf-issue-editor-list"></div>
              <div class="ttm-issue-editor-form">
                <input type="text" id="cf-issue-custom-text" placeholder="Своя формулировка, например: Тишина в трубке">
                <div class="ttm-issue-editor-row">
                  <select id="cf-issue-custom-group" title="Категория, в которой показывать причину">
                    <option value="internet">Интернет / ТВ / другое</option>
                    <option value="vpn">VPN</option>
                    <option value="phone">Телефон / ВАТС</option>
                  </select>
                  <select id="cf-issue-custom-type" title="Какой «Тип обращения» выбрать в ТТМ"></select>
                </div>
                <div class="ttm-paste-actions">
                  <button type="button" class="ttm-calls-btn ttm-calls-btn-primary" id="cf-issue-custom-save">Сохранить</button>
                  <button type="button" class="ttm-calls-btn" id="cf-issue-custom-cancel">Отмена</button>
                </div>
              </div>
            </div>
            <div class="ttm-issue-suggest" id="cf-issue-suggest" title="Клик — применить предложенную категорию"></div>
          </div>
          <div class="ttm-calls-field ttm-calls-cat-phone" data-wz="2" style="display:none;">
            <label>Проблемный номер</label>
            <input type="text" id="cf-phoneproblem">
            <div id="cf-cloudpbx-verdict" style="display:none;font-size:11.5px;opacity:.9;margin-top:4px;"></div>
          </div>
          <div class="ttm-calls-field ttm-calls-hide-entry" data-wz="2">
            <label>Время возникновения</label>
            <div class="ttm-time-row">
              <input type="text" id="cf-issuetime" placeholder="сегодня с ...">
              <div class="ttm-quick-chips" id="cf-time-quick">
                <button type="button" class="ttm-qchip" data-time="now">Только что</button>
                <button type="button" class="ttm-qchip" data-time="morning">Сегодня утром</button>
                <button type="button" class="ttm-qchip" data-time="yesterday">Со вчера</button>
              </div>
            </div>
          </div>
          <div class="ttm-calls-field ttm-calls-hide-entry" data-wz="2">
            <label><span id="cf-address-label">Адрес предоставления услуги</span> <span style="opacity:0.55;font-weight:400;text-transform:none;">(город → МРФ)</span><span id="cf-add-address" title="Добавить ещё адрес" style="cursor:pointer;color:var(--c-accent);font-weight:bold;margin-left:6px;">＋</span></label>
            <div class="ttm-calls-addr-row">
              <input type="text" id="cf-address" placeholder="г. ..., ул. ...">
              <button type="button" class="ttm-calls-btn cf-addr-map" data-addr="cf-address" title="Открыть адрес в Яндекс.Картах — проверить и исправить">🗺</button>
              <button type="button" class="ttm-calls-btn cf-addr-service" data-addr="cf-address" title="Открыть создание ТТ и найти услугу по адресу (город улица дом)">🔍</button>
            </div>
            <div id="cf-region-hint" class="cf-region-hint"></div>
            <div id="cf-addr-suggest1" class="cf-addr-suggest"></div>
            <div id="cf-address-2" class="ttm-calls-subaddr" style="display:none;">
              <label id="cf-address2-label">Второй адрес</label>
              <div class="ttm-calls-addr-row">
                <input type="text" id="cf-address2" placeholder="г. ..., ул. ...">
                <button type="button" class="ttm-calls-btn cf-addr-map" data-addr="cf-address2" title="Открыть адрес в Яндекс.Картах — проверить и исправить">🗺</button>
                <button type="button" class="ttm-calls-btn cf-addr-service" data-addr="cf-address2" title="Открыть создание ТТ и найти услугу по адресу (город улица дом)">🔍</button>
              </div>
              <div id="cf-region-hint2" class="cf-region-hint"></div>
              <div id="cf-addr-suggest2" class="cf-addr-suggest"></div>
            </div>
            <div id="cf-address-3" class="ttm-calls-subaddr" style="display:none;">
              <label>Третий адрес</label>
              <div class="ttm-calls-addr-row">
                <input type="text" id="cf-address3" placeholder="г. ..., ул. ...">
                <button type="button" class="ttm-calls-btn cf-addr-map" data-addr="cf-address3" title="Открыть адрес в Яндекс.Картах — проверить и исправить">🗺</button>
                <button type="button" class="ttm-calls-btn cf-addr-service" data-addr="cf-address3" title="Открыть создание ТТ и найти услугу по адресу (город улица дом)">🔍</button>
              </div>
              <div id="cf-region-hint3" class="cf-region-hint"></div>
              <div id="cf-addr-suggest3" class="cf-addr-suggest"></div>
            </div>
          </div>
        </div>

        <div class="ttm-calls-section ttm-calls-hide-entry" data-wz="3">
          <div class="ttm-calls-section-head">
            <span>📱 Контакты и объект</span>
            <span id="cf-add-contact" title="Добавить ещё контакт">＋</span>
          </div>
          <div class="ttm-calls-field" style="margin-bottom:6px;">
            <div id="cf-contact-1" class="ttm-calls-contact-block">
              <div class="ttm-calls-contact-row">
                <input type="text" id="cf-phone1" placeholder="Номер" style="flex:2;min-width:0;">
                <input type="text" id="cf-name1" placeholder="Имя" style="flex:2;min-width:0;">
                <input type="text" id="cf-ext1" placeholder="Доб." style="flex:0 0 54px;min-width:0;">
              </div>
              <button type="button" class="ttm-calls-btn cf-phone-insert" data-target="1" title="Вставить номер и имя в форму контакта на странице ТТМ">→ ТТМ</button>
            </div>
            <div id="cf-contact-2" class="ttm-calls-contact-block" style="display:none;">
              <div class="ttm-calls-contact-row">
                <input type="text" id="cf-phone2" placeholder="Номер" style="flex:2;min-width:0;">
                <input type="text" id="cf-name2" placeholder="Имя" style="flex:2;min-width:0;">
                <input type="text" id="cf-ext2" placeholder="Доб." style="flex:0 0 54px;min-width:0;">
              </div>
              <button type="button" class="ttm-calls-btn cf-phone-insert" data-target="2" title="Вставить номер и имя в форму контакта на странице ТТМ">→ ТТМ</button>
            </div>
            <div id="cf-contact-3" class="ttm-calls-contact-block" style="display:none;">
              <div class="ttm-calls-contact-row">
                <input type="text" id="cf-phone3" placeholder="Номер" style="flex:2;min-width:0;">
                <input type="text" id="cf-name3" placeholder="Имя" style="flex:2;min-width:0;">
                <input type="text" id="cf-ext3" placeholder="Доб." style="flex:0 0 54px;min-width:0;">
              </div>
              <button type="button" class="ttm-calls-btn cf-phone-insert" data-target="3" title="Вставить номер и имя в форму контакта на странице ТТМ">→ ТТМ</button>
            </div>
          </div>
          <div class="ttm-calls-row">
            <div class="ttm-calls-field">
              <label>График работы объекта</label>
              <input type="text" id="cf-schedule" placeholder="пн-пт 9-18 / 24/7">
            </div>
            <div class="ttm-calls-field">
              <label title="Электропитание на объекте (ЭП)">Электропитание</label>
              <input type="text" id="cf-power" placeholder="есть / стабильно">
            </div>
          </div>
        </div>

        <div class="ttm-calls-section ttm-calls-section-tpl-internet ttm-calls-cat-internet" data-wz="2">
          <div class="ttm-calls-section-head" style="color:#9fd1b0;">
            <span>🌐 Единый шаблон: Интернет / VPN / ТВ и др.</span>
          </div>
          <div class="ttm-calls-field" style="margin-bottom:2px;">
            <label>Перезагрузка оборудования</label>
            <input type="text" id="cf-reboot" placeholder="да / нет / перезагружали по питанию">
          </div>
        </div>

        <div class="ttm-calls-section ttm-calls-section-tpl-phone ttm-calls-cat-phone" data-wz="2">
          <div class="ttm-calls-section-head" style="color:#9db8f5;">
            <span>☎️ Шаблон: Телефония</span>
          </div>
          <div class="ttm-calls-field">
            <label title="Наличие Мини АТС и её проверка/перезагрузка">Мини АТС: проверка/перезагрузка</label>
            <input type="text" id="cf-pbxcheck">
          </div>
          <div class="ttm-calls-row">
            <div class="ttm-calls-field">
              <label>Проверка ТА</label>
              <input type="text" id="cf-tacheck">
            </div>
            <div class="ttm-calls-field">
              <label title="Принадлежность номера к ВАТС">Принадлежность ВАТС</label>
              <input type="text" id="cf-vats">
            </div>
          </div>
        </div>

        <div class="ttm-preview-card" id="cf-preview-card" data-wz="4">
          <div class="ttm-preview-head" id="cf-preview-toggle">
            <span><span id="cf-preview-arrow">▾</span> 👁️ Предпросмотр комментария</span>
            <span class="ttm-preview-meta" id="cf-preview-meta"></span>
            <button type="button" class="ttm-preview-copy" id="cf-preview-copy" title="Скопировать текст комментария">📋</button>
          </div>
          <pre class="ttm-preview-pre" id="cf-preview-text"></pre>
          <div class="ttm-preview-append">
            <label for="cf-append">✍️ Дописать в комментарий <span>— свой текст в конец, шаблон выше не стирается</span></label>
            <textarea id="cf-append" rows="2" placeholder="Что добавить в конец комментария…"></textarea>
          </div>
        </div>

        <div class="ttm-ready ttm-calls-hide-entry" id="cf-ready" data-wz="4"></div>
        <div class="ttm-calls-btnrow ttm-calls-cat-entry" style="display:none;">
          <button class="ttm-calls-btn ttm-calls-btn-call" id="cf-entry-to-request" title="Открыть «Запрос клиента» на этом тикете, вписать «ВХ имя номер - комментарий» и сохранить звонок в историю">📥 Записать в «Запрос клиента»</button>
        </div>
        <label class="ttm-calls-cat-entry ttm-calls-entry-auto" style="display:none;"><input type="checkbox" id="cf-entry-autosubmit" checked> Сразу нажать «ВЫПОЛНИТЬ» и «ДА»</label>
        <div class="ttm-wz-nav" id="cf-wz-nav">
          <button type="button" class="ttm-calls-btn" id="cf-wz-back">← Назад</button>
          <span class="ttm-wz-nav-hint" id="cf-wz-hint">Enter — дальше</span>
          <button type="button" class="ttm-calls-btn ttm-calls-btn-primary" id="cf-wz-next">Далее →</button>
        </div>
        <div class="ttm-calls-btnrow ttm-calls-hide-entry" data-wz="4">
          <button class="ttm-calls-btn ttm-calls-btn-call" id="cf-fill-call" title="Поставить куратором Панченко Евгений, канал обращения «Телефон» и вставить текст звонка в комментарий на странице ТТМ">📞 Заполнить Звонок</button>
          <button class="ttm-calls-btn ttm-calls-btn-email" id="cf-fill-email" title="Поставить куратором Панченко Евгений, канал обращения «E-mail» и вставить текст звонка в комментарий на странице ТТМ">📧 Заполнить почта</button>
        </div>
        <div class="ttm-calls-btnrow-sub">
          <button class="ttm-calls-btn ttm-calls-btn-primary" id="cf-save">💾 Сохранить</button>
          <button class="ttm-calls-btn" id="cf-copy">📋 Копия</button>
          <button class="ttm-calls-btn" id="cf-find">🔍 Найти</button>
          <button class="ttm-calls-btn" id="cf-clear">✕ Сброс</button>
          <span class="ttm-kbd-hint"><kbd>Ctrl</kbd>+<kbd>Enter</kbd> — заполнить звонок</span>
        </div>
        <div class="ttm-calls-status" id="cf-status"></div>
      </div>

      <div id="cf-tab-history" style="display:none;">
        <div class="ttm-calls-hist">
          <div class="ttm-calls-hist-title" style="display:flex;justify-content:space-between;align-items:center;">
            <span>История звонков</span>
            <button type="button" id="cf-export-csv" class="ttm-calls-btn" style="padding:5px 10px;font-size:11px;">📊 Выгрузить в Excel</button>
          </div>
          <div id="cf-history"></div>
        </div>
      </div>

      <div id="cf-tab-stats" style="display:none;padding:4px 2px;">
        <div id="cf-stats-content"></div>
      </div>

      <div id="cf-tab-favs" style="display:none;">
        <div class="ttm-calls-hist">
          <div class="ttm-calls-hist-title" style="display:flex;justify-content:space-between;align-items:center;">
            <span id="cf-favs-title">Избранные тикеты</span>
            <button type="button" id="cf-favs-open-all" class="ttm-calls-btn" style="padding:5px 10px;font-size:11px;">↗ Открыть все</button>
          </div>
          <div style="display:flex;gap:6px;margin-bottom:10px;">
            <input type="text" id="cf-favs-add" placeholder="Добавить: 8-значный номер ТТ" style="flex:1;min-width:0;background:rgba(24,27,32,0.78);border:1px solid rgba(255,255,255,0.12);border-radius:9px;padding:7px 10px;color:#f8fafc;font-size:12px;">
            <button type="button" id="cf-favs-add-btn" class="ttm-calls-btn ttm-calls-btn-primary">＋</button>
          </div>
          <div id="cf-favs-list"></div>
        </div>
      </div>

      <div id="cf-tab-mac" style="display:none;">
        <div class="ttm-calls-hist">
          <div class="ttm-calls-hist-title"><span>🔌 Производитель по MAC-адресу (OUI)</span></div>
          <div style="display:flex;gap:6px;margin-bottom:10px;">
            <input type="text" id="cf-mac-input" placeholder="00:1A:2B:3C:4D:5E" spellcheck="false" style="flex:1;min-width:0;background:rgba(24,27,32,0.78);border:1px solid rgba(255,255,255,0.12);border-radius:9px;padding:7px 10px;color:#f8fafc;font-size:12.5px;font-family:Consolas,'JetBrains Mono',monospace;">
            <button type="button" id="cf-mac-find" class="ttm-calls-btn ttm-calls-btn-primary">Определить</button>
          </div>
          <div id="cf-mac-result" style="font-size:12.5px;line-height:1.55;color:#cbd5e1;"></div>
          <div style="font-size:10.5px;color:#94a3b8;margin-top:8px;">Источник: metroethernet.ru/tools/oui · достаточно первых 6 hex-символов · результат кэшируется</div>
        </div>
      </div>

      <div id="cf-tab-settings" style="display:none;"></div>
    </div>
  `;
  document.body.appendChild(panel);
  callsApplyNyDecor();
  setupPanelDragAndPin(panel, panel.querySelector('.ttm-calls-header'), document.getElementById('cf-pin-calls'), 'calls', document.getElementById('cf-dock-calls'));

  // Сворачивание/разворачивание живого предпросмотра комментария (запоминаем в localStorage)
  const previewPre = document.getElementById('cf-preview-text');
  const previewArrow = document.getElementById('cf-preview-arrow');
  const setPreviewOpen = (open) => {
    if (previewPre) previewPre.style.display = open ? '' : 'none';
    if (previewArrow) previewArrow.textContent = open ? '▾' : '▸';
    try { localStorage.setItem('ttm_calls_preview_open', open ? '1' : '0'); } catch (e) {}
  };
  let initialPreviewOpen = true;
  try {
    const saved = localStorage.getItem('ttm_calls_preview_open');
    if (saved === '0') initialPreviewOpen = false;
  } catch (e) {}
  setPreviewOpen(initialPreviewOpen);

  document.getElementById('cf-preview-toggle').addEventListener('click', (e) => {
    if (e.target.closest('#cf-preview-copy')) return;
    setPreviewOpen(previewPre && previewPre.style.display === 'none');
  });
  document.getElementById('cf-preview-copy').addEventListener('click', (e) => {
    e.stopPropagation();
    callsCopy();
  });

  document.getElementById('ttm-calls-close').addEventListener('click', () => {
    panel.classList.remove('active');
    chrome.storage.local.remove('callsPanelOwner');
  });

  // Общая функция переключения - проще расширять, чем дублировать show/hide для каждой вкладки
  const callsSwitchTab = (activeId) => {
    ['cf-tab-form', 'cf-tab-history', 'cf-tab-stats', 'cf-tab-favs', 'cf-tab-mac', 'cf-tab-settings'].forEach(id => {
      document.getElementById(id).style.display = (id === activeId) ? '' : 'none';
    });
    ['cf-tab-btn-form', 'cf-tab-btn-history', 'cf-tab-btn-stats', 'cf-tab-btn-favs', 'cf-tab-btn-mac'].forEach(id => {
      document.getElementById(id).classList.toggle('active', id === 'cf-tab-btn-' + activeId.replace('cf-tab-', ''));
    });
    const setBtn = document.getElementById('cf-settings-toggle');
    if (setBtn) setBtn.classList.toggle('active', activeId === 'cf-tab-settings');
  };

  document.getElementById('cf-settings-toggle').addEventListener('click', () => {
    const tab = document.getElementById('cf-tab-settings');
    if (tab.style.display === 'none') {
      renderFeatureTogglesInto(tab);
      callsSwitchTab('cf-tab-settings');
    } else {
      callsSwitchTab('cf-tab-form');
    }
  });

  document.getElementById('cf-tab-btn-form').addEventListener('click', () => callsSwitchTab('cf-tab-form'));
  document.getElementById('cf-tab-btn-history').addEventListener('click', () => callsSwitchTab('cf-tab-history'));
  document.getElementById('cf-tab-btn-stats').addEventListener('click', () => {
    callsSwitchTab('cf-tab-stats');
    callsRenderStats();
  });
  document.getElementById('cf-tab-btn-favs').addEventListener('click', () => {
    callsSwitchTab('cf-tab-favs');
    callsRenderFavorites();
  });
  document.getElementById('cf-tab-btn-mac').addEventListener('click', () => {
    callsSwitchTab('cf-tab-mac');
    document.getElementById('cf-mac-input').focus();
  });
  document.getElementById('cf-mac-find').addEventListener('click', callsMacLookup);
  document.getElementById('cf-mac-input').addEventListener('keydown', (e) => {
    e.stopPropagation(); // горячие клавиши страницы не нужны, пока печатаем MAC
    if (e.key === 'Enter') callsMacLookup();
  });
  document.getElementById('cf-favs-open-all').addEventListener('click', () => {
    chrome.storage.local.get({ favoriteTickets: [] }, (d) => {
      const list = (d.favoriteTickets || []).map(String);
      if (list.length > 5 && !confirm(`Открыть ${list.length} вкладок сразу?`)) return;
      list.forEach(id => openTicketTab(callsBuildTicketUrl(id)));
    });
  });
  const favsAdd = () => {
    const inp = document.getElementById('cf-favs-add');
    const id = (inp.value || '').replace(/\D/g, '');
    if (id.length !== 8) { inp.style.borderColor = '#d46060'; return; }
    inp.style.borderColor = '';
    ttmUpdateFavorites(id, 'add', () => { inp.value = ''; });
  };
  document.getElementById('cf-favs-add-btn').addEventListener('click', favsAdd);
  document.getElementById('cf-favs-add').addEventListener('keydown', (e) => { if (e.key === 'Enter') favsAdd(); });

  document.getElementById('cf-export-csv').addEventListener('click', callsExportHistoryCsv);

  document.getElementById('cf-save').addEventListener('click', callsSave);
  document.getElementById('cf-entry-to-request').addEventListener('click', callsEntryToClientRequest);
  const entryAuto = document.getElementById('cf-entry-autosubmit');
  chrome.storage.local.get({ entryAutoSubmit: true }, (d) => { entryAuto.checked = d.entryAutoSubmit !== false; });
  entryAuto.addEventListener('change', () => chrome.storage.local.set({ entryAutoSubmit: entryAuto.checked }));
  document.getElementById('cf-copy').addEventListener('click', callsCopy);
  document.getElementById('cf-fill-call').addEventListener('click', () => callsFillCuratorAndComment('Телефон'));
  document.getElementById('cf-fill-email').addEventListener('click', () => callsFillCuratorAndComment('E-mail'));
  document.getElementById('cf-find').addEventListener('click', callsFind);
  document.getElementById('cf-open').addEventListener('click', callsOpenTicket);
  document.getElementById('cf-clear').addEventListener('click', callsClear);
  document.getElementById('cf-info').addEventListener('change', () => { callsApplyVisibility(); callsSaveDraft(); });

  panel.querySelectorAll('.ttm-cat-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const cat = chip.getAttribute('data-cat') || '';
      const sel = document.getElementById('cf-info');
      if (sel) {
        sel.value = cat;
        callsApplyVisibility();
        callsSaveDraft();
      }
    });
  });

  // Делегированный обработчик - кнопок "→ Вставить в ТТМ" теперь несколько (по одной на контакт)
  panel.querySelectorAll('.cf-phone-insert').forEach(btn => {
    btn.addEventListener('click', () => {
      const n = btn.getAttribute('data-target'); // "1", "2" или "3"
      const phone = document.getElementById('cf-phone' + n).value.trim();
      const name = document.getElementById('cf-name' + n).value.trim();
      const ext = document.getElementById('cf-ext' + n).value.trim();
      if (!phone) {
        callsShowStatus('⚠️ Сначала впиши номер в это поле', 'err');
        return;
      }
      callsInsertPhoneIntoTtm(ttmMacroPhoneWith7(phone), name, ext);
    });
  });

  // "+" рядом с заголовком "Контактные номера" - раскрывает второй, потом третий контакт
  document.getElementById('cf-add-contact').addEventListener('click', () => {
    const row2 = document.getElementById('cf-contact-2');
    const row3 = document.getElementById('cf-contact-3');
    const addBtn = document.getElementById('cf-add-contact');
    if (row2.style.display === 'none') {
      row2.style.display = '';
      if (row3.style.display !== 'none') addBtn.style.display = 'none'; // оба уже открыты - скрываем плюсик
    } else if (row3.style.display === 'none') {
      row3.style.display = '';
      addBtn.style.display = 'none'; // больше трёх контактов пока не поддерживаем
    }
  });

  // "+" у адреса — раскрывает второй, потом третий адрес (у L2 VPN вторая точка видна всегда)
  document.getElementById('cf-add-address').addEventListener('click', () => {
    const row2 = document.getElementById('cf-address-2');
    const row3 = document.getElementById('cf-address-3');
    const addBtn = document.getElementById('cf-add-address');
    if (row2.style.display === 'none') {
      row2.style.display = 'flex';
      document.getElementById('cf-address2').focus();
    } else if (row3.style.display === 'none') {
      row3.style.display = 'flex';
      addBtn.style.display = 'none';
      document.getElementById('cf-address3').focus();
    }
  });

  document.getElementById('cf-ticket').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') callsFind();
  });

  // Автосохранение черновика — при вводе в ЛЮБОЕ поле формы, чтобы перезагрузка страницы
  // не стирала то, что ещё не нажали "Сохранить" явно
  CALLS_FIELD_IDS.forEach(id => {
    const el = document.getElementById('cf-' + id);
    if (el) el.addEventListener('input', () => {
      callsUpdatePreview();
      callsScheduleDraftSave();
    });
  });
  ttmWireCallerMirror('cf-', () => { callsUpdatePreview(); callsScheduleDraftSave(); });
  ttmMountIdTags(document.getElementById('cf-identifier'));
  // «Проблемный номер» — тегами, как ИНН/ЛС: несколько номеров, ПКМ — правка,
  // при наведении — оператор и регион (kody.su через фон, с кэшем), ☁️ — проверка ВАТС
  ttmMountIdTags(document.getElementById('cf-phoneproblem'), TTM_PHONE_TAG_OPTS);
  cloudPbxBindVerdict(document.getElementById('cf-phoneproblem'), document.getElementById('cf-cloudpbx-verdict'));
  // Контактные номера: при наведении — оператор и регион, как на тегах «Проблемного номера»
  ['cf-phone1', 'cf-phone2', 'cf-phone3'].forEach(id => ttmWirePhoneOperatorHover(document.getElementById(id)));
  ttmWireOrgLookup({
    idEl: document.getElementById('cf-identifier'),
    orgEl: document.getElementById('cf-org'),
    hintEl: document.getElementById('cf-org-hint'),
    isEnabled: () => FEATURE_FLAGS.orgLookup !== false
  });

  callsWireSmartForm(panel);

  chrome.storage.local.get({ callLog: [], callDraft: null, callsCustomIssues: [], callsIssueUse: {} }, (data) => {
    CALLS_ISSUE_CUSTOM = data.callsCustomIssues || [];
    CALLS_ISSUE_USE = data.callsIssueUse || {};
    callsRenderHistory(data.callLog || []);
    callsRenderAutocomplete(data.callLog || []);
    if (data.callDraft) {
      callsSetValues(data.callDraft);
      callsShowStatus('Восстановлен несохранённый черновик', '');
    }
  });
  callsApplyVisibility();

  // Подсказка "город → регион/МРФ" — чисто справочная, для самого оператора (клиент часто
  // не называет регион сам). НЕ часть данных формы: никуда не сохраняется и не копируется.
  // Сразу — быстрая локальная подсказка по словарю, через паузу в наборе — уточнение через
  // геокодер (Nominatim/OpenStreetMap). Работает на всех полях адреса, включая точки L2 VPN
  callsWireAddressRegion('cf-address', 'cf-region-hint');
  callsWireAddressRegion('cf-address2', 'cf-region-hint2');
  callsWireAddressRegion('cf-address3', 'cf-region-hint3');

  // Подсказки-исправления адреса (Яндекс suggest-geo, без ключа): узнаёт улицу даже с
  // опечаткой. Клик по варианту подставляет исправленный адрес — оператор подтверждает глазами
  callsWireAddressSuggest('cf-address', 'cf-addr-suggest1');
  callsWireAddressSuggest('cf-address2', 'cf-addr-suggest2');
  callsWireAddressSuggest('cf-address3', 'cf-addr-suggest3');

  // Кнопка 🗺 у адреса — открыть в Яндекс.Картах: проверить адрес глазами и при
  // необходимости скопировать исправленный вариант (умный поиск Яндекса с подсказками)
  panel.querySelectorAll('.cf-addr-map').forEach(btn => btn.addEventListener('click', () => {
    const input = document.getElementById(btn.getAttribute('data-addr'));
    const addr = input ? input.value.trim() : '';
    if (!addr) { callsShowStatus('Сначала впиши адрес', 'warn'); return; }
    window.open('https://yandex.ru/maps/?text=' + encodeURIComponent(addr + ', Россия'), '_blank');
  }));

  // Кнопка 🔍 — открыть создание ТТ и найти услугу по адресу. Адрес нормализуется в
  // «город улица дом» (без запятых/типа улицы/корпуса), кладётся в pendingAddressSearch;
  // на создании ТТ watcher выберет «Искать по: Адрес услуги/проекта», впишет адрес и нажмёт «Найти»
  panel.querySelectorAll('.cf-addr-service').forEach(btn => btn.addEventListener('click', () => {
    const input = document.getElementById(btn.getAttribute('data-addr'));
    const raw = input ? input.value.trim() : '';
    if (!raw) { callsShowStatus('Сначала впиши адрес', 'warn'); return; }
    const addr = callsNormalizeAddressForSearch(raw);
    if (!addr) { callsShowStatus('Не удалось разобрать адрес', 'warn'); return; }
    const origin = (location.hostname === 'localhost' || location.hostname === '127.0.0.1') ? location.origin : 'https://www.ttm.rt.ru';
    chrome.storage.local.set({ pendingAddressSearch: { address: addr, at: Date.now() } }, () => {
      openTicketTab(origin + '/#/tickets/createticket');
      callsShowStatus('🔍 Открываю создание ТТ — найду услугу по адресу «' + addr + '»', '');
    });
  }));
}

// Навешивает подсказку региона/МРФ на поле адреса (локальный словарь + геокодер после паузы)
function callsWireAddressRegion(inputId, hintId) {
  const input = document.getElementById(inputId);
  const hint = document.getElementById(hintId);
  if (!input || !hint) return;
  input.addEventListener('input', (e) => {
    if (!FEATURE_FLAGS.regionLookup) {
      hint.textContent = '';
      clearTimeout(callsRegionLookupTimer);
      return;
    }
    const localRegion = callsFindRegionByCity(e.target.value);
    hint.textContent = callsRegionToMrf(localRegion) || '';
    clearTimeout(callsRegionLookupTimer);
    const query = e.target.value.trim();
    if (query.length < 5) return; // короткий текст — рано ещё дёргать сеть
    callsRegionLookupTimer = setTimeout(() => callsLookupRegionOnline(query, hint), 800);
  });
}

// Подсказки-исправления адреса: после паузы в наборе спрашиваем Яндекс suggest-geo и
// показываем до 3 вариантов, отличающихся от введённого. Клик — подставить исправленный адрес
function callsWireAddressSuggest(inputId, suggestId) {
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
        if (mySeq !== seq) return; // ввод уже сменился — ответ устарел
        // исправления Яндекса — в порядке ввода оператора, а не в порядке сервиса
        const list = ((r && r.suggestions) || []).map(s => callsReorderAddressLike(s, input.value)).filter(s => norm(s) !== norm(q)).slice(0, 3);
        if (!list.length) { hide(); return; }
        box.innerHTML = '';
        box.style.display = 'flex';
        list.forEach(s => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'cf-addr-suggest-item';
          b.textContent = '✏️ ' + s;
          b.title = 'Исправить адрес на этот вариант';
          b.addEventListener('click', () => {
            input.value = s;
            input.dispatchEvent(new Event('input', { bubbles: true })); // обновит регион, черновик и подсказки
            hide();
            input.focus();
          });
          box.appendChild(b);
        });
      }).catch(hide);
    }, 700);
  });
  // задержка, чтобы клик по подсказке успел сработать до скрытия по потере фокуса
  input.addEventListener('blur', () => setTimeout(hide, 250));
}

let callsRegionLookupTimer = null;
let callsRegionLookupSeq = 0; // счётчик, чтобы устаревший ответ не перезаписал более новый ввод

function callsLookupRegionOnline(query, hint) {
  const seq = ++callsRegionLookupSeq;
  hint.textContent = '🔎 Уточняю регион...';

  chrome.runtime.sendMessage({ action: 'lookupRegion', query }).then(response => {
    if (seq !== callsRegionLookupSeq) return; // пока ждали ответ, ввод уже сменился - этот ответ устарел
    const region = (response && response.region) || callsFindRegionByCity(query);
    const mrf = callsRegionToMrf(region);
    hint.textContent = mrf || (region ? `${region} (МРФ не определён)` : 'Регион не найден');
  }).catch(() => {
    if (seq !== callsRegionLookupSeq) return;
    hint.textContent = callsRegionToMrf(callsFindRegionByCity(query)) || '';
  });
}

let callsDraftSaveTimer = null;

// Не пишем в storage на каждую букву — ждём паузу в наборе (500мс), это и дешевле,
// и не создаёт лишних срабатываний storage.onChanged на каждый чих
function callsScheduleDraftSave() {
  clearTimeout(callsDraftSaveTimer);
  callsDraftSaveTimer = setTimeout(callsSaveDraft, 500);
}

function callsSaveDraft() {
  const values = callsGetValues();
  // Если форма пустая целиком — нечего хранить как черновик, просто убираем старый (если был)
  const hasAnyValue = Object.values(values).some(v => v);
  if (!hasAnyValue) {
    chrome.storage.local.remove('callDraft');
    return;
  }
  chrome.storage.local.set({ callDraft: values });
}

function callsClearDraft() {
  clearTimeout(callsDraftSaveTimer);
  chrome.storage.local.remove('callDraft');
}

function callsGetValues() {
  const values = {};
  CALLS_FIELD_IDS.forEach(id => {
    values[id] = (document.getElementById('cf-' + id).value || '').trim();
  });
  return values;
}

function callsSetValues(values) {
  CALLS_FIELD_IDS.forEach(id => {
    const el = document.getElementById('cf-' + id);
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
  ttmSyncIdTags(document.getElementById('cf-identifier'));
  ttmSyncIdTags(document.getElementById('cf-phoneproblem'));
  // Раскрываем дополнительные адреса, если в загруженной записи они есть
  if (values.address2) document.getElementById('cf-address-2').style.display = 'flex';
  if (values.address3) document.getElementById('cf-address-3').style.display = 'flex';
  callsApplyVisibility();

  // Раскрываем контакты 2/3, если в загруженной записи там что-то есть - иначе они бы
  // остались скрыты, а значения внутри невидимы
  const row2 = document.getElementById('cf-contact-2');
  const row3 = document.getElementById('cf-contact-3');
  const addBtn = document.getElementById('cf-add-contact');
  // Пустая строка снимает inline-скрытие и отдаёт раскладку CSS (в компактном виде блок — flex-строка)
  if (values.phone2 || values.name2) row2.style.display = '';
  if (values.phone3 || values.name3) row3.style.display = '';
  if (row2.style.display !== 'none' && row3.style.display !== 'none') addBtn.style.display = 'none';

  // Форма очищена (сброс / сохранили / записали «Вход») — новый звонок начнётся с шага 1
  if (!Object.values(values || {}).some(v => v)) {
    callsTimerStop();
    callsWizardGo(1, { focus: false });
    const kc = document.getElementById('cf-known-caller');
    if (kc) { kc.style.display = 'none'; kc.innerHTML = ''; }
  }
}

function callsShowStatus(text, cls) {
  const el = document.getElementById('cf-status');
  if (!el) return;
  el.textContent = text;
  el.className = 'ttm-calls-status' + (cls ? ' ' + cls : '');
}

function callsApplyVisibility() {
  const category = document.getElementById('cf-info').value;
  const isPhone = category === 'Телефон' || category === 'ВАТС';
  const isEntry = category === 'Вход';
  // Всё кроме «Телефон» и короткого сценария «Вход» идёт по единому шаблону «Интернет»
  // (Интернет, Телевизор, ВПН, Видеонаблюдение, Wi-Fi, Другое и т.д.)
  const isInternetTemplate = !isPhone && !isEntry;

  document.querySelectorAll('.ttm-calls-cat-phone').forEach(el => {
    el.style.display = isPhone ? '' : 'none';
  });
  document.querySelectorAll('.ttm-calls-cat-internet').forEach(el => {
    el.style.display = isInternetTemplate ? '' : 'none';
  });

  // "Вход" - отдельный короткий сценарий (например, уточнили статус заявки у клиента), не
  // полноценная регистрация обращения: показываем только само поле комментария, а обычные поля
  // (адрес, суть проблемы, ИНН/ЛС, контакты, график работы) прячем - они тут не нужны
  document.querySelectorAll('.ttm-calls-cat-entry').forEach(el => {
    el.style.display = isEntry ? '' : 'none';
  });
  document.querySelectorAll('.ttm-calls-hide-entry').forEach(el => {
    el.style.display = isEntry ? 'none' : '';
  });

  // Подсветка активного чипа категории, цветовой темы панели и бейджа активного шаблона
  const panel = document.getElementById('ttm-calls-panel');
  if (panel) {
    panel.setAttribute('data-template', isPhone ? 'phone' : (isEntry ? 'entry' : 'internet'));
    panel.querySelectorAll('.ttm-cat-chip').forEach(chip => {
      chip.classList.toggle('active', chip.getAttribute('data-cat') === category);
      chip.classList.remove('ttm-suggest');
    });
  }
  const tplPill = document.getElementById('cf-template-pill');
  if (tplPill) {
    if (isPhone) tplPill.textContent = category === 'ВАТС' ? '☎️ Шаблон: Телефон · ВАТС' : '☎️ Шаблон: Телефон';
    else if (isEntry) tplPill.textContent = '📥 Режим: Вход';
    else tplPill.textContent = category && category !== 'Интернет'
      ? `🌐 Интернет · ${category}`
      : '🌐 Шаблон: Интернет';
  }

  // Заготовка текста подставляется один раз при переключении на "Вход", только если поле
  // ещё пустое - не перетирает то, что человек уже успел написать сам
  if (isEntry) {
    const entryField = document.getElementById('cf-entry-comment');
    if (entryField && !entryField.value.trim()) {
      entryField.value = 'Уточнил статус заявки';
    }
  }

  // Адреса: у L2 VPN всегда две точки (А и Б, между которыми связь), у остальных категорий
  // второй/третий адрес добавляется плюсиком и держится, пока в нём есть текст
  const isL2 = category === 'L2 VPN';
  const addrLabel = document.getElementById('cf-address-label');
  if (addrLabel) addrLabel.textContent = isL2 ? 'Точка А (первая точка)' : 'Адрес предоставления услуги';
  const addr2Label = document.getElementById('cf-address2-label');
  if (addr2Label) addr2Label.textContent = isL2 ? 'Точка Б (вторая точка)' : 'Второй адрес';
  const addrRow2 = document.getElementById('cf-address-2');
  const addrRow3 = document.getElementById('cf-address-3');
  const addAddrBtn = document.getElementById('cf-add-address');
  if (addrRow2 && addrRow3) {
    if (isL2) {
      addrRow2.style.display = 'flex';
      addrRow3.style.display = 'none';
    } else {
      if (!document.getElementById('cf-address2').value.trim()) addrRow2.style.display = 'none';
      if (!document.getElementById('cf-address3').value.trim()) addrRow3.style.display = 'none';
    }
    if (addAddrBtn) {
      addAddrBtn.style.display = (!isL2 && (addrRow2.style.display === 'none' || addrRow3.style.display === 'none')) ? '' : 'none';
    }
  }

  callsUpdateIssueSuggest();
  callsUpdatePreview();
}

function callsUpdatePreview() {
  const pre = document.getElementById('cf-preview-text');
  if (!pre) return;
  const values = callsGetValues();
  const full = ttmBuildCallText(values, ttmMacroPhoneNo7);
  const extra = (values.append || '').trim();
  // В предпросмотре — только текст шаблона (он неудаляемый), дописка живёт в своём поле ниже
  pre.textContent = extra ? ttmBuildCallText({ ...values, append: '' }, ttmMacroPhoneNo7) : full;
  const meta = document.getElementById('cf-preview-meta');
  if (meta) {
    const linesCount = full ? full.split('\n').length : 0;
    meta.textContent = `${linesCount} стр. · ${full.length} симв.${extra ? ' · + дописка' : ''}`;
  }
  callsUpdateSmartState();
}

// ============ Форма звонка: быстрые кнопки, Да/Нет, готовность, узнавание номера, шаги ============
// Всё работает поверх тех же полей cf-*: шаблон комментария, черновик и история не меняются.
// Пошаговый вид — только CSS по data-wz у блоков, поэтому «Форма» и «Шаги» переключаются мгновенно
// и без потери введённого.

let CALLS_ISSUE_TOP = { internet: [], vpn: [], phone: [] };
let CALLS_LOG_CACHE = [];
// Свои причины поломки: [{ text, ttmType, group }] — group: internet | vpn | phone.
// ttmType пустой — тип ТТМ угадывается по ключевым словам, как для свободного текста
let CALLS_ISSUE_CUSTOM = [];
// Счётчики кликов по кнопкам «Сути проблемы» для адаптивного порядка: { 'internet|текст': { n, last } }
let CALLS_ISSUE_USE = {};
// Сколько кнопок «Сути проблемы» видно сразу (частые); остальные — под кнопкой «…»
const CALLS_ISSUE_MAIN_LIMIT = 6;
// Для Интернета и VPN кнопки называются как пункты «Тип обращения» в ТТМ — тогда на регистрации
// ТТ он выбирается сам без угадывания
const CALLS_ISSUE_DEFAULTS = {
  internet: ['Недоступность услуги', 'Уменьшение скорости', 'Ухудшение QoS', 'Физическое повреждение линии', 'Физическая неисправность оборудования'],
  vpn: ['Недоступность услуги', 'Уменьшение скорости', 'Периодические прерывания', 'Потеря пакетов', 'Физическое повреждение линии'],
  phone: ['Нет гудка', 'Не проходят входящие', 'Не проходят исходящие', 'Помехи на линии', 'Плохая слышимость']
};
function callsIssueGroup(cat) {
  if (cat === 'Телефон' || cat === 'ВАТС') return 'phone';
  if (cat === 'Вход') return 'entry';
  return /VPN|ВПН/.test(cat || '') ? 'vpn' : 'internet';
}
const CALLS_YN_FIELDS = ['reboot', 'power', 'pbxcheck', 'tacheck', 'vats'];
const CALLS_REQUIRED = {
  common: [['info', 'тип обращения'], ['ticket', 'номер ТТ'], ['name', 'имя'], ['issue', 'суть проблемы'],
    ['issuetime', 'время возникновения'], ['address', 'адрес'], ['phone1', 'контактный номер'],
    ['schedule', 'график работы'], ['power', 'электропитание']],
  internet: [['reboot', 'перезагрузка']],
  phone: [['phoneproblem', 'проблемный номер'], ['pbxcheck', 'мини АТС'], ['tacheck', 'проверка ТА'], ['vats', 'ВАТС']]
};

function callsTemplateOf(cat) {
  return (cat === 'Телефон' || cat === 'ВАТС') ? 'phone' : (cat === 'Вход' ? 'entry' : 'internet');
}

function callsSetField(id, value) {
  const el = document.getElementById('cf-' + id);
  if (!el) return;
  el.value = value;
  ttmSyncIdTags(el); // поле-теги (ИНН/ЛС, проблемный номер): программная вставка тоже видна как теги
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

// Частые формулировки «Сути проблемы» из своей же истории (минимум 2 раза) —
// добавляются к стандартным кнопкам и своим причинам, если их там ещё нет
function callsComputeIssueTop(log) {
  const counts = { internet: new Map(), vpn: new Map(), phone: new Map() };
  (log || []).forEach(r => {
    const g = callsIssueGroup(r.info);
    if (g === 'entry' || !r.issue) return;
    const v = String(r.issue).trim();
    if (!v || v.length > 60) return;
    const k = v.toLowerCase();
    const e = counts[g].get(k) || { v, n: 0 };
    e.n++;
    counts[g].set(k, e);
  });
  const out = {};
  ['internet', 'vpn', 'phone'].forEach(g => {
    const own = [...counts[g].values()].filter(e => e.n >= 2).sort((a, b) => b.n - a.n).map(e => e.v);
    const seen = new Set(CALLS_ISSUE_DEFAULTS[g].map(x => x.toLowerCase()));
    out[g] = own.filter(x => !seen.has(x.toLowerCase())).slice(0, g === 'phone' ? 3 : 2);
  });
  return out;
}

// Список кнопок «Сути проблемы»: стандартные ТТМ → свои причины → частые из истории.
// Сортировка по кликам (частые наверх), при равных кликах исходный порядок сохраняется.
// useByLower — счётчики группы: { 'текст lower': { n, last } }
function callsMergeIssueList(defaults, custom, own, useByLower) {
  const seen = new Set();
  const list = [];
  [...defaults, ...custom, ...own].forEach(v => {
    const k = String(v).toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    list.push(v);
  });
  return list
    .map((v, i) => ({ v, i, n: (useByLower[String(v).toLowerCase()] || {}).n || 0 }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map(x => x.v);
}

function callsRenderIssueChips() {
  const box = document.getElementById('cf-issue-chips');
  if (!box) return;
  const t = callsIssueGroup(document.getElementById('cf-info')?.value || '');
  if (t === 'entry') { box.innerHTML = ''; return; }
  const customOn = FEATURE_FLAGS.callsCustomIssues !== false;
  const custom = customOn ? CALLS_ISSUE_CUSTOM.filter(c => c.group === t) : [];
  const useByLower = {};
  Object.keys(CALLS_ISSUE_USE).forEach(k => {
    const sep = k.indexOf('|');
    if (sep > 0 && k.slice(0, sep) === t) useByLower[k.slice(sep + 1)] = CALLS_ISSUE_USE[k];
  });
  const list = callsMergeIssueList(CALLS_ISSUE_DEFAULTS[t], custom.map(c => c.text), CALLS_ISSUE_TOP[t] || [], useByLower);
  const cur = (document.getElementById('cf-issue')?.value || '').trim().toLowerCase();
  const expanded = box.classList.contains('expanded');
  const html = list.map((v, i) => {
    const own = custom.find(c => c.text.toLowerCase() === v.toLowerCase());
    // сверх лимита — только под «…» (активная кнопка видна всегда, даже если редкая)
    const extra = customOn && i >= CALLS_ISSUE_MAIN_LIMIT ? ' ttm-qchip-extra' : '';
    const cls = 'ttm-qchip' + (own ? ' ttm-qchip-own' : '') + extra + (v.toLowerCase() === cur ? ' active' : '');
    const title = own ? 'Своя причина' + (own.ttmType ? ' → ТТМ: ' + own.ttmType : ' (тип по ключевым словам)') + ' · ПКМ — изменить' : v;
    return `<button type="button" class="${cls}" data-issue="${ttmEsc(v)}" title="${ttmEsc(title)}">${ttmEsc(v)}</button>`;
  }).join('');
  const more = customOn ? `<button type="button" class="ttm-qchip ttm-qchip-more" id="cf-issue-more" title="${expanded ? 'Свернуть список причин' : 'Весь список причин'}">${expanded ? '⌃' : '…'}</button>` : '';
  const add = customOn ? '<button type="button" class="ttm-qchip ttm-qchip-add" id="cf-issue-add" title="Свои причины поломки: добавить / изменить / удалить">＋</button>' : '';
  if (box.innerHTML !== html + more + add) box.innerHTML = html + more + add;
}

// Клик по кнопке «Сути проблемы» — счётчик для адаптивного порядка (частые наверх).
// Кэш обновляется сразу, запись — через общую блокировку; storage.onChanged сверит кэш с хранилищем
function callsIssueUseBump(group, text) {
  const k = group + '|' + String(text).toLowerCase();
  const e = CALLS_ISSUE_USE[k] || { n: 0, last: 0 };
  CALLS_ISSUE_USE[k] = { n: e.n + 1, last: Date.now() };
  callsRenderIssueChips();
  ttmLockedUpdate({ callsIssueUse: {} }, (data) => {
    const use = { ...(data.callsIssueUse || {}) };
    const cur = use[k] || { n: 0, last: 0 };
    use[k] = { n: cur.n + 1, last: Date.now() };
    return { set: { callsIssueUse: use } };
  });
}

// ============ Редактор своих причин поломки (кнопка ＋ у чипов «Сути проблемы») ============
let CALLS_ISSUE_EDIT_IDX = -1; // индекс редактируемой причины в CALLS_ISSUE_CUSTOM, -1 — новая

function callsIssueEditorTypes() {
  const sel = document.getElementById('cf-issue-custom-type');
  if (!sel) return;
  const opt = (t) => `<option value="${ttmEsc(t)}">${ttmEsc(t)}</option>`;
  // vpn-список ТТМ — надмножество интернетного, телефония — свои стандартные кнопки
  sel.innerHTML = '<option value="">— не привязывать —</option>'
    + '<optgroup label="ТТМ: Интернет / VPN">' + TTM_REG_ISSUE_TYPES.vpn.map(opt).join('') + '</optgroup>'
    + '<optgroup label="ТТМ: телефония">' + CALLS_ISSUE_DEFAULTS.phone.map(opt).join('') + '</optgroup>';
}

function callsRenderIssueEditor() {
  const list = document.getElementById('cf-issue-editor-list');
  if (!list) return;
  const t = callsIssueGroup(document.getElementById('cf-info')?.value || '');
  list.innerHTML = CALLS_ISSUE_CUSTOM.map((c, i) => ({ c, i })).filter(x => x.c.group === t).map(({ c, i }) => `
    <div class="ttm-issue-editor-item">
      <span class="ttm-issue-editor-name" title="${ttmEsc(c.text)}">${ttmEsc(c.text)}</span>
      <span class="ttm-issue-editor-link" title="${ttmEsc(c.ttmType || 'без привязки')}">→ ${ttmEsc(c.ttmType || 'по ключевым словам')}</span>
      <button type="button" data-edit="${i}" title="Изменить">✎</button>
      <button type="button" class="ttm-issue-editor-del" data-del="${i}" title="Удалить">✕</button>
    </div>`).join('');
}

function callsToggleIssueEditor(open) {
  const box = document.getElementById('cf-issue-editor');
  if (!box) return;
  const on = open != null ? open : !box.classList.contains('on');
  box.classList.toggle('on', on);
  if (!on) return;
  CALLS_ISSUE_EDIT_IDX = -1;
  document.getElementById('cf-issue-custom-text').value = '';
  document.getElementById('cf-issue-custom-group').value = callsIssueGroup(document.getElementById('cf-info')?.value || '');
  callsIssueEditorTypes();
  document.getElementById('cf-issue-custom-type').value = '';
  callsRenderIssueEditor();
  document.getElementById('cf-issue-custom-text').focus();
}

function callsIssueEditorEdit(idx) {
  const c = CALLS_ISSUE_CUSTOM[idx];
  if (!c) return;
  CALLS_ISSUE_EDIT_IDX = idx;
  document.getElementById('cf-issue-custom-text').value = c.text;
  document.getElementById('cf-issue-custom-group').value = c.group;
  callsIssueEditorTypes();
  document.getElementById('cf-issue-custom-type').value = c.ttmType || '';
  document.getElementById('cf-issue-custom-text').focus();
}

function callsIssueEditorSave() {
  const text = document.getElementById('cf-issue-custom-text').value.trim();
  if (!text) { callsShowStatus('⚠️ Впиши свою формулировку причины', 'err'); return; }
  const group = document.getElementById('cf-issue-custom-group').value;
  const ttmType = document.getElementById('cf-issue-custom-type').value;
  const idx = CALLS_ISSUE_EDIT_IDX;
  ttmLockedUpdate({ callsCustomIssues: [] }, (data) => {
    const list = (data.callsCustomIssues || []).slice();
    const entry = { text, ttmType, group };
    if (idx >= 0 && list[idx]) list[idx] = entry;
    else {
      const dup = list.findIndex(c => c.group === group && c.text.toLowerCase() === text.toLowerCase());
      if (dup >= 0) list[dup] = entry; else list.push(entry);
    }
    CALLS_ISSUE_CUSTOM = list;
    return { set: { callsCustomIssues: list }, after: () => { callsRenderIssueChips(); callsRenderIssueEditor(); } };
  });
  CALLS_ISSUE_EDIT_IDX = -1;
  document.getElementById('cf-issue-custom-text').value = '';
  document.getElementById('cf-issue-custom-type').value = '';
  callsShowStatus('✅ Своя причина сохранена: ' + text + (ttmType ? ' → ' + ttmType : ''), '');
  callsToggleIssueEditor(false); // сохранил — редактор закрылся, список кнопок уже обновлён
}

function callsIssueEditorDelete(idx) {
  ttmLockedUpdate({ callsCustomIssues: [] }, (data) => {
    const list = (data.callsCustomIssues || []).filter((_, i) => i !== idx);
    CALLS_ISSUE_CUSTOM = list;
    return { set: { callsCustomIssues: list }, after: () => { callsRenderIssueChips(); callsRenderIssueEditor(); } };
  });
  if (CALLS_ISSUE_EDIT_IDX === idx) {
    CALLS_ISSUE_EDIT_IDX = -1;
    document.getElementById('cf-issue-custom-text').value = '';
    document.getElementById('cf-issue-custom-type').value = '';
  }
}

function callsQuickTime(kind) {
  const now = new Date();
  const dm = (d) => d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
  if (kind === 'now') return `${dm(now)} с ${now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
  if (kind === 'morning') return `${dm(now)} с утра`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  return `с ${dm(y)} (со вчера)`;
}

function callsMountYesNo() {
  CALLS_YN_FIELDS.forEach(id => {
    const inp = document.getElementById('cf-' + id);
    const label = inp && inp.closest('.ttm-calls-field')?.querySelector('label');
    if (!label || label.querySelector('.ttm-yn')) return;
    label.classList.add('ttm-yn-label');
    const g = document.createElement('span');
    g.className = 'ttm-yn';
    g.innerHTML = [['Да', 'on-yes', 'Да'], ['Нет', 'on-no', 'Нет'], ['Не знает', 'on-unk', '?']]
      .map(([v, c, t]) => `<button type="button" data-v="${v}" data-c="${c}" title="${v}">${t}</button>`).join('');
    g.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      e.preventDefault();
      callsSetField(id, inp.value.trim() === b.dataset.v ? '' : b.dataset.v);
    });
    label.appendChild(g);
  });
}

function callsSyncYesNo() {
  CALLS_YN_FIELDS.forEach(id => {
    const inp = document.getElementById('cf-' + id);
    const g = inp && inp.closest('.ttm-calls-field')?.querySelector('.ttm-yn');
    if (!g) return;
    const val = inp.value.trim().toLowerCase();
    g.querySelectorAll('button').forEach(b => {
      b.classList.remove('on-yes', 'on-no', 'on-unk');
      if (val && val === b.dataset.v.toLowerCase()) b.classList.add(b.dataset.c);
    });
  });
}

function callsComputeReadiness() {
  const v = callsGetValues();
  const t = callsTemplateOf(v.info);
  if (t === 'entry') return null;
  if (!Object.entries(v).some(([k, x]) => x && k !== 'info')) return null; // форма ещё пустая
  const req = [...CALLS_REQUIRED.common, ...(CALLS_REQUIRED[t] || [])];
  const missing = req.filter(([id]) => !v[id]);
  return { total: req.length, done: req.length - missing.length, missing };
}

function callsRenderReady() {
  const el = document.getElementById('cf-ready');
  if (!el) return;
  const r = callsComputeReadiness();
  if (!r) { el.className = 'ttm-ready'; el.innerHTML = ''; return; }
  const pct = Math.round((r.done / r.total) * 100);
  const bar = `<div class="ttm-meter"><div class="ttm-meter-track"><div class="ttm-meter-fill${r.missing.length ? '' : ' is-full'}" style="width:${pct}%"></div></div><span class="ttm-meter-num">${r.done}/${r.total}</span></div>`;
  if (!r.missing.length) {
    el.className = 'ttm-ready is-ok';
    el.innerHTML = bar + '<div class="ttm-ready-ok">✓ Всё нужное заполнено</div>';
    return;
  }
  el.className = 'ttm-ready';
  el.innerHTML = bar + '<div class="ttm-miss-chips">' +
    r.missing.map(([id, l]) => `<a class="ttm-miss-chip" data-go-field="${ttmEsc(id)}" title="Поставить курсор в это поле">＋ ${ttmEsc(l)}</a>`).join('') + '</div>';
}

function callsFocusField(id) {
  const panel = document.getElementById('ttm-calls-panel');
  if (!panel) return;
  if (id === 'info') {
    callsWizardGo(1, { focus: false });
    panel.querySelector('.ttm-cat-chip')?.focus();
    return;
  }
  const el = document.getElementById('cf-' + id);
  if (!el) return;
  const stepEl = el.closest('[data-wz]');
  if (stepEl && callsIsWizard()) callsWizardGo(stepEl.dataset.wz, { focus: false });
  const target = el.closest('.ttm-calls-field')?.querySelector('.ttm-tags-input') || el;
  try { target.scrollIntoView({ block: 'center' }); } catch (e) {}
  target.focus();
}

// --- Таймер звонка в шапке: с первого ввода до сохранения / сброса ---
let CALLS_TIMER_START = 0;
let CALLS_TIMER_INT = null;
function callsTimerTick() {
  const el = document.getElementById('cf-call-timer');
  if (!el || !CALLS_TIMER_START) return;
  const s = Math.floor((Date.now() - CALLS_TIMER_START) / 1000);
  el.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
function callsTimerStart() {
  if (CALLS_TIMER_START) return;
  CALLS_TIMER_START = Date.now();
  const el = document.getElementById('cf-call-timer');
  if (el) el.style.display = '';
  callsTimerTick();
  CALLS_TIMER_INT = setInterval(callsTimerTick, 1000);
}
function callsTimerStop() {
  clearInterval(CALLS_TIMER_INT);
  CALLS_TIMER_INT = null;
  CALLS_TIMER_START = 0;
  const el = document.getElementById('cf-call-timer');
  if (el) { el.style.display = 'none'; el.textContent = ''; }
}

// --- Узнавание номера по истории звонков ---
let CALLS_KC_TIMER = null;
let CALLS_KC_LAST = null;
function callsCheckKnownCaller() {
  const box = document.getElementById('cf-known-caller');
  if (!box) return;
  const hide = () => { box.style.display = 'none'; box.innerHTML = ''; CALLS_KC_LAST = null; };
  const digits = ttmPhoneDigits(document.getElementById('cf-callerphone')?.value || '');
  if (digits.length < 10) return hide();
  const key = digits.slice(-10);
  const matches = (CALLS_LOG_CACHE || []).filter(r =>
    ['callerphone', 'phone1', 'phone2', 'phone3'].some(f => r[f] && ttmPhoneDigits(r[f]).slice(-10) === key));
  if (!matches.length) return hide();
  matches.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const last = matches[0];
  CALLS_KC_LAST = last;
  const n = matches.length;
  const word = (n % 10 === 1 && n % 100 !== 11) ? 'звонок' : ((n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? 'звонка' : 'звонков');
  const sub = [last.name || 'без имени', last.org, last.date ? `последний ${last.date}${last.time ? ' ' + last.time : ''}` : '', last.ticket ? `ТТ ${last.ticket}` : '']
    .filter(Boolean).map(ttmEsc).join(' · ');
  const isEntryNow = document.getElementById('cf-info')?.value === 'Вход';
  box.innerHTML = `
    <div><b>Этот номер уже звонил</b> · ${n} ${word}</div>
    <div class="kc-sub">${sub}</div>
    <div class="kc-btns">
      <button type="button" data-kc="fill" title="Имя, организация, ИНН/ЛС, адрес и график — только в пустые поля">Подставить данные</button>
      ${last.ticket && !isEntryNow ? `<button type="button" class="kc-entry" data-kc="entry">Это «Вход» по ТТ ${ttmEsc(last.ticket)}</button>` : ''}
    </div>`;
  box.style.display = '';
}

function callsKnownCallerAction(kind) {
  const last = CALLS_KC_LAST;
  if (!last) return;
  const fillEmpty = (id) => {
    const el = document.getElementById('cf-' + id);
    if (el && !el.value.trim() && last[id]) callsSetField(id, last[id]);
  };
  if (kind === 'fill') {
    ['name', 'org', 'identifier', 'address', 'schedule'].forEach(fillEmpty);
    ttmSyncIdTags(document.getElementById('cf-identifier'));
    callsShowStatus('Данные подставлены из прошлого звонка', 'ok');
  } else if (kind === 'entry') {
    callsSetField('ticket', last.ticket);
    fillEmpty('name');
    const sel = document.getElementById('cf-info');
    sel.value = 'Вход';
    callsApplyVisibility();
    const onTicket = location.href.includes(String(last.ticket));
    callsShowStatus(onTicket
      ? 'Вход по этому ТТ: впиши комментарий и нажми «Записать в Запрос клиента»'
      : `Вход по ТТ ${last.ticket}: открой тикет кнопкой «↗ Открыть», затем «Записать в Запрос клиента»`, '');
    document.getElementById('cf-entry-comment')?.focus();
  }
  callsUpdatePreview();
  callsSaveDraft();
  callsCheckKnownCaller();
}

// --- Пошаговый вид ---
function callsIsWizard() {
  return FEATURE_FLAGS.callsWizard === true;
}

function callsApplyLayout() {
  const panel = document.getElementById('ttm-calls-panel');
  if (!panel) return;
  const wiz = callsIsWizard();
  panel.dataset.density = FEATURE_FLAGS.callsCompact === false ? 'normal' : 'compact';
  if (panel.dataset.layout !== (wiz ? 'wizard' : 'form')) {
    panel.dataset.layout = wiz ? 'wizard' : 'form';
    panel.dataset.step = panel.dataset.step || '1';
  }
  const b = document.getElementById('cf-layout-toggle');
  if (b) {
    b.textContent = wiz ? 'Форма' : 'Шаги';
    b.title = wiz ? 'Показать всё одной формой' : 'Показать по шагам: 1 Кто звонит → 2 Проблема → 3 Контакты → 4 Подтверждение';
  }
  callsWizardRender();
}

function callsWizardRender() {
  const panel = document.getElementById('ttm-calls-panel');
  if (!panel) return;
  const step = Number(panel.dataset.step || 1);
  panel.querySelectorAll('.ttm-wz-stepbtn').forEach(b => {
    const n = Number(b.dataset.go);
    b.classList.toggle('cur', n === step);
    b.classList.toggle('done', n < step);
  });
  const sumEl = document.getElementById('cf-wz-summary-text');
  if (sumEl) {
    const v = callsGetValues();
    const catEmoji = { 'Интернет': '🌐', 'Телефон': '☎️', 'Вход': '📥', 'IP VPN': '🔐', 'L2 VPN': '🔗', 'Wi-Fi': '📶', 'Телевизор': '📺', 'Видеонаблюдение': '📹', 'Другое': '⚙️' };
    const chips = [];
    if (v.name || v.callerphone) chips.push({ go: 1, t: '👤 ' + [v.name, v.callerphone].filter(Boolean).join(' ') });
    if (v.info || v.issue) chips.push({ go: 2, t: (catEmoji[v.info] || '🌐') + ' ' + [v.info, v.issue].filter(Boolean).join(' · ') });
    if (v.phone1 || v.schedule) chips.push({ go: 3, t: '📱 ' + [v.phone1, v.schedule].filter(Boolean).join(' · ') });
    const html = chips.length
      ? chips.map(c => `<button type="button" class="ttm-wz-chip" data-go="${c.go}" title="Вернуться к шагу ${c.go}">${ttmEsc(c.t)}</button>`).join('')
      : '<span style="color:#6f7782;">Шаг 1 ещё не заполнен</span>';
    if (sumEl.innerHTML !== html) {
      sumEl.innerHTML = html;
      sumEl.querySelectorAll('.ttm-wz-chip').forEach(ch => ch.addEventListener('click', () => {
        const cur = Number(panel.dataset.step || 1);
        const n = Number(ch.dataset.go);
        // вперёд — только через валидацию текущего шага, назад — свободно
        if (n > cur) callsWizardNext(); else callsWizardGo(n);
      }));
    }
  }
}

function callsWizardGo(step, opts) {
  const panel = document.getElementById('ttm-calls-panel');
  if (!panel) return;
  const focus = !opts || opts.focus !== false;
  const n = Math.max(1, Math.min(4, Number(step) || 1));
  panel.dataset.step = String(n);
  callsWizardRender();
  if (!callsIsWizard() || panel.dataset.template === 'entry') return;
  const body = panel.querySelector('.ttm-calls-body');
  if (body) body.scrollTop = 0;
  if (!focus) return;
  const inputs = Array.from(panel.querySelectorAll(`#cf-tab-form [data-wz="${n}"] input:not([type=checkbox]):not([type=hidden])`))
    .filter(el => el.offsetParent !== null && !el.disabled);
  const target = inputs.find(el => !el.value.trim()) || inputs[0];
  if (target) target.focus();
}

function callsWizardNext() {
  const panel = document.getElementById('ttm-calls-panel');
  if (!panel) return;
  const step = Number(panel.dataset.step || 1);
  const fail = (msg, el) => {
    callsShowStatus(msg, 'err');
    if (el) {
      el.classList.add('ttm-shake');
      setTimeout(() => el.classList.remove('ttm-shake'), 400);
      el.focus();
    }
  };
  if (step === 1) {
    if (!document.getElementById('cf-info').value) {
      fail('⚠️ Выбери тип обращения', panel.querySelector('.ttm-cat-chip'));
      return;
    }
    const digits = ttmPhoneDigits(document.getElementById('cf-callerphone').value || '');
    if (digits.length < 10) {
      fail('⚠️ Укажи номер обратившегося — минимум 10 цифр', document.getElementById('cf-callerphone'));
      return;
    }
  }
  if (step === 2 && panel.dataset.template !== 'entry') {
    const issue = document.getElementById('cf-issue');
    if (issue && !issue.value.trim()) {
      fail('⚠️ Опиши суть проблемы', issue);
      return;
    }
  }
  callsShowStatus('', '');
  callsWizardGo(step + 1);
}

function callsUpdateSmartState() {
  callsRenderReady();
  callsSyncYesNo();
  callsRenderIssueChips();
  callsWizardRender();
}

// ============ Быстрый ввод (вариант A): маска номера, умная вставка, подсказка категории, VIP ============

// +7 (XXX) XXX-XX-XX из любых цифр; ведущие 8/7 нормализуются, лишнее отбрасывается
function callsMaskPhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (!d) return '';
  if (d[0] === '8') d = '7' + d.slice(1);
  if (d[0] !== '7') d = '7' + d;
  d = d.slice(0, 11);
  let out = '+7';
  if (d.length > 1) out += ' (' + d.slice(1, 4);
  if (d.length >= 4) out += ')';
  if (d.length > 4) out += ' ' + d.slice(4, 7);
  if (d.length > 7) out += '-' + d.slice(7, 9);
  if (d.length > 9) out += '-' + d.slice(9, 11);
  return out;
}

// Маска на поле номера. capture=true — чтобы отформатировать ДО зеркала callerphone→phone1
// (ttmWireCallerMirror копирует значение на обычном input-слушателе)
function callsWirePhoneMask(inp, withCheck) {
  if (!inp) return;
  let check = null;
  if (withCheck) {
    const label = inp.closest('.ttm-calls-field')?.querySelector('label');
    if (label) {
      check = label.querySelector('.ttm-phone-check');
      if (!check) {
        check = document.createElement('span');
        check.className = 'ttm-phone-check';
        label.appendChild(check);
      }
    }
  }
  const updateCheck = (masked) => {
    const full = masked.replace(/\D/g, '').length === 11;
    inp.classList.toggle('ttm-phone-ok', full);
    if (check) check.textContent = full ? '✓' : '';
  };
  // Ставит маску из цифр и курсор после caretDigits-й цифры (чтобы он не прыгал в конец)
  const apply = (digits, caretDigits) => {
    const masked = callsMaskPhone(digits);
    inp.value = masked;
    let pos = 0, seen = 0;
    while (pos < masked.length && seen < caretDigits) {
      if (/\d/.test(masked[pos])) seen++;
      pos++;
    }
    inp.setSelectionRange(pos, pos);
    updateCheck(masked);
  };
  // Backspace/Delete у символа оформления («)», пробел, «-»): перепрыгиваем его и стираем
  // именно цифру — иначе цифра «в скобках» не удалялась, пока не нажмёшь стрелку влево
  inp.addEventListener('keydown', (e) => {
    if (!FEATURE_FLAGS.callsPhoneMask) return;
    const s = inp.selectionStart, en = inp.selectionEnd;
    if (s !== en) return; // есть выделение — нативное удаление само разберётся
    const digits = inp.value.replace(/\D/g, '');
    if (e.key === 'Backspace') {
      let pos = s;
      while (pos > 0 && !/\d/.test(inp.value[pos - 1])) pos--;
      if (pos !== s && pos > 0) {
        e.preventDefault();
        const k = inp.value.slice(0, pos).replace(/\D/g, '').length;
        apply(digits.slice(0, k - 1) + digits.slice(k), k - 1);
      }
    } else if (e.key === 'Delete') {
      let pos = s;
      while (pos < inp.value.length && !/\d/.test(inp.value[pos])) pos++;
      if (pos !== s && pos < inp.value.length) {
        e.preventDefault();
        const k = inp.value.slice(0, pos).replace(/\D/g, '').length;
        apply(digits.slice(0, k) + digits.slice(k + 1), k);
      }
    }
  }, true);
  inp.addEventListener('input', () => {
    if (!FEATURE_FLAGS.callsPhoneMask) {
      inp.classList.remove('ttm-phone-ok');
      if (check) check.textContent = '';
      return;
    }
    const raw = inp.value;
    const digits = raw.replace(/\D/g, '');
    if (!digits) {
      inp.classList.remove('ttm-phone-ok');
      if (check) check.textContent = '';
      return;
    }
    // курсор сохраняем по числу цифр до него, а не по символам (маска меняет длину)
    const caretDigits = raw.slice(0, inp.selectionStart || 0).replace(/\D/g, '').length;
    apply(digits, caretDigits);
  }, true);
}

// Разбор свободной строки «ФИО +7… доб.…, ООО…, г.…» на поля звонка
function callsSmartParse(text) {
  const t = String(text || '');
  const phoneM = t.match(/(?:\+7|8)[\s(]*\d{3}[\s)]*\d{3}[\s-]*\d{2}[\s-]*\d{2}/);
  const extM = t.match(/доб\.?\s*(\d+)/i);
  const orgM = t.match(/(?:ООО|ИП|АО|ПАО)\s*[«"]?[\wА-Яа-яЁё-]+[»"]?/);
  const addrM = t.match(/г\.\s*[А-Яа-яЁё-]+(?:,\s*ул\.\s*[А-Яа-яЁё\s-]+\d+)?/);
  let name = '';
  if (phoneM) {
    const before = t.slice(0, t.indexOf(phoneM[0])).trim().replace(/[,;]$/, '').trim();
    if (/^[А-Яа-яЁё\s-]+$/.test(before)) name = before;
  }
  return { name, phone: phoneM ? phoneM[0] : '', ext: extM ? extM[1] : '', org: orgM ? orgM[0] : '', address: addrM ? addrM[0] : '' };
}

function callsApplySmartPaste() {
  const box = document.getElementById('cf-paste-box');
  const p = callsSmartParse(document.getElementById('cf-paste-text').value);
  const filled = [];
  const put = (id, val, label) => {
    if (!val) return;
    const el = document.getElementById('cf-' + id);
    if (!el || el.value.trim()) return; // уже введённое руками не перетираем
    callsSetField(id, id === 'callerphone' && FEATURE_FLAGS.callsPhoneMask ? callsMaskPhone(val) : val);
    filled.push(label);
  };
  put('name', p.name, 'имя');
  put('callerphone', p.phone, 'номер');
  put('ext1', p.ext, 'доб.');
  put('org', p.org, 'организация');
  put('address', p.address, 'адрес');
  if (box) box.classList.remove('on');
  callsTimerStart();
  callsCheckKnownCaller();
  callsCheckVipBadge();
  callsShowStatus(filled.length ? '📋 Разобрано: ' + filled.join(', ') : '⚠️ Не нашёл данных для пустых полей', filled.length ? '' : 'err');
}

// Категория по ключевым словам в «Сути проблемы» — только подсказка, решение за оператором
function callsSuggestCategory(t) {
  t = String(t || '').toLowerCase();
  if (/ватс|виртуальн[а-яё]*\s+атс/.test(t)) return 'ВАТС';
  if (/vpn|впн/.test(t)) return 'IP VPN';
  if (/телефон|звон|атс|гудок|помех/.test(t)) return 'Телефон';
  if (/wi-?fi|вайфай/.test(t)) return 'Wi-Fi';
  if (/телевизор|приставк/.test(t)) return 'Телевизор';
  if (/видеонаблюд|камер/.test(t)) return 'Видеонаблюдение';
  if (/интернет|линк|скорост|порт|роутер|модем|пинг/.test(t)) return 'Интернет';
  return '';
}

function callsUpdateIssueSuggest() {
  const badge = document.getElementById('cf-issue-suggest');
  const panel = document.getElementById('ttm-calls-panel');
  if (!badge || !panel) return;
  if (!FEATURE_FLAGS.callsIssueSuggest) {
    badge.classList.remove('on');
    panel.querySelectorAll('.ttm-cat-chip.ttm-suggest').forEach(c => c.classList.remove('ttm-suggest'));
    return;
  }
  const text = document.getElementById('cf-issue')?.value || '';
  const cur = document.getElementById('cf-info')?.value || '';
  const cat = callsSuggestCategory(text);
  panel.querySelectorAll('.ttm-cat-chip').forEach(chip => {
    chip.classList.toggle('ttm-suggest', !!cat && cur !== cat && chip.getAttribute('data-cat') === cat);
  });
  const group = callsIssueGroup(cur || cat);
  // для телефонии ТТМ не выбирает «Тип обращения» сам — показываем только привязку своей причины
  const issueType = (group === 'internet' || group === 'vpn')
    ? ttmRegIssueFor(text, group, CALLS_ISSUE_CUSTOM)
    : ttmCustomIssueFor(text, group, CALLS_ISSUE_CUSTOM);
  const parts = [];
  if (issueType) parts.push('→ Тип обращения: ' + issueType);
  if (cat && cur !== cat) parts.push('категория «' + cat + '»?');
  if (parts.length) {
    badge.textContent = parts.join(' · ') + (cat && cur !== cat ? ' (клик — применить)' : '');
    badge.dataset.cat = cat && cur !== cat ? cat : '';
    badge.classList.add('on');
  } else {
    badge.classList.remove('on');
    badge.dataset.cat = '';
  }
}

// VIP-бейдж: в журнале мониторинга есть событие по этому ТТ с флагом VIP
let CALLS_VIP_TIMER = null;
function callsCheckVipBadge() {
  const badge = document.getElementById('cf-vip-badge');
  if (!badge) return;
  if (!FEATURE_FLAGS.callsVipBadge) { badge.classList.remove('on'); return; }
  const ticket = (document.getElementById('cf-ticket')?.value || '').replace(/\D/g, '');
  if (ticket.length !== 8) { badge.classList.remove('on'); return; }
  chrome.storage.local.get({ changeLog: [] }, (d) => {
    const isVip = (d.changeLog || []).some(ev => String(ev.ticketId) === ticket && ev.vip);
    badge.classList.toggle('on', isVip);
  });
}

function callsWireSmartForm(panel) {
  callsMountYesNo();
  const form = document.getElementById('cf-tab-form');

  document.getElementById('cf-issue-chips').addEventListener('click', (e) => {
    if (e.target.closest('#cf-issue-add')) { callsToggleIssueEditor(); return; }
    if (e.target.closest('#cf-issue-more')) {
      document.getElementById('cf-issue-chips').classList.toggle('expanded');
      callsRenderIssueChips();
      return;
    }
    const b = e.target.closest('[data-issue]');
    if (!b) return;
    const chip = b.dataset.issue;
    const cur = document.getElementById('cf-issue').value.trim();
    const all = Object.values(CALLS_ISSUE_DEFAULTS).concat(Object.values(CALLS_ISSUE_TOP)).flat().map(x => String(x).toLowerCase());
    CALLS_ISSUE_CUSTOM.forEach(c => all.push(c.text.toLowerCase()));
    // Пусто или там другой чип — заменяем; если человек уже что-то дописал — ставим чип в начало
    const next = (!cur || all.includes(cur.toLowerCase())) ? chip : `${chip}, ${cur}`;
    callsSetField('issue', next);
    callsIssueUseBump(callsIssueGroup(document.getElementById('cf-info')?.value || ''), chip);
    callsTimerStart();
  });
  // ПКМ по своей причине — сразу её правка в редакторе (стандартные кнопки не трогаем)
  document.getElementById('cf-issue-chips').addEventListener('contextmenu', (e) => {
    const b = e.target.closest('[data-issue]');
    if (!b) return;
    const t = callsIssueGroup(document.getElementById('cf-info')?.value || '');
    const idx = CALLS_ISSUE_CUSTOM.findIndex(c => c.group === t && c.text.toLowerCase() === b.dataset.issue.toLowerCase());
    if (idx < 0) return;
    e.preventDefault();
    callsToggleIssueEditor(true);
    callsIssueEditorEdit(idx);
  });
  document.getElementById('cf-issue-custom-cancel').addEventListener('click', () => callsToggleIssueEditor(false));
  document.getElementById('cf-issue-custom-save').addEventListener('click', callsIssueEditorSave);
  document.getElementById('cf-issue-custom-text').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); callsIssueEditorSave(); }
  });
  document.getElementById('cf-issue-editor-list').addEventListener('click', (e) => {
    const ed = e.target.closest('[data-edit]');
    if (ed) { callsIssueEditorEdit(Number(ed.dataset.edit)); return; }
    const del = e.target.closest('[data-del]');
    if (del) callsIssueEditorDelete(Number(del.dataset.del));
  });
  document.getElementById('cf-time-quick').addEventListener('click', (e) => {
    const b = e.target.closest('[data-time]');
    if (!b) return;
    callsSetField('issuetime', callsQuickTime(b.dataset.time));
    callsTimerStart();
  });
  document.getElementById('cf-ready').addEventListener('click', (e) => {
    const a = e.target.closest('[data-go-field]');
    if (a) callsFocusField(a.dataset.goField);
  });
  document.getElementById('cf-known-caller').addEventListener('click', (e) => {
    const b = e.target.closest('[data-kc]');
    if (b) callsKnownCallerAction(b.dataset.kc);
  });
  document.getElementById('cf-callerphone').addEventListener('input', () => {
    clearTimeout(CALLS_KC_TIMER);
    CALLS_KC_TIMER = setTimeout(callsCheckKnownCaller, 250);
  });

  form.addEventListener('input', (e) => { if (e.isTrusted) callsTimerStart(); });
  panel.querySelectorAll('.ttm-cat-chip').forEach(chip => chip.addEventListener('click', callsTimerStart));

  document.getElementById('cf-layout-toggle').addEventListener('click', () => {
    saveFeatureFlag('callsWizard', !callsIsWizard());
    callsWizardGo(1, { focus: false });
  });
  panel.querySelectorAll('.ttm-wz-stepbtn').forEach(b => b.addEventListener('click', () => {
    const n = Number(b.dataset.go);
    const cur = Number(panel.dataset.step || 1);
    if (n > cur) { callsWizardNext(); return; } // вперёд — только с проверкой текущего шага
    callsWizardGo(n);
  }));
  document.getElementById('cf-wz-edit').addEventListener('click', () => callsWizardGo(1));
  document.getElementById('cf-wz-next').addEventListener('click', callsWizardNext);
  document.getElementById('cf-wz-back').addEventListener('click', () => {
    callsWizardGo(Number(panel.dataset.step || 1) - 1);
  });

  // Enter — следующий шаг. Перехватываем на погружении, ДО поля тегов: там Enter с текстом
  // добавляет тег и очищает поле — такой Enter шаг не переключает
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    // Ctrl+Enter в виде «Форма» — «Заполнить Звонок» (куратор + комментарий на странице ТТМ).
    // В textarea умной вставки Ctrl+Enter разбирает строку — там свой обработчик
    if ((e.ctrlKey || e.metaKey) && !callsIsWizard() && panel.dataset.template !== 'entry' && e.target.id !== 'cf-paste-text') {
      e.preventDefault();
      document.getElementById('cf-fill-call')?.click();
      return;
    }
    if (!callsIsWizard() || panel.dataset.template === 'entry') return;
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || t.type === 'checkbox') return;
    if (Number(panel.dataset.step || 1) >= 4) return;
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); callsWizardNext(); return; }
    if (e.shiftKey || e.altKey) return;
    if (t.id === 'cf-ticket' || t.id === 'cf-issue') return;
    if (t.classList.contains('ttm-tags-input') && t.value.trim()) return;
    e.preventDefault();
    callsWizardNext();
  }, true);

  // --- Быстрый ввод: умная вставка, маска номеров, подсказка категории, VIP-бейдж ---
  const pasteBtn = document.getElementById('cf-smart-paste');
  const pasteBox = document.getElementById('cf-paste-box');
  pasteBtn.style.display = FEATURE_FLAGS.callsSmartPaste ? '' : 'none';
  pasteBtn.addEventListener('click', () => {
    pasteBox.classList.toggle('on');
    if (pasteBox.classList.contains('on')) document.getElementById('cf-paste-text').focus();
  });
  document.getElementById('cf-paste-cancel').addEventListener('click', () => pasteBox.classList.remove('on'));
  document.getElementById('cf-paste-parse').addEventListener('click', callsApplySmartPaste);
  document.getElementById('cf-paste-text').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); callsApplySmartPaste(); }
  });

  callsWirePhoneMask(document.getElementById('cf-callerphone'), true);
  ['phone1', 'phone2', 'phone3'].forEach(id => callsWirePhoneMask(document.getElementById('cf-' + id), false));

  document.getElementById('cf-issue').addEventListener('input', callsUpdateIssueSuggest);
  document.getElementById('cf-issue-suggest').addEventListener('click', () => {
    const cat = document.getElementById('cf-issue-suggest').dataset.cat;
    if (!cat) return;
    document.getElementById('cf-info').value = cat;
    callsApplyVisibility();
    callsSaveDraft();
    callsTimerStart();
  });

  document.getElementById('cf-ticket').addEventListener('input', () => {
    clearTimeout(CALLS_VIP_TIMER);
    CALLS_VIP_TIMER = setTimeout(callsCheckVipBadge, 300);
  });
  callsCheckVipBadge();

  panel.dataset.step = '1';
  callsApplyLayout();
}

function callsClear() {
  callsSetValues({});
  callsClearDraft();
  document.getElementById('cf-contact-2').style.display = 'none';
  document.getElementById('cf-contact-3').style.display = 'none';
  document.getElementById('cf-add-contact').style.display = '';
  document.getElementById('cf-ticket').focus();
  callsShowStatus('', '');
}

function callsBuildTicketUrl(ticketId) {
  const origin = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? window.location.origin
    : 'https://www.ttm.rt.ru';
  return `${origin}/#/tickets/editticket;id=${ticketId};type=1`;
}

// Каким способом был сохранён последний звонок - устанавливается кнопками "Заполнить Звонок"/
// "Заполнить почта" перед вызовом callsSave(), используется только для статистики. Обычное
// "Сохранить" вручную (без этих кнопок) оставляет его null - в статистике попадёт в общий счёт
let lastFillChannel = null;

function callsSave() {
  const values = callsGetValues();

  if (!values.ticket || !/^\d{8}$/.test(values.ticket)) {
    callsShowStatus('⚠️ Укажите номер ТТ — ровно 8 цифр', 'err');
    return;
  }
  if (!values.name) {
    callsShowStatus('⚠️ Укажите имя обратившегося', 'err');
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
      updatedAt: now.getTime(),
      viaChannel: lastFillChannel
    };
    lastFillChannel = null; // разовая метка - сбрасываем сразу после использования

    if (idx > -1) log[idx] = record;
    else log.unshift(record);
    if (log.length > 2000) log.length = 2000; // история не растёт бесконечно: старые записи вытесняются

    chrome.storage.local.set({ callLog: log }, () => {
      callsShowStatus(idx > -1 ? '✅ Запись обновлена' : '✅ Сохранено', 'ok');
      callsRenderHistory(log);
      callsRenderAutocomplete(log);
      callsClearDraft(); // сохранили в историю - черновик свою роль выполнил, больше не нужен

      // Очищаем форму под следующий звонок - но статус "Сохранено" не трогаем,
      // пусть побудет виден ещё немного как подтверждение
      callsSetValues({});
      document.getElementById('cf-contact-2').style.display = 'none';
      document.getElementById('cf-contact-3').style.display = 'none';
      document.getElementById('cf-add-contact').style.display = '';
      document.getElementById('cf-ticket').focus();
    });
  });
}

// «Вход» → задание «Запрос клиента» на открытом тикете: «ВХ <имя> <номер> - <комментарий>».
// Та же механика, что у макроса «Обращение клиента»: пустая открытая карточка «Запрос клиента»
// берётся как есть, иначе жмём «Обращение клиента» в тулбаре. Звонок сохраняется в историю
// сразу (до кликов по странице), форма очищается под следующий звонок
async function callsEntryToClientRequest() {
  if (ttmMacroClientRequestBusy) return;
  const values = callsGetValues();
  const pageTicket = getTicketNumberFromUrl() || '';
  if (!values.ticket && pageTicket) values.ticket = pageTicket;

  if (!values.name) {
    callsShowStatus('⚠️ Укажите имя обратившегося', 'err');
    document.getElementById('cf-name').focus();
    return;
  }
  if (!pageTicket) {
    callsShowStatus('⚠️ Откройте тикет в ТТМ — «Запрос клиента» создаётся на открытом тикете', 'err');
    return;
  }
  if (values.ticket !== pageTicket) {
    callsShowStatus(`⚠️ В форме ТТ ${values.ticket}, а открыт ${pageTicket}. Откройте нужный тикет или поправьте номер`, 'err');
    return;
  }

  const text = ttmBuildEntryText(values, ttmMacroPhoneNo7);
  const autoSubmit = document.getElementById('cf-entry-autosubmit').checked;

  // в историю — сразу, тем же путём, что и «💾 Сохранить» (он же очистит форму)
  document.getElementById('cf-ticket').value = values.ticket;
  callsSave();

  ttmMacroClientRequestBusy = true;
  try {
    const opened = await ttmMacroOpenClientRequestCard();
    if (!opened) return;
    const { cardQa, editor } = opened;
    const filled = await ttmFillCardCommentVerified(cardQa, text, editor);
    if (!filled.ok) {
      ttmMacroToast(`⚠️ «Запрос клиента» создан, но текст не удержался в поле (ТТМ перерисовывал карточку). Впиши вручную: «${text}»`, true, 12000);
      return;
    }
    const card = document.querySelector(`.task-card[data-qa-id="${cardQa}"]`) || opened.card;
    if (!autoSubmit) {
      ttmMacroToast(`✅ Вписано в «Запрос клиента»: «${text}». Проверь и нажми «ВЫПОЛНИТЬ»`, false, 8000);
      return;
    }
    await ttmMacroRunCardSubmit({
      card,
      cardQa,
      text,
      successText: `✅ Вход записан в «Запрос клиента»: «${text}»`,
      // сайт больше не подставляет результат сам — выбираем явно (как в макросе «Обращение клиента»)
      resultOption: 'Завершить задание',
      resultSearchText: 'Завершить задание'
    });
  } finally {
    ttmMacroClientRequestBusy = false;
  }
}

function callsFind() {
  const ticket = document.getElementById('cf-ticket').value.trim();
  if (!ticket) {
    callsShowStatus('⚠️ Сначала введите номер ТТ', 'err');
    return;
  }
  chrome.storage.local.get({ callLog: [] }, (data) => {
    const found = (data.callLog || []).find(r => r.ticket === ticket);
    if (found) {
      callsSetValues(found);
      callsShowStatus('✅ Найдено, данные подставлены', 'ok');
    } else {
      callsShowStatus('Такого номера в истории нет', '');
    }
  });
}

// Вставляет номер прямо в поле "Телефон" формы контакта на странице ТТМ (не в саму форму
// звонков — а в реальное поле ввода на сайте). Работает только когда эта форма контакта
// сейчас открыта на странице (например, шаг "Контактная информация" при регистрации,
// или форма добавления контакта в уже созданном тикете)
function callsFindTtmPhoneInput() {
  return document.querySelector('[data-qa-id*="phone-input" i]')
    || document.querySelector('input[data-placeholder="Телефон"]')
    || document.querySelector('input[placeholder="Телефон"]');
}

// Подразделение куратора ("НТП КЕУЗК") - отдельный выпадающий список (mat-select), который
// нужно выбрать ПЕРВЫМ, до открытия формы контакта. Если уже выбрано правильно - пропускаем,
// если поля на странице вообще нет - тоже не блокируем весь остальной поток, просто продолжаем
// Общая функция для выбора значения в выпадающем списке Angular Material (mat-select) —
// используется для подразделения куратора, канала обращения и куратора-человека. Вместо
// фиксированной паузы ЖДЁТ появления реальных опций в открывшейся панели (до ~2 секунд) -
// это важно для каскадных списков (например, список кураторов пустой, пока не выбрано
// подразделение, и Angular запрашивает его у сервера уже ПОСЛЕ выбора - это не мгновенно)
// Старый интерфейс с колбэком — теперь просто обёртка над ttmSelectMatOption (тот же надёжный
// пошаговый выбор для макросов закрытия: «Результат», «Целевое подразделение» и т.д.)
function callsSelectMatOption(triggerSelector, matchTexts, statusLabel, searchText, callback, opts) {
  const timeout = Math.max(3000, ((opts && opts.maxAttempts) || 20) * 150);
  ttmSelectMatOption(triggerSelector, { match: matchTexts, search: searchText, label: statusLabel ? `Выбираю «${statusLabel}»` : '', timeout })
    .then((r) => {
      if (!r.ok && statusLabel && r.reason !== 'nofield') {
        callsShowStatus(`⚠️ Не нашёл «${statusLabel}» в списке — выбери вручную, дальше продолжу сам`, 'err');
      }
      callback(!!r.ok);
    })
    .catch(() => callback(false));
}

function callsInsertPhoneIntoTtm(phoneValue, nameValue, extValue) {
  const unitCfg = getUnitMatchConfig();
  ttmSelectMatOption(TTM_SEL_CURATOR_UNIT, { match: unitCfg.matchTexts, search: unitCfg.searchText, label: `Группа «${unitCfg.label}»` })
    .then(() => {
    const existingInput = callsFindTtmPhoneInput();

    if (existingInput) {
      // Форма уже открыта - просто заполняем сразу, открывать заново не нужно
      callsFillTtmContactForm(existingInput, phoneValue, nameValue, extValue);
      return;
    }

    // Формы ещё нет на экране - сначала сама открываем её тем же кликом, что раньше делался
    // только при перетаскивании файла из почты (data-qa-id="ticket-contacts-add-contact-btn")
    const openBtn = document.querySelector('[data-qa-id="ticket-contacts-add-contact-btn"]');
    if (!openBtn) {
      callsShowStatus('⚠️ Кнопка "Добавить" контакт не найдена на странице — открой карточку тикета в ТТМ', 'err');
      return;
    }

    callsShowStatus('🔄 Открываю форму контакта в ТТМ...', '');
    openBtn.click();

    // Angular отрисовывает форму не мгновенно - ждём появления поля телефона (до ~2 секунд),
    // а не бьём по несуществующему полю сразу после клика
    let attempts = 0;
    const poll = setInterval(() => {
      attempts++;
      const input = callsFindTtmPhoneInput();
      if (input) {
        clearInterval(poll);
        callsFillTtmContactForm(input, phoneValue, nameValue, extValue);
      } else if (attempts >= 20) {
        clearInterval(poll);
        callsShowStatus('⚠️ Нажал "Добавить", но поле "Телефон" так и не появилось — возможно, форма открывается иначе на этой странице', 'err');
      }
    }, 100);
  });
}

function callsFillTtmContactForm(phoneInput, phoneValue, nameValue, extValue) {
  // Angular не заметит просто присвоенное .value - нужно "по-настоящему" через нативный
  // сеттер и событие input, чтобы форма (formControlName/ngModel) подхватила изменение
  const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  const setReactValue = (input, value) => {
    nativeSetter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };

  setReactValue(phoneInput, phoneValue);
  phoneInput.focus();

  // ВАЖНО: форма контакта ТТМ требует ещё и поле "ФИО" (formControlName="description") —
  // пока оно пустое, кнопка "Добавить" остаётся заблокированной валидацией самой формы,
  // и наш автоклик по ней ничего не может сделать (это не наш баг, а расчёт на неполные данные).
  // Поэтому заполняем и его тоже, если рядом нашлось такое поле и есть что туда вписать
  const nameInput = document.querySelector('[data-qa-id*="description-input" i]')
    || document.querySelector('input[data-placeholder="ФИО"]');
  if (nameInput && nameValue) {
    setReactValue(nameInput, nameValue);
  }

  // Добавочный номер - точный селектор подтверждён по сохранённой странице тикета
  if (extValue) {
    const extInput = document.querySelector('[data-qa-id="contact-actionext-phone-additional-input"]')
      || document.querySelector('[data-qa-id*="ext-phone-additional-input" i]')
      || document.querySelector('input[data-placeholder="Добавочный"]');
    if (extInput) {
      setReactValue(extInput, extValue);
    }
  }

  // Кнопка подтверждения — это ОТДЕЛЬНАЯ кнопка "Сохранить" (data-qa-id="contact-actionsave-btn"),
  // не та же самая "Добавить" (ticket-contacts-add-contact-btn), которой мы открывали форму.
  // Раньше по ошибке кликали второй раз именно "Добавить" - а она не подтверждает, а открывает
  // ЕЩЁ ОДНУ новую форму поверх текущей, отсюда и "открывается 2 раза"
  const confirmBtn = document.querySelector('[data-qa-id="contact-actionsave-btn"]')
    || (() => {
      const container = phoneInput.closest('mat-dialog-container, form, .mat-dialog-content') || phoneInput.closest('div');
      return container && Array.from(container.querySelectorAll('button')).find(b =>
        /^сохранить$/i.test((b.textContent || '').trim())
      );
    })();

  // Небольшая пауза перед проверкой disabled - Angular обновляет состояние валидации
  // не мгновенно в момент события input, а на следующем цикле обнаружения изменений
  setTimeout(() => {
    if (confirmBtn && !confirmBtn.disabled) {
      confirmBtn.click();
      callsShowStatus('✅ Номер и имя вставлены, контакт сохранён', 'ok');
    } else if (confirmBtn) {
      callsShowStatus('⚠️ Номер вставлен, но кнопка "Сохранить" всё ещё неактивна — проверь, все ли обязательные поля формы заполнены', 'err');
    } else {
      callsShowStatus('✅ Номер вставлен в поле "Телефон" (кнопку "Сохранить" рядом не нашёл)', 'ok');
    }
  }, 150);
}

function callsOpenTicket() {
  const ticket = document.getElementById('cf-ticket').value.trim();
  if (!ticket) {
    callsShowStatus('⚠️ Сначала укажите номер ТТ', 'err');
    return;
  }
  openTicketTab(callsBuildTicketUrl(ticket));
}

function callsFormatContacts(v) {
  return ttmFormatCallContacts(v, ttmMacroPhoneNo7);
}

function callsBuildCopyText() {
  return ttmBuildCallText(callsGetValues(), ttmMacroPhoneNo7);
}

function callsCopy() {
  navigator.clipboard.writeText(callsBuildCopyText()).then(() => {
    callsShowStatus('✅ Скопировано в буфер обмена', 'ok');
  }).catch(() => {
    callsShowStatus('⚠️ Не удалось скопировать', 'err');
  });
}

// ============ Выбор в выпадающем списке ТТМ (mat-select) — строго по шагам ============
// Раньше поле поиска и пункты списка искались во ВСЁМ слое оверлеев страницы. Когда ТТМ
// подлагивал и прошлый список ещё не успел закрыться, фамилия куратора печаталась в старый
// список, а клик попадал по чужому пункту. Теперь:
//  • ждём, пока закроется любой открытый список;
//  • открываем нужный и работаем ТОЛЬКО внутри его панели (по aria-owns/aria-controls);
//  • ищем пункт: точное совпадение → начинается с → содержит;
//  • после клика проверяем, что значение реально встало в поле.
// Возвращает { ok, already?, value?, reason?, found? }. reason: 'nofield' | 'disabled' | 'nopanel' | 'notfound' | 'notapplied'

const ttmNorm = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/ё/g, 'е');

// Видимый текст элемента БЕЗ значков. Material-значок в разметке — это слово (call_made,
// check, arrow_drop_down…), которое шрифт рисует картинкой. В пунктах «Результата» ТТМ такой
// значок есть, и раньше расширение сравнивало «call_madeРешение…» с «Решение…» в поле —
// и ошибочно решало, что значение не встало
const TTM_ICON_SEL = 'mat-icon, .mat-icon, .material-icons, .material-icons-outlined, .material-symbols-outlined, [fonticon], .mat-pseudo-checkbox, .mat-select-arrow-wrapper';
function ttmTextNoIcons(el) {
  if (!el) return '';
  if (!el.querySelector || !el.querySelector(TTM_ICON_SEL)) return el.textContent || '';
  const clone = el.cloneNode(true);
  clone.querySelectorAll(TTM_ICON_SEL).forEach(n => n.remove());
  return clone.textContent || '';
}

function ttmSelectTrigger(selector) {
  const el = document.querySelector(selector);
  if (!el) return null;
  return el.matches('mat-select') ? el : (el.querySelector('mat-select') || el);
}

// Панели, в которых мы уже выбрали пункт: значение встало, список доигрывает анимацию закрытия.
// Ждать её до конца не нужно — открытым такой список не считаем
const ttmClosingPanels = new WeakSet();
function ttmSelectOpenPanels() {
  return Array.from(document.querySelectorAll('.cdk-overlay-container .mat-select-panel, .cdk-overlay-container .mat-mdc-select-panel'))
    .filter(p => !ttmClosingPanels.has(p) && (p.offsetParent !== null || p.getClientRects().length));
}

function ttmSelectPanelFor(trigger) {
  const id = trigger.getAttribute('aria-owns') || trigger.getAttribute('aria-controls');
  if (id) {
    const byId = document.getElementById(id.split(' ')[0]);
    if (byId) return byId;
  }
  // запасной вариант: единственная открытая панель
  const open = ttmSelectOpenPanels();
  return open.length === 1 ? open[0] : null;
}

async function ttmWaitNoOpenPanels(ms = 2500) {
  const closed = await ttmMacroWaitFor(() => ttmSelectOpenPanels().length ? null : true, ms);
  if (!closed) {
    // повисший список — закрываем Escape'ом и ждём ещё немного
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    await ttmMacroWaitFor(() => ttmSelectOpenPanels().length ? null : true, 1500);
  }
}

// После обновления сайта пункты списка могут быть как старыми mat-option, так и
// MDC-вариантом mat-mdc-option — ищем оба, иначе «в поиске ищет, но не выбирает»
const TTM_OPTION_SEL = 'mat-option, mat-mdc-option';
function ttmOptionUsable(o) {
  return !o.classList.contains('mat-option-disabled')
    && !o.classList.contains('mat-mdc-option-disabled')
    && !o.classList.contains('mdc-list-item--disabled')
    && o.getAttribute('aria-disabled') !== 'true'
    && !/нет результатов|не найден|no entries/i.test(o.textContent || '');
}

function ttmPickOption(options, wanted) {
  const w = wanted.map(ttmNorm).filter(Boolean);
  const items = options.map(o => ({ el: o, text: ttmNorm(ttmTextNoIcons(o)) }));
  for (const t of w) { const m = items.find(x => x.text === t); if (m) return { pick: m, all: [m] }; }
  for (const t of w) {
    const m = items.filter(x => x.text.startsWith(t));
    if (m.length) return { pick: m[0], all: m };
  }
  for (const t of w) {
    const m = items.filter(x => x.text.includes(t));
    if (m.length) return { pick: m[0], all: m };
  }
  return { pick: null, all: [] };
}

async function ttmSelectMatOption(selector, { match, search, label, timeout = 6000 }) {
  const wanted = (Array.isArray(match) ? match : [match]).filter(Boolean);
  let trigger = ttmSelectTrigger(selector);
  if (!trigger) return { ok: false, reason: 'nofield' };

  // поле может быть временно недоступно (например, список кураторов перегружается после смены группы)
  const enabled = await ttmMacroWaitFor(() => {
    trigger = ttmSelectTrigger(selector) || trigger;
    return trigger.getAttribute('aria-disabled') === 'true' ? null : trigger;
  }, 4000);
  if (!enabled) return { ok: false, reason: 'disabled' };

  const currentValue = () => ttmNorm(ttmTextNoIcons(trigger.querySelector('.mat-select-value, .mat-mdc-select-value') || trigger));
  if (wanted.some(t => { const v = currentValue(); const n = ttmNorm(t); return v === n || v.startsWith(n); })) {
    return { ok: true, already: true, value: currentValue() };
  }

  await ttmWaitNoOpenPanels();
  if (label) callsShowStatus(`🔄 ${label}…`, '');

  trigger.scrollIntoView({ block: 'center' });
  trigger.focus();
  trigger.click();
  let panel = await ttmMacroWaitFor(() => ttmSelectPanelFor(trigger), 1200);
  // пункты в панели дорисовываются следом за самой панелью
  if (panel) await ttmMacroWaitFor(() => panel.querySelector(TTM_OPTION_SEL) ? true : null, 400);
  if (!panel) {
    // некоторые mat-select открываются только с клавиатуры
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    panel = await ttmMacroWaitFor(() => ttmSelectPanelFor(trigger), 2000);
  }
  if (!panel) return { ok: false, reason: 'nopanel' };

  // поиск — только внутри ЭТОЙ панели
  const pane = panel.closest('.cdk-overlay-pane') || panel;
  // Нужный пункт уже виден в открывшемся списке (точное совпадение или «начинается с») —
  // не печатаем поиск и не ждём, пока список отфильтруется на сервере
  const usableOptions = () => Array.from(panel.querySelectorAll(TTM_OPTION_SEL)).filter(ttmOptionUsable);
  let direct = null;
  {
    const items = usableOptions().map(o => ({ el: o, text: ttmNorm(ttmTextNoIcons(o)) }));
    const w = wanted.map(ttmNorm).filter(Boolean);
    for (const t of w) { const m = items.filter(x => x.text === t); if (m.length === 1) { direct = { pick: m[0], all: m }; break; } }
    if (!direct) for (const t of w) { const m = items.filter(x => x.text.startsWith(t)); if (m.length === 1) { direct = { pick: m[0], all: m }; break; } }
  }
  if (search && !direct) {
    const input = await ttmMacroWaitFor(() => pane.querySelector('.mat-select-search-input:not(.mat-select-search-hidden), input[type="text"]'), 1500);
    if (input) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, search);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  // ждём, пока в панели появится подходящий пункт (список может фильтроваться на сервере)
  let lastOptions = [];
  let noResultsSince = 0;
  let gaveUp = false;
  const found = direct || await ttmMacroWaitFor(() => {
    if (!document.contains(panel)) return null;
    // список честно ответил «Нет результатов» и держит это 1,5 с — дальше ждать бессмысленно
    const noRes = Array.from(panel.querySelectorAll(TTM_OPTION_SEL)).some(o => /нет результатов|не найден|no entries/i.test(o.textContent || ''));
    if (noRes) { noResultsSince = noResultsSince || Date.now(); if (Date.now() - noResultsSince > 900) { gaveUp = true; return true; } }
    else noResultsSince = 0;
    lastOptions = Array.from(panel.querySelectorAll(TTM_OPTION_SEL)).filter(ttmOptionUsable);
    const r = ttmPickOption(lastOptions, wanted);
    return r.pick ? r : null;
  }, timeout);

  if (!found || gaveUp) {
    const seen = lastOptions.slice(0, 5).map(o => ttmTextNoIcons(o).replace(/\s+/g, ' ').trim());
    console.warn('[TTM Select] Не нашёл пункт', wanted, '| панель:', panel.className, '| видел:', seen);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    await ttmWaitNoOpenPanels(1500);
    return { ok: false, reason: 'notfound', seen };
  }

  const pickedText = ttmTextNoIcons(found.pick.el).replace(/\s+/g, ' ').trim();
  const pickedNorm = ttmNorm(pickedText);
  const optionEl = found.pick.el;
  console.log('[TTM Select] Пункт найден:', pickedText, '| тег:', optionEl.tagName.toLowerCase());
  optionEl.click();

  // значение должно реально встать в поле. Сравниваем гибко: поле может показывать название
  // короче/длиннее пункта списка (обрезка, «(НТП KEY3K)» и т.п.)
  const sameValue = () => {
    const cur = currentValue();
    if (!cur) return false;
    const a = cur.slice(0, 20), b = pickedNorm.slice(0, 20);
    return cur === pickedNorm || cur.includes(b) || pickedNorm.includes(a);
  };
  let applied = await ttmMacroWaitFor(() => sameValue() ? true : null, 900);
  if (!applied && document.contains(optionEl)) {
    // после обновления сайта одиночный .click() по пункту может не срабатывать —
    // пробуем полную последовательность «как настоящая мышь» по пункту и его тексту
    console.log('[TTM Select] Клик не применился, пробую mousedown/mouseup/click');
    const fireMouse = (el) => {
      for (const type of ['mousedown', 'mouseup', 'click']) {
        el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
      }
    };
    fireMouse(optionEl);
    const textEl = optionEl.querySelector('.mat-option-text, .mdc-list-item__primary-text, .mat-mdc-option-text');
    if (textEl) fireMouse(textEl);
    applied = await ttmMacroWaitFor(() => sameValue() ? true : null, 1200);
  }
  if (!applied && document.contains(optionEl)) {
    // клавиатурный запас: Enter по пункту (всплывает до обработчика списка)
    console.log('[TTM Select] Мышь не помогла, пробую Enter по пункту');
    if (optionEl.focus) optionEl.focus();
    optionEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    applied = await ttmMacroWaitFor(() => sameValue() ? true : null, 1200);
  }
  if (applied) {
    ttmClosingPanels.add(panel);
    await ttmMacroWaitFor(() => document.contains(panel) ? null : true, 150); // короткий шанс закрыться
  } else {
    await ttmWaitNoOpenPanels(1500);
  }
  if (!applied) {
    console.warn('[TTM Select] Значение не встало после клика/мыши/Enter:', pickedText, '| поле показывает:', currentValue());
    return { ok: false, reason: 'notapplied', value: pickedText };
  }
  return { ok: true, value: pickedText, ambiguous: found.all.length > 1 ? found.all.length : 0 };
}

const TTM_SEL_CURATOR_UNIT = '[data-qa-id="ticket-curator-curator-unit-id-select-search"]';
const TTM_SEL_CURATOR = '[data-qa-id="ticket-curator-curator-id-select-search"]';
const TTM_SEL_CHANNEL = '[data-qa-id="petition-reason-delivery-type-select-select-search"]';

function ttmSelectProblemText(res, what, name) {
  switch (res.reason) {
    case 'nofield': return `${what}: поля нет на странице`;
    case 'disabled': return `${what}: поле недоступно`;
    case 'nopanel': return `${what}: список не открылся`;
    case 'notfound': return `${what}: «${name}» нет в списке${res.seen && res.seen.length ? ` (есть: ${res.seen.slice(0, 3).join('; ')}${res.seen.length > 3 ? '…' : ''})` : ''}`;
    case 'notapplied': return `${what}: выбрал «${res.value}», но значение не встало`;
    default: return `${what}: не получилось`;
  }
}

// Группа куратора → куратор: по порядку, с проверкой. Используется и «Заполнить Звонок/почта»,
// и вставкой контакта. Возвращает { ok, problems[] }
async function ttmFillCuratorAndUnit() {
  const problems = [];
  const unitCfg = getUnitMatchConfig();
  const curatorName = (AUTO_CURATOR_NAME || 'Панченко').trim() || 'Панченко';

  const unitRes = await ttmSelectMatOption(TTM_SEL_CURATOR_UNIT, {
    match: unitCfg.matchTexts, search: unitCfg.searchText, label: `Шаг 1: группа «${unitCfg.label}»`
  });
  if (!unitRes.ok) {
    problems.push(ttmSelectProblemText(unitRes, 'Группа куратора', unitCfg.label));
    // без правильной группы список кураторов будет не тот — куратора не трогаем
    if (unitRes.reason !== 'nofield') return { ok: false, problems };
  }

  const curRes = await ttmSelectMatOption(TTM_SEL_CURATOR, {
    match: [curatorName], search: curatorName, label: `Шаг 2: куратор «${curatorName}»`, timeout: 7000
  });
  if (!curRes.ok) {
    problems.push(curRes.reason === 'notfound'
      ? `Куратора «${curatorName}» нет в группе «${unitCfg.label}» — проверь имя в настройках ⚙️`
      : ttmSelectProblemText(curRes, 'Куратор', curatorName));
  } else if (curRes.ambiguous) {
    problems.push(`Под «${curatorName}» подходит ${curRes.ambiguous} человек — выбран «${curRes.value}». Уточни имя в настройках ⚙️`);
  }
  return { ok: !problems.length, problems, curator: curRes.value };
}

// «📞 Заполнить Звонок» / «📧 Заполнить почта»: группа → куратор → канал → комментарий → сохранить.
// Всё по очереди, следующий шаг только после того, как предыдущий подтвердился
let callsFillBusy = false;
async function callsFillCuratorAndComment(channel) {
  if (callsFillBusy) return;
  // Защита от случайного клика во время звонка: заполнение заявки доступно только на
  // шаге 4 «Подтверждение» мастера (кнопки, Ctrl+Enter и F2 идут через эту функцию)
  const fillPanel = document.getElementById('ttm-calls-panel');
  if (callsIsWizard() && fillPanel && fillPanel.dataset.template !== 'entry' && Number(fillPanel.dataset.step || 1) < 4) {
    callsShowStatus('⚠️ Заполнение заявки — на шаге 4 «Подтверждение». Дойди до конца мастера', 'err');
    return;
  }
  callsFillBusy = true;
  try {
    // Номер ТТ мог остаться пустым в форме — берём из адреса страницы
    const ticketField = document.getElementById('cf-ticket');
    if (ticketField && !ticketField.value.trim()) {
      const urlTicketNumber = getTicketNumberFromUrl();
      if (urlTicketNumber) {
        ticketField.value = urlTicketNumber;
        callsSaveDraft();
      }
    }
    // Для почты реального имени обычно нет — «Почта <ТТ>»
    if (channel === 'E-mail') {
      const nameField = document.getElementById('cf-name');
      if (nameField && !nameField.value.trim()) {
        nameField.value = `Почта ${ticketField.value.trim()}`.trim();
        callsSaveDraft();
      }
    }

    const commentText = callsBuildCopyText();
    const { problems } = await ttmFillCuratorAndUnit();

    const chRes = await ttmSelectMatOption(TTM_SEL_CHANNEL, { match: [channel], search: channel, label: `Шаг 3: канал «${channel}»` });
    if (!chRes.ok && chRes.reason !== 'nofield') problems.push(ttmSelectProblemText(chRes, 'Канал обращения', channel));

    // Шаг 4: комментарий. Звонок — шаблон панели. Почта — ТОЛЬКО текст брошенного письма
    // (шаблон панели для почты не нужен — это почта); письма не было — поле не трогаем.
    // Уже вставленный текст не дублируем и не перетираем правки оператора
    const commentFillText = channel === 'E-mail' ? ttmRegLetterText : commentText;
    if (commentFillText) {
      callsShowStatus('🔄 Шаг 4: комментарий…', '');
      const quillEditor = document.querySelector('quill-editor[data-qa-id="petition-reason-close-comment-input"] .ql-editor')
        || document.querySelector('.ql-editor');
      if (quillEditor) {
        const current = (quillEditor.textContent || '').trim();
        if (!current.includes(commentFillText.slice(0, 80))) {
          quillEditor.innerHTML = commentFillText.split('\n').map(line => `<p>${line ? ttmEsc(line) : '<br>'}</p>`).join('');
          quillEditor.classList.remove('ql-blank');
          quillEditor.dispatchEvent(new Event('input', { bubbles: true }));
        }
        if (channel === 'E-mail') ttmRegLetterText = ''; // письмо использовано — одно на регистрацию
      } else {
        problems.push('Комментарий: поле на странице не найдено');
      }
    }

    lastFillChannel = channel;
    callsSave();
    if (problems.length) {
      setTimeout(() => callsShowStatus('⚠️ ' + problems.join(' · '), 'err'), 300);
    } else {
      const okMsg = commentFillText
        ? '✅ Группа, куратор, канал и комментарий заполнены, звонок сохранён'
        : '✅ Группа, куратор и канал заполнены; комментарий для почты — текст письма (брось .msg/.eml на страницу)';
      setTimeout(() => callsShowStatus(okMsg, 'ok'), 300);
    }
  } finally {
    callsFillBusy = false;
  }
}

// Заполнение заявки из отдельного окна calls.html: окно присылает готовый текст комментария
// и канал (фон пересылает команду в эту вкладку ТТМ). Заполняем группу/куратора/канал/комментарий
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.action !== 'fillCallFromWindow') return;
  if (!IS_TOP_FRAME || !isTtmSite()) return; // отвечает только верхняя рамка страницы ТТМ
  (async () => {
    const channel = msg.channel || 'Телефон';
    const commentFillText = msg.commentText || '';
    const { problems } = await ttmFillCuratorAndUnit();
    const chRes = await ttmSelectMatOption(TTM_SEL_CHANNEL, { match: [channel], search: channel, label: `канал «${channel}»` });
    if (!chRes.ok && chRes.reason !== 'nofield') problems.push(ttmSelectProblemText(chRes, 'Канал обращения', channel));
    if (commentFillText) {
      const quillEditor = document.querySelector('quill-editor[data-qa-id="petition-reason-close-comment-input"] .ql-editor')
        || document.querySelector('.ql-editor');
      if (quillEditor) {
        const current = (quillEditor.textContent || '').trim();
        if (!current.includes(commentFillText.slice(0, 80))) {
          quillEditor.innerHTML = commentFillText.split('\n').map(line => `<p>${line ? ttmEsc(line) : '<br>'}</p>`).join('');
          quillEditor.classList.remove('ql-blank');
          quillEditor.dispatchEvent(new Event('input', { bubbles: true }));
        }
      } else {
        problems.push('Комментарий: поле на странице не найдено');
      }
    }
    sendResponse({ ok: !problems.length, problems });
  })();
  return true;
});

// Excel понимает CSV нативно без плагинов - реальный .xlsx потребовал бы тащить в расширение
// целую библиотеку (SheetJS и т.п.), а CSV даёт тот же результат для пользователя (открыть
// в Excel/таблицах) при нулевой сложности и весе
// Статистика - звонки (всего/сегодня, по категориям), тикеты закрыто (всего/сегодня),
// сколько сейчас реально в избранном (активно отслеживается). Подсчёт "закрыто" смотрит на
// capturedAt у событий - у совсем старых записей (до введения этого поля) его может не быть,
// такие просто не попадут в разбивку "сегодня", это ожидаемо и не критично
// Сколько разных тикетов закрыто: переходы статуса в «закрывающие» типы из журнала изменений
// + закрытия, которые отметил сам макрос «Подтвердил закрытие» (closedLog) - они не зависят от
// того, успел ли сканер увидеть переход. Один тикет считается один раз

function callsRenderStats() {
  const container = document.getElementById('cf-stats-content');
  if (!container) return;
  container.innerHTML = '<div style="opacity:0.6;">Считаю...</div>';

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

    // Разбивка звонков по категориям с прогресс-барами
    const byCategory = {};
    log.forEach(r => {
      const cat = r.info || 'Не указано';
      byCategory[cat] = (byCategory[cat] || 0) + 1;
    });
    const maxCat = Math.max(1, ...Object.values(byCategory));
    const categoryRows = Object.entries(byCategory)
      .sort((a, b) => b[1] - a[1])
      .map(([cat, count]) => {
        const pct = Math.round((count / maxCat) * 100);
        const barCls = (cat === 'Телефон' || cat === 'ВАТС') ? 'is-phone' : (cat === 'Вход' ? 'is-entry' : '');
        return `
          <div class="ttm-stat-bar-row">
            <div class="ttm-stat-bar-top"><span>${ttmEsc(cat)}</span><span style="font-weight:700;color:#fff;">${count}</span></div>
            <div class="ttm-stat-bar-track"><div class="ttm-stat-bar-fill ${barCls}" style="width:${pct}%;"></div></div>
          </div>`;
      })
      .join('');

    const closeTypes = (data.autoUnfavoriteTypes || []).map(t => t.toLowerCase());
    const changeLog = data.changeLog || [];
    const closedToday = countClosedTickets(data, closeTypes, todayMidnightMs);
    const closedTotal = countClosedTickets(data, closeTypes, 0);

    const favoriteCount = (data.favoriteTickets || []).length;

    // Сколько раз заполняли через кнопку "Заполнить почта" против "Заполнить Звонок" - метка
    // viaChannel ставится только этими двумя кнопками, обычное ручное "Сохранить" её не оставляет
    const emailCount = log.filter(r => r.viaChannel === 'E-mail').length;
    const callButtonCount = log.filter(r => r.viaChannel === 'Телефон').length;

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
      <div style="display:flex;gap:8px;margin-bottom:12px;">
        <button type="button" id="cf-copy-shift-summary" class="ttm-calls-btn ttm-calls-btn-primary" style="flex:1;padding:9px 12px;font-size:12px;">📋 Скопировать итоги смены (${todayStr})</button>
      </div>
      <div id="cf-shift-copy-status" style="font-size:11px;min-height:14px;margin-bottom:8px;color:#7cbf95;text-align:center;font-weight:600;"></div>
      <div class="ttm-stats-grid">
        <div class="ttm-stat-card" style="--stat-c:#5aa977;">
          <div class="ttm-stat-val">${callsToday}</div>
          <div class="ttm-stat-lbl">обращений сегодня</div>
        </div>
        <div class="ttm-stat-card" style="--stat-c:#d4b062;">
          <div class="ttm-stat-val">${closedToday}</div>
          <div class="ttm-stat-lbl">тикетов закрыто сегодня</div>
        </div>
        <div class="ttm-stat-card" style="--stat-c:#e2e8f0;">
          <div class="ttm-stat-val">${callsTotal}</div>
          <div class="ttm-stat-lbl">обращений всего</div>
        </div>
        <div class="ttm-stat-card" style="--stat-c:#cbd5e1;">
          <div class="ttm-stat-val">${closedTotal}</div>
          <div class="ttm-stat-lbl">закрыто всего</div>
        </div>
        <div class="ttm-stat-card" style="--stat-c:#5b8def;">
          <div class="ttm-stat-val">${callButtonCount}</div>
          <div class="ttm-stat-lbl">📞 через Звонок (сегодня: ${todayCallBtn})</div>
        </div>
        <div class="ttm-stat-card" style="--stat-c:#c9a24a;">
          <div class="ttm-stat-val">${emailCount}</div>
          <div class="ttm-stat-lbl">📧 через Почту (сегодня: ${todayEmailBtn})</div>
        </div>
      </div>
      <div class="ttm-calls-section" style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;">
        <span style="font-size:12.5px;color:#cbd5e1;">⭐ Сейчас в избранном</span>
        <span style="font-size:15px;font-weight:700;color:#d4b062;">${favoriteCount}</span>
      </div>
      ${categoryRows ? `<div class="ttm-calls-section"><div class="ttm-calls-section-head"><span>📊 Звонки по категориям (всего)</span></div>${categoryRows}</div>` : ''}
    `;

    const copyShiftBtn = document.getElementById('cf-copy-shift-summary');
    if (copyShiftBtn) {
      copyShiftBtn.addEventListener('click', () => {
        const lines = [
          `📊 Итоги смены за ${todayStr}`,
          `• Обращений сегодня: ${callsToday}` + (todayCallBtn || todayEmailBtn ? ` (📞 Звонок: ${todayCallBtn} · 📧 Почта: ${todayEmailBtn})` : ''),
          `• Тикетов закрыто сегодня: ${closedToday}`,
          `• Сейчас в избранном: ${favoriteCount}`
        ];
        if (catTodayText) lines.push(`• По категориям за сегодня: ${catTodayText}`);
        const summaryText = lines.join('\n');
        navigator.clipboard.writeText(summaryText).then(() => {
          const st = document.getElementById('cf-shift-copy-status');
          if (st) {
            st.textContent = '✅ Итоги смены скопированы в буфер обмена';
            setTimeout(() => { if (st) st.textContent = ''; }, 2500);
          }
        }).catch(() => {
          const st = document.getElementById('cf-shift-copy-status');
          if (st) st.textContent = '⚠️ Не удалось скопировать';
        });
      });
    }
  });
}

// ============ Вкладка «MAC»: производитель по OUI (metroethernet.ru через фон) ============
let callsMacBusy = false;
function callsMacLookup() {
  if (callsMacBusy) return;
  const inp = document.getElementById('cf-mac-input');
  const out = document.getElementById('cf-mac-result');
  const raw = (inp.value || '').trim();
  const hex = raw.replace(/[^0-9a-fA-F]/g, '');
  if (hex.length < 6) {
    out.innerHTML = '<span style="color:#d46b6b;">⚠️ Введи MAC-адрес — нужно минимум 6 hex-символов (например 00:1A:2B или 00-1A-2B-3C-4D-5E)</span>';
    inp.focus();
    return;
  }
  callsMacBusy = true;
  out.innerHTML = '<span style="color:#94a3b8;">⏳ Определяем производителя…</span>';
  chrome.runtime.sendMessage({ action: 'lookupOui', mac: raw }).then(r => {
    callsMacBusy = false;
    if (!r) { out.innerHTML = '<span style="color:#d46b6b;">⚠️ Нет ответа от фона</span>'; return; }
    if (r.status === 'ok') {
      out.innerHTML = `
        <div style="font-size:15px;font-weight:700;color:#f8fafc;">${ttmEsc(r.vendor)}</div>
        <div style="margin-top:4px;color:#94a3b8;">OUI: <span style="color:#cbd5e1;font-family:Consolas,'JetBrains Mono',monospace;">${ttmEsc(r.oui)}</span>${r.cached ? ' · из кэша' : ''}</div>
        ${r.address ? `<div style="margin-top:4px;white-space:pre-line;color:#94a3b8;">${ttmEsc(r.address)}</div>` : ''}
        <div style="margin-top:8px;"><a href="https://metroethernet.ru/tools/oui" target="_blank" rel="noopener" style="color:#5b8def;font-size:11.5px;">↗ Открыть проверку на metroethernet.ru</a></div>`;
    } else if (r.status === 'notfound') {
      out.innerHTML = '<span style="color:#e6d3a3;">Производитель не найден в базе OUI — проверь первые 6 символов MAC</span>';
    } else if (r.status === 'invalid') {
      out.innerHTML = '<span style="color:#d46b6b;">⚠️ ' + ttmEsc(r.message || 'Некорректный MAC') + '</span>';
    } else {
      out.innerHTML = '<span style="color:#d46b6b;">⚠️ Не удалось: ' + ttmEsc(r.message || 'ошибка запроса') + '</span>';
    }
  }).catch(() => {
    callsMacBusy = false;
    out.innerHTML = '<span style="color:#d46b6b;">⚠️ Фон недоступен — перезагрузи расширение</span>';
  });
}

function callsExportHistoryCsv() {
  chrome.storage.local.get({ callLog: [] }, (data) => {
    const log = data.callLog || [];
    if (!log.length) {
      callsShowStatus('⚠️ История звонков пуста — нечего выгружать', 'err');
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

    // BOM в начале - иначе Excel неправильно определяет кодировку кириллицы в CSV
    const csv = '\uFEFF' + headers.map(csvEscape).join(';') + '\n' + rows.join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `звонки-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    callsShowStatus(`✅ Выгружено ${log.length} записей`, 'ok');
  });
}

function callsRenderHistory(log) {
  const container = document.getElementById('cf-history');
  if (!container) return;
  container.innerHTML = '';

  if (!log.length) {
    container.innerHTML = '<div style="color:rgba(255,255,255,0.4);font-size:11px;padding:8px 0;">Звонков пока нет</div>';
    return;
  }

  log.slice(0, 30).forEach(record => {
    const item = document.createElement('div');
    item.className = 'ttm-calls-hist-item';
    const cat = record.info || '';
    const catCls = (cat === 'Телефон' || cat === 'ВАТС') ? 'is-phone' : (cat === 'Вход' ? 'is-entry' : '');
    const catBadge = cat ? `<span class="ttm-calls-hist-cat ${catCls}">${ttmEsc(cat)}</span>` : '';
    item.innerHTML = `
      <span class="ttm-calls-hist-ticket">${ttmEsc(record.ticket)}</span>
      ${catBadge}
      <span class="ttm-calls-hist-name">${ttmEsc(record.name)}</span>
      <span style="color:rgba(148,163,184,0.7);font-size:10px;white-space:nowrap;">${ttmEsc(record.date)} ${ttmEsc(record.time)}</span>
    `;
    item.addEventListener('click', () => {
      callsSetValues(record);
      const formBtn = document.getElementById('cf-tab-btn-form');
      if (formBtn) formBtn.click();
      callsShowStatus('✅ Запись загружена в форму', 'ok');
    });
    container.appendChild(item);
  });
}

// Вкладка «Избранное»: берёт список из favoriteTickets, а статус/имя - из последнего события
// журнала и истории звонков (читаем только при открытии вкладки или смене списка)
function callsRenderFavorites() {
  const container = document.getElementById('cf-favs-list');
  if (!container) return;
  chrome.storage.local.get({ favoriteTickets: [], changeLog: [], callLog: [] }, (data) => {
    const favs = (data.favoriteTickets || []).map(String);
    const lastEv = {};
    (data.changeLog || []).forEach(ev => {
      const id = String(ev.ticketId || '');
      if (!id) return;
      if (!lastEv[id] || (ev.capturedAt || 0) > (lastEv[id].capturedAt || 0)) lastEv[id] = ev;
    });
    const calls = {};
    (data.callLog || []).forEach(r => { if (r.ticket && !calls[r.ticket]) calls[r.ticket] = r; });

    const title = document.getElementById('cf-favs-title');
    if (title) title.textContent = `Избранные тикеты (${favs.length})`;
    container.innerHTML = '';
    if (!favs.length) {
      container.innerHTML = '<div style="color:rgba(255,255,255,0.4);font-size:11px;padding:8px 0;">Избранных тикетов нет. Добавь номер выше или звёздочкой в тулбаре тикета.</div>';
      return;
    }
    const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    favs.forEach(id => {
      const ev = lastEv[id];
      const who = (calls[id] && calls[id].name) || '';
      const status = ev ? (ev.toStatus || '') : '';
      const item = document.createElement('div');
      item.className = 'ttm-calls-hist-item';
      item.innerHTML = `
        <span class="ttm-calls-hist-ticket">${esc(id)}</span>
        <span class="ttm-calls-hist-name" title="${esc(status)}">${esc(status)}${who ? ' · ' + esc(who) : ''}</span>
        <span class="cf-fav-open" title="Открыть тикет" style="color:#9db8f5;font-size:15px;padding:2px 6px;">↗</span>
        <span class="cf-fav-del" title="Убрать из избранного" style="color:#d48a8a;font-size:14px;padding:2px 6px;">✕</span>`;
      item.addEventListener('click', () => openTicketTab(callsBuildTicketUrl(id)));
      item.querySelector('.cf-fav-del').addEventListener('click', (e) => {
        e.stopPropagation();
        ttmUpdateFavorites(id, 'remove');
      });
      container.appendChild(item);
    });
  });
}

function callsRenderAutocomplete(log) {
  const issueSet = new Set();
  log.forEach(r => { if (r.issue) issueSet.add(r.issue); });
  CALLS_ISSUE_CUSTOM.forEach(c => { if (c.text) issueSet.add(c.text); });
  const dl = document.getElementById('cf-dl-issue');
  if (dl) dl.innerHTML = Array.from(issueSet).slice(0, 200).map(v => `<option value="${ttmEsc(v)}">`).join('');
  CALLS_ISSUE_TOP = callsComputeIssueTop(log);
  CALLS_LOG_CACHE = log;
  callsRenderIssueChips();
}



// "Моё имя" — используется ТОЛЬКО чтобы понять, что изменение сделал ты сам (не для отбора тикетов)
let MY_NAMES = [];
let scanInProgress = false;

// Статусы, которые считаются "скрытыми" — не показываем и не уведомляем по ним.
// Настраивается через попап (по умолчанию — "Запрос клиента")
let HIDDEN_STATUSES = ['запрос клиента'];

// Отдельные, более точечные, чем HIDDEN_STATUSES: не исключают задачу из мониторинга целиком,
// а просто не логируют конкретную категорию события
let IGNORE_ESCALATION = false;    // не логировать усиление просрочки вообще
let BATCH_NOTIFICATIONS_ENABLED = false; // при включённом пакетном режиме локальный звук/уведомление не показываем - дайджест собирает фон
let IGNORE_TRANSITION_TYPES = []; // не логировать переход ИМЕННО в эти типы (остальные переходы — как обычно)

function isIgnoredTransitionType(typeName) {
  if (!typeName) return false;
  const lower = typeName.trim().toLowerCase();
  return IGNORE_TRANSITION_TYPES.some(t => t.toLowerCase() === lower);
}

function isHiddenStatus(status, typeName) {
  const normalizedStatus = status ? status.trim().toLowerCase() : '';
  const normalizedType = typeName ? typeName.trim().toLowerCase() : '';
  return (normalizedStatus && HIDDEN_STATUSES.includes(normalizedStatus))
    || (normalizedType && HIDDEN_STATUSES.includes(normalizedType));
}

function matchesMyNames(text) {
  if (!text) return false;
  return MY_NAMES.some(name => name && text.includes(name));
}

// Единственный критерий, какие тикеты отслеживать — больше не привязано к куратору.
// Добавляются вручную (номер тикета) или звёздочкой прямо со страницы тикета / из ленты уведомлений
let FAVORITE_TICKETS = new Set(); // Set вместо массива - мгновенная проверка вместо перебора
let STALE_API_TICKETS = new Set(); // избранные тикеты, давно не видны в ответе фонового API - возможно, устарели

function isFavoriteTicket(ticketId) {
  return !!ticketId && FAVORITE_TICKETS.has(String(ticketId));
}

// Тип, при переходе В который тикет сам убирается из избранного — например,
// "Ожидание оценки LP" обычно значит, что дальше ждать нечего, мониторить не нужно
let AUTO_UNFAVORITE_TYPES = ['ожидание оценки lp'];

function isAutoUnfavoriteType(typeName) {
  if (!typeName) return false;
  return AUTO_UNFAVORITE_TYPES.includes(typeName.trim().toLowerCase());
}

// Тикеты, для которых просрочку игнорируем именно на этом конкретном тикете
// (в отличие от IGNORE_ESCALATION — тот выключает эскалацию вообще везде)
let MUTED_ESCALATION_TICKETS = new Set();

function isMutedEscalation(ticketId) {
  return !!ticketId && MUTED_ESCALATION_TICKETS.has(String(ticketId));
}

const MARKER_COLORS = {
  'color-new': '#2e76fa',
  'color-waiting': '#ff657c',
  'color-ttm_rule2': '#ff8b34',
  'color-ttm_solve_op': '#018484'
};

function nowTimeStr() {
  return new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// Метка "когда последний раз проверяли" в шапке панели — обновляется и локальным сканом,
// и фоновым API-опросом (через storage.onChanged), так что показывает реальное время всегда
function formatLastUpdate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const datePart = d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
  const timePart = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return `Обновлено: ${datePart} ${timePart}`;
}

let LAST_CHECK_TIME = 0; // время последней проверки (любой - фоновой или скана страницы), используем
// при отрисовке ленты, чтобы показать "подтверждено", если тикет проверялся ПОСЛЕ своего последнего события

function renderLastUpdateLabel(ts) {
  LAST_CHECK_TIME = ts || 0;
  const el = document.getElementById('ttm-last-update');
  if (el) el.textContent = formatLastUpdate(ts);
}

function markUpdatedNow() {
  const ts = Date.now();
  chrome.storage.local.set({ lastUpdateTime: ts });
  renderLastUpdateLabel(ts);
}

// storage.onChanged сам перерисует ленту и бейдж
function markEventRead(logId, read) {
  ttmSetEventRead(logId, read);
}

function markAllRead() {
  ttmMarkAllEventsRead();
}

// Парсим строку вида "-410:31" (часы:минуты просрочки) в количество минут.
// Возвращает положительное число минут просрочки, либо 0, если не просрочено / не распарсилось
function parseOverdueMinutes(timeStr) {
  if (!timeStr) return 0;
  const trimmed = String(timeStr).trim();
  if (!trimmed.startsWith('-')) return 0; // положительное или пустое значение — не просрочено
  const match = trimmed.replace('-', '').match(/^(\d+):(\d+)/);
  if (!match) return 0;
  const hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  return hours * 60 + minutes;
}

// Уровни эскалации: 0 — не просрочено/меньше часа, 1 — от часа, 2 — от 6 часов, 3 — от суток
function getEscalationLevel(overdueMinutes) {
  if (overdueMinutes >= 1440) return 3;
  if (overdueMinutes >= 360) return 2;
  if (overdueMinutes >= 60) return 1;
  return 0;
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ---------- Режим 1: страница карточки тикета (#/tickets/editticket;id=...) ----------

// Расширение теперь работает на всех сайтах (кнопка нужна везде), но вся специфичная
// для ТТМ логика (поиск токена в localStorage, скан задач) должна срабатывать только
// на самом ТТМ — иначе, например, чужой JWT-похожий токен с постороннего сайта случайно
// попадёт в кэш вместо настоящего токена ТТМ
function isTtmSite() {
  const h = window.location.hostname;
  return h === 'rt.ru' || h === 'www.ttm.rt.ru' || h === 'rt.company.ru' || h === 'localhost' || h === '127.0.0.1';
}

function getTicketNumberFromUrl() {
  const match = window.location.hash.match(/;id=(\d+)/) || window.location.href.match(/;id=(\d+)/);
  return match ? match[1] : null;
}

function buildTaskUrl(ticketNumber, dbId) {
  const origin = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? window.location.origin
    : 'https://www.ttm.rt.ru';
  return `${origin}/#/tickets/editticket;id=${ticketNumber};type=1;taskId=${dbId}?tab=tasks`;
}

// Открываем тикет через фоновый скрипт — если он уже открыт в какой-то вкладке,
// просто переключаемся на неё вместо того, чтобы плодить дубли
function openTicketTab(url) {
  try {
    chrome.runtime.sendMessage({ action: 'openTicketTab', url }).catch(() => {
      window.open(url, '_blank'); // на случай сбоя сообщения — не оставляем пользователя без реакции
    });
  } catch (e) {
    window.open(url, '_blank');
  }
}

// ============ Кнопка "избранное" прямо в родном тулбаре ТТМ на странице тикета ============

function updateToolbarFavoriteIcon() {
  const btn = document.querySelector('.ttm-fav-toolbar-btn');
  if (!btn) return;

  const ticketNumber = getTicketNumberFromUrl();
  if (!ticketNumber) return;

  const isFav = isFavoriteTicket(ticketNumber);
  const icon = btn.querySelector('mat-icon');
  if (icon) icon.textContent = isFav ? 'star' : 'star_border';
  btn.classList.toggle('ttm-fav-active', isFav);
  btn.title = isFav ? 'Убрать из избранного (Мониторинг ТТМ)' : 'Добавить в избранное (Мониторинг ТТМ)';
}

function toggleTicketFavorite() {
  const ticketNumber = getTicketNumberFromUrl();
  if (!ticketNumber) return;

  ttmUpdateFavorites(ticketNumber, 'toggle', () => updateToolbarFavoriteIcon());
}

// ============ Кнопка "приглушить просрочку" именно для этого тикета ============
// В отличие от общей настройки IGNORE_ESCALATION (которая выключает эскалацию везде),
// эта — точечная, только для конкретного тикета

function updateToolbarMuteIcon() {
  const btn = document.querySelector('.ttm-mute-toolbar-btn');
  if (!btn) return;

  const ticketNumber = getTicketNumberFromUrl();
  if (!ticketNumber) return;

  const isMuted = isMutedEscalation(ticketNumber);
  const icon = btn.querySelector('mat-icon');
  if (icon) icon.textContent = isMuted ? 'notifications_off' : 'notifications_active';
  btn.classList.toggle('ttm-mute-active', isMuted);
  btn.title = isMuted
    ? 'Просрочка по этому тикету приглушена (Мониторинг ТТМ) — нажми, чтобы включить обратно'
    : 'Приглушить просрочку по этому тикету (Мониторинг ТТМ)';
}

function toggleTicketMuteEscalation() {
  const ticketNumber = getTicketNumberFromUrl();
  if (!ticketNumber) return;

  chrome.storage.local.get({ mutedEscalationTickets: [] }, (data) => {
    const list = (data.mutedEscalationTickets || []).map(String);
    const idx = list.indexOf(ticketNumber);
    if (idx > -1) {
      list.splice(idx, 1);
    } else {
      list.push(ticketNumber);
    }
    chrome.storage.local.set({ mutedEscalationTickets: list }, () => {
      updateToolbarMuteIcon();
    });
  });
}

function ensureMuteToolbarButton() {
  if (!isTtmSite() || !FEATURE_FLAGS.toolbarButtons) return;

  const container = document.querySelector('.quick-access__button-list');
  if (!container) return;
  if (container.querySelector('.ttm-mute-toolbar-btn')) return;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('mat-icon-button', '');
  btn.className = 'mat-focus-indicator mat-tooltip-trigger mat-icon-button mat-button-base ttm-mute-toolbar-btn';
  btn.title = 'Приглушить просрочку по этому тикету (Мониторинг ТТМ)';
  btn.innerHTML = `
    <span class="mat-button-wrapper">
      <mat-icon role="img" color="primary" class="mat-icon notranslate mat-primary material-icons-outlined" aria-hidden="true" data-mat-icon-type="font">notifications_active</mat-icon>
    </span>
  `;

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    toggleTicketMuteEscalation();
  });

  container.appendChild(btn);
  updateToolbarMuteIcon();
}

// ============ Кнопка-колокольчик прямо в шапке реестра "Задания" (рядом с "Настроенные фильтры") ============
// В отличие от плавающей кнопки (которая работает где угодно), эта встроена в саму страницу ТТМ —
// в тот же ряд, где строка поиска и фильтры. Делает то же самое: открывает/закрывает нашу панель

function ensureToolbarBellButton() {
  if (!isTtmSite() || !FEATURE_FLAGS.toolbarButtons) return;

  const row = document.querySelector('.toolbar-row, .mat-toolbar-row');
  if (!row) return;
  if (row.querySelector('.ttm-toolbar-bell-btn')) return;

  const wrap = document.createElement('div');
  wrap.className = 'ttm-toolbar-bell-btn ttm-open-trigger';
  wrap.title = 'Уведомления ТТМ';
  wrap.style.cssText = 'cursor:pointer;display:inline-flex;align-items:center;margin:0 4px;z-index:100;';
  wrap.innerHTML = `
    <button type="button" mat-icon-button="" class="mat-focus-indicator mat-icon-button mat-button-base" style="cursor:pointer;">
      <span class="mat-button-wrapper">
        <mat-icon role="img" class="mat-icon notranslate material-icons-outlined mat-icon-no-color" aria-hidden="true" data-mat-icon-type="font">notifications</mat-icon>
      </span>
    </button>
    <span class="ttm-toolbar-bell-badge" id="ttm-toolbar-bell-badge">0</span>
    <span class="ttm-toolbar-live-dot" id="ttm-toolbar-live-dot"></span>
  `;

  const onBellClick = (e) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    createPanel();
    const panel = document.getElementById('ttm-float-panel');
    if (panel) {
      panel.classList.toggle('active');
      console.log('[TTM Content] Bell clicked, active:', panel.classList.contains('active'));
    }
  };

  wrap.addEventListener('click', onBellClick);
  wrap.querySelector('button')?.addEventListener('click', onBellClick);

  const settingsBlock = row.querySelector('.settings-button__block');
  const spacer = row.querySelector('.row-flex-spacer');
  if (settingsBlock) {
    settingsBlock.insertBefore(wrap, settingsBlock.firstChild);
  } else if (spacer && spacer.nextSibling) {
    row.insertBefore(wrap, spacer.nextSibling);
  } else {
    row.appendChild(wrap);
  }

  updateToolbarBellBadge();
}

// ============ Кнопка "Звонки" рядом с колокольчиком — быстрый доступ к форме звонка ============

function ensureToolbarCallButton() {
  if (!isTtmSite() || !FEATURE_FLAGS.toolbarButtons) return;

  const row = document.querySelector('.toolbar-row, .mat-toolbar-row');
  if (!row) return;
  if (row.querySelector('.ttm-toolbar-call-btn')) return;

  const wrap = document.createElement('div');
  wrap.className = 'ttm-toolbar-call-btn ttm-open-trigger';
  wrap.title = 'Звонки (Мониторинг ТТМ)';
  wrap.style.cssText = 'cursor:pointer;display:inline-flex;align-items:center;margin:0 4px;z-index:100;';
  wrap.innerHTML = `
    <button type="button" mat-icon-button="" class="mat-focus-indicator mat-icon-button mat-button-base" style="cursor:pointer;">
      <span class="mat-button-wrapper">
        <mat-icon role="img" class="mat-icon notranslate material-icons-outlined mat-icon-no-color" aria-hidden="true" data-mat-icon-type="font">call</mat-icon>
      </span>
    </button>
  `;

  const onCallClick = (e) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    createCallsPanel();
    const panel = document.getElementById('ttm-calls-panel');
    if (!panel) return;

    const willBeActive = !panel.classList.contains('active');
    panel.classList.toggle('active', willBeActive);

    if (willBeActive) {
      chrome.storage.local.set({ callsPanelOwner: CALLS_INSTANCE_ID });
    } else {
      chrome.storage.local.remove('callsPanelOwner');
    }
    console.log('[TTM Content] Calls clicked, active:', willBeActive);
  };

  wrap.addEventListener('click', onCallClick);
  wrap.querySelector('button')?.addEventListener('click', onCallClick);

  const bell = row.querySelector('.ttm-toolbar-bell-btn');
  if (bell && bell.parentNode) {
    bell.parentNode.insertBefore(wrap, bell.nextSibling);
  } else {
    const settingsBlock = row.querySelector('.settings-button__block');
    const spacer = row.querySelector('.row-flex-spacer');
    if (settingsBlock) {
      settingsBlock.insertBefore(wrap, settingsBlock.firstChild);
    } else if (spacer && spacer.nextSibling) {
      row.insertBefore(wrap, spacer.nextSibling);
    } else {
      row.appendChild(wrap);
    }
  }
}

// ============ Отдельная панель настроек + кнопка ⚙️ в шапке ТТМ ============

function createSettingsPanel() {
  createPanel(); // гарантируем, что общие стили (.ttm-ff-*, #ttm-settings-panel) уже добавлены
  let panel = document.getElementById('ttm-settings-panel');
  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'ttm-settings-panel';
    panel.innerHTML = `
      <div class="ttm-sp-header ttm-draggable-header" title="Перетащите за шапку (двойной клик — сбросить позицию)">
        <div class="ttm-sp-title">
          <span class="ttm-sp-title-icon">⚙️</span>
          <span>Настройки расширения</span>
        </div>
        <div style="display:flex;align-items:center;gap:5px;">
          <button type="button" class="ttm-sp-reset" id="ttm-sp-enable-all" title="Включить все функции обратно">↻ Все ВКЛ</button>
          <button type="button" class="ttm-btn-pin" id="ttm-pin-settings" title="Закрепить панель поверх ТТМ">📌</button>
          <button type="button" class="ttm-btn-close" id="ttm-sp-close" title="Закрыть">✕</button>
        </div>
      </div>
      <div class="ttm-sp-body">
        <div class="ttm-ff-group" id="ttm-sp-sound"></div>
        <div class="ttm-ff-group" id="ttm-sp-curator"></div>
        <div class="ttm-ff-group" id="ttm-sp-departure"></div>
        <div class="ttm-ff-group" id="ttm-sp-monitoring"></div>
        <div class="ttm-ff-group" id="ttm-sp-cep"></div>
        <div class="ttm-ff-group"><div class="ttm-ff-group-title">⌨️ Горячие клавиши</div><div id="ttm-sp-hotkeys"></div></div>
        <div id="ttm-sp-features"></div>
      </div>
    `;
    document.body.appendChild(panel);
    setupPanelDragAndPin(panel, panel.querySelector('.ttm-sp-header'), document.getElementById('ttm-pin-settings'), 'settings');

    document.getElementById('ttm-sp-close').addEventListener('click', () => {
      panel.classList.remove('active');
    });

    document.getElementById('ttm-sp-enable-all').addEventListener('click', () => {
      chrome.storage.local.set({ featureFlags: { ...DEFAULT_FEATURE_FLAGS } }, () => {
        applyFeatureFlags(DEFAULT_FEATURE_FLAGS);
      });
    });
  }

  // 1) Блок звука: громкость + стиль + тест обычного/VIP сигнала
  const soundContainer = document.getElementById('ttm-sp-sound');
  if (soundContainer) {
    const pct = Math.round(SOUND_VOLUME * 100);
    soundContainer.innerHTML = `
      <div class="ttm-ff-group-title">🔊 Звук и тест сигнала</div>
      <div style="display:flex;align-items:center;gap:10px;padding:4px 4px 2px;">
        <span style="font-size:11.5px;color:#cbd5e1;white-space:nowrap;">Громкость:</span>
        <input type="range" id="ttm-sp-volume" min="5" max="100" step="5" value="${pct}" style="flex:1;accent-color:#5b8def;cursor:pointer;">
        <span id="ttm-sp-volume-val" style="font-size:11.5px;font-weight:700;color:#5b8def;min-width:34px;text-align:right;">${pct}%</span>
      </div>
      <div style="display:flex;align-items:center;gap:8px;padding:2px 4px;">
        <span style="font-size:11.5px;color:#cbd5e1;white-space:nowrap;">Сигнал:</span>
        <select id="ttm-sp-sound-style" style="flex:1;background:rgba(24,27,32,0.85);border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:5px 8px;color:#f8fafc;font-size:12px;">
          <option value="classic" ${SOUND_STYLE === 'classic' ? 'selected' : ''}>Классический (бип)</option>
          <option value="soft" ${SOUND_STYLE === 'soft' ? 'selected' : ''}>Мягкий (аккорд)</option>
          <option value="chime" ${SOUND_STYLE === 'chime' ? 'selected' : ''}>Колокольчик (звонкий)</option>
        </select>
      </div>
      <div style="display:flex;gap:7px;margin-top:2px;">
        <button type="button" id="ttm-sp-test-normal" class="ttm-sp-reset" style="flex:1;padding:7px 8px;font-size:11.5px;background:rgba(90,169,119,0.14);border-color:rgba(90,169,119,0.38);color:#9fd1b0;">🔔 Тест обычного</button>
        <button type="button" id="ttm-sp-test-vip" class="ttm-sp-reset" style="flex:1;padding:7px 8px;font-size:11.5px;background:rgba(201,162,74,0.14);border-color:rgba(201,162,74,0.38);color:#dcc282;">🚨 Тест VIP</button>
      </div>
    `;
    const volRange = document.getElementById('ttm-sp-volume');
    const volVal = document.getElementById('ttm-sp-volume-val');
    const styleSel = document.getElementById('ttm-sp-sound-style');
    volRange.addEventListener('input', () => {
      const v = Number(volRange.value) / 100;
      SOUND_VOLUME = v;
      volVal.textContent = `${volRange.value}%`;
    });
    volRange.addEventListener('change', () => {
      const v = Number(volRange.value) / 100;
      SOUND_VOLUME = v;
      chrome.storage.local.set({ soundVolume: v });
      playAlertSound(false, { force: true, volume: v, style: styleSel.value });
    });
    styleSel.addEventListener('change', () => {
      SOUND_STYLE = styleSel.value;
      chrome.storage.local.set({ soundStyle: SOUND_STYLE });
      playAlertSound(false, { force: true, volume: SOUND_VOLUME, style: SOUND_STYLE });
    });
    document.getElementById('ttm-sp-test-normal').addEventListener('click', () => {
      playAlertSound(false, { force: true, volume: SOUND_VOLUME, style: SOUND_STYLE });
    });
    document.getElementById('ttm-sp-test-vip').addEventListener('click', () => {
      playAlertSound(true, { force: true, volume: SOUND_VOLUME, style: SOUND_STYLE });
    });
  }

  // 2) Блок куратора и подразделения для автозаполнения в ТТМ
  const curContainer = document.getElementById('ttm-sp-curator');
  if (curContainer) {
    const escAttr = (s) => String(s || '').replace(/"/g, '&quot;');
    curContainer.innerHTML = `
      <div class="ttm-ff-group-title">👤 Автозаполнение куратора</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <div style="display:flex;flex-direction:column;gap:3px;">
          <span style="font-size:10px;color:#94a3b8;">Куратор (поиск)</span>
          <input type="text" id="ttm-sp-curator-name" value="${escAttr(AUTO_CURATOR_NAME)}" placeholder="Панченко" style="background:rgba(24,27,32,0.85);border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:6px 8px;color:#f8fafc;font-size:12px;">
        </div>
        <div style="display:flex;flex-direction:column;gap:3px;">
          <span style="font-size:10px;color:#94a3b8;">Подразделение</span>
          <input type="text" id="ttm-sp-curator-unit" value="${escAttr(AUTO_CURATOR_UNIT)}" placeholder="НТП КЕУЗК" style="background:rgba(24,27,32,0.85);border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:6px 8px;color:#f8fafc;font-size:12px;">
        </div>
      </div>
      <div id="ttm-sp-curator-status" style="font-size:10.5px;color:#7cbf95;min-height:13px;"></div>
    `;
    let curTimer = null;
    const saveCuratorCfg = () => {
      clearTimeout(curTimer);
      curTimer = setTimeout(() => {
        const name = (document.getElementById('ttm-sp-curator-name').value || '').trim() || 'Панченко';
        const unit = (document.getElementById('ttm-sp-curator-unit').value || '').trim() || 'НТП КЕУЗК';
        AUTO_CURATOR_NAME = name;
        AUTO_CURATOR_UNIT = unit;
        chrome.storage.local.set({ autoCuratorName: name, autoCuratorUnit: unit }, () => {
          const st = document.getElementById('ttm-sp-curator-status');
          if (st) {
            st.textContent = `✅ Сохранено: ${name} · ${unit}`;
            setTimeout(() => { if (st) st.textContent = ''; }, 2000);
          }
        });
      }, 350);
    };
    document.getElementById('ttm-sp-curator-name').addEventListener('input', saveCuratorCfg);
    document.getElementById('ttm-sp-curator-unit').addEventListener('input', saveCuratorCfg);
  }

  // 2.5) Блок контактов для шаблона «ВЫЕЗД (бланк для ЗЛТП)»
  const depContainer = document.getElementById('ttm-sp-departure');
  if (depContainer) {
    const escAttr = (s) => String(s || '').replace(/"/g, '&quot;');
    depContainer.innerHTML = `
      <div class="ttm-ff-group-title">🚐 Шаблон «ВЫЕЗД» (обратная связь)</div>
      <div style="display:grid;grid-template-columns:2fr 1fr;gap:8px;">
        <div style="display:flex;flex-direction:column;gap:3px;">
          <span style="font-size:10px;color:#94a3b8;">Телефон</span>
          <input type="text" id="ttm-sp-dep-phone" value="${escAttr(DEPARTURE_PHONE)}" placeholder="+7-800-181-18-44" style="background:rgba(24,27,32,0.85);border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:6px 8px;color:#f8fafc;font-size:12px;">
        </div>
        <div style="display:flex;flex-direction:column;gap:3px;">
          <span style="font-size:10px;color:#94a3b8;">Добавочный</span>
          <input type="text" id="ttm-sp-dep-ext" value="${escAttr(DEPARTURE_EXT)}" placeholder="0000" style="background:rgba(24,27,32,0.85);border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:6px 8px;color:#f8fafc;font-size:12px;">
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:3px;margin-top:6px;">
        <span style="font-size:10px;color:#94a3b8;">Куратор в подписи (пусто — из ТТ)</span>
        <input type="text" id="ttm-sp-dep-curator" value="${escAttr(DEPARTURE_CURATOR)}" placeholder="Авто из ТТ (или впиши ФИО)" style="background:rgba(24,27,32,0.85);border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:6px 8px;color:#f8fafc;font-size:12px;">
      </div>
      <div id="ttm-sp-dep-status" style="font-size:10.5px;color:#7cbf95;min-height:13px;"></div>
    `;
    let depTimer = null;
    const saveDepCfg = () => {
      clearTimeout(depTimer);
      depTimer = setTimeout(() => {
        const phone = (document.getElementById('ttm-sp-dep-phone').value || '').trim() || '+7-800-181-18-44';
        const ext = (document.getElementById('ttm-sp-dep-ext').value || '').trim();
        const curator = (document.getElementById('ttm-sp-dep-curator').value || '').trim();
        DEPARTURE_PHONE = phone;
        DEPARTURE_EXT = ext;
        DEPARTURE_CURATOR = curator;
        chrome.storage.local.set({ departurePhone: phone, departureExt: ext, departureCurator: curator }, () => {
          const st = document.getElementById('ttm-sp-dep-status');
          if (st) {
            st.textContent = `✅ Сохранено: ${phone}${ext ? ' доб. ' + ext : ''}`;
            setTimeout(() => { if (st) st.textContent = ''; }, 2000);
          }
        });
      }, 350);
    };
    document.getElementById('ttm-sp-dep-phone').addEventListener('input', saveDepCfg);
    document.getElementById('ttm-sp-dep-ext').addEventListener('input', saveDepCfg);
    document.getElementById('ttm-sp-dep-curator').addEventListener('input', saveDepCfg);
  }

  // 3) Быстрые тумблеры мониторинга + все 10 флагов функций
  const monContainer = document.getElementById('ttm-sp-monitoring');
  if (monContainer) {
    chrome.storage.local.get({
      autoCheckEnabled: true,
      ignoreEscalation: true,
      batchNotificationsEnabled: false,
      quietHoursEnabled: false
    }, (d) => {
      const monItems = [
        { key: 'autoCheckEnabled', val: d.autoCheckEnabled !== false, title: 'Фоновая автопроверка', desc: 'Регулярный опрос тикетов в фоне и на странице' },
        { key: 'ignoreEscalation', val: !!d.ignoreEscalation, title: 'Игнорировать усиление просрочки', desc: 'Не логировать и не уведомлять о записях «⏰ ПРОСРОЧКА»' },
        { key: 'batchNotificationsEnabled', val: !!d.batchNotificationsEnabled, title: 'Пакетный режим уведомлений', desc: 'Собирать уведомления в один дайджест вместо каждого по отдельности' },
        { key: 'quietHoursEnabled', val: !!d.quietHoursEnabled, title: 'Тихие часы (без звука)', desc: 'Отключать звук в заданный ночной интервал' }
      ];
      monContainer.innerHTML = `
        <div class="ttm-ff-group-title">📡 Мониторинг</div>
        ${monItems.map(it => `
          <label class="ttm-ff-row">
            <div class="ttm-ff-info">
              <div class="ttm-ff-name">${it.title} <span class="ttm-ff-state ${it.val ? '' : 'is-off'}">${it.val ? 'ВКЛ' : 'ВЫКЛ'}</span></div>
              <div class="ttm-ff-desc">${it.desc}</div>
            </div>
            <span class="ttm-ff-switch">
              <input type="checkbox" class="ttm-mon-checkbox" data-mon-key="${it.key}" ${it.val ? 'checked' : ''}>
              <span class="ttm-ff-slider"></span>
            </span>
          </label>
        `).join('')}
      `;
      monContainer.querySelectorAll('.ttm-mon-checkbox[data-mon-key]').forEach(cb => {
        cb.addEventListener('change', () => {
          const key = cb.getAttribute('data-mon-key');
          chrome.storage.local.set({ [key]: cb.checked });
          const badge = cb.closest('.ttm-ff-row')?.querySelector('.ttm-ff-state');
          if (badge) {
            badge.textContent = cb.checked ? 'ВКЛ' : 'ВЫКЛ';
            badge.classList.toggle('is-off', !cb.checked);
          }
        });
      });
    });
  }

  renderFeatureTogglesInto(document.getElementById('ttm-sp-features'));
  ttmRenderHotkeySettings(document.getElementById('ttm-sp-hotkeys'));
  ttmRenderCepSettings(document.getElementById('ttm-sp-cep'));
  return panel;
}

// Блок настроек CEP: URL поиска и теги — одним полем-тегами, как ИНН/ЛС в звонке.
// Тег в понимании оператора = префикс ПЕРЕД номером: «TG:», «ПРМОН-», «ГП_СПД-» и свои
// (свой префикс дописывается вводом + Enter). Чипы-префиксы без номера; номер для TG берётся
// из идентификаторов звонка. В запросе CEP тег стоит перед номером («TG:534585, ПРМОН-62436486»)
function ttmRenderCepSettings(container) {
  if (!container) return;
  chrome.storage.local.get({ cepSearchUrl: '', cepPrefixes: 'TG:, ПРМОН-, ГП_СПД-' }, (cfg) => {
    const escAttr = (s) => String(s || '').replace(/"/g, '&quot;');
    const inpStyle = 'background:rgba(24,27,32,0.85);border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:6px 8px;color:#f8fafc;font-size:12px;width:100%;';
    const parsePrefixes = (text) => String(text || '').split(/[;,\n]+/).map(x => x.trim()).filter(Boolean);
    let types = parsePrefixes(cfg.cepPrefixes);
    if (!types.length) types = ['TG:', 'ПРМОН-', 'ГП_СПД-'];
    container.innerHTML = `
      <div class="ttm-ff-group-title">🔎 CEP — поиск аварии после привязки</div>
      <div style="display:flex;flex-direction:column;gap:8px;padding:2px 4px;">
        <div style="display:flex;flex-direction:column;gap:3px;">
          <span style="font-size:10px;color:#94a3b8;">URL поиска CEP (пусто = по умолчанию)</span>
          <input type="text" id="ttm-cep-url" value="${escAttr(cfg.cepSearchUrl)}" placeholder="https://10.144.198.132/cep/prod/#/alarm/search" style="${inpStyle}">
        </div>
        <div style="display:flex;flex-direction:column;gap:3px;">
          <span style="font-size:10px;color:#94a3b8;">Теги CEP — префиксы перед номером (кнопка типа + Enter; свой префикс — ввод + Enter, ✕ — убрать)</span>
          <input type="text" id="ttm-cep-prefixes" value="${escAttr(types.join(', '))}">
        </div>
        <div style="font-size:10.5px;color:#94a3b8;line-height:1.45;">После «Связать с СИ» расширение открывает CEP и ищет аварию, перебирая номер аварии с каждым префиксом ПО ОЧЕРЕДИ отдельными поисками: ПРМОН-номер → TG:номер → ГП_СПД-номер → голый номер (префиксы не смешиваются в один запрос). Номера ПРМОН/ГП_СПД из звонка пробуются следом, TG-тег звонка — запасной вариант. Каждый поиск запускается нажатием лупы. Порядок и свои префиксы — в поле ниже.</div>
        <div id="ttm-cep-status" style="font-size:10.5px;color:#7cbf95;min-height:13px;"></div>
      </div>
    `;
    const flash = () => {
      const st = document.getElementById('ttm-cep-status');
      if (st) { st.textContent = '✅ Сохранено'; setTimeout(() => { st.textContent = ''; }, 1500); }
    };
    let cepTimer = null;
    const saveCepCfg = () => {
      clearTimeout(cepTimer);
      cepTimer = setTimeout(() => {
        const list = parsePrefixes(document.getElementById('ttm-cep-prefixes').value);
        chrome.storage.local.set({
          cepSearchUrl: (document.getElementById('ttm-cep-url').value || '').trim(),
          cepPrefixes: list.join(', ')
        }, flash);
        // появился/убран тип префикса — пересобираем блок, чтобы он был в кнопках типов
        if (list.some(p => !types.includes(p)) || types.some(p => !list.includes(p))) ttmRenderCepSettings(container);
      }, 400);
    };
    ['ttm-cep-url', 'ttm-cep-prefixes'].forEach(id => {
      document.getElementById(id).addEventListener('input', saveCepCfg);
    });

    // Теги — поле-теги как ИНН/ЛС: чипы-префиксы («TG:», «ПРМОН-», свои), кнопка типа + Enter —
    // добавить чип, ввод своего префикса + Enter — новый тип, ✕ — убрать
    ttmMountIdTags(document.getElementById('ttm-cep-prefixes'), {
      types,
      emptyValue: true,
      parse: (text) => parsePrefixes(text).map(p => ({ type: p, value: '' })),
      format: (tags) => tags.map(t => t.type).join(', '),
      placeholder: 'тег-префикс… Enter — добавить'
    });
  });
}

function ensureToolbarSettingsButton() {
  if (!isTtmSite()) return;

  const row = document.querySelector('.toolbar-row, .mat-toolbar-row');
  if (!row) return;
  if (row.querySelector('.ttm-toolbar-settings-btn')) return;

  const wrap = document.createElement('div');
  wrap.className = 'ttm-toolbar-settings-btn ttm-open-trigger';
  wrap.title = 'Настройки расширения (Мониторинг ТТМ)';
  wrap.style.cssText = 'cursor:pointer;display:inline-flex;align-items:center;margin:0 4px;z-index:100;';
  wrap.innerHTML = `
    <button type="button" mat-icon-button="" class="mat-focus-indicator mat-icon-button mat-button-base" style="cursor:pointer;">
      <span class="mat-button-wrapper">
        <mat-icon role="img" class="mat-icon notranslate material-icons-outlined mat-icon-no-color" aria-hidden="true" data-mat-icon-type="font">settings</mat-icon>
      </span>
    </button>
  `;

  const onSettingsClick = (e) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    const panel = createSettingsPanel();
    if (!panel) return;
    const willOpen = !panel.classList.contains('active');
    panel.classList.toggle('active', willOpen);
    console.log('[TTM Content] Settings clicked, active:', willOpen);
  };

  wrap.addEventListener('click', onSettingsClick);
  wrap.querySelector('button')?.addEventListener('click', onSettingsClick);

  const callBtn = row.querySelector('.ttm-toolbar-call-btn');
  const bell = row.querySelector('.ttm-toolbar-bell-btn');
  if (callBtn && callBtn.parentNode) {
    callBtn.parentNode.insertBefore(wrap, callBtn.nextSibling);
  } else if (bell && bell.parentNode) {
    bell.parentNode.insertBefore(wrap, bell.nextSibling);
  } else {
    const settingsBlock = row.querySelector('.settings-button__block');
    const spacer = row.querySelector('.row-flex-spacer');
    if (settingsBlock) {
      settingsBlock.insertBefore(wrap, settingsBlock.firstChild);
    } else if (spacer && spacer.nextSibling) {
      row.insertBefore(wrap, spacer.nextSibling);
    } else {
      row.appendChild(wrap);
    }
  }
}

// ============ Выезжающий язычок у края экрана (📞 🔔 ⚙) ============
// Не зависит от вёрстки ТТМ: после обновления сайта кнопки в тулбаре могут пропасть
// (селекторы .toolbar-row / .quick-access__button-list больше не находятся), а этот
// язычок живёт прямо в document.body и работает на любой странице ТТМ.
// Наведение на язычок — выезжает меню; клик по кнопке — открывает панель, повторный
// клик — закрывает. Наведение на кнопку панель НЕ открывает (просьба оператора:
// случайные открытия, когда ведёшь мышь мимо).

const EDGE_LAUNCHER_ITEMS = [
  { kind: 'calls', icon: '📞', label: 'Звонки', hint: 'Панель звонков' },
  { kind: 'notif', icon: '🔔', label: 'Уведомления', hint: 'Журнал уведомлений' },
  { kind: 'settings', icon: '⚙️', label: 'Настройки', hint: 'Настройки расширения' }
];

function edgePanelId(kind) {
  return kind === 'calls' ? 'ttm-calls-panel' : kind === 'settings' ? 'ttm-settings-panel' : 'ttm-float-panel';
}

function edgeGetPanel(kind) {
  if (kind === 'calls') { createCallsPanel(); return document.getElementById('ttm-calls-panel'); }
  if (kind === 'settings') return createSettingsPanel();
  createPanel();
  return document.getElementById('ttm-float-panel');
}

function edgeSetPanelActive(panel, kind, active) {
  panel.classList.toggle('active', active);
  if (kind === 'calls') {
    if (active) chrome.storage.local.set({ callsPanelOwner: CALLS_INSTANCE_ID });
    else chrome.storage.local.remove('callsPanelOwner');
  }
}

// Панели открываются ТОЛЬКО кликом по кнопке (повторный клик — закрыть);
// наведение лишь выдвигает язычок, но панели не открывает и не сворачивает
function edgeOpenPanel(kind) {
  const panel = edgeGetPanel(kind);
  if (!panel) return;
  edgeSetPanelActive(panel, kind, !panel.classList.contains('active'));
}

function ensureEdgeLauncher() {
  if (!IS_TOP_FRAME || !isTtmSite() || !FEATURE_FLAGS.edgeLauncher) return;
  if (document.getElementById('ttm-edge-launcher')) return;

  const style = document.createElement('style');
  style.id = 'ttm-edge-launcher-style';
  style.textContent = `
    #ttm-edge-launcher{
      position:fixed;right:0;top:50%;transform:translateY(-50%);
      z-index:1000000;display:flex;align-items:center;
      font-family:'Inter','Segoe UI','Roboto',system-ui,-apple-system,sans-serif;
    }
    #ttm-edge-launcher .ttm-edge-body{
      display:flex;flex-direction:column;gap:4px;
      background:rgba(31,35,41,0.96);
      border:1px solid rgba(255,255,255,0.08);border-right:none;
      border-radius:12px 0 0 12px;
      box-shadow:0 12px 32px rgba(0,0,0,0.45);
      max-width:0;opacity:0;overflow:hidden;padding:8px 0;
      transition:max-width 0.22s cubic-bezier(0.16,1,0.3,1),opacity 0.18s ease,padding 0.22s cubic-bezier(0.16,1,0.3,1);
      pointer-events:none;
    }
    #ttm-edge-launcher.expanded .ttm-edge-body{
      max-width:180px;opacity:1;padding:8px;pointer-events:auto;
    }
    #ttm-edge-launcher .ttm-edge-tab{
      width:16px;height:96px;display:flex;align-items:center;justify-content:center;
      background:rgba(31,35,41,0.85);color:#8eaef3;
      border:1px solid rgba(255,255,255,0.1);border-right:none;
      border-radius:10px 0 0 10px;cursor:pointer;
      box-shadow:0 6px 18px rgba(0,0,0,0.35);
      transition:background 0.18s ease;
      font-size:12px;line-height:1;user-select:none;flex-shrink:0;
    }
    #ttm-edge-launcher:hover .ttm-edge-tab{background:rgba(91,141,239,0.3);}
    #ttm-edge-launcher.left{flex-direction:row-reverse;}
    #ttm-edge-launcher.left .ttm-edge-body{border-radius:0 12px 12px 0;border-right:1px solid rgba(255,255,255,0.08);border-left:none;}
    #ttm-edge-launcher.left .ttm-edge-tab{border-radius:0 10px 10px 0;border-right:1px solid rgba(255,255,255,0.1);border-left:none;}
    #ttm-edge-launcher .ttm-edge-tab{cursor:grab;}
    #ttm-edge-launcher.ttm-edge-dragging{opacity:0.9;}
    #ttm-edge-launcher.ttm-edge-dragging .ttm-edge-tab{cursor:grabbing;}
    #ttm-edge-launcher.ttm-edge-dragging .ttm-edge-body{transition:none;}
    #ttm-edge-launcher .ttm-edge-btn{
      display:flex;align-items:center;gap:9px;width:150px;
      background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.07);
      border-radius:9px;padding:8px 10px;color:#e2e8f0;
      font-size:12.5px;font-weight:600;font-family:inherit;cursor:pointer;
      white-space:nowrap;text-align:left;
      transition:background 0.15s ease,border-color 0.15s ease;
    }
    #ttm-edge-launcher .ttm-edge-btn:hover{background:rgba(91,141,239,0.18);border-color:rgba(91,141,239,0.4);}
    #ttm-edge-launcher .ttm-edge-btn[data-edge-kind="calls"]:hover{background:rgba(90,169,119,0.18);border-color:rgba(90,169,119,0.4);}
    #ttm-edge-launcher .ttm-edge-icon{position:relative;font-size:15px;flex-shrink:0;}
    #ttm-edge-launcher .ttm-edge-badge{
      position:absolute;top:-6px;right:-8px;background:#c95656;color:#fff;
      font-size:9px;font-weight:700;min-width:15px;height:15px;border-radius:999px;
      display:none;align-items:center;justify-content:center;padding:0 4px;pointer-events:none;
    }
  `;
  document.head.appendChild(style);

  const launcher = document.createElement('div');
  launcher.id = 'ttm-edge-launcher';
  launcher.innerHTML = `
    <div class="ttm-edge-body">
      ${EDGE_LAUNCHER_ITEMS.map(it => `
        <button type="button" class="ttm-edge-btn ttm-open-trigger" data-edge-kind="${it.kind}" title="${it.hint}: клик — открыть/закрыть">
          <span class="ttm-edge-icon">${it.icon}${it.kind === 'notif' ? '<span class="ttm-edge-badge" id="ttm-edge-bell-badge">0</span>' : ''}</span>
          <span class="ttm-edge-label">${it.label}</span>
        </button>`).join('')}
    </div>
    <div class="ttm-edge-tab" title="Мониторинг ТТМ — наведи: выедет меню, клик по кнопке откроет панель; перетащи вверх/вниз или к другому краю (двойной клик — в центр правого края)">
      <span class="ttm-edge-grip">⋮</span>
    </div>`;
  document.body.appendChild(launcher);

  // Перемещение язычка: тянем за полоску вверх/вниз вдоль края; если утащить за
  // середину экрана — прилипает к другому краю. Позиция и край запоминаются.
  let edgeDragging = false;
  const tab = launcher.querySelector('.ttm-edge-tab');

  const clampEdgeTop = (y) => Math.min(window.innerHeight - 60, Math.max(60, Math.round(y)));

  const applyEdgePos = (side, topPx) => {
    launcher.classList.toggle('left', side === 'left');
    launcher.style.right = side === 'left' ? 'auto' : '0';
    launcher.style.left = side === 'left' ? '0' : 'auto';
    launcher.style.top = typeof topPx === 'number' ? topPx + 'px' : '50%';
  };

  chrome.storage.local.get({ edgeLauncherPos: null }, (d) => {
    const p = d.edgeLauncherPos;
    if (p && (p.side === 'left' || p.side === 'right')) {
      applyEdgePos(p.side, typeof p.top === 'number' ? clampEdgeTop(p.top) : null);
    }
  });

  tab.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    edgeDragging = true;
    launcher.classList.add('ttm-edge-dragging', 'expanded');
    const move = (ev) => {
      applyEdgePos(ev.clientX < window.innerWidth / 2 ? 'left' : 'right', clampEdgeTop(ev.clientY));
    };
    const up = (ev) => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      edgeDragging = false;
      launcher.classList.remove('ttm-edge-dragging');
      const side = ev.clientX < window.innerWidth / 2 ? 'left' : 'right';
      const top = clampEdgeTop(ev.clientY);
      applyEdgePos(side, top);
      chrome.storage.local.set({ edgeLauncherPos: { side, top } });
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });

  tab.addEventListener('dblclick', () => {
    applyEdgePos('right', null);
    chrome.storage.local.remove('edgeLauncherPos');
  });

  window.addEventListener('resize', () => {
    if (launcher.style.top && launcher.style.top.endsWith('px')) {
      launcher.style.top = clampEdgeTop(parseInt(launcher.style.top, 10)) + 'px';
    }
  });

  launcher.addEventListener('mouseenter', () => launcher.classList.add('expanded'));
  launcher.addEventListener('mouseleave', () => {
    if (edgeDragging) return; // во время перетаскивания не сворачиваем
    launcher.classList.remove('expanded');
  });

  launcher.querySelectorAll('.ttm-edge-btn').forEach(btn => {
    const kind = btn.dataset.edgeKind;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      edgeOpenPanel(kind);
    });
  });

  updateToolbarBellBadge();
}

function updateToolbarBellBadge() {
  const badge = document.getElementById('ttm-toolbar-bell-badge');
  const edgeBadge = document.getElementById('ttm-edge-bell-badge');
  if (!badge && !edgeBadge) return;
  chrome.storage.local.get({ unreadCount: 0 }, (data) => {
    const count = data.unreadCount || 0;
    const text = count > 99 ? '99+' : String(count);
    if (badge) {
      badge.textContent = text;
      badge.style.display = count > 0 ? 'flex' : 'none';
    }
    if (edgeBadge) {
      edgeBadge.textContent = text;
      edgeBadge.style.display = count > 0 ? 'flex' : 'none';
    }
  });
}

function ensureFavoriteToolbarButton() {
  if (!isTtmSite() || !FEATURE_FLAGS.toolbarButtons) return; // на посторонних сайтах этого тулбара не бывает

  const container = document.querySelector('.quick-access__button-list');
  if (!container) return;
  if (container.querySelector('.ttm-fav-toolbar-btn')) return; // уже вставлена, Angular не стёр

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('mat-icon-button', '');
  btn.className = 'mat-focus-indicator mat-tooltip-trigger mat-icon-button mat-button-base ttm-fav-toolbar-btn';
  btn.title = 'Добавить в избранное (Мониторинг ТТМ)';
  btn.innerHTML = `
    <span class="mat-button-wrapper">
      <mat-icon role="img" color="primary" class="mat-icon notranslate mat-primary material-icons-outlined" aria-hidden="true" data-mat-icon-type="font">star_border</mat-icon>
    </span>
  `;

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    toggleTicketFavorite();
  });

  container.appendChild(btn);
  updateToolbarFavoriteIcon();
}

// Интерфейс услуги и терминация MRTG в карточке ТТ — блоки MRTG-хелпера (mrtg-helper.js):
// зелёные (интерфейс из «Сервисов») и синие (роутеры/порты MRTG). ensureMrtgHelperBlocks
// вызывается из refreshToolbarButtons/init/hashchange

function isTicketDetailPage() {
  return !!document.querySelector('.task-card .incident-card');
}

// Куратор указывается один раз на весь тикет (боковая панель "Ответственные"),
// в отличие от исполнителя, который свой у каждого отдельного задания
function getTicketCuratorName() {
  const el = document.querySelector('[data-qa-id$="-sidebar-panel-client-responsibility-item-curator-id"] p');
  return el ? el.textContent.trim() : '';
}

// "Статус" тикета (Закрыт/В работе/...) — ОТДЕЛЬНОЕ поле от "типа" задания (Ожидание/Диагностика
// и т.д.), у него нет стабильного data-qa-id, ищем по подписи в блоке "ИНФОРМАЦИЯ", как и номер
// инцидента раньше. Не путать с типом задания - это состояние всего тикета целиком
function getTicketStatusField() {
  const items = document.querySelectorAll('mat-list-item, .mat-list-item');
  for (const item of items) {
    const label = item.querySelector('small, .mat-line');
    if (label && label.textContent.trim() === 'Статус') {
      const valueEl = item.querySelector('p span, p');
      return valueEl ? valueEl.textContent.trim() : '';
    }
  }
  return '';
}

function scanTicketCards() {
  const ticketNumber = getTicketNumberFromUrl();
  const cards = document.querySelectorAll('.task-card');

  // Если карточек заданий вообще нет — страница ещё не отрисовалась (Angular грузит данные асинхронно).
  // Не считаем это "нет задач для куратора" — просто пропускаем скан, чтобы не стереть ранее сохранённое
  if (cards.length === 0) {
    return { ticketNumber, tasks: [], notLoaded: true };
  }

  // Фильтр по куратору — на уровне всего тикета. Если куратор тикета не совпадает,
  // ни одно задание внутри этого тикета не попадает в мониторинг, независимо от исполнителя
  const ticketCurator = getTicketCuratorName();
  const ticketStatus = getTicketStatusField(); // один раз на весь тикет, не на каждое задание

  // Пустое поле куратора при уже отрисованных карточках заданий тоже означает "ещё не прогрузилось"
  // (боковая панель "Ответственные" подгружается отдельным запросом) — тоже пропускаем скан
  if (!ticketCurator) {
    return { ticketNumber, tasks: [], notLoaded: true };
  }

  const results = [];

  // Единственный критерий — тикет должен быть в избранном (звёздочка на странице тикета
  // или в ленте уведомлений). Куратор больше не влияет на то, что отслеживается
  if (!isFavoriteTicket(ticketNumber)) {
    return { ticketNumber, tasks: results, notLoaded: false };
  }

  cards.forEach(card => {
    const inner = card.querySelector('.incident-card');
    if (!inner) return;

    const executorEl = card.querySelector('.task__executor-name');
    const executorName = executorEl ? executorEl.textContent.trim() : '';

    const typeEl = card.querySelector('.task__type-name');
    const typeName = typeEl ? typeEl.textContent.trim() : '';

    const statusEl = card.querySelector('.task__executor-close-code-name');
    // Если у задания ещё нет "код закрытия" (например, оно в очереди и ещё не взято в работу),
    // такого элемента на карточке просто нет — тогда честно показываем тип задания вместо статуса,
    // а не подставляем произвольное "В работе"
    const status = (statusEl ? statusEl.textContent.trim() : '') || typeName || 'Нет статуса';
    if (isHiddenStatus(status, typeName)) return;

    const idAttr = inner.id || '';
    const dbId = idAttr.replace('ticket__', '').trim() || idAttr;

    const numberEl = card.querySelector('.task__task-number');
    const unitEl = card.querySelector('.task__executor-role-name');
    const timeEl = card.querySelector('.task__time');
    const markerEl = card.querySelector('.task__marker');

    let markerClass = null;
    if (markerEl) {
      const cls = Array.from(markerEl.classList).find(c => c.startsWith('color-'));
      if (cls) markerClass = cls;
    }

    // Показываем 8-значный номер тикета крупно, а суффикс конкретного задания — мелко рядом,
    // чтобы разные задания одного тикета не путались между собой
    const fullTaskNumber = numberEl ? numberEl.textContent.trim() : dbId;
    const shortTicketId = ticketNumber || (fullTaskNumber.match(/^\d{8}/) || [fullTaskNumber])[0];
    const taskSuffix = fullTaskNumber.startsWith(shortTicketId) ? fullTaskNumber.slice(shortTicketId.length) : '';

    // OLA-таймер (Operational Level Agreement) — отдельный точечный захват по data-qa-id,
    // не через общий класс .task__time (он используется и для других целей). Бывает
    // не у всех статусов — если элемента нет на карточке, значит для этого статуса его
    // просто не показывают, это не ошибка сканирования
    const olaEl = card.querySelector('[data-qa-id*="-header-ola"]');
    const olaTimer = olaEl ? olaEl.textContent.trim() : null;

    // Код закрытия задачи — точный признак того, что ЭТА конкретная подзадача уже завершена
    // (например, "Автозакрытие. Некорректные данные вызова СКК"). Именно из-за таких закрытых
    // подзадач тикет мог пропадать из ответа фонового API — тот, судя по всему, отдаёт только
    // активные задания. Раз видим код закрытия прямо в DOM — это надёжнее, чем гадать по
    // отсутствию тикета в API несколько циклов подряд
    const closeCodeEl = card.querySelector('[data-qa-id*="-header-close-code-name"]');
    const closeCode = closeCodeEl ? closeCodeEl.textContent.trim() : null;

    results.push({
      dbId,
      id: shortTicketId,
      taskSuffix,
      fullTaskNumber,
      ticketNumber,
      typeName,
      executorName,
      curatorName: ticketCurator,
      organization: unitEl ? unitEl.textContent.trim() : '',
      status,
      ticketStatus, // статус ВСЕГО тикета (Закрыт/В работе/...) - отдельно от типа/статуса задания
      solution: typeName,
      time: timeEl ? timeEl.textContent.trim() : '',
      overdue: timeEl ? timeEl.classList.contains('red') : false,
      olaTimer,
      closeCode, // непустое значение = эта подзадача уже закрыта
      // Честно отдаём цвет, только если на странице реально нашёлся известный нам класс маркера —
      // иначе null, чтобы не подставлять один и тот же синий всем подряд
      markerColor: markerClass ? (MARKER_COLORS[markerClass] || null) : null,
      url: ticketNumber ? buildTaskUrl(ticketNumber, dbId) : window.location.href,
      source: 'ticket'
    });
  });

  return { ticketNumber, tasks: results, notLoaded: false };
}

// ---------- Режим 2: реестр "Задания" (#/tasks) — таблица с пагинацией ----------

function isTaskListPage() {
  return !!document.querySelector('[data-qa-id="task-list-table"]');
}

// Индикатор в шапке панели — показывает, отслеживается ли то, что сейчас на экране,
// "живьём" (DOM-сканом текущей страницы, почти мгновенно) или только фоновым API-опросом
// (раз в минуту — минимум, который вообще разрешает Chrome для расширений)
function updateLiveStatusIndicator() {
  const isLive = isTicketDetailPage() || isTaskListPage();
  const tooltip = isLive
    ? '🟢 Живое отслеживание — эта страница сканируется прямо сейчас'
    : '🟡 Только фоновый опрос (раз в минуту) — открой реестр "Задания" или карточку тикета для живого отслеживания';

  const dot = document.getElementById('ttm-status-dot');
  if (dot) {
    dot.classList.toggle('ttm-live', isLive);
    dot.classList.toggle('ttm-bg-only', !isLive);
    dot.title = tooltip;
  }

  // Та же точка, но прямо на кнопке-колокольчике в тулбаре ТТМ — видно без открытия панели
  const toolbarDot = document.getElementById('ttm-toolbar-live-dot');
  if (toolbarDot) {
    toolbarDot.classList.toggle('ttm-live', isLive);
    toolbarDot.title = tooltip;
  }
}

function getNextPageButton() {
  return document.querySelector('.mat-paginator-navigation-next');
}

function isNextPageDisabled(btn) {
  return !btn || btn.disabled || btn.classList.contains('mat-button-disabled');
}

function scanTableRows() {
  const rows = document.querySelectorAll('tr[data-qa-id^="task-list-table-row-"]');
  const results = [];

  rows.forEach(row => {
    const getCell = (col) => row.querySelector(`.cdk-column-${col}`);

    const executorEl = getCell('executor');
    const curatorEl = getCell('curatorUser');
    const executorName = executorEl ? executorEl.textContent.trim() : '';
    const curatorText = curatorEl ? curatorEl.textContent.trim() : '';

    // Номер тикета нужен уже здесь — чтобы проверить, не отслеживается ли он вручную,
    // даже если куратор на нём формально не ты
    const numberLink = row.querySelector('.cdk-column-taskNumber a');
    const fullTaskNumber = numberLink ? numberLink.textContent.trim() : '';
    const href = numberLink ? numberLink.getAttribute('href') : '';
    const idMatch = (href || '').match(/;id=(\d+);type=1;taskId=(\d+)/);
    const ticketId = idMatch ? idMatch[1] : (fullTaskNumber.match(/^\d{8}/) || [''])[0];

    // Единственный критерий — тикет должен быть в избранном
    if (!isFavoriteTicket(ticketId)) return;

    const statusEl = getCell('taskStatus');
    const status = statusEl ? statusEl.textContent.trim() : '';
    const taskTypeEl = getCell('taskType');
    const typeNameForFilter = taskTypeEl ? taskTypeEl.textContent.trim() : '';
    if (isHiddenStatus(status, typeNameForFilter)) return;

    const dbId = idMatch ? idMatch[2] : (fullTaskNumber || `${ticketId}-${Math.random()}`);
    const taskSuffix = fullTaskNumber.startsWith(ticketId) ? fullTaskNumber.slice(ticketId.length) : '';

    const addressEl = getCell('address');
    const clientEl = getCell('client');
    const execUnitEl = getCell('execUnit');
    const ksOlaEl = getCell('ksOla');
    const vipEl = getCell('vip');
    const isCriticalEl = getCell('isCritical');

    let fullUrl = window.location.href;
    if (href) {
      const origin = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
        ? window.location.origin
        : 'https://www.ttm.rt.ru';
      fullUrl = href.startsWith('http') ? href : `${origin}${href}`;
    }

    const vip = vipEl ? vipEl.textContent.trim() : '';
    const isCriticalText = isCriticalEl ? isCriticalEl.textContent.trim() : '';

    results.push({
      dbId,
      id: ticketId,
      taskSuffix,
      fullTaskNumber,
      ticketNumber: ticketId,
      typeName: taskTypeEl ? taskTypeEl.textContent.trim() : '',
      executorName: executorName || '—',
      curatorName: curatorText,
      organization: execUnitEl ? execUnitEl.textContent.trim() : '',
      client: clientEl ? clientEl.textContent.trim() : '',
      address: addressEl ? addressEl.textContent.trim() : '',
      status,
      solution: taskTypeEl ? taskTypeEl.textContent.trim() : '',
      time: ksOlaEl ? ksOlaEl.textContent.trim() : '',
      overdue: ksOlaEl ? ksOlaEl.classList.contains('red') : false,
      olaTimer: ksOlaEl ? ksOlaEl.textContent.trim() : null,
      vip: vip && vip.toLowerCase() === 'vip' ? 'VIP' : '',
      isCritical: isCriticalText && isCriticalText.toLowerCase() !== 'отсутствует' ? isCriticalText : '',
      markerColor: null, // реестр "Задания" не показывает визуальный маркер типа — честно не выдумываем цвет
      url: fullUrl,
      source: 'table'
    });
  });

  return { results, totalRows: rows.length };
}

// Пролистываем ВСЕ страницы пагинатора, чтобы собрать данные по всему реестру, а не только с текущей страницы
async function scanAllTablePages() {
  const collected = [];
  const seenDbIds = new Set();
  const MAX_PAGES = 300; // защита от бесконечного цикла
  let sawAnyRows = false;

  for (let page = 0; page < MAX_PAGES; page++) {
    const { results: pageResults, totalRows } = scanTableRows();
    if (totalRows > 0) sawAnyRows = true;

    pageResults.forEach(r => {
      if (!seenDbIds.has(r.dbId)) {
        seenDbIds.add(r.dbId);
        collected.push(r);
      }
    });

    const nextBtn = getNextPageButton();
    if (isNextPageDisabled(nextBtn)) break;

    nextBtn.click();
    await wait(900); // ждём, пока Angular перерисует таблицу
  }

  // Если ни на одной странице не нашлось ни одной строки — таблица ещё не прогрузилась,
  // это не значит "заданий нет". Сигнализируем вызывающему коду, чтобы не стирать сохранённые данные
  return { tasks: collected, notLoaded: !sawAnyRows };
}

// ---------- Сравнение с прошлым состоянием и запись в журнал изменений ----------
// Полный "снимок" всех тикетов больше НЕ хранится. Храним только:
//  - taskStateCache: лёгкий служебный кэш ticketId (8 цифр) -> {type, escalationLevel} для сравнения
//  - changeLog: журнал уже случившихся изменений (что показываем пользователю)
// Отслеживаем именно ТИКЕТ (8 цифр), а не отдельное подзадание внутри него — суффиксы задания
// не нужны, важен сам переход типа у тикета, а не то, через какое именно подзадание он прошёл

function diffAndLog(newTasks, callback) {
  ttmLockedUpdate({ taskStateCache: {}, changeLog: [], unreadCount: 0 }, (data) => {
    const cache = { ...(data.taskStateCache || {}) };
    const log = data.changeLog || [];
    const newEvents = [];
    const stamp = nowTimeStr();

    // Сравниваем и показываем переходы ТИПА задания (Решение/Диагностика/Автоподтверждение и т.д.),
    // а не служебный статус "В очереди"/"В работе" — тип содержательнее для журнала изменений
    const makeEvent = (t, changeType, fromType) => ({
      logId: `${t.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ticketId: t.id,
      dbId: t.dbId,
      changeType,
      fromStatus: fromType,
      toStatus: t.typeName || t.status || 'Нет типа',
      markerColor: t.markerColor || null,
      vip: t.vip || '',
      isCritical: t.isCritical || '',
      client: t.client || '',
      url: t.url,
      timestamp: stamp,
      capturedAt: Date.now(), // момент реального захвата OLA-значения - от него тикаем на экране дальше
      read: false,
      olaTimer: t.olaTimer || null,
      organization: t.organization || '',
      closeCode: t.closeCode || null,
      // Если исполнитель этого задания — сам куратор, значит изменение сделал он сам —
      // событие всё равно попадает в журнал, но звук/уведомление по нему не нужны
      isSelf: matchesMyNames(t.executorName)
    });

    const ticketsToUnfavorite = [];
    let cacheChanged = false; // пишем в storage только если реально что-то поменялось

    newTasks.forEach(t => {
      const overdueMinutes = parseOverdueMinutes(t.time);
      const newLevel = getEscalationLevel(overdueMinutes);
      // КЛЮЧЕВОЙ ФИКС: раньше кэш индексировался только по номеру тикета (t.id) — если у тикета
      // несколько подзадач (dbId разные) с РАЗНЫМИ типами (например, одна "Ожидание", другая
      // "Ожидание ГП/ПР"), они писали в один и тот же слот кэша и затирали друг друга при каждом
      // проходе цикла. В следующий скан порядок обработки подзадач мог отличаться — и получалось,
      // что кэш видел то один тип, то другой, воспринимая это как реальный переход туда-обратно
      // на каждое обновление ("пинг-понг" между статусами). Теперь ключ включает dbId подзадачи —
      // у каждой подзадачи свой независимый слот, они больше не путают состояние друг друга
      // ВАЖНО: используем taskSuffix, а не dbId — dbId вычисляется ТРЕМЯ разными способами
      // в трёх разных источниках данных (карточка тикета, таблица реестра, фоновый API),
      // и эти способы могут давать разные значения для одной и той же подзадачи. Если ключ
      // кэша не совпадает между источниками — задача каждый раз выглядит "новой", переход
      // никогда не фиксируется. taskSuffix (например "-01-02") вычисляется одинаково везде
      const cacheKey = t.taskSuffix ? `${t.id}::${t.taskSuffix}` : t.id;
      const prev = cache[cacheKey];
      const currentType = t.typeName || t.status || 'Нет типа';
      const currentIsSelf = matchesMyNames(t.executorName);

      // ЗАЩИТА ОТ ПИНГ-ПОНГА МЕЖДУ ВКЛАДКАМИ:
      // Если другая вкладка или фоновый API уже обновили кэш ПОСЛЕ того, как DOM этой вкладки
      // последний раз реально менялся — значит на этой вкладке просто старый DOM. Игнорируем
      // откат к старому статусу, чтобы не плодить фейковые переходы и повторные звуки!
      if (prev && prev.type && prev.type !== currentType && prev.updatedAt && prev.updatedAt > lastContentRenderAt + 1500) {
        console.log(`[TTM Content] ⏭️ Пропуск устаревшего DOM для ${t.id}: в DOM "${currentType}", в свежем кэше уже "${prev.type}"`);
        return;
      }

      // Статус ВСЕГО тикета (Закрыт/В работе/...) — отдельная проверка от переходов по типу
      // задания, срабатывает на каждом скане, пока тикет в избранном (не только в момент перехода) -
      // "Закрыт" не меняется туда-обратно, так что лишнего спама записей это не создаст
      if (t.ticketStatus && isAutoUnfavoriteType(t.ticketStatus)) {
        ticketsToUnfavorite.push(String(t.id));
        cacheChanged = true; // форсируем запись, иначе снятие из избранного может потеряться
      }

      let pushedEventForThisTask = false;

      if (!prev) {
        newEvents.push(makeEvent(t, 'new', null));
        pushedEventForThisTask = true;
        // Тикет только что попал в кэш (например, после сброса формата ключей) и УЖЕ сидит
        // в типе-триггере автоудаления — не ждём следующего перехода, снимаем сразу
        if (isAutoUnfavoriteType(currentType)) {
          console.log(`[TTM Content] 🔍 Автоудаление (ветка "новая"): тикет ${t.id}, тип "${currentType}" — совпадение, ставлю на удаление из избранного`);
          ticketsToUnfavorite.push(String(t.id));
        }
      } else if (prev.type && prev.type !== currentType) {
        // Проверяем куратора и в новом состоянии, и в том, что было ДО перехода —
        // например, куратор сам довёл задачу до "Автоподтверждение клиентом" (исполнитель — он),
        // а дальше система сама переводит её в "Ожидание оценки LP" (исполнитель уже пустой) —
        // это всё ещё его собственное действие, уведомлять не нужно
        if (!isIgnoredTransitionType(currentType)) {
          const ev = makeEvent(t, 'status', prev.type);
          ev.isSelf = currentIsSelf || !!prev.wasSelf;
          newEvents.push(ev);
          pushedEventForThisTask = true;
        }
        // Тикет перешёл в тип, после которого дальше можно не следить — убираем из избранного
        if (isAutoUnfavoriteType(currentType)) {
          console.log(`[TTM Content] 🔍 Автоудаление (ветка "переход"): тикет ${t.id}, "${prev.type}" → "${currentType}" — совпадение, ставлю на удаление из избранного`);
          ticketsToUnfavorite.push(String(t.id));
        }
      } else if (!IGNORE_ESCALATION && !isMutedEscalation(t.id) && newLevel > 0 && !(prev.escalationLevel > 0)) {
        // Раньше срабатывало на КАЖДОЕ повышение уровня (1ч → 6ч → 24ч) — по сути спам по одному
        // и тому же тикету. Теперь — только один раз, при самом первом переходе в просрочку.
        // Дальше событие просто висит в ленте непрочитанным (это уже само по себе "важное" —
        // выделено цветом категории), а клик по нему (отметка прочитанным) убирает акцент.
        // Если тикет выйдет из просрочки и уйдёт в неё снова позже — сработает заново
        const ev = makeEvent(t, 'escalation', null);
        ev.isSelf = currentIsSelf || !!prev.wasSelf;
        newEvents.push(ev);
        pushedEventForThisTask = true;
      }

      // Код закрытия задачи появился (раньше не было) - форсируем обновление даже если основной
      // тип формально не поменялся, иначе бейдж "Задача закрыта, проверьте" рискует не появиться
      // вовремя. Если событие для этой задачи уже создано выше (например, вместе со сменой типа) -
      // не дублируем, просто убеждаемся, что кэш и так обновится. Плюс - раз это прямое
      // подтверждение из DOM (не гадание по отсутствию в API), сразу снимаем с избранного,
      // не дожидаясь ручного решения по бейджу
      if (t.closeCode && (!prev || prev.closeCode !== t.closeCode)) {
        cacheChanged = true;
        if (!pushedEventForThisTask) {
          const ev = makeEvent(t, 'status', prev ? prev.type : null);
          ev.isSelf = currentIsSelf || !!(prev && prev.wasSelf);
          newEvents.push(ev);
        }
        ticketsToUnfavorite.push(String(t.id));
      }

      if (!prev || prev.type !== currentType || prev.escalationLevel !== newLevel || prev.wasSelf !== currentIsSelf || (prev.closeCode || null) !== (t.closeCode || null)) {
        cacheChanged = true;
      }
      cache[cacheKey] = {
        type: currentType,
        escalationLevel: newLevel,
        wasSelf: currentIsSelf,
        closeCode: t.closeCode || null,
        updatedAt: Date.now(), // время последнего просмотра задачи — по нему работает чистка ниже
        source: 'dom'
      };
    });

    // Кэш состояний раньше рос бесконечно (по записи на каждое задание, которое когда-либо
    // видели). Записи, которые не обновлялись 30 дней, удаляем — тот же механизм, что в background.js
    const staleBefore = Date.now() - 30 * 24 * 60 * 60 * 1000;
    Object.keys(cache).forEach(k => {
      if (cache[k] && cache[k].updatedAt && cache[k].updatedAt < staleBefore) {
        delete cache[k];
        cacheChanged = true;
      }
    });

    // Ничего реально не поменялось — не пишем в storage и не дёргаем колбэк с "новыми" данными.
    // Лишняя запись в chrome.storage на каждый скан (даже без изменений) — реальная нагрузка:
    // она сама по себе не бесплатна, плюс триггерит storage.onChanged везде (полную перерисовку
    // ленты в том числе), хотя показывать нечего
    if (!newEvents.length && !cacheChanged) {
      return { after: () => callback([], log, data.unreadCount) };
    }

    const MAX_LOG = 300; // не даём журналу расти бесконечно
    // Журнал хранит только ТЕКУЩЕЕ состояние: по каждому тикету - одно последнее событие
    // (предыдущие записи по тому же тикету вытесняются новым переходом)
    let updatedLog = log;
    if (newEvents.length) {
      const seen = new Set();
      updatedLog = [...newEvents, ...log].filter(e => {
        const id = String(e.ticketId || '');
        if (!id) return true;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      }).slice(0, MAX_LOG);
    }
    const updatedUnread = updatedLog.filter(e => !e.read).length;

    return {
      set: { taskStateCache: cache, changeLog: updatedLog, unreadCount: updatedUnread },
      after: () => {
        callback(newEvents, updatedLog, updatedUnread);
        if (ticketsToUnfavorite.length) removeFromFavorites(ticketsToUnfavorite);
      }
    };
  });
}

function removeFromFavorites(ticketIds) {
  ttmUpdateFavorites(ticketIds, 'remove', (next, prev) => {
    if (next.length !== prev.length) {
      console.log('[TTM Content] ⭐ Автоматически убраны из избранного:', ticketIds);
      updateToolbarFavoriteIcon();
    }
  });
}

function showBrowserNotification(events) {
  if (!FEATURE_FLAGS.browserNotifications) return;
  if (Notification.permission !== 'granted') return;
  if (!events.length) return;

  let body;
  if (events.length === 1) {
    const ev = events[0];
    const text = ev.changeType === 'new' ? `Новая — ${ev.toStatus}`
      : ev.changeType === 'escalation' ? `Просрочка усиливается — ${ev.toStatus}`
      : `${ev.fromStatus} → ${ev.toStatus}`;
    body = `${ev.ticketId} — ${text}`;
  } else {
    body = `${events.length} изменений в мониторинге`;
  }

  try {
    new Notification('Уведомления ТТМ', { body });
  } catch (e) {
    console.error('[TTM Content] ❌ Ошибка уведомления:', e);
  }
}

function updateBadge(count) {
  const badge = document.getElementById('ttm-badge');
  if (!badge) return;
  badge.textContent = count > 0 ? String(count) : '0';
  badge.classList.toggle('active', count > 0);
}

// ---------- Отрисовка ленты изменений ----------

let showImportantOnly = false;
let hideReadOnly = true; // по умолчанию скрыто - полную историю (включая прочитанное) открывает кнопка 🙈
let lastRenderedEvents = [];

let selectedTickets = new Set(); // номера тикетов, выбранных для массового действия

// Ленту перерисовываем только когда панель реально открыта: журнал меняется на каждой
// проверке, и раньше КАЖДАЯ открытая вкладка ТТМ пересобирала невидимую ленту целиком.
// Закрыта — помечаем «устарело» и рисуем один раз при открытии
let feedDirty = false;
let feedPanelWatcher = null;
let feedWatchedPanel = null;

function renderChangeFeed(events) {
  lastRenderedEvents = events; // полный список — нужен, чтобы переключать фильтр без нового скана

  const content = document.getElementById('ttm-panel-content');
  if (!content) return;
  const panel = document.getElementById('ttm-float-panel');
  // Панель могли удалить и пересоздать: старый observer иначе держал бы отсоединённый узел
  // в памяти навсегда (замыкание), а новый так и не завёлся бы — проверяем при каждой перерисовке
  if (feedPanelWatcher && feedWatchedPanel !== panel) {
    feedPanelWatcher.disconnect();
    feedPanelWatcher = null;
    feedWatchedPanel = null;
  }
  if (panel && !feedPanelWatcher) {
    feedPanelWatcher = new MutationObserver(() => {
      if (!panel.isConnected) { // самостраховка: узел ушёл из документа — больше не наблюдаем
        feedPanelWatcher.disconnect();
        feedPanelWatcher = null;
        feedWatchedPanel = null;
        return;
      }
      if (feedDirty && panel.classList.contains('active')) renderChangeFeed(lastRenderedEvents);
    });
    feedPanelWatcher.observe(panel, { attributes: true, attributeFilter: ['class'] });
    feedWatchedPanel = panel;
  }
  if (panel && !panel.classList.contains('active')) {
    feedDirty = true;
    return;
  }
  feedDirty = false;
  const prevScroll = content.scrollTop; // не сбрасываем прокрутку при каждом обновлении
  content.innerHTML = '';

  let visible = showImportantOnly ? events.filter(ev => ev.vip || ev.isCritical || ev.changeType === 'escalation') : events;
  if (hideReadOnly) visible = visible.filter(ev => !ev.read);

  if (!visible.length) {
    let msg = '📭 Изменений пока нет';
    if (hideReadOnly && showImportantOnly) msg = '🙈⭐ Непрочитанных важных нет';
    else if (hideReadOnly) msg = '🙈 Непрочитанного не осталось';
    else if (showImportantOnly) msg = '⭐ Важных изменений пока нет';
    content.innerHTML = `<div class="ttm-empty">${msg}</div>`;
    return;
  }

  // Группируем по тикету — так переходы одного тикета видны вместе как история,
  // а не вперемешку с чужими тикетами. Порядок групп — по свежести (events уже newest-first),
  // порядок событий ВНУТРИ группы — тоже новые сверху, старые снизу
  const groups = new Map();
  visible.forEach(ev => {
    if (!groups.has(ev.ticketId)) groups.set(ev.ticketId, []);
    groups.get(ev.ticketId).push(ev);
  });

  // Тикеты, которых больше нет в ленте (например, журнал очистили) — снимаем из выбора
  selectedTickets.forEach(id => { if (!groups.has(id)) selectedTickets.delete(id); });

  if (selectedTickets.size > 0) {
    content.appendChild(buildBulkActionBar());
  }

  // Тикеты с активным OLA-таймером (виден только у некоторых статусов) — наверх ленты,
  // независимо от того, когда пришло само событие. Между собой держат обычный порядок по свежести
  const groupEntries = Array.from(groups.entries());
  groupEntries.sort((a, b) => {
    const aHasOla = !!a[1][0].olaTimer;
    const bHasOla = !!b[1][0].olaTimer;
    if (aHasOla === bHasOla) return 0; // оба (не)срочные - не трогаем их взаимный порядок
    return aHasOla ? -1 : 1;
  });

  const frag = document.createDocumentFragment();
  groupEntries.forEach(([ticketId, groupEvents]) => {
    frag.appendChild(buildTicketGroup(ticketId, groupEvents));
  });
  content.appendChild(frag);
  content.scrollTop = prevScroll;
}

function buildBulkActionBar() {
  const bar = document.createElement('div');
  bar.id = 'ttm-bulk-bar';
  bar.className = 'ttm-bulk-bar';
  bar.innerHTML = `
    <span class="ttm-bulk-count">Выбрано: ${selectedTickets.size}</span>
    <button class="ttm-bulk-btn" id="ttm-bulk-read" title="Отметить все выбранные тикеты прочитанными">✓ Прочитано</button>
    <button class="ttm-bulk-btn" id="ttm-bulk-unfav" title="Убрать все выбранные тикеты из избранного">☆ Убрать из избранного</button>
    <button class="ttm-bulk-btn ttm-bulk-cancel" id="ttm-bulk-cancel" title="Снять выделение">✕</button>
  `;
  bar.querySelector('#ttm-bulk-read').addEventListener('click', bulkMarkRead);
  bar.querySelector('#ttm-bulk-unfav').addEventListener('click', bulkRemoveFavorites);
  bar.querySelector('#ttm-bulk-cancel').addEventListener('click', () => {
    selectedTickets.clear();
    renderChangeFeed(lastRenderedEvents);
  });
  return bar;
}

// Точечное обновление панели массовых действий — без полной перерисовки ленты,
// чтобы не сбрасывать скролл при каждом клике по чекбоксу
function updateBulkBar() {
  const content = document.getElementById('ttm-panel-content');
  if (!content) return;
  let bar = document.getElementById('ttm-bulk-bar');

  if (selectedTickets.size === 0) {
    if (bar) bar.remove();
    return;
  }

  if (!bar) {
    bar = buildBulkActionBar();
    content.insertBefore(bar, content.firstChild);
  } else {
    bar.querySelector('.ttm-bulk-count').textContent = `Выбрано: ${selectedTickets.size}`;
  }
}

function bulkMarkRead() {
  const ids = Array.from(selectedTickets);
  ttmLockedUpdate({ changeLog: [] }, (data) => {
    const updated = (data.changeLog || []).map(ev => ids.includes(String(ev.ticketId)) ? { ...ev, read: true } : ev);
    return {
      set: { changeLog: updated, unreadCount: updated.filter(ev => !ev.read).length },
      after: () => selectedTickets.clear() // ленту перерисует storage.onChanged
    };
  });
}

function bulkRemoveFavorites() {
  const ids = Array.from(selectedTickets);
  ttmUpdateFavorites(ids, 'remove', () => {
    selectedTickets.clear();
    updateToolbarFavoriteIcon();
    renderChangeFeed(lastRenderedEvents); // звёздочки в шапках групп надо перерисовать сразу
  });
}

// Цвета типов задания — точные значения из встроенного <style> самого ТТМ (body.hl-enabled .hl-*)
// "Диагностика" сюда не входит: у неё нет статичного цвета, только класс blink5 (анимация мигания)
const TYPE_COLORS = {
  'Решение': '#ff657c',                     // hl-pink
  'Решение ГП/ПР Аргус': '#ff657c',         // hl-pink
  'Решение сетевого ТТ': '#ff657c',         // hl-pink
  'Ожидание': '#ff845c',                    // hl-orange
  'Ожидание ГП/ПР': '#ff845c',              // hl-orange
  'Ожидание оценки LP': '#9b61f1',          // hl-purple
  'Ожидание провайдера': '#1db743',         // hl-green
  'Провайдер': '#1db743',                   // hl-green
  'Ожидание решения в СТП': '#87ceeb',      // hl-skyblue
  'Автоподтверждение клиентом': '#00b899',  // hl-teal
  'Подтверждение клиентом': '#00b899',      // hl-teal
  'Проверка': '#ff8b34'                     // hl-lightorange
};
const DEFAULT_TYPE_COLOR = '#5b8def';

function colorForType(typeName) {
  if (!typeName) return null; // неизвестно — не подсвечиваем цветом типа, честно нейтрально
  const clean = String(typeName).trim();
  if (TYPE_COLORS[clean]) return TYPE_COLORS[clean];
  const lower = clean.toLowerCase();
  const foundKey = Object.keys(TYPE_COLORS).find(k => k.toLowerCase() === lower);
  if (foundKey) return TYPE_COLORS[foundKey];
  // Значения "В очереди"/"В работе" — это старый формат записей (до перехода на тип),
  // либо совсем незнакомый тип. И то, и другое — не считаем "реальным" цветом ТТМ
  // "Диагностика" — известный тип, но у него нет статичного цвета (только анимация blink5),
  // а "В очереди"/"В работе" — старый формат до перехода на тип. Оба случая — честно нейтрально
  if (['в очереди', 'в работе', 'нет статуса', 'нет типа', 'диагностика'].includes(lower)) return null;
  return DEFAULT_TYPE_COLOR;
}

function hexToRgba(hex, alpha) {
  const clean = (hex || '#5b8def').replace('#', '');
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Явное разделение по категории события — не полагаемся только на мелкую иконку внутри текста
const CATEGORY_LABELS = {
  new: { text: 'НОВАЯ', icon: '🆕', color: '#5aa977' },
  status: { text: 'ПЕРЕХОД', icon: '🔁', color: '#2e76fa' },
  escalation: { text: 'ПРОСРОЧКА', icon: '⏰', color: '#d46060' }
};

function buildTicketGroup(ticketId, events) {
  // events здесь идут новые сверху, старые снизу (как и вся остальная лента)
  const group = document.createElement('div');
  group.className = 'ttm-ticket-group';

  const latestEv = events[0];
  group.style.borderLeftColor = ttmSafeColor(latestEv.markerColor) || colorForType(latestEv.toStatus) || '#5a5a5a';

  const badge = latestEv.vip ? '<span class="ttm-badge-vip">VIP</span>' : (latestEv.isCritical ? '<span class="ttm-badge-critical">⚠</span>' : '');
  const olaBadge = latestEv.olaTimer ? `<span class="ttm-badge-ola" title="OLA — снимок на момент последней проверки (${ttmEsc(latestEv.timestamp)}), не тикает в реальном времени">⏱ ${ttmEsc(latestEv.olaTimer)}</span>` : '';
  const orgBadge = latestEv.organization ? `<span class="ttm-badge-org" title="Подразделение">${ttmEsc(latestEv.organization)}</span>` : '';
  const countLabel = events.length > 1 ? `<span class="ttm-group-count">${events.length} изменений</span>` : '';
  const isFav = isFavoriteTicket(ticketId);
  const isMuted = isMutedEscalation(ticketId);
  const isSelected = selectedTickets.has(String(ticketId));

  // Тикет в избранном проверяется на КАЖДОМ цикле (и фоновом API-опросе, и скане страницы),
  // даже если ничего не поменялось - это просто не создаёт новую запись в журнале (иначе был
  // бы спам). Раз мы знаем время последней проверки вообще (LAST_CHECK_TIME) и знаем, когда
  // именно случилось последнее СОБЫТИЕ по этому тикету (latestEv.capturedAt) - можем честно
  // показать "проверено, без изменений", а не оставлять пользователя гадать, работает ли скан
  const verifiedBadge = (isFav && LAST_CHECK_TIME && latestEv.capturedAt && LAST_CHECK_TIME > latestEv.capturedAt)
    ? `<span class="ttm-badge-verified" title="Тикет проверен после этого события — новых изменений не найдено">✓ Проверено, без изменений</span>`
    : '';

  // Два источника одного и того же сигнала: прямой (видели код закрытия конкретной подзадачи
  // в DOM — надёжно, но только пока страница тикета открыта) и косвенный (тикет давно не
  // появляется в ответе фонового API — вероятно, все его подзадачи закрылись, но это только
  // предположение). Текст одинаковый для простоты, подсказка при наведении объясняет источник
  const closedByDom = latestEv.closeCode;
  const closedByApiMiss = isFav && STALE_API_TICKETS.has(String(ticketId));
  const staleBadge = closedByDom
    ? `<span class="ttm-badge-stale" title="Код закрытия задачи: «${ttmEsc(closedByDom)}»">⚠ Задача закрыта, проверьте</span>`
    : closedByApiMiss
      ? `<span class="ttm-badge-stale" title="Тикет давно не появляется в ответе фонового API — вероятно, все его задачи закрылись, но это предположение, не подтверждено напрямую">⚠ Задача закрыта, проверьте</span>`
      : '';

  const header = document.createElement('div');
  header.className = 'ttm-group-header';
  header.innerHTML = `
    <input type="checkbox" class="ttm-group-select" ${isSelected ? 'checked' : ''} title="Выбрать для массового действия">
    <span class="ttm-group-star ${isFav ? 'active' : ''}" title="${isFav ? 'Убрать из избранного' : 'Добавить в избранное'}">${isFav ? '⭐' : '☆'}</span>
    <span class="ttm-group-mute ${isMuted ? 'active' : ''}" title="${isMuted ? 'Просрочка приглушена — нажми, чтобы включить обратно' : 'Приглушить просрочку для этого тикета'}">${isMuted ? '🔕' : '🔔'}</span>
    <a class="ttm-change-link" href="${ttmSafeUrl(latestEv.url)}" target="_blank">${ttmEsc(ticketId)}</a>
    ${countLabel}
    ${badge}
    ${orgBadge}
    ${olaBadge}
    ${verifiedBadge}
    ${staleBadge}
    <span class="ttm-change-time">${ttmEsc(latestEv.timestamp)}</span>
  `;
  header.querySelector('.ttm-group-select').addEventListener('click', (e) => e.stopPropagation());
  header.querySelector('.ttm-group-select').addEventListener('change', (e) => {
    const id = String(ticketId);
    if (e.target.checked) selectedTickets.add(id);
    else selectedTickets.delete(id);
    updateBulkBar();
  });
  header.querySelector('a').addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openTicketTab(latestEv.url);
  });
  header.querySelector('.ttm-group-star').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleFavoriteFromFeed(ticketId, header.querySelector('.ttm-group-star'));
  });
  header.querySelector('.ttm-group-mute').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMuteFromFeed(ticketId, header.querySelector('.ttm-group-mute'));
  });
  header.addEventListener('click', (e) => {
    if (e.target.closest('a, .ttm-group-star, .ttm-group-mute, .ttm-group-select')) return;
    openTicketTab(latestEv.url);
  });
  group.appendChild(header);

  const timeline = document.createElement('div');
  timeline.className = 'ttm-group-timeline';
  events.forEach(ev => timeline.appendChild(buildTimelineItem(ev)));
  group.appendChild(timeline);

  return group;
}

function toggleFavoriteFromFeed(ticketId, starEl) {
  ttmUpdateFavorites(ticketId, 'toggle', (next) => {
    const nowFav = next.includes(String(ticketId));
    if (starEl) {
      starEl.textContent = nowFav ? '⭐' : '☆';
      starEl.classList.toggle('active', nowFav);
      starEl.title = nowFav ? 'Убрать из избранного' : 'Добавить в избранное';
    }
    updateToolbarFavoriteIcon(); // если сейчас открыта страница этого же тикета — синхронизируем
  });
}

function toggleMuteFromFeed(ticketId, muteEl) {
  chrome.storage.local.get({ mutedEscalationTickets: [] }, (data) => {
    const list = (data.mutedEscalationTickets || []).map(String);
    const idx = list.indexOf(String(ticketId));
    const nowMuted = idx === -1;
    if (idx > -1) {
      list.splice(idx, 1);
    } else {
      list.push(String(ticketId));
    }
    chrome.storage.local.set({ mutedEscalationTickets: list }, () => {
      if (muteEl) {
        muteEl.textContent = nowMuted ? '🔕' : '🔔';
        muteEl.classList.toggle('active', nowMuted);
        muteEl.title = nowMuted ? 'Просрочка приглушена — нажми, чтобы включить обратно' : 'Приглушить просрочку для этого тикета';
      }
      updateToolbarMuteIcon();
    });
  });
}

function buildTimelineItem(ev) {
  const item = document.createElement('div');
  item.className = 'ttm-timeline-item' + (ev.read ? ' ttm-read' : ' ttm-unread');

  const cat = CATEGORY_LABELS[ev.changeType] || CATEGORY_LABELS.status;
  const categoryChip = `<span class="ttm-change-category" style="color:${cat.color};border-color:${cat.color};background:${hexToRgba(cat.color, 0.15)}">${cat.icon} ${cat.text}</span>`;

  // Подсвечиваем сам текст типа его цветом (как в самом ТТМ — там это цвет текста, а не фон/рамка)
  const toColor = ttmSafeColor(ev.markerColor) || colorForType(ev.toStatus);
  const toSpan = `<span${toColor ? ` style="color:${toColor};font-weight:600"` : ''}>${ttmEsc(ev.toStatus)}</span>`;

  let changeText;
  if (ev.changeType === 'new' || ev.changeType === 'escalation') {
    changeText = toSpan;
  } else {
    const fromColor = colorForType(ev.fromStatus);
    const fromSpan = `<span${fromColor ? ` style="color:${fromColor};font-weight:600"` : ''}>${ttmEsc(ev.fromStatus)}</span>`;
    changeText = `${fromSpan} → ${toSpan}`;
  }

  const readIcon = ev.read ? '✓' : '○';

  item.innerHTML = `
    <div class="ttm-timeline-dot" style="background:${cat.color}"></div>
    <div class="ttm-timeline-body">
      <div class="ttm-timeline-top">
        ${categoryChip}
        <span class="ttm-change-time">${ttmEsc(ev.timestamp)}</span>
      </div>
      <div class="ttm-change-text">
        <span class="ttm-read-dot">${readIcon}</span>${changeText}${ev.client ? ' · ' + ttmEsc(ev.client) : ''}
      </div>
    </div>
  `;

  // Вся строка целиком (кроме номера тикета в шапке группы — тот отдельно открывает тикет) —
  // клик в любом месте переключает прочитано/непрочитано
  item.title = ev.read ? 'Отметить непрочитанным' : 'Отметить прочитанным';
  item.addEventListener('click', (e) => {
    e.stopPropagation();
    markEventRead(ev.logId, !ev.read);
  });

  return item;
}

// ---------- Общий запуск сканирования (определяет режим страницы сам) ----------

async function runScan(userInitiated) {
  if (scanInProgress) {
    console.log('[TTM Content] ⏭️ Сканирование уже идёт, пропуск');
    return;
  }
  scanInProgress = true;

  try {
    let tasks;

    if (isTaskListPage()) {
      if (userInitiated) {
        // Полное сканирование с автолистанием пагинатора — только по явному действию пользователя
        // (кнопка "Обновить"), чтобы не перебивать человека, который сам листает страницы
        console.log('[TTM Content] 🔎 Обнаружен реестр "Задания" — сканируем все страницы пагинатора...');
        const tableResult = await scanAllTablePages();
        if (tableResult.notLoaded) {
          console.log('[TTM Content] ⏳ Таблица ещё не прогрузилась, пропуск скана');
          scanInProgress = false;
          return;
        }
        tasks = tableResult.tasks;
      } else {
        // Пассивное сканирование: только то, что уже видно на текущей странице, без кликов по пагинации
        const { results, totalRows } = scanTableRows();
        if (totalRows === 0) {
          console.log('[TTM Content] ⏳ Таблица ещё не прогрузилась, пропуск скана');
          scanInProgress = false;
          return;
        }
        tasks = results;
      }
    } else if (isTicketDetailPage()) {
      const result = scanTicketCards();
      if (result.notLoaded) {
        console.log('[TTM Content] ⏳ Страница тикета ещё не прогрузилась, пропуск скана');
        scanInProgress = false;
        return;
      }
      tasks = result.tasks;
    } else {
      scanInProgress = false;
      return; // страница не поддерживается — ничего не делаем
    }

    diffAndLog(tasks, (newEvents, updatedLog, unreadCount) => {
      if (newEvents.length) renderChangeFeed(updatedLog); // без новых событий лента и так актуальна - не дёргаем DOM зря
      updateBadge(unreadCount);
      markUpdatedNow();

      if (newEvents.length) {
        // Свои же изменения (исполнитель = сам куратор) — в журнал попадают, но без звука/уведомления.
        // Звук и системное уведомление централизованно ведёт background.js (единая дедупликация,
        // тихие часы, 1 уведомление и 1 звук на одной вкладке — без дублей и эха!)
        const notifyEvents = isReadyToNotify ? newEvents.filter(e => !e.isSelf) : [];

        try {
          chrome.runtime.sendMessage({ action: 'dataUpdated', events: notifyEvents }).catch(() => {});
        } catch (e) {
          console.warn('[TTM Content] ⚠️ Не удалось отправить сообщение в background:', e.message);
        }
      }

      scanInProgress = false;
    });
  } catch (err) {
    console.error('[TTM Content] ❌ Ошибка сканирования:', err);
    scanInProgress = false;
  }
}

// ============ Автопереключение на "Выбрать из письма" при перетаскивании файла ============
// В модалке "Создание контакта" по умолчанию всегда открыта вкладка "Создать контакт".
// Если пользователь тащит файл письма над страницей — сразу переключаем на вкладку
// "Выбрать из письма", чтобы файл сразу падал в нужную зону, без ручного клика.
// Только на самом ТТМ — на посторонних сайтах эти элементы всё равно не найдутся,
// но незачем вешать глобальные drag-слушатели там, где они заведомо бесполезны

if (isTtmSite()) {
  let dragTabSwitchInProgress = false;
  let dragTabSwitchResetTimer = null;
  let dragAddContactClicked = false;
  let dragAddContactResetTimer = null;

  document.addEventListener('dragenter', (e) => {
    if (!e.isTrusted || !e.dataTransfer) return; // наши же имитации перетаскивания не в счёт
    const types = e.dataTransfer.types ? Array.from(e.dataTransfer.types) : [];
    if (!types.includes('Files')) return; // тащат не файл — не наш случай
    // Открыто наше окно (например, закрытие по почте с выбором письма) — файл тащат в него,
    // автоклики по странице под ним не нужны
    if (document.getElementById('ttm-macro-backdrop')) return;

    // Файл над блоком задания (со скрепкой) — это «прикрепить к заданию», обрабатывается
    // в dragover/drop ниже; «Добавить контакт» при этом не трогаем
    if (FEATURE_FLAGS.dragAttachFile && ttmDropCardAt(e.target)) return;

    if (!FEATURE_FLAGS.dragContactEmail) return;

    const createToggle = document.querySelector('[data-qa-id="contact-action-create-contact-toggle-btn"]');
    const parseToggleBtn = document.querySelector('[data-qa-id="contact-action-parse-attachment-contact-toggle-btn"] button');

    // Модалка создания контакта ещё не открыта — если на странице сейчас вообще есть
    // кнопка "Добавить" (шаг "Контактная информация"), сразу её нажимаем — не нужно
    // прицельно наводить файл именно на неё, достаточно начать перетаскивание где угодно
    if (!createToggle || !parseToggleBtn) {
      if (dragAddContactClicked) return;
      const addContactBtn = document.querySelector('[data-qa-id="ticket-contacts-add-contact-btn"]');
      if (!addContactBtn) return;

      dragAddContactClicked = true;
      addContactBtn.click();
      console.log('[TTM Content] 📎 Автоклик по "Добавить" — открываем форму создания контакта (файл перетаскивается на страницу)');

      clearTimeout(dragAddContactResetTimer);
      dragAddContactResetTimer = setTimeout(() => { dragAddContactClicked = false; }, 4000);
      return; // на следующий dragenter (модалка уже откроется) сработает переключение таба ниже
    }

    if (dragTabSwitchInProgress) return;

    const isCreateActive = createToggle.classList.contains('mat-button-toggle-checked');
    if (!isCreateActive) return; // уже не на вкладке "Создать контакт" — ничего делать не нужно

    dragTabSwitchInProgress = true;
    parseToggleBtn.click();
    console.log('[TTM Content] 📎 Автопереключение на вкладку "Выбрать из письма" (перетаскивается файл)');

    clearTimeout(dragTabSwitchResetTimer);
    dragTabSwitchResetTimer = setTimeout(() => { dragTabSwitchInProgress = false; }, 4000);
  }, true);

  ['drop', 'dragend'].forEach(evt => {
    document.addEventListener(evt, () => {
      dragTabSwitchInProgress = false;
      dragAddContactClicked = false;
      clearTimeout(dragTabSwitchResetTimer);
      clearTimeout(dragAddContactResetTimer);
    }, true);
  });

  // ---- Бросить файл на блок задания → прикрепить к этому заданию ----
  // Раньше надо было попасть файлом точно в скрепку, и она просто нажималась (дальше — руками).
  // Теперь весь блок — зона приёма: подсвечивается рамкой, а после отпускания файл
  // прикрепляется тем же путём, что и в «Закрыть по почте» (с нажатием «Загрузить»)
  document.addEventListener('dragover', (e) => {
    if (!FEATURE_FLAGS.dragAttachFile || !e.isTrusted || !e.dataTransfer) return;
    if (!Array.from(e.dataTransfer.types || []).includes('Files')) return;
    if (document.getElementById('ttm-macro-backdrop')) return;
    const card = ttmDropCardAt(e.target);
    if (!card) { ttmDropHighlight(null); return; }
    e.preventDefault(); // без этого браузер не даст «бросить» сюда
    e.dataTransfer.dropEffect = 'copy';
    ttmDropHighlight(card);
  }, true);

  document.addEventListener('dragleave', (e) => {
    // ушли курсором за пределы окна
    if (!e.relatedTarget) ttmDropHighlight(null);
  }, true);

  document.addEventListener('drop', (e) => {
    if (!e.isTrusted) return; // наши же имитации перетаскивания внутри прикрепления
    ttmDropHighlight(null);
    if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
    // Регистрация по почте: письмо, брошенное на странице «Создание ТТ», — последний ответ
    // без форматирования идёт в комментарий регистрации (туда же, куда «Заполнить Звонок»).
    // Форма регистрации может быть в iframe со своим URL — узнаём её и по полю комментария.
    // Сам файл при этом принимает ТТМ (контакты из письма) — событие не перехватываем
    const regHere = /createticket/i.test(location.hash || location.href)
      || document.querySelector('quill-editor[data-qa-id="petition-reason-close-comment-input"]');
    if (FEATURE_FLAGS.letterTextAutoFill && regHere) {
      const letter = Array.from(e.dataTransfer.files).find(f => /\.(msg|eml)$/i.test(f.name || ''));
      if (letter) ttmRegFillLetterText(letter);
    }
    // Бросок в зону «Выбрать из письма» модалки «Создание контакта»: файл принимает сам ТТМ,
    // мы лишь ждём таблицу контактов и отмечаем всех, кроме rt.ru (с сообщением, если не вышло).
    // Модалку узнаём по переключателю вкладок ИЛИ по заголовку — на регистрации разметка может отличаться
    const zone = e.target.closest && e.target.closest('[data-qa-id="drop-file-area"]');
    const zoneDialog = zone && zone.closest('mat-dialog-container, [role="dialog"]');
    const zoneTitle = zoneDialog && ((zoneDialog.querySelector('h1, [mat-dialog-title]') || zoneDialog.firstElementChild || {}).textContent || '');
    if (zoneDialog && (zoneDialog.querySelector('[data-qa-id="contact-action-parse-attachment-contact-toggle-btn"]') || /создание\s+контакта/i.test(zoneTitle))) {
      if (Array.from(e.dataTransfer.files).some(f => /\.(msg|eml)$/i.test(f.name))) ttmAutoSelectFileContacts(true);
      return; // не мешаем ТТМ принять файл
    }
    if (!FEATURE_FLAGS.dragAttachFile) return;
    if (document.getElementById('ttm-macro-backdrop')) return;
    const card = ttmDropCardAt(e.target);
    if (!card) return;
    // забираем бросок себе: иначе редактор комментария вставит картинку прямо в текст,
    // а браузер может открыть файл вместо страницы
    e.preventDefault();
    e.stopPropagation();
    const files = Array.from(e.dataTransfer.files);
    ttmAttachDroppedFiles(card, files);
  }, true);

  document.addEventListener('dragend', () => ttmDropHighlight(null), true);
}

// Блок задания под курсором, к которому можно прикрепить файл: со скрепкой либо непринятый
// (кнопка «ПРИНЯТЬ В РАБОТУ») — у непринятого скрепки нет, файл кладётся через ⋮ → «Добавить комментарий»
function ttmDropCardAt(target) {
  const card = target && target.closest && target.closest('.task-card');
  if (!card) return null;
  if (card.querySelector('[data-qa-id*="attach-file-btn"]')) return card;
  if (card.querySelector('[data-qa-id$="-pick-up-btn"]')) return card;
  return null;
}

// Непринятое задание: скрепки ещё нет, есть только «ПРИНЯТЬ В РАБОТУ». Само принятие не жмём —
// файл идёт в форму «Добавить комментарий» из меню «три точки», без нажатия подтверждающих кнопок
function ttmCardIsUnaccepted(card) {
  return !card.querySelector('[data-qa-id*="attach-file-btn"]') && !!card.querySelector('[data-qa-id$="-pick-up-btn"]');
}

let ttmDropHighlightEl = null;
let ttmDropHighlightCard = null;
function ttmDropHighlight(card) {
  if (!card) {
    if (ttmDropHighlightEl) ttmDropHighlightEl.style.display = 'none';
    ttmDropHighlightCard = null;
    return;
  }
  if (!ttmDropHighlightEl) {
    ttmDropHighlightEl = document.createElement('div');
    ttmDropHighlightEl.id = 'ttm-drop-highlight';
    ttmDropHighlightEl.style.cssText = 'position:fixed;z-index:999998;pointer-events:none;border:2px dashed #5b8def;border-radius:8px;background:rgba(91,141,239,0.10);display:none;align-items:center;justify-content:center;';
    ttmDropHighlightEl.innerHTML = '<div style="background:#1f2329;color:#e6e8eb;border:1px solid rgba(91,141,239,0.6);border-radius:8px;padding:8px 14px;font:600 13px/1.4 \'Segoe UI\',Roboto,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,0.35)"></div>';
    document.body.appendChild(ttmDropHighlightEl);
  }
  const r = card.getBoundingClientRect();
  const unaccepted = ttmCardIsUnaccepted(card);
  Object.assign(ttmDropHighlightEl.style, {
    display: 'flex', left: r.left + 'px', top: Math.max(0, r.top) + 'px', width: r.width + 'px', height: Math.min(r.height, window.innerHeight - Math.max(0, r.top)) + 'px',
    borderColor: unaccepted ? '#d4b062' : '#5b8def',
    background: unaccepted ? 'rgba(212,176,98,0.10)' : 'rgba(91,141,239,0.10)'
  });
  if (ttmDropHighlightCard !== card) {
    ttmDropHighlightCard = card;
    const qa = card.getAttribute('data-qa-id') || '';
    const m = qa.match(/ticket-(\d+)-tasks-(\d+)-(\d+)/);
    const head = card.querySelector('[data-qa-id$="-header-type-name"]');
    const what = [m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '', head ? head.textContent.trim() : ''].filter(Boolean).join(' · ');
    ttmDropHighlightEl.firstChild.textContent = unaccepted
      ? `📎 Отпустите — открою «Добавить комментарий» и положу файл, кнопки не жму${what ? ' ' + what : ''}`
      : `📎 Отпустите — прикреплю к заданию${what ? ' ' + what : ''}`;
  }
}

async function ttmAttachDroppedFiles(card, files) {
  const names = files.map(f => f.name).join(', ');
  try {
    // Письмо на задачу «Ожидание провайдера» → окно ОПМ (комментарий + письмо, без закрытия)
    const letterFile = files.find(f => /\.(msg|eml)$/i.test(f.name || ''));
    if (letterFile && FEATURE_FLAGS.opmDialog && ttmCardIsWaitingProvider(card)) {
      return await ttmMacroOpmDialog(card, files);
    }
    if (ttmCardIsUnaccepted(card)) return await ttmAttachViaCommentMenu(card, files);
    ttmMacroToast(`📎 Прикрепляю: ${names}…`, false, 4000);
    const ok = await ttmMacroAttachFilesToCard(card, files);
    ttmMacroToast(ok
      ? `✅ Прикреплено к заданию: ${names}`
      : `⚠️ Не удалось подтвердить прикрепление «${names}». Проверь вложения в блоке задания`, !ok, ok ? 5000 : 9000);
    return ok;
  } catch (e) {
    // неожиданная ошибка не должна молча обрывать сценарий — показываем причину
    console.error('[TTM Content] 📎 ошибка прикрепления:', e);
    ttmMacroToast(`⚠️ Ошибка прикрепления «${names}»: ${e.message}. Прикрепи вручную`, true, 10000);
    return false;
  }
}

// Страховка жёсткого запрета пользователя: «ПРИНЯТЬ В РАБОТУ» нельзя нажимать НИКОГДА.
// Все клики сценария непринятого задания идут только через эту обёртку
function ttmClickNotPickup(el) {
  if (!el) return false;
  const btn = el.closest('button, [role="button"], [role="menuitem"], .mat-menu-item') || el;
  if (/pick-up-btn/.test(btn.getAttribute('data-qa-id') || '') || /принять\s+в\s+работу/i.test(btn.textContent || '')) {
    console.warn('[TTM Content] 📎 клик заблокирован: это кнопка принятия в работу', btn);
    return false;
  }
  el.click();
  return true;
}

// Скрепка внутри формы/карточки: по qa-id или по иконке attach_file
function ttmFindAttachClip(root) {
  if (!root) return null;
  const byQa = root.querySelector('[data-qa-id*="attach-file-btn"]');
  if (byQa) return byQa;
  const icon = Array.from(root.querySelectorAll('mat-icon')).find(i => ttmElVisible(i) && /attach_file|attachment/.test(i.textContent || ''));
  return icon ? (icon.closest('button') || icon) : null;
}

// Поиск поля файла формы комментария. Снимки «до» (inputsBefore/dialogsBefore) обязаны быть
// сделаны ДО клика по пункту меню: Angular Material создаёт DOM диалога синхронно внутри клика,
// и снимок после клика уже содержит новый диалог с его input — поиск «нового» поля тогда
// ничего не находил (первый бросок не срабатывал, со второго — да). Дополнительно ищем
// уже существующий диалог «Добавить комментарий» по заголовку — для повторного броска
function ttmFindCommentForm(liveCard, inputsBefore, dialogsBefore) {
  const c = liveCard();
  const dialogs = Array.from(document.querySelectorAll('mat-dialog-container, [role="dialog"]'));
  const newDialog = dialogs.find(d => !dialogsBefore.has(d)) || null;
  const commentDialog = dialogs.find(d => {
    const titleEl = d.querySelector('h1, [mat-dialog-title]') || d.firstElementChild;
    return /добавить\s+комментарий/i.test((titleEl && titleEl.textContent) || '') &&
      (d.querySelector('input[type="file"]') || d.querySelector('[data-qa-id="drop-file-area"]'));
  }) || null;
  const dlg = newDialog || commentDialog;
  const fresh = Array.from(document.querySelectorAll('input[type="file"]')).find(i => !inputsBefore.has(i));
  if (fresh) return { input: fresh, scope: fresh.closest('mat-dialog-container, [role="dialog"]') || dlg || c, dialog: dlg };
  const inCard = c.querySelector('input[type="file"]');
  if (inCard) return { input: inCard, scope: c, dialog: dlg };
  const dlgInput = dlg && dlg.querySelector('input[type="file"]');
  if (dlgInput) return { input: dlgInput, scope: dlg, dialog: dlg };
  const clip = ttmFindAttachClip(c) || ttmFindAttachClip(dlg);
  if (clip) return { clip, scope: clip.closest('mat-dialog-container, [role="dialog"]') || c, dialog: dlg };
  if (dlg) {
    // сначала настоящая зона броска (ngfdrop слушает именно её), потом общие признаки
    const zone = dlg.querySelector('[data-qa-id="drop-file-area"], [ngfdrop], [class*="drop-zone"]')
      || dlg.querySelector('[class*="drop"], [class*="upload"], [class*="file"]');
    if (zone) return { zone, scope: dlg, dialog: dlg };
  }
  return null;
}

// Непринятое задание: ⋮ → «Добавить комментарий» → кладём файл в открывшуюся форму.
// «ПРИНЯТЬ В РАБОТУ», «Добавить», «Загрузить» и «ВЫПОЛНИТЬ» НЕ нажимаем: комментарий
// оператор пишет сам и сам подтверждает — файл просто ждёт его в форме
// commentText — если задан (окно ОПМ), вписываем его в комментарий формы вместо «+»
async function ttmAttachViaCommentMenu(card, files, commentText) {
  const names = files.map(f => f.name).join(', ');
  const menuBtn = card.querySelector('[data-qa-id="task-action-menu-open-btn"]');
  const clipBtn = card.querySelector('[data-qa-id*="attach-file-btn"]');
  if (!menuBtn && !clipBtn) {
    ttmMacroToast('⚠️ Не нашёл ни «три точки», ни скрепку в шапке задания — прикрепи файл вручную', true, 8000);
    return false;
  }
  ttmMacroToast(`📎 Открываю «Добавить комментарий» и кладу файл: ${names}…`, false, 4000);
  let item = null;
  if (menuBtn) {
    ttmClickNotPickup(menuBtn);
    item = await ttmMacroWaitFor(() => Array.from(document.querySelectorAll('.cdk-overlay-container .mat-menu-item, .cdk-overlay-container [role="menuitem"]'))
      .find(el => ttmElVisible(el) && /добавить\s+комментарий/i.test(el.textContent || '')), 4000);
  }

  // Снимок «до» — ДО клика, открывающего форму (диалог создаётся синхронно внутри клика);
  // карточку перечитываем по qa-id: Angular мог перерисовать её после клика
  const cardQa = card.getAttribute('data-qa-id') || '';
  const liveCard = () => (card.isConnected ? card : null)
    || (cardQa ? document.querySelector(`[data-qa-id="${cardQa}"]`) : null) || card;
  const inputsBefore = new Set(document.querySelectorAll('input[type="file"]'));
  const dialogsBefore = new Set(document.querySelectorAll('mat-dialog-container, [role="dialog"]'));
  if (item) ttmClickNotPickup(item);
  else if (clipBtn) ttmClickNotPickup(clipBtn); // принятое задание: форма комментария через скрепку
  else {
    ttmMacroToast('⚠️ В меню задания нет пункта «Добавить комментарий» — прикрепи файл вручную', true, 8000);
    return false;
  }

  // 15 с: при первом открытии ТТМ может догружать модуль формы (ленивая загрузка)
  const found = await ttmMacroWaitFor(() => ttmFindCommentForm(liveCard, inputsBefore, dialogsBefore), 15000);
  if (!found) {
    ttmMacroToast('⚠️ Форма комментария открылась без поля файла — прикрепи вручную', true, 8000);
    return false;
  }
  console.log('[TTM Content] 📎 форма комментария найдена:', found.input ? 'input' : found.clip ? 'скрепка' : 'зона');

  const baseNames = files.map(f => f.name.replace(/\.[^.]+$/, '')).filter(n => n.length >= 3);
  const nameVisible = () => {
    const roots = [liveCard(), document.querySelector('.cdk-overlay-container'), found.dialog];
    return roots.some(r => r && (files.some(f => (r.textContent || '').includes(f.name)) || baseNames.some(n => (r.textContent || '').includes(n))));
  };
  const waitName = (ms) => ttmMacroWaitFor(() => nameVisible() ? true : null, ms);
  // Angular мог ещё не привязать обработчик к только что созданному полю (первое открытие
  // формы) — событие теряется. Кладём файл и при отсутствии имени повторяем отправку
  const putAndWait = async (input) => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      ttmPutFilesIntoInput(input, files);
      if (await waitName(attempt === 1 ? 1500 : 1200)) return true;
      console.log('[TTM Content] 📎 имя файла не появилось — повторная отправка в поле, попытка', attempt + 1);
    }
    return false;
  };

  // «Прикрепить»/«Загрузить»/«Добавить»/«ВЫПОЛНИТЬ» НЕ жмём — успех = имя файла видно в форме
  let ok = false;
  const scope = found.scope || liveCard();

  if (found.input) {
    ok = await putAndWait(found.input);
    if (!ok) console.log('[TTM Content] 📎 поле файла в форме комментария не отреагировало — пробую скрепку формы');
  }

  // Поле не отреагировало (скрытое «служебное» поле) либо его не было — скрепка внутри формы:
  // клик → новый input или зона загрузки; в крайнем случае имитируем бросок на саму скрепку/зону
  if (!ok) {
    const clip = found.clip || ttmFindAttachClip(scope) || ttmFindAttachClip(liveCard()) || ttmFindAttachClip(found.dialog);
    if (clip) {
      const before = new Set(document.querySelectorAll('input[type="file"]')); // снимок ДО клика по скрепке
      if (ttmClickNotPickup(clip)) {
        const opened = await ttmMacroWaitFor(() => {
          const ni = Array.from(document.querySelectorAll('input[type="file"]')).find(i => !before.has(i));
          if (ni) return { input: ni };
          const dlg = found.dialog || clip.closest('mat-dialog-container, [role="dialog"]');
          const zone = dlg && (dlg.querySelector('[data-qa-id="drop-file-area"], [ngfdrop], [class*="drop-zone"]')
            || dlg.querySelector('[class*="drop"], [class*="upload"], [class*="file"]'));
          return zone ? { zone } : null;
        }, 4000);
        if (opened && opened.input) {
          ok = await putAndWait(opened.input);
        } else if (opened && opened.zone) {
          ttmSimulateFileDrop(opened.zone, files);
          ok = !!(await waitName(4000));
        } else {
          ttmSimulateFileDrop(clip, files);
          ok = !!(await waitName(4000));
        }
      }
    } else if (found.zone) {
      ttmSimulateFileDrop(found.zone, files);
      ok = !!(await waitName(4000));
    }
  }

  let plus = false;
  if (ok) {
    ttmAutoSelectFileContacts(); // письмо в форме → отметить контакты, кроме rt.ru
    if (commentText) {
      // окно ОПМ: текст комментария в редактор формы; «Добавить» жмёт оператор
      const root = found.dialog || scope;
      const ed = root && root.querySelector('.ql-editor');
      if (ed) ttmMacroFillQuill(ed, commentText);
      else {
        const ta = root && root.querySelector('textarea');
        if (ta) ttmMacroFillControl(ta, commentText);
      }
    } else {
      plus = ttmPlusIfEmptyComment(found.dialog || scope); // пустой комментарий → «+», чтобы «Добавить» стала активной
    }
  }
  ttmMacroToast(ok
    ? (commentText
      ? `📎 Письмо и комментарий в форме: ${names}. Проверь и нажми «Добавить» сам`
      : `📎 Файл в форме комментария: ${names}.${plus ? ' Комментарий был пуст — вписал «+».' : ''} Нажми «Добавить» сам`)
    : `⚠️ Не вижу файл в форме комментария: ${names}. Прикрепи вручную и подтверди сам`, !ok, ok ? 8000 : 10000);
  return ok;
}

// ============ СЛУШАТЕЛИ ============

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'refreshData') {
    if (IS_TOP_FRAME && !document.hidden) {
      createPanel();
      runScan();
    }
    sendResponse({ status: 'ok' });
  } else if (request.action === 'playSound') {
    // Играем звук ТОЛЬКО в главном окне (не во вложенных iframe) и сообщаем фону,
    // удалось ли реально проиграть (если AudioContext заблокирован, background попробует другую вкладку)
    let played = false;
    if (IS_TOP_FRAME && isReadyToNotify) {
      played = !!playAlertSound(!!request.urgent);
    }
    sendResponse({ status: 'ok', played });
  } else if (request.action === 'showQuickSearch') {
    sendResponse({ ok: IS_TOP_FRAME && isTtmSite() ? ttmToggleQuickSearch() : false });
  } else if (request.action === 'hotkey') {
    if (request.command === 'toggle-notif-panel') {
      createPanel(); // не пересоздаёт, если уже есть на странице
      const panel = document.getElementById('ttm-float-panel');
      if (panel) panel.classList.toggle('active');
    } else if (request.command === 'mark-all-read') {
      markAllRead();
    }
    sendResponse({ status: 'ok' });
  }
  return true;
});

// Данные могут обновиться и без участия этой вкладки (фоновый опрос API ТТМ) —
// подхватываем изменения журнала и обновляем панель вживую
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (!isTtmSite()) return; // на посторонних сайтах вся эта логика бессмысленна - не тратим время на каждый чих хранилища

  if (changes.changeLog) {
    const log = changes.changeLog.newValue || [];
    if (document.getElementById('ttm-panel-content')) {
      renderChangeFeed(log);
    }
  }

  if (changes.unreadCount) {
    updateBadge(changes.unreadCount.newValue || 0);
    updateToolbarBellBadge();
  }

  if (changes.lastUpdateTime) {
    renderLastUpdateLabel(changes.lastUpdateTime.newValue);
  }

  // "Моё имя" поменяли через попап — не влияет на то, что отслеживается, только на isSelf
  if (changes.curators) {
    const curators = changes.curators.newValue || [];
    MY_NAMES = curators.map(c => c.name).filter(Boolean);
    console.log('[TTM Content] ⚙️ "Моё имя" обновлено из настроек:', MY_NAMES);
  }

  if (changes.hiddenStatuses) {
    HIDDEN_STATUSES = changes.hiddenStatuses.newValue || ['запрос клиента'];
    console.log('[TTM Content] ⚙️ Список скрытых статусов обновлён:', HIDDEN_STATUSES);
    runScan(true);
  }

  if (changes.callLog && document.getElementById('ttm-calls-panel')) {
    const log = changes.callLog.newValue || [];
    callsRenderHistory(log);
    callsRenderAutocomplete(log);
  }

  // Свои причины и счётчики кликов могли поменяться в другой вкладке — список кнопок общий
  if (changes.callsCustomIssues || changes.callsIssueUse) {
    if (changes.callsCustomIssues) CALLS_ISSUE_CUSTOM = changes.callsCustomIssues.newValue || [];
    if (changes.callsIssueUse) CALLS_ISSUE_USE = changes.callsIssueUse.newValue || {};
    if (document.getElementById('ttm-calls-panel')) {
      callsRenderIssueChips();
      callsRenderIssueEditor();
      callsUpdateIssueSuggest();
    }
  }

  if (changes.favoriteTickets) {
    const favsTab = document.getElementById('cf-tab-favs');
    if (favsTab && favsTab.style.display !== 'none') callsRenderFavorites();
    FAVORITE_TICKETS = new Set((changes.favoriteTickets.newValue || []).map(String));
    console.log('[TTM Content] ⚙️ Список избранных тикетов обновлён:', FAVORITE_TICKETS);
    runScan(true);
    updateToolbarFavoriteIcon();
  }

  if (changes.staleApiTickets) {
    STALE_API_TICKETS = new Set((changes.staleApiTickets.newValue || []).map(String));
    renderChangeFeed(lastRenderedEvents); // перерисовываем, чтобы бейдж "возможно устарел" сразу появился/пропал
  }

  // Синхронизация черновика формы звонков между всеми открытыми вкладками ТТМ — раньше каждая
  // вкладка подгружала черновик только один раз при первом открытии панели, дальше жила своей
  // жизнью. Если печатать в одной вкладке, а потом открыть панель в другой (или она уже была
  // открыта, но пустая) - данные не совпадали. Теперь при изменении черновика ГДЕ УГОДНО все
  // остальные вкладки, где сейчас НЕ печатают в этой же форме, подтягивают свежие данные сразу.
  // Проверка на активный фокус внутри формы - чтобы не сбивать курсор и не перебивать ввод
  // в той вкладке, где человек прямо сейчас печатает
  if (changes.hotkeys) {
    HOTKEYS = ttmHotkeysFromStorage(changes.hotkeys.newValue || {});
  }

  if (changes.pendingQuickCall && changes.pendingQuickCall.newValue) {
    checkPendingQuickCall();
  }
  // «Понятно» нажали в другой вкладке — закрываем окно и здесь
  if (changes.whatsNew && changes.whatsNew.newValue && changes.whatsNew.newValue.seen) {
    const wn = document.getElementById('ttm-whatsnew');
    if (wn) wn.remove();
  }
  if (changes.pendingCmsSearch && changes.pendingCmsSearch.newValue) {
    checkPendingCmsSearch();
  }

  if (changes.callDraft) {
    const panel = document.getElementById('ttm-calls-panel');
    if (panel) {
      const activeEl = document.activeElement;
      const isTypingInThisForm = activeEl && activeEl.closest && activeEl.closest('#ttm-calls-panel');
      if (!isTypingInThisForm) {
        callsSetValues(changes.callDraft.newValue || {});
      }
    }
  }

  // Обновляем статистику вживую, но только если вкладка сейчас реально открыта и видна -
  // не пересчитываем зря на каждое изменение, если человек её всё равно не смотрит
  if (changes.callLog || changes.changeLog || changes.closedLog) {
    const statsTab = document.getElementById('cf-tab-stats');
    if (statsTab && statsTab.style.display !== 'none') {
      callsRenderStats();
    }
  }

  // Панель звонков открыта только в ОДНОЙ вкладке одновременно - как только где-то ещё её
  // открыли (владелец сменился на чужой ID), сворачиваем свою версию здесь, если она была открыта
  if (changes.callsPanelOwner) {
    const newOwner = changes.callsPanelOwner.newValue;
    const panel = document.getElementById('ttm-calls-panel');
    if (panel && panel.classList.contains('active') && newOwner !== CALLS_INSTANCE_ID) {
      panel.classList.remove('active');
    }
  }

  if (changes.autoUnfavoriteTypes) {
    AUTO_UNFAVORITE_TYPES = (changes.autoUnfavoriteTypes.newValue || []).map(t => t.toLowerCase());
    console.log('[TTM Content] ⚙️ Типы автоудаления из избранного обновлены:', AUTO_UNFAVORITE_TYPES);
  }

  if (changes.mutedEscalationTickets) {
    MUTED_ESCALATION_TICKETS = new Set((changes.mutedEscalationTickets.newValue || []).map(String));
    console.log('[TTM Content] ⚙️ Тикеты с приглушённой просрочкой обновлены:', MUTED_ESCALATION_TICKETS);
    updateToolbarMuteIcon();
  }

  if (changes.ignoreEscalation) {
    IGNORE_ESCALATION = !!changes.ignoreEscalation.newValue;
    console.log('[TTM Content] ⚙️ Игнорирование эскалации:', IGNORE_ESCALATION ? 'включено' : 'выключено');
  }

  if (changes.batchNotificationsEnabled) {
    BATCH_NOTIFICATIONS_ENABLED = !!changes.batchNotificationsEnabled.newValue;
    console.log('[TTM Content] ⚙️ Пакетный режим уведомлений:', BATCH_NOTIFICATIONS_ENABLED ? 'включён' : 'выключен');
  }

  if (changes.ignoreTransitionTypes) {
    IGNORE_TRANSITION_TYPES = changes.ignoreTransitionTypes.newValue || [];
    console.log('[TTM Content] ⚙️ Игнорируемые переходы в тип обновлены:', IGNORE_TRANSITION_TYPES);
  }

  if (changes.featureFlags) {
    applyFeatureFlags(changes.featureFlags.newValue);
    console.log('[TTM Content] ⚙️ Флаги функций обновлены:', FEATURE_FLAGS);
  }

  if (changes.soundVolume && typeof changes.soundVolume.newValue === 'number') {
    SOUND_VOLUME = Math.max(0.05, Math.min(1, changes.soundVolume.newValue));
  }
  if (changes.soundStyle && changes.soundStyle.newValue) {
    SOUND_STYLE = changes.soundStyle.newValue;
  }
  if (changes.autoCuratorName && typeof changes.autoCuratorName.newValue === 'string') {
    AUTO_CURATOR_NAME = changes.autoCuratorName.newValue.trim() || 'Панченко';
  }
  if (changes.autoCuratorUnit && typeof changes.autoCuratorUnit.newValue === 'string') {
    AUTO_CURATOR_UNIT = changes.autoCuratorUnit.newValue.trim() || 'НТП КЕУЗК';
  }
  if (changes.departurePhone && typeof changes.departurePhone.newValue === 'string') {
    DEPARTURE_PHONE = changes.departurePhone.newValue.trim() || '+7-800-181-18-44';
  }
  if (changes.departureExt && typeof changes.departureExt.newValue === 'string') {
    DEPARTURE_EXT = changes.departureExt.newValue.trim();
  }
  if (changes.departureCurator && typeof changes.departureCurator.newValue === 'string') {
    DEPARTURE_CURATOR = changes.departureCurator.newValue.trim();
  }
});

// ============ Авто-избранное для только что зарегистрированного тикета ============
// Клик по "ЗАРЕГИСТРИРОВАТЬ" / "ЗАРЕГИСТРИРОВАТЬ И ПРИНЯТЬ" сам по себе не даёт номер нового
// тикета — он появляется в URL только ПОСЛЕ того, как регистрация реально пройдёт и страница
// переключится на карточку нового тикета. Поэтому: запоминаем сам факт клика, а добавляем
// в избранное и запускаем проверку уже при следующей смене URL (hashchange)

let awaitingNewTicketRegistration = false;
let awaitingRegistrationResetTimer = null;

// Номер инцидента показывается в сайдбаре формы ("Номер инцидента" / значение под ним)
// ЕЩЁ ДО того, как реально нажали "Зарегистрировать" — самый надёжный источник, раз он
// уже есть на странице в момент клика, не нужно гадать, что будет происходить после
function getPreRegistrationIncidentNumber() {
  const items = document.querySelectorAll('mat-list-item, .mat-list-item');
  for (const item of items) {
    const label = item.querySelector('small, .mat-line');
    if (label && /номер инцидента/i.test(label.textContent || '')) {
      const valueEl = item.querySelector('p');
      const match = valueEl && (valueEl.textContent || '').match(/\d{8}/);
      if (match) return match[0];
    }
  }
  return null;
}

if (isTtmSite()) {
  document.addEventListener('click', (e) => {
    if (!FEATURE_FLAGS.autoFavoriteRegister) return;
    const btn = e.target.closest && e.target.closest(
      '[data-qa-id="complete-btn"], [data-qa-id="complete-and-assign-btn"]'
    );
    if (!btn) return;

    // Главный путь: номер уже виден на странице прямо сейчас — добавляем в избранное
    // немедленно, не дожидаясь ни смены URL, ни каких-либо уведомлений после регистрации
    const knownNumber = getPreRegistrationIncidentNumber();
    if (knownNumber) {
      addTicketToFavoritesAfterRegistration(knownNumber);
      return; // резервные пути ниже не нужны — уже сделали
    }

    // Резервный путь (на случай, если номер почему-то не нашли на странице заранее):
    // ждём смену URL или снекбар-уведомление после регистрации
    awaitingNewTicketRegistration = true;
    clearTimeout(awaitingRegistrationResetTimer);
    // Если за 15 секунд после клика URL так и не сменился (например, форма не прошла
    // валидацию и регистрация не состоялась) — не ждём вечно, сбрасываем ожидание
    awaitingRegistrationResetTimer = setTimeout(() => {
      awaitingNewTicketRegistration = false;
    }, 15000);
  }, true);
}

if (isTtmSite()) {
  window.addEventListener('hashchange', () => {
    lastContentRenderAt = Date.now();
    setTimeout(() => runScan(), 1000);
    setTimeout(syncAuthToken, 1500);
    setTimeout(() => { ensureFavoriteToolbarButton(); updateToolbarFavoriteIcon(); ensureMuteToolbarButton(); updateToolbarMuteIcon(); ensureToolbarBellButton(); updateToolbarBellBadge(); ensureToolbarCallButton(); ensureToolbarSettingsButton(); if (typeof ensureMrtgHelperBlocks === 'function') ensureMrtgHelperBlocks(); updateLiveStatusIndicator(); }, 1200);

    if (awaitingNewTicketRegistration) {
      awaitingNewTicketRegistration = false;
      clearTimeout(awaitingRegistrationResetTimer);

      const newTicketNumber = getTicketNumberFromUrl();
      if (newTicketNumber) addTicketToFavoritesAfterRegistration(newTicketNumber);
    }
  });
}

function addTicketToFavoritesAfterRegistration(ticketNumber) {
  ttmUpdateFavorites(ticketNumber, 'add', (next, prev) => {
    if (prev.includes(String(ticketNumber))) return;
    console.log('[TTM Content] ⭐ Новый тикет', ticketNumber, 'автоматически добавлен в избранное');
    updateToolbarFavoriteIcon();
    setTimeout(() => runScan(true), 1500); // даём странице дорендериться перед сканом
  });
}

// ============ Резервный (и более быстрый) путь: ловим номер тикета прямо из
// снекбар-уведомления Angular Material сразу после регистрации, не дожидаясь смены URL ============
// ПРИМЕЧАНИЕ: разметка самого уведомления не подтверждена реальным HTML — используется типовой
// селектор Angular Material (mat-snack-bar). Если не сработает, нужно прислать разметку уведомления
function checkRegistrationSnackbar(mutations) {
  if (!FEATURE_FLAGS.autoFavoriteRegister) return;
  if (!awaitingNewTicketRegistration) return;

  for (const mutation of mutations) {
    for (const node of mutation.addedNodes) {
      if (node.nodeType !== 1) continue; // интересуют только элементы, не текстовые узлы

      const snackbar = node.matches && node.matches('.mat-snack-bar-container, snack-bar-container')
        ? node
        : node.querySelector && node.querySelector('.mat-snack-bar-container, snack-bar-container');
      if (!snackbar) continue;

      const text = snackbar.textContent || '';
      const match = text.match(/\b(\d{8})\b/); // номер тикета — 8 цифр подряд
      if (!match) continue;

      const ticketNumber = match[1];
      awaitingNewTicketRegistration = false;
      clearTimeout(awaitingRegistrationResetTimer);
      addTicketToFavoritesAfterRegistration(ticketNumber);

      // Если в этом же уведомлении есть кнопка отмены регистрации — по клику убираем
      // тикет обратно из избранного (регистрация отменена, следить больше не за чем)
      const cancelBtn = Array.from(snackbar.querySelectorAll('button')).find(b =>
        /отмен/i.test(b.textContent || '')
      );
      if (cancelBtn) {
        cancelBtn.addEventListener('click', () => {
          ttmUpdateFavorites(ticketNumber, 'remove', () => {
            console.log('[TTM Content] ⭐ Регистрация отменена — тикет', ticketNumber, 'убран из избранного');
            updateToolbarFavoriteIcon();
          });
        }, { once: true });
      }
    }
  }
}

// В главном окне эту проверку делает уже существующий domObserver ниже (см. init()) —
// отдельный MutationObserver над тем же document.body заводим ТОЛЬКО внутри iframe,
// где своего наблюдателя ещё нет (иначе на одной странице было бы два одинаковых
// full-subtree наблюдателя, удваивающих обработку каждой мутации)
if (isTtmSite() && !IS_TOP_FRAME) {
  const snackbarObserver = new MutationObserver(checkRegistrationSnackbar);
  snackbarObserver.observe(document.body, { childList: true, subtree: true });
}

// Angular перерисовывает список без перезагрузки страницы — отслеживаем изменения DOM.
// Заодно тем же наблюдателем следим за кнопкой-звёздочкой в тулбаре ТТМ (Angular может
// её стереть при перерисовке) и за снекбаром регистрации (см. checkRegistrationSnackbar
// выше) — один наблюдатель на весь document.body вместо нескольких параллельных.
// Если вкладка сейчас не видна (свёрнута/в фоне) — не тратим ресурсы на пересканирование,
// фоновый API-опрос всё равно продолжает работать независимо от того, открыта вкладка или нет
let rescanTimeout = null;
let lastToolbarCheck = 0;
let toolbarCheckTimer = null;
let lastPassiveScan = 0;
function refreshToolbarButtons() {
  lastToolbarCheck = Date.now();
  ensureFavoriteToolbarButton();
  ensureMuteToolbarButton();
  ensureToolbarBellButton();
  if (typeof ensureMrtgHelperBlocks === 'function') ensureMrtgHelperBlocks();
  updateToolbarBellBadge();
  ensureToolbarCallButton();
  ensureToolbarSettingsButton();
  ensureEdgeLauncher();
  updateLiveStatusIndicator();
}
const domObserver = new MutationObserver((mutations) => {
  if (isTtmSite()) checkRegistrationSnackbar(mutations);
  if (isTtmSite()) ttmWatchFileContacts(mutations); // письмо прикрепили любым способом → галочки контактов

  // Отмечаем время реального обновления контента ТТМ (внутри app-root, не наших панелей),
  // чтобы отличать свежий DOM от устаревшей вкладки при переключении между вкладками
  const now = Date.now();
  // Angular шлёт сотни мутаций подряд: если «живая» мутация ТТМ уже была меньше 250 мс назад,
  // повторно перебирать все записи с closest() незачем
  const hasAppMutation = (now - lastContentRenderAt < 250) || mutations.some(m => {
    const t = m.target;
    if (!t || !t.closest) return false;
    if (t.closest('#ttm-float-panel, #ttm-calls-panel, #ttm-settings-panel, #ttm-macro-menu, #ttm-macro-backdrop, #ttm-mock-switcher')) return false;
    return !!t.closest('app-root, .task-card, table');
  });
  if (hasAppMutation) lastContentRenderAt = now;

  // Проверка кнопок тулбара дешёвая (пара querySelector), но при бурной перерисовке
  // Angular мутаций может быть сотни подряд — троттлим, но с отложенным вызовом,
  // чтобы при быстром переключении экранов кнопки гарантированно пересоздавались
  if (now - lastToolbarCheck > 1000) {
    clearTimeout(toolbarCheckTimer);
    toolbarCheckTimer = null;
    refreshToolbarButtons();
  } else if (!toolbarCheckTimer) {
    toolbarCheckTimer = setTimeout(() => {
      toolbarCheckTimer = null;
      refreshToolbarButtons();
    }, 1050 - (now - lastToolbarCheck));
  }

  if (document.hidden) return; // вкладка неактивна — подождём, пока вернутся
  if (!hasAppMutation) return; // мутация была в наших же панелях — незачем пересканировать ТТМ
  if (scanInProgress) return; // не мешаем уже идущему обходу страниц пагинатора
  // Angular мутирует DOM почти непрерывно - без паузы между сканами обход шёл бы постоянно.
  // Минимум 15 секунд между пассивными сканами, дебаунс 5 секунд
  if (now - lastPassiveScan < 15000) return;
  clearTimeout(rescanTimeout);
  rescanTimeout = setTimeout(() => { lastPassiveScan = Date.now(); runScan(); }, 5000);
});

// При возврате на вкладку НЕ запускаем слепой скан старого DOM (иначе при переключении между
// вкладками старый DOM вызывал ложные переходы и повторный звук). Просто подтягиваем свежую
// ленту и счётчик из общего chrome.storage.local
if (isTtmSite()) {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      chrome.storage.local.get({ changeLog: [], unreadCount: 0, lastUpdateTime: null }, (data) => {
        renderChangeFeed(data.changeLog || []);
        updateBadge(data.unreadCount || 0);
        updateToolbarBellBadge();
        updateLastUpdateLabel(data.lastUpdateTime);
      });
    }
  });
}

// Клик вне открытой панели (уведомлений или звонков) сворачивает её — не считая клика
// по самой кнопке-переключателю (та уже сама переключает состояние своим обработчиком)
if (isTtmSite()) {
  document.addEventListener('click', (e) => {
    if (!FEATURE_FLAGS.closeOnOutsideClick) return;
    // Программные клики макросов автозаполнения (el.click(), dispatchEvent) — не «клик мимо»:
    // иначе панель звонков сворачивалась каждый раз, когда макрос нажимает кнопку на странице
    if (!e.isTrusted) return;
    // Не закрывать при клике по пультам или кнопкам открытия
    if (e.target.closest('#ttm-mock-switcher, #ttm-edge-launcher, .ttm-toolbar-bell-btn, .ttm-toolbar-call-btn, .ttm-toolbar-settings-btn, .ttm-open-trigger')) return;

    const notifPanel = document.getElementById('ttm-float-panel');
    if (notifPanel && notifPanel.classList.contains('active') && notifPanel.dataset.pinned !== '1') {
      if (!notifPanel.contains(e.target)) {
        notifPanel.classList.remove('active');
      }
    }

    const callsPanel = document.getElementById('ttm-calls-panel');
    if (callsPanel && callsPanel.classList.contains('active') && callsPanel.dataset.pinned !== '1') {
      if (!callsPanel.contains(e.target)) {
        callsPanel.classList.remove('active');
        chrome.storage.local.remove('callsPanelOwner');
      }
    }

    const settingsPanel = document.getElementById('ttm-settings-panel');
    if (settingsPanel && settingsPanel.classList.contains('active') && settingsPanel.dataset.pinned !== '1') {
      if (!settingsPanel.contains(e.target)) {
        settingsPanel.classList.remove('active');
      }
    }
  }, true);
}

function init() {
  createPanel(); // сама подгружает и рисует уже сохранённый журнал — новый скан НЕ запускается
  ensureFavoriteToolbarButton(); ensureMuteToolbarButton(); ensureToolbarBellButton(); ensureToolbarCallButton(); ensureToolbarSettingsButton(); ensureEdgeLauncher(); if (typeof ensureMrtgHelperBlocks === 'function') ensureMrtgHelperBlocks(); // сразу пробуем вставить кнопки, не дожидаясь первой мутации DOM
  updateLiveStatusIndicator();
  domObserver.observe(document.body, { childList: true, subtree: true });
  syncAuthToken();
  setInterval(syncAuthToken, 10 * 60 * 1000); // на случай если Angular тихо обновит токен
  checkPendingQuickCall();
  checkPendingCmsSearch();
  setTimeout(ttmShowWhatsNewOnce, 2500); // после того, как ТТМ дорисуется
  window.addEventListener('hashchange', () => setTimeout(() => { checkPendingQuickCall(); checkPendingCmsSearch(); }, 300));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkPendingQuickCall(); });
}

// ============ Быстрый поиск ТТ прямо на странице (Alt+Q) ============
// Раньше поиск открывался отдельным окном Chrome — теперь это панель поверх ТТМ, как «Звонки».
// Повторный Alt+Q, Esc или клик мимо — закрыть
function ttmCloseQuickSearch() {
  const host = document.getElementById('ttm-qs-host');
  if (host) host.remove();
}

function ttmGoToTicketHere(ticket, record, openCall) {
  if (openCall) {
    // подхватит checkPendingQuickCall после смены адреса
    chrome.storage.local.set({ pendingQuickCall: { ticket, record: record || null, at: Date.now(), id: Math.random().toString(36).slice(2) } });
  }
  window.location.hash = `#/tickets/editticket;id=${ticket};type=1`;
}

function ttmToggleQuickSearch() {
  if (!IS_TOP_FRAME) return false;
  ttmToggleQuickSearchOverlay({
    onChoose(entry, opts) {
      const ticket = entry.ticket;
      if (ticket === getTicketNumberFromUrl()) {
        // этот тикет уже открыт здесь
        if (opts.openCall) openIncomingCall(ticket, entry.record);
        return;
      }
      if (opts.here) {
        ttmGoToTicketHere(ticket, entry.record, opts.openCall);
        return;
      }
      // по умолчанию — вкладка, где тикет уже открыт, иначе новая (текущую страницу не трогаем)
      if (opts.openCall) {
        chrome.runtime.sendMessage({ action: 'openQuickCall', ticket, record: entry.record || null }).catch(() => ttmGoToTicketHere(ticket, entry.record, true));
      } else {
        openTicketTab(callsBuildTicketUrl(ticket));
      }
    },
    onNewCall() {
      openIncomingCall('', null);
    }
  });
  return true;
}

// ============ «Что нового» — один раз после обновления ============
function ttmShowWhatsNewOnce() {
  if (!IS_TOP_FRAME || !isTtmSite() || document.getElementById('ttm-whatsnew')) return;
  chrome.storage.local.get({ whatsNew: null }, (d) => {
    const wn = d.whatsNew;
    if (!wn || wn.seen) return;
    const changes = ttmChangesSince(wn.from, wn.to);
    if (!changes.length) return;

    const back = document.createElement('div');
    back.id = 'ttm-whatsnew';
    back.style.cssText = 'position:fixed;inset:0;z-index:1000002;background:rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;';
    back.innerHTML = `
      <style>${TTM_WN_CSS}</style>
      <div style="width:560px;max-width:calc(100vw - 32px);max-height:80vh;display:flex;flex-direction:column;background:#1f2329;color:#e6e8eb;border-radius:10px;box-shadow:0 18px 48px rgba(0,0,0,0.5),0 0 0 1px rgba(255,255,255,0.08);font:13px/1.45 'Segoe UI',Roboto,sans-serif;">
        <div style="padding:14px 18px 10px;border-bottom:1px solid #363c46;">
          <div style="font-size:15px;font-weight:600;">Мониторинг ТТМ ${wn.from ? 'обновлён' : 'установлен'}: v${ttmEsc(wn.to)}</div>
          <div style="color:#98a1ac;font-size:12px;margin-top:2px;">${wn.from ? `Что поменялось с v${ttmEsc(wn.from)}` : 'Что умеет последняя версия'}</div>
        </div>
        <div style="padding:2px 18px 12px;overflow-y:auto;">${ttmChangelogHtml(wn.from ? changes : changes.slice(0, 3))}</div>
        <div style="padding:10px 18px;border-top:1px solid #363c46;display:flex;justify-content:space-between;align-items:center;">
          <span style="color:#98a1ac;font-size:11.5px;">Весь список — меню расширения → «Что нового»</span>
          <button type="button" id="ttm-whatsnew-ok" style="background:#5b8def;color:#fff;border:none;border-radius:6px;padding:7px 16px;font:600 13px inherit;cursor:pointer;">Понятно</button>
        </div>
      </div>`;
    document.body.appendChild(back);
    const close = () => {
      back.remove();
      chrome.storage.local.set({ whatsNew: { ...wn, seen: true } });
    };
    back.querySelector('#ttm-whatsnew-ok').addEventListener('click', close);
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  });
}

// ============ CMS → поиск заказа на «Создании ТТ» ============
// Разметка подтверждена по сохранённой странице «Создание ТТ»:
//  • «Искать по» — mat-select ...ticket-search-form-attribute-select-search (по умолчанию «Номер заказа/проекта»)
//  • поле «Найти» — ...ticket-search-form-search-input
//  • кнопка «Найти» — ...ticket-search-form-search-btn (неактивна, пока поле пустое)
const TTM_SEL_CMS_ATTR = '[data-qa-id="ticket-order-select-client-search-form-ticket-search-form-attribute-select-search"]';
const TTM_SEL_CMS_INPUT = '[data-qa-id="ticket-order-select-client-search-form-ticket-search-form-search-input"]';
const TTM_SEL_CMS_BTN = '[data-qa-id="ticket-order-select-client-search-form-ticket-search-form-search-btn"]';
let handledCmsId = null;

function checkPendingCmsSearch() {
  if (!IS_TOP_FRAME || !isTtmSite() || !/#\/tickets\/createticket/.test(location.hash)) return;
  chrome.storage.local.get({ pendingCmsSearch: null }, (d) => {
    const p = d.pendingCmsSearch;
    if (!p || !p.id || p.id === handledCmsId || Date.now() - (p.at || 0) > 60000) return;
    handledCmsId = p.id;
    chrome.storage.local.remove('pendingCmsSearch');
    ttmFillCmsSearch(p.cms);
  });
}

async function ttmFillCmsSearch(cms) {
  // страница «Создание ТТ» могла ещё грузиться — ждём поле поиска
  const input = await ttmMacroWaitFor(() => {
    const el = document.querySelector(TTM_SEL_CMS_INPUT);
    return el && el.offsetParent !== null ? el : null;
  }, 20000);
  if (!input) {
    ttmMacroToast(`⚠️ Не нашёл поле поиска заказа на «Создании ТТ». Номер ${cms} — впиши вручную`, true, 10000);
    return;
  }
  await ttmWaitUiSettled(document.body, { quietMs: 400, timeout: 5000 });

  // «Искать по: Номер заказа/проекта» — обычно уже стоит, но проверяем
  if (document.querySelector(TTM_SEL_CMS_ATTR)) {
    const attr = await ttmSelectMatOption(TTM_SEL_CMS_ATTR, { match: ['Номер заказа/проекта', 'Номер заказа'], search: 'заказа', label: '', timeout: 5000 });
    if (!attr.ok) {
      ttmMacroToast(`⚠️ Не смог выбрать «Номер заказа/проекта» в «Искать по». Номер ${cms} — проверь вручную`, true, 10000);
      return;
    }
  }

  const field = document.querySelector(TTM_SEL_CMS_INPUT) || input;
  field.focus();
  ttmMacroFillControl(field, cms);
  field.dispatchEvent(new Event('blur', { bubbles: true }));

  const btn = await ttmMacroWaitFor(() => {
    const b = document.querySelector(TTM_SEL_CMS_BTN);
    return ttmBtnReady(b) ? b : null;
  }, 5000);
  if (!btn) {
    ttmMacroToast(`Номер заказа ${cms} вписан, но кнопка «Найти» не активна — нажми вручную`, true, 9000);
    return;
  }
  await ttmMacroSleep(300);
  btn.click();
  ttmMacroToast(`🔎 Ищу заказ ${cms}…`, false, 4000);
}

// ============ «Входящий звонок» из быстрого поиска (Alt+Q) ============
// Фон кладёт задание pendingQuickCall { ticket, record, at, id } и открывает/фокусирует вкладку.
// Подхватывает ТОЛЬКО главное окно нужной вкладки: с этим номером ТТ в адресе, а если номера
// нет — та вкладка, что сейчас видна. Задание живёт 60 сек, потом игнорируется
let handledQuickCallId = null;

function checkPendingQuickCall() {
  if (!IS_TOP_FRAME || !isTtmSite()) return;
  chrome.storage.local.get({ pendingQuickCall: null }, (d) => {
    const p = d.pendingQuickCall;
    if (!p || !p.id || p.id === handledQuickCallId) return;
    if (Date.now() - (p.at || 0) > 60000) return;
    if (p.ticket) {
      if (getTicketNumberFromUrl() !== p.ticket) return;
    } else if (document.hidden) {
      return;
    }
    handledQuickCallId = p.id;
    chrome.storage.local.remove('pendingQuickCall');
    openIncomingCall(p.ticket, p.record);
  });
}

// Открыть панель звонков в режиме нового входящего: номер ТТ подставлен, если по нему уже есть
// запись в истории — она загружена. Несохранённый черновик другого звонка не теряется:
// откладывается, и его можно вернуть кнопкой в строке статуса
function openIncomingCall(ticket, record) {
  createCallsPanel();
  const panel = document.getElementById('ttm-calls-panel');
  if (!panel) return;
  panel.classList.add('active');
  chrome.storage.local.set({ callsPanelOwner: CALLS_INSTANCE_ID });
  const formTab = document.getElementById('cf-tab-btn-form');
  if (formTab) formTab.click();

  const current = callsGetValues();
  const hasDraft = ['name', 'callerphone', 'issue', 'address', 'identifier', 'phone1'].some(k => current[k]);
  const sameTicket = ticket && current.ticket === ticket;

  const apply = () => {
    if (sameTicket) {
      // тот же тикет уже в форме — только переводим в «Вход», если категория ещё не выбрана
      if (!current.info) callsSetValues({ ...current, info: 'Вход' });
    } else if (ticket) {
      // Звонок по уже существующему ТТ — это «Вход». Имя и номер берём из прошлого звонка
      // по этому ТТ (если был), комментарий — новый
      const prev = (record && record.ticket === ticket) ? record : null;
      callsSetValues({
        ticket,
        info: 'Вход',
        name: prev ? (prev.name || '') : '',
        callerphone: prev ? (prev.callerphone || prev.phone1 || '') : ''
      });
    } else {
      callsSetValues({ ticket: '' });
    }
    callsUpdatePreview();
    callsScheduleDraftSave();
    const nameVal = (document.getElementById('cf-name') || {}).value;
    const focusEl = document.getElementById(!ticket ? 'cf-ticket' : (nameVal ? 'cf-entry-comment' : 'cf-name'));
    if (focusEl) setTimeout(() => focusEl.focus(), 50);
  };

  if (hasDraft && !sameTicket) {
    chrome.storage.local.set({ callDraftBackup: { ...current, savedAt: Date.now() } }, () => {
      apply();
      const status = document.getElementById('cf-status');
      if (status) {
        status.className = 'ttm-calls-status';
        status.textContent = `Черновик прошлого звонка${current.ticket ? ' (ТТ ' + current.ticket + ')' : ''} отложен. `;
        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'ttm-calls-btn';
        back.style.cssText = 'padding:2px 8px;font-size:11px;margin-left:4px;';
        back.textContent = '↶ Вернуть';
        back.addEventListener('click', () => {
          chrome.storage.local.get({ callDraftBackup: null }, (b) => {
            if (b.callDraftBackup) callsSetValues(b.callDraftBackup);
            callsScheduleDraftSave();
            callsShowStatus('Черновик возвращён', 'ok');
          });
        });
        status.appendChild(back);
      }
    });
  } else {
    apply();
    callsShowStatus(ticket ? `Входящий звонок · ТТ ${ticket}` : 'Входящий звонок', 'ok');
  }
}

function startInit() {
  // КРИТИЧНО: без этой проверки вся инициализация (кнопка, панель, MutationObserver
  // на весь document.body, таймер синхронизации токена) запускалась бы на ЛЮБОМ сайте,
  // а не только на ТТМ — content_scripts.matches в манифесте указывает на все http(s)-страницы
  // (это нужно для скрепок/автопереключения на регистрации, которые живут только на ТТМ).
  // Раньше этой проверки не было — расширение тихо грузило CPU/память на каждой открытой вкладке
  if (!isTtmSite()) return;

  // Сначала подтягиваем настройки ("моё имя", скрытые статусы, избранные тикеты) из storage,
  // и только потом стартуем сканирование. Поддерживаем миграцию со старых форматов хранения
  chrome.storage.local.get(
    {
      curators: null, curatorNames: null, curatorName: '', hiddenStatuses: null,
      favoriteTickets: [], autoUnfavoriteTypes: ['ожидание оценки lp'], mutedEscalationTickets: [],
      ignoreEscalation: true, ignoreTransitionTypes: [], batchNotificationsEnabled: false,
      staleApiTickets: [], featureFlags: DEFAULT_FEATURE_FLAGS,
      soundVolume: 0.3, soundStyle: 'classic',
      autoCuratorName: 'Панченко', autoCuratorUnit: 'НТП КЕУЗК',
      departurePhone: '+7-800-181-18-44', departureExt: '0000', departureCurator: ''
    },
    (data) => {
      FEATURE_FLAGS = { ...DEFAULT_FEATURE_FLAGS, ...(data.featureFlags && typeof data.featureFlags === 'object' ? data.featureFlags : {}) };
      if (typeof data.soundVolume === 'number' && !isNaN(data.soundVolume)) SOUND_VOLUME = Math.max(0.05, Math.min(1, data.soundVolume));
      if (data.soundStyle) SOUND_STYLE = data.soundStyle;
      if (typeof data.autoCuratorName === 'string' && data.autoCuratorName.trim()) AUTO_CURATOR_NAME = data.autoCuratorName.trim();
      if (typeof data.autoCuratorUnit === 'string' && data.autoCuratorUnit.trim()) AUTO_CURATOR_UNIT = data.autoCuratorUnit.trim();
      if (typeof data.departurePhone === 'string' && data.departurePhone.trim()) DEPARTURE_PHONE = data.departurePhone.trim();
      if (typeof data.departureExt === 'string') DEPARTURE_EXT = data.departureExt.trim();
      if (typeof data.departureCurator === 'string') DEPARTURE_CURATOR = data.departureCurator.trim();
      let curators = data.curators;
      if (!curators || !curators.length) {
        curators = (data.curatorNames && data.curatorNames.length)
          ? data.curatorNames.map(name => ({ name }))
          : (data.curatorName ? [{ name: data.curatorName }] : []);
      }
      MY_NAMES = curators.map(c => c.name).filter(Boolean);

      HIDDEN_STATUSES = data.hiddenStatuses && data.hiddenStatuses.length
        ? data.hiddenStatuses
        : ['запрос клиента'];

      FAVORITE_TICKETS = new Set((data.favoriteTickets || []).map(String));
      STALE_API_TICKETS = new Set((data.staleApiTickets || []).map(String));
      AUTO_UNFAVORITE_TYPES = (data.autoUnfavoriteTypes && data.autoUnfavoriteTypes.length)
        ? data.autoUnfavoriteTypes.map(t => t.toLowerCase())
        : ['ожидание оценки lp'];
      MUTED_ESCALATION_TICKETS = new Set((data.mutedEscalationTickets || []).map(String));
      IGNORE_ESCALATION = !!data.ignoreEscalation;
      IGNORE_TRANSITION_TYPES = data.ignoreTransitionTypes || [];
      BATCH_NOTIFICATIONS_ENABLED = !!data.batchNotificationsEnabled;
      init();
    }
  );
}

// ============ Передача JWT-токена авторизации в фон ============
// API ТТМ требует заголовок Authorization: Bearer <токен>, который сам браузер
// не подставляет автоматически (в отличие от куки). Angular-приложение хранит
// его в localStorage/sessionStorage — ищем его там и отдаём фоновому скрипту,
// чтобы он мог опрашивать API даже без открытой вкладки

let lastSentToken = null;

function findJwtToken() {
  const jwtPattern = /^ey[\w-]+\.[\w-]+\.[\w-]+$/;
  const candidates = [];

  const decodeExp = (token) => {
    try {
      const json = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return typeof json.exp === 'number' ? json.exp * 1000 : null;
    } catch (e) { return null; }
  };

  // Раньше брался ПЕРВЫЙ JWT-похожий ключ — если рядом лежал refresh/id-токен или токен
  // другого сервиса, в фон уходил не тот, и API отвечал 401. Теперь собираем всех кандидатов
  // и выбираем: не просроченный, ключ похож на access-токен, с самым поздним сроком
  function scanStorage(storage) {
    if (!storage) return;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i) || '';
      let value = storage.getItem(key);
      if (!value || value.length > 20000) continue;

      // токен иногда хранится как JSON-строка в кавычках или внутри объекта
      try {
        const parsed = JSON.parse(value);
        if (typeof parsed === 'string') value = parsed;
        else if (parsed && typeof parsed === 'object') {
          const inner = parsed.access_token || parsed.accessToken || parsed.token;
          if (typeof inner === 'string') value = inner;
        }
      } catch (e) { /* не JSON — используем как есть */ }

      const cleaned = String(value).replace(/^Bearer\s+/i, '').trim();
      if (!jwtPattern.test(cleaned)) continue;
      const lk = key.toLowerCase();
      if (/refresh/.test(lk)) continue;
      const exp = decodeExp(cleaned);
      let score = 0;
      if (/access/.test(lk)) score += 3;
      if (/token|auth|jwt/.test(lk)) score += 2;
      if (/^id[_-]?token/.test(lk)) score -= 2;
      candidates.push({ token: cleaned, exp, score });
    }
  }

  try {
    scanStorage(window.localStorage);
    scanStorage(window.sessionStorage);
  } catch (e) {
    return null;
  }

  const now = Date.now();
  const alive = candidates.filter(c => !c.exp || c.exp > now);
  if (!alive.length) return null;
  alive.sort((a, b) => (b.score - a.score) || ((b.exp || 0) - (a.exp || 0)));
  return alive[0].token;
}

function syncAuthToken() {
  if (!isTtmSite()) return; // не сканируем localStorage посторонних сайтов на предмет токена

  const token = findJwtToken();
  if (token && token !== lastSentToken) {
    lastSentToken = token;
    try {
      chrome.runtime.sendMessage({ action: 'authToken', token }).catch(() => {});
      console.log('[TTM Content] 🔑 Токен авторизации передан в фоновый скрипт');
    } catch (e) {
      console.warn('[TTM Content] ⚠️ Не удалось передать токен:', e.message);
    }
  }
}

if (IS_TOP_FRAME && isTtmSite()) {
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(startInit, 500);
  } else {
    window.addEventListener('DOMContentLoaded', () => setTimeout(startInit, 500));
  }
}

// ============ Макросы по F2 ============
// F2 открывает маленькое меню с готовыми действиями - выбрать можно кликом или цифрой на
// клавиатуре, Esc закрывает. Цель - меньше кликов на однотипных операциях. Список макросов -
// массив ниже: чтобы добавить новый, достаточно дописать ещё один объект.
// Через chrome.commands F2 повесить нельзя (Chrome требует Ctrl/Alt в комбинации),
// поэтому обычный слушатель клавиатуры прямо на странице ТТМ
// Готовые шаблоны сообщений "по умолчанию" - всегда есть, независимо от того, что добавил сам
// пользователь. Пользовательские добавляются поверх них (см. ttmMacroGetMessageTemplates)
const TTM_DEFAULT_TEMPLATES = [
  { name: '🚗 Выезд (запрос коллегам)', text: 'Добрый день, коллеги, просьба организовать выезд для восстановления услуги.' },
  { name: '📡 ДЭФИР (проверить канал)', text: 'Добрый день, коллеги, просьба проверить канал, клиент жалуется: ' },
  { name: '🚐 ВЫЕЗД (бланк для ЗЛТП)', run: () => ttmMacroInsertDepartureBlank() },
  { name: '🚨 МО авария (привязать к аварии)', run: () => ttmMacroMoOutage() },
  { name: '🔗 Привязать ГП/СИ → СЕР', run: () => ttmMacroLinkGpSi() }
];

// Меню теперь двухуровневое: группа -> пункт внутри неё. У группы либо "items" (подменю из
// готовых пунктов), либо "dynamic: true" (подменю собирается на лету - шаблоны сообщений,
// пользователь может дописывать свои через настройки попапа), либо "run" (без подменю вообще,
// как у "Разведки" - единственное действие, сразу выполняется с верхнего уровня)
const TTM_MACRO_GROUPS = [
  {
    name: '📞 Клиент',
    // Список по просьбе оператора (v2.35.0): 1 Закрытие, 2 Автоподтверждение, 3 Клиент не отвечает
    items: [
      { name: '✅ Закрытие заявки (пусто - телефон, текст из письма - почта)', run: () => ttmMacroConfirmClosure() },
      { name: '🤖 Автоподтверждение', run: () => ttmMacroAutoConfirm() },
      { name: '📵 Клиент не отвечает (ожидание 1 час)', run: async () => {
        // Объединено (v2.33.0): сначала «Требуется ожидание» на ПРИНЯТОЙ открытой задаче,
        // потом сам недозвон. Пропускаем создание только если принятая открытая задача
        // САМА уже ожидание (v2.34.2: раньше смотрели на любые «ожидания» на тикете —
        // старое «Ожидание провайдера» ломало сценарий на принятой Диагностике)
        const acceptedOpen = Array.from(document.querySelectorAll('.task-card'))
          .filter(c => c.querySelector('.ql-editor, textarea') && !c.querySelector('[data-qa-id$="-pick-up-btn"]'));
        const cur = acceptedOpen[acceptedOpen.length - 1];
        const curType = ((cur && cur.querySelector('[data-qa-id$="-header-type-name"]') || {}).textContent || '');
        if (!cur || !/ожидани/i.test(curType)) {
          const ok = await ttmMacroEnsureWaitingTask();
          if (!ok) return;
        } else if (!ttmMacroFindCommentEditor('ожидани')) {
          const head = cur.querySelector('.task-top') || cur.querySelector('.task__task-number') || cur;
          head.click();
          await ttmMacroWaitFor(() => ttmMacroFindCommentEditor('ожидани'), 4000);
        }
        return ttmMacroInsertComment({
          title: '📵 Клиент не отвечает', suffix: 'Н/О', taskType: 'ожидани',
          resultOption: 'Клиент не отвечает на звонки/электронные письма', resultSearchText: 'Клиент не отвечает',
          waitTime: '01:00', askNoAnswerCount: true
        });
      } },
      { name: '🤝 Согласовать ожидание (проверка/инфо клиента, КБ)', run: () => ttmMacroAgreeWaiting() }
    ]
  },
  {
    name: '📝 Заполнить в ТТМ',
    items: [
      { name: '→ Вставить номер (контакт 1) в ТТМ', run: () => ttmMacroClickCallsButton('.cf-phone-insert[data-target="1"]', 'Сначала впиши номер в контакт 1 в панели звонков') },
      { name: '📞 Заполнить Звонок', run: () => ttmMacroClickCallsButton('#cf-fill-call', 'Не нашёл кнопку «Заполнить Звонок» в панели звонков') },
      { name: '📧 Заполнить почта', run: () => ttmMacroClickCallsButton('#cf-fill-email', 'Не нашёл кнопку «Заполнить почта» в панели звонков') },
      { name: '🌐 Форма тикета: технология, интерфейс, скорость, CE/PE', run: () => ttmMacroFillTicketForm() }
    ]
  },
  {
    name: '💬 Сообщения коллегам',
    dynamic: true
  }
];

// Готовые (TTM_DEFAULT_TEMPLATES) + свои, добавленные через настройки попапа. Свои хранятся в
// chrome.storage.local под ключом customMacroTemplates - массив {name, text}
function ttmMacroGetMessageTemplates() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get({ customMacroTemplates: [] }, (data) => {
        resolve([...TTM_DEFAULT_TEMPLATES, ...(data.customMacroTemplates || [])]);
      });
    } catch (e) {
      resolve(TTM_DEFAULT_TEMPLATES);
    }
  });
}

// Сколько ждём появления формы после клика по кнопке «Обращение клиента»
const TTM_MACRO_WAIT_MS = 5000;

function ttmMacroEnsureStyle() {
  if (document.getElementById('ttm-macro-style')) return;
  const style = document.createElement('style');
  style.id = 'ttm-macro-style';
  style.textContent = `
    @keyframes ttm-macro-in{from{opacity:0;transform:translateY(-10px) scale(0.97)}to{opacity:1;transform:translateY(0) scale(1)}}
    @keyframes ttm-macro-fade{from{opacity:0}to{opacity:1}}
    #ttm-macro-menu{
      position:fixed;top:16%;left:50%;margin-left:-230px;width:460px;max-width:92vw;
      background:rgba(31,35,41,0.96);
      
      border:1px solid rgba(91,141,239,0.42);border-radius:16px;
      box-shadow:0 24px 64px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.08);
      z-index:1000001;font-family:'Inter','Segoe UI','Roboto',system-ui,sans-serif;color:#f1f5f9;
      padding:12px;animation:ttm-macro-in 0.2s cubic-bezier(0.16,1,0.3,1);
    }
    #ttm-macro-menu .ttm-macro-title{display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:14px;color:#d6e2fb;padding:4px 6px 10px;border-bottom:1px solid rgba(255,255,255,0.07);margin-bottom:6px}
    #ttm-macro-menu .ttm-macro-title span{font-weight:600;font-size:10.5px;color:#cbd5e1;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);border-radius:6px;padding:2px 7px}
    #ttm-macro-menu .ttm-macro-item{display:flex;gap:10px;align-items:center;padding:9px 10px;border-radius:10px;cursor:pointer;font-size:13px;transition:all 0.15s ease;border:1px solid transparent}
    #ttm-macro-menu .ttm-macro-item:hover{background:rgba(91,141,239,0.16);border-color:rgba(142,174,243,0.3);}
    #ttm-macro-menu .ttm-macro-key{flex-shrink:0;min-width:22px;height:22px;line-height:22px;padding:0 5px;text-align:center;border-radius:7px;background:#4a7bd8;color:#fff;font-weight:700;font-size:11.5px;box-shadow:none}
    #ttm-macro-menu .ttm-macro-hint{font-size:11px;color:#94a3b8;padding:8px 6px 2px}
    #ttm-macro-backdrop{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(5,8,16,0.68);z-index:1000003;display:flex;align-items:flex-start;justify-content:center;padding-top:10vh;animation:ttm-macro-fade 0.16s ease}
    #ttm-macro-dialog{
      width:640px;max-width:92vw;background:rgba(31,35,41,0.97);
      border:1px solid rgba(91,141,239,0.42);border-radius:16px;
      box-shadow:0 24px 64px rgba(0,0,0,0.72), inset 0 1px 0 rgba(255,255,255,0.08);
      padding:16px;font-family:'Inter','Segoe UI','Roboto',system-ui,sans-serif;color:#f1f5f9;
      animation:ttm-macro-in 0.2s cubic-bezier(0.16,1,0.3,1);
    }
    #ttm-macro-dialog .ttm-macro-title{font-weight:700;font-size:15px;color:#d6e2fb;padding:2px 4px 4px}
    #ttm-macro-dialog .ttm-macro-sub{font-size:12px;color:#94a3b8;padding:0 4px 10px;line-height:1.45}
    #ttm-macro-dialog textarea{width:100%;box-sizing:border-box;min-height:220px;resize:vertical;background:rgba(24,27,32,0.85);color:#f8fafc;border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:10px 12px;font-size:12px;font-family:'JetBrains Mono',Consolas,'Courier New',monospace;outline:none;transition:border-color 0.16s ease,box-shadow 0.16s ease}
    #ttm-macro-dialog.compact{width:400px}
    #ttm-macro-dialog .ttm-macro-known-title{font-size:11px;color:#94a3b8;margin-top:14px;margin-bottom:6px;font-weight:600}
    #ttm-macro-dialog .ttm-macro-known-list{max-height:140px;overflow-y:auto;display:flex;flex-direction:column;gap:5px}
    #ttm-macro-dialog .ttm-macro-known-item{padding:8px 10px;border-radius:9px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);cursor:pointer;font-size:13px;transition:all 0.15s ease}
    #ttm-macro-dialog .ttm-macro-known-item:hover{background:rgba(91,141,239,0.16);border-color:rgba(142,174,243,0.45)}
    #ttm-macro-dialog .ttm-macro-known-source{color:#94a3b8;font-size:11px}
    #ttm-macro-dialog .ttm-macro-input{width:100%;box-sizing:border-box;background:rgba(24,27,32,0.85);color:#f8fafc;border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:10px 12px;font-size:15px;font-family:inherit;outline:none;transition:border-color 0.16s ease,box-shadow 0.16s ease}
    #ttm-macro-dialog .ttm-macro-input:focus,#ttm-macro-dialog textarea:focus{border-color:#5b8def;box-shadow:0 0 0 3px rgba(255,255,255,0.08)}
    #ttm-macro-dialog .ttm-macro-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}
    #ttm-macro-dialog .ttm-macro-btn{background:rgba(255,255,255,0.07);color:#f1f5f9;border:1px solid rgba(255,255,255,0.12);border-radius:9px;padding:8px 14px;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit;transition:all 0.15s ease}
    #ttm-macro-dialog .ttm-macro-btn:hover{background:rgba(255,255,255,0.14)}
    #ttm-macro-dialog .ttm-macro-btn:active{transform:scale(0.97)}
    #ttm-macro-dialog .ttm-macro-btn.primary{background:#4a7bd8;border-color:transparent;color:#fff;box-shadow:none}
    #ttm-macro-dialog .ttm-macro-btn.primary:hover{background:#5b8def;box-shadow:none}
    #ttm-macro-toast{position:fixed;bottom:34px;left:50%;transform:translateX(-50%);max-width:560px;padding:11px 18px;border-radius:12px;font-size:13px;font-weight:600;line-height:1.4;font-family:'Inter','Segoe UI','Roboto',system-ui,sans-serif;z-index:1000004;opacity:0;transition:opacity 0.2s ease;pointer-events:none;box-shadow:0 12px 32px rgba(0,0,0,0.55);}
    #ttm-macro-toast.ok{background:rgba(90,169,119,0.95);color:#fff;border:1px solid rgba(110,231,183,0.35)}
    #ttm-macro-toast.err{background:rgba(201,86,86,0.95);color:#fff;border:1px solid rgba(252,165,165,0.35)}
    .ttm-macro-mode-tabs{display:flex;gap:6px;margin:6px 0 10px}
    .ttm-macro-mode-tab{flex:1;background:rgba(255,255,255,0.05);color:#cbd5e1;border:1px solid rgba(255,255,255,0.1);border-radius:9px;padding:7px 10px;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit;transition:all 0.16s ease}
    .ttm-macro-mode-tab:hover{background:rgba(255,255,255,0.1);color:#fff}
    .ttm-macro-mode-tab.active{background:#4a7bd8;color:#fff;border-color:transparent;box-shadow:none}
    .ttm-macro-mode-tab.is-email.active{background:#b07a35;box-shadow:none}
    .ttm-macro-presets{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}
    .ttm-macro-preset-chip{background:rgba(201,162,74,0.12);color:#dcc282;border:1px solid rgba(201,162,74,0.35);border-radius:8px;padding:4px 9px;font-size:11px;font-weight:600;cursor:pointer;font-family:inherit;transition:all 0.15s ease}
    .ttm-macro-preset-chip:hover{background:rgba(201,162,74,0.24);color:#fff}
    @keyframes ttm-clip-pulse{0%,100%{box-shadow:none;border-radius:50%}50%{box-shadow:0 0 0 10px rgba(255,255,255,0.08);border-radius:50%}}
    .ttm-clip-highlight{animation:ttm-clip-pulse 1.1s ease-in-out 4;color:#c9a24a !important}
    #ttm-macro-dialog .ttm-macro-drop{display:flex;align-items:center;justify-content:center;text-align:center;margin-top:6px;padding:14px 12px;border:1px dashed rgba(255,255,255,0.22);border-radius:8px;color:#aab3bd;font-size:12px;cursor:pointer;transition:border-color .15s ease,background .15s ease}
    #ttm-macro-dialog .ttm-macro-drop:hover,#ttm-macro-dialog .ttm-macro-drop.drag{border-color:#5b8def;background:rgba(91,141,239,0.08);color:#e6e8eb}
    #ttm-macro-dialog .ttm-macro-drop.has-files{padding:8px 12px}
    #ttm-macro-dialog .ttm-macro-files{display:flex;flex-direction:column;gap:4px;margin-top:6px}
    #ttm-macro-dialog .ttm-macro-file-row{display:flex;align-items:center;gap:8px;font-size:12px;color:#e6e8eb;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);border-radius:6px;padding:5px 8px}
    #ttm-macro-dialog .ttm-macro-file-row span:first-child{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #ttm-macro-dialog .ttm-macro-file-size{color:#98a1ac;font-size:11px}
    #ttm-macro-dialog .ttm-macro-file-del{cursor:pointer;color:#d46b6b;padding:0 4px}
    #ttm-macro-dialog .ttm-macro-check{display:flex;align-items:center;gap:7px;margin-top:10px;font-size:12px;color:#c9cfd6;cursor:pointer}
    #ttm-macro-dialog .ttm-macro-check input{accent-color:#5b8def;margin:0}
  `;
  document.head.appendChild(style);
}

function ttmMacroToast(text, isError, keepMs) {
  ttmMacroEnsureStyle();
  let el = document.getElementById('ttm-macro-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'ttm-macro-toast';
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.className = isError ? 'err' : 'ok';
  el.style.opacity = '1';
  clearTimeout(el._hideTimer);
  el._hideTimer = setTimeout(() => { el.style.opacity = '0'; }, keepMs || 5000);
}

function ttmMacroIsMenuOpen() {
  return !!document.getElementById('ttm-macro-menu');
}

function ttmMacroIsDialogOpen() {
  return !!document.getElementById('ttm-macro-backdrop');
}

// Если сейчас открыто меню-выбор (ttmMacroPickOption), а не главное меню макросов - здесь лежит
// функция, которую нужно вызвать с выбранным индексом (или null при отмене). Обработчики клавиш
// и клика мимо смотрят на эту переменную, чтобы понять, какое именно меню сейчас на экране
let ttmMacroPickResolve = null;

function ttmMacroCloseMenu() {
  const menu = document.getElementById('ttm-macro-menu');
  if (menu) menu.remove();
  if (ttmMacroPickResolve) {
    const resolve = ttmMacroPickResolve;
    ttmMacroPickResolve = null;
    resolve(null); // меню закрыли (Esc/клик мимо) - для того, кто ждёт выбор, это отмена
  }
}

// Показывает то же визуальное меню, что и главное (F2), но со своим списком пунктов и как
// промис: возвращает выбранный индекс или null при отмене. Используется там, где нужно один раз
// спросить "какой из нескольких вариантов" - например, какой из введённых в панели контактов
function ttmMacroPickOption(title, items) {
  ttmMacroEnsureStyle();
  ttmMacroCloseMenu();
  return new Promise((resolve) => {
    const menu = document.createElement('div');
    menu.id = 'ttm-macro-menu';
    menu.innerHTML = `
      <div class="ttm-macro-title">${title}</div>
      ${items.map((label, i) => `
        <div class="ttm-macro-item" data-idx="${i}">
          <span class="ttm-macro-key">${i + 1}</span><span>${ttmEsc(label)}</span>
        </div>`).join('')}
      <div class="ttm-macro-hint">Цифра или клик — выбрать · Esc — отмена</div>
    `;
    document.body.appendChild(menu);

    const finish = (idx) => {
      ttmMacroPickResolve = null;
      menu.remove();
      resolve(idx);
    };
    menu.querySelectorAll('.ttm-macro-item').forEach(item => {
      item.addEventListener('click', () => finish(Number(item.dataset.idx)));
    });
    ttmMacroPickResolve = finish;
  });
}

// Открывает/закрывает панель звонков - та же логика, что и у кнопки-колокольчика в тулбаре
// (createCallsPanel её не пересоздаёт, если уже есть на странице; владение панелью между
// вкладками отмечается так же, как при обычном клике)
function ttmMacroToggleCallsPanel() {
  createCallsPanel();
  const panel = document.getElementById('ttm-calls-panel');
  if (!panel) {
    ttmMacroToast('⚠️ Не удалось открыть панель звонков', true);
    return;
  }
  const willBeActive = !panel.classList.contains('active');
  panel.classList.toggle('active', willBeActive);
  if (willBeActive) {
    chrome.storage.local.set({ callsPanelOwner: CALLS_INSTANCE_ID });
  } else {
    chrome.storage.local.remove('callsPanelOwner');
  }
}

// Общий помощник для пунктов меню, дублирующих кнопки панели звонков ("Вставить в ТТМ",
// "Заполнить Звонок/почта"): сначала создаём панель, если её ещё не было на странице (её
// элементы должны существовать в DOM, иначе кнопки нет), потом кликаем по нужной кнопке -
// весь реальный код остаётся в одном месте, макрос просто нажимает ту же кнопку, что и мышь
function ttmMacroClickCallsButton(selector, notFoundMessage) {
  createCallsPanel();
  const btn = document.querySelector(selector);
  if (!btn) {
    ttmMacroToast('⚠️ ' + notFoundMessage, true);
    return;
  }
  btn.click();
}

// null - сейчас показан верхний уровень (список групп); число - открыта группа с этим индексом
let ttmMacroCurrentGroup = null;

function ttmMacroExecute(runFn) {
  ttmMacroCloseMenu();
  const onError = (e) => {
    console.warn('[TTM Macro] ⚠️ Макрос не сработал:', e);
    ttmMacroToast('⚠️ Макрос не сработал: ' + (e && e.message ? e.message : e), true);
  };
  try {
    const result = runFn();
    // Макросы асинхронные (ждут появления элементов) - ошибки внутри промиса тоже ловим
    if (result && typeof result.catch === 'function') result.catch(onError);
  } catch (e) {
    onError(e);
  }
}

// Выбор пункта: idxOrBack - число (индекс) или строка 'back'. На верхнем уровне число либо
// открывает группу (если у неё есть items/dynamic), либо сразу выполняет (если есть run, как
// у "Разведки"). Внутри группы число выполняет пункт группы (готовый из items, либо шаблон
// сообщения из dynamic-списка, который нужно сначала подгрузить из хранилища)
function ttmMacroMenuSelect(idxOrBack) {
  if (idxOrBack === 'back') {
    ttmMacroCurrentGroup = null;
    ttmMacroRenderMenu();
    return;
  }
  const idx = Number(idxOrBack);

  if (ttmMacroCurrentGroup === null) {
    const group = TTM_MACRO_GROUPS[idx];
    if (!group) return;
    if (group.run) {
      ttmMacroExecute(group.run);
    } else {
      ttmMacroCurrentGroup = idx;
      ttmMacroRenderMenu();
    }
    return;
  }

  const group = TTM_MACRO_GROUPS[ttmMacroCurrentGroup];
  if (group.dynamic) {
    ttmMacroGetMessageTemplates().then((templates) => {
      const t = templates[idx];
      if (t) ttmMacroExecute(t.run ? t.run : () => ttmMacroInsertTemplate(t.text));
    });
  } else {
    const macro = group.items[idx];
    if (macro) ttmMacroExecute(macro.run);
  }
}

function ttmMacroOpenMenu() {
  ttmMacroEnsureStyle();
  ttmMacroCloseMenu();
  ttmMacroCurrentGroup = null;
  ttmMacroRenderMenu();
}

// Отрисовывает текущий уровень меню (группы или пункты открытой группы). Для "dynamic" группы
// список пунктов асинхронный (читается из хранилища) - показываем меню сразу с пустым списком
// и дорисовываем пункты, как только они подгрузятся, без лишнего моргания
async function ttmMacroRenderMenu() {
  const renderedGroup = ttmMacroCurrentGroup; // запоминаем, какой уровень рендерим - сравним после await

  const existing = document.getElementById('ttm-macro-menu');
  if (existing) existing.remove(); // переход между уровнями не должен плодить дубликат элемента

  const menu = document.createElement('div');
  menu.id = 'ttm-macro-menu';
  document.body.appendChild(menu);

  const isTop = renderedGroup === null;
  const group = isTop ? null : TTM_MACRO_GROUPS[renderedGroup];
  const macroKey = ttmHotkeyLabel(HOTKEYS.macroMenu);
  const title = isTop ? `⚡ Макросы${macroKey ? ` <span>${ttmEsc(macroKey)}</span>` : ''}` : ttmEsc(group.name);
  const labels = isTop
    ? TTM_MACRO_GROUPS.map(g => g.name)
    : (group.dynamic ? (await ttmMacroGetMessageTemplates()).map(t => t.name) : group.items.map(i => i.name));

  // Пока ждали dynamic-список, меню могли уже закрыть или переключить на другой уровень -
  // не перерисовываем поверх того, что сейчас реально должно быть на экране
  if (!document.body.contains(menu) || ttmMacroCurrentGroup !== renderedGroup) return;

  menu.innerHTML = `
    <div class="ttm-macro-title">${title}</div>
    ${labels.map((label, i) => `
      <div class="ttm-macro-item" data-idx="${i}">
        <span class="ttm-macro-key">${i + 1}</span><span>${ttmEsc(label)}</span>
      </div>`).join('')}
    ${!isTop ? `<div class="ttm-macro-item" data-idx="back"><span class="ttm-macro-key">Esc</span><span>Назад</span></div>` : ''}
    <div class="ttm-macro-hint">Цифра или клик — выбрать${!isTop ? ' · Esc — назад' : ''} · 0 — закрыть меню</div>
  `;
  menu.querySelectorAll('.ttm-macro-item').forEach(item => {
    item.addEventListener('click', () => ttmMacroMenuSelect(item.dataset.idx));
  });
}

// getClientRects, а не offsetParent - у элементов с position:fixed offsetParent всегда null,
// даже когда они на экране (а модалки Angular Material как раз такие)
function ttmMacroVisible(el) {
  return !!el && el.getClientRects().length > 0;
}

// Все видимые поля комментария на экране прямо сейчас - никакую кнопку открытия не нажимаем,
// работаем только с тем, что уже отрисовано (карточки заданий, форма регистрации и т.п.)
// Свои окна расширения (панель «Звонки», лента, меню, поиск…) — НЕ поля ТТМ. Раньше их
// текстовые поля тоже считались «полями комментария» и сбивали поиск новой карточки
const TTM_OWN_UI_SEL = '#ttm-calls-panel, #ttm-float-panel, #ttm-settings-panel, #ttm-macro-backdrop, #ttm-macro-menu, #ttm-qs-host, #ttm-whatsnew, #ttm-macro-toast, #ttm-edge-launcher';
function ttmMacroVisibleCommentEditors() {
  return Array.from(document.querySelectorAll('.ql-editor[contenteditable="true"], textarea'))
    .filter(el => ttmMacroVisible(el) && !el.closest(TTM_OWN_UI_SEL));
}

// Вписать текст в поле комментария карточки и убедиться, что он там ОСТАЛСЯ. ТТМ после
// создания задания может перерисовать карточку — поле, в которое вписали, заменяется новым
// пустым. Поэтому каждый раз берём актуальное поле из карточки (по data-qa-id) и проверяем
async function ttmFillCardCommentVerified(cardQa, text, fallbackEditor) {
  const getCard = () => document.querySelector(`.task-card[data-qa-id="${cardQa}"]`);
  const getEditor = () => {
    const c = getCard();
    const ed = c && Array.from(c.querySelectorAll('.ql-editor[contenteditable="true"], textarea')).find(ttmMacroVisible);
    return ed || (fallbackEditor && document.contains(fallbackEditor) ? fallbackEditor : null);
  };
  const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const want = norm(text);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const ed = await ttmMacroWaitFor(getEditor, 5000);
    if (!ed) return { ok: false, reason: 'noeditor' };
    ttmMacroFillControl(ed, text);
    await ttmWaitUiSettled(getCard() || ed, { quietMs: 250, timeout: 4000 });
    const cur = getEditor();
    const val = cur ? norm(cur.tagName === 'TEXTAREA' ? cur.value : cur.innerText) : '';
    if (val.includes(want.slice(0, 40))) return { ok: true, editor: cur };
    console.log(`[TTM Macro] ✍️ текст пропал после вписывания (ТТМ перерисовал карточку?) — попытка ${attempt + 1}`);
  }
  return { ok: false, reason: 'wiped' };
}

// Ищет поле комментария: если задан taskTypeSubstring - только внутри карточки задания, чей
// заголовок типа содержит эту подстроку (например "ожидани" находит "Ожидание"); иначе - среди
// всех видимых карточек. Пустое поле предпочтительнее уже заполненного - логичнее дописывать
// туда, где ничего не введено, а не затирать чужой текст
function ttmMacroFindCommentEditor(taskTypeSubstring) {
  let editors = ttmMacroVisibleCommentEditors();
  if (taskTypeSubstring) {
    const re = new RegExp(taskTypeSubstring, 'i');
    editors = editors.filter(ed => {
      const card = ed.closest('.task-card');
      const typeEl = card && card.querySelector('[data-qa-id$="-header-type-name"]');
      return typeEl && re.test(typeEl.textContent || '');
    });
  }
  return editors.find(ttmMacroControlIsEmpty) || editors[0] || null;
}

// Общий обработчик макросов 2-4: одно окошко с именем, дальше без всяких форм ТТМ - просто
// вписываем "<Имя> <фраза>" в уже открытое поле комментария на экране. taskType задаёт, в какой
// именно карточке искать (например "ожидани" для "недозвона"); без него - любая открытая карточка
// Контакты, уже введённые в панели звонков (номер + имя, до трёх штук). createCallsPanel не
// пересоздаёт панель, если она уже есть - нужен только для того, чтобы поля вообще существовали
// в DOM. Берём только те строки, где вписан номер; пустое имя рядом с номером - "Клиент"
function ttmMacroGetCallsContacts() {
  createCallsPanel();
  const contacts = [];
  for (const n of [1, 2, 3]) {
    const phoneEl = document.getElementById(`cf-phone${n}`);
    const phone = phoneEl ? (phoneEl.value || '').trim() : '';
    if (!phone) continue;
    const nameEl = document.getElementById(`cf-name${n}`);
    const name = (nameEl && nameEl.value.trim()) || 'Клиент';
    contacts.push({ phone, name, source: 'звонок' });
  }
  return contacts;
}

// Контакты, уже сохранённые у самого тикета (боковая панель "Контакты"). Подтверждено вживую:
// data-qa-id вида "...-sidebar-contacts-contact-<N>-phone" и "...-contact-<N>-description" рядом.
// У заголовка группы ("Клиент" и т.п.) своего data-qa-id вида "...-sidebar-contacts-group-client" -
// он не заканчивается на "-phone", поэтому не попадает в список сам по себе
function ttmMacroGetTicketContacts() {
  const contacts = [];
  document.querySelectorAll('[data-qa-id*="-sidebar-contacts-contact-"][data-qa-id$="-phone"]').forEach(phoneEl => {
    if (!ttmMacroVisible(phoneEl)) return;
    const phone = ttmMacroParsePhone(phoneEl.textContent); // текст вида "Телефон 79600428198" - цифры вытащатся сами
    if (!phone) return;
    const descQa = (phoneEl.getAttribute('data-qa-id') || '').replace(/-phone$/, '-description');
    const nameEl = descQa && document.querySelector(`[data-qa-id="${descQa}"]`);
    const name = (nameEl && nameEl.textContent.trim()) || 'Клиент';
    contacts.push({ phone, name, source: 'тикет' });
  });
  return contacts;
}

// Оба источника вместе - из панели звонков и уже сохранённые у тикета. Если один и тот же номер
// встретился в обоих местах, оставляем только первое вхождение (панель звонков приоритетнее -
// она отражает то, что оператор ввёл прямо сейчас, для этого самого звонка)
function ttmMacroGetAllContacts() {
  const combined = [...ttmMacroGetCallsContacts(), ...ttmMacroGetTicketContacts()];
  const seen = new Set();
  return combined.filter(c => {
    if (seen.has(c.phone)) return false;
    seen.add(c.phone);
    return true;
  });
}

// Номер, имя и текст берутся из панели звонков, а не спрашиваются заново текстом - если там уже
// заполнен хотя бы один контакт. Несколько контактов - даём выбрать тем же меню, что и у F2
// (источник указан в скобках - "звонок" - введено в нашей панели, "тикет" - уже сохранён у
// самого тикета в боковой панели контактов). Ни одного - как раньше, спрашиваем имя текстом.
// После вставки текста жмём "ВЫПОЛНИТЬ" на той же карточке задания.
// ВАЖНО: кнопку "ВЫПОЛНИТЬ" ищу по тому же признаку (data-qa-id, оканчивающийся на "-submit-btn"),
// что подтвердил раньше только для одного конкретного типа задания ("Запрос клиента") - для
// остальных типов (в т.ч. "Ожидание") вживую не проверял, поэтому если кнопка не найдётся или
// не сработает как надо, текст всё равно останется вписанным, отправить можно будет вручную
// Простая вставка готового текста в уже открытое поле комментария - без номера/имени (это
// обращение к коллегам, не к клиенту) и без авто-нажатия "ВЫПОЛНИТЬ" - после вставки курсор
// остаётся в конце текста, можно сразу дописать своё и отправить вручную, когда готово
// Ставит курсор в конец нужной строки (если задан linePrefix) или в самый конец поля комментария
function ttmMacroFocusEditorLine(editor, linePrefix) {
  if (!editor) return;
  editor.focus();
  if (editor.isContentEditable) {
    const range = document.createRange();
    let targetNode = editor;
    if (linePrefix) {
      const p = Array.from(editor.querySelectorAll('p')).find(el => (el.textContent || '').trimStart().startsWith(linePrefix));
      if (p) targetNode = p;
    }
    range.selectNodeContents(targetNode);
    range.collapse(false);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  } else if (typeof editor.setSelectionRange === 'function') {
    const val = editor.value || '';
    let pos = val.length;
    if (linePrefix) {
      const idx = val.indexOf(linePrefix);
      if (idx !== -1) {
        const lineEnd = val.indexOf('\n', idx);
        pos = lineEnd === -1 ? val.length : lineEnd;
      }
    }
    editor.setSelectionRange(pos, pos);
  }
}

function ttmMacroGetTicketNumber(cardQa) {
  const fromCard = cardQa && (cardQa.match(/^ticket-(\d+)-/) || [])[1];
  if (fromCard) return fromCard;
  const fromUrl = getTicketNumberFromUrl();
  if (fromUrl) return fromUrl;
  const anyTicketEl = document.querySelector('[data-qa-id^="ticket-"]');
  const fromAnyQa = anyTicketEl && ((anyTicketEl.getAttribute('data-qa-id') || '').match(/^ticket-(\d+)-/) || [])[1];
  if (fromAnyQa) return fromAnyQa;
  if (typeof getPreRegistrationIncidentNumber === 'function') {
    const pre = getPreRegistrationIncidentNumber();
    if (pre) return pre;
  }
  return '';
}

function ttmMacroGetTicketCurator() {
  const custom = (DEPARTURE_CURATOR || '').trim();
  if (custom) return custom;
  const el = document.querySelector('[data-qa-id$="-curator-list-item-curator-id"] p.mat-line, [data-qa-id$="-curator-list-item-curator-id"] a.mat-line');
  const fromDom = el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '';
  if (fromDom && fromDom !== '—' && fromDom !== '-') return fromDom;
  return (AUTO_CURATOR_NAME || '').trim();
}

function ttmMacroInsertTemplate(templateText, taskType, focusLine) {
  const editor = ttmMacroFindCommentEditor(taskType);
  if (!editor) {
    ttmMacroToast('⚠️ Не нашёл открытое (пустое) поле комментария на экране', true);
    return;
  }
  ttmMacroFillControl(editor, templateText);
  ttmMacroFocusEditorLine(editor, focusLine);

  ttmMacroToast('✅ Текст вставлен — допиши своё и отправь вручную', false);
}

// Шаблон «ВЫЕЗД (бланк для ЗЛТП)»: номер ТТ подставляется из текущего тикета,
// телефон/добавочный/куратор — из настроек (куратор по умолчанию берётся из ТТ),
// пункты 1-6 остаются готовым бланком для ручного дописывания
function ttmMacroInsertDepartureBlank() {
  const editor = ttmMacroFindCommentEditor();
  if (!editor) {
    ttmMacroToast('⚠️ Не нашёл открытое (пустое) поле комментария на экране', true);
    return;
  }
  const card = editor.closest('.task-card');
  const cardQa = card && card.getAttribute('data-qa-id');
  const ticket = ttmMacroGetTicketNumber(cardQa);
  const unit = (AUTO_CURATOR_UNIT || 'НТП КЕУЗК').trim() || 'НТП КЕУЗК';
  const phone = (DEPARTURE_PHONE || '+7-800-181-18-44').trim() || '+7-800-181-18-44';
  const ext = (DEPARTURE_EXT || '').trim();
  const extPart = ext ? ` доб. ${ext}` : '';
  const curator = ttmMacroGetTicketCurator();
  const curatorPart = curator ? ` ${curator}` : '';

  const text = [
    'ВЫЕЗД',
    ticket || 'Номер ТТ',
    'Необходимые действия для ЗЛТП: проверить/восстановить линию до клиента',
    '',
    '1. Характер проблемы - ',
    '2. Выполненные проверки: диагностика',
    '3. Контактная информация абонента и фактический адрес - ',
    '4. Фактические тех. данные: кд порт',
    '5. Диагностика оборудования доступа - доступно',
    '6. Доп. информация:',
    `со стороны ${unit} для обратной связи выездного специалиста ${phone}${extPart} (куратор тт ${ticket || 'XXXXXXXX'}${curatorPart})`
  ].join('\n');

  ttmMacroFillControl(editor, text);
  ttmMacroFocusEditorLine(editor, '1. Характер проблемы -');
  if (ticket) {
    ttmMacroToast(`✅ Бланк «ВЫЕЗД» (ТТ ${ticket}) вставлен — допиши пункты и отправь вручную`, false);
  } else {
    ttmMacroToast('⚠️ Бланк «ВЫЕЗД» вставлен, но номер ТТ не распознан — впиши вручную', true, 7000);
  }
}

// Шаблон «МО авария»: вставляет запрос на привязку к аварии (СЕР / СОВА),
// выбирает Результат «Требуется проверка ОП», ставит галочку «Все подразделения»
// и выбирает Целевое подразделение «NOC Мониторинг СПД Запад». «ВЫПОЛНИТЬ» не жмём —
// оператор дописывает СЕР/СОВА и отправляет сам.
// «Привязать ГП/СИ → СЕР»: запуск ИЗ ТТМ — передаём в открытую карточку СЕР номер ТТ
// и параметры; СЕР (ser.js) пишет комментарий в своём формате, отмечает «Клиентский
// инцидент» и вписывает номер ТТ. Выбор самой аварии ГП/СИ остаётся нативным «связать с СИ».
// Данные для комментария СЕР — из самой карточки ТТМ («Об инциденте»):
// организация и ЭП — из текста данных регистрации (div.comment__text, строки «N. Поле: значение»),
// VIP — из «Категория клиента» в сайдбаре («Стандарт» → не VIP), SLA — «Осталось SLA» (запас — «Срок SLA»).
// null = поле не нашлось — макрос оставит прежнее значение по умолчанию
function ttmCollectSerCommentData() {
  const out = { type: '', ep: null, vip: null, sla: '' };
  // строки «N. Поле: значение» лежат в отдельных <p> — textContent всего блока склеил бы
  // их без переносов, и «Организация:» захватила бы весь хвост; собираем построчно
  const lines = [];
  document.querySelectorAll('.comment__text').forEach(el => {
    if (!ttmMacroVisible(el) || el.closest(TTM_OWN_UI_SEL)) return;
    const ps = el.querySelectorAll('p');
    if (ps.length) ps.forEach(p => lines.push(p.textContent || ''));
    else lines.push(el.textContent || '');
  });
  const all = lines.join('\n');
  const org = all.match(/Организация:\s*([^\n]+)/);
  if (org) out.type = org[1].trim();
  const ep = all.match(/ЭП:\s*(Да|Нет)/i);
  if (ep) out.ep = /да/i.test(ep[1]);
  if (!out.type) {
    const link = document.querySelector('[data-qa-id$="-sidebar-panel-client-block-link"]');
    if (link) out.type = (link.textContent || '').trim();
  }
  // значение поля сайдбара по подписи (mat-list-item: small-подпись → p-значение)
  const sidebarVal = (label) => {
    const items = document.querySelectorAll('mat-list-item, .mat-list-item');
    for (const item of items) {
      const l = item.querySelector('small, .mat-line');
      if (l && l.textContent.trim() === label) {
        const v = item.querySelector('p span, p');
        return v ? v.textContent.trim() : '';
      }
    }
    return '';
  };
  const cat = sidebarVal('Категория клиента');
  if (cat) out.vip = /vip|вип/i.test(cat);
  out.sla = sidebarVal('Осталось SLA') || sidebarVal('Срок SLA');
  return out;
}

// Диалог «Связать с СИ» (ttm-ticket-edit-link-network-ticket): после выбора результата
// сайт открывает его сам, либо по кнопке поиска у поля «Зависим от СИ». Путь макроса:
// вкладка «ГП/ПР» → строка с самой поздней «Дата окончания» (правило пользователя:
// из двух аварий берём ту, что действует дольше) → постобработку и «Сохранить» делает
// оператор, макрос ждёт номер в «Зависим от СИ» и возвращает его для СЕР/CEP.
// status: 'ok' — привязано (acc — номер), 'cancelled' — отмена/не дождались,
// 'nodialog' — диалог не открылся (другая разметка сайта — запасной поиск в карточке)
async function ttmMacroLinkSiViaDialog(cardQa) {
  const linkedInput = () => document.querySelector(`[data-qa-id^="${cardQa}-"][data-qa-id$="-linked-tt-number-input"]`)
    || document.querySelector('[data-qa-id$="-linked-tt-number-input"]');
  // номер уже стоит в «Зависим от СИ» (привязали раньше) — лупу/диалог не открываем,
  // сразу берём номер и идём искать аварию в СЕР/CEP
  const already = linkedInput();
  const alreadyVal = already ? (already.value || '').trim() : '';
  if (alreadyVal && /\d/.test(alreadyVal)) return { status: 'ok', acc: alreadyVal };
  const findDlg = () => {
    // два вида диалога: «Связать с СИ» (строки с чекбоксом) и «Групповые события»
    // (ttm-ticket-global-problem-list — выбор кликом по ссылке-номеру, сверено по снимку)
    const el = document.querySelector('ttm-ticket-edit-link-network-ticket, ttm-ticket-editor-global-problem, ttm-ticket-global-problem-list');
    return el && el.getClientRects().length ? el : null;
  };
  let dlg = await ttmMacroWaitFor(findDlg, 2500);
  if (!dlg) {
    const searchBtn = document.querySelector(`[data-qa-id^="${cardQa}-"][data-qa-id$="-linked-tt-number-search-btn"]`);
    if (searchBtn) searchBtn.click();
    dlg = await ttmMacroWaitFor(findDlg, 5000);
  }
  if (!dlg) return { status: 'nodialog', acc: '' };

  // Галочку/аварию НЕ выбираем автоматически (просьба пользователя): оператор проставляет
  // аварию сам, заполняет «Настройку постобработки» и жмёт «Сохранить» — макрос продолжает
  // сам, дождавшись номер в «Зависим от СИ» (цикл ниже)
  ttmMacroToast('🔗 Проставь аварию сам (галочка/номер), заполни «Настройку постобработки» и нажми «Сохранить» — продолжу сам', false, 12000);

  const deadline = Date.now() + 5 * 60 * 1000;
  let goneAt = 0;
  while (Date.now() < deadline) {
    const inp = linkedInput();
    const val = inp ? (inp.value || '').trim() : '';
    if (val && /\d/.test(val)) return { status: 'ok', acc: val };
    if (!document.contains(dlg) || !dlg.getClientRects().length) {
      if (!goneAt) goneAt = Date.now();
      // после «Сохранить» номер встаёт не мгновенно — даём 2 с; пусто после этого = «Отмена»
      if (Date.now() - goneAt > 2000) {
        ttmMacroToast('⚠️ Диалог «Связать с СИ» закрыт без сохранения — привязка отменена', true, 8000);
        return { status: 'cancelled', acc: '' };
      }
    } else goneAt = 0;
    await ttmMacroSleep(400);
  }
  ttmMacroToast('⚠️ Не дождался «Сохранить» в диалоге «Связать с СИ» (5 мин) — привязка отменена', true, 9000);
  return { status: 'cancelled', acc: '' };
}

async function ttmMacroLinkGpSi() {
  const m = location.href.match(/;id=(\d+)/);
  const tt = m ? m[1] : '';
  if (!tt) { ttmMacroToast('⚠️ Не определил номер ТТ из URL карточки', true); return; }
  let editor = ttmMacroFindCommentEditor();
  if (!editor) { ttmMacroToast('⚠️ Привязка ГП/СИ: нет открытого поля комментария — прими задачу и повтори', true, 8000); return; }
  const card = editor.closest('.task-card');
  const cardQa = card && card.getAttribute('data-qa-id');

  // 1) Результат = «Связать с СИ» (отправку задачи НЕ делаем).
  //    На сайте пункт называется именно «Связать с СИ»; написание без «с» — запасной вариант
  if (cardQa) {
    const resultSelector = `[data-qa-id^="${cardQa}-result-group-"][data-qa-id$="-rule-id-select-search"] mat-select`;
    const ok = await new Promise((resolve) => {
      callsSelectMatOption(resultSelector, ['Связать с СИ', 'Связать СИ'], null, 'Связать с СИ', resolve, { maxAttempts: 50 });
    });
    if (!ok) { ttmMacroToast('⚠️ Не нашёл «Связать с СИ» в поле «Результат» — выбери вручную и повтори', true, 9000); return; }
  }

  // 2) Путь через диалог «Связать с СИ»: вкладка «ГП/ПР», строка с самой поздней
  //    «Дата окончания»; постобработку и «Сохранить» делает оператор. Номер аварии
  //    берём из поля «Зависим от СИ», куда он встаёт после сохранения
  let acc = '';
  if (cardQa) {
    const link = await ttmMacroLinkSiViaDialog(cardQa);
    if (link.status === 'cancelled') return;
    acc = link.acc || '';
    if (link.status === 'nodialog') {
      // запасной вариант: селект/поле аварии прямо в карточке (другая разметка сайта)
      const accSelect = document.querySelector(`[data-qa-id^="${cardQa}-result-group-"][data-qa-id*="acc"] mat-select`)
        || document.querySelector(`[data-qa-id^="${cardQa}-result-group-"][data-qa-id*="global"] mat-select`);
      if (accSelect) {
        // берём именно значение, а не плейсхолдер («Номер аварии…») — иначе CEP искал бы мусор
        const valEl = accSelect.querySelector('.mat-select-value-text, .mat-mdc-select-value-text');
        acc = valEl ? valEl.textContent.trim() : '';
        if (!acc && !accSelect.querySelector('.mat-select-placeholder')) acc = (accSelect.textContent || '').trim();
      }
      const accInput = document.querySelector(`[data-qa-id^="${cardQa}-result-group-"] input[type="text"]`);
      if (!acc && accInput) acc = (accInput.value || '').trim();
    }
  }
  if (acc && !/\d/.test(acc)) acc = ''; // подпись/номер всегда содержит цифры

  // 3) «+» в пустой комментарий (после диалога карточка могла перерисоваться)
  editor = ttmMacroFindCommentEditor() || editor;
  ttmMacroFillControl(editor, '+');
  await ttmMacroSleep(250);

  // 4) Передаём связку в СЕР: фон найдёт открытую карточку СЕР и впишет комментарий
  //    («Клиентский инцидент» + номер ТТ). «ВЫПОЛНИТЬ» в ТТМ НЕ нажимаем.
  //    Данные комментария (организация, ЭП, VIP, SLA) берём из карточки ТТМ, а не хардкодим
  const cd = ttmCollectSerCommentData();
  const serType = cd.type || 'РВБ';
  const serEp = cd.ep === null ? true : cd.ep;
  const serVip = cd.vip; // null (не определился) сохраняем — флаг VIP тогда не ставим
  const serSla = cd.sla || '';
  console.log('[TTM Macro] 🔗 данные для СЕР из ТТМ:', { type: serType, ep: serEp, vip: serVip, sla: serSla });
  ttmMacroToast('🔄 Привязка ГП/СИ: «Связать с СИ» + «+» готовы, отправляю в СЕР ТТ ' + tt + (acc ? ' / авария ' + acc : '') + '…', false, 6000);
  chrome.runtime.sendMessage({ action: 'serLinkFromTtm', tt, acc, type: serType, sla: serSla, ep: serEp, vip: serVip, needSi: true }, (res) => {
    if (chrome.runtime.lastError) { ttmMacroToast('⚠️ Фон недоступен: ' + chrome.runtime.lastError.message, true); return; }
    if (res && res.ok && res.pending) ttmMacroToast('🔄 СЕР: комментарий (ТТ ' + tt + ') встанет на карточке аварии, когда она откроется после CEP. «ВЫПОЛНИТЬ» в ТТМ нажми сам', false, 8000);
    else if (res && res.ok) ttmMacroToast('✅ СЕР заполнен: комментарий + «Клиентский инцидент» + ТТ ' + tt + '. «ВЫПОЛНИТЬ» в ТТМ нажми сам', false, 7000);
    else ttmMacroToast('⚠️ ' + ((res && res.message) || 'Не нашёл открытую карточку СЕР — открой её и повтори'), true, 8000);
  });

  // 5) CEP: открываем поиск аварии и ищем по номеру/подписи (префиксы и теги — в ⚙ → CEP).
  //    TG/ПРМОН из идентификаторов звонка едут вместе с номером: TG — тегом, ПРМОН — вариантом поиска
  if (FEATURE_FLAGS.cepAutoSearch) {
    if (acc) {
      let idText = '';
      if (document.getElementById('ttm-calls-panel') && typeof callsGetValues === 'function') idText = callsGetValues().identifier || '';
      else {
        const d = await chrome.storage.local.get({ callDraft: null });
        idText = (d.callDraft && d.callDraft.identifier) || '';
      }
      const cepIds = ttmCepFromIdTags(idText);
      chrome.runtime.sendMessage({ action: 'cepSearchFromTtm', acc, tt, callTags: cepIds.tags, callNumbers: cepIds.numbers }, (res) => {
        if (chrome.runtime.lastError) { ttmMacroToast('⚠️ CEP: фон недоступен: ' + chrome.runtime.lastError.message, true); return; }
        if (res && res.ok) ttmMacroToast('🔎 CEP: открыт поиск аварии ' + acc, false, 6000);
        else ttmMacroToast('⚠️ ' + ((res && res.message) || 'Не удалось открыть CEP'), true, 8000);
      });
    } else {
      ttmMacroToast('⚠️ Номер аварии не определился — поиск CEP не открыт. Впиши номер в CEP вручную', true, 9000);
    }
  }
}

let ttmMacroMoOutageBusy = false;
async function ttmMacroMoOutage() {
  if (ttmMacroMoOutageBusy) {
    console.log('[TTM Macro] ⏳ «МО авария» уже выполняется — повторный запуск проигнорирован');
    return;
  }
  ttmMacroMoOutageBusy = true;
  try {
    await ttmMacroMoOutageInner();
  } finally {
    ttmMacroMoOutageBusy = false;
  }
}

async function ttmMacroMoOutageInner() {
  const editor = ttmMacroFindCommentEditor();
  if (!editor) {
    ttmMacroToast('⚠️ Не нашёл открытое (пустое) поле комментария на экране', true);
    return;
  }

  const text = [
    'Добрый день, коллеги, просьба привязать к аварии',
    'СЕР - ',
    'СОВА - '
  ].join('\n');
  ttmMacroFillControl(editor, text);

  const card = editor.closest('.task-card');
  const cardQa = card && card.getAttribute('data-qa-id');
  if (!card || !cardQa) {
    ttmMacroFocusEditorLine(editor, 'СЕР -');
    ttmMacroToast('⚠️ Текст «МО авария» вставлен, но карточку задания не нашёл — выбери результат и подразделение вручную', true, 8000);
    return;
  }

  const resultSelector = `[data-qa-id^="${cardQa}-result-group-"][data-qa-id$="-rule-id-select-search"] mat-select`;
  const checkboxSelector = `[data-qa-id^="${cardQa}-result-group-"][data-qa-id$="-all-target-unit-id-checkbox"]`;
  const targetUnitSelector = `[data-qa-id^="${cardQa}-result-group-"][data-qa-id$="-target-unit-id-select-search"] mat-select`;

  ttmMacroToast('🔄 МО авария: выбираю «Требуется проверка ОП» → «Все подразделения» → «NOC Мониторинг СПД Запад»…', false, 6000);

  // 1) Выбираем «Результат»: Требуется проверка ОП
  const resultOk = await new Promise((resolve) => {
    callsSelectMatOption(resultSelector, ['Требуется проверка ОП'], null, 'Требуется проверка ОП', resolve, { maxAttempts: 30 });
  });
  if (!resultOk) {
    ttmMacroFocusEditorLine(editor, 'СЕР -');
    ttmMacroToast('⚠️ Текст вставлен, но не нашёл «Требуется проверка ОП» в поле «Результат» — выбери вручную', true, 9000);
    return;
  }

  await ttmMacroSleep(250);

  // 2) Ставим галочку «Все подразделения» (разблокируется после выбора результата)
  const findAllUnitsCb = () => {
    const byQa = document.querySelector(checkboxSelector);
    if (byQa) return byQa;
    return Array.from(card.querySelectorAll('mat-checkbox')).find(el => /все подразделения/i.test(el.textContent || '')) || null;
  };
  const isCbEnabled = (el) => {
    if (!el || el.classList.contains('mat-checkbox-disabled')) return false;
    const inp = el.querySelector('input[type="checkbox"]');
    return !inp || !inp.disabled;
  };
  const isCbChecked = (el) => {
    if (!el) return false;
    if (el.classList.contains('mat-checkbox-checked')) return true;
    const inp = el.querySelector('input[type="checkbox"]');
    return !!(inp && (inp.checked || inp.getAttribute('aria-checked') === 'true'));
  };

  let cbOk = false;
  const cb = await ttmMacroWaitFor(() => {
    const el = findAllUnitsCb();
    return isCbEnabled(el) ? el : null;
  }, 4000);

  if (cb) {
    if (isCbChecked(cb)) {
      cbOk = true;
    } else {
      const clickTarget = cb.querySelector('input[type="checkbox"]') || cb.querySelector('label.mat-checkbox-layout') || cb;
      clickTarget.click();
      cbOk = !!(await ttmMacroWaitFor(() => isCbChecked(cb), 2000));
      // Даём Angular подгрузить полный список подразделений после включения галочки
      await ttmMacroSleep(450);
    }
  } else {
    console.warn('[TTM Macro] ⚠️ Чекбокс «Все подразделения» не найден или остался заблокирован');
  }

  // 3) Выбираем «Целевое подразделение»: NOC Мониторинг СПД Запад
  const targetReady = await ttmMacroWaitFor(() => {
    const el = document.querySelector(targetUnitSelector);
    return (el && el.getAttribute('aria-disabled') !== 'true') ? el : null;
  }, 4000);

  let unitOk = false;
  if (targetReady) {
    unitOk = await new Promise((resolve) => {
      callsSelectMatOption(targetUnitSelector, ['NOC Мониторинг СПД Запад'], null, 'NOC Мониторинг СПД Запад', resolve, { maxAttempts: 40 });
    });
  }

  ttmMacroFocusEditorLine(editor, 'СЕР -');

  if (unitOk) {
    ttmMacroToast('✅ МО авария готова: «Требуется проверка ОП» → «Все подразделения» → «NOC Мониторинг СПД Запад». Допиши СЕР/СОВА и отправь', false, 7000);
  } else {
    ttmMacroToast(
      `⚠️ «Требуется проверка ОП»${cbOk ? ' и «Все подразделения»' : ''} выбраны, но «NOC Мониторинг СПД Запад» не удалось выбрать автоматически — довыбери вручную и допиши СЕР/СОВА`,
      true,
      9000
    );
  }
}

async function ttmMacroInsertComment({ title, suffix, taskType, resultOption, resultSearchText, waitTime = '00:30', askNoAnswerCount = false }) {
  // «Клиент не отвечает»: маленький запрос, сколько раз не ответил — счётчик уходит в текст («Н/О 2»)
  if (askNoAnswerCount) {
    const n = await ttmMacroPickOption(`${title} — сколько раз не ответил?`, ['1', '2', '3']);
    if (n === null) return; // отмена — страницу не трогаем
    suffix = `${suffix} ${n + 1}`;
  }
  const contacts = ttmMacroGetAllContacts();
  let phone = '';
  let name = '';

  if (contacts.length > 1) {
    const idx = await ttmMacroPickOption(title, contacts.map(c => `${c.phone} — ${c.name} (${c.source})`));
    if (idx === null) return; // отмена - ничего на странице не трогаем
    ({ phone, name } = contacts[idx]);
  } else if (contacts.length === 1) {
    ({ phone, name } = contacts[0]);
  } else {
    const typed = await ttmMacroPrompt({
      title,
      hint: 'Нет ни одного известного номера (ни в панели звонков, ни у тикета) - впиши имя обратившегося вручную',
      value: '',
      okLabel: 'Вставить',
      compact: true
    });
    if (typed === null) return;
    name = typed.trim() || 'Клиент';
  }

  const editor = ttmMacroFindCommentEditor(taskType);
  if (!editor) {
    ttmMacroToast(taskType
      ? '⚠️ Не нашёл открытое поле комментария в задании «Ожидание» на экране'
      : '⚠️ Не нашёл открытое (пустое) поле комментария на экране', true);
    return;
  }
  const card = editor.closest('.task-card');

  const cardQa = card && card.getAttribute('data-qa-id');
  const text = phone ? `${ttmMacroPhoneNo7(phone)} - ${name} ${suffix}` : `${name} ${suffix}`;
  ttmMacroFillControl(editor, text);

  // Порядок важен: сначала «Результат» (у «Согласования ожидания» поле «Время приостановки»
  // появляется/пересчитывается только после него), потом время, потом «ВЫПОЛНИТЬ»
  if (resultOption && card && cardQa) {
    await ttmWaitUiSettled(card, { quietMs: 200, timeout: 5000 });
    const res = await ttmSelectMatOption(
      `[data-qa-id^="${cardQa}-result-group-"][data-qa-id$="-rule-id-select-search"] mat-select`,
      { match: [resultOption], search: resultSearchText || resultOption, label: '', timeout: 8000 }
    );
    if (!res.ok) {
      ttmMacroToast(`⚠️ Текст вписан: «${text}». ${ttmSelectProblemText(res, '«Результат»', resultOption)} — выбери вручную, поставь время и нажми «ВЫПОЛНИТЬ»`, true, 10000);
      return;
    }
    await ttmWaitUiSettled(card, { quietMs: 250, timeout: 6000 });
  }

  const timeSet = await ttmMacroSetWaitingTime(card, waitTime, !!resultOption);
  if (!timeSet) return;

  if (!card) {
    ttmMacroToast(`✅ Вписано: «${text}» — карточку задания не нашёл, нажми «ВЫПОЛНИТЬ» вручную`, true, 8000);
    return;
  }
  // раньше «ВЫПОЛНИТЬ» жалась сразу после вписывания — форма ещё не успевала проверить поля
  await ttmMacroSubmitCardSafely(card, {
    text,
    successText: `✅ Выполнено: «${text}»${resultOption ? ` (приостановка ${waitTime === '01:00' ? 'на 1 час' : waitTime})` : ''}`
  });
}

// Обязательное «Время приостановки» (ЧЧ:ММ) с переключателем «в часах»/«окончание» — без него
// форма невалидна и ВЫПОЛНИТЬ молча ничего не делает. Ждём поле (после «Результата» оно может
// появиться не сразу), выбираем «в часах», вписываем время и проверяем, что оно встало.
// hasResult: «Результат» уже выбран — тогда поле обязательно; без результата поля может не быть
async function ttmMacroSetWaitingTime(card, waitTime, hasResult) {
  let waitingInput = card && card.querySelector('[data-qa-id$="-waiting-time-input"]');
  if (card && hasResult && !waitingInput) {
    waitingInput = await ttmMacroWaitFor(() => card.querySelector('[data-qa-id$="-waiting-time-input"]'), 5000);
  }
  if (waitingInput) {
    const hoursRadio = card.querySelector('[data-qa-id$="-suspend-time-hours-radio-btn"] input[type="radio"]');
    if (hoursRadio && !hoursRadio.checked) {
      hoursRadio.click();
      hoursRadio.dispatchEvent(new Event('change', { bubbles: true }));
      await ttmWaitUiSettled(card, { quietMs: 150, timeout: 3000 });
      // после переключения Angular мог перерисовать поле — берём актуальное
      waitingInput = card.querySelector('[data-qa-id$="-waiting-time-input"]') || waitingInput;
    }
    waitingInput.focus();
    ttmMacroFillControl(waitingInput, waitTime);
    waitingInput.dispatchEvent(new Event('blur', { bubbles: true }));
    const digits = waitTime.replace(/\D/g, '');
    const timeOk = await ttmMacroWaitFor(() => {
      const cur = card.querySelector('[data-qa-id$="-waiting-time-input"]') || waitingInput;
      return cur.value.replace(/\D/g, '') === digits ? true : null;
    }, 2000);
    if (!timeOk) {
      ttmMacroToast(`⚠️ «Время приостановки» ${waitTime} не встало — впиши вручную и нажми «ВЫПОЛНИТЬ»`, true, 10000);
      return false;
    }
    return true;
  }
  if (hasResult) {
    ttmMacroToast('⚠️ «Результат» готов, но поле «Время приостановки» не появилось — проверь карточку и нажми «ВЫПОЛНИТЬ»', true, 10000);
    return false;
  }
  return true;
}

// F2 → «🤝 Согласовать ожидание»: три результата одним пунктом (проверка/мониторинг со стороны
// клиента, информация/диагностика от клиента, передача менеджеру КБ). Работает как КНО: на любой
// принятой открытой задаче (не ожидание/согласование — сначала «Требуется ожидание»), результат,
// «Время приостановки» (спрашивается каждый раз) и «ВЫПОЛНИТЬ» сам. Комментарий оператор вписывает
// сам ДО запуска; пустой комментарий — «+», результат и время ставятся, но «ВЫПОЛНИТЬ» не жмётся
async function ttmMacroAgreeWaiting() {
  const RESULTS = [
    { name: 'Ожидание проверки/мониторинг со стороны клиента', search: 'Ожидание проверки' },
    { name: 'Ожидание информации/диагностики от клиента', search: 'Ожидание информации' },
    { name: 'Административный/коммерческий вопрос. Передача менеджеру КБ', search: 'менеджеру КБ' }
  ];
  const ri = await ttmMacroPickOption('🤝 Согласовать ожидание — результат', RESULTS.map(r => r.name));
  if (ri === null) return; // отмена — страницу не трогаем
  const ti = await ttmMacroPickOption('🤝 Согласовать ожидание — время приостановки', ['1 час', '4 часа', '24 часа', 'Своё время…']);
  if (ti === null) return;
  let waitTime = ['01:00', '04:00', '24:00'][ti] || '';
  if (!waitTime) {
    const typed = await ttmMacroPrompt({ title: '🤝 Время приостановки (ЧЧ:ММ)', hint: 'Например 02:30', value: '01:00', okLabel: 'Дальше', compact: true });
    if (typed === null) return;
    waitTime = typed.trim();
    if (!/^\d{1,2}:\d{2}$/.test(waitTime)) { ttmMacroToast('⚠️ Время в формате ЧЧ:ММ (например 02:30) — повтори', true, 8000); return; }
  }

  // Как КНО: последняя принятая открытая задача; не ожидание/согласование — создаём ожидание
  const acceptedOpen = Array.from(document.querySelectorAll('.task-card'))
    .filter(c => c.querySelector('.ql-editor, textarea') && !c.querySelector('[data-qa-id$="-pick-up-btn"]'));
  const cur = acceptedOpen[acceptedOpen.length - 1];
  const curType = ((cur && cur.querySelector('[data-qa-id$="-header-type-name"]') || {}).textContent || '');
  if (!cur || !/ожидани|согласован/i.test(curType)) {
    const ok = await ttmMacroEnsureWaitingTask();
    if (!ok) return;
  } else if (!ttmMacroFindCommentEditor('ожидани|согласован')) {
    const head = cur.querySelector('.task-top') || cur.querySelector('.task__task-number') || cur;
    head.click();
    await ttmMacroWaitFor(() => ttmMacroFindCommentEditor('ожидани|согласован'), 4000);
  }
  const editor = ttmMacroFindCommentEditor('ожидани|согласован') || ttmMacroFindCommentEditor();
  if (!editor) { ttmMacroToast('⚠️ Не нашёл открытое поле комментария в задании «Ожидание/Согласование» — прими задачу и повтори', true, 8000); return; }
  const card = editor.closest('.task-card');
  const cardQa = card && card.getAttribute('data-qa-id');
  const commentEmpty = ttmMacroControlIsEmpty(editor);
  if (commentEmpty) ttmPlusIfEmptyComment(card);

  if (card && cardQa) {
    await ttmWaitUiSettled(card, { quietMs: 200, timeout: 5000 });
    const res = await ttmSelectMatOption(
      `[data-qa-id^="${cardQa}-result-group-"][data-qa-id$="-rule-id-select-search"] mat-select`,
      { match: [RESULTS[ri].name], search: RESULTS[ri].search, label: '', timeout: 8000 });
    if (!res.ok) {
      ttmMacroToast(`⚠️ ${ttmSelectProblemText(res, '«Результат»', RESULTS[ri].name)} — выбери вручную, поставь время и нажми «ВЫПОЛНИТЬ»`, true, 10000);
      return;
    }
    await ttmWaitUiSettled(card, { quietMs: 250, timeout: 6000 });
  }
  const timeSet = await ttmMacroSetWaitingTime(card, waitTime, true);
  if (!timeSet) return;

  if (commentEmpty) {
    ttmMacroToast('⚠️ Комментарий пуст — поставил «+», результат и время. Впиши комментарий сам и нажми «ВЫПОЛНИТЬ»', true, 10000);
    return;
  }
  const text = (editor.textContent || editor.value || '').trim();
  await ttmMacroSubmitCardSafely(card, {
    text,
    successText: `✅ Согласовано: «${RESULTS[ri].name}» (приостановка ${waitTime})`
  });
}

// "Подтвердил закрытие" - отдельный сценарий, устроен сложнее, чем просто вписать комментарий.
// Подтверждено вживую по присланным страницам (задание "Закрытие" на тикете):
// 1. Поле "Результат" (mat-select, data-qa-id вида "...-result-group-<N>-rule-id-select-search")
//    нужно выбрать РАНЬШЕ "ВЫПОЛНИТЬ" - вариант "Решение инцидента подтверждено предст. клиента".
//    Подразделение ("Архив") подставляется само следом за этим, отдельно выбирать не нужно.
// 2. После "ВЫПОЛНИТЬ" появляется диалог "Подтверждение" с текстом про создание задания
//    "Ожидание оценки LP" - жмём "ДА" (data-qa-id="confirm-dialog-accept-btn", подтверждён вживую).
// Поле "Результат" ищем ИМЕННО в той карточке, где поле комментария - по её собственному
// data-qa-id как префиксу, чтобы не задеть результат другого открытого задания на той же странице
async function ttmMacroConfirmClosure(opts = {}) {
  // opts: phrase (фраза в комментарии), title, successLabel — для «Автоподтверждения»
  // тот же сценарий, что у закрытия, только фраза другая (v2.35.1)
  const phrase = opts.phrase || 'согласовано закрытие заявки';
  const title = opts.title || '✅ Закрытие заявки';
  const successLabel = opts.successLabel || 'Закрытие подтверждено';
  // Номер и имя в одном окошке сразу, а не два окошка подряд. Известные контакты (панель
  // звонков, сам тикет) показаны списком снизу - клик подставляет их в поля, можно поправить
  const known = ttmMacroGetAllContacts();

  const answer = await ttmMacroAskPhoneAndName({
    title,
    hint: 'Телефон и имя - по телефону. Или вставь текст из письма ниже - по почте',
    knownContacts: known,
    emailField: true,
    okLabel: 'Закрыть',
    commentField: opts.commentField !== false, // автоподтверждение просит окно без поля комментария
    emailTextRequired: !!opts.emailTextRequired // автоподтверждение по почте - только текст письма
  });
  if (answer === null) return; // отмена - ничего на странице не трогаем
  if (answer.email) return ttmMacroEmailClosure(answer.email, answer.files, answer.autoSubmit); // закрытие по почте
  const { phone, name } = answer;

  const editor = ttmMacroFindCommentEditor();
  console.log('[TTM Macro] 🔍 поле комментария найдено?', !!editor, editor);
  if (!editor) {
    ttmMacroToast('⚠️ Не нашёл открытое (пустое) поле комментария на экране', true);
    return;
  }
  const card = editor.closest('.task-card');
  const cardQa = card && card.getAttribute('data-qa-id');
  console.log('[TTM Macro] 🔍 карточка задания найдена?', !!card, '| data-qa-id:', cardQa);
  if (!card || !cardQa) {
    ttmMacroToast('⚠️ Не нашёл карточку задания вокруг поля комментария', true);
    return;
  }

  let text = phone ? `${ttmMacroPhoneNo7(phone)} - ${name} ${phrase}` : `${name} ${phrase}`;
  if (answer.comment) text += `. ${answer.comment}`; // свой комментарий - после стандартной фразы
  ttmMacroFillControl(editor, text);

  // "Результат" здесь нужно выбрать явно - в отличие от "Запроса клиента", где он уже стоит по
  // умолчанию. Остальное (ожидание "Целевого подразделения", пауза, ВЫПОЛНИТЬ, диалог) - общая
  // логика с "Обращением клиента", вынесена в ttmMacroRunCardSubmit
  const closed = await ttmMacroRunCardSubmit({
    card,
    cardQa,
    text,
    successText: `✅ ${successLabel}: «${text}»`,
    resultOption: opts.resultOption || 'Решение инцидента подтверждено предст. клиента',
    resultSearchText: opts.resultSearchText || 'Решение инцидента подтверждено'
  });
  // Закрытие реально подтверждено («ДА» нажато) - отмечаем для статистики «закрыто»
  if (closed) {
    const ticket = (cardQa.match(/^ticket-(\d+)-/) || [])[1] || getTicketNumberFromUrl();
    if (ticket) {
      chrome.storage.local.get({ closedLog: [] }, (d) => {
        const l = (d.closedLog || []).filter(r => String(r.ticket) !== String(ticket));
        l.push({ ticket: String(ticket), at: Date.now() });
        chrome.storage.local.set({ closedLog: l.slice(-2000) });
      });
    }
  }
}

// «Автоподтверждение» (F2 → 1 → 2): тот же сценарий, что у закрытия (телефон/почта,
// результат, «ВЫПОЛНИТЬ» + «ДА»), но (v2.59.0): «Результат» — «Автоподтверждение клиентом»
// вместо «Решение инцидента подтверждено…»; по телефону фраза — «клиент не берет
// длительное время» вместо «автоподтверждение»; по почте — ТОЛЬКО текст письма,
// без стандартных фраз и запасного текста (пустое поле не даёт закрыть).
// Поля «Комментарий» в окне нет — оно только у закрытия
async function ttmMacroAutoConfirm() {
  return ttmMacroConfirmClosure({
    phrase: 'клиент не берет длительное время',
    title: '🤖 Автоподтверждение',
    successLabel: 'Автоподтверждение выполнено',
    commentField: false,
    emailTextRequired: true,
    resultOption: 'Автоподтверждение клиентом',
    resultSearchText: 'Автоподтверждение'
  });
}

function ttmMacroRecordClosedTicket(cardQa) {
  const ticket = (cardQa && (cardQa.match(/^ticket-(\d+)-/) || [])[1]) || getTicketNumberFromUrl();
  if (!ticket) return;
  chrome.storage.local.get({ closedLog: [] }, (d) => {
    const l = (d.closedLog || []).filter(r => String(r.ticket) !== String(ticket));
    l.push({ ticket: String(ticket), at: Date.now() });
    chrome.storage.local.set({ closedLog: l.slice(-2000) });
  });
}

// Закрытие по ПОЧТЕ: та же самая логика, что и со звонком (вписать комментарий -> выбрать
// «Решение инцидента подтверждено предст. клиента» -> дождаться «Целевого подразделения»),
// и ТОЛЬКО ПОСЛЕ ЭТОГО открыть скрепку для прикрепления письма (иначе модалка вложения
// перекрывала mat-select и ломала выбор «Результата»!). Как только оператор прикрепит письмо
// и нажмёт «ВЫПОЛНИТЬ» → «ДА», тикет также автоматически засчитается в статистику закрытых.
// ============ Окно ОПМ для задачи «Ожидание провайдера» ============
// Письмо, брошенное на такую задачу, открывает окно «комментарий + письмо» (как при закрытии,
// но БЕЗ закрытия задачи). Кнопки «Запрос ОПМ»/«Ответ ОПМ» добавляют строку-заголовок
// «Запрос ОПМ -------------------------» перед текстом раздела — видно где запрос, где ответ.
// «Добавить» жмёт оператор.
const TTM_OPM_SEPARATOR = '-------------------------';
// Каждый раздел начинается строкой-заголовком с разделителем: «Ответ ОПМ -------------------------».
// Так видно, где запрос, а где ответ: текст раздела идёт под его заголовком, следующий заголовок
// открывает следующий раздел. Кнопка добавляет такую строку перед текущим текстом
function ttmOpmApplyHeader(text, header) {
  const line = header + ' ' + TTM_OPM_SEPARATOR;
  const t = String(text || '');
  if (!t.trim()) return line + '\n';
  return line + '\n' + t;
}

function ttmCardIsWaitingProvider(card) {
  const t = card && card.querySelector('.task__type-name');
  return /ожидание\s+пров/i.test((t && t.textContent) || '');
}

function ttmMacroOpmDialog(card, files) {
  return new Promise((resolve) => {
    // стили макросов инжектируются лениво — без них окно белое и «в потоке» страницы
    ttmMacroEnsureStyle();
    const taskNum = ((card.querySelector('.task__task-number') || {}).textContent || '').trim();
    const backdrop = document.createElement('div');
    backdrop.id = 'ttm-macro-backdrop';
    backdrop.className = 'ttm-macro-backdrop';
    // Визуал один в один как у окна «Закрыть по почте»: стили макросов привязаны к id
    backdrop.innerHTML = `
      <div class="ttm-macro-dialog" id="ttm-macro-dialog" role="dialog" aria-label="ОПМ — комментарий и письмо">
        <div class="ttm-macro-title">📨 ОПМ — ожидание провайдера${taskNum ? ' · ' + ttmEsc(taskNum) : ''}</div>
        <div class="ttm-macro-sub">Комментарий + письмо, как при закрытии по почте. Задача НЕ закрывается; «Добавить» нажмёшь сам.</div>
        <div class="ttm-macro-sub">Текст комментария (текст письма подставится сам):</div>
        <textarea id="ttm-opm-text" placeholder="Текст комментария"></textarea>
        <div class="ttm-macro-presets">
          <button type="button" class="ttm-macro-preset-chip" id="ttm-opm-req" title="Подписать раздел «Запрос ОПМ» перед комментарием">Запрос ОПМ</button>
          <button type="button" class="ttm-macro-preset-chip" id="ttm-opm-resp" title="Подписать раздел «Ответ ОПМ» перед комментарием">Ответ ОПМ</button>
        </div>
        <div class="ttm-macro-sub" style="padding-top:6px;">Кнопки добавляют строку-заголовок «Запрос ОПМ -------------------------» / «Ответ ОПМ -------------------------» перед текстом — под заголовком текст этого раздела, так видно где запрос, где ответ</div>
        <div class="ttm-macro-sub" style="margin-top:6px;">Письмо — прикреплю сам:</div>
        <label class="ttm-macro-drop" id="ttm-opm-drop" tabindex="0">
          <input type="file" id="ttm-opm-file" multiple style="display:none;">
          <span>Перетащи файл письма сюда, вставь Ctrl+V или нажми, чтобы выбрать</span>
        </label>
        <div class="ttm-macro-files" id="ttm-opm-files"></div>
        <div class="ttm-macro-actions">
          <button type="button" class="ttm-macro-btn cancel">Отмена</button>
          <button type="button" class="ttm-macro-btn primary ok">Отправить</button>
        </div>
      </div>`;
    document.body.appendChild(backdrop);
    const textInput = backdrop.querySelector('#ttm-opm-text');
    const filesBox = backdrop.querySelector('#ttm-opm-files');
    const fileInput = backdrop.querySelector('#ttm-opm-file');
    const dropZone = backdrop.querySelector('#ttm-opm-drop');
    let opmFiles = Array.from(files || []);

    const renderFiles = () => {
      filesBox.innerHTML = '';
      opmFiles.forEach((f, i) => {
        const row = document.createElement('div');
        row.className = 'ttm-macro-file-row';
        row.innerHTML = `<span>📎 ${ttmEsc(f.name)}</span><span class="ttm-macro-file-size">${Math.max(1, Math.round(f.size / 1024))} КБ</span><span class="ttm-macro-file-del" title="Убрать">✕</span>`;
        row.querySelector('.ttm-macro-file-del').addEventListener('click', (e) => {
          e.preventDefault();
          opmFiles.splice(i, 1);
          renderFiles();
        });
        filesBox.appendChild(row);
      });
      dropZone.classList.toggle('has-files', opmFiles.length > 0);
    };
    const fillFromLetter = async (fl) => {
      if (!FEATURE_FLAGS.letterTextAutoFill) return;
      const letter = fl.find(f => /\.(msg|eml)$/i.test(f.name || ''));
      if (!letter || textInput.value.trim()) return;
      const parsed = await ttmMsgParseFile(letter);
      if (parsed && parsed.body && !textInput.value.trim()) textInput.value = parsed.body;
    };
    const addFiles = (fl) => {
      const added = Array.from(fl || []);
      added.forEach(f => { if (!opmFiles.some(x => x.name === f.name && x.size === f.size)) opmFiles.push(f); });
      renderFiles();
      fillFromLetter(added).catch(() => {});
    };
    renderFiles();
    fillFromLetter(opmFiles).catch(() => {});

    const applyHeader = (header) => {
      textInput.value = ttmOpmApplyHeader(textInput.value, header);
      textInput.focus();
      const pos = (header + ' ' + TTM_OPM_SEPARATOR).length + 1; // курсор на строке под заголовком
      textInput.setSelectionRange(pos, pos);
    };
    // каждая кнопка нажимается только ОДИН раз за открытие окна — заголовок не дублируется
    const onceHeader = (btn, header) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        applyHeader(header);
        btn.disabled = true;
        btn.style.opacity = '0.45';
        btn.style.cursor = 'default';
        btn.textContent = header + ' ✓';
        btn.title = 'Заголовок добавлен — кнопка одноразовая';
      });
    };
    onceHeader(backdrop.querySelector('#ttm-opm-req'), 'Запрос ОПМ');
    onceHeader(backdrop.querySelector('#ttm-opm-resp'), 'Ответ ОПМ');

    fileInput.addEventListener('change', () => { addFiles(fileInput.files); fileInput.value = ''; });
    ['dragenter', 'dragover'].forEach(evt => dropZone.addEventListener(evt, (e) => {
      e.preventDefault(); e.stopPropagation();
      dropZone.classList.add('drag');
    }));
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag'));
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation();
      dropZone.classList.remove('drag');
      if (e.dataTransfer) addFiles(e.dataTransfer.files);
    });
    // файл мимо зоны — всё равно берём, пока окно открыто
    backdrop.addEventListener('dragover', (e) => e.preventDefault());
    backdrop.addEventListener('drop', (e) => {
      e.preventDefault();
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
    });
    backdrop.addEventListener('paste', (e) => {
      const fl = e.clipboardData && e.clipboardData.files;
      if (fl && fl.length) { e.preventDefault(); addFiles(fl); }
    });

    const finish = (result) => { backdrop.remove(); resolve(result); };
    backdrop.querySelector('.cancel').addEventListener('click', () => finish(false));
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) finish(false); });
    backdrop.addEventListener('keydown', (e) => { if (e.key === 'Escape') finish(false); });
    backdrop.querySelector('.ok').addEventListener('click', async () => {
      const text = textInput.value.trim();
      if (!text) {
        ttmMacroToast('⚠️ Комментарий пуст — напиши текст или нажми «Запрос ОПМ»/«Ответ ОПМ»', true, 6000);
        textInput.focus();
        return;
      }
      const fs = opmFiles.slice();
      backdrop.remove();
      // форма комментария задания: файл + текст кладём, «Добавить» жмёт оператор; задачу не закрываем
      const ok = await ttmAttachViaCommentMenu(card, fs, text);
      resolve(ok);
    });
    textInput.focus();
  });
}

async function ttmMacroEmailClosure(text, files, autoSubmit) {
  const clean = String(text || '').trim() || 'Согласовано закрытие заявки по почте';
  files = Array.from(files || []);

  const editor = ttmMacroFindCommentEditor();
  if (!editor) {
    ttmMacroToast('⚠️ Не нашёл открытое (пустое) поле комментария на экране', true);
    return;
  }
  const card = editor.closest('.task-card');
  const cardQa = card && card.getAttribute('data-qa-id');
  if (!card || !cardQa) {
    ttmMacroToast('⚠️ Не нашёл карточку задания вокруг поля комментария', true);
    return;
  }

  ttmMacroFillControl(editor, clean);

  // Сначала спокойно выбираем «Результат» и ждём «Целевое подразделение», пока ни одно окно
  // вложения не перекрывает выпадающий список mat-select
  const resultReady = await ttmMacroRunCardSubmit({
    card,
    cardQa,
    text: clean,
    resultOption: 'Решение инцидента подтверждено предст. клиента',
    resultSearchText: 'Решение инцидента подтверждено',
    stopBeforeSubmit: '__silent__'
  });

  // Небольшая пауза, чтобы закрылся оверлей mat-select
  await ttmMacroSleep(180);

  // Файл письма выбран в окне — прикрепляем сами
  if (files.length) {
    ttmMacroToast(`📎 Прикрепляю письмо: ${files.map(f => f.name).join(', ')}…`, false, 4000);
    const attached = await ttmMacroAttachFilesToCard(card, files);

    if (attached && autoSubmit && resultReady !== false) {
      // «Результат» уже выбран — ttmMacroRunCardSubmit без resultOption только проверит его,
      // дождётся «Целевого подразделения» и нажмёт ВЫПОЛНИТЬ → ДА с теми же паузами, что у звонка
      const closed = await ttmMacroRunCardSubmit({
        card,
        cardQa,
        text: clean,
        successText: `✅ Закрыто по почте, письмо прикреплено: «${clean}»`
      });
      if (closed) ttmMacroRecordClosedTicket(cardQa);
      return;
    }

    if (attached) {
      ttmMacroToast(
        resultReady !== false
          ? '✅ Письмо прикреплено, комментарий и «Результат» готовы — проверь и нажми «ВЫПОЛНИТЬ»'
          : '✅ Письмо прикреплено. Проверь «Результат» и нажми «ВЫПОЛНИТЬ»',
        false, 9000
      );
    } else {
      ttmMacroToast('⚠️ Письмо выбрано, но загрузку подтвердить не удалось. Проверь вложение (при необходимости нажми «Загрузить») и нажми «ВЫПОЛНИТЬ»', true, 10000);
    }
    ttmMacroWatchManualSubmit(card, cardQa);
    return;
  }

  // Файл не выбрали — как раньше: открываем скрепку, дальше человек сам
  const clip = card.querySelector('[data-qa-id*="attach-file-btn"]');
  if (clip) {
    clip.classList.add('ttm-clip-highlight');
    setTimeout(() => clip.classList.remove('ttm-clip-highlight'), 5000);
    clip.click();
    ttmMacroToast(
      resultReady !== false
        ? '📎 Комментарий и «Результат» готовы! Прикрепи письмо и нажми «ВЫПОЛНИТЬ»'
        : '📎 Текст вписан и открыта скрепка. Прикрепи письмо, проверь «Результат» и нажми «ВЫПОЛНИТЬ»',
      false,
      10000
    );
  } else {
    ttmMacroToast('⚠️ Комментарий и «Результат» готовы, но скрепку не нашёл — прикрепи письмо вручную и нажми «ВЫПОЛНИТЬ»', true, 10000);
  }
  ttmMacroWatchManualSubmit(card, cardQa);
}

// Человек сам нажмёт «ВЫПОЛНИТЬ» → «ДА» — засчитаем закрытие в статистику
function ttmMacroWatchManualSubmit(card, cardQa) {
  const submitBtn = card.querySelector('[data-qa-id$="-submit-btn"]');
  if (!submitBtn || submitBtn.dataset.ttmEmailCloseWatch) return;
  submitBtn.dataset.ttmEmailCloseWatch = '1';
  submitBtn.addEventListener('click', async () => {
    const yesBtn = await ttmMacroWaitFor(() => document.querySelector('[data-qa-id="confirm-dialog-accept-btn"]'), 15000);
    if (yesBtn) {
      yesBtn.addEventListener('click', () => ttmMacroRecordClosedTicket(cardQa), { once: true });
    }
  }, { once: true });
}

// ============ Прикрепление файла к карточке задания без ручных кликов ============
// Порядок:
//  1) находим <input type="file"> (уже в карточке или появившийся после клика по скрепке);
//  2) кладём туда файлы;
//  3) ОБЯЗАТЕЛЬНО ищем рядом кнопку «Загрузить/Прикрепить», ждём, пока станет активной, и жмём.
//     Раньше успехом считалось просто появление имени файла — но в ТТМ имя показывается ещё ДО
//     загрузки, и «Загрузить» оставалась ненажатой;
//  4) успех = кнопка загрузки пропала/погасла (файл ушёл на сервер).
// Если ничего не вышло — возвращаем false, и «ВЫПОЛНИТЬ» сам не нажимается.

const TTM_UPLOAD_BTN_RE = /загруз|прикреп|upload|отправ/i;
const TTM_NOT_UPLOAD_RE = /отмен|закры|удал|cancel|delete|remove|close/i;

function ttmElVisible(el) {
  return !!el && document.contains(el) && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden';
}

function ttmButtonDisabled(b) {
  return b.disabled || b.getAttribute('aria-disabled') === 'true' || b.classList.contains('mat-button-disabled')
    || b.classList.contains('mat-mdc-button-disabled');
}

function ttmButtonLabel(b) {
  return [b.textContent, b.getAttribute('title'), b.getAttribute('aria-label'), b.getAttribute('mattooltip'),
    b.getAttribute('ng-reflect-message'), b.getAttribute('data-qa-id')].filter(Boolean).join(' ');
}

// Кнопка загрузки рядом с полем файла: поднимаемся от input по предкам (сначала ближайшие
// контейнеры, чтобы не схватить чужую кнопку на странице), на каждом уровне ищем кнопку с
// подходящей надписью/подсказкой
function ttmFindUploadButton(fromEl, exclude) {
  let node = fromEl;
  for (let depth = 0; node && node !== document.documentElement && depth < 12; depth++) {
    const candidates = node.querySelectorAll ? node.querySelectorAll('button, [role="button"], a.mat-button, mat-icon[data-qa-id]') : [];
    const found = Array.from(candidates).find(b => b !== exclude && ttmElVisible(b)
      && TTM_UPLOAD_BTN_RE.test(ttmButtonLabel(b)) && !TTM_NOT_UPLOAD_RE.test(ttmButtonLabel(b))
      && !/attach-file-btn/.test(b.getAttribute('data-qa-id') || ''));
    if (found) return found;
    node = node.parentElement;
  }
  return null;
}

// Нажать «Загрузить» рядом с input. 'clicked' — нажали и кнопка ушла/погасла;
// 'stuck' — нажали, но загрузка не подтвердилась; 'none' — кнопки загрузки нет вообще
async function ttmMacroPressUpload(input, scope, clip, waitMs = 8000) {
  // кнопка может появиться/включиться не сразу, после обработки выбранного файла
  const btn = await ttmMacroWaitFor(() => {
    const b = ttmFindUploadButton(input && document.contains(input) ? input : scope, clip)
      || (scope ? ttmFindUploadButton(scope, clip) : null);
    return b && !ttmButtonDisabled(b) ? b : null;
  }, waitMs);
  if (!btn) {
    console.log('[TTM Macro] 📎 кнопку «Загрузить» рядом с полем файла не нашёл');
    return 'none';
  }
  console.log('[TTM Macro] 📎 жму кнопку загрузки:', ttmButtonLabel(btn).trim());
  btn.click();
  const gone = await ttmMacroWaitFor(() => (!ttmElVisible(btn) || ttmButtonDisabled(btn)) ? true : null, 15000);
  return gone ? 'clicked' : 'stuck';
}

// После прикрепления письма ТТМ разбирает адреса из него и показывает таблицу контактов
// «Выбрать из письма» (ячейки …contact-from-file-email-cell-N — префикс зависит от страницы:
// тикет или регистрация; чекбоксы строк select-row-N-checkbox).
// Правило пользователя: отметить все контакты, КРОМЕ адресов на rt.ru —
// внутренние адреса Ростелекома в контакты не берём. Строки появляются по мере разбора письма,
// поэтому сканируем несколько раз; каждую строку трогаем один раз и не спорим с ручной правкой
// Общая часть qa-id ячейки адреса: на карточке тикета префикс ttm-ticket-, на регистрации
// («Создание ТТ») он другой — ищем по подстроке, чтобы галочки работали на обеих страницах
const TTM_FILE_CONTACT_CELL_SEL = '[data-qa-id*="contact-from-file-email-cell"]';
let ttmFileContactScanTimer = null;
// Строки, которые уже трогали, — навсегда (WeakSet не держит удалённые из DOM строки).
// Общий для всех запусков: новую строку отметим, а ручную правку старых не перетираем
const ttmFileContactProcessed = new WeakSet();
let ttmFileContactHandled = 0;
// Адреса, отмеченные нами из письма (кроме rt.ru) — по ним потом гасим колокольчики
// добавленных контактов на регистрации
const ttmFileContactCheckedEmails = new Set();
// expectLetter=true — письмо точно прикреплено (наш сценарий): дольше ждём таблицу и
// обязательно сообщаем, если она не появилась или галочки не нашлись (молчание = непонятно)
function ttmAutoSelectFileContacts(expectLetter = false) {
  if (!FEATURE_FLAGS.fileContactChecks || !isTtmSite()) return;
  if (ttmFileContactScanTimer) return; // сканирование уже идёт — новые строки подхватит оно
  if (expectLetter) ttmFileContactCheckedEmails.clear(); // новое письмо — новый список контактов
  const processed = ttmFileContactProcessed;
  const started = Date.now();
  let lastProgress = Date.now();
  let checked = 0, skippedRt = 0, rowsSeen = 0;
  // v2.36.0: ещё быстрее — простой после последней новой строки 1.5 с (было 4), общий лимит 12 с
  const idleLimit = expectLetter ? 1500 : 1200;
  const hardLimit = expectLetter ? 12000 : 10000;

  const scan = () => {
    document.querySelectorAll(TTM_FILE_CONTACT_CELL_SEL).forEach(cell => {
      const row = cell.closest('tr');
      if (!row || processed.has(row)) return;
      const input = row.querySelector('input[type="checkbox"]');
      if (!input) { console.log('[TTM Content] 📎 контакт из письма: в строке нет чекбокса', row); return; }
      const m = (cell.textContent || '').match(/[^\s;,<>]+@[^\s;,<>]+/);
      if (!m) return; // адрес ещё не отрисовался — подождём следующего скана
      processed.add(row);
      ttmFileContactHandled++;
      rowsSeen++;
      lastProgress = Date.now();
      const domain = m[0].split('@').pop().toLowerCase();
      const isRt = domain === 'rt.ru' || domain.endsWith('.rt.ru');
      const wrap = row.querySelector('mat-checkbox');
      const isChecked = input.checked || !!(wrap && wrap.classList.contains('mat-checkbox-checked'));
      console.log('[TTM Content] 📎 контакт из письма:', m[0], isRt ? 'rt.ru — пропускаем' : 'отмечаем', isChecked ? '(уже отмечен)' : '');
      if (isRt) {
        skippedRt++;
        if (isChecked) input.click(); // внутренний адрес не должен остаться отмеченным
      } else {
        if (!isChecked) {
          input.click();
          checked++;
        }
        ttmFileContactCheckedEmails.add(m[0].toLowerCase());
      }
    });
  };

  const finish = () => {
    clearInterval(ttmFileContactScanTimer);
    ttmFileContactScanTimer = null;
    const cellsNow = document.querySelectorAll(TTM_FILE_CONTACT_CELL_SEL).length;
    console.log('[TTM Content] 📎 автоотметка контактов итог:', { checked, skippedRt, rowsSeen, cellsNow, expectLetter });
    if (checked && FEATURE_FLAGS.contactAutoSave) ttmSaveParsedContacts();
    if (checked || skippedRt) {
      ttmMacroToast(`✅ Контакты из письма: отмечено ${checked}, rt.ru пропущено ${skippedRt}`, false, 7000);
    } else if (rowsSeen || (cellsNow && ttmFileContactHandled >= cellsNow)) {
      ttmMacroToast('✅ Контакты из письма: галочки уже стоят', false, 5000);
    } else if (cellsNow) {
      ttmMacroToast(`⚠️ Таблица контактов из письма есть (строк: ${cellsNow}), но галочки не нашлись — отметь вручную`, true, 9000);
    } else if (expectLetter) {
      ttmMacroToast('⚠️ Письмо прикреплено, но таблица «Выбрать из письма» не появилась — галочки не проставлены', true, 9000);
    }
  };

  scan();
  ttmFileContactScanTimer = setInterval(() => {
    scan();
    // новых строк нет idleLimit (письмо разобрано) или общий лимит — сворачиваемся
    if (Date.now() - lastProgress > idleLimit || Date.now() - started > hardLimit) finish();
  }, 400);
}

// Таблица «Выбрать из письма» могла появиться от РУЧНОГО прикрепления письма (скрепка,
// нативный выбор файла, вставка) — не только от нашего сценария. Ловим появление её ячеек
// в мутациях DOM и запускаем автоотметку; кто прикрепил письмо — не важно
let ttmFileContactWatchAt = 0;
function ttmWatchFileContacts(mutations) {
  if (!FEATURE_FLAGS.fileContactChecks || ttmFileContactScanTimer) return;
  const now = Date.now();
  if (now - ttmFileContactWatchAt < 1000) return; // мутаций у Angular сотни — смотрим не чаще раза в секунду
  ttmFileContactWatchAt = now;
  const hit = mutations.some(m => {
    for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      if ((n.matches && n.matches(TTM_FILE_CONTACT_CELL_SEL)) ||
          (n.querySelector && n.querySelector(TTM_FILE_CONTACT_CELL_SEL))) return true;
    }
    return false;
  });
  if (hit) {
    console.log('[TTM Content] 📎 появилась таблица «Выбрать из письма» — автоотметка контактов');
    ttmAutoSelectFileContacts();
  }
}

// После автоотметки контактов — «Сохранить» в модалке «Создание контакта».
// Разрешено пользователем 2026-12-08: «на этапе после выбора галочек можешь нажимать сохранить».
// Остальные подтверждающие кнопки («ПРИНЯТЬ В РАБОТУ», «Добавить», «Загрузить», «ВЫПОЛНИТЬ»)
// по-прежнему НЕ нажимаются
async function ttmSaveParsedContacts() {
  if (!document.querySelector('[data-qa-id="contact-actionsave-btn"]')) return; // не сценарий контактов
  const btn = await ttmMacroWaitFor(() => {
    const b = document.querySelector('[data-qa-id="contact-actionsave-btn"]');
    return b && ttmElVisible(b) && !b.disabled && b.getAttribute('aria-disabled') !== 'true' ? b : null;
  }, 4000);
  if (!btn) {
    ttmMacroToast('⚠️ Галочки проставлены, но «Сохранить» не найдена или не активна — нажми сам', true, 8000);
    return;
  }
  if (ttmClickNotPickup(btn)) {
    console.log('[TTM Content] 📎 контакты из письма: нажал «Сохранить»');
    ttmMacroToast('💾 Контакты из письма сохранены', false, 6000);
    if (FEATURE_FLAGS.regLetterAutoFinish) ttmRegFinishLetterFlow().catch(e => console.warn('[TTM Content] 🔔 доводка регистрации:', e));
  }
}

// Регистрация по письму, после сохранения контактов: погасить колокольчики ДОБАВЛЕННЫХ
// контактов (уведомления не нужны — они всегда внизу списка, узнаём их по адресам из письма),
// нажать «СОХРАНИТЬ И ПРОДОЛЖИТЬ» и заполнить регистрацию как почту (куратор/канал/комментарий).
// Разрешено пользователем 2026-12-08. На странице тикета (не регистрация) не работаем.
async function ttmRegFinishLetterFlow() {
  const regHere = /createticket/i.test(location.hash || location.href)
    || document.querySelector('quill-editor[data-qa-id="petition-reason-close-comment-input"]');
  if (!regHere) return;
  const emails = [...ttmFileContactCheckedEmails];
  if (!emails.length) return;

  // ждём, пока модалка контакта закроется и контакты появятся в списке регистрации
  await ttmMacroWaitFor(() => document.querySelector('[data-qa-id="contact-actionsave-btn"]') ? null : true, 6000);

  // гасим колокольчики: иконка notifications_active → notifications_off (перечёркнутый).
  // Строки ищем по email из письма, а не по позиции — так не заденем чужие контакты
  const bellState = new Map();
  const deadline = Date.now() + 6000; // v2.35.2: было 10 с
  const findOurBells = () => {
    const out = [];
    document.querySelectorAll('[data-qa-id*="contacts-contact-"][data-qa-id$="-email"]').forEach(cell => {
      const email = (cell.textContent || '').trim().toLowerCase();
      if (!emails.includes(email)) return;
      const row = cell.closest('tr');
      const btn = row && row.querySelector('[data-qa-id*="contacts-subscribe-contact-"]');
      if (btn) out.push({ email, btn });
    });
    return out;
  };
  while (Date.now() < deadline) {
    const bells = findOurBells();
    const allOff = bells.length >= emails.length && bells.every(({ btn }) =>
      /notifications_off/.test((btn.querySelector('mat-icon') || {}).textContent || ''));
    if (allOff) break;
    for (const { email, btn } of bells) {
      const icon = (btn.querySelector('mat-icon') || {}).textContent || '';
      if (/notifications_off/.test(icon)) continue; // уже перечёркнут
      if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') continue; // ждём активности
      const st = bellState.get(email) || { clicks: 0, last: 0 };
      if (st.clicks < 3 && Date.now() - st.last > 500) { // v2.35.2: быстрее повторные клики
        ttmClickNotPickup(btn);
        st.clicks++;
        st.last = Date.now();
        bellState.set(email, st);
        console.log('[TTM Content] 🔔 гашу колокольчик контакта из письма:', email);
      }
    }
    await ttmMacroSleep(150);
  }
  const bellsAfter = findOurBells();
  const off = bellsAfter.filter(({ btn }) => /notifications_off/.test((btn.querySelector('mat-icon') || {}).textContent || '')).length;
  const missed = emails.length - off;
  ttmMacroToast(missed
    ? `🔔 Колокольчики погашены: ${off}, не вышло: ${missed} — проверь вручную`
    : `🔔 Колокольчики добавленных контактов погашены: ${off}`, missed > 0, 7000);

  // «СОХРАНИТЬ И ПРОДОЛЖИТЬ» — ждём активности (форма должна стать валидной)
  const nextBtn = await ttmMacroWaitFor(() => {
    const b = document.querySelector('[data-qa-id="save-and-next-btn"]');
    return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' ? b : null;
  }, 8000);
  if (nextBtn) nextBtn.dataset.ttmRegFlow = '1'; // ручной наблюдатель не должен запускаться повторно
  if (nextBtn && ttmClickNotPickup(nextBtn)) {
    console.log('[TTM Content] 🔔 нажал «Сохранить и продолжить»');
    ttmMacroToast('💾 «Сохранить и продолжить» нажата — жду следующий шаг и заполняю как почту', false, 6000);
    await ttmRegFillAsEmailAfterNext();
  } else {
    ttmMacroToast('⚠️ «Сохранить и продолжить» не найдена или не активна — нажми сам, потом «Заполнить почта»', true, 9000);
  }
}

// Заполнение «как почту» на шаге после «Сохранить и продолжить».
// Ждём ИМЕННО поле канала — маркер следующего шага (v2.59.1). Раньше ожидание срабатывало
// и на поле комментария, которое есть ещё на ТЕКУЩЕМ шаге: заполнение стартовало до перехода,
// куратор/канал не находились, текст письма расходовался в старое поле, а единственный повтор
// через ~2 с не успевал за дорисовкой формы — «как почту» заполнялось через раз.
async function ttmRegFillAsEmailAfterNext() {
  const stepReady = await ttmMacroWaitFor(() => {
    const ch = ttmSelectTrigger(TTM_SEL_CHANNEL);
    return ch && ttmElVisible(ch) ? ch : null;
  }, 20000);
  if (!stepReady) {
    ttmMacroToast('⚠️ Шаг с куратором/каналом не появился за 20 с — нажми «Заполнить почта» вручную', true, 9000);
    return;
  }
  await ttmWaitUiSettled(document.body, { quietMs: 300, timeout: 5000 }); // форма дорисовывается не сразу
  const channelIsEmail = () => {
    const chEl = ttmSelectTrigger(TTM_SEL_CHANNEL);
    const chVal = chEl ? ttmNorm(ttmTextNoIcons(chEl.querySelector('.mat-select-value, .mat-mdc-select-value') || chEl)) : '';
    return /e-?mail/i.test(chVal);
  };
  for (let attempt = 1; attempt <= 3; attempt++) {
    await callsFillCuratorAndComment('E-mail');
    await ttmMacroSleep(1200);
    if (channelIsEmail()) return;
    console.log(`[TTM Content] 🔔 канал не встал (попытка ${attempt}) — повторяю заполнение как почту`);
    await ttmWaitUiSettled(document.body, { quietMs: 300, timeout: 4000 });
  }
  ttmMacroToast('⚠️ Канал «E-mail» не встал — проверь шаг и нажми «Заполнить почта» вручную', true, 9000);
}

// Оператор САМ нажал «Сохранить и продолжить» на регистрации после письма — тоже заполняем
// как почту (раньше заполнение запускалось только от авто-нажатия и при ручном клике молчало)
document.addEventListener('click', (e) => {
  if (!e.isTrusted || !FEATURE_FLAGS.regLetterAutoFinish || !isTtmSite()) return;
  const btn = e.target.closest && e.target.closest('[data-qa-id="save-and-next-btn"]');
  if (!btn || btn.dataset.ttmRegFlow) return;
  if (!/createticket/i.test(location.hash || location.href)) return;
  if (!ttmRegLetterText && !ttmFileContactCheckedEmails.size) return;
  btn.dataset.ttmRegFlow = '1';
  ttmRegFillAsEmailAfterNext().catch(err => console.warn('[TTM Content] 🔔 заполнение как почту:', err));
}, true);

// «Запрос клиента»: при открытии задания сразу выбираем «Результат» = «Завершить задание»
// (сайт больше не подставляет его сам). Только по клику оператора, без постоянного
// наблюдателя за DOM, чтобы не грузить ТТМ: после клика — один короткий проход по открытым
// карточкам «Запрос клиента» с пустым «Результатом». Обработанную карточку помечаем и больше
// не трогаем: если оператор выберет другой результат, перезаписывать его не будем.
let ttmCrAutoResultTimer = null;
let ttmCrAutoResultBusy = false;
document.addEventListener('click', (e) => {
  if (!e.isTrusted || !FEATURE_FLAGS.clientRequestAutoResult || !isTtmSite()) return;
  const t = e.target;
  // клики по нашим панелям и по оверлеям сайта (списки/диалоги) не запускают проверку
  if (t && t.closest && (t.closest(TTM_OWN_UI_SEL) || t.closest('.cdk-overlay-container'))) return;
  clearTimeout(ttmCrAutoResultTimer);
  ttmCrAutoResultTimer = setTimeout(() => {
    ttmClientRequestAutoResult().catch(err => console.warn('[TTM Content] 🔔 «Запрос клиента» результат:', err));
  }, 700);
}, true);

async function ttmClientRequestAutoResult() {
  if (ttmCrAutoResultBusy || ttmMacroClientRequestBusy) return; // макрос «Обращение клиента» сам ведёт свою карточку
  const cards = Array.from(document.querySelectorAll('.task-card')).filter(c => {
    if (c.dataset.ttmCrResultDone) return false;
    const t = c.querySelector('[data-qa-id$="-header-type-name"]');
    return !!t && /запрос клиента/i.test(t.textContent || '') && ttmMacroVisible(c);
  });
  if (!cards.length) return;
  ttmCrAutoResultBusy = true;
  try {
    for (const card of cards) {
      const cardQa = card.getAttribute('data-qa-id');
      if (!cardQa) continue;
      const sel = `[data-qa-id^="${cardQa}-result-group-"][data-qa-id$="-rule-id-select-search"] mat-select`;
      // форма дорисовывается после клика — даём ей до 4 с (разово, не постоянный опрос)
      const el = await ttmMacroWaitFor(() => {
        const s = document.querySelector(sel);
        return s && ttmMacroVisible(s) ? s : null;
      }, 4000);
      if (!el) { card.dataset.ttmCrResultDone = '1'; continue; } // формы с результатом нет (просмотр завершённого) — повторно не ждём
      const valEl = el.querySelector('.mat-select-value-text, .mat-mdc-select-value-text');
      const val = valEl ? valEl.textContent.trim() : '';
      if (val) { card.dataset.ttmCrResultDone = '1'; continue; } // результат уже стоит — не трогаем
      if (el.getAttribute('aria-expanded') === 'true') continue; // оператор сам открыл список — не вмешиваемся, попробуем после следующего клика
      card.dataset.ttmCrResultDone = '1';
      const res = await ttmSelectMatOption(sel, { match: ['Завершить задание'], search: 'Завершить задание', label: '', timeout: 8000 });
      if (res.ok) {
        ttmMacroToast('✅ «Запрос клиента»: Результат = «Завершить задание»', false, 5000);
      } else {
        ttmMacroToast(`⚠️ «Запрос клиента»: ${ttmSelectProblemText(res, '«Результат»', 'Завершить задание')} — выбери вручную`, true, 9000);
      }
    }
  } finally {
    ttmCrAutoResultBusy = false;
  }
}

// Положить файлы в input[type=file] / имитировать бросок файлов на зону — общие для
// прикрепления к заданию и для формы «Добавить комментарий» у непринятого задания
function ttmFilesDataTransfer(files) {
  const dt = new DataTransfer();
  files.forEach(f => dt.items.add(f));
  return dt;
}

function ttmPutFilesIntoInput(input, files) {
  try {
    input.files = ttmFilesDataTransfer(files).files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    console.log('[TTM Macro] 📎 файлы положены в input[type=file]', input);
    return true;
  } catch (e) {
    console.warn('[TTM Macro] 📎 не удалось положить файлы в input:', e);
    return false;
  }
}

function ttmSimulateFileDrop(target, files) {
  try {
    const dt = ttmFilesDataTransfer(files);
    ['dragenter', 'dragover', 'drop'].forEach(type => {
      target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    });
    console.log('[TTM Macro] 📎 имитировано перетаскивание на', target);
    return true;
  } catch (e) {
    return false;
  }
}

async function ttmMacroAttachFilesToCard(card, files) {
  const ok = await ttmMacroAttachFilesToCardInner(card, files);
  if (ok) ttmAutoSelectFileContacts(); // письмо прикреплено → отметить контакты из него, кроме rt.ru
  return ok;
}

async function ttmMacroAttachFilesToCardInner(card, files) {
  const fileNames = files.map(f => f.name);
  const baseNames = fileNames.map(n => n.replace(/\.[^.]+$/, '')).filter(n => n.length >= 3);

  const putIntoInput = (input) => ttmPutFilesIntoInput(input, files);
  const simulateDrop = (target) => ttmSimulateFileDrop(target, files);
  const overlayRoot = () => document.querySelector('.cdk-overlay-container');
  const fileVisibleIn = (root) => {
    if (!root) return false;
    const text = root.textContent || '';
    return fileNames.some(n => text.includes(n)) || baseNames.some(n => text.includes(n));
  };
  const waitNameVisible = (ms) => ttmMacroWaitFor(() => (fileVisibleIn(card) || fileVisibleIn(overlayRoot())) ? true : null, ms);
  const clip = card.querySelector('[data-qa-id*="attach-file-btn"]');

  // Файлы уже в поле — доводим до конца: жмём «Загрузить», если она есть
  // true — загружено; false — не подтвердилось; null — поле никак не отреагировало (можно пробовать иначе)
  const finishUpload = async (input, scope, waitMs = 8000) => {
    await ttmMacroSleep(300);
    const res = await ttmMacroPressUpload(input, scope || card, clip, waitMs);
    if (res === 'clicked') {
      await waitNameVisible(4000); // список вложений мог обновиться не мгновенно
      return true;
    }
    if (res === 'stuck') return false;
    // Кнопки загрузки нет — значит, в этом месте файл уходит сразу; проверяем по имени
    return (await waitNameVisible(waitMs)) ? true : null;
  };

  // 1) input уже есть в карточке. Он может быть скрытым «служебным» полем, на которое ТТМ не
  // реагирует, — тогда (ничего не произошло) идём через скрепку
  const existing = card.querySelector('input[type="file"]');
  if (existing && putIntoInput(existing)) {
    const r = await finishUpload(existing, card, 3000);
    if (r !== null) return r;
    console.log('[TTM Macro] 📎 поле файла в карточке не отреагировало — пробую через скрепку');
  }

  // 2) скрепка → ждём новый input или окно с зоной загрузки
  if (clip) {
    const before = new Set(document.querySelectorAll('input[type="file"]'));
    const dialogsBefore = new Set(document.querySelectorAll('mat-dialog-container, [role="dialog"]'));
    clip.click();
    const found = await ttmMacroWaitFor(() => {
      const newInput = Array.from(document.querySelectorAll('input[type="file"]')).find(i => !before.has(i))
        || card.querySelector('input[type="file"]');
      const newDialog = Array.from(document.querySelectorAll('mat-dialog-container, [role="dialog"]')).find(d => !dialogsBefore.has(d));
      if (newInput) return { input: newInput, scope: newInput.closest('mat-dialog-container, [role="dialog"]') || newDialog || card };
      if (newDialog) {
        const zone = newDialog.querySelector('[class*="drop"], [class*="upload"], [class*="file"]');
        if (zone) return { zone, scope: newDialog };
      }
      return null;
    }, 4000);

    if (found && found.input && found.input !== existing && putIntoInput(found.input)) {
      return !!(await finishUpload(found.input, found.scope));
    }
    if (found && found.zone && simulateDrop(found.zone)) {
      return !!(await finishUpload(null, found.scope));
    }

    // 3) в крайнем случае — перетаскивание на саму скрепку
    if (simulateDrop(clip)) return !!(await finishUpload(null, card, 6000));
  }

  return false;
}

// Общая часть сценария "заполнить комментарий -> довести карточку задания до ВЫПОЛНИТЬ" - сейчас
// используется и "Подтвердил закрытие", и "Обращение клиента" (обе работают с карточкой одного
// типа: поля "Результат"/"Целевое подразделение" и кнопка ВЫПОЛНИТЬ с диалогом подтверждения).
// cardQa - data-qa-id карточки, используется как префикс в селекторах "Результата" и "Целевого
// подразделения", чтобы не задеть результат другого открытого задания на той же странице (их
// может быть несколько сразу - подтверждено вживую на примере двух "Запросов клиента").
// resultOption - вариант, который нужно явно выбрать в "Результате" (как для закрытия); null -
// значит в "Результате" уже стоит значение по умолчанию (как в "Запросе клиента" - там сама
// подставляется "Завершить задание"), тогда ничего не выбираем, только проверяем, что не пусто
// ============ Нажатия «ВЫПОЛНИТЬ» / «ДА» без спешки ============
// Раньше кнопки жались по таймеру: если ТТМ подлагивал, «ВЫПОЛНИТЬ» нажималась, пока форма ещё
// пересчитывалась, диалог «Подтверждение» не успевал появиться за 4 с — и макрос выдавал
// «не нашёл…», хотя через секунду всё было бы готово. Теперь перед каждым нажатием ждём, пока
// страница «успокоится» (нет загрузки, нет открытых списков, карточка перестала меняться),
// а после нажатия — проверяем, что ТТМ его принял.

function ttmUiBusy() {
  // Индикатор загрузки считается, только если он реально крутится: видим, ненулевого размера,
  // а полоса прогресса — не «определённая» (такая может висеть в шапке постоянно)
  const spins = document.querySelectorAll('mat-progress-bar, mat-spinner, mat-progress-spinner, .mat-progress-spinner, .spinner, .loading-overlay, [class*="preloader"]');
  for (const el of spins) {
    if (el.offsetParent === null || el.closest(TTM_OWN_UI_SEL)) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (el.matches('mat-progress-bar') && /determinate|buffer/.test(el.getAttribute('mode') || '') && !/indeterminate/.test(el.getAttribute('mode') || '')) continue;
    return true;
  }
  return ttmSelectOpenPanels().length > 0;
}

// Ждём тишины: quietMs без изменений внутри scope и без индикаторов загрузки
async function ttmWaitUiSettled(scope, { quietMs = 500, timeout = 8000 } = {}) {
  const root = (scope && document.contains(scope)) ? scope : document.body;
  let last = Date.now();
  // Не считаем «изменениями» то, что к данным не относится: волна-рипл после клика (живёт ~0,5 с),
  // смена классов фокуса/наведения, наши собственные панели (таймер звонка тикает каждую секунду)
  const noise = (n) => n.nodeType !== 1 ? false
    : (n.matches('.mat-ripple-element, .mat-mdc-focus-indicator, .cdk-visually-hidden, .cdk-live-announcer-element') || !!n.closest(TTM_OWN_UI_SEL));
  const mo = new MutationObserver((records) => {
    for (const r of records) {
      const t = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      if (t && t.closest && t.closest(TTM_OWN_UI_SEL)) continue;
      if (r.type === 'childList') {
        const nodes = [...r.addedNodes, ...r.removedNodes];
        if (nodes.length && nodes.every(noise)) continue;
      }
      last = Date.now();
      return;
    }
  });
  mo.observe(root, { subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ['disabled', 'aria-disabled', 'aria-busy', 'value', 'readonly'] });
  const started = Date.now();
  try {
    while (Date.now() - started < timeout) {
      if (!ttmUiBusy() && Date.now() - last >= quietMs) return true;
      await ttmMacroSleep(40);
    }
    return false;
  } finally {
    mo.disconnect();
  }
}

function ttmBtnReady(b) {
  return !!b && document.contains(b) && b.offsetParent !== null && !ttmButtonDisabled(b);
}

function ttmTtmErrorText() {
  const sb = Array.from(document.querySelectorAll('snack-bar-container, .mat-snack-bar-container, .mat-mdc-snack-bar-container, .toast-error, .ngx-toastr'))
    .find(el => el.offsetParent !== null && /ошиб|не удалось|заполните|обязательн|error/i.test(el.textContent || ''));
  return sb ? sb.textContent.replace(/\s+/g, ' ').trim().slice(0, 160) : '';
}

// «ВЫПОЛНИТЬ» → (если есть) «Подтверждение» → «ДА», каждое — после паузы и проверки.
// Возвращает true, если ТТМ действие принял
async function ttmMacroSubmitCardSafely(card, { text, successText, submitText }) {
  // submitText — regexp текста кнопки (например «ВЫПОЛНИТЬ И ПРИНЯТЬ»); без него — qa-id -submit-btn
  const submitEl = () => submitText
    ? (Array.from(card.querySelectorAll('button')).find(b => submitText.test((b.textContent || '').trim())) || null)
    : card.querySelector('[data-qa-id$="-submit-btn"]');
  await ttmWaitUiSettled(card, { quietMs: 250, timeout: 8000 });

  // кнопка может быть временно неактивной, пока форма проверяет поля
  const submitBtn = await ttmMacroWaitFor(() => {
    const b = submitEl();
    return ttmBtnReady(b) ? b : null;
  }, 6000);
  if (!submitBtn) {
    const b = submitEl();
    ttmMacroToast(`✅ Текст вписан: «${text}». Кнопка «ВЫПОЛНИТЬ» ${b ? 'так и не стала активной — проверь обязательные поля' : 'не найдена'} и нажми вручную`, true, 9000);
    return false;
  }

  // пауза перед необратимым шагом — видно, что сейчас произойдёт, можно остановить
  ttmMacroToast('🔄 Сейчас нажму «ВЫПОЛНИТЬ»…', false, 2200);
  await ttmMacroSleep(700);
  if (!ttmBtnReady(submitBtn)) {
    ttmMacroToast('⏸ «ВЫПОЛНИТЬ» стала недоступна (или её нажали вручную) — дальше сам не жму', true, 7000);
    return false;
  }
  const dialogsBefore = new Set(document.querySelectorAll('[data-qa-id="confirm-dialog-accept-btn"]'));
  submitBtn.click();

  // ждём ЛИБО новое окно «Подтверждение», ЛИБО что карточка ушла (выполнено без вопросов),
  // ЛИБО ошибку от ТТМ. До 15 с — с запасом на лаги
  const outcome = await ttmMacroWaitFor(() => {
    const yes = Array.from(document.querySelectorAll('[data-qa-id="confirm-dialog-accept-btn"]')).find(b => !dialogsBefore.has(b) && b.offsetParent !== null);
    if (yes) return { yes };
    if (!document.contains(card) || !submitEl()) return { done: true };
    const err = ttmTtmErrorText();
    if (err) return { err };
    return null;
  }, 15000);

  if (!outcome) {
    ttmMacroToast(`⚠️ Нажал «ВЫПОЛНИТЬ», но ТТМ за 15 с не ответил (нет ни подтверждения, ни результата). Текст вписан: «${text}» — проверь вручную`, true, 10000);
    return false;
  }
  if (outcome.err) {
    ttmMacroToast(`⚠️ ТТМ: ${outcome.err}`, true, 10000);
    return false;
  }
  if (outcome.done) {
    ttmMacroToast(successText || `✅ Выполнено: «${text}»`, false);
    return true;
  }

  // окно «Подтверждение»: дожидаемся, пока оно дорисуется, и жмём «ДА» один раз
  const yesBtn = outcome.yes;
  await ttmWaitUiSettled(yesBtn.closest('mat-dialog-container, [role="dialog"]') || document.body, { quietMs: 200, timeout: 5000 });
  ttmMacroToast('🔄 Сейчас подтвержу («ДА»)…', false, 2200);
  await ttmMacroSleep(700);
  if (!ttmBtnReady(yesBtn)) {
    ttmMacroToast('⏸ Окно подтверждения закрыли вручную — дальше ничего не жму', true, 7000);
    return false;
  }
  yesBtn.click();

  // подтверждаем, что ТТМ принял: окно закрылось и карточка ушла/обновилась
  const accepted = await ttmMacroWaitFor(() => {
    const err = ttmTtmErrorText();
    if (err) return { err };
    const dialogGone = !document.contains(yesBtn) || yesBtn.offsetParent === null;
    if (dialogGone && (!document.contains(card) || !submitEl() || !ttmBtnReady(submitEl()))) return { ok: true };
    return null;
  }, 6000);
  if (accepted && accepted.ok) {
    ttmMacroToast(successText || `✅ Выполнено: «${text}»`, false);
    return true;
  }
  if (accepted && accepted.err) {
    ttmMacroToast(`⚠️ ТТМ: ${accepted.err}`, true, 10000);
    return false;
  }
  // окно закрылось, но карточка ещё на месте — ТТМ мог просто медленно перерисовывать
  const dialogGone = !document.contains(yesBtn) || yesBtn.offsetParent === null;
  ttmMacroToast(dialogGone
    ? '✅ «ДА» нажато. ТТМ ещё обновляет тикет — проверь, что задание выполнено'
    : '⚠️ Нажал «ДА», но окно подтверждения не закрылось — проверь вручную', !dialogGone, 9000);
  return dialogGone;
}

async function ttmMacroRunCardSubmit({ card, cardQa, text, successText, resultOption, resultSearchText, stopBeforeSubmit }) {
  const resultSelector = `[data-qa-id^="${cardQa}-result-group-"][data-qa-id$="-rule-id-select-search"] mat-select`;
  // data-qa-id стоит на обёртке app-rt-mat-select-search, а не на самом <mat-select> внутри неё
  const targetUnitSelector = `[data-qa-id^="${cardQa}-result-group-"][data-qa-id$="-target-unit-id-select-search"] mat-select`;

  const afterResultReady = async () => {
    // После «Результата» ТТМ пересчитывает форму и подставляет «Целевое подразделение» не сразу.
    // Раньше проверка срабатывала на СТАРОМ значении, пока форма ещё обновлялась. Сначала ждём
    // тишины, потом — заполненное подразделение (если такое поле вообще есть в карточке)
    await ttmWaitUiSettled(card, { quietMs: 300, timeout: 8000 });
    if (document.querySelector(targetUnitSelector)) {
      const targetUnitFilled = await ttmMacroWaitFor(() => {
        const el = document.querySelector(targetUnitSelector);
        return (el && el.textContent && el.textContent.trim()) ? el : null;
      }, 10000);
      if (!targetUnitFilled) {
        ttmMacroToast(`⚠️ «Целевое подразделение» не подставилось. Текст вписан: «${text}» — выбери подразделение и нажми «ВЫПОЛНИТЬ» вручную`, true, 10000);
        return false;
      }
      await ttmWaitUiSettled(card, { quietMs: 200, timeout: 4000 });
    }

    if (stopBeforeSubmit) {
      // Дальше человек доводит сам (например, прикрепляет письмо скрепкой) - ВЫПОЛНИТЬ не нажимаем
      if (stopBeforeSubmit !== '__silent__') {
        ttmMacroToast(typeof stopBeforeSubmit === 'string' ? stopBeforeSubmit : '✅ Заполнено. Проверь и нажми «ВЫПОЛНИТЬ»', false, 9000);
      }
      return true;
    }
    return ttmMacroSubmitCardSafely(card, { text, successText });
  };

  if (!resultOption) {
    // «Результат» должен стоять по умолчанию — ждём его (он тоже может подгружаться не сразу)
    const resultFilled = await ttmMacroWaitFor(() => {
      const el = document.querySelector(resultSelector);
      return el && el.textContent && el.textContent.trim() ? el : null;
    }, document.querySelector(resultSelector) ? 5000 : 0);
    if (document.querySelector(resultSelector) && !resultFilled) {
      ttmMacroToast(`⚠️ Текст вписан: «${text}». Поле «Результат» пустое — выбери вариант и нажми «ВЫПОЛНИТЬ» вручную`, true, 9000);
      return false;
    }
    return await afterResultReady();
  }

  await ttmWaitUiSettled(card, { quietMs: 200, timeout: 5000 });
  const res = await ttmSelectMatOption(resultSelector, {
    match: [resultOption], search: resultSearchText || resultOption, label: '', timeout: 8000
  });
  if (!res.ok) {
    if (stopBeforeSubmit !== '__silent__') {
      ttmMacroToast(`⚠️ Текст вписан: «${text}». ${ttmSelectProblemText(res, '«Результат»', resultOption)} — выбери вручную и нажми «ВЫПОЛНИТЬ»`, true, 10000);
    }
    return false;
  }
  return await afterResultReady();
}

const ttmMacroSleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function ttmMacroWaitFor(getter, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = getter();
    if (value) return value;
    await ttmMacroSleep(30); // частый опрос: проверка дешёвая, а каждая лишняя пауза складывается в секунды
  }
  return null;
}

// Окошко с текстом в textarea. Возвращает промис: строку или null при отмене.
// Enter - подтвердить, Shift+Enter - новая строка, Esc или клик мимо - отмена
// Номер и имя в одном окошке (два поля сразу), а не два окошка подряд. Если есть уже известные
// контакты (панель звонков, сам тикет) - показываем их списком снизу: клик по такому пункту
// просто подставляет его номер и имя в поля, сам ничего не отправляет - можно поправить перед
// подтверждением. Возвращает { phone, name } или null при отмене
function ttmMacroAskPhoneAndName({ title, hint, knownContacts, phrase, emailField, okLabel, commentField, emailTextRequired }) {
  ttmMacroEnsureStyle();
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.id = 'ttm-macro-backdrop';
    const first = knownContacts[0];
    const knownHtml = knownContacts.length ? `
      <div class="ttm-macro-known-title">Известные номера — клик подставит в поля:</div>
      <div class="ttm-macro-known-list">
        ${knownContacts.map((c, i) => `
          <div class="ttm-macro-known-item" data-idx="${i}">${ttmEsc(c.phone)} — ${ttmEsc(c.name)} <span class="ttm-macro-known-source">(${ttmEsc(c.source)})</span></div>
        `).join('')}
      </div>` : '';
    backdrop.innerHTML = `
      <div id="ttm-macro-dialog" class="compact">
        <div class="ttm-macro-title">${title}</div>
        ${emailField ? `
          <div class="ttm-macro-mode-tabs">
            <button type="button" class="ttm-macro-mode-tab active" data-mode="phone">📞 По телефону</button>
            <button type="button" class="ttm-macro-mode-tab is-email" data-mode="email">📧 По почте</button>
          </div>
        ` : `<div class="ttm-macro-sub">${hint}</div>`}
        <div id="ttm-macro-phone-pane">
          <input type="text" class="ttm-macro-input" id="ttm-macro-phone" placeholder="Номер телефона">
          <input type="text" class="ttm-macro-input" id="ttm-macro-name" placeholder="Имя обратившегося (пусто — «Клиент»)" style="margin-top:8px;">
          ${phrase ? `<div class="ttm-macro-sub" style="margin-top:10px;">Текст комментария после имени (можно править):</div>
          <input type="text" class="ttm-macro-input" id="ttm-macro-phrase" style="margin-top:4px;">` : ''}
          ${commentField ? `<div class="ttm-macro-sub" style="margin-top:10px;">Комментарий (необязательно) — допишется после стандартной фразы:</div>
          <textarea id="ttm-macro-comment" placeholder="Например: клиент подтвердил, услуга работает" style="margin-top:4px;min-height:50px;"></textarea>` : ''}
          ${knownHtml}
        </div>
        ${emailField ? `
          <div id="ttm-macro-email-pane" style="display:none;">
            <div class="ttm-macro-sub">${emailTextRequired ? 'Текст письма — он и станет комментарием, без стандартных фраз:' : 'Текст комментария (можно оставить стандартный):'}</div>
            <textarea id="ttm-macro-email" placeholder="${emailTextRequired ? 'Текст из письма (брось .msg/.eml ниже или вставь Ctrl+V)' : 'Текст из письма (или оставь пустым для стандартного текста)'}" style="margin-top:4px;min-height:70px;"></textarea>
            ${emailTextRequired ? '' : `<div class="ttm-macro-presets">
              <button type="button" class="ttm-macro-preset-chip" data-text="Согласовано закрытие заявки по почте">Согласовано по почте</button>
              <button type="button" class="ttm-macro-preset-chip" data-text="Клиент подтвердил закрытие инцидента по электронной почте">Клиент подтвердил</button>
            </div>`}
            <div class="ttm-macro-sub" style="margin-top:10px;">Письмо клиента — прикреплю сам и закрою:</div>
            <label class="ttm-macro-drop" id="ttm-macro-drop" tabindex="0">
              <input type="file" id="ttm-macro-file" multiple style="display:none;">
              <span id="ttm-macro-drop-text">Перетащи файл письма сюда (режим «По почте» включится сам), вставь Ctrl+V или нажми, чтобы выбрать</span>
            </label>
            <div class="ttm-macro-files" id="ttm-macro-files"></div>
          </div>
        ` : ''}
        <div class="ttm-macro-actions">
          <button type="button" class="ttm-macro-btn cancel">Отмена</button>
          <button type="button" class="ttm-macro-btn primary ok">${okLabel || 'Продолжить'}</button>
        </div>
      </div>`;
    document.body.appendChild(backdrop);

    let activeMode = 'phone';
    const phonePane = backdrop.querySelector('#ttm-macro-phone-pane');
    const emailPane = backdrop.querySelector('#ttm-macro-email-pane');
    const phoneInput = backdrop.querySelector('#ttm-macro-phone');
    const nameInput = backdrop.querySelector('#ttm-macro-name');
    phoneInput.value = first ? first.phone : '';
    nameInput.value = first ? first.name : '';
    const phraseInput = backdrop.querySelector('#ttm-macro-phrase');
    if (phraseInput) phraseInput.value = phrase; // всегда стартуем с готового текста
    const commentInput = backdrop.querySelector('#ttm-macro-comment');

    const finish = (result) => { backdrop.remove(); resolve(result); };
    const emailInput = backdrop.querySelector('#ttm-macro-email');

    const setMode = (mode) => {
      activeMode = mode;
      backdrop.querySelectorAll('.ttm-macro-mode-tab').forEach(t => t.classList.toggle('active', t.dataset.mode === mode));
      if (phonePane) phonePane.style.display = mode === 'phone' ? '' : 'none';
      if (emailPane) emailPane.style.display = mode === 'email' ? '' : 'none';
      if (mode === 'email' && emailInput) emailInput.focus();
      else if (phoneInput) phoneInput.focus();
    };
    backdrop.querySelectorAll('.ttm-macro-mode-tab').forEach(tab => {
      tab.addEventListener('click', () => setMode(tab.dataset.mode));
    });

    backdrop.querySelectorAll('.ttm-macro-preset-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        if (emailInput) {
          emailInput.value = chip.dataset.text || '';
          emailInput.focus();
        }
      });
    });

    // Файл письма: выбор, перетаскивание или вставка из буфера
    let emailFiles = [];
    const fileInput = backdrop.querySelector('#ttm-macro-file');
    const dropZone = backdrop.querySelector('#ttm-macro-drop');
    const filesBox = backdrop.querySelector('#ttm-macro-files');
    // Текст письма (.msg/.eml) → в поле комментария: последний ответ, без форматирования.
    // v2.36.0: закрытие сразу — текст вставлен, письмо прикрепится и «ВЫПОЛНИТЬ»+«ДА» нажмутся сами
    const fillFromLetter = async (list) => {
      if (!FEATURE_FLAGS.letterTextAutoFill || !emailInput) return;
      const letter = Array.from(list || []).find(f => /\.(msg|eml)$/i.test(f.name || ''));
      if (!letter) return;
      const parsed = await ttmMsgParseFile(letter);
      if (!parsed || !parsed.body) {
        ttmMacroToast('⚠️ Не удалось прочитать текст письма — впиши комментарий вручную', true, 7000);
        return;
      }
      if (emailInput.value.trim()) return; // оператор уже написал сам — не перетираем
      emailInput.value = parsed.body;
      emailInput.focus();
      ttmMacroToast(`📧 Текст письма вставлен (последний ответ, ${parsed.body.length} симв.) — прикреплю и закрою сам`, false, 8000);
    };
    const renderFiles = () => {
      if (!filesBox) return;
      filesBox.innerHTML = '';
      emailFiles.forEach((f, i) => {
        const row = document.createElement('div');
        row.className = 'ttm-macro-file-row';
        row.innerHTML = `<span>📎 ${ttmEsc(f.name)}</span><span class="ttm-macro-file-size">${Math.max(1, Math.round(f.size / 1024))} КБ</span><span class="ttm-macro-file-del" title="Убрать">✕</span>`;
        row.querySelector('.ttm-macro-file-del').addEventListener('click', (e) => {
          e.preventDefault();
          emailFiles.splice(i, 1);
          renderFiles();
        });
        filesBox.appendChild(row);
      });
      if (dropZone) dropZone.classList.toggle('has-files', emailFiles.length > 0);
    };
    const addFiles = (list) => {
      Array.from(list || []).forEach(f => {
        if (!emailFiles.some(x => x.name === f.name && x.size === f.size)) emailFiles.push(f);
      });
      renderFiles();
      fillFromLetter(list).catch(() => {});
    };
    if (fileInput) fileInput.addEventListener('change', () => { addFiles(fileInput.files); fileInput.value = ''; });
    if (dropZone) {
      ['dragenter', 'dragover'].forEach(evt => dropZone.addEventListener(evt, (e) => {
        e.preventDefault(); e.stopPropagation();
        dropZone.classList.add('drag');
      }));
      dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag'));
      dropZone.addEventListener('drop', (e) => {
        e.preventDefault(); e.stopPropagation();
        dropZone.classList.remove('drag');
        if (e.dataTransfer) addFiles(e.dataTransfer.files);
      });
    }
    // Перетащили файл в любое место окна (даже в режиме «По телефону») — сразу включаем
    // «По почте» и берём файл. И не даём странице ТТМ под окном открыть «Добавить контакт»
    // по своей автоматике перетаскивания
    backdrop.addEventListener('dragover', (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
    });
    backdrop.addEventListener('drop', (e) => {
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      e.preventDefault();
      if (activeMode !== 'email') setMode('email');
      addFiles(e.dataTransfer.files);
    });
    backdrop.addEventListener('paste', (e) => {
      if (!e.clipboardData || !e.clipboardData.files.length) return;
      e.preventDefault();
      if (activeMode !== 'email') setMode('email');
      addFiles(e.clipboardData.files);
    });

    const submit = () => {
      // Режим «По почте» (или вставлен текст в поле письма) — закрытие по почте
      const emailText = emailInput ? emailInput.value.trim() : '';
      if (activeMode === 'email' || emailText) {
        if (emailTextRequired && !emailText) {
          ttmMacroToast('⚠️ Нужен текст письма: брось .msg/.eml или вставь текст — стандартной фразы тут нет', true, 8000);
          if (emailInput) emailInput.focus();
          return;
        }
        finish({
          email: emailText || 'Согласовано закрытие заявки по почте',
          files: emailFiles.slice(),
          autoSubmit: true // v2.36.0: галочки нет — закрытие сразу, «ВЫПОЛНИТЬ»+«ДА» сами
        });
        return;
      }
      const phone = ttmMacroParsePhone(phoneInput.value);
      if (!phone) {
        ttmMacroToast('⚠️ Не похоже на телефон (нужно 10–11 цифр)', true);
        phoneInput.focus();
        return;
      }
      finish({ phone, name: nameInput.value.trim() || 'Клиент', phrase: phraseInput ? (phraseInput.value.trim() || phrase) : undefined, comment: commentInput ? commentInput.value.trim() : '' });
    };

    backdrop.querySelector('.ok').addEventListener('click', submit);
    backdrop.querySelector('.cancel').addEventListener('click', () => finish(null));
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) finish(null); });
    phoneInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); nameInput.focus(); nameInput.select(); }
    });
    nameInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault(); e.stopPropagation();
      if (phraseInput) { phraseInput.focus(); phraseInput.select(); }
      else if (commentInput) commentInput.focus();
      else submit();
    });
    if (commentInput) commentInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); submit(); }
      else if (e.key === 'Enter') e.stopPropagation(); // Enter тут - перенос строки, не должен дойти до горячих клавиш
    });
    if (emailInput) emailInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); submit(); }
      else if (e.key === 'Enter') e.stopPropagation(); // Enter тут - перенос строки, не должен дойти до горячих клавиш
    });
    if (phraseInput) phraseInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); submit(); }
    });
    backdrop.querySelectorAll('.ttm-macro-known-item').forEach(item => {
      item.addEventListener('click', () => {
        const c = knownContacts[Number(item.dataset.idx)];
        phoneInput.value = c.phone;
        nameInput.value = c.name;
        nameInput.focus();
        nameInput.select();
      });
    });

    phoneInput.focus();
    phoneInput.select();
  });
}

function ttmMacroPrompt({ title, hint, value, okLabel, compact }) {
  ttmMacroEnsureStyle();
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.id = 'ttm-macro-backdrop';
    const field = compact ? `<input type="text" class="ttm-macro-input">` : `<textarea></textarea>`;
    backdrop.innerHTML = `
      <div id="ttm-macro-dialog"${compact ? ' class="compact"' : ''}>
        <div class="ttm-macro-title">${title}</div>
        <div class="ttm-macro-sub">${hint}</div>
        ${field}
        <div class="ttm-macro-actions">
          <button type="button" class="ttm-macro-btn cancel">Отмена</button>
          <button type="button" class="ttm-macro-btn primary ok">${okLabel}</button>
        </div>
      </div>`;
    document.body.appendChild(backdrop);

    const input = backdrop.querySelector(compact ? '.ttm-macro-input' : 'textarea');
    input.value = value || '';
    const finish = (result) => { backdrop.remove(); resolve(result); };

    backdrop.querySelector('.ok').addEventListener('click', () => finish(input.value));
    backdrop.querySelector('.cancel').addEventListener('click', () => finish(null));
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) finish(null); });
    if (compact) {
      // Однострочное поле - Enter всегда подтверждает, переносов строк тут не бывает
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(input.value); }
      });
    }

    input.focus();
    input.select(); // сразу выделено - Ctrl+C копирует всё, начать печатать - заменить всё
  });
}

// Вписывает текст в Quill-редактор - тем же способом, что уже работает у нас для комментария
// на странице регистрации: заменяем содержимое и сообщаем об изменении событием input
function ttmMacroFillQuill(editor, text) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  editor.innerHTML = text.split('\n').map(line => `<p>${line ? esc(line) : '<br>'}</p>`).join('');
  editor.classList.remove('ql-blank'); // класс Quill для стиля "пусто/плейсхолдер"
  editor.dispatchEvent(new Event('input', { bubbles: true }));
}

// Пустой комментарий блокирует «Добавить» (кнопка disabled) — вписываем «+» в пустое поле,
// чтобы оператор мог сразу нажать «Добавить» сам и письмо прикрепилось. Саму кнопку НЕ жмём.
// Непустое поле не трогаем. Возвращает true, если «+» вписан
function ttmPlusIfEmptyComment(scope) {
  const root = scope || document;
  const editor = root.querySelector('.ql-editor');
  if (editor) {
    if ((editor.textContent || '').trim()) return false;
    ttmMacroFillQuill(editor, '+');
    return true;
  }
  const ta = root.querySelector('textarea');
  if (ta && !ta.value.trim()) {
    ttmMacroFillControl(ta, '+');
    return true;
  }
  return false;
}

// Пункт меню F2 → 1 → 5 «Требуется ожидание»: в текущей заявке открываем последнее задание,
// выбираем «Требуется ожидание», «+» в пустой комментарий, жмём «ВЫПОЛНИТЬ» и «Принять в работу».
// Отдельный пункт по явному запросу оператора — макрос F2 1 2 это сам НЕ делает (v2.32.0)
async function ttmMacroEnsureWaitingTask() {
  // Работаем ТОЛЬКО с принятой задачей: открытая форма комментария и нет кнопки «Принять».
  // Непринятые/закрытые задания не трогаем вообще (правило пользователя v2.34.1)
  const cards = Array.from(document.querySelectorAll('.task-card'));
  const accepted = cards.filter(c => c.querySelector('.ql-editor, textarea') && !c.querySelector('[data-qa-id$="-pick-up-btn"]'));
  const card = accepted[accepted.length - 1];
  if (!card) {
    ttmMacroToast('⚠️ Нет принятого задания с открытой формой — работаем только с принятыми. Прими задание и повтори', true, 9000);
    return false;
  }
  console.log('[TTM Content] ⏳ принятое задание:', (card.querySelector('[data-qa-id$="-header-type-name"]') || {}).textContent, card.getAttribute('data-qa-id'));
  ttmMacroToast('⏳ Принятое задание найдено — ставлю «+» и результат…', false, 3000);
  ttmPlusIfEmptyComment(card);
  // «Требуется ожидание» — значение поля «Результат» (mat-select), как у недозвона
  const cardQa = card.getAttribute('data-qa-id') || '';
  await ttmWaitUiSettled(card, { quietMs: 200, timeout: 5000 });
  const opts = { match: ['Требуется ожидание'], search: 'Требуется ожидание', label: '', timeout: 8000 };
  let res = await ttmSelectMatOption(
    `[data-qa-id^="${cardQa}-result-group-"][data-qa-id$="-rule-id-select-search"] mat-select`, opts);
  if (!res.ok && res.reason === 'nofield') {
    // запасной селектор: любой селект результата внутри карточки (qa-id может отличаться)
    res = await ttmSelectMatOption(`[data-qa-id^="${cardQa}-result-group-"] mat-select`, opts);
  }
  console.log('[TTM Content] ⏳ результат «Требуется ожидание»: ', res);
  if (res.ok) {
    ttmMacroToast(`⏳ Результат: «${res.value || 'Требуется ожидание'}» — жму «ВЫПОЛНИТЬ»`, false, 4000);
    await ttmWaitUiSettled(card, { quietMs: 250, timeout: 6000 });
  } else {
    // запасной путь: вдруг «Требуется ожидание» показан чекбоксом/пунктом, а не селектом
    const opt = await ttmMacroWaitFor(() => {
      for (const root of [card, document.querySelector('.cdk-overlay-container')]) {
        if (!root) continue;
        const el = Array.from(root.querySelectorAll('button, mat-checkbox, mat-option, mat-radio-button, [role="checkbox"], [role="option"], label'))
          .find(e => ttmElVisible(e) && /требуется\s+ожидание/i.test(e.textContent || ''));
        if (el) return el;
      }
      return null;
    }, 2000);
    if (opt) {
      const cb = opt.querySelector && opt.querySelector('input[type="checkbox"]');
      if (cb) { if (!cb.checked) cb.click(); } else opt.click();
    } else {
      ttmMacroToast(`⚠️ «Результат»: ${ttmSelectProblemText(res, '«Результат»', 'Требуется ожидание')} — выбери сам, потом «ВЫПОЛНИТЬ» и «Принять»`, true, 9000);
      return false;
    }
  }
  // После результата ТТМ показывает отдельную кнопку «ВЫПОЛНИТЬ И ПРИНЯТЬ» — жмём её
  // (она сама принимает следующее задание); если её нет — обычная «ВЫПОЛНИТЬ» + «Принять»
  const combinedRe = /выполнить\s+и\s+принять/i;
  const hasCombined = Array.from(card.querySelectorAll('button')).some(b => combinedRe.test((b.textContent || '').trim()));
  const ok = await ttmMacroSubmitCardSafely(card, {
    text: '+',
    successText: hasCombined ? '✅ «ВЫПОЛНИТЬ И ПРИНЯТЬ» нажата' : '✅ «ВЫПОЛНИТЬ» нажата',
    submitText: hasCombined ? combinedRe : undefined
  });
  if (!ok) return false;
  if (hasCombined) return true; // принятие уже сделано кнопкой «Выполнить и принять»
  // «Принять в работу» — разрешено пользователем в этом сценарии; ищем в списке заданий тикета
  const scope = card.parentElement || document;
  const pick = await ttmMacroWaitFor(() => {
    const b = scope.querySelector('[data-qa-id$="-pick-up-btn"]')
      || Array.from(scope.querySelectorAll('button')).find(x => /принять\s+в\s+работу/i.test(x.textContent || ''));
    return b && ttmElVisible(b) && !b.disabled ? b : null;
  }, 6000);
  if (pick) {
    pick.click();
    console.log('[TTM Content] ⏳ нажал «Принять в работу» (сценарий «Требуется ожидание»)');
    ttmMacroToast('✅ «Принять в работу» нажата', false, 5000);
  } else {
    ttmMacroToast('⚠️ «Принять в работу» не нашёл — прими сам', true, 7000);
  }
  return true;
}

// Текст последнего письма, брошенного на регистрацию: сохраняем сразу при броске,
// чтобы «Заполнить почта» вставила его в комментарий, даже если поля тогда ещё не было
let ttmRegLetterText = '';

// Регистрация по почте: текст письма (.msg/.eml) в комментарий регистрации — то же поле,
// куда «Заполнить Звонок» вставляет текст звонка. Пустое поле — вставляем; непустое —
// дописываем в конец, написанное оператором не стираем. Подтверждает оператор сам
async function ttmRegFillLetterText(file) {
  try {
    const parsed = await ttmMsgParseFile(file);
    if (!parsed || !parsed.body) {
      ttmMacroToast('⚠️ Не удалось прочитать текст письма — впиши комментарий вручную', true, 7000);
      return;
    }
    ttmRegLetterText = parsed.body; // пригодится для «Заполнить почта», даже если поля сейчас нет
    ttmRegLetterStep2(parsed); // услуга/тип обращения из письма + «просрочено», если письмо старше 40 мин
    const editor = document.querySelector('quill-editor[data-qa-id="petition-reason-close-comment-input"] .ql-editor')
      || document.querySelector('.ql-editor');
    if (!editor) {
      ttmMacroToast('📧 Текст письма сохранён — вставлю в комментарий при «Заполнить почта»', false, 8000);
      return;
    }
    const existing = (editor.textContent || '').trim();
    if (existing.includes(parsed.body.slice(0, 80))) return; // уже вставлен — не дублируем
    ttmMacroFillQuill(editor, existing ? existing + '\n\n' + parsed.body : parsed.body);
    ttmMacroToast('📧 Текст письма в комментарии регистрации (последний ответ, без форматирования). Проверь перед сохранением', false, 8000);
  } catch (e) {
    console.warn('[TTM Content] 📧 текст письма на регистрации:', e);
  }
}

// Обычное поле: Angular не заметит просто присвоенное .value - нужен нативный сеттер и события
function ttmMacroFillControl(control, value) {
  if (control.classList && control.classList.contains('ql-editor')) {
    ttmMacroFillQuill(control, value);
    return;
  }
  const proto = control.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  setter.call(control, value);
  control.dispatchEvent(new Event('input', { bubbles: true }));
  control.dispatchEvent(new Event('change', { bubbles: true }));
}

// ---------- Данные для обращения: спрашиваем у оператора ----------

// Телефон: только 10-11 цифр (мобильный или с кодом города). 8-значное число - это номер ТТ,
// его за телефон не принимаем; 8 в начале -> 7
function ttmMacroParsePhone(text) {
  const digits = String(text || '').replace(/\D/g, '');
  if (digits.length === 11) return digits[0] === '8' ? '7' + digits.slice(1) : digits;
  if (digits.length === 10) return '7' + digits;
  return '';
}

// Формат номера зависит от места: в тексте комментариев - без ведущей 7/8 (9600428198), в карточке
// контакта ТТМ ("Вставить номер") - с 7 (79600428198). Не похоже на телефон - возвращаем как есть
function ttmMacroPhoneNo7(phone) {
  const full = ttmMacroParsePhone(phone);
  return full ? full.slice(1) : String(phone || '');
}
function ttmMacroPhoneWith7(phone) {
  return ttmMacroParsePhone(phone) || String(phone || '');
}

// Поле "Наименование" (организация клиента) на странице тикета - подтверждено вживую в двух
// местах, оба с data-qa-id, оканчивающимся на "-organization-name": в верхней информационной
// строке тикета ("ticket-info-bar-list-item-organization-name", без номера тикета в самом id)
// и в блоке клиента на боковой панели ("ticket-<номер>-sidebar-panel-client-block-list-item-
// organization-name"). Берём первое видимое непустое значение - если поле показывает "—"
// (прочерк, когда организация не указана), это не считается значением
function ttmMacroGuessOrganization() {
  const candidates = document.querySelectorAll('[data-qa-id$="-organization-name"]');
  for (const el of candidates) {
    if (!ttmMacroVisible(el)) continue;
    // Сам элемент с этим data-qa-id содержит ОБЕ строки - подпись "Наименование" (<small>) и
    // значение (<p>/<a>) - берём именно строку со значением, а не всё вместе
    const valueEl = el.querySelector('p.mat-line, a.mat-line') || el;
    const text = (valueEl.textContent || '').replace(/\s+/g, ' ').trim();
    if (text && text !== '—' && text !== '-') return text;
  }
  return '';
}

// Сохраняет запись в историю звонков независимо от общей формы панели - НЕ трогает ни саму
// панель, ни черновик: если оператор параллельно заполняет там что-то другое (другой звонок),
// это не должно быть задето и тем более затёрто. Формат записи - как у обычного сохранения
// через панель (callsSave), только собирается напрямую, без чтения DOM формы.
// Возвращает true/false - раньше при неудачном ТТ молча ничего не делала, из-за этого непонятно
// было, почему звонок иногда не появляется в истории; теперь вызывающий код может предупредить
function ttmMacroSaveEntryRecord({ ticket, name, org, phrase }, onDone) {
  if (!ticket || !/^\d{8}$/.test(ticket)) {
    console.warn('[TTM Macro] ⚠️ ttmMacroSaveEntryRecord: не сохраняю в историю звонков - нет корректного номера ТТ (нужно 8 цифр), получил:', JSON.stringify(ticket));
    return false;
  }

  chrome.storage.local.get({ callLog: [] }, (data) => {
    const log = data.callLog || [];
    const now = new Date();
    const idx = log.findIndex(r => r.ticket === ticket);

    const values = {};
    CALLS_FIELD_IDS.forEach(id => { values[id] = ''; });
    values.ticket = ticket;
    values.name = name;
    values.info = 'Вход';
    values.org = org || '';
    values['entry-comment'] = `${name} ${phrase}`;

    const record = {
      ...values,
      date: idx > -1 ? log[idx].date : now.toLocaleDateString('ru-RU'),
      time: idx > -1 ? log[idx].time : now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
      updatedAt: now.getTime(),
      viaChannel: null
    };

    if (idx > -1) log[idx] = record;
    else log.unshift(record);
    if (log.length > 2000) log.length = 2000; // тот же лимит истории, что и в callsSave

    chrome.storage.local.set({ callLog: log }, () => {
      const err = chrome.runtime && chrome.runtime.lastError;
      console.log('[TTM Macro] 🔍 запись "Вход" в историю звонков, ТТ', ticket, '| ошибка:', err && err.message, '| записей:', log.length);
      if (onDone) onDone(!err, err && err.message);
    });
  });
  return true;
}

// ---------- Форма «Обращение клиента» ----------

function ttmMacroControlIsEmpty(control) {
  if (control.classList.contains('ql-editor')) return control.classList.contains('ql-blank') || !control.textContent.trim();
  return !(control.value || '').trim();
}

// Разметка подтверждена вживую (операторская выгрузка DOM): кнопка «Обращение клиента» в тулбаре
// НЕ открывает отдельную форму с полями телефона/имени/ТТ - такой формы у неё нет. Она создаёт
// новое задание «Запрос клиента» - карточку ТОЙ ЖЕ структуры, что и «Подтвердил закрытие»: поле
// комментария, «Результат» (по умолчанию уже «Завершить задание», подсказка «Закрытие Инцидента»)
// и «Целевое подразделение» (по умолчанию уже «Архив»), кнопки ВЫПОЛНИТЬ / ВЫПОЛНИТЬ И ПРИНЯТЬ /
// ОСТАВИТЬ КОММЕНТАРИЙ. На одном тикете таких заданий может быть сразу два - все селекторы ниже
// привязаны к data-qa-id именно НОВОЙ карточки, остальные открытые задания не трогаем.
// Номер/имя обратившегося сюда никогда и не вписывались в форму - их просто нет куда вписывать;
// вместо этого они идут в сам текст комментария, точно как в «Подтвердил закрытие»
async function ttmMacroOpenClientRequestCard() {
  const button = document.querySelector('[data-qa-id$="-task-toolbar-client-request-btn"]');
  if (!button || !ttmMacroVisible(button)) {
    ttmMacroToast('⚠️ Не нашёл кнопку «Обращение клиента» — открой тикет на вкладке заданий', true);
    return null;
  }
  if (button.disabled) {
    ttmMacroToast('⚠️ Кнопка «Обращение клиента» сейчас недоступна на этом тикете', true);
    return null;
  }

  // Если пустая карточка «Запрос клиента» уже открыта (например, прошлый запуск не довели до конца
  // или TTM успел создать её сам) - работаем с ней, а не создаём вторую
  const reuse = ttmMacroVisibleCommentEditors().find(ed => {
    const c = ed.closest('.task-card');
    const t = c && c.querySelector('[data-qa-id$="-header-type-name"]');
    return t && /запрос клиента/i.test(t.textContent || '') && ttmMacroControlIsEmpty(ed);
  });
  let editor = reuse;
  if (!editor) {
    // Новое задание узнаём по НОВОЙ карточке «Запрос клиента» (раньше — по новому полю на экране,
    // и это сбивали поля самой панели «Звонки»). ТТМ при лагах создаёт её не за 5 секунд — ждём до 15
    const isRequestCard = (c) => {
      const t = c.querySelector('[data-qa-id$="-header-type-name"]');
      return !!t && /запрос клиента/i.test(t.textContent || '');
    };
    const beforeCards = new Set(document.querySelectorAll('.task-card'));
    const beforeEditors = new Set(ttmMacroVisibleCommentEditors());
    button.click();
    ttmMacroToast('🔄 Открываю «Обращение клиента»…', false);

    const newCard = await ttmMacroWaitFor(() => {
      const fresh = Array.from(document.querySelectorAll('.task-card')).filter(c => !beforeCards.has(c));
      return fresh.find(isRequestCard) || null;
    }, 15000);

    if (newCard) {
      // карточка есть — даём ТТМ её дорисовать, потом берём поле комментария из неё
      await ttmWaitUiSettled(newCard, { quietMs: 250, timeout: 6000 });
      const qa = newCard.getAttribute('data-qa-id');
      editor = await ttmMacroWaitFor(() => {
        const c = (qa && document.querySelector(`.task-card[data-qa-id="${qa}"]`)) || newCard;
        return Array.from(c.querySelectorAll('.ql-editor[contenteditable="true"], textarea')).find(ttmMacroVisible) || null;
      }, 8000);
    } else {
      // запасной путь — старый: новое поле комментария (уже без полей самого расширения)
      editor = ttmMacroVisibleCommentEditors().find(ed => !beforeEditors.has(ed)) || null;
    }
    if (!editor) {
      ttmMacroToast(newCard
        ? '⚠️ Карточка «Запрос клиента» создана, но поле комментария в ней не появилось — впиши вручную'
        : '⚠️ Нажал «Обращение клиента», но за 15 с новое задание не появилось — проверь страницу', true, 9000);
      return null;
    }
    const extra = Array.from(document.querySelectorAll('.task-card')).filter(c => !beforeCards.has(c) && isRequestCard(c));
    console.log('[TTM Macro] 🔍 новых карточек «Запрос клиента» после одного клика:', extra.length);
    if (extra.length > 1) {
      ttmMacroToast(`⚠️ После одного клика появилось ${extra.length} карточки «Запрос клиента» — работаю с первой, лишние закрой вручную`, true, 7000);
    }
  }

  const card = editor.closest('.task-card');
  const cardQa = card && card.getAttribute('data-qa-id');
  console.log('[TTM Macro] 🔍 карточка «Запрос клиента» найдена?', !!card, '| data-qa-id:', cardQa);
  if (!card || !cardQa) {
    ttmMacroToast('⚠️ Новое задание появилось, но не нашёл его карточку (data-qa-id) — проверь вручную', true);
    return null;
  }

  return { card, cardQa, editor };
}

// Макрос: спросить номер и имя (одно окошко, список известных контактов снизу), нажать
// «Обращение клиента» (это создаёт задание «Запрос клиента»), вписать в его комментарий
// "<номер> - <имя> <фраза>" и довести до ВЫПОЛНИТЬ - той же логикой, что и «Подтвердил закрытие»
// (ttmMacroRunCardSubmit), только «Результат» здесь уже стоит по умолчанию, выбирать не нужно.
// Звонок сохраняется в историю ("Вход") независимо от исхода с ВЫПОЛНИТЬ - текст в задание уже
// вписан, это и есть факт обращения. Номер ТТ берём из data-qa-id самой новой карточки (вида
// "ticket-<ТТ>-tasks-..."), а не только из адреса страницы - надёжнее
let ttmMacroClientRequestBusy = false;
async function ttmMacroClientRequestFill(phrase) {
  // Защита от повторного запуска, пока предыдущий ещё идёт (двойное нажатие, залипшая клавиша) -
  // иначе вторая копия открыла бы вторую карточку «Запрос клиента»
  if (ttmMacroClientRequestBusy) {
    console.log('[TTM Macro] ⏳ «Обращение клиента» уже выполняется - повторный запуск проигнорирован');
    return;
  }
  ttmMacroClientRequestBusy = true;
  try {
    await ttmMacroClientRequestFillInner(phrase);
  } finally {
    ttmMacroClientRequestBusy = false;
  }
}

async function ttmMacroClientRequestFillInner(defaultPhrase) {
  const known = ttmMacroGetAllContacts();
  const answer = await ttmMacroAskPhoneAndName({
    title: '📞 Обращение клиента',
    hint: 'Номер телефона и имя обратившегося',
    knownContacts: known,
    phrase: defaultPhrase
  });
  if (answer === null) return; // отмена - ничего на странице не трогаем
  const { phone, name } = answer;
  const phrase = answer.phrase || defaultPhrase; // текст после имени - тот, что оператор оставил/поправил в окошке

  // Номер ТТ: из самой кнопки тулбара (её data-qa-id "ticket-<ТТ>-task-toolbar-...") - самый надёжный
  // источник, потом из адреса страницы. Сохраняем в историю звонков СРАЗУ, до всех кликов по
  // странице - чтобы последующие сбои с карточкой не отменяли запись
  const btn = document.querySelector('[data-qa-id$="-task-toolbar-client-request-btn"]');
  const ticketFromBtn = btn && ((btn.getAttribute('data-qa-id') || '').match(/^ticket-(\d+)-/) || [])[1];
  const ticket = ticketFromBtn || getTicketNumberFromUrl() || '';
  const saved = ttmMacroSaveEntryRecord(
    { ticket, name, org: ttmMacroGuessOrganization(), phrase },
    (ok, msg) => { if (!ok) ttmMacroToast('⚠️ Не удалось сохранить звонок в историю: ' + msg, true, 8000); }
  );
  if (!saved) {
    ttmMacroToast(`⚠️ В историю звонков НЕ сохранил - не распознал номер ТТ (нужно 8 цифр, получил: «${ticket || 'пусто'}»)`, true, 8000);
  }

  const opened = await ttmMacroOpenClientRequestCard();
  if (!opened) return;
  const { cardQa, editor } = opened;

  const text = phone ? `${ttmMacroPhoneNo7(phone)} - ${name} ${phrase}` : `${name} ${phrase}`;
  const filled = await ttmFillCardCommentVerified(cardQa, text, editor);
  if (!filled.ok) {
    ttmMacroToast(`⚠️ «Запрос клиента» создан, но текст не удержался в поле (ТТМ перерисовывал карточку). Впиши вручную: «${text}»`, true, 12000);
    return;
  }
  const card = document.querySelector(`.task-card[data-qa-id="${cardQa}"]`) || opened.card;

  await ttmMacroRunCardSubmit({
    card,
    cardQa,
    text,
    successText: `✅ Обращение оформлено${saved ? ' и сохранено в звонки' : ''}: «${text}»`,
    // v2.34.3: по просьбе оператора в «Запросе клиента» результат = «Завершить задание»
    resultOption: 'Завершить задание',
    resultSearchText: 'Завершить задание'
  });
}

// ---------- Форма создания тикета (мастер, «Интернет»): поля после адреса ----------
// Разметка подтверждена сохранённой страницей. Заполняем ТОЛЬКО блок после адреса: «Технология»
// (Оптика), «Интерфейс» (GigabitEthernet), «Скорость» + единицы (Кб/с), «Тип канала» (Основной),
// «CE» и «PE». Проблему (тип/подтип/суть) НЕ трогаем. Скорость, CE и PE - прочерк «-» (так попросили),
// без вопросов. «Сохранить и далее» не нажимаем.

// Выбор варианта в mat-select по data-qa-id поля (обёртка app-rt-mat-select-search или сам mat-select).
// Перед выбором ждём, пока форма закончит пересчёт (после «Технологии» зависимые поля
// перерисовываются), после — что значение реально встало
function ttmFormRoot() {
  const any = document.querySelector('[data-qa-id="speed-value-input"], [data-qa-id="ip-address-ce-input"]');
  return (any && (any.closest('form') || any.closest('mat-card, .mat-card, mat-step, .mat-step') )) || document.body;
}

async function ttmMacroSelectByQa(qa, optionText) {
  const selector = `[data-qa-id="${qa}"] mat-select, mat-select[data-qa-id="${qa}"]`;
  // после предыдущего поля форма уже дождалась тишины — тут только короткая проверка
  await ttmWaitUiSettled(ttmFormRoot(), { quietMs: 80, timeout: 3000 });
  const el = await ttmMacroWaitFor(() => {
    const e = document.querySelector(selector);
    return (e && e.getAttribute('aria-disabled') !== 'true') ? e : null;
  }, 6000);
  if (!el) return false;
  const res = await ttmSelectMatOption(selector, { match: [optionText], search: optionText, label: '', timeout: 6000 });
  await ttmWaitUiSettled(ttmFormRoot(), { quietMs: 200, timeout: 4000 }); // зависимые поля пересчитываются
  return !!res.ok;
}

// Текст в поле формы — как при ручном вводе: фокус → ввод → уход из поля. Некоторые поля ТТМ
// (фильтр «только цифры», маски) обрабатывают значение только при уходе из поля — раньше прочерк
// ставился без фокуса и молча стирался уже после проверки. Возвращает: удержалось ли значение
async function ttmFillFormInputVerified(qa, value) {
  const get = () => {
    const el = document.querySelector(`[data-qa-id="${qa}"]`);
    return el && !el.disabled && !el.readOnly && ttmMacroVisible(el) ? el : null;
  };
  for (let attempt = 1; attempt <= 3; attempt++) {
    const input = await ttmMacroWaitFor(get, 5000);
    if (!input) return false;
    if (input.value === value) return true;
    input.focus();
    input.select && input.select();
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, value);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new FocusEvent('blur', { bubbles: false }));
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    input.blur();
    await ttmWaitUiSettled(ttmFormRoot(), { quietMs: 120, timeout: 2500 });
    const cur = get();
    if (cur && cur.value === value) return true;
  }
  return false;
}

// Что стоит в mat-select сейчас (без текста значков)
function ttmSelectValueByQa(qa) {
  const el = document.querySelector(`[data-qa-id="${qa}"] mat-select, mat-select[data-qa-id="${qa}"]`);
  return el ? ttmNorm(ttmTextNoIcons(el.querySelector('.mat-select-value, .mat-mdc-select-value') || el)) : '';
}

let ttmTicketFormBusy = false;
async function ttmMacroFillTicketForm() {
  if (ttmTicketFormBusy) return; // второй запуск поверх первого и давал «баги»
  if (!document.querySelector('[data-qa-id="speed-value-input"], [data-qa-id="ip-address-ce-input"]')) {
    ttmMacroToast('⚠️ Не вижу полей «Скорость»/«CE» — открой шаг создания тикета с блоком после адреса', true);
    return;
  }
  ttmTicketFormBusy = true;
  try {
    const selects = [
      { qa: 'order-address-technology-select-select-search', value: 'Оптика', label: 'технология' },
      { qa: 'point2-interface-select-select-search', value: 'GigabitEthernet', label: 'интерфейс' },
      { qa: 'speed-measure-select-select-search', value: 'Кб/с', label: 'единицы Кб/с' },
      { qa: 'channel-type-select-select-search', value: 'Основной', label: 'тип канала' }
    ];
    // Прочерк во все три поля (так попросили)
    const inputs = [
      { qa: 'speed-value-input', value: '-', label: 'скорость' },
      { qa: 'ip-address-ce-input', value: '-', label: 'CE' },
      { qa: 'ip-address-pe-input', value: '-', label: 'PE' }
    ];

    ttmMacroToast('🔄 Заполняю форму по порядку…', false, 3000);
    const t0 = Date.now();
    const lap = (label) => console.log(`[TTM Macro] ⏱ форма: ${label} — ${((Date.now() - t0) / 1000).toFixed(1)} с`);
    for (const f of selects) { f.ok = await ttmMacroSelectByQa(f.qa, f.value); lap(f.label); }
    for (const f of inputs) { f.ok = await ttmFillFormInputVerified(f.qa, f.value); lap(f.label); }

    // Контрольный проход: форма могла сбросить что-то при пересчёте уже после нашего шага
    await ttmWaitUiSettled(ttmFormRoot(), { quietMs: 300, timeout: 5000 });
    for (const f of selects) {
      const cur = ttmSelectValueByQa(f.qa);
      if (document.querySelector(`[data-qa-id="${f.qa}"]`) && !cur.startsWith(ttmNorm(f.value))) {
        console.log(`[TTM Macro] 🔁 «${f.label}» сбросилось (${cur || 'пусто'}) — выбираю заново`);
        f.ok = await ttmMacroSelectByQa(f.qa, f.value);
      }
    }
    for (const f of inputs) {
      const el = document.querySelector(`[data-qa-id="${f.qa}"]`);
      if (el && el.value !== f.value) {
        console.log(`[TTM Macro] 🔁 «${f.label}» сбросилось — вписываю заново`);
        f.ok = await ttmFillFormInputVerified(f.qa, f.value);
      }
    }

    const all = selects.concat(inputs);
    const done = all.filter(f => f.ok).map(f => f.label);
    const failed = all.filter(f => !f.ok).map(f => f.label);
    ttmMacroToast(`${failed.length ? '⚠️' : '✅'} Заполнено: ${done.join(', ') || 'ничего'}${failed.length ? `. Не вышло: ${failed.join(', ')} — допиши вручную` : ''}. Проверь и жми «Сохранить и далее»`, failed.length > 0, 9000);
  } finally {
    ttmTicketFormBusy = false;
  }
}

// ============ Автозаполнение блока после адреса — без F2 ============
// Как только на форме создания ТТ появился адрес и виден блок «Интернет» (Скорость/CE/PE),
// запускаем тот же макрос, что F2 → «Форма тикета». Сам блок CE/PE — и есть критерий
// «если интернет»: на других услугах он не рендерится. Адрес ждём «устоявшимся» 1.5 с
// и не трогаем, пока курсор в поле адреса — чтобы не перебивать ввод оператора
let ttmAddrAutoLast = '';
let ttmAddrAutoCandidate = '';
let ttmAddrAutoSince = 0;
let ttmAddrAutoTries = 0;

function ttmAddressFormValue() {
  const inp = document.querySelector('[data-qa-id="order-address-input"]');
  if (inp && inp.value.trim()) return inp.value.trim();
  return ttmSelectValueByQa('order-address-address-select-select-search');
}

setInterval(() => {
  if (!IS_TOP_FRAME || !isTtmSite() || !FEATURE_FLAGS.addrAutoFill) return;
  if (!/createticket/i.test(location.hash || location.href)) return;
  if (ttmTicketFormBusy || ttmMacroIsDialogOpen()) return;
  const block = document.querySelector('[data-qa-id="speed-value-input"], [data-qa-id="ip-address-ce-input"]');
  if (!block) { ttmAddrAutoLast = ''; ttmAddrAutoCandidate = ''; return; }
  const addr = ttmAddressFormValue();
  if (!addr) { ttmAddrAutoLast = ''; ttmAddrAutoCandidate = ''; return; }
  const active = document.activeElement;
  if (active && active.getAttribute && active.getAttribute('data-qa-id') === 'order-address-input') return;
  if (addr !== ttmAddrAutoCandidate) { ttmAddrAutoCandidate = addr; ttmAddrAutoSince = Date.now(); return; }
  if (Date.now() - ttmAddrAutoSince < 1500) return;
  if (addr === ttmAddrAutoLast) return;
  if (ttmSelectOpenPanels().length) return; // человек сам выбирает в списке — не мешаем
  if (addr !== ttmAddrAutoLast) ttmAddrAutoTries = 0;
  ttmAddrAutoLast = addr;
  ttmAddrAutoTries++;
  console.log('[TTM Macro] 📍 Адрес появился — автозаполнение блока после адреса (Интернет)');
  ttmMacroFillTicketForm();
  // Если форма ещё не приняла значения (поля были заблокированы до подтверждения адреса) —
  // одна повторная попытка через 9 с, не больше
  setTimeout(() => {
    if (ttmAddrAutoTries >= 2) return;
    const ce = document.querySelector('[data-qa-id="ip-address-ce-input"]');
    if (ce && !ce.value.trim() && ttmAddressFormValue() === addr) ttmAddrAutoLast = '';
  }, 9000);
}, 1000);

// ============ Отложенное заполнение адреса из звонка («🔍 Услуга по адресу») ============
// Кнопка в панели/окне кладёт pendingAddressSearch и открывает создание ТТ. Дальше — как
// поиск по CMS: на шаге 1 «Поиск клиента/услуги/проекта» выбираем «Искать по: Адрес
// услуги/проекта», вписываем адрес «город улица дом» и жмём «Найти» — услугу выбирает оператор
let ttmPendingAddrBusy = false;
function checkPendingAddressSearch() {
  if (ttmPendingAddrBusy || !IS_TOP_FRAME || !isTtmSite()) return;
  if (!/#\/tickets\/createticket/.test(location.hash)) return;
  ttmPendingAddrBusy = true;
  chrome.storage.local.get({ pendingAddressSearch: null }, (d) => {
    const p = d.pendingAddressSearch;
    if (!p || !p.address || Date.now() - (p.at || 0) > 60000) { ttmPendingAddrBusy = false; return; }
    chrome.storage.local.remove('pendingAddressSearch');
    ttmFillAddressSearch(p.address).finally(() => { ttmPendingAddrBusy = false; });
  });
}

async function ttmFillAddressSearch(rawAddress) {
  // формат «город улица дом» гарантируем и здесь — даже если задание осталось от старой версии
  const address = callsNormalizeAddressForSearch(rawAddress) || String(rawAddress || '').trim();
  // страница «Создание ТТ» могла ещё грузиться — ждём поле поиска шага 1
  const input = await ttmMacroWaitFor(() => {
    const el = document.querySelector(TTM_SEL_CMS_INPUT);
    return el && el.offsetParent !== null ? el : null;
  }, 20000);
  if (!input) {
    ttmMacroToast(`⚠️ Не нашёл поле поиска на «Создании ТТ». Адрес ${address} — впиши вручную`, true, 10000);
    return;
  }
  await ttmWaitUiSettled(document.body, { quietMs: 400, timeout: 5000 });

  const attr = await ttmSelectMatOption(TTM_SEL_CMS_ATTR, { match: ['Адрес услуги/проекта', 'Адрес услуги', 'Адрес'], search: 'Адрес', label: '', timeout: 5000 });
  if (!attr.ok) {
    ttmMacroToast(`⚠️ Не смог выбрать «Адрес услуги/проекта» в «Искать по». Адрес ${address} — проверь вручную`, true, 10000);
    return;
  }

  const field = document.querySelector(TTM_SEL_CMS_INPUT) || input;
  field.focus();
  ttmMacroFillControl(field, address);
  field.dispatchEvent(new Event('blur', { bubbles: true }));

  const btn = await ttmMacroWaitFor(() => {
    const b = document.querySelector(TTM_SEL_CMS_BTN);
    return ttmBtnReady(b) ? b : null;
  }, 5000);
  if (!btn) {
    ttmMacroToast(`Адрес ${address} вписан, но кнопка «Найти» не активна — нажми вручную`, true, 9000);
    return;
  }
  await ttmMacroSleep(300);
  btn.click();
  ttmMacroToast(`🔎 Ищу услугу по адресу: ${address}…`, false, 4000);
}
window.addEventListener('hashchange', () => checkPendingAddressSearch());
setInterval(() => checkPendingAddressSearch(), 2000);
checkPendingAddressSearch();

// ============ Отложенный поиск по ИНН (клик колесом по ИНН-тегу в звонке) ============
// Как поиск по CMS/адресу: на создании ТТ выбираем «Искать по: ИНН» (заменяя текущий атрибут,
// например адрес), вписываем ИНН и жмём «Найти» — клиента выбирает оператор
let ttmPendingInnBusy = false;
function checkPendingInnSearch() {
  if (ttmPendingInnBusy || !IS_TOP_FRAME || !isTtmSite()) return;
  if (!/#\/tickets\/createticket/.test(location.hash)) return;
  ttmPendingInnBusy = true;
  chrome.storage.local.get({ pendingInnSearch: null }, (d) => {
    const p = d.pendingInnSearch;
    if (!p || !p.inn || Date.now() - (p.at || 0) > 60000) { ttmPendingInnBusy = false; return; }
    chrome.storage.local.remove('pendingInnSearch');
    ttmFillInnSearch(p.inn).finally(() => { ttmPendingInnBusy = false; });
  });
}

async function ttmFillInnSearch(inn) {
  const input = await ttmMacroWaitFor(() => {
    const el = document.querySelector(TTM_SEL_CMS_INPUT);
    return el && el.offsetParent !== null ? el : null;
  }, 20000);
  if (!input) {
    ttmMacroToast(`⚠️ Не нашёл поле поиска на «Создании ТТ». ИНН ${inn} — впиши вручную`, true, 10000);
    return;
  }
  await ttmWaitUiSettled(document.body, { quietMs: 400, timeout: 5000 });

  const attr = await ttmSelectMatOption(TTM_SEL_CMS_ATTR, { match: ['ИНН'], search: 'ИНН', label: '', timeout: 5000 });
  if (!attr.ok) {
    ttmMacroToast(`⚠️ Не смог выбрать «ИНН» в «Искать по». ИНН ${inn} — проверь вручную`, true, 10000);
    return;
  }

  const field = document.querySelector(TTM_SEL_CMS_INPUT) || input;
  field.focus();
  ttmMacroFillControl(field, inn);
  field.dispatchEvent(new Event('blur', { bubbles: true }));

  const btn = await ttmMacroWaitFor(() => {
    const b = document.querySelector(TTM_SEL_CMS_BTN);
    return ttmBtnReady(b) ? b : null;
  }, 5000);
  if (!btn) {
    ttmMacroToast(`ИНН ${inn} вписан, но кнопка «Найти» не активна — нажми вручную`, true, 9000);
    return;
  }
  await ttmMacroSleep(300);
  btn.click();
  ttmMacroToast(`🔎 Ищу клиента по ИНН: ${inn}…`, false, 4000);
}
window.addEventListener('hashchange', () => checkPendingInnSearch());
setInterval(() => checkPendingInnSearch(), 2000);
checkPendingInnSearch();

if (IS_TOP_FRAME && isTtmSite()) {
  document.addEventListener('keydown', (e) => {
    // Пока открыто окошко - остальные горячие клавиши макросов не работают
    if (ttmMacroIsDialogOpen()) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        const cancel = document.querySelector('#ttm-macro-backdrop .cancel');
        if (cancel) cancel.click();
      } else if (ttmHotkeyMatch(e, HOTKEYS.macroMenu)) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }

    // Сейчас в настройках записывают новое сочетание — ничего не запускаем
    if (window.__ttmHotkeyCapturing) return;

    // Сочетания берутся из настроек (e.code — физическая клавиша, раскладка не важна)
    const fire = (fn) => { e.preventDefault(); e.stopPropagation(); fn(); };
    if (ttmHotkeyMatch(e, HOTKEYS.macroMenu)) {
      if (!FEATURE_FLAGS.macroF2) return;
      return fire(() => { if (ttmMacroIsMenuOpen()) ttmMacroCloseMenu(); else ttmMacroOpenMenu(); });
    }
    if (ttmHotkeyMatch(e, HOTKEYS.callsPanel)) {
      if (!FEATURE_FLAGS.hotkeyCtrlQ) return;
      return fire(ttmMacroToggleCallsPanel);
    }
    if (ttmHotkeyMatch(e, HOTKEYS.notifPanel)) {
      return fire(() => {
        createPanel(); // не пересоздаёт, если уже есть на странице
        const panel = document.getElementById('ttm-float-panel');
        if (panel) panel.classList.toggle('active');
      });
    }
    if (ttmHotkeyMatch(e, HOTKEYS.markAllRead)) {
      return fire(markAllRead);
    }
    if (!ttmMacroIsMenuOpen()) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      // В подменю - Esc просто возврат на уровень выше. В режиме выбора контакта и на самом
      // верхнем уровне (возвращаться уже некуда) - закрывает меню целиком, как раньше
      if (!ttmMacroPickResolve && ttmMacroCurrentGroup !== null) ttmMacroMenuSelect('back');
      else ttmMacroCloseMenu();
    } else if (e.key === '0') {
      e.preventDefault();
      e.stopPropagation();
      // "0" теперь всегда полный выход из меню, независимо от уровня
      ttmMacroCloseMenu();
    } else if (/^[1-9]$/.test(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      if (ttmMacroPickResolve) ttmMacroPickResolve(Number(e.key) - 1);
      else ttmMacroMenuSelect(Number(e.key) - 1);
    }
  }, true);

  // Клик мимо меню закрывает его
  document.addEventListener('mousedown', (e) => {
    const menu = document.getElementById('ttm-macro-menu');
    if (menu && !menu.contains(e.target)) ttmMacroCloseMenu();
  }, true);
}

// ============ «Причина обращения» на регистрации ТТ — сама из панели «Звонки» ============
// Шаг 2 «Проверка данных»: Тип услуги → Вид услуги → Тип обращения. Заполняем ТОЛЬКО пустые поля
// и каждое — один раз на тикет: если человек сам очистил или поменял значение, не возвращаем его.
// Интернет — всегда «Выделенный доступ в интернет (корпоративные клиенты)»; IP VPN / L2 VPN — VPN.
// «Тип обращения» — из «Сути проблемы» (кнопки в панели названы так же, как в ТТМ; свободный текст
// разбираем по ключевым словам)

const TTM_SEL_ISSUE_TYPE = '[data-qa-id="ticket-issue-ticket-issue-type-select-search"]';
const TTM_SEL_ISSUE_SUBTYPE = '[data-qa-id="ticket-issue-ticket-issue-subtype-select-search"]';
const TTM_SEL_ISSUE_ISSUE = '[data-qa-id="ticket-issue-ticket-issue-issue-select-search"]';

function ttmRegServiceFor(cat) {
  switch (cat) {
    case 'Интернет': return { type: 'Интернет', subtype: 'Выделенный доступ в интернет (корпоративные клиенты)', group: 'internet' };
    case 'IP VPN': return { type: 'VPN', subtype: 'IP VPN', group: 'vpn' };
    case 'L2 VPN': return { type: 'VPN', subtype: 'L2 VPN', group: 'vpn' };
    case 'ВПН': return { type: 'VPN', subtype: '', group: 'vpn' }; // старые записи: вид VPN не известен
    // ОТТ-услуги: список «Тип обращения» на регистрации отличается от Интернета/VPN —
    // заполняем только тип и вид услуги, «Тип обращения» оператор выбирает сам
    case 'Wi-Fi': return { type: 'ОТТ', subtype: 'Wi-Fi Hotspot', group: 'internet', skipIssue: true };
    case 'ВАТС': return { type: 'ОТТ', subtype: 'Виртуальная АТС', subtypeAliases: ['ВАТС 2'], subtypeSearch: 'АТС', group: 'phone', skipIssue: true };
    default: return null;
  }
}

// Стандартные пункты «Тип обращения» ТТМ (vpn-список — надмножество интернетного).
// Используются и для угадывания по тексту, и как варианты привязки своих причин в редакторе
const TTM_REG_ISSUE_TYPES = {
  internet: ['Недоступность услуги (пост фактум)', 'Недоступность услуги', 'Уменьшение скорости', 'Ухудшение QoS',
    'Физическое повреждение линии', 'Физическая неисправность оборудования', 'Предиктив/деградация канала', 'КРП'],
  vpn: ['Недоступность услуги (пост фактум)', 'Недоступность услуги', 'Уменьшение скорости', 'Скорость не соответствует заявленной',
    'Периодические прерывания', 'Потеря пакетов', 'Ухудшение QoS', 'Накопление ошибок на порту',
    'Физическое повреждение линии', 'Физическая неисправность оборудования', 'Выяснение причин недоступности',
    'Запрос консультационного характера', 'Предиктив/деградация канала', 'КРП']
};

// Своя причина поломки с привязкой к типу ТТМ: текст начинается с её формулировки
// (длинные формулировки проверяются раньше коротких). Без привязки — пустая строка
function ttmCustomIssueFor(issueText, group, custom) {
  const t = ttmNorm(issueText);
  if (!t) return '';
  const own = (custom || [])
    .filter(c => c.group === group && c.ttmType && t.startsWith(ttmNorm(c.text)))
    .sort((a, b) => ttmNorm(b.text).length - ttmNorm(a.text).length)[0];
  return own ? own.ttmType : '';
}

// «Суть проблемы» → пункт «Тип обращения» ТТМ
function ttmRegIssueFor(issueText, group, custom) {
  const t = ttmNorm(issueText);
  if (!t) return '';
  const linked = ttmCustomIssueFor(issueText, group, custom);
  if (linked) return linked;
  const known = TTM_REG_ISSUE_TYPES[group] || TTM_REG_ISSUE_TYPES.internet;
  // текст начинается с названия пункта ТТМ — берём его (длинные названия проверяются раньше коротких)
  const direct = known.find(k => t.startsWith(ttmNorm(k)));
  if (direct) return direct;
  if (/кабел|оборван.*лини|поврежд|перебит|перерубил|порвал/.test(t)) return 'Физическое повреждение линии';
  if (/сгорел|не включа|неисправ.*(оборуд|роутер|маршрутизат|модем|коммутат)|(оборуд|роутер|маршрутизат|модем|коммутат).*неисправ/.test(t)) return 'Физическая неисправность оборудования';
  if (/скорост/.test(t)) return 'Уменьшение скорости';
  if (/потер.*пакет|потери/.test(t)) return group === 'vpn' ? 'Потеря пакетов' : 'Ухудшение QoS';
  if (/обрыв|прерыв|пропада|отвалива|моргает|нестабил|периодическ/.test(t)) return group === 'vpn' ? 'Периодические прерывания' : 'Ухудшение QoS';
  if (/качеств|пинг|задерж|лаг|qos|ошибк/.test(t)) return 'Ухудшение QoS';
  if (/нет линка|линка нет|не работает|недоступ|нет интернет|нет связи|нет ip|не открыва|лежит|нет доступ|не пингу|не поднима|упал|отсутств/.test(t)) return 'Недоступность услуги';
  return '';
}

function ttmMatSelectIsEmpty(selector) {
  const t = ttmSelectTrigger(selector);
  if (!t) return false;
  if (t.classList.contains('mat-select-empty') || t.querySelector('.mat-select-placeholder')) return true;
  const v = t.querySelector('.mat-select-value-text, .mat-mdc-select-value-text') || t.querySelector('.mat-select-value, .mat-mdc-select-value');
  return !ttmNorm(ttmTextNoIcons(v));
}
function ttmMatSelectValue(selector) {
  const t = ttmSelectTrigger(selector);
  if (!t || ttmMatSelectIsEmpty(selector)) return '';
  return ttmNorm(ttmTextNoIcons(t.querySelector('.mat-select-value-text, .mat-mdc-select-value-text, .mat-select-value, .mat-mdc-select-value') || t));
}

let ttmRegIssueBusy = false;
let ttmRegIssueDone = { ticket: '', type: false, subtype: false, issue: '' };

async function ttmRegIssueValues() {
  if (document.getElementById('ttm-calls-panel') && typeof callsGetValues === 'function') return callsGetValues();
  const d = await chrome.storage.local.get({ callDraft: null });
  return d.callDraft || {};
}

async function ttmRegIssueAutofill() {
  if (ttmRegIssueBusy || FEATURE_FLAGS.regIssueAuto === false) return;
  const step = document.querySelector('[data-qa-id="client-registration-step-2"]');
  if (!step || step.offsetParent === null || !document.querySelector(TTM_SEL_ISSUE_TYPE)) return;
  if (ttmSelectOpenPanels().length) return; // человек сам что-то выбирает — не мешаем

  const ticket = getTicketNumberFromUrl() || '';
  if (ttmRegIssueDone.ticket !== ticket) ttmRegIssueDone = { ticket, type: false, subtype: false, issue: '' };
  const v = await ttmRegIssueValues();
  // в панели открыт звонок по другому тикету — это не наш звонок
  if (v.ticket && ticket && v.ticket !== ticket) return;
  const svc = ttmRegServiceFor(v.info);
  if (!svc) return;
  const issueName = svc.skipIssue ? '' : ttmRegIssueFor(v.issue, svc.group, CALLS_ISSUE_CUSTOM);

  const needType = !ttmRegIssueDone.type && ttmMatSelectIsEmpty(TTM_SEL_ISSUE_TYPE);
  const typeNow = () => ttmMatSelectValue(TTM_SEL_ISSUE_TYPE);
  const typeOk = () => typeNow() === ttmNorm(svc.type);
  const needSubtype = svc.subtype && !ttmRegIssueDone.subtype && (needType || typeOk()) && ttmMatSelectIsEmpty(TTM_SEL_ISSUE_SUBTYPE);
  const needIssue = issueName && ttmRegIssueDone.issue !== issueName && document.querySelector(TTM_SEL_ISSUE_ISSUE) && ttmMatSelectIsEmpty(TTM_SEL_ISSUE_ISSUE);
  if (!needType && !needSubtype && !needIssue) return;

  if (needType) ttmRegIssueDone.type = true;
  if (needSubtype) ttmRegIssueDone.subtype = true;
  if (needIssue) ttmRegIssueDone.issue = issueName;
  const { done, problems } = await ttmRegFillServiceIssue(step, svc, issueName);
  if (problems.length) ttmMacroToast('⚠️ Причина обращения: ' + problems.join(' · '), true, 8000);
  else if (done.length) ttmMacroToast('✅ Причина обращения из звонка: ' + done.join(', ') + '. Проверь и жми «Сохранить и продолжить»', false, 6000);
}

// Общая заполнялка шага 2 (звонок и письмо): Тип услуги → Вид услуги → Тип обращения,
// только пустые поля; «Вид услуги» становится доступным и наполняется после выбора типа
async function ttmRegFillServiceIssue(step, svc, issueName) {
  const done = [];
  const problems = [];
  ttmRegIssueBusy = true;
  try {
    if (ttmMatSelectIsEmpty(TTM_SEL_ISSUE_TYPE)) {
      const r = await ttmSelectMatOption(TTM_SEL_ISSUE_TYPE, { match: [svc.type], search: svc.type, label: '', timeout: 6000 });
      if (r.ok) done.push(`тип услуги «${svc.type}»`); else { problems.push(ttmSelectProblemText(r, 'Тип услуги', svc.type)); return { done, problems }; }
      await ttmWaitUiSettled(step, { quietMs: 150, timeout: 4000 });
    }
    const typeOk = () => ttmMatSelectValue(TTM_SEL_ISSUE_TYPE) === ttmNorm(svc.type);
    if (svc.subtype && typeOk()) {
      await ttmMacroWaitFor(() => document.querySelector(TTM_SEL_ISSUE_SUBTYPE) ? true : null, 3000);
      if (ttmMatSelectIsEmpty(TTM_SEL_ISSUE_SUBTYPE)) {
        const r = await ttmSelectMatOption(TTM_SEL_ISSUE_SUBTYPE, { match: [svc.subtype, ...(svc.subtypeAliases || [])], search: svc.subtypeSearch || svc.subtype, label: '', timeout: 6000 });
        if (r.ok) done.push(`вид «${svc.subtype}»`); else { problems.push(ttmSelectProblemText(r, 'Вид услуги', svc.subtype)); return { done, problems }; }
        await ttmWaitUiSettled(step, { quietMs: 150, timeout: 4000 });
      }
    }
    if (issueName && (!svc.subtype || !ttmMatSelectIsEmpty(TTM_SEL_ISSUE_SUBTYPE))) {
      await ttmMacroWaitFor(() => document.querySelector(TTM_SEL_ISSUE_ISSUE) ? true : null, 3000);
      if (ttmMatSelectIsEmpty(TTM_SEL_ISSUE_ISSUE)) {
        const r = await ttmSelectMatOption(TTM_SEL_ISSUE_ISSUE, { match: [issueName], search: issueName, label: '', timeout: 6000 });
        if (r.ok) done.push(`тип обращения «${r.value || issueName}»`); else problems.push(ttmSelectProblemText(r, 'Тип обращения', issueName));
      }
    }
  } finally {
    ttmRegIssueBusy = false;
  }
  return { done, problems };
}

// Письмо на регистрации → шаг 2 (Интернет/VPN, тип обращения). Время прихода письма:
// старше 40 минут — тост «письмо просрочено» (ТОЛЬКО в ТТМ, в комментарий не пишем) и
// пост фактум первым в вопросе. Услуга — из звонка, иначе спросить; тип обращения —
// спросить; заполняем шаг 2, когда он появится (только пустые поля)
const TTM_LETTER_STALE_MS = 40 * 60 * 1000;
let ttmRegLetterPending = null;

async function ttmRegLetterStep2(parsed) {
  try {
    const age = parsed.date ? Date.now() - parsed.date : null;
    const stale = age !== null && age > TTM_LETTER_STALE_MS;
    const hhmm = parsed.date ? new Date(parsed.date).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '';
    if (stale) ttmMacroToast(`⚠️ Письмо просрочено: пришло в ${hhmm} (${Math.round(age / 60000)} мин назад — больше 40). Регистрируй как пост фактум`, true, 12000);
    const v = await ttmRegIssueValues();
    let svc = ttmRegServiceFor(v.info);
    if (!svc) {
      const si = await ttmMacroPickOption('📧 Письмо на регистрации — услуга', ['Интернет', 'IP VPN', 'L2 VPN']);
      if (si === null) return; // отмена — страницу не трогаем
      svc = ttmRegServiceFor(['Интернет', 'IP VPN', 'L2 VPN'][si]);
    }
    if (!svc) return;
    let issueName = '';
    if (!svc.skipIssue) {
      const known = TTM_REG_ISSUE_TYPES[svc.group] || TTM_REG_ISSUE_TYPES.internet;
      const ii = await ttmMacroPickOption(`📧 Тип обращения${hhmm ? ` (письмо пришло в ${hhmm})` : ''}${stale ? ' — просрочено, пост фактум?' : ''}`, known);
      if (ii === null) return;
      issueName = known[ii];
    }
    ttmRegLetterPending = { svc, issueName, ticket: getTicketNumberFromUrl() || '' };
    await ttmRegLetterApplyPending();
  } catch (e) {
    console.warn('[TTM Content] 📧 шаг 2 из письма:', e);
  }
}

// Шаг 2 появляется без перезагрузки — применяем отложенный выбор письма, когда он виден
async function ttmRegLetterApplyPending() {
  const p = ttmRegLetterPending;
  if (!p || ttmRegIssueBusy) return;
  const step = document.querySelector('[data-qa-id="client-registration-step-2"]');
  if (!step || step.offsetParent === null || !document.querySelector(TTM_SEL_ISSUE_TYPE)) return;
  if (ttmSelectOpenPanels().length) return; // человек сам что-то выбирает — не мешаем
  const ticket = getTicketNumberFromUrl() || '';
  if (p.ticket && ticket && p.ticket !== ticket) { ttmRegLetterPending = null; return; }
  ttmRegLetterPending = null;
  const { done, problems } = await ttmRegFillServiceIssue(step, p.svc, p.issueName);
  if (problems.length) ttmMacroToast('⚠️ Письмо, шаг 2: ' + problems.join(' · '), true, 9000);
  else if (done.length) ttmMacroToast('✅ Шаг 2 из письма: ' + done.join(', ') + '. Проверь и жми «Сохранить и продолжить»', false, 7000);
}

// Шаг регистрации появляется без перезагрузки страницы — проверяем раз в секунду, только на «Создании ТТ»
setInterval(() => {
  if (!/createticket/i.test(location.hash || location.href)) return;
  ttmRegIssueAutofill().catch(e => console.warn('[TTM] причина обращения:', e));
  ttmRegLetterApplyPending().catch(e => console.warn('[TTM] шаг 2 из письма:', e));
}, 1000);
