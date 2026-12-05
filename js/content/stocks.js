// 標的資料：史實模式顯示真名；盲測模式顯示虛構公司名，章末揭曉
// key 格式 = 市場:代號（與 data/chapters 相同）
SL.STOCKS = {
  // 大盤
  'TW:^TWII': { name: '台股加權指數', code: 'TAIEX', alias: '本地大盤', sector: '指數', index: true },
  'US:^GSPC': { name: '標普 500 指數', code: 'S&P500', alias: '海外大盤', sector: '指數', index: true },

  // ETF
  'TW:0050': { name: '元大台灣50', alias: '本地五十', sector: 'ETF', etf: true,
    desc: '追蹤台灣市值前 50 大公司，最多人存的 ETF。', hdesc: '追蹤本地市值前 50 大公司的指數基金。' },
  'TW:0056': { name: '元大高股息', alias: '本地高息', sector: 'ETF', etf: true,
    desc: '挑選預估殖利率高的 30 檔股票。', hdesc: '挑選高殖利率股票的指數基金。' },
  'TW:006208': { name: '富邦台50', alias: '本地五十（低費）', sector: 'ETF', etf: true,
    desc: '和 0050 追蹤同一個指數，管理費較低。', hdesc: '追蹤本地市值前 50 大公司，費用較低。' },
  'TW:00878': { name: '國泰永續高股息', alias: '永續高息', sector: 'ETF', etf: true,
    desc: '高股息加上 ESG 篩選，季配息。', hdesc: '高股息加永續篩選的指數基金，季配息。' },
  'US:SPY': { name: 'SPDR 標普 500 ETF', code: 'SPY', alias: '海外大盤基金', sector: 'ETF', etf: true,
    desc: '追蹤標普 500 指數，全世界最大的 ETF。', hdesc: '追蹤海外大盤的指數基金。' },
  'US:QQQ': { name: '那斯達克 100 ETF', code: 'QQQ', alias: '海外科技基金', sector: 'ETF', etf: true,
    desc: '追蹤那斯達克 100 大科技股。', hdesc: '追蹤海外科技大型股的指數基金。' },

  // 台股
  'TW:2388': { name: '威盛', alias: '穹芯科技', sector: 'IC 設計',
    desc: '電腦晶片組大廠，千禧年前後的台股股王。', hdesc: '做電腦晶片組的設計公司，市場人氣極旺。' },
  'TW:2330': { name: '台積電', alias: '磐石晶圓', sector: '晶圓代工',
    desc: '全球晶圓代工龍頭，台股權值第一。', hdesc: '晶圓代工龍頭，大盤權值最重的一檔。' },
  'TW:2303': { name: '聯電', alias: '雙子晶圓', sector: '晶圓代工',
    desc: '晶圓代工二哥，與台積電並稱晶圓雙雄。', hdesc: '晶圓代工第二大廠，股本龐大、散戶愛用。' },
  'TW:2317': { name: '鴻海', alias: '巨鼎精密', sector: '電子代工',
    desc: '全球最大電子代工廠。', hdesc: '全球最大的電子代工集團，以規模取勝。' },
  'TW:2357': { name: '華碩', alias: '雲峰電腦', sector: '主機板 / 電腦',
    desc: '主機板龍頭，千禧年時的績優高價股。', hdesc: '主機板與電腦品牌廠，高毛利的模範生。' },
  'TW:2002': { name: '中鋼', alias: '南嶺鋼鐵', sector: '鋼鐵',
    desc: '國營色彩濃厚的鋼鐵龍頭，存股族最愛。', hdesc: '老牌鋼鐵龍頭，穩定配息的傳產股。' },
  'TW:2603': { name: '長榮', alias: '遠帆海運', sector: '貨櫃航運',
    desc: '台灣最大貨櫃航運公司。', hdesc: '本地最大的貨櫃航運公司，景氣循環股。' },
  'TW:2409': { name: '友達', alias: '晶光面板', sector: '面板',
    desc: 'TFT-LCD 面板大廠，「慘業」之一。', hdesc: '液晶面板大廠，景氣好壞非常極端。' },
  'TW:2498': { name: '宏達電', alias: '曜石通訊', sector: '智慧型手機',
    desc: '智慧型手機先驅，曾以 1300 元登上股王。', hdesc: '智慧型手機品牌，創新能力備受讚譽。' },
  'TW:2882': { name: '國泰金', alias: '承恩金控', sector: '金融保險',
    desc: '以壽險為核心的金控龍頭。', hdesc: '以壽險為主的大型金控公司。' },
  'TW:3008': { name: '大立光', alias: '明鏡光學', sector: '光學鏡頭',
    desc: '手機鏡頭龍頭，長年股王。', hdesc: '手機鏡頭龍頭，股價高到一張要好幾百萬。' },
  'TW:2454': { name: '聯發科', alias: '海芯微電子', sector: 'IC 設計',
    desc: '手機晶片設計大廠。', hdesc: '手機晶片設計公司，從山寨機起家。' },
  'TW:2412': { name: '中華電', alias: '千里電信', sector: '電信',
    desc: '電信龍頭，標準的防禦型股票。', hdesc: '電信龍頭，股價牛皮但穩定配息。' },
  'TW:2327': { name: '國巨', alias: '微磁電子', sector: '被動元件',
    desc: '全球前三大被動元件廠。', hdesc: '電阻、電容等被動元件大廠，不起眼但無所不在。' },
  'TW:2492': { name: '華新科', alias: '新磁科技', sector: '被動元件',
    desc: '積層陶瓷電容（MLCC）廠。', hdesc: '專做積層陶瓷電容的二線廠。' },
  'TW:2609': { name: '陽明', alias: '赤洋海運', sector: '貨櫃航運',
    desc: '官股色彩的貨櫃航運公司，曾經瀕臨下市。', hdesc: '有官股背景的貨櫃航運商，體質一度很差。' },
  'TW:2615': { name: '萬海', alias: '碧灣航運', sector: '貨櫃航運',
    desc: '以亞洲航線為主的貨櫃航運公司。', hdesc: '主攻亞洲近洋航線的貨櫃航運商。' },
  'TW:2382': { name: '廣達', alias: '雲匯電腦', sector: '筆電 / 伺服器',
    desc: '筆電代工龍頭，轉型 AI 伺服器。', hdesc: '筆電代工大廠，也做伺服器。' },
  'TW:3231': { name: '緯創', alias: '衡星資通', sector: '電子代工 / 伺服器',
    desc: '電子代工廠，AI 伺服器供應鏈。', hdesc: '老牌電子代工廠，常被視為牛皮股。' },

  // 美股
  'US:C': { name: '花旗集團', code: 'C', alias: '大西洋銀行', sector: '銀行',
    desc: '美國最大銀行之一。', hdesc: '海外大型綜合銀行，分行遍布全球。' },
  'US:AIG': { name: 'AIG 美國國際集團', code: 'AIG', alias: '環宇保險', sector: '保險',
    desc: '全球最大保險集團之一，大量承作信用違約交換（CDS）。', hdesc: '全球最大保險集團之一，業務包羅萬象。' },
  'US:BAC': { name: '美國銀行', code: 'BAC', alias: '合眾銀行', sector: '銀行',
    desc: '美國零售銀行龍頭。', hdesc: '海外零售銀行龍頭，房貸業務龐大。' },
  'US:GS': { name: '高盛', code: 'GS', alias: '金冠投資銀行', sector: '投資銀行',
    desc: '華爾街頂尖投資銀行。', hdesc: '頂尖投資銀行，聰明錢的代名詞。' },
  'US:XOM': { name: '埃克森美孚', code: 'XOM', alias: '黑金石油', sector: '能源',
    desc: '全球最大石油公司之一。', hdesc: '超大型石油公司，景氣好壞都有現金流。' },
  'US:ZM': { name: 'Zoom', code: 'ZM', alias: '視界通訊', sector: '視訊軟體',
    desc: '視訊會議軟體，疫情受惠股。', hdesc: '剛上市不久的視訊會議軟體公司。' },
  'US:TSLA': { name: '特斯拉', code: 'TSLA', alias: '電馳汽車', sector: '電動車',
    desc: '電動車龍頭，散戶信仰股。', hdesc: '電動車新創，創辦人話題不斷，空頭很多。' },
  'US:AAL': { name: '美國航空', code: 'AAL', alias: '星條航空', sector: '航空',
    desc: '美國最大航空公司之一。', hdesc: '海外大型航空公司，負債不低。' },
  'US:GME': { name: 'GameStop', code: 'GME', alias: '遊戲角落', sector: '電玩零售',
    desc: '實體電玩零售商，2021 年迷因股軋空主角。', hdesc: '實體電玩零售連鎖店，被認為會被網路淘汰。' },
  'US:AMC': { name: 'AMC 院線', code: 'AMC', alias: '銀幕院線', sector: '電影院',
    desc: '全球最大連鎖電影院。', hdesc: '連鎖電影院，負債沉重。' },
  'US:NVDA': { name: '輝達', code: 'NVDA', alias: '綠芯運算', sector: 'GPU / AI 晶片',
    desc: 'GPU 霸主，AI 算力核心。', hdesc: '做繪圖晶片起家，近年在資料中心布局。' },
  'US:META': { name: 'Meta', code: 'META', alias: '萬象社群', sector: '社群平台',
    desc: '臉書母公司，押注元宇宙。', hdesc: '社群平台巨頭，正在燒大錢做新事業。' },
  'US:AMD': { name: '超微', code: 'AMD', alias: '紅芯半導體', sector: '處理器',
    desc: 'CPU / GPU 設計大廠。', hdesc: '處理器設計公司，近年市佔快速提升。' },
  'US:INTC': { name: '英特爾', code: 'INTC', alias: '藍核處理器', sector: '處理器',
    desc: '老牌 CPU 霸主，轉型晶圓代工。', hdesc: '老牌處理器霸主，正嘗試轉型。' },
  'US:SMCI': { name: '美超微', code: 'SMCI', alias: '超核伺服器', sector: '伺服器',
    desc: '伺服器廠，AI 伺服器飆股。', hdesc: '中型伺服器組裝廠，過去不太受注意。' },
};

// 顯示用：依模式回傳名稱
SL.stockName = (key, mode) => {
  const s = SL.STOCKS[key];
  if (!s) return key;
  return mode === 'hidden' ? s.alias : s.name;
};
SL.stockCode = (key, mode) => {
  const s = SL.STOCKS[key];
  if (!s) return '';
  if (mode === 'hidden') return key.startsWith('US:') ? '海外' : '本地';
  return s.code || key.split(':')[1];
};
