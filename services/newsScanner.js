const Parser = require('rss-parser');
const parser = new Parser({
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  },
  timeout: 10000
});

// Catalyst classification rules
const BULLISH_PATTERNS = [
  { pattern: /\b(order win|bags order|awarded contract|secures order|wins contract|deal worth|crore order|billion order)\b/i, weight: 3.5, tag: 'Major Order / Contract Win', type: 'revenue_growth' },
  { pattern: /\b(usfda clearance|fda approval|eir received|inspection closed|vapi unit|facility approved|no action indicated|nai status)\b/i, weight: 3.5, tag: 'USFDA Regulatory Approval', type: 'regulatory_positive' },
  { pattern: /\b(profit surges|profit up|q[1-4] profit jumps|net profit up|revenue rises|beats estimates|record profit|ebitda jumps|margin expansion)\b/i, weight: 3.5, tag: 'Strong Earnings / Beat', type: 'earnings_surge' },
  { pattern: /\b(bonus share|stock split|dividend announcement|interim dividend|special dividend|buyback|share repurchase)\b/i, weight: 2.5, tag: 'Shareholder Reward / Buyback', type: 'capital_return' },
  { pattern: /\b(acquires|merger|partnership|joint venture|strategic tie-up|expansion|new plant|capacity expansion)\b/i, weight: 2.5, tag: 'Business Expansion / M&A', type: 'growth_capex' },
  { pattern: /\b(target raised|upgrade|buy rating|outperform|jefferies raises|morgan stanley|clsa|goldman sachs|nomura|investec|ubs)\b/i, weight: 2.0, tag: 'Institutional Upgrade', type: 'brokerage_upgrade' },
  { pattern: /\b(fii buy|promoter raises stake|insider purchase|block deal buy|stake hike|promoter buying)\b/i, weight: 2.5, tag: 'Promoter / FII Inflow', type: 'smart_money' }
];

const BEARISH_PATTERNS = [
  { pattern: /\b(form 483|warning letter|import alert|oai status|data integrity|regulatory inspection)\b/i, weight: 4.0, tag: 'USFDA Warning / Import Alert', type: 'regulatory_negative' },
  { pattern: /\b(sebi probe|sebi order|sebi notice|penalty levied|ed raid|cbi raid|tax evasion|fraud|investigation|forensic audit)\b/i, weight: 4.0, tag: 'Regulatory / Legal Action', type: 'legal_probe' },
  { pattern: /\b(net loss|profit plunges|profit down|q[1-4] loss|revenue drops|misses estimates|margin squeeze|ebitda falls)\b/i, weight: 3.5, tag: 'Weak Earnings Miss', type: 'earnings_miss' },
  { pattern: /\b(resigns|md resigns|ceo steps down|cfo resigns|auditor resigns|management turmoil|independent director)\b/i, weight: 3.5, tag: 'Top Leadership Exit', type: 'governance_risk' },
  { pattern: /\b(downgrade|sell rating|underperform|target cut|slashes target|cut to neutral|cautions on valuation)\b/i, weight: 2.0, tag: 'Brokerage Downgrade', type: 'brokerage_cut' },
  { pattern: /\b(promoter sells|promoter pledges|default on debt|insolvency|nclt|credit rating downgraded)\b/i, weight: 3.5, tag: 'Promoter Debt / Pledge Risk', type: 'debt_crisis' }
];

const NOISE_PATTERNS = [
  /\b(stocks to buy today|top stocks to watch|expert recommendations|market live|share market tips|technical chart view|hot stocks|broker recommendations|wealth creation)\b/i
];

class NewsScannerService {
  constructor() {
    this.cache = new Map(); // symbol -> { timestamp, data }
    this.CACHE_TTL_MS = 3 * 60 * 1000; // 3 min cache
  }

  isWithinWindow(pubDateStr, hours = 72) {
    if (!pubDateStr) return false;
    const pubTime = new Date(pubDateStr).getTime();
    const now = Date.now();
    const diffHours = (now - pubTime) / (1000 * 60 * 60);
    return diffHours >= 0 && diffHours <= hours;
  }

  isOvernightOrWeekend(pubDateStr) {
    if (!pubDateStr) return false;
    const date = new Date(pubDateStr);
    
    // Indian Standard Time (UTC + 5:30)
    const istOffset = 5.5 * 60 * 60 * 1000;
    const istDate = new Date(date.getTime() + istOffset);
    const day = istDate.getUTCDay(); // 0 is Sunday, 6 is Saturday
    const hours = istDate.getUTCHours();
    const minutes = istDate.getUTCMinutes();
    const timeInHours = hours + minutes / 60;

    // Weekend
    if (day === 0 || day === 6) return true;
    if (day === 5 && timeInHours >= 15.5) return true;
    if (day === 1 && timeInHours < 9.25) return true;

    // Overnight on weekdays: after 15:30 IST or before 09:15 IST
    if (timeInHours >= 15.5 || timeInHours < 9.25) return true;

    return false;
  }

  classifySentiment(title, snippet = '') {
    const text = `${title} ${snippet}`;

    // Filter noise
    for (const np of NOISE_PATTERNS) {
      if (np.test(text)) {
        return {
          sentiment: 'neutral',
          impact: 'low',
          tag: 'Market Commentary / Routine',
          score: 0,
          type: 'noise'
        };
      }
    }

    let bullishScore = 0;
    let bullishTags = [];
    let bullishTypes = [];
    for (const b of BULLISH_PATTERNS) {
      if (b.pattern.test(text)) {
        bullishScore += b.weight;
        bullishTags.push(b.tag);
        bullishTypes.push(b.type);
      }
    }

    let bearishScore = 0;
    let bearishTags = [];
    let bearishTypes = [];
    for (const b of BEARISH_PATTERNS) {
      if (b.pattern.test(text)) {
        bearishScore += b.weight;
        bearishTags.push(b.tag);
        bearishTypes.push(b.type);
      }
    }

    if (bearishScore > 0 && bearishScore >= bullishScore) {
      const impact = bearishScore >= 3.0 ? 'high' : 'medium';
      return {
        sentiment: 'bearish',
        impact,
        tag: bearishTags[0] || 'Bearish Risk',
        score: -bearishScore,
        type: bearishTypes[0] || 'bearish_risk'
      };
    }

    if (bullishScore > 0) {
      const impact = bullishScore >= 3.0 ? 'high' : 'medium';
      return {
        sentiment: 'bullish',
        impact,
        tag: bullishTags[0] || 'Bullish Catalyst',
        score: bullishScore,
        type: bullishTypes[0] || 'bullish_catalyst'
      };
    }

    return {
      sentiment: 'neutral',
      impact: 'low',
      tag: 'General Financial Update',
      score: 0,
      type: 'neutral_update'
    };
  }

  getCleanSource(title) {
    if (!title) return 'Financial Media';
    const parts = title.split(' - ');
    if (parts.length > 1) {
      return parts[parts.length - 1].trim();
    }
    return 'Financial Media';
  }

  // Generates deep price movement impact analysis
  generatePriceImpactAnalysis(symbol, articles, overnightArticles, highImpactArticles, overallScore) {
    const totalCount = articles.length;
    const overnightCount = overnightArticles.length;
    const highImpactCount = highImpactArticles.length;

    // Collect tags
    const activeTags = [...new Set(overnightArticles.map(a => a.tag).filter(t => t && !t.includes('Routine')))];

    let sentiment = 'neutral';
    let verdict = '⚪ Steady / In-Line Opening Expected';
    let expectedPriceAction = '';
    let technicalAlignment = '';
    let openGamePlan = '';
    let gapProbability = 'Neutral / Flat (±0.3%)';

    if (overallScore >= 3.0 || (highImpactCount > 0 && overallScore > 1.5)) {
      sentiment = 'bullish';
      verdict = '🟢 Strong Bullish Overnight Catalyst Detected';
      gapProbability = 'High Probability of Positive Gap-Up (+0.8% to +2.5%)';

      const mainTag = activeTags[0] || 'Positive Fundamental Catalyst';
      expectedPriceAction = `Strong pre-market buying pressure expected at the 9:08 AM price match. News catalyst (${mainTag}) is likely to trigger initial retail rush and institutional re-rating on the opening tick. If broader Nifty is supportive, expect strong follow-through buying in the first 30 minutes.`;

      technicalAlignment = `Validates long breakout technical setups. If current pre-market indication crosses above your alert trigger price, the setup converts into a high-momentum breakout play.`;

      openGamePlan = `Tactical Rule: Do not blindly chase if the opening gap-up exceeds +3.0% (exhaustion gap risk). Wait for the first 15-minute candle to test the breakout level as support; enter on confirmation with stop-loss strictly placed below the opening 5-minute low.`;

    } else if (overallScore <= -3.0 || (highImpactCount > 0 && overallScore < -1.5)) {
      sentiment = 'bearish';
      verdict = '🔴 High Risk Bearish Overnight Event Detected';
      gapProbability = 'High Probability of Negative Gap-Down (-1.0% to -3.5%)';

      const mainTag = activeTags[0] || 'Adverse Regulatory/Earnings Event';
      expectedPriceAction = `Significant selling overhang expected at 9:15 AM opening bell. Catalyst (${mainTag}) will prompt panic exit from weak hands and institutional derisking. Downside momentum may test lower support zones immediately.`;

      technicalAlignment = `Direct threat to bullish setups. An opening gap-down may breach your planned Stop Loss level before you can react, triggering immediate stop-out conditions.`;

      openGamePlan = `Tactical Rule: Avoid aggressive bottom-fishing at 9:15 AM open. Wait at least 45 minutes for initial capitulation volume to dry up before assessing any reversal setup. If holding positions, honor stop-losses strictly.`;

    } else if (overallScore > 0) {
      sentiment = 'bullish';
      verdict = '🟢 Mild Positive Overnight Sentiment';
      gapProbability = 'Mild Positive Bias (+0.2% to +0.8%)';

      expectedPriceAction = `Stock is carrying mild positive sentiment from recent coverage (${activeTags.join(', ') || 'routine positive cues'}). Opening price will largely mirror sector momentum and Nifty gap-up direction.`;

      technicalAlignment = `Supports ongoing technical momentum. Your trigger price remains the key decider for trade execution.`;

      openGamePlan = `Tactical Rule: Trade purely based on your technical trigger price. Enter only if price sustainably trades above the trigger with above-average volume.`;

    } else if (overallScore < 0) {
      sentiment = 'bearish';
      verdict = '🔴 Mild Negative Overnight Headwind';
      gapProbability = 'Mild Negative Bias (-0.2% to -0.8%)';

      expectedPriceAction = `Minor profit booking or cautious trading expected on the opening tick. Stock could underperform its benchmark sector during early trade.`;

      technicalAlignment = `Requires patience. Watch if buyers defend immediate support levels before considering trigger entries.`;

      openGamePlan = `Tactical Rule: Wait for clear price stabilization. Do not pre-empt breakouts while mild negative news overhang is being digested.`;

    } else {
      sentiment = 'neutral';
      verdict = '⚪ No Market-Moving Overnight Shocks';
      gapProbability = 'Flat / Sector Dependent (0.0% to ±0.4%)';

      expectedPriceAction = `No high-impact overnight announcements or disclosures detected. Stock will trade strictly in sync with GIFT Nifty cues, sector sentiment, and intraday technical volume.`;

      technicalAlignment = `100% Technical-Driven Day. Your chart analysis, support/resistance levels, and trigger price will dictate 100% of the price action today.`;

      openGamePlan = `Tactical Rule: Stick strictly to your technical game plan. Enter only when your trigger price is decisively breached with volume confirmation.`;
    }

    return {
      sentiment,
      verdict,
      gapProbability,
      expectedPriceAction,
      technicalAlignment,
      openGamePlan,
      catalystTags: activeTags
    };
  }

  async scanStockNews(symbol, companyName = '') {
    const cleanSym = symbol.toUpperCase().replace(/\.NS|\.BO/g, '').trim();
    const cacheKey = cleanSym;

    if (this.cache.has(cacheKey)) {
      const cached = this.cache.get(cacheKey);
      if (Date.now() - cached.timestamp < this.CACHE_TTL_MS) {
        return cached.data;
      }
    }

    try {
      const queryTerms = [`"${cleanSym}" share price`];
      if (companyName && companyName !== cleanSym) {
        const cleanName = companyName.replace(/Ltd|Limited|Industries|India/gi, '').trim();
        if (cleanName.length > 2) {
          queryTerms.push(`"${cleanName}"`);
        }
      }

      const queryString = encodeURIComponent(queryTerms.join(' OR '));
      const feedUrl = `https://news.google.com/rss/search?q=${queryString}&hl=en-IN&gl=IN&ceid=IN:en`;

      const feed = await parser.parseURL(feedUrl);
      const items = feed.items || [];

      // Filter articles published in the last 72 hours
      const recentItems = items.filter(i => this.isWithinWindow(i.pubDate, 72));

      const processedArticles = recentItems.slice(0, 15).map(item => {
        const title = item.title || '';
        const source = this.getCleanSource(title);
        const cleanTitle = title.replace(new RegExp(` - ${source}$`), '');
        const classification = this.classifySentiment(cleanTitle, item.contentSnippet || '');
        const isOvernight = this.isOvernightOrWeekend(item.pubDate);

        return {
          title: cleanTitle,
          source,
          link: item.link,
          pubDate: item.pubDate,
          isOvernight,
          sentiment: classification.sentiment,
          impact: classification.impact,
          tag: classification.tag,
          type: classification.type,
          score: classification.score
        };
      });

      const overnightArticles = processedArticles.filter(a => a.isOvernight);
      const highImpactArticles = processedArticles.filter(a => a.impact === 'high');

      let totalScore = 0;
      for (const a of overnightArticles) {
        totalScore += a.score;
      }

      // Generate deep price impact analysis
      const impactAnalysis = this.generatePriceImpactAnalysis(
        cleanSym,
        processedArticles,
        overnightArticles,
        highImpactArticles,
        totalScore
      );

      const result = {
        symbol: cleanSym,
        totalArticles: processedArticles.length,
        overnightCount: overnightArticles.length,
        highImpactCount: highImpactArticles.length,
        overallSentiment: impactAnalysis.sentiment,
        verdict: impactAnalysis.verdict,
        gapProbability: impactAnalysis.gapProbability,
        expectedPriceAction: impactAnalysis.expectedPriceAction,
        technicalAlignment: impactAnalysis.technicalAlignment,
        openGamePlan: impactAnalysis.openGamePlan,
        catalystTags: impactAnalysis.catalystTags,
        articles: processedArticles,
        overnightArticles: overnightArticles,
        scannedAt: new Date().toISOString()
      };

      this.cache.set(cacheKey, { timestamp: Date.now(), data: result });
      return result;
    } catch (err) {
      console.warn(`[NewsScanner] Error scanning news for ${cleanSym}:`, err.message);
      return {
        symbol: cleanSym,
        totalArticles: 0,
        overnightCount: 0,
        highImpactCount: 0,
        overallSentiment: 'neutral',
        verdict: '⚠️ News Feed Currently Unavailable',
        gapProbability: 'Unknown',
        expectedPriceAction: 'Unable to fetch recent headlines. Rely on pre-market price action and technical charts.',
        technicalAlignment: 'Trade strictly on chart trigger levels.',
        openGamePlan: 'Confirm prices manually at 9:15 AM.',
        catalystTags: [],
        articles: [],
        overnightArticles: [],
        scannedAt: new Date().toISOString()
      };
    }
  }

  async scanBatch(stocks) {
    if (!stocks || stocks.length === 0) return {};
    const results = {};
    for (const s of stocks) {
      results[s.symbol] = await this.scanStockNews(s.symbol, s.name);
    }
    return results;
  }
}

module.exports = new NewsScannerService();
