const express = require('express');
const path = require('path');
const cors = require('cors');
const storage = require('./data/storage');
const marketData = require('./services/marketData');
const newsScanner = require('./services/newsScanner');
const indexNewsScanner = require('./services/indexNewsScanner');
const globalMarketService = require('./services/globalMarketService');
const emailService = require('./services/emailService');
const alertEngine = require('./services/alertEngine');
const telegramService = require('./services/telegramService');
const schedulerService = require('./services/schedulerService');
const fundamentalService = require('./services/fundamentalService');
const marketRegimeService = require('./services/marketRegimeService');
const relativeStrengthService = require('./services/relativeStrengthService');
const smartMoneyService = require('./services/smartMoneyService');
const journalService = require('./services/journalService');
const swingScannerService = require('./services/swingScannerService');
const goldenSwingService = require('./services/goldenSwingService');
const vcpScreenerService = require('./services/vcpScreenerService');
const signalChartService = require('./services/signalChartService');
const optionsService = require('./services/optionsService');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

// Health Check Endpoint for Cloud Deployments / Pingers
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    env: process.env.NODE_ENV || 'development'
  });
});

// =================== WATCHLIST & STOCK APIS ===================

// Get active watchlist with merged live quotes & overnight status
app.get('/api/watchlist', async (req, res) => {
  try {
    const activeWl = storage.getActiveWatchlist();
    const quotes = await marketData.getBatchQuotes(activeWl.stocks);
    const quoteMap = new Map();
    quotes.forEach(q => quoteMap.set(q.symbol, q));

    // Merge live data with technical analysis notes
    const enrichedStocks = activeWl.stocks.map(stock => {
      const q = quoteMap.get(stock.symbol) || {};
      const cmp = q.price ?? null;
      let distanceToTriggerPct = null;
      if (cmp && stock.triggerPrice > 0) {
        distanceToTriggerPct = Number((((stock.triggerPrice - cmp) / cmp) * 100).toFixed(2));
      }

      return {
        ...stock,
        cmp,
        change: q.change ?? 0,
        changePercent: q.changePercent ?? 0,
        dayHigh: q.dayHigh ?? null,
        dayLow: q.dayLow ?? null,
        previousClose: q.previousClose ?? null,
        open: q.open ?? null,
        volume: q.volume ?? 0,
        fiftyTwoWeekHigh: q.fiftyTwoWeekHigh ?? null,
        fiftyTwoWeekLow: q.fiftyTwoWeekLow ?? null,
        distanceToTriggerPct,
        isPreMarket: q.isPreMarket ?? false,
        gap: q.gap ?? { hasGapData: false },
        quoteStatus: cmp !== null ? 'LIVE' : 'OFFLINE'
      };
    });

    res.json({
      watchlist: {
        id: activeWl.id,
        name: activeWl.name,
        description: activeWl.description,
        stocks: enrichedStocks
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// List all watchlists
app.get('/api/watchlists', (req, res) => {
  try {
    const watchlists = storage.getWatchlists();
    const activeWl = storage.getActiveWatchlist();
    res.json({
      activeWatchlistId: activeWl.id,
      watchlists: watchlists.map(w => ({
        id: w.id,
        name: w.name,
        description: w.description,
        count: w.stocks.length
      }))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create watchlist
app.post('/api/watchlists', (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ error: 'Watchlist name is required' });
    const created = storage.createWatchlist(name.trim(), description || '');
    res.json({ success: true, watchlist: created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Switch active watchlist
app.post('/api/watchlists/active', (req, res) => {
  try {
    const { id } = req.body;
    storage.setActiveWatchlist(id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete watchlist
app.delete('/api/watchlists/:id', (req, res) => {
  try {
    storage.deleteWatchlist(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Add stock to active watchlist
app.post('/api/stocks', async (req, res) => {
  try {
    const {
      symbol,
      exchange,
      name,
      pattern,
      timeframe,
      technicalNotes,
      triggerPrice,
      alertCondition,
      targetPrice,
      stopLoss
    } = req.body;

    if (!symbol || !symbol.trim()) {
      return res.status(400).json({ error: 'Stock symbol is required' });
    }

    const activeWl = storage.getActiveWatchlist();
    
    // Quick validation: try to get quote to verify ticker & resolve name
    const quote = await marketData.getQuote(symbol.trim(), exchange || 'NSE');
    const resolvedName = name || quote.name || symbol.toUpperCase();

    const added = storage.addStockToWatchlist(activeWl.id, {
      symbol: symbol.trim().toUpperCase(),
      exchange: exchange || 'NSE',
      name: resolvedName,
      pattern: pattern || 'Breakout Setup',
      timeframe: timeframe || 'Daily',
      technicalNotes: technicalNotes || '',
      triggerPrice: parseFloat(triggerPrice) || 0,
      alertCondition: alertCondition || 'crosses_above',
      targetPrice: targetPrice ? parseFloat(targetPrice) : null,
      stopLoss: stopLoss ? parseFloat(stopLoss) : null
    });

    res.json({ success: true, stock: added });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Update stock
app.put('/api/stocks/:id', (req, res) => {
  try {
    const activeWl = storage.getActiveWatchlist();
    const updated = storage.updateStock(activeWl.id, req.params.id, req.body);
    res.json({ success: true, stock: updated });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Delete stock
app.delete('/api/stocks/:id', (req, res) => {
  try {
    const watchlistId = req.query.watchlistId || null;
    const deleted = storage.deleteStock(watchlistId, req.params.id);
    res.json({ success: true, deleted, id: req.params.id });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Get OHLCV Historical Candlestick Data
app.get('/api/stocks/:symbol/candles', async (req, res) => {
  try {
    const { symbol } = req.params;
    const { exchange, range, interval } = req.query;
    const candles = await marketData.getHistoricalCandles(
      symbol,
      exchange || 'NSE',
      range || '3mo',
      interval || '1d'
    );
    res.json({ symbol: symbol.toUpperCase(), candles });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =================== OVERNIGHT NEWS APIS ===================

// Get overnight news analysis for a stock
app.get('/api/stocks/:symbol/news', async (req, res) => {
  try {
    const { symbol } = req.params;
    const { name } = req.query;
    const newsData = await newsScanner.scanStockNews(symbol, name || '');
    res.json(newsData);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get Fundamental & Business Moat Analysis for a stock
app.get('/api/stocks/:symbol/fundamentals', async (req, res) => {
  try {
    const { symbol } = req.params;
    const { exchange } = req.query;
    const data = await fundamentalService.getFundamentalAnalysis(symbol, exchange || 'NSE');
    if (!data) return res.status(404).json({ error: 'Fundamental data unavailable' });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get overnight batch news summary for all active stocks
app.get('/api/news/radar', async (req, res) => {
  try {
    const activeWl = storage.getActiveWatchlist();
    const batchSummary = {};
    for (const stock of activeWl.stocks) {
      batchSummary[stock.symbol] = await newsScanner.scanStockNews(stock.symbol, stock.name);
    }
    res.json({ summary: batchSummary });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =================== MARKET OVERVIEW APIS ===================

// =================== 6-PILLAR INSTITUTIONAL APIS ===================

// Pillar 1: Market Regime & Traffic Light Engine
app.get('/api/market-regime', async (req, res) => {
  try {
    const regime = await marketRegimeService.getMarketRegime();
    res.json(regime);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Pillar 2: Sector Rotation & Outperformance Rankings
app.get('/api/sectors', async (req, res) => {
  try {
    const sectors = await relativeStrengthService.getSectorRankings();
    res.json({ sectors });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Pillar 2 & 3: Combined Smart Analysis (RS Score + Volume vs ADV + VCP Contraction)
app.get('/api/stocks/:symbol/smart-analysis', async (req, res) => {
  try {
    const { symbol } = req.params;
    const { exchange } = req.query;
    const [rsData, smartMoney] = await Promise.all([
      relativeStrengthService.calculateStockRS(symbol, exchange || 'NSE'),
      smartMoneyService.analyzeVolumeAndVCP(symbol, exchange || 'NSE')
    ]);
    res.json({
      symbol: symbol.toUpperCase(),
      relativeStrength: rsData,
      smartMoney: smartMoney
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Pillar 3: AI Smart Money Swing Radar & Backtested Picks (Filtered for Actively Forming Setups)
app.get('/api/swing-picks', async (req, res) => {
  try {
    const force = req.query.force === 'true' || req.query.refresh === 'true';
    const recommendations = await swingScannerService.getSwingRecommendations(force);
    res.json(recommendations);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Manual Option: Analyze ANY custom stock for Pillar 3 formation status
app.post('/api/swing-picks/scan-custom', async (req, res) => {
  try {
    const { symbol, exchange } = req.body;
    if (!symbol || !symbol.trim()) {
      return res.status(400).json({ error: 'Stock symbol is required' });
    }
    const evaluation = await swingScannerService.analyzeCustomStock(symbol.trim(), exchange || 'NSE');
    res.json({ success: true, setup: evaluation });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 1-Click: Add Swing Pick to Active Radar Watchlist
app.post('/api/swing-picks/add-to-radar', async (req, res) => {
  try {
    const { pick } = req.body;
    if (!pick || !pick.symbol) {
      return res.status(400).json({ error: 'Pick details are required' });
    }
    const activeWl = storage.getActiveWatchlist();
    const existing = activeWl.stocks.find(s => s.symbol.toUpperCase() === pick.symbol.toUpperCase());
    if (existing) {
      return res.status(400).json({ error: `${pick.symbol} is already in your active radar!` });
    }

    const added = storage.addStockToWatchlist(activeWl.id, {
      symbol: pick.symbol.toUpperCase(),
      exchange: 'NSE',
      name: pick.name || pick.symbol,
      pattern: `${pick.patternName} (Pillar 3 Setup)`,
      timeframe: 'Daily',
      technicalNotes: `[Pillar 3 Swing Setup] Entry: ₹${pick.entryPrice} | SL: ₹${pick.stopLoss} | T1: ₹${pick.target1} | Win Rate: ${pick.backtest?.winRate}% (${pick.backtest?.sampleSize} setups). Reason: ${pick.reasonToBuy?.summary || ''}`,
      triggerPrice: parseFloat(pick.entryPrice) || 0,
      alertCondition: 'near_1_percent',
      targetPrice: parseFloat(pick.target1) || null,
      stopLoss: parseFloat(pick.stopLoss) || null
    });

    res.json({ success: true, stock: added, message: `${pick.symbol} successfully added to your Radar with Stage-1 alert monitoring!` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =================== MONEY MAKING SWING (EMA 20/200 GOLDEN CROSS & RETEST) ===================

// GET /api/money-making-swings
app.get('/api/money-making-swings', async (req, res) => {
  try {
    const force = req.query.force === 'true' || req.query.refresh === 'true';
    const results = await goldenSwingService.scanMoneyMakingSwings(force);
    res.json(results);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/money-making-swings/scan-custom
app.post('/api/money-making-swings/scan-custom', async (req, res) => {
  try {
    const { symbol, exchange } = req.body;
    if (!symbol || !symbol.trim()) {
      return res.status(400).json({ error: 'Stock symbol is required' });
    }
    const evaluation = await goldenSwingService.analyzeCustomStock(symbol.trim(), exchange || 'NSE');
    res.json({ success: true, setup: evaluation });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// POST /api/money-making-swings/add-to-radar
app.post('/api/money-making-swings/add-to-radar', async (req, res) => {
  try {
    const { pick } = req.body;
    if (!pick || !pick.symbol) {
      return res.status(400).json({ error: 'Pick details are required' });
    }
    const activeWl = storage.getActiveWatchlist();
    const existing = activeWl.stocks.find(s => s.symbol.toUpperCase() === pick.symbol.toUpperCase());
    if (existing) {
      return res.status(400).json({ error: `${pick.symbol} is already in your active radar!` });
    }

    const added = storage.addStockToWatchlist(activeWl.id, {
      symbol: pick.symbol.toUpperCase(),
      exchange: 'NSE',
      name: pick.name || pick.symbol,
      pattern: `Golden Cross & Retest (${pick.testType === 'TESTING_EMA_20' ? '20 EMA' : '200 EMA'})`,
      timeframe: 'Daily',
      technicalNotes: `[Money Making Swing] Entry: ₹${pick.entryPrice} | SL: ₹${pick.stopLoss} | T1: ₹${pick.target1} | EMA20: ₹${pick.ema20} | EMA200: ₹${pick.ema200} | Win Rate: ${pick.backtest?.winRate}% (${pick.backtest?.sampleSize} setups). Reason: ${pick.reasonToBuy?.summary || ''}`,
      triggerPrice: parseFloat(pick.entryPrice) || 0,
      alertCondition: 'near_1_percent',
      targetPrice: parseFloat(pick.target1) || null,
      stopLoss: parseFloat(pick.stopLoss) || null
    });

    res.json({ success: true, stock: added, message: `${pick.symbol} added to Radar from Money Making Swing with Stage-1 alert monitoring!` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =================== NSE VCP STOCK SCREENER (DAILY TIMEFRAME) ===================

// GET /api/vcp/results - Get last cached scan result + current status
app.get('/api/vcp/results', (req, res) => {
  try {
    res.json({
      status: vcpScreenerService.getStatus(),
      result: vcpScreenerService.getLastResult()
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/vcp/status - Live scan progress polling
app.get('/api/vcp/status', (req, res) => {
  try {
    res.json(vcpScreenerService.getStatus());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/vcp/scan - Start a fresh live VCP scan
app.post('/api/vcp/scan', (req, res) => {
  try {
    const { universe } = req.body || {};
    const started = vcpScreenerService.startScan(universe || 'NIFTYTOTAL');
    res.json(started);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/vcp/check-custom - Evaluate ANY single NSE stock against all 18 VCP conditions
app.post('/api/vcp/check-custom', async (req, res) => {
  try {
    const { symbol } = req.body || {};
    if (!symbol || !symbol.trim()) {
      return res.status(400).json({ error: 'Stock symbol is required' });
    }
    const evaluation = await vcpScreenerService.checkSingleStock(symbol.trim());
    res.json({ success: true, stock: evaluation });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// POST /api/vcp/add-to-radar - 1-click add VCP candidate to active radar watchlist
app.post('/api/vcp/add-to-radar', async (req, res) => {
  try {
    const { stock } = req.body || {};
    if (!stock || !stock.symbol) {
      return res.status(400).json({ error: 'Stock details are required' });
    }
    const activeWl = storage.getActiveWatchlist();
    const existing = activeWl.stocks.find(s => s.symbol.toUpperCase() === stock.symbol.toUpperCase());
    if (existing) {
      return res.status(400).json({ error: `${stock.symbol} is already in your active radar!` });
    }

    const pivot = parseFloat(stock.levels?.pivotHigh || stock.metrics?.close) || 0;
    const sl = parseFloat(stock.levels?.suggestedStopLoss) || null;
    const target = pivot > 0 && sl ? Number((pivot + (pivot - sl) * 3).toFixed(2)) : null;

    const added = storage.addStockToWatchlist(activeWl.id, {
      symbol: stock.symbol.toUpperCase(),
      exchange: 'NSE',
      name: stock.name || stock.symbol,
      pattern: `${stock.tierLabel || 'VCP'} (${stock.waves?.sequenceText || 'Contraction'})`,
      timeframe: 'Daily',
      technicalNotes: `[Minervini VCP Scanner] Score: ${stock.vcpScore}/100 (${stock.tier}) | Waves: ${stock.waves?.sequenceText || 'N/A'} | Strict Script: ${stock.passedChecks}/${stock.totalChecks} | MCap: ₹${stock.metrics?.marketCapCr?.toLocaleString('en-IN') || 'N/A'} Cr | +${stock.metrics?.above52WLowPct}% off 52W Low | -${stock.metrics?.below52WHighPct}% from 52W High | Pivot: ₹${pivot} | SL: ₹${sl} (-${stock.levels?.riskPct}%)`,
      triggerPrice: pivot,
      alertCondition: 'crosses_above',
      targetPrice: target,
      stopLoss: sl
    });

    res.json({ success: true, stock: added, message: `${stock.symbol} added to Radar with Pivot ₹${pivot} breakout alert!` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =================== LIVE SIGNAL CHART TERMINAL (ANY STOCK / INDEX / TF) ===================

app.get('/api/signal-chart/meta', (req, res) => {
  res.json({
    quickSymbols: signalChartService.getQuickSymbols(),
    strategies: signalChartService.getStrategies(),
    timeframes: Object.entries(signalChartService.TIMEFRAME_MAP).map(([id, tf]) => ({ id, label: tf.label, isIntraday: tf.isIntraday }))
  });
});

app.get('/api/signal-chart/analyze', async (req, res) => {
  try {
    const { symbol, exchange, timeframe, strategy, allowShort } = req.query;
    const data = await signalChartService.analyzeChart({
      symbol: symbol || 'NIFTY 50',
      exchange: exchange || 'NSE',
      timeframe: timeframe || '15m',
      strategy: strategy || 'AUTO',
      allowShort: allowShort !== 'false'
    });
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// =================== LIVE OPTIONS CHAIN (CE / PE) & 15-20 PT SCALP CHART ===================

app.get('/api/options/chain', async (req, res) => {
  try {
    const { symbol, expiry, window } = req.query;
    const data = await optionsService.getOptionChain(
      symbol || 'NIFTY',
      expiry || null,
      Math.min(25, Math.max(5, Number(window) || 12))
    );
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: `NSE Option Chain unavailable: ${err.message}` });
  }
});

app.get('/api/options/chart', async (req, res) => {
  try {
    const { identifier, tf, targetPts, riskPts, lotSize } = req.query;
    if (!identifier) return res.status(400).json({ error: 'Option identifier is required' });
    const data = await optionsService.getOptionScalpChart({
      identifier,
      tfMinutes: Number(tf) || 3,
      targetPts: Number(targetPts) || 18,
      riskPts: Number(riskPts) || 18,
      lotSize: Number(lotSize) || 75
    });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: `NSE Option Chart unavailable: ${err.message}` });
  }
});

// Smart Strike Advisor: tells trader WHICH CE or PE strike chart to enter right now!
app.get('/api/options/recommend', async (req, res) => {
  try {
    const { symbol, expiry, tf, targetPts, riskPts } = req.query;
    const data = await optionsService.recommendBestStrikes({
      symbol: symbol || 'NIFTY',
      expiry: expiry || null,
      tfMinutes: Number(tf) || 3,
      targetPts: Number(targetPts) || 18,
      riskPts: Number(riskPts) || 18
    });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: `Options advisor unavailable: ${err.message}` });
  }
});

// 30-Day Real Spot-Proxy Backtest (ATM Delta ≈ 0.50 scaling)
app.get('/api/options/backtest', async (req, res) => {
  try {
    const { symbol, targetPts, riskPts } = req.query;
    const data = await optionsService.getProxyMultiDayBacktest({
      symbol: symbol || 'NIFTY',
      targetPts: Number(targetPts) || 18,
      riskPts: Number(riskPts) || 18
    });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: `Options backtest unavailable: ${err.message}` });
  }
});

// Pillar 5: Trade Journal Endpoints
app.get('/api/journal', (req, res) => {
  try {
    const trades = journalService.getTrades();
    res.json({ trades });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/journal', (req, res) => {
  try {
    const trade = journalService.addTrade(req.body);
    res.json({ success: true, trade });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/journal/:id', (req, res) => {
  try {
    const trade = journalService.updateTrade(req.params.id, req.body);
    res.json({ success: true, trade });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/journal/:id', (req, res) => {
  try {
    journalService.deleteTrade(req.params.id);
    res.json({ success: true, id: req.params.id });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/journal/analytics', (req, res) => {
  try {
    const analytics = journalService.getAnalytics();
    res.json({ analytics });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/indices', async (req, res) => {
  try {
    const indices = await marketData.getMarketIndices();
    res.json({ indices });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get comprehensive index radar (NIFTY, BANK NIFTY, SENSEX) with news & impact
app.get('/api/indices/radar', async (req, res) => {
  try {
    const [indicesQuotes, indexNews] = await Promise.all([
      marketData.getMarketIndices(),
      indexNewsScanner.scanAllIndices()
    ]);

    const quoteMap = {};
    indicesQuotes.forEach(q => { quoteMap[q.id] = q; });

    res.json({
      quotes: quoteMap,
      radar: indexNews
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get specific index news & analysis
app.get('/api/indices/:indexId/news', async (req, res) => {
  try {
    const { indexId } = req.params;
    const { refresh } = req.query;
    const data = await indexNewsScanner.scanIndexNews(indexId.toUpperCase());
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =================== GLOBAL MARKETS & MACRO APIS ===================

// Get Global Indices & Macro Barometers
app.get('/api/global/overview', async (req, res) => {
  try {
    const force = req.query.refresh === 'true';
    const overview = await globalMarketService.getGlobalOverview(force);
    res.json(overview);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get Global News & Transmission Impact on Indian Markets
app.get('/api/global/news', async (req, res) => {
  try {
    const force = req.query.refresh === 'true';
    const newsData = await globalMarketService.getGlobalNewsAndImpact(force);
    res.json(newsData);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =================== ALERTS & SETTINGS APIS ===================

// Poll recent alerts for UI notifications
app.get('/api/alerts/recent', (req, res) => {
  try {
    const alerts = alertEngine.getRecentUnconsumedAlerts();
    res.json({ alerts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Alert history
app.get('/api/alerts/history', (req, res) => {
  try {
    const history = storage.getAlertHistory();
    res.json({ history });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Clear history
app.delete('/api/alerts/history', (req, res) => {
  try {
    storage.clearAlertHistory();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Settings
app.get('/api/settings', (req, res) => {
  try {
    const settings = storage.getSettings();
    res.json({ settings });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/settings', (req, res) => {
  try {
    const updated = storage.updateSettings(req.body);
    res.json({ success: true, settings: updated });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Send test Telegram notification
app.post('/api/settings/test-telegram', async (req, res) => {
  try {
    const { botToken, chatId } = req.body;
    const result = await telegramService.sendTestMessage(botToken, chatId);
    if (result.success) {
      res.json({ success: true, message: 'Test alert sent successfully to Telegram!' });
    } else {
      res.status(400).json({ success: false, error: result.error });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Send test Gmail notification
app.post('/api/settings/test-email', async (req, res) => {
  try {
    const { gmailUser, gmailAppPassword, recipientEmail } = req.body;
    const result = await emailService.sendTestEmail(gmailUser, gmailAppPassword, recipientEmail);
    if (result.success) {
      res.json({ success: true, message: 'Test email delivered to your Gmail inbox!' });
    } else {
      res.status(400).json({ success: false, error: result.error });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Send Daily Pre-Market Briefing on demand (supports POST & GET for Vercel Cron)
const handleSendBriefing = async (req, res) => {
  try {
    const result = await schedulerService.triggerBriefingNow();
    if (result.success) {
      res.json({
        success: true,
        message: result.message || 'Morning Pre-Market Briefing sent successfully!'
      });
    } else {
      res.status(400).json({ success: false, error: result.error });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
app.post('/api/briefing/send-now', handleSendBriefing);
app.get('/api/briefing/send-now', handleSendBriefing);

// Fallback to index.html for SPA
app.get('{*path}', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Server (only when not in Vercel serverless function)
if (!process.env.VERCEL) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`====================================================`);
    console.log(`🚀 Naveen Stock Radar is live at: http://localhost:${PORT}`);
    console.log(`📱 Mobile/Network URL: http://192.168.29.101:${PORT}`);
    console.log(`📡 Indian Market Overnight News & Price Radar active`);
    console.log(`====================================================`);
    
    // Start background alert monitoring engine (runs every 25 seconds)
    alertEngine.start(25000);

    // Start 08:45 AM daily briefing scheduler
    schedulerService.start();
  });
}

module.exports = app;
