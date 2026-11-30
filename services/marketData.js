const axios = require('axios');

class MarketDataService {
  constructor() {
    this.client = axios.create({
      timeout: 8000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
  }

  formatSymbol(symbol, exchange = 'NSE') {
    const clean = symbol.toUpperCase().replace(/\.NS|\.BO/g, '').trim();
    if (clean.startsWith('^')) {
      return clean;
    }
    if (exchange === 'BSE') {
      return `${clean}.BO`;
    }
    return `${clean}.NS`;
  }

  isPreMarketHour() {
    const now = new Date();
    const istDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const hours = istDate.getHours();
    const minutes = istDate.getMinutes();
    const day = istDate.getDay();
    if (day < 1 || day > 5) return false; // weekend
    const totalMins = hours * 60 + minutes;
    return totalMins >= 540 && totalMins < 555; // 09:00 AM to 09:15 AM IST
  }

  calculateGapDetails(indicativePrice, prevClose, triggerPrice = 0, stopLoss = 0) {
    if (!indicativePrice || !prevClose || prevClose <= 0) {
      return {
        hasGapData: false,
        gapAmount: 0,
        gapPercent: 0,
        gapType: 'FLAT',
        gapVerdict: 'No Pre-Market Data',
        isTriggerBreachedAtOpen: false,
        isStopLossBreachedAtOpen: false
      };
    }

    const gapAmount = Number((indicativePrice - prevClose).toFixed(2));
    const gapPercent = Number(((gapAmount / prevClose) * 100).toFixed(2));

    let gapType = 'FLAT';
    if (gapPercent >= 0.3) gapType = 'GAP UP ↗';
    else if (gapPercent <= -0.3) gapType = 'GAP DOWN ↘';

    let isTriggerBreachedAtOpen = false;
    let isStopLossBreachedAtOpen = false;
    let gapVerdict = `${gapType} (${gapPercent > 0 ? '+' : ''}${gapPercent}%)`;

    if (triggerPrice > 0 && indicativePrice >= triggerPrice) {
      isTriggerBreachedAtOpen = true;
      gapVerdict = `🚨 GAP-UP BREAKOUT (+${gapPercent}%): Opens Above ₹${triggerPrice} Trigger!`;
    } else if (stopLoss > 0 && indicativePrice <= stopLoss) {
      isStopLossBreachedAtOpen = true;
      gapVerdict = `⚠️ GAP-DOWN WARNING (${gapPercent}%): Opens Below ₹${stopLoss} Stop Loss!`;
    } else if (Math.abs(gapPercent) >= 3.0) {
      gapVerdict = `⚡ EXTENDED GAP (${gapPercent > 0 ? '+' : ''}${gapPercent}%): Watch for exhaustion`;
    }

    return {
      hasGapData: true,
      indicativePrice: Number(indicativePrice.toFixed(2)),
      gapAmount,
      gapPercent,
      gapType,
      gapVerdict,
      isTriggerBreachedAtOpen,
      isStopLossBreachedAtOpen
    };
  }

  async getQuote(symbol, exchange = 'NSE', triggerPrice = 0, stopLoss = 0) {
    const clean = symbol.toUpperCase().replace(/\.NS|\.BO/g, '').trim();
    const formatted = this.formatSymbol(clean, exchange);

    try {
      const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(formatted)}?interval=1d`;
      const res = await this.client.get(url);
      
      const chartResult = res.data?.chart?.result?.[0];
      if (!chartResult || !chartResult.meta) {
        throw new Error('Empty chart response');
      }

      const meta = chartResult.meta;
      const currentPrice = meta.regularMarketPrice ?? meta.fulldayPrice ?? 0;
      const prevClose = meta.chartPreviousClose ?? currentPrice;
      const change = currentPrice - prevClose;
      const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;
      const openPrice = meta.regularMarketOpen ?? currentPrice;

      // Pre-market gap calculation
      const gapDetails = this.calculateGapDetails(openPrice, prevClose, triggerPrice, stopLoss);

      return {
        symbol: clean,
        formattedSymbol: formatted,
        exchange: exchange,
        name: meta.longName || meta.shortName || clean,
        price: Number(currentPrice.toFixed(2)),
        previousClose: Number(prevClose.toFixed(2)),
        open: Number(openPrice.toFixed(2)),
        change: Number(change.toFixed(2)),
        changePercent: Number(changePercent.toFixed(2)),
        dayHigh: meta.regularMarketDayHigh ? Number(meta.regularMarketDayHigh.toFixed(2)) : currentPrice,
        dayLow: meta.regularMarketDayLow ? Number(meta.regularMarketDayLow.toFixed(2)) : currentPrice,
        volume: meta.regularMarketVolume || 0,
        fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh ? Number(meta.fiftyTwoWeekHigh.toFixed(2)) : null,
        fiftyTwoWeekLow: meta.fiftyTwoWeekLow ? Number(meta.fiftyTwoWeekLow.toFixed(2)) : null,
        currency: meta.currency || 'INR',
        marketTime: meta.regularMarketTime,
        isPreMarket: this.isPreMarketHour(),
        gap: gapDetails,
        timestamp: new Date().toISOString()
      };
    } catch (err) {
      if (exchange === 'NSE') {
        try {
          const bseFormatted = `${clean}.BO`;
          const bseRes = await this.client.get(`https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(bseFormatted)}?interval=1d`);
          const meta = bseRes.data?.chart?.result?.[0]?.meta;
          if (meta) {
            const currentPrice = meta.regularMarketPrice ?? meta.fulldayPrice ?? 0;
            const prevClose = meta.chartPreviousClose ?? currentPrice;
            const change = currentPrice - prevClose;
            const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;
            const openPrice = meta.regularMarketOpen ?? currentPrice;
            const gapDetails = this.calculateGapDetails(openPrice, prevClose, triggerPrice, stopLoss);

            return {
              symbol: clean,
              formattedSymbol: bseFormatted,
              exchange: 'BSE',
              name: meta.longName || meta.shortName || clean,
              price: Number(currentPrice.toFixed(2)),
              previousClose: Number(prevClose.toFixed(2)),
              open: Number(openPrice.toFixed(2)),
              change: Number(change.toFixed(2)),
              changePercent: Number(changePercent.toFixed(2)),
              dayHigh: meta.regularMarketDayHigh ? Number(meta.regularMarketDayHigh.toFixed(2)) : currentPrice,
              dayLow: meta.regularMarketDayLow ? Number(meta.regularMarketDayLow.toFixed(2)) : currentPrice,
              volume: meta.regularMarketVolume || 0,
              fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh ? Number(meta.fiftyTwoWeekHigh.toFixed(2)) : null,
              fiftyTwoWeekLow: meta.fiftyTwoWeekLow ? Number(meta.fiftyTwoWeekLow.toFixed(2)) : null,
              currency: meta.currency || 'INR',
              marketTime: meta.regularMarketTime,
              isPreMarket: this.isPreMarketHour(),
              gap: gapDetails,
              timestamp: new Date().toISOString()
            };
          }
        } catch (bseErr) {}
      }

      console.warn(`[MarketData] Could not fetch ${formatted}:`, err.message);
      return {
        symbol: clean,
        formattedSymbol: formatted,
        exchange: exchange,
        name: clean,
        price: null,
        change: 0,
        changePercent: 0,
        gap: { hasGapData: false },
        error: 'Quote unavailable'
      };
    }
  }

  async getBatchQuotes(stocks) {
    if (!stocks || stocks.length === 0) return [];
    const results = await Promise.allSettled(
      stocks.map(s => this.getQuote(s.symbol, s.exchange || 'NSE', s.triggerPrice, s.stopLoss))
    );
    return results.map(r => r.status === 'fulfilled' ? r.value : null).filter(Boolean);
  }

  async getHistoricalCandles(symbol, exchange = 'NSE', range = '3mo', interval = '1d') {
    const clean = symbol.toUpperCase().replace(/\.NS|\.BO/g, '').trim();
    let formatted = this.formatSymbol(clean, exchange);

    try {
      let url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(formatted)}?range=${range}&interval=${interval}`;
      let res;
      try {
        res = await this.client.get(url);
      } catch (err) {
        // Fallback to BSE if NSE fails
        if (exchange === 'NSE') {
          formatted = `${clean}.BO`;
          url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(formatted)}?range=${range}&interval=${interval}`;
          res = await this.client.get(url);
        } else {
          throw err;
        }
      }

      const chartResult = res.data?.chart?.result?.[0];
      if (!chartResult || !chartResult.timestamp) {
        return [];
      }

      const timestamps = chartResult.timestamp;
      const quote = chartResult.indicators?.quote?.[0] || {};
      const candles = [];

      for (let i = 0; i < timestamps.length; i++) {
        const o = quote.open?.[i];
        const h = quote.high?.[i];
        const l = quote.low?.[i];
        const c = quote.close?.[i];
        const v = quote.volume?.[i] || 0;

        // Skip incomplete or null candle bars
        if (o === null || h === null || l === null || c === null || o === undefined || c === undefined) {
          continue;
        }

        const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
        candles.push({
          time: dateStr,
          open: Number(o.toFixed(2)),
          high: Number(h.toFixed(2)),
          low: Number(l.toFixed(2)),
          close: Number(c.toFixed(2)),
          volume: v
        });
      }

      return candles;
    } catch (err) {
      console.warn(`[MarketData] Could not fetch candles for ${formatted}:`, err.message);
      return [];
    }
  }

  async getMarketIndices() {
    const indices = [
      { id: 'NIFTY50', symbol: '^NSEI', name: 'Nifty 50' },
      { id: 'BANKNIFTY', symbol: '^NSEBANK', name: 'Bank Nifty' },
      { id: 'SENSEX', symbol: '^BSESN', name: 'Sensex' },
      { id: 'GIFTNIFTY', symbol: '^NSEI', name: 'GIFT Nifty Benchmark' },
      { id: 'SP500', symbol: '^GSPC', name: 'S&P 500 (US)' }
    ];

    const data = await Promise.allSettled(
      indices.map(async (idx) => {
        try {
          const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(idx.symbol)}?interval=1d`;
          const res = await this.client.get(url);
          const meta = res.data?.chart?.result?.[0]?.meta;
          if (!meta) return null;

          const price = meta.regularMarketPrice ?? 0;
          const prevClose = meta.chartPreviousClose ?? price;
          const change = price - prevClose;
          const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

          return {
            id: idx.id,
            name: idx.name,
            symbol: idx.symbol,
            price: Number(price.toFixed(2)),
            change: Number(change.toFixed(2)),
            changePercent: Number(changePercent.toFixed(2))
          };
        } catch (e) {
          return {
            id: idx.id,
            name: idx.name,
            symbol: idx.symbol,
            price: null,
            change: 0,
            changePercent: 0
          };
        }
      })
    );

    return data.map(r => r.status === 'fulfilled' ? r.value : null).filter(Boolean);
  }
}

module.exports = new MarketDataService();
