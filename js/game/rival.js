// 阿凱的帳戶：典型的「追高殺低」散戶
// - 收盤看到過去 20 天漲最多的台股，隔天開盤才追進去（常常買在跳空的高點）
// - 賺 10% 就急著跑，賠 15% 才甘願停損，抱超過 20 個交易日沒結果也換掉
// - 每次出場後休息 3 天；一買一賣的手續費、稅和滑價共 0.8%
// 只記報酬率（不管本金多少），每年年度回顧和你比。
SL.Rival = (() => {
  const COST = 0.008;
  const TW_IDX = 'TW:^TWII';
  const RULE = { tp: 0.10, sl: 0.15, maxHold: 20, rest: 3 };

  function init() { return { v: 2, nav: 1, hold: null, entry: 1, n: 0, cd: 0, pend: null, last: null, ysNav: 1, years: [] }; }

  function pick(G, i) {
    const M = G.M;
    let best = null, br = -Infinity;
    for (const key of SL.UNIVERSE) {
      if (!key.startsWith('TW:') || SL.STOCKS[key]?.etf || SL.STOCKS[key]?.index || !M.has(key, i) || !M.listed(key, i - 25)) continue;
      const r = M.ret(key, i - 20, i);
      if (r > br) { br = r; best = key; }
    }
    return best;
  }

  function exit(G, R, why, i, quiet) {
    const r = R.nav / R.entry - 1;
    R.nav *= 1 - COST / 2;
    R.last = { key: R.hold, r, why, d: G.date(i) };
    if (!quiet && Math.abs(r) >= 0.08) {
      const nm = G.nm(R.hold);
      G.pushNews(why === 'tp' ? `【號子八卦】阿凱的${nm}賺 ${SL.util.pct(r, 0, false)} 跑了，在群組裡發了三個紅包`
        : why === 'sl' ? `【號子八卦】阿凱的${nm}賠 ${SL.util.pct(-r, 0, false)} 停損，說是「主力洗盤太狠」`
          : `【號子八卦】阿凱抱${nm}抱到沒耐心，${r >= 0 ? '小賺' : '小賠'}出場`, 'story');
    }
    R.hold = null; R.n = 0; R.cd = RULE.rest;
  }

  // 每天收盤後（i：第幾天；quiet：重算時不發新聞）
  function step(G, i = G.S.day, quiet = false, R = (G.S.rival ||= init())) {
    const M = G.M;
    if (R.v !== 2) { migrate(G); R = G.S.rival; }
    if (!M.has(TW_IDX, i)) return;
    if (R.pend) {
      // 昨天收盤看上的，今天開盤追進去
      const key = R.pend;
      R.pend = null;
      if (M.has(key, i)) {
        const b = M.bar(key, i);
        R.nav *= 1 - COST / 2;
        R.entry = R.nav;
        R.nav *= b.c / b.o;
        R.hold = key; R.n = 0;
      }
    } else if (R.hold) {
      if (M.has(R.hold, i)) R.nav *= 1 + M.change(R.hold, i);
      R.n++;
      const r = R.nav / R.entry - 1;
      if (r >= RULE.tp) exit(G, R, 'tp', i, quiet);
      else if (r <= -RULE.sl) exit(G, R, 'sl', i, quiet);
      else if (R.n >= RULE.maxHold || !M.has(R.hold, i)) exit(G, R, 'time', i, quiet);
    }
    if (!R.hold && !R.pend) {
      if (R.cd > 0) R.cd--;
      else R.pend = pick(G, i);
    }
  }

  // 舊版存檔（阿凱用舊規則，報酬會膨脹到不合理）：用新規則從開局重算一遍，
  // 同時更新年表裡阿凱每年的報酬、號子排行的月初 / 年初基準
  function migrate(G) {
    const S = G.S, L = S.life;
    const R = init();
    const last = S.closed ? S.day : S.day - 1;
    const Z = S.ext?.gang;
    for (let i = G.i0; i <= last; i++) {
      step(G, i, true, R);
      const d = G.date(i), nd = i + 1 < G.data.dates.length ? G.date(i + 1) : null;
      if (nd && nd.slice(0, 7) !== d.slice(0, 7)) {
        if (Z?.m0) Z.m0.kai = R.nav;
        if (nd.slice(0, 4) !== d.slice(0, 4)) {
          const y = +d.slice(0, 4), ret = R.nav / R.ysNav - 1;
          R.years.push({ y, ret });
          R.ysNav = R.nav;
          if (Z?.y0) Z.y0.kai = R.nav;
          const rec = L.years.find((x) => x.y === y);
          if (rec && rec.kai != null) rec.kai = ret;
        }
      }
    }
    S.rival = R;
  }

  function closeYear(G, y) {
    const R = (G.S.rival ||= init());
    const ret = R.nav / R.ysNav - 1;
    R.years.push({ y, ret });
    R.ysNav = R.nav;
    return ret;
  }

  return { init, step, closeYear, migrate, RULE };
})();
