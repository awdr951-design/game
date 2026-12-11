// 財經網紅頻道：公開喊單，說中漲粉、說錯掉粉；粉絲多了有廣告分潤和業配，也能開付費群（違法，會被抓）。
// 狀態在 G.S.media；挑戰模式不啟用。
//
// 喊單：選一檔股票看多或看空，20 個交易日後用含息報酬結算。同時最多 3 筆。
// 每月：有在喊單的話粉絲自然成長 1%，一個月沒動靜掉 3%；廣告分潤依平台（YouTube 2016 年起、1,000 粉以上才有）。
// 年初可以選擇曬去年的對帳單：賺錢又贏大盤就漲粉，不然會被酸。
// 付費群：粉絲 1 萬以上可開，月費 1,500 元。沒有投顧執照收費報明牌違反投信投顧法，每個月都有機會被抓。
SL.Media = (() => {
  const U = SL.util;
  const on = (g) => !g.S.challenge;
  const CAP = 3, DAYS = 20, FEE = 1500;
  const r100 = (x) => Math.round(x / 100) * 100;

  function state(g) {
    const S = g.S;
    S.media ||= { on: false, subs: 0, calls: [], hist: [], hits: 0, miss: 0, earn: 0, ad: 0, paid: null, paidInc: 0,
      banned: false, next: 0, yr: 0, last: -99, peak: 0, opt: { deal: true }, viral: 0, plat: '' };
    return S.media;
  }
  // 平台跟著年代換（隱藏年代模式一律叫「頻道」）
  function plat(g) {
    if (g.S.mode === 'hidden') return '頻道';
    const d = g.date();
    return d < '2005-01-01' ? 'PTT 股板' : d < '2012-01-01' ? '部落格' : d < '2016-01-01' ? '粉絲專頁' : 'YouTube 頻道';
  }
  // 每位粉絲每月帶來的廣告收入
  function rpm(g) {
    if (g.S.mode !== 'hidden') {
      const d = g.date();
      if (d < '2005-01-01') return 0;
      if (d < '2012-01-01') return 0.04;
      if (d < '2016-01-01') return 0.12;
    }
    return 0.5;
  }
  const fmtSubs = (n) => (n >= 1e4 ? `${(n / 1e4).toFixed(n >= 1e5 ? 0 : 1)} 萬` : U.int(Math.round(n)));

  function start(g) {
    const M = state(g);
    if (M.banned) return { ok: false, msg: '你的帳號被停權了' };
    if (M.on) return { ok: false };
    M.on = true; M.subs = Math.max(M.subs, 50); M.plat = plat(g); M.last = g.S.day; M.next = g.S.day + 60;
    g.log(`開了自己的${M.plat}，開始公開分享操作`);
    g.emit('trade');
    return { ok: true };
  }

  // 喊單
  function canCall(g, key) {
    const M = state(g);
    if (!M.on) return '還沒開頻道';
    if (M.calls.length >= CAP) return `同時最多 ${CAP} 筆喊單`;
    if (!key || !g.available(key) || SL.STOCKS[key]?.index) return '請先在行情列表選一檔股票';
    if (M.calls.some((c) => c.key === key)) return '這檔已經喊過了';
    return null;
  }
  function call(g, key, dir) {
    const M = state(g), why = canCall(g, key);
    if (why) return { ok: false, msg: why };
    M.calls.push({ key, dir, d0: g.S.day, due: g.S.day + DAYS });
    M.last = g.S.day;
    U.toast(`已在${M.plat}公開${dir > 0 ? '看多' : '看空'} ${g.nm(key)}，${DAYS} 個交易日後見真章`);
    g.emit('trade');
    return { ok: true };
  }
  const callRet = (g, c, i = g.S.day) => c.dir * g.M.ret(c.key, c.d0, i);

  function settle(g, c) {
    const S = g.S, M = state(g), L = S.life;
    const r = callRet(g, c);
    const n0 = M.subs;
    let d, tag;
    if (r >= 0.15) { d = n0 * 0.15 + 1500; tag = '爆紅'; M.viral++; }
    else if (r > 0.03) { d = n0 * (0.03 + r * 0.8) + 200; tag = '命中'; }
    else if (r >= -0.03) { d = 0; tag = '持平'; }
    else if (r > -0.15) { d = -n0 * (0.04 + -r); tag = '失準'; }
    else { d = -n0 * 0.18; tag = '翻車'; }
    M.subs = Math.max(10, n0 + d);
    if (r > 0.03) M.hits++; else if (r < -0.03) M.miss++;
    if (M.paid) M.paid.n = Math.max(0, Math.round(M.paid.n * (r > 0.03 ? 1.06 : r < -0.03 ? 0.9 : 1)));
    M.hist.unshift({ key: c.key, dir: c.dir, d0: c.d0, d1: S.day, r, tag, d: Math.round(M.subs - n0) });
    if (M.hist.length > 30) M.hist.length = 30;
    const name = g.nm(c.key), side = c.dir > 0 ? '看多' : '看空';
    if (tag === '爆紅') {
      g.pushNews(`【頻道】你${side}的 ${name} 一個月 ${U.pct(r, 0)}，影片被瘋傳，粉絲暴增到 ${fmtSubs(M.subs)}`, 'up');
      g.log(`喊單爆紅：${side} ${name}，粉絲衝到 ${fmtSubs(M.subs)}`);
      L.rep = U.clamp(L.rep + 2, 0, 100); L.stress = U.clamp(L.stress - 4, 0, 100);
    } else if (tag === '翻車') {
      g.pushNews(`【頻道】${side} ${name} 嚴重翻車（${U.pct(r, 0)}），留言區被酸民洗版`, 'down');
      L.rep = U.clamp(L.rep - 1, 0, 100); L.stress = U.clamp(L.stress + 5, 0, 100);
    } else if (tag === '失準') L.stress = U.clamp(L.stress + 1.5, 0, 100);
    U.toast(`喊單結算：${side} ${name} ${U.pct(r, 1)}，${tag}，粉絲 ${d >= 0 ? '+' : ''}${U.int(Math.round(M.subs - n0))}`, r > 0.03 ? 'good' : r < -0.03 ? 'bad' : '');
    milestone(g, n0);
  }
  function milestone(g, n0) {
    const M = state(g);
    M.peak = Math.max(M.peak, M.subs);
    for (const m of [1e4, 1e5, 1e6]) {
      if (n0 < m && M.subs >= m) {
        g.log(`${M.plat}粉絲突破 ${fmtSubs(m)}`);
        U.toast(`🎉 粉絲突破 ${fmtSubs(m)}！`, 'good');
        g.S.life.rep = U.clamp(g.S.life.rep + 2, 0, 100);
      }
    }
  }

  // 業配
  function dealEvent(g) {
    const S = g.S, M = state(g), d = g.date();
    const rnd = U.rng(S.seed ^ (S.day * 6151) ^ 0xad);
    const hid = S.mode === 'hidden';
    const pool = [
      { t: '券商找你拍開戶推廣', pay: M.subs * 1.2, risk: 0 },
      { t: '出版社請你推薦一本理財書', pay: M.subs * 0.4, risk: 0 },
      { t: '保健食品想請你在影片開頭念一段廣告', pay: M.subs * 0.8, risk: 0.05, bad: '粉絲留言：「財經頻道為什麼在賣葉黃素？」' },
    ];
    if (hid || d >= '2017-01-01') pool.push({ t: '虛擬貨幣交易所開高價找你代言', pay: M.subs * 3, risk: 0.35, bad: '交易所出事倒閉，粉絲的錢拿不回來，全都跑來你的頻道留言' });
    if (M.subs >= 5e4) pool.push({ t: '投顧老師想用你的名義開「飆股帶單群」，抽成給你', pay: M.subs * 4, risk: 0.45, bad: '帶單群的股票被主力倒貨，粉絲集體檢舉，投保中心找上門', law: true });
    const x = pool[Math.floor(rnd() * pool.length)];
    const pay = r100(Math.max(5000, x.pay));
    const accept = (gg) => {
      const blow = U.rng(gg.S.seed ^ gg.S.day ^ 0x5bad)() < x.risk;
      M.earn += pay;
      if (!blow) return { money: pay, log: `${x.t}，收入 ${U.money(pay)}` };
      M.subs *= x.law ? 0.6 : 0.8;
      gg.queue.push({ id: `dealbad_${gg.S.day}`, dynamic: true, title: '業配出事', lines: [['narr', `${x.bad}。`]],
        fx: { rep: x.law ? -10 : -5, stress: x.law ? 20 : 10, money: x.law ? -r100(pay * 1.5) : 0, log: `業配出事${x.law ? `，被罰了 ${U.money(r100(pay * 1.5))}` : ''}` } });
      return { money: pay };
    };
    return {
      id: `deal_${S.day}`, dynamic: true, title: '業配邀約',
      lines: [['narr', `${x.t}，開價 ${U.money(pay)}。`], ['narr', `<small>你的${M.plat}目前有 ${fmtSubs(M.subs)} 粉絲。</small>`]],
      choices: [{ t: `接（${U.money(pay)}）`, fx: accept }, { t: '婉拒，維持頻道的公信力', fx: { rep: 1 } }],
    };
  }

  // 付費群
  function openPaid(g) {
    const M = state(g);
    if (!M.on || M.paid || M.subs < 1e4) return { ok: false, msg: '粉絲 1 萬以上才開得起來' };
    M.paid = { n: Math.round(M.subs * 0.01), d: g.date() };
    g.log(`開了付費 LINE 群（月費 ${U.money(FEE)}），${M.paid.n} 人加入`);
    g.emit('trade');
    return { ok: true };
  }
  function closePaid(g) {
    const M = state(g);
    if (!M.paid) return;
    g.log(`收掉付費群（共收了 ${U.money(M.paidInc)}）`);
    M.paid = null; g.emit('trade');
  }

  function monthly(g) {
    const S = g.S, M = state(g);
    if (!M.on) return;
    const n0 = M.subs;
    M.subs *= S.day - M.last <= 30 ? 1.01 : 0.97;
    const p = plat(g);
    if (p !== M.plat) { g.log(`把${M.plat}搬到${p}`); M.plat = p; }
    let inc = M.subs >= 1000 ? M.subs * rpm(g) : 0;
    M.ad += inc;
    if (M.paid) {
      M.paid.n = Math.max(0, Math.round(M.paid.n * 0.97 + M.subs * 0.0005));
      const pi = M.paid.n * FEE;
      inc += pi; M.paidInc += pi;
      const rnd = U.rng(S.seed ^ (S.day * 3307) ^ 0xbad);
      if (rnd() < 0.012 + M.paid.n / 25000 && !g.queue.length) {
        const fine = Math.round(Math.max(500000, M.paidInc * 0.8) / 10000) * 10000;
        g.queue.push({ id: `paidban_${S.day}`, dynamic: true, title: '非法投顧',
          lines: [['agent', `${S.life.name}，你沒有投顧執照，卻收費報明牌，已經違反投信投顧法。`],
            ['narr', '你的付費群被勒令解散，頻道也被平台停權。']],
          choices: [{ t: `認罪協商（繳 ${U.money(fine)}）`, fx: () => { M.paid = null; M.on = false; M.banned = true; M.calls = [];
            return { money: -fine, rep: -15, stress: 25, log: `非法投顧被抓，頻道停權，繳了 ${U.money(fine)}` }; } }] });
      }
    }
    inc = Math.round(inc);
    if (inc > 0) { g.addMoney(inc); M.earn += inc; }
    milestone(g, n0);
  }

  function morning(g) {
    if (!on(g)) return;
    const S = g.S, M = state(g), last = S.life.years.at(-1);
    // 年初：要不要曬去年的對帳單
    if (M.on && last && last.y === g.year() - 1 && M.yr !== last.y && M.subs >= 300) {
      M.yr = last.y;
      const win = last.ret > Math.max(last.tw, 0);
      g.queue.push({ id: `bill_${last.y}`, dynamic: true, title: '曬對帳單',
        lines: [['narr', `粉絲敲碗：「${g.yearLabel(last.y)}賺多少？敢不敢曬對帳單？」`],
          ['narr', `你去年 ${U.pct(last.ret, 1)}，大盤 ${U.pct(last.tw, 1)}。`]],
        choices: [
          { t: '曬！', fx: (gg) => {
            const n0 = M.subs;
            M.subs *= win ? 1.05 + U.clamp(last.ret - last.tw, 0, 0.3) : 0.88;
            milestone(gg, n0);
            return win ? { rep: 2, stress: -3, log: `曬出${gg.yearLabel(last.y)}對帳單 ${U.pct(last.ret, 1)}，粉絲增加到 ${fmtSubs(M.subs)}` }
              : { stress: 5, log: `曬出${gg.yearLabel(last.y)}對帳單，輸給大盤被酸` };
          }, reply: [['narr', win ? '留言區一片「神」「收我為徒」。' : last.ret < 0 ? '「賠錢還敢開頻道？」「反指標認證」。你默默關掉留言通知。' : '「輸大盤還敢開頻道？」「不如買大盤」。你默默關掉留言通知。']] },
          { t: '不曬，低調', fx: () => { M.subs *= 0.98; return {}; } },
        ] });
    }
  }
  function endDay(g) {
    if (!on(g)) return;
    const S = g.S, M = state(g);
    if (!M.on) return;
    for (const c of [...M.calls]) if (S.day >= c.due) { M.calls = M.calls.filter((x) => x !== c); settle(g, c); }
    const nd = S.day + 1 < g.data.dates.length ? g.date(S.day + 1) : null;
    if (nd && nd.slice(0, 7) !== g.date().slice(0, 7)) monthly(g);
    if (M.opt.deal && M.on && M.subs >= 2e4 && S.day >= M.next && !g.queue.length) {
      M.next = S.day + 80 + Math.floor(U.rng(S.seed ^ S.day ^ 0xde)() * 80);
      g.queue.push(dealEvent(g));
    }
  }
  function attach(g) { if (on(g)) state(g); }

  return { state, attach, morning, endDay, start, call, canCall, callRet, openPaid, closePaid, plat, fmtSubs, CAP, DAYS, FEE };
})();
