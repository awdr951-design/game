// 盤中：交易時段、5 分鐘一格的時鐘、盤中走勢模擬、當沖規則
//
// 公開資料只有每天的開高低收，盤中路徑是模擬的：
// 從真實開盤價出發、在隨機時間碰到真實的最高價與最低價、收在真實收盤價（布朗橋）。
// 當天漲停（跌停）鎖死的，會在盤中某個時間鎖住不動，鎖住後買（賣）不到。
// 亂數種子只看「股票 + 日期」，所以同一天同一檔股票，每次玩都是同一條走勢。
SL.Intraday = (() => {
  const U = SL.util;
  const TW_N = 54;   // 09:00～13:30，每 5 分鐘一格
  const US_N = 78;   // 美東 09:30～16:00

  // 當沖的真實開放時間
  const RULES = {
    dtStart: '2014-01-06',      // 現股當沖（先買後賣）
    dtShortStart: '2014-06-30', // 先賣後買
    dtTaxCut: '2017-04-28',     // 當沖證交稅減半為 0.15%
  };
  const dtAllowed = (d) => d >= RULES.dtStart;
  const dtShortAllowed = (d) => d >= RULES.dtShortStart;
  const dtTax = (d) => (d >= RULES.dtTaxCut ? 0.0015 : 0.003);
  const limitPct = (d) => (d < '2015-06-01' ? 0.07 : 0.10);

  const mktOf = (key) => (key.startsWith('US:') ? 'US' : 'TW');

  // 美股開盤時間（台灣時間）：夏令時間 21:30、冬令 22:30（約略以 3/8～11/7 為夏令）
  function usStart(d) {
    const md = d.slice(5);
    return md >= '03-08' && md <= '11-07' ? 21 * 60 + 30 : 22 * 60 + 30;
  }

  // 當天有哪些盤：台股（有開的話），美股（開通複委託、而且美股有開）
  function phases(G, i) {
    const out = [];
    if (G.M.has('TW:^TWII', i)) out.push({ mkt: 'TW', n: TW_N, start: 9 * 60 });
    if (G.S.life.unlock.us && G.M.has('US:^GSPC', i)) out.push({ mkt: 'US', n: US_N, start: usStart(G.data.dates[i]) });
    return out;
  }

  const pad2 = (x) => String(x).padStart(2, '0');
  const hhmm = (m) => `${pad2(Math.floor(m / 60) % 24)}:${pad2(m % 60)}`;
  const hhmmss = (s) => `${pad2(Math.floor(s / 3600) % 24)}:${pad2(Math.floor(s / 60) % 60)}:${pad2(s % 60)}`;
  // 給 sec（0～299）就顯示到秒
  const tickTime = (ph, tk, sec) => (sec == null ? hhmm(ph.start + tk * 5) : hhmmss((ph.start + tk * 5) * 60 + sec));

  // 台股升降單位
  function twTick(p) { return p < 10 ? 0.01 : p < 50 ? 0.05 : p < 100 ? 0.1 : p < 500 ? 0.5 : p < 1000 ? 1 : 5; }

  function hashStr(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

  // 生成一天的路徑：n 格 → n+1 個點，p[0] = 開盤、p[n] = 收盤
  function generate(b, n, rng, o) {
    const p = new Float64Array(n + 1);
    const { h, l } = b;
    const range = h - l;
    if (range <= 1e-9) { p.fill(b.c); return { p, lockAt: null }; }
    const gauss = () => { let u = 0; while (!u) u = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng()); };
    const rint = (a, z) => a + Math.floor(rng() * (z - a + 1));
    const near = (x, y) => Math.abs(x - y) <= range * 1e-6;

    let tH, tL, lockAt = null;
    if (o.lockUp) { lockAt = tH = rint(Math.round(n * 0.05), Math.round(n * 0.75)); }
    else tH = near(b.o, h) ? 0 : near(b.c, h) ? n : rint(1, n - 1);
    if (o.lockDn) { lockAt = tL = rint(Math.round(n * 0.05), Math.round(n * 0.75)); }
    else tL = near(b.o, l) ? 0 : near(b.c, l) ? n : rint(1, n - 1);
    // 鎖住之前就要碰過另一個極端（鎖漲停前先碰最低、鎖跌停前先碰最高）
    if (o.lockUp && tL >= lockAt) tL = near(b.o, l) ? 0 : rint(1, Math.max(1, lockAt - 1));
    if (o.lockDn && tH >= lockAt) tH = near(b.o, h) ? 0 : rint(1, Math.max(1, lockAt - 1));
    if (tH === tL) { if (o.lockUp) tL = Math.max(0, tH - 1); else if (o.lockDn) tH = Math.max(0, tL - 1); else tH = tL > 1 ? tL - 1 : tL + 1; }

    // 錨點依時間排序；鎖住之後直接平到收盤
    let anchors = [[0, b.o], [tH, h], [tL, l], [n, b.c]];
    if (lockAt != null) anchors = anchors.filter(([t]) => t <= lockAt).concat([[n, b.c]]);
    anchors.sort((x, y) => x[0] - y[0]);
    const sig = (range * 0.22) / Math.sqrt(n);
    for (let k = 0; k < anchors.length - 1; k++) {
      const [t0, v0] = anchors[k], [t1, v1] = anchors[k + 1];
      const len = t1 - t0;
      if (len <= 0) { p[t0] = v0; continue; }
      if (lockAt != null && t0 >= lockAt) { for (let t = t0; t <= t1; t++) p[t] = v0; continue; }
      const w = [0];
      for (let s = 1; s <= len; s++) w.push(w[s - 1] + gauss());
      for (let s = 0; s <= len; s++) {
        const f = s / len;
        p[t0 + s] = v0 + (v1 - v0) * f + sig * (w[s] - f * w[len]);
      }
    }
    for (let t = 0; t <= n; t++) {
      let v = Math.min(h, Math.max(l, p[t]));
      if (o.tick) { const tk = twTick(v); v = Math.min(h, Math.max(l, Math.round(v / tk) * tk)); }
      p[t] = v;
    }
    for (const [t, v] of anchors) p[t] = v;
    if (lockAt != null) for (let t = lockAt; t <= n; t++) p[t] = b.c;
    return { p, lockAt };
  }

  // 量的分布：開盤、收盤量大的 U 型
  function volumes(total, n, rng) {
    const w = [];
    for (let t = 0; t <= n; t++) {
      const x = (t / n - 0.5) * 2;
      w.push((t === 0 ? 4 : t === n ? 2.5 : 1 + 1.6 * x * x) * (0.6 + 0.8 * rng()));
    }
    const s = w.reduce((a, b) => a + b, 0);
    return w.map((x) => (x / s) * total);
  }

  // 當天路徑快取
  const cache = { day: -1, gid: null, map: new Map() };
  function path(G, key) {
    const d = G.S.day;
    if (cache.day !== d || cache.gid !== G.S.seed) { cache.day = d; cache.gid = G.S.seed; cache.map.clear(); }
    if (cache.map.has(key)) return cache.map.get(key);
    const b = G.M.bar(key, d);
    let res = null;
    if (b) {
      const tw = mktOf(key) === 'TW';
      const n = tw ? TW_N : US_N;
      const ref = G.M.prevClose(key, d) || b.o;
      const lim = limitPct(G.date(d));
      const chg = b.c / ref - 1;
      const lockUp = tw && !SL.STOCKS[key]?.index && b.c >= b.h * 0.9995 && chg >= lim - 0.006 && b.h > b.l;
      const lockDn = tw && !SL.STOCKS[key]?.index && !lockUp && b.c <= b.l * 1.0005 && chg <= -lim + 0.006 && b.h > b.l;
      const rng = U.rng(hashStr(key) ^ (d * 2654435761));
      const g = generate(b, n, rng, { lockUp, lockDn, tick: tw && !SL.STOCKS[key]?.index && (G.M.k(key) === 1) });
      const v = volumes(b.v, n, rng);
      // 累計均價
      const avg = new Float64Array(n + 1);
      let pv = 0, vv = 0;
      for (let t = 0; t <= n; t++) { pv += g.p[t] * v[t]; vv += v[t]; avg[t] = vv ? pv / vv : g.p[t]; }
      const tick = tw && !SL.STOCKS[key]?.index && (G.M.k(key) === 1);
      res = { p: g.p, v, avg, n, ref, lockAt: g.lockAt, lockUp, lockDn, h: b.h, l: b.l, tick, key, d, sig: ((b.h - b.l) * 0.22) / Math.sqrt(n) };
    }
    cache.map.set(key, res);
    return res;
  }

  // ───────── 每一秒 ─────────
  // 一格 5 分鐘 = 300 秒。格與格之間的每秒價格也是布朗橋：從這格的價格走到下一格的價格，
  // 不超出當天真實的最高 / 最低，台股照升降單位。種子是「股票 + 日期 + 格」，每次玩都一樣。
  const SEC = 300;
  const subCache = new Map();
  function sub(P, tk) {
    const ck = P.key + ':' + tk;
    const c = subCache.get(ck);
    if (c && c.P === P) return c.arr;
    if (subCache.size > 1500) subCache.clear();
    const arr = new Float64Array(SEC + 1);
    const p0 = P.p[tk], p1 = P.p[Math.min(tk + 1, P.n)];
    const locked = P.lockAt != null && tk >= P.lockAt;
    if (tk >= P.n || locked || P.h - P.l <= 1e-9) arr.fill(p0);
    else {
      const rng = U.rng(hashStr(P.key) ^ Math.imul(P.d, 2654435761) ^ Math.imul(tk + 1, 40503));
      const gauss = () => { let u = 0; while (!u) u = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng()); };
      const w = new Float64Array(SEC + 1);
      for (let s = 1; s <= SEC; s++) w[s] = w[s - 1] + gauss();
      const sig = (P.sig * 1.2) / Math.sqrt(SEC);
      // 台股有升降單位：成交價在委買一 / 委賣一之間來回跳（買方或賣方主動），不然一個價位一停就是好幾分鐘
      let ask = rng() < 0.5;
      for (let s = 0; s <= SEC; s++) {
        const f = s / SEC;
        let v = Math.min(P.h, Math.max(P.l, p0 + (p1 - p0) * f + sig * (w[s] - f * w[SEC])));
        if (P.tick) {
          if (rng() < 0.3) ask = !ask;
          const t = twTick(v), bid = Math.floor(v / t + 1e-9) * t;
          v = Math.min(P.h, Math.max(P.l, ask ? bid + twTick(bid + 1e-9) : bid));
        }
        arr[s] = v;
      }
      arr[0] = p0; arr[SEC] = p1;
    }
    subCache.set(ck, { P, arr });
    return arr;
  }
  // 第 tk 格再過 sec 秒的價格
  const at = (P, tk, sec) => (!sec || tk >= P.n ? P.p[tk] : sub(P, tk)[sec]);

  return { TW_N, US_N, SEC, RULES, dtAllowed, dtShortAllowed, dtTax, limitPct, mktOf, phases, tickTime, hhmm, path, sub, at, twTick, hashStr };
})();
