const axios = require('axios');

/**
 * NSE Live Options Chain (CE / PE) & 15-20pt Intraday Scalp Chart Engine
 *
 * Uses official NSE public endpoints (zero paid API key needed):
 *   - /api/option-chain-contract-info?symbol=NIFTY  -> expiry dates
 *   - /api/option-chain-v3?type=Indices&symbol=...&expiry=... -> full live CE/PE chain
 *   - /api/chart-databyindex?index=OPTIDX...        -> live intraday option ticks
 *
 * Aggregates ticks into 1m / 3m / 5m / 15m OHLC candles and runs a clean
 * non-repainting fixed-points Option Buyer Scalp Signal Engine (default: +18pt Target / -18pt SL,
 * configurable to 15-20 pts or any custom risk/reward!).
 */
class OptionsService {
  constructor() {
    this.cookie = '';
    this.cookieFetchedAt = 0;
    this.chainCache = new Map();
    this.CHAIN_CACHE_MS = 10 * 1000; // 10s cache prevents hammering NSE

    this.USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

    this.SUPPORTED_INDICES = [
      { symbol: 'NIFTY', name: 'NIFTY 50', yahoo: '^NSEI', lotSize: 75, strikeStep: 50, delta: 0.5 },
      { symbol: 'BANKNIFTY', name: 'BANK NIFTY', yahoo: '^NSEBANK', lotSize: 30, strikeStep: 100, delta: 0.5 },
      { symbol: 'FINNIFTY', name: 'FIN NIFTY', yahoo: 'NIFTY_FIN_SERVICE.NS', lotSize: 65, strikeStep: 50, delta: 0.5 },
      { symbol: 'MIDCPNIFTY', name: 'MIDCAP NIFTY', yahoo: '^NSEMDCP50', lotSize: 120, strikeStep: 25, delta: 0.5 }
    ];
    this.proxyBacktestCache = new Map();
    this.PROXY_CACHE_MS = 10 * 60 * 1000; // 10 min cache for 30-day spot-proxy backtest
  }

  getSupportedIndices() {
    return this.SUPPORTED_INDICES;
  }

  async ensureSession(force = false) {
    const now = Date.now();
    if (!force && this.cookie && (now - this.cookieFetchedAt) < 12 * 60 * 1000) {
      return this.cookie;
    }

    const res = await axios.get('https://www.nseindia.com/option-chain', {
      timeout: 10000,
      validateStatus: () => true,
      headers: {
        'User-Agent': this.USER_AGENT,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });

    const setCookies = res.headers['set-cookie'] || [];
    const cookieStr = setCookies.map(c => c.split(';')[0]).join('; ');
    if (cookieStr) {
      this.cookie = cookieStr;
      this.cookieFetchedAt = now;
    }
    return this.cookie;
  }

  async nseGet(url, retried = false) {
    const cookie = await this.ensureSession(retried);
    const res = await axios.get(url, {
      timeout: 12000,
      validateStatus: () => true,
      headers: {
        'User-Agent': this.USER_AGENT,
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'en-US,en;q=0.9',
        'Referer': 'https://www.nseindia.com/option-chain',
        'Cookie': cookie
      }
    });

    if ((res.status === 401 || res.status === 403 || !res.data || (typeof res.data === 'object' && Object.keys(res.data).length === 0)) && !retried) {
      return this.nseGet(url, true);
    }

    if (res.status >= 400) {
      throw new Error(`NSE API HTTP ${res.status}`);
    }
    return res.data;
  }

  /**
   * Computes Max Pain strike (strike where total buyer payout across CE + PE is minimized)
   */
  calculateMaxPain(rows) {
    if (!rows || rows.length === 0) return null;
    let bestStrike = rows[0].strikePrice;
    let minPain = Infinity;

    for (const candidate of rows) {
      const expirySpot = candidate.strikePrice;
      let totalPain = 0;
      for (const r of rows) {
        if (expirySpot > r.strikePrice) {
          totalPain += (expirySpot - r.strikePrice) * (r.CE?.openInterest || 0);
        } else if (expirySpot < r.strikePrice) {
          totalPain += (r.strikePrice - expirySpot) * (r.PE?.openInterest || 0);
        }
      }
      if (totalPain < minPain) {
        minPain = totalPain;
        bestStrike = expirySpot;
      }
    }
    return bestStrike;
  }

  /**
   * Fetches live Option Chain (CE & PE) with PCR, Max Pain, OI Walls & ATM Scalp Picks
   */
  async getOptionChain(symbol = 'NIFTY', requestedExpiry = null, strikeWindow = 12) {
    const cleanSym = String(symbol || 'NIFTY').toUpperCase().trim();
    const meta = this.SUPPORTED_INDICES.find(i => i.symbol === cleanSym) || this.SUPPORTED_INDICES[0];
    const cacheKey = `${meta.symbol}_${requestedExpiry || 'NEAR'}_${strikeWindow}`;
    const now = Date.now();

    if (this.chainCache.has(cacheKey)) {
      const cached = this.chainCache.get(cacheKey);
      if ((now - cached.ts) < this.CHAIN_CACHE_MS) {
        return cached.data;
      }
    }

    // 1. Get available expiries
    const info = await this.nseGet(`https://www.nseindia.com/api/option-chain-contract-info?symbol=${encodeURIComponent(meta.symbol)}`);
    const expiryDates = info?.expiryDates || [];
    if (expiryDates.length === 0) {
      throw new Error(`No expiry dates returned by NSE for ${meta.symbol}`);
    }

    const activeExpiry = (requestedExpiry && expiryDates.includes(requestedExpiry)) ? requestedExpiry : expiryDates[0];

    // 2. Fetch full live chain for active expiry
    const v3 = await this.nseGet(`https://www.nseindia.com/api/option-chain-v3?type=Indices&symbol=${encodeURIComponent(meta.symbol)}&expiry=${encodeURIComponent(activeExpiry)}`);
    const rawRows = v3?.records?.data || [];
    if (rawRows.length === 0) {
      throw new Error(`Empty option chain from NSE for ${meta.symbol} (${activeExpiry})`);
    }

    const spot = Number(v3?.records?.underlyingValue || rawRows[0]?.CE?.underlyingValue || rawRows[0]?.PE?.underlyingValue || 0);
    const nseTimestamp = v3?.records?.timestamp || new Date().toISOString();

    // Sort all rows by strike
    const allRows = rawRows.slice().sort((a, b) => a.strikePrice - b.strikePrice);

    // Aggregate OI analytics across full chain
    let totalCeOI = 0, totalPeOI = 0;
    let totalCeChgOI = 0, totalPeChgOI = 0;
    let maxCeOI = -1, resistanceStrike = null;
    let maxPeOI = -1, supportStrike = null;

    let atmStrike = allRows[0].strikePrice;
    let minSpotDiff = Infinity;

    for (const r of allRows) {
      const ceOI = r.CE?.openInterest || 0;
      const peOI = r.PE?.openInterest || 0;
      totalCeOI += ceOI;
      totalPeOI += peOI;
      totalCeChgOI += r.CE?.changeinOpenInterest || 0;
      totalPeChgOI += r.PE?.changeinOpenInterest || 0;

      if (ceOI > maxCeOI) { maxCeOI = ceOI; resistanceStrike = r.strikePrice; }
      if (peOI > maxPeOI) { maxPeOI = peOI; supportStrike = r.strikePrice; }

      const diff = Math.abs(r.strikePrice - spot);
      if (diff < minSpotDiff) {
        minSpotDiff = diff;
        atmStrike = r.strikePrice;
      }
    }

    const pcr = totalCeOI > 0 ? Number((totalPeOI / totalCeOI).toFixed(2)) : 0;
    const pcrChg = totalCeChgOI > 0 ? Number((totalPeChgOI / totalCeChgOI).toFixed(2)) : null;
    const maxPain = this.calculateMaxPain(allRows);

    let marketBias = 'NEUTRAL / RANGE';
    let biasColor = '#f59e0b';
    if (pcr >= 1.15) { marketBias = 'BULLISH (PUT WRITING)'; biasColor = '#10b981'; }
    else if (pcr <= 0.85) { marketBias = 'BEARISH (CALL WRITING)'; biasColor = '#f43f5e'; }

    // Slice focused strike window around ATM (e.g. ATM +/- 12 strikes = 25 rows)
    const atmIdx = allRows.findIndex(r => r.strikePrice === atmStrike);
    const startIdx = Math.max(0, atmIdx - strikeWindow);
    const endIdx = Math.min(allRows.length, atmIdx + strikeWindow + 1);

    const mapLeg = (leg, strike, type) => {
      if (!leg) return null;
      const isITM = type === 'CE' ? strike < spot : strike > spot;
      return {
        identifier: leg.identifier,
        optionType: type,
        strikePrice: strike,
        ltp: Number((leg.lastPrice || 0).toFixed(2)),
        change: Number((leg.change || 0).toFixed(2)),
        pChange: Number((leg.pChange || 0).toFixed(2)),
        oi: leg.openInterest || 0,
        chgOi: leg.changeinOpenInterest || 0,
        volume: leg.totalTradedVolume || 0,
        iv: Number((leg.impliedVolatility || 0).toFixed(2)),
        bid: leg.buyPrice1 || 0,
        ask: leg.sellPrice1 || 0,
        isITM
      };
    };

    const strikes = allRows.slice(startIdx, endIdx).map(r => ({
      strikePrice: r.strikePrice,
      isATM: r.strikePrice === atmStrike,
      CE: mapLeg(r.CE, r.strikePrice, 'CE'),
      PE: mapLeg(r.PE, r.strikePrice, 'PE')
    }));

    const atmRow = strikes.find(s => s.isATM) || strikes[Math.floor(strikes.length / 2)];
    const payload = {
      symbol: meta.symbol,
      name: meta.name,
      lotSize: meta.lotSize,
      strikeStep: meta.strikeStep,
      spot: Number(spot.toFixed(2)),
      atmStrike,
      expiryDates: expiryDates.slice(0, 8),
      activeExpiry,
      nseTimestamp,
      updatedAt: new Date().toISOString(),
      analytics: {
        pcr,
        pcrChg,
        marketBias,
        biasColor,
        maxPain,
        supportStrike,
        supportPeOI: maxPeOI,
        resistanceStrike,
        resistanceCeOI: maxCeOI,
        totalCeOI,
        totalPeOI,
        totalCeChgOI,
        totalPeChgOI
      },
      atmPicks: {
        CE: atmRow?.CE || null,
        PE: atmRow?.PE || null
      },
      strikes
    };

    this.chainCache.set(cacheKey, { ts: now, data: payload });
    return payload;
  }

  // ==================== INTRADAY CE / PE CANDLE AGGREGATOR & 15-20pt SCALP ENGINE ====================

  ema(values, period) {
    const out = new Array(values.length).fill(null);
    if (values.length < period) return out;
    const k = 2 / (period + 1);
    let sum = 0;
    for (let i = 0; i < period; i++) sum += values[i];
    let val = sum / period;
    out[period - 1] = val;
    for (let i = period; i < values.length; i++) {
      val = values[i] * k + val * (1 - k);
      out[i] = val;
    }
    return out;
  }

  rsi(closes, period = 14) {
    const out = new Array(closes.length).fill(null);
    if (closes.length <= period) return out;
    let gains = 0, losses = 0;
    for (let i = 1; i <= period; i++) {
      const d = closes[i] - closes[i - 1];
      if (d >= 0) gains += d; else losses += -d;
    }
    let avgG = gains / period, avgL = losses / period;
    out[period] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
    for (let i = period + 1; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1];
      avgG = (avgG * (period - 1) + (d > 0 ? d : 0)) / period;
      avgL = (avgL * (period - 1) + (d < 0 ? -d : 0)) / period;
      out[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
    }
    return out;
  }

  atr(candles, period = 7) {
    const out = new Array(candles.length).fill(null);
    if (candles.length <= period) return out;
    const trs = [candles[0].high - candles[0].low];
    for (let i = 1; i < candles.length; i++) {
      trs.push(Math.max(
        candles[i].high - candles[i].low,
        Math.abs(candles[i].high - candles[i - 1].close),
        Math.abs(candles[i].low - candles[i - 1].close)
      ));
    }
    let sum = 0;
    for (let i = 1; i <= period; i++) sum += trs[i];
    let val = sum / period;
    out[period] = val;
    for (let i = period + 1; i < candles.length; i++) {
      val = (val * (period - 1) + trs[i]) / period;
      out[i] = val;
    }
    return out;
  }

  supertrend(candles, period = 7, mult = 2) {
    const len = candles.length;
    const atrArr = this.atr(candles, period);
    const line = new Array(len).fill(null);
    const dir = new Array(len).fill(0);
    let fU = 0, fL = 0;

    for (let i = period; i < len; i++) {
      if (atrArr[i] === null) continue;
      const hl2 = (candles[i].high + candles[i].low) / 2;
      const bU = hl2 + mult * atrArr[i];
      const bL = hl2 - mult * atrArr[i];

      if (i === period || line[i - 1] === null) {
        fU = bU; fL = bL;
        dir[i] = candles[i].close >= hl2 ? 1 : -1;
        line[i] = dir[i] === 1 ? fL : fU;
        continue;
      }

      const prevC = candles[i - 1].close;
      fU = (bU < fU || prevC > fU) ? bU : fU;
      fL = (bL > fL || prevC < fL) ? bL : fL;

      if (dir[i - 1] === -1 && candles[i].close > fU) dir[i] = 1;
      else if (dir[i - 1] === 1 && candles[i].close < fL) dir[i] = -1;
      else dir[i] = dir[i - 1];

      line[i] = dir[i] === 1 ? fL : fU;
    }
    return { line, dir };
  }

  /**
   * Parses NSE option chart-databyindex ticks into OHLC candles.
   * NOTE: NSE encodes IST clock time as UTC ms, so we subtract 19800s (5h30m)
   * to convert into true UTC Unix seconds for Lightweight Charts!
   */
  aggregateTicksToCandles(ticks, tfMinutes = 3) {
    const bucketSec = tfMinutes * 60;
    const IST_OFFSET_SEC = 19800; // 5h 30m
    const map = new Map();

    for (const [tsMs, priceRaw] of ticks) {
      const price = Number(priceRaw);
      if (!isFinite(price) || price <= 0) continue;
      const trueUnixSec = Math.floor(tsMs / 1000) - IST_OFFSET_SEC;
      const bucketTime = Math.floor(trueUnixSec / bucketSec) * bucketSec;

      if (!map.has(bucketTime)) {
        map.set(bucketTime, {
          time: bucketTime,
          open: price,
          high: price,
          low: price,
          close: price,
          ticks: 1
        });
      } else {
        const b = map.get(bucketTime);
        if (price > b.high) b.high = price;
        if (price < b.low) b.low = price;
        b.close = price;
        b.ticks++;
      }
    }

    return Array.from(map.values())
      .sort((a, b) => a.time - b.time)
      .map(c => ({
        time: c.time,
        open: Number(c.open.toFixed(2)),
        high: Number(c.high.toFixed(2)),
        low: Number(c.low.toFixed(2)),
        close: Number(c.close.toFixed(2)),
        volume: c.ticks
      }));
  }

  formatISTTime(unixSec) {
    return new Date(unixSec * 1000).toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  }

  /**
   * Fetches live intraday CE/PE option chart and computes 15-20pt Scalp Signals!
   */
  async getOptionScalpChart({ identifier, tfMinutes = 3, targetPts = 18, riskPts = 18, lotSize = 75 }) {
    if (!identifier) throw new Error('Option contract identifier is required');

    const tf = [1, 3, 5, 15].includes(Number(tfMinutes)) ? Number(tfMinutes) : 3;
    const tgt = Math.max(5, Math.min(100, Number(targetPts) || 18));
    const sl = Math.max(5, Math.min(100, Number(riskPts) || 18));
    const lot = Math.max(1, Number(lotSize) || 75);

    const data = await this.nseGet(`https://www.nseindia.com/api/chart-databyindex?index=${encodeURIComponent(identifier)}`);
    const ticks = data?.grapthData || [];
    if (ticks.length < 10) {
      throw new Error(`Not enough intraday tick data from NSE for ${identifier}`);
    }

    const candles = this.aggregateTicksToCandles(ticks, tf);
    if (candles.length < 15) {
      throw new Error(`Only ${candles.length} candles formed on ${tf}m. Try 1m or 3m timeframe.`);
    }

    const closes = candles.map(c => c.close);
    const ema9 = this.ema(closes, 9);
    const ema21 = this.ema(closes, 21);
    const rsi14 = this.rsi(closes, 14);
    const st = this.supertrend(candles, 7, 2);

    // Intraday TWAP (VWAP proxy from typical price)
    const twap = [];
    let cumTP = 0;
    for (let i = 0; i < candles.length; i++) {
      cumTP += (candles[i].high + candles[i].low + candles[i].close) / 3;
      twap.push(cumTP / (i + 1));
    }

    // ==================== NON-REPAINTING FIXED-POINT SCALP ENGINE (LONG ONLY FOR CE/PE BUYERS) ====================
    const markers = [];
    const trades = [];
    let open = null;
    const startBar = Math.min(22, Math.floor(candles.length * 0.25));

    for (let i = startBar; i < candles.length; i++) {
      const c = candles[i];
      const prev = candles[i - 1];
      const e9 = ema9[i], e9p = ema9[i - 1];
      const e21 = ema21[i], e21p = ema21[i - 1];
      const r = rsi14[i];
      const stD = st.dir[i], stDp = st.dir[i - 1];
      const tw = twap[i];

      // 1. Check exact Target (+tgt pts) / Stop Loss (-sl pts) on open option trade
      if (open && i > open.entryIdx) {
        let exitPrice = null;
        let reason = null;

        // Conservative: check SL before Target if both hit in same candle
        if (c.low <= open.slPrice) {
          exitPrice = open.slPrice;
          reason = 'SL HIT';
        } else if (c.high >= open.targetPrice) {
          exitPrice = open.targetPrice;
          reason = 'TARGET HIT';
        }

        if (exitPrice !== null) {
          const pts = Number((exitPrice - open.entryPrice).toFixed(2));
          const isWin = pts > 0;
          const completed = {
            entryTime: open.entryTime,
            entryLabel: this.formatISTTime(open.entryTime),
            entryPrice: open.entryPrice,
            targetPrice: open.targetPrice,
            slPrice: open.slPrice,
            exitTime: c.time,
            exitLabel: this.formatISTTime(c.time),
            exitPrice: Number(exitPrice.toFixed(2)),
            points: pts,
            pnlPerLot: Math.round(pts * lot),
            barsHeld: i - open.entryIdx,
            reason,
            result: isWin ? 'WIN' : 'LOSS',
            entryReason: open.entryReason
          };
          trades.push(completed);

          markers.push({
            time: c.time,
            position: 'aboveBar',
            color: isWin ? '#10b981' : '#f43f5e',
            shape: 'circle',
            text: `${isWin ? 'TGT +' : 'SL '}${pts.toFixed(1)}pt`
          });
          open = null;
        }
      }

      // 2. Evaluate fresh BUY signal (option buyer momentum entry!)
      if (!open && e9 !== null && e21 !== null && r !== null) {
        const aboveTwap = c.close >= tw * 0.99;
        const emaCrossUp = e9 > e21 && e9p <= e21p;
        const stFlipUp = stD === 1 && stDp === -1 && c.close >= e9;
        const pullbackBounce = e9 > e21 && stD === 1 && prev.low <= e21p * 1.015 && c.close > e9 && c.close > c.open;

        if (aboveTwap && (emaCrossUp || stFlipUp || pullbackBounce) && r >= 48 && r <= 75) {
          const entry = Number(c.close.toFixed(2));
          const targetPrice = Number((entry + tgt).toFixed(2));
          const slPrice = Number(Math.max(0.05, entry - sl).toFixed(2));
          const reason = emaCrossUp ? 'EMA 9/21 Cross + Mom' : stFlipUp ? 'Supertrend Flip UP' : 'EMA 21 Pullback Bounce';

          open = {
            entryIdx: i,
            entryTime: c.time,
            entryPrice: entry,
            targetPrice,
            slPrice,
            entryReason: reason
          };

          markers.push({
            time: c.time,
            position: 'belowBar',
            color: '#10b981',
            shape: 'arrowUp',
            text: `BUY @ ${entry.toFixed(1)}`
          });
        }
      }
    }

    const total = trades.length;
    const wins = trades.filter(t => t.result === 'WIN').length;
    const losses = total - wins;
    const winRate = total > 0 ? Number(((wins / total) * 100).toFixed(1)) : 0;
    const netPoints = Number(trades.reduce((s, t) => s + t.points, 0).toFixed(2));
    const netPnlPerLot = Math.round(netPoints * lot);
    const grossWinPts = trades.filter(t => t.points > 0).reduce((s, t) => s + t.points, 0);
    const grossLossPts = Math.abs(trades.filter(t => t.points < 0).reduce((s, t) => s + t.points, 0));
    const profitFactor = grossLossPts > 0 ? Number((grossWinPts / grossLossPts).toFixed(2)) : grossWinPts > 0 ? 9.99 : 0;
    const avgPointsPerTrade = total > 0 ? Number((netPoints / total).toFixed(2)) : 0;
    const avgHoldMins = total > 0 ? Math.round((trades.reduce((s, t) => s + t.barsHeld, 0) / total) * tf) : 0;

    // Max consecutive wins / losses
    let maxWinStreak = 0, maxLossStreak = 0, cw = 0, cl = 0;
    for (const t of trades) {
      if (t.result === 'WIN') { cw++; cl = 0; if (cw > maxWinStreak) maxWinStreak = cw; }
      else { cl++; cw = 0; if (cl > maxLossStreak) maxLossStreak = cl; }
    }

    const lastIdx = candles.length - 1;
    const last = candles[lastIdx];
    let activeTrade = null;
    if (open) {
      const livePts = Number((last.close - open.entryPrice).toFixed(2));
      activeTrade = {
        entryTime: open.entryTime,
        entryLabel: this.formatISTTime(open.entryTime),
        entryPrice: open.entryPrice,
        targetPrice: open.targetPrice,
        slPrice: open.slPrice,
        currentPrice: last.close,
        livePoints: livePts,
        livePnlPerLot: Math.round(livePts * lot),
        ptsToTarget: Number((open.targetPrice - last.close).toFixed(2)),
        ptsToSL: Number((last.close - open.slPrice).toFixed(2)),
        entryReason: open.entryReason
      };
    }

    // Build detailed live "Reason to Buy" checklist for this option strike
    const lastE9 = ema9[lastIdx];
    const lastE21 = ema21[lastIdx];
    const lastRsi = rsi14[lastIdx];
    const lastStDir = st.dir[lastIdx];
    const lastTwap = twap[lastIdx];
    const isCE = String(identifier).includes('CE');

    const checklist = [
      {
        label: 'EMA 9 > EMA 21 Momentum',
        actual: lastE9 !== null && lastE21 !== null ? `₹${lastE9.toFixed(1)} vs ₹${lastE21.toFixed(1)}` : 'N/A',
        pass: lastE9 !== null && lastE21 !== null && lastE9 > lastE21
      },
      {
        label: 'Supertrend (7,2) Bullish',
        actual: lastStDir === 1 ? 'BULLISH (+1)' : lastStDir === -1 ? 'BEARISH (-1)' : 'NEUTRAL',
        pass: lastStDir === 1
      },
      {
        label: 'Premium Above TWAP (Value Zone)',
        actual: `₹${last.close.toFixed(1)} vs ₹${lastTwap.toFixed(1)}`,
        pass: last.close >= lastTwap * 0.995
      },
      {
        label: 'RSI (14) Healthy Buyer Zone (48–75)',
        actual: lastRsi !== null ? `${lastRsi.toFixed(1)}` : 'N/A',
        pass: lastRsi !== null && lastRsi >= 48 && lastRsi <= 75
      },
      {
        label: 'Positive Intraday Trend (Close > Day Open)',
        actual: `₹${last.close.toFixed(1)} vs ₹${candles[0].open.toFixed(1)}`,
        pass: last.close >= candles[0].open
      },
      {
        label: 'Today Backtest Edge (WR ≥ 50% or Net ≥ 0)',
        actual: total > 0 ? `${winRate}% (${netPoints >= 0 ? '+' : ''}${netPoints}pt)` : 'No prior signal',
        pass: total === 0 || winRate >= 50 || netPoints >= 0
      }
    ];

    const passedCount = checklist.filter(c => c.pass).length;
    const score = Math.min(100, Math.round(
      (passedCount / checklist.length) * 65 +
      (activeTrade ? 20 : 0) +
      (total > 0 ? Math.min(15, Math.max(-10, (winRate - 45) * 0.4)) : 5)
    ));

    let entryVerdict = '🔴 AVOID / WEAK PREMIUM';
    let entryColor = '#f43f5e';
    let reasonSummary = `Premium is losing momentum (only ${passedCount}/${checklist.length} checks bullish). High theta-decay risk — avoid entering this ${isCE ? 'CE' : 'PE'} until trend turns up.`;
    if (activeTrade && passedCount >= 4) {
      entryVerdict = `🟢 ACTIVE BUY (${isCE ? 'CE' : 'PE'})`;
      entryColor = '#10b981';
      reasonSummary = `Live BUY triggered at ₹${activeTrade.entryPrice.toFixed(2)} (${activeTrade.entryReason}) with ${passedCount}/${checklist.length} bullish confirmations. Target +${tgt} pts (₹${activeTrade.targetPrice.toFixed(2)}) | SL -${sl} pts (₹${activeTrade.slPrice.toFixed(2)}).`;
    } else if (passedCount >= 5) {
      entryVerdict = `⚡ READY TO ENTER (${isCE ? 'CE' : 'PE'})`;
      entryColor = '#06b6d4';
      reasonSummary = `Strong premium structure (${passedCount}/${checklist.length} checks bullish, Supertrend UP, above TWAP). Watch next green ${tf}m candle closing above ₹${last.high.toFixed(1)} to enter for +${tgt} pts.`;
    } else if (passedCount >= 3) {
      entryVerdict = `🟡 WATCH PULLBACK`;
      entryColor = '#f59e0b';
      reasonSummary = `Mixed structure (${passedCount}/${checklist.length} checks bullish). Wait for EMA 9 > EMA 21 and Supertrend flip UP before risking ${sl} pts.`;
    }

    const pickLine = (arr) => candles
      .map((c, idx) => (arr[idx] !== null && isFinite(arr[idx]) ? { time: c.time, value: Number(arr[idx].toFixed(2)) } : null))
      .filter(Boolean);

    return {
      identifier,
      name: data?.name || identifier,
      optionType: isCE ? 'CE' : 'PE',
      prevClose: Number(data?.closePrice || candles[0].open),
      timeframeMinutes: tf,
      targetPts: tgt,
      riskPts: sl,
      lotSize: lot,
      riskRupeesPerLot: Math.round(sl * lot),
      targetRupeesPerLot: Math.round(tgt * lot),
      ticksCount: ticks.length,
      candlesCount: candles.length,
      updatedAt: new Date().toISOString(),
      latestBar: {
        time: last.time,
        label: this.formatISTTime(last.time),
        open: last.open,
        high: last.high,
        low: last.low,
        close: last.close,
        dayChangePts: Number((last.close - (data?.closePrice || candles[0].open)).toFixed(2)),
        supertrendDir: st.dir[lastIdx] === 1 ? 'BULLISH' : st.dir[lastIdx] === -1 ? 'BEARISH' : 'NEUTRAL',
        rsi14: rsi14[lastIdx] !== null ? Number(rsi14[lastIdx].toFixed(1)) : null,
        ema9: ema9[lastIdx] !== null ? Number(ema9[lastIdx].toFixed(2)) : null,
        ema21: ema21[lastIdx] !== null ? Number(ema21[lastIdx].toFixed(2)) : null,
        twap: Number(twap[lastIdx].toFixed(2))
      },
      activeTrade,
      reasonToBuy: {
        score,
        passedCount,
        totalCount: checklist.length,
        verdict: entryVerdict,
        color: entryColor,
        summary: reasonSummary,
        checklist
      },
      stats: {
        totalTrades: total,
        wins,
        losses,
        winRate,
        profitFactor,
        avgPointsPerTrade,
        avgHoldMins,
        maxWinStreak,
        maxLossStreak,
        netPoints,
        netPnlPerLot
      },
      candles,
      overlays: {
        ema9: pickLine(ema9),
        ema21: pickLine(ema21),
        twap: pickLine(twap),
        supertrend: candles.map((c, idx) => (st.line[idx] !== null && isFinite(st.line[idx])
          ? { time: c.time, value: Number(st.line[idx].toFixed(2)), color: st.dir[idx] === 1 ? '#10b981' : '#f43f5e' }
          : null)).filter(Boolean)
      },
      markers,
      trades: trades.slice().reverse()
    };
  }

  /**
   * Smart Strike Advisor:
   * Scans the 6 most liquid strikes around ATM (ATM-1, ATM, ATM+1 for CE & PE)
   * using real NSE option ticks + live Option Chain OI/PCR/Spread analytics,
   * and tells the trader clearly WHICH exact option chart to enter (or WAIT)!
   */
  async recommendBestStrikes({ symbol = 'NIFTY', expiry = null, tfMinutes = 3, targetPts = 18, riskPts = 18 }) {
    const chain = await this.getOptionChain(symbol, expiry, 8);
    const atmIdx = chain.strikes.findIndex(s => s.isATM);
    const center = atmIdx >= 0 ? atmIdx : Math.floor(chain.strikes.length / 2);
    const slice = chain.strikes.slice(Math.max(0, center - 1), Math.min(chain.strikes.length, center + 2));

    const candidates = [];
    for (const row of slice) {
      if (row.CE?.identifier) candidates.push({ leg: row.CE, isATM: row.isATM });
      if (row.PE?.identifier) candidates.push({ leg: row.PE, isATM: row.isATM });
    }

    const evaluated = await Promise.all(
      candidates.map(async ({ leg, isATM }) => {
        try {
          const chart = await this.getOptionScalpChart({
            identifier: leg.identifier,
            tfMinutes,
            targetPts,
            riskPts,
            lotSize: chain.lotSize
          });

          const spread = leg.ask > 0 && leg.bid > 0 ? Number((leg.ask - leg.bid).toFixed(2)) : 0;
          const pcr = chain.analytics.pcr;
          const alignedWithPcr = (leg.optionType === 'CE' && pcr >= 1.05) || (leg.optionType === 'PE' && pcr <= 0.95);
          const bonusPcr = alignedWithPcr ? 8 : 0;
          const bonusAtm = isATM ? 5 : 0;
          const bonusSpread = spread > 0 && spread <= 1.0 ? 4 : spread > 2.5 ? -5 : 0;
          const totalScore = Math.min(100, Math.max(0, chart.reasonToBuy.score + bonusPcr + bonusAtm + bonusSpread));

          const bullets = [];
          if (chart.activeTrade) bullets.push(`Live BUY active @ ₹${chart.activeTrade.entryPrice.toFixed(1)} (${chart.activeTrade.entryReason})`);
          if (chart.latestBar.supertrendDir === 'BULLISH') bullets.push(`Supertrend (7,2) BULLISH on ${chart.timeframeMinutes}m`);
          if (chart.latestBar.ema9 > chart.latestBar.ema21) bullets.push(`EMA 9 > EMA 21 upward momentum`);
          if (chart.latestBar.close >= chart.latestBar.twap) bullets.push(`Trading above TWAP (₹${chart.latestBar.twap.toFixed(1)})`);
          if (alignedWithPcr) bullets.push(`PCR ${pcr} confirms ${leg.optionType === 'CE' ? 'bullish' : 'bearish'} chain bias`);
          if (chart.stats.totalTrades > 0) bullets.push(`Today: ${chart.stats.wins}W/${chart.stats.losses}L (${chart.stats.netPoints >= 0 ? '+' : ''}${chart.stats.netPoints} pts)`);
          if (bullets.length === 0) bullets.push(`Weak momentum — wait for EMA/Supertrend flip UP`);

          return {
            identifier: leg.identifier,
            label: `${chain.symbol} ${leg.strikePrice} ${leg.optionType}`,
            optionType: leg.optionType,
            strikePrice: leg.strikePrice,
            isATM,
            ltp: chart.latestBar.close,
            iv: leg.iv,
            oi: leg.oi,
            volume: leg.volume,
            spread,
            lotSize: chain.lotSize,
            score: totalScore,
            verdict: chart.reasonToBuy.verdict,
            color: chart.reasonToBuy.color,
            passedCount: chart.reasonToBuy.passedCount,
            totalCount: chart.reasonToBuy.totalCount,
            alignedWithPcr,
            hasActiveTrade: Boolean(chart.activeTrade),
            activeTrade: chart.activeTrade,
            todayStats: chart.stats,
            reasons: bullets.slice(0, 4)
          };
        } catch (_) {
          return null;
        }
      })
    );

    const clean = evaluated.filter(Boolean).sort((a, b) => b.score - a.score);
    const bestCE = clean.find(c => c.optionType === 'CE') || null;
    const bestPE = clean.find(c => c.optionType === 'PE') || null;
    const topPick = clean[0] || null;

    let actionDirective = 'WAIT — No clean 15–20pt option momentum setup right now.';
    let directiveTone = 'WAIT';
    if (topPick && topPick.score >= 70) {
      actionDirective = topPick.hasActiveTrade
        ? `ENTER ${topPick.label} (Active BUY @ ₹${topPick.activeTrade.entryPrice.toFixed(2)} • TGT ₹${topPick.activeTrade.targetPrice.toFixed(2)} / SL ₹${topPick.activeTrade.slPrice.toFixed(2)})`
        : `FOCUS ON ${topPick.label} (Score ${topPick.score}/100 • Strongest Momentum)`;
      directiveTone = topPick.optionType;
    } else if (topPick && topPick.score >= 52) {
      actionDirective = `WATCH ${topPick.label} (Score ${topPick.score}/100 — wait for Supertrend/EMA confirmation)`;
      directiveTone = 'WATCH';
    }

    return {
      symbol: chain.symbol,
      spot: chain.spot,
      atmStrike: chain.atmStrike,
      activeExpiry: chain.activeExpiry,
      pcr: chain.analytics.pcr,
      marketBias: chain.analytics.marketBias,
      targetPts: Number(targetPts) || 18,
      riskPts: Number(riskPts) || 18,
      timeframeMinutes: Number(tfMinutes) || 3,
      actionDirective,
      directiveTone,
      topPick,
      bestCE,
      bestPE,
      allEvaluated: clean,
      updatedAt: new Date().toISOString()
    };
  }

  /**
   * 30-Day REAL Spot-Proxy Backtest (via Yahoo Finance 5m bars):
   * Because NSE free API provides only today's option ticks, this runs our EXACT
   * momentum scalp engine on 30 days of REAL index 5m spot candles, scaling the
   * user's option target/risk points by ATM Delta (~0.50).
   * Example: 18pt option target/SL ≈ 36pt spot move on an ATM option!
   */
  async getProxyMultiDayBacktest({ symbol = 'NIFTY', targetPts = 18, riskPts = 18 }) {
    const meta = this.SUPPORTED_INDICES.find(i => i.symbol === String(symbol).toUpperCase()) || this.SUPPORTED_INDICES[0];
    const tgtOpt = Math.max(5, Math.min(100, Number(targetPts) || 18));
    const slOpt = Math.max(5, Math.min(100, Number(riskPts) || 18));
    const delta = meta.delta || 0.5;
    const key = `${meta.symbol}_${tgtOpt}_${slOpt}`;
    const now = Date.now();

    if (this.proxyBacktestCache.has(key)) {
      const c = this.proxyBacktestCache.get(key);
      if ((now - c.ts) < this.PROXY_CACHE_MS) return c.data;
    }

    const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(meta.yahoo)}?range=30d&interval=5m`;
    const res = await axios.get(url, { timeout: 12000, headers: { 'User-Agent': this.USER_AGENT } });
    const chart = res.data?.chart?.result?.[0];
    if (!chart || !chart.timestamp || chart.timestamp.length < 100) {
      throw new Error(`Insufficient 30-day spot history for ${meta.symbol}`);
    }

    const ts = chart.timestamp;
    const q = chart.indicators?.quote?.[0] || {};
    const candles = [];
    for (let i = 0; i < ts.length; i++) {
      if (q.open?.[i] == null || q.high?.[i] == null || q.low?.[i] == null || q.close?.[i] == null) continue;
      candles.push({
        time: ts[i],
        open: Number(q.open[i]),
        high: Number(q.high[i]),
        low: Number(q.low[i]),
        close: Number(q.close[i])
      });
    }

    const closes = candles.map(c => c.close);
    const ema9 = this.ema(closes, 9);
    const ema21 = this.ema(closes, 21);
    const rsi14 = this.rsi(closes, 14);
    const st = this.supertrend(candles, 7, 2);

    const tgtSpot = tgtOpt / delta;
    const slSpot = slOpt / delta;
    const trades = [];
    let open = null;

    for (let i = 25; i < candles.length; i++) {
      const c = candles[i];
      const prev = candles[i - 1];
      const e9 = ema9[i], e9p = ema9[i - 1], e21 = ema21[i], e21p = ema21[i - 1];
      const r = rsi14[i], stD = st.dir[i], stDp = st.dir[i - 1];

      if (open && i > open.entryIdx) {
        let exitOptPts = null;
        let hit = null;
        if (open.type === 'CE') {
          if (c.low <= open.slSpot) { exitOptPts = -slOpt; hit = 'SL'; }
          else if (c.high >= open.tgtSpot) { exitOptPts = tgtOpt; hit = 'TGT'; }
        } else {
          if (c.high >= open.slSpot) { exitOptPts = -slOpt; hit = 'SL'; }
          else if (c.low <= open.tgtSpot) { exitOptPts = tgtOpt; hit = 'TGT'; }
        }
        if (exitOptPts !== null) {
          trades.push({
            type: open.type,
            hit,
            optPts: exitOptPts,
            barsHeld: i - open.entryIdx,
            date: new Date(c.time * 1000).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })
          });
          open = null;
        }
      }

      if (!open && e9 !== null && e21 !== null && r !== null) {
        const bullCross = e9 > e21 && e9p <= e21p;
        const bullFlip = stD === 1 && stDp === -1 && c.close >= e9;
        const bullPull = e9 > e21 && stD === 1 && prev.low <= e21p * 1.001 && c.close > e9 && c.close > c.open;

        const bearCross = e9 < e21 && e9p >= e21p;
        const bearFlip = stD === -1 && stDp === 1 && c.close <= e9;
        const bearPull = e9 < e21 && stD === -1 && prev.high >= e21p * 0.999 && c.close < e9 && c.close < c.open;

        if ((bullCross || bullFlip || bullPull) && r >= 48 && r <= 74) {
          open = { type: 'CE', entryIdx: i, tgtSpot: c.close + tgtSpot, slSpot: c.close - slSpot };
        } else if ((bearCross || bearFlip || bearPull) && r >= 26 && r <= 52) {
          open = { type: 'PE', entryIdx: i, tgtSpot: c.close - tgtSpot, slSpot: c.close + slSpot };
        }
      }
    }

    const total = trades.length;
    const wins = trades.filter(t => t.hit === 'TGT').length;
    const losses = total - wins;
    const winRate = total > 0 ? Number(((wins / total) * 100).toFixed(1)) : 0;

    const ceTrades = trades.filter(t => t.type === 'CE');
    const peTrades = trades.filter(t => t.type === 'PE');
    const ceWR = ceTrades.length > 0 ? Number(((ceTrades.filter(t => t.hit === 'TGT').length / ceTrades.length) * 100).toFixed(1)) : 0;
    const peWR = peTrades.length > 0 ? Number(((peTrades.filter(t => t.hit === 'TGT').length / peTrades.length) * 100).toFixed(1)) : 0;

    const netOptPts = Number(trades.reduce((s, t) => s + t.optPts, 0).toFixed(1));
    const grossWin = trades.filter(t => t.optPts > 0).reduce((s, t) => s + t.optPts, 0);
    const grossLoss = Math.abs(trades.filter(t => t.optPts < 0).reduce((s, t) => s + t.optPts, 0));
    const profitFactor = grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 9.99 : 0;

    // Max drawdown in option points
    let eq = 0, peak = 0, maxDD = 0;
    for (const t of trades) {
      eq += t.optPts;
      if (eq > peak) peak = eq;
      if (peak - eq > maxDD) maxDD = peak - eq;
    }

    const avgHoldMins = total > 0 ? Math.round((trades.reduce((s, t) => s + t.barsHeld, 0) / total) * 5) : 0;
    const uniqueDays = new Set(trades.map(t => t.date)).size;

    const payload = {
      symbol: meta.symbol,
      lotSize: meta.lotSize,
      periodLabel: 'Last 30 Days (Real 5m Index Candles)',
      assumedDelta: delta,
      targetOptPts: tgtOpt,
      riskOptPts: slOpt,
      equivSpotTargetPts: Number(tgtSpot.toFixed(1)),
      equivSpotSlPts: Number(slSpot.toFixed(1)),
      barsAnalyzed: candles.length,
      tradingDays: uniqueDays,
      totalTrades: total,
      wins,
      losses,
      winRate,
      profitFactor,
      netOptPoints: netOptPts,
      netRupeesPerLot: Math.round(netOptPts * meta.lotSize),
      maxDrawdownPts: Number(maxDD.toFixed(1)),
      avgHoldMins,
      ceBreakdown: { trades: ceTrades.length, winRate: ceWR },
      peBreakdown: { trades: peTrades.length, winRate: peWR },
      disclaimer: `Computed live on ${candles.length} real ${meta.symbol} 5m spot candles (ATM Δ≈${delta}: +${tgtOpt}pt option ≈ +${tgtSpot.toFixed(0)}pt spot). Real option results vary with theta decay & IV crush.`
    };

    this.proxyBacktestCache.set(key, { ts: now, data: payload });
    return payload;
  }
}

module.exports = new OptionsService();
