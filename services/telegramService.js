const axios = require('axios');

class TelegramService {
  async sendMessage(botToken, chatId, text) {
    if (!botToken || !chatId) {
      return { success: false, error: 'Telegram Bot Token or Chat ID not configured.' };
    }

    try {
      const url = `https://api.telegram.org/bot${botToken.trim()}/sendMessage`;
      const response = await axios.post(url, {
        chat_id: chatId.trim(),
        text: text,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      }, { timeout: 10000 });

      return { success: true, data: response.data };
    } catch (err) {
      const errorMsg = err.response?.data?.description || err.message;
      console.warn('[TelegramService] Failed to send message:', errorMsg);
      return { success: false, error: errorMsg };
    }
  }

  async sendTestMessage(botToken, chatId) {
    const message = `🚀 <b>Naveen Stock Radar - Connected</b>\n\n` +
      `✅ <i>Telegram alert engine is working!</i>\n\n` +
      `You will receive:\n` +
      `• 🚨 <b>Instant Price Trigger Reminders</b> (when your breakout price hits)\n` +
      `• ⚡ <b>Overnight News Catalysts</b> (high-impact filings & news)\n` +
      `• 🌅 <b>Daily 8:45 AM Pre-Market Briefing</b> (morning watchlist game plan)\n\n` +
      `🕒 ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`;
    return this.sendMessage(botToken, chatId, message);
  }

  async sendPriceAlert(botToken, chatId, stock, currentPrice, condition) {
    const conditionText = condition === 'crosses_above' ? 'Crossed ABOVE ↗️' :
      condition === 'crosses_below' ? 'Crossed BELOW ↘️' : 'Within Strike Range 🎯';

    const message = `🚨 <b>PRICE ALERT TRIGGERED!</b>\n\n` +
      `📈 <b>Stock:</b> <code>${stock.symbol}</code> (${stock.exchange})\n` +
      `💰 <b>Current CMP:</b> ₹${currentPrice.toFixed(2)}\n` +
      `🎯 <b>Trigger Level:</b> ₹${stock.triggerPrice.toFixed(2)} (${conditionText})\n\n` +
      `📊 <b>Technical Setup:</b> ${stock.pattern || 'Technical Breakout'}\n` +
      `🎯 <b>Target:</b> ${stock.targetPrice ? '₹' + stock.targetPrice : 'Open'}\n` +
      `🛡️ <b>Stop Loss:</b> ${stock.stopLoss ? '₹' + stock.stopLoss : 'Trailing'}\n\n` +
      `📝 <b>Your Analysis Notes:</b>\n<i>"${stock.technicalNotes || 'No notes added'}"</i>\n\n` +
      `⏰ ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`;

    return this.sendMessage(botToken, chatId, message);
  }

  async sendCatalystAlert(botToken, chatId, stock, catalystNews) {
    const emoji = catalystNews.sentiment === 'bullish' ? '🟢 <b>BULLISH CATALYST</b>' : '🔴 <b>BEARISH RISK ALERT</b>';
    
    const message = `⚡ <b>OVERNIGHT NEWS ALERT!</b>\n\n` +
      `${emoji} on <code>${stock.symbol}</code>\n` +
      `🏷️ <b>Tag:</b> ${catalystNews.tag}\n\n` +
      `📰 <b>Headline:</b> ${catalystNews.title}\n` +
      `🏢 <b>Source:</b> ${catalystNews.source}\n` +
      `🔗 <a href="${catalystNews.link}">Read Article</a>\n\n` +
      `🎯 <b>Your Trigger Level:</b> ₹${stock.triggerPrice}\n` +
      `📝 <b>Setup:</b> ${stock.pattern || 'Technical Watch'}\n\n` +
      `⏰ ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`;

    return this.sendMessage(botToken, chatId, message);
  }

  async sendDailyPreMarketBriefing(botToken, chatId, watchlist, stocksWithQuotes, indices, newsMap = {}) {
    const today = new Date().toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });

    let indicesSummary = '';
    if (indices && indices.length > 0) {
      indicesSummary = indices.slice(0, 3).map(idx => {
        const sign = idx.change >= 0 ? '+' : '';
        return `• <b>${idx.name}:</b> ${idx.price ? idx.price.toLocaleString('en-IN') : '--'} (${sign}${idx.changePercent}%)`;
      }).join('\n');
    }

    let stocksSummary = '';
    stocksWithQuotes.forEach((stock, idx) => {
      const cmpStr = stock.cmp ? `₹${stock.cmp.toFixed(2)}` : 'Awaiting Open';
      const triggerStr = stock.triggerPrice ? `₹${stock.triggerPrice.toFixed(2)}` : '--';
      const distStr = stock.distanceToTriggerPct !== null ? `(${stock.distanceToTriggerPct > 0 ? '+' : ''}${stock.distanceToTriggerPct}% away)` : '';
      const news = newsMap[stock.symbol] || {};
      const verdict = news.verdict || '⚪ In-Line Overnight Sentiment';
      const gapProb = news.gapProbability || 'Flat / In-Line';

      stocksSummary += `\n<b>${idx + 1}. ${stock.symbol}</b> (${stock.exchange})\n` +
        `   💰 <b>CMP:</b> ${cmpStr} | 🎯 <b>Trigger:</b> ${triggerStr} ${distStr}\n` +
        `   🎯 <b>Target:</b> ${stock.targetPrice ? '₹' + stock.targetPrice : '--'} | 🛡️ <b>SL:</b> ${stock.stopLoss ? '₹' + stock.stopLoss : '--'}\n` +
        `   📐 <b>Setup:</b> ${stock.pattern || 'Technical Breakout'}\n` +
        `   📰 <b>Overnight Sentiment:</b> ${verdict}\n` +
        `   ⚡ <b>Expected Open:</b> ${gapProb}\n`;
    });

    const fullMessage = `🌅 <b>NAVEEN STOCK RADAR - PRE-MARKET BRIEFING</b>\n` +
      `📅 <i>${today} | 08:45 AM IST</i>\n\n` +
      `📊 <b>GLOBAL & BENCHMARK SENTIMENT:</b>\n` +
      `${indicesSummary || '• Benchmark indices steady'}\n\n` +
      `🎯 <b>ACTIVE WATCHLIST: "${watchlist.name}"</b>\n` +
      `------------------------------------------` +
      `${stocksSummary}\n` +
      `------------------------------------------\n` +
      `⏰ <b>09:00 - 09:08 AM:</b> Pre-Open Discovery\n` +
      `🔔 <b>09:15 AM:</b> Indian Market Bell Rings\n` +
      `💡 <i>Trade with disciplined stop losses & verify gap sizes!</i>`;

    return this.sendMessage(botToken, chatId, fullMessage);
  }
}

module.exports = new TelegramService();
