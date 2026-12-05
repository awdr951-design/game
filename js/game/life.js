// 人生系統：現金利息、房子與車子、每年固定會發生的開銷事件
SL.Life = (() => {
  const U = SL.util;

  // 約略的台灣一年期定存利率（%）；之後的年份沿用最近一年
  const RATES = { 2000: 5.0, 2001: 3.5, 2002: 2.0, 2003: 1.4, 2004: 1.5, 2005: 1.9, 2006: 2.2, 2007: 2.6,
    2008: 2.4, 2009: 0.9, 2010: 1.0, 2011: 1.3, 2012: 1.36, 2013: 1.36, 2014: 1.36, 2015: 1.3, 2016: 1.05,
    2017: 1.04, 2018: 1.04, 2019: 1.04, 2020: 0.8, 2021: 0.78, 2022: 1.2, 2023: 1.58, 2024: 1.7, 2025: 1.7 };
  const lookup = (table, y) => { while (y > 1999 && table[y] == null) y--; return table[y] ?? 1; };
  const rate = (y) => lookup(RATES, y) / 100;
  const houseIdx = (y) => lookup(SL.HOUSE_INDEX, y);

  // 房子：2007 年的價格（之後依房價指數漲跌），頭期兩成、貸款 20 年、利率 2%
  const HOUSES = [
    { id: 'studio', name: '小套房', base: 4500000 },
    { id: 'two', name: '兩房公寓', base: 7500000 },
    { id: 'three', name: '三房電梯大樓', base: 12000000 },
  ];
  const CARS = [
    { id: 'local', name: '國產休旅車', price: 900000 },
    { id: 'import', name: '進口房車', price: 2500000 },
  ];
  const MORTGAGE = { years: 20, rate: 0.02 };

  // 舊存檔的房子格式 {cost, lev, year} 轉成新格式
  function migrate(L) {
    const h = L.house;
    if (h && h.cost != null && h.price == null) {
      const price = h.cost * (h.lev || 5);
      L.house = { name: '兩房公寓', price, loan: price - h.cost, loan0: price - h.cost, y0: h.year };
    }
  }

  function houseValue(G) {
    const h = G.S.life.house;
    if (!h) return 0;
    return h.price * houseIdx(G.year()) / houseIdx(h.y0);
  }
  const houseEquity = (G) => (G.S.life.house ? houseValue(G) - G.S.life.house.loan : 0);
  function carValue(G) {
    const c = G.S.life.car;
    if (!c) return 0;
    const yrs = (new Date(G.date()) - new Date(c.date)) / (365.25 * 864e5);
    return c.price * Math.pow(0.85, yrs);
  }

  // 事件或資產頁買房：自備 down、其餘貸款
  function registerHouse(G, price, down, name = '兩房公寓') {
    G.S.life.house = { name, price, loan: price - down, loan0: price - down, y0: G.year() };
  }
  const housePrice = (G, tier) => Math.round(tier.base * houseIdx(G.year()) / SL.HOUSE_INDEX[2007] / 10000) * 10000;

  function buyHouse(G, id) {
    const t = HOUSES.find((h) => h.id === id);
    if (!t || G.S.life.house) return { ok: false, msg: '已經有房子了' };
    const price = housePrice(G, t);
    const down = Math.round(price * 0.2), fee = Math.round(price * 0.02);
    if (G.spendable() < down + fee) return { ok: false, msg: `現金不足（頭期款加規費要 ${U.money(down + fee)}）` };
    G.addMoney(-(down + fee));
    registerHouse(G, price, down, t.name);
    G.log(`買下${t.name}，總價 ${U.money(price)}，頭期款 ${U.money(down)}`);
    return { ok: true };
  }
  function sellHouse(G) {
    const h = G.S.life.house;
    if (!h) return { ok: false };
    const v = houseValue(G), fee = Math.round(v * 0.03);
    const net = v - h.loan - fee;
    G.addMoney(net);
    G.log(`賣掉${h.name}，成交 ${U.money(v)}，還完貸款拿回 ${U.money(net)}`);
    G.S.life.house = null;
    return { ok: true, net };
  }
  function buyCar(G, id) {
    const t = CARS.find((c) => c.id === id);
    if (!t || G.S.life.car) return { ok: false, msg: '已經有車了' };
    if (G.spendable() < t.price) return { ok: false, msg: '現金不足' };
    G.addMoney(-t.price);
    G.S.life.car = { name: t.name, price: t.price, date: G.date() };
    G.S.life.stress = U.clamp(G.S.life.stress - 5, 0, 100);
    G.log(`買了一台${t.name}（${U.money(t.price)}）`);
    return { ok: true };
  }
  function sellCar(G) {
    const c = G.S.life.car;
    if (!c) return { ok: false };
    const v = Math.round(carValue(G));
    G.addMoney(v);
    G.log(`賣掉${c.name}，拿回 ${U.money(v)}`);
    G.S.life.car = null;
    return { ok: true };
  }

  // 每月：現金利息（算報酬）與房貸（算支出）。回傳這個月的入出金（flow）
  function monthly(G) {
    const S = G.S, a = S.acct;
    let flow = 0;
    if (a.cash > 0) {
      const it = a.cash * rate(G.year()) / 12;
      a.cash += it; a.interest += it;
    } else if (a.cash < -1) {
      // 透支（例如房貸扣款時現金不夠）：年息 10%，算在報酬裡
      const it = -a.cash * 0.10 / 12;
      a.cash -= it; a.interest -= it;
      if (-a.cash > 10000) SL.util.toast(`現金透支 ${SL.util.money(-a.cash)}，每月收 10% 年息，記得賣股票補回來`, 'bad');
    }
    const h = S.life.house;
    if (h && h.loan > 0) {
      const principal = Math.min(h.loan, h.loan0 / (MORTGAGE.years * 12));
      const pay = principal + h.loan * MORTGAGE.rate / 12;
      h.loan -= principal;
      a.cash -= pay; a.deposits -= pay; flow -= pay;
    }
    return flow;
  }

  // ───────── 每年固定的人生事件 ─────────
  const recurring = [
    { // 暑假
      id: 'vacation', month: 7,
      build: (G) => {
        const m = Math.max(G.career().monthly, 20000);
        const fam = G.flag('married');
        const abroad = Math.round(m * (fam ? 8 : 4) / 1000) * 1000, local = Math.round(m * 1.2 / 1000) * 1000;
        return {
          title: '暑假',
          lines: [fam ? ['wen', `暑假到了。${G.flag('kid') ? '女兒一直吵著要出國，' : ''}今年要去哪裡玩？`] : ['narr', '年假快過期了，人資寄信來提醒你。']],
          choices: [
            { t: `出國玩一趟（${U.money(abroad)}）`, req: (g) => g.spendable() >= abroad, reqText: '現金不足',
              fx: { money: -abroad, stress: -30, rel: fam ? { wen: 1 } : undefined, log: '暑假出國旅行' } },
            { t: `國內走走（${U.money(local)}）`, req: (g) => g.spendable() >= local, reqText: '現金不足',
              fx: { money: -local, stress: -15 } },
            { t: '不休假，盯盤要緊', fx: { stress: 5, rel: fam ? { wen: -1 } : undefined } },
          ],
        };
      },
    },
    { // 健康檢查（偶數年）
      id: 'checkup', month: 10, cond: (G) => G.year() % 2 === 0 && G.year() >= 2004,
      build: (G) => G.flag('health_bad')
        ? {
          title: '健康檢查',
          lines: [['narr', '健康檢查報告寄來了。醫生在好幾個數字上畫了紅圈，建議你盡快回診。']],
          choices: [
            { t: '好好治療一陣子（20 萬）', req: (g) => g.spendable() >= 200000, reqText: '現金不足',
              fx: { money: -200000, stress: -15, unflag: 'health_bad', log: '回診治療，身體慢慢恢復' } },
            { t: '先不管，等忙完這陣子', fx: { stress: 6 } },
          ],
        }
        : {
          title: '健康檢查',
          lines: [['narr', `健康檢查報告寄來了。${G.S.life.stress > 60 ? '血壓偏高，醫生要你少熬夜。' : '大致正常。'}`]],
          choices: [
            { t: '加做一次高階健檢（3 萬）', req: (g) => g.spendable() >= 30000, reqText: '現金不足', fx: { money: -30000, stress: -5 } },
            { t: '沒事就好', fx: {} },
          ],
        },
    },
    { // 女兒的學費與補習（2017 年起，九月開學）
      id: 'tuition', month: 9, cond: (G) => G.flag('kid') && G.year() >= 2017,
      build: (G) => {
        const age = G.year() - 2011;
        const [stage, cost] = age < 12 ? ['小學', 60000] : age < 15 ? ['國中', 120000] : age < 18 ? ['高中', 180000] : ['大學', 250000];
        return {
          title: '開學',
          lines: [['wen', `女兒${stage}${age < 18 ? `${age - (age < 12 ? 5 : age < 15 ? 11 : 14)} 年級` : ''}了。同學都在上才藝和補習，我們要不要也讓她去？`]],
          choices: [
            { t: `讓她去（一年 ${U.money(cost)}）`, req: (g) => g.spendable() >= cost, reqText: '現金不足',
              fx: { money: -cost, rel: { wen: 1 }, log: `女兒${stage}的補習與才藝費 ${U.money(cost)}` } },
            { t: '順其自然，快樂學習就好', fx: {} },
          ],
        };
      },
    },
  ];

  // 月初呼叫：回傳這個月該發生的固定事件
  function due(G) {
    const S = G.S, m = +G.date().slice(5, 7), y = G.year(), out = [];
    if (S.challenge) return out;
    S.rec ||= {};
    for (const r of recurring) {
      if (r.month !== m || S.rec[r.id] === y || (r.cond && !r.cond(G))) continue;
      S.rec[r.id] = y;
      out.push({ id: `${r.id}_${y}`, dynamic: true, ...r.build(G) });
    }
    return out;
  }

  return { rate, houseIdx, HOUSES, CARS, MORTGAGE, migrate, houseValue, houseEquity, carValue,
    registerHouse, housePrice, buyHouse, sellHouse, buyCar, sellCar, monthly, due };
})();
