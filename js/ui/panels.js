// 視窗：定期定額設定、資產、交易成績單、成就
SL.Panels = (() => {
  const U = SL.util, { $, $$ } = U;
  const G = SL.game;
  const modal = (...a) => SL.Screens.modal(...a);
  const close = () => SL.Screens.closeModal();
  const nm = (k) => SL.stockName(k, G.S.mode);

  // ───────── 定期定額 ─────────
  function plan(key) {
    const isUS = key.startsWith('US:');
    const box = modal(`<h3>定期定額：${nm(key)}</h3>
      <p class="dim small">每個月扣款日（遇假日順延）用固定金額買進，${isUS ? '美股依當天匯率換算' : '台股可以買零股、手續費最低 1 元'}。現金不夠那個月就跳過。</p>
      <label class="fld">每月金額（新台幣）<input id="pl-amt" type="number" min="1000" step="1000" value="10000"></label>
      <div class="fld">扣款日
        <div class="seg" id="pl-dom"><button data-d="6" class="on">每月 6 日</button><button data-d="16">16 日</button><button data-d="26">26 日</button></div>
      </div>
      <div class="mdl-foot"><button class="btn ghost" id="pl-x">取消</button><button class="btn primary" id="pl-ok">開始扣款</button></div>`, 'small');
    let dom = 6;
    $$('#pl-dom button', box).forEach((b) => (b.onclick = () => { dom = +b.dataset.d; $$('#pl-dom button', box).forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#pl-x', box).onclick = close;
    $('#pl-ok', box).onclick = () => {
      const amt = Math.round(+$('#pl-amt', box).value || 0);
      if (amt < 1000) return U.toast('每月至少 1,000 元', 'bad');
      G.addPlan(key, amt, dom);
      U.toast(`已設定：每月 ${dom} 日買 ${U.money(amt)} 的${nm(key)}`, 'good');
      close();
    };
  }

  // ───────── 資產 ─────────
  function assets() {
    const L = G.S.life, Life = SL.Life;
    const h = L.house, c = L.car;
    const hv = h ? Life.houseValue(G) : 0;
    const monthPay = h && h.loan > 0 ? Math.min(h.loan, h.loan0 / (Life.MORTGAGE.years * 12)) + h.loan * Life.MORTGAGE.rate / 12 : 0;
    const houseBox = h
      ? `<div class="asset"><b>🏠 ${h.name}</b>
          <div class="acct"><div><label>市價</label><b>${U.money(hv)}</b></div><div><label>房貸餘額</label><b>${U.money(h.loan)}</b></div>
          <div><label>淨值</label><b>${U.money(hv - h.loan)}</b></div><div><label>每月房貸</label><b>${U.money(monthPay)}</b></div></div>
          <button class="btn sm" id="as-sellh">賣掉房子（仲介費 3%）</button></div>`
      : `<div class="asset"><b>🏠 還沒有房子</b><p class="dim small">頭期兩成、規費 2%，其餘貸款 20 年、利率 2%，每月從帳戶扣房貸。房價跟著台北房價指數漲跌。</p>
          ${Life.HOUSES.map((t) => { const p = Life.housePrice(G, t); return `<button class="btn sm" data-h="${t.id}">${t.name}　${U.money(p)}（頭期 ${U.money(p * 0.2)}）</button>`; }).join('')}</div>`;
    const carBox = c
      ? `<div class="asset"><b>🚗 ${c.name}</b><div class="acct"><div><label>現值</label><b>${U.money(G.carValue())}</b></div><div><label>買價</label><b>${U.money(c.price)}</b></div></div>
          <button class="btn sm" id="as-sellc">賣掉車子</button></div>`
      : `<div class="asset"><b>🚗 還沒有車</b><p class="dim small">車子每年折舊 15%。有車壓力會小一點。</p>
          ${Life.CARS.map((t) => `<button class="btn sm" data-c="${t.id}">${t.name}　${U.money(t.price)}</button>`).join('')}</div>`;
    const box = modal(`<h3>資產</h3>
      <div class="end-stats">
        <div><label>股票帳戶淨值</label><b>${U.money(G.value())}</b></div>
        <div><label>其中現金</label><b>${U.money(G.S.acct.cash)}</b></div>
        <div><label>房產淨值</label><b>${U.money(G.houseValue())}</b></div>
        <div><label>身家合計</label><b>${U.money(G.wealth())}</b></div>
      </div>
      ${houseBox}${carBox}
      <div class="mdl-foot"><button class="btn primary" id="as-x">關閉</button></div>`, 'wide');
    const done = (r) => { if (!r.ok) return U.toast(r.msg || '無法完成', 'bad'); G.emit('trade'); assets(); };
    $('#as-x', box).onclick = close;
    $$('[data-h]', box).forEach((b) => (b.onclick = () => done(Life.buyHouse(G, b.dataset.h))));
    $$('[data-c]', box).forEach((b) => (b.onclick = () => done(Life.buyCar(G, b.dataset.c))));
    if ($('#as-sellh', box)) $('#as-sellh', box).onclick = () => done(Life.sellHouse(G));
    if ($('#as-sellc', box)) $('#as-sellc', box).onclick = () => done(Life.sellCar(G));
  }

  // ───────── 交易成績單 ─────────
  function report() {
    const a = G.S.acct, T = a.trades;
    const closed = T.filter((t) => (t.side === 'S' || t.side === 'C') && t.pnl != null && t.why !== 'dca');
    const wins = closed.filter((t) => t.pnl > 0);
    const sum = (arr, f) => arr.reduce((s, t) => s + f(t), 0);
    const best = closed.filter((t) => t.pnl > 0).sort((x, y) => y.pnl - x.pnl).slice(0, 3);
    const worst = closed.filter((t) => t.pnl < 0).sort((x, y) => x.pnl - y.pnl).slice(0, 3);
    const holds = closed.filter((t) => t.hold != null);
    const count = {};
    for (const t of T) count[t.key] = (count[t.key] || 0) + 1;
    const fav = Object.entries(count).sort((x, y) => y[1] - x[1]).slice(0, 3);
    // 賣太早：賣出後一年內又漲超過一倍
    const early = closed.filter((t) => t.side === 'S')
      .map((t) => ({ t, after: G.M.ret(t.key, t.i, Math.min(G.S.day, G.M.ahead(t.key, t.i, 250))) }))
      .filter((x) => x.after >= 1 && x.t.i < G.S.day).sort((x, y) => y.after - x.after).slice(0, 3);
    const forced = T.filter((t) => t.why === 'forced').length;
    const dt = closed.filter((t) => t.dt);
    const dtWins = dt.filter((t) => t.pnl > 0).length;
    const stops = T.filter((t) => t.why === 'stop').length;
    const row = (t) => `<tr><td>${G.shortDate(t.date)}</td><td>${nm(t.key)}${t.side === 'C' ? '（融券）' : ''}</td><td class="r ${U.dir(t.pnl)}">${U.money(t.pnl)}</td></tr>`;
    const box = modal(`<h3>交易成績單</h3>
      <div class="end-stats">
        <div><label>交易次數</label><b>${T.length}</b></div>
        <div><label>勝率</label><b>${closed.length ? U.pct(wins.length / closed.length, 0, false) : '—'}</b></div>
        <div><label>平均獲利</label><b class="up">${wins.length ? U.money(sum(wins, (t) => t.pnl) / wins.length) : '—'}</b></div>
        <div><label>平均虧損</label><b class="down">${closed.length - wins.length ? U.money(sum(closed.filter((t) => t.pnl <= 0), (t) => t.pnl) / (closed.length - wins.length)) : '—'}</b></div>
        <div><label>平均持有</label><b>${holds.length ? Math.round(sum(holds, (t) => t.hold) / holds.length) + ' 天' : '—'}</b></div>
        <div><label>稅費</label><b>${U.money(a.fees)}</b></div>
        <div><label>停損 / 斷頭</label><b>${stops} / ${forced}</b></div>
        <div><label>股息 + 利息</label><b>${U.money(a.divs + a.interest)}</b></div>
        <div><label>當沖筆數 / 勝率</label><b>${dt.length}${dt.length ? ` / ${U.pct(dtWins / dt.length, 0, false)}` : ''}</b></div>
        <div><label>當沖損益</label><b class="${U.dir(sum(dt, (t) => t.pnl))}">${dt.length ? U.money(sum(dt, (t) => t.pnl)) : '—'}</b></div>
        <div><label>違約交割</label><b class="${G.flag('defaulted') ? 'down' : ''}">${G.flag('defaulted') ? '有' : '無'}</b></div>
      </div>
      <div class="rank-grid">
        <div><h5>賺最多</h5><table class="tbl">${best.map(row).join('') || '<tr><td class="dim">—</td></tr>'}</table></div>
        <div><h5>賠最多</h5><table class="tbl">${worst.map(row).join('') || '<tr><td class="dim">—</td></tr>'}</table></div>
      </div>
      <h5>最常交易</h5><p>${fav.map(([k, n]) => `${nm(k)}（${n} 次）`).join('、') || '—'}</p>
      ${early.length ? `<h5>賣太早了</h5>${early.map((x) => `<p class="small">${G.shortDate(x.t.date)} 賣掉 ${nm(x.t.key)}，之後一年又漲了 <b class="up">${U.pct(x.after, 0)}</b>。</p>`).join('')}` : ''}
      <div class="mdl-foot"><button class="btn primary" id="rp-x">關閉</button></div>`, 'wide');
    $('#rp-x', box).onclick = close;
  }

  // ───────── 成就 ─────────
  function achievements() {
    const got = G.S.ach || {};
    const list = SL.Achieve.LIST.map((a) => `<div class="ach ${got[a.id] ? 'got' : ''}">
      <b>${got[a.id] ? '🏆' : '🔒'} ${a.name}</b><span>${a.desc}</span>${got[a.id] ? `<time>${G.shortDate(got[a.id])}</time>` : ''}</div>`).join('');
    const box = modal(`<h3>成就　<span class="dim small">${Object.keys(got).length} / ${SL.Achieve.LIST.length}</span></h3>
      <div class="ach-list">${list}</div>
      <div class="mdl-foot"><button class="btn primary" id="ac-x">關閉</button></div>`, 'wide');
    $('#ac-x', box).onclick = close;
  }

  return { plan, assets, report, achievements };
})();
