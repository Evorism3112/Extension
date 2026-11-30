// qs_inject.js — вставляется по Alt+Q в текущую вкладку, если это НЕ ТТМ (через activeTab:
// доступ к странице Chrome даёт только в момент нажатия сочетания и только к этой вкладке).
// Показывает ту же панель поиска ТТ; выбранный тикет открывается во вкладке ТТМ.
// Обёрнуто в функцию: при повторном Alt+Q файл выполняется ещё раз — это просто закроет панель.
(() => {
  if (typeof ttmToggleQuickSearchOverlay !== 'function') return;
  ttmToggleQuickSearchOverlay({
    noHere: true,
    onChoose(entry, opts) {
      const msg = opts.openCall
        ? { action: 'openQuickCall', ticket: entry.ticket, record: entry.record || null }
        : { action: 'openTicketTab', url: `https://www.ttm.rt.ru/#/tickets/editticket;id=${entry.ticket};type=1` };
      chrome.runtime.sendMessage(msg).catch(() => {});
    },
    onNewCall() {
      chrome.runtime.sendMessage({ action: 'openQuickCall', ticket: '' }).catch(() => {});
    }
  });
})();
