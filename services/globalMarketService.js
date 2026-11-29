const axios = require('axios');
const Parser = require('rss-parser');
const parser = new Parser({
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  },
  timeout: 10000
});

class GlobalMarketService {
  constructor() {
    this.client = axios.create({
      timeout: 8000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });

    this.cache = {
      overview: null,
      overviewTimestamp: 0,
      news: null,
      newsTimestamp: 0
    };

    this.CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutes
  }

  async fetchTickerData(symbol) {
    try {
      const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d`;
      const res = await this.client.get(url);
      const meta = res.data?.chart?.result?.[0]?.meta;
      if (!meta) return null;

      const price = meta.regularMarketPrice ?? 0;
      const prevClose = meta.chartPreviousClose ?? price;
      const change = price - prevClose;
      const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

      return {
        symbol,
        price: Number(price.toFixed(2)),
        change: Number(change.toFixed(2)),
        changePercent: Number(changePercent.toFixed(2))
      };
    } catch (err) {
      return { symbol, price: null, change: 0, changePercent: 0 };
    }
  }

  async getGlobalOverview(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && this.cache.overview && (now - this.cache.overviewTimestamp < this.CACHE_TTL_MS)) {
      return this.cache.overview;
    }

    const items = [
      // US Markets
      { id: 'SP500', symbol: '^GSPC', name: 'S&P 500', group: 'US Markets' },
      { id: 'NASDAQ', symbol: '^IXIC', name: 'Nasdaq 100', group: 'US Markets' },
      { id: 'DOW', symbol: '^DJI', name: 'Dow Jones', group: 'US Markets' },

      // Asia-Pacific & GIFT Nifty
      { id: 'GIFTNIFTY', symbol: '^NSEI', name: 'GIFT Nifty Benchmark', group: 'Asia-Pacific' },
      { id: 'NIKKEI', symbol: '^N225', name: 'Nikkei 225 (Japan)', group: 'Asia-Pacific' },
      { id: 'HANGSENG', symbol: '^HSI', name: 'Hang Seng (HK)', group: 'Asia-Pacific' },

      // Key Macro Barometers for India
      { id: 'BRENT', symbol: 'BZ=F', name: 'Brent Crude Oil ($/bbl)', group: 'Macro Drivers', unit: '$' },
      { id: 'US10Y', symbol: '^TNX', name: 'US 10-Yr Yield (%)', group: 'Macro Drivers', unit: '%' },
      { id: 'DXY', symbol: 'DX-Y.NYB', name: 'US Dollar Index (DXY)', group: 'Macro Drivers' },
      { id: 'USDINR', symbol: 'INR=X', name: 'USD / INR', group: 'Macro Drivers', unit: '₹' }
    ];

    const results = await Promise.allSettled(
      items.map(async item => {
        const data = await this.fetchTickerData(item.symbol);
        return {
          id: item.id,
          name: item.name,
          symbol: item.symbol,
          group: item.group,
          unit: item.unit || '',
          price: data.price,
          change: data.change,
          changePercent: data.changePercent
        };
      })
    );

    const dataList = results.map(r => r.status === 'fulfilled' ? r.value : null).filter(Boolean);

    // Calculate Global Sentiment Score for Indian Markets
    let sentimentScore = 0;
    const nasdaq = dataList.find(d => d.id === 'NASDAQ');
    const sp500 = dataList.find(d => d.id === 'SP500');
    const brent = dataList.find(d => d.id === 'BRENT');
    const us10y = dataList.find(d => d.id === 'US10Y');
    const dxy = dataList.find(d => d.id === 'DXY');

    // US Equities positive = positive for Nifty
    if (nasdaq && nasdaq.changePercent > 0.5) sentimentScore += 2;
    else if (nasdaq && nasdaq.changePercent < -0.5) sentimentScore -= 2;

    if (sp500 && sp500.changePercent > 0.4) sentimentScore += 1.5;
    else if (sp500 && sp500.changePercent < -0.4) sentimentScore -= 1.5;

    // Crude oil down = positive for India; Crude up = negative for India
    if (brent && brent.changePercent < -1.0) sentimentScore += 1.5;
    else if (brent && brent.changePercent > 1.0) sentimentScore -= 1.5;

    // US 10Y Yield up = FII outflow pressure on India; Yield down = positive
    if (us10y && us10y.changePercent < -1.0) sentimentScore += 1.5;
    else if (us10y && us10y.changePercent > 1.0) sentimentScore -= 1.5;

    // Dollar Index up = FII outflows; DXY down = FII inflows
    if (dxy && dxy.changePercent < -0.3) sentimentScore += 1;
    else if (dxy && dxy.changePercent > 0.3) sentimentScore -= 1;

    let globalVerdict = '⚪ Neutral / Mixed Global Cues';
    let globalSentiment = 'neutral';
    let indianOpeningBias = 'Flat to In-Line Open (±20 to ±40 pts on Nifty)';

    if (sentimentScore >= 3.0) {
      globalVerdict = '🟢 Strong Bullish Global Tailwinds';
      globalSentiment = 'bullish';
      indianOpeningBias = 'High Probability of Positive Gap-Up (+80 to +160 pts on Nifty)';
    } else if (sentimentScore <= -3.0) {
      globalVerdict = '🔴 Significant Bearish Global Headwinds';
      globalSentiment = 'bearish';
      indianOpeningBias = 'High Probability of Negative Gap-Down (-80 to -180 pts on Nifty)';
    } else if (sentimentScore > 0) {
      globalVerdict = '🟢 Mild Positive Global Cues';
      globalSentiment = 'bullish';
      indianOpeningBias = 'Mild Positive Bias (+30 to +60 pts on Nifty)';
    } else if (sentimentScore < 0) {
      globalVerdict = '🔴 Mild Global Weakness';
      globalSentiment = 'bearish';
      indianOpeningBias = 'Mild Caution / Pullback Bias (-30 to -70 pts on Nifty)';
    }

    const payload = {
      sentimentScore,
      globalVerdict,
      globalSentiment,
      indianOpeningBias,
      items: dataList,
      updatedAt: new Date().toISOString()
    };

    this.cache.overview = payload;
    this.cache.overviewTimestamp = now;
    return payload;
  }

  async getGlobalNewsAndImpact(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && this.cache.news && (now - this.cache.newsTimestamp < this.CACHE_TTL_MS)) {
      return this.cache.news;
    }

    try {
      const queryTerms = [
        '"US Federal Reserve" OR "Fed rate" inflation',
        '"Brent crude oil" prices global economy',
        '"US 10-year yield" OR "Wall Street rally" FII',
        '"GIFT Nifty" OR "global markets" Indian stock market'
      ];

      const queryString = encodeURIComponent(queryTerms.join(' OR '));
      const feedUrl = `https://news.google.com/rss/search?q=${queryString}&hl=en-US&gl=US&ceid=US:en`;

      const feed = await parser.parseURL(feedUrl);
      const items = feed.items || [];

      const classifiedArticles = items.slice(0, 15).map(item => {
        const title = item.title || '';
        let category = 'Global Macro';
        let indianImpact = 'Indirect / Market Sentiment';
        let sentiment = 'neutral';

        if (/fed|rate hike|rate cut|powell|interest rate/i.test(title)) {
          category = 'US Fed & Interest Rates';
          indianImpact = 'Directly impacts FII liquidity & high-growth IT valuations (TCS, Infosys).';
          sentiment = /cut|pause|cooling/i.test(title) ? 'bullish' : 'bearish';
        } else if (/crude|oil|opec|brent/i.test(title)) {
          category = 'Crude Oil & Energy';
          indianImpact = 'Crude drops reduce India import bill (bullish for Paints, Tyres, OMCs). Spikes trigger inflation worries.';
          sentiment = /fall|drop|slide|plunge/i.test(title) ? 'bullish' : 'bearish';
        } else if (/yield|treasury|bonds/i.test(title)) {
          category = 'US Bond Yields';
          indianImpact = 'Rising US yields spark foreign institutional selling in emerging markets like India.';
          sentiment = /drop|fall|ease/i.test(title) ? 'bullish' : 'bearish';
        } else if (/tech|nasdaq|ai|nvidia|apple|earnings/i.test(title)) {
          category = 'Wall Street Tech Rally';
          indianImpact = 'Strong Nasdaq tech sentiment directly drives next-day buying in Indian IT sector.';
          sentiment = /rally|surge|gain|jump/i.test(title) ? 'bullish' : 'bearish';
        }

        return {
          title,
          link: item.link,
          pubDate: item.pubDate,
          source: item.source || 'Global Financial Media',
          category,
          indianImpact,
          sentiment
        };
      });

      // Macro Transmission Channels to Indian Markets
      const macroImpactMatrix = [
        {
          driver: 'US 10-Year Treasury Yields & Fed Rates',
          transmission: 'High US yields trigger foreign portfolio (FII) outflows from Indian equities into risk-free US treasuries. A yield decline triggers aggressive FII risk-on buying.',
          affectedSectors: 'Nifty IT, High-Beta Banking, Large-cap FMCG'
        },
        {
          driver: 'Brent Crude Oil Price ($/bbl)',
          transmission: 'India imports >85% of crude oil. Every $10 decline in Brent crude reduces Indian current account deficit by ~$15B and cools retail inflation.',
          affectedSectors: 'Asian Paints, Berger Paints, MRF, HPCL, BPCL, Aviation (IndiGo)'
        },
        {
          driver: 'US Dollar Index (DXY) & USD/INR',
          transmission: 'Stronger Dollar triggers Rupee depreciation. Beneficial for Indian export earners (IT & Pharma), but creates imported inflation for domestic consumer plays.',
          affectedSectors: 'IT Services (TCS, INFY), Sun Pharma, Cipla, Domestic Auto'
        },
        {
          driver: 'Wall Street Tech Sentiment (Nasdaq)',
          transmission: 'High correlation with opening sentiment of Indian IT heavyweights (TCS, Infosys, HCL Tech, Wipro), which comprise ~14% of NIFTY 50 index weight.',
          affectedSectors: 'Nifty IT Index, Tech Mahindra, LTIMindtree, Coforge'
        }
      ];

      // Today's Executive Global Transmission Summary
      const bullishCues = classifiedArticles.filter(a => a.sentiment === 'bullish').length;
      const bearishCues = classifiedArticles.filter(a => a.sentiment === 'bearish').length;

      let globalMood = '⚪ Balanced / Mixed Global Developments';
      let niftyImpact = 'Global cues suggest steady opening for NIFTY 50. Key focus remains on GIFT Nifty premium and domestic liquidity absorption.';
      let bankNiftyImpact = 'Banking index to track US 10-year yield stability. FII inflows support large private banks.';

      if (bullishCues > bearishCues + 1) {
        globalMood = '🟢 Global Risk-On Tailwinds Driving Emerging Markets';
        niftyImpact = 'Wall Street tech strength and easing bond yields provide a solid opening buffer for NIFTY 50 (+50 to +110 pts). IT heavyweights (TCS, Infosys) set to lead opening gains.';
        bankNiftyImpact = 'Easing US dollar pressure creates room for banking capital inflows, supporting HDFC Bank and ICICI Bank.';
      } else if (bearishCues > bullishCues + 1) {
        globalMood = '🔴 Global Risk-Off Caution (Yields / Crude / Geopolitics)';
        niftyImpact = 'Elevated crude or sticky global yields pose opening headwinds for NIFTY 50 (-60 to -120 pts). Defensives (Pharma/FMCG) preferred over high-PE growth plays.';
        bankNiftyImpact = 'Banking stocks may see initial foreign institutional selling pressure. Watch key pivot supports.';
      }

      const todayGlobalSummary = {
        globalMood,
        niftyImpact,
        bankNiftyImpact,
        bullishCues,
        bearishCues,
        generatedAt: new Date().toISOString()
      };

      const result = {
        macroImpactMatrix,
        todayGlobalSummary,
        articles: classifiedArticles,
        scannedAt: new Date().toISOString()
      };

      this.cache.news = result;
      this.cache.newsTimestamp = now;
      return result;
    } catch (err) {
      console.warn('[GlobalMarketService] Error fetching global news:', err.message);
      return {
        macroImpactMatrix: [],
        articles: [],
        scannedAt: new Date().toISOString()
      };
    }
  }
}

module.exports = new GlobalMarketService();
