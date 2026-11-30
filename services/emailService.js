const nodemailer = require('nodemailer');

class EmailService {
  createTransporter(gmailUser, gmailAppPassword) {
    if (!gmailUser || !gmailAppPassword) {
      throw new Error('Gmail username or App Password not provided.');
    }

    return nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: gmailUser.trim(),
        pass: gmailAppPassword.trim().replace(/\s+/g, '') // remove spaces from app password
      }
    });
  }

  async sendTestEmail(gmailUser, gmailAppPassword, toEmail) {
    const recipient = (toEmail || gmailUser).trim();
    const transporter = this.createTransporter(gmailUser, gmailAppPassword);

    const istTime = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

    const mailOptions = {
      from: `"Naveen Stock Radar" <${gmailUser.trim()}>`,
      to: recipient,
      subject: `✅ Naveen Stock Radar - Gmail Alerts Verified`,
      html: `
        <div style="font-family: Arial, sans-serif; background-color: #0d121c; color: #f0f4fc; padding: 24px; border-radius: 8px; max-width: 600px; margin: 0 auto; border: 1px solid #233148;">
          <h2 style="color: #00e5ff; margin-top: 0;">🚀 Gmail Alerts Active</h2>
          <p style="font-size: 14px; color: #9aa8c0;">Your Gmail alert system is now connected to <b>Naveen Stock Radar</b>.</p>
          <div style="background-color: #121824; border-left: 4px solid #00e676; padding: 12px 16px; margin: 16px 0; border-radius: 4px;">
            <p style="margin: 0; color: #00e676; font-weight: bold;">Notification Channels Ready:</p>
            <ul style="margin: 8px 0 0 0; padding-left: 20px; color: #f0f4fc; font-size: 13px; line-height: 1.6;">
              <li>🚨 <b>Instant Price Trigger Alerts</b> (When breakout levels are breached)</li>
              <li>⚡ <b>Overnight News Catalysts</b> (High-impact order wins, earnings, FDA filings)</li>
              <li>🌅 <b>Daily 08:45 AM Pre-Market Briefing</b> (Morning watchlist game plan)</li>
            </ul>
          </div>
          <p style="font-size: 11px; color: #62728d; margin-bottom: 0;">Timestamp: ${istTime} IST | Naveen Stock Radar Terminal</p>
        </div>
      `
    };

    try {
      const info = await transporter.sendMail(mailOptions);
      return { success: true, messageId: info.messageId };
    } catch (err) {
      console.warn('[EmailService] Failed to send test email:', err.message);
      return { success: false, error: err.message };
    }
  }

  async sendPriceAlert(gmailUser, gmailAppPassword, toEmail, stock, currentPrice, condition) {
    if (!gmailUser || !gmailAppPassword) return { success: false, error: 'Gmail credentials not configured' };
    const recipient = (toEmail || gmailUser).trim();
    const transporter = this.createTransporter(gmailUser, gmailAppPassword);

    const conditionText = condition === 'crosses_above' ? 'Crossed ABOVE ↗️' :
      condition === 'crosses_below' ? 'Crossed BELOW ↘️' : 'Within Strike Range 🎯';

    const istTime = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

    const mailOptions = {
      from: `"Naveen Stock Radar" <${gmailUser.trim()}>`,
      to: recipient,
      subject: `🚨 PRICE ALERT: ${stock.symbol} hit ₹${currentPrice.toFixed(2)} (Trigger: ₹${stock.triggerPrice.toFixed(2)})`,
      html: `
        <div style="font-family: Arial, sans-serif; background-color: #0d121c; color: #f0f4fc; padding: 24px; border-radius: 8px; max-width: 600px; margin: 0 auto; border: 1px solid #233148;">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #233148; padding-bottom: 12px; margin-bottom: 16px;">
            <h2 style="color: #ffab00; margin: 0; font-size: 20px;">🚨 PRICE TRIGGER BREACHED</h2>
            <span style="background-color: #ffab00; color: #000; font-weight: bold; font-size: 11px; padding: 3px 8px; border-radius: 4px;">ACTIVE ALERT</span>
          </div>

          <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 14px;">
            <tr>
              <td style="padding: 8px 0; color: #9aa8c0;">Stock Symbol:</td>
              <td style="padding: 8px 0; font-weight: bold; color: #ffffff; font-size: 18px;">${stock.symbol} <span style="font-size: 12px; color: #9aa8c0;">(${stock.exchange})</span></td>
            </tr>
            <tr>
              <td style="padding: 8px 0; color: #9aa8c0;">Current Market Price (CMP):</td>
              <td style="padding: 8px 0; font-weight: bold; color: #00e676; font-size: 18px;">₹${currentPrice.toFixed(2)}</td>
            </tr>
            <tr>
              <td style="padding: 8px 0; color: #9aa8c0;">Trigger Condition:</td>
              <td style="padding: 8px 0; font-weight: bold; color: #00e5ff;">₹${stock.triggerPrice.toFixed(2)} (${conditionText})</td>
            </tr>
            <tr>
              <td style="padding: 8px 0; color: #9aa8c0;">Technical Setup:</td>
              <td style="padding: 8px 0; color: #ffffff;">${stock.pattern || 'Technical Breakout'} (${stock.timeframe || 'Daily'})</td>
            </tr>
            <tr>
              <td style="padding: 8px 0; color: #9aa8c0;">Target / Stop Loss:</td>
              <td style="padding: 8px 0; color: #ffffff;">Target: <b style="color:#00e676;">${stock.targetPrice ? '₹' + stock.targetPrice : '--'}</b> | SL: <b style="color:#ff5252;">${stock.stopLoss ? '₹' + stock.stopLoss : '--'}</b></td>
            </tr>
          </table>

          ${stock.technicalNotes ? `
            <div style="background-color: #121824; border-left: 3px solid #00e5ff; padding: 10px 14px; margin-bottom: 16px; border-radius: 0 4px 4px 0;">
              <span style="font-size: 11px; text-transform: uppercase; color: #00e5ff; font-weight: bold;">Your Game Plan Notes:</span>
              <p style="margin: 4px 0 0 0; font-style: italic; color: #cbd5e1; font-size: 13px;">"${stock.technicalNotes}"</p>
            </div>
          ` : ''}

          <p style="font-size: 11px; color: #62728d; margin-bottom: 0;">Triggered at: ${istTime} IST | Naveen Stock Radar</p>
        </div>
      `
    };

    try {
      const info = await transporter.sendMail(mailOptions);
      return { success: true, messageId: info.messageId };
    } catch (err) {
      console.warn('[EmailService] Failed to send price alert email:', err.message);
      return { success: false, error: err.message };
    }
  }

  async sendCatalystAlert(gmailUser, gmailAppPassword, toEmail, stock, catalystNews) {
    if (!gmailUser || !gmailAppPassword) return { success: false, error: 'Gmail credentials not configured' };
    const recipient = (toEmail || gmailUser).trim();
    const transporter = this.createTransporter(gmailUser, gmailAppPassword);

    const isBullish = catalystNews.sentiment === 'bullish';
    const tagColor = isBullish ? '#00e676' : '#ff5252';
    const titleLead = isBullish ? '🟢 BULLISH OVERNIGHT CATALYST' : '🔴 BEARISH RISK ALERT';
    const istTime = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

    const mailOptions = {
      from: `"Naveen Stock Radar" <${gmailUser.trim()}>`,
      to: recipient,
      subject: `⚡ OVERNIGHT NEWS: ${stock.symbol} - ${catalystNews.tag}`,
      html: `
        <div style="font-family: Arial, sans-serif; background-color: #0d121c; color: #f0f4fc; padding: 24px; border-radius: 8px; max-width: 600px; margin: 0 auto; border: 1px solid #233148;">
          <h2 style="color: ${tagColor}; margin-top: 0; font-size: 18px;">${titleLead} on ${stock.symbol}</h2>
          <div style="background-color: #121824; border: 1px solid #233148; border-radius: 6px; padding: 14px; margin-bottom: 16px;">
            <span style="background-color: ${tagColor}; color: #000; font-weight: bold; font-size: 11px; padding: 2px 6px; border-radius: 4px;">${catalystNews.tag}</span>
            <h3 style="color: #ffffff; margin: 10px 0 6px 0; font-size: 16px;">${catalystNews.title}</h3>
            <p style="margin: 0; font-size: 12px; color: #9aa8c0;">Source: <b>${catalystNews.source}</b></p>
            ${catalystNews.link ? `<p style="margin: 8px 0 0 0;"><a href="${catalystNews.link}" target="_blank" style="color: #00e5ff; font-size: 12px; text-decoration: none;">Read Original Article &rarr;</a></p>` : ''}
          </div>

          <div style="font-size: 13px; color: #9aa8c0;">
            <p style="margin: 4px 0;">🎯 <b>Your Trigger Level:</b> ₹${stock.triggerPrice}</p>
            <p style="margin: 4px 0;">📐 <b>Setup:</b> ${stock.pattern || 'Technical Setup'}</p>
          </div>

          <p style="font-size: 11px; color: #62728d; margin-top: 16px; margin-bottom: 0;">Discovered at: ${istTime} IST | Naveen Stock Radar</p>
        </div>
      `
    };

    try {
      const info = await transporter.sendMail(mailOptions);
      return { success: true, messageId: info.messageId };
    } catch (err) {
      console.warn('[EmailService] Failed to send catalyst email:', err.message);
      return { success: false, error: err.message };
    }
  }

  async sendDailyPreMarketBriefing(gmailUser, gmailAppPassword, toEmail, watchlist, stocksWithQuotes, indices, newsMap = {}, globalOverview = null, regimeData = null, sectorData = []) {
    if (!gmailUser || !gmailAppPassword) return { success: false, error: 'Gmail credentials not configured' };
    const recipient = (toEmail || gmailUser).trim();
    const transporter = this.createTransporter(gmailUser, gmailAppPassword);

    const today = new Date().toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });

    let regimeHtml = '';
    if (regimeData) {
      const regimeBg = regimeData.regime === 'RISK_ON' ? '#064e3b' : (regimeData.regime === 'RISK_OFF' ? '#7f1d1d' : '#78350f');
      const regimeBorder = regimeData.regime === 'RISK_ON' ? '#059669' : (regimeData.regime === 'RISK_OFF' ? '#dc2626' : '#d97706');
      regimeHtml = `
        <div style="background-color: ${regimeBg}; border: 1px solid ${regimeBorder}; border-radius: 8px; padding: 14px 16px; margin-bottom: 20px;">
          <div style="font-size: 15px; font-weight: bold; color: #ffffff;">${regimeData.title || 'Market Regime'}</div>
          <div style="font-size: 13px; color: #f3f4f6; margin-top: 4px;"><b>Sizing Protocol:</b> ${regimeData.recommendedSizingPct || 50}% Position Size | <b>Rule:</b> ${regimeData.tradingRule || ''}</div>
          <div style="font-size: 12px; color: #d1d5db; margin-top: 6px;">Nifty 20 EMA: ₹${regimeData.nifty?.ema20?.toLocaleString('en-IN') || '--'} | India VIX: ${regimeData.vix || '--'} | Posture: ${regimeData.fiiDii?.posture || 'Balanced'}</div>
        </div>
      `;
    }

    let sectorHtml = '';
    if (sectorData && sectorData.length > 0) {
      const leading = sectorData.filter(s => s.status === 'LEADING').map(s => `<b>${s.name}</b> (${s.change1w > 0 ? '+' : ''}${s.change1w}%)`).join(', ');
      sectorHtml = `
        <div style="background-color: #121824; border: 1px solid #233148; border-radius: 6px; padding: 10px 14px; margin-bottom: 16px;">
          <span style="color: #00e5ff; font-size: 12px; font-weight: bold;">🔥 Top Institutional Inflow Sectors:</span>
          <span style="color: #f0f4fc; font-size: 13px; margin-left: 8px;">${leading || 'Broad market flow'}</span>
        </div>
      `;
    }

    let indicesHtml = '';
    if (indices && indices.length > 0) {
      indicesHtml = indices.slice(0, 3).map(idx => {
        const isBullish = (idx.change || 0) >= 0;
        const color = isBullish ? '#00e676' : '#ff5252';
        const sign = isBullish ? '+' : '';
        return `
          <div style="background-color: #121824; border: 1px solid #233148; border-radius: 6px; padding: 10px 14px; margin-bottom: 8px;">
            <span style="color: #9aa8c0; font-size: 12px; font-weight: bold;">${idx.name}:</span>
            <span style="color: #ffffff; font-weight: bold; font-size: 15px; margin-left: 6px;">₹${idx.price ? idx.price.toLocaleString('en-IN') : '--'}</span>
            <span style="color: ${color}; font-size: 12px; margin-left: 6px; font-weight: bold;">(${sign}${idx.changePercent}%)</span>
          </div>
        `;
      }).join('');
    }

    let stocksHtml = '';
    stocksWithQuotes.forEach((stock, idx) => {
      const cmpStr = stock.cmp ? `₹${stock.cmp.toFixed(2)}` : 'Awaiting Open';
      const triggerStr = stock.triggerPrice ? `₹${stock.triggerPrice.toFixed(2)}` : '--';
      const distStr = stock.distanceToTriggerPct !== null ? `(${stock.distanceToTriggerPct > 0 ? '+' : ''}${stock.distanceToTriggerPct}% away)` : '';
      const news = newsMap[stock.symbol] || {};
      const verdict = news.verdict || '⚪ In-Line Overnight Sentiment';

      stocksHtml += `
        <div style="background-color: #121824; border: 1px solid #233148; border-radius: 6px; padding: 12px 14px; margin-bottom: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
            <b style="color: #ffffff; font-size: 16px;">${idx + 1}. ${stock.symbol}</b>
            <span style="color: #00e5ff; font-weight: bold; font-size: 13px;">Trigger: ${triggerStr} <span style="font-size:11px; color:#9aa8c0;">${distStr}</span></span>
          </div>
          <div style="font-size: 12px; color: #9aa8c0; line-height: 1.5;">
            <span>CMP: <b style="color:#ffffff;">${cmpStr}</b></span> | 
            <span>Target: <b style="color:#00e676;">${stock.targetPrice ? '₹' + stock.targetPrice : '--'}</b></span> | 
            <span>SL: <b style="color:#ff5252;">${stock.stopLoss ? '₹' + stock.stopLoss : '--'}</b></span>
          </div>
          <div style="margin-top: 6px; font-size: 12px; color: #cbd5e1;">
            <b>Setup:</b> ${stock.pattern || 'Technical Breakout'} | <b>Overnight News:</b> ${verdict}
          </div>
        </div>
      `;
    });

    const mailOptions = {
      from: `"Naveen Stock Radar" <${gmailUser.trim()}>`,
      to: recipient,
      subject: `🌅 08:45 AM Pre-Market Briefing: "${watchlist.name}" (${today})`,
      html: `
        <div style="font-family: Arial, sans-serif; background-color: #0d121c; color: #f0f4fc; padding: 24px; border-radius: 8px; max-width: 650px; margin: 0 auto; border: 1px solid #233148;">
          <div style="border-bottom: 1px solid #233148; padding-bottom: 12px; margin-bottom: 16px;">
            <h2 style="color: #00e5ff; margin: 0; font-size: 20px;">🌅 NAVEEN STOCK RADAR - PRE-MARKET BRIEFING</h2>
            <p style="margin: 4px 0 0 0; color: #9aa8c0; font-size: 12px;">${today} | 08:45 AM IST Intelligence Report</p>
          </div>

          ${regimeHtml}
          ${sectorHtml}

          <h3 style="color: #ffffff; font-size: 14px; text-transform: uppercase; margin-bottom: 8px;">📊 Benchmark Indices & Market Direction:</h3>
          ${indicesHtml}

          ${globalOverview ? `
            <div style="background-color: #121824; border-left: 3px solid #00e5ff; padding: 10px 14px; margin: 14px 0; border-radius: 0 4px 4px 0; font-size: 13px;">
              <b>🌍 Global Cues Verdict:</b> <span style="color:#00e5ff;">${globalOverview.globalVerdict}</span><br>
              <span style="font-size:12px; color:#9aa8c0;">Projected Nifty Opening: <b>${globalOverview.indianOpeningBias}</b></span>
            </div>
          ` : ''}

          <h3 style="color: #ffffff; font-size: 14px; text-transform: uppercase; margin-top: 18px; margin-bottom: 8px;">🎯 Active Watchlist Setups to Watch:</h3>
          ${stocksHtml}

          <div style="background-color: rgba(0, 229, 255, 0.08); border: 1px solid rgba(0, 229, 255, 0.25); border-radius: 6px; padding: 12px 14px; margin-top: 18px; font-size: 12px; color: #e0f7fa; line-height: 1.5;">
            <b>⏰ Indian Market Opening Rules:</b><br>
            • <b>09:00 - 09:08 AM:</b> Pre-Open Price Matching (Check if gap exceeds 3%).<br>
            • <b>09:15 AM:</b> Regular Market Bell Rings.<br>
            • <b>Execution:</b> Enter strictly on trigger crossover with disciplined stop loss.
          </div>

          <p style="font-size: 11px; color: #62728d; margin-top: 16px; margin-bottom: 0;">Dispatched automatically at 08:45 AM IST | Naveen Stock Radar</p>
        </div>
      `
    };

    try {
      const info = await transporter.sendMail(mailOptions);
      return { success: true, messageId: info.messageId };
    } catch (err) {
      console.warn('[EmailService] Failed to send briefing email:', err.message);
      return { success: false, error: err.message };
    }
  }
}

module.exports = new EmailService();
