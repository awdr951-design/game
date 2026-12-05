// 行情資料：data/market.js 以 <script> 動態載入（雙擊 index.html 也能用），載入後解碼一次
window.GameData = {
  raw: null,
  decoded: null,
  register(d) { this.raw = d; },
  load() {
    if (this.decoded) return Promise.resolve(this.decoded);
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'data/market.js';
      s.onload = () => {
        if (!this.raw) return reject(new Error('行情資料格式錯誤'));
        this.decoded = this.decode(this.raw);
        this.raw = null;
        resolve(this.decoded);
      };
      s.onerror = () => reject(new Error('找不到行情資料（請先執行 node tools/build-data.mjs）'));
      document.head.appendChild(s);
    });
  },

  // 編碼見 tools/build-data.mjs：zigzag 變長整數字串，'.' = 休市
  // 收盤為「分」的差分、開高低為相對收盤的差、量為對數代碼；cum = 除權息調整係數的前綴乘積
  decode(raw) {
    const N = raw.dates.length;
    const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const VAL = new Int8Array(128).fill(-1);
    for (let k = 0; k < 64; k++) VAL[B64.charCodeAt(k)] = k;
    // 逐個讀出整數的讀取器
    const reader = (str) => {
      let p = 0;
      return {
        nul() { if (str.charCodeAt(p) === 46) { p++; return true; } return false; },
        next() {
          let u = 0, mul = 1, g;
          do { g = VAL[str.charCodeAt(p++)]; u += (g & 31) * mul; mul *= 32; } while (g & 32);
          return u % 2 ? -(u + 1) / 2 : u / 2;
        },
      };
    };
    const series = {};
    for (const [key, col] of Object.entries(raw.series)) {
      const c = new Float32Array(N).fill(NaN), o = new Float32Array(N).fill(NaN);
      const h = new Float32Array(N).fill(NaN), l = new Float32Array(N).fill(NaN), v = new Float32Array(N);
      const rc = reader(col.c), ro = reader(col.o), rh = reader(col.h), rl = reader(col.l), rv = reader(col.v);
      let last = 0;
      for (let i = col.s; i < N; i++) {
        if (rc.nul()) continue;
        last += rc.next();
        c[i] = last / 100; o[i] = (last + ro.next()) / 100; h[i] = (last + rh.next()) / 100; l[i] = (last + rl.next()) / 100;
        v[i] = (Math.pow(2, rv.next() / 8) - 1) * 1000;
      }
      const act = new Map();
      for (const [i, r, t] of raw.actions[key] || []) act.set(i, { r, t });
      const cum = new Float64Array(N);
      let f = 1;
      for (let i = 0; i < N; i++) { const a = act.get(i); if (a) f *= a.r; cum[i] = f; }
      series[key] = { s: col.s, ex: col.ex || null, c, o, h, l, v, cum, act };
    }
    return { dates: raw.dates, fx: raw.fx, series };
  },
};
