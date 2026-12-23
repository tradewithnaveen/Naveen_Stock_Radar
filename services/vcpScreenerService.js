const fs = require('fs');
const path = require('path');
const axios = require('axios');

/**
 * NSE Mark Minervini VCP Stock Screener Service (Daily Timeframe)
 *
 * Detects ALL genuine Volatility Contraction Patterns (VCPs) across NSE using:
 *   1. Authentic Mark Minervini Stage-2 Trend Template (>=25% off 52W low, <=25% off 52W high,
 *      EMA 50 > 150 > 200, rising EMA 200, price above 150/200 & holding 50 EMA)
 *   2. Real Peak-to-Trough Contraction Wave Detection (2T / 3T / 4T VCP sequence, e.g. -21% -> -11% -> -4.5%)
 *   3. Rolling Volatility Contraction (Range10 / Range20 / Range50 & ATR14 vs ATR50)
 *   4. Volume Dry-Up (AvgVol10 vs 20/50 + quietest 3-day pocket + optional Pocket Pivot accumulation)
 *   5. Price Tightness & Pivot Readiness (5D range %, distance to buy pivot, tight contraction stop loss)
 *   6. ALSO preserves exact 18/18 evaluation of the user's original rigid script rules so both
 *      can be inspected side-by-side!
 */
class VcpScreenerService {
  constructor() {
    this.cacheFile = path.join(__dirname, '..', 'data', 'vcp_scan.json');
    this.lastResult = null;
    this.scanState = {
      isScanning: false,
      universe: 'NIFTYTOTAL',
      phase: 'IDLE',
      message: 'Ready to scan',
      processed: 0,
      total: 0,
      candidatesFound: 0,
      strictFound: 0,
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

    this.FALLBACK_UNIVERSE = [
      'RELIANCE', 'TCS', 'HDFCBANK', 'BHARTIARTL', 'ICICIBANK', 'INFY', 'SBIN', 'LICI', 'ITC', 'HINDUNILVR',
      'LT', 'BAJFINANCE', 'HCLTECH', 'MARUTI', 'SUNPHARMA', 'ADANIENT', 'KOTAKBANK', 'TITAN', 'ONGC', 'TATAMOTORS',
      'NTPC', 'AXISBANK', 'DMART', 'ADANIPORTS', 'ULTRACEMCO', 'COALINDIA', 'BAJAJFINSV', 'ASIANPAINT', 'POWERGRID',
      'M&M', 'HAL', 'BEL', 'WIPRO', 'IOC', 'JSWSTEEL', 'TATASTEEL', 'BAJAJ-AUTO', 'TRENT', 'SIEMENS',
      'DLF', 'VBL', 'JIOFIN', 'GRASIM', 'TECHM', 'INDIGO', 'PIDILITIND', 'SBILIFE', 'HDFCLIFE', 'HINDALCO',
      'LTIM', 'IRFC', 'PFC', 'RECLTD', 'GAIL', 'EICHERMOT', 'CIPLA', 'DRREDDY', 'DIVISLAB', 'APOLLOHOSP',
      'BPCL', 'TATAPOWER', 'BRITANNIA', 'ADANIPOWER', 'ADANIGREEN', 'ATGL', 'TVSMOTOR', 'CHOLAFIN', 'SHRIRAMFIN',
      'BAJAJHLDNG', 'HAVELLS', 'ABB', 'CGPOWER', 'TORNTPHARM', 'ZYDUSLIFE', 'LUPIN', 'AUROPHARMA', 'CUMMINSIND',
      'BHEL', 'DIXON', 'POLYCAB', 'PERSISTENT', 'COFORGE', 'KPITTECH', 'TATAELXSI', 'MPHASIS', 'NAUKRI', 'POLICYBZR',
      'MAXHEALTH', 'FORTIS', 'ALKEM', 'MANKIND', 'SOLARINDS', 'MAZDOCK', 'COCHINSHIP', 'RVNL', 'IRCTC', 'SUPREMEIND',
      'ASTRAL', 'APLAPOLLO', 'JINDALSTEL', 'NMDC', 'SAIL', 'HINDZINC', 'VEDL', 'MUTHOOTFIN', 'MANAPPURAM', 'FEDERALBNK',
      'IDFCFIRSTB', 'INDUSINDBK', 'PNB', 'BANKBARODA', 'CANBK', 'UNIONBANK', 'INDIANB', 'HDFCAMC', 'ICICIGI', 'ICICIPRULI',
      'SBICARD', 'BSE', 'CDSL', 'MCX', 'KFINTECH', 'CAMS', 'OFSS', 'LTTS', 'TATACOMM', 'BHARATFORG', 'ESCORTS',
      'ASHOKLEY', 'MOTHERSON', 'BOSCHLTD', 'MRF', 'BALKRISIND', 'CEATLTD', 'EXIDEIND', 'PIIND', 'SRF',
      'DEEPAKNTR', 'NAVINFLUOR', 'AARTIIND', 'UPL', 'COROMANDEL', 'CHAMBLFERT', 'VOLTAS', 'BLUESTARCO', 'CROMPTON',
      'AMBER', 'KAYNES', 'SYRMA', 'KALYANKJIL', 'PAGEIND', 'ABFRL', 'MANYAVAR', 'INDHOTEL', 'EIHOTEL',
      'CONCOR', 'TCI', 'OBEROIRLTY', 'GODREJPROP', 'PRESTIGE', 'LODHA', 'PHOENIXLTD', 'BRIGADE', 'SOBHA', 'NCC',
      'KEC', 'THERMAX', 'SUZLON', 'JSWENERGY', 'NHPC', 'SJVN', 'TORNTPOWER', 'CESC', 'PETRONET'
    ].filter((v, i, arr) => arr.indexOf(v) === i).map(symbol => ({ symbol, name: symbol, industry: 'NSE Equity' }));

    this.UNIVERSE_URLS = {
      NIFTYTOTAL: 'https://nsearchives.nseindia.com/content/indices/ind_niftytotalmarket_list.csv',
      NIFTY500: 'https://nsearchives.nseindia.com/content/indices/ind_nifty500list.csv',
      NIFTYSMALLCAP250: 'https://nsearchives.nseindia.com/content/indices/ind_niftysmallcap250list.csv',
      NIFTYMIDCAP150: 'https://nsearchives.nseindia.com/content/indices/ind_niftymidcap150list.csv',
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
        if (parsed && Array.isArray(parsed.vcpSetups)) {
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

  async fetchUniverse(universeKey = 'NIFTYTOTAL') {
    const key = this.UNIVERSE_URLS[universeKey] ? universeKey : 'NIFTYTOTAL';
    const url = this.UNIVERSE_URLS[key];

    try {
      const res = await this.client.get(url, { timeout: 12000 });
      const lines = String(res.data || '')
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(Boolean);

      if (lines.length < 10) throw new Error('Unexpected NSE CSV response');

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
        return { key, list, source: `NSE ${key} Official Constituents` };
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
            fiftyTwoWeekHigh: typeof row.fiftyTwoWeekHigh === 'number' ? row.fiftyTwoWeekHigh : null,
            fiftyTwoWeekLow: typeof row.fiftyTwoWeekLow === 'number' ? row.fiftyTwoWeekLow : null
          });
        });
      } catch (err) {
        if (err.response?.status === 401 && i === 0) {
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

  async fetchDailyCandles(symbol) {
    const clean = symbol.toUpperCase().replace(/\.NS|\.BO$/i, '').trim();
    const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(clean + '.NS')}?range=2y&interval=1d`;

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
        if (o == null || h == null || l == null || c == null || h <= 0 || l <= 0 || c <= 0) continue;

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
    } catch (_) {
      return { candles: [], meta: null };
    }
  }

  // ==================== TECHNICAL INDICATORS ====================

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

  calculateATRSeries(candles, period) {
    if (!candles || candles.length < period + 1) return [];
    const trs = new Array(candles.length).fill(null);
    trs[0] = candles[0].high - candles[0].low;
    for (let i = 1; i < candles.length; i++) {
      trs[i] = Math.max(
        candles[i].high - candles[i].low,
        Math.abs(candles[i].high - candles[i - 1].close),
        Math.abs(candles[i].low - candles[i - 1].close)
      );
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
   * Detects real Mark Minervini Peak-to-Trough Contraction Waves inside the last ~90 trading days.
   * Returns wave depths like [-21.4%, -11.2%, -4.6%] -> "3T VCP"
   */
  detectVcpWaves(candles) {
    const winLen = Math.min(90, candles.length);
    const win = candles.slice(-winLen);
    if (win.length < 30) {
      return { waves: [], tCount: 0, isContractingWaves: false, isMonotonic: false, sequenceText: 'N/A', baseHigh: win[win.length - 1]?.high || 0, pivotHigh: win[win.length - 1]?.high || 0, lastLow: win[win.length - 1]?.low || 0, lastDepthPct: 0, firstDepthPct: 0 };
    }

    // Locate the highest peak inside the base (excluding final 4 bars so there is a base after it)
    let basePeakIdx = 0;
    let baseHigh = -Infinity;
    const searchEnd = Math.max(5, win.length - 4);
    for (let i = 0; i < searchEnd; i++) {
      if (win[i].high > baseHigh) {
        baseHigh = win[i].high;
        basePeakIdx = i;
      }
    }

    // Zig-zag swing detector starting from basePeakIdx looking down first
    const threshold = 0.028; // 2.8% minimum meaningful swing reversal
    let direction = 'DOWN';
    let curHigh = win[basePeakIdx].high;
    let curHighIdx = basePeakIdx;
    let curLow = win[basePeakIdx].low;
    let curLowIdx = basePeakIdx;
    const legs = [];

    for (let i = basePeakIdx + 1; i < win.length; i++) {
      const h = win[i].high;
      const l = win[i].low;

      if (direction === 'DOWN') {
        if (l < curLow) {
          curLow = l;
          curLowIdx = i;
        }
        // Check reversal upward
        if (curLow > 0 && (h - curLow) / curLow >= threshold && i > curLowIdx) {
          const depthPct = ((curHigh - curLow) / curHigh) * 100;
          if (depthPct >= 2.2) {
            legs.push({
              peakPrice: Number(curHigh.toFixed(2)),
              troughPrice: Number(curLow.toFixed(2)),
              depthPct: Number(depthPct.toFixed(2)),
              bars: Math.max(1, curLowIdx - curHighIdx),
              peakDate: win[curHighIdx].time,
              troughDate: win[curLowIdx].time
            });
          }
          direction = 'UP';
          curHigh = h;
          curHighIdx = i;
        }
      } else {
        if (h > curHigh) {
          curHigh = h;
          curHighIdx = i;
        }
        // Check reversal downward
        if (curHigh > 0 && (curHigh - l) / curHigh >= threshold && i > curHighIdx) {
          direction = 'DOWN';
          curLow = l;
          curLowIdx = i;
        }
      }
    }

    // Capture the ongoing right-edge contraction (final pullback forming right now!)
    const tail = win.slice(Math.max(basePeakIdx, win.length - 10));
    const tailHigh = Math.max(...tail.map(c => c.high));
    const tailLow = Math.min(...tail.map(c => c.low));
    const tailRangePct = tailHigh > 0 ? Number((((tailHigh - tailLow) / tailHigh) * 100).toFixed(2)) : 0;

    if (direction === 'DOWN' && curHigh > curLow) {
      const finalDepth = Number((((curHigh - curLow) / curHigh) * 100).toFixed(2));
      if (finalDepth >= 1.5 && (legs.length === 0 || Math.abs(finalDepth - legs[legs.length - 1].depthPct) > 0.3)) {
        legs.push({
          peakPrice: Number(curHigh.toFixed(2)),
          troughPrice: Number(curLow.toFixed(2)),
          depthPct: finalDepth,
          bars: Math.max(1, win.length - 1 - curHighIdx),
          peakDate: win[curHighIdx].time,
          troughDate: win[win.length - 1].time,
          isActive: true
        });
      }
    } else if (legs.length > 0 && tailRangePct < legs[legs.length - 1].depthPct * 0.85 && tailRangePct >= 1.2) {
      legs.push({
        peakPrice: Number(tailHigh.toFixed(2)),
        troughPrice: Number(tailLow.toFixed(2)),
        depthPct: tailRangePct,
        bars: tail.length,
        peakDate: tail[0].time,
        troughDate: tail[tail.length - 1].time,
        isActive: true
      });
    }

    // Keep up to the last 4 waves (classic 2T-4T VCP)
    const waves = legs.slice(-4);
    const tCount = waves.length;
    let isContractingWaves = false;
    let isMonotonic = false;

    if (waves.length >= 2) {
      const first = waves[0].depthPct;
      const last = waves[waves.length - 1].depthPct;
      isContractingWaves = last < first * 0.80 && last <= 12.0;

      // Check strictly decreasing depths across waves
      let mono = true;
      for (let i = 1; i < waves.length; i++) {
        if (waves[i].depthPct >= waves[i - 1].depthPct * 1.05) {
          mono = false;
          break;
        }
      }
      isMonotonic = mono && isContractingWaves;
    }

    // Actionable pivot high = highest high of the final contraction (or last 12 bars)
    const last12 = win.slice(-12);
    const recentHigh12 = Math.max(...last12.map(c => c.high));
    const lastWave = waves[waves.length - 1];
    const pivotHigh = Number(Math.max(recentHigh12, lastWave ? lastWave.peakPrice : recentHigh12).toFixed(2));
    const tightPivot = Number(recentHigh12.toFixed(2));
    const lastLow = Number((lastWave && lastWave.troughPrice > 0 ? Math.min(lastWave.troughPrice, tailLow) : tailLow).toFixed(2));
    const stopAnchor = Number(tailLow.toFixed(2));

    const sequenceText = waves.length > 0
      ? `${waves.length}T: ${waves.map(w => `-${w.depthPct.toFixed(1)}%`).join(' → ')}`
      : 'Tight Coil';

    return {
      waves,
      tCount,
      isContractingWaves,
      isMonotonic,
      sequenceText,
      baseHigh: Number(baseHigh.toFixed(2)),
      pivotHigh: tightPivot,
      basePivotHigh: pivotHigh,
      lastLow,
      stopAnchor,
      firstDepthPct: waves[0]?.depthPct || 0,
      lastDepthPct: lastWave?.depthPct || tailRangePct
    };
  }

  /**
   * Detects Pocket Pivot institutional accumulation inside the last 10 sessions:
   * Any up-day whose volume exceeds the largest down-day volume in the prior 10 sessions.
   */
  detectPocketPivot(candles) {
    if (!candles || candles.length < 25) return { hasPocketPivot: false, date: null, volRatio: 0 };
    const total = candles.length;
    for (let i = total - 1; i >= total - 10; i--) {
      const c = candles[i];
      const prev = candles[i - 1];
      if (!prev || c.close <= prev.close) continue;
      let maxDownVol = 0;
      for (let j = i - 10; j < i; j++) {
        if (candles[j].close < candles[j - 1].close && candles[j].volume > maxDownVol) {
          maxDownVol = candles[j].volume;
        }
      }
      if (maxDownVol > 0 && c.volume > maxDownVol) {
        return {
          hasPocketPivot: true,
          date: c.time,
          volRatio: Number((c.volume / maxDownVol).toFixed(2))
        };
      }
    }
    return { hasPocketPivot: false, date: null, volRatio: 0 };
  }

  // ==================== FULL STOCK EVALUATION ====================

  evaluateCandles(symbol, meta, candles, quoteInfo = null) {
    const total = candles ? candles.length : 0;
    if (total < 225) return null;

    const lastIdx = total - 1;
    const latest = candles[lastIdx];
    const close = latest.close;
    const closes = candles.map(c => c.close);
    const volumes = candles.map(c => c.volume);

    const marketCapCr = quoteInfo?.marketCapCr ?? null;
    const avgVol10 = this.avg(volumes.slice(-10));
    const avgVol20 = this.avg(volumes.slice(-20));
    const avgVol1M = this.avg(volumes.slice(-21));
    const avgVol50 = this.avg(volumes.slice(-50));

    // Minimum 3-day rolling average volume inside last 10 days (true volume dry-up check)
    let min3DayVol = Infinity;
    for (let i = total - 10; i <= total - 3; i++) {
      const v3 = (volumes[i] + volumes[i + 1] + volumes[i + 2]) / 3;
      if (v3 < min3DayVol) min3DayVol = v3;
    }
    const quietVolRatio = avgVol50 > 0 && isFinite(min3DayVol) ? Number((min3DayVol / avgVol50).toFixed(2)) : 1;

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

    if (ema20 == null || ema50 == null || ema150 == null || ema200 == null || ema200Ago20 == null) return null;

    // Returns (6M & 1Y)
    const lookback1Y = Math.min(252, lastIdx);
    const close1YAgo = candles[lastIdx - lookback1Y].close;
    const oneYearReturnPct = close1YAgo > 0 ? ((close - close1YAgo) / close1YAgo) * 100 : 0;

    const lookback6M = Math.min(126, lastIdx);
    const close6MAgo = candles[lastIdx - lookback6M].close;
    const sixMonthReturnPct = close6MAgo > 0 ? ((close - close6MAgo) / close6MAgo) * 100 : 0;

    // 52W High & 52W Low (TRUE Minervini rule uses BOTH!)
    const slice52W = candles.slice(-Math.min(252, total));
    let high52W = Math.max(...slice52W.map(c => c.high));
    let low52W = Math.min(...slice52W.map(c => c.low));
    if (quoteInfo?.fiftyTwoWeekHigh && quoteInfo.fiftyTwoWeekHigh > high52W) high52W = quoteInfo.fiftyTwoWeekHigh;
    if (quoteInfo?.fiftyTwoWeekLow && quoteInfo.fiftyTwoWeekLow > 0 && quoteInfo.fiftyTwoWeekLow < low52W) low52W = quoteInfo.fiftyTwoWeekLow;

    const below52WHighPct = high52W > 0 ? ((high52W - close) / high52W) * 100 : 100;
    const above52WLowPct = low52W > 0 ? ((close - low52W) / low52W) * 100 : 0;

    // ATR(14) & ATR(50)
    const atr14Series = this.calculateATRSeries(candles, 14);
    const atr50Series = this.calculateATRSeries(candles, 50);
    const atr14 = atr14Series[lastIdx];
    const atr50 = atr50Series[lastIdx];
    if (atr14 == null || atr50 == null) return null;
    const atr14CloseRatio = close > 0 ? atr14 / close : 1;

    // Rolling Ranges
    const range5 = this.rangeFraction(candles, 5);
    const range10 = this.rangeFraction(candles, 10);
    const range20 = this.rangeFraction(candles, 20);
    const range50 = this.rangeFraction(candles, 50);
    if (range5 == null || range10 == null || range20 == null || range50 == null) return null;
    const range5Pct = range5 * 100;
    const range10Pct = range10 * 100;
    const range20Pct = range20 * 100;
    const range50Pct = range50 * 100;

    // Authentic Wave Detection & Pocket Pivot
    const waveData = this.detectVcpWaves(candles);
    const pocketPivot = this.detectPocketPivot(candles);

    // Tight Closes Count (how many of last 6 closes sit within 2.5% band)
    const last6Closes = closes.slice(-6);
    const maxC6 = Math.max(...last6Closes);
    const minC6 = Math.min(...last6Closes);
    const tightCloseBandPct = minC6 > 0 ? Number((((maxC6 - minC6) / minC6) * 100).toFixed(2)) : 10;

    // Actionable Breakout Levels
    const pivotHigh = waveData.pivotHigh;
    const distanceToPivotPct = close > 0 ? Number((((pivotHigh - close) / close) * 100).toFixed(2)) : 0;
    const contractionLow = waveData.stopAnchor;
    const suggestedStopLoss = Number((contractionLow * 0.992).toFixed(2));
    const riskPerShare = Math.max(0.05, pivotHigh - suggestedStopLoss);
    const riskPct = pivotHigh > 0 ? Number(((riskPerShare / pivotHigh) * 100).toFixed(2)) : 0;
    const target2R = Number((pivotHigh + riskPerShare * 2).toFixed(2));
    const target3R = Number((pivotHigh + riskPerShare * 3).toFixed(2));

    // ==================== 1. ORIGINAL STRICT 18/18 SCRIPT CHECKS ====================
    const strictChecks = [
      { group: 'LIQUIDITY', label: 'Market Cap > ₹1,000 Cr', actual: marketCapCr !== null ? `₹${Math.round(marketCapCr).toLocaleString('en-IN')} Cr` : 'N/A', pass: marketCapCr !== null && marketCapCr > 1000 },
      { group: 'LIQUIDITY', label: 'Avg Daily Volume (1M) > 200,000', actual: Math.round(avgVol1M).toLocaleString('en-IN'), pass: avgVol1M > 200000 },
      { group: 'TREND TEMPLATE', label: 'Close > EMA(50)', actual: `₹${close.toFixed(1)} vs ₹${ema50.toFixed(1)}`, pass: close > ema50 },
      { group: 'TREND TEMPLATE', label: 'Close > EMA(150)', actual: `₹${close.toFixed(1)} vs ₹${ema150.toFixed(1)}`, pass: close > ema150 },
      { group: 'TREND TEMPLATE', label: 'Close > EMA(200)', actual: `₹${close.toFixed(1)} vs ₹${ema200.toFixed(1)}`, pass: close > ema200 },
      { group: 'TREND TEMPLATE', label: 'EMA(50) > EMA(150)', actual: `₹${ema50.toFixed(1)} vs ₹${ema150.toFixed(1)}`, pass: ema50 > ema150 },
      { group: 'TREND TEMPLATE', label: 'EMA(150) > EMA(200)', actual: `₹${ema150.toFixed(1)} vs ₹${ema200.toFixed(1)}`, pass: ema150 > ema200 },
      { group: 'TREND TEMPLATE', label: 'EMA(200) > EMA(200, 20d ago)', actual: `₹${ema200.toFixed(1)} vs ₹${ema200Ago20.toFixed(1)}`, pass: ema200 > ema200Ago20 },
      { group: 'TREND TEMPLATE', label: 'One Year Return > 20%', actual: `${oneYearReturnPct >= 0 ? '+' : ''}${oneYearReturnPct.toFixed(1)}%`, pass: oneYearReturnPct > 20 },
      { group: 'TREND TEMPLATE', label: 'Below 52W High % < 15%', actual: `${below52WHighPct.toFixed(1)}%`, pass: below52WHighPct < 15 },
      { group: 'VOLATILITY CONTRACTION', label: 'ATR(14) / Close < 0.05', actual: atr14CloseRatio.toFixed(4), pass: atr14CloseRatio < 0.05 },
      { group: 'VOLATILITY CONTRACTION', label: 'ATR(14) < ATR(50)', actual: `${atr14.toFixed(2)} vs ${atr50.toFixed(2)}`, pass: atr14 < atr50 },
      { group: 'RANGE CONTRACTION', label: 'Range10 < Range20', actual: `${range10Pct.toFixed(1)}% vs ${range20Pct.toFixed(1)}%`, pass: range10 < range20 },
      { group: 'RANGE CONTRACTION', label: 'Range20 < Range50', actual: `${range20Pct.toFixed(1)}% vs ${range50Pct.toFixed(1)}%`, pass: range20 < range50 },
      { group: 'VOLUME DRY-UP', label: 'Avg Volume(10) < Avg Volume(20)', actual: `${Math.round(avgVol10/1000)}k vs ${Math.round(avgVol20/1000)}k`, pass: avgVol10 < avgVol20 },
      { group: 'VOLUME DRY-UP', label: 'Avg Volume(10) < Avg Volume(50)', actual: `${Math.round(avgVol10/1000)}k vs ${Math.round(avgVol50/1000)}k`, pass: avgVol10 < avgVol50 },
      { group: 'PRICE TIGHTNESS', label: '5 Day Range % < 5%', actual: `${range5Pct.toFixed(2)}%`, pass: range5Pct < 5 },
      { group: 'PRICE TIGHTNESS', label: 'Close > EMA(20)', actual: `₹${close.toFixed(1)} vs ₹${ema20.toFixed(1)}`, pass: close > ema20 }
    ];
    const strictPassed = strictChecks.filter(c => c.pass).length;
    const strictScriptPass = strictPassed === strictChecks.length;

    // ==================== 2. AUTHENTIC MARK MINERVINI VCP CHECKS & SCORE ====================
    const liqOk = (marketCapCr === null || marketCapCr > 1000) && avgVol1M > 150000;
    const trendStage2Ok =
      close > ema200 &&
      close > ema150 &&
      ema150 > ema200 &&
      ema50 > ema200 &&
      ema200 >= ema200Ago20 * 0.998 &&
      above52WLowPct >= 25 &&
      below52WHighPct <= 25 &&
      close >= ema50 * 0.97;

    const rollingContractOk = range10 < range50 * 0.72 && range10Pct <= 14 && range5Pct <= 8.5;
    const waveContractOk = waveData.isContractingWaves && waveData.lastDepthPct <= 11.5;
    const volatilityOk = atr14CloseRatio <= 0.055 && (waveContractOk || rollingContractOk);
    const hasVolDryUp = avgVol10 < avgVol50 || avgVol10 < avgVol20 || quietVolRatio <= 0.65;

    // Minervini checklist (for transparent display inside cards)
    const minerviniChecks = [
      { label: 'Liquidity (MCap > ₹1,000 Cr & Vol > 150k)', actual: `₹${marketCapCr !== null ? Math.round(marketCapCr).toLocaleString('en-IN') : 'N/A'} Cr | ${Math.round(avgVol1M/1000)}k`, pass: liqOk },
      { label: 'Close > EMA(150) & EMA(200)', actual: `₹${close.toFixed(1)} > ₹${ema150.toFixed(1)} / ₹${ema200.toFixed(1)}`, pass: close > ema150 && close > ema200 },
      { label: 'EMA(50) > EMA(200) & EMA(150) > EMA(200)', actual: `${ema50.toFixed(0)} / ${ema150.toFixed(0)} / ${ema200.toFixed(0)}`, pass: ema50 > ema200 && ema150 > ema200 },
      { label: 'EMA(200) Rising (20d)', actual: `${ema200 >= ema200Ago20 ? '+' : ''}${(((ema200 - ema200Ago20) / ema200Ago20) * 100).toFixed(2)}%`, pass: ema200 >= ema200Ago20 * 0.998 },
      { label: '≥ 25% Above 52W Low (Minervini)', actual: `+${above52WLowPct.toFixed(1)}%`, pass: above52WLowPct >= 25 },
      { label: 'Within 25% of 52W High (Minervini)', actual: `-${below52WHighPct.toFixed(1)}%`, pass: below52WHighPct <= 25 },
      { label: 'Holding 50 EMA (or ≤3% undercut)', actual: `${(((close - ema50) / ema50) * 100).toFixed(1)}% vs EMA50`, pass: close >= ema50 * 0.97 },
      { label: 'Volatility Contained (ATR14/Close ≤ 5.5%)', actual: `${(atr14CloseRatio * 100).toFixed(2)}%`, pass: atr14CloseRatio <= 0.055 },
      { label: 'VCP Contraction (Waves OR R10/R50)', actual: `${waveData.sequenceText} | R10/50=${(range10 / range50).toFixed(2)}`, pass: waveContractOk || rollingContractOk },
      { label: 'Volume Dry-Up (Vol10/50 or 3D Quiet)', actual: `10/50=${(avgVol10 / avgVol50).toFixed(2)}x | 3D=${quietVolRatio}x`, pass: hasVolDryUp },
      { label: 'Final Tightness (5D ≤ 8.5%)', actual: `${range5Pct.toFixed(2)}% (6D Close Band: ${tightCloseBandPct}%)`, pass: range5Pct <= 8.5 },
      { label: 'Pocket Pivot Accumulation (Bonus)', actual: pocketPivot.hasPocketPivot ? `Yes (${pocketPivot.volRatio}x on ${pocketPivot.date})` : 'None in 10d', pass: pocketPivot.hasPocketPivot }
    ];

    // 0-100 VCP Quality Score
    let score = 0;
    // Trend (25)
    if (close > ema50) score += 6;
    if (ema50 > ema150) score += 5;
    if (ema200 > ema200Ago20) score += 4;
    if (below52WHighPct <= 15) score += 6;
    else if (below52WHighPct <= 20) score += 3;
    if (oneYearReturnPct >= 20) score += 4;
    else if (sixMonthReturnPct >= 15) score += 3;
    else if (oneYearReturnPct >= 10) score += 2;

    // Contraction Structure (30)
    if (waveData.isContractingWaves) score += 10;
    else if (rollingContractOk) score += 6;
    if (waveData.isMonotonic) score += 6;
    if (waveData.tCount >= 3 && waveData.isContractingWaves) score += 4;
    if (range10 < range20 && range20 < range50) score += 5;
    else if (range10 < range50 * 0.65) score += 3;
    if (atr14 < atr50) score += 5;
    else if (atr14 / atr50 <= 1.08) score += 2;

    // Volume Dry-Up & Accumulation (20)
    if (avgVol10 < avgVol50) score += 7;
    if (avgVol10 < avgVol20) score += 5;
    if (quietVolRatio <= 0.65) score += 4;
    if (pocketPivot.hasPocketPivot) score += 4;

    // Tightness & Pivot Readiness (25)
    if (range5Pct < 5) score += 10;
    else if (range5Pct <= 7) score += 6;
    else if (range5Pct <= 9) score += 3;
    if (close > ema20) score += 6;
    else if (close >= ema20 * 0.985) score += 3;
    if (distanceToPivotPct <= 4) score += 5;
    else if (distanceToPivotPct <= 7) score += 3;
    if (riskPct <= 6) score += 4;
    else if (riskPct <= 8.5) score += 2;

    score = Math.min(100, Math.round(score));

    // Classify authentic VCP Tier
    const isVcpCandidate = liqOk && trendStage2Ok && volatilityOk && score >= 58;
    let tier = 'NONE';
    let tierLabel = 'Not Qualifying';
    let tierColor = '#64748b';

    if (isVcpCandidate) {
      if (score >= 80 && range5Pct <= 7.0) {
        tier = 'A_PLUS';
        tierLabel = '🏆 A+ PRIME VCP';
        tierColor = '#10b981';
      } else if (score >= 68 && distanceToPivotPct <= 6.5) {
        tier = 'READY';
        tierLabel = '⚡ READY TO BREAKOUT';
        tierColor = '#06b6d4';
      } else {
        tier = 'FORMING';
        tierLabel = '🌀 FORMING VCP';
        tierColor = '#a78bfa';
      }
    }

    const prevClose = total >= 2 ? candles[lastIdx - 1].close : close;
    const dayChangePct = prevClose > 0 ? Number((((close - prevClose) / prevClose) * 100).toFixed(2)) : 0;

    return {
      symbol,
      name: quoteInfo?.name || meta?.name || symbol,
      industry: meta?.industry || 'NSE Equity',
      asOfDate: latest.time,

      // Authentic VCP fields
      isVcpCandidate,
      vcpScore: score,
      tier,
      tierLabel,
      tierColor,
      waves: waveData,
      pocketPivot,
      minerviniChecks,

      // Original Strict 18/18 Script fields (preserved!)
      qualifies: strictScriptPass,
      strictScriptPass,
      passedChecks: strictPassed,
      totalChecks: strictChecks.length,
      failedLabels: strictChecks.filter(c => !c.pass).map(f => f.label),
      checks: strictChecks,

      metrics: {
        close: Number(close.toFixed(2)),
        dayChangePct,
        marketCapCr: marketCapCr !== null ? Math.round(marketCapCr) : null,
        avgVol1M: Math.round(avgVol1M),
        avgVol10: Math.round(avgVol10),
        avgVol20: Math.round(avgVol20),
        avgVol50: Math.round(avgVol50),
        volDryUpPct: avgVol50 > 0 ? Number((((avgVol10 - avgVol50) / avgVol50) * 100).toFixed(1)) : 0,
        quietVolRatio,
        ema20: Number(ema20.toFixed(2)),
        ema50: Number(ema50.toFixed(2)),
        ema150: Number(ema150.toFixed(2)),
        ema200: Number(ema200.toFixed(2)),
        ema200Ago20: Number(ema200Ago20.toFixed(2)),
        oneYearReturnPct: Number(oneYearReturnPct.toFixed(2)),
        sixMonthReturnPct: Number(sixMonthReturnPct.toFixed(2)),
        high52W: Number(high52W.toFixed(2)),
        low52W: Number(low52W.toFixed(2)),
        below52WHighPct: Number(below52WHighPct.toFixed(2)),
        above52WLowPct: Number(above52WLowPct.toFixed(2)),
        atr14: Number(atr14.toFixed(2)),
        atr50: Number(atr50.toFixed(2)),
        atr14ClosePct: Number((atr14CloseRatio * 100).toFixed(2)),
        atr14CloseRatio: Number(atr14CloseRatio.toFixed(4)),
        range5Pct: Number(range5Pct.toFixed(2)),
        range10Pct: Number(range10Pct.toFixed(2)),
        range20Pct: Number(range20Pct.toFixed(2)),
        range50Pct: Number(range50Pct.toFixed(2)),
        tightCloseBandPct,
        contractionRatio: Number((range10 / range50).toFixed(2))
      },
      levels: {
        pivotHigh,
        distanceToPivotPct,
        contractionLow,
        suggestedStopLoss,
        riskPct,
        target2R,
        target3R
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
        } catch (_) {
          results[current] = null;
        }
      }
    }
    const workers = [];
    for (let i = 0; i < Math.min(concurrency, items.length); i++) workers.push(worker());
    await Promise.all(workers);
    return results;
  }

  // ==================== MAIN SCAN ORCHESTRATOR ====================

  startScan(universeKey = 'NIFTYTOTAL') {
    if (this.scanState.isScanning) {
      return { started: false, status: this.getStatus(), message: 'A VCP scan is already running.' };
    }

    const normalized = this.UNIVERSE_URLS[universeKey] ? universeKey : 'NIFTYTOTAL';
    this.scanState = {
      isScanning: true,
      universe: normalized,
      phase: 'UNIVERSE',
      message: `Loading ${normalized} stock list from NSE...`,
      processed: 0,
      total: 0,
      candidatesFound: 0,
      strictFound: 0,
      startedAt: new Date().toISOString(),
      error: null
    };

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
    this.scanState.message = `Fetching live Market Cap & 52W Range for ${list.length} NSE stocks...`;

    const quoteMap = await this.fetchBatchQuotesWithMarketCap(list.map(i => i.symbol));

    // Pre-filter stocks that clearly fail Market Cap > ₹1,000 Cr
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
    this.scanState.message = `Scanning ${eligible.length} NSE stocks for Mark Minervini VCP contractions...`;

    const vcpSetups = [];
    const strictCandidates = [];
    const nearMisses = [];
    let evaluatedCount = 0;
    let insufficientDataCount = 0;

    await this.mapWithConcurrency(eligible, 14, async (item) => {
      try {
        const { candles } = await this.fetchDailyCandles(item.symbol);
        if (!candles || candles.length < 225) {
          insufficientDataCount++;
        } else {
          const result = this.evaluateCandles(item.symbol, item, candles, quoteMap.get(item.symbol) || null);
          if (!result) {
            insufficientDataCount++;
          } else {
            evaluatedCount++;
            if (result.strictScriptPass) strictCandidates.push(result);
            if (result.isVcpCandidate) vcpSetups.push(result);
            else if (result.passedChecks >= result.totalChecks - 3) nearMisses.push(result);
          }
        }
      } catch (_) {
        insufficientDataCount++;
      } finally {
        this.scanState.processed++;
        this.scanState.candidatesFound = vcpSetups.length;
        this.scanState.strictFound = strictCandidates.length;
        if (this.scanState.processed % 25 === 0 || this.scanState.processed === eligible.length) {
          this.scanState.message = `Scanning ${this.scanState.processed} / ${eligible.length} • ${vcpSetups.length} VCP setups found (${strictCandidates.length} exact 18/18)`;
        }
      }
    });

    // Sort VCP setups: A+ Prime first, then score DESC, then tightest risk % ASC
    const tierOrder = { A_PLUS: 0, READY: 1, FORMING: 2, NONE: 3 };
    vcpSetups.sort((a, b) => {
      if (tierOrder[a.tier] !== tierOrder[b.tier]) return tierOrder[a.tier] - tierOrder[b.tier];
      if (b.vcpScore !== a.vcpScore) return b.vcpScore - a.vcpScore;
      return a.levels.riskPct - b.levels.riskPct;
    });

    strictCandidates.sort((a, b) => b.vcpScore - a.vcpScore);
    nearMisses.sort((a, b) => {
      if (b.passedChecks !== a.passedChecks) return b.passedChecks - a.passedChecks;
      return b.vcpScore - a.vcpScore;
    });

    const elapsedSec = Number(((Date.now() - startedMs) / 1000).toFixed(1));
    const asOfDate = vcpSetups[0]?.asOfDate || strictCandidates[0]?.asOfDate || null;

    const payload = {
      scanTime: new Date().toISOString(),
      asOfDate,
      universe: key,
      universeSource: source,
      elapsedSec,
      stats: {
        totalUniverse: list.length,
        skippedLowMcap,
        evaluated: evaluatedCount,
        insufficientData: insufficientDataCount,
        totalVcpCount: vcpSetups.length,
        aPlusCount: vcpSetups.filter(s => s.tier === 'A_PLUS').length,
        readyCount: vcpSetups.filter(s => s.tier === 'READY').length,
        formingCount: vcpSetups.filter(s => s.tier === 'FORMING').length,
        strictCount: strictCandidates.length,
        pocketPivotCount: vcpSetups.filter(s => s.pocketPivot?.hasPocketPivot).length,
        nearMissesCount: nearMisses.length
      },
      vcpSetups,
      candidates: strictCandidates, // backwards compatibility
      nearMisses: nearMisses.slice(0, 60)
    };

    this.lastResult = payload;
    this.saveToDisk(payload);

    this.scanState = {
      isScanning: false,
      universe: key,
      phase: 'DONE',
      message: `Done in ${elapsedSec}s: ${vcpSetups.length} VCP setups (${payload.stats.aPlusCount} A+ Prime, ${payload.stats.readyCount} Ready, ${payload.stats.formingCount} Forming • ${strictCandidates.length} exact 18/18)!`,
      processed: eligible.length,
      total: eligible.length,
      candidatesFound: vcpSetups.length,
      strictFound: strictCandidates.length,
      startedAt: this.scanState.startedAt,
      finishedAt: new Date().toISOString(),
      error: null
    };

    console.log(`[VCPScreener] ✅ ${key} in ${elapsedSec}s | Evaluated: ${evaluatedCount} | VCP: ${vcpSetups.length} (A+: ${payload.stats.aPlusCount}, Ready: ${payload.stats.readyCount}, Forming: ${payload.stats.formingCount}) | Strict 18/18: ${strictCandidates.length}`);
    return payload;
  }

  async checkSingleStock(symbol) {
    const clean = (symbol || '').toUpperCase().replace(/\.NS|\.BO$/i, '').trim();
    if (!clean) throw new Error('Stock symbol is required');

    const [quoteMap, candlePack] = await Promise.all([
      this.fetchBatchQuotesWithMarketCap([clean]),
      this.fetchDailyCandles(clean)
    ]);

    if (!candlePack.candles || candlePack.candles.length < 225) {
      throw new Error(`Insufficient daily history for ${clean} (need at least 225 daily bars for EMA 200 & 52W range).`);
    }

    const quoteInfo = quoteMap.get(clean) || null;
    const evaluation = this.evaluateCandles(clean, { name: quoteInfo?.name || clean, industry: 'NSE Equity' }, candlePack.candles, quoteInfo);
    if (!evaluation) throw new Error(`Could not compute VCP indicators for ${clean}.`);
    return evaluation;
  }
}

module.exports = new VcpScreenerService();
