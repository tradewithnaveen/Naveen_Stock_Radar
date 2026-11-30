const cron = require('node-cron');
const storage = require('../data/storage');
const marketData = require('./marketData');
const newsScanner = require('./newsScanner');
const emailService = require('./emailService');
const globalMarketService = require('./globalMarketService');
const telegramService = require('./telegramService');
const marketRegimeService = require('./marketRegimeService');
const relativeStrengthService = require('./relativeStrengthService');
const swingScannerService = require('./swingScannerService');
const goldenSwingService = require('./goldenSwingService');

class SchedulerService {
  constructor() {
    this.cronTask = null;
    this.swingScannerTask = null;
    this.goldenSwingTask = null;
  }

  start() {
    // 1. Automatic Daily Pillar 3 Forming Base Scanner at 08:30 AM IST Monday through Friday
    this.swingScannerTask = cron.schedule('30 8 * * 1-5', async () => {
      console.log('[Scheduler] ⏰ Running Automatic Daily 08:30 AM Pillar 3 Swing Base Scanner...');
      try {
        await swingScannerService.getSwingRecommendations(true);
      } catch (e) {
        console.warn('[Scheduler] Daily swing scan error:', e.message);
      }
    }, {
      scheduled: true,
      timezone: 'Asia/Kolkata'
    });

    // 2. Automatic Daily Money Making Swing (EMA 20/200 Golden Cross) Scanner at 08:35 AM IST
    this.goldenSwingTask = cron.schedule('35 8 * * 1-5', async () => {
      console.log('[Scheduler] ⏰ Running Automatic Daily 08:35 AM Money Making Swing (EMA 20/200) Scanner...');
      try {
        await goldenSwingService.scanMoneyMakingSwings(true);
      } catch (e) {
        console.warn('[Scheduler] Daily golden swing scan error:', e.message);
      }
    }, {
      scheduled: true,
      timezone: 'Asia/Kolkata'
    });

    // 3. Pre-Market Email & Telegram Briefing at 08:45 AM IST Monday through Friday
    this.cronTask = cron.schedule('45 8 * * 1-5', async () => {
      console.log('[Scheduler] ⏰ Running Daily 08:45 AM Pre-Market Briefing Job...');
      await this.triggerBriefingNow();
    }, {
      scheduled: true,
      timezone: 'Asia/Kolkata'
    });

    console.log('[Scheduler] Automated Daily Schedulers active: 08:30 AM Pillar 3, 08:35 AM Money Making Swing & 08:45 AM Morning Briefing');
  }

  async triggerBriefingNow() {
    try {
      const settings = storage.getSettings();
      const hasGmail = settings.emailAlertsEnabled && settings.gmailUser && settings.gmailAppPassword;
      const hasTelegram = settings.telegramAlertsEnabled && settings.telegramBotToken && settings.telegramChatId;

      if (!hasGmail && !hasTelegram) {
        return {
          success: false,
          error: 'Gmail 16-character App Password is not configured. Please open Settings -> enter your 16-letter Gmail App Password -> click Save Settings.'
        };
      }

      const activeWl = storage.getActiveWatchlist();
      if (!activeWl || !activeWl.stocks || activeWl.stocks.length === 0) {
        return { success: false, error: 'No stocks in active watchlist to brief.' };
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

      // 2. Fetch market indices, regime, sectors & global overview
      const [indices, globalOverview, regimeData, sectorData] = await Promise.all([
        marketData.getMarketIndices(),
        globalMarketService.getGlobalOverview(),
        marketRegimeService.getMarketRegime(),
        relativeStrengthService.getSectorRankings()
      ]);

      // 3. Fetch overnight news summary
      const newsMap = {};
      for (const s of activeWl.stocks) {
        newsMap[s.symbol] = await newsScanner.scanStockNews(s.symbol, s.name);
      }

      let emailResult = { success: false };
      let tgResult = { success: false };

      // 4. Send briefing via Gmail
      if (hasGmail) {
        emailResult = await emailService.sendDailyPreMarketBriefing(
          settings.gmailUser,
          settings.gmailAppPassword,
          settings.alertRecipientEmail || settings.gmailUser,
          activeWl,
          enrichedStocks,
          indices,
          newsMap,
          globalOverview,
          regimeData,
          sectorData
        );
        if (emailResult.success) console.log('[Scheduler] ✅ Morning Briefing dispatched to Gmail!');
      }

      // 5. Send briefing via Telegram if configured
      if (hasTelegram) {
        tgResult = await telegramService.sendDailyPreMarketBriefing(
          settings.telegramBotToken,
          settings.telegramChatId,
          activeWl,
          enrichedStocks,
          indices,
          newsMap
        );
      }

      const isSuccess = emailResult.success || tgResult.success;
      let msg = '';
      if (emailResult.success && tgResult.success) {
        msg = `🌅 Morning Briefing dispatched to ${settings.alertRecipientEmail || settings.gmailUser} and Telegram!`;
      } else if (emailResult.success) {
        msg = `🌅 Morning Briefing dispatched to ${settings.alertRecipientEmail || settings.gmailUser}!`;
      } else if (tgResult.success) {
        msg = '🌅 Morning Briefing dispatched to Telegram!';
      }

      if (isSuccess) {
        storage.recordAlert({
          symbol: 'ALL',
          stockName: activeWl.name,
          currentPrice: 0,
          triggerPrice: 0,
          condition: 'briefing',
          message: msg
        });
      }

      return {
        success: isSuccess,
        message: msg,
        error: isSuccess ? null : (emailResult.error || tgResult.error || 'Failed to dispatch briefing')
      };
    } catch (err) {
      console.error('[Scheduler] Error compiling morning briefing:', err.message);
      return { success: false, error: err.message };
    }
  }
}

module.exports = new SchedulerService();
