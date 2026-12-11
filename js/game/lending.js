// 借券出借：把抱著的台股借給券商（給想放空的人），賺出借費。狀態在 G.S.lend；挑戰模式不啟用。
//
// 2003 年 7 月起開放。以整張委託出借，自己定費率：比行情低容易被借走，比行情高可能等很久。
// 借出後每個交易日累計費用（年費率 ÷ 250），券商抽 20%，還券時一次入帳。借方平均三個月左右會還券，最長半年。
// 借出中的股票照樣可以賣：賣掉的部分會自動召回。也可以主動召回，3 個交易日後還券。
// 除權息由借方用「權益補償」還給你，金額一樣；但最後過戶日當天借出中的股數領不到股東會紀念品。
// 融資買進的股票已經是擔保品，不能出借。
SL.Lend = (() => {
  const U = SL.util;
  const OPEN = '2003-07-01', CUT = 0.2, RECALL = 3, MAXD = 120;
  const on = (g) => !g.S.challenge;
  function hash(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

  function state(g) {
    g.S.lend ||= { list: [], inc: 0, n: 0, seq: 0 };
    return g.S.lend;
  }
  const opened = (g) => g.date() >= OPEN;
  const can = (g, key) => key.startsWith('TW:') && !SL.STOCKS[key]?.index;

  // 行情費率：波動大的股票想放空的人多，費率高；每檔每季有一點隨機
  function mktRate(g, key, i = g.S.day) {
    const s = g.M.s(key);
    if (!s) return 0.01;
    let n = 0, sum = 0, sq = 0;
    for (let j = i; j > Math.max(s.s, i - 60) && n < 40; j--) {
      const c = g.M.change(key, j);
      if (!g.M.has(key, j)) continue;
      sum += c; sq += c * c; n++;
    }
    const vol = n > 5 ? Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2) * 250) : 0.3;
    const q = Math.floor(i / 60);
    const noise = U.rng(hash(key) ^ Math.imul(q, 2654435761) ^ g.S.seed)();
    const r = (0.001 + vol * vol * 0.08) * (0.5 + noise) + (SL.STOCKS[key]?.etf ? 0 : 0.0015);
    return +U.clamp(r, 0.001, 0.12).toFixed(4);
  }
  const reserved = (g, key) => state(g).list.reduce((s, x) => s + (x.key === key ? x.qty : 0), 0);
  const lentOut = (g, key) => state(g).list.reduce((s, x) => s + (x.key === key && x.st !== 'wait' ? x.qty : 0), 0);
  function lendable(g, key) {
    const p = g.S.acct.pos[key];
    if (!p || !can(g, key) || (p.loan || 0) > 0) return 0;
    return Math.max(0, Math.floor((p.qty - reserved(g, key)) / 1000) * 1000);
  }

  function offer(g, key, lots, rate) {
    if (!opened(g)) return { ok: false, msg: '借券出借 2003 年 7 月才開放' };
    const qty = Math.floor(lots) * 1000;
    if (!(qty > 0)) return { ok: false, msg: '至少出借 1 張' };
    if (qty > lendable(g, key)) return { ok: false, msg: (g.S.acct.pos[key]?.loan || 0) > 0 ? '融資買進的股票不能出借' : '可出借的張數不夠' };
    const L = state(g);
    L.list.push({ id: ++L.seq, key, qty, rate: +rate, st: 'wait', d0: g.S.day, acc: 0 });
    U.toast(`已委託出借 ${g.nm(key)} ${qty / 1000} 張，年費率 ${U.pct(rate, 2, false)}`);
    g.emit('trade');
    return { ok: true };
  }
  // 結算一筆：把累計的費用入帳
  function pay(g, x, why) {
    const L = state(g), a = g.S.acct;
    const net = Math.round(x.acc * (1 - CUT));
    if (net > 0) { a.cash += net; L.inc += net; }
    L.list = L.list.filter((y) => y !== x);
    if (x.st !== 'wait' && net > 0 && why) U.toast(`${g.nm(x.key)} 還券（${why}），出借收入 ${U.money(net)}`, 'good');
    return net;
  }
  function cancel(g, id) {
    const x = state(g).list.find((y) => y.id === id);
    if (!x) return;
    if (x.st === 'wait') { state(g).list = state(g).list.filter((y) => y !== x); U.toast('已取消出借委託'); }
    else if (x.st === 'out') { x.st = 'recall'; x.ret = g.S.day + RECALL; U.toast(`已召回 ${g.nm(x.key)}，${RECALL} 個交易日後還券`); }
    g.emit('trade');
  }

  function endDay(g) {
    if (!on(g) || !opened(g)) return;
    const S = g.S, L = state(g), a = S.acct;
    // 股票賣掉、減資或被處分：多出來的出借先取消委託，不夠再強制還券
    const keys = [...new Set(L.list.map((x) => x.key))];
    for (const key of keys) {
      let over = reserved(g, key) - (a.pos[key]?.qty || 0);
      if (over <= 0) continue;
      const mine = L.list.filter((x) => x.key === key).sort((p, q) => (p.st === 'wait' ? -1 : 0) - (q.st === 'wait' ? -1 : 0) || q.d0 - p.d0);
      for (const x of mine) {
        if (over <= 0) break;
        if (x.qty <= over) { over -= x.qty; pay(g, x, '股票賣掉，自動召回'); }
        else { const part = x.acc * (over / x.qty); const fake = { ...x, acc: part }; pay(g, fake); x.acc -= part; x.qty -= over; over = 0; }
      }
    }
    for (const x of [...L.list]) {
      if (!g.M.has(x.key, S.day)) continue;
      const rnd = U.rng(S.seed ^ Math.imul(S.day, 7919) ^ x.id * 104729);
      const mk = mktRate(g, x.key);
      if (x.st === 'wait') {
        const p = U.clamp(0.12 * Math.exp(-3 * Math.max(0, x.rate / mk - 1)) * (1 + Math.max(0, 1 - x.rate / mk) * 2), 0.005, 0.6);
        if (rnd() < p) { x.st = 'out'; x.d1 = S.day; L.n++; U.toast(`${g.nm(x.key)} ${x.qty / 1000} 張借出去了，年費率 ${U.pct(x.rate, 2, false)}`, 'good'); }
        continue;
      }
      x.acc += x.qty * g.M.close(x.key, S.day) * x.rate / 250;
      if (x.st === 'recall' && S.day >= x.ret) pay(g, x, '召回');
      else if (x.st === 'out' && (S.day - x.d1 >= MAXD || rnd() < 1 / 70)) pay(g, x, S.day - x.d1 >= MAXD ? '到期' : '借方還券');
    }
  }
  function attach(g) { if (on(g)) state(g); }

  return { state, attach, endDay, offer, cancel, mktRate, lendable, lentOut, reserved, opened, can, OPEN, CUT };
})();
