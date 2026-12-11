// 退休目標與傳承。狀態在 G.S.plan；挑戰模式不啟用。
//
// 退休目標：自己定「幾歲前身家（含房車）達到多少」。達標時可以選擇提早退休：
//   之後沒有薪水和年終，每月從現金扣生活費（每年漲約 1.5%）；錢不夠撐 12 年時會跳出警告，可以回去上班。
//   過了目標年齡還沒達標，可以延後或調低目標。
// 傳承：有了女兒之後，可以幫她開一個帳戶，每月或一次存錢進去，選擇買 0050、台積電或放定存。
//   每年贈與超過免稅額的部分要繳 10% 贈與稅（2008 年以前 111 萬、2009 年起 220 萬、2022 年起 244 萬）。
//   每年過年的壓歲錢可以幫她存起來。她 13 歲以後可以讓她自己選股，每季換一次（有沒有教過她投資會差很多）。
SL.Plan = (() => {
  const U = SL.util;
  const on = (g) => !g.S.challenge;
  const KID_Y = 2011;
  const AMTS = [5e6, 1e7, 2e7, 3e7, 5e7, 1e8, 2e8, 5e8];
  const AGES = [30, 35, 40, 45, 50, 55, 60];
  const COSTS = [{ c: 30000, t: '簡樸' }, { c: 60000, t: '舒適' }, { c: 120000, t: '享受' }];
  const r1000 = (x) => Math.round(x / 1000) * 1000;

  function state(g) {
    g.S.plan ||= { goal: null, reached: null, late: 0, fire: null, warn: -999, hist: [],
      kid: { open: false, how: 'TW:0050', v: 0, put: 0, red: 0, auto: 0, yr: {}, tax: 0, picks: [], cur: null, peak: 0 } };
    return g.S.plan;
  }
  const exempt = (y) => (y >= 2022 ? 2440000 : y >= 2009 ? 2200000 : 1110000);
  const kidAge = (g) => g.year() - KID_Y;
  const hasKid = (g) => g.flag('kid');
  const retired = (g) => g.flag('early_retire');

  // ───────── 退休目標 ─────────
  function annualSave(g) {
    if (retired(g) || g.flag('retire')) return 0;
    const c = g.career();
    return c.monthly * 12 * (g.flag('kid') ? 0.7 : 1) + c.bonus;
  }
  // 從現在到目標年齡，每年要賺多少才能達標（含每年存下的薪水）
  function needRate(g) {
    const P = state(g);
    if (!P.goal) return null;
    const n = P.goal.age - g.age(), W = g.wealth(), s = annualSave(g), T = P.goal.amt;
    if (W >= T) return 0;
    if (n <= 0) return null;
    const fv = (r) => { let w = W; for (let i = 0; i < n; i++) w = w * (1 + r) + s; return w; };
    let lo = -0.5, hi = 3;
    if (fv(hi) < T) return Infinity;
    for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (fv(m) >= T) hi = m; else lo = m; }
    return hi;
  }
  // 照目前為止的年化報酬，幾歲會達標
  function cagr(g) {
    const yrs = (new Date(g.date()) - new Date(SL.TIME.start)) / (365.25 * 864e5);
    return yrs < 0.5 ? null : Math.pow(Math.max(0.01, g.S.acct.nav), 1 / yrs) - 1;
  }
  function eta(g) {
    const P = state(g), r = cagr(g);
    if (!P.goal || r == null) return null;
    let w = g.wealth(), s = annualSave(g);
    const rr = U.clamp(r, -0.2, 0.4);
    for (let i = 0; i <= 60; i++) { if (w >= P.goal.amt) return g.age() + i; w = w * (1 + rr) + s; }
    return null;
  }
  function setGoal(g, amt, age) {
    const P = state(g);
    if (!(age > g.age())) return { ok: false, msg: '目標年齡要比現在大' };
    P.goal = { amt: +amt, age: +age, d: g.date() };
    P.reached = null; P.late = 0;
    g.log(`立下退休目標：${age} 歲前身家 ${U.money(+amt)}`);
    g.emit('trade');
    return { ok: true };
  }
  function retire(g, cost) {
    const P = state(g), L = g.S.life;
    if (retired(g)) return { ok: false };
    L.flags.early_retire = true;
    P.fire = { d: g.date(), cost: +cost, age: g.age(), w: Math.round(g.wealth()) };
    P.hist.push({ d: g.date(), t: `${g.age()} 歲提早退休，身家 ${U.money(g.wealth())}` });
    L.stress = U.clamp(L.stress - 15, 0, 100);
    g.log(`${g.age()} 歲提早退休，每月生活費 ${U.money(+cost)}`);
    U.toast('提早退休！從下個月起不再有薪水，每月扣生活費', 'good');
    g.emit('trade');
    return { ok: true };
  }
  function backToWork(g) {
    const P = state(g), L = g.S.life;
    if (!retired(g)) return;
    delete L.flags.early_retire;
    P.hist.push({ d: g.date(), t: `${g.age()} 歲回到職場` });
    P.fire = null;
    L.rep = U.clamp(L.rep - 2, 0, 100);
    g.log(`結束退休生活，回去上班（${g.career().title}）`);
    U.toast(`回去上班了：${g.career().title}`, 'good');
    g.emit('trade');
  }
  function goalEvent(g) {
    const P = state(g), on = g.age() <= P.goal.age;
    return {
      id: `goal_${g.S.day}`, dynamic: true, title: '財務自由',
      lines: [['narr', `你的身家來到 ${U.money(g.wealth())}，達成了「${P.goal.age} 歲前 ${U.money(P.goal.amt)}」的目標${on ? '' : '（晚了一點）'}。`],
        g.flag('married') ? ['wen', '所以……你明天還要去上班嗎？'] : ['narr', '你盯著帳戶看了很久。明天還要去上班嗎？'],
        ['narr', '<small>提早退休後沒有薪水和年終，每月從現金扣生活費。之後也可以在「退休」分頁決定。</small>']],
      choices: [
        ...COSTS.map((x) => ({ t: `退休，過${x.t}的日子（每月 ${U.money(x.c)}）`, fx: (gg) => { retire(gg, x.c); return {}; } })),
        { t: '繼續上班，再拚一點', fx: { stress: 3 } },
      ],
    };
  }
  function lateEvent(g) {
    const P = state(g);
    return {
      id: `goallate_${g.S.day}`, dynamic: true, title: '退休目標',
      lines: [['narr', `你 ${g.age()} 歲了，身家 ${U.money(g.wealth())}，離「${U.money(P.goal.amt)}」的目標還差 ${U.money(P.goal.amt - g.wealth())}。`]],
      choices: [
        { t: '延後五年', fx: () => { P.goal.age += 5; return { stress: 3, log: `退休目標延後到 ${P.goal.age} 歲` }; } },
        { t: '目標打八折', fx: () => { P.goal.amt = Math.round(P.goal.amt * 0.8 / 1e5) * 1e5; P.goal.age += 3; return { stress: -2, log: `退休目標調整為 ${P.goal.age} 歲前 ${U.money(P.goal.amt)}` }; } },
        { t: '先不管它', fx: () => { P.goal = null; return {}; } },
      ],
    };
  }
  function monthly(g) {
    const S = g.S, P = state(g), L = S.life;
    // 退休生活費
    if (retired(g) && P.fire) {
      P.fire.cost *= 1.00125;
      const c = Math.round(P.fire.cost);
      g.addMoney(-c);
      L.stress = U.clamp(L.stress - 2, 0, 100);
      if (g.wealth() < c * 12 * 12 && S.day - P.warn > 240 && !g.queue.length) {
        P.warn = S.day;
        const yrs = Math.max(0, g.wealth() / (c * 12));
        g.queue.push({ id: `broke_${S.day}`, dynamic: true, title: '坐吃山空',
          lines: [['narr', `照現在每月 ${U.money(c)} 的開銷，你的身家大約只夠再撐 ${yrs.toFixed(1)} 年。`]],
          choices: [
            { t: `回去上班（${SL.CAREER.filter((x) => x.date <= g.date()).at(-1).title}）`, fx: (gg) => { backToWork(gg); return { stress: 8 }; } },
            { t: '縮衣節食，生活費砍四成', fx: () => { P.fire.cost *= 0.6; return { stress: 8, log: '退休生活費砍了四成' }; } },
            { t: '撐下去，股市會漲回來的', fx: { stress: 5 } },
          ] });
      }
    }
    // 退休目標
    if (P.goal && !P.reached && g.wealth() >= P.goal.amt) {
      P.reached = g.date();
      P.hist.push({ d: g.date(), t: `${g.age()} 歲達成退休目標 ${U.money(P.goal.amt)}` });
      if (g.age() <= P.goal.age) L.rep = U.clamp(L.rep + 3, 0, 100);
      g.log(`達成退休目標：${g.age()} 歲身家 ${U.money(g.wealth())}`);
      if (!retired(g) && !g.flag('retire')) g.queue.push(goalEvent(g));
      else U.toast('🎉 達成退休目標！', 'good');
    } else if (P.goal && !P.reached && g.age() > P.goal.age && P.late !== g.age() && !g.queue.length) {
      P.late = g.age();
      g.queue.push(lateEvent(g));
    }
  }

  // ───────── 女兒的帳戶 ─────────
  const HOWS = ['TW:0050', 'TW:2330', 'bank', 'self'];
  const howName = (g, h) => (h === 'bank' ? '定存' : h === 'self' ? '讓她自己選股' : g.nm(h));
  const kidKey = (K) => (K.how === 'self' ? K.cur : K.how === 'bank' ? null : K.how);
  function openKid(g, how = 'TW:0050') {
    const K = state(g).kid;
    if (!hasKid(g) || K.open) return { ok: false };
    K.open = true; K.how = how; K.d = g.date();
    g.log(`幫女兒開了一個帳戶（${howName(g, how)}）`);
    g.emit('trade');
    return { ok: true };
  }
  // 從自己的帳戶轉錢給女兒：超過今年免稅額的部分繳 10% 贈與稅
  function give(g, amt, quiet) {
    const K = state(g).kid, y = g.year();
    amt = Math.round(amt);
    if (!K.open || !(amt > 0)) return { ok: false };
    const used = K.yr[y] || 0, over = Math.max(0, used + amt - Math.max(used, exempt(y)));
    const tax = Math.round(over * 0.1);
    if (g.spendable() < amt + tax) return { ok: false, msg: '現金不足' };
    g.addMoney(-(amt + tax));
    K.yr[y] = used + amt; K.v += amt; K.put += amt; K.tax += tax;
    if (!quiet) {
      U.toast(`存了 ${U.money(amt)} 到女兒的帳戶${tax ? `（超過免稅額，贈與稅 ${U.money(tax)}）` : ''}`, tax ? 'bad' : 'good');
      if (amt >= 1e6) g.log(`贈與女兒 ${U.money(amt)}${tax ? `，繳了贈與稅 ${U.money(tax)}` : ''}`);
    }
    if (Object.keys(K.yr).length > 30) delete K.yr[Object.keys(K.yr)[0]];
    g.emit('trade');
    return { ok: true, tax };
  }
  function setHow(g, how) {
    const K = state(g).kid;
    if (!HOWS.includes(how)) return { ok: false };
    if (how === 'self' && kidAge(g) < 13) return { ok: false, msg: '她 13 歲以後才會想自己選股' };
    K.how = how;
    if (how === 'self') { K.cur = null; kidPick(g); }
    g.log(`女兒的帳戶改成${howName(g, how)}`);
    g.emit('trade');
    return { ok: true };
  }
  // 女兒自己選股：沒教過她的話，多半追最近漲最多的
  function kidPick(g) {
    const S = g.S, K = state(g).kid;
    const rnd = U.rng(S.seed ^ Math.imul(S.day, 31337) ^ 0x6d);
    const pool = SL.UNIVERSE.filter((k) => k.startsWith('TW:') && !SL.STOCKS[k]?.index && g.available(k) && g.M.has(k, S.day) && g.M.listed(k, S.day - 60));
    const hot = pool.map((k) => [k, g.M.ret(k, S.day - 60, S.day)]).sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x[0]);
    const taught = g.flag('taught_kid');
    let key;
    if (taught && rnd() < 0.6 && pool.includes('TW:0050')) key = 'TW:0050';
    else if (rnd() < (taught ? 0.5 : 0.8) && hot.length) key = hot[Math.floor(rnd() * hot.length)];
    else key = pool[Math.floor(rnd() * pool.length)];
    if (!key || key === K.cur) return;
    K.cur = key;
    K.picks.unshift({ d: g.date(), key, v: Math.round(K.v) });
    if (K.picks.length > 12) K.picks.length = 12;
    g.pushNews(`【家裡】女兒把她的帳戶換成了 ${g.nm(key)}${hot.includes(key) ? '（最近漲很多那檔）' : ''}`, 'story');
  }
  function redEnvelope(g) {
    const K = state(g).kid, age = kidAge(g);
    const amt = r1000(4000 + 1800 * age);
    return {
      id: `red_${g.year()}`, dynamic: true, title: '壓歲錢',
      lines: [['narr', `過年了。阿公阿嬤、舅舅阿姨塞給 ${age} 歲的女兒一疊紅包，一共 ${U.money(amt)}。`]],
      choices: [
        { t: K.open ? '幫她存進她的帳戶' : `幫她開戶存起來（買 ${g.nm('TW:0050')}）`, fx: (gg) => {
          if (!K.open) openKid(gg, 'TW:0050');
          K.v += amt; K.red += amt;
          return { rel: { wen: 1 } };
        } },
        { t: '讓她自己決定怎麼花', fx: { stress: -2 } },
        { t: '「媽媽先幫你保管。」', fx: (gg) => { gg.addMoney(amt); return { rel: { wen: -1 } }; },
          reply: [['narr', '女兒看著你，眼神裡有一種你在號子裡常看到的東西：不信任。']] },
      ],
    };
  }
  function kidDaily(g) {
    const S = g.S, K = state(g).kid;
    if (!K.open || !(K.v > 0)) return;
    const key = kidKey(K);
    if (key && g.M.s(key)) K.v *= 1 + g.M.ret(key, S.day - 1, S.day);
    K.peak = Math.max(K.peak, K.v);
    if (!K.m1 && K.v >= 1e6) { K.m1 = g.date(); g.log('女兒的帳戶突破一百萬'); U.toast('女兒的帳戶突破一百萬！', 'good'); }
  }
  function kidMonthly(g, nd) {
    const K = state(g).kid;
    if (!K.open) return;
    if (K.how === 'bank') K.v *= 1 + SL.Life.rate(g.year()) / 12;
    if (K.auto > 0) give(g, K.auto, true);
    const m = +nd.slice(5, 7);
    if (K.how === 'self' && [1, 4, 7, 10].includes(m)) kidPick(g);
  }

  // ───────── 掛到遊戲流程 ─────────
  function attach(g) { if (on(g)) state(g); }
  function morning(g) {
    if (!on(g)) return;
    const P = state(g), K = P.kid, y = g.year();
    if (hasKid(g) && y > KID_Y && g.date().slice(5, 7) === '02' && K.ry !== y) { K.ry = y; g.queue.push(redEnvelope(g)); }
  }
  function endDay(g) {
    if (!on(g)) return;
    kidDaily(g);
    const nd = g.S.day + 1 < g.data.dates.length ? g.date(g.S.day + 1) : null;
    if (nd && nd.slice(0, 7) !== g.date().slice(0, 7)) { monthly(g); kidMonthly(g, nd); }
  }

  return { state, attach, morning, endDay, setGoal, retire, backToWork, needRate, cagr, eta, annualSave,
    openKid, give, setHow, howName, kidKey, kidAge, exempt, hasKid, retired, AMTS, AGES, COSTS, HOWS };
})();
