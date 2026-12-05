// K 線圖（canvas）
// 日 / 週 / 月 K、均線、布林通道、比較線、副圖（量 / KD / MACD / RSI）、買賣點、成本與停損停利線、十字游標
SL.Chart = (() => {
  const U = SL.util;
  let cv, ctx, tip, W = 0, H = 0, dpr = 1;
  let span = 100;        // 顯示幾根
  let hoverX = null;
  const cfg = Object.assign({ period: 'T', lower: 'vol', boll: false, cmp: '' }, U.store.get('stocklife.chart') || {});
  const saveCfg = () => U.store.set('stocklife.chart', cfg);
  const css = (name) => getComputedStyle(document.body).getPropertyValue(name).trim();
  const MA_COL = { 5: '#ff9f1a', 10: '#3aa0ff', 20: '#c060ff', 60: '#2ecc71' };
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  }
  // 量的單位：台股個股換成張；大數字用萬、億
  const volUnit = (key) => (key.startsWith('TW:') && !SL.STOCKS[key]?.index ? 1000 : 1);
  const volFmt = (v) => (v >= 1e8 ? `${(v / 1e8).toFixed(2)}億` : v >= 1e4 ? `${(v / 1e4).toFixed(1)}萬` : U.int(v));

  function init(canvas, tipEl) {
    cv = canvas; tip = tipEl; ctx = cv.getContext('2d');
    new ResizeObserver(resize).observe(cv.parentElement);
    cv.addEventListener('mousemove', (e) => { hoverX = e.offsetX; draw(); });
    cv.addEventListener('mouseleave', () => { hoverX = null; tip.style.display = 'none'; draw(); });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      span = U.clamp(Math.round(span * (e.deltaY > 0 ? 1.15 : 0.87)), 30, 400);
      draw();
    }, { passive: false });
    // 手機：手指按住圖表左右滑，顯示十字游標；放開 2 秒後收起
    let hideT = null;
    const touch = (e) => {
      const t = e.touches[0];
      if (!t) return;
      e.preventDefault();
      clearTimeout(hideT);
      hoverX = t.clientX - cv.getBoundingClientRect().left;
      draw();
    };
    cv.addEventListener('touchstart', touch, { passive: false });
    cv.addEventListener('touchmove', touch, { passive: false });
    cv.addEventListener('touchend', () => { hideT = setTimeout(() => { hoverX = null; tip.style.display = 'none'; draw(); }, 2000); });
    resize();
  }

  function resize() {
    const r = cv.parentElement.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    W = Math.max(200, r.width); H = Math.max(160, r.height);
    cv.width = W * dpr; cv.height = H * dpr;
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    draw();
  }

  // ───────── 週 / 月分組鍵（快取在資料上） ─────────
  function groupKeys(period) {
    const D = SL.game.data;
    const prop = period === 'W' ? '_wk' : '_mk';
    if (!D[prop]) {
      D[prop] = D.dates.map((d) => {
        if (period === 'M') return d.slice(0, 7);
        const t = new Date(d + 'T00:00:00Z');
        t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); // 該週的星期一
        return t.toISOString().slice(0, 10);
      });
    }
    return D[prop];
  }

  // 第 i 天的 K 棒（換算到 end 的基準）；今天用盤中到目前為止的 K 棒，還沒開盤就沒有
  function barAt(key, i, end) {
    const G = SL.game;
    if (i === G.S.day) return G.liveBar(key);
    return G.M.bar(key, i, end);
  }

  // 取得最近 count 根（日 / 週 / 月）K 棒，價格換算到 end 那天的基準
  function bars(key, end, period, count) {
    const M = SL.game.M, out = [];
    if (period === 'D') {
      for (let i = end; i >= 0 && out.length < count; i--) {
        if (!M.has(key, i)) continue;
        const b = barAt(key, i, end);
        if (!b) continue;
        out.unshift({ ...b, k: SL.game.data.dates[i], i0: i, i1: i });
      }
      return out;
    }
    const keys = groupKeys(period);
    let cur = null;
    for (let i = end; i >= 0; i--) {
      if (!M.has(key, i)) continue;
      const b = barAt(key, i, end), k = keys[i];
      if (!b) continue;
      if (!cur || cur.k !== k) {
        if (cur) { out.unshift(cur); if (out.length >= count) return out; }
        cur = { k, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, i0: i, i1: i };
      } else { cur.o = b.o; cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.v += b.v; cur.i0 = i; }
    }
    if (cur) out.unshift(cur);
    return out;
  }

  // ───────── 技術指標 ─────────
  function sma(arr, n) {
    const out = new Array(arr.length).fill(null);
    let s = 0;
    for (let i = 0; i < arr.length; i++) { s += arr[i]; if (i >= n) s -= arr[i - n]; if (i >= n - 1) out[i] = s / n; }
    return out;
  }
  function ema(arr, n) {
    const out = [], k = 2 / (n + 1);
    arr.forEach((v, i) => out.push(i ? v * k + out[i - 1] * (1 - k) : v));
    return out;
  }
  function boll(c) {
    const mid = sma(c, 20);
    return mid.map((m, i) => {
      if (m == null) return null;
      let v = 0;
      for (let j = i - 19; j <= i; j++) v += (c[j] - m) ** 2;
      const sd = Math.sqrt(v / 20);
      return { m, up: m + 2 * sd, dn: m - 2 * sd };
    });
  }
  function kd(B) {
    let K = 50, D = 50;
    return B.map((b, i) => {
      const from = Math.max(0, i - 8);
      let hi = -Infinity, lo = Infinity;
      for (let j = from; j <= i; j++) { hi = Math.max(hi, B[j].h); lo = Math.min(lo, B[j].l); }
      const rsv = hi > lo ? ((b.c - lo) / (hi - lo)) * 100 : 50;
      K = (2 / 3) * K + rsv / 3; D = (2 / 3) * D + K / 3;
      return { k: K, d: D };
    });
  }
  function macd(c) {
    const e12 = ema(c, 12), e26 = ema(c, 26);
    const dif = c.map((_, i) => e12[i] - e26[i]);
    const dea = ema(dif, 9);
    return dif.map((d, i) => ({ dif: d, dea: dea[i], hist: d - dea[i] }));
  }
  function rsi(c, n = 14) {
    let up = 0, dn = 0;
    return c.map((v, i) => {
      if (!i) return null;
      const ch = v - c[i - 1];
      const u = Math.max(ch, 0), d = Math.max(-ch, 0);
      if (i <= n) { up += u / n; dn += d / n; return i < n ? null : 100 - 100 / (1 + up / (dn || 1e-9)); }
      up = (up * (n - 1) + u) / n; dn = (dn * (n - 1) + d) / n;
      return 100 - 100 / (1 + up / (dn || 1e-9));
    });
  }

  // ───────── 繪圖 ─────────
  function draw() {
    const G = SL.game;
    if (!ctx || !G.M || !G.S) return;
    const key = G.S.sel, M = G.M, end = G.S.day;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (cfg.period === 'T') return drawIntraday(G, key);

    const WARM = 80;
    const all = bars(key, end, cfg.period, span + WARM);
    if (!all.length) return;
    const first = Math.max(0, all.length - span);
    const B = all.slice(first);
    const closes = all.map((b) => b.c);

    const C = { up: css('--up'), down: css('--down'), grid: css('--grid'), dim: css('--dim'),
      text: css('--text'), ma5: MA_COL[5], ma10: MA_COL[10], ma20: MA_COL[20], ma60: MA_COL[60], accent: css('--accent'), cmp: '#7fd1c1' };
    const fk = SL.fontScale || 1; // 字體大小設定
    const padL = 8, padR = Math.round(66 * fk), padT = Math.round(28 * fk), axisH = Math.round(18 * fk);
    const lowH = Math.round((H - padT - axisH) * (cfg.lower === 'vol' ? 0.24 : 0.26));
    const priceH = H - padT - axisH - lowH - 8;
    const plotW = W - padL - padR;
    const step = plotW / Math.max(30, Math.min(span, B.length));
    const bw = Math.max(1, Math.min(14, step * 0.68));
    const x0 = padL + plotW - B.length * step;
    const X = (n) => x0 + n * step + step / 2;

    // 均線（週 / 月 K 也一樣是 5、10、20、60 根）
    const maN = G.S.life.unlock.ma60 ? [5, 10, 20, 60] : [5, 10, 20];
    const maCol = maN.map((n) => MA_COL[n]);
    const mas = maN.map((n) => sma(closes, n).slice(first));
    const bb = cfg.boll ? boll(closes).slice(first) : null;

    // 比較線：依 K 棒的分組鍵對齊，起點換算成跟主圖同一個價位
    let cmpLine = null, cmpKey = cfg.cmp === 'idx' ? (key.startsWith('US:') ? 'US:^GSPC' : 'TW:^TWII') : cfg.cmp;
    if (cmpKey && cmpKey !== key && G.M.s(cmpKey)) {
      const cb = new Map(bars(cmpKey, end, cfg.period, span + 5).map((b) => [b.k, b.c]));
      let base = null;
      cmpLine = B.map((b) => {
        const v = cb.get(b.k);
        if (v == null) return null;
        if (base == null) base = b.c / v;
        return v * base;
      });
    } else cmpKey = null;

    // 價格範圍
    let hi = -Infinity, lo = Infinity;
    B.forEach((b) => { hi = Math.max(hi, b.h); lo = Math.min(lo, b.l); });
    const fold = (v) => { if (v != null) { hi = Math.max(hi, v); lo = Math.min(lo, v); } };
    mas.forEach((arr) => arr.forEach(fold));
    if (bb) bb.forEach((x) => x && (fold(x.up), fold(x.dn)));
    if (cmpLine) cmpLine.forEach(fold);
    const p = G.pos(key);
    if (p?.stop) lo = Math.min(lo, p.stop);
    if (p?.take) hi = Math.max(hi, p.take);
    const pad = (hi - lo) * 0.06 || hi * 0.05;
    hi += pad; lo -= pad;
    const y = (v) => padT + ((hi - v) / (hi - lo)) * priceH;
    const lowTop = padT + priceH + 8, lowBot = lowTop + lowH;

    // 格線與價格刻度
    ctx.font = `${Math.round(11 * fk)}px ui-monospace, Consolas, monospace`;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 1;
    for (let k = 0; k <= 4; k++) {
      const v = lo + (hi - lo) * (k / 4);
      const yy = Math.round(y(v)) + 0.5;
      ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(W - padR, yy); ctx.stroke();
      ctx.fillStyle = C.dim; ctx.fillText(U.price(v), W - padR + 6, yy);
    }
    ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(padL, lowTop - 4.5); ctx.lineTo(W - padR, lowTop - 4.5); ctx.stroke();

    // 開局分隔線
    const sPos = B.findIndex((b) => b.i1 >= G.i0);
    if (sPos > 0) {
      const xx = Math.round(x0 + sPos * step) + 0.5;
      ctx.strokeStyle = C.accent; ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(xx, padT); ctx.lineTo(xx, lowBot); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = C.accent; ctx.textBaseline = 'top'; ctx.fillText('開局', xx + 4, padT); ctx.textBaseline = 'middle';
    }

    // 布林通道
    if (bb) {
      ctx.fillStyle = 'rgba(120,160,255,0.07)';
      ctx.beginPath();
      let started = false;
      bb.forEach((x, n) => { if (!x) return; if (!started) { ctx.moveTo(X(n), y(x.up)); started = true; } else ctx.lineTo(X(n), y(x.up)); });
      for (let n = bb.length - 1; n >= 0; n--) if (bb[n]) ctx.lineTo(X(n), y(bb[n].dn));
      ctx.fill();
      ctx.strokeStyle = 'rgba(140,170,255,0.55)';
      for (const f of ['up', 'dn']) line(bb.map((x) => x && x[f]), 1);
    }

    // 副圖
    drawLower(B, all, first, X, lowTop, lowH, C, bw, key, padR);

    // 蠟燭
    B.forEach((b, n) => {
      const cx = Math.round(X(n)) + 0.5;
      const col = b.c > b.o ? C.up : b.c < b.o ? C.down : C.dim;
      ctx.strokeStyle = col; ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(cx, y(b.h)); ctx.lineTo(cx, y(b.l)); ctx.stroke();
      const top = y(Math.max(b.o, b.c)), bot = y(Math.min(b.o, b.c));
      ctx.fillRect(cx - bw / 2, top, bw, Math.max(1, bot - top));
    });

    function line(arr, lw = 1.2) {
      ctx.lineWidth = lw; ctx.beginPath();
      let started = false;
      arr.forEach((v, n) => { if (v == null) return; if (!started) { ctx.moveTo(X(n), y(v)); started = true; } else ctx.lineTo(X(n), y(v)); });
      ctx.stroke(); ctx.lineWidth = 1;
    }
    mas.forEach((arr, m) => { ctx.strokeStyle = maCol[m]; line(arr); });
    if (cmpLine) { ctx.strokeStyle = C.cmp; ctx.setLineDash([4, 3]); line(cmpLine, 1.4); ctx.setLineDash([]); }

    // 買賣點
    for (const t of G.S.acct.trades) {
      if (t.key !== key) continue;
      const n = B.findIndex((b) => t.i >= b.i0 && t.i <= b.i1);
      if (n < 0) continue;
      const b = B[n];
      const buyish = t.side === 'B' || t.side === 'C';
      const yy = buyish ? y(b.l) + 10 : y(b.h) - 10;
      ctx.fillStyle = buyish ? C.up : C.down;
      ctx.beginPath();
      if (buyish) { ctx.moveTo(X(n), yy - 5); ctx.lineTo(X(n) - 5, yy + 4); ctx.lineTo(X(n) + 5, yy + 4); }
      else { ctx.moveTo(X(n), yy + 5); ctx.lineTo(X(n) - 5, yy - 4); ctx.lineTo(X(n) + 5, yy - 4); }
      ctx.fill();
    }

    // 成本、融券、停損停利線
    const hline = (v, col, label) => {
      if (!(v > lo && v < hi)) return;
      const yy = Math.round(y(v)) + 0.5;
      ctx.strokeStyle = col; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(W - padR, yy); ctx.stroke(); ctx.setLineDash([]);
      // 標示放右側，避免和左上角的圖例重疊
      ctx.fillStyle = col; ctx.fillText(label, W - padR - ctx.measureText(label).width - 4, yy - 8);
    };
    if (p) {
      hline(p.cost / p.qty / G.fx(key), C.dim, `成本 ${U.price(p.cost / p.qty / G.fx(key))}${p.loan > 0 ? '（融資）' : ''}`);
      if (p.stop) hline(p.stop, C.down, `停損 ${U.price(p.stop)}`);
      if (p.take) hline(p.take, C.up, `停利 ${U.price(p.take)}`);
    }
    const sh = G.short(key);
    if (sh) hline(sh.proceeds / sh.qty, C.accent, `融券均價 ${U.price(sh.proceeds / sh.qty)}`);

    // 右側標籤：最新價＋各均線的最新值（互相錯開，不重疊）
    const last = B[B.length - 1];
    const tags = [{ v: last.c, col: last.c >= (M.prevClose(key, end) || last.c) ? C.up : C.down }];
    maN.forEach((n, m) => { const v = mas[m][mas[m].length - 1]; if (v != null && v > lo && v < hi) tags.push({ v, col: maCol[m] }); });
    const th = Math.round(18 * fk);
    tags.forEach((t) => (t.y = y(t.v)));
    tags.sort((a, b) => a.y - b.y);
    for (let k = 1; k < tags.length; k++) tags[k].y = Math.max(tags[k].y, tags[k - 1].y + th + 1);
    const over = tags.length ? tags[tags.length - 1].y + th / 2 - (padT + priceH) : 0;
    if (over > 0) tags.forEach((t) => (t.y -= over));
    ctx.font = `bold ${Math.round(11.5 * fk)}px ui-monospace, Consolas, monospace`;
    for (const t of tags) {
      ctx.fillStyle = t.col;
      roundRect(W - padR + 2, t.y - th / 2, padR - 4, th, 3); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(U.price(t.v), W - padR + 7, t.y + 0.5);
    }
    ctx.font = `${Math.round(11 * fk)}px ui-monospace, Consolas, monospace`;

    // 日期刻度
    ctx.fillStyle = C.dim; ctx.textBaseline = 'top';
    const every = Math.ceil(B.length / Math.max(2, Math.floor(plotW / 90)));
    B.forEach((b, n) => {
      if ((B.length - 1 - n) % every) return;
      ctx.fillText(G.shortDate(G.data.dates[b.i1]), X(n) - 16, H - axisH + 4);
    });

    // 標題列：日線圖　開 高 低 收 漲跌（滑鼠指到哪根就顯示哪根）
    const hn = hoverX != null ? Math.floor((hoverX - x0) / step) : -1;
    const hb = hn >= 0 && hn < B.length ? hn : B.length - 1;
    const hbar = B[hb];
    const hreal = cfg.period === 'D' ? (hbar.i1 === G.S.day ? G.liveBar(key) : M.bar(key, hbar.i1)) || hbar : hbar;
    const hprev = cfg.period === 'D' ? (hbar.i1 === G.S.day ? G.price(key) / (1 + G.change(key)) : M.prevClose(key, hbar.i1)) : hb > 0 ? B[hb - 1].c : null;
    const hchg = hprev ? hreal.c / hprev - 1 : 0, hdiff = hprev ? hreal.c - hprev : 0;
    ctx.textBaseline = 'middle';
    const headY = Math.round(padT / 2) + 1;
    let lx = padL + 4;
    const seg = (s, col, bold) => { ctx.font = `${bold ? 'bold ' : ''}${Math.round(13 * fk)}px "Noto Sans TC", "Microsoft JhengHei", sans-serif`; ctx.fillStyle = col; ctx.fillText(s, lx, headY); lx += ctx.measureText(s).width + 6; };
    seg({ D: '日線圖', W: '週線圖', M: '月線圖' }[cfg.period], C.text, true); lx += 6;
    const hc = hchg > 1e-9 ? C.up : hchg < -1e-9 ? C.down : C.text;
    for (const [lab, v] of [['開', hreal.o], ['高', hreal.h], ['低', hreal.l], ['收', hreal.c]]) { seg(lab, C.dim); seg(U.price(v), hc); lx += 4; }
    seg(`${hchg > 0 ? '▲' : hchg < 0 ? '▼' : ''}${hdiff >= 0 ? '+' : '-'}${U.price(Math.abs(hdiff))} (${U.pct(hchg)})`, hc, true);
    if (cmpKey) { lx += 10; seg(`⋯ 比較：${SL.stockName(cmpKey, G.S.mode)}`, C.cmp); }

    // 均線圖例（左上角小框）
    ctx.font = `${Math.round(12 * fk)}px ui-monospace, Consolas, monospace`;
    const lh = Math.round(19 * fk), boxW = Math.round(118 * fk), boxH = lh * maN.length + 8;
    ctx.fillStyle = 'rgba(10, 17, 28, .78)'; ctx.strokeStyle = C.grid;
    roundRect(padL + 6, padT + 6, boxW, boxH, 6); ctx.fill(); ctx.stroke();
    maN.forEach((n, m) => {
      const v = mas[m][mas[m].length - 1], yy = padT + 10 + lh * m + lh / 2;
      ctx.fillStyle = maCol[m]; ctx.fillRect(padL + 14, yy - 1.5, 14, 3);
      ctx.fillStyle = C.text; ctx.fillText(`MA${n}`, padL + 34, yy);
      ctx.fillStyle = maCol[m]; ctx.fillText(v ? U.price(v) : '—', padL + 34 + ctx.measureText('MA60 ').width, yy);
    });
    ctx.font = `${Math.round(11 * fk)}px ui-monospace, Consolas, monospace`;

    // 十字游標
    if (hoverX != null) {
      const n = Math.floor((hoverX - x0) / step);
      if (n >= 0 && n < B.length) {
        const cx = Math.round(X(n)) + 0.5;
        ctx.strokeStyle = C.dim; ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, lowBot); ctx.stroke(); ctx.setLineDash([]);
        const b = B[n];
        // 日 K 顯示當天實際報價；週 / 月 K 顯示換算後的價格
        const today = b.i1 === G.S.day;
        const real = cfg.period === 'D' ? (today ? G.liveBar(key) : M.bar(key, b.i1)) : b;
        const prev = n > 0 ? B[n - 1].c : null;
        const chg = cfg.period === 'D' ? (today ? G.change(key) : M.change(key, b.i1)) : prev ? b.c / prev - 1 : 0;
        const isTW = key.startsWith('TW:') && !SL.STOCKS[key]?.index;
        const act = cfg.period === 'D' ? M.action(key, b.i1) : null;
        const when = cfg.period === 'D' ? G.dateLabel(G.data.dates[b.i1]) : `${G.dateLabel(G.data.dates[b.i0])} 起`;
        tip.innerHTML = `<div>${when}</div>
          <div>開 ${U.price(real.o)}　高 ${U.price(real.h)}</div>
          <div>低 ${U.price(real.l)}　收 <b class="${U.dir(chg)}">${U.price(real.c)}</b></div>
          <div>漲跌 <span class="${U.dir(chg)}">${U.pct(chg)}</span>　量 ${isTW ? U.int(real.v / 1000) + ' 張' : U.money(real.v) + ' 股'}</div>
          ${act ? `<div class="warn">${act.t === 'd' ? '除息' : '除權 / 分割'}日</div>` : ''}`;
        tip.style.display = 'block';
        tip.style.left = (cx + 14 + 175 > W ? cx - 189 : cx + 14) + 'px'; tip.style.top = '28px';
      }
    }
  }

  // ───────── 分時圖 ─────────
  function drawIntraday(G, key) {
    const M = G.M, d = G.S.day, ID = SL.Intraday;
    const C = { up: css('--up'), down: css('--down'), grid: css('--grid'), dim: css('--dim'), text: css('--text'), avg: '#e8c35a', accent: css('--accent') };
    const msg = (s) => { ctx.fillStyle = C.dim; ctx.font = `${Math.round(14 * (SL.fontScale || 1))}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText(s, W / 2, H / 2); ctx.textAlign = 'left'; };
    const s = G.session(key);
    if (!M.has(key, d) || s < 0) return msg('今天休市');
    const ph = G.phases()[s];
    if (!G.started(key)) return msg(`${ph.mkt === 'TW' ? '台股' : '美股'} ${ID.tickTime(ph, 0)} 開盤　參考價 ${U.price(M.prevClose(key, d))}`);
    const P = ID.path(G, key);
    if (!P) return msg('沒有資料');
    const upto = G.ended(key) ? P.n : G.S.tk;
    const n = P.n, ref = P.ref;
    // 這 5 分鐘裡已經走過的每一秒
    const sec = G.ended(key) || upto >= n ? 0 : G.S.sec || 0;
    const subArr = sec ? ID.sub(P, upto) : null;
    const tail = [];
    for (let s = 1; s <= sec; s++) tail.push([upto + s / ID.SEC, subArr[s]]);
    const fk = SL.fontScale || 1; // 字體大小設定
    const padL = 8, padR = Math.round(70 * fk), padT = 10, axisH = Math.round(18 * fk);
    const volH = Math.round((H - padT - axisH) * 0.2);
    const priceH = H - padT - axisH - volH - 8;
    const plotW = W - padL - padR;
    const X = (t) => padL + (t / n) * plotW;
    let ext = ref * 0.01;
    for (let t = 0; t <= upto; t++) ext = Math.max(ext, Math.abs(P.p[t] - ref));
    for (const [, v] of tail) ext = Math.max(ext, Math.abs(v - ref));
    ext *= 1.15;
    const hi = ref + ext, lo = ref - ext;
    const y = (v) => padT + ((hi - v) / (hi - lo)) * priceH;
    const vTop = padT + priceH + 8;

    // 格線、價格與漲跌幅刻度
    ctx.font = `${Math.round(11 * fk)}px ui-monospace, Consolas, monospace`; ctx.textBaseline = 'middle';
    for (let k = -2; k <= 2; k++) {
      const v = ref + (ext / 2.3) * k, yy = Math.round(y(v)) + 0.5;
      ctx.strokeStyle = C.grid; ctx.setLineDash(k === 0 ? [4, 4] : []);
      ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(W - padR, yy); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = k > 0 ? C.up : k < 0 ? C.down : C.dim;
      ctx.fillText(`${U.price(v)}`, W - padR + 4, yy - 6);
      ctx.fillText(k === 0 ? '平盤' : U.pct(v / ref - 1, 1), W - padR + 4, yy + 6);
    }
    // 時間刻度（每小時）
    ctx.fillStyle = C.dim; ctx.textBaseline = 'top';
    for (let t = 0; t <= n; t += 12) ctx.fillText(ID.tickTime(ph, t), X(t) - 15, H - axisH + 4);
    ctx.strokeStyle = C.grid;
    for (let t = 12; t < n; t += 12) { const xx = Math.round(X(t)) + 0.5; ctx.beginPath(); ctx.moveTo(xx, padT); ctx.lineTo(xx, vTop + volH); ctx.stroke(); }

    // 漲跌區塊上色
    const last = tail.length ? tail[tail.length - 1][1] : P.p[upto];
    const xNow = upto + sec / ID.SEC;
    const col = last >= ref ? C.up : C.down;
    ctx.beginPath(); ctx.moveTo(X(0), y(ref));
    for (let t = 0; t <= upto; t++) ctx.lineTo(X(t), y(P.p[t]));
    for (const [t, v] of tail) ctx.lineTo(X(t), y(v));
    ctx.lineTo(X(xNow), y(ref)); ctx.closePath();
    ctx.fillStyle = col + '22'; ctx.fill();
    // 價格線、均價線
    const line = (arr, c, lw, extra) => {
      ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath();
      for (let t = 0; t <= upto; t++) (t ? ctx.lineTo : ctx.moveTo).call(ctx, X(t), y(arr[t]));
      if (extra) for (const [t, v] of extra) ctx.lineTo(X(t), y(v));
      ctx.stroke(); ctx.lineWidth = 1;
    };
    line(P.avg, C.avg, 1.2);
    line(P.p, C.text, 1.6, tail);
    // 現價點與標籤
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X(xNow), y(last), 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(W - padR + 1, y(last) - 9 * fk, padR - 2, 18 * fk);
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(U.price(last), W - padR + 6, y(last));

    // 量
    let vmax = 1;
    for (let t = 0; t <= upto; t++) vmax = Math.max(vmax, P.v[t]);
    const bw = Math.max(1, (plotW / n) * 0.7);
    for (let t = 0; t <= upto; t++) {
      const hh = (P.v[t] / vmax) * (volH - 2);
      ctx.fillStyle = (t && P.p[t] < P.p[t - 1] ? C.down : C.up) + '88';
      ctx.fillRect(X(t) - bw / 2, vTop + volH - hh, bw, hh);
    }

    // 今天的買賣點
    for (const t of G.S.acct.trades) {
      if (t.key !== key || t.i !== d || t.tk == null) continue;
      const bi = t.side === 'B' || t.side === 'C' || t.side === 'DC';
      const xx = X(t.tk), yy = y(t.px);
      ctx.fillStyle = bi ? C.up : C.down; ctx.beginPath();
      if (bi) { ctx.moveTo(xx, yy + 4); ctx.lineTo(xx - 5, yy + 13); ctx.lineTo(xx + 5, yy + 13); }
      else { ctx.moveTo(xx, yy - 4); ctx.lineTo(xx - 5, yy - 13); ctx.lineTo(xx + 5, yy - 13); }
      ctx.fill();
    }

    // 圖例
    ctx.textBaseline = 'top'; ctx.fillStyle = C.text;
    const chg = last / ref - 1;
    let lg = `分時　${U.price(last)} ${U.pct(chg)}`;
    ctx.fillText(lg, padL + 4, padT + 2);
    let lx = padL + 8 + ctx.measureText(lg).width;
    ctx.fillStyle = C.avg; lg = `均價 ${U.price(P.avg[upto])}`; ctx.fillText(lg, lx, padT + 2); lx += ctx.measureText(lg).width + 10;
    if (P.lockAt != null && upto >= P.lockAt) { ctx.fillStyle = P.lockUp ? C.up : C.down; ctx.fillText(P.lockUp ? '▲ 漲停鎖死' : '▼ 跌停鎖死', lx, padT + 2); }
    ctx.fillStyle = C.dim; ctx.fillText('盤中走勢為模擬（開高低收為真實）', padL + 4, padT + Math.round(18 * fk));

    // 十字游標
    if (hoverX != null) {
      const t = Math.round(((hoverX - padL) / plotW) * n);
      if (t >= 0 && t <= upto) {
        const xx = Math.round(X(t)) + 0.5;
        ctx.strokeStyle = C.dim; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(xx, padT); ctx.lineTo(xx, vTop + volH); ctx.stroke(); ctx.setLineDash([]);
        const c2 = P.p[t] / ref - 1;
        const isTW = key.startsWith('TW:') && !SL.STOCKS[key]?.index;
        tip.innerHTML = `<div>${ID.tickTime(ph, t)}</div><div>價格 <b class="${U.dir(c2)}">${U.price(P.p[t])}</b>　<span class="${U.dir(c2)}">${U.pct(c2)}</span></div>
          <div>均價 ${U.price(P.avg[t])}</div><div>量 ${isTW ? U.int(P.v[t] / 1000) + ' 張' : U.money(P.v[t]) + ' 股'}</div>`;
        tip.style.display = 'block';
        tip.style.left = (xx + 14 + 175 > W ? xx - 189 : xx + 14) + 'px'; tip.style.top = '28px';
      }
    }
  }

  // 副圖：量 / KD / MACD / RSI
  function drawLower(B, all, first, X, top, h, C, bw, key, padR) {
    const closes = all.map((b) => b.c);
    const yr = (v, lo, hi) => top + ((hi - v) / (hi - lo || 1)) * h;
    const label = (s) => { ctx.fillStyle = C.dim; ctx.textBaseline = 'top'; ctx.fillText(s, 12, top + 1); ctx.textBaseline = 'middle'; };
    const guide = (v, lo, hi) => {
      const yy = Math.round(yr(v, lo, hi)) + 0.5;
      ctx.strokeStyle = C.grid; ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(8, yy); ctx.lineTo(W - padR, yy); ctx.stroke(); ctx.setLineDash([]);
    };
    const path = (vals, lo, hi, col) => {
      ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.beginPath();
      let s = false;
      vals.forEach((v, n) => { if (v == null) return; const yy = yr(v, lo, hi); if (!s) { ctx.moveTo(X(n), yy); s = true; } else ctx.lineTo(X(n), yy); });
      ctx.stroke(); ctx.lineWidth = 1;
    };
    if (cfg.lower === 'vol') {
      const fk = SL.fontScale || 1, u = volUnit(key);
      const head = Math.round(18 * fk), vt = top + head, vh = h - head; // 上面留一列給標題
      const vols = all.map((b) => (b.v || 0) / u);
      const m5 = sma(vols, 5).slice(first), m10 = sma(vols, 10).slice(first);
      const vs = vols.slice(first);
      const vmax = Math.max(...vs, ...m5.filter((v) => v != null), 1);
      const vy = (v) => vt + vh - (v / vmax) * (vh - 2);
      // 刻度
      ctx.textBaseline = 'middle';
      for (const f of [1, 0.5]) {
        const yy = Math.round(vy(vmax * f)) + 0.5;
        ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(8, yy); ctx.lineTo(W - padR, yy); ctx.stroke();
        ctx.fillStyle = C.dim; ctx.fillText(volFmt(vmax * f), W - padR + 6, yy);
      }
      B.forEach((b, n) => {
        ctx.fillStyle = (b.c >= b.o ? C.up : C.down) + 'cc';
        ctx.fillRect(X(n) - bw / 2, vy(vs[n]), bw, vt + vh - vy(vs[n]));
      });
      for (const [arr, col] of [[m5, '#f5c542'], [m10, MA_COL[10]]]) {
        ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.beginPath();
        let s = false;
        arr.forEach((v, n) => { if (v == null) return; if (!s) { ctx.moveTo(X(n), vy(v)); s = true; } else ctx.lineTo(X(n), vy(v)); });
        ctx.stroke(); ctx.lineWidth = 1;
      }
      // 標題：成交量　MA5　MA10
      ctx.textBaseline = 'middle';
      ctx.font = `${Math.round(12.5 * fk)}px "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
      let lx = 12;
      const seg = (s, col) => { ctx.fillStyle = col; ctx.fillText(s, lx, top + head / 2); lx += ctx.measureText(s).width + 14; };
      const lastOf = (a) => a[a.length - 1];
      seg(`成交量 ${volFmt(lastOf(vs))}${u > 1 ? ' 張' : ''}`, C.text);
      seg(`MA5 ${lastOf(m5) != null ? volFmt(lastOf(m5)) : '—'}`, '#f5c542');
      seg(`MA10 ${lastOf(m10) != null ? volFmt(lastOf(m10)) : '—'}`, MA_COL[10]);
      ctx.font = `${Math.round(11 * fk)}px ui-monospace, Consolas, monospace`;
    } else if (cfg.lower === 'kd') {
      const k = kd(all).slice(first);
      guide(80, 0, 100); guide(20, 0, 100);
      path(k.map((x) => x.k), 0, 100, C.ma5); path(k.map((x) => x.d), 0, 100, C.ma20);
      const lst = k[k.length - 1];
      label(`KD(9)　K ${lst.k.toFixed(1)}　D ${lst.d.toFixed(1)}`);
    } else if (cfg.lower === 'macd') {
      const m = macd(closes).slice(first);
      const ext = Math.max(...m.map((x) => Math.max(Math.abs(x.dif), Math.abs(x.dea), Math.abs(x.hist))), 1e-9);
      guide(0, -ext, ext);
      m.forEach((x, n) => {
        const y0 = yr(0, -ext, ext), y1 = yr(x.hist, -ext, ext);
        ctx.fillStyle = (x.hist >= 0 ? C.up : C.down) + '99';
        ctx.fillRect(X(n) - bw / 2, Math.min(y0, y1), bw, Math.abs(y1 - y0));
      });
      path(m.map((x) => x.dif), -ext, ext, C.ma5); path(m.map((x) => x.dea), -ext, ext, C.ma20);
      const lst = m[m.length - 1];
      label(`MACD(12,26,9)　DIF ${U.price(lst.dif)}　DEA ${U.price(lst.dea)}`);
    } else if (cfg.lower === 'rsi') {
      const r = rsi(closes).slice(first);
      guide(70, 0, 100); guide(30, 0, 100);
      path(r, 0, 100, C.ma60);
      const lst = r[r.length - 1];
      label(`RSI(14)　${lst != null ? lst.toFixed(1) : '—'}`);
    }
  }

  // ───────── 大盤走勢小圖（右下角卡片） ─────────
  // 盤中畫今天的分時走勢（面積圖）；還沒開盤或休市就畫最近 60 天收盤
  function drawMini(canvas, key) {
    const G = SL.game, M = G.M, ID = SL.Intraday;
    if (!canvas || !G.S || !M) return;
    const r = canvas.parentElement.getBoundingClientRect();
    if (r.width < 50 || r.height < 40) return;
    const d = window.devicePixelRatio || 1, w = r.width, h = r.height;
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
      canvas.width = Math.round(w * d); canvas.height = Math.round(h * d);
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    }
    const c = canvas.getContext('2d');
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h);
    const fk = SL.fontScale || 1;
    const C = { up: css('--up'), down: css('--down'), grid: css('--grid'), dim: css('--dim') };
    const padR = Math.round(46 * fk), axisH = Math.round(16 * fk), padT = 6;
    const pw = w - padR - 2, ph = h - axisH - padT;
    c.font = `${Math.round(10.5 * fk)}px ui-monospace, Consolas, monospace`;

    let pts, n, ref, labels;
    const day = G.S.day, s = G.session(key);
    const P = M.has(key, day) && s >= 0 && G.started(key) ? ID.path(G, key) : null;
    if (P) {
      const upto = G.ended(key) ? P.n : G.S.tk;
      pts = [];
      for (let t = 0; t <= upto; t++) pts.push([t, P.p[t]]);
      if (!G.ended(key)) pts.push([upto + (G.S.sec || 0) / ID.SEC, G.price(key)]);
      n = P.n; ref = P.ref;
      const ph2 = G.phases()[s];
      labels = []; for (let t = 0; t <= n; t += 12) labels.push([t, ID.tickTime(ph2, t)]);
    } else {
      pts = []; let i = day - 1; // 今天還沒開盤：畫到昨天
      while (i >= 0 && pts.length < 60) { if (M.has(key, i)) pts.unshift([0, M.close(key, i), i]); i--; }
      if (pts.length < 2) return;
      pts.forEach((p, k) => (p[0] = k));
      n = pts.length - 1; ref = pts[0][1];
      labels = [[0, G.shortDate(G.data.dates[pts[0][2]])], [n, G.shortDate(G.data.dates[pts[n][2]])]];
    }
    let hi = Math.max(...pts.map((p) => p[1]), ref), lo = Math.min(...pts.map((p) => p[1]), ref);
    const pad = (hi - lo) * 0.12 || hi * 0.005; hi += pad; lo -= pad;
    const X = (t) => 2 + (t / Math.max(1, n)) * pw, Y = (v) => padT + ((hi - v) / (hi - lo)) * ph;
    // 格線與右側刻度
    c.textBaseline = 'middle';
    for (let k = 0; k <= 4; k++) {
      const v = lo + ((hi - lo) * k) / 4, yy = Math.round(Y(v)) + 0.5;
      c.strokeStyle = C.grid; c.beginPath(); c.moveTo(2, yy); c.lineTo(w - padR, yy); c.stroke();
      c.fillStyle = C.dim; c.fillText(U.price(v), w - padR + 4, yy);
    }
    // 參考價虛線
    c.setLineDash([3, 3]); c.strokeStyle = C.dim; c.beginPath(); c.moveTo(2, Y(ref)); c.lineTo(w - padR, Y(ref)); c.stroke(); c.setLineDash([]);
    const lastV = pts[pts.length - 1][1], col = lastV >= ref ? C.up : C.down;
    // 面積
    const grad = c.createLinearGradient(0, padT, 0, padT + ph);
    grad.addColorStop(0, col + '88'); grad.addColorStop(1, col + '08');
    c.beginPath(); c.moveTo(X(pts[0][0]), padT + ph);
    pts.forEach(([t, v]) => c.lineTo(X(t), Y(v)));
    c.lineTo(X(pts[pts.length - 1][0]), padT + ph); c.closePath(); c.fillStyle = grad; c.fill();
    c.beginPath(); pts.forEach(([t, v], k) => (k ? c.lineTo(X(t), Y(v)) : c.moveTo(X(t), Y(v))));
    c.strokeStyle = col; c.lineWidth = 1.6; c.stroke(); c.lineWidth = 1;
    // 時間刻度
    c.fillStyle = C.dim; c.textBaseline = 'top';
    labels.forEach(([t, s2], k) => { const tw = c.measureText(s2).width; c.fillText(s2, Math.min(w - padR - tw, Math.max(0, X(t) - (k ? tw / 2 : 0))), h - axisH + 3); });
  }

  // ───────── 工具列 ─────────
  function bindBar() {
    const { $, $$ } = U;
    const sync = () => {
      $$('#seg-period button').forEach((b) => b.classList.toggle('on', b.dataset.p === cfg.period));
      $$('#seg-lower button').forEach((b) => b.classList.toggle('on', b.dataset.l === cfg.lower));
      $('#tg-boll').classList.toggle('on', cfg.boll);
      $('#sel-cmp').value = cfg.cmp;
    };
    $$('#seg-period button').forEach((b) => (b.onclick = () => { cfg.period = b.dataset.p; saveCfg(); sync(); draw(); }));
    $$('#seg-lower button').forEach((b) => (b.onclick = () => { cfg.lower = b.dataset.l; saveCfg(); sync(); draw(); }));
    $('#tg-boll').onclick = () => { cfg.boll = !cfg.boll; saveCfg(); sync(); draw(); };
    $('#sel-cmp').onchange = (e) => { cfg.cmp = e.target.value; saveCfg(); draw(); };
    sync();
  }
  // 比較選單的選項（可交易標的會隨時間增加）
  function fillCompare() {
    const G = SL.game, sel = U.$('#sel-cmp');
    if (!G.S) return;
    const list = G.universe();
    const sig = list.length + G.S.mode;
    if (sel.dataset.sig === sig) return;
    sel.dataset.sig = sig;
    sel.innerHTML = '<option value="">不比較</option><option value="idx">比較：大盤</option>' +
      list.map((k) => `<option value="${k}">比較：${SL.stockName(k, G.S.mode)}</option>`).join('');
    sel.value = cfg.cmp;
  }

  return { init, draw, drawMini, resize, bindBar, fillCompare, cfg };
})();
