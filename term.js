// term.js — работает на самих страницах MRTG и Grafana (в сессии пользователя).
// Разбирает строки выдачи (роутеры + порты) из уже отрисованной страницы и кладёт в chrome.storage:
// блоки MRTG-хелпера на ТТМ подхватывают их без фоновых запросов — обходя CORS и авторизацию,
// которые мешают фону сходить в MRTG/Grafana напрямую.
(function () {
  const url = new URL(location.href);

  const done = () => {
    // Фоновую вкладку (метка ttmterm) закрывает фон по этому сообщению
    if (url.searchParams.has('ttmterm')) chrome.runtime.sendMessage({ action: 'termDone' }).catch(() => {});
  };

  const save = (q, terms, source) => {
    if (!q || !terms.length) { done(); return; }
    chrome.storage.local.get({ termByQuery: {} }, (d) => {
      const prev = (d.termByQuery || {})[q];
      // MRTG точнее (есть RD): Grafana не перетирает уже разобранный MRTG
      if (prev && prev.terms && prev.terms.length && prev.source === 'mrtg' && source === 'grafana') { done(); return; }
      const map = { ...(d.termByQuery || {}), [q]: { terms, at: Date.now(), source } };
      const entries = Object.entries(map).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 200);
      chrome.storage.local.set({ termByQuery: Object.fromEntries(entries) });
      console.log('[TTM Term] 📎 терминация разобрана на странице', source, q, terms);
      done();
    });
  };

  // MRTG: таблица интерфейсов уже в DOM (и на боевом, и на моке стенда) — берём все строки
  if (/mrtg\./.test(url.hostname) || /mrtg-test\.html/.test(url.pathname)) {
    const q = url.searchParams.get('q') || '';
    save(q, ttmParseMrtgRows(document.documentElement.outerHTML), 'mrtg');
    return;
  }

  // Grafana: дашборд — JS-приложение, текст-панель с BPE/портом рисуется не сразу — ждём её
  if (/grafana\./.test(url.hostname) || /grafana-test\.html/.test(url.pathname)) {
    const q = url.searchParams.get('var-cms_order') || url.searchParams.get('var-cmsorder') || '';
    let tries = 0;
    const tick = () => {
      const terms = ttmParseGrafanaTermination(document.body ? document.body.innerText : '');
      if (terms.length) { save(q, terms, 'grafana'); return; }
      if (++tries < 60) setTimeout(tick, 500); // до 30 с на отрисовку дашборда
      else done();
    };
    tick();
  }
})();
