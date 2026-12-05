// 挑戰模式：從一段歷史行情裡切出來的關卡，固定本金、沒有劇情與薪水，所有功能一開始就解鎖
// goal(G) 回傳 { ok, text }；最佳成績存在 localStorage
SL.CHALLENGES = [
  { id: 'dotcom', title: '千禧泡沫', start: '2000-02-01', end: '2001-09-28', capital: 1000000,
    desc: '台股從 10,393 點崩到 3,411 點。目標：虧損不超過 10%。',
    goal: (G) => ({ ok: G.ret() >= -0.1, text: '報酬不低於 −10%' }) },
  { id: 'gfc', title: '金融海嘯', start: '2008-01-02', end: '2009-12-31', capital: 1000000,
    desc: '雷曼倒閉、全球股災，再到史上最大的反彈。目標：兩年結束時是賺錢的。',
    goal: (G) => ({ ok: G.ret() > 0, text: '報酬為正' }) },
  { id: 'htc', title: '股王的黃昏', start: '2010-07-01', end: '2012-12-28', capital: 1000000,
    desc: '智慧型手機大戰，股王從 1,300 元一路崩落。目標：報酬超過 30%。',
    goal: (G) => ({ ok: G.ret() >= 0.3, text: '報酬 ≥ 30%' }) },
  { id: 'mlcc', title: '被動元件之夢', start: '2017-07-03', end: '2018-12-28', capital: 1000000,
    desc: '國巨一年漲十倍又崩回原點。目標：報酬超過 50%。',
    goal: (G) => ({ ok: G.ret() >= 0.5, text: '報酬 ≥ 50%' }) },
  { id: 'covid', title: '疫情 V 轉', start: '2020-01-02', end: '2021-12-30', capital: 1000000,
    desc: '熔斷、無限 QE、航海王、迷因股。目標：資金翻倍。',
    goal: (G) => ({ ok: G.ret() >= 1, text: '報酬 ≥ 100%' }) },
  { id: 'ai', title: 'AI 浪潮', start: '2022-10-03', end: '2024-06-28', capital: 3000000,
    desc: '生成式 AI 引爆算力軍備競賽。目標：打敗同期的輝達。',
    goal: (G) => { const n = G.M.ret('US:NVDA', G.i0, G.S.day); return { ok: G.ret() > n, text: `打敗輝達（同期 ${SL.util.pct(n, 0)}）` }; } },
  { id: 'tariff', title: '關稅風暴', start: '2025-01-02', end: '2025-12-31', capital: 1000000,
    desc: 'DeepSeek、對等關稅、新台幣急升。目標：全年報酬超過 20%。',
    goal: (G) => ({ ok: G.ret() >= 0.2, text: '報酬 ≥ 20%' }) },
];
SL.CHALLENGER = { title: '挑戰者', monthly: 0, bonus: 0 };
