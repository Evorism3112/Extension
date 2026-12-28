// Каталог экранов тестового стенда: сохранённые снимки рабочих систем.
// Используется reference-nav.js (плавающая панель навигации) и screens.html (хаб).
// Пути относительны корня test/ и сервятся сервером на :8765.
window.REFNAV = {
  groups: [
    { id: 'ttm',   title: 'ТТМ — реестры и карточки' },
    { id: 'reg',   title: 'ТТМ — регистрация' },
    { id: 'diag',  title: 'ТТМ — диагностика РВБ' },
    { id: 'group', title: 'ТТМ — групповые / письма / СИ' },
    { id: 'ser',   title: 'СЕР' },
    { id: 'dp',    title: 'Dataport' },
    { id: 'stand', title: 'Интерактивные стенды' }
  ],
  screens: [
    // ТТМ — реестры и карточки
    { f: 'reference/ХЗ/Задания.html',                  t: 'Реестр «Задания»',            g: 'ttm' },
    { f: 'reference/ХЗ/Закрытие.html',                 t: 'Закрытие ТТ',                 g: 'ttm' },
    { f: 'reference/ХЗ/Создание ТТ.html',              t: 'Создание ТТ',                 g: 'ttm' },
    { f: 'reference/ХЗ/Обращение от клиента.html',     t: 'Обращение от клиента',        g: 'ttm' },
    { f: 'reference/ХЗ/Типы услуг.html',               t: 'Типы услуг',                  g: 'ttm' },
    { f: 'reference/ХЗ/Ватс.html',                     t: 'ВАТС',                        g: 'ttm' },
    { f: 'reference/ХЗ/Hotspot.html',                  t: 'Wi-Fi Hotspot',               g: 'ttm' },
    { f: 'reference/Ватс.html',                        t: 'ВАТС (эталон)',               g: 'ttm' },
    { f: 'reference/Hotspot.html',                     t: 'Hotspot (эталон)',            g: 'ttm' },

    // ТТМ — регистрация
    { f: 'reference/ХЗ/Регистрация РВБ 1.html',                 t: 'РВБ · шаг 1',                 g: 'reg', flow: 'rvb' },
    { f: 'reference/ХЗ/Регистрация РВБ 2 Услуга.html',          t: 'РВБ · шаг 2 · Услуга',        g: 'reg', flow: 'rvb' },
    { f: 'reference/ХЗ/Регистрация РВБ 2 Вид Услуги.html',      t: 'РВБ · шаг 2 · Вид услуги',    g: 'reg', flow: 'rvb' },
    { f: 'reference/ХЗ/Регистрация РВБ 2 Тип обращения.html',   t: 'РВБ · шаг 2 · Тип обращения', g: 'reg', flow: 'rvb' },
    { f: 'reference/ХЗ/Регистрация РВБ 3 .html',                t: 'РВБ · шаг 3',                 g: 'reg', flow: 'rvb' },
    { f: 'reference/ХЗ/Регистрация РВБ 3 добавить контакт.html',t: 'РВБ · шаг 3 · контакт',       g: 'reg', flow: 'rvb' },
    { f: 'reference/ХЗ/Регистрация РВБ 3 из письма.html',       t: 'РВБ · шаг 3 · из письма',     g: 'reg', flow: 'rvb' },
    { f: 'reference/ХЗ/Регистрация РВБ 4 финал сохранить.html', t: 'РВБ · шаг 4 · сохранить',     g: 'reg', flow: 'rvb' },
    { f: 'reference/ХЗ/VPN дальше.html',               t: 'VPN · дальше',                g: 'reg', flow: 'vpn' },
    { f: 'reference/ХЗ/VPN дальше 2.html',             t: 'VPN · дальше 2',              g: 'reg', flow: 'vpn' },
    { f: 'reference/ХЗ/Интернет дальше.html',          t: 'Интернет · дальше',           g: 'reg', flow: 'inet' },
    { f: 'reference/ХЗ/Интернет дальше 2.html',        t: 'Интернет · дальше 2',         g: 'reg', flow: 'inet' },

    // ТТМ — диагностика РВБ
    { f: 'reference/ХЗ/Диагностика РВБ.html',                    t: 'Диагностика РВБ',            g: 'diag', flow: 'diag' },
    { f: 'reference/ХЗ/Диагностика РВБ Меню.html',               t: 'Диагностика · меню',         g: 'diag', flow: 'diag' },
    { f: 'reference/ХЗ/Диагностика РВБ Меню Тикета.html',        t: 'Диагностика · меню тикета',  g: 'diag', flow: 'diag' },
    { f: 'reference/ХЗ/Диагностика РВБ все открыто.html',        t: 'Диагностика · всё открыто',  g: 'diag', flow: 'diag' },
    { f: 'reference/ХЗ/Диагностика РВБ проставка ОП.html',       t: 'Диагностика · проставка ОП', g: 'diag', flow: 'diag' },
    { f: 'reference/ХЗ/Диагностика РВБ проставка ДЭФИР.html',    t: 'Диагностика · проставка ДЭФИР', g: 'diag', flow: 'diag' },
    { f: 'reference/ХЗ/Диагностика РВБ проставка результата.html',t: 'Диагностика · проставка результата', g: 'diag', flow: 'diag' },

    // ТТМ — групповые / письма / СИ
    { f: 'reference/Груповые/Групповые.html',                     t: 'Групповые события (ГП/ПР)', g: 'group' },
    { f: 'reference/Груповые/Колокольчики.html',                  t: 'Колокольчики (уведомления)',g: 'group' },
    { f: 'reference/Груповые/Планеткаhtml.html',                  t: 'Планетка',                  g: 'group' },
    { f: 'reference/Груповые/Письмо.html',                        t: 'Письмо в задаче',           g: 'group' },
    { f: 'reference/Груповые/Письмо в не активной задаче.html',   t: 'Письмо в неактивной задаче',g: 'group' },
    { f: 'reference/Груповые/СИ РСПД Открытая.html',              t: 'СИ РСПД · открытая',        g: 'group' },
    { f: 'reference/Груповые/СИ РСПД ТТ.html',                    t: 'СИ РСПД · ТТ',              g: 'group' },

    // СЕР
    { f: 'reference/Груповые/Изначальная страница СЕР.html',      t: 'СЕР · исходная',            g: 'ser' },
    { f: 'reference/Груповые/СЕР список.html',                    t: 'СЕР · список',              g: 'ser' },
    { f: 'reference/Груповые/СЕР в заявке.html',                  t: 'СЕР · в заявке',            g: 'ser' },

    // Dataport
    { f: 'reference/ХЗ/Dataport.html',                 t: 'Dataport',                    g: 'dp' },
    { f: 'reference/ХЗ/Dataport Клиент.html',          t: 'Dataport · клиент',           g: 'dp' },

    // Интерактивные стенды
    { f: 'nttm-test.html',        t: 'НТТМ — интерактивный стенд', g: 'stand' },
    { f: 'ser-test.html',         t: 'СЕР (NOC) — интерактивный',  g: 'stand' },
    { f: 'closure-test.html',     t: 'Закрытие / письмо — стенд',  g: 'stand' },
    { f: 'linksi-test.html',      t: 'Связать СИ → СЕР + CEP — стенд', g: 'stand' },
    { f: 'cloudpbx-test.html',    t: 'CloudPBX — ВАТС? — стенд',   g: 'stand' },
    { f: 'mrtg-test.html',        t: 'MRTG — мок',                 g: 'stand' },
    { f: 'grafana-test.html',     t: 'Grafana — мок',              g: 'stand' },
    { f: 'calls-ui-variants.html',t: 'Звонки — варианты UI',       g: 'stand' }
  ],

  // Маршруты главного меню ТТМ -> представительный снимок.
  routes: {
    '#/tasks':           'reference/ХЗ/Задания.html',
    '#/tickets':         'reference/ХЗ/Закрытие.html',
    '#/global-problems': 'reference/Груповые/Групповые.html',
    '#/ref-info':        'reference/ХЗ/Типы услуг.html'
  },

  // Прогрессия форм: текст кнопки -> снимок следующего шага (по страницам).
  advance: {
    'reference/ХЗ/Регистрация РВБ 1.html': { 'СОЗДАТЬ ИНЦИДЕНТ': 'reference/ХЗ/Регистрация РВБ 2 Услуга.html' },
    'reference/ХЗ/Регистрация РВБ 2 Услуга.html': { 'СОХРАНИТЬ И ПРОДОЛЖИТЬ': 'reference/ХЗ/Регистрация РВБ 3 .html' },
    'reference/ХЗ/Регистрация РВБ 2 Вид Услуги.html': { 'СОХРАНИТЬ И ПРОДОЛЖИТЬ': 'reference/ХЗ/Регистрация РВБ 3 .html' },
    'reference/ХЗ/Регистрация РВБ 2 Тип обращения.html': { 'СОХРАНИТЬ И ПРОДОЛЖИТЬ': 'reference/ХЗ/Регистрация РВБ 3 .html' },
    'reference/ХЗ/Регистрация РВБ 3 .html': { 'СОХРАНИТЬ И ПРОДОЛЖИТЬ': 'reference/ХЗ/Регистрация РВБ 4 финал сохранить.html' },
    'reference/ХЗ/Регистрация РВБ 3 добавить контакт.html': { 'СОХРАНИТЬ И ПРОДОЛЖИТЬ': 'reference/ХЗ/Регистрация РВБ 4 финал сохранить.html' },
    'reference/ХЗ/Регистрация РВБ 3 из письма.html': { 'СОХРАНИТЬ И ПРОДОЛЖИТЬ': 'reference/ХЗ/Регистрация РВБ 4 финал сохранить.html' },
    'reference/ХЗ/VPN дальше.html': { 'СОХРАНИТЬ И ПРОДОЛЖИТЬ': 'reference/ХЗ/VPN дальше 2.html' },
    'reference/ХЗ/Интернет дальше.html': { 'СОХРАНИТЬ И ПРОДОЛЖИТЬ': 'reference/ХЗ/Интернет дальше 2.html' }
  }
};