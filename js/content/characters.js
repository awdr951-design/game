// 登場人物（頭像用一個字 + 顏色）
SL.CHARS = {
  me:    { name: () => SL.game?.S?.life.name || '我', glyph: () => (SL.game?.S?.life.name || '我').slice(-1), color: '#4f8cff' },
  narr:  { name: '', glyph: '', color: 'transparent' },
  news:  { name: '新聞快報', glyph: '報', color: '#9a6b2f' },
  chen:  { name: '陳老師', glyph: '陳', color: '#b5893a', role: '號子裡的老營業員，看過三次崩盤的老江湖' },
  kai:   { name: '阿凱', glyph: '凱', color: '#e0583c', role: '大學同學，永遠想一夜致富' },
  wen:   { name: '小雯', glyph: '雯', color: '#d66a9a', role: '大學學妹，後來的另一半' },
  mom:   { name: '媽媽', glyph: '媽', color: '#7aa36b', role: '在菜市場賣了二十年豆花' },
  lin:   { name: '林總', glyph: '林', color: '#6c6fc4', role: '投信總經理，精明現實的老闆' },
  aunt:  { name: '菜市場阿姨', glyph: '姨', color: '#c9783a' },
  coworker: { name: '同事阿哲', glyph: '哲', color: '#3f8f8a' },
  tip:   { name: '神秘來電', glyph: '？', color: '#555c66' },
  agent: { name: '調查局探員', glyph: '調', color: '#3b4a5a' },
};
