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
  // 大盤 / 美股指數：今天的盤開始了就跟著跳；還沒開（或沒開通美股）就顯示上一個交易日的收盤
  const IDX_LABEL = { 'TW:^TWII': '加權指數', 'US:^GSPC': '標普 500' };
  function idxTicker(key) {
    const S = G.S, M = G.M;
    let px, chg;
    if (G.session(key) >= 0 && G.started(key) && M.has(key, S.day)) { px = G.price(key); chg = G.change(key); }
    else {
      const j = M.lastIdx(key, S.day - 1);
      if (j < 0) return '';
      px = M.close(key, j); chg = M.change(key, j);
    }
    const d = U.dir(chg), diff = px - px / (1 + chg);
    const live = G.isOpen(key);
    const name = S.mode === 'hidden' ? SL.stockName(key, S.mode) : IDX_LABEL[key] || SL.stockName(key, S.mode);
    const can = G.indices().includes(key);
    const arrow = chg > 0 ? '▲' : chg < 0 ? '▼' : '';
    return `<div class="st idx ${can ? 'link' : ''}" ${can ? `data-idx="${key}"` : ''}
      title="${U.esc(name)} ${arrow}${U.price(Math.abs(diff))} 點（${U.pct(chg)}）${live ? '・盤中' : '・上一個交易日收盤'}${can ? '\n點一下看走勢' : '\n開通美股複委託後可以看走勢'}">
      <label>${U.esc(name)}${live ? '<i class="live-dot"></i>' : ''}</label>
      <b class="${d}">${U.price(px)}</b><span class="${d}">${arrow}${U.pct(Math.abs(chg), 2, false)}</span></div>`;
  }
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
    $('#tb-stats').innerHTML = `${SL.INDICES.map(idxTicker).join('')}<i class="st-sep"></i>
      <div class="st" title="帳戶淨值與累計報酬（不含薪水入金）"><label>帳戶</label><b>${U.money(v)}</b><span class="${U.dir(G.ret())}">${U.pct(G.ret(), 1)}</span></div>
      <div class="st" title="今年報酬 / 台股大盤"><label>今年</label><b class="${U.dir(yr)}">${U.pct(yr, 1)}</b><span class="dim">大盤 <span class="${U.dir(yb)}">${U.pct(yb, 1)}</span></span></div>
      <div class="st"><label>現金</label><b class="${a.cash < 0 ? 'down' : ''}">${U.money(a.cash)}</b></div>
      <div class="st wealth"><label>身家</label><b>${U.money(G.wealth())}</b></div>
      <div class="st bar ${stressCls}" title="壓力：虧損、回撤與槓桿會增加，空手或休息會下降。爆表會出事。">
        <label>壓力</label><i><em style="width:${L.stress}%"></em></i></div>
      <div class="st rep" title="名聲：影響年終獎金"><label>名聲</label><b>${Math.round(L.rep)}</b></div>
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
    if (key === SL.Fut.IDX) return futPanel(box);
    if (SL.STOCKS[key]?.index) {
      box.innerHTML = '<div class="tr-msg">美股指數無法直接交易。點左側個股開始下單；選「加權指數」可以交易台指期。</div>';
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

  // ───────── 台指期下單（選加權指數時，取代一般下單 / 閃電下單） ─────────
  let futType = 'TX', futQty = 1;
  function futPanel(box) {
    if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    const F = SL.Fut, I = F.info(G), f = I.f, open = G.isOpen(F.IDX);
    if (!I.types.includes(futType)) futType = 'TX';
    const spec = F.FUT[futType];
    const cash = Math.max(0, G.S.acct.cash);
    const maxN = Math.floor(cash / (I.im(futType) + I.cost(futType, 1)));
    const sd = I.settle, sdTxt = G.S.mode === 'hidden' ? G.shortDate(sd) : `${+sd.slice(5, 7)}/${+sd.slice(8)}`;
    const posRows = Object.entries(f.pos).filter(([, p]) => p.q).map(([t, p]) => {
      const u = I.upnl(t);
      return `<div class="fut-pos"><span class="${p.q > 0 ? 'up' : 'down'}"><b>${F.FUT[t].name} ${p.q > 0 ? '多' : '空'} ${Math.abs(p.q)} 口</b></span>
        <span class="dim">均價 ${U.price(p.avg)}</span><b class="${U.dir(u)}">${u >= 0 ? '+' : ''}${U.money(u)}</b>
        <button class="btn sm ghost" data-fflat="${t}">平倉</button></div>`;
    }).join('');
    const r = I.risk, rTxt = Number.isFinite(r) ? U.pct(r, 0, false) : '—';
    box.innerHTML = `
      <div class="fut">
        <div class="fut-h"><b>台指期</b><small>近月・${sdTxt} 結算</small>
          <span class="fut-px ${U.dir(G.change(F.IDX))}">${U.price(I.mid)}</span></div>
        <div class="seg fut-type">${I.types.map((t) => `<button data-ft="${t}" class="${futType === t ? 'on' : ''}">${F.FUT[t].name}<small>${F.FUT[t].mult} 元 / 點</small></button>`).join('')}</div>
        <div class="fut-row"><label>口數 <input class="fut-qty" type="number" min="1" step="1" value="${futQty}"></label>
          <button class="btn sm" data-fq="1">+1</button><button class="btn sm" data-fq="5">+5</button>
          <button class="btn sm ghost" data-fq="max" title="現金最多可以開幾口">最大 ${maxN}</button></div>
        <div class="fut-go">
          <button class="btn fut-b" data-fgo="1" ${open ? '' : 'disabled'}>買進做多<small>${futQty} 口</small></button>
          <button class="btn fut-s" data-fgo="-1" ${open ? '' : 'disabled'}>賣出放空<small>${futQty} 口</small></button></div>
        ${open ? '' : `<div class="tr-closed">⏸ ${G.S.closed ? '今天已收盤，明天 09:00 開盤才能交易' : G.M.has(F.IDX, G.S.day) ? '台股盤中（09:00～13:30）才能交易期貨' : '今天台股休市'}</div>`}
        <div class="fut-info">
          <span>每口保證金 <b>${U.money(I.im(futType))}</b>（維持 ${U.money(I.mm(futType))}）</span>
          <span>指數每動 1 點：<b>${U.money(spec.mult * futQty)}</b></span>
          <span>契約價值 ${U.money(I.mid * spec.mult * futQty)}・槓桿約 ${(I.mid * spec.mult / I.im(futType)).toFixed(1)} 倍</span>
          <span>手續費＋期交稅 約 ${U.money(I.cost(futType, futQty))}・市價單滑價 ${F.SLIP} 點</span>
        </div>
        <h5>期貨部位</h5>
        ${posRows || '<div class="dim small">沒有部位。</div>'}
        ${I.has ? `<div class="fut-acct"><span>保證金權益 <b>${U.money(I.equity)}</b></span><span>所需保證金 ${U.money(I.need)}</span>
          <span class="${r < 0.5 ? 'down' : r < 0.8 ? 'warn' : ''}" title="權益 ÷ 原始保證金；低於 77% 收盤追繳，低於 25% 盤中砍倉">風險指標 <b>${rTxt}</b></span></div>` : ''}
        <div class="fut-acct"><span>期貨累計損益 <b class="${U.dir(f.realized - f.fees)}">${U.money(f.realized - f.fees)}</b></span>
          <label title="每月第三個星期三結算；勾選就自動換到下個月，不勾就平倉"><input type="checkbox" class="fut-roll" ${f.roll ? 'checked' : ''}> 到期自動轉倉</label></div>
        <div class="dim small">以加權指數成交（不計期現貨價差）。每天收盤結算損益；權益低於維持保證金會追繳，盤中風險指標低於 25% 直接砍倉。</div>
      </div>`;
    const ask = box.id === 'flash' ? flashAsk : () => true;
    $$('[data-ft]', box).forEach((b) => (b.onclick = () => { futType = b.dataset.ft; futPanel(box); }));
    $('.fut-qty', box).onchange = (e) => { futQty = Math.max(1, Math.floor(+e.target.value || 1)); futPanel(box); };
    $$('[data-fq]', box).forEach((b) => (b.onclick = () => { const v = b.dataset.fq; futQty = v === 'max' ? Math.max(1, maxN) : futQty + +v; futPanel(box); }));
    $$('[data-fgo]', box).forEach((b) => (b.onclick = () => {
      const dir = +b.dataset.fgo;
      if (!ask(`${dir > 0 ? '買進' : '賣出'} 台指期${spec.name} ${futQty} 口？`)) return;
      const res = F.trade(G, futType, dir * futQty);
      if (!res.ok) return U.toast(res.msg, 'bad');
      U.toast(`${dir > 0 ? '買進' : '賣出'} 台指期${spec.name} ${futQty} 口 @ ${U.price(res.px)}${res.pnl != null ? `，平倉損益 ${U.money(res.pnl)}` : ''}`, dir > 0 ? 'up' : 'down');
    }));
    $$('[data-fflat]', box).forEach((b) => (b.onclick = () => {
      const t = b.dataset.fflat;
      if (!ask(`平倉台指期${F.FUT[t].name}？`)) return;
      const res = F.flat(G, t);
      if (!res.ok) return U.toast(res.msg, 'bad');
      U.toast(`台指期${F.FUT[t].name}平倉 @ ${U.price(res.px)}，損益 ${U.money(res.pnl)}`, res.pnl >= 0 ? 'up' : 'down');
    }));
    $('.fut-roll', box).onchange = (e) => { f.roll = e.target.checked; G.save(); };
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
    const fpx = G.price(A.FUT_IDX);
    const futs = Object.entries(a.fut?.pos || {}).filter(([, p]) => p.q).map(([t, p]) => {
      const u = p.q * A.FUT[t].mult * (fpx - p.avg);
      return `<tr data-key="${A.FUT_IDX}"><td>台指期${A.FUT[t].name} <i class="tag-${p.q > 0 ? 'm' : 's'}">${p.q > 0 ? '多' : '空'}</i></td>
        <td class="r">${p.q > 0 ? '' : '−'}${Math.abs(p.q)} 口</td><td class="r">${U.price(fpx)}</td>
        <td class="r" title="契約價值">${U.money(p.q * A.FUT[t].mult * fpx)}</td><td class="r ${U.dir(u)}">${U.money(u)}</td></tr>`;
    }).join('');
    const orders = a.orders.length ? `<div class="li dim">還有 ${a.orders.length} 筆限價委託，請看「委託」分頁。</div>` : '';
    const plans = a.plans.map((p) => `<div class="li"><span>每月 ${p.dom} 日　${nm(p.key)}　${U.money(p.amount)}</span><button class="x" data-plan="${p.id}" title="停止">✕</button></div>`).join('');
    const v = G.value(), inv = G.invested(), loans = A.loans(a);
    $('#tab-pos').innerHTML = `
      <table class="tbl"><thead><tr><th>標的</th><th class="r">股數</th><th class="r">現價</th><th class="r">市值</th><th class="r">損益</th></tr></thead>
      <tbody>${longs + shorts + futs || '<tr><td colspan="5" class="dim c">空手中</td></tr>'}</tbody></table>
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
        ${futs ? `<div><label>期貨權益</label><b>${U.money(A.futValue(a, G.priceFx))}</b></div>` : ''}
        ${a.pend > 0 ? `<div><label>抽籤預扣</label><b>${U.money(a.pend)}</b></div>` : ''}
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

  // 看盤 App 樣式的五檔：上面內外盤比例，左委買（紅）右委賣（綠），量條從價格往外長，最高 / 最低價標 H / L
  // opt.sel：選中的價格（閃電下單用）；opt.mine：{ b: Map, s: Map } 自己在各價位的掛單
  function obHTML(key, bk, opt = {}) {
    const S = G.S, unit = SL.Book.lotOf(key) === 1000 ? '張' : '股', lot = SL.Book.lotOf(key);
    const ref = G.M.prevClose(key, S.day) || G.price(key);
    const io = SL.Book.inOut(G, key);
    const ratio = io
      ? `<div class="ob-ratio" title="內盤：賣方主動往下成交的量；外盤：買方主動往上成交的量">
          <i class="in" style="width:${(1 - io.pOut) * 100}%"><span>內盤 ${U.pct(1 - io.pOut, 0, false)}</span></i>
          <i class="out"><span>外盤 ${U.pct(io.pOut, 0, false)}</span></i></div>`
      : '<div class="ob-ratio none"><span>內外盤：尚未成交</span></div>';
    const hl = G.liveBar(key);
    const mark = (px) => (hl && Math.abs(px - hl.h) < 1e-6 ? '<em class="hl">H</em>' : hl && Math.abs(px - hl.l) < 1e-6 ? '<em class="hl">L</em>' : '');
    const max = Math.max(1, ...bk.bids.map((x) => x.qty), ...bk.asks.map((x) => x.qty));
    const pk2 = (p) => (+p).toFixed(2);
    const myTag = (m, px) => { const e = m?.get(pk2(px)); return e ? `<sup class="ob-my" title="自己的掛單">${bq(e.qty / lot)}</sup>` : ''; };
    const sel = opt.sel != null ? pk2(opt.sel) : null;
    const cell = (lv, side) => {
      if (!lv) {
        const t = side === 's' && bk.locked === 'up' ? '漲停鎖死' : side === 'b' && bk.locked === 'dn' ? '跌停鎖死' : '';
        return `<div class="ob-c ${side} empty">${t ? `<span class="lk">${t}</span>` : ''}</div>`;
      }
      const w = Math.max(2, Math.min(100, (lv.qty / max) * 100)), d = U.dir(lv.px / ref - 1);
      const px = `<b class="${d}">${side === 's' ? mark(lv.px) : ''}${U.price(lv.px)}${side === 'b' ? mark(lv.px) : ''}</b>`;
      // 量條從價格那一側往外長，數量疊在外側
      const area = `<span class="qa"><i style="width:${w}%"></i><span class="q">${bq(lv.qty)}${myTag(side === 'b' ? opt.mine?.b : opt.mine?.s, lv.px)}</span></span>`;
      return `<div class="ob-c ${side} ${sel === pk2(lv.px) ? 'sel' : ''}" data-px="${lv.px}" title="${opt.tip || '點一下帶入價格'}">
        ${side === 'b' ? area + px : px + area}</div>`;
    };
    const sum = (arr) => arr.reduce((s, x) => s + x.qty, 0);
    return `${ratio}
      <div class="ob">
        <div class="ob-h b"><span>委買量</span><span>買價</span></div><div class="ob-h s"><span>賣價</span><span>委賣量</span></div>
        ${[0, 1, 2, 3, 4].map((i) => cell(bk.bids[i], 'b') + cell(bk.asks[i], 's')).join('')}
        <div class="ob-f b"><span>${bq(sum(bk.bids))}</span><small>合計（${unit}）</small></div><div class="ob-f s"><small>合計（${unit}）</small><span>${bq(sum(bk.asks))}</span></div>
      </div>`;
  }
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
        body = obHTML(key, bk, { tip: '點一下帶入限價' });
      }
    }
    box.innerHTML = head + body;
    $$('.bk-tabs button', box).forEach((b) => (b.onclick = () => { bookTab = b.dataset.b; renderBook(); }));
    $$('.ob-c[data-px]', box).forEach((c) => (c.onclick = () => { priceType = 'limit'; limitPx = +c.dataset.px; renderTrade(); }));
  }

  // ───────── 右側：閃電下單 ─────────
  // 上面是看盤 App 樣式的五檔（左委買、右委賣）；點任一檔把價格選起來，− / ＋ 可以往外調到五檔以外，
  // 再按「買進 @價」或「賣出 @價」掛單。自己的掛單列在下面，點 ✕ 刪單。
  let flashPx = null, flashLock = false, flashConfirm = U.store.get('stocklife.flashConfirm') ?? true;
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
    if (key === SL.Fut.IDX) return futPanel(box);
    if (SL.STOCKS[key]?.index) { box.innerHTML = '<div class="dim small pad">美股指數不能下單，先在左邊選一檔股票；選「加權指數」可以交易台指期。</div>'; return; }
    const lot = A.rules.lot(key), unit = lot === 1000 ? '張' : '股';
    const tick = (p) => SL.Book.tickOf(key, p);
    const up1 = (p) => +(p + tick(p)).toFixed(4), dn1 = (p) => +(p - tick(p - 1e-9)).toFixed(4);
    const cur = G.price(key) || 0;
    const { up, dn } = SL.Book.limits(G, key);
    const bk = SL.Book.book(G, key);
    // 選中的價格：沒選過就用委買一（沒有五檔就用現價），並限制在漲跌停之內
    if (flashPx == null) flashPx = bk?.bids[0]?.px ?? Math.round(cur / tick(cur)) * tick(cur);
    flashPx = Math.min(up, Math.max(dn, flashPx));

    // 自己的掛單，用價格對應
    const mine = { b: new Map(), s: new Map() };
    const myList = [];
    for (const o of S.acct.orders) {
      if (o.key !== key || o.why === 'forced') continue;
      const isB = ['B', 'C', 'DC'].includes(o.side);
      const m = isB ? mine.b : mine.s;
      const k = pk(o.limit), e = m.get(k) || { qty: 0, ids: [] };
      e.qty += o.qty; e.ids.push(o.id); m.set(k, e);
      myList.push(o);
    }

    const lab = LABEL[mode] || LABEL.cash;
    const leftLab = mode === 'short' ? lab[1] : lab[0], rightLab = mode === 'short' ? lab[0] : lab[1];
    const open = G.isOpen(key);
    const ref = G.M.prevClose(key, S.day) || cur;
    const book = bk ? obHTML(key, bk, { sel: flashPx, mine, tip: '點一下選這個價格' })
      : `<div class="dim small pad">${G.started(key) ? '已收盤' : '尚未開盤'}　參考價 ${U.price(G.started(key) ? cur : G.M.prevClose(key, S.day) || cur)}</div>`;
    const lim = Math.abs(flashPx - up) < 1e-6 && up !== Infinity ? '<em class="up">漲停</em>' : Math.abs(flashPx - dn) < 1e-6 && dn > 0 ? '<em class="down">跌停</em>' : '';
    const myRows = myList.map((o) => `<div class="fl-ord"><span class="${['B', 'C', 'DC'].includes(o.side) ? 'up' : 'down'}">${G.SIDE_NAME[o.side]}</span>
      <b>${U.price(o.limit)}</b><span>${bq(o.qty / lot)} ${unit}</span><button class="x" data-cancel="${o.id}" title="刪單">✕</button></div>`).join('');
    box.innerHTML = `
      <div class="fl-head"><b>${nm}</b> <span class="fl-code">${SL.stockCode(key, S.mode)}</span>
        <span class="fl-time">${open ? G.clock().time : G.S.closed ? '已收盤（可預掛明天）' : '未開盤（可預掛）'}</span></div>
      <div class="fl-modes">${['cash', 'margin', 'short', 'dt'].map((m) =>
        `<button class="btn sm ${mode === m ? 'primary' : 'ghost'}" data-fmode="${m}">${{ cash: '現股', margin: '融資', short: '融券', dt: '當沖' }[m]}</button>`).join('')}</div>
      ${book}
      <div class="fl-px">
        <button class="btn sm ghost" data-tk="-1" title="降一檔">−</button>
        <b class="${U.dir(flashPx / ref - 1)}">${U.price(flashPx)}${lim}</b>
        <button class="btn sm ghost" data-tk="1" title="升一檔">＋</button>
        <button class="btn sm ghost" id="fl-center" title="回到委買一">現價</button>
      </div>
      <div class="fl-bar-row">
        <label>數量 <input id="fl-qty" type="number" min="1" step="1" value="${Math.max(1, Math.round(qty / lot))}"> ${unit}</label>
        <button class="btn sm ${flashLock ? 'primary' : 'ghost'}" id="fl-lock" title="上鎖後不能下單、刪單，只看盤">${flashLock ? '🔒' : '🔓'}</button>
        <button class="btn sm ${flashConfirm ? 'primary' : 'ghost'}" id="fl-confirm" title="下單 / 刪單前先跳確認視窗">確認${flashConfirm ? '開' : '關'}</button>
      </div>
      <div class="fl-go">
        <button class="btn fl-lim b" id="fl-lb">${leftLab}<small>@ ${U.price(flashPx)}</small></button>
        <button class="btn fl-lim s" id="fl-ls">${rightLab}<small>@ ${U.price(flashPx)}</small></button>
        <button class="btn fl-mkt b" id="fl-mb">市價${leftLab}</button>
        <button class="btn fl-mkt s" id="fl-ms">市價${rightLab}</button>
      </div>
      <div class="fl-orders"><div class="fl-oh"><span>我的掛單</span>${myList.length ? '<button class="btn sm ghost" id="fl-delall">全刪</button>' : ''}</div>
        ${myRows || '<div class="dim small">沒有掛單。點上面的價格，再按買進或賣出就會掛在那個價位。</div>'}</div>`;

    // 事件
    $$('.ob-c[data-px]', box).forEach((c) => (c.onclick = () => { flashPx = +c.dataset.px; renderFlash(); }));
    $$('[data-tk]', box).forEach((b) => (b.onclick = () => { flashPx = +b.dataset.tk > 0 ? up1(flashPx) : dn1(flashPx); renderFlash(); }));
    $('#fl-lb', box).onclick = () => flashLimit(true, flashPx);
    $('#fl-ls', box).onclick = () => flashLimit(false, flashPx);
    $$('[data-cancel]', box).forEach((b) => (b.onclick = () => {
      const o = myList.find((x) => String(x.id) === b.dataset.cancel);
      if (o) flashCancel([o.id], `${U.price(o.limit)} 的${G.SIDE_NAME[o.side]}單 ${bq(o.qty / lot)} ${unit}`);
    }));
    $$('[data-fmode]', box).forEach((b) => (b.onclick = () => {
      const m = b.dataset.fmode;
      if ((m === 'margin' || m === 'short') && !G.canMargin(key)) return U.toast('這檔不能融資融券', 'bad');
      if (m === 'dt' && !G.canDayTrade(key)) return U.toast('這檔現在不能當沖（2014 年起開放、只限台股）', 'bad');
      mode = m; renderTrade(); renderFlash();
    }));
    $('#fl-qty', box).onchange = (e) => { qty = Math.max(1, Math.floor(+e.target.value || 1)) * lot; renderTrade(); renderFlash(); };
    $('#fl-lock', box).onclick = () => { flashLock = !flashLock; renderFlash(); };
    $('#fl-confirm', box).onclick = () => { flashConfirm = !flashConfirm; U.store.set('stocklife.flashConfirm', flashConfirm); renderFlash(); };
    $('#fl-center', box).onclick = () => { flashPx = null; renderFlash(); };
    $('#fl-mb', box).onclick = () => flashMarket(true);
    $('#fl-ms', box).onclick = () => flashMarket(false);
    if ($('#fl-delall', box)) $('#fl-delall', box).onclick = () => flashCancel(myList.map((o) => o.id), `${nm} 全部掛單`);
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

  // ───────── 右側：號子（每月任務、散戶排行、明牌追蹤） ─────────
  let gangPer = 'm';
  function renderClub() {
    const S = G.S, X = SL.Ext;
    const box = $('#tab-club');
    if (S.challenge) { box.innerHTML = '<div class="dim c pad">挑戰模式沒有號子活動。</div>'; return; }
    const E = X.state(G), nm = (k) => SL.stockName(k, S.mode);
    const mis = X.missions(G);
    const misRows = mis.map((r) => `<div class="mis ${r.ok ? 'ok' : ''}"><i>${r.ok ? '✔' : '○'}</i><span>${U.esc(r.title)}<small>${U.esc(r.txt)}</small></span></div>`).join('');
    const rows = X.board(G, gangPer).map((r, j) => {
      const h = r.id === 'me' ? null : X.holdingOf(G, r.id);
      return `<div class="gang ${r.id === 'me' ? 'me' : ''} ${j === 0 ? 'top' : ''}"><em>${j + 1}</em><span class="gn">${U.esc(r.name)}<small>${U.esc(r.style)}</small></span>
        <span class="gh">${h ? `<a data-key="${h}">${nm(h)}</a>` : r.id === 'me' ? '' : '<span class="dim">空手</span>'}</span>
        <b class="${U.dir(r.ret)}">${U.pct(r.ret, 1)}</b></div>`;
    }).join('');
    const T = E.tips, day = S.closed ? S.day : S.day - 1;
    const md = (d) => (S.mode === 'hidden' ? G.shortDate(d) : d.slice(5).replace('-', '/'));
    const tipRow = (t, open) => {
      const f = open ? (day >= t.d ? G.M.ret(t.key, t.d - 1, day) : 0) : t.f;
      return `<div class="tipr"><span><b>${X.SRC_NAME[t.src]}</b>${t.bull ? '看好' : '唱衰'} <a data-key="${t.key}">${nm(t.key)}</a>${t.followed ? '<small class="warn">有跟</small>' : ''}
        <small class="dim">${md(t.date)}${open ? `・${md(G.date(t.due))} 揭曉` : ''}</small></span>
        <b class="${U.dir(f)}">${U.pct(f, 1)}${open ? '' : t.hit ? ' ✔' : ' ✘'}</b></div>`;
    };
    const acc = Object.keys(X.SRC_NAME).filter((k) => T.rec[k]?.n).map((k) => `<span>${X.SRC_NAME[k]} <b>${T.rec[k].hit}/${T.rec[k].n}</b></span>`).join('');
    const opt = (k, t) => `<label><input type="checkbox" data-opt="${k}" ${E.opt[k] ? 'checked' : ''}> ${t}</label>`;
    box.innerHTML = `
      <h5>${+E.mis?.m.slice(5, 7) || ''} 月任務 <small class="dim">每項 ${U.money(X.reward(G))}，全部完成再加碼</small></h5>
      ${misRows || '<div class="dim small">下個月開始。</div>'}
      <h5>號子排行 <span class="mk-ex">${[['m', '本月'], ['y', '今年'], ['all', '累計']].map(([v, t]) => `<button data-per="${v}" class="${gangPer === v ? 'on' : ''}">${t}</button>`).join('')}</span></h5>
      ${rows}
      <h5>明牌追蹤 <small class="dim">十個交易日後揭曉</small></h5>
      ${T.open.map((t) => tipRow(t, true)).join('') || '<div class="dim small">目前沒有追蹤中的明牌。</div>'}
      ${acc ? `<div class="tip-acc">命中率　${acc}</div>` : ''}
      ${T.done.slice(0, 8).map((t) => tipRow(t, false)).join('')}
      <div class="club-opt">${opt('tips', '明牌')}${opt('life', '生活事件')}${opt('report', '月報')}</div>`;
    $$('#tab-club [data-key]').forEach((a) => (a.onclick = () => select(a.dataset.key)));
    $$('#tab-club [data-per]').forEach((b) => (b.onclick = () => { gangPer = b.dataset.per; renderClub(); }));
    $$('#tab-club [data-opt]').forEach((c) => (c.onchange = () => { E.opt[c.dataset.opt] = c.checked; G.save(); }));
  }

  // ───────── 右側：副業（新股抽籤、代操、股東會紀念品） ─────────
  // 分頁裡有下拉選單或輸入框正在用的時候，自動播放先不要重畫（不然選單會被關掉）
  const busy = (box) => { const e = document.activeElement; return box.contains(e) && /^(SELECT|INPUT)$/.test(e.tagName) && e.type !== 'checkbox'; };
  const uiLend = {};
  function mediaHTML(link, md) {
    const S = G.S, MD = SL.Media, M = MD.state(G);
    const tot = M.hits + M.miss;
    const head = `<h5>財經頻道 <small class="dim">${M.on ? `${M.plat}・粉絲 ${MD.fmtSubs(M.subs)}・` : ''}${tot ? `命中 ${M.hits}/${tot}・` : ''}累計收入 ${U.money(M.earn)}</small></h5>`;
    if (M.banned) return `${head}<div class="dim small">你的頻道因為非法投顧被停權了。</div>`;
    if (!M.on) return `${head}<div class="dim small">開一個自己的${MD.plat(G)}，公開喊單：說中漲粉、說錯掉粉。粉絲多了有廣告分潤和業配找上門。</div>
      <div class="md-act"><button class="btn sm primary" id="md-start">開始經營</button></div>`;
    const sel = S.sel, why = MD.canCall(G, sel);
    const calls = M.calls.map((c) => {
      const r = MD.callRet(G, c);
      return `<div class="mdc"><span>${link(c.key)}<small>${c.dir > 0 ? '看多' : '看空'}・${md(c.due)} 結算</small></span><b class="${U.dir(r)}">${U.pct(r, 1)}</b></div>`;
    }).join('');
    const hist = M.hist.slice(0, 4).map((h) => `<div class="mdc past"><span>${link(h.key)}<small>${h.dir > 0 ? '看多' : '看空'}・${h.tag}</small></span>
      <span class="r"><b class="${U.dir(h.r)}">${U.pct(h.r, 1)}</b><small>粉絲 ${h.d >= 0 ? '+' : ''}${U.int(h.d)}</small></span></div>`).join('');
    const paid = M.paid
      ? `<div class="mdc paid"><span><b>付費 LINE 群</b><small>${U.int(M.paid.n)} 人・月費 ${U.money(MD.FEE)}・累計 ${U.money(M.paidInc)}</small></span><button class="btn sm ghost" id="md-unpaid">收掉</button></div>`
      : M.subs >= 1e4 ? '<div class="md-act"><button class="btn sm ghost" id="md-paid" title="沒有投顧執照收費報明牌是違法的">開付費 LINE 群（違法，可能被抓）</button></div>' : '';
    return `${head}
      <div class="md-call"><span>喊單：<b>${sel && !SL.STOCKS[sel]?.index ? SL.stockName(sel, S.mode) : '（先選一檔股票）'}</b></span>
        <button class="btn sm buy" data-mdc="1" ${why ? 'disabled' : ''}>看多</button><button class="btn sm sell" data-mdc="-1" ${why ? 'disabled' : ''}>看空</button>
        <small class="dim">${why || `${MD.DAYS} 個交易日後用含息報酬結算`}</small></div>
      ${calls}${hist}${paid}`;
  }
  function lendHTML(link, md) {
    const S = G.S, LD = SL.Lend, L = LD.state(G), a = S.acct;
    const out = L.list.filter((x) => x.st !== 'wait').reduce((s, x) => s + x.qty, 0);
    const head = `<h5>借券出借 <small class="dim">${out ? `借出中 ${out / 1000} 張・` : ''}累計收入 ${U.money(L.inc)}</small></h5>`;
    if (!LD.opened(G)) return `${head}<div class="dim small">${S.mode === 'hidden' ? '再過一陣子' : '2003 年 7 月'}開放：把抱著的台股借給想放空的人，賺出借費。</div>`;
    const keys = Object.keys(a.pos).filter((k) => LD.can(G, k));
    const rows = keys.map((k) => {
      const n = LD.lendable(G, k) / 1000;
      if (!n) return (a.pos[k].loan || 0) > 0 && !LD.reserved(G, k) ? `<div class="lnd"><span>${link(k)}<small>融資買進的股票不能出借</small></span></div>` : '';
      const mk = LD.mktRate(G, k), u = (uiLend[k] ||= { r: 1, n });
      u.n = Math.min(Math.max(1, u.n), n);
      const rates = [mk * 0.7, mk, mk * 1.5, mk * 2.5].map((r) => Math.max(0.001, +r.toFixed(4)));
      const lab = ['好借出', '行情', '高一點', '難借出'];
      return `<div class="lnd"><span>${link(k)}<small>可出借 ${n} 張・行情年費率 ${U.pct(mk, 2, false)}</small></span>
        <span class="lnd-f"><input type="number" min="1" max="${n}" value="${u.n}" data-lnum="${k}"> 張
        <select data-lrate="${k}">${rates.map((r, i) => `<option value="${i}" ${u.r === i ? 'selected' : ''}>${U.pct(r, 2, false)}（${lab[i]}）</option>`).join('')}</select>
        <button class="btn sm" data-lend="${k}" data-rates="${rates.join(',')}">出借</button></span></div>`;
    }).join('');
    const st = (x) => (x.st === 'wait' ? '等人來借' : x.st === 'out' ? `${md(x.d1)} 借出` : `召回中，${md(x.ret)} 還券`);
    const list = L.list.map((x) => `<div class="lnd on"><span>${link(x.key)}<small>${x.qty / 1000} 張・年費率 ${U.pct(x.rate, 2, false)}・${st(x)}</small></span>
      <span class="r"><b class="up">${U.money(x.acc * (1 - LD.CUT))}</b><small>累計</small></span>
      ${x.st === 'recall' ? '<span></span>' : `<button class="btn sm ghost" data-lcan="${x.id}">${x.st === 'wait' ? '取消' : '召回'}</button>`}</div>`).join('');
    return `${head}${list}${rows || (list ? '' : '<div class="dim small">手上沒有可以出借的台股（融資買的不行）。</div>')}
      <div class="dim small lnd-note">借出去的股票還是可以賣（自動召回）；除權息照樣補給你，但最後過戶日借出中的股數領不到紀念品。券商抽 20%，還券時入帳。</div>`;
  }
  function bindSideExtra() {
    const MD = SL.Media, LD = SL.Lend;
    if ($('#md-start')) $('#md-start').onclick = () => { MD.start(G); renderSide(); };
    $$('#tab-side [data-mdc]').forEach((b) => (b.onclick = () => { const r = MD.call(G, G.S.sel, +b.dataset.mdc); if (!r.ok) U.toast(r.msg, 'bad'); renderSide(); }));
    if ($('#md-paid')) $('#md-paid').onclick = () => {
      if (!window.confirm('沒有投顧執照收費報明牌違反投信投顧法，人越多越容易被抓。確定要開？')) return;
      MD.openPaid(G); renderSide();
    };
    if ($('#md-unpaid')) $('#md-unpaid').onclick = () => { MD.closePaid(G); renderSide(); };
    $$('#tab-side [data-lnum]').forEach((i) => (i.onchange = () => { (uiLend[i.dataset.lnum] ||= { r: 1 }).n = Math.floor(+i.value) || 1; }));
    $$('#tab-side [data-lrate]').forEach((s) => (s.onchange = () => { (uiLend[s.dataset.lrate] ||= { n: 1 }).r = +s.value; }));
    $$('#tab-side [data-lend]').forEach((b) => (b.onclick = () => {
      const k = b.dataset.lend, u = uiLend[k] || { r: 1, n: 1 }, rates = b.dataset.rates.split(',').map(Number);
      const n = Math.floor(+$(`#tab-side [data-lnum="${k}"]`).value) || u.n;
      const r = LD.offer(G, k, n, rates[u.r ?? 1]);
      if (!r.ok) U.toast(r.msg, 'bad');
      renderSide();
    }));
    $$('#tab-side [data-lcan]').forEach((b) => (b.onclick = () => { LD.cancel(G, +b.dataset.lcan); renderSide(); }));
  }

  function renderSide() {
    const S = G.S, box = $('#tab-side');
    if (S.challenge) { box.innerHTML = '<div class="dim c pad">挑戰模式沒有副業。</div>'; return; }
    if (busy(box)) return;
    const SD = SL.Side, X = SD.state(G), I = X.ipo, Gf = X.gift, C = X.cli;
    const nm = (k) => SL.stockName(k, S.mode);
    const link = (k) => (G.available(k) ? `<a data-key="${k}">${nm(k)}</a>` : `<b>${nm(k)}</b>`);
    const md = (i) => { const d = G.date(Math.min(i, G.data.dates.length - 1)); return S.mode === 'hidden' ? G.shortDate(d) : `${+d.slice(5, 7)}/${+d.slice(8)}`; };
    const ym = (d) => (S.mode === 'hidden' ? G.shortDate(d) : d.slice(0, 7).replace('-', '/'));

    // 新股抽籤
    const act = I.apps.filter((ap) => ['open', 'applied', 'won'].includes(ap.st));
    const actRows = act.map((ap) => {
      const st = ap.st === 'open'
        ? `<button class="btn sm primary" data-ipo="${ap.key}" ${G.spendable() >= ap.px * 1000 + 20 ? '' : 'disabled title="現金不足"'}>申購</button><small class="dim">${md(ap.dd)} 截止</small>`
        : ap.st === 'applied' ? `<span class="warn">已申購</span><small class="dim">${md(ap.s - 3)} 抽籤</small>`
          : `<span class="up">🎉 中籤</span><small class="dim">${md(ap.s)} 掛牌</small>`;
      return `<div class="ipo"><span>${link(ap.key)}<small>承銷價 ${U.price(ap.px)}・${SD.heat(ap.hint)}・中籤率約 ${U.pct(ap.rate, ap.rate < 0.01 ? 1 : 0, false)}</small></span><span class="ipo-st">${st}</span></div>`;
    }).join('');
    const past = I.apps.filter((ap) => ['done', 'lost', 'listed'].includes(ap.st)).slice(-6).reverse().map((ap) =>
      `<div class="ipo past"><span>${link(ap.key)}<small>承銷價 ${U.price(ap.px)}${ap.first ? `・首日收 ${U.price(ap.first)}` : ''}</small></span>
        <span class="ipo-st">${ap.st === 'lost' ? '<span class="dim">沒中</span>' : ap.gain != null ? `<b class="${U.dir(ap.gain)}">中籤 ${ap.gain >= 0 ? '+' : ''}${U.money(ap.gain)}</b>` : '<span class="up">中籤</span>'}</span></div>`).join('');

    // 代操
    const aum = C.list.reduce((s, c) => s + c.v, 0);
    const cliRows = C.list.map((c) => {
      const r = c.v / c.amt0 - 1;
      return `<div class="cli"><span><b>${U.esc(c.n)}</b><small>${ym(c.d)} 起・${c.mf ? `管理費 ${U.pct(c.mf, 0, false)}＋` : ''}分紅 ${U.pct(c.pf, 0, false)}</small></span>
        <span class="r"><b class="${U.dir(r)}">${U.pct(r, 1)}</b><small>${U.money(c.v)}／本金 ${U.money(c.amt0)}</small></span>
        <button class="x" data-cli="${c.id}" title="解約，把錢退給客戶">✕</button></div>`;
    }).join('');
    const cliPast = C.hist.slice(0, 4).map((h) => `<div class="cli past"><span>${U.esc(h.n)}<small>${ym(h.d0)}～${ym(h.d1)}・${h.why}</small></span>
      <b class="${U.dir(h.v / h.amt0 - 1)}">${U.pct(h.v / h.amt0 - 1, 1)}</b></div>`).join('');

    // 紀念品
    const day = S.day;
    const soon = Gf.y === G.year() ? Gf.tab.slice(Gf.tp).filter((x) => x.td - day <= 45).slice(0, 10) : [];
    const soonRows = soon.map((x) => {
      const it = SD.GIFT[x.item], held = (S.acct.pos[x.key]?.qty || 0) - SL.Lend.lentOut(G, x.key) >= 1;
      return `<div class="gft"><span>${link(x.key)}<small class="r${it.r}">${it.n}</small></span><span class="dim">${md(x.td)} 過戶</span><span>${held ? '<b class="up">✔ 會拿到</b>' : ''}</span></div>`;
    }).join('');
    const pend = Gf.pend.map((p) => `<span class="chip">${nm(p.key)}・${SD.GIFT[p.item].n}</span>`).join('');
    const kinds = Object.keys(Gf.got).length;
    const dup = Object.entries(Gf.got).reduce((s, [id, c]) => s + (c - 1) * SD.GIFT[id].v, 0);
    const book = Object.entries(SD.CATS).map(([c, cn]) => {
      const items = SD.GIFTS.filter((x) => x.c === c);
      const n = items.filter((x) => Gf.got[x.id]).length;
      return `<div class="gcat ${Gf.sets[c] ? 'full' : ''}"><label>${cn} <small>${n}/${items.length}${Gf.sets[c] ? ' ✔' : ''}</small></label>
        <div>${items.map((x) => `<i class="gi r${x.r} ${Gf.got[x.id] ? 'got' : ''}" title="${x.n}${x.r === 2 ? '（稀有）' : ''}">${Gf.got[x.id] ? x.n + (Gf.got[x.id] > 1 ? ` ×${Gf.got[x.id]}` : '') : '？'}</i>`).join('')}</div></div>`;
    }).join('');
    const opt = (k, t) => `<label><input type="checkbox" data-sopt="${k}" ${X.opt[k] ? 'checked' : ''}> ${t}</label>`;

    const html = `
      ${mediaHTML(link, md)}
      ${lendHTML(link, md)}
      <h5>新股抽籤 <small class="dim">申購 ${I.n} 次・中籤 ${I.won} 次${I.won ? `・首日價差合計 ${U.money(I.gain)}` : ''}</small>
        ${act.filter((ap) => ap.st === 'open').length > 1 ? '<button class="btn sm ghost" id="ipo-all">全部申購</button>' : ''}</h5>
      ${actRows || '<div class="dim small">目前沒有可以抽的新股。有新股要掛牌時會通知你。</div>'}
      ${past}
      <h5>代操客戶 <small class="dim">規模 ${U.money(aum)}・累計收入 ${U.money(C.fees)}</small></h5>
      ${cliRows || `<div class="dim small">${S.life.rep >= 50 && S.life.years.length ? '還沒有客戶。績效好的話，會有人來找你。' : '名聲 50 以上、過完第一年之後，會有親友來找你代操。'}</div>`}
      ${cliPast}
      <h5>股東會紀念品 <small class="dim">收集 ${kinds}/${SD.GIFTS.length} 種</small>
        ${dup ? `<button class="btn sm ghost" id="gift-sell" title="重複的賣給收購阿伯">賣掉重複的（${U.money(dup)}）</button>` : ''}</h5>
      ${soonRows ? `<div class="dim small">接下來的最後過戶日（收盤時持有 1 股就能領）：</div>${soonRows}` : `<div class="dim small">${G.date() < `${G.year()}-03-01` ? '每年 3 月公布今年的紀念品。' : '今年的最後過戶日都過了。'}</div>`}
      ${pend ? `<div class="gpend">等著收：${pend}</div>` : ''}
      ${book}
      <div class="club-opt">${opt('ipo', '抽籤通知')}${opt('gift', '紀念品季')}${opt('cli', '代操邀約')}<label><input type="checkbox" id="md-deal" ${SL.Media.state(G).opt.deal ? 'checked' : ''}> 業配邀約</label></div>`;
    if (box._html === html) return;
    box.innerHTML = box._html = html;
    bindSideExtra();
    if ($('#md-deal')) $('#md-deal').onchange = (e) => { SL.Media.state(G).opt.deal = e.target.checked; G.save(); };
    $$('#tab-side [data-key]').forEach((a) => (a.onclick = () => select(a.dataset.key)));
    $$('#tab-side [data-ipo]').forEach((b) => (b.onclick = () => {
      const ap = I.apps.find((x) => x.key === b.dataset.ipo && x.st === 'open');
      const r = ap && SD.apply(G, ap);
      if (r && !r.ok) U.toast(r.msg, 'bad');
      renderSide();
    }));
    if ($('#ipo-all')) $('#ipo-all').onclick = () => {
      let n = 0;
      for (const ap of I.apps.filter((x) => x.st === 'open')) if (SD.apply(G, ap).ok) n++;
      if (!n) U.toast('現金不足，沒有申購成功', 'bad');
      renderSide();
    };
    $$('#tab-side [data-cli]').forEach((b) => (b.onclick = () => {
      if (!window.confirm('結束這個代操合約，把錢退給客戶？')) return;
      SD.endClient(G, b.dataset.cli); renderSide();
    }));
    if ($('#gift-sell')) $('#gift-sell').onclick = () => { SD.sellDup(G); renderSide(); };
    $$('#tab-side [data-sopt]').forEach((c) => (c.onchange = () => { X.opt[c.dataset.sopt] = c.checked; G.save(); }));
  }

  // ───────── 退休分頁：退休目標、提早退休、女兒的帳戶 ─────────
  function renderPlan() {
    const S = G.S, box = $('#tab-plan');
    if (S.challenge) { box.innerHTML = '<div class="dim c pad">挑戰模式沒有退休規劃。</div>'; return; }
    if (busy(box)) return;
    const PL = SL.Plan, P = PL.state(G), K = P.kid, age = G.age(), w = G.wealth();
    const hid = S.mode === 'hidden';
    const dl = (d) => (hid ? G.shortDate(d) : d.replaceAll('-', '/'));
    let goal;
    if (!P.goal) {
      goal = `<div class="dim small">定一個目標：幾歲前，身家（股票、現金、房子、車子）要達到多少。達成之後可以選擇提早退休。</div>
        <div class="pl-form">在 <select id="pl-age">${PL.AGES.filter((a) => a > age).map((a) => `<option ${a === Math.max(age + 10, 45) ? 'selected' : ''}>${a}</option>`).join('')}<option>${age + 1}</option></select> 歲前，身家達到
        <select id="pl-amt">${PL.AMTS.map((x) => `<option value="${x}" ${x === 3e7 ? 'selected' : ''}>${U.money(x)}</option>`).join('')}</select>
        <button class="btn sm primary" id="pl-set">立下目標</button></div>`;
    } else {
      const pct = Math.min(1, w / P.goal.amt), need = PL.needRate(G), cg = PL.cagr(G), eta = PL.eta(G);
      const needTxt = P.reached ? '' : need == null ? '已經過了目標年齡' : need === Infinity ? '幾乎不可能，考慮調整目標吧' : need <= 0 ? '光存薪水就夠了' : `每年 ${U.pct(need, 1)}`;
      goal = `<div class="pl-goal">
        <div class="pl-t"><b>${P.goal.age} 歲前，身家 ${U.money(P.goal.amt)}</b>${P.reached ? `<span class="up">✔ ${dl(P.reached)} 達成</span>` : ''}<button class="btn sm ghost" id="pl-edit">修改</button></div>
        <div class="pl-bar"><i style="width:${(pct * 100).toFixed(1)}%"></i></div>
        <div class="pl-kv"><span>現在</span><b>${age} 歲・${U.money(w)}（${U.pct(pct, 0, false)}）</b></div>
        ${P.reached ? '' : `<div class="pl-kv"><span>還差</span><b>${U.money(P.goal.amt - w)}</b></div>
        <div class="pl-kv"><span>每年存下的薪水＋年終（約）</span><b>${U.money(PL.annualSave(G))}</b></div>
        <div class="pl-kv"><span>要準時達標，報酬率需要</span><b>${needTxt}</b></div>
        ${cg != null ? `<div class="pl-kv"><span>照你目前的年化報酬 ${U.pct(cg, 1)}</span><b>${eta ? `${eta} 歲達標` : '很難達標'}</b></div>` : ''}`}
      </div>`;
    }
    let fire;
    if (PL.retired(G)) {
      const c = Math.round(P.fire.cost), yrs = w / (c * 12);
      fire = `<div class="pl-kv"><span>${P.fire.age} 歲退休（${dl(P.fire.d)}）</span><b>每月生活費 ${U.money(c)}</b></div>
        <div class="pl-kv"><span>身家夠撐</span><b class="${yrs < 15 ? 'down' : ''}">${yrs > 99 ? '一輩子' : `${yrs.toFixed(1)} 年`}</b></div>
        <div class="md-act"><button class="btn sm ghost" id="pl-work">回去上班</button></div>`;
    } else if (G.flag('retire')) fire = '<div class="dim small">你已經決定退休了。</div>';
    else fire = `<div class="dim small">不想等了？現在就可以退休：之後沒有薪水和年終，每月從現金扣生活費（每年漲約 1.5%）。常見的「4% 法則」建議身家至少是一年生活費的 25 倍。</div>
      <div class="pl-fire">${PL.COSTS.map((x, i) => `<button class="btn sm ${w >= x.c * 300 ? 'primary' : ''}" data-fire="${i}">${x.t}退休 <small>每月 ${U.money(x.c)}・建議 ${U.money(x.c * 300)}</small></button>`).join('')}</div>`;
    const hist = P.hist.slice(-5).reverse().map((h) => `<div class="dim small">${dl(h.d)}　${U.esc(h.t)}</div>`).join('');

    let kid;
    if (!PL.hasKid(G)) kid = '<div class="dim small">有了孩子之後，可以幫孩子開一個帳戶，把財富傳承下去。</div>';
    else if (!K.open) kid = `<div class="dim small">幫女兒開一個帳戶，存錢進去讓它慢慢複利長大。每年贈與有免稅額，超過的部分要繳 10% 贈與稅。</div>
      <div class="pl-fire">${PL.HOWS.filter((h) => h !== 'self').map((h) => `<button class="btn sm" data-kopen="${h}">開戶，${h === 'bank' ? '放定存' : `買 ${PL.howName(G, h)}`}</button>`).join('')}</div>`;
    else {
      const base = K.put + K.red, r = base > 0 ? K.v / base - 1 : 0, y = G.year(), used = K.yr[y] || 0, ex = PL.exempt(y), left = Math.max(0, ex - used);
      const key = PL.kidKey(K), kage = PL.kidAge(G);
      kid = `<div class="pl-goal">
        <div class="pl-kv"><span>帳戶價值</span><b class="big">${U.money(K.v)}</b></div>
        <div class="pl-kv"><span>你存進去的 ${U.money(K.put)}${K.red ? `＋壓歲錢 ${U.money(K.red)}` : ''}</span><b class="${U.dir(r)}">${U.pct(r, 1)}</b></div>
        <div class="pl-kv"><span>投資方式</span><select id="kd-how">${PL.HOWS.map((h) => `<option value="${h}" ${K.how === h ? 'selected' : ''} ${h === 'self' && kage < 13 ? 'disabled' : ''}>${PL.howName(G, h)}${h === 'self' && kage < 13 ? '（13 歲以後）' : ''}</option>`).join('')}</select></div>
        ${K.how === 'self' && key ? `<div class="pl-kv"><span>她現在買的</span><b><a data-key="${key}">${SL.stockName(key, S.mode)}</a></b></div>` : ''}
        <div class="pl-kv"><span>每月自動存</span><select id="kd-auto">${[0, 3000, 5000, 10000, 20000, 50000, 100000].map((x) => `<option value="${x}" ${K.auto === x ? 'selected' : ''}>${x ? U.money(x) : '不存'}</option>`).join('')}</select></div>
        <div class="pl-kv"><span>今年已贈與</span><b>${U.money(used)}／免稅額 ${U.money(ex)}</b></div>
        ${K.tax ? `<div class="pl-kv"><span>累計贈與稅</span><b>${U.money(K.tax)}</b></div>` : ''}
        <div class="pl-fire">${[1e5, 5e5, 1e6].map((x) => `<button class="btn sm" data-kgive="${x}" ${G.spendable() >= x ? '' : 'disabled'}>存 ${U.money(x)}</button>`).join('')}
          ${left >= 1e4 ? `<button class="btn sm primary" data-kgive="${left}" ${G.spendable() >= left ? '' : 'disabled'}>用完今年免稅額（${U.money(left)}）</button>` : ''}</div>
        ${K.picks.length ? `<div class="dim small">她的選股：${K.picks.slice(0, 6).map((p) => `${G.shortDate(p.d)} ${SL.stockName(p.key, S.mode)}`).join('、')}</div>` : ''}
      </div>`;
    }
    const html = `<h5>退休目標</h5>${goal}<h5>提早退休</h5>${fire}${hist}<h5>女兒的帳戶 <small class="dim">傳承</small></h5>${kid}`;
    if (box._html === html) return;
    box.innerHTML = box._html = html;
    const re = () => { box._html = null; renderPlan(); };
    if ($('#pl-set')) $('#pl-set').onclick = () => { const r = PL.setGoal(G, +$('#pl-amt').value, +$('#pl-age').value); if (!r.ok) U.toast(r.msg, 'bad'); re(); };
    if ($('#pl-edit')) $('#pl-edit').onclick = () => { P.goal = null; P.reached = null; re(); };
    if ($('#pl-work')) $('#pl-work').onclick = () => { if (window.confirm('結束退休生活，回去上班？')) { PL.backToWork(G); re(); } };
    $$('#tab-plan [data-fire]').forEach((b) => (b.onclick = () => {
      const x = PL.COSTS[+b.dataset.fire];
      if (!window.confirm(`現在就提早退休？之後沒有薪水和年終，每月從現金扣 ${U.money(x.c)} 生活費。`)) return;
      PL.retire(G, x.c); re();
    }));
    $$('#tab-plan [data-kopen]').forEach((b) => (b.onclick = () => { PL.openKid(G, b.dataset.kopen); re(); }));
    $$('#tab-plan [data-kgive]').forEach((b) => (b.onclick = () => { const r = PL.give(G, +b.dataset.kgive); if (r.msg) U.toast(r.msg, 'bad'); re(); }));
    if ($('#kd-how')) $('#kd-how').onchange = (e) => { const r = PL.setHow(G, e.target.value); if (!r.ok && r.msg) U.toast(r.msg, 'bad'); e.target.blur(); re(); };
    if ($('#kd-auto')) $('#kd-auto').onchange = (e) => { K.auto = +e.target.value; G.save(); e.target.blur(); re(); };
    $$('#tab-plan [data-key]').forEach((a) => (a.onclick = () => select(a.dataset.key)));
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
    flashPx = null;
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
    ({ pos: renderPos, mkt: renderMarket, orders: renderOrders, rank: renderRank, news: renderNews, log: renderLog, years: renderYears, club: renderClub, side: renderSide, plan: renderPlan })[t]?.();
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
    $('#tb-stats').onclick = (e) => {
      const t = e.target.closest('[data-idx]');
      if (t) { if (isPhone()) setPage('chart'); select(t.dataset.idx); }
    };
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
    // 閃電下單：在選價列上滾輪，一格升降一檔
    $('#flash').addEventListener('wheel', (e) => {
      if (!e.target.closest('.fl-px') || flashPx == null) return;
      e.preventDefault();
      const key = G.S.sel, t = (p) => SL.Book.tickOf(key, p);
      flashPx = e.deltaY < 0 ? +(flashPx + t(flashPx)).toFixed(4) : +(flashPx - t(flashPx - 1e-9)).toFixed(4);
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
