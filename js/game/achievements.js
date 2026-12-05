// 成就：每天檢查一次（都是便宜的判斷），年度結算時另外檢查跟年份有關的
SL.Achieve = (() => {
  const U = SL.util;
  const days = (a, b) => (new Date(b) - new Date(a)) / 864e5;
  const realPx = (G, t) => t.px / (G.S.scale[t.key] || 1);
  const costOf = (t) => t.amt - t.pnl; // 賣出那筆的成本

  // 低點前後五個交易日內買進 → 人棄我取
  const LOWS = ['2001-09-26', '2008-11-21', '2009-03-09', '2020-03-19', '2025-04-07'];

  const LIST = [
    { id: 'first_trade', name: '第一步', desc: '完成第一筆交易。', test: (G) => G.S.acct.trades.length > 0 },
    { id: 'dca', name: '紀律投資', desc: '設定第一筆定期定額。', test: (G) => (G.S.acct.plans || []).length > 0 },
    { id: 'dca_10y', name: '十年如一日', desc: '同一筆定期定額持續十年。', test: (G) => (G.S.acct.plans || []).some((p) => days(p.since, G.date()) >= 3650) },
    { id: 'hold_10y', name: '不動如山', desc: '一檔股票連續持有超過十年。', test: (G) => Object.values(G.S.acct.pos).some((p) => p.open && days(p.open, G.date()) >= 3650) },
    { id: 'dividend_1m', name: '存股族', desc: '累計領到 100 萬元股息。', test: (G) => G.S.acct.divs >= 1e6 },
    { id: 'wealth_10m', name: '千萬身家', desc: '身家超過一千萬。', test: (G) => G.wealth() >= 1e7 },
    { id: 'wealth_100m', name: '億萬身家', desc: '身家超過一億。', test: (G) => G.wealth() >= 1e8 },
    { id: 'tenbagger', name: '十倍股', desc: '單一持股的報酬超過十倍。',
      test: (G) => Object.entries(G.S.acct.pos).some(([k, p]) => p.qty * G.priceFx(k) - p.loan >= (p.cost - p.loan) * 10)
        || G.S.acct.trades.some((t) => t.side === 'S' && t.pnl >= costOf(t) * 9) },
    { id: 'dip_buyer', name: '人棄我取', desc: '在歷史大底前後一週內買進。',
      test: (G) => G.S.acct.trades.some((t) => t.side === 'B' && LOWS.some((d) => Math.abs(days(d, t.date)) <= 7)) },
    { id: 'short_king', name: '空頭總司令', desc: '單筆放空獲利超過 100 萬。', test: (G) => G.S.acct.trades.some((t) => t.side === 'C' && t.pnl >= 1e6) },
    { id: 'liquidated', name: '人生第一次斷頭', desc: '融資或融券被強制斷頭。', test: (G) => G.flag('liquidated') },
    { id: 'shipping', name: '航海王', desc: '在 2020～2022 年的航運股上賺超過一倍。',
      test: (G) => G.S.acct.trades.some((t) => t.side === 'S' && ['TW:2603', 'TW:2609', 'TW:2615'].includes(t.key)
        && t.date >= '2020-01-01' && t.date <= '2022-12-31' && t.pnl >= costOf(t)) },
    { id: 'ai_wave', name: '搭上 AI 浪潮', desc: '輝達的報酬超過五倍。',
      test: (G) => { const p = G.S.acct.pos['US:NVDA']; return (p && p.qty * G.priceFx('US:NVDA') >= p.cost * 6)
        || G.S.acct.trades.some((t) => t.side === 'S' && t.key === 'US:NVDA' && t.pnl >= costOf(t) * 5); } },
    { id: 'htc_escape', name: '全身而退', desc: '在 1,000 元以上賣出宏達電。',
      test: (G) => G.S.acct.trades.some((t) => t.side === 'S' && t.key === 'TW:2498' && realPx(G, t) >= 1000) },
    { id: 'king_collector', name: '股王收藏家', desc: '在位期間持有過三檔不同的「股王」。', test: (G) => (G.S.kingsHeld || []).length >= 3 },
    { id: 'clean', name: '兩袖清風', desc: '拒絕內線消息。', test: (G) => G.flag('refused_tip') },
    { id: 'family', name: '家庭至上', desc: '去女兒的家長會，也教她認識投資。', test: (G) => G.flag('good_dad') && G.flag('taught_kid') },
    { id: 'retire_rich', name: '財富自由', desc: '退休時身家超過五千萬。', test: (G) => G.flag('retire') && G.career() === SL.RETIRE && G.wealth() >= 5e7 },
    // 以下在年度結算時檢查
    { id: 'survive_2008', name: '躲過海嘯', desc: '2008 年的報酬優於 −10%。', year: true },
    { id: 'triple_s', name: '連三 S', desc: '連續三年拿到 S 評等。', year: true },
    { id: 'beat_kai', name: '贏過阿凱', desc: '累計十個年度的報酬贏過阿凱。', year: true },
  ];

  function unlock(G, a) {
    const S = G.S;
    if ((S.ach ||= {})[a.id]) return;
    S.ach[a.id] = G.date();
    U.toast(`🏆 成就解鎖：${a.name}`, 'good');
    G.log(`成就解鎖：${a.name}——${a.desc}`);
  }

  function check(G) {
    const S = G.S;
    S.ach ||= {};
    // 正在位的股王有在手上 → 記一筆
    if (S.king && G.holds(S.king)) {
      S.kingsHeld ||= [];
      if (!S.kingsHeld.includes(S.king)) S.kingsHeld.push(S.king);
    }
    for (const a of LIST) if (!a.year && !S.ach[a.id] && a.test(G)) unlock(G, a);
  }

  function onYear(G, rec) {
    const S = G.S, L = S.life;
    const get = (id) => LIST.find((a) => a.id === id);
    if (rec.y === 2008 && rec.ret > -0.1) unlock(G, get('survive_2008'));
    const last3 = L.years.slice(-3);
    if (last3.length === 3 && last3.every((r) => r.grade === 'S')) unlock(G, get('triple_s'));
    const wins = L.years.filter((r) => r.kai != null && r.ret > r.kai).length;
    if (wins >= 10) unlock(G, get('beat_kai'));
  }

  return { LIST, check, onYear };
})();
