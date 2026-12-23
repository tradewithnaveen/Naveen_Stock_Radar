const fs = require('fs');
const path = require('path');
const axios = require('axios');

/**
 * NSE VCP Stock Screener Service (Daily Timeframe)
 *
 * Implements the exact 6-block, 17-condition Mark Minervini VCP Screener:
 *   1. LIQUIDITY:
 *      - Market Cap > ₹1,000 Cr
 *      - Average Daily Volume (1M / 21D) > 200,000
 *   2. TREND TEMPLATE:
 *      - Close > EMA(50), Close > EMA(150), Close > EMA(200)
 *      - EMA(50) > EMA(150), EMA(150) > EMA(200)
 *      - EMA(200) > EMA(200, 20 days ago)
 *      - One Year Return > 20%
 *      - Below 52W High % < 15%
 *   3. VOLATILITY CONTRACTION:
 *      - ATR(14) / Close < 0.05
 *      - ATR(14) < ATR(50)
 *   4. PROGRESSIVE RANGE CONTRACTION:
 *      - Range10 = (HH10 - LL10) / LL10
 *      - Range20 = (HH20 - LL20) / LL20
 *      - Range50 = (HH50 - LL50) / LL50
 *      - Range10 < Range20 AND Range20 < Range50
 *   5. VOLUME DRY-UP:
 *      - AvgVol(10) < AvgVol(20)
 *      - AvgVol(10) < AvgVol(50)
 *   6. PRICE TIGHTNESS:
 *      - 5 Day Range % < 5%
 *      - Close > EMA(20)
 */
class VcpScreenerService {
  constructor() {
    this.cacheFile = path.join(__dirname, '..', 'data', 'vcp_scan.json');
    this.lastResult = null;
    this.scanState = {
      isScanning: false,
      universe: 'NIFTY500',
      phase: 'IDLE',
      message: 'Ready to scan',
      processed: 0,
      total: 0,
      candidatesFound: 0,
      startedAt: null,
      error: null
    };

    this.yahooAuth = {
      cookies: '',
      crumb: '',
      fetchedAt: 0
    };

    this.client = axios.create({
      timeout: 10000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'application/json,text/csv,*/*'
      }
    });

    // Built-in fallback universe in case NSE CSV endpoint is temporarily unavailable
    this.FALLBACK_UNIVERSE = [
      'RELIANCE', 'TCS', 'HDFCBANK', 'BHARTIARTL', 'ICICIBANK', 'INFY', 'SBIN', 'LICI', 'ITC', 'HINDUNILVR',
      'LT', 'BAJFINANCE', 'HCLTECH', 'MARUTI', 'SUNPHARMA', 'ADANIENT', 'KOTAKBANK', 'TITAN', 'ONGC', 'TATAMOTORS',
      'NTPC', 'AXISBANK', 'DMART', 'ADANIPORTS', 'ULTRACEMCO', 'COALINDIA', 'BAJAJFINSV', 'ASIANPAINT', 'POWERGRID',
      'M&M', 'HAL', 'BEL', 'WIPRO', 'IOC', 'JSWSTEEL', 'TATASTEEL', 'BAJAJ-AUTO', 'TRENT', 'ZOMATO', 'SIEMENS',
      'DLF', 'VBL', 'JIOFIN', 'GRASIM', 'TECHM', 'INDIGO', 'PIDILITIND', 'SBILIFE', 'HDFCLIFE', 'HINDALCO',
      'LTIM', 'IRFC', 'PFC', 'RECLTD', 'GAIL', 'EICHERMOT', 'CIPLA', 'DRREDDY', 'DIVISLAB', 'APOLLOHOSP',
      'BPCL', 'TATAPOWER', 'BRITANNIA', 'ADANIPOWER', 'ADANIGREEN', 'ATGL', 'TVSMOTOR', 'CHOLAFIN', 'SHRIRAMFIN',
      'BAJAJHLDNG', 'HAVELLS', 'ABB', 'CGPOWER', 'TORNTPHARM', 'ZYDUSLIFE', 'LUPIN', 'AUROPHARMA', 'CUMMINSIND',
      'BHEL', 'DIXON', 'POLYCAB', 'PERSISTENT', 'COFORGE', 'KPITTECH', 'TATAELXSI', 'MPHASIS', 'NAUKRI', 'POLICYBZR',
      'MAXHEALTH', 'FORTIS', 'ALKEM', 'MANKIND', 'SOLARINDS', 'MAZDOCK', 'COCHINSHIP', 'RVNL', 'IRCTC', 'SUPREMEIND',
      'ASTRAL', 'APLAPOLLO', 'JINDALSTEL', 'NMDC', 'SAIL', 'HINDZINC', 'VEDL', 'MUTHOOTFIN', 'MANAPPURAM', 'FEDERALBNK',
      'IDFCFIRSTB', 'INDUSINDBK', 'PNB', 'BANKBARODA', 'CANBK', 'UNIONBANK', 'INDIANB', 'HDFCAMC', 'ICICIGI', 'ICICIPRULI',
      'SBICARD', 'BSE', 'CDSL', 'MCX', 'KFINTECH', 'CAMS', 'OFSS', 'LTTS', 'TATACOMM', 'BHARATFORG', 'ESCORTS',
      'ASHOKLEY', 'MOTHERSON', 'BOSCHLTD', 'MRF', 'BALKRISIND', 'CEATLTD', 'EXIDEIND', 'AMARAJABAT', 'PIIND', 'SRF',
      'DEEPAKNTR', 'NAVINFLUOR', 'AARTIIND', 'UPL', 'COROMANDEL', 'CHAMBLFERT', 'VOLTAS', 'BLUESTARCO', 'CROMPTON',
      'AMBER', 'KAYNES', 'SYRMA', 'KALYANKJIL', 'TITAN', 'PAGEIND', 'ABFRL', 'MANYAVAR', 'INDHOTEL', 'EIHOTEL',
      'CONCOR', 'TCI', 'OBEROIRLTY', 'GODREJPROP', 'PRESTIGE', 'LODHA', 'PHOENIXLTD', 'BRIGADE', 'SOBHA', 'NCC',
      'KEC', 'KALPATPOWR', 'THERMAX', 'SUZLON', 'JSWENERGY', 'NHPC', 'SJVN', 'TORNTPOWER', 'CESC', 'PETRONET'
    ].filter((v, i, arr) => arr.indexOf(v) === i).map(symbol => ({ symbol, name: symbol, industry: 'NSE Equity' }));

    this.UNIVERSE_URLS = {
      NIFTY500: 'https://nsearchives.nseindia.com/content/indices/ind_nifty500list.csv',
      NIFTY200: 'https://nsearchives.nseindia.com/content/indices/ind_nifty200list.csv',
      NIFTY100: 'https://nsearchives.nseindia.com/content/indices/ind_nifty100list.csv',
      NIFTY50: 'https://nsearchives.nseindia.com/content/indices/ind_nifty50list.csv'
    };

    this.loadFromDisk();
  }

  loadFromDisk() {
    try {
      if (fs.existsSync(this.cacheFile)) {
        const raw = fs.readFileSync(this.cacheFile, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.candidates)) {
          this.lastResult = parsed;
        }
      }
    } catch (err) {
      console.warn('[VCPScreener] Could not load disk cache:', err.message);
    }
  }

  saveToDisk(data) {
    try {
      fs.writeFileSync(this.cacheFile, JSON.stringify(data, null, 2), 'utf8');
    } catch (err) {
      console.warn('[VCPScreener] Could not save disk cache:', err.message);
    }
  }

  getStatus() {
    return { ...this.scanState };
  }

  getLastResult() {
    return this.lastResult;
  }

  // ==================== CSV & YAHOO DATA HELPERS ====================

  parseCsvLine(line) {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  }

  async fetchUniverse(universeKey = 'NIFTY500') {
    const key = this.UNIVERSE_URLS[universeKey] ? universeKey : 'NIFTY500';
    const url = this.UNIVERSE_URLS[key];

    try {
      const res = await this.client.get(url, { timeout: 10000 });
      const lines = String(res.data || '')
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(Boolean);

      if (lines.length < 10) {
        throw new Error('Unexpected NSE CSV response');
      }

      const headers = this.parseCsvLine(lines[0]).map(h => h.toLowerCase());
      const symIdx = headers.findIndex(h => h === 'symbol');
      const nameIdx = headers.findIndex(h => h.includes('company'));
      const indIdx = headers.findIndex(h => h.includes('industry'));
      const seriesIdx = headers.findIndex(h => h === 'series');

      const seen = new Set();
      const list = [];

      for (let i = 1; i < lines.length; i++) {
        const cols = this.parseCsvLine(lines[i]);
        const symbol = (cols[symIdx >= 0 ? symIdx : 2] || '').toUpperCase().trim();
        const series = seriesIdx >= 0 ? (cols[seriesIdx] || '').toUpperCase().trim() : 'EQ';
        if (!symbol || seen.has(symbol)) continue;
        if (series && series !== 'EQ' && series !== 'BE') continue;
        // Skip dummy symbols like DUMMY*
        if (symbol.startsWith('DUMMY')) continue;
        seen.add(symbol);
        list.push({
          symbol,
          name: cols[nameIdx >= 0 ? nameIdx : 0] || symbol,
          industry: cols[indIdx >= 0 ? indIdx : 1] || 'NSE Equity'
        });
      }

      if (list.length > 0) {
        console.log(`[VCPScreener] Loaded ${list.length} symbols from NSE ${key} CSV`);
        return { key, list, source: `NSE ${key} Official Index Constituents` };
      }
    } catch (err) {
      console.warn(`[VCPScreener] Could not load ${key} CSV (${err.message}), using built-in liquid NSE universe.`);
    }

    const fallback = key === 'NIFTY50' ? this.FALLBACK_UNIVERSE.slice(0, 50)
      : key === 'NIFTY100' ? this.FALLBACK_UNIVERSE.slice(0, 100)
        : this.FALLBACK_UNIVERSE;

    return { key, list: fallback, source: 'Built-in Liquid NSE Universe (Fallback)' };
  }

  async ensureYahooCrumb(force = false) {
    const now = Date.now();
    if (!force && this.yahooAuth.crumb && this.yahooAuth.cookies && (now - this.yahooAuth.fetchedAt) < 25 * 60 * 1000) {
      return this.yahooAuth;
    }

    const initRes = await this.client.get('https://fc.yahoo.com', {
      timeout: 8000,
      validateStatus: () => true
    });
    const setCookies = initRes.headers['set-cookie'] || [];
    const cookies = setCookies.map(c => c.split(';')[0]).join('; ');
    if (!cookies) throw new Error('Failed to initialize Yahoo session cookie');

    const crumbRes = await this.client.get('https://query1.finance.yahoo.com/v1/test/getcrumb', {
      timeout: 8000,
      headers: { Cookie: cookies }
    });
    const crumb = String(crumbRes.data || '').trim();
    if (!crumb || crumb.length < 3) throw new Error('Failed to fetch Yahoo crumb');

    this.yahooAuth = { cookies, crumb, fetchedAt: now };
    return this.yahooAuth;
  }

  /**
   * Batch fetches Yahoo Finance v7 quote data (Market Cap in INR, avg volume, name, 52W High).
   * Runs 50 symbols per request so 500 stocks take only 10 HTTP requests.
   */
  async fetchBatchQuotesWithMarketCap(symbols) {
    const map = new Map();
    if (!symbols || symbols.length === 0) return map;

    let auth;
    try {
      auth = await this.ensureYahooCrumb();
    } catch (err) {
      console.warn('[VCPScreener] Yahoo crumb unavailable:', err.message);
      return map;
    }

    const batchSize = 50;
    for (let i = 0; i < symbols.length; i += batchSize) {
      const chunk = symbols.slice(i, i + batchSize);
      const yahooSyms = chunk.map(s => `${s}.NS`).join(',');
      const url = `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(yahooSyms)}&crumb=${encodeURIComponent(auth.crumb)}`;

      try {
        const res = await this.client.get(url, {
          timeout: 12000,
          headers: { Cookie: auth.cookies }
        });
        const rows = res.data?.quoteResponse?.result || [];
        rows.forEach(row => {
          const clean = String(row.symbol || '').replace(/\.NS|\.BO$/i, '').toUpperCase();
          if (!clean) return;
          const marketCapINR = typeof row.marketCap === 'number' ? row.marketCap : null;
          const marketCapCr = marketCapINR !== null ? Number((marketCapINR / 1e7).toFixed(2)) : null;
          map.set(clean, {
            symbol: clean,
            name: row.longName || row.shortName || clean,
            marketCapINR,
            marketCapCr,
            regularMarketPrice: typeof row.regularMarketPrice === 'number' ? row.regularMarketPrice : null,
            regularMarketVolume: typeof row.regularMarketVolume === 'number' ? row.regularMarketVolume : null,
            averageDailyVolume3Month: typeof row.averageDailyVolume3Month === 'number' ? row.averageDailyVolume3Month : null,
            averageDailyVolume10Day: typeof row.averageDailyVolume10Day === 'number' ? row.averageDailyVolume10Day : null,
            fiftyTwoWeekHigh: typeof row.fiftyTwoWeekHigh === 'number' ? row.fiftyTwoWeekHigh : null,
            fiftyTwoWeekLow: typeof row.fiftyTwoWeekLow === 'number' ? row.fiftyTwoWeekLow : null,
            currency: row.currency || 'INR'
          });
        });
      } catch (err) {
        if (err.response?.status === 401 && i === 0) {
          // Retry once with fresh crumb
          try {
            auth = await this.ensureYahooCrumb(true);
            i -= batchSize;
            continue;
          } catch (_) {
            break;
          }
        }
        console.warn(`[VCPScreener] Batch quote failed (${chunk[0]}..):`, err.message);
      }
    }

    return map;
  }

  /**
   * Fetches 2 years of daily OHLCV candles from Yahoo Finance v8 chart API.
   * 2y (~495 trading days) ensures EMA(200), EMA(200, 20 days ago), ATR(50),
   * and 1-year return (252 trading days) are all cleanly warmed up.
   */
  async fetchDailyCandles(symbol) {
    const clean = symbol.toUpperCase().replace(/\.NS|\.BO$/i, '').trim();
    const formatted = `${clean}.NS`;
    const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(formatted)}?range=2y&interval=1d`;

    try {
      const res = await this.client.get(url, { timeout: 10000 });
      const result = res.data?.chart?.result?.[0];
      if (!result || !result.timestamp) return { candles: [], meta: null };

      const timestamps = result.timestamp;
      const quote = result.indicators?.quote?.[0] || {};
      const candles = [];

      for (let i = 0; i < timestamps.length; i++) {
        const o = quote.open?.[i];
        const h = quote.high?.[i];
        const l = quote.low?.[i];
        const c = quote.close?.[i];
        const v = quote.volume?.[i];

        if (o == null || h == null || l == null || c == null || h <= 0 || l <= 0 || c <= 0) {
          continue;
        }

        candles.push({
          time: new Date(timestamps[i] * 1000).toISOString().split('T')[0],
          open: Number(o),
          high: Number(h),
          low: Number(l),
          close: Number(c),
          volume: typeof v === 'number' && v >= 0 ? v : 0
        });
      }

      return { candles, meta: result.meta || null };
    } catch (err) {
      return { candles: [], meta: null };
    }
  }

  // ==================== TECHNICAL INDICATOR MATH ====================

  calculateEMASeries(values, period) {
    if (!values || values.length < period) return [];
    const series = new Array(values.length).fill(null);
    const k = 2 / (period + 1);
    let sum = 0;
    for (let i = 0; i < period; i++) sum += values[i];
    let ema = sum / period;
    series[period - 1] = ema;

    for (let i = period; i < values.length; i++) {
      ema = (values[i] * k) + (ema * (1 - k));
      series[i] = ema;
    }
    return series;
  }

  /**
   * Wilder's ATR series (standard TradingView / Chartink ATR)
   */
  calculateATRSeries(candles, period) {
    if (!candles || candles.length < period + 1) return [];
    const trs = new Array(candles.length).fill(null);
    trs[0] = candles[0].high - candles[0].low;

    for (let i = 1; i < candles.length; i++) {
      const h = candles[i].high;
      const l = candles[i].low;
      const prevC = candles[i - 1].close;
      trs[i] = Math.max(h - l, Math.abs(h - prevC), Math.abs(l - prevC));
    }

    const atrSeries = new Array(candles.length).fill(null);
    let sum = 0;
    for (let i = 1; i <= period; i++) sum += trs[i];
    let atr = sum / period;
    atrSeries[period] = atr;

    for (let i = period + 1; i < candles.length; i++) {
      atr = ((atr * (period - 1)) + trs[i]) / period;
      atrSeries[i] = atr;
    }
    return atrSeries;
  }

  avg(arr) {
    if (!arr || arr.length === 0) return null;
    return arr.reduce((a, b) => a + b, 0) / arr.length;
  }

  rangeFraction(candles, lookback) {
    const slice = candles.slice(-lookback);
    if (slice.length < lookback) return null;
    let highest = -Infinity;
    let lowest = Infinity;
    for (const c of slice) {
      if (c.high > highest) highest = c.high;
      if (c.low < lowest) lowest = c.low;
    }
    if (lowest <= 0 || highest < lowest) return null;
    return (highest - lowest) / lowest;
  }

  /**
   * Evaluates one stock against ALL 17 exact conditions of the NSE VCP Screener.
   */
  evaluateCandles(symbol, meta, candles, quoteInfo = null) {
    const total = candles ? candles.length : 0;
    if (total < 225) {
      return null;
    }

    const lastIdx = total - 1;
    const latest = candles[lastIdx];
    const close = latest.close;
    const closes = candles.map(c => c.close);
    const volumes = candles.map(c => c.volume);

    // Market Cap (in ₹ Crores)
    const marketCapCr = quoteInfo?.marketCapCr ?? null;

    // Average Daily Volume (1M = 21 trading days)
    const avgVol10 = this.avg(volumes.slice(-10));
    const avgVol20 = this.avg(volumes.slice(-20));
    const avgVol1M = this.avg(volumes.slice(-21));
    const avgVol50 = this.avg(volumes.slice(-50));

    // EMAs
    const ema20Series = this.calculateEMASeries(closes, 20);
    const ema50Series = this.calculateEMASeries(closes, 50);
    const ema150Series = this.calculateEMASeries(closes, 150);
    const ema200Series = this.calculateEMASeries(closes, 200);

    const ema20 = ema20Series[lastIdx];
    const ema50 = ema50Series[lastIdx];
    const ema150 = ema150Series[lastIdx];
    const ema200 = ema200Series[lastIdx];
    const ema200Ago20 = ema200Series[lastIdx - 20];

    if (ema20 == null || ema50 == null || ema150 == null || ema200 == null || ema200Ago20 == null) {
      return null;
    }

    // One Year Return (252 trading days ago, fallback to oldest available if 225..252 bars)
    const lookback1Y = Math.min(252, lastIdx);
    const close1YAgo = candles[lastIdx - lookback1Y].close;
    const oneYearReturnPct = close1YAgo > 0 ? ((close - close1YAgo) / close1YAgo) * 100 : null;

    // 52W High (highest high over last 252 trading days, cross-checked with quote meta)
    const slice52W = candles.slice(-Math.min(252, total));
    let high52W = Math.max(...slice52W.map(c => c.high));
    if (quoteInfo?.fiftyTwoWeekHigh && quoteInfo.fiftyTwoWeekHigh > high52W) {
      high52W = quoteInfo.fiftyTwoWeekHigh;
    }
    const below52WHighPct = high52W > 0 ? ((high52W - close) / high52W) * 100 : null;

    // ATR(14) and ATR(50)
    const atr14Series = this.calculateATRSeries(candles, 14);
    const atr50Series = this.calculateATRSeries(candles, 50);
    const atr14 = atr14Series[lastIdx];
    const atr50 = atr50Series[lastIdx];
    if (atr14 == null || atr50 == null) return null;

    const atr14CloseRatio = close > 0 ? atr14 / close : null;

    // Progressive Range Contraction
    const range10 = this.rangeFraction(candles, 10);
    const range20 = this.rangeFraction(candles, 20);
    const range50 = this.rangeFraction(candles, 50);
    const range5 = this.rangeFraction(candles, 5);
    const range5Pct = range5 !== null ? range5 * 100 : null;

    if (range10 == null || range20 == null || range50 == null || range5Pct == null) return null;

    // Recent swing pivot (Highest High of last 10 sessions) & tight stop (Lowest Low of last 10 sessions)
    const last10 = candles.slice(-10);
    const pivotHigh = Math.max(...last10.map(c => c.high));
    const contractionLow = Math.min(...last10.map(c => c.low));
    const distanceToPivotPct = close > 0 ? ((pivotHigh - close) / close) * 100 : 0;
    const stopLossPrice = Number((contractionLow * 0.992).toFixed(2));
    const riskPct = pivotHigh > 0 ? Number((((pivotHigh - stopLossPrice) / pivotHigh) * 100).toFixed(2)) : 0;

    // ==================== EXACT 17 CONDITIONS ====================
    const checks = [
      // 1. LIQUIDITY
      {
        group: 'LIQUIDITY',
        id: 'marketCap',
        label: 'Market Cap > ₹1,000 Cr',
        actual: marketCapCr !== null ? `₹${Math.round(marketCapCr).toLocaleString('en-IN')} Cr` : 'N/A',
        pass: marketCapCr !== null && marketCapCr > 1000
      },
      {
        group: 'LIQUIDITY',
        id: 'avgVol1M',
        label: 'Avg Daily Volume (1M) > 200,000',
        actual: Math.round(avgVol1M).toLocaleString('en-IN'),
        pass: avgVol1M > 200000
      },
      // 2. TREND TEMPLATE
      {
        group: 'TREND TEMPLATE',
        id: 'closeGtEma50',
        label: 'Close > EMA(50)',
        actual: `₹${close.toFixed(2)} vs ₹${ema50.toFixed(2)}`,
        pass: close > ema50
      },
      {
        group: 'TREND TEMPLATE',
        id: 'closeGtEma150',
        label: 'Close > EMA(150)',
        actual: `₹${close.toFixed(2)} vs ₹${ema150.toFixed(2)}`,
        pass: close > ema150
      },
      {
        group: 'TREND TEMPLATE',
        id: 'closeGtEma200',
        label: 'Close > EMA(200)',
        actual: `₹${close.toFixed(2)} vs ₹${ema200.toFixed(2)}`,
        pass: close > ema200
      },
      {
        group: 'TREND TEMPLATE',
        id: 'ema50GtEma150',
        label: 'EMA(50) > EMA(150)',
        actual: `₹${ema50.toFixed(2)} vs ₹${ema150.toFixed(2)}`,
        pass: ema50 > ema150
      },
      {
        group: 'TREND TEMPLATE',
        id: 'ema150GtEma200',
        label: 'EMA(150) > EMA(200)',
        actual: `₹${ema150.toFixed(2)} vs ₹${ema200.toFixed(2)}`,
        pass: ema150 > ema200
      },
      {
        group: 'TREND TEMPLATE',
        id: 'ema200Rising',
        label: 'EMA(200) > EMA(200, 20d ago)',
        actual: `₹${ema200.toFixed(2)} vs ₹${ema200Ago20.toFixed(2)}`,
        pass: ema200 > ema200Ago20
      },
      {
        group: 'TREND TEMPLATE',
        id: 'oneYearReturn',
        label: 'One Year Return > 20%',
        actual: `${oneYearReturnPct !== null ? (oneYearReturnPct >= 0 ? '+' : '') + oneYearReturnPct.toFixed(2) : 'N/A'}%`,
        pass: oneYearReturnPct !== null && oneYearReturnPct > 20
      },
      {
        group: 'TREND TEMPLATE',
        id: 'below52WHigh',
        label: 'Below 52W High % < 15%',
        actual: `${below52WHighPct !== null ? below52WHighPct.toFixed(2) : 'N/A'}%`,
        pass: below52WHighPct !== null && below52WHighPct < 15
      },
      // 3. VOLATILITY CONTRACTION
      {
        group: 'VOLATILITY CONTRACTION',
        id: 'atr14Ratio',
        label: 'ATR(14) / Close < 0.05',
        actual: atr14CloseRatio.toFixed(4),
        pass: atr14CloseRatio < 0.05
      },
      {
        group: 'VOLATILITY CONTRACTION',
        id: 'atr14LtAtr50',
        label: 'ATR(14) < ATR(50)',
        actual: `${atr14.toFixed(2)} vs ${atr50.toFixed(2)}`,
        pass: atr14 < atr50
      },
      // 4. PROGRESSIVE RANGE CONTRACTION
      {
        group: 'PROGRESSIVE RANGE CONTRACTION',
        id: 'range10Lt20',
        label: 'Range10 < Range20',
        actual: `${(range10 * 100).toFixed(2)}% vs ${(range20 * 100).toFixed(2)}%`,
        pass: range10 < range20
      },
      {
        group: 'PROGRESSIVE RANGE CONTRACTION',
        id: 'range20Lt50',
        label: 'Range20 < Range50',
        actual: `${(range20 * 100).toFixed(2)}% vs ${(range50 * 100).toFixed(2)}%`,
        pass: range20 < range50
      },
      // 5. VOLUME DRY-UP
      {
        group: 'VOLUME DRY-UP',
        id: 'avgVol10Lt20',
        label: 'Avg Volume(10) < Avg Volume(20)',
        actual: `${Math.round(avgVol10).toLocaleString('en-IN')} vs ${Math.round(avgVol20).toLocaleString('en-IN')}`,
        pass: avgVol10 < avgVol20
      },
      {
        group: 'VOLUME DRY-UP',
        id: 'avgVol10Lt50',
        label: 'Avg Volume(10) < Avg Volume(50)',
        actual: `${Math.round(avgVol10).toLocaleString('en-IN')} vs ${Math.round(avgVol50).toLocaleString('en-IN')}`,
        pass: avgVol10 < avgVol50
      },
      // 6. PRICE TIGHTNESS
      {
        group: 'PRICE TIGHTNESS',
        id: 'range5Pct',
        label: '5 Day Range % < 5%',
        actual: `${range5Pct.toFixed(2)}%`,
        pass: range5Pct < 5
      },
      {
        group: 'PRICE TIGHTNESS',
        id: 'closeGtEma20',
        label: 'Close > EMA(20)',
        actual: `₹${close.toFixed(2)} vs ₹${ema20.toFixed(2)}`,
        pass: close > ema20
      }
    ];

    const totalChecks = checks.length; // 18 exact boolean assertions
    const passedChecks = checks.filter(c => c.pass).length;
    const failedChecks = checks.filter(c => !c.pass);
    const qualifies = passedChecks === totalChecks;

    // Tightness / Contraction quality score for sorting candidates
    const contractionDepthRatio = range50 > 0 ? Number((range10 / range50).toFixed(2)) : 1;
    const volDryUpRatio = avgVol50 > 0 ? Number((avgVol10 / avgVol50).toFixed(2)) : 1;
    const prevClose = total >= 2 ? candles[lastIdx - 1].close : close;
    const dayChangePct = prevClose > 0 ? Number((((close - prevClose) / prevClose) * 100).toFixed(2)) : 0;

    return {
      symbol,
      name: quoteInfo?.name || meta?.name || symbol,
      industry: meta?.industry || 'NSE Equity',
      asOfDate: latest.time,
      qualifies,
      passedChecks,
      totalChecks,
      failedLabels: failedChecks.map(f => f.label),
      checks,
      metrics: {
        close: Number(close.toFixed(2)),
        dayChangePct,
        marketCapCr: marketCapCr !== null ? Math.round(marketCapCr) : null,
        avgVol1M: Math.round(avgVol1M),
        avgVol10: Math.round(avgVol10),
        avgVol20: Math.round(avgVol20),
        avgVol50: Math.round(avgVol50),
        volDryUpRatio,
        ema20: Number(ema20.toFixed(2)),
        ema50: Number(ema50.toFixed(2)),
        ema150: Number(ema150.toFixed(2)),
        ema200: Number(ema200.toFixed(2)),
        ema200Ago20: Number(ema200Ago20.toFixed(2)),
        oneYearReturnPct: oneYearReturnPct !== null ? Number(oneYearReturnPct.toFixed(2)) : null,
        high52W: Number(high52W.toFixed(2)),
        below52WHighPct: below52WHighPct !== null ? Number(below52WHighPct.toFixed(2)) : null,
        atr14: Number(atr14.toFixed(2)),
        atr50: Number(atr50.toFixed(2)),
        atr14ClosePct: Number((atr14CloseRatio * 100).toFixed(2)),
        atr14CloseRatio: Number(atr14CloseRatio.toFixed(4)),
        range5Pct: Number(range5Pct.toFixed(2)),
        range10Pct: Number((range10 * 100).toFixed(2)),
        range20Pct: Number((range20 * 100).toFixed(2)),
        range50Pct: Number((range50 * 100).toFixed(2)),
        contractionDepthRatio
      },
      levels: {
        pivotHigh: Number(pivotHigh.toFixed(2)),
        distanceToPivotPct: Number(distanceToPivotPct.toFixed(2)),
        contractionLow: Number(contractionLow.toFixed(2)),
        suggestedStopLoss: stopLossPrice,
        riskPct
      }
    };
  }

  // ==================== CONCURRENCY RUNNER ====================

  async mapWithConcurrency(items, concurrency, fn) {
    const results = new Array(items.length);
    let idx = 0;

    async function worker() {
      while (idx < items.length) {
        const current = idx++;
        try {
          results[current] = await fn(items[current], current);
        } catch (err) {
          results[current] = null;
        }
      }
    }

    const workers = [];
    const count = Math.min(concurrency, items.length);
    for (let i = 0; i < count; i++) workers.push(worker());
    await Promise.all(workers);
    return results;
  }

  // ==================== MAIN SCAN ORCHESTRATOR ====================

  startScan(universeKey = 'NIFTY500') {
    if (this.scanState.isScanning) {
      return { started: false, status: this.getStatus(), message: 'A VCP scan is already running.' };
    }

    const normalized = this.UNIVERSE_URLS[universeKey] ? universeKey : 'NIFTY500';
    this.scanState = {
      isScanning: true,
      universe: normalized,
      phase: 'UNIVERSE',
      message: `Loading ${normalized} stock list from NSE...`,
      processed: 0,
      total: 0,
      candidatesFound: 0,
      startedAt: new Date().toISOString(),
      error: null
    };

    // Fire and forget async scan so UI polls live progress smoothly
    this._runScan(normalized).catch(err => {
      console.error('[VCPScreener] Fatal scan error:', err.message);
      this.scanState.isScanning = false;
      this.scanState.phase = 'ERROR';
      this.scanState.error = err.message;
      this.scanState.message = `Scan failed: ${err.message}`;
    });

    return { started: true, status: this.getStatus() };
  }

  async _runScan(universeKey) {
    const startedMs = Date.now();
    const { key, list, source } = await this.fetchUniverse(universeKey);

    this.scanState.phase = 'QUOTES';
    this.scanState.total = list.length;
    this.scanState.message = `Fetching live Market Cap & 52W High for ${list.length} NSE stocks...`;

    const symbols = list.map(item => item.symbol);
    const quoteMap = await this.fetchBatchQuotesWithMarketCap(symbols);

    // Pre-filter out stocks that definitely fail Market Cap > ₹1,000 Cr (saves HTTP calls)
    const eligible = [];
    let skippedLowMcap = 0;
    for (const item of list) {
      const q = quoteMap.get(item.symbol);
      if (q && q.marketCapCr !== null && q.marketCapCr <= 1000) {
        skippedLowMcap++;
        continue;
      }
      eligible.push(item);
    }

    this.scanState.phase = 'CANDLES';
    this.scanState.total = eligible.length;
    this.scanState.processed = 0;
    this.scanState.message = `Evaluating all 18 VCP conditions on ${eligible.length} stocks (Market Cap > ₹1,000 Cr)...`;

    const candidates = [];
    const nearMisses = [];
    let evaluatedCount = 0;
    let insufficientDataCount = 0;

    await this.mapWithConcurrency(eligible, 12, async (item) => {
      try {
        const { candles } = await this.fetchDailyCandles(item.symbol);
        if (!candles || candles.length < 225) {
          insufficientDataCount++;
        } else {
          const quoteInfo = quoteMap.get(item.symbol) || null;
          const result = this.evaluateCandles(item.symbol, item, candles, quoteInfo);
          if (result) {
            evaluatedCount++;
            if (result.qualifies) {
              candidates.push(result);
            } else if (result.passedChecks >= result.totalChecks - 2) {
              nearMisses.push(result);
            }
          } else {
            insufficientDataCount++;
          }
        }
      } catch (err) {
        insufficientDataCount++;
      } finally {
        this.scanState.processed++;
        this.scanState.candidatesFound = candidates.length;
        if (this.scanState.processed % 15 === 0 || this.scanState.processed === eligible.length) {
          this.scanState.message = `Scanning ${this.scanState.processed} / ${eligible.length} stocks • ${candidates.length} VCP matches`;
        }
      }
    });

    // Sort strict candidates by tightest 5-day range % then closest to pivot high
    candidates.sort((a, b) => {
      if (a.metrics.range5Pct !== b.metrics.range5Pct) {
        return a.metrics.range5Pct - b.metrics.range5Pct;
      }
      return a.metrics.contractionDepthRatio - b.metrics.contractionDepthRatio;
    });

    // Sort near misses by passedChecks DESC, then tightest 5-day range %
    nearMisses.sort((a, b) => {
      if (b.passedChecks !== a.passedChecks) return b.passedChecks - a.passedChecks;
      return a.metrics.range5Pct - b.metrics.range5Pct;
    });

    const elapsedSec = Number(((Date.now() - startedMs) / 1000).toFixed(1));
    const latestAsOfDate = candidates[0]?.asOfDate || nearMisses[0]?.asOfDate || null;

    const payload = {
      scanTime: new Date().toISOString(),
      asOfDate: latestAsOfDate,
      universe: key,
      universeSource: source,
      elapsedSec,
      stats: {
        totalUniverse: list.length,
        skippedLowMcap,
        evaluated: evaluatedCount,
        insufficientData: insufficientDataCount,
        candidatesCount: candidates.length,
        nearMissesCount: nearMisses.length
      },
      candidates,
      nearMisses: nearMisses.slice(0, 60) // Cap near-miss list for fast payload
    };

    this.lastResult = payload;
    this.saveToDisk(payload);

    this.scanState = {
      isScanning: false,
      universe: key,
      phase: 'DONE',
      message: `Scan complete in ${elapsedSec}s: ${candidates.length} exact VCP candidates (${nearMisses.length} near misses).`,
      processed: eligible.length,
      total: eligible.length,
      candidatesFound: candidates.length,
      startedAt: this.scanState.startedAt,
      finishedAt: new Date().toISOString(),
      error: null
    };

    console.log(`[VCPScreener] ✅ Done (${key}) in ${elapsedSec}s | Evaluated: ${evaluatedCount} | Candidates: ${candidates.length} | Near Misses: ${nearMisses.length}`);
    return payload;
  }

  /**
   * Check ANY single NSE symbol against all 18 VCP conditions.
   */
  async checkSingleStock(symbol) {
    const clean = (symbol || '').toUpperCase().replace(/\.NS|\.BO$/i, '').trim();
    if (!clean) throw new Error('Stock symbol is required');

    const [quoteMap, candlePack] = await Promise.all([
      this.fetchBatchQuotesWithMarketCap([clean]),
      this.fetchDailyCandles(clean)
    ]);

    if (!candlePack.candles || candlePack.candles.length < 225) {
      throw new Error(`Insufficient daily history for ${clean} (need at least 225 daily bars for EMA 200 & 1Y return).`);
    }

    const quoteInfo = quoteMap.get(clean) || null;
    const evaluation = this.evaluateCandles(clean, { name: quoteInfo?.name || clean, industry: 'NSE Equity' }, candlePack.candles, quoteInfo);
    if (!evaluation) {
      throw new Error(`Could not compute VCP indicators for ${clean}.`);
    }

    return evaluation;
  }
}

module.exports = new VcpScreenerService();
