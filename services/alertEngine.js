const storage = require('../data/storage');
const marketData = require('./marketData');
const newsScanner = require('./newsScanner');
const emailService = require('./emailService');
const telegramService = require('./telegramService');

class AlertEngine {
  constructor() {
    this.intervalHandle = null;
    this.isScanning = false;
    this.recentAlerts = []; // in-memory broadcast queue for frontend
  }

  start(intervalMs = 25000) {
    if (this.intervalHandle) clearInterval(this.intervalHandle);
    console.log(`[AlertEngine] Starting background market & alert scanner every ${intervalMs / 1000}s...`);
    
    // Run immediately once
    this.checkAlerts();

    this.intervalHandle = setInterval(() => {
      this.checkAlerts();
    }, intervalMs);
  }

  stop() {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  async checkAlerts() {
    if (this.isScanning) return;
    this.isScanning = true;

    try {
      const activeWl = storage.getActiveWatchlist();
      const settings = storage.getSettings();
      if (!activeWl || !activeWl.stocks || activeWl.stocks.length === 0) {
        this.isScanning = false;
        return;
      }

      // Fetch batch quotes
      const quotes = await marketData.getBatchQuotes(activeWl.stocks);
      const quoteMap = new Map();
      quotes.forEach(q => quoteMap.set(q.symbol, q));

      for (const stock of activeWl.stocks) {
        const quote = quoteMap.get(stock.symbol);
        if (!quote || quote.price === null || quote.price <= 0) continue;

        const currentPrice = quote.price;
        const trigger = stock.triggerPrice;
        if (!trigger || trigger <= 0) continue;

        let shouldTrigger = false;
        if (stock.alertCondition === 'crosses_above' && currentPrice >= trigger) {
          shouldTrigger = true;
        } else if (stock.alertCondition === 'crosses_below' && currentPrice <= trigger) {
          shouldTrigger = true;
        } else if (stock.alertCondition === 'near_1_percent') {
          const diffPct = Math.abs(currentPrice - trigger) / trigger * 100;
          if (diffPct <= 1.0) {
            shouldTrigger = true;
          }
        }

        // Trigger if condition met and not already triggered recently (cooldown 15 mins)
        const now = Date.now();
        const lastTriggered = stock.lastAlertAt ? new Date(stock.lastAlertAt).getTime() : 0;
        const cooldownPassed = (now - lastTriggered) > (15 * 60 * 1000);

        if (shouldTrigger && (!stock.alertTriggered || cooldownPassed)) {
          console.log(`[AlertEngine] 🚨 TRIGGER FIRED for ${stock.symbol} at ₹${currentPrice} (Trigger: ₹${trigger})`);

          // Update stock state
          storage.updateStock(activeWl.id, stock.id, {
            alertTriggered: true,
            lastAlertAt: new Date().toISOString()
          });

          const alertRecord = {
            symbol: stock.symbol,
            stockName: stock.name,
            currentPrice,
            triggerPrice: trigger,
            condition: stock.alertCondition,
            pattern: stock.pattern,
            message: `${stock.symbol} hit trigger price ₹${trigger} (Current: ₹${currentPrice})`
          };

          storage.recordAlert(alertRecord);
          this.recentAlerts.push({
            ...alertRecord,
            timestamp: new Date().toISOString()
          });

          // Gmail alert if configured
          if (settings.emailAlertsEnabled && settings.gmailUser && settings.gmailAppPassword) {
            emailService.sendPriceAlert(
              settings.gmailUser,
              settings.gmailAppPassword,
              settings.alertRecipientEmail || settings.gmailUser,
              stock,
              currentPrice,
              stock.alertCondition
            ).then(res => {
              if (res.success) console.log(`[AlertEngine] ✉️ Gmail price alert delivered for ${stock.symbol}`);
            }).catch(err => console.warn('[AlertEngine] Gmail alert error:', err.message));
          }

          // Telegram alert if configured
          if (settings.telegramAlertsEnabled && settings.telegramBotToken && settings.telegramChatId) {
            telegramService.sendPriceAlert(
              settings.telegramBotToken,
              settings.telegramChatId,
              stock,
              currentPrice,
              stock.alertCondition
            ).catch(err => console.warn('[AlertEngine] Telegram alert error:', err.message));
          }
        } else if (!shouldTrigger && stock.alertTriggered) {
          // Reset alert status if price retreats away from trigger
          storage.updateStock(activeWl.id, stock.id, { alertTriggered: false });
        }
      }
    } catch (err) {
      console.error('[AlertEngine] Error in scan cycle:', err.message);
    } finally {
      this.isScanning = false;
    }
  }

  getRecentUnconsumedAlerts() {
    const alerts = [...this.recentAlerts];
    this.recentAlerts = []; // clear after reading
    return alerts;
  }
}

module.exports = new AlertEngine();
