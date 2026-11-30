const fs = require('fs');
const path = require('path');
const supabase = require('./supabaseClient');

const DATA_FILE = path.join(__dirname, 'radar.json');

const DEFAULT_DATA = {
  activeWatchlistId: 'wl-default',
  watchlists: [
    {
      id: 'wl-default',
      name: 'Monday Breakout Radar',
      description: 'Stocks with strong technical chart setups to track for overnight catalysts',
      stocks: []
    },
    {
      id: 'wl-swing',
      name: 'Positional Swing Setups',
      description: 'Multi-week positional technical setups',
      stocks: []
    }
  ],
  settings: {
    gmailUser: 'tradewithnaveen1014@gmail.com',
    gmailAppPassword: '',
    alertRecipientEmail: 'tradewithnaveen1014@gmail.com',
    emailAlertsEnabled: true,
    telegramBotToken: '',
    telegramChatId: '',
    telegramAlertsEnabled: false,
    soundAlertsEnabled: true,
    browserNotificationsEnabled: true,
    autoScanOvernightNews: true,
    refreshIntervalSeconds: 30
  },
  alertHistory: []
};

class Storage {
  constructor() {
    this.memoryData = null;
    this.ensureInitialized();
    if (supabase) {
      this.syncFromSupabase();
    }
  }

  ensureInitialized() {
    if (!fs.existsSync(path.dirname(DATA_FILE))) {
      try { fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true }); } catch (e) {}
    }
    if (!fs.existsSync(DATA_FILE)) {
      this.save(DEFAULT_DATA);
    }
  }

  load() {
    if (this.memoryData) return this.memoryData;
    try {
      if (!fs.existsSync(DATA_FILE)) {
        this.memoryData = DEFAULT_DATA;
        return DEFAULT_DATA;
      }
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      this.memoryData = JSON.parse(raw);
      return this.memoryData;
    } catch (err) {
      this.memoryData = DEFAULT_DATA;
      return DEFAULT_DATA;
    }
  }

  save(data) {
    this.memoryData = data;
    try {
      fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
      return true;
    } catch (err) {
      // In serverless environment (like Vercel read-only filesystem), write to memory
      return true;
    }
  }

  async syncFromSupabase() {
    if (!supabase) return;
    try {
      const { data: watchlists, error: wlErr } = await supabase.from('watchlists').select('*');
      const { data: stocks, error: stErr } = await supabase.from('stocks').select('*');
      const { data: settingsData } = await supabase.from('settings').select('*').limit(1);

      if (watchlists && watchlists.length > 0) {
        const local = this.load();
        local.watchlists = watchlists.map(w => ({
          id: w.id,
          name: w.name,
          description: w.description || '',
          stocks: (stocks || []).filter(s => s.watchlist_id === w.id).map(s => ({
            id: s.id,
            symbol: s.symbol,
            exchange: s.exchange || 'NSE',
            name: s.name,
            pattern: s.pattern,
            timeframe: s.timeframe,
            technicalNotes: s.technical_notes,
            triggerPrice: Number(s.trigger_price),
            alertCondition: s.alert_condition,
            targetPrice: s.target_price ? Number(s.target_price) : null,
            stopLoss: s.stop_loss ? Number(s.stop_loss) : null,
            alertTriggered: !!s.alert_triggered,
            lastAlertAt: s.last_alert_at,
            addedAt: s.created_at
          }))
        }));

        if (settingsData && settingsData.length > 0) {
          const s = settingsData[0];
          local.settings = {
            telegramBotToken: s.telegram_bot_token || '',
            telegramChatId: s.telegram_chat_id || '',
            telegramAlertsEnabled: !!s.telegram_alerts_enabled,
            soundAlertsEnabled: s.sound_alerts_enabled !== false,
            browserNotificationsEnabled: s.browser_notifications_enabled !== false,
            autoScanOvernightNews: s.auto_scan_overnight_news !== false,
            refreshIntervalSeconds: s.refresh_interval_seconds || 30
          };
        }

        this.save(local);
        console.log('[Supabase] ✅ Successfully synced data from cloud database');
      }
    } catch (err) {
      console.warn('[Supabase] Sync failed, using local copy:', err.message);
    }
  }

  getWatchlists() {
    const data = this.load();
    return data.watchlists;
  }

  getActiveWatchlist() {
    const data = this.load();
    const wl = data.watchlists.find(w => w.id === data.activeWatchlistId) || data.watchlists[0];
    return { ...wl, activeWatchlistId: data.activeWatchlistId };
  }

  setActiveWatchlist(id) {
    const data = this.load();
    data.activeWatchlistId = id;
    this.save(data);
    return data;
  }

  createWatchlist(name, description = '') {
    const data = this.load();
    const newWl = {
      id: 'wl-' + Date.now(),
      name,
      description,
      stocks: []
    };
    data.watchlists.push(newWl);
    data.activeWatchlistId = newWl.id;
    this.save(data);

    if (supabase) {
      supabase.from('watchlists').insert({
        id: newWl.id,
        name: newWl.name,
        description: newWl.description
      }).then();
    }

    return newWl;
  }

  deleteWatchlist(id) {
    const data = this.load();
    if (data.watchlists.length <= 1) {
      throw new Error('Cannot delete the last remaining watchlist.');
    }
    data.watchlists = data.watchlists.filter(w => w.id !== id);
    if (data.activeWatchlistId === id) {
      data.activeWatchlistId = data.watchlists[0].id;
    }
    this.save(data);

    if (supabase) {
      supabase.from('watchlists').delete().eq('id', id).then();
    }

    return data;
  }

  addStockToWatchlist(watchlistId, stockData) {
    const data = this.load();
    const targetId = watchlistId || data.activeWatchlistId;
    const wl = data.watchlists.find(w => w.id === targetId);
    if (!wl) throw new Error('Watchlist not found');

    const cleanSymbol = stockData.symbol.toUpperCase().replace(/\.NS|\.BO/g, '').trim();
    const existing = wl.stocks.find(s => s.symbol.toUpperCase() === cleanSymbol);
    if (existing) {
      throw new Error(`Stock ${cleanSymbol} already exists in this watchlist.`);
    }

    const newStock = {
      id: 'stock-' + Date.now(),
      symbol: cleanSymbol,
      exchange: stockData.exchange || 'NSE',
      name: stockData.name || cleanSymbol,
      pattern: stockData.pattern || 'Technical Setup',
      timeframe: stockData.timeframe || 'Daily',
      technicalNotes: stockData.technicalNotes || '',
      triggerPrice: parseFloat(stockData.triggerPrice) || 0,
      alertCondition: stockData.alertCondition || 'crosses_above',
      targetPrice: parseFloat(stockData.targetPrice) || null,
      stopLoss: parseFloat(stockData.stopLoss) || null,
      alertTriggered: false,
      lastAlertAt: null,
      addedAt: new Date().toISOString()
    };

    wl.stocks.push(newStock);
    this.save(data);

    if (supabase) {
      supabase.from('stocks').insert({
        id: newStock.id,
        watchlist_id: targetId,
        symbol: newStock.symbol,
        exchange: newStock.exchange,
        name: newStock.name,
        pattern: newStock.pattern,
        timeframe: newStock.timeframe,
        technical_notes: newStock.technicalNotes,
        trigger_price: newStock.triggerPrice,
        alert_condition: newStock.alertCondition,
        target_price: newStock.targetPrice,
        stop_loss: newStock.stopLoss
      }).then();
    }

    return newStock;
  }

  updateStock(watchlistId, stockId, updates) {
    const data = this.load();
    let stock = null;
    let targetWl = null;

    // Search targeted watchlist first
    if (watchlistId) {
      targetWl = data.watchlists.find(w => w.id === watchlistId);
      if (targetWl && targetWl.stocks) {
        stock = targetWl.stocks.find(s => s.id === stockId);
      }
    }

    // Fallback: search across all watchlists to prevent watchlist-mismatch errors
    if (!stock) {
      for (const wl of data.watchlists) {
        if (wl.stocks) {
          const match = wl.stocks.find(s => s.id === stockId);
          if (match) {
            stock = match;
            targetWl = wl;
            break;
          }
        }
      }
    }

    if (!stock) throw new Error('Stock not found');

    if (updates.pattern !== undefined) stock.pattern = updates.pattern;
    if (updates.timeframe !== undefined) stock.timeframe = updates.timeframe;
    if (updates.technicalNotes !== undefined) stock.technicalNotes = updates.technicalNotes;
    if (updates.triggerPrice !== undefined) stock.triggerPrice = parseFloat(updates.triggerPrice) || 0;
    if (updates.alertCondition !== undefined) stock.alertCondition = updates.alertCondition;
    if (updates.targetPrice !== undefined) stock.targetPrice = parseFloat(updates.targetPrice) || null;
    if (updates.stopLoss !== undefined) stock.stopLoss = parseFloat(updates.stopLoss) || null;
    if (updates.alertTriggered !== undefined) stock.alertTriggered = updates.alertTriggered;
    if (updates.lastAlertAt !== undefined) stock.lastAlertAt = updates.lastAlertAt;

    this.save(data);

    if (supabase) {
      supabase.from('stocks').update({
        pattern: stock.pattern,
        timeframe: stock.timeframe,
        technical_notes: stock.technicalNotes,
        trigger_price: stock.triggerPrice,
        alert_condition: stock.alertCondition,
        target_price: stock.targetPrice,
        stop_loss: stock.stopLoss,
        alert_triggered: stock.alertTriggered,
        last_alert_at: stock.lastAlertAt
      }).eq('id', stockId).then();
    }

    return stock;
  }

  deleteStock(watchlistId, stockId) {
    const data = this.load();
    let deleted = false;

    // Search and remove across ALL watchlists so there are no ghost stocks or mismatches
    if (data.watchlists && Array.isArray(data.watchlists)) {
      data.watchlists.forEach(wl => {
        if (wl.stocks && Array.isArray(wl.stocks)) {
          const beforeCount = wl.stocks.length;
          wl.stocks = wl.stocks.filter(s => s.id !== stockId && s.symbol !== stockId);
          if (wl.stocks.length < beforeCount) {
            deleted = true;
          }
        }
      });
    }

    this.save(data);

    if (supabase) {
      supabase.from('stocks').delete().eq('id', stockId).then();
    }

    return deleted;
  }

  getSettings() {
    const data = this.load();
    const s = data.settings || {};
    return {
      ...s,
      gmailUser: (process.env.GMAIL_USER || s.gmailUser || 'tradewithnaveen1014@gmail.com').trim(),
      gmailAppPassword: (process.env.GMAIL_APP_PASSWORD || s.gmailAppPassword || '').trim(),
      alertRecipientEmail: (process.env.ALERT_RECIPIENT_EMAIL || s.alertRecipientEmail || s.gmailUser || 'tradewithnaveen1014@gmail.com').trim(),
      emailAlertsEnabled: s.emailAlertsEnabled !== undefined ? s.emailAlertsEnabled : true,
      telegramBotToken: (process.env.TELEGRAM_BOT_TOKEN || s.telegramBotToken || '').trim(),
      telegramChatId: (process.env.TELEGRAM_CHAT_ID || s.telegramChatId || '').trim(),
      telegramAlertsEnabled: s.telegramAlertsEnabled !== undefined ? s.telegramAlertsEnabled : false,
      soundAlertsEnabled: s.soundAlertsEnabled !== false,
      browserNotificationsEnabled: s.browserNotificationsEnabled !== false,
      autoScanOvernightNews: s.autoScanOvernightNews !== false,
      refreshIntervalSeconds: s.refreshIntervalSeconds || 30,
      accountCapital: s.accountCapital || 500000,
      maxRiskPct: s.maxRiskPct || 1.0
    };
  }

  updateSettings(newSettings) {
    const data = this.load();
    data.settings = { ...data.settings, ...newSettings };
    this.save(data);

    if (supabase) {
      supabase.from('settings').upsert({
        id: 'default_settings',
        telegram_bot_token: data.settings.telegramBotToken,
        telegram_chat_id: data.settings.telegramChatId,
        telegram_alerts_enabled: data.settings.telegramAlertsEnabled,
        sound_alerts_enabled: data.settings.soundAlertsEnabled,
        browser_notifications_enabled: data.settings.browserNotificationsEnabled,
        auto_scan_overnight_news: data.settings.autoScanOvernightNews,
        refresh_interval_seconds: data.settings.refreshIntervalSeconds
      }).then();
    }

    return data.settings;
  }

  recordAlert(alertItem) {
    const data = this.load();
    if (!data.alertHistory) data.alertHistory = [];
    const record = {
      id: 'alert-' + Date.now(),
      timestamp: new Date().toISOString(),
      ...alertItem
    };
    data.alertHistory.unshift(record);
    if (data.alertHistory.length > 50) {
      data.alertHistory = data.alertHistory.slice(0, 50);
    }
    this.save(data);

    if (supabase) {
      supabase.from('alert_history').insert({
        id: record.id,
        symbol: record.symbol || 'N/A',
        stock_name: record.stockName || '',
        current_price: record.currentPrice || 0,
        trigger_price: record.triggerPrice || 0,
        condition: record.condition || '',
        pattern: record.pattern || '',
        message: record.message || '',
        timestamp: record.timestamp
      }).then();
    }
  }

  getAlertHistory() {
    const data = this.load();
    return data.alertHistory || [];
  }

  getTrades() {
    const data = this.load();
    return data.trades || [];
  }

  getTradeById(id) {
    const data = this.load();
    return (data.trades || []).find(t => t.id === id);
  }

  saveTrade(trade) {
    const data = this.load();
    if (!data.trades) data.trades = [];

    const existingIdx = data.trades.findIndex(t => t.id === trade.id);
    if (existingIdx >= 0) {
      data.trades[existingIdx] = trade;
    } else {
      data.trades.unshift(trade);
    }

    this.save(data);

    if (supabase) {
      supabase.from('trades').upsert({
        id: trade.id,
        symbol: trade.symbol,
        exchange: trade.exchange,
        setup_pattern: trade.setupPattern,
        entry_price: trade.entryPrice,
        stop_loss: trade.stopLoss,
        target_price: trade.targetPrice,
        quantity: trade.quantity,
        capital_deployed: trade.capitalDeployed,
        risk_amount: trade.riskAmount,
        planned_rr: trade.plannedRR,
        status: trade.status,
        exit_price: trade.exitPrice,
        exit_date: trade.exitDate,
        pnl: trade.pnl,
        realized_r: trade.realizedR,
        notes: trade.notes,
        mistake_tag: trade.mistakeTag,
        created_at: trade.createdAt
      }).then();
    }

    return trade;
  }

  deleteTrade(id) {
    const data = this.load();
    if (!data.trades) return true;
    data.trades = data.trades.filter(t => t.id !== id);
    this.save(data);

    if (supabase) {
      supabase.from('trades').delete().eq('id', id).then();
    }

    return true;
  }
}

module.exports = new Storage();
