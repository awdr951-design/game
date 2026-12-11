// 副業：新股抽籤、股東會紀念品、代操客戶。狀態在 G.S.side；挑戰模式不啟用。
//
// 新股抽籤：資料裡在開局之後才開始有行情的台股，當作那天掛牌（同一天一次冒出很多檔的是資料起點，不算）。
//   承銷價是推估的：首日收盤 ÷（1 ＋ 蜜月溢價），溢價每局隨機（15% 機率破發）。溢價越高、中籤率越低。
//   掛牌前 7 天公告、前 4 天截止、前 3 天抽籤；申購要付 20 元手續費並預扣價款，沒中就退款，中籤另收 50 元。
// 股東會紀念品：每家公司每年隨機決定送什麼（約一半不送）、最後過戶日在 3 月下旬到 4 月下旬。
//   最後過戶日收盤時持有 1 股以上就能領，大約 75 天後拿到。紀念品是遊戲設定，不是真實資料。
// 代操：名聲夠高之後，親友會把錢交給你操作；客戶的錢跟著你帳戶的每日報酬漲跌。
//   每月收管理費、每年底收超額獲利分紅；虧太多客戶會解約，甚至提告。私下代操也有被檢舉的風險。
SL.Side = (() => {
  const U = SL.util, A = SL.Account;
  const TW_IDX = 'TW:^TWII';
  const r1000 = (x) => Math.round(x / 1000) * 1000;
  const r10k = (x) => Math.round(x / 10000) * 10000;
  function hash(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
  const on = (g) => !g.S.challenge;
  // 本地日期 → YYYY-MM-DD（不能用 toISOString，會被時區換成前一天）
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  function state(g) {
    const S = g.S;
    S.side ||= {};
    const X = S.side;
    X.opt ||= { ipo: true, gift: true, cli: true };
    X.ipo ||= { seen: {}, apps: [], n: 0, won: 0, gain: 0, best: 0 };
    X.gift ||= { y: 0, tab: [], tp: 0, pend: [], got: {}, log: [], sets: {}, sold: 0 };
    X.cli ||= { list: [], next: S.day + 120, fees: 0, hist: [], nav: S.acct.nav, peak: 0, sued: 0 };
    return X;
  }

  // ───────── 新股抽籤 ─────────
  let ipoCache = null;
  function ipoList(g) {
    if (ipoCache?.data === g.data) return ipoCache.list;
    const M = g.M, cnt = {};
    const keys = SL.UNIVERSE.filter((k) => k.startsWith('TW:') && !SL.STOCKS[k]?.etf && !SL.STOCKS[k]?.index && M.s(k));
    for (const k of keys) { const s = M.s(k).s; cnt[s] = (cnt[s] || 0) + 1; }
    const list = keys.filter((k) => { const s = M.s(k).s; return cnt[s] <= 2 && M.has(k, s); })
      .map((k) => ({ key: k, s: M.s(k).s })).sort((a, b) => a.s - b.s);
    ipoCache = { data: g.data, list };
    return list;
  }
  function ipoTerms(g, x) {
    const rnd = U.rng(g.S.seed ^ hash(x.key) ^ 0x1b0);
    const first = g.M.close(x.key, x.s);
    const prem0 = rnd() < 0.15 ? -0.02 - rnd() * 0.1 : 0.03 + 0.6 * Math.pow(rnd(), 2);
    let px = first / (1 + prem0);
    const tk = SL.Book.tickOf(x.key, px);
    px = Math.max(tk, Math.round(px / tk) * tk);
    const prem = first / px - 1;
    const rate = U.clamp(0.18 * Math.exp(-Math.max(0, prem) * 5), 0.008, 0.25);
    const hint = prem + (rnd() - 0.5) * 0.2;
    return { px: +px.toFixed(2), rate, hint, win: rnd() < rate };
  }
  const heat = (h) => (h > 0.4 ? '超熱門，大家都在搶' : h > 0.18 ? '熱門，蜜月行情可期' : h > 0.04 ? '普通' : '冷門，有人擔心破發');

  function ipoMorning(g) {
    const S = g.S, X = state(g), I = X.ipo, a = S.acct;
    // 掛牌日：中籤的股票撥入
    for (const ap of I.apps) {
      if (ap.st !== 'won' || S.day < ap.s) continue;
      const cost = ap.px * 1000;
      a.pend = Math.max(0, (a.pend || 0) - cost);
      const p = (a.pos[ap.key] ||= { qty: 0, cost: 0, loan: 0, open: g.date() });
      p.qty += 1000; p.cost += cost;
      a.trades.push({ i: S.day, date: g.date(), key: ap.key, side: 'B', qty: 1000, px: ap.px, amt: Math.round(cost), why: 'ipo' });
      ap.st = 'listed';
      U.toast(`中籤的 ${g.nm(ap.key)} 今天掛牌，1 張已撥入帳戶`, 'good');
    }
    // 新的抽籤公告
    for (const x of ipoList(g)) {
      if (x.s > S.day + 7) break;
      if (I.seen[x.key] || S.day < x.s - 7 || S.day > x.s - 4 || x.s <= g.i0 + 7) continue;
      I.seen[x.key] = 1;
      const t = ipoTerms(g, x);
      const ap = { key: x.key, s: x.s, px: t.px, rate: t.rate, hint: t.hint, win: t.win, dd: x.s - 4, st: 'open' };
      I.apps.push(ap);
      // 熱門的才跳通知，其他的上新聞、到「副業」分頁申購
      if (X.opt.ipo && ap.hint > 0.15) g.queue.push(ipoEvent(g, ap));
      else g.pushNews(`【抽籤】${g.nm(ap.key)}開放公開申購，承銷價 ${U.price(ap.px)}（${heat(ap.hint)}），到「副業」分頁申購`, 'story');
    }
    if (I.apps.length > 60) I.apps = I.apps.filter((ap) => !['lost', 'skip', 'done'].includes(ap.st) || ap.s > S.day - 400).slice(-60);
  }
  function ipoEvent(g, ap) {
    const cost = ap.px * 1000, otc = g.M.s(ap.key)?.ex === 'TWO';
    return {
      id: `ipo_${ap.key}`, dynamic: true, title: '新股抽籤',
      lines: [['narr', `{S:${ap.key}}即將${otc ? '上櫃' : '上市'}，公開申購抽籤：承銷價 ${U.price(ap.px)} 元，一張 ${U.money(cost)}。`],
        ['narr', `市場風評：${heat(ap.hint)}。預估中籤率約 ${U.pct(ap.rate, ap.rate < 0.01 ? 1 : 0, false)}。`],
        ['narr', '<small>申購要付 20 元手續費，並預扣價款；沒抽中會退款。也可以到「副業」分頁再申購。</small>']],
      choices: [
        { t: `申購（預扣 ${U.money(cost + 20)}）`, req: (gg) => gg.spendable() >= cost + 20, reqText: '現金不足',
          fx: (gg) => { apply(gg, ap); return {}; } },
        { t: '不抽', fx: {} },
      ],
    };
  }
  function apply(g, ap) {
    const a = g.S.acct, cost = ap.px * 1000;
    if (ap.st !== 'open' || g.S.day > ap.dd) return { ok: false, msg: '申購已截止' };
    if (a.cash < cost + 20) return { ok: false, msg: '現金不足' };
    a.cash -= cost + 20; a.fees += 20; a.pend = (a.pend || 0) + cost;
    ap.st = 'applied';
    state(g).ipo.n++;
    U.toast(`已申購 ${g.nm(ap.key)}，${g.shortDate(g.date(ap.s - 3))} 抽籤`);
    g.emit('trade');
    return { ok: true };
  }
  function ipoEndDay(g) {
    const S = g.S, I = state(g).ipo, a = S.acct;
    for (const ap of I.apps) {
      if (ap.st === 'open' && S.day > ap.dd) ap.st = 'skip';
      if (ap.st === 'applied' && S.day >= ap.s - 3) {
        const cost = ap.px * 1000;
        if (ap.win) {
          ap.st = 'won'; I.won++;
          a.cash -= 50; a.fees += 50;
          g.pushNews(`【抽籤】恭喜！你抽中了 ${g.nm(ap.key)}，承銷價 ${U.price(ap.px)}`, 'up');
          g.log(`新股抽籤中籤：${g.nm(ap.key)}，承銷價 ${U.price(ap.px)}`);
          U.toast(`🎉 抽中 ${g.nm(ap.key)}！`, 'good');
          S.life.stress = U.clamp(S.life.stress - 3, 0, 100);
        } else {
          ap.st = 'lost';
          a.cash += cost; a.pend = Math.max(0, (a.pend || 0) - cost);
        }
      }
      if (ap.st === 'listed' && S.day >= ap.s) {
        ap.first = g.M.close(ap.key, ap.s);
        ap.gain = Math.round((ap.first - ap.px) * 1000);
        I.gain += ap.gain; I.best = Math.max(I.best, ap.gain);
        ap.st = 'done';
        g.pushNews(`【抽籤】${g.nm(ap.key)}首日收 ${U.price(ap.first)}，承銷價 ${U.price(ap.px)}，中籤一張${ap.gain >= 0 ? '賺' : '賠'} ${U.money(Math.abs(ap.gain))}`, ap.gain >= 0 ? 'up' : 'down');
      }
    }
  }

  // ───────── 股東會紀念品 ─────────
  const CATS = { daily: '生活日用', kitchen: '廚房餐具', carry: '隨身小物', tech: '3C 周邊', food: '吃的喝的', rare: '珍藏款' };
  const GIFTS = [
    ['towel', '毛巾', 'daily', 0, 30], ['bath', '浴巾', 'daily', 1, 120], ['soap', '香皂禮盒', 'daily', 0, 60], ['detergent', '洗衣精', 'daily', 0, 80],
    ['tissue', '衛生紙', 'daily', 0, 50], ['brush', '牙刷組', 'daily', 0, 40], ['box', '保鮮盒', 'kitchen', 0, 80], ['cutlery', '不鏽鋼餐具組', 'kitchen', 1, 100],
    ['bowl', '陶瓷碗', 'kitchen', 0, 60], ['pan', '平底鍋', 'kitchen', 1, 300], ['knife', '刀具組', 'kitchen', 2, 500], ['lunch', '保溫便當盒', 'kitchen', 1, 200],
    ['bag', '環保購物袋', 'carry', 0, 20], ['umb', '摺疊傘', 'carry', 0, 100], ['coat', '輕便雨衣', 'carry', 0, 30], ['keyring', '鑰匙圈', 'carry', 0, 20],
    ['card', '悠遊卡套', 'carry', 0, 30], ['hat', '遮陽帽', 'carry', 1, 60], ['usb', 'USB 隨身碟', 'tech', 0, 80], ['power', '行動電源', 'tech', 2, 400],
    ['speaker', '藍牙喇叭', 'tech', 2, 500], ['stand', '手機支架', 'tech', 0, 40], ['cable', '充電線', 'tech', 0, 50], ['lamp', 'LED 檯燈', 'tech', 1, 250],
    ['rice', '一包米', 'food', 0, 60], ['noodle', '泡麵組', 'food', 0, 80], ['soy', '醬油禮盒', 'food', 1, 150], ['coffee', '咖啡禮盒', 'food', 1, 200],
    ['cookie', '餅乾禮盒', 'food', 0, 100], ['oil', '橄欖油', 'food', 1, 180], ['cup', '精緻保溫杯', 'rare', 2, 400], ['medal', '紀念銀章', 'rare', 2, 800],
    ['figure', '吉祥物公仔', 'rare', 2, 600], ['mug', '限量馬克杯', 'rare', 2, 300], ['massage', '按摩器', 'rare', 2, 900], ['luggage', '登機箱', 'rare', 2, 1500],
  ].map(([id, n, c, r, v]) => ({ id, n, c, r, v }));
  const GIFT = Object.fromEntries(GIFTS.map((x) => [x.id, x]));
  const RW = [10, 4, 1];

  function giftOf(key, y) {
    const rnd = U.rng(hash(key) ^ Math.imul(y, 2654435761));
    if (rnd() < 0.45) return null;
    const tot = GIFTS.reduce((s, x) => s + RW[x.r], 0);
    let r = rnd() * tot, item = GIFTS[0];
    for (const x of GIFTS) { r -= RW[x.r]; if (r <= 0) { item = x; break; } }
    const off = Math.floor(rnd() * 36); // 3/20 起算 0～35 天
    const d = new Date(`${y}-03-20T00:00:00`); d.setDate(d.getDate() + off);
    return { item: item.id, date: ymd(d) };
  }
  function giftSeason(g) {
    const S = g.S, X = state(g), Gf = X.gift, y = g.year();
    if (Gf.y === y || g.date() < `${y}-03-01`) return;
    Gf.y = y; Gf.tp = 0;
    const tab = [];
    for (const key of SL.UNIVERSE) {
      if (!key.startsWith('TW:') || SL.STOCKS[key]?.etf || SL.STOCKS[key]?.index || !g.M.listed(key, S.day)) continue;
      const x = giftOf(key, y);
      if (!x) continue;
      let i = g.idxOf(x.date);
      while (i < g.data.dates.length - 1 && !g.M.has(TW_IDX, i)) i++;
      tab.push({ key, item: x.item, td: i });
    }
    Gf.tab = tab.sort((a, b) => a.td - b.td);
    if (!X.opt.gift || !tab.length) return;
    const hot = [...tab].sort((a, b) => GIFT[b.item].r - GIFT[a.item].r || hash(a.key + y) - hash(b.key + y)).slice(0, 4);
    g.queue.push({
      id: `gift_${y}`, dynamic: true, title: '紀念品季',
      lines: [['aunt', '少年耶！今年股東會紀念品出來了，我整理好了，你看看！'],
        ...hot.map((x) => ['narr', `・{S:${x.key}}：${GIFT[x.item].n}（最後過戶日 ${g.shortDate(g.date(x.td))}${S.mode === 'hidden' ? '' : '/' + g.date(x.td).slice(8)}）`]),
        ['narr', '<small>最後過戶日收盤時持有 1 股就能領。完整清單在「副業」分頁。</small>']],
      choices: [
        { t: '把這幾檔加入自選', fx: (gg) => { for (const x of hot) if (!gg.S.watch.includes(x.key)) gg.S.watch.push(x.key); return {}; } },
        { t: '知道了', fx: {} },
      ],
    });
  }
  function giftEndDay(g) {
    const S = g.S, Gf = state(g).gift;
    while (Gf.tp < Gf.tab.length && Gf.tab[Gf.tp].td <= S.day) {
      const x = Gf.tab[Gf.tp++];
      // 借出中的股數領不到
      if ((S.acct.pos[x.key]?.qty || 0) - (SL.Lend ? SL.Lend.lentOut(g, x.key) : 0) >= 1) {
        const d = new Date(g.date(x.td) + 'T00:00:00'); d.setDate(d.getDate() + 75);
        Gf.pend.push({ key: x.key, item: x.item, arrive: ymd(d), y: Gf.y });
      }
    }
    const due = Gf.pend.filter((p) => p.arrive <= g.date());
    if (!due.length) return;
    Gf.pend = Gf.pend.filter((p) => p.arrive > g.date());
    for (const p of due) {
      const it = GIFT[p.item];
      Gf.got[p.item] = (Gf.got[p.item] || 0) + 1;
      Gf.log.unshift({ d: g.date(), key: p.key, item: p.item });
      S.life.stress = U.clamp(S.life.stress - (it.r === 2 ? 2 : 0.5), 0, 100);
      U.toast(`📦 收到 ${g.nm(p.key)} 的股東會紀念品：${it.n}`, 'good');
      if (it.r === 2) g.log(`收到 ${g.nm(p.key)} 的股東會紀念品：${it.n}（珍藏款）`);
      const c = it.c;
      if (!Gf.sets[c] && GIFTS.filter((x) => x.c === c).every((x) => Gf.got[x.id])) {
        Gf.sets[c] = g.date();
        S.life.stress = U.clamp(S.life.stress - 8, 0, 100);
        g.log(`集滿一整類股東會紀念品：${CATS[c]}`);
        U.toast(`🎁 集滿「${CATS[c]}」全套紀念品！`, 'good');
      }
    }
    if (Gf.log.length > 40) Gf.log.length = 40;
  }
  // 重複的紀念品賣給收購的阿伯
  function sellDup(g) {
    const Gf = state(g).gift;
    let sum = 0, n = 0;
    for (const [id, c] of Object.entries(Gf.got)) if (c > 1) { sum += (c - 1) * GIFT[id].v; n += c - 1; Gf.got[id] = 1; }
    if (!n) return U.toast('沒有重複的紀念品');
    g.addMoney(sum); Gf.sold += sum;
    U.toast(`把 ${n} 件重複的紀念品賣給收購的阿伯，拿到 ${U.money(sum)}`, 'good');
    g.emit('trade');
  }

  // ───────── 代操 ─────────
  const WHO = [
    { n: '大學同學小賴', base: 80e4, line: '我的錢放銀行一年才幾千塊利息，你幫我顧好不好？' },
    { n: '隔壁王媽媽', base: 150e4, line: '我兒子說你很會做股票，這是我的老本，你幫我看著。' },
    { n: '表哥', base: 100e4, line: '欸，大家都是自己人，這筆錢你幫我操，賺了分你。' },
    { n: '客戶陳董', base: 800e4, line: '年輕人，你去年的績效我看了。這筆錢交給你，別讓我失望。' },
    { n: '牙醫林醫師', base: 400e4, line: '我每天看診沒空看盤，聽朋友說你操作很穩。' },
    { n: '竹科工程師小吳', base: 300e4, line: '我的員工分紅股賣掉了，自己操怕又被洗出去，交給你吧。' },
    { n: '退休的張老師', base: 200e4, line: '我退休金不多，只要比定存好一點就好，千萬別賠太多。' },
  ];
  function cliOffer(g) {
    const S = g.S, L = S.life, C = state(g).cli;
    const rnd = U.rng(S.seed ^ (S.day * 9973) ^ 0xc11);
    const used = new Set(C.list.map((c) => c.n));
    const pool = WHO.filter((w) => !used.has(w.n) && (w.base < 500e4 || L.rep >= 65));
    if (!pool.length) return null;
    const w = pool[Math.floor(rnd() * pool.length)];
    const last = L.years.at(-1);
    const perf = last ? U.clamp(last.ret, -0.3, 1) : 0;
    const amt = r10k(w.base * (0.6 + rnd() * 0.8) * (0.5 + L.rep / 100) * (1 + Math.max(0, perf)));
    const brag = last ? `聽說你${g.yearLabel(last.y)}賺了 ${U.pct(last.ret, 1)}。` : '';
    const add = (mf, pf) => (gg) => {
      C.list.push({ id: `${S.day}_${w.n}`, n: w.n, amt0: amt, v: amt, hwm: amt, peak: amt, d: gg.date(), mf, pf, add: false });
      gg.log(`開始幫${w.n}代操 ${U.money(amt)}`);
      return { stress: 4 };
    };
    return {
      id: `cli_${S.day}`, dynamic: true, title: '代操邀約',
      lines: [['narr', `${w.n}找上你。${brag}`], ['narr', `「${w.line}」`],
        ['narr', `對方想交給你 ${U.money(amt)}。客戶的錢會跟著你帳戶每天的報酬一起漲跌。`],
        ['narr', '<small>私下幫人操作股票其實是違法的灰色地帶：賺錢大家開心，賠錢可能被告，也可能被檢舉。</small>']],
      choices: [
        { t: '接（管理費每年 1%＋超額獲利分紅 20%）', fx: add(0.01, 0.2) },
        { t: '接（不收管理費，只收分紅 30%）', fx: add(0, 0.3) },
        { t: '婉拒', fx: { rep: 1 } },
      ],
    };
  }
  function cliDaily(g) {
    const S = g.S, C = state(g).cli;
    const f = C.nav > 0 ? S.acct.nav / C.nav : 1;
    C.nav = S.acct.nav;
    let aum = 0;
    for (const c of C.list) { c.v *= f; c.peak = Math.max(c.peak, c.v); aum += c.v; }
    C.peak = Math.max(C.peak, aum);
  }
  function drop(g, c, why) {
    const C = state(g).cli;
    C.list = C.list.filter((x) => x !== c);
    C.hist.unshift({ n: c.n, d0: c.d, d1: g.date(), amt0: c.amt0, v: Math.round(c.v), why });
    if (C.hist.length > 20) C.hist.length = 20;
  }
  function cliMonth(g, yearEnd) {
    const S = g.S, C = state(g).cli;
    if (!C.list.length) return;
    let fee = 0;
    const rnd = U.rng(S.seed ^ (S.day * 7717) ^ 0xfee);
    for (const c of [...C.list]) {
      const m = (c.v * c.mf) / 12;
      c.v -= m; fee += m;
      if (yearEnd && c.v > c.hwm) { const p = (c.v - c.hwm) * c.pf; c.v -= p; fee += p; c.hwm = c.v; }
      const r = c.v / c.amt0 - 1;
      if (r > 0.25 && !c.add && rnd() < 0.15) {
        const add = r10k(c.amt0 * 0.5);
        c.v += add; c.amt0 += add; c.hwm += add; c.add = true;
        g.log(`${c.n}對績效很滿意，加碼 ${U.money(add)}`);
        U.toast(`${c.n}加碼 ${U.money(add)} 給你操作`, 'good');
      } else if (r < -0.35 && rnd() < 0.4 && !g.queue.length) {
        g.queue.push(sueEvent(g, c));
        drop(g, c, '提告');
      } else if ((r < -0.15 || c.v / c.peak < 0.75) && rnd() < 0.25 && !g.queue.length) {
        const dd = 1 - c.v / c.peak;
        g.queue.push({ id: `cliout_${S.day}`, dynamic: true, title: '客戶解約',
          lines: [['narr', r < 0
            ? `${c.n}打電話來：「我的錢少了 ${U.pct(-r, 0, false)}……我還是拿回來自己放定存好了。」`
            : `${c.n}打電話來：「我知道還是有賺啦，可是最近一下子少了 ${U.pct(dd, 0, false)}，我晚上睡不著。先拿回來好了。」`]],
          fx: { rep: r < 0 ? -2 : -1, stress: 4 } });
        drop(g, c, r < 0 ? '虧損解約' : '回檔解約');
      }
    }
    if (fee >= 1) {
      fee = Math.round(fee);
      g.addMoney(fee); C.fees += fee;
      U.toast(`代操收入 ${U.money(fee)}${yearEnd ? '（含年度分紅）' : ''}`, 'good');
      if (yearEnd) g.log(`代操年度收入入帳 ${U.money(fee)}`);
    }
    // 年底：被檢舉非法代操
    if (yearEnd && C.list.length && rnd() < 0.03 + C.sued * 0.05 && !g.queue.length) {
      const aum = C.list.reduce((s, c) => s + c.v, 0);
      const fine = r10k(Math.max(500000, aum * 0.02));
      g.queue.push({ id: `cliban_${S.day}`, dynamic: true, title: '被檢舉',
        lines: [['agent', `${S.life.name}先生，有人檢舉你沒有執照、私下代客操作，金額超過 ${U.money(aum)}。`],
          ['narr', '你所有的代操合約都必須立刻結束，錢退回給客戶。']],
        choices: [
          { t: `認了，繳罰金和解（${U.money(fine)}）`, fx: (gg) => { for (const c of [...C.list]) drop(gg, c, '被檢舉'); return { money: -fine, rep: -10, stress: 18, log: `私下代操被檢舉，繳了 ${U.money(fine)}` }; } },
        ] });
    }
  }
  function sueEvent(g, c) {
    const C = state(g).cli, loss = Math.max(0, c.amt0 - c.v), deal = r10k(loss * 0.3);
    C.sued++;
    return {
      id: `cliSue_${g.S.day}`, dynamic: true, title: '存證信函',
      lines: [['narr', `你收到一封存證信函。${c.n}的 ${U.money(c.amt0)} 只剩 ${U.money(c.v)}，對方要求你賠償損失。`]],
      choices: [
        { t: `和解，賠 ${U.money(deal)}`, fx: { money: -deal, rep: -3, stress: 10, log: `和${c.n}和解，賠了 ${U.money(deal)}` } },
        { t: '打官司：投資本來就有風險', fx: (gg) => (U.rng(gg.S.seed ^ gg.S.day ^ 0x5e)() < 0.5
          ? { rep: -4, stress: 15, log: `${c.n}告你，官司打贏了` }
          : { money: -r10k(loss * 0.6), rep: -8, stress: 20, log: `${c.n}告你，官司輸了，賠 ${U.money(r10k(loss * 0.6))}` }) },
      ],
    };
  }
  function cliEndDay(g, nd) {
    const S = g.S, X = state(g), C = X.cli;
    cliDaily(g);
    if (nd && nd.slice(0, 7) !== g.date().slice(0, 7)) cliMonth(g, nd.slice(0, 4) !== g.date().slice(0, 4));
    if (X.opt.cli && S.day >= C.next && !g.queue.length) {
      C.next = S.day + 70 + Math.floor(U.rng(S.seed ^ S.day ^ 0xc1)() * 90);
      if (S.life.rep >= 50 && S.life.years.length >= 1 && C.list.length < 5) { const ev = cliOffer(g); if (ev) g.queue.push(ev); }
    }
  }
  function endClient(g, id) {
    const c = state(g).cli.list.find((x) => x.id === id);
    if (!c) return;
    drop(g, c, '你主動解約');
    g.log(`結束幫${c.n}代操，退回 ${U.money(c.v)}`);
    g.emit('trade');
  }

  // ───────── 掛到遊戲流程 ─────────
  function attach(g) { if (on(g)) state(g); }
  function morning(g) {
    if (!on(g)) return;
    ipoMorning(g);
    giftSeason(g);
  }
  function endDay(g) {
    if (!on(g)) return;
    const nd = g.S.day + 1 < g.data.dates.length ? g.date(g.S.day + 1) : null;
    ipoEndDay(g);
    giftEndDay(g);
    cliEndDay(g, nd);
  }

  return { state, attach, morning, endDay, apply, sellDup, endClient, heat, CATS, GIFTS, GIFT };
})();
