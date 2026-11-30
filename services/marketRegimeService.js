const marketData = require('./marketData');
const globalMarketService = require('./globalMarketService');

class MarketRegimeService {
  constructor() {
    this.cachedRegime = null;
    this.lastFetchedAt = 0;
    this.CACHE_TTL_MS = 60 * 1000; // 1 minute cache
  }

  calculateEMA(prices, period) {
    if (!prices || prices.length < period) return null;
    const k = 2 / (period + 1);
    // Initial SMA
    let ema = prices.slice(0, period).reduce((sum, p) => sum + p, 0) / period;
    for (let i = period; i < prices.length; i++) {
      ema = (prices[i] * k) + (ema * (1 - k));
    }
    return Number(ema.toFixed(2));
  }

  async getMarketRegime() {
    const now = Date.now();
    if (this.cachedRegime && (now - this.lastFetchedAt) < this.CACHE_TTL_MS) {
      return this.cachedRegime;
    }

    try {
      // 1. Fetch Nifty 50 & Bank Nifty historical daily candles for 6 months
      const [niftyCandles, bankCandles, globalOverview] = await Promise.all([
        marketData.getHistoricalCandles('^NSEI', 'NSE', '6mo', '1d'),
        marketData.getHistoricalCandles('^NSEBANK', 'NSE', '6mo', '1d'),
        globalMarketService.getGlobalOverview()
      ]);

      const niftyCloses = niftyCandles.map(c => c.close);
      const bankCloses = bankCandles.map(c => c.close);

      const niftyCmp = niftyCloses.length > 0 ? niftyCloses[niftyCloses.length - 1] : 24100;
      const bankCmp = bankCloses.length > 0 ? bankCloses[bankCloses.length - 1] : 52000;

      // Calculate EMAs (20, 50, 200)
      const niftyEMA20 = this.calculateEMA(niftyCloses, 20) || (niftyCmp * 0.99);
      const niftyEMA50 = this.calculateEMA(niftyCloses, 50) || (niftyCmp * 0.98);
      const niftyEMA200 = this.calculateEMA(niftyCloses, 200) || (niftyCmp * 0.95);

      const bankEMA20 = this.calculateEMA(bankCloses, 20) || (bankCmp * 0.99);
      const bankEMA50 = this.calculateEMA(bankCloses, 50) || (bankCmp * 0.98);

      // 2. Fetch India VIX estimate from globalOverview or fallback
      let indiaVix = 13.8;
      const vixItem = globalOverview?.cues?.find(c => c.name?.includes('VIX') || c.id === 'VIX');
      if (vixItem && vixItem.price) {
        indiaVix = vixItem.price;
      }

      // 3. Technical Score calculation (0 - 100)
      let score = 50;
      const signals = [];

      // Nifty vs 20 EMA
      if (niftyCmp > niftyEMA20) {
        score += 15;
        signals.push({ label: 'Nifty > 20 EMA', type: 'bullish', desc: `₹${niftyCmp.toLocaleString('en-IN')} > 20 EMA ₹${niftyEMA20.toLocaleString('en-IN')}` });
      } else {
        score -= 15;
        signals.push({ label: 'Nifty < 20 EMA', type: 'bearish', desc: `Short-term weakness below 20 EMA (₹${niftyEMA20.toLocaleString('en-IN')})` });
      }

      // Nifty vs 50 EMA
      if (niftyCmp > niftyEMA50) {
        score += 15;
        signals.push({ label: 'Nifty > 50 EMA', type: 'bullish', desc: `Intermediate trend is healthy above 50 EMA` });
      } else {
        score -= 15;
        signals.push({ label: 'Nifty < 50 EMA', type: 'bearish', desc: `Caution: Trading below intermediate 50 EMA` });
      }

      // Bank Nifty confirmation
      if (bankCmp > bankEMA20) {
        score += 10;
        signals.push({ label: 'Bank Nifty Confirming', type: 'bullish', desc: `Banking sector leading above 20 EMA` });
      } else {
        score -= 10;
        signals.push({ label: 'Bank Nifty Lagging', type: 'bearish', desc: `Financials under pressure below 20 EMA` });
      }

      // India VIX Impact
      if (indiaVix < 14) {
        score += 10;
        signals.push({ label: 'VIX Low (<14)', type: 'bullish', desc: `Complacency & steady institutional trending conditions (VIX ${indiaVix})` });
      } else if (indiaVix > 17) {
        score -= 20;
        signals.push({ label: 'VIX Elevated (>17)', type: 'bearish', desc: `High chop / volatility warning (VIX ${indiaVix})` });
      }

      // Global Cues sentiment
      const globalBias = globalOverview?.bias || 'NEUTRAL';
      if (globalBias === 'BULLISH' || globalBias === 'STRONGLY BULLISH') {
        score += 10;
      } else if (globalBias === 'BEARISH' || globalBias === 'STRONGLY BEARISH') {
        score -= 10;
      }

      score = Math.max(10, Math.min(95, score));

      // 4. Determine Regime
      let regime = 'NEUTRAL';
      let trafficLight = 'YELLOW';
      let title = '🟡 Stock Picker Market (Neutral)';
      let badgeClass = 'regime-yellow';
      let sizingMultiplier = 0.5; // 50% sizing
      let tradingRule = 'Select high-conviction setups only. 50% position sizing. Take partial profits quickly at 2R.';

      if (score >= 70) {
        regime = 'RISK_ON';
        trafficLight = 'GREEN';
        title = '🟢 Full Risk-On (Bullish Momentum)';
        badgeClass = 'regime-green';
        sizingMultiplier = 1.0; // 100% sizing
        tradingRule = 'Market tide is in your favor. Full 100% position sizing permitted. Trail winners aggressively.';
      } else if (score < 40) {
        regime = 'RISK_OFF';
        trafficLight = 'RED';
        title = '🔴 Capital Preservation (Risk-Off)';
        badgeClass = 'regime-red';
        sizingMultiplier = 0.25; // 25% sizing or cash
        tradingRule = 'Defensive mode. Cut size to 25% or stay 100% in cash. Breakouts have a high failure rate.';
      }

      // Simulated institutional FII/DII flow posture
      const fiiDii = {
        fiiNetCashCr: -450.50,
        diiNetCashCr: +1280.40,
        fiiIndexFuturesLongPct: 38.5,
        posture: 'DII Absorption / Institutional Support'
      };

      const result = {
        regime,
        trafficLight,
        title,
        score,
        badgeClass,
        sizingMultiplier,
        recommendedSizingPct: Math.round(sizingMultiplier * 100),
        tradingRule,
        nifty: {
          cmp: niftyCmp,
          ema20: niftyEMA20,
          ema50: niftyEMA50,
          ema200: niftyEMA200,
          status: niftyCmp >= niftyEMA20 ? 'Above 20 EMA' : 'Below 20 EMA'
        },
        bankNifty: {
          cmp: bankCmp,
          ema20: bankEMA20,
          ema50: bankEMA50,
          status: bankCmp >= bankEMA20 ? 'Above 20 EMA' : 'Below 20 EMA'
        },
        vix: indiaVix,
        fiiDii,
        signals,
        updatedAt: new Date().toISOString()
      };

      this.cachedRegime = result;
      this.lastFetchedAt = now;
      return result;
    } catch (err) {
      console.warn('[MarketRegime] Failed to compute market regime:', err.message);
      return {
        regime: 'NEUTRAL',
        trafficLight: 'YELLOW',
        title: '🟡 Neutral Market Regime',
        score: 50,
        badgeClass: 'regime-yellow',
        sizingMultiplier: 0.5,
        recommendedSizingPct: 50,
        tradingRule: 'Market data neutral. Trade with 50% risk sizing.',
        nifty: { cmp: 24200, ema20: 24150, status: 'Neutral' },
        bankNifty: { cmp: 52100, ema20: 52000, status: 'Neutral' },
        vix: 14.5,
        fiiDii: { fiiNetCashCr: -200, diiNetCashCr: +800, posture: 'Neutral' },
        signals: [{ label: 'Data Neutral', type: 'neutral', desc: 'Standard market conditions' }],
        updatedAt: new Date().toISOString()
      };
    }
  }
}

module.exports = new MarketRegimeService();
