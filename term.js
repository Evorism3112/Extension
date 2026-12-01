// term.js — работает на самих страницах MRTG и Grafana (в сессии пользователя).
// Разбирает терминацию (BPE + порт) из уже отрисованной страницы и кладёт в chrome.storage:
// чип терминации на ТТМ подхватывает её без фоновых запросов — обходя CORS и авторизацию,
// которые мешают фону сходить в MRTG/Grafana напрямую.
(function () {
  const url = new URL(location.href);

  const save = (q, terms, source) => {
    if (!q || !terms.length) return;
    chrome.storage.local.get({ termByQuery: {} }, (d) => {
      const map = { ...(d.termByQuery || {}), [q]: { terms, at: Date.now(), source } };
      const entries = Object.entries(map).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 200);
      chrome.storage.local.set({ termByQuery: Object.fromEntries(entries) });
      console.log('[TTM Term] 📎 терминация разобрана на странице', source, q, terms);
    });
  };

  // MRTG: таблица интерфейсов уже в DOM (и на боевом, и на моке стенда)
  if (/mrtg\./.test(url.hostname) || /mrtg-test\.html/.test(url.pathname)) {
    const q = url.searchParams.get('q') || '';
    save(q, ttmParseMrtgTermination(document.documentElement.outerHTML), 'mrtg');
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
    };
    tick();
  }
})();
