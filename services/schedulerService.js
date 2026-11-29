const cron = require('node-cron');
const storage = require('../data/storage');
const marketData = require('./marketData');
const newsScanner = require('./newsScanner');
const telegramService = require('./telegramService');

class SchedulerService {
  constructor() {
    this.cronTask = null;
  }

  start() {
    // 08:45 AM IST Monday through Friday
    // cron syntax: min hour day-of-month month day-of-week
    this.cronTask = cron.schedule('45 8 * * 1-5', async () => {
      console.log('[Scheduler] ⏰ Running Daily 08:45 AM Pre-Market Briefing Job...');
      await this.triggerBriefingNow();
    }, {
      scheduled: true,
      timezone: 'Asia/Kolkata'
    });

    console.log('[Scheduler] Daily 08:45 AM IST Pre-Market Briefing scheduler initialized');
  }

  async triggerBriefingNow() {
    try {
      const settings = storage.getSettings();
      if (!settings.telegramBotToken || !settings.telegramChatId) {
        console.log('[Scheduler] Telegram not configured. Skipping briefing dispatch.');
        return { success: false, error: 'Telegram Bot Token or Chat ID not configured in Settings.' };
      }

      const activeWl = storage.getActiveWatchlist();
      if (!activeWl || !activeWl.stocks || activeWl.stocks.length === 0) {
        console.log('[Scheduler] No stocks in active watchlist for briefing.');
        return { success: false, error: 'No stocks in active watchlist.' };
      }

      console.log(`[Scheduler] Compiling morning briefing for watchlist "${activeWl.name}"...`);

      // 1. Fetch latest quotes
      const quotes = await marketData.getBatchQuotes(activeWl.stocks);
      const quoteMap = new Map();
      quotes.forEach(q => quoteMap.set(q.symbol, q));

      const enrichedStocks = activeWl.stocks.map(s => {
        const q = quoteMap.get(s.symbol) || {};
        const cmp = q.price ?? null;
        let distanceToTriggerPct = null;
        if (cmp && s.triggerPrice > 0) {
          distanceToTriggerPct = Number((((s.triggerPrice - cmp) / cmp) * 100).toFixed(2));
        }
        return { ...s, cmp, distanceToTriggerPct };
      });

      // 2. Fetch market indices
      const indices = await marketData.getMarketIndices();

      // 3. Fetch overnight news summary
      const newsMap = {};
      for (const s of activeWl.stocks) {
        newsMap[s.symbol] = await newsScanner.scanStockNews(s.symbol, s.name);
      }

      // 4. Send briefing via Telegram
      const result = await telegramService.sendDailyPreMarketBriefing(
        settings.telegramBotToken,
        settings.telegramChatId,
        activeWl,
        enrichedStocks,
        indices,
        newsMap
      );

      if (result.success) {
        console.log('[Scheduler] ✅ Morning Briefing successfully dispatched to Telegram!');
        storage.recordAlert({
          symbol: 'ALL',
          stockName: activeWl.name,
          currentPrice: 0,
          triggerPrice: 0,
          condition: 'briefing',
          message: `Daily 08:45 AM Pre-Market Briefing dispatched to Telegram for "${activeWl.name}"`
        });
      }

      return result;
    } catch (err) {
      console.error('[Scheduler] Error compiling morning briefing:', err.message);
      return { success: false, error: err.message };
    }
  }
}

module.exports = new SchedulerService();
