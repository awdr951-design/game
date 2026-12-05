// 遊戲主畫面：頂列、行情列表、個股資訊、下單、持股 / 排行 / 新聞 / 人生 / 年表
SL.HUD = (() => {
  const U = SL.util, A = SL.Account;
  const { $, $$ } = U;
  const G = SL.game;
  let qty = 1000, timer = null, filter = 'all', query = '', lastSlow = 0;
  let secSel = null;         // 類股分頁：目前點進去的產業（null = 產業列表）
  let mode = 'cash';         // 現股 cash / 融資 margin / 融券 short / 當沖 dt
  let priceType = 'mkt';     // 收盤價 mkt / 限價 limit
  let limitPx = 0;

  // ───────── 時間推進 ─────────
  function startPlay() {
    if (timer || !G.canStep()) return;
    $('#btn-play').textContent = '❚❚ 暫停';
    $('#btn-play').classList.add('on');
    // 速度 = 現實每秒走幾秒遊戲時間；1 倍就是每秒走 1 秒。畫面最多每 0.1 秒更新一次
    const rate = +$('#sel-speed').value;
    const ms = Math.max(100, 1000 / rate), per = Math.round((rate * ms) / 1000);
    timer = setInterval(() => {
      const ok = per === 1 ? G.second() : G.advance(per);
      if (G.queue.length) SL.Dialog.runQueue();
      if (!ok) stopPlay();
    }, ms);
  }
  function stopPlay() {
    const was = !!timer;
    if (timer) clearInterval(timer);
    timer = null;
    $('#btn-play').textContent = '▶ 播放';
    $('#btn-play').classList.remove('on');
    if (was) renderAll(); // 停下來時把節流跳過的部分補畫
  }
  G.stop = stopPlay;
  const togglePlay = () => (timer ? stopPlay() : startPlay());
  // 時間按鈕：+5 分、到收盤、下一天開盤、一週、一個月
  function go(kind) {
    stopPlay();
    if (kind === 'tick') G.tick();
    else if (kind === 'close') G.toClose();
    else if (kind === 'day') G.nextDayOpen();
    else if (kind === 'week') G.skipDays(5);
    else if (kind === 'month') G.skipDays(21);
    if (G.queue.length) SL.Dialog.runQueue();
  }

  // ───────── 頂列 ─────────
  function renderTop() {
    const S = G.S, L = S.life, a = S.acct;
    const ch = S.challenge && SL.CHALLENGES.find((c) => c.id === S.challenge.id);
    $('#tb-chapter').textContent = ch ? `挑戰：${ch.title}` : `${G.career().title}　·　${G.age()} 歲`;
    $('#tb-date').textContent = G.dateLabel();
    const ck = G.clock();
    $('#tb-clock').textContent = `${ck.time} ${ck.label}`;
    $('#tb-clock').className = 'tb-clock ' + (G.phase() && ck.label.endsWith('盤中') ? 'live' : '');
    const v = G.value(), yr = G.yearRet(), yb = G.yearBench();
    const prog = (S.day - G.i0) / Math.max(1, G.i1 - G.i0);
    const stressCls = L.stress >= 80 ? 'hot' : L.stress >= 50 ? 'warm' : '';
    const progLabel = ch ? (G.latest() ? '挑戰結束' : `挑戰進度 ${Math.round(prog * 100)}%`) : G.latest() ? '已追上今天' : `追上今天 ${Math.round(prog * 100)}%`;
    $('#tb-stats').innerHTML = `
      <div class="st" title="帳戶淨值與累計報酬（不含薪水入金）"><label>帳戶</label><b>${U.money(v)}</b><span class="${U.dir(G.ret())}">${U.pct(G.ret(), 1)}</span></div>
      <div class="st" title="今年報酬 / 台股大盤"><label>今年</label><b class="${U.dir(yr)}">${U.pct(yr, 1)}</b><span class="dim">大盤 <span class="${U.dir(yb)}">${U.pct(yb, 1)}</span></span></div>
      <div class="st"><label>現金</label><b class="${a.cash < 0 ? 'down' : ''}">${U.money(a.cash)}</b></div>
      <div class="st"><label>身家</label><b>${U.money(G.wealth())}</b></div>
      <div class="st bar ${stressCls}" title="壓力：虧損、回撤與槓桿會增加，空手或休息會下降。爆表會出事。">
        <label>壓力</label><i><em style="width:${L.stress}%"></em></i></div>
      <div class="st" title="名聲：影響年終獎金"><label>名聲</label><b>${Math.round(L.rep)}</b></div>
      <div class="st prog" title="時間進度"><label>${progLabel}</label><i><em style="width:${prog * 100}%"></em></i></div>`;
  }

  // ───────── 行情列表 ─────────
  // 成交量：台股換成張；大數字用萬、億
  const volFmt = (v) => (v >= 1e8 ? `${(v / 1e8).toFixed(2)}億` : v >= 1e5 ? `${(v / 1e4).toFixed(v >= 1e6 ? 0 : 1)}萬` : U.int(v));
  // 左邊的小 K 棒：今天的開高低收
  function miniK(b) {
    if (!b || !(b.h > b.l)) return '<i class="mk"></i>';
    const y = (p) => ((b.h - p) / (b.h - b.l)) * 100;
    const top = y(Math.max(b.o, b.c)), bot = y(Math.min(b.o, b.c));
    return `<i class="mk ${U.dir(b.c - b.o) || 'flat'}"><em style="top:0;bottom:0"></em><s style="top:${top}%;height:${Math.max(6, bot - top)}%"></s></i>`;
  }
  function row(key, isIdx) {
    const S = G.S;
    const px = G.price(key), chg = G.change(key);
    const open = G.M.has(key, S.day);
    const b = G.liveBar(key);
    const d = U.dir(chg), diff = px - px / (1 + chg);
    const mark = G.holds(key) ? '<i class="dot" title="持有中"></i>' : G.short(key) || G.dshort(key) ? '<i class="dot short" title="空單"></i>' : '';
    const vol = b && b.v ? volFmt(isIdx ? b.v : b.v / SL.Book.lotOf(key)) : '—';
    return `<div class="wrow ${S.sel === key ? 'sel' : ''} ${isIdx ? 'idx' : ''}" data-key="${key}" title="${SL.stockCode(key, S.mode)}${isIdx ? '' : ' · ' + SL.STOCKS[key].sector}">
      ${miniK(b)}
      <div class="wn"><span class="nm">${S.watch.includes(key) ? '<i class="star">★</i>' : ''}${SL.stockName(key, S.mode)}${mark}</span>
        <span class="cd">${SL.stockCode(key, S.mode)}${G.isOTC(key) ? '<i class="otc">櫃</i>' : ''}</span></div>
      <b class="wpx ${d}">${U.price(px)}</b>
      <div class="wchg ${open ? d : 'flat'}">${open ? `<b>${chg > 0 ? '▲' : chg < 0 ? '▼' : ''}${U.price(Math.abs(diff))}</b><span>(${U.pct(Math.abs(chg), 2, false)})</span>` : '<b>休市</b>'}</div>
      <div class="wvol">${vol}</div></div>`;
  }
  function matches(key) {
    if (!query) return true;
    const st = SL.STOCKS[key], hid = G.S.mode === 'hidden';
    const hay = (hid ? st.alias : `${st.name} ${key.split(':')[1]} ${st.code || ''}`) + ' ' + st.sector;
    return hay.toLowerCase().includes(query);
  }
  // 各產業的統計：平均漲跌（只算今天已經開盤的）、上漲 / 下跌家數、成交值
  function sectorStats(keys) {
    const m = {}, d = G.S.day;
    for (const k of keys) {
      const st = SL.STOCKS[k];
      if (st.index) continue;
      const g = (m[st.sector] ||= { s: st.sector, keys: [], n: 0, up: 0, dn: 0, sum: 0, live: 0, turn: 0 });
      g.keys.push(k); g.n++;
      if (!G.M.has(k, d) || !G.started(k)) continue;
      const c = G.change(k), b = G.liveBar(k);
      g.live++; g.sum += c;
      if (c > 1e-9) g.up++; else if (c < -1e-9) g.dn++;
      if (b) g.turn += b.v * b.c * G.fx(k);
    }
    return Object.values(m).map((g) => ({ ...g, chg: g.live ? g.sum / g.live : null }))
      .sort((a, b) => (b.chg ?? -9) - (a.chg ?? -9) || b.turn - a.turn);
  }
  const HEAD_STOCK = '<span></span><span>商品</span><span>成交</span><span>漲跌</span><span>成交量</span>';
  const HEAD_SEC = '<span></span><span>產業</span><span>平均漲跌</span><span>漲／跌</span><span>成交值</span>';
  // 類股：先列產業，點進去看那個產業的股票
  function renderSectors() {
    const S = G.S;
    let list = G.universe();
    if (!S.life.unlock.us) list = list.filter((k) => k.startsWith('TW:'));
    if (!secSel) {
      $('.whead').innerHTML = HEAD_SEC;
      const secs = sectorStats(list).filter((g) => !query || g.s.toLowerCase().includes(query));
      $('#watchlist').innerHTML = secs.map((g) => {
        const d = g.chg == null ? 'flat' : U.dir(g.chg);
        return `<div class="wrow srow" data-sec="${U.esc(g.s)}"><i class="sbar ${d}"></i>
          <div class="wn"><span class="nm">${U.esc(g.s)}</span><span class="cd">${g.n} 檔</span></div>
          <b class="wpx ${d}">${g.chg == null ? '—' : U.pct(g.chg)}</b>
          <div class="wchg"><b class="up">▲${g.up}</b><span class="down">▼${g.dn}</span></div>
          <div class="wvol">${g.turn ? U.money(g.turn).replace(' ', '') : '—'}</div></div>`;
      }).join('') || '<div class="dim pad small">找不到符合的產業。</div>';
      return;
    }
    $('.whead').innerHTML = HEAD_STOCK;
    const g = sectorStats(list.filter((k) => SL.STOCKS[k].sector === secSel))[0];
    const keys = g ? [...g.keys].sort((a, b) => G.change(b) - G.change(a)) : [];
    $('#watchlist').innerHTML = `<div class="sback" title="回到產業列表"><b>‹</b> ${U.esc(secSel)}
        ${g && g.chg != null ? `<span class="${U.dir(g.chg)}">平均 ${U.pct(g.chg)}</span><span class="dim small">▲${g.up}　▼${g.dn}</span>` : ''}</div>`
      + keys.map((k) => row(k, false)).join('');
  }
  // 從別的地方（大盤、排行、產業概況）直接打開某個產業
  function openSector(s) {
    if (isPhone()) setPage('watch');
    filter = 'sec'; secSel = s; query = '';
    $('#in-search').value = '';
    $$('.wtab').forEach((x) => x.classList.toggle('active', x.dataset.f === 'sec'));
    renderWatch();
    $('.watch').scrollTop = 0;
  }

  function renderWatch() {
    const S = G.S, us = !!S.life.unlock.us;
    if (filter === 'sec') { $('#index-box').innerHTML = ''; renderSectors(); return; }
    $('.whead').innerHTML = HEAD_STOCK;
    $('#index-box').innerHTML = query || filter === 'star' ? '' :G.indices().filter((k) => filter === 'all' || filter === 'hold' || k.startsWith(filter.toUpperCase())).map((k) => row(k, true)).join('');
    let list = G.universe();
    if (filter === 'tw') list = list.filter((k) => k.startsWith('TW:'));
    if (filter === 'us') list = list.filter((k) => k.startsWith('US:'));
    if (filter === 'star') list = list.filter((k) => S.watch.includes(k));
    if (filter === 'hold') list = list.filter((k) => G.holds(k) || G.short(k));
    list = list.filter(matches);
    let html = list.map((k) => row(k, false)).join('');
    if (filter === 'us' && !us) html = '<div class="dim pad small">美股要等你進投信、開通複委託之後才能交易。</div>';
    else if (!list.length) html = `<div class="dim pad small">${query ? '找不到符合的股票。' : filter === 'star' ? '還沒有自選股。點個股名稱旁的 ☆ 加入。' : '空手中。'}</div>`;
    $('#watchlist').innerHTML = html;
  }

  // ───────── 個股標頭 ─────────
  function renderHead() {
    const S = G.S, key = S.sel, st = SL.STOCKS[key];
    const px = G.price(key), chg = G.change(key);
    const yr = G.M.ret(key, S.ys.i, S.day);
    const desc = S.mode === 'hidden' ? (st.hdesc || '') : (st.desc || '');
    const dy = st.index ? null : G.dividendYield(key);
    const diff = px - px / (1 + chg);
    $('#stock-head').innerHTML = `
      <div class="sh-l">${st.index ? '' : `<button class="star-btn" id="btn-star" title="加入 / 移出自選股">${S.watch.includes(key) ? '★' : '☆'}</button>`}
        <h2>${SL.stockName(key, S.mode)}</h2><span class="sh-code">${SL.stockCode(key, S.mode)}</span>
        <span class="chip">${st.sector}</span>${G.isOTC(key) ? '<span class="chip">上櫃</span>' : ''}
        ${desc ? `<p class="sh-desc" title="${U.esc(desc)}">${desc}</p>` : ''}</div>
      <div class="sh-r"><b class="big ${U.dir(chg)}">${U.price(px)}</b>
        <span class="sh-chg ${U.dir(chg)}">${chg > 0 ? '▲' : chg < 0 ? '▼' : ''}${U.pct(chg)} (${diff >= 0 ? '+' : '-'}${U.price(Math.abs(diff))})</span>
        <div class="sh-kv"><label>今年</label><b class="${U.dir(yr)}">${U.pct(yr, 1)}</b></div>
        ${dy != null ? `<div class="sh-kv" title="近一年現金股利 / 現價"><label>殖利率</label><b>${dy > 0 ? U.pct(dy, 2, false) : '—'}</b></div>` : ''}
        ${A.isUS(key) ? `<div class="sh-kv"><label>美元匯率</label><b>${G.fxRate().toFixed(2)}</b></div>` : ''}</div>`;
    if ($('#btn-star')) $('#btn-star').onclick = () => G.toggleWatch(key);
  }

  // ───────── 下單 ─────────
  const SIDES = { cash: ['B', 'S'], margin: ['B', 'S'], short: ['SS', 'C'], dt: ['B', 'S'] };
  const LABEL = { cash: ['買進', '賣出'], margin: ['融資買進', '賣出還款'], short: ['融券賣出', '融券買回'], dt: ['當沖買進', '當沖賣出'] };
  const tradeMode = () => (mode === 'margin' ? 'margin' : mode === 'dt' ? 'dt' : 'cash');

  function renderTrade() {
    const S = G.S, key = S.sel, box = $('#trade');
    if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return updateTradeNums();
    if (SL.STOCKS[key]?.index) {
      box.innerHTML = '<div class="tr-msg">大盤指數無法直接交易。點左側個股開始下單。</div>';
      return;
    }
    const L = S.life, p = G.pos(key), sh = G.short(key), ds = G.dshort(key), lot = A.rules.lot(key);
    if ((mode === 'margin' || mode === 'short') && !G.canMargin(key)) mode = 'cash';
    if (mode === 'dt' && !G.canDayTrade(key)) mode = 'cash';
    const open = G.isOpen(key);
    const [l1, l2] = LABEL[mode];
    const canRight = mode === 'short' ? !!sh : mode === 'dt' ? (!!p || SL.Intraday.dtShortAllowed(G.date())) : !!p;
    const closedMsg = open ? '' : G.S.closed ? '今天已收盤，按「+5分」或「下一天」到明天開盤' : !G.started(key) ? `${key.startsWith('US:') ? '美股' : '台股'}還沒開盤，可以先掛限價單` : '這個盤已經收盤';
    box.innerHTML = `
      <div class="tr-row tr-modes">
        <div class="seg" id="seg-mode">
          <button data-m="cash" class="${mode === 'cash' ? 'on' : ''}">現股</button>
          ${G.canMargin(key) ? `<button data-m="margin" class="${mode === 'margin' ? 'on' : ''}" title="自備${G.isOTC(key) ? '五' : '四'}成、借${G.isOTC(key) ? '五' : '六'}成，年利率 6.5%">融資</button>
          <button data-m="short" class="${mode === 'short' ? 'on' : ''}" title="繳九成保證金放空">融券</button>` : ''}
          ${G.canDayTrade(key) ? `<button data-m="dt" class="${mode === 'dt' ? 'on' : ''}" title="用當沖額度（淨值兩倍）買進或先賣，13:30 收盤前要沖掉">當沖</button>` : ''}
        </div>
        <div class="seg" id="seg-ptype">
          <button data-t="mkt" class="${priceType === 'mkt' ? 'on' : ''}" title="以現在的價格立即成交">市價</button>
          <button data-t="limit" class="${priceType === 'limit' ? 'on' : ''}" title="下一秒起觸價成交，30 天有效">限價</button>
        </div>
        ${priceType === 'limit' ? `<input id="in-limit" type="number" step="0.01" value="${+(limitPx || G.price(key)).toFixed(2)}" title="限價">` : ''}
        <button class="btn sm ghost" id="btn-plan" title="每月固定金額自動買進">📅 定期定額</button>
      </div>
      <div class="tr-row">
        <div class="tr-qty">
          <label>股數</label>
          <input id="in-qty" type="number" min="0" step="${lot}" value="${qty}">
          <span class="unit" id="qty-unit"></span>
        </div>
        <div class="tr-quick">
          <button class="btn sm" data-q="lot">+${lot === 1000 ? '1 張' : '10 股'}</button>
          <button class="btn sm" data-q="lot10">+${lot === 1000 ? '10 張' : '100 股'}</button>
          <button class="btn sm" data-q="half">半倉</button>
          <button class="btn sm" data-q="max">最大</button>
          <button class="btn sm" data-q="all" ${canRight ? '' : 'disabled'}>全部${mode === 'short' ? '融券' : '持股'}</button>
        </div>
        <div class="tr-act">
          <button class="btn buy ${mode === 'short' ? 'alt' : ''}" id="btn-buy" ${open || priceType === 'limit' ? '' : 'disabled'}>${priceType === 'limit' ? '掛' : ''}${l1} <small>B</small></button>
          <button class="btn sell ${mode === 'short' ? 'alt' : ''}" id="btn-sell" ${(open || priceType === 'limit') && canRight ? '' : 'disabled'}>${priceType === 'limit' ? '掛' : ''}${l2} <small>S</small></button>
        </div>
      </div>
      ${closedMsg && priceType === 'mkt' ? `<div class="tr-closed">⏸ ${closedMsg}</div>` : ''}
      <div class="tr-info" id="tr-info"></div>
      <div class="tr-row tr-extra">
        ${p && L.unlock.stop ? `
          <div class="tr-stop">
            <label>停損</label><input id="in-stop" type="number" step="0.01" value="${p.stop ? +p.stop.toFixed(2) : ''}" placeholder="價格">
            <label>停利</label><input id="in-take" type="number" step="0.01" value="${p.take ? +p.take.toFixed(2) : ''}" placeholder="價格">
            <button class="btn sm" id="btn-stops">設定</button>
            <button class="btn sm" id="btn-stop10" title="以現價下方 10% 設停損">−10%</button>
          </div>` : p ? '<div class="dim small">（停損 / 停利功能尚未解鎖）</div>' : ''}
        ${L.unlock.research ? `<button class="btn sm ghost" id="btn-research" ${S.researchCD > 0 ? 'disabled' : ''}>
          🍵 請教陳老師${S.researchCD > 0 ? `（${S.researchCD} 天後）` : ''}</button>` : ''}
      </div>`;
    updateTradeNums();

    $$('#seg-mode button', box).forEach((b) => (b.onclick = () => { mode = b.dataset.m; renderTrade(); }));
    $$('#seg-ptype button', box).forEach((b) => (b.onclick = () => { priceType = b.dataset.t; limitPx = G.price(key); renderTrade(); }));
    if ($('#in-limit')) $('#in-limit').oninput = (e) => { limitPx = +e.target.value || 0; updateTradeNums(); };
    $('#btn-plan').onclick = () => SL.Panels.plan(key);
    $('#in-qty').oninput = (e) => { qty = Math.max(0, Math.floor(+e.target.value || 0)); updateTradeNums(); };
    $$('.tr-quick .btn', box).forEach((b) => (b.onclick = () => {
      const t = b.dataset.q, max = G.maxQty(key, SIDES[mode][0], tradeMode());
      const round = (n) => (lot === 1000 && n >= 1000 ? Math.floor(n / 1000) * 1000 : n);
      if (t === 'lot') qty += lot === 1000 ? 1000 : 10;
      if (t === 'lot10') qty += lot === 1000 ? 10000 : 100;
      if (t === 'max') qty = round(max);
      if (t === 'half') qty = round(Math.floor(max / 2));
      if (t === 'all') qty = mode === 'short' ? sh?.qty || 0 : mode === 'dt' && ds ? ds.qty : p?.qty || 0;
      $('#in-qty').value = qty; updateTradeNums();
    }));
    $('#btn-buy').onclick = () => act(0);
    $('#btn-sell').onclick = () => act(1);
    if ($('#btn-stops')) {
      $('#btn-stops').onclick = () => { G.setStops(key, +$('#in-stop').value, +$('#in-take').value); U.toast('已設定停損 / 停利'); };
      $('#btn-stop10').onclick = () => { $('#in-stop').value = (G.price(key) * 0.9).toFixed(2); };
    }
    if ($('#btn-research')) $('#btn-research').onclick = () => {
      const r = G.research(key);
      if (!r) return;
      SL.Screens.say('chen', r.text, '請教陳老師');
      renderTrade();
    };
  }

  function updateTradeNums() {
    const key = G.S.sel, info = $('#tr-info');
    if (!info) return;
    const px = priceType === 'limit' && limitPx > 0 ? limitPx : G.price(key), fx = G.fx(key), lot = A.rules.lot(key);
    const gross = px * qty * fx;
    const fee = qty > 0 ? Math.max(A.rules.minFee(key), Math.round(gross * A.rules.feeRate(key))) : 0;
    const p = G.pos(key), sh = G.short(key), ds = G.dshort(key);
    const unit = $('#qty-unit');
    if (unit) unit.textContent = lot === 1000 ? `= ${(qty / 1000).toLocaleString()} 張` : '股';
    const ratio = A.rules.loanRatio(G.isOTC(key));
    const dtRate = SL.Intraday.dtTax(G.date());
    let need = '';
    if (mode === 'margin') need = `<span>自備 <b>${U.money(gross * (1 - ratio) + fee)}</b>、融資 ${U.money(gross * ratio)}</span>`;
    else if (mode === 'short') need = `<span>保證金 <b>${U.money(gross * A.rules.shortDeposit)}</b></span>`;
    else if (mode === 'dt') need = `<span>當沖額度 <b>${U.money(G.dtCredit())}</b>・當沖證交稅 ${(dtRate * 100).toFixed(2)}%</span>`;
    const tq = p ? A.todayQty(p, G.S.day) : 0;
    let posTxt = '';
    if (p) {
      const val = p.qty * G.priceFx(key), pnl = val - p.cost;
      const r = p.loan > 0 ? A.longRatio(p, G.price(key)) : null;
      posTxt += `<span>持有 <b>${U.int(p.qty)}</b> 股（${U.pct(val / Math.max(1, G.value()), 1, false)}），均價 ${U.price(p.cost / p.qty / fx)}，
        未實現 <b class="${U.dir(pnl)}">${U.money(pnl)}（${U.pct(pnl / p.cost, 1)}）</b></span>
        ${r ? `<span class="${r < 1.5 ? 'warn' : ''}">融資 ${U.money(p.loan)}・維持率 ${Math.round(r * 100)}%</span>` : ''}
        ${tq > 0 && key.startsWith('TW:') ? `<span class="warn">今天買進 ${U.int(tq)} 股${SL.Intraday.dtAllowed(G.date()) ? '（今天賣掉算當沖）' : '（2014 年前要明天才能賣）'}</span>` : ''}`;
    }
    if (ds) {
      const pnl = ds.proceeds - ds.qty * G.price(key);
      posTxt += `<span class="warn">先賣 <b>${U.int(ds.qty)}</b> 股未買回，未實現 <b class="${U.dir(pnl)}">${U.money(pnl)}</b>・13:30 前要買回</span>`;
    }
    if (mode === 'dt' && G.S.acct.cash < 0) posTxt += `<span class="warn">現金 ${U.money(G.S.acct.cash)}：收盤前沒沖掉就會違約交割</span>`;
    if (sh) {
      const mv = sh.qty * G.price(key), pnl = sh.proceeds - mv;
      const r = A.shortRatio(sh, G.price(key));
      posTxt += `<span>融券 <b>${U.int(sh.qty)}</b> 股，均價 ${U.price(sh.proceeds / sh.qty)}，
        未實現 <b class="${U.dir(pnl)}">${U.money(pnl)}</b></span><span class="${r < 1.5 ? 'warn' : ''}">維持率 ${Math.round(r * 100)}%</span>`;
    }
    const maxLabel = mode === 'short' ? '最多可空' : '最多可買';
    info.innerHTML = `
      <span>${priceType === 'limit' ? '限價' : '現價'} <b>${U.price(px)}</b>${fx !== 1 ? ` × ${fx.toFixed(2)}` : ''}</span>
      <span>金額 <b>${U.money(gross)}</b></span>
      ${need}
      <span>手續費 ${U.int(fee)}${A.rules.taxRate(key) ? `・賣出證交稅 ${(A.rules.taxRate(key) * 100).toFixed(1)}%` : ''}</span>
      <span>${maxLabel} ${U.int(G.maxQty(key, SIDES[mode][0], tradeMode()))} 股</span>
      ${!G.M.has(key, G.S.day) ? '<span class="warn">今日休市</span>' : ''}
      ${posTxt}`;
  }

  // 下單：which = 0 左邊（買 / 融券賣出）、1 右邊（賣 / 融券買回）
  function act(which) {
    const key = G.S.sel;
    if (SL.STOCKS[key]?.index) return;
    const side = SIDES[mode][which];
    const held = G.pos(key)?.qty || 0;
    const q = side === 'S' ? (mode === 'dt' && !held ? qty : Math.min(qty, held)) : side === 'C' ? Math.min(qty, G.short(key)?.qty || 0) : qty;
    const nm = SL.stockName(key, G.S.mode);
    const tag = mode === 'dt' ? '當沖' : '';
    if (priceType === 'limit') {
      const r = G.placeOrder(key, side, q, limitPx, tradeMode());
      if (!r.ok) return U.toast(r.msg, 'bad');
      return U.toast(`已掛限價單：${tag}${G.SIDE_NAME[side]} ${nm} ${U.int(q)} 股 @ ${U.price(limitPx)}`);
    }
    const r = G.trade(key, side, q, tradeMode());
    if (!r.ok) return U.toast(r.msg, 'bad');
    const txt = { B: `${tag}買進 ${nm} ${U.int(q)} 股${r.loan ? `（融資 ${U.money(r.loan)}）` : ''}${r.pnl != null ? `，回補損益 ${U.money(r.pnl)}` : ''}`,
      S: `${tag}賣出 ${nm} ${U.int(q)} 股${r.pnl != null ? `，損益 ${U.money(r.pnl)}` : '（先賣，收盤前要買回）'}`,
      SS: `融券賣出 ${nm} ${U.int(q)} 股`, C: `融券買回 ${nm} ${U.int(q)} 股，損益 ${U.money(r.pnl)}` }[side];
    const fillTxt = r.px ? `　均價 ${U.price(r.px)}${r.levels > 1 ? `（吃了 ${r.levels} 檔）` : ''}` : '';
    U.toast(txt + fillTxt, r.pnl == null ? 'up' : r.pnl >= 0 ? 'up' : 'down');
  }

  // ───────── 右側：持股 ─────────
  function renderPos() {
    const S = G.S, a = S.acct;
    const nm = (k) => SL.stockName(k, S.mode);
    const longs = Object.entries(a.pos).map(([key, p]) => {
      const val = p.qty * G.priceFx(key), pnl = val - p.cost;
      return `<tr data-key="${key}"><td>${nm(key)}${p.loan > 0 ? ' <i class="tag-m">資</i>' : ''}${p.stop || p.take ? ' <span class="dim" title="已設停損/停利">⚑</span>' : ''}</td>
        <td class="r">${U.int(p.qty)}</td><td class="r">${U.price(G.price(key))}</td><td class="r">${U.money(val)}</td>
        <td class="r ${U.dir(pnl)}">${U.pct(pnl / p.cost, 1)}</td></tr>`;
    }).join('');
    const shorts = Object.entries(a.shorts).map(([key, s]) => {
      const mv = s.qty * G.price(key), pnl = s.proceeds - mv;
      return `<tr data-key="${key}"><td>${nm(key)} <i class="tag-s">券</i></td><td class="r">−${U.int(s.qty)}</td>
        <td class="r">${U.price(G.price(key))}</td><td class="r">${U.money(-mv)}</td><td class="r ${U.dir(pnl)}">${U.pct(pnl / s.proceeds, 1)}</td></tr>`;
    }).join('') + Object.entries(a.dshort || {}).map(([key, s]) => {
      const mv = s.qty * G.price(key), pnl = s.proceeds - mv;
      return `<tr data-key="${key}"><td>${nm(key)} <i class="tag-s">沖</i></td><td class="r">−${U.int(s.qty)}</td>
        <td class="r">${U.price(G.price(key))}</td><td class="r">${U.money(-mv)}</td><td class="r ${U.dir(pnl)}">${U.money(pnl)}</td></tr>`;
    }).join('');
    const orders = a.orders.length ? `<div class="li dim">還有 ${a.orders.length} 筆限價委託，請看「委託」分頁。</div>` : '';
    const plans = a.plans.map((p) => `<div class="li"><span>每月 ${p.dom} 日　${nm(p.key)}　${U.money(p.amount)}</span><button class="x" data-plan="${p.id}" title="停止">✕</button></div>`).join('');
    const v = G.value(), inv = G.invested(), loans = A.loans(a);
    $('#tab-pos').innerHTML = `
      <table class="tbl"><thead><tr><th>標的</th><th class="r">股數</th><th class="r">現價</th><th class="r">市值</th><th class="r">損益</th></tr></thead>
      <tbody>${longs + shorts || '<tr><td colspan="5" class="dim c">空手中</td></tr>'}</tbody></table>
      ${orders}
      ${plans ? `<h5>定期定額</h5>${plans}` : ''}
      <div class="acct">
        <div><label>淨值</label><b>${U.money(v)}</b></div>
        <div><label>曝險比重</label><b class="${inv / Math.max(1, v) > 1 ? 'warn' : ''}">${U.pct(inv / Math.max(1, v), 0, false)}</b></div>
        <div><label>累計報酬</label><b class="${U.dir(G.ret())}">${U.pct(G.ret(), 1)}</b></div>
        <div><label>同期大盤</label><b class="${U.dir(G.benchRet())}">${U.pct(G.benchRet(), 1)}</b></div>
        <div><label>已實現</label><b class="${U.dir(a.realized)}">${U.money(a.realized)}</b></div>
        <div><label>領到股息</label><b>${U.money(a.divs)}</b></div>
        <div><label>存款利息</label><b>${U.money(a.interest)}</b></div>
        ${a.cash < -1 ? `<div><label>透支</label><b class="down" title="年息 10%，記得賣股票補回來">${U.money(-a.cash)}</b></div>` : ''}
        <div><label>稅費</label><b>${U.money(a.fees)}</b></div>
        ${loans > 0 || a.marginInt > 0 ? `<div><label>融資餘額</label><b>${U.money(loans)}</b></div><div><label>融資利息</label><b>${U.money(a.marginInt)}</b></div>` : ''}
        <div><label>最大回撤</label><b class="down">${U.pct(-a.maxDD, 1)}</b></div>
        <div><label>利率</label><b>${(SL.Life.rate(G.year()) * 100).toFixed(2)}%</b></div>
      </div>
      <canvas id="eq-spark" height="70"></canvas>`;
    $$('#tab-pos tr[data-key]').forEach((tr) => (tr.onclick = () => select(tr.dataset.key)));
    $$('#tab-pos [data-plan]').forEach((b) => (b.onclick = () => G.removePlan(+b.dataset.plan)));
    drawEquity();
  }

  // 累計報酬曲線 vs 台股大盤（同起點）
  function drawEquity() {
    const cv = $('#eq-spark');
    if (!cv || !cv.parentElement.clientWidth) return;
    const nav = G.S.acct.navHist;
    const w = cv.parentElement.clientWidth - 4, ht = 70, dpr = devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = ht * dpr; cv.style.width = w + 'px'; cv.style.height = ht + 'px';
    const c = cv.getContext('2d'); c.scale(dpr, dpr);
    if (nav.length < 2) return;
    const step = Math.max(1, Math.floor(nav.length / w));
    const pts = [], bench = [];
    for (let n = 0; n < nav.length; n += step) { pts.push(nav[n]); bench.push(1 + G.M.ret('TW:^TWII', G.i0, G.i0 + n)); }
    pts.push(nav.at(-1)); bench.push(1 + G.benchRet());
    const all = pts.concat(bench);
    const mx = Math.max(...all), mn = Math.min(...all);
    const X = (n) => (n / (pts.length - 1)) * w, Y = (v) => ht - 4 - ((v - mn) / (mx - mn || 1)) * (ht - 16);
    const line = (arr, col, lw) => { c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); arr.forEach((v, n) => (n ? c.lineTo(X(n), Y(v)) : c.moveTo(X(n), Y(v)))); c.stroke(); };
    line(bench, '#6b7380', 1);
    line(pts, getComputedStyle(document.body).getPropertyValue('--accent').trim(), 1.6);
    c.fillStyle = '#8a94a3'; c.font = '10px sans-serif'; c.fillText('— 你的累計報酬　— 台股大盤', 4, 10);
  }

  // ───────── 五檔報價 / 成交明細 ─────────
  let bookTab = 'book';
  // 五檔的量：十萬以上用「萬」，欄位才放得下
  const bq = (q) => (q >= 1e5 ? `${(q / 1e4).toFixed(q >= 1e7 ? 0 : 1)}萬` : U.int(q));
  function renderBook() {
    const S = G.S, key = S.sel, box = $('#book');
    if (SL.STOCKS[key]?.index) { box.innerHTML = '<div class="dim small pad">大盤沒有五檔。</div>'; return; }
    const head = `<div class="bk-tabs"><button data-b="book" class="${bookTab === 'book' ? 'on' : ''}">五檔</button><button data-b="tape" class="${bookTab === 'tape' ? 'on' : ''}">明細</button></div>`;
    const unit = SL.Book.lotOf(key) === 1000 ? '張' : '股';
    let body;
    if (bookTab === 'tape') {
      const rows = SL.Book.tape(G, key, 11);
      body = rows.length
        ? `<table class="bk-tape"><tr><th>時間</th><th class="r">成交</th><th class="r">量（${unit}）</th></tr>${rows.map((r) =>
          `<tr><td>${r.time}</td><td class="r ${U.dir(r.chg)}">${U.price(r.px)} ${r.dir > 0 ? '▲' : r.dir < 0 ? '▼' : ''}</td><td class="r">${bq(r.vol)}</td></tr>`).join('')}</table>`
        : '<div class="dim small pad">還沒有成交。</div>';
    } else {
      const bk = SL.Book.book(G, key);
      if (!bk) {
        body = `<div class="dim small pad">${G.started(key) ? '已收盤' : '尚未開盤'}　參考價 ${U.price(G.started(key) ? G.price(key) : G.M.prevClose(key, S.day) || G.price(key))}</div>`;
      } else {
        const ref = G.M.prevClose(key, S.day) || G.price(key);
        const max = Math.max(1, ...bk.bids.map((x) => x.qty), ...bk.asks.map((x) => x.qty));
        const cell = (lv, side) => lv
          ? `<div class="bk-cell ${side}" data-px="${lv.px}" title="點一下帶入限價"><i style="width:${Math.min(100, (lv.qty / max) * 100)}%"></i>
              ${side === 'bid' ? `<span class="q">${bq(lv.qty)}</span><b class="${U.dir(lv.px / ref - 1)}">${U.price(lv.px)}</b>`
                : `<b class="${U.dir(lv.px / ref - 1)}">${U.price(lv.px)}</b><span class="q">${bq(lv.qty)}</span>`}</div>`
          : `<div class="bk-cell empty ${side}">${side === 'ask' && bk.locked === 'up' ? '漲停' : side === 'bid' && bk.locked === 'dn' ? '跌停' : ''}</div>`;
        const sum = (arr) => arr.reduce((s, x) => s + x.qty, 0);
        body = `<div class="bk-head"><span>委買（${unit}）</span><span>委賣（${unit}）</span></div>
          ${[0, 1, 2, 3, 4].map((i) => `<div class="bk-row">${cell(bk.bids[i], 'bid')}${cell(bk.asks[i], 'ask')}</div>`).join('')}
          <div class="bk-foot"><span>${bq(sum(bk.bids))}</span><span class="dim">${bk.locked === 'up' ? '漲停鎖死' : bk.locked === 'dn' ? '跌停鎖死' : '合計'}</span><span>${bq(sum(bk.asks))}</span></div>`;
      }
    }
    box.innerHTML = head + body;
    $$('.bk-tabs button', box).forEach((b) => (b.onclick = () => { bookTab = b.dataset.b; renderBook(); }));
    $$('.bk-cell[data-px]', box).forEach((c) => (c.onclick = () => { priceType = 'limit'; limitPx = +c.dataset.px; renderTrade(); }));
  }

  // ───────── 右側：閃電下單 ─────────
  // 中間一排價格（現價灰底、跟著跳），左邊點委買欄 = 在那個價位買進、右邊點委賣欄 = 賣出；
  // 自己的掛單顯示在最外側，點一下就刪單。滾輪上下捲價位，「置中」回到現價。
  let flashOff = 0, flashLock = false, flashConfirm = U.store.get('stocklife.flashConfirm') ?? true;
  const flashRows = () => (isPhone() ? 6 : 10); // 現價上下各幾檔（手機少一點，下單按鈕才不用捲）
  const pk = (p) => (+p).toFixed(2);

  function flashSides() {
    // 左邊（買方）、右邊（賣方）對應到目前交易模式的委託種類
    return mode === 'short' ? { buy: 'C', sell: 'SS' } : { buy: 'B', sell: 'S' };
  }
  function flashQty(side, key) {
    const held = G.pos(key)?.qty || 0;
    if (side === 'S') return mode === 'dt' && !held ? qty : Math.min(qty, held);
    if (side === 'C') return Math.min(qty, G.short(key)?.qty || 0);
    return qty;
  }
  function flashAsk(msg) { return !flashConfirm || window.confirm(msg); }

  function flashLimit(isBuy, px) {
    const key = G.S.sel;
    if (flashLock) return U.toast('畫面已上鎖，先按 🔒 解鎖才能下單', 'bad');
    const side = isBuy ? flashSides().buy : flashSides().sell;
    const q = flashQty(side, key), nm = SL.stockName(key, G.S.mode);
    if (!(q > 0)) return U.toast(side === 'S' ? '沒有持股可以賣' : side === 'C' ? '沒有融券可以買回' : '請先設定數量', 'bad');
    if (!flashAsk(`${G.SIDE_NAME[side]} ${nm} ${U.int(q)} 股 @ ${U.price(px)}？`)) return;
    const r = G.placeOrder(key, side, q, px, tradeMode());
    if (!r.ok) return U.toast(r.msg, 'bad');
    U.toast(`⚡ ${G.SIDE_NAME[side]} ${nm} ${U.int(q)} 股 @ ${U.price(px)}`);
    renderFlash();
  }
  function flashCancel(ids, what) {
    if (flashLock) return U.toast('畫面已上鎖，先按 🔒 解鎖才能刪單', 'bad');
    if (!ids.length || !flashAsk(`刪除${what}？`)) return;
    ids.forEach((id) => G.cancelOrder(id));
    U.toast(`已刪單：${what}`);
    renderFlash();
  }
  function flashMarket(isBuy) {
    if (flashLock) return U.toast('畫面已上鎖，先按 🔒 解鎖才能下單', 'bad');
    const key = G.S.sel, side = isBuy ? flashSides().buy : flashSides().sell;
    const q = flashQty(side, key);
    if (!(q > 0)) return U.toast('數量是 0', 'bad');
    if (!flashAsk(`市價${G.SIDE_NAME[side]} ${SL.stockName(key, G.S.mode)} ${U.int(q)} 股？`)) return;
    const r = G.trade(key, side, q, tradeMode());
    if (!r.ok) return U.toast(r.msg, 'bad');
    U.toast(`⚡ 市價${G.SIDE_NAME[side]} ${U.int(q)} 股，均價 ${U.price(r.px)}`, isBuy ? 'up' : 'down');
  }

  function renderFlash() {
    const S = G.S, key = S.sel, box = $('#flash');
    if (!box || !document.body.classList.contains('flash-ui')) return;
    if (document.activeElement?.id === 'fl-qty') return; // 正在輸入數量時不要重畫，不然會被洗掉
    const nm = SL.stockName(key, S.mode);
    if (SL.STOCKS[key]?.index) { box.innerHTML = '<div class="dim small pad">大盤不能下單，先在左邊選一檔股票。</div>'; return; }
    const lot = A.rules.lot(key), unit = lot === 1000 ? '張' : '股';
    const tick = (p) => SL.Book.tickOf(key, p);
    const up1 = (p) => +(p + tick(p)).toFixed(4), dn1 = (p) => +(p - tick(p - 1e-9)).toFixed(4);
    const cur = G.price(key) || 0;
    const ref = G.M.prevClose(key, S.day) || cur;
    const { up, dn } = SL.Book.limits(G, key);
    // 中心價：現價對齊到升降單位，再加上捲動的檔數
    let center = Math.round(cur / tick(cur)) * tick(cur);
    for (let k = 0; k < Math.abs(flashOff); k++) center = flashOff > 0 ? Math.min(up, up1(center)) : Math.max(dn, dn1(center));
    const prices = [center];
    for (let k = 0; k < flashRows(); k++) { const p = up1(prices[0]); if (p > up + 1e-9) break; prices.unshift(p); }
    for (let k = 0; k < flashRows(); k++) { const p = dn1(prices[prices.length - 1]); if (p < dn - 1e-9 || p <= 0) break; prices.push(p); }

    // 五檔與自己的掛單，用價格對應
    const bk = SL.Book.book(G, key);
    const bidQ = new Map(), askQ = new Map();
    if (bk) { bk.bids.forEach((x) => bidQ.set(pk(x.px), x.qty)); bk.asks.forEach((x) => askQ.set(pk(x.px), x.qty)); }
    const mine = { b: new Map(), s: new Map() };
    for (const o of S.acct.orders) {
      if (o.key !== key || o.why === 'forced') continue;
      const m = ['B', 'C', 'DC'].includes(o.side) ? mine.b : mine.s;
      const k = pk(o.limit), e = m.get(k) || { qty: 0, ids: [] };
      e.qty += o.qty; e.ids.push(o.id); m.set(k, e);
    }
    const curK = pk(Math.round(cur / tick(cur)) * tick(cur));
    const maxQ = Math.max(1, ...bidQ.values(), ...askQ.values());
    const bar = (q, side) => (q ? `<i class="fl-bar ${side}" style="width:${Math.min(100, (q / maxQ) * 100)}%"></i>` : '');
    const myCell = (e, side) => (e ? `<td class="fl-my ${side} has" data-cancel="${side}" title="點一下刪單">${bq(e.qty / lot)}<small>✕</small></td>` : `<td class="fl-my ${side}"></td>`);

    const rows = prices.map((p) => {
      const k = pk(p), b = bidQ.get(k), a = askQ.get(k);
      const lim = Math.abs(p - up) < 1e-6 && up !== Infinity ? '<em class="up">漲停</em>' : Math.abs(p - dn) < 1e-6 && dn > 0 ? '<em class="down">跌停</em>' : '';
      return `<tr data-px="${k}" class="${k === curK ? 'now' : ''}">
        ${myCell(mine.b.get(k), 'b')}
        <td class="fl-q b" data-act="buy" title="在 ${U.price(p)} 掛買單">${bar(b, 'b')}<span>${b ? bq(b) : ''}</span></td>
        <td class="fl-p ${U.dir(p / ref - 1)}">${U.price(p)}${lim}</td>
        <td class="fl-q s" data-act="sell" title="在 ${U.price(p)} 掛賣單">${bar(a, 's')}<span>${a ? bq(a) : ''}</span></td>
        ${myCell(mine.s.get(k), 's')}</tr>`;
    }).join('');

    const lab = LABEL[mode] || LABEL.cash;
    const leftLab = mode === 'short' ? lab[1] : lab[0], rightLab = mode === 'short' ? lab[0] : lab[1];
    const myTotal = (m) => [...m.values()].reduce((s, e) => s + e.qty, 0);
    const open = G.isOpen(key);
    box.innerHTML = `
      <div class="fl-head"><b>${nm}</b> <span class="fl-code">${SL.stockCode(key, S.mode)}</span>
        <span class="fl-time">${open ? G.clock().time : G.S.closed ? '已收盤（可預掛明天）' : '未開盤（可預掛）'}</span></div>
      <div class="fl-modes">${['cash', 'margin', 'short', 'dt'].map((m) =>
        `<button class="btn sm ${mode === m ? 'primary' : 'ghost'}" data-fmode="${m}">${{ cash: '現股', margin: '融資', short: '融券', dt: '當沖' }[m]}</button>`).join('')}</div>
      <table class="fl-tbl">
        <thead><tr><th>我的買單</th><th class="b">${leftLab}▼</th><th>價格</th><th class="s">${rightLab}▲</th><th>我的賣單</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="fl-bar-row">
        <label>數量 <input id="fl-qty" type="number" min="1" step="1" value="${Math.max(1, Math.round(qty / lot))}"> ${unit}</label>
        <button class="btn sm ${flashLock ? 'primary' : 'ghost'}" id="fl-lock" title="上鎖後不能下單、刪單，只看盤">${flashLock ? '🔒 已上鎖' : '🔓'}</button>
        <button class="btn sm ${flashConfirm ? 'primary' : 'ghost'}" id="fl-confirm" title="下單 / 刪單前先跳確認視窗">確認${flashConfirm ? '開' : '關'}</button>
      </div>
      <div class="fl-bar-row">
        <button class="btn fl-mkt b" id="fl-mb">市價${leftLab}</button>
        <button class="btn sm ghost fl-step" data-step="5" title="往上捲 5 檔">▲</button>
        <button class="btn sm ghost" id="fl-center" title="回到現價">置中</button>
        <button class="btn sm ghost fl-step" data-step="-5" title="往下捲 5 檔">▼</button>
        <button class="btn sm ghost" id="fl-delall" title="刪除這檔全部掛單">全刪</button>
        <button class="btn fl-mkt s" id="fl-ms">市價${rightLab}</button>
      </div>
      <div class="dim small fl-total">掛單合計：買 ${bq(myTotal(mine.b) / lot)}・賣 ${bq(myTotal(mine.s) / lot)} ${unit}　｜　滾輪或 ▲▼ 捲動價位</div>`;

    // 事件
    box.querySelector('.fl-tbl tbody').onclick = (e) => {
      const td = e.target.closest('td'), tr = e.target.closest('tr');
      if (!td || !tr) return;
      const px = +tr.dataset.px;
      if (td.dataset.cancel) {
        const e2 = (td.dataset.cancel === 'b' ? mine.b : mine.s).get(tr.dataset.px);
        if (e2) flashCancel(e2.ids, `${U.price(px)} 的${td.dataset.cancel === 'b' ? '買' : '賣'}單 ${bq(e2.qty / lot)} ${unit}`);
      } else if (td.dataset.act || td.classList.contains('fl-my')) {
        const isBuy = td.dataset.act ? td.dataset.act === 'buy' : td.classList.contains('b');
        flashLimit(isBuy, px);
      }
    };
    $$('[data-fmode]', box).forEach((b) => (b.onclick = () => {
      const m = b.dataset.fmode;
      if ((m === 'margin' || m === 'short') && !G.canMargin(key)) return U.toast('這檔不能融資融券', 'bad');
      if (m === 'dt' && !G.canDayTrade(key)) return U.toast('這檔現在不能當沖（2014 年起開放、只限台股）', 'bad');
      mode = m; renderTrade(); renderFlash();
    }));
    $('#fl-qty', box).onchange = (e) => { qty = Math.max(1, Math.floor(+e.target.value || 1)) * lot; renderTrade(); renderFlash(); };
    $('#fl-lock', box).onclick = () => { flashLock = !flashLock; renderFlash(); };
    $('#fl-confirm', box).onclick = () => { flashConfirm = !flashConfirm; U.store.set('stocklife.flashConfirm', flashConfirm); renderFlash(); };
    $('#fl-center', box).onclick = () => { flashOff = 0; renderFlash(); };
    $$('.fl-step', box).forEach((b) => (b.onclick = () => { flashOff += +b.dataset.step; renderFlash(); }));
    $('#fl-mb', box).onclick = () => flashMarket(true);
    $('#fl-ms', box).onclick = () => flashMarket(false);
    $('#fl-delall', box).onclick = () => flashCancel([...mine.b.values(), ...mine.s.values()].flatMap((e) => e.ids), `${nm} 全部掛單`);
  }

  // ───────── 右側：委託 ─────────
  const STATUS_CLS = { 成交: 'up', 委託中: 'warn', 已取消: 'dim', 已過期: 'dim', 失敗: 'down' };
  function renderOrders() {
    const S = G.S, a = S.acct;
    const nm = (k) => SL.stockName(k, S.mode);
    const open = a.orders.map((o) => `<div class="li"><span>${G.SIDE_NAME[o.side]}${o.mode === 'margin' ? '（融資）' : o.mode === 'dt' ? '（當沖）' : ''}
      <b>${nm(o.key)}</b> ${U.int(o.qty)} 股 ${o.why === 'forced' ? '<span class="down">強制・開盤成交</span>' : `@ ${U.price(o.limit)}`}
      <span class="dim">到 ${G.shortDate(o.exp)}</span></span>${o.why === 'forced' ? '' : `<button class="x" data-order="${o.id}" title="取消">✕</button>`}</div>`).join('');
    const log = (a.olog || []).slice(0, 80).map((e) => `<tr>
      <td class="dim">${G.shortDate(e.d)}${S.mode === 'hidden' ? '' : '/' + e.d.slice(8)} ${e.t}</td>
      <td>${G.SIDE_NAME[e.side] || e.side}${e.mode === 'dt' ? '<small>沖</small>' : e.mode === 'margin' ? '<small>資</small>' : ''} ${nm(e.key)}<br>
        <span class="dim">${U.int(e.qty)} 股・${e.kind}${e.limit ? ' ' + U.price(e.limit) : ''}</span></td>
      <td class="r"><b class="${STATUS_CLS[e.status] || ''}">${e.status}</b>${e.fill ? `<br>${U.price(e.fill)}` : ''}${e.note ? `<br><span class="dim small">${U.esc(e.note)}</span>` : ''}</td></tr>`).join('');
    $('#tab-orders').innerHTML = `
      <h5>有效委託</h5>${open || '<div class="dim small">沒有掛著的限價單。</div>'}
      <h5>委託回報</h5>
      ${log ? `<table class="tbl olog">${log}</table>` : '<div class="dim small">還沒有委託紀錄。</div>'}`;
    $$('#tab-orders [data-order]').forEach((b) => (b.onclick = () => G.cancelOrder(+b.dataset.order)));
  }

  // ───────── 右側：排行 ─────────
  function renderRank() {
    const S = G.S, i = S.day;
    const nm = (k) => SL.stockName(k, S.mode);
    // 只排今天已經開盤的市場（盤中用到目前為止的漲跌與成交值）
    const rows = G.universe().filter((k) => G.M.has(k, i) && G.started(k)).map((k) => {
      const b = G.liveBar(k);
      return { k, chg: G.change(k), turn: b.v * b.c * G.fx(k), sector: SL.STOCKS[k].sector };
    });
    if (!rows.length) { $('#tab-rank').innerHTML = '<div class="dim c pad">還沒開盤，或今天休市。</div>'; return; }
    const li = (r, val) => `<div class="rk" data-key="${r.k}"><span>${nm(r.k)}</span><b class="${val == null ? U.dir(r.chg) : ''}">${val ?? U.pct(r.chg)}</b></div>`;
    const top = (arr, f, n = 8) => [...arr].sort(f).slice(0, n);
    const sec = {};
    for (const r of rows) (sec[r.sector] ||= []).push(r.chg);
    const heat = Object.entries(sec).filter(([, a]) => a.length >= 2).map(([s, a]) => ({ s, chg: a.reduce((x, y) => x + y, 0) / a.length, n: a.length }))
      .sort((a, b) => b.chg - a.chg);
    const heatRow = (h) => `<div class="rk sec" data-sec="${h.s}"><span>${h.s} <small class="dim">${h.n} 檔</small></span><b class="${U.dir(h.chg)}">${U.pct(h.chg)}</b></div>`;
    $('#tab-rank').innerHTML = `
      <div class="rank-grid">
        <div><h5>漲幅</h5>${top(rows, (a, b) => b.chg - a.chg).map((r) => li(r)).join('')}</div>
        <div><h5>跌幅</h5>${top(rows, (a, b) => a.chg - b.chg).map((r) => li(r)).join('')}</div>
      </div>
      <h5>成交值</h5>${top(rows, (a, b) => b.turn - a.turn).map((r) => li(r, U.money(r.turn))).join('')}
      <h5>族群熱度 <small class="dim">（平均漲跌，點一下只看該族群）</small></h5>
      <div class="rank-grid"><div>${heat.slice(0, 6).map(heatRow).join('')}</div><div>${heat.slice(-6).reverse().map(heatRow).join('')}</div></div>`;
    $$('#tab-rank .rk[data-key]').forEach((d) => (d.onclick = () => select(d.dataset.key)));
    $$('#tab-rank .rk[data-sec]').forEach((d) => (d.onclick = () => openSector(d.dataset.sec)));
  }

  // ───────── 產業概況（完整頁）：所有產業的平均漲跌、家數、成交值 ─────────
  let indEx = 'TSE';
  function industryPage() {
    const S = G.S, us = !!S.life.unlock.us;
    if (indEx === 'US' && !us) indEx = 'TSE';
    const keys = G.universe().filter((k) => (indEx === 'US' ? k.startsWith('US:') : k.startsWith('TW:') && G.isOTC(k) === (indEx === 'TWO')));
    const secs = sectorStats(keys);
    const max = Math.max(0.005, ...secs.map((g) => Math.abs(g.chg || 0)));
    const exs = [['TSE', '上市'], ['TWO', '上櫃'], ...(us ? [['US', '美股']] : [])];
    const rows = secs.map((g) => {
      const d = g.chg == null ? 'flat' : U.dir(g.chg), w = g.chg == null ? 0 : (Math.abs(g.chg) / max) * 50;
      return `<div class="ind-row" data-sec="${U.esc(g.s)}">
        <span class="ind-nm">${U.esc(g.s)}<small>${g.n} 檔</small></span>
        <span class="ind-bar"><i class="${d}" style="width:${w}%;${g.chg < 0 ? `right:50%` : 'left:50%'}"></i></span>
        <b class="${d}">${g.chg == null ? '休市' : U.pct(g.chg)}</b>
        <span class="ind-cnt"><span class="up">▲${g.up}</span> <span class="down">▼${g.dn}</span></span>
        <span class="ind-turn">${g.turn ? U.money(g.turn) : '—'}</span></div>`;
    }).join('');
    const box = SL.Screens.modal(`<h3>產業概況　<span class="mk-ex">${exs.map(([v, t]) => `<button data-ex="${v}" class="${indEx === v ? 'on' : ''}">${t}</button>`).join('')}</span></h3>
      <p class="dim small">各產業今天的平均漲跌（照漲幅排），點一下產業看裡面的股票。</p>
      <div class="ind-row ind-head"><span>產業</span><span></span><span>平均漲跌</span><span>漲／跌家數</span><span>成交值</span></div>
      ${rows || '<div class="dim c pad">這個市場在遊戲裡這時候還沒有股票。</div>'}
      <div class="mdl-foot"><button class="btn primary" id="ind-x">關閉</button></div>`, 'wide');
    $$('[data-ex]', box).forEach((b) => (b.onclick = () => { indEx = b.dataset.ex; industryPage(); }));
    $$('.ind-row[data-sec]', box).forEach((r) => (r.onclick = () => { SL.Screens.closeModal(); openSector(r.dataset.sec); }));
    $('#ind-x', box).onclick = SL.Screens.closeModal;
  }

  // ───────── 右側：大盤（市場概況） ─────────
  let mktEx = 'TSE'; // TSE 上市 / TWO 上櫃
  function renderMarket() {
    const S = G.S, i = S.day;
    const nm = (k) => SL.stockName(k, S.mode);
    const card = (k) => {
      const px = G.price(k), chg = G.change(k), d = U.dir(chg), diff = px - px / (1 + chg);
      return `<div class="mk-card" data-key="${k}"><label>${nm(k)}</label><b class="${d}">${U.price(px)}</b>
        <span class="${d}">${chg > 0 ? '▲' : chg < 0 ? '▼' : ''}${U.price(Math.abs(diff))} (${U.pct(Math.abs(chg), 2, false)})</span></div>`;
    };
    const exBtns = `<span class="mk-ex">${[['TSE', '上市'], ['TWO', '上櫃']].map(([v, t]) => `<button data-ex="${v}" class="${mktEx === v ? 'on' : ''}">${t}</button>`).join('')}</span>`;
    const pool = G.universe().filter((k) => k.startsWith('TW:') && !SL.STOCKS[k].index && G.isOTC(k) === (mktEx === 'TWO'));
    const rows = pool.filter((k) => G.M.has(k, i) && G.started(k))
      .map((k) => {
        const px = G.price(k), lim = SL.Book.limits(G, k);
        return { k, chg: G.change(k), sector: SL.STOCKS[k].sector, lu: lim.up < Infinity && px >= lim.up - 1e-6, ld: lim.dn > 0 && px <= lim.dn + 1e-6 };
      });
    let body;
    if (!pool.length) body = `<div class="dim c pad">遊戲裡這時候還沒有${mktEx === 'TWO' ? '上櫃' : '上市'}股票。</div>`;
    else if (!rows.length) body = '<div class="dim c pad">台股還沒開盤，或今天休市。</div>';
    else {
      const sec = {};
      for (const r of rows) (sec[r.sector] ||= []).push(r.chg);
      let heat = Object.entries(sec).filter(([, a]) => a.length >= 2).map(([s, a]) => ({ s, chg: a.reduce((x, y) => x + y, 0) / a.length }))
        .sort((a, b) => b.chg - a.chg);
      if (heat.length > 6) heat = [...heat.slice(0, 3), ...heat.slice(-3)];
      const max = Math.max(0.005, ...heat.map((h) => Math.abs(h.chg)));
      const bars = heat.map((h) => `<div class="mk-bar" data-sec="${h.s}" title="點一下：左邊列表打開「${h.s}」類股">
          <span class="${U.dir(h.chg)}">${U.pct(h.chg)}</span><i class="${U.dir(h.chg)}" style="height:${Math.max(3, (Math.abs(h.chg) / max) * 100)}%"></i><label>${h.s}</label></div>`).join('');
      const up = rows.filter((r) => r.chg > 1e-9).length, dn = rows.filter((r) => r.chg < -1e-9).length, flat = rows.length - up - dn;
      const lu = rows.filter((r) => r.lu).length, ld = rows.filter((r) => r.ld).length;
      const upPct = up + dn ? up / (up + dn) : 0.5;
      body = `
        <div class="mk-h"><b>產業概況</b><small class="dim">最強與最弱各 3 個</small><button class="mk-more" id="mk-more">更多 ›</button></div>
        <div class="mk-bars">${bars}</div>
        <div class="mk-h"><b>市場概況</b><small class="dim">共 ${rows.length} 檔</small></div>
        <div class="mk-stat"><label>漲跌停數</label><b class="mk-fill up">${lu}</b><b class="mk-fill down">${ld}</b></div>
        <div class="mk-stat"><label>漲跌家數</label><b class="mk-line up">${up}</b><b class="mk-line down">${dn}</b></div>
        <div class="mk-ratio"><span class="up">${U.pct(upPct, 0, false)}</span><i><em style="width:${upPct * 100}%"></em></i><span class="down">${U.pct(1 - upPct, 0, false)}</span></div>
        <div class="dim small c">平盤 ${flat} 檔</div>`;
    }
    $('#tab-mkt').innerHTML = `<div class="mk-cards">${G.indices().map(card).join('')}</div>
      <div class="mk-top">${exBtns}</div>${body}`;
    $$('#tab-mkt [data-ex]').forEach((b) => (b.onclick = () => { mktEx = b.dataset.ex; renderMarket(); }));
    $$('#tab-mkt .mk-card').forEach((d) => (d.onclick = () => select(d.dataset.key)));
    $$('#tab-mkt .mk-bar').forEach((d) => (d.onclick = () => openSector(d.dataset.sec)));
    if ($('#mk-more')) $('#mk-more').onclick = () => { stopPlay(); indEx = mktEx; industryPage(); };
  }

  function renderNews() {
    const S = G.S;
    $('#tab-news').innerHTML = S.news.length
      ? S.news.map((n) => `<div class="news-i ${n.kind}"><time>${G.shortDate(n.d)}${S.mode === 'hidden' ? '' : '/' + n.d.slice(8)}</time>${n.text}</div>`).join('')
      : '<div class="dim c pad">還沒有新聞。</div>';
  }

  function renderLog() {
    const S = G.S, L = S.life;
    const R = { chen: '陳老師', kai: '阿凱', wen: '小雯', mom: '媽媽', lin: '林總' };
    const rel = Object.entries(R).filter(([k]) => L.rel[k] !== 0 || k === 'chen')
      .map(([k, n]) => `<span>${n} ${'♥'.repeat(U.clamp(L.rel[k], 0, 6)) || (L.rel[k] < 0 ? '💔' : '·')}</span>`).join('');
    const fam = L.flags.married ? (L.flags.kid ? '已婚・一女' : '已婚') : L.flags.engaged ? '訂婚' : L.flags.dating ? '交往中' : '單身';
    const nAch = Object.keys(S.ach || {}).length;
    $('#tab-log').innerHTML = `
      <div class="life-btns">
        <button class="btn sm" id="lb-assets">🏠 資產</button>
        <button class="btn sm" id="lb-report">📊 成績單</button>
        <button class="btn sm" id="lb-ach">🏆 成就 ${nAch}/${SL.Achieve.LIST.length}</button>
      </div>
      <div class="acct">
        <div><label>年齡</label><b>${G.age()} 歲</b></div>
        <div><label>職位</label><b>${G.career().title}</b></div>
        <div><label>身家</label><b>${U.money(G.wealth())}</b></div>
        <div><label>每月薪水存款</label><b>${U.money(G.career().monthly * (L.flags.kid ? 0.7 : 1))}</b></div>
        ${L.house ? `<div><label>房產淨值</label><b>${U.money(G.houseValue())}</b></div>` : ''}
        ${L.car ? `<div><label>車子</label><b>${U.money(G.carValue())}</b></div>` : ''}
        <div><label>家庭</label><b>${fam}</b></div>
      </div>
      <div class="rels">${rel}</div>
      ${L.log.map((l) => `<div class="log-i"><time>${G.shortDate(l.d)}</time>${l.text}</div>`).join('')}`;
    $('#lb-assets').onclick = () => { stopPlay(); SL.Panels.assets(); };
    $('#lb-report').onclick = () => { stopPlay(); SL.Panels.report(); };
    $('#lb-ach').onclick = () => { stopPlay(); SL.Panels.achievements(); };
  }

  function renderYears() {
    const L = G.S.life;
    const rows = L.years.map((r) => `<tr><td>${G.yearLabel(r.y).replace(' 年', '')}</td>
      <td class="r ${U.dir(r.ret)}">${U.pct(r.ret, 1)}</td><td class="r ${U.dir(r.tw)}">${U.pct(r.tw, 1)}</td>
      <td class="r ${r.kai != null ? U.dir(r.kai) : ''}">${r.kai != null ? U.pct(r.kai, 0) : '—'}</td>
      <td class="c g-${r.grade}">${r.grade}</td><td class="r">${U.money(r.wealth)}</td></tr>`).reverse().join('');
    $('#tab-years').innerHTML = `<table class="tbl"><thead><tr><th>年</th><th class="r">報酬</th><th class="r">大盤</th><th class="r" title="阿凱的追高殺低帳戶">阿凱</th><th class="c">評等</th><th class="r">身家</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="6" class="dim c">第一年還沒結束。</td></tr>'}</tbody></table>`;
  }

  // ───────── 手機版：一次只顯示一頁（行情 / 走勢 / 下單 / 帳戶） ─────────
  const isPhone = () => window.matchMedia('(max-width: 700px)').matches;
  function setPage(p) {
    $('.layout').dataset.mpage = p;
    $$('#mnav button').forEach((b) => b.classList.toggle('on', b.dataset.mp === p));
    document.querySelector('.layout').scrollTop = 0;
    lastSlow = 0;
    requestAnimationFrame(() => { SL.Chart.resize(); renderAll(); });
  }

  function select(key) {
    if (isPhone() && ['watch', 'acct'].includes($('.layout').dataset.mpage)) setPage('chart');
    G.S.sel = key;
    flashOff = 0;
    const p = G.pos(key), sh = G.short(key);
    qty = sh && mode === 'short' ? sh.qty : p ? p.qty : A.rules.lot(key) === 1000 ? 1000 : 10;
    limitPx = G.price(key);
    renderWatch(); renderHead(); renderBook(); renderTrade(); renderFlash(); SL.Chart.draw();
  }

  // ───────── 右下：大盤走勢小圖 ─────────
  // 平常顯示台股加權；開通美股後，美股盤中改顯示標普 500
  function idxKey() {
    const us = 'US:^GSPC';
    if (G.indices().includes(us) && G.session(us) >= 0 && G.started(us) && !G.ended(us)) return us;
    return 'TW:^TWII';
  }
  function renderIdxCard() {
    const k = idxKey(), px = G.price(k), chg = G.change(k), d = U.dir(chg), diff = px - px / (1 + chg);
    $('#idx-card').dataset.key = k;
    $('#idx-h').innerHTML = `<label>${SL.stockName(k, G.S.mode)} <small>(${SL.stockCode(k, G.S.mode)})</small></label>
      <b class="${d}">${U.price(px)}</b><span class="${d}">${chg > 0 ? '▲' : chg < 0 ? '▼' : ''}${diff >= 0 ? '+' : '-'}${U.price(Math.abs(diff))} (${U.pct(chg)})</span>`;
    SL.Chart.drawMini($('#idx-chart'), k);
  }

  const activeTab = () => $('.tab.active')?.dataset.tab;
  function renderAll() {
    if (!G.S || !G.data) return;
    renderTop(); renderHead(); renderBook(); renderTrade();
    renderFlash(); // 閃電下單要跟著每秒跳，不節流
    renderIdxCard();
    SL.Chart.fillCompare();
    SL.Chart.draw();
    // 行情列表（一百多檔）與右側分頁比較重：自動播放時每 0.25 秒才重畫一次
    const now = performance.now();
    if (timer && now - lastSlow < 250) return;
    lastSlow = now;
    renderWatch();
    const t = activeTab();
    ({ pos: renderPos, mkt: renderMarket, orders: renderOrders, rank: renderRank, news: renderNews, log: renderLog, years: renderYears })[t]?.();
  }

  function bind() {
    $('#btn-tick').onclick = () => go('tick');
    $('#btn-close').onclick = () => go('close');
    $('#btn-next').onclick = () => go('day');
    $('#btn-week').onclick = () => go('week');
    $('#btn-month').onclick = () => go('month');
    $('#btn-play').onclick = togglePlay;
    $('#sel-speed').onchange = () => { if (timer) { stopPlay(); startPlay(); } };
    $('#btn-menu').onclick = () => { stopPlay(); SL.Screens.menu(); };
    $('#in-search').oninput = (e) => { query = e.target.value.trim().toLowerCase(); renderWatch(); };
    $('#in-search').onkeydown = (e) => {
      if (e.key === 'Enter') { const first = $('#watchlist .wrow[data-key]'); if (first) select(first.dataset.key); }
      if (e.key === 'Escape') { e.target.value = ''; query = ''; renderWatch(); e.target.blur(); }
    };
    const pick = (e) => {
      if (e.target.closest('.sback')) { secSel = null; renderWatch(); return; }
      const r = e.target.closest('.wrow');
      if (!r) return;
      if (r.dataset.sec) { secSel = r.dataset.sec; renderWatch(); $('.watch').scrollTop = 0; }
      else select(r.dataset.key);
    };
    $('#watchlist').onclick = pick;
    $('#index-box').onclick = pick;
    $$('.wtab').forEach((t) => (t.onclick = () => {
      filter = t.dataset.f;
      secSel = null;
      $$('.wtab').forEach((x) => x.classList.toggle('active', x === t));
      renderWatch();
    }));
    $$('.tab').forEach((t) => (t.onclick = () => {
      $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
      $$('.tab-body').forEach((b) => b.classList.toggle('hidden', b.id !== 'tab-' + t.dataset.tab));
      lastSlow = 0;
      renderAll();
    }));
    SL.Chart.bindBar();
    $('#idx-card').onclick = () => { if (isPhone()) setPage('chart'); select($('#idx-card').dataset.key || 'TW:^TWII'); };
    $$('#mnav button').forEach((b) => (b.onclick = () => setPage(b.dataset.mp)));
    new ResizeObserver(() => G.S && G.data && renderIdxCard()).observe($('#idx-card'));
    // 閃電下單（預設）/ 一般下單切換，記在這台電腦
    const setFlashUI = (on) => {
      document.body.classList.toggle('flash-ui', on);
      $('#tg-flash').textContent = on ? '一般下單' : '⚡ 閃電下單';
      $('#tg-flash').classList.toggle('on', !on);
      U.store.set('stocklife.flashUI', on);
    };
    setFlashUI(U.store.get('stocklife.flashUI') ?? true);
    $('#tg-flash').onclick = () => { setFlashUI(!document.body.classList.contains('flash-ui')); renderAll(); };
    // 閃電下單：滾輪上下捲價位
    $('#flash').addEventListener('wheel', (e) => {
      if (!e.target.closest('.fl-tbl')) return;
      e.preventDefault();
      flashOff += e.deltaY < 0 ? 1 : -1;
      renderFlash();
    }, { passive: false });

    document.addEventListener('keydown', (e) => {
      if (!$('#screen-game').classList.contains('active')) return;
      if (!$('#dialog').classList.contains('hidden') || !$('#modal').classList.contains('hidden')) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      const k = e.key.toLowerCase();
      if (k === ' ') { e.preventDefault(); go('tick'); }
      else if (k === 'c') go('close');
      else if (k === 'd') go('day');
      else if (k === 'w') go('week');
      else if (k === 'm') go('month');
      else if (k === 'p') togglePlay();
      else if (k === 'b') act(0);
      else if (k === 's') act(1);
      else if (k === 'arrowdown' || k === 'arrowup') {
        e.preventDefault();
        const list = [...$$('#watchlist .wrow[data-key]')].map((r) => r.dataset.key);
        if (!list.length) return;
        const i = list.indexOf(G.S.sel);
        select(list[(i + (k === 'arrowdown' ? 1 : -1) + list.length) % list.length]);
      }
    });

    G.on((what) => {
      if (what === 'start') {
        if (!G.available(G.S.sel) && !SL.STOCKS[G.S.sel]?.index) G.S.sel = 'TW:2330';
        const p = G.pos(G.S.sel); qty = p ? p.qty : A.rules.lot(G.S.sel) === 1000 ? 1000 : 10;
        mode = 'cash'; priceType = 'mkt';
      }
      if (what === 'trade') lastSlow = 0;
      if (what === 'day' || what === 'start' || what === 'trade' || what === 'tick') renderAll();
      if (what === 'stats') renderTop();
      if ((what === 'day' || what === 'tick') && G.queue.length && !G.busy) SL.Dialog.runQueue();
    });
  }

  return { bind, renderAll, stopPlay, startPlay, select };
})();
