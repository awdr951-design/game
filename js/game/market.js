// 行情查詢
// 名目價 = 當天實際成交價（除權息當天會下修）。
// K 線、均線、漲跌幅、報酬率則用除權息調整後的價格，避免把除權缺口當成下跌。
SL.Market = class {
  constructor(data, scale) {
    this.d = data;
    this.dates = data.dates;
    this.N = data.dates.length;
    this.scale = scale || {};
  }
  s(key) { return this.d.series[key]; }
  k(key) { return this.scale[key] || 1; }
  listed(key, i) { const s = this.s(key); return !!s && i >= s.s; }
  has(key, i) { const s = this.s(key); return !!s && i >= s.s && !Number.isNaN(s.c[i]); }

  lastIdx(key, i) {
    const s = this.s(key);
    if (!s) return -1;
    while (i >= s.s && Number.isNaN(s.c[i])) i--;
    return i >= s.s ? i : -1;
  }
  // 名目收盤（休市就用最近一天）
  close(key, i) {
    const j = this.lastIdx(key, i);
    return j < 0 ? null : this.s(key).c[j] * this.k(key);
  }
  // 第 i 根 K 棒，換算到 ref 那天的價格基準
  bar(key, i, ref = i) {
    const s = this.s(key);
    if (!this.has(key, i)) return null;
    const f = (s.cum[ref] / s.cum[i]) * this.k(key);
    return { o: s.o[i] * f, h: s.h[i] * f, l: s.l[i] * f, c: s.c[i] * f, v: s.v[i] };
  }
  // 前一個交易日收盤（換算到 i 的基準，也就是除權息參考價）
  prevClose(key, i) {
    const s = this.s(key);
    const j = this.lastIdx(key, i);
    if (j < 0) return null;
    const p = this.lastIdx(key, j - 1);
    if (p < 0) return null;
    return s.c[p] * (s.cum[j] / s.cum[p]) * this.k(key);
  }
  change(key, i) {
    if (!this.has(key, i)) return 0;
    const p = this.prevClose(key, i);
    return p ? this.close(key, i) / p - 1 : 0;
  }
  // 含息報酬
  ret(key, i0, i1) {
    const s = this.s(key);
    const a = this.lastIdx(key, Math.max(i0, s?.s ?? 0)), b = this.lastIdx(key, i1);
    if (a < 0 || b < 0) return 0;
    return s.c[b] / (s.c[a] * (s.cum[b] / s.cum[a])) - 1;
  }
  // 第 i 天的 n 日均線，換算到 ref 那天的價格基準
  ma(key, i, n, ref = i) {
    const s = this.s(key);
    if (!s) return null;
    let sum = 0, cnt = 0;
    for (let j = i; j >= s.s && cnt < n; j--) {
      if (Number.isNaN(s.c[j])) continue;
      sum += s.c[j] * (s.cum[ref] / s.cum[j]); cnt++;
    }
    return cnt === n ? (sum / n) * this.k(key) : null;
  }
  action(key, i) { return this.s(key)?.act.get(i) || null; }
  // i 之後第 n 個交易日
  ahead(key, i, n) {
    const s = this.s(key);
    let cnt = 0, j = i;
    while (j < this.N - 1 && cnt < n) { j++; if (!Number.isNaN(s.c[j])) cnt++; }
    return j;
  }
};
