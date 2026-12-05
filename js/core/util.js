// 共用工具：命名空間、格式化、亂數、DOM
window.SL = window.SL || {};

SL.util = (() => {
  const nf0 = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 0 });
  const nf2 = new Intl.NumberFormat('zh-TW', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // 價格：大於 1000 不顯示小數
  function price(x) {
    if (x == null || isNaN(x)) return '—';
    return x >= 1000 ? nf0.format(x) : nf2.format(x);
  }
  function int(x) { return x == null || isNaN(x) ? '—' : nf0.format(Math.round(x)); }

  // 金額：萬 / 億
  function money(x, digits = 1) {
    if (x == null || isNaN(x)) return '—';
    const s = x < 0 ? '-' : '';
    const a = Math.abs(x);
    if (a >= 1e8) return s + (a / 1e8).toFixed(2) + ' 億';
    if (a >= 1e4) return s + (a / 1e4).toFixed(a >= 1e7 ? 0 : digits) + ' 萬';
    return s + nf0.format(a);
  }

  function pct(x, digits = 2, sign = true) {
    if (x == null || isNaN(x)) return '—';
    const v = (x * 100).toFixed(digits);
    return (sign && x > 0 ? '+' : '') + v + '%';
  }

  // 上漲/下跌 class
  function dir(x) { return x > 1e-9 ? 'up' : x < -1e-9 ? 'down' : 'flat'; }

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // 可重現亂數
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  function toast(msg, kind = '') {
    const box = $('#toast');
    const d = document.createElement('div');
    d.className = 'toast ' + kind;
    d.textContent = msg;
    box.appendChild(d);
    setTimeout(() => d.classList.add('out'), 2600);
    setTimeout(() => d.remove(), 3100);
  }

  // localStorage 包一層，失敗就當作沒有
  const store = {
    get(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch { /* 無妨 */ } },
  };

  return { price, int, money, pct, dir, clamp, rng, esc, $, $$, toast, store };
})();

// 字體大小：CSS 的字級都乘上 --fs，圖表裡的字用 SL.fontScale
SL.FONT_SIZES = [{ v: 0.87, name: '小' }, { v: 1, name: '中' }, { v: 1.15, name: '大' }, { v: 1.3, name: '特大' }];
SL.fontScale = 1;
SL.setFontScale = (v, save = true) => {
  v = SL.FONT_SIZES.some((f) => f.v === v) ? v : 1;
  SL.fontScale = v;
  document.documentElement.style.setProperty('--fs', String(v));
  if (save) SL.util.store.set('stocklife.fs', v);
};
