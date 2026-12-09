// 五檔報價、成交明細、市價單吃五檔（全部是模擬的：公開資料沒有歷史掛單）
//
// 價格照台股升降單位（美股 0.01）排列、不超出漲跌停；掛單量依這 5 分鐘的成交量模擬。
// 漲停鎖死：委賣是空的、委買在漲停價排一大串；跌停鎖死相反。
// 亂數種子是「股票 + 日期 + 時間格」，同一個時間點每次看都一樣。
SL.Book = (() => {
  const U = SL.util, ID = SL.Intraday;
  const tickOf = (key, p) => (key.startsWith('US:') ? 0.01 : ID.twTick(p));
  const lotOf = (key) => (key.startsWith('US:') ? 1 : 1000);
  const r2 = (x) => Math.round(x * 100) / 100;

  // 漲跌停價（美股沒有）
  function limits(G, key) {
    if (key.startsWith('US:')) return { up: Infinity, dn: 0 };
    const ref = G.M.prevClose(key, G.S.day);
    if (!ref) return { up: Infinity, dn: 0 };
    const lim = ID.limitPct(G.date());
    const up = ref * (1 + lim), dn = ref * (1 - lim);
    const tu = tickOf(key, up), td = tickOf(key, dn);
    return { up: Math.floor(up / tu + 1e-9) * tu, dn: Math.ceil(dn / td - 1e-9) * td };
  }

  // 現在這一格的五檔；不在盤中就回傳 null
  function book(G, key) {
    if (!G.isOpen(key) || SL.STOCKS[key]?.index) return null;
    const P = ID.path(G, key);
    if (!P) return null;
    const tk = G.S.tk, sec = G.S.sec || 0, p = ID.at(P, tk, sec), lot = lotOf(key);
    const h0 = ID.hashStr(key) ^ Math.imul(G.S.day + 1, 0x9e3779b1);
    const rng = U.rng(h0 ^ (tk * 104729 + sec * 613));
    const { up, dn } = limits(G, key);
    // 平均每檔的掛單量（張或股）：用今天平均每 5 分鐘的量，不跟著單一格的爆量跳
    let vs = 0;
    for (let t = 0; t <= P.n; t++) vs += P.v[t] || 0;
    const base = Math.max(1, (vs / (P.n + 1) / lot) * 0.3);
    // 買賣力道：最近 15 分鐘在漲，委買比較厚；在跌，委賣比較厚；另外每天有自己的偏向
    const back = ID.at(P, Math.max(0, tk - 3), sec);
    const trend = U.clamp((p / back - 1) * 60, -0.6, 0.6) + (U.rng(h0 ^ 0x51de)() - 0.5) * 0.5;
    // 每個價位自己的掛單量：同一個價位整天大致固定（價格移動時不會整排洗牌），每秒小幅增減
    const levelQty = (px, side, i) => {
      const cents = Math.round(px * 100);
      const lr = U.rng(h0 ^ Math.imul(cents + (side === 'b' ? 0 : 7), 0x85ebca6b));
      let f = Math.exp((lr() + lr() + lr() - 1.5) * 1.3);        // 大小差很多，偶爾有大單
      if (lr() < 0.12) f *= 2 + lr() * 4;                            // 有人掛一大筆
      const t = tickOf(key, px);
      if (Math.abs(px - Math.round(px)) < 1e-6 && t < 1) f *= 1.5 + lr();       // 整數價位常有大單
      else if (Math.abs(px * 2 - Math.round(px * 2)) < 1e-6 && t < 0.5) f *= 1.2;
      f *= side === 'b' ? 1 + trend : 1 - trend;
      f *= 0.8 + i * 0.12;                                           // 越外檔越厚一點
      f *= 0.85 + rng() * 0.3;                                       // 每秒的變動
      return Math.max(1, Math.round(base * f));
    };

    const locked = P.lockAt != null && tk >= P.lockAt;
    if (locked && P.lockUp) {
      const bids = [{ px: p, qty: Math.round(base * (30 + rng() * 40)) }];
      for (let i = 1; i < 5; i++) { const px = r2(bids[i - 1].px - tickOf(key, bids[i - 1].px - 1e-9)); bids.push({ px, qty: levelQty(px, 'b', i) }); }
      return { bids, asks: [], lot, locked: 'up', up, dn };
    }
    if (locked && P.lockDn) {
      const asks = [{ px: p, qty: Math.round(base * (30 + rng() * 40)) }];
      for (let i = 1; i < 5; i++) { const px = r2(asks[i - 1].px + tickOf(key, asks[i - 1].px)); asks.push({ px, qty: levelQty(px, 'a', i) }); }
      return { bids: [], asks, lot, locked: 'dn', up, dn };
    }
    // 最近一筆成交可能在委買一、也可能在委賣一
    const t = tickOf(key, p);
    let bid1, ask1;
    const onGrid = Math.abs(p / t - Math.round(p / t)) < 1e-6;
    if (onGrid && rng() < 0.5) { ask1 = p; bid1 = p - tickOf(key, p - 1e-9); }
    else if (onGrid) { bid1 = p; ask1 = p + t; }
    else { bid1 = Math.floor(p / t) * t; ask1 = bid1 + t; }
    const bids = [], asks = [];
    let b = bid1, a = ask1;
    for (let i = 0; i < 5; i++) {
      if (b >= dn - 1e-9 && b > 0) bids.push({ px: r2(b), qty: levelQty(r2(b), 'b', i) });
      if (a <= up + 1e-9) asks.push({ px: r2(a), qty: levelQty(r2(a), 'a', i) });
      b -= tickOf(key, b - 1e-9); a += tickOf(key, a);
    }
    return { bids, asks, lot, locked: null, up, dn };
  }

  // 市價單：買進從委賣一往上吃、賣出從委買一往下吃；五檔吃完還不夠，剩下的再滑一檔
  function fill(G, key, buy, shares) {
    const bk = book(G, key);
    if (!bk) return { ok: false, msg: '不在盤中' };
    const levels = buy ? bk.asks : bk.bids;
    if (!levels.length) return { ok: false, msg: buy ? '漲停鎖死，沒有人賣' : '跌停鎖死，沒有人買' };
    let rem = shares / bk.lot, cost = 0, used = 0;
    for (const lv of levels) {
      if (rem <= 0) break;
      const take = Math.min(rem, lv.qty);
      cost += take * lv.px; rem -= take; used++;
    }
    if (rem > 0) {
      const last = levels[levels.length - 1].px;
      const worse = buy ? Math.min(bk.up, last + tickOf(key, last)) : Math.max(bk.dn, last - tickOf(key, last - 1e-9));
      cost += rem * worse; used++;
    }
    const px = cost / (shares / bk.lot);
    return { ok: true, px, levels: used, first: levels[0].px };
  }

  // 成交明細：盤中是最近 n 秒（同價的秒數合併成一筆），收盤後是最後 n 格
  function tape(G, key, n = 10) {
    const s = G.session(key);
    if (s < 0 || !G.started(key) || !G.M.has(key, G.S.day)) return [];
    const P = ID.path(G, key);
    if (!P) return [];
    const ph = G.phases()[s];
    const ended = G.ended(key);
    const upto = ended ? P.n : G.S.tk;
    const out = [];
    if (!ended) {
      let tk = G.S.tk, sec = G.S.sec || 0, acc = 0, look = 900; // 最多往回看 15 分鐘
      const step = () => { if (sec > 0) sec--; else { tk--; sec = ID.SEC - 1; } };
      while (tk >= 0 && out.length < n && look-- > 0) {
        const px = ID.at(P, tk, sec);
        const prev = tk === 0 && sec === 0 ? P.ref : sec > 0 ? ID.at(P, tk, sec - 1) : ID.at(P, tk - 1, ID.SEC - 1);
        acc += P.v[Math.min(tk + 1, P.n)] / ID.SEC;
        if (px !== prev || (tk === 0 && sec === 0)) {
          out.push({ time: ID.tickTime(ph, tk, sec), px, vol: acc / lotOf(key), dir: Math.sign(px - prev), chg: px / P.ref - 1 });
          acc = 0;
        }
        if (tk === 0 && sec === 0) break;
        step();
      }
      return out;
    }
    for (let t = upto; t >= 0 && out.length < n; t--) {
      const prev = t ? P.p[t - 1] : P.ref;
      out.push({ time: ID.tickTime(ph, t), px: P.p[t], vol: P.v[t] / lotOf(key), dir: Math.sign(P.p[t] - prev), chg: P.p[t] / P.ref - 1 });
    }
    return out;
  }

  // 內外盤：今天到現在，往上成交的量算外盤（買方主動）、往下算內盤（賣方主動），平盤各半
  function inOut(G, key) {
    if (!G.started(key) || !G.M.has(key, G.S.day) || SL.STOCKS[key]?.index) return null;
    const P = ID.path(G, key);
    if (!P) return null;
    const upto = G.ended(key) ? P.n : G.S.tk;
    let inn = 0, out = 0;
    for (let t = 1; t <= upto; t++) {
      const d = P.p[t] - P.p[t - 1], v = P.v[t] || 0;
      if (d > 1e-9) out += v; else if (d < -1e-9) inn += v; else { out += v / 2; inn += v / 2; }
    }
    const open = P.v[0] || 0, d0 = P.p[0] - P.ref;
    if (d0 > 1e-9) out += open; else if (d0 < -1e-9) inn += open; else { out += open / 2; inn += open / 2; }
    const tot = inn + out;
    return tot > 0 ? { inn, out, pOut: out / tot } : null;
  }

  return { book, fill, tape, limits, lotOf, tickOf, inOut };
})();
