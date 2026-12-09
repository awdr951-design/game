// 台指期貨：選「加權指數」就能下單。
// 以加權指數成交（不模擬期現貨價差），市價單滑價 1 點。
//   大台 200 元 / 點；小台 50 元 / 點（2001-04-09 起）
//   原始保證金 ≈ 契約價值 7%（取到千元），維持保證金 = 原始的 77%
//   每天 13:30 依收盤價結算損益進保證金帳戶；權益低於維持保證金 → 追繳，不補就隔天開盤砍倉
//   盤中風險指標（權益 / 原始保證金）低於 25% → 券商直接砍倉
//   每月第三個星期三結算；預設自動轉倉到下個月（收兩邊的手續費與期交稅）
SL.Fut = (() => {
  const U = SL.util, A = SL.Account, IDX = A.FUT_IDX, FUT = A.FUT;
  const IM_RATE = 0.07, MM_RATIO = 0.77, CUT_LINE = 0.25, TAX = 0.00002, SLIP = 1;
  const MTX_FROM = '2001-04-09';

  function st(G) {
    const a = G.S.acct;
    a.fut ||= { eq: 0, pos: {}, realized: 0, fees: 0, n: 0, lastD: G.date(Math.max(0, G.S.day - 1)), roll: true, cut: false, log: [], best: 0 };
    return a.fut;
  }
  const types = (G) => (G.date() >= MTX_FROM ? ['TX', 'MTX'] : ['TX']);
  const im = (t, px) => Math.ceil((px * FUT[t].mult * IM_RATE) / 1000) * 1000;
  const mm = (t, px) => Math.round(im(t, px) * MM_RATIO);
  const imTotal = (f, px) => Object.entries(f.pos).reduce((s, [t, p]) => s + Math.abs(p.q) * im(t, px), 0);
  const unreal = (f, px) => Object.entries(f.pos).reduce((s, [t, p]) => s + p.q * FUT[t].mult * (px - p.last), 0);
  const has = (f) => !!f && Object.values(f.pos).some((p) => p.q);
  const equity = (f, px) => f.eq + unreal(f, px);
  const risk = (f, px) => { const need = imTotal(f, px); return need > 0 ? equity(f, px) / need : Infinity; };
  const cost = (t, n, px) => n * FUT[t].fee + Math.round(n * px * FUT[t].mult * TAX);
  const px = (G) => G.price(IDX);

  // 第三個星期三
  function thirdWed(ym) {
    const d = new Date(ym + '-01T00:00:00');
    const first = (3 - d.getDay() + 7) % 7 + 1;
    return `${ym}-${String(first + 14).padStart(2, '0')}`;
  }
  function nextSettle(G) {
    const ym = G.date().slice(0, 7);
    if (G.date() <= thirdWed(ym)) return thirdWed(ym);
    let [y, m] = ym.split('-').map(Number);
    if (++m > 12) { m = 1; y++; }
    return thirdWed(`${y}-${String(m).padStart(2, '0')}`);
  }

  function addLog(G, f, e) {
    f.log.unshift({ d: G.date(), t: G.clock().time || '', ...e });
    if (f.log.length > 60) f.log.length = 60;
  }

  // 成交（不檢查開盤與資金；mid 是現在的指數）
  function fill(G, t, dq, mid, why) {
    const f = st(G), a = G.S.acct, mult = FUT[t].mult;
    const p = (f.pos[t] ||= { q: 0, avg: 0, last: mid });
    const fx = why === 'settle' ? mid : Math.round(mid) + (dq > 0 ? SLIP : -SLIP); // 期貨一檔 1 點
    let pnl = 0, closed = 0;
    if (p.q && Math.sign(p.q) !== Math.sign(dq)) {
      closed = Math.min(Math.abs(p.q), Math.abs(dq));
      const sg = Math.sign(p.q);
      f.eq += sg * closed * mult * (fx - p.last);
      pnl = sg * closed * mult * (fx - p.avg);
      p.q -= sg * closed;
    }
    const open = Math.abs(dq) - closed, sg = Math.sign(dq);
    if (open) {
      if (!p.q) { p.last = mid; p.avg = fx; }
      else p.avg = (Math.abs(p.q) * p.avg + open * fx) / (Math.abs(p.q) + open);
      f.eq += sg * open * mult * (p.last - fx); // 新倉的基準對齊到 last
      p.q += sg * open;
      const need = open * im(t, mid);
      a.cash -= need; f.eq += need;
    }
    const fee = cost(t, Math.abs(dq), fx);
    a.cash -= fee; f.fees += fee; a.fees += fee;
    f.realized += pnl; f.n++;
    if (closed) {
      f.best = Math.max(f.best, pnl - fee);
      // 平倉後：沒部位就把保證金帳戶全部轉回現金；還有部位就轉回超過原始保證金的部分
      if (!has(f)) { a.cash += f.eq; f.eq = 0; }
      else { const ex = f.eq - imTotal(f, mid); if (ex > 0) { a.cash += ex; f.eq -= ex; } }
    }
    if (!p.q) p.avg = 0;
    addLog(G, f, { k: t, q: dq, px: fx, pnl: closed ? Math.round(pnl - fee) : null, why });
    return { ok: true, px: fx, pnl: closed ? pnl - fee : null, fee, closed, open };
  }

  // 下單（市價）：dq > 0 買進、< 0 賣出
  function trade(G, t, dq) {
    dq = Math.trunc(dq);
    if (!G.isOpen(IDX)) return { ok: false, msg: G.S.closed ? '今天已經收盤了' : G.started(IDX) ? '台股已經收盤了' : '台股還沒開盤' };
    if (!types(G).includes(t)) return { ok: false, msg: '小型台指 2001 年 4 月才上市' };
    if (!dq) return { ok: false, msg: '請輸入口數' };
    const f = st(G), mid = px(G), p = f.pos[t];
    const closed = p?.q && Math.sign(p.q) !== Math.sign(dq) ? Math.min(Math.abs(p.q), Math.abs(dq)) : 0;
    const open = Math.abs(dq) - closed;
    const need = open * im(t, mid) + cost(t, Math.abs(dq), mid);
    if (open && need > G.S.acct.cash + 1e-6) return { ok: false, msg: `保證金不足：要 ${U.money(need)}，現金只有 ${U.money(G.S.acct.cash)}` };
    const r = fill(G, t, dq, mid, 'trade');
    G.emit('trade');
    if (r.pnl != null && Math.abs(r.pnl) > G.value() * 0.05) G.log(`台指期${FUT[t].name}平倉 ${Math.abs(r.closed)} 口，${r.pnl > 0 ? '賺' : '賠'} ${U.money(Math.abs(r.pnl))}`);
    return r;
  }
  function closeAll(G, mid, why) {
    const f = st(G);
    let pnl = 0;
    for (const [t, p] of Object.entries(f.pos)) if (p.q) pnl += fill(G, t, -p.q, mid, why).pnl || 0;
    return pnl;
  }
  const flat = (G, t) => { const p = st(G).pos[t]; return p?.q ? trade(G, t, -p.q) : { ok: false, msg: '沒有部位' }; };

  // 盤中每一秒：風險指標跌破 25% 就砍倉
  function tick(G) {
    const f = G.S.acct.fut;
    if (!has(f) || !G.M.has(IDX, G.S.day)) return;
    const mid = px(G);
    if (risk(f, mid) >= CUT_LINE) return;
    const pnl = closeAll(G, mid, 'cut');
    G.S.life.flags.fut_cut = true;
    G.S.life.stress = U.clamp(G.S.life.stress + 15, 0, 100);
    G.log(`台指期風險指標跌破 25%，盤中被砍倉，損益 ${U.money(pnl)}`);
    U.toast('台指期風險指標跌破 25%，被券商盤中砍倉', 'bad');
    G.queue.push({ id: `futcut_${G.S.day}`, dynamic: true, title: '盤中砍倉',
      lines: [['narr', `${G.clock().time}，期貨商的風控系統直接幫你平倉。加權指數 ${U.price(mid)}，這一趟的損益是 ${U.money(pnl)}。`],
        ['narr', '你連電話都還沒接到。期貨的世界不會等你補錢。']], fx: {} });
  }

  // 台股開盤：昨天追繳沒補的部位砍掉
  function open(G) {
    const f = G.S.acct.fut;
    if (!f?.cut) return;
    f.cut = false;
    if (!has(f) || !G.M.has(IDX, G.S.day)) return;
    const pnl = closeAll(G, px(G), 'cut');
    G.S.life.flags.fut_cut = true;
    G.log(`台指期追繳沒補，開盤被砍倉，損益 ${U.money(pnl)}`);
    U.toast('台指期追繳沒補，開盤被砍倉', 'bad');
  }

  // 台股收盤：結算今天的損益、到期結算 / 轉倉、追繳
  function close(G) {
    const S = G.S, f = S.acct.fut;
    if (!f || !G.M.has(IDX, S.day)) return;
    const c = G.M.close(IDX, S.day), d = G.date(), ym = d.slice(0, 7);
    for (const [t, p] of Object.entries(f.pos)) if (p.q) { f.eq += p.q * FUT[t].mult * (c - p.last); p.last = c; }
    const tw = thirdWed(ym), prevD = f.lastD || '';
    f.lastD = d;
    if (d >= tw && prevD < tw) {
      if (has(f)) {
        if (f.roll) {
          let fee = 0;
          for (const [t, p] of Object.entries(f.pos)) if (p.q) fee += 2 * cost(t, Math.abs(p.q), c);
          S.acct.cash -= fee; f.fees += fee; S.acct.fees += fee;
          addLog(G, f, { k: '', q: 0, px: c, pnl: null, why: 'roll', fee });
          U.toast(`台指期到期，自動轉倉到下個月（手續費與期交稅 ${U.money(fee)}）`);
        } else {
          const pnl = closeAll(G, c, 'settle');
          G.log(`台指期到期結算，損益 ${U.money(pnl)}`);
          U.toast(`台指期到期結算，損益 ${U.money(pnl)}`, pnl >= 0 ? 'good' : 'bad');
        }
      }
    }
    if (!has(f) || f.mc === S.day) return;
    const need = imTotal(f, c), eq = f.eq;
    if (eq >= need * MM_RATIO) return;
    f.mc = S.day;
    const gap = Math.ceil(need - eq);
    G.queue.push({
      id: `futmc_${S.day}`, dynamic: true, title: '期貨追繳',
      lines: [['narr', `期貨營業員打來：「你的保證金帳戶剩 ${U.money(eq)}，低於維持保證金 ${U.money(need * MM_RATIO)}。」`],
        ['narr', `要補 ${U.money(gap)} 回到原始保證金。不補的話，明天開盤就幫你平倉。`]],
      choices: [
        { t: `補繳 ${U.money(gap)}`, req: (g) => g.spendable() >= gap, reqText: '現金不夠',
          fx: (g) => { g.S.acct.cash -= gap; f.eq += gap; g.log(`台指期追繳，補了 ${U.money(gap)}`); return { stress: 10 }; } },
        { t: '不補，明天開盤平倉', fx: () => { f.cut = true; return { stress: 5 }; } },
      ],
    });
  }

  function info(G) {
    const f = st(G), mid = px(G) || G.M.close(IDX, G.S.day);
    return { f, mid, types: types(G), im: (t) => im(t, mid), mm: (t) => mm(t, mid), cost: (t, n) => cost(t, n, mid),
      equity: equity(f, mid), need: imTotal(f, mid), risk: risk(f, mid), has: has(f), settle: nextSettle(G),
      upnl: (t) => { const p = f.pos[t]; return p?.q ? p.q * FUT[t].mult * (mid - p.avg) : 0; } };
  }

  return { st, trade, flat, tick, open, close, info, has, FUT, IDX, MTX_FROM, SLIP };
})();
