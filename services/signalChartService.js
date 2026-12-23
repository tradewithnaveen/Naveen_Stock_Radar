const axios = require('axios');

/**
 * Live Signal & Backtest Chart Engine
 *
 * Works for ANY NSE/BSE stock or Indian Index across ANY timeframe:
 *   1m, 5m, 15m, 30m, 1h, 1d, 1wk
 *
 * Features:
 *   - Strict zero-repainting bar-by-bar evaluation (entry at closed signal candle, exits checked on subsequent bars)
 *   - Dual-Tranche institutional exit management (50% booked at T1 + SL moved to Breakeven; 50% runner to T2 / trailing flip)
 *   - 4 Real Strategies + live comparison on the exact fetched candles:
 *       1. CONFLUENCE_PRO    (EMA 9/21 + Supertrend + EMA 200 + RSI + ADX)
 *       2. SUPERTREND_EMA200 (Supertrend 10,3 flips aligned with EMA 200)
 *       3. VWAP_PULLBACK     (Session-reset IST VWAP + EMA 9/21 intraday momentum)
 *       4. MEAN_REVERSION    (Bollinger Bands 20,2 + RSI 14 oversold/overbought bounce)
 *   - Honest empirical backtest metrics computed live (ZERO hardcoded fake win rates!)
 */
class SignalChartService {
  constructor() {
    this.client = axios.create({
      timeout: 12000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });

    this.INDEX_MAP = {
      'NIFTY': { yahoo: '^NSEI', label: 'NIFTY 50', type: 'INDEX' },
      'NIFTY50': { yahoo: '^NSEI', label: 'NIFTY 50', type: 'INDEX' },
      'NIFTY 50': { yahoo: '^NSEI', label: 'NIFTY 50', type: 'INDEX' },
      'BANKNIFTY': { yahoo: '^NSEBANK', label: 'BANK NIFTY', type: 'INDEX' },
      'BANK NIFTY': { yahoo: '^NSEBANK', label: 'BANK NIFTY', type: 'INDEX' },
      'FINNIFTY': { yahoo: 'NIFTY_FIN_SERVICE.NS', label: 'FINNIFTY', type: 'INDEX' },
      'SENSEX': { yahoo: '^BSESN', label: 'SENSEX', type: 'INDEX' },
      'NIFTYIT': { yahoo: '^CNXIT', label: 'NIFTY IT', type: 'INDEX' },
      'NIFTY IT': { yahoo: '^CNXIT', label: 'NIFTY IT', type: 'INDEX' },
      'NIFTYAUTO': { yahoo: '^CNXAUTO', label: 'NIFTY AUTO', type: 'INDEX' },
      'NIFTY AUTO': { yahoo: '^CNXAUTO', label: 'NIFTY AUTO', type: 'INDEX' },
      'NIFTYPHARMA': { yahoo: '^CNXPHARMA', label: 'NIFTY PHARMA', type: 'INDEX' },
      'NIFTY PHARMA': { yahoo: '^CNXPHARMA', label: 'NIFTY PHARMA', type: 'INDEX' },
      'MIDCAP50': { yahoo: '^NSEMDCP50', label: 'NIFTY MIDCAP 50', type: 'INDEX' },
      'INDIAVIX': { yahoo: '^INDIAVIX', label: 'INDIA VIX', type: 'INDEX' },
      'INDIA VIX': { yahoo: '^INDIAVIX', label: 'INDIA VIX', type: 'INDEX' }
    };

    this.TIMEFRAME_MAP = {
      '1m':  { interval: '1m',  range: '7d',  isIntraday: true,  label: '1 Min' },
      '5m':  { interval: '5m',  range: '30d', isIntraday: true,  label: '5 Min' },
      '15m': { interval: '15m', range: '60d', isIntraday: true,  label: '15 Min' },
      '30m': { interval: '30m', range: '60d', isIntraday: true,  label: '30 Min' },
      '1h':  { interval: '1h',  range: '1y',  isIntraday: true,  label: '1 Hour' },
      '1d':  { interval: '1d',  range: '2y',  isIntraday: false, label: '1 Day' },
      '1wk': { interval: '1wk', range: '5y',  isIntraday: false, label: '1 Week' }
    };

    this.STRATEGY_META = {
      CONFLUENCE_PRO: {
        id: 'CONFLUENCE_PRO',
        name: 'Confluence Pro (EMA + Supertrend + RSI + ADX)',
        shortName: 'Confluence Pro',
        description: 'Trend-aligned entries when EMA 9/21, EMA 200, Supertrend(10,3), RSI(14) and ADX(14) align. Books 50% at T1 (1.2R) and moves SL to breakeven.'
      },
      SUPERTREND_EMA200: {
        id: 'SUPERTREND_EMA200',
        name: 'Supertrend (10,3) + EMA 200 Trend Rider',
        shortName: 'Supertrend + 200',
        description: 'Classic Indian market trend follower. Enters on Supertrend flips only in the direction of the EMA 200 macro bias.'
      },
      VWAP_PULLBACK: {
        id: 'VWAP_PULLBACK',
        name: 'VWAP + EMA 9/21 Intraday Pullback',
        shortName: 'VWAP Pullback',
        description: 'High-probability intraday pullback setup around session-reset IST VWAP (uses 20-bar rolling VWAP on Daily/Weekly).'
      },
      MEAN_REVERSION: {
        id: 'MEAN_REVERSION',
        name: 'Bollinger (20,2) + RSI(14) Bounce',
        shortName: 'BB + RSI Bounce',
        description: 'Range-bound reversal system entering when price reclaims the Bollinger Band after RSI extreme exhaustion. Targets middle band (T1) & opposite band (T2).'
      }
    };

    this.QUICK_SYMBOLS = [
      { symbol: 'NIFTY 50', type: 'INDEX' },
      { symbol: 'BANK NIFTY', type: 'INDEX' },
      { symbol: 'FINNIFTY', type: 'INDEX' },
      { symbol: 'SENSEX', type: 'INDEX' },
      { symbol: 'NIFTY IT', type: 'INDEX' },
      { symbol: 'NIFTY AUTO', type: 'INDEX' },
      { symbol: 'RELIANCE', type: 'STOCK' },
      { symbol: 'HDFCBANK', type: 'STOCK' },
      { symbol: 'BEL', type: 'STOCK' },
      { symbol: 'TRENT', type: 'STOCK' },
      { symbol: 'TITAN', type: 'STOCK' },
      { symbol: 'INFY', type: 'STOCK' }
    ];
  }

  getQuickSymbols() {
    return this.QUICK_SYMBOLS;
  }

  getStrategies() {
    return Object.values(this.STRATEGY_META);
  }

  resolveSymbol(rawSymbol, exchange = 'NSE') {
    const clean = String(rawSymbol || 'NIFTY 50').toUpperCase().trim();
    if (this.INDEX_MAP[clean]) {
      return {
        displaySymbol: this.INDEX_MAP[clean].label,
        yahooSymbol: this.INDEX_MAP[clean].yahoo,
        type: 'INDEX',
        exchange: clean === 'SENSEX' ? 'BSE' : 'NSE'
      };
    }
    const stripped = clean.replace(/\.NS|\.BO$/i, '').trim();
    if (stripped.startsWith('^')) {
      return { displaySymbol: stripped, yahooSymbol: stripped, type: 'INDEX', exchange: 'NSE' };
    }
    const suffix = exchange === 'BSE' ? '.BO' : '.NS';
    return {
      displaySymbol: stripped,
      yahooSymbol: `${stripped}${suffix}`,
      type: 'STOCK',
      exchange: exchange === 'BSE' ? 'BSE' : 'NSE'
    };
  }

  formatIST(unixSec, isIntraday) {
    const d = new Date(unixSec * 1000);
    if (!isIntraday) {
      return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
    }
    return d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  }

  getISTDateKey(unixSec) {
    return new Date(unixSec * 1000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  }

  async fetchCandles(rawSymbol, exchange = 'NSE', timeframe = '15m') {
    const tf = this.TIMEFRAME_MAP[timeframe] || this.TIMEFRAME_MAP['15m'];
    const resolved = this.resolveSymbol(rawSymbol, exchange);

    let url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(resolved.yahooSymbol)}?range=${tf.range}&interval=${tf.interval}`;
    let res;
    try {
      res = await this.client.get(url);
    } catch (err) {
      if (resolved.type === 'STOCK' && resolved.exchange === 'NSE') {
        resolved.yahooSymbol = `${resolved.displaySymbol}.BO`;
        resolved.exchange = 'BSE';
        url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(resolved.yahooSymbol)}?range=${tf.range}&interval=${tf.interval}`;
        res = await this.client.get(url);
      } else {
        throw err;
      }
    }

    const chart = res.data?.chart?.result?.[0];
    if (!chart || !chart.timestamp || chart.timestamp.length < 30) {
      throw new Error(`Insufficient candle data for ${resolved.displaySymbol} on ${tf.label}`);
    }

    const timestamps = chart.timestamp;
    const q = chart.indicators?.quote?.[0] || {};
    const meta = chart.meta || {};
    const byTime = new Map();

    for (let i = 0; i < timestamps.length; i++) {
      const o = q.open?.[i];
      const h = q.high?.[i];
      const l = q.low?.[i];
      const c = q.close?.[i];
      const v = q.volume?.[i];
      if (o == null || h == null || l == null || c == null || h <= 0 || l <= 0 || c <= 0) continue;

      const ts = timestamps[i];
      const chartTime = tf.isIntraday ? ts : new Date(ts * 1000).toISOString().split('T')[0];

      // Deduplicate by chartTime (Lightweight Charts strictly requires unique ascending times)
      byTime.set(chartTime, {
        time: chartTime,
        ts,
        dateKey: this.getISTDateKey(ts),
        open: Number(o.toFixed(2)),
        high: Number(h.toFixed(2)),
        low: Number(l.toFixed(2)),
        close: Number(c.toFixed(2)),
        volume: typeof v === 'number' && v >= 0 ? v : 0
      });
    }

    const candles = Array.from(byTime.values()).sort((a, b) => a.ts - b.ts);
    if (candles.length < 35) {
      throw new Error(`Not enough clean candles (${candles.length}) for ${resolved.displaySymbol} on ${tf.label}`);
    }

    return { resolved, tf, meta, candles };
  }

  // ==================== NON-REPAINTING INDICATORS ====================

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

  sma(values, period) {
    const out = new Array(values.length).fill(null);
    if (values.length < period) return out;
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      sum += values[i];
      if (i >= period) sum -= values[i - period];
      if (i >= period - 1) out[i] = sum / period;
    }
    return out;
  }

  atr(candles, period = 14) {
    const out = new Array(candles.length).fill(null);
    if (candles.length <= period) return out;
    const trs = new Array(candles.length).fill(0);
    trs[0] = candles[0].high - candles[0].low;
    for (let i = 1; i < candles.length; i++) {
      trs[i] = Math.max(
        candles[i].high - candles[i].low,
        Math.abs(candles[i].high - candles[i - 1].close),
        Math.abs(candles[i].low - candles[i - 1].close)
      );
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

  rsi(closes, period = 14) {
    const out = new Array(closes.length).fill(null);
    if (closes.length <= period) return out;
    let gains = 0;
    let losses = 0;
    for (let i = 1; i <= period; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) gains += diff;
      else losses += -diff;
    }
    let avgGain = gains / period;
    let avgLoss = losses / period;
    out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

    for (let i = period + 1; i < closes.length; i++) {
      const diff = closes[i] - closes[i - 1];
      const gain = diff > 0 ? diff : 0;
      const loss = diff < 0 ? -diff : 0;
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
      out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
    return out;
  }

  adx(candles, period = 14) {
    const len = candles.length;
    const out = new Array(len).fill(null);
    if (len < period * 2 + 2) return out;

    const tr = new Array(len).fill(0);
    const plusDM = new Array(len).fill(0);
    const minusDM = new Array(len).fill(0);

    for (let i = 1; i < len; i++) {
      const upMove = candles[i].high - candles[i - 1].high;
      const downMove = candles[i - 1].low - candles[i].low;
      plusDM[i] = upMove > downMove && upMove > 0 ? upMove : 0;
      minusDM[i] = downMove > upMove && downMove > 0 ? downMove : 0;
      tr[i] = Math.max(
        candles[i].high - candles[i].low,
        Math.abs(candles[i].high - candles[i - 1].close),
        Math.abs(candles[i].low - candles[i - 1].close)
      );
    }

    let sTR = 0, sPlus = 0, sMinus = 0;
    for (let i = 1; i <= period; i++) {
      sTR += tr[i];
      sPlus += plusDM[i];
      sMinus += minusDM[i];
    }

    const dxArr = new Array(len).fill(null);
    for (let i = period; i < len; i++) {
      if (i > period) {
        sTR = sTR - sTR / period + tr[i];
        sPlus = sPlus - sPlus / period + plusDM[i];
        sMinus = sMinus - sMinus / period + minusDM[i];
      }
      if (sTR === 0) {
        dxArr[i] = 0;
      } else {
        const pDI = (100 * sPlus) / sTR;
        const mDI = (100 * sMinus) / sTR;
        dxArr[i] = pDI + mDI === 0 ? 0 : (100 * Math.abs(pDI - mDI)) / (pDI + mDI);
      }
    }

    let adxSum = 0;
    let count = 0;
    let startIdx = period * 2 - 1;
    for (let i = period; i <= startIdx; i++) {
      if (dxArr[i] !== null) { adxSum += dxArr[i]; count++; }
    }
    if (count === 0) return out;
    let val = adxSum / count;
    out[startIdx] = val;

    for (let i = startIdx + 1; i < len; i++) {
      val = (val * (period - 1) + (dxArr[i] || 0)) / period;
      out[i] = val;
    }
    return out;
  }

  supertrend(candles, period = 10, multiplier = 3) {
    const len = candles.length;
    const atrArr = this.atr(candles, period);
    const line = new Array(len).fill(null);
    const dir = new Array(len).fill(0); // +1 bullish, -1 bearish

    let finalUpper = 0;
    let finalLower = 0;

    for (let i = period; i < len; i++) {
      if (atrArr[i] === null) continue;
      const hl2 = (candles[i].high + candles[i].low) / 2;
      const basicUpper = hl2 + multiplier * atrArr[i];
      const basicLower = hl2 - multiplier * atrArr[i];

      if (i === period || line[i - 1] === null) {
        finalUpper = basicUpper;
        finalLower = basicLower;
        dir[i] = candles[i].close >= hl2 ? 1 : -1;
        line[i] = dir[i] === 1 ? finalLower : finalUpper;
        continue;
      }

      const prevClose = candles[i - 1].close;
      finalUpper = (basicUpper < finalUpper || prevClose > finalUpper) ? basicUpper : finalUpper;
      finalLower = (basicLower > finalLower || prevClose < finalLower) ? basicLower : finalLower;

      if (dir[i - 1] === -1 && candles[i].close > finalUpper) {
        dir[i] = 1;
      } else if (dir[i - 1] === 1 && candles[i].close < finalLower) {
        dir[i] = -1;
      } else {
        dir[i] = dir[i - 1];
      }

      line[i] = dir[i] === 1 ? finalLower : finalUpper;
    }

    return { line, dir };
  }

  bollinger(closes, period = 20, mult = 2) {
    const mid = this.sma(closes, period);
    const upper = new Array(closes.length).fill(null);
    const lower = new Array(closes.length).fill(null);

    for (let i = period - 1; i < closes.length; i++) {
      let variance = 0;
      for (let j = i - period + 1; j <= i; j++) {
        variance += Math.pow(closes[j] - mid[i], 2);
      }
      const std = Math.sqrt(variance / period);
      upper[i] = mid[i] + mult * std;
      lower[i] = mid[i] - mult * std;
    }
    return { upper, mid, lower };
  }

  vwap(candles, isIntraday) {
    const out = new Array(candles.length).fill(null);
    // For indices where Yahoo volume may be 0, gracefully use typical price cumulative average (TWAP fallback)
    if (isIntraday) {
      let lastDate = null;
      let cumPV = 0;
      let cumVol = 0;
      let cumTP = 0;
      let count = 0;
      for (let i = 0; i < candles.length; i++) {
        const c = candles[i];
        const tp = (c.high + c.low + c.close) / 3;
        if (c.dateKey !== lastDate) {
          lastDate = c.dateKey;
          cumPV = 0;
          cumVol = 0;
          cumTP = 0;
          count = 0;
        }
        cumPV += tp * c.volume;
        cumVol += c.volume;
        cumTP += tp;
        count++;
        out[i] = cumVol > 0 ? cumPV / cumVol : cumTP / count;
      }
    } else {
      // Rolling 20-bar VWAP (or TWAP if volume=0 on index)
      const period = 20;
      for (let i = 0; i < candles.length; i++) {
        const start = Math.max(0, i - period + 1);
        let pv = 0, v = 0, tpSum = 0, n = 0;
        for (let j = start; j <= i; j++) {
          const tp = (candles[j].high + candles[j].low + candles[j].close) / 3;
          pv += tp * candles[j].volume;
          v += candles[j].volume;
          tpSum += tp;
          n++;
        }
        out[i] = v > 0 ? pv / v : tpSum / n;
      }
    }
    return out;
  }

  computeIndicators(candles, isIntraday) {
    const closes = candles.map(c => c.close);
    const ema9 = this.ema(closes, 9);
    const ema21 = this.ema(closes, 21);
    const ema50 = this.ema(closes, 50);
    const ema200 = this.ema(closes, 200);
    const atr14 = this.atr(candles, 14);
    const rsi14 = this.rsi(closes, 14);
    const adx14 = this.adx(candles, 14);
    const st = this.supertrend(candles, 10, 3);
    const bb = this.bollinger(closes, 20, 2);
    const vwapArr = this.vwap(candles, isIntraday);

    return { ema9, ema21, ema50, ema200, atr14, rsi14, adx14, stLine: st.line, stDir: st.dir, bbUpper: bb.upper, bbMid: bb.mid, bbLower: bb.lower, vwap: vwapArr };
  }

  // ==================== NON-REPAINTING BACKTEST ENGINE ====================

  runStrategyBacktest(candles, ind, strategyId, allowShort = true, isIntraday = true) {
    const len = candles.length;
    const trades = [];
    const markers = [];
    let open = null;

    // Warm-up bar count depends on strategy (allow earlier evaluation if short history)
    const startBar = strategyId === 'MEAN_REVERSION' || strategyId === 'VWAP_PULLBACK'
      ? Math.min(30, Math.floor(len * 0.15))
      : Math.min(len > 250 ? 201 : 55, Math.floor(len * 0.35));

    const closeTrade = (trade, exitIdx, exitPrice, reason, remainingFraction = 1.0) => {
      const c = candles[exitIdx];
      const risk = trade.riskPerShare;
      const dir = trade.side === 'LONG' ? 1 : -1;
      const legR = risk > 0 ? ((exitPrice - trade.entryPrice) * dir) / risk : 0;
      const legPct = trade.entryPrice > 0 ? ((exitPrice - trade.entryPrice) * dir / trade.entryPrice) * 100 : 0;

      const blendedR = trade.t1Hit
        ? (0.5 * trade.t1R) + (0.5 * legR)
        : legR;
      const blendedPct = trade.t1Hit
        ? (0.5 * trade.t1Pct) + (0.5 * legPct)
        : legPct;

      const completed = {
        id: `${trade.side}-${exitIdx}`,
        side: trade.side,
        entryTime: trade.entryTime,
        entryLabel: this.formatIST(trade.entryTs, isIntraday),
        entryPrice: Number(trade.entryPrice.toFixed(2)),
        stopLoss: Number(trade.initialSL.toFixed(2)),
        target1: Number(trade.t1.toFixed(2)),
        target2: Number(trade.t2.toFixed(2)),
        t1Hit: trade.t1Hit,
        exitTime: c.time,
        exitLabel: this.formatIST(c.ts, isIntraday),
        exitPrice: Number(exitPrice.toFixed(2)),
        exitReason: reason,
        barsHeld: exitIdx - trade.entryIdx,
        rMultiple: Number(blendedR.toFixed(2)),
        pnlPct: Number(blendedPct.toFixed(2)),
        result: blendedR > 0.05 ? 'WIN' : blendedR < -0.05 ? 'LOSS' : 'BE',
        entryReason: trade.entryReason
      };
      trades.push(completed);

      const isWin = completed.result === 'WIN';
      markers.push({
        time: c.time,
        position: trade.side === 'LONG' ? 'aboveBar' : 'belowBar',
        color: isWin ? '#10b981' : '#f43f5e',
        shape: 'circle',
        text: `EXIT ${reason} (${blendedPct >= 0 ? '+' : ''}${blendedPct.toFixed(1)}%)`
      });
    };

    for (let i = startBar; i < len; i++) {
      const c = candles[i];
      const prev = candles[i - 1];
      const e9 = ind.ema9[i], e9p = ind.ema9[i - 1];
      const e21 = ind.ema21[i], e21p = ind.ema21[i - 1];
      const e50 = ind.ema50[i];
      const e200 = ind.ema200[i] ?? e50; // fallback on shorter histories
      const atr = ind.atr14[i] || (c.high - c.low) || (c.close * 0.01);
      const rsi = ind.rsi14[i];
      const adx = ind.adx14[i];
      const stDir = ind.stDir[i], stDirPrev = ind.stDir[i - 1];
      const vw = ind.vwap[i], vwp = ind.vwap[i - 1];
      const bbU = ind.bbUpper[i], bbM = ind.bbMid[i], bbL = ind.bbLower[i];
      const bbLp = ind.bbLower[i - 1], bbUp = ind.bbUpper[i - 1];

      // 1. Check exits on currently open trade (starting next bar after entry!)
      if (open && i > open.entryIdx) {
        let exited = false;

        if (open.side === 'LONG') {
          // Stop check first (conservative! never assume T1 before SL on same bar)
          if (c.low <= open.currentSL) {
            closeTrade(open, i, open.currentSL, open.t1Hit ? 'BE STOP (T1 WIN)' : 'SL HIT');
            open = null;
            exited = true;
          } else {
            // Check Target 1 (partial 50% + move SL to Breakeven!)
            if (!open.t1Hit && c.high >= open.t1) {
              open.t1Hit = true;
              open.t1R = open.riskPerShare > 0 ? (open.t1 - open.entryPrice) / open.riskPerShare : 1.2;
              open.t1Pct = open.entryPrice > 0 ? ((open.t1 - open.entryPrice) / open.entryPrice) * 100 : 0;
              open.currentSL = open.entryPrice; // Move SL to Breakeven!
              markers.push({
                time: c.time,
                position: 'aboveBar',
                color: '#22c55e',
                shape: 'square',
                text: `T1 (+${open.t1Pct.toFixed(1)}%)`
              });
            }
            // Check Target 2
            if (!exited && c.high >= open.t2) {
              closeTrade(open, i, open.t2, 'T2 HIT');
              open = null;
              exited = true;
            }
            // Trailing flip exit for trend strategies
            if (!exited && open && (strategyId === 'SUPERTREND_EMA200' || strategyId === 'CONFLUENCE_PRO') && stDir === -1 && stDirPrev === 1) {
              closeTrade(open, i, c.close, open.t1Hit ? 'TRAIL EXIT (T1 WIN)' : 'ST FLIP');
              open = null;
              exited = true;
            }
            // VWAP breakdown exit
            if (!exited && open && strategyId === 'VWAP_PULLBACK' && vw !== null && c.close < vw && prev.close < vwp) {
              closeTrade(open, i, c.close, open.t1Hit ? 'VWAP EXIT (T1 WIN)' : 'VWAP EXIT');
              open = null;
              exited = true;
            }
            // Max bars time-stop (avoids zombie range trades in Mean Reversion)
            if (!exited && open && strategyId === 'MEAN_REVERSION' && (i - open.entryIdx) >= 24) {
              closeTrade(open, i, c.close, open.t1Hit ? 'TIME EXIT (T1 WIN)' : 'TIME EXIT');
              open = null;
              exited = true;
            }
          }
        } else {
          // SHORT trade management
          if (c.high >= open.currentSL) {
            closeTrade(open, i, open.currentSL, open.t1Hit ? 'BE STOP (T1 WIN)' : 'SL HIT');
            open = null;
            exited = true;
          } else {
            if (!open.t1Hit && c.low <= open.t1) {
              open.t1Hit = true;
              open.t1R = open.riskPerShare > 0 ? (open.entryPrice - open.t1) / open.riskPerShare : 1.2;
              open.t1Pct = open.entryPrice > 0 ? ((open.entryPrice - open.t1) / open.entryPrice) * 100 : 0;
              open.currentSL = open.entryPrice;
              markers.push({
                time: c.time,
                position: 'belowBar',
                color: '#22c55e',
                shape: 'square',
                text: `T1 (+${open.t1Pct.toFixed(1)}%)`
              });
            }
            if (!exited && c.low <= open.t2) {
              closeTrade(open, i, open.t2, 'T2 HIT');
              open = null;
              exited = true;
            }
            if (!exited && open && (strategyId === 'SUPERTREND_EMA200' || strategyId === 'CONFLUENCE_PRO') && stDir === 1 && stDirPrev === -1) {
              closeTrade(open, i, c.close, open.t1Hit ? 'TRAIL EXIT (T1 WIN)' : 'ST FLIP');
              open = null;
              exited = true;
            }
            if (!exited && open && strategyId === 'VWAP_PULLBACK' && vw !== null && c.close > vw && prev.close > vwp) {
              closeTrade(open, i, c.close, open.t1Hit ? 'VWAP EXIT (T1 WIN)' : 'VWAP EXIT');
              open = null;
              exited = true;
            }
            if (!exited && open && strategyId === 'MEAN_REVERSION' && (i - open.entryIdx) >= 24) {
              closeTrade(open, i, c.close, open.t1Hit ? 'TIME EXIT (T1 WIN)' : 'TIME EXIT');
              open = null;
              exited = true;
            }
          }
        }
      }

      // 2. Evaluate new ENTRY only if flat
      if (!open && e9 !== null && e21 !== null && rsi !== null) {
        let signalSide = null;
        let sl = null;
        let t1 = null;
        let t2 = null;
        let reason = '';

        if (strategyId === 'CONFLUENCE_PRO') {
          const adxOk = adx === null || adx >= 16;
          const bullTrend = e200 !== null ? c.close > e200 : c.close > e50;
          const bearTrend = e200 !== null ? c.close < e200 : c.close < e50;
          const bullTrigger =
            (e9 > e21 && e9p <= e21p) ||
            (stDir === 1 && stDirPrev === -1 && e9 >= e21) ||
            (e9 > e21 && prev.low <= e21p * 1.002 && c.close > e9 && c.close > c.open);
          const bearTrigger =
            (e9 < e21 && e9p >= e21p) ||
            (stDir === -1 && stDirPrev === 1 && e9 <= e21) ||
            (e9 < e21 && prev.high >= e21p * 0.998 && c.close < e9 && c.close < c.open);

          if (adxOk && bullTrend && stDir === 1 && bullTrigger && rsi >= 42 && rsi <= 72) {
            signalSide = 'LONG';
            sl = c.close - 1.5 * atr;
            const risk = c.close - sl;
            t1 = c.close + 1.2 * risk;
            t2 = c.close + 2.2 * risk;
            reason = 'EMA 9/21 + ST Bull + EMA200 + RSI/ADX';
          } else if (allowShort && adxOk && bearTrend && stDir === -1 && bearTrigger && rsi >= 28 && rsi <= 58) {
            signalSide = 'SHORT';
            sl = c.close + 1.5 * atr;
            const risk = sl - c.close;
            t1 = c.close - 1.2 * risk;
            t2 = c.close - 2.2 * risk;
            reason = 'EMA 9/21 + ST Bear + EMA200 + RSI/ADX';
          }
        } else if (strategyId === 'SUPERTREND_EMA200') {
          const bullTrend = e200 !== null ? c.close > e200 : true;
          const bearTrend = e200 !== null ? c.close < e200 : true;
          if (stDir === 1 && stDirPrev === -1 && bullTrend && rsi >= 45) {
            signalSide = 'LONG';
            sl = c.close - 1.6 * atr;
            const risk = c.close - sl;
            t1 = c.close + 1.2 * risk;
            t2 = c.close + 2.5 * risk;
            reason = 'Supertrend Flip UP > EMA 200';
          } else if (allowShort && stDir === -1 && stDirPrev === 1 && bearTrend && rsi <= 55) {
            signalSide = 'SHORT';
            sl = c.close + 1.6 * atr;
            const risk = sl - c.close;
            t1 = c.close - 1.2 * risk;
            t2 = c.close - 2.5 * risk;
            reason = 'Supertrend Flip DOWN < EMA 200';
          }
        } else if (strategyId === 'VWAP_PULLBACK' && vw !== null) {
          const pullLong = c.close > vw && e9 > e21 && (prev.low <= vw * 1.003 || prev.low <= e21p * 1.002) && c.close > e9 && c.close > c.open && rsi >= 42 && rsi <= 72;
          const pullShort = allowShort && c.close < vw && e9 < e21 && (prev.high >= vw * 0.997 || prev.high >= e21p * 0.998) && c.close < e9 && c.close < c.open && rsi >= 28 && rsi <= 58;
          if (pullLong) {
            signalSide = 'LONG';
            const anchor = Math.min(c.low, prev.low);
            sl = Math.min(anchor - 0.3 * atr, c.close - 1.2 * atr);
            const risk = c.close - sl;
            t1 = c.close + 1.2 * risk;
            t2 = c.close + 2.0 * risk;
            reason = 'VWAP/EMA21 Pullback Bounce';
          } else if (pullShort) {
            signalSide = 'SHORT';
            const anchor = Math.max(c.high, prev.high);
            sl = Math.max(anchor + 0.3 * atr, c.close + 1.2 * atr);
            const risk = sl - c.close;
            t1 = c.close - 1.2 * risk;
            t2 = c.close - 2.0 * risk;
            reason = 'VWAP/EMA21 Rejection';
          }
        } else if (strategyId === 'MEAN_REVERSION' && bbL !== null && bbU !== null && bbM !== null && bbLp !== null && bbUp !== null) {
          const bullBounce = prev.low <= bbLp * 1.002 && ind.rsi14[i - 1] <= 36 && c.close > bbL && c.close > c.open && bbM > c.close;
          const bearBounce = allowShort && prev.high >= bbUp * 0.998 && ind.rsi14[i - 1] >= 64 && c.close < bbU && c.close < c.open && bbM < c.close;
          if (bullBounce) {
            signalSide = 'LONG';
            sl = Math.min(prev.low, c.low) - 0.8 * atr;
            const risk = c.close - sl;
            t1 = bbM;
            t2 = Math.max(bbU, c.close + 1.8 * risk);
            reason = 'Lower BB + RSI Oversold Reclaim';
          } else if (bearBounce) {
            signalSide = 'SHORT';
            sl = Math.max(prev.high, c.high) + 0.8 * atr;
            const risk = sl - c.close;
            t1 = bbM;
            t2 = Math.min(bbL, c.close - 1.8 * risk);
            reason = 'Upper BB + RSI Overbought Reject';
          }
        }

        if (signalSide && sl !== null) {
          const riskPerShare = Math.abs(c.close - sl);
          if (riskPerShare > c.close * 0.0008) {
            open = {
              side: signalSide,
              entryIdx: i,
              entryTime: c.time,
              entryTs: c.ts,
              entryPrice: c.close,
              initialSL: sl,
              currentSL: sl,
              t1,
              t2,
              t1Hit: false,
              t1R: 0,
              t1Pct: 0,
              riskPerShare,
              entryReason: reason
            };

            markers.push({
              time: c.time,
              position: signalSide === 'LONG' ? 'belowBar' : 'aboveBar',
              color: signalSide === 'LONG' ? '#10b981' : '#f43f5e',
              shape: signalSide === 'LONG' ? 'arrowUp' : 'arrowDown',
              text: `${signalSide === 'LONG' ? 'BUY' : 'SELL'} @ ₹${c.close.toFixed(1)}`
            });
          }
        }
      }
    }

    // Backtest Metrics (Honest & Exact!)
    const totalTrades = trades.length;
    const wins = trades.filter(t => t.result === 'WIN');
    const losses = trades.filter(t => t.result === 'LOSS');
    const winRate = totalTrades > 0 ? Number(((wins.length / totalTrades) * 100).toFixed(1)) : 0;

    const grossProfitR = trades.filter(t => t.rMultiple > 0).reduce((s, t) => s + t.rMultiple, 0);
    const grossLossR = Math.abs(trades.filter(t => t.rMultiple < 0).reduce((s, t) => s + t.rMultiple, 0));
    const profitFactor = grossLossR > 0 ? Number((grossProfitR / grossLossR).toFixed(2)) : grossProfitR > 0 ? 9.99 : 0;
    const avgR = totalTrades > 0 ? Number((trades.reduce((s, t) => s + t.rMultiple, 0) / totalTrades).toFixed(2)) : 0;
    const avgWinPct = wins.length > 0 ? Number((wins.reduce((s, t) => s + t.pnlPct, 0) / wins.length).toFixed(2)) : 0;
    const avgLossPct = losses.length > 0 ? Number((losses.reduce((s, t) => s + t.pnlPct, 0) / losses.length).toFixed(2)) : 0;

    // Compounded equity curve & Max Drawdown %
    let equity = 100;
    let peak = 100;
    let maxDrawdownPct = 0;
    for (const t of trades) {
      equity *= (1 + t.pnlPct / 100);
      if (equity > peak) peak = equity;
      const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
      if (dd > maxDrawdownPct) maxDrawdownPct = dd;
    }
    const totalReturnPct = Number((equity - 100).toFixed(2));

    let edgeVerdict = 'NO SIGNALS';
    let edgeColor = '#64748b';
    if (totalTrades >= 3) {
      if (winRate >= 65 && profitFactor >= 1.6) { edgeVerdict = '🔥 STRONG EDGE'; edgeColor = '#10b981'; }
      else if (winRate >= 55 && profitFactor >= 1.25) { edgeVerdict = '✅ PROFITABLE EDGE'; edgeColor = '#06b6d4'; }
      else if (profitFactor >= 1.0) { edgeVerdict = '🟡 MODERATE / SELECTIVE'; edgeColor = '#f59e0b'; }
      else { edgeVerdict = '⚠️ WEAK ON THIS TF'; edgeColor = '#f43f5e'; }
    } else if (totalTrades > 0) {
      edgeVerdict = 'SMALL SAMPLE';
      edgeColor = '#f59e0b';
    }

    // Active Live Trade Snapshot (if currently in a position)
    const lastCandle = candles[len - 1];
    let activeTrade = null;
    if (open) {
      const dir = open.side === 'LONG' ? 1 : -1;
      const unrealizedPct = open.entryPrice > 0 ? Number((((lastCandle.close - open.entryPrice) * dir / open.entryPrice) * 100).toFixed(2)) : 0;
      const unrealizedR = open.riskPerShare > 0 ? Number((((lastCandle.close - open.entryPrice) * dir) / open.riskPerShare).toFixed(2)) : 0;
      activeTrade = {
        side: open.side,
        entryTime: open.entryTime,
        entryLabel: this.formatIST(open.entryTs, isIntraday),
        entryPrice: Number(open.entryPrice.toFixed(2)),
        initialSL: Number(open.initialSL.toFixed(2)),
        currentSL: Number(open.currentSL.toFixed(2)),
        target1: Number(open.t1.toFixed(2)),
        target2: Number(open.t2.toFixed(2)),
        t1Hit: open.t1Hit,
        riskPct: Number(((open.riskPerShare / open.entryPrice) * 100).toFixed(2)),
        barsOpen: (len - 1) - open.entryIdx,
        unrealizedPct,
        unrealizedR,
        entryReason: open.entryReason
      };
    }

    const meta = this.STRATEGY_META[strategyId];
    return {
      strategyId,
      strategyName: meta.name,
      shortName: meta.shortName,
      description: meta.description,
      markers,
      trades: trades.slice().reverse(), // newest first for UI table
      activeTrade,
      backtest: {
        totalTrades,
        wins: wins.length,
        losses: losses.length,
        winRate,
        profitFactor,
        expectancyR: avgR,
        totalReturnPct,
        maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
        avgWinPct,
        avgLossPct,
        edgeVerdict,
        edgeColor
      }
    };
  }

  /**
   * Main API Method: Fetches candles, computes indicators, runs selected strategy + compares all 4!
   */
  async analyzeChart({ symbol = 'NIFTY 50', exchange = 'NSE', timeframe = '15m', strategy = 'CONFLUENCE_PRO', allowShort = true }) {
    const { resolved, tf, meta, candles } = await this.fetchCandles(symbol, exchange, timeframe);
    const ind = this.computeIndicators(candles, tf.isIntraday);

    const strategyIds = Object.keys(this.STRATEGY_META);
    const comparison = strategyIds.map(id => {
      const res = this.runStrategyBacktest(candles, ind, id, allowShort, tf.isIntraday);
      return {
        strategyId: id,
        shortName: res.shortName,
        winRate: res.backtest.winRate,
        totalTrades: res.backtest.totalTrades,
        profitFactor: res.backtest.profitFactor,
        expectancyR: res.backtest.expectancyR,
        totalReturnPct: res.backtest.totalReturnPct,
        edgeVerdict: res.backtest.edgeVerdict,
        edgeColor: res.backtest.edgeColor,
        hasActiveTrade: Boolean(res.activeTrade),
        activeSide: res.activeTrade?.side || null
      };
    });

    // If user chooses 'AUTO', pick the strategy with the highest real composite score (requiring >= 5 trades)
    let chosenStrategy = this.STRATEGY_META[strategy] ? strategy : 'CONFLUENCE_PRO';
    if (strategy === 'AUTO') {
      const ranked = comparison
        .slice()
        .sort((a, b) => {
          const sa = a.totalTrades >= 5 ? (a.winRate * 0.55 + Math.min(a.profitFactor, 5) * 9 + a.expectancyR * 10) : -100;
          const sb = b.totalTrades >= 5 ? (b.winRate * 0.55 + Math.min(b.profitFactor, 5) * 9 + b.expectancyR * 10) : -100;
          return sb - sa;
        });
      chosenStrategy = ranked[0]?.strategyId || 'CONFLUENCE_PRO';
    }

    const result = this.runStrategyBacktest(candles, ind, chosenStrategy, allowShort, tf.isIntraday);

    // Format series payloads cleanly for Lightweight Charts
    const chartCandles = candles.map(c => ({
      time: c.time, open: c.open, high: c.high, low: c.low, close: c.close
    }));
    const volumes = candles.map(c => ({
      time: c.time,
      value: c.volume,
      color: c.close >= c.open ? 'rgba(16, 185, 129, 0.35)' : 'rgba(244, 63, 94, 0.35)'
    }));

    const pickLine = (arr) => candles
      .map((c, idx) => (arr[idx] !== null && isFinite(arr[idx]) ? { time: c.time, value: Number(arr[idx].toFixed(2)) } : null))
      .filter(Boolean);

    const lastIdx = candles.length - 1;
    const latestCandle = candles[lastIdx];
    const prevCandle = candles[lastIdx - 1] || latestCandle;
    const changePct = prevCandle.close > 0 ? Number((((latestCandle.close - prevCandle.close) / prevCandle.close) * 100).toFixed(2)) : 0;

    return {
      symbol: resolved.displaySymbol,
      yahooSymbol: resolved.yahooSymbol,
      type: resolved.type,
      exchange: resolved.exchange,
      name: meta.longName || meta.shortName || resolved.displaySymbol,
      timeframe: tf.interval,
      timeframeLabel: tf.label,
      isIntraday: tf.isIntraday,
      allowShort: Boolean(allowShort),
      candlesCount: candles.length,
      updatedAt: new Date().toISOString(),
      latestBar: {
        time: latestCandle.time,
        label: this.formatIST(latestCandle.ts, tf.isIntraday),
        open: latestCandle.open,
        high: latestCandle.high,
        low: latestCandle.low,
        close: latestCandle.close,
        volume: latestCandle.volume,
        changePct,
        ema9: ind.ema9[lastIdx] !== null ? Number(ind.ema9[lastIdx].toFixed(2)) : null,
        ema21: ind.ema21[lastIdx] !== null ? Number(ind.ema21[lastIdx].toFixed(2)) : null,
        ema200: ind.ema200[lastIdx] !== null ? Number(ind.ema200[lastIdx].toFixed(2)) : null,
        supertrend: ind.stLine[lastIdx] !== null ? Number(ind.stLine[lastIdx].toFixed(2)) : null,
        supertrendDir: ind.stDir[lastIdx] === 1 ? 'BULLISH' : ind.stDir[lastIdx] === -1 ? 'BEARISH' : 'NEUTRAL',
        rsi14: ind.rsi14[lastIdx] !== null ? Number(ind.rsi14[lastIdx].toFixed(1)) : null,
        adx14: ind.adx14[lastIdx] !== null ? Number(ind.adx14[lastIdx].toFixed(1)) : null,
        vwap: ind.vwap[lastIdx] !== null ? Number(ind.vwap[lastIdx].toFixed(2)) : null
      },
      strategy: {
        id: result.strategyId,
        name: result.strategyName,
        shortName: result.shortName,
        description: result.description
      },
      activeTrade: result.activeTrade,
      backtest: result.backtest,
      comparison,
      candles: chartCandles,
      volumes,
      overlays: {
        ema9: pickLine(ind.ema9),
        ema21: pickLine(ind.ema21),
        ema200: pickLine(ind.ema200),
        supertrend: candles.map((c, idx) => (ind.stLine[idx] !== null && isFinite(ind.stLine[idx])
          ? { time: c.time, value: Number(ind.stLine[idx].toFixed(2)), color: ind.stDir[idx] === 1 ? '#10b981' : '#f43f5e' }
          : null)).filter(Boolean),
        vwap: pickLine(ind.vwap),
        bbUpper: pickLine(ind.bbUpper),
        bbMid: pickLine(ind.bbMid),
        bbLower: pickLine(ind.bbLower)
      },
      markers: result.markers.slice(-180), // cap to latest 180 markers for crisp chart readability
      trades: result.trades.slice(0, 60)
    };
  }
}

module.exports = new SignalChartService();
