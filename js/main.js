// 啟動
(() => {
  const U = SL.util;
  if (U.store.get('stocklife.color') === 'us') document.body.classList.add('us-color');
  SL.setFontScale(U.store.get('stocklife.fs') || 1, false);

  SL.Chart.init(U.$('#chart'), U.$('#chart-tip'));
  SL.HUD.bind();

  // 對話框的「繼續」可以按 Enter / 空白
  document.addEventListener('keydown', (e) => {
    if (U.$('#dialog').classList.contains('hidden')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      const b = U.$('#dlg-choices button.primary');
      if (b) { e.preventDefault(); b.click(); }
    }
  });

  SL.Screens.title();

  // PWA：用 http(s) 開（例如「開始遊戲.cmd」）時註冊離線快取，瀏覽器網址列會出現「安裝」
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* 不能安裝也照樣能玩 */ });
  }
})();
