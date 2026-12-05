// 劇情系統：判斷哪些事件該觸發、套用選項效果、處理文字中的代換符號
//
// 事件格式（寫在 js/content/events-*.js，全部依日期排成一條時間軸）：
// {
//   id, date: 'YYYY-MM-DD'（當天或之後第一個交易日觸發）, until?: 超過就作廢,
//   cond?: G => bool, title, lines: [[角色, 文字], ...] 或 G => lines,
//   choices?: [{ t: 選項文字, req?: G => bool, reqText?, fx?: 效果物件或 G => 效果, reply?: lines, next?: 事件id }]
//   fx?: 沒有選項時直接套用的效果
// }
// 效果物件：{ money, stress, rep, rel:{kai:1}, flag, unflag, unlock, log, news, house }
// 文字代換：{S:TW:2330} 股票名、{name} 主角名、{age} 年齡、{val} 帳戶總值、{ret} 報酬率
SL.EVENTS = SL.EVENTS || {};

SL.Story = (() => {
  const U = SL.util;

  function all() {
    const out = [];
    for (const list of Object.values(SL.EVENTS)) out.push(...list);
    return out;
  }
  const byId = (id) => all().find((e) => e.id === id);

  // 所有有日期的事件（common 是系統觸發的，不在這裡）
  let timeline = null;
  function list() {
    if (!timeline) {
      timeline = Object.entries(SL.EVENTS).filter(([k]) => k !== 'common').flatMap(([, l]) => l)
        .filter((e) => e.date).sort((a, b) => (a.date < b.date ? -1 : 1));
    }
    return timeline;
  }

  function due(G) {
    const S = G.S, date = G.date(), out = [];
    for (const ev of list()) {
      if (ev.date > date) break;
      if (S.fired[ev.id]) continue;
      if (ev.until && date > ev.until) { S.fired[ev.id] = 'skip'; continue; }
      if (ev.cond && !ev.cond(G)) continue;
      S.fired[ev.id] = true;
      out.push(ev);
    }
    return out;
  }

  const REL_NAME = { chen: '陳老師', kai: '阿凱', wen: '小雯', mom: '媽媽', lin: '林總' };
  const UNLOCK_NAME = { research: '請教陳老師（研究個股）', stop: '停損 / 停利單', ma60: '季線 MA60', us: '美股複委託（可交易美股）' };

  function apply(G, fx) {
    if (!fx) return;
    if (typeof fx === 'function') fx = fx(G);
    if (!fx) return;
    const L = G.S.life;
    const notes = [];
    if (fx.money) {
      G.addMoney(fx.money);
      notes.push(`${fx.money > 0 ? '+' : '−'}${U.money(Math.abs(fx.money))}`);
    }
    if (fx.stress) {
      L.stress = U.clamp(L.stress + fx.stress, 0, 100);
      notes.push(`壓力 ${fx.stress > 0 ? '+' : ''}${fx.stress}`);
    }
    if (fx.rep) {
      L.rep = U.clamp(L.rep + fx.rep, 0, 100);
      notes.push(`名聲 ${fx.rep > 0 ? '+' : ''}${fx.rep}`);
    }
    if (fx.rel) for (const [k, v] of Object.entries(fx.rel)) {
      L.rel[k] = (L.rel[k] || 0) + v;
      notes.push(`${REL_NAME[k] || k} ${v > 0 ? '♥'.repeat(Math.min(v, 3)) : '💔'}`);
    }
    if (fx.flag) [].concat(fx.flag).forEach((f) => (L.flags[f] = true));
    if (fx.unflag) [].concat(fx.unflag).forEach((f) => delete L.flags[f]);
    if (fx.unlock) [].concat(fx.unlock).forEach((u) => {
      if (!L.unlock[u]) { L.unlock[u] = true; U.toast('解鎖：' + (UNLOCK_NAME[u] || u), 'good'); }
    });
    // 房子：fx.house = 頭期款（錢由 fx.money 扣），總價是頭期的五倍，其餘貸款
    if (fx.house) SL.Life.registerHouse(G, fx.house * 5, fx.house);
    if (fx.log) G.log(text(G, fx.log));
    if (fx.news) G.pushNews(text(G, fx.news), 'story');
    if (notes.length) U.toast(notes.join('　'));
  }

  function text(G, s) {
    if (typeof s === 'function') s = s(G);
    if (s == null) return '';
    return String(s)
      .replace(/\{S:([A-Z]+:[^}]+)\}/g, (_, k) => `<b class="stk">${SL.stockName(k, G.S.mode)}</b>`)
      .replace(/\{name\}/g, G.S.life.name)
      .replace(/\{age\}/g, G.age())
      .replace(/\{val\}/g, U.money(G.value()))
      .replace(/\{ret\}/g, U.pct(G.ret(), 1));
  }

  function lines(G, l) {
    if (typeof l === 'function') l = l(G);
    return (l || []).map((x) => (typeof x === 'function' ? x(G) : x)).filter(Boolean);
  }

  return { due, apply, text, lines, byId };
})();
