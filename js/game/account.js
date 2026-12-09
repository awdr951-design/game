// 個人帳戶：現股、融資、融券、手續費、證交稅、估值
// 金額一律新台幣；美股價格是美元，交易時用當天匯率換算（fx 由呼叫端傳入）。
//
// 融資（只限台股）：上市股自備四成、借六成；上櫃股自備五成、借五成。年利率 6.5%。
//   pos[key] = { qty, cost（含借的錢的總成本）, loan（融資餘額）, open（開始持有日） }
//   維持率 = 市值 / 融資餘額，低於 130% 追繳。
// 融券（只限台股）：繳九成保證金，賣出的價款也押在券商；另收借券費 0.08%。
//   shorts[key] = { qty, proceeds（押著的賣出價款）, deposit（保證金）, open }
//   維持率 =（價款 + 保證金）/ 現值，低於 130% 追繳。
SL.Account = (() => {
  const isUS = (key) => key.startsWith('US:');
  const isETF = (key) => !!SL.STOCKS[key]?.etf;

  const rules = {
    lot: (key) => (isUS(key) ? 1 : 1000),
    feeRate: (key) => (isUS(key) ? 0.001 : 0.001425),
    minFee: (key) => (isUS(key) ? 0 : 20),
    taxRate: (key) => (isUS(key) ? 0 : isETF(key) ? 0.001 : 0.003),
    marginOK: (key) => !isUS(key),
    loanRatio: (otc) => (otc ? 0.5 : 0.6),
    shortDeposit: 0.9,
    borrowFee: 0.0008,
    marginRate: 0.065,
    callLine: 1.3,     // 追繳線
    restoreLine: 1.66, // 補到這個維持率
  };

  function create(capital) {
    return {
      cash: capital, deposits: 0, pos: {}, shorts: {}, orders: [], plans: [],
      trades: [], realized: 0, fees: 0, divs: 0, interest: 0, marginInt: 0,
      nav: 1, navPeak: 1, maxDD: 0, navHist: [], valHist: [],
    };
  }

  // price(key) → 新台幣計的每股價格
  function longValue(a, price) {
    let s = 0;
    for (const [key, p] of Object.entries(a.pos)) s += p.qty * (price(key) || 0) - (p.loan || 0);
    return s;
  }
  function shortValue(a, price) {
    let s = 0;
    for (const [key, p] of Object.entries(a.shorts || {})) s += p.proceeds + p.deposit - p.qty * (price(key) || 0);
    return s;
  }
  // 當沖先賣後買：賣出的錢已經進現金，欠著的股票是負債
  function dshortValue(a, price) {
    let s = 0;
    for (const [key, p] of Object.entries(a.dshort || {})) s -= p.qty * (price(key) || 0);
    return s;
  }
  // 台指期：每口大台 200 元 / 點、小台 50 元 / 點；保證金帳戶 eq 已含每天收盤結算的損益
  const FUT = { TX: { mult: 200, fee: 50, name: '大台' }, MTX: { mult: 50, fee: 25, name: '小台' } };
  const FUT_IDX = 'TW:^TWII';
  function futValue(a, price) {
    const f = a.fut;
    if (!f) return 0;
    let s = f.eq;
    const px = price(FUT_IDX);
    for (const [t, p] of Object.entries(f.pos)) if (p.q) s += p.q * FUT[t].mult * ((px || p.last) - p.last);
    return s;
  }
  function futExposure(a, price) {
    const f = a.fut;
    if (!f) return 0;
    const px = price(FUT_IDX) || 0;
    return Object.entries(f.pos).reduce((s, [t, p]) => s + Math.abs(p.q) * FUT[t].mult * px, 0);
  }
  // a.pend：新股抽籤預扣、還沒拿到股票的錢
  const value = (a, price) => a.cash + (a.pend || 0) + longValue(a, price) + shortValue(a, price) + dshortValue(a, price) + futValue(a, price);
  // 曝險（多空都算）
  function exposure(a, price) {
    let s = futExposure(a, price);
    for (const [key, p] of Object.entries(a.pos)) s += p.qty * (price(key) || 0);
    for (const [key, p] of Object.entries(a.shorts || {})) s += p.qty * (price(key) || 0);
    for (const [key, p] of Object.entries(a.dshort || {})) s += p.qty * (price(key) || 0);
    return s;
  }
  const loans = (a) => Object.values(a.pos).reduce((s, p) => s + (p.loan || 0), 0);

  function fee(key, gross, min = rules.minFee(key)) { return Math.max(min, Math.round(gross * rules.feeRate(key))); }

  // 可買股數；loanRatio = 融資借款比例，credit = 當沖額度（可以先用、收盤前要沖掉）
  function maxBuy(a, key, px, fx, loanRatio = 0, credit = 0) {
    const unit = px * fx * (1 - loanRatio + rules.feeRate(key));
    return Math.max(0, Math.floor((a.cash + credit - rules.minFee(key)) / unit));
  }
  function maxShort(a, key, px) {
    return Math.max(0, Math.floor((a.cash - rules.minFee(key)) / (px * (rules.shortDeposit + 0.001))));
  }

  function buy(a, key, qty, px, fx, i, date, o = {}) {
    qty = Math.floor(qty);
    if (!(qty > 0)) return { ok: false, msg: '請輸入股數' };
    const gross = px * qty * fx;
    const f = fee(key, gross, o.minFee);
    const loan = o.loanRatio ? Math.round(gross * o.loanRatio) : 0;
    const need = gross - loan + f;
    if (need > a.cash + (o.credit || 0) + 1e-6) return { ok: false, msg: o.credit ? '超過當沖額度' : '現金不足' };
    const p = (a.pos[key] ||= { qty: 0, cost: 0, loan: 0, open: date });
    p.qty += qty; p.cost += gross + f; p.loan = (p.loan || 0) + loan;
    // 記下今天買進的股數（今天賣掉就算當沖）
    if (p.tqDay !== i) { p.tqDay = i; p.tq = 0; }
    p.tq += qty;
    a.cash -= need; a.fees += f;
    a.trades.push({ i, date, key, side: 'B', qty, px, amt: Math.round(gross + f), loan: loan || undefined, why: o.why });
    return { ok: true, total: gross + f, need, fee: f, loan };
  }

  // 今天買、今天賣的那部分是當沖：dtRate = 當沖證交稅率
  const todayQty = (p, i) => (p.tqDay === i ? p.tq || 0 : 0);

  function sell(a, key, qty, px, fx, i, date, why, dtRate = null) {
    const p = a.pos[key];
    qty = Math.floor(qty);
    if (!p || !(qty > 0)) return { ok: false, msg: '沒有持股' };
    if (qty > p.qty) return { ok: false, msg: '持股不足' };
    const gross = px * qty * fx;
    const f = fee(key, gross);
    const dtq = dtRate != null ? Math.min(qty, todayQty(p, i)) : 0;
    const tax = Math.round(gross * ((dtq * dtRate + (qty - dtq) * rules.taxRate(key)) / qty));
    if (dtq) p.tq -= dtq;
    const net = gross - f - tax;
    const part = qty / p.qty;
    const costPart = p.cost * part;
    const repay = (p.loan || 0) * part;
    const pnl = net - costPart;
    const hold = Math.round((new Date(date) - new Date(p.open || date)) / 864e5);
    a.realized += pnl; a.fees += f + tax;
    p.cost -= costPart; p.qty -= qty; p.loan = (p.loan || 0) - repay;
    a.cash += net - repay;
    a.trades.push({ i, date, key, side: 'S', qty, px, amt: Math.round(net), pnl: Math.round(pnl), hold, why, dt: dtq > 0 || undefined });
    if (p.qty <= 0) delete a.pos[key];
    return { ok: true, net, pnl, fee: f, tax, repay };
  }

  // 當沖先賣後買：先賣出手上沒有的股票，收盤前要買回
  function dtShort(a, key, qty, px, i, date, dtRate) {
    qty = Math.floor(qty);
    if (!(qty > 0)) return { ok: false, msg: '請輸入股數' };
    const gross = px * qty;
    const f = fee(key, gross), tax = Math.round(gross * dtRate);
    const s = ((a.dshort ||= {})[key] ||= { qty: 0, proceeds: 0, day: i });
    s.qty += qty; s.proceeds += gross - f - tax;
    a.cash += gross - f - tax; a.fees += f + tax;
    a.trades.push({ i, date, key, side: 'DS', qty, px, amt: Math.round(gross - f - tax), dt: true });
    return { ok: true };
  }
  function dtCover(a, key, qty, px, i, date, why) {
    const s = a.dshort?.[key];
    qty = Math.floor(qty);
    if (!s || !(qty > 0)) return { ok: false, msg: '沒有先賣的部位' };
    qty = Math.min(qty, s.qty);
    const gross = px * qty, f = fee(key, gross);
    const part = qty / s.qty, proceeds = s.proceeds * part;
    const pnl = proceeds - gross - f;
    a.cash -= gross + f; a.fees += f; a.realized += pnl;
    s.qty -= qty; s.proceeds -= proceeds;
    a.trades.push({ i, date, key, side: 'DC', qty, px, amt: Math.round(gross + f), pnl: Math.round(pnl), why, dt: true, hold: 0 });
    if (s.qty <= 0) delete a.dshort[key];
    return { ok: true, pnl, qty };
  }

  // 融券賣出
  function short(a, key, qty, px, i, date) {
    qty = Math.floor(qty);
    if (!(qty > 0)) return { ok: false, msg: '請輸入股數' };
    const gross = px * qty;
    const f = fee(key, gross), tax = Math.round(gross * rules.taxRate(key)), bf = Math.round(gross * rules.borrowFee);
    const deposit = Math.round(gross * rules.shortDeposit);
    if (deposit > a.cash + 1e-6) return { ok: false, msg: '保證金不足' };
    const s = ((a.shorts ||= {})[key] ||= { qty: 0, proceeds: 0, deposit: 0, open: date });
    s.qty += qty; s.proceeds += gross - f - tax - bf; s.deposit += deposit;
    a.cash -= deposit; a.fees += f + tax + bf;
    a.trades.push({ i, date, key, side: 'SS', qty, px, amt: Math.round(gross) });
    return { ok: true, deposit, fee: f + tax + bf };
  }

  // 融券買回
  function cover(a, key, qty, px, i, date, why) {
    const s = a.shorts?.[key];
    qty = Math.floor(qty);
    if (!s || !(qty > 0)) return { ok: false, msg: '沒有融券部位' };
    if (qty > s.qty) return { ok: false, msg: '超過融券股數' };
    const gross = px * qty;
    const f = fee(key, gross);
    const part = qty / s.qty;
    const proceeds = s.proceeds * part, deposit = s.deposit * part;
    const pnl = proceeds - gross - f;
    const hold = Math.round((new Date(date) - new Date(s.open || date)) / 864e5);
    a.cash += proceeds + deposit - gross - f;
    a.realized += pnl; a.fees += f;
    s.qty -= qty; s.proceeds -= proceeds; s.deposit -= deposit;
    a.trades.push({ i, date, key, side: 'C', qty, px, amt: Math.round(gross + f), pnl: Math.round(pnl), hold, why });
    if (s.qty <= 0) delete a.shorts[key];
    return { ok: true, pnl, fee: f };
  }

  // 維持率
  const longRatio = (p, px) => (p.loan > 0 ? (p.qty * px) / p.loan : Infinity);
  const shortRatio = (s, px) => (s.qty > 0 ? (s.proceeds + s.deposit) / (s.qty * px) : Infinity);

  return { rules, create, value, longValue, shortValue, exposure, loans, buy, sell, short, cover, dtShort, dtCover,
    todayQty, maxBuy, maxShort, longRatio, shortRatio, isUS, isETF, fee, FUT, FUT_IDX, futValue, futExposure };
})();
