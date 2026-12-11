// 標題、開新局、年度回顧、結局、選單、說明
SL.Screens = (() => {
  const U = SL.util, { $, $$ } = U;
  const G = SL.game;

  function show(id) {
    $$('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
    if (id === 'screen-game') setTimeout(() => SL.Chart.resize(), 0);
  }
  function modal(html, cls = '') {
    const m = $('#modal'), box = $('#mdl');
    box.className = 'mdl ' + cls;
    box.innerHTML = html;
    m.classList.remove('hidden');
    box.scrollTop = 0;
    return box;
  }
  const closeModal = () => $('#modal').classList.add('hidden');

  // 單句對話（研究功能用）
  function say(who, text, title = '') {
    const box = modal(`<h3>${U.esc(title)}</h3><div class="dlg-body">${SL.Dialog.lineHTML(G, [who, text], 0)}</div>
      <div class="mdl-foot"><button class="btn primary" id="m-ok">知道了</button></div>`, 'small');
    $('#m-ok', box).onclick = closeModal;
    $('#m-ok', box).focus();
  }

  // ───────── 標題 ─────────
  function title() {
    show('screen-title');
    closeModal();
    const has = G.hasSave();
    // 前三個是圖上畫好的按鈕（透明熱區）；有存檔時第四格多一顆「繼續」，蓋住圖上的小字
    $('#title-menu').innerHTML = `
      <button class="hot" id="t-new" style="--i:0" aria-label="新的人生"></button>
      <button class="hot" id="t-chal" style="--i:1" aria-label="挑戰模式"></button>
      <button class="hot" id="t-help" style="--i:2" aria-label="玩法說明"></button>
      ${has ? '<button class="hot cont" id="t-cont" style="--i:3">▶　繼續上次的人生</button>' : ''}`;
    $('#title-font').innerHTML = fontPicker() + '<button class="btn sm ghost xf-open" id="t-xfer">📦 搬移存檔（電腦 ↔ 手機）</button>';
    bindFontPicker($('#title-font'));
    $('#t-xfer').onclick = () => transfer();
    if (has) $('#t-cont').onclick = () => slots('load');
    $('#t-new').onclick = () => slots('new');
    $('#t-chal').onclick = challenges;
    $('#t-help').onclick = help;
  }

  // 存檔欄位：load = 選一個繼續；new = 選一個開新的人生
  function slots(kind) {
    const list = (kind === 'load' ? ['1', '2', '3', 'c'] : ['1', '2', '3']).map((s) => ({ s, info: G.slotInfo(s) }))
      .filter((x) => kind === 'new' || x.info);
    const label = (x) => {
      const i = x.info;
      if (!i) return '<span class="dim">空的欄位</span>';
      const ch = i.challenge && SL.CHALLENGES.find((c) => c.id === i.challenge);
      return `<b>${ch ? `挑戰：${ch.title}` : U.esc(i.name)}</b>
        <span>${i.mode === 'hidden' ? '盲測' : '史實'}　·　${i.date || ''}${i.age && !ch ? `　·　${i.age} 歲` : ''}${i.wealth ? `　·　身家 ${U.money(i.wealth)}` : ''}</span>`;
    };
    const box = modal(`<h3>${kind === 'load' ? '選擇存檔' : '要存在哪個欄位？'}</h3>
      <div class="chap-list">${list.map((x) => `<button class="chap" data-s="${x.s}">
        <span class="dim small">${x.s === 'c' ? '挑戰欄位' : `欄位 ${x.s}`}</span>${label(x)}</button>`).join('')}</div>
      ${kind === 'new' ? '<p class="dim small">選有存檔的欄位會覆蓋掉原本的人生。</p>' : ''}
      <div class="mdl-foot"><button class="btn ghost" id="sl-x">返回</button></div>`, 'small');
    $('#sl-x', box).onclick = closeModal;
    $$('[data-s]', box).forEach((b) => (b.onclick = async () => {
      const s = b.dataset.s;
      if (kind === 'new') return newGame(s);
      closeModal();
      show('screen-game');
      try { await G.load(s); } catch (e) { U.toast(e.message, 'bad'); title(); }
    }));
  }

  function newGame(slot = '1') {
    const box = modal(`
      <h3>新的人生　<span class="dim small">欄位 ${slot}</span></h3>
      ${G.slotInfo(slot) ? '<p class="warn">會覆蓋這個欄位原本的存檔。</p>' : ''}
      <label class="fld">主角名字<input id="ng-name" maxlength="6" value="張家豪"></label>
      <div class="fld">模式
        <div class="modes">
          <label class="mode"><input type="radio" name="mode" value="history" checked>
            <b>史實模式</b><span>顯示真實公司名稱與日期。你可能記得接下來會發生什麼——那就證明給大家看。</span></label>
          <label class="mode"><input type="radio" name="mode" value="hidden">
            <b>盲測模式</b><span>公司換成虛構名稱、價格隨機縮放、日期只顯示第幾年。追上最新行情時揭曉，也可以從選單提早揭曉。</span></label>
        </div>
      </div>
      <p class="dim small">從 2000 年 2 月、23 歲、50 萬元開始，一路走到今天。沒有結局：追上最新行情後，更新資料就能繼續。</p>
      <div class="mdl-foot"><button class="btn ghost" id="ng-cancel">取消</button><button class="btn primary" id="ng-go">開始</button></div>`);
    $('#ng-cancel', box).onclick = closeModal;
    $('#ng-go', box).onclick = async () => {
      const name = $('#ng-name').value.trim() || '張家豪';
      const mode = $('input[name=mode]:checked').value;
      closeModal();
      show('screen-game');
      try { await G.newGame(name, mode, slot); }
      catch (e) { U.toast(e.message, 'bad'); title(); }
    };
    setTimeout(() => $('#ng-name').select(), 50);
  }

  // ───────── 挑戰模式 ─────────
  function challenges() {
    const best = U.store.get('stocklife.best') || {};
    const box = modal(`<h3>挑戰模式</h3>
      <p class="dim small">從歷史切出一段行情，固定本金、沒有劇情和薪水，融資融券、美股、停損全部開放。挑戰中的進度存在「挑戰欄位」。</p>
      <div class="chap-list">${SL.CHALLENGES.map((c) => {
        const b = best[c.id];
        return `<button class="chap" data-c="${c.id}"><b>${b?.ok ? '🏆 ' : ''}${c.title}　<span class="dim small">${c.start.slice(0, 7)} ～ ${c.end.slice(0, 7)}・本金 ${U.money(c.capital)}</span></b>
          <span>${c.desc}</span>${b ? `<span class="dim small">最佳成績 ${U.pct(b.ret, 1)}${b.ok ? '（達成）' : ''}</span>` : ''}</button>`;
      }).join('')}</div>
      <label class="fld" style="margin-top:12px"><span><input type="checkbox" id="ch-hidden"> 盲測（隱藏公司名與日期）</span></label>
      <div class="mdl-foot"><button class="btn ghost" id="ch-x">返回</button></div>`, 'wide');
    $('#ch-x', box).onclick = closeModal;
    $$('[data-c]', box).forEach((b) => (b.onclick = async () => {
      const mode = $('#ch-hidden', box).checked ? 'hidden' : 'history';
      closeModal();
      show('screen-game');
      try { await G.newChallenge(b.dataset.c, mode); } catch (e) { U.toast(e.message, 'bad'); title(); }
    }));
  }

  function challengeEnd() {
    return new Promise((resolve) => {
      const ch = SL.CHALLENGES.find((c) => c.id === G.S.challenge.id);
      const g = ch.goal(G);
      const best = U.store.get('stocklife.best') || {};
      const prev = best[ch.id];
      if (!prev || G.ret() > prev.ret) best[ch.id] = { ret: G.ret(), ok: g.ok || !!prev?.ok, date: new Date().toISOString().slice(0, 10) };
      else if (g.ok) best[ch.id].ok = true;
      U.store.set('stocklife.best', best);
      const box = modal(`
        <p class="dim c">挑戰：${ch.title}</p>
        <h2 class="ending-title">${g.ok ? '挑戰成功' : '挑戰失敗'}</h2>
        <div class="end-stats">
          <div><label>你的報酬</label><b class="${U.dir(G.ret())}">${U.pct(G.ret(), 1)}</b></div>
          <div><label>同期台股大盤</label><b class="${U.dir(G.benchRet())}">${U.pct(G.benchRet(), 1)}</b></div>
          <div><label>目標</label><b>${g.text}</b></div>
          <div><label>最大回撤</label><b class="down">${U.pct(-G.S.acct.maxDD, 1)}</b></div>
          <div><label>最佳紀錄</label><b>${U.pct(best[ch.id].ret, 1)}</b></div>
          <div><label>交易次數</label><b>${G.S.acct.trades.length}</b></div>
        </div>
        ${G.S.mode === 'hidden' ? `<h4>真相揭曉</h4>${revealHTML()}` : ''}
        <div class="mdl-foot"><button class="btn ghost" id="ce-stay">留在盤面看看</button>
          <button class="btn" id="ce-retry">再挑戰一次</button><button class="btn primary" id="ce-title">回標題</button></div>`, 'wide ending');
      $('#ce-stay', box).onclick = () => { closeModal(); resolve(); };
      $('#ce-retry', box).onclick = async () => { closeModal(); resolve(); await G.newChallenge(ch.id, G.S.mode); };
      // 等對話佇列收尾（它會再存一次檔）之後才清掉挑戰欄位
      $('#ce-title', box).onclick = () => { resolve(); setTimeout(() => G.wipe('c'), 0); title(); };
    });
  }

  // ───────── 年度回顧 ─────────
  function yearReview(r) {
    return new Promise((resolve) => {
      const hid = G.S.mode === 'hidden';
      const note = !hid && SL.YEAR_NOTES[r.y];
      const usOn = G.S.life.unlock.us;
      const comment = { S: '傑出的一年。林總在年終會議上點名表揚你。', A: '表現亮眼，年終獎金加碼。', B: '穩穩的一年。', C: '不太理想，但還撐得住。', D: '難熬的一年。' }[r.grade];
      const box = modal(`
        <div class="end-head">
          <div class="grade g-${r.grade}">${r.grade}</div>
          <div><h3>${G.yearLabel(r.y)}回顧</h3>
            <p class="dim">${r.age} 歲　·　${r.title}　·　${comment}</p></div>
        </div>
        <div class="end-stats">
          <div><label>今年報酬</label><b class="${U.dir(r.ret)}">${U.pct(r.ret, 1)}</b></div>
          <div><label>台股大盤</label><b class="${U.dir(r.tw)}">${U.pct(r.tw, 1)}</b></div>
          ${usOn ? `<div><label>美股大盤</label><b class="${U.dir(r.us)}">${U.pct(r.us, 1)}</b></div>` : ''}
          ${r.etf != null ? `<div><label>只買 0050</label><b class="${U.dir(r.etf)}">${U.pct(r.etf, 1)}</b></div>` : ''}
          ${r.kai != null ? `<div><label>阿凱（追高殺低）</label><b class="${U.dir(r.kai)}">${U.pct(r.kai, 1)}</b></div>` : ''}
          <div><label>年終獎金</label><b class="${r.bonus ? 'up' : ''}">${r.bonus ? U.money(r.bonus) : '—'}</b></div>
          <div><label>股息 + 利息</label><b>${U.money((r.divs || 0) + (r.interest || 0))}</b></div>
          ${r.dtN ? `<div><label>當沖 ${r.dtN} 筆</label><b class="${U.dir(r.dtPnl)}">${U.money(r.dtPnl)}</b></div>` : ''}
          <div><label>帳戶淨值</label><b>${U.money(r.value)}</b></div>
          <div><label>身家</label><b>${U.money(r.wealth)}</b></div>
          <div><label>名聲</label><b>${r.rep}</b></div>
        </div>
        ${r.kai != null ? `<p class="small">${r.ret > r.kai
          ? `同學會上，你今年的績效贏了阿凱 ${U.pct(r.ret - r.kai, 0, false)}。${r.kai < -0.2 ? '他整晚都在喝悶酒。' : ''}`
          : `同學會上，阿凱拿手機給大家看他今年的對帳單：${U.pct(r.kai, 0)}。${r.kai > 0.5 ? '「追高殺低？我這叫動能投資！」' : ''}`}</p>` : ''}
        ${note ? `<h4>這一年</h4><p class="hist">${note}</p>` : ''}
        <div class="mdl-foot">
          <button class="btn ghost" id="yr-title">存檔並回標題</button>
          <button class="btn primary" id="yr-ok">迎接${G.yearLabel(r.y + 1)} ▸</button></div>`, 'wide');
      $('#yr-ok', box).onclick = () => { closeModal(); resolve(); };
      $('#yr-ok', box).focus();
      $('#yr-title', box).onclick = () => {
        // 排在後面還沒播的劇情，讀檔後要能重新觸發
        for (const ev of G.queue) if (ev?.id) delete G.S.fired[ev.id];
        G.busy = false; G.save(); title();
      };
    });
  }

  // ───────── 人生總覽（隨時可看；追上最新行情時也會出現） ─────────
  function summaryHTML() {
    const S = G.S, L = S.life;
    const yrs = L.years.map((r) => `<tr><td>${G.yearLabel(r.y)}</td><td class="c g-${r.grade}">${r.grade}</td>
      <td class="r ${U.dir(r.ret)}">${U.pct(r.ret, 1)}</td><td class="r ${U.dir(r.tw)}">${U.pct(r.tw, 1)}</td><td class="r">${U.money(r.wealth)}</td></tr>`).reverse().join('');
    const years = (new Date(G.date()) - new Date(G.date(G.i0))) / (365.25 * 864e5);
    return `
      <div class="end-stats">
        <div><label>身家</label><b>${U.money(G.wealth())}</b></div>
        <div><label>累計報酬</label><b class="${U.dir(G.ret())}">${U.pct(G.ret(), 0)}</b></div>
        <div><label>同期台股大盤</label><b class="${U.dir(G.benchRet())}">${U.pct(G.benchRet(), 0)}</b></div>
        <div><label>年化報酬</label><b class="${U.dir(G.ret())}">${years > 0.5 ? U.pct(Math.pow(1 + G.ret(), 1 / years) - 1, 1) : '—'}</b></div>
        <div><label>年齡</label><b>${G.age()} 歲</b></div>
        <div><label>職位</label><b>${G.career().title}</b></div>
        <div><label>名聲</label><b>${Math.round(L.rep)}</b></div>
        <div><label>領到股息</label><b>${U.money(S.acct.divs)}</b></div>
      </div>
      ${yrs ? `<table class="tbl"><thead><tr><th>年</th><th class="c">評等</th><th class="r">報酬</th><th class="r">大盤</th><th class="r">身家</th></tr></thead><tbody>${yrs}</tbody></table>` : ''}`;
  }

  // 每檔標的從開局（或上市）到今天的含息報酬
  function revealHTML() {
    const hid = G.S.mode === 'hidden';
    const rows = SL.UNIVERSE.filter((k) => G.M.listed(k, G.S.day)).map((k) => {
      const st = SL.STOCKS[k];
      const from = Math.max(G.i0, G.M.s(k).s);
      const r = G.M.ret(k, from, G.S.day);
      const since = G.M.s(k).s > G.i0 ? `（${G.data.dates[from].slice(0, 4)} 上市）` : '';
      return `<tr><td>${hid ? `<span class="dim">${st.alias} →</span> ` : ''}<b>${st.name}</b> <span class="dim">${st.code || k.split(':')[1]}${since}</span></td>
        <td class="r ${U.dir(r)}">${U.pct(r, 0)}</td></tr><tr class="sub"><td colspan="2">${SL.STOCK_STORY[k] || ''}</td></tr>`;
    }).join('');
    return `<table class="tbl reveal">${rows}</table>
      <p class="dim small">※ 個股報酬含除權息（股利再投入），從 2000 年 2 月或上市日起算；大盤為加權指數，不含股息。</p>`;
  }

  function overview() {
    const hid = G.S.mode === 'hidden';
    const box = modal(`<h3>人生總覽　<span class="dim small">${G.dateLabel()}</span></h3>
      ${summaryHTML()}
      ${hid ? '' : `<h4>這些股票從 2000 年到今天</h4>${revealHTML()}`}
      <div class="mdl-foot"><button class="btn primary" id="ov-x">關閉</button></div>`, 'wide');
    $('#ov-x', box).onclick = closeModal;
  }

  // 追上資料裡最新的一天：沒有結局，時間停在這裡，等行情更新
  function caughtUp() {
    return new Promise((resolve) => {
      const hid = G.S.mode === 'hidden';
      const box = modal(`
        <p class="dim c">追上最新行情</p>
        <h2 class="ending-title">人生還在繼續</h2>
        <div class="dlg-body outro">${[
          ['narr', `${G.dateLabel()}。這是行情資料裡最新的一天，再往後的事，還沒有發生。`],
          ['narr', '你想起二〇〇〇年的春天，號子裡一片紅，一個二十三歲的年輕人，口袋裡揣著媽媽的三十萬。'],
        ].map((l, n) => SL.Dialog.lineHTML(G, l, n)).join('')}</div>
        ${summaryHTML()}
        <h4>${hid ? '真相揭曉' : '這些股票從 2000 年到今天'}</h4>
        ${revealHTML()}
        <div class="gap">時間會停在這一天，你還是可以看盤、買賣、調整持股。<br>
          想繼續往下過：雙擊資料夾裡的 <b>更新行情.cmd</b>（或執行 <code>node tools/fetch-data.mjs</code> 再 <code>node tools/build-data.mjs</code>），
          重新整理頁面、按「繼續人生」，就會接著新的交易日走下去。</div>
        <div class="mdl-foot"><button class="btn primary" id="cu-ok">好</button></div>`, 'wide ending');
      $('#cu-ok', box).onclick = () => { closeModal(); resolve(); };
    });
  }

  // 盲測模式中途揭曉：之後改成史實模式
  function revealNow() {
    const box = modal(`<h3>揭曉真實身分</h3>
      <p>揭曉之後，這一局會改成史實模式：顯示真實公司名稱與日期，價格也會換回當年的實際報價（持股價值不變）。不能再改回來。</p>
      <div class="mdl-foot"><button class="btn ghost" id="rv-no">算了</button><button class="btn primary" id="rv-yes">揭曉</button></div>`, 'small');
    $('#rv-no', box).onclick = closeModal;
    $('#rv-yes', box).onclick = () => {
      // 縮放倍數拿掉：持股股數依比例換算，讓市值不變
      const S = G.S;
      for (const [key, p] of Object.entries(S.acct.pos)) {
        const k = S.scale[key] || 1;
        p.qty = Math.round(p.qty * k);
        if (p.stop) p.stop /= k;
        if (p.take) p.take /= k;
      }
      for (const [key, s] of Object.entries(S.acct.shorts || {})) s.qty = Math.round(s.qty * (S.scale[key] || 1));
      for (const o of S.acct.orders || []) { const k = S.scale[o.key] || 1; o.limit /= k; o.qty = Math.round(o.qty * k); }
      for (const t of S.acct.trades) { const k = S.scale[t.key] || 1; t.px /= k; t.qty = Math.round(t.qty * k); }
      S.scale = {};
      S.mode = 'history';
      G.M = new SL.Market(G.data, S.scale);
      G.log('揭曉了所有公司的真實身分');
      G.save();
      closeModal();
      G.emit('day');
      overview();
    };
  }

  // ───────── 選單 ─────────
  function menu() {
    const box = modal(`<h3>選單</h3>
      <div class="menu-list">
        <button class="btn" id="mn-resume">繼續遊戲</button>
        <button class="btn" id="mn-overview">人生總覽</button>
        <div class="menu-row">
          <button class="btn" id="mn-assets">🏠 資產</button>
          <button class="btn" id="mn-report">📊 成績單</button>
          <button class="btn" id="mn-ach">🏆 成就</button>
        </div>
        ${G.S.mode === 'hidden' ? '<button class="btn" id="mn-reveal">揭曉真實身分</button>' : ''}
        <button class="btn" id="mn-save">存檔</button>
        <button class="btn" id="mn-xfer">📦 搬移存檔（電腦 ↔ 手機）</button>
        <button class="btn" id="mn-help">玩法說明</button>
        <button class="btn" id="mn-color">切換漲跌顏色（目前：${document.body.classList.contains('us-color') ? '綠漲紅跌' : '紅漲綠跌'}）</button>
        ${fontPicker()}
        <button class="btn ghost" id="mn-title">存檔並回標題</button>
      </div>`, 'small');
    $('#mn-resume', box).onclick = closeModal;
    $('#mn-overview', box).onclick = overview;
    $('#mn-assets', box).onclick = () => SL.Panels.assets();
    $('#mn-report', box).onclick = () => SL.Panels.report();
    $('#mn-ach', box).onclick = () => SL.Panels.achievements();
    if ($('#mn-reveal', box)) $('#mn-reveal', box).onclick = revealNow;
    $('#mn-save', box).onclick = () => { G.save(); U.toast('已存檔'); closeModal(); };
    $('#mn-help', box).onclick = help;
    $('#mn-xfer', box).onclick = () => transfer(menu);
    $('#mn-color', box).onclick = () => {
      document.body.classList.toggle('us-color');
      U.store.set('stocklife.color', document.body.classList.contains('us-color') ? 'us' : 'tw');
      closeModal(); SL.HUD.renderAll();
    };
    $('#mn-title', box).onclick = () => { G.save(); title(); };
    bindFontPicker(box, () => SL.HUD.renderAll());
  }

  // ───────── 搬移存檔（電腦 ↔ 手機） ─────────
  // 存檔代碼 = "SL1:" + base64(gzip(JSON))；瀏覽器不支援壓縮時用 "SL0:" + base64(JSON)。下載的檔案內容就是這段代碼。
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function pack(S) {
    const json = JSON.stringify(S);
    if (window.CompressionStream) {
      const st = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
      return 'SL1:' + b64(new Uint8Array(await new Response(st).arrayBuffer()));
    }
    return 'SL0:' + b64(new TextEncoder().encode(json));
  }
  async function unpack(text) {
    text = (text || '').trim();
    if (text.startsWith('{')) return JSON.parse(text);
    const code = text.replace(/\s+/g, ''), tag = code.slice(0, 4), body = unb64(code.slice(4));
    if (tag === 'SL1:') {
      if (!window.DecompressionStream) throw new Error('這個瀏覽器太舊，不能讀壓縮過的存檔');
      const st = new Blob([body]).stream().pipeThrough(new DecompressionStream('gzip'));
      return JSON.parse(await new Response(st).text());
    }
    if (tag === 'SL0:') return JSON.parse(new TextDecoder().decode(body));
    throw new Error('看不懂這段代碼');
  }
  const slotName = (s) => (s === 'c' ? '挑戰欄位' : `欄位 ${s}`);
  function slotDesc(i) {
    const ch = i.challenge && SL.CHALLENGES.find((c) => c.id === i.challenge);
    return `${ch ? `挑戰：${ch.title}` : U.esc(i.name)}・${i.date || ''}${i.wealth ? `・身家 ${U.money(i.wealth)}` : ''}`;
  }

  function transfer(back) {
    if (SL.game.S) G.save();
    const have = ['1', '2', '3', 'c'].map((s) => ({ s, info: G.slotInfo(s) })).filter((x) => x.info);
    const box = modal(`<h3>搬移存檔</h3>
      <p class="dim small">存檔存在每台裝置自己的瀏覽器裡。要從電腦搬到手機（或反過來），先在這台匯出，再到另一台匯入。</p>
      <h4>匯出</h4>
      ${have.length ? have.map((x) => `<div class="xf-row"><span><b>${slotName(x.s)}</b><small>${slotDesc(x.info)}</small></span>
        <span class="xf-btns"><button class="btn sm" data-dl="${x.s}">下載檔案</button><button class="btn sm" data-cp="${x.s}">複製代碼</button>
        ${navigator.canShare ? `<button class="btn sm" data-sh="${x.s}">分享</button>` : ''}</span></div>`).join('')
        : '<p class="dim small">這台裝置還沒有存檔。</p>'}
      <textarea id="xf-out" class="xf-code hidden" readonly></textarea>
      <h4>匯入</h4>
      <div class="xf-in">
        <label class="btn sm">選擇存檔檔案<input type="file" id="xf-file" accept=".txt,.json,text/plain,application/json" hidden></label>
        <span class="dim small">或把代碼貼在下面</span>
      </div>
      <textarea id="xf-paste" class="xf-code" placeholder="貼上 SL1: 開頭的存檔代碼"></textarea>
      <div class="xf-in"><span class="dim small">匯入到</span>
        ${['1', '2', '3'].map((s) => `<label><input type="radio" name="xf-slot" value="${s}" ${s === '1' ? 'checked' : ''}> 欄位 ${s}${G.slotInfo(s) ? '<small class="warn">（有存檔）</small>' : ''}</label>`).join('')}</div>
      <p class="dim small">挑戰模式的存檔會自動放到挑戰欄位。</p>
      <div class="mdl-foot"><button class="btn ghost" id="xf-x">返回</button><button class="btn primary" id="xf-go">匯入</button></div>`, 'small');

    const out = $('#xf-out', box);
    const fname = (s) => { const i = G.slotInfo(s); return `股市風雲-${s === 'c' ? '挑戰' : '欄位' + s}-${(i?.date || '').replace(/-/g, '')}.txt`; };
    const codeOf = async (s) => pack(G.rawSlot(s));
    $$('[data-dl]', box).forEach((b) => (b.onclick = async () => {
      const code = await codeOf(b.dataset.dl);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([code], { type: 'text/plain' }));
      a.download = fname(b.dataset.dl);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      U.toast(`已下載 ${a.download}`, 'good');
    }));
    $$('[data-cp]', box).forEach((b) => (b.onclick = async () => {
      const code = await codeOf(b.dataset.cp);
      out.value = code; out.classList.remove('hidden');
      try { await navigator.clipboard.writeText(code); U.toast(`已複製存檔代碼（${U.int(code.length)} 字）。代碼很長，LINE 訊息放不下，建議貼到 Email 或記事本；用「下載檔案」或「分享」比較方便`, 'good'); }
      catch { out.select(); U.toast('沒辦法自動複製，請手動全選下面的代碼複製', 'bad'); }
    }));
    $$('[data-sh]', box).forEach((b) => (b.onclick = async () => {
      const code = await codeOf(b.dataset.sh);
      const file = new File([code], fname(b.dataset.sh), { type: 'text/plain' });
      try {
        if (navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: '股市風雲存檔' });
        else await navigator.share({ text: code, title: '股市風雲存檔' });
      } catch (e) { if (e.name !== 'AbortError') U.toast('分享失敗，改用下載或複製', 'bad'); }
    }));
    $('#xf-file', box).onchange = async (e) => {
      const f = e.target.files[0];
      if (f) { $('#xf-paste', box).value = await f.text(); U.toast(`已讀取 ${f.name}，按「匯入」`); }
    };
    $('#xf-x', box).onclick = () => (back ? back() : closeModal());
    $('#xf-go', box).onclick = async () => {
      let S;
      if (!$('#xf-paste', box).value.trim()) return U.toast('請先選擇存檔檔案，或貼上存檔代碼', 'bad');
      try { S = await unpack($('#xf-paste', box).value); }
      catch (e) { return U.toast(e.message?.startsWith('這個瀏覽器') ? e.message : '匯入失敗：代碼不完整或不是股市風雲的存檔，請重新複製一次', 'bad'); }
      if (!S || !S.acct || !S.life || !S.date) return U.toast('匯入失敗：這不是股市風雲的存檔', 'bad');
      const slot = S.challenge ? 'c' : box.querySelector('[name="xf-slot"]:checked').value;
      const old = G.slotInfo(slot);
      if (old && !window.confirm(`${slotName(slot)}已經有存檔（${old.name}・${old.date}），要覆蓋嗎？`)) return;
      if (SL.game.S && G.slot === slot) { SL.HUD.stopPlay?.(); SL.game.S = null; } // 正在玩的欄位被覆蓋：回到標題重新讀
      if (!G.putSlot(slot, S)) return U.toast('匯入失敗：瀏覽器儲存空間不足', 'bad');
      U.toast(`已匯入到${slotName(slot)}：${S.life.name}・${S.date}`, 'good');
      title();
    };
  }

  // 字體大小：小 / 中 / 大 / 特大（記在這台電腦的瀏覽器裡）
  function fontPicker() {
    return `<div class="font-pick"><span>字體大小</span>${SL.FONT_SIZES.map((f) =>
      `<button class="btn sm ${SL.fontScale === f.v ? 'primary' : 'ghost'}" data-fs="${f.v}">${f.name}</button>`).join('')}</div>`;
  }
  function bindFontPicker(box, after) {
    box.querySelectorAll('[data-fs]').forEach((b) => (b.onclick = () => {
      SL.setFontScale(+b.dataset.fs);
      box.querySelectorAll('[data-fs]').forEach((x) => { x.classList.toggle('primary', x === b); x.classList.toggle('ghost', x !== b); });
      after?.();
    }));
  }

  function help() {
    const box = modal(`<h3>玩法說明</h3>
      <div class="help">
        <p>你將以一個台灣人的身分，從 2000 年 2 月一路走到今天。每一根 K 棒都是當年<b>真實的歷史行情</b>，包含除權息。</p>
        <p>這個遊戲<b>沒有結局</b>：追上資料裡最新的一天後時間會停住（仍可交易）；執行資料夾裡的「更新行情.cmd」抓新的行情，人生就會跟著真實世界繼續往下走。</p>
        <h4>時間</h4>
        <p>時鐘走到<b>秒</b>，價格每秒跳動。每天先是台股盤（09:00～13:30），開通複委託後晚上還有美股盤。
          按「播放」（P）開始走、再按一次暫停；1 倍速就是現實 1 秒走 1 秒，旁邊的選單可以加速（10 倍、60 倍、300 倍…）。
          「+5分」（空白鍵，跳到下一個整 5 分鐘）、「收盤」（C）、「下一天」（D，快轉到明天開盤）、「一週」（W）、「一月」（M）。遇到劇情事件或年底結算會自動暫停。</p>
        <p class="dim">公開資料只有每天的開高低收，盤中走勢是模擬的：一定從真實開盤價出發、碰到真實的最高與最低、收在真實收盤價；漲停 / 跌停鎖死的那天，鎖住後就買不到 / 賣不掉。</p>
        <h4>交易</h4>
        <ul><li><b>市價</b>：用現在的價格立刻成交（要在那個市場的盤中）。<b>限價</b>：下一秒起觸到價格就成交，30 天有效，可在「持股」頁取消。</li>
          <li><b>當沖</b>（2014 年 1 月起；6 月起可以先賣後買）：用淨值兩倍的當沖額度交易，13:30 收盤前要沖掉。
            當天買又當天賣的部分證交稅 0.3%，2017 年 4 月起減半為 0.15%。收盤時現金不夠就是<b>違約交割</b>：股票被處分、罰 7% 違約金、名聲大跌；先賣沒買回會被強制回補。
            2014 年以前今天買的股票要明天才能賣，只能用融資買進＋融券賣出做「資券當沖」，收盤自動相抵。</li>
          <li>台股 1 張 = 1,000 股，手續費 0.1425%（最低 20 元），賣出證交稅 0.3%（ETF 0.1%）。</li>
          <li>美股要等你進投信、開通複委託後才能交易，依當天匯率換算，手續費 0.1%。美股不能融資融券。</li>
          <li><b>融資</b>：上市股自備四成、借六成（上櫃五成、五成），年利率 6.5%。<b>融券</b>：繳九成保證金放空，除息時要付股息。
            維持率跌破 130% 會收到追繳令：補錢，或被斷頭。</li>
          <li><b>定期定額</b>：每月固定金額自動買進，台股可買零股。0050 等 ETF 最適合。</li>
          <li>除息會把股利匯進現金，除權、分割會調整股數；股價本身就是當年的實際報價。閒置現金每月依當年定存利率生息。</li>
          <li>B 左邊按鈕、S 右邊按鈕、↑↓ 切換股票。解鎖後可設定停損 / 停利，以及請教陳老師（他看得準，但不是每次都對）。</li></ul>
        <h4>看盤</h4>
        <ul><li>「分時」看今天的盤中走勢（均價線、平盤線、每 5 分鐘的量）；K 線可切換日 / 週 / 月，今天那根會跟著盤中變動，副圖可看成交量、KD、MACD、RSI，也能開布林通道或疊一條比較線。</li>
          <li>「排行」頁有漲跌幅、成交值與族群熱度；點族群會在行情列表篩選。點股名旁的 ☆ 加入自選股。</li></ul>
        <h4>人生</h4>
        <ul><li>每月薪水會存進帳戶；職位越高存得越多。帳戶報酬用時間加權計算，薪水入金不算績效。</li>
          <li>每年年底結算：今年報酬與大盤比較，評等決定年終獎金與名聲。阿凱是典型的追高殺低：看到漲最多的股票隔天才追進去，賺一成就跑、賠一成半才停損，每年會跟你比。</li>
          <li>「資產」可以買賣房子和車子；每年也會有旅遊、健檢、女兒學費等開銷要決定。</li>
          <li><b>壓力</b>：虧損、回撤、槓桿會增加壓力，空手與休息會降低。爆表會出事。</li>
          <li>「成績單」分析你的交易習慣；「成就」記錄你的里程碑。選單裡的「人生總覽」隨時可以回顧走過的每一年。</li></ul>
        <h4>號子</h4>
        <ul><li><b>每月任務</b>：每個月三個小目標（打敗大盤、賺錢的當沖、抱緊不賣……），月底結算，完成一項拿一筆獎金和名聲，全部完成再加碼。</li>
          <li><b>明牌</b>：阿凱、菜市場阿姨、網路股神、投顧老師、同事阿哲會不定期報明牌或唱衰你的持股。每個人準不準每局都不一樣，十個交易日後揭曉，要自己看命中率判斷該信誰。跟同事的內線消息賺太多，可能會被調查局找上門。</li>
          <li><b>號子排行</b>：阿凱、存股的王媽媽、隔日沖的阿翔、技術派老李、抄底阿伯，用同樣的真實行情操作，每月公布排名；點他們的持股可以直接看那檔。</li>
          <li><b>生活事件</b>：統一發票、紅色炸彈、朋友借錢、詐騙群組、颱風假……不時會發生，每個選擇都會影響現金、壓力和人際。</li>
          <li>不想被打擾的話，「號子」分頁最下面可以分別關掉明牌、生活事件和月報。</li></ul>
        <h4>台指期</h4>
        <ul><li>在行情列表選「加權指數」，右邊的下單區就會變成台指期：可以買進做多或賣出放空。大台每點 200 元，2001 年 4 月起還有每點 50 元的小台。</li>
          <li>每口要押約契約價值 7% 的保證金，槓桿大約 14 倍。每天收盤結算損益；權益低於維持保證金（原始的 77%）會追繳，不補隔天開盤平倉；盤中風險指標跌破 25% 會直接被砍倉。</li>
          <li>每月第三個星期三結算，預設自動轉倉到下個月。以加權指數成交，不計期現貨價差。</li></ul>
        <h4>副業</h4>
        <ul><li><b>新股抽籤</b>：有新股要掛牌時可以申購（手續費 20 元、預扣一張的價款，沒中退款）。熱門的會跳通知，其他的看新聞或「副業」分頁。中籤的那張在掛牌日撥入帳戶。承銷價和中籤率是依首日行情推估的，越熱門越難抽。</li>
          <li><b>股東會紀念品</b>：每年 3 月公布今年各家的紀念品和最後過戶日，那天收盤時持有 1 股就能領，大約兩個半月後收到。分類集滿有獎勵，重複的可以賣給收購的阿伯。紀念品是遊戲設定，不是真實資料。</li>
          <li><b>代操</b>：名聲 50 以上、過完第一年後，親友會把錢交給你操作。客戶的錢跟著你帳戶每天的報酬漲跌，每月收管理費、年底收超額獲利分紅。虧太多或回檔太深客戶會解約，賠很多可能被告；私下代操也可能被檢舉。</li>
          <li><b>財經頻道</b>：開一個自己的頻道，在行情列表選好股票後到「副業」分頁喊單看多或看空，20 個交易日後用含息報酬結算：說中漲粉、說錯掉粉，一個月漲（跌）超過 15% 會爆紅。粉絲多了有廣告分潤和業配（有些業配會出事）；年初可以選擇曬去年的對帳單。粉絲 1 萬以上能開付費群，但沒有執照收費報明牌是違法的，人越多越容易被抓。</li>
          <li><b>借券出借</b>（2003 年 7 月起）：把抱著的台股整張借給想放空的人，自己定年費率：低一點容易借出、高一點可能要等。借出期間每天累計費用，券商抽 20%，還券時入帳；借方大約三個月會還，最長半年，也可以主動召回（3 個交易日）。借出中的股票照樣能賣，會自動召回；除權息照樣補給你，但最後過戶日借出中的股數領不到紀念品。融資買的股票不能出借。</li></ul>
        <h4>退休</h4>
        <ul><li><b>退休目標</b>：在「退休」分頁立下「幾歲前身家達到多少」的目標，會幫你算要達標每年需要多少報酬、照目前的速度幾歲會達標。達標時可以選擇提早退休（簡樸、舒適、享受三種生活費），也可以隨時自己決定退休。退休後沒有薪水和年終，每月從現金扣生活費；錢只夠撐 12 年時會提醒你，可以回去上班。</li>
          <li><b>女兒的帳戶</b>：有了女兒之後，可以幫她開戶，選擇買 0050、台積電或放定存，每月自動存或一次存入。每年贈與超過免稅額（2008 年以前 111 萬、2009 年起 220 萬、2022 年起 244 萬）的部分要繳 10% 贈與稅。過年的壓歲錢可以幫她存起來；她 13 歲以後可以讓她自己選股，有沒有教過她投資會差很多。</li></ul>
        <h4>挑戰模式與存檔</h4>
        <ul><li>標題畫面的「挑戰模式」從歷史切出七段行情，固定本金挑戰目標，會記錄最佳成績。</li>
          <li>人生有三個存檔欄位，挑戰另外一個欄位。</li></ul>
      </div>
      <div class="mdl-foot"><button class="btn primary" id="hp-x">知道了</button></div>`, 'wide');
    $('#hp-x', box).onclick = closeModal;
  }

  return { title, show, modal, closeModal, say, yearReview, caughtUp, challengeEnd, overview, menu, help, transfer, pack, unpack };
})();
