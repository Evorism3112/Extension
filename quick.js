// quick.js — запасное отдельное окно быстрого поиска. Обычно поиск открывается встроенной
// панелью прямо на странице ТТМ; это окно — только когда открытой вкладки ТТМ с расширением нет.
const qs = ttmMountQuickSearch(document.getElementById('qs-root'), {
  onChoose(e, opts) {
    const msg = opts.openCall
      ? { action: 'openQuickCall', ticket: e.ticket, record: e.record || null }
      : { action: 'openTicketTab', url: `https://www.ttm.rt.ru/#/tickets/editticket;id=${e.ticket};type=1` };
    chrome.runtime.sendMessage(msg).finally(() => window.close());
  },
  onNewCall() {
    chrome.runtime.sendMessage({ action: 'openQuickCall', ticket: '' }).finally(() => window.close());
  },
  onClose() { window.close(); }
});
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') window.close(); });
qs.focus();
