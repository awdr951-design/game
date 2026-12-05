// 阿凱的帳戶：「追高殺低」的對手
// 每 10 個交易日，把全部資金換到過去 20 天漲最多的台股；從買進後跌超過 12% 就停損出場，休息 3 天。
// 只記報酬率（不管本金多少），每年年度回顧和你比。
SL.Rival = (() => {
  const COST = 0.006; // 一買一賣的手續費加稅

  function init() { return { nav: 1, hold: null, entryNav: 1, cd: 0, ysNav: 1, years: [] }; }

  function pick(G) {
    const M = G.M, i = G.S.day;
    let best = null, br = -Infinity;
    for (const key of SL.UNIVERSE) {
      if (!key.startsWith('TW:') || SL.STOCKS[key]?.etf || !M.has(key, i) || !M.listed(key, i - 25)) continue;
      const r = M.ret(key, i - 20, i);
      if (r > br) { br = r; best = key; }
    }
    return best;
  }

  function step(G) {
    const S = G.S;
    const R = (S.rival ||= init());
    if (R.hold) {
      R.nav *= 1 + G.M.change(R.hold, S.day);
      if (R.nav / R.entryNav < 0.88) { R.nav *= 1 - COST; R.hold = null; R.cd = 3; }
    }
    if (R.cd > 0) { R.cd--; return; }
    if (S.day % 10 === 0 || !R.hold) {
      const best = pick(G);
      if (best && best !== R.hold) {
        if (R.hold) R.nav *= 1 - COST;
        R.hold = best; R.entryNav = R.nav;
      }
    }
  }

  function closeYear(G, y) {
    const R = (G.S.rival ||= init());
    const ret = R.nav / R.ysNav - 1;
    R.years.push({ y, ret });
    R.ysNav = R.nav;
    return ret;
  }

  return { init, step, closeYear };
})();
