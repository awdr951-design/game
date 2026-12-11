// 遊戲主流程：一條從 2000 年到「資料最新的一天」的時間軸，沒有結局
//
// 時鐘走到秒：S.tk 是第幾個 5 分鐘、S.sec 是這 5 分鐘裡的第幾秒（0～299）。
// 每天依序是台股盤（09:00～13:30），開通複委託後再接美股盤（台灣時間晚上）。
//   開盤（每天第一個盤）：薪水、利息、房貸、除權息、劇情事件、定期定額
//   每一秒：限價單、停損停利觸價成交
//   台股收盤：資券相抵、先賣後買強制回補、違約交割
//   一天結束：帳戶報酬、追繳、壓力、新聞、阿凱、成就、年度結算
// 追上最新行情就停住；更新 data/market.js 之後讀檔就能接著往下過
SL.game = (() => {
  const U = SL.util, A = SL.Account, ID = SL.Intraday;
  const SLOT_KEY = (s) => `stocklife.slot.${s}`;
  const TW_IDX = 'TW:^TWII', US_IDX = 'US:^GSPC';

  const G = {
    S: null,       // 可存檔的狀態
    M: null,       // SL.Market
    data: null,
    slot: '1',     // 目前的存檔欄位（'1'～'3'，挑戰模式是 'c'）
    i0: 0, i1: 0,  // 開局 / 最後一天（最新行情或挑戰結束日）的日索引
    queue: [],     // 待播放：劇情事件、{ review }、{ caught }、{ challengeEnd }
    busy: false,
    quiet: false,  // 快轉時不更新畫面
    listeners: [],
  };

  G.on = (fn) => G.listeners.push(fn);
  G.emit = (what, arg) => {
    if (G.quiet && (what === 'tick' || what === 'day' || what === 'trade')) return;
    G.listeners.forEach((f) => f(what, arg));
  };

  // ───────── 基本查詢 ─────────
  G.date = (i = G.S.day) => G.data.dates[i];
  G.year = () => +G.date().slice(0, 4);
  G.age = () => SL.TIME.age0 + (G.year() - 2000);
  G.career = (d = G.date()) => {
    if (G.S?.challenge) return SL.CHALLENGER;
    if (G.S?.life.flags.early_retire) return SL.FIRE;
    if (G.S?.life.flags.retire && d >= SL.RETIRE.date) return SL.RETIRE;
    return SL.CAREER.filter((c) => c.date <= d).at(-1);
  };
  G.latest = () => G.S.closed && G.S.day >= G.i1;
  G.flag = (f) => !!G.S.life.flags[f];
  G.rel = (k) => G.S.life.rel[k] || 0;
  const mktOf = ID.mktOf;

  // ───────── 盤中時鐘 ─────────
  let phCache = { day: -1, us: null, list: [] };
  G.phases = () => {
    const S = G.S, us = !!S.life.unlock.us;
    if (phCache.day !== S.day || phCache.us !== us || phCache.seed !== S.seed) phCache = { day: S.day, us, seed: S.seed, list: ID.phases(G, S.day) };
    return phCache.list;
  };
  G.phase = () => (G.S.closed ? null : G.phases()[G.S.ph] || null);
  G.session = (key) => G.phases().findIndex((p) => p.mkt === mktOf(key));
  // 這檔股票今天的盤：開始了沒、結束了沒
  G.started = (key) => { const s = G.session(key); return s >= 0 && (G.S.closed || G.S.ph >= s); };
  G.ended = (key) => {
    const s = G.session(key), S = G.S;
    return s >= 0 && (S.closed || S.ph > s || (S.ph === s && S.tk >= G.phases()[s].n));
  };
  G.isOpen = (key) => {
    const ph = G.phase();
    return !!ph && ph.mkt === mktOf(key) && G.M.has(key, G.S.day);
  };
  G.clock = () => {
    const S = G.S, ph = G.phase();
    if (S.closed) return { time: '', label: '今日收盤' };
    if (!ph) return { time: '', label: '休市' };
    const name = ph.mkt === 'TW' ? '台股' : '美股';
    const sec = S.sec || 0;
    return { time: ID.tickTime(ph, S.tk, sec), label: S.tk === 0 && !sec ? `${name}開盤` : S.tk >= ph.n ? `${name}收盤` : `${name}盤中` };
  };
  G.stamp = () => G.S.day * 1000 + (G.S.closed ? 999 : G.S.ph * 100 + G.S.tk + (G.S.sec || 0) / ID.SEC);

  // 美元兌台幣（每日真實匯率）
  G.fxRate = (i = G.S.day) => G.data.fx[i];
  G.fx = (key) => (key.startsWith('US:') ? G.fxRate() : 1);

  // 現在的價格：盤前是參考價、盤中是模擬走勢、收盤後是真實收盤價
  G.price = (key) => {
    const S = G.S, M = G.M, d = S.day;
    if (!M.has(key, d)) return M.close(key, d);
    const s = G.session(key);
    if (s < 0 || S.closed || S.ph > s) return M.close(key, d);
    if (S.ph < s) return M.prevClose(key, d) ?? M.close(key, d);
    const P = ID.path(G, key);
    return P ? ID.at(P, S.tk, S.sec) : M.close(key, d);
  };
  G.change = (key) => {
    const d = G.S.day;
    if (!G.M.has(key, d) || !G.started(key)) return 0;
    const ref = G.M.prevClose(key, d);
    return ref ? G.price(key) / ref - 1 : 0;
  };
  // 今天到目前為止的 K 棒（還沒開盤就沒有）
  G.liveBar = (key) => {
    const S = G.S, d = S.day;
    if (!G.M.has(key, d) || !G.started(key)) return null;
    if (G.ended(key)) return G.M.bar(key, d);
    const P = ID.path(G, key);
    if (!P) return G.M.bar(key, d);
    let h = -Infinity, l = Infinity, v = 0;
    for (let t = 0; t <= S.tk; t++) { h = Math.max(h, P.p[t]); l = Math.min(l, P.p[t]); v += P.v[t]; }
    const sec = S.sec || 0;
    if (sec && S.tk < P.n) {
      const arr = ID.sub(P, S.tk);
      for (let s = 1; s <= sec; s++) { h = Math.max(h, arr[s]); l = Math.min(l, arr[s]); }
      v += (P.v[S.tk + 1] * sec) / ID.SEC;
    }
    return { o: P.p[0], h, l, c: ID.at(P, S.tk, sec), v };
  };
  G.priceFx = (key) => (G.price(key) || 0) * G.fx(key);
  G.isOTC = (key) => G.M.s(key)?.ex === 'TWO';
  G.available = (key) => G.M.listed(key, G.S.day) && (key.startsWith('TW:') || !!G.S.life.unlock.us);
  G.universe = () => SL.UNIVERSE.filter(G.available);
  G.indices = () => SL.INDICES.filter((k) => k === TW_IDX || G.S.life.unlock.us);
  G.canMargin = (key) => !!G.S.life.unlock.margin && A.rules.marginOK(key);
  G.canDayTrade = (key) => key.startsWith('TW:') && ID.dtAllowed(G.date());
  // 當沖額度：帳戶淨值的兩倍
  G.dtCredit = () => Math.max(0, 2 * G.value());

  G.value = () => A.value(G.S.acct, G.priceFx);
  G.invested = () => A.exposure(G.S.acct, G.priceFx);
  G.pos = (key) => G.S.acct.pos[key];
  G.short = (key) => G.S.acct.shorts?.[key];
  G.dshort = (key) => G.S.acct.dshort?.[key];
  G.holds = (key) => (G.S.acct.pos[key]?.qty || 0) > 0;
  G.holdingValue = (key) => (G.pos(key)?.qty || 0) * G.priceFx(key);
  G.ret = () => G.S.acct.nav - 1;                          // 時間加權報酬（不受薪水入金影響）
  G.benchRet = () => G.M.ret(TW_IDX, G.i0, G.S.day);
  G.yearRet = () => G.S.acct.nav / G.S.ys.nav - 1;
  G.yearBench = () => G.M.ret(TW_IDX, G.S.ys.i, G.S.day);
  G.stockRet = (key, from = G.i0) => G.M.ret(key, from, G.S.day);

  G.houseValue = () => SL.Life.houseEquity(G);
  G.carValue = () => SL.Life.carValue(G);
  G.wealth = () => G.value() + G.houseValue() + G.carValue();
  G.spendable = () => G.S.acct.cash;
  // 事件給錢 / 扣錢：記為入金，不算績效
  G.addMoney = (x) => { G.S.acct.cash += x; G.S.acct.deposits += x; G.S.flow = (G.S.flow || 0) + x; };
  G.bought = (key, from, to) => G.S.acct.trades.some((t) => t.side === 'B' && t.key === key && t.date >= from && t.date <= to);

  // 近一年現金殖利率：一年內除息的金額（之後若有分割要一起換算）/ 現價
  G.dividendYield = (key) => {
    const s = G.M.s(key);
    if (!s || !s.act.size) return null;
    const now = G.S.day, from = G.date(now).replace(/^\d{4}/, (y) => y - 1);
    let sum = 0;
    for (const [i, a] of s.act) {
      if (i > now || a.t !== 'd' || G.date(i) <= from) continue;
      let per = s.c[i] * (1 / a.r - 1);
      for (const [j, b] of s.act) if (j > i && j <= now && b.t === 's') per *= b.r;
      sum += per;
    }
    const px = s.c[G.M.lastIdx(key, now)];
    return sum > 0 && px ? sum / px : 0;
  };

  // ───────── 顯示用日期 ─────────
  const relYear = (d) => +d.slice(0, 4) - 1999;
  G.dateLabel = (d = G.date()) => {
    const [y, m, dd] = d.split('-').map(Number);
    if (G.S.mode === 'hidden') return `第 ${relYear(d)} 年 ${m} 月 ${dd} 日`;
    const wk = '日一二三四五六'[new Date(d + 'T00:00:00').getDay()];
    return `${y} 年 ${m} 月 ${dd} 日（${wk}）`;
  };
  G.shortDate = (d) => (G.S.mode === 'hidden' ? `${relYear(d)}年${+d.slice(5, 7)}月` : d.slice(2, 7).replace('-', '/'));
  G.yearLabel = (y) => (G.S.mode === 'hidden' ? `第 ${y - 1999} 年` : `${y} 年`);

  G.log = (text) => {
    G.S.life.log.unshift({ d: G.date(), text });
    if (G.S.life.log.length > 300) G.S.life.log.length = 300;
  };
  G.pushNews = (text, kind = '') => {
    G.S.news.unshift({ d: G.date(), text, kind });
    if (G.S.news.length > 80) G.S.news.length = 80;
  };
  const nm = (key) => SL.stockName(key, G.S.mode);
  G.nm = nm;

  // ───────── 開局 ─────────
  function hashStr(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

  // 用日期找索引（資料更新後索引可能位移，存檔一律記日期）
  const idxOf = (d) => { const ds = G.data.dates; let i = ds.findIndex((x) => x >= d); if (i < 0) i = ds.length - 1; return i; };
  G.idxOf = idxOf;

  async function attach(S) {
    G.data = await GameData.load();
    G.S = S;
    const ch = S.challenge && SL.CHALLENGES.find((c) => c.id === S.challenge.id);
    G.i0 = idxOf(ch ? ch.start : SL.TIME.start);
    G.i1 = G.data.dates.length - 1;
    if (ch) G.i1 = Math.min(G.i1, idxOf(ch.end));
    G.M = new SL.Market(G.data, S.scale);
    G.queue = []; G.busy = false;
    phCache = { day: -1 };
    // 舊存檔補欄位
    S.acct.shorts ||= {}; S.acct.dshort ||= {}; S.acct.orders ||= []; S.acct.plans ||= [];
    S.acct.interest ||= 0; S.acct.marginInt ||= 0;
    S.watch ||= []; S.ach ||= {};
    if (S.ph == null) { S.ph = 0; S.tk = 0; S.closed = true; } // 舊版逐日存檔：當天視為已收盤
    S.sec ||= 0; // 舊版 5 分鐘一格的存檔：停在整格上
    if (S.prevVal == null) S.prevVal = A.value(S.acct, (k) => (G.M.close(k, idxOf(S.date || G.data.dates[0])) || 0) * (k.startsWith('US:') ? G.data.fx[idxOf(S.date || G.data.dates[0])] : 1));
    S.flow ||= 0;
    SL.Life.migrate(S.life);
    if (S.date) {
      S.day = idxOf(S.date);
      if (S.ys?.d) S.ys.i = idxOf(S.ys.d);
      for (const t of S.acct.trades) t.i = idxOf(t.date);
    }
  }

  function freshState(name, mode, capital) {
    const seed = (Date.now() % 1e9) | 0;
    const scale = {};
    if (mode === 'hidden') {
      // 盲測：每檔價格隨機縮放 0.25～4 倍
      for (const key of Object.keys(GameData.decoded.series)) scale[key] = Math.pow(10, (U.rng(seed ^ hashStr(key))() - 0.5) * 1.2);
    }
    return {
      v: 4, seed, mode, scale, challenge: null,
      life: {
        name: name || '張家豪', rep: 30, stress: 10,
        rel: { chen: 0, kai: 0, wen: 0, mom: 0, lin: 0 },
        flags: {}, unlock: { margin: true }, house: null, car: null, log: [], years: [],
      },
      day: 0, ph: 0, tk: 0, closed: false, flow: 0, prevVal: capital,
      acct: A.create(capital), fired: {}, news: [], sel: 'TW:2330', watch: [], ach: {},
      lastMonth: '', researchCD: 0, burnoutDay: -9999, careerIdx: 0, ys: null, caughtDate: '', rival: SL.Rival.init(),
    };
  }

  async function begin(S) {
    await attach(S);
    S.day = G.i0; S.ph = 0; S.tk = 0; S.sec = 0; S.closed = false;
    S.lastMonth = G.date().slice(0, 7);
    S.ys = { nav: 1, i: G.i0, d: G.date(), y: G.year() };
    S.acct.navHist.push(1);
    S.acct.valHist.push(S.acct.cash);
    SL.Ext.attach(G); SL.Side.attach(G); SL.Media.attach(G); SL.Lend.attach(G); SL.Plan.attach(G);
    G.emit('start');
    G.checkEvents();
    const ph = G.phases()[0];
    if (ph) openPhase(ph);
    G.save();
    G.emit('day');
  }

  G.newGame = async (name, mode, slot = '1') => {
    await GameData.load();
    G.slot = slot;
    await begin(freshState(name, mode, SL.TIME.bank0));
  };

  G.newChallenge = async (id, mode) => {
    await GameData.load();
    const ch = SL.CHALLENGES.find((c) => c.id === id);
    const S = freshState('挑戰者', mode, ch.capital);
    S.challenge = { id };
    Object.assign(S.life.unlock, { margin: true, stop: true, research: true, ma60: true, us: true });
    G.slot = 'c';
    await begin(S);
  };

  // ───────── 時間推進 ─────────
  G.canStep = () => !G.busy && G.queue.length === 0 && !G.latest();

  // 往前到下一個整 5 分鐘（例如 09:02:30 → 09:05:00）；盤與盤之間、日與日之間也各算一格
  G.tick = () => {
    if (G.busy || G.queue.length) return false;
    const S = G.S;
    if (S.closed) {
      if (S.day >= G.i1) { caughtUp(); return false; }
      nextDay();
    } else {
      const phs = G.phases(), ph = phs[S.ph];
      if (!ph) endDay();
      else if (S.tk < ph.n) { const from = S.sec || 0; S.tk++; S.sec = 0; processTick(ph, from); }
      else {
        endPhase(ph);
        if (S.ph + 1 < phs.length) { S.ph++; S.tk = 0; S.sec = 0; openPhase(phs[S.ph]); }
        else endDay();
      }
    }
    G.emit('tick');
    return G.queue.length === 0;
  };

  // 往前一秒；收盤之後（等下一個盤、等明天）一樣一步跳過去
  G.second = () => {
    if (G.busy || G.queue.length) return false;
    const S = G.S, ph = G.phase();
    if (!ph || S.tk >= ph.n) return G.tick();
    S.sec = (S.sec || 0) + 1;
    if (S.sec >= ID.SEC) { S.sec = 0; S.tk++; }
    processTick(ph);
    G.emit('tick');
    return G.queue.length === 0;
  };

  // 往前 secs 秒（播放加速用）：整格的部分直接跳，不更新畫面，最後畫一次
  G.advance = (secs) => {
    let ok = true;
    depth++; G.quiet = true;
    try {
      while (ok && secs > 0 && !G.latest()) {
        const S = G.S, ph = G.phase();
        const left = ph && S.tk < ph.n ? ID.SEC - (S.sec || 0) : ID.SEC;
        if (secs >= left) { ok = G.tick(); secs -= left; }
        else { ok = G.second(); secs--; }
      }
    } finally { if (--depth === 0) G.quiet = false; }
    if (depth === 0) G.emit('tick');
    return ok;
  };

  // 快轉的共用迴圈：不更新畫面，遇到事件就停；巢狀呼叫時只在最外層畫一次
  let depth = 0;
  function run(until) {
    let ok = true;
    depth++;
    G.quiet = true;
    try { while (ok && !until()) ok = G.tick(); } finally { if (--depth === 0) G.quiet = false; }
    if (depth === 0) G.emit('day');
    return ok;
  }
  // 快轉到這個盤收盤（13:30 或美股收盤）
  G.toClose = () => {
    const S = G.S, d = S.day, p = S.ph;
    return run(() => S.day !== d || S.closed || S.ph !== p || S.tk >= (G.phases()[p]?.n ?? 0) || G.latest());
  };
  // 快轉到下一個有開盤的交易日
  G.nextDayOpen = () => { const S = G.S, d = S.day; return run(() => (S.day !== d && !S.closed) || G.latest()); };
  G.skipDays = (n) => {
    let ok = true;
    depth++; G.quiet = true;
    try { for (let k = 0; k < n && ok; k++) ok = G.nextDayOpen() && !G.latest(); }
    finally { if (--depth === 0) G.quiet = false; }
    if (depth === 0) G.emit('day');
    return ok;
  };
  G.step = G.nextDayOpen; // 舊名稱

  function nextDay() {
    const S = G.S, a = S.acct;
    S.day++; S.ph = 0; S.tk = 0; S.sec = 0; S.closed = false;
    const date = G.date();

    // 月初：薪水、利息、房貸、固定的人生事件
    const m = date.slice(0, 7);
    if (m !== S.lastMonth) {
      S.lastMonth = m;
      const save = G.career().monthly * (G.flag('kid') ? 0.7 : 1);
      a.cash += save; a.deposits += save; S.flow += save;
      S.flow += SL.Life.monthly(G);
      for (const ev of SL.Life.due(G)) G.queue.push(ev);
    }
    // 升遷 / 退休
    const car = G.career();
    const ci = car === SL.RETIRE ? 99 : car === SL.FIRE ? 98 : car === SL.CHALLENGER ? -1 : SL.CAREER.indexOf(car);
    if (ci !== S.careerIdx) {
      S.careerIdx = ci;
      if (car !== SL.CHALLENGER) U.toast(car === SL.RETIRE || car === SL.FIRE ? '正式退休，不再有薪水與年終' : `升任${car.title}，每月可存 ${U.money(car.monthly)}`, 'good');
    }
    // 新股上市
    for (const key of SL.UNIVERSE) {
      if (G.M.s(key)?.s === S.day && G.available(key)) G.pushNews(`${nm(key)}今日掛牌上市`, 'story');
    }
    // 限價單過期
    a.orders = a.orders.filter((o) => {
      if (date <= o.exp) return true;
      U.toast(`限價單過期：${SIDE_NAME[o.side]} ${nm(o.key)}`);
      orderUpdate(o.id, { status: '已過期' });
      return false;
    });

    corporateActions();
    marginInterest();
    G.checkEvents();
    SL.Ext.morning(G);
    SL.Side.morning(G);
    SL.Media.morning(G);
    SL.Plan.morning(G);
    const ph = G.phases()[0];
    if (ph) openPhase(ph);
    else endDay(); // 沒有任何盤可以交易（例如台股休市、美股還沒開通）：這天直接收盤
  }

  // 開盤：定期定額扣款、開盤價成交的委託
  function openPhase(ph) {
    runPlans(ph.mkt);
    if (ph.mkt === 'TW') SL.Fut.open(G);
    processTick(ph);
  }

  // 收盤：台股要做當沖結算、期貨每日結算
  function endPhase(ph) {
    if (ph.mkt === 'TW') { twSettle(); SL.Fut.close(G); }
  }

  // 一天結束
  function endDay() {
    const S = G.S, a = S.acct;
    S.closed = true;
    const v = G.value();
    const r = S.prevVal > 0 ? (v - S.flow) / S.prevVal - 1 : 0;
    a.nav *= 1 + r;
    a.navPeak = Math.max(a.navPeak, a.nav);
    a.maxDD = Math.max(a.maxDD, 1 - a.nav / a.navPeak);
    a.navHist.push(Math.round(a.nav * 10000) / 10000);
    a.valHist.push(Math.round(v));

    marginCalls();
    updateStress(r);
    autoNews();
    SL.Rival.step(G);
    SL.Ext.endDay(G);
    SL.Side.endDay(G);
    SL.Media.endDay(G);
    SL.Lend.endDay(G);
    SL.Plan.endDay(G);
    SL.Achieve.check(G);
    if (S.researchCD > 0) S.researchCD--;
    if (S.life.stress >= 100 && S.day - S.burnoutDay > 250 && !S.challenge) { S.burnoutDay = S.day; G.queue.push(SL.Story.byId('burnout')); }

    // 跨年：結算今年（年終獎金在今天收盤後入帳，不算績效）
    if (S.day < G.data.dates.length - 1 && G.date(S.day + 1).slice(0, 4) !== G.date().slice(0, 4)) closeYear();

    S.prevVal = G.value();
    S.flow = 0;
    if (S.day >= G.i1) caughtUp();
    G.save();
  }

  // 追上最新行情（或挑戰結束）：時間停住；每個「最後一天」只提醒一次
  function caughtUp() {
    G.stop?.();
    if (G.S.caughtDate === G.date()) return;
    G.S.caughtDate = G.date();
    G.queue.push(G.S.challenge ? { challengeEnd: true } : { caught: true });
    G.save();
  }

  // 除權息（開盤前）：讓持股價值在除權息前後不變（配息入現金、配股調股數）；融券的人要付股息
  function corporateActions() {
    const S = G.S, a = S.acct;
    for (const [key, p] of Object.entries(a.pos)) {
      const act = G.M.action(key, S.day);
      if (!act) continue;
      // 參考價 = 昨收換算到除權息後的基準；每股股利 = 昨收 − 參考價
      const ref = G.M.prevClose(key, S.day) || G.M.close(key, S.day), fx = G.fx(key);
      if (act.t === 'd') {
        const per = ref * (1 / act.r - 1);
        const cash = p.qty * per * fx;
        a.cash += cash; a.divs += cash;
        const msg = `${nm(key)}除息，每股 ${U.price(per)} ${key.startsWith('US:') ? '美元' : '元'}，入帳 ${U.money(cash)}`;
        if (cash >= 1000) U.toast(msg, 'good');
        if (cash >= G.value() * 0.003) G.log(msg);
      } else {
        const nq = p.qty / act.r;
        const iq = Math.floor(nq + 1e-6);
        const frac = (nq - iq) * ref * fx;
        a.cash += frac; a.divs += frac;
        const msg = `${nm(key)}${act.r < 1 ? '除權 / 分割' : '減資 / 合併'}：持股 ${U.int(p.qty)} → ${U.int(iq)} 股`;
        p.qty = iq;
        if (iq <= 0) delete a.pos[key];
        U.toast(msg, 'good');
        G.log(msg);
      }
      if (p.stop) p.stop *= act.r;
      if (p.take) p.take *= act.r;
    }
    for (const [key, s] of Object.entries(a.shorts)) {
      const act = G.M.action(key, S.day);
      if (!act) continue;
      const ref = G.M.prevClose(key, S.day) || G.M.close(key, S.day);
      if (act.t === 'd') {
        const pay = s.qty * ref * (1 / act.r - 1);
        a.cash -= pay;
        G.log(`${nm(key)}除息，融券要付股息 ${U.money(pay)}`);
      } else {
        s.qty = Math.round(s.qty / act.r);
        G.log(`${nm(key)}除權 / 分割：融券股數調整為 ${U.int(s.qty)} 股`);
      }
    }
    for (const o of a.orders) { const act = G.M.action(o.key, S.day); if (act && o.limit > 1e-3 && o.limit < 1e11) o.limit *= act.r; }
  }

  function marginInterest() {
    const a = G.S.acct;
    for (const p of Object.values(a.pos)) {
      if (!(p.loan > 0)) continue;
      const it = p.loan * A.rules.marginRate / 260;
      p.loan += it; a.marginInt += it;
    }
  }

  // ───────── 交易 ─────────
  // side：B 買進、S 賣出、SS 融券賣出、C 融券買回、DS 當沖先賣、DC 當沖買回
  // mode：cash 現股、margin 融資、dt 當沖（可用當沖額度）
  const SIDE_NAME = { B: '買進', S: '賣出', SS: '融券賣出', C: '融券買回', DS: '當沖先賣', DC: '當沖買回' };
  G.SIDE_NAME = SIDE_NAME;
  const buyish = (side) => side === 'B' || side === 'C' || side === 'DC';

  // 委託回報：每一筆委託（市價、限價、強制）的時間與結果
  function orderLog(e) {
    const S = G.S, a = S.acct;
    a.olog ||= [];
    const ck = G.clock();
    const rec = { id: e.id || Date.now() + Math.random(), d: G.date(), t: ck.time || '—', ...e };
    a.olog.unshift(rec);
    if (a.olog.length > 300) a.olog.length = 300;
    return rec;
  }
  function orderUpdate(id, patch) {
    const rec = (G.S.acct.olog || []).find((x) => x.id === id);
    if (rec) Object.assign(rec, patch, { t2: G.clock().time || '—', d2: G.date() });
  }

  function exec(key, side, qty, px, mode, why) {
    const S = G.S, a = S.acct, fx = G.fx(key), i = S.day, d = G.date();
    const tw = key.startsWith('TW:');
    let r;
    if (side === 'B') {
      r = A.buy(a, key, qty, px, fx, i, d, {
        loanRatio: mode === 'margin' ? A.rules.loanRatio(G.isOTC(key)) : 0,
        credit: mode === 'dt' ? G.dtCredit() : 0, why,
      });
    } else if (side === 'S') {
      const p = a.pos[key];
      // 2014 年以前不能現股當沖：今天買的要明天才能賣
      if (tw && p && !ID.dtAllowed(d) && why !== 'forced' && why !== 'offset' && qty > p.qty - A.todayQty(p, i)) {
        return { ok: false, msg: '2014 年以前還沒開放現股當沖，今天買的股票要明天才能賣（可以用融資買進＋融券賣出做資券當沖）' };
      }
      r = A.sell(a, key, qty, px, fx, i, d, why, tw && ID.dtAllowed(d) ? ID.dtTax(d) : null);
    } else if (side === 'SS') r = A.short(a, key, qty, px, i, d);
    else if (side === 'C') r = A.cover(a, key, qty, px, i, d, why);
    else if (side === 'DS') r = A.dtShort(a, key, qty, px, i, d, ID.dtTax(d));
    else if (side === 'DC') r = A.dtCover(a, key, qty, px, i, d, why);
    else r = { ok: false, msg: '未知的委託' };
    if (r.ok) { const t = a.trades.at(-1); t.tk = S.closed ? null : S.tk + (S.sec || 0) / ID.SEC; t.mk = mktOf(key); }
    return r;
  }

  // 漲停鎖死買不到、跌停鎖死賣不掉
  function lockCheck(key, side) {
    const P = ID.path(G, key);
    if (!P || P.lockAt == null || G.S.tk < P.lockAt || G.S.closed) return null;
    if (P.lockUp && buyish(side)) return '漲停鎖死，委買排隊排不到';
    if (P.lockDn && !buyish(side)) return '跌停鎖死，掛賣也賣不掉';
    return null;
  }

  G.trade = (key, side, qty, mode = 'cash') => {
    qty = Math.floor(qty);
    if (!G.isOpen(key)) return { ok: false, msg: G.S.closed ? '今天已經收盤了' : G.started(key) ? '這個盤已經收盤了' : '還沒開盤' };
    if ((mode === 'margin' || side === 'SS' || side === 'C') && !G.canMargin(key)) return { ok: false, msg: '美股不能融資融券' };
    if ((mode === 'margin' || side === 'SS') && qty % 1000) return { ok: false, msg: '融資融券只能整張（1,000 股）交易' };
    if (mode === 'dt' && !G.canDayTrade(key)) return { ok: false, msg: key.startsWith('US:') ? '美股不能用當沖額度' : '現股當沖 2014 年 1 月才開放' };
    const lock = lockCheck(key, side);
    if (lock) { orderLog({ key, side, qty, mode, kind: '市價', status: '失敗', note: lock }); return { ok: false, msg: lock }; }
    // 市價單吃五檔：買進從委賣一往上吃、賣出從委買一往下吃
    const sellQty = side === 'S' && G.holds(key) ? Math.min(qty, G.pos(key).qty) : qty;
    const f = SL.Book.fill(G, key, buyish(side), sellQty);
    if (!f.ok) { orderLog({ key, side, qty, mode, kind: '市價', status: '失敗', note: f.msg }); return { ok: false, msg: f.msg }; }
    const px = f.px;
    let r;
    if (mode === 'dt' && side === 'B' && G.dshort(key)) {
      // 當沖買進：先把先賣的部位買回來
      const cq = Math.min(qty, G.dshort(key).qty);
      r = exec(key, 'DC', cq, px, 'dt');
      if (r.ok && qty > cq) { const r2 = exec(key, 'B', qty - cq, px, 'dt'); if (r2.ok) r = { ...r2, pnl: r.pnl }; }
    } else if (mode === 'dt' && side === 'S' && !G.holds(key)) {
      if (!ID.dtShortAllowed(G.date())) return { ok: false, msg: '先賣後買 2014 年 6 月才開放' };
      const need = px * qty;
      if (need > G.dtCredit() - Object.entries(G.S.acct.dshort).reduce((s, [k, p]) => s + p.qty * G.price(k), 0)) return { ok: false, msg: '超過當沖額度' };
      r = exec(key, 'DS', qty, px, 'dt');
    } else r = exec(key, side, side === 'S' ? Math.min(qty, G.pos(key)?.qty || 0) : qty, px, mode);
    orderLog({ key, side: r.ok ? G.S.acct.trades.at(-1).side : side, qty: r.ok ? G.S.acct.trades.at(-1).qty : qty, mode, kind: '市價',
      status: r.ok ? '成交' : '失敗', fill: r.ok ? px : null, note: r.ok ? (f.levels > 1 ? `吃了 ${f.levels} 檔` : '') : r.msg });
    if (r.ok) {
      r.px = px; r.levels = f.levels;
      G.emit('trade');
      if (r.pnl != null && Math.abs(r.pnl) > G.value() * 0.05) G.log(`${r.pnl > 0 ? '獲利' : '認賠'}了結 ${nm(key)}，${r.pnl > 0 ? '賺' : '賠'} ${U.money(Math.abs(r.pnl))}`);
    }
    return r;
  };
  G.buy = (key, qty, mode) => G.trade(key, 'B', qty, mode);
  G.sell = (key, qty) => G.trade(key, 'S', qty);
  G.maxQty = (key, side, mode = 'cash') => {
    const a = G.S.acct, px = G.price(key);
    if (side === 'B') return A.maxBuy(a, key, px, G.fx(key), mode === 'margin' ? A.rules.loanRatio(G.isOTC(key)) : 0, mode === 'dt' ? G.dtCredit() : 0) + (mode === 'dt' ? G.dshort(key)?.qty || 0 : 0);
    if (side === 'S') return G.pos(key)?.qty || (mode === 'dt' && ID.dtShortAllowed(G.date()) ? Math.floor(G.dtCredit() / px) : 0);
    if (side === 'SS') return A.maxShort(a, key, px);
    if (side === 'C') return G.short(key)?.qty || 0;
    return 0;
  };
  G.maxBuy = (key) => G.maxQty(key, 'B');
  // 出清（劇情用）：現在開著的盤直接賣；今天稍晚才開的盤（例如早上就決定要賣美股）掛開盤就賣的單
  G.sellAll = (filter = () => true, ratio = 1) => {
    let n = 0;
    for (const [key, p] of Object.entries(G.S.acct.pos)) {
      if (!filter(key)) continue;
      const lot = A.rules.lot(key);
      const q = ratio >= 1 ? p.qty : (Math.floor((p.qty * ratio) / lot) * lot || Math.floor(p.qty * ratio));
      if (!(q > 0)) continue;
      if (G.isOpen(key)) { if (G.sell(key, q).ok) n++; }
      else if (!G.S.closed && G.session(key) > G.S.ph) { G.placeOrder(key, 'S', q, 1e-6, 'cash'); n++; }
    }
    return n;
  };
  G.setStops = (key, stop, take) => {
    const p = G.pos(key);
    if (!p) return;
    p.stop = stop > 0 ? stop : null;
    p.take = take > 0 ? take : null;
    G.emit('trade');
  };

  // 限價單：下一格起觸價成交，30 天有效
  G.placeOrder = (key, side, qty, limit, mode = 'cash', why) => {
    qty = Math.floor(qty);
    if (!(qty > 0) || !(limit > 0)) return { ok: false, msg: '請輸入股數與價格' };
    if ((mode === 'margin' || side === 'SS' || side === 'C') && !G.canMargin(key)) return { ok: false, msg: '美股不能融資融券' };
    if ((mode === 'margin' || side === 'SS') && qty % 1000) return { ok: false, msg: '融資融券只能整張（1,000 股）交易' };
    if (mode === 'dt' && !G.canDayTrade(key)) return { ok: false, msg: '這檔不能當沖' };
    const exp = new Date(G.date()); exp.setDate(exp.getDate() + 30);
    const o = { id: Date.now() + Math.random(), key, side, qty, limit, mode, why, at: G.stamp(), placed: G.date(), exp: exp.toISOString().slice(0, 10) };
    G.S.acct.orders.push(o);
    orderLog({ id: o.id, key, side, qty, mode, kind: why === 'forced' ? '強制' : '限價', limit: why === 'forced' ? null : limit, status: '委託中' });
    G.emit('trade');
    return { ok: true, order: o };
  };
  G.cancelOrder = (id) => {
    G.S.acct.orders = G.S.acct.orders.filter((o) => o.id !== id);
    orderUpdate(id, { status: '已取消' });
    G.emit('trade');
  };

  // 每一秒（或跳過一整格之後）：這個盤的限價單與停損停利
  // from：從上一格的第幾秒直接跳過來；沒給就是只往前一秒
  function processTick(ph, from) {
    const S = G.S, a = S.acct, tk = S.tk, sec = S.sec || 0, stamp = G.stamp();
    const opening = tk === 0 && sec === 0;
    const priceAt = (key) => {
      const P = ID.path(G, key);
      if (!P) return null;
      let prev;
      if (opening) prev = P.ref;
      else if (from != null) prev = ID.at(P, tk - 1, from);
      else prev = sec > 0 ? ID.at(P, tk, sec - 1) : ID.at(P, tk - 1, ID.SEC - 1);
      return { cur: ID.at(P, tk, sec), prev, P };
    };
    if (a.orders.length) {
      a.orders = a.orders.filter((o) => {
        if (mktOf(o.key) !== ph.mkt || o.at >= stamp || !G.M.has(o.key, S.day)) return true;
        const q = priceAt(o.key);
        if (!q) return true;
        const bi = buyish(o.side) || (o.side === 'B');
        const hit = bi ? q.cur <= o.limit : q.cur >= o.limit;
        if (!hit) return true;
        if (o.why !== 'forced' && q.P.lockAt != null && tk >= q.P.lockAt && ((q.P.lockUp && bi) || (q.P.lockDn && !bi))) return true;
        const px = opening ? q.cur : bi ? (q.prev > o.limit ? o.limit : q.cur) : (q.prev < o.limit ? o.limit : q.cur);
        let r;
        if (o.mode === 'dt' && o.side === 'B' && G.dshort(o.key)) r = exec(o.key, 'DC', Math.min(o.qty, G.dshort(o.key).qty), px, 'dt', 'limit');
        else if (o.mode === 'dt' && o.side === 'S' && !G.holds(o.key)) r = exec(o.key, 'DS', o.qty, px, 'dt', 'limit');
        else r = exec(o.key, o.side, o.side === 'S' ? Math.min(o.qty, G.pos(o.key)?.qty || 0) : o.qty, px, o.mode, o.why || 'limit');
        const what = `${SIDE_NAME[o.side]} ${nm(o.key)} ${U.int(o.qty)} 股 @ ${U.price(px)}`;
        orderUpdate(o.id, r.ok ? { status: '成交', fill: px } : { status: '失敗', note: r.msg });
        if (o.why === 'forced') { if (r.ok) { G.log(`${nm(o.key)}斷頭：${what}，損益 ${U.money(r.pnl || 0)}`); S.life.flags.liquidated = true; } }
        else if (r.ok) { U.toast(`限價單成交：${what}`, 'good'); G.log(`限價單成交：${what}`); }
        else U.toast(`限價單取消（${r.msg}）：${SIDE_NAME[o.side]} ${nm(o.key)}`, 'bad');
        return false;
      });
    }
    for (const [key, p] of Object.entries(a.pos)) {
      if (!(p.stop || p.take) || mktOf(key) !== ph.mkt || !G.M.has(key, S.day)) continue;
      const q = priceAt(key);
      if (!q) continue;
      let px = null, why = null;
      if (p.stop && q.cur <= p.stop) { px = opening || q.prev <= p.stop ? q.cur : p.stop; why = 'stop'; }
      else if (p.take && q.cur >= p.take) { px = opening || q.prev >= p.take ? q.cur : p.take; why = 'take'; }
      if (!px) continue;
      if (q.P.lockDn && q.P.lockAt != null && tk >= q.P.lockAt) continue; // 跌停鎖死賣不掉
      const r = exec(key, 'S', p.qty, px, 'cash', why);
      if (r.ok) {
        U.toast(`${why === 'stop' ? '停損' : '停利'}觸發：${nm(key)} 以 ${U.price(px)} 全數賣出`, why === 'stop' ? 'bad' : 'good');
        G.log(`${why === 'stop' ? '停損' : '停利'}賣出 ${nm(key)}，損益 ${U.money(r.pnl)}`);
      }
    }
    if (ph.mkt === 'TW' && a.fut) SL.Fut.tick(G);
  }

  // 定期定額：每月扣款日（或之後第一個交易日）在開盤買進，台股可買零股、手續費最低 1 元
  G.addPlan = (key, amount, dom) => {
    G.S.acct.plans.push({ id: Date.now() + Math.random(), key, amount, dom, since: G.date(), last: '' });
    G.log(`設定定期定額：每月 ${dom} 日買 ${U.money(amount)} 的${nm(key)}`);
    G.emit('trade');
  };
  G.removePlan = (id) => { G.S.acct.plans = G.S.acct.plans.filter((p) => p.id !== id); G.emit('trade'); };
  function runPlans(mkt) {
    const S = G.S, a = S.acct, d = G.date(), m = d.slice(0, 7), dom = +d.slice(8, 10);
    for (const p of a.plans) {
      if (mktOf(p.key) !== mkt || p.last === m || dom < p.dom || !G.M.has(p.key, S.day)) continue;
      p.last = m;
      const P = ID.path(G, p.key);
      const px = P ? P.p[0] : G.M.close(p.key, S.day), fx = G.fx(p.key);
      const qty = Math.floor(p.amount / (px * fx * (1 + A.rules.feeRate(p.key))));
      const r = qty > 0 ? A.buy(a, p.key, qty, px, fx, S.day, d, { minFee: p.key.startsWith('US:') ? 0 : 1, why: 'dca' }) : { ok: false, msg: '金額不足一股' };
      if (r.ok) { const t = a.trades.at(-1); t.tk = 0; t.mk = mkt; }
      else U.toast(`定期定額扣款失敗（${r.msg}）：${nm(p.key)}`, 'bad');
    }
  }

  // ───────── 台股收盤結算 ─────────
  function twSettle() {
    const S = G.S, a = S.acct, i = S.day, d = G.date();
    const close = (key) => G.M.close(key, i);
    // 1. 資券當沖：今天融資買進、又融券賣出同一檔 → 收盤自動相抵
    for (const [key, s] of Object.entries(a.shorts)) {
      const p = a.pos[key];
      if (!p || !(p.loan > 0) || s.open !== d) continue;
      const q = Math.min(A.todayQty(p, i), s.qty);
      if (!(q > 0)) continue;
      const r1 = exec(key, 'S', q, close(key), 'cash', 'offset');
      const r2 = exec(key, 'C', q, close(key), 'cash', 'offset');
      if (r1.ok && r2.ok) G.log(`資券當沖 ${nm(key)} ${U.int(q)} 股，損益 ${U.money(r1.pnl + r2.pnl)}`);
    }
    // 2. 當沖先賣沒買回 → 券商以收盤價強制買回，另收 1% 違約處理費
    for (const [key, s] of Object.entries(a.dshort)) {
      const px = close(key), gross = px * s.qty;
      const r = exec(key, 'DC', s.qty, px, 'dt', 'forced');
      const fine = Math.round(gross * 0.01);
      a.cash -= fine;
      S.life.rep = U.clamp(S.life.rep - 3, 0, 100);
      if (r.ok) { G.log(`${nm(key)}先賣後沒買回，券商以收盤價強制回補，損益 ${U.money(r.pnl)}，另罰 ${U.money(fine)}`); U.toast(`${nm(key)}沒買回，被強制回補`, 'bad'); }
    }
    // 3. 違約交割：今天買了台股、收盤時現金不夠交割 → 券商處分股票（今天買的先賣）＋ 7% 違約金
    //    只算今天買股票造成的缺口；房貸等生活開銷造成的負現金是「透支」，由 Life.monthly 收利息
    const boughtToday = a.trades.filter((t) => t.i === i && t.side === 'B' && t.key.startsWith('TW:') && t.why !== 'dca' && t.why !== 'ipo')
      .reduce((s, t) => s + t.amt, 0);
    if (a.cash < -1 && boughtToday > 0) {
      const short = Math.min(-a.cash, boughtToday);
      const overdraft = -a.cash - short; // 原本就透支的部分，不算違約
      const fine = Math.round(short * 0.07);
      a.cash -= fine;
      const keys = Object.keys(a.pos).filter((k) => k.startsWith('TW:'))
        .sort((x, y) => A.todayQty(a.pos[y], i) - A.todayQty(a.pos[x], i));
      for (const key of keys) {
        if (a.cash >= -overdraft) break;
        exec(key, 'S', a.pos[key].qty, close(key), 'cash', 'forced');
      }
      S.life.flags.defaulted = true;
      S.life.rep = U.clamp(S.life.rep - 15, 0, 100);
      S.life.stress = U.clamp(S.life.stress + 25, 0, 100);
      G.log(`違約交割：差 ${U.money(short)}，股票被券商處分，另付違約金 ${U.money(fine)}`);
      G.queue.push({
        id: `default_${i}`, dynamic: true, title: '違約交割',
        lines: [
          ['narr', `收盤後，營業員的電話響了。你的帳戶差了 ${U.money(short)} 交割款。`],
          ['narr', `券商依規定處分了你的股票，並收取 ${U.money(fine)} 違約金。你的名字被通報到集保，以後開戶會很麻煩。`],
          G.rel('chen') > 0 ? ['chen', '（想起陳老師的話）當沖的錢，從來都不是你的錢。'] : null,
        ].filter(Boolean),
        fx: {},
      });
    }
  }

  // ───────── 融資融券追繳（每天收盤後） ─────────
  function marginCalls() {
    const S = G.S, a = S.acct;
    S.mc ||= {};
    for (const [key, p] of Object.entries(a.pos)) {
      if (!(p.loan > 0) || !G.M.has(key, S.day) || S.mc[key] === S.day) continue;
      const ratio = A.longRatio(p, G.price(key));
      if (ratio < A.rules.callLine) { S.mc[key] = S.day; G.queue.push(callEvent(key, 'long', ratio)); }
    }
    for (const [key, s] of Object.entries(a.shorts)) {
      if (!G.M.has(key, S.day) || S.mc['s' + key] === S.day) continue;
      const ratio = A.shortRatio(s, G.price(key));
      if (ratio < A.rules.callLine) { S.mc['s' + key] = S.day; G.queue.push(callEvent(key, 'short', ratio)); }
    }
  }

  function callEvent(key, kind, ratio) {
    const a = G.S.acct, px = G.price(key);
    let need;
    if (kind === 'long') { const p = a.pos[key]; need = Math.ceil(p.loan - (p.qty * px) / A.rules.restoreLine); }
    else { const s = a.shorts[key]; need = Math.ceil(A.rules.restoreLine * s.qty * px - s.proceeds - s.deposit); }
    const what = kind === 'long' ? '融資' : '融券';
    return {
      id: `mc_${key}_${G.S.day}`, dynamic: true, title: '追繳令',
      lines: [
        ['narr', `營業員的電話響了。${nm(key)}的${what}維持率只剩 ${Math.round(ratio * 100)}%，跌破 130% 的追繳線。`],
        ['narr', `要補繳 ${U.money(need)} 才能把維持率拉回 166%。不補的話，明天一開盤就會被斷頭。`],
        G.rel('chen') > 0 ? ['chen', '（想起陳老師的話）借來的錢，最先被拿走的是你的睡眠，最後被拿走的是你的本金。'] : null,
      ].filter(Boolean),
      choices: [
        { t: `補繳 ${U.money(need)}`, req: (g) => g.spendable() >= need, reqText: '現金不夠',
          fx: (g) => {
            if (kind === 'long') { a.pos[key].loan -= need; a.cash -= need; }
            else { a.shorts[key].deposit += need; a.cash -= need; }
            g.log(`${nm(key)}${what}追繳，補了 ${U.money(need)}`);
            return { stress: 12 };
          } },
        { t: '不補了，明天開盤讓它斷頭', fx: () => {
          // 掛一張「開盤就成交」的強制單
          if (kind === 'long') G.placeOrder(key, 'S', a.pos[key].qty, 1e-6, 'cash', 'forced');
          else G.placeOrder(key, 'C', a.shorts[key].qty, 1e12, 'cash', 'forced');
          return { stress: 6 };
        } },
      ],
    };
  }

  // ───────── 壓力、新聞、股王 ─────────
  function updateStress(r) {
    const L = G.S.life;
    const v = Math.max(1, G.value());
    const expo = G.invested() / v;
    let ds = expo < 0.2 ? -0.8 : -0.4;
    ds += r < 0 ? -r * 100 * 1.2 : -r * 100 * 0.6;
    const dd = 1 - G.S.acct.nav / G.S.acct.navPeak;
    if (dd > 0.1) ds += (dd - 0.1) * 3;
    if (expo > 1.2) ds += (expo - 1.2) * 0.5; // 槓桿開太大會睡不著
    if (G.flag('married') && G.rel('wen') >= 3) ds -= 0.15;
    L.stress = U.clamp(L.stress + ds, 0, 100);
  }

  // 股王：可交易台股裡股價最高的那檔。
  // 新股王要比現任貴 3% 以上、連續 5 天，才算易主（避免兩檔價格接近時天天換）
  function trackKing() {
    const S = G.S;
    const real = (key) => G.M.close(key, S.day) / G.M.k(key); // 盲測模式也用真實價格比
    let best = null, bp = 0;
    for (const key of SL.UNIVERSE) {
      if (!key.startsWith('TW:') || SL.STOCKS[key]?.etf || !G.M.listed(key, S.day)) continue;
      const p = real(key);
      if (p > bp) { bp = p; best = key; }
    }
    if (!best) return;
    const clear = !S.king || bp > real(S.king) * 1.03;
    if (best === S.king || !clear) { S.kingCand = null; return; }
    if (S.kingCand?.key === best) S.kingCand.n++; else S.kingCand = { key: best, n: 1 };
    if (S.kingCand.n >= 5 || !S.king) {
      const first = !S.king;
      S.king = best; S.kingCand = null;
      if (!first) G.pushNews(`${nm(best)}股價超越${nm(S.kingPrev || best)}，成為行情表上的新「股王」`, 'story');
      S.kingPrev = best;
    }
  }

  function autoNews() {
    trackKing();
    const i = G.S.day;
    let n = 0;
    // 大盤與自己的持股優先上新聞
    const held = [...Object.keys(G.S.acct.pos), ...Object.keys(G.S.acct.shorts)];
    for (const key of [...G.indices(), ...held, ...G.universe().filter((k) => !held.includes(k))]) {
      if (n >= 3 || !G.M.has(key, i)) continue;
      const c = G.M.change(key, i);
      const isIdx = SL.STOCKS[key]?.index;
      const tw = key.startsWith('TW:');
      const lim = ID.limitPct(G.date()) - 0.005;
      if (isIdx) {
        if (c <= -0.03) { G.pushNews(`${nm(key)}重挫 ${U.pct(c)}，市場一片恐慌`, 'down'); n++; }
        else if (c >= 0.03) { G.pushNews(`${nm(key)}大漲 ${U.pct(c)}，資金全面回籠`, 'up'); n++; }
      } else if (tw && c >= lim) { G.pushNews(`${nm(key)}強勢漲停 ${U.pct(c)}，買盤排隊`, 'up'); n++; }
      else if (tw && c <= -lim) { G.pushNews(`${nm(key)}跌停鎖死 ${U.pct(c)}，賣壓沉重`, 'down'); n++; }
      else if (!tw && Math.abs(c) >= 0.1) { G.pushNews(`${nm(key)}${c > 0 ? '飆漲' : '崩跌'} ${U.pct(c)}`, c > 0 ? 'up' : 'down'); n++; }
    }
  }

  G.checkEvents = () => { if (!G.S.challenge) for (const ev of SL.Story.due(G)) G.queue.push(ev); };

  // ───────── 年度結算 ─────────
  G.score = (ret, bench) => 0.5 * ret + 0.5 * (ret - bench);
  G.grade = (s) => (s >= 0.3 ? 'S' : s >= 0.1 ? 'A' : s >= 0 ? 'B' : s >= -0.1 ? 'C' : 'D');
  const MULT = { S: 2.5, A: 1.6, B: 1, C: 0.7, D: 0.4 };
  const REP = { S: 6, A: 3, B: 1, C: -1, D: -3 };
  const ETF0050 = 'TW:0050';

  function closeYear() {
    const S = G.S, L = S.life, a = S.acct;
    const y = S.ys.y;
    const ret = a.nav / S.ys.nav - 1;
    const tw = G.M.ret(TW_IDX, S.ys.i, S.day);
    const us = G.M.ret(US_IDX, S.ys.i, S.day);
    const etf = G.M.listed(ETF0050, S.ys.i) ? G.M.ret(ETF0050, S.ys.i, S.day) : null;
    const kai = SL.Rival.closeYear(G, y);
    const grade = G.grade(G.score(ret, tw));
    L.rep = U.clamp(L.rep + REP[grade], 0, 100);
    const c = G.career();
    // 年終獎金：職位基數 × 績效 × 名聲
    const bonus = Math.round(c.bonus * MULT[grade] * (0.7 + L.rep / 100 * 0.6));
    if (bonus) { a.cash += bonus; a.deposits += bonus; }
    const dt = a.trades.filter((t) => t.dt && t.date.startsWith(String(y)) && t.pnl != null);
    const rec = {
      y, ret, tw, us, etf, kai, grade, bonus, title: c.title, age: SL.TIME.age0 + (y - 2000),
      value: Math.round(G.value()), wealth: Math.round(G.wealth()), rep: Math.round(L.rep), stress: Math.round(L.stress),
      interest: Math.round(a.interest - (S.ys.interest || 0)), divs: Math.round(a.divs - (S.ys.divs || 0)),
      dtN: dt.length, dtPnl: Math.round(dt.reduce((s, t) => s + t.pnl, 0)),
    };
    L.years.push(rec);
    S.ys = { nav: a.nav, i: S.day, d: G.date(), y: y + 1, interest: a.interest, divs: a.divs };
    SL.Achieve.onYear(G, rec);
    if (!S.challenge) {
      G.log(`${G.yearLabel(y)}結算：報酬 ${U.pct(ret, 1)}（大盤 ${U.pct(tw, 1)}），評等 ${grade}${bonus ? `，年終 ${U.money(bonus)}` : ''}`);
      G.queue.push({ review: rec });
    }
  }

  // 請教陳老師：偷看未來 20 個交易日，有一定機率看錯
  G.research = (key) => {
    const S = G.S;
    if (S.researchCD > 0) return null;
    S.researchCD = 10;
    S.life.stress = U.clamp(S.life.stress + 2, 0, 100);
    const j = G.M.ahead(key, S.day, 20);
    const f = G.M.ret(key, S.day, j);
    const truth = f > 0.06 ? 'up' : f < -0.06 ? 'down' : 'flat';
    const acc = Math.min(0.85, 0.6 + G.rel('chen') * 0.04);
    const rnd = U.rng(S.seed + S.day * 31 + key.length)();
    let call = truth;
    if (rnd > acc) call = ['up', 'down', 'flat'].filter((x) => x !== truth)[rnd > (1 + acc) / 2 ? 0 : 1];
    const n = nm(key);
    const say = {
      up: [`${n}啊……籌碼在沉澱，量縮價穩，我看接下來一個月有機會往上走。`, `${n}最近有大戶在默默吃貨，短線偏多。`],
      down: [`${n}？漲多了，基本面跟不上股價，我會先保守一點。`, `${n}主力在出貨，量價背離，小心點。`],
      flat: [`${n}我看不出方向，大概就是盤整，不用急。`, `${n}多空拉鋸，等它自己表態再說。`],
    }[call];
    G.log(`請教陳老師對 ${n} 的看法`);
    return { call, text: say[Math.floor(rnd * 2)], acc };
  };

  G.toggleWatch = (key) => {
    const w = G.S.watch;
    const i = w.indexOf(key);
    if (i >= 0) w.splice(i, 1); else w.push(key);
    G.emit('trade');
  };

  // ───────── 存讀檔（三個人生欄位 + 一個挑戰欄位） ─────────
  // 舊版只有一個存檔，搬到欄位 1
  (() => {
    const old = U.store.get('stocklife.save.v2');
    if (old && !U.store.get(SLOT_KEY('1'))) { U.store.set(SLOT_KEY('1'), old); U.store.del('stocklife.save.v2'); }
  })();

  G.save = () => {
    if (!G.S || G.busy) return;
    G.S.date = G.date();
    if (!U.store.set(SLOT_KEY(G.slot), G.S)) U.toast('存檔失敗：瀏覽器儲存空間不足', 'bad');
  };
  G.slotInfo = (slot) => {
    const S = U.store.get(SLOT_KEY(slot));
    if (!S) return null;
    const y = S.life?.years?.at(-1);
    return { slot, name: S.life.name, mode: S.mode, date: S.date, challenge: S.challenge?.id, wealth: y?.wealth, age: S.date ? SL.TIME.age0 + (+S.date.slice(0, 4) - 2000) : null };
  };
  G.hasSave = () => ['1', '2', '3', 'c'].some((s) => !!U.store.get(SLOT_KEY(s)));
  G.load = async (slot = G.slot) => {
    const S = U.store.get(SLOT_KEY(slot));
    if (!S) return false;
    G.slot = slot;
    await attach(S);
    if (S.rival?.v !== 2) SL.Rival.migrate(G);
    SL.Ext.attach(G); SL.Side.attach(G); SL.Media.attach(G); SL.Lend.attach(G); SL.Plan.attach(G);
    G.emit('start');
    G.emit('day');
    return true;
  };
  G.wipe = (slot = G.slot) => U.store.del(SLOT_KEY(slot));
  // 搬移存檔用：讀出 / 寫入整個欄位的原始資料
  G.rawSlot = (slot) => U.store.get(SLOT_KEY(slot));
  G.putSlot = (slot, S) => U.store.set(SLOT_KEY(slot), S);

  return G;
})();
