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
      { symbol: 'NIFTY', name: 'NIFTY 50', lotSize: 75, strikeStep: 50 },
      { symbol: 'BANKNIFTY', name: 'BANK NIFTY', lotSize: 30, strikeStep: 100 },
      { symbol: 'FINNIFTY', name: 'FIN NIFTY', lotSize: 65, strikeStep: 50 },
      { symbol: 'MIDCPNIFTY', name: 'MIDCAP NIFTY', lotSize: 120, strikeStep: 25 }
    ];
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

    const pickLine = (arr) => candles
      .map((c, idx) => (arr[idx] !== null && isFinite(arr[idx]) ? { time: c.time, value: Number(arr[idx].toFixed(2)) } : null))
      .filter(Boolean);

    return {
      identifier,
      name: data?.name || identifier,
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
      stats: {
        totalTrades: total,
        wins,
        losses,
        winRate,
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
}

module.exports = new OptionsService();
