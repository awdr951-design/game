// 事件對話框：依序播放 G.queue 裡的事件
SL.Dialog = (() => {
  const U = SL.util, St = SL.Story;
  const $ = U.$;

  function avatar(who) {
    const c = SL.CHARS[who] || SL.CHARS.narr;
    const glyph = typeof c.glyph === 'function' ? c.glyph() : c.glyph;
    return `<div class="ava" style="background:${c.color}">${U.esc(glyph)}</div>`;
  }
  function lineHTML(G, [who, text], n) {
    const c = SL.CHARS[who] || SL.CHARS.narr;
    const nm = typeof c.name === 'function' ? c.name() : c.name;
    const body = St.text(G, text);
    const delay = `style="animation-delay:${n * 0.12}s"`;
    if (who === 'narr') return `<div class="ln narr" ${delay}>${body}</div>`;
    if (who === 'news') return `<div class="ln news" ${delay}><span class="tag">新聞</span>${body}</div>`;
    return `<div class="ln say ${who === 'me' ? 'me' : ''}" ${delay}>${avatar(who)}<div><div class="who">${U.esc(nm)}</div><div class="txt">${body}</div></div></div>`;
  }

  function show(G, ev) {
    return new Promise((resolve) => {
      const box = $('#dialog'), body = $('#dlg-body'), ch = $('#dlg-choices');
      $('#dlg-title').textContent = ev.title || '';
      const lines = St.lines(G, ev.lines);
      body.innerHTML = lines.map((l, n) => lineHTML(G, l, n)).join('');
      box.classList.remove('hidden');
      body.scrollTop = 0;
      if (ev.fx) St.apply(G, ev.fx);
      G.emit('stats');

      const finish = () => { box.classList.add('hidden'); resolve(); };
      const cont = (label = '繼續') => {
        ch.innerHTML = `<button class="btn primary">${label} ⏎</button>`;
        const b = ch.querySelector('button');
        b.onclick = finish;
        setTimeout(() => b.focus(), 50);
      };

      if (!ev.choices?.length) return cont();

      ch.innerHTML = '';
      ev.choices.forEach((c) => {
        const ok = !c.req || c.req(G);
        const b = document.createElement('button');
        b.className = 'btn choice';
        b.disabled = !ok;
        b.innerHTML = U.esc(St.text(G, c.t).replace(/<[^>]+>/g, '')) + (ok ? '' : `<small>（${U.esc(c.reqText || '條件不足')}）</small>`);
        b.onclick = () => {
          St.apply(G, c.fx);
          G.emit('stats');
          const reply = St.lines(G, c.reply);
          if (reply.length) {
            body.insertAdjacentHTML('beforeend', `<div class="ln pick">▸ ${St.text(G, c.t)}</div>` + reply.map((l, n) => lineHTML(G, l, n + 1)).join(''));
            body.scrollTop = body.scrollHeight;
          }
          if (c.next) { const nx = St.byId(c.next); if (nx) G.queue.unshift(nx); }
          if (reply.length) cont(); else finish();
        };
        ch.appendChild(b);
      });
    });
  }

  async function runQueue() {
    const G = SL.game;
    if (G.busy || !G.queue.length) return;
    G.busy = true;
    SL.HUD.stopPlay();
    while (G.queue.length) {
      const ev = G.queue.shift();
      if (!ev) continue;
      if (ev.review) { G.emit('day'); await SL.Screens.yearReview(ev.review); }
      else if (ev.caught) { G.emit('day'); await SL.Screens.caughtUp(); }
      else if (ev.challengeEnd) { G.emit('day'); await SL.Screens.challengeEnd(); }
      else await show(G, ev);
    }
    G.busy = false;
    G.save();
    G.emit('day');
  }

  return { runQueue, lineHTML };
})();
