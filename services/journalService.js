const storage = require('../data/storage');

class JournalService {
  getTrades() {
    return storage.getTrades();
  }

  addTrade(tradeData) {
    const entryPrice = parseFloat(tradeData.entryPrice) || 0;
    const stopLoss = parseFloat(tradeData.stopLoss) || 0;
    const targetPrice = parseFloat(tradeData.targetPrice) || 0;
    const quantity = parseInt(tradeData.quantity, 10) || 1;

    const riskPerShare = Math.abs(entryPrice - stopLoss);
    const riskAmount = Number((riskPerShare * quantity).toFixed(2));
    const capitalDeployed = Number((entryPrice * quantity).toFixed(2));
    const plannedRR = riskPerShare > 0 ? Number((Math.abs(targetPrice - entryPrice) / riskPerShare).toFixed(2)) : 1.0;

    const newTrade = {
      id: 'trade-' + Date.now(),
      symbol: (tradeData.symbol || '').toUpperCase().trim(),
      exchange: tradeData.exchange || 'NSE',
      setupPattern: tradeData.setupPattern || 'Technical Breakout',
      entryPrice,
      stopLoss,
      targetPrice,
      quantity,
      capitalDeployed,
      riskAmount,
      plannedRR,
      status: tradeData.status || 'OPEN', // OPEN, CLOSED_WIN, CLOSED_LOSS, CLOSED_BREAKEVEN
      exitPrice: tradeData.exitPrice ? parseFloat(tradeData.exitPrice) : null,
      exitDate: tradeData.exitDate || null,
      pnl: 0,
      realizedR: 0,
      notes: tradeData.notes || '',
      mistakeTag: tradeData.mistakeTag || 'None (Disciplined)',
      createdAt: new Date().toISOString()
    };

    if (newTrade.status !== 'OPEN' && newTrade.exitPrice) {
      this.computeRealizedPnL(newTrade);
    }

    return storage.saveTrade(newTrade);
  }

  updateTrade(id, updates) {
    const trade = storage.getTradeById(id);
    if (!trade) throw new Error('Trade not found');

    if (updates.entryPrice !== undefined) trade.entryPrice = parseFloat(updates.entryPrice);
    if (updates.stopLoss !== undefined) trade.stopLoss = parseFloat(updates.stopLoss);
    if (updates.targetPrice !== undefined) trade.targetPrice = parseFloat(updates.targetPrice);
    if (updates.quantity !== undefined) trade.quantity = parseInt(updates.quantity, 10);
    if (updates.notes !== undefined) trade.notes = updates.notes;
    if (updates.mistakeTag !== undefined) trade.mistakeTag = updates.mistakeTag;
    if (updates.setupPattern !== undefined) trade.setupPattern = updates.setupPattern;

    if (updates.status !== undefined) trade.status = updates.status;
    if (updates.exitPrice !== undefined) trade.exitPrice = updates.exitPrice ? parseFloat(updates.exitPrice) : null;
    if (updates.exitDate !== undefined) trade.exitDate = updates.exitDate;

    // Recalculate risk & P&L
    const riskPerShare = Math.abs(trade.entryPrice - trade.stopLoss);
    trade.riskAmount = Number((riskPerShare * trade.quantity).toFixed(2));
    trade.capitalDeployed = Number((trade.entryPrice * trade.quantity).toFixed(2));
    trade.plannedRR = riskPerShare > 0 ? Number((Math.abs(trade.targetPrice - trade.entryPrice) / riskPerShare).toFixed(2)) : 1.0;

    if (trade.status !== 'OPEN' && trade.exitPrice !== null) {
      this.computeRealizedPnL(trade);
    } else if (trade.status === 'OPEN') {
      trade.pnl = 0;
      trade.realizedR = 0;
      trade.exitPrice = null;
      trade.exitDate = null;
    }

    return storage.saveTrade(trade);
  }

  deleteTrade(id) {
    return storage.deleteTrade(id);
  }

  computeRealizedPnL(trade) {
    const pnl = (trade.exitPrice - trade.entryPrice) * trade.quantity;
    trade.pnl = Number(pnl.toFixed(2));

    const initialRisk = Math.abs(trade.entryPrice - trade.stopLoss) * trade.quantity;
    if (initialRisk > 0) {
      trade.realizedR = Number((pnl / initialRisk).toFixed(2));
    } else {
      trade.realizedR = 0;
    }

    if (!trade.exitDate) {
      trade.exitDate = new Date().toISOString();
    }

    if (trade.pnl > 0) {
      trade.status = 'CLOSED_WIN';
    } else if (trade.pnl < 0) {
      trade.status = 'CLOSED_LOSS';
    } else {
      trade.status = 'CLOSED_BREAKEVEN';
    }
  }

  getAnalytics() {
    const trades = storage.getTrades();
    const closed = trades.filter(t => t.status !== 'OPEN');

    const totalTrades = trades.length;
    const closedTradesCount = closed.length;
    const openTradesCount = trades.filter(t => t.status === 'OPEN').length;

    if (closedTradesCount === 0) {
      return {
        totalTrades,
        closedTradesCount,
        openTradesCount,
        winRatePct: 0,
        profitFactor: 0,
        expectancyR: 0,
        totalRealizedPnL: 0,
        totalRealizedR: 0,
        avgWinR: 0,
        avgLossR: 0,
        patternBreakdown: []
      };
    }

    const wins = closed.filter(t => (t.pnl || 0) > 0);
    const losses = closed.filter(t => (t.pnl || 0) < 0);

    const winRatePct = Number(((wins.length / closedTradesCount) * 100).toFixed(1));
    const lossRatePct = Number(((losses.length / closedTradesCount) * 100).toFixed(1));

    const grossProfit = wins.reduce((sum, t) => sum + t.pnl, 0);
    const grossLoss = Math.abs(losses.reduce((sum, t) => sum + t.pnl, 0));
    const profitFactor = grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : (grossProfit > 0 ? 99 : 0);

    const totalRealizedPnL = Number((grossProfit - grossLoss).toFixed(2));
    const totalRealizedR = Number(closed.reduce((sum, t) => sum + (t.realizedR || 0), 0).toFixed(2));

    const avgWinR = wins.length > 0 ? Number((wins.reduce((sum, t) => sum + t.realizedR, 0) / wins.length).toFixed(2)) : 0;
    const avgLossR = losses.length > 0 ? Number((Math.abs(losses.reduce((sum, t) => sum + t.realizedR, 0)) / losses.length).toFixed(2)) : 0;

    // Mathematical Expectancy in R per trade
    // Expectancy = (Win% * Avg Win R) - (Loss% * Avg Loss R)
    const winDec = winRatePct / 100;
    const lossDec = lossRatePct / 100;
    const expectancyR = Number(((winDec * avgWinR) - (lossDec * avgLossR)).toFixed(2));

    // Performance Breakdown by Setup Pattern
    const patternMap = {};
    for (const t of closed) {
      const p = t.setupPattern || 'Breakout';
      if (!patternMap[p]) {
        patternMap[p] = { pattern: p, total: 0, wins: 0, totalPnL: 0, totalR: 0 };
      }
      patternMap[p].total += 1;
      if (t.pnl > 0) patternMap[p].wins += 1;
      patternMap[p].totalPnL += t.pnl;
      patternMap[p].totalR += (t.realizedR || 0);
    }

    const patternBreakdown = Object.values(patternMap).map(p => ({
      pattern: p.pattern,
      trades: p.total,
      winRatePct: Number(((p.wins / p.total) * 100).toFixed(1)),
      totalPnL: Number(p.totalPnL.toFixed(2)),
      totalR: Number(p.totalR.toFixed(2)),
      avgR: Number((p.totalR / p.total).toFixed(2))
    })).sort((a, b) => b.totalR - a.totalR);

    return {
      totalTrades,
      closedTradesCount,
      openTradesCount,
      winRatePct,
      lossRatePct,
      profitFactor,
      expectancyR,
      totalRealizedPnL,
      totalRealizedR,
      avgWinR,
      avgLossR,
      patternBreakdown
    };
  }
}

module.exports = new JournalService();
