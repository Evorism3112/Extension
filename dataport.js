// dataport.js — работает только на dataport.rt.ru. Забирает токен входа Dataport
// (приложение хранит его в localStorage["auth"].accessToken) и отдаёт фоновому скрипту,
// чтобы расширение могло находить название организации по ИНН или ЛС прямо из формы звонка.
// Ничего на странице Dataport не меняет.

(function () {
  let lastSent = null;

  function readToken() {
    try {
      const raw = window.localStorage.getItem('auth');
      if (!raw) return null;
      const auth = JSON.parse(raw);
      return auth && typeof auth.accessToken === 'string' && auth.accessToken ? auth.accessToken : null;
    } catch (e) {
      return null;
    }
  }

  function sync() {
    const token = readToken();
    if (token === lastSent) return;
    lastSent = token;
    try {
      chrome.runtime.sendMessage({ action: 'dataportToken', token }).catch(() => {});
    } catch (e) { /* расширение перезагружали — страница обновится сама */ }
  }

  sync();
  // вход/выход в другой вкладке Dataport
  window.addEventListener('storage', (e) => { if (e.key === 'auth') sync(); });
  // токен обновляется самим приложением без перезагрузки страницы
  setInterval(sync, 60 * 1000);
})();
