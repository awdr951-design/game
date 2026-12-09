// 讓每個月都有事做：明牌、每月任務、號子散戶排行、隨機生活事件
// 全部狀態放在 G.S.ext；挑戰模式不啟用。
SL.Ext = (() => {
  const U = SL.util;
  const TW_IDX = 'TW:^TWII';
  const G = () => SL.game;
  const r1000 = (x) => Math.round(x / 1000) * 1000;

  function state(g = G()) {
    const S = g.S;
    S.ext ||= {};
    const E = S.ext;
    E.opt ||= { tips: true, life: true, report: true };
    E.tips ||= { next: S.day + 6, open: [], done: [], rec: {}, acc: null };
    E.rnd ||= { next: S.day + 15, seen: {}, later: [] };
    E.gang ||= null;
    E.mis ||= null;
    return E;
  }
  const on = (g) => !g.S.challenge;

  // 這個人物這一局的準確度（每局隨機，要自己觀察誰比較準）
  const SRC = {
    kai:     { base: 0.35, say: ['{S}要噴了啦！我朋友的朋友在裡面上班，下禮拜有大利多！', '{S}量出來了，主力在吃貨，現在不上車等著看它漲停喔？'] },
    aunt:    { base: 0.40, say: ['少年耶，我跟你講，{S}喔，我們菜市場大家都在買，買了都說賺。', '隔壁賣魚的說他女婿在證券公司，叫大家買{S}。'] },
    net:     { base: 0.45, say: ['【股板爆文】{S}技術面完美突破，月線翻揚、KD 黃金交叉，目標價上看三成。', '【網路股神】我已經進場{S}了，不信的人到時候不要哭著問我。'] },
    advisor: { base: 0.25, say: ['投顧老師在電視上拍桌子：「{S}！明天開盤直接敲進！不買的明天就買不到了！」', '投顧簡訊：「會員獨家：{S}主力布局完成，飆股即將發動！」'] },
    coworker:{ base: 0.62, say: ['同事阿哲壓低聲音：「我拜訪過{S}，他們這季訂單滿到年底，你自己判斷。」', '同事阿哲：「{S}的法說會我有去，經營層講話很有底氣。」'] },
  };
  const BEAR = {
    kai: '完了完了，{S}聽說要出事了，有人在倒貨，快跑！',
    aunt: '少年耶，聽說{S}老闆被約談，你有買的話要小心喔。',
    net: '【股板爆文】{S}頭部確立，主力出貨完畢，抱著的人自求多福。',
    advisor: '投顧老師：「{S}高檔爆量長黑，這是逃命線！」',
    coworker: '同事阿哲：「{S}這季的訂單好像被砍了，我聽客戶說的。」',
  };
  const SRC_NAME = { kai: '阿凱', aunt: '菜市場阿姨', net: '網路股神', advisor: '投顧老師', coworker: '同事阿哲' };

  // ───────── 明牌 ─────────
  function tipPool(g, d) {
    const M = g.M;
    return g.universe().filter((k) => k.startsWith('TW:') && !SL.STOCKS[k]?.etf && !SL.STOCKS[k]?.index
      && M.has(k, d) && M.has(k, d - 1) && M.s(k).s <= d - 60);
  }
  function makeTip(g) {
    const S = g.S, E = state(g), T = E.tips, d = S.day;
    if (!T.acc) {
      const rr = U.rng(S.seed ^ 0x5eed);
      T.acc = {};
      for (const [k, s] of Object.entries(SRC)) T.acc[k] = U.clamp(s.base + (rr() - 0.5) * 0.3, 0.12, 0.8);
    }
    const rnd = U.rng(S.seed ^ (d * 7919) ^ 0x7195);
    const srcs = Object.keys(SRC).filter((k) => k !== 'coworker' || g.career().title !== '證券營業員');
    const src = srcs[Math.floor(rnd() * srcs.length)];
    const pool = tipPool(g, d);
    if (pool.length < 20) return null;
    const held = pool.filter((k) => g.holds(k));
    const bull = !(held.length && rnd() < 0.3);
    const fut = (k) => g.M.ret(k, d - 1, g.M.ahead(k, d - 1, 10));
    const right = rnd() < T.acc[src];
    let key;
    if (!bull) {
      // 空頭消息：拿你手上的股票來嚇你
      key = held[Math.floor(rnd() * held.length)];
    } else {
      const ranked = pool.map((k) => ({ k, f: fut(k) })).sort((a, b) => b.f - a.f);
      const n = ranked.length;
      const band = right ? ranked.slice(0, Math.max(5, Math.floor(n * 0.15))) : ranked.slice(Math.floor(n * 0.6));
      key = band[Math.floor(rnd() * band.length)].k;
    }
    const due = g.M.ahead(key, d - 1, 10);
    const tip = { id: `${d}_${key}`, src, key, bull, d, date: g.date(), due, f: 0, followed: false };
    T.open.push(tip);
    const say = (bull ? SRC[src].say[Math.floor(rnd() * 2)] : BEAR[src]).replace('{S}', `{S:${key}}`);
    const who = src === 'kai' ? 'kai' : src;
    const line = src === 'kai' || src === 'aunt' || src === 'coworker' ? [who, say] : ['news', say];
    const amt = r1000(U.clamp(g.value() * 0.1, 20000, 3000000));
    const nmk = `{S:${key}}`;
    const choices = bull ? [
      { t: `買進 ${nmk} 約 ${U.money(amt)}`, req: (gg) => gg.spendable() >= amt, reqText: '現金不足',
        fx: (gg) => { followBuy(gg, tip, amt); return {}; } },
      { t: '加入自選，先觀察', fx: (gg) => { if (!gg.S.watch.includes(key)) gg.S.watch.push(key); return {}; } },
      { t: '聽聽就好', fx: {} },
    ] : [
      { t: `先賣掉一半 ${nmk}`, fx: (gg) => { tip.followed = true; sellPart(gg, key, 0.5); return { stress: -2 }; } },
      { t: `全部出清 ${nmk}`, fx: (gg) => { tip.followed = true; sellPart(gg, key, 1); return { stress: -4 }; } },
      { t: '不理他，抱緊', fx: { stress: 2 } },
    ];
    return {
      id: `tip_${tip.id}`, dynamic: true, title: bull ? '明牌' : '小道消息',
      lines: [line, ['narr', `<small>（${SRC_NAME[src]}報過的明牌：${recText(T, src)}。十個交易日後會揭曉這次準不準，結果看「號子」分頁。）</small>`]],
      choices,
    };
  }
  function recText(T, src) {
    const r = T.rec[src];
    return r && r.n ? `${r.n} 次中 ${r.hit} 次` : '還沒有紀錄';
  }
  function followBuy(g, tip, amt) {
    const key = tip.key, px = g.price(key) || g.M.close(key, g.S.day);
    let qty = Math.floor(amt / (px * g.fx(key)));
    if (qty >= 1000) qty = Math.floor(qty / 1000) * 1000;
    if (qty <= 0) { U.toast('錢不夠買一股', 'bad'); return; }
    tip.followed = true;
    const ms = state(g).mis;
    if (ms) ms.tipF = (ms.tipF || 0) + 1;
    if (g.isOpen(key)) {
      const r = g.buy(key, qty);
      if (!r.ok) U.toast(`沒買到：${r.msg}`, 'bad');
      else U.toast(`跟明牌買進 ${g.nm(key)} ${U.int(qty)} 股 @ ${U.price(r.px)}`, 'good');
    } else {
      g.placeOrder(key, 'B', qty, 1e12, 'cash');
      U.toast(`已掛單：${g.nm(key)} 開盤買進 ${U.int(qty)} 股`, 'good');
    }
  }
  function sellPart(g, key, ratio) {
    const n = g.sellAll((k) => k === key, ratio);
    if (!n) U.toast('現在賣不掉（還沒開盤或跌停鎖死）', 'bad');
  }
  function resolveTips(g) {
    const S = g.S, T = state(g).tips;
    const keep = [];
    for (const t of T.open) {
      if (S.day < t.due) { keep.push(t); continue; }
      const f = g.M.ret(t.key, t.d - 1, t.due);
      const hit = t.bull ? f > 0.03 : f < -0.03;
      t.f = f; t.hit = hit;
      const r = (T.rec[t.src] ||= { n: 0, hit: 0 });
      r.n++; if (hit) r.hit++;
      T.done.unshift(t);
      if (T.done.length > 30) T.done.length = 30;
      const nmk = g.nm(t.key);
      g.pushNews(`【明牌揭曉】${SRC_NAME[t.src]}${t.bull ? '報' : '唱衰'}的${nmk}，十天${f >= 0 ? '漲' : '跌'} ${U.pct(Math.abs(f), 1, false)} ${hit ? '✔ 準' : '✘ 不準'}`, f >= 0 ? 'up' : 'down');
      if (t.followed) U.toast(`你跟的明牌 ${nmk}：十天 ${U.pct(f, 1)}，${hit ? '這次讓你賺到了' : '被坑了'}`, hit ? 'good' : 'bad');
      if (t.followed && t.src === 'kai') S.life.rel.kai = (S.life.rel.kai || 0) + (hit ? 1 : 0);
      // 跟同事的內線消息大賺：有機會被調查局盯上
      if (t.followed && t.bull && t.src === 'coworker' && f > 0.15 && U.rng(S.seed ^ S.day)() < 0.35) {
        state(g).rnd.later.push({ day: S.day + 5, kind: 'agent', key: t.key });
      }
    }
    T.open = keep;
  }

  // ───────── 號子散戶（NPC 帳戶，只記報酬率） ─────────
  const NPC = [
    { id: 'kai', name: '阿凱', style: '追高殺低・賺一成就跑', glyph: '凱' },
    { id: 'wang', name: '王媽媽', style: '存股族', glyph: '王' },
    { id: 'xiang', name: '阿翔', style: '隔日沖・追強勢股', glyph: '翔' },
    { id: 'li', name: '老李', style: '技術派・站上月線才買', glyph: '李' },
    { id: 'bo', name: '阿伯', style: '多頭時專門抄底', glyph: '伯' },
  ];
  const WANG = ['TW:0056', 'TW:2412', 'TW:2882', 'TW:2330', 'TW:1216', 'TW:2002'];
  function gangInit(g) {
    const nav = { wang: 1, xiang: 1, li: 1, bo: 1 };
    const S = g.S;
    return { nav, hold: { xiang: null, li: false, bo: null }, m0: { ...nav, me: S.acct.nav, kai: S.rival?.nav || 1 }, y0: { ...nav, kai: S.rival?.nav || 1 } };
  }
  const twPool = (g, i) => SL.UNIVERSE.filter((k) => k.startsWith('TW:') && !SL.STOCKS[k]?.etf && !SL.STOCKS[k]?.index && g.M.has(k, i) && g.M.listed(k, i - 25));
  function gangStep(g) {
    const S = g.S, M = g.M, i = S.day, E = state(g);
    const Z = (E.gang ||= gangInit(g));
    const dr = (k) => (M.has(k, i) && M.has(k, i - 1) ? M.ret(k, i - 1, i) : 0);
    // 王媽媽：高股息與權值股，平均持有
    const basket = WANG.filter((k) => SL.STOCKS[k] && M.listed(k, i - 1) && M.has(k, i));
    if (basket.length) Z.nav.wang *= 1 + basket.reduce((s, k) => s + dr(k), 0) / basket.length;
    // 阿翔：隔日沖。收盤買進當天漲最多、但沒鎖漲停的股票（三成資金），隔天開盤就賣
    if (M.has(TW_IDX, i)) {
      const x = Z.hold.xiang;
      if (x && M.has(x, i)) {
        const r = U.clamp(M.bar(x, i).o / M.prevClose(x, i) - 1, -0.1, 0.1);
        Z.nav.xiang *= 1 + 0.3 * (r - 0.0045);
      }
      const L = SL.Intraday.limitPct(g.date()) - 0.005;
      let best = null, bc = 0.03;
      for (const k of twPool(g, i)) { const c = M.change(k, i); if (c > bc && c < L) { bc = c; best = k; } }
      Z.hold.xiang = best;
    }
    // 老李：大盤（台灣 50）站上月線才持有
    const px = M.listed('TW:0050', i - 25) ? 'TW:0050' : TW_IDX;
    if (Z.hold.li) Z.nav.li *= 1 + dr(px);
    const ma = M.ma(px, i, 20), c = M.close(px, i);
    const want = ma != null && c > ma;
    if (want !== Z.hold.li) { Z.nav.li *= 0.997; Z.hold.li = want; }
    Z.hold.liKey = px;
    // 阿伯：大盤在季線上才出手，買 20 天跌最多的，抱 10 天或賺 10% / 賠 8% 出場
    const b = Z.hold.bo;
    if (b) {
      Z.nav.bo *= 1 + dr(b.key);
      b.n++;
      const rr = Z.nav.bo / b.entry;
      if (b.n >= 10 || rr > 1.1 || rr < 0.92) { Z.nav.bo *= 0.994; Z.hold.bo = null; }
    } else if (M.has(TW_IDX, i) && M.close(TW_IDX, i) > (M.ma(TW_IDX, i, 60) ?? Infinity)) {
      let worst = null, wr = Infinity;
      for (const k of twPool(g, i)) { const r = M.ret(k, i - 20, i); if (r < wr) { wr = r; worst = k; } }
      if (worst) Z.hold.bo = { key: worst, entry: Z.nav.bo, n: 0 };
    }
    // 爆倉：剩不到三成五，跟家裡拿錢重新開戶（累計報酬照算）
    Z.carry ||= {}; Z.busts ||= {};
    for (const n of NPC) {
      if (n.id === 'kai' || Z.nav[n.id] >= 0.35) continue;
      const f = Z.nav[n.id];
      Z.carry[n.id] = (Z.carry[n.id] || 1) * f;
      Z.busts[n.id] = (Z.busts[n.id] || 0) + 1;
      Z.m0[n.id] = (Z.m0[n.id] ?? 1) / f; Z.y0[n.id] = (Z.y0[n.id] ?? 1) / f;
      Z.nav[n.id] = 1;
      if (n.id === 'bo' && Z.hold.bo) Z.hold.bo.entry /= f;
      g.pushNews(`【號子八卦】${n.name}爆倉了，跟家裡拿了一筆錢重新開戶（第 ${Z.busts[n.id]} 次）`, 'story');
    }
  }
  // 排行：period = 'm' 本月、'y' 今年、'all' 開局至今
  function board(g, period = 'm') {
    const S = g.S, E = state(g), Z = E.gang || gangInit(g);
    const navOf = (id) => (id === 'me' ? S.acct.nav : id === 'kai' ? S.rival?.nav || 1 : Z.nav[id] * (period === 'all' ? Z.carry?.[id] || 1 : 1));
    const base = (id) => (period === 'all' ? 1 : period === 'y' ? (id === 'me' ? S.ys.nav : Z.y0[id] ?? 1) : Z.m0[id] ?? 1);
    const rows = [{ id: 'me', name: S.life.name, style: '你', glyph: '我' }, ...NPC]
      .map((n) => ({ ...n, style: Z.busts?.[n.id] ? `${n.style}・爆倉 ${Z.busts[n.id]} 次` : n.style, ret: navOf(n.id) / base(n.id) - 1 }));
    return rows.sort((a, b) => b.ret - a.ret);
  }
  function holdingOf(g, id) {
    const S = g.S, Z = state(g).gang;
    if (!Z) return null;
    if (id === 'kai') return S.rival?.hold || S.rival?.pend || null;
    if (id === 'wang') return 'TW:0056';
    if (id === 'xiang') return Z.hold.xiang;
    if (id === 'li') return Z.hold.li ? Z.hold.liKey : null;
    if (id === 'bo') return Z.hold.bo?.key || null;
    return null;
  }

  // ───────── 每月任務 ─────────
  const mtr = (g, ms) => g.S.acct.trades.filter((t) => t.date.slice(0, 7) === ms.m);
  const retM = (g, ms) => g.S.acct.nav / ms.nav0 - 1;
  const expo = (g) => g.invested() / Math.max(1, g.value());
  const MIS = [
    { id: 'beat', t: () => '本月報酬打敗大盤',
      p: (g, ms) => { const r = retM(g, ms), b = g.M.ret(TW_IDX, ms.i0, g.S.day); return { ok: r > b, txt: `你 ${U.pct(r, 1)}｜大盤 ${U.pct(b, 1)}` }; } },
    { id: 'gain', t: () => '本月報酬達 +3%',
      p: (g, ms) => { const r = retM(g, ms); return { ok: r >= 0.03, txt: `目前 ${U.pct(r, 1)}` }; } },
    { id: 'kai', t: () => '本月報酬贏過阿凱',
      p: (g, ms) => { const r = retM(g, ms), k = (g.S.rival?.nav || 1) / (state(g).gang?.m0.kai || 1) - 1; return { ok: r > k, txt: `你 ${U.pct(r, 1)}｜阿凱 ${U.pct(k, 1)}` }; } },
    { id: 'dtwin', t: () => '完成一筆賺錢的當沖', c: (g) => SL.Intraday.dtAllowed(g.date()),
      p: (g, ms) => { const ok = mtr(g, ms).some((t) => t.dt && t.pnl > 0); return { ok, txt: ok ? '完成' : '還沒有' }; } },
    { id: 'sector', t: (ms) => `月底時手上有「${ms.sec}」類股`,
      init: (g, rnd) => {
        const cnt = {};
        for (const k of g.universe()) if (k.startsWith('TW:') && !SL.STOCKS[k].etf && !SL.STOCKS[k].index) cnt[SL.STOCKS[k].sector] = (cnt[SL.STOCKS[k].sector] || 0) + 1;
        const secs = Object.keys(cnt).filter((s) => cnt[s] >= 4);
        return { sec: secs[Math.floor(rnd() * secs.length)] };
      },
      p: (g, ms) => { const ok = Object.keys(g.S.acct.pos).some((k) => SL.STOCKS[k]?.sector === ms.sec); return { ok, txt: ok ? '有持有' : '還沒有' }; } },
    { id: 'clean', t: () => '不碰融資、融券、當沖，月底持股至少五成',
      p: (g, ms) => {
        const a = g.S.acct, dirty = mtr(g, ms).some((t) => t.loan || t.dt || t.side === 'SS' || t.side === 'C')
          || Object.values(a.pos).some((p) => p.loan > 0) || Object.keys(a.shorts).length > 0;
        return { ok: !dirty && expo(g) >= 0.5, txt: dirty ? '已破功' : `持股 ${U.pct(expo(g), 0, false)}` };
      } },
    { id: 'hold', t: () => '整個月一張都不賣（抱緊處理），月底要有持股',
      p: (g, ms) => { const sold = mtr(g, ms).some((t) => ['S', 'C', 'DC', 'DS'].includes(t.side)); return { ok: !sold && expo(g) > 0.1, txt: sold ? '已經賣過了' : '抱緊中' }; } },
    { id: 'dd', t: () => '帳戶從本月高點回落不超過 3%，且月底持股至少三成',
      p: (g, ms) => { const dd = ms.mdd || 0; return { ok: dd <= 0.03 && expo(g) >= 0.3, txt: `最大回落 ${U.pct(dd, 1, false)}` }; } },
    { id: 'wins', t: () => '平倉至少 3 筆，而且每一筆都賺錢',
      p: (g, ms) => { const c = mtr(g, ms).filter((t) => t.pnl != null && t.why !== 'offset'); const w = c.filter((t) => t.pnl > 0).length; return { ok: c.length >= 3 && w === c.length, txt: `${c.length} 筆中 ${w} 筆賺` }; } },
    { id: 'stop', t: () => '用停損或停利單出場一次', c: (g) => !!g.S.life.unlock.stop,
      p: (g, ms) => { const ok = mtr(g, ms).some((t) => t.why === 'stop' || t.why === 'take'); return { ok, txt: ok ? '完成' : '還沒有' }; } },
    { id: 'limit', t: () => '用限價單成交一筆',
      p: (g, ms) => { const ok = mtr(g, ms).some((t) => t.why === 'limit'); return { ok, txt: ok ? '完成' : '還沒有' }; } },
    { id: 'newkey', t: () => '買進一檔從來沒買過的股票',
      p: (g, ms) => {
        const all = g.S.acct.trades, d0 = ms.m + '-01';
        const ok = mtr(g, ms).some((t) => t.side === 'B' && !all.some((u) => u.key === t.key && u.side === 'B' && u.date < d0));
        return { ok, txt: ok ? '完成' : '還沒有' };
      } },
    { id: 'tip', t: () => '跟一次明牌', c: (g) => state(g).opt.tips,
      p: (g, ms) => ({ ok: (ms.tipF || 0) > 0, txt: (ms.tipF || 0) > 0 ? '完成' : '等下一支明牌' }) },
    { id: 'us', t: () => '交易一筆美股', c: (g) => !!g.S.life.unlock.us,
      p: (g, ms) => { const ok = mtr(g, ms).some((t) => t.key.startsWith('US:')); return { ok, txt: ok ? '完成' : '還沒有' }; } },
    { id: 'div', t: () => '本月領到股利', c: (g) => { const m = +g.date().slice(5, 7); return m >= 6 && m <= 9; },
      p: (g, ms) => { const x = g.S.acct.divs - ms.divs0; return { ok: x > 1, txt: x > 1 ? `領了 ${U.money(x)}` : '還沒有' }; } },
  ];
  function reward(g) { return r1000(Math.max(5000, Math.min(g.value() * 0.004, 300000))); }
  function rollMissions(g, monthStr) {
    const S = g.S, E = state(g);
    const prev = E.mis?.list?.map((x) => x.id) || [];
    const rnd = U.rng(S.seed ^ (S.day * 2654435761) ^ 0x3155);
    const ok = MIS.filter((m) => !m.c || m.c(g));
    const fresh = ok.filter((m) => !prev.includes(m.id));
    const pool = fresh.length >= 3 ? fresh : ok;
    const pick = [];
    // 第一項固定從「看績效」的裡面挑，剩下兩項從操作類挑
    const perf = pool.filter((m) => ['beat', 'gain', 'kai', 'dd'].includes(m.id));
    const rest = pool.filter((m) => !perf.includes(m));
    if (perf.length) pick.push(perf[Math.floor(rnd() * perf.length)]);
    while (pick.length < 3 && rest.length) pick.push(rest.splice(Math.floor(rnd() * rest.length), 1)[0]);
    const ms = { m: monthStr, i0: S.day, nav0: S.acct.nav, peak: S.acct.nav, mdd: 0, divs0: S.acct.divs, tipF: 0, list: [] };
    for (const m of pick) ms.list.push({ id: m.id, ...(m.init ? m.init(g, rnd) : {}) });
    E.mis = ms;
  }
  const misDef = (id) => MIS.find((m) => m.id === id);
  function missions(g) {
    const ms = state(g).mis;
    if (!ms) return [];
    return ms.list.map((x) => { const d = misDef(x.id); const ctx = { ...ms, ...x }; return { id: x.id, title: d.t(ctx), ...d.p(g, ctx) }; });
  }

  // 月底（這個月最後一個交易日收盤）：結算任務與排行、出下個月的任務
  function monthEnd(g, nextMonth) {
    const S = g.S, E = state(g), ms = E.mis;
    const res = missions(g);
    const n = res.filter((r) => r.ok).length;
    const per = reward(g);
    let money = per * n, bonusLine = '';
    if (n) S.life.rep = U.clamp(S.life.rep + n, 0, 100);
    if (n === res.length && n) { money += per * 2; S.life.stress = U.clamp(S.life.stress - 8, 0, 100); bonusLine = `　全部完成，加碼 ${U.money(per * 2)}，壓力 −8`; }
    if (money) g.addMoney(money);
    E.misDone = (E.misDone || 0) + n;
    if (n === res.length && n) E.misAll = (E.misAll || 0) + 1;
    const rows = board(g, 'm');
    const myRank = rows.findIndex((r) => r.id === 'me') + 1;
    E.rankHist ||= [];
    E.rankHist.push({ m: ms?.m, rank: myRank });
    if (E.rankHist.length > 400) E.rankHist.shift();
    const top = rows[0];
    // 重設月初基準
    const Z = E.gang;
    if (Z) { Z.m0 = { ...Z.nav, me: S.acct.nav, kai: S.rival?.nav || 1 }; if (nextMonth.endsWith('-01')) Z.y0 = { ...Z.nav, kai: S.rival?.nav || 1 }; }
    const old = res;
    rollMissions(g, nextMonth);
    if (!E.opt.report) {
      if (money) U.toast(`本月任務完成 ${n}/${old.length}，獎金 ${U.money(money)}`, 'good');
      return;
    }
    const mark = (r) => `${r.ok ? '<b class="up">✔</b>' : '<span class="dim">✘</span>'} ${U.esc(r.title)} <span class="dim small">（${U.esc(r.txt)}）</span>`;
    const rk = rows.map((r, j) => `${j + 1}. ${r.id === 'me' ? `<b>${U.esc(r.name)}</b>` : r.name} <span class="${U.dir(r.ret)}">${U.pct(r.ret, 1)}</span>`).join('　');
    const quip = top.id === 'me' ? ['kai', '這個月被你贏了啦，下個月看我的！']
      : top.id === 'kai' ? ['kai', '看到沒？這就是實力！']
        : top.id === 'wang' ? ['narr', '王媽媽笑咪咪地說：「存股就是這樣，慢慢來比較快。」']
          : top.id === 'xiang' ? ['narr', '阿翔把手機截圖傳到號子群組：「當沖月收入，不用謝。」']
            : top.id === 'li' ? ['narr', '老李推了推眼鏡：「線型不會騙人。」']
              : ['narr', '阿伯：「別人恐懼的時候，我就去菜市場撿便宜。」'];
    const next = missions(g).map((r) => `・${U.esc(r.title)}`).join('<br>');
    S.ext.lastReport = { m: ms?.m, n, of: old.length, money, rank: myRank };
    g.queue.push({
      id: `report_${ms?.m}`, dynamic: true, title: `${+(ms?.m || '0-0').slice(5, 7)} 月月報`,
      lines: [
        ['narr', `<b>本月任務 ${n}/${old.length}</b>${money ? `　獎金 <b class="up">${U.money(money)}</b>，名聲 +${n}` : ''}${bonusLine}<br>${old.map(mark).join('<br>')}`],
        ['narr', `<b>號子排行（本月）</b>　你是第 ${myRank} 名<br>${rk}`],
        quip,
        ['narr', `<b>下個月的任務</b>（每完成一項 ${U.money(reward(g))}）<br>${next}`],
      ],
    });
  }

  // ───────── 隨機生活事件 ─────────
  const pickW = (rnd, arr) => { const tot = arr.reduce((s, e) => s + (e.w || 1), 0); let x = rnd() * tot; for (const e of arr) { x -= e.w || 1; if (x <= 0) return e; } return arr.at(-1); };
  const sal = (g) => Math.max(g.career().monthly, 20000);
  const LIFE = [
    { id: 'invoice', w: 3, build: (g, rnd) => {
      const x = rnd(); const prize = x < 0.6 ? 200 : x < 0.85 ? 1000 : x < 0.95 ? 4000 : x < 0.99 ? 10000 : 200000;
      return { title: '統一發票', lines: [['narr', `對發票的時候你愣住了——${prize >= 200000 ? '二獎！二十萬！你把那張發票夾進了護照裡。' : `中了 ${U.money(prize)} 元。`}`]], fx: { money: prize, stress: prize >= 10000 ? -5 : -1, log: prize >= 10000 ? `統一發票中了 ${U.money(prize)}` : undefined } };
    } },
    { id: 'lend', w: 2, c: (g) => !g.flag('kai_owes') && g.rel('kai') >= 0, build: (g) => {
      const amt = r1000(Math.max(30000, sal(g) * 2));
      return { title: '阿凱來借錢', lines: [['kai', `兄弟……我最近手頭有點緊，融資被追繳。可以先借我 ${U.money(amt)} 嗎？下個月一定還你！`]],
        choices: [
          { t: `借他 ${U.money(amt)}`, req: (gg) => gg.spendable() >= amt, reqText: '現金不足',
            fx: (gg) => { state(gg).rnd.later.push({ day: gg.S.day + 40 + Math.floor(U.rng(gg.S.seed ^ gg.S.day)() * 80), kind: 'kai_repay', amt }); return { money: -amt, rel: { kai: 1 }, flag: 'kai_owes', log: `借阿凱 ${U.money(amt)}` }; },
            reply: [['kai', '你是我這輩子最好的朋友！']] },
          { t: '不好意思，我也全壓在股票裡了', fx: { rel: { kai: -1 } }, reply: [['kai', '……好啦，我再想辦法。']] },
        ] };
    } },
    { id: 'scam', w: 2, build: (g) => {
      const amt = r1000(Math.max(50000, g.value() * 0.05));
      return { title: '投資群組', lines: [['narr', '你被拉進一個 LINE 群組，「老師」每天貼對帳單，群組裡的人一直說謝謝老師帶單，月賺三成。'], ['narr', `助理私訊你：「現在加入 VIP，只要先入金 ${U.money(amt)} 到我們的平台。」`]],
        choices: [
          { t: `入金 ${U.money(amt)} 試試看`, req: (gg) => gg.spendable() >= amt, reqText: '現金不足',
            fx: { money: -amt, stress: 15, rep: -2, log: `被投資詐騙集團騙走 ${U.money(amt)}` },
            reply: [['narr', '兩週後，平台網址打不開了，群組只剩你一個人。報案的警察看你的眼神，像在看一個新聞畫面。']] },
          { t: '檢舉、封鎖、退群', fx: { stress: -2 }, reply: [['narr', '你順手把截圖傳給媽媽：「這種都是詐騙，看到要封鎖。」']] },
        ] };
    } },
    { id: 'car', w: 2, c: (g) => !!g.S.life.car, build: (g, rnd) => {
      const cost = r1000(15000 + rnd() * 40000);
      return { title: '車子被刮', lines: [['narr', `早上走到停車場，愛車的車門被人刮了一長條。估價單：${U.money(cost)}。`]],
        choices: [
          { t: `送修（${U.money(cost)}）`, req: (gg) => gg.spendable() >= cost, reqText: '現金不足', fx: { money: -cost, stress: 2 } },
          { t: '走保險（自付 5,000，明年保費變貴）', fx: { money: -5000 - Math.round(cost * 0.3), stress: 1 } },
          { t: '算了，就當作戰痕', fx: { stress: 5 } },
        ] };
    } },
    { id: 'wedding', w: 2, c: (g) => g.age() < 45, build: () => ({ title: '紅色炸彈', lines: [['narr', '大學同學寄來喜帖，上面寫著「誠摯邀請您蒞臨」。這個月已經是第二張了。']],
      choices: [
        { t: '包 6,600 去吃喜酒', fx: { money: -6600, stress: -3 } },
        { t: '人不到、禮到（3,600）', fx: { money: -3600 } },
        { t: '假裝沒看到', fx: { rep: -1 } },
      ] }) },
    { id: 'mom', w: 1, c: (g) => g.age() >= 30, build: (g, rnd) => {
      const cost = r1000(60000 + rnd() * 120000);
      return { title: '媽媽住院', lines: [['narr', '半夜接到電話，媽媽在菜市場收攤時跌倒，送進了急診。'], ['mom', '沒事啦，醫生大驚小怪，你忙你的，不用回來。']],
        choices: [
          { t: `請假回去陪她，醫藥費我出（${U.money(cost)}）`, req: (gg) => gg.spendable() >= cost, reqText: '現金不足',
            fx: { money: -cost, rel: { mom: 1 }, stress: -3, log: '媽媽住院，請假回去照顧' }, reply: [['mom', '……你小時候發燒，媽也是這樣守著你。']] },
          { t: `匯錢請看護（${U.money(Math.round(cost * 0.6))}）`, req: (gg) => gg.spendable() >= cost * 0.6, reqText: '現金不足',
            fx: { money: -Math.round(cost * 0.6), stress: 3 } },
          { t: '最近行情很重要，下週再回去', fx: { rel: { mom: -1 }, stress: 6 } },
        ] };
    } },
    { id: 'tv', w: 1, c: (g) => g.S.life.rep >= 50 && g.career().title !== '證券營業員', build: (g) => {
      const fee = r1000(sal(g) * 0.8);
      return { title: '財經節目', lines: [['narr', '財經台的製作人打電話來：「我們想請您上節目聊聊後市，通告費不多，但曝光很好。」']],
        choices: [
          { t: `上節目（通告費 ${U.money(fee)}）`, fx: { money: fee, rep: 3, stress: 5, log: '上了財經節目' }, reply: [['narr', '節目播出後，號子裡有人認出你：「欸，你是電視上那個！」']] },
          { t: '婉拒，低調比較好', fx: { stress: -2 } },
        ] };
    } },
    { id: 'gift', w: 2, c: (g) => Object.keys(g.S.acct.pos).some((k) => k.startsWith('TW:')) && [5, 6].includes(+g.date().slice(5, 7)), build: (g, rnd) => {
      const items = ['一塊香皂', '一條毛巾', '一個保溫杯', '一包衛生紙', '一個環保購物袋', '一盒餅乾'];
      return { title: '股東會紀念品', lines: [['narr', `股東會季節到了。你拿著委託書排了半小時的隊，換到${items[Math.floor(rnd() * items.length)]}。`], ['narr', '排在你前面的阿伯手上提了十幾袋。']], fx: { stress: -2 } };
    } },
    { id: 'typhoon', w: 2, c: (g) => [7, 8, 9].includes(+g.date().slice(5, 7)), build: () => ({ title: '颱風假', lines: [['narr', '晚上十點，市長宣布明天停班停課。你泡了碗泡麵，看著窗外的雨，難得睡了個好覺。']], fx: { stress: -6 } }) },
    { id: 'phone', w: 2, build: (g) => ({ title: '手機壞了', lines: [['narr', '手機摔到地上，螢幕裂成蜘蛛網，看盤 App 點不開了。']],
      choices: [
        { t: '換最新旗艦機（35,000）', req: (gg) => gg.spendable() >= 35000, reqText: '現金不足', fx: { money: -35000, stress: -3 } },
        { t: '換螢幕就好（4,000）', fx: { money: -4000 } },
        { t: '湊合著用', fx: { stress: 4 }, reply: [['narr', '之後每次下單，你都要對著裂痕瞇眼確認價格。']] },
      ] }) },
    { id: 'overtime', w: 2, c: (g) => g.career().monthly > 0, build: (g) => {
      const pay = r1000(sal(g) * 0.6);
      return { title: '加班', lines: [['lin', '這個專案月底要交，這兩週大家辛苦一點，加班費照算。']],
        choices: [
          { t: `拚了（加班費 ${U.money(pay)}）`, fx: { money: pay, stress: 8, rel: { lin: 1 } } },
          { t: '準時下班，身體要緊', fx: { stress: -3, rel: { lin: -1 } } },
        ] };
    } },
    { id: 'lotto', w: 1, build: (g, rnd) => {
      const x = rnd(); const win = x < 0.004 ? 2000000 : x < 0.03 ? 10000 : x < 0.12 ? 400 : 0;
      return { title: '大樂透', lines: [['narr', '大樂透頭獎累積到十億，便利商店排了一條人龍。']],
        choices: [
          { t: '買十注（500）', fx: { money: win - 500, stress: win >= 2000000 ? -20 : 0, log: win >= 10000 ? `大樂透中了 ${U.money(win)}` : undefined },
            reply: [['narr', win >= 2000000 ? '你對了三次號碼。貳獎，兩百萬。你決定這件事誰都不說。' : win ? `中了 ${U.money(win)}，夠請大家喝飲料。` : '槓龜。你把彩券揉成一團，丟進回收桶。']] },
          { t: '機率比股票還差，不買', fx: {} },
        ] };
    } },
    { id: 'uncle', w: 1, c: (g) => !g.flag('uncle') && g.career().title !== '證券營業員', build: (g) => ({ title: '舅舅的退休金', lines: [['narr', '過年回家，舅舅把你拉到一旁，塞給你一個信封。'], ['narr', '「你在投信上班嘛，舅舅這兩百萬退休金，你幫我買點東西，不要賠就好。」']],
      choices: [
        { t: '幫他買台灣 50，放著別看', fx: (gg) => { state(gg).rnd.later.push({ day: gg.S.day + 250, kind: 'uncle', key: 'TW:0050', d0: gg.S.day }); return { flag: 'uncle', rel: { mom: 1 } }; } },
        { t: '幫他買你最近最看好的那檔', fx: (gg) => { const k = Object.keys(gg.S.acct.pos).filter((x) => x.startsWith('TW:')).sort((a, b) => gg.holdingValue(b) - gg.holdingValue(a))[0] || gg.S.sel; state(gg).rnd.later.push({ day: gg.S.day + 250, kind: 'uncle', key: k, d0: gg.S.day }); return { flag: 'uncle' }; } },
        { t: '婉拒：親戚的錢我不碰', fx: { flag: 'uncle', rel: { mom: -1 } }, reply: [['mom', '你舅舅是相信你才拜託你的……算了，你說得也有道理。']] },
      ] }) },
    { id: 'fraud', w: 1, build: () => ({ title: '詐騙電話', lines: [['narr', '「您好，這裡是網購客服，因為系統錯誤，您被設定成十二期分期付款，請到 ATM 操作解除……」']],
      choices: [
        { t: '直接掛掉', fx: {} },
        { t: '跟他聊一下，浪費他的時間', fx: { stress: -3 }, reply: [['narr', '你跟他聊了二十分鐘的台積電，對方先掛了電話。']] },
      ] }) },
    { id: 'cat', w: 1, c: (g) => !g.flag('cat'), build: () => ({ title: '流浪貓', lines: [['narr', '下雨天，一隻小橘貓躲在號子門口的機車底下，對著你喵喵叫。']],
      choices: [
        { t: '帶回家養（5,000）', fx: { money: -5000, stress: -8, flag: 'cat', log: '收養了一隻橘貓' }, reply: [['narr', '你幫牠取名叫「漲停」。']] },
        { t: '買個罐頭給牠就好', fx: { money: -50, stress: -2 } },
      ] }) },
    { id: 'catkb', w: 2, c: (g) => g.flag('cat'), build: () => ({ title: '漲停', lines: [['narr', '漲停跳上桌子，一屁股坐在鍵盤上，看盤軟體跳出一個「確認送出？」的視窗。你嚇出一身冷汗，按了取消。'], ['narr', '牠打了個呵欠，好像什麼都知道。']], fx: { stress: -4 } }) },
    { id: 'forum', w: 1, c: (g) => g.S.acct.trades.length >= 10, build: (g) => ({ title: '股板爆文', lines: [['narr', '你在股板寫了一篇操作心得，一個晚上就推爆了。有人留言：「大神收徒嗎？」']],
      choices: [
        { t: '開付費群組（每月收一點會費）', fx: { money: r1000(sal(g) * 1.5), rep: -3, stress: 6 }, reply: [['narr', '會員很快就滿了。但每次你的持股下跌，私訊就會被罵爆。']] },
        { t: '免費分享，交個朋友', fx: { rep: 3, stress: -2 } },
      ] }) },
    { id: 'rent', w: 1, c: (g) => !g.S.life.house && !g.flag('married'), build: (g) => {
      const cost = r1000(sal(g) * 1.2);
      return { title: '房東漲房租', lines: [['narr', `房東傳訊息：「附近都漲了，明年起房租每月多 3,000，一年多 ${U.money(36000)}。」`]],
        choices: [
          { t: '算了，接受（一年 36,000）', fx: { money: -36000 } },
          { t: `搬家（搬家費 ${U.money(cost)}，比較便宜的地方）`, fx: { money: -cost, stress: 5 } },
        ] };
    } },
    { id: 'ktv', w: 2, c: (g) => g.age() < 40, build: () => ({ title: '下班後', lines: [['kai', '今天大盤收紅，走啦！KTV 我請——開玩笑的，各付各的。']],
      choices: [
        { t: '走！（3,000）', fx: { money: -3000, stress: -6, rel: { kai: 1 } } },
        { t: '回家研究財報', fx: { stress: 2 } },
      ] }) },
    { id: 'gym', w: 1, c: (g) => !g.flag('gym') && g.S.life.stress > 40, build: () => ({ title: '健身房', lines: [['narr', '健身房業務在捷運站攔住你：「先生，你看起來壓力很大，要不要來體驗一下？年約只要兩萬四。」']],
      choices: [
        { t: '辦年約（24,000）', fx: { money: -24000, stress: -12, flag: 'gym' }, reply: [['narr', '你去了四次。但那四次，真的很舒服。']] },
        { t: '我爬樓梯就好', fx: {} },
      ] }) },
    { id: 'quake', w: 1, build: () => ({ title: '地震', lines: [['narr', '半夜一陣搖晃，你第一個反應不是躲到桌子底下，而是想：「明天開盤會不會跌？」']], fx: { stress: 3 } }) },
  ];
  function lifeEvent(g) {
    const S = g.S, R = state(g).rnd;
    const rnd = U.rng(S.seed ^ (S.day * 40503) ^ 0x11fe);
    // 同一件事至少隔一年半才會再發生，發生過越多次越少見
    R.last ||= {};
    const ok = LIFE.filter((e) => (!e.c || e.c(g)) && !(S.day - (R.last[e.id] ?? -1e9) < 380))
      .map((e) => ({ ...e, w: (e.w || 1) / (1 + (R.seen[e.id] || 0) * 0.5) }));
    if (!ok.length) return null;
    const e = pickW(rnd, ok);
    R.seen[e.id] = (R.seen[e.id] || 0) + 1;
    R.last[e.id] = S.day;
    return { id: `life_${e.id}_${S.day}`, dynamic: true, ...e.build(g, rnd) };
  }
  // 之前埋下的伏筆
  function laterEvent(g, x) {
    const S = g.S;
    if (x.kind === 'kai_repay') {
      const ok = U.rng(S.seed ^ S.day ^ 0xa1)() < 0.7;
      delete S.life.flags.kai_owes;
      return ok
        ? { title: '阿凱還錢', lines: [['kai', `欸！之前借的 ${U.money(x.amt)}，加上一成利息，還你！上次那檔我賺了！`]], fx: { money: Math.round(x.amt * 1.1), rel: { kai: 1 }, log: '阿凱連本帶利還了錢' } }
        : { title: '阿凱', lines: [['kai', '那個……之前借的錢，可以再等我一下嗎？我最近又被套了。'], ['narr', '你知道，那筆錢大概要不回來了。']], fx: { stress: 4, log: '借給阿凱的錢大概要不回來了' } };
    }
    if (x.kind === 'uncle') {
      const f = g.M.ret(x.key, x.d0, S.day);
      const nmk = `{S:${x.key}}`;
      return f >= 0
        ? { title: '舅舅', lines: [['narr', `一年過去了，舅舅的${nmk}${U.pct(f, 1)}。`], ['narr', '他提著兩盒烏魚子來找你：「外甥仔，有你的！」']], fx: { rep: 2, rel: { mom: 1 }, stress: -4 } }
        : { title: '舅舅', lines: [['narr', `一年過去了，舅舅的${nmk}${U.pct(f, 1)}。`], ['narr', '過年的飯桌上，舅舅一句話也沒跟你說。媽媽一直幫你夾菜。']], fx: { rel: { mom: -1 }, stress: 8 } };
    }
    if (x.kind === 'agent') {
      const fine = r1000(Math.max(100000, g.value() * 0.05));
      return { title: '約談', lines: [['agent', `${S.life.name}先生，我們在調查{S:${x.key}}的內線交易案，你跟你同事阿哲的通訊紀錄，我們都調出來了。`]],
        choices: [
          { t: `配合調查、繳回不當得利（${U.money(fine)}）`, fx: { money: -fine, rep: -5, stress: 15, log: '因同事的內線消息被調查局約談' } },
          { t: '我只是聽聽而已（死不承認）', fx: (gg) => (U.rng(gg.S.seed ^ gg.S.day)() < 0.5
            ? { stress: 10, log: '被調查局約談，最後不起訴' }
            : { money: -fine * 2, rep: -12, stress: 25, log: `內線交易被起訴，罰了 ${U.money(fine * 2)}` }) },
        ] };
    }
    return null;
  }

  // ───────── 掛到遊戲流程 ─────────
  // 開局或讀檔：補狀態
  function attach(g) {
    if (!on(g)) return;
    const E = state(g);
    if (!E.mis) rollMissions(g, g.date().slice(0, 7));
    if (!E.gang) E.gang = gangInit(g);
  }
  // 每天早上（開盤前）：明牌
  function morning(g) {
    if (!on(g)) return;
    const S = g.S, T = state(g).tips;
    if (!state(g).opt.tips || S.day < T.next || !g.M.has(TW_IDX, S.day)) return;
    if (g.queue.length) { T.next = S.day + 1; return; }
    const ev = makeTip(g);
    T.next = S.day + 9 + Math.floor(U.rng(S.seed ^ S.day ^ 0x77)() * 9);
    if (ev) g.queue.push(ev);
  }
  // 每天收盤：散戶帳戶、明牌揭曉、月底結算、生活事件
  function endDay(g) {
    if (!on(g)) return;
    const S = g.S, E = state(g);
    gangStep(g);
    resolveTips(g);
    const ms = E.mis;
    if (ms) { ms.peak = Math.max(ms.peak, S.acct.nav); ms.mdd = Math.max(ms.mdd || 0, 1 - S.acct.nav / ms.peak); }
    const R = E.rnd;
    const due = R.later.filter((x) => S.day >= x.day);
    if (due.length) {
      R.later = R.later.filter((x) => S.day < x.day);
      for (const x of due) { const ev = laterEvent(g, x); if (ev) g.queue.push({ id: `later_${x.kind}_${S.day}`, dynamic: true, ...ev }); }
    }
    if (E.opt.life && S.day >= R.next && !g.queue.length) {
      const ev = lifeEvent(g);
      R.next = S.day + 24 + Math.floor(U.rng(S.seed ^ S.day ^ 0x99)() * 24);
      if (ev) g.queue.push(ev);
    }
    // 明天換月：月底結算
    const nd = S.day + 1 < g.data.dates.length ? g.date(S.day + 1) : null;
    if (nd && nd.slice(0, 7) !== g.date().slice(0, 7)) monthEnd(g, nd.slice(0, 7));
  }

  return { state, attach, morning, endDay, missions, reward, board, holdingOf, NPC, SRC_NAME, recText };
})();
