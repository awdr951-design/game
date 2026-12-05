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
    const rng = U.rng(ID.hashStr(key) ^ (G.S.day * 7919 + tk * 104729 + sec * 613));
    const { up, dn } = limits(G, key);
    // 這格平均每檔的掛單量（張或股）
    const base = Math.max(1, (P.v[tk] / lot) * 0.35);
    const qty = (i) => Math.max(1, Math.round(base * (0.35 + rng() * 1.3) * (1 + i * 0.3)));

    const locked = P.lockAt != null && tk >= P.lockAt;
    if (locked && P.lockUp) {
      const bids = [{ px: p, qty: Math.round(base * (30 + rng() * 40)) }];
      for (let i = 1; i < 5; i++) bids.push({ px: r2(bids[i - 1].px - tickOf(key, bids[i - 1].px - 1e-9)), qty: qty(i) });
      return { bids, asks: [], lot, locked: 'up', up, dn };
    }
    if (locked && P.lockDn) {
      const asks = [{ px: p, qty: Math.round(base * (30 + rng() * 40)) }];
      for (let i = 1; i < 5; i++) asks.push({ px: r2(asks[i - 1].px + tickOf(key, asks[i - 1].px)), qty: qty(i) });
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
      if (b >= dn - 1e-9 && b > 0) bids.push({ px: r2(b), qty: qty(i) });
      if (a <= up + 1e-9) asks.push({ px: r2(a), qty: qty(i) });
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

  return { book, fill, tape, limits, lotOf, tickOf };
})();
