// Страница «Что нового»: свежие изменения после последнего обновления — отдельным блоком,
// ниже — вся история версий
const current = chrome.runtime.getManifest().version;
document.getElementById('ver').textContent = `Мониторинг ТТМ, установлена версия v${current}`;
chrome.storage.local.get({ whatsNew: null }, (d) => {
  const wn = d.whatsNew;
  const fresh = wn && wn.from ? ttmChangesSince(wn.from, current) : [];
  if (fresh.length) {
    document.getElementById('new').style.display = '';
    document.getElementById('new-list').innerHTML = ttmChangelogHtml(fresh);
  }
  const rest = fresh.length ? TTM_CHANGELOG.filter(e => !fresh.includes(e)) : TTM_CHANGELOG;
  document.getElementById('all').innerHTML = ttmChangelogHtml(rest);
  // открыли список — окно на ТТМ больше не нужно
  if (wn && !wn.seen) chrome.storage.local.set({ whatsNew: { ...wn, seen: true } });
});
