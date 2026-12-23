// Naveen Stock Radar - Frontend Application Engine

let currentWatchlist = null;
let watchlistsList = [];
let newsSummaryCache = {};
let isScanningNews = false;

// Pillar 4 & 5 Global State
let accountCapital = 500000;
let maxRiskPct = 1.0;
let marketRegimeData = null;
let sectorRankingsData = null;
let smartAnalysisCache = {};
let journalTrades = [];
let currentJournalFilter = 'ALL';

// Web Audio API Chime for Zero-Dependency Audio Alerts
class SoundAlert {
  constructor() {
    this.ctx = null;
  }

  init() {
    if (!this.ctx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) {
        this.ctx = new AudioContext();
      }
    }
  }

  playAlertChime() {
    try {
      this.init();
      if (!this.ctx) return;
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }

      const now = this.ctx.currentTime;
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc1.type = 'sine';
      osc2.type = 'triangle';

      osc1.frequency.setValueAtTime(587.33, now); // D5
      osc1.frequency.exponentialRampToValueAtTime(880, now + 0.15); // A5

      osc2.frequency.setValueAtTime(880, now);
      osc2.frequency.exponentialRampToValueAtTime(1174.66, now + 0.25); // D6

      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(this.ctx.destination);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.85);
      osc2.stop(now + 0.85);
    } catch (e) {
      console.warn('Audio chime error:', e);
    }
  }
}

const audioAlert = new SoundAlert();

// Toast Notifications
function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  
  let icon = 'fa-info-circle';
  if (type === 'alert') icon = 'fa-triangle-exclamation';
  if (type === 'success') icon = 'fa-circle-check';
  if (type === 'error') icon = 'fa-circle-xmark';

  toast.innerHTML = `<i class="fa-solid ${icon}"></i> <span>${message}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(100%)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 4500);
}

// Clock & Market Status
function updateClock() {
  const now = new Date();
  const istString = now.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  
  // Calculate Market Session
  const istDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const hours = istDate.getHours();
  const minutes = istDate.getMinutes();
  const totalMins = hours * 60 + minutes;
  const day = istDate.getDay(); // 0 Sunday, 6 Saturday

  let statusLabel = 'CLOSED';
  let dotColor = '#ff5252';

  if (day >= 1 && day <= 5) {
    if (totalMins >= 540 && totalMins < 548) { // 9:00 - 9:08 AM
      statusLabel = 'PRE-OPEN';
      dotColor = '#ffab00';
    } else if (totalMins >= 555 && totalMins <= 930) { // 9:15 AM - 3:30 PM
      statusLabel = 'MARKET OPEN';
      dotColor = '#00e676';
    } else if (totalMins > 930 && totalMins <= 960) { // 3:30 - 4:00 PM
      statusLabel = 'POST-MARKET';
      dotColor = '#ffab00';
    }
  } else {
    statusLabel = 'WEEKEND';
  }

  const clockEl = document.getElementById('marketTime');
  clockEl.innerHTML = `${istString} IST <span style="margin-left:6px; color:${dotColor}; font-weight:700;">[${statusLabel}]</span>`;
}

// Load Market Indices
async function loadIndices() {
  try {
    const res = await fetch('/api/indices');
    const data = await res.json();
    const strip = document.getElementById('indicesStrip');
    if (!data.indices || data.indices.length === 0) return;

    strip.innerHTML = data.indices.map(idx => {
      const isPositive = idx.change >= 0;
      const changeClass = isPositive ? 'bullish' : 'bearish';
      const arrow = isPositive ? '▲' : '▼';
      const priceStr = idx.price ? idx.price.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '--';
      const pctStr = idx.changePercent ? `${isPositive ? '+' : ''}${idx.changePercent.toFixed(2)}%` : '0.00%';

      return `
        <div class="index-pill">
          <span class="index-name">${idx.name}</span>
          <span class="index-price">${priceStr}</span>
          <span class="index-change ${changeClass}">${arrow} ${pctStr}</span>
        </div>
      `;
    }).join('');
  } catch (err) {
    console.warn('Failed to load indices:', err);
  }
}

// Load Watchlists
async function loadWatchlists() {
  try {
    const res = await fetch('/api/watchlists');
    const data = await res.json();
    watchlistsList = data.watchlists || [];
    renderWatchlistTabs(data.activeWatchlistId);
  } catch (err) {
    console.error('Failed to load watchlists:', err);
  }
}

function renderWatchlistTabs(activeId) {
  const container = document.getElementById('watchlistTabs');
  container.innerHTML = watchlistsList.map(wl => `
    <button class="wl-tab ${wl.id === activeId ? 'active' : ''}" onclick="switchWatchlist('${wl.id}')">
      <i class="fa-solid fa-list-check"></i>
      <span>${wl.name}</span>
      <span class="wl-badge">${wl.count}</span>
    </button>
  `).join('');
}

async function switchWatchlist(id) {
  try {
    await fetch('/api/watchlists/active', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    await loadWatchlists();
    await loadActiveWatchlistData();
  } catch (err) {
    showToast('Failed to switch watchlist', 'error');
  }
}

// Load Active Watchlist & Stocks
async function loadActiveWatchlistData() {
  try {
    const res = await fetch('/api/watchlist');
    const data = await res.json();
    currentWatchlist = data.watchlist || { id: 'wl-default', name: 'Monday Breakout Radar', description: 'Stocks with strong technical chart setups to track for overnight catalysts', stocks: [] };

    const nameEl = document.getElementById('currentWlName');
    const descEl = document.getElementById('currentWlDesc');
    if (nameEl) nameEl.textContent = currentWatchlist.name || 'Watchlist';
    if (descEl) descEl.textContent = currentWatchlist.description || 'Custom technical setups and price triggers';

    renderStockCards(currentWatchlist.stocks || []);
    updateSummaryStats(currentWatchlist.stocks || []);
  } catch (err) {
    console.error('Failed to load watchlist data:', err);
  }
}

function updateSummaryStats(stocks) {
  const list = stocks || [];
  const statTotal = document.getElementById('statTotalSetups');
  if (statTotal) statTotal.textContent = list.length;

  const armedCount = list.filter(s => s && s.triggerPrice > 0).length;
  const statArmed = document.getElementById('statArmedAlerts');
  if (statArmed) statArmed.textContent = armedCount;

  let totalOvernightNews = 0;
  for (const s of list) {
    if (s && newsSummaryCache[s.symbol] && newsSummaryCache[s.symbol].overnightCount) {
      totalOvernightNews += newsSummaryCache[s.symbol].overnightCount;
    }
  }

  const statNews = document.getElementById('statOvernightNews');
  if (statNews) statNews.textContent = totalOvernightNews;
}

// Render Stock Cards
function renderStockCards(stocks) {
  const grid = document.getElementById('stocksGrid');
  if (!stocks || stocks.length === 0) {
    grid.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon"><i class="fa-solid fa-crosshairs"></i></div>
        <h3>No Stocks Added to Radar Yet</h3>
        <p>Complete your chart analysis on TradingView/terminal and add the ticker here to monitor overnight news catalysts and set automated price alerts.</p>
        <button class="btn btn-primary" onclick="openAddStockModal()">
          <i class="fa-solid fa-plus"></i> Add First Setup
        </button>
      </div>
    `;
    return;
  }

  grid.innerHTML = stocks.map(stock => {
    const isBullish = stock.change >= 0;
    const changeClass = isBullish ? 'bullish' : 'bearish';
    const arrow = isBullish ? '▲' : '▼';
    const cmpStr = stock.cmp ? `₹${stock.cmp.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : 'Loading...';
    const changeStr = stock.cmp ? `${arrow} ${stock.change >= 0 ? '+' : ''}${stock.change.toFixed(2)} (${stock.changePercent.toFixed(2)}%)` : '';

    // Distance to trigger calculation
    let distanceHtml = '';
    if (stock.cmp && stock.triggerPrice > 0) {
      const dist = stock.distanceToTriggerPct;
      if (dist !== null) {
        if (Math.abs(dist) <= 1.0) {
          distanceHtml = `<span class="level-sub text-accent font-bold">🎯 In Strike Zone (${dist > 0 ? '+' : ''}${dist}%)</span>`;
        } else {
          distanceHtml = `<span class="level-sub text-muted">${dist > 0 ? '+' : ''}${dist}% away</span>`;
        }
      }
    }

    // Risk to Reward Calculation
    let rrRatioHtml = '';
    if (stock.triggerPrice && stock.targetPrice && stock.stopLoss) {
      const reward = Math.abs(stock.targetPrice - stock.triggerPrice);
      const risk = Math.abs(stock.triggerPrice - stock.stopLoss);
      if (risk > 0) {
        const ratio = (reward / risk).toFixed(1);
        rrRatioHtml = `<span class="pattern-badge" style="background:rgba(0, 230, 118, 0.1); color:var(--bullish); border-color:var(--bullish-border);"><i class="fa-solid fa-scale-balanced"></i> R:R 1 : ${ratio}</span>`;
      }
    }

    // Pre-Market 9:08 AM Indicative Price & Gap Banner
    let preMarketBanner = '';
    if (stock.gap && stock.gap.hasGapData) {
      const g = stock.gap;
      let gapClass = 'gap-flat';
      let gapIcon = 'fa-arrows-left-right';
      if (g.gapPercent >= 0.3) { gapClass = 'gap-up'; gapIcon = 'fa-arrow-trend-up'; }
      else if (g.gapPercent <= -0.3) { gapClass = 'gap-down'; gapIcon = 'fa-arrow-trend-down'; }

      preMarketBanner = `
        <div class="pre-market-banner">
          <div class="pre-market-info">
            <span class="pre-market-label"><i class="fa-solid fa-clock"></i> 9:08 AM Pre-Open</span>
            <span class="pre-market-val">₹${g.indicativePrice ? g.indicativePrice.toFixed(2) : '--'}</span>
          </div>
          <div style="display:flex; flex-direction:column; align-items:flex-end;">
            <span class="gap-pill ${gapClass}"><i class="fa-solid ${gapIcon}"></i> ${g.gapPercent > 0 ? '+' : ''}${g.gapPercent}% Gap</span>
            <span style="font-size:10px; color:var(--text-muted); margin-top:2px; max-width:200px; text-align:right; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${g.gapVerdict}</span>
          </div>
        </div>
      `;
    }

    // Overnight News Badge
    const newsInfo = newsSummaryCache[stock.symbol];
    let overnightBadgeHtml = '';
    if (newsInfo) {
      let verdictColor = 'neutral';
      let icon = 'fa-newspaper';
      if (newsInfo.overallSentiment === 'bullish') {
        verdictColor = 'bullish';
        icon = 'fa-bolt';
      } else if (newsInfo.overallSentiment === 'bearish') {
        verdictColor = 'bearish';
        icon = 'fa-triangle-exclamation';
      }

      overnightBadgeHtml = `
        <div class="overnight-catalyst-card">
          <div class="catalyst-info">
            <span class="badge-catalyst ${verdictColor}"><i class="fa-solid ${icon}"></i> ${newsInfo.overnightCount} Overnight News</span>
            <span class="catalyst-verdict">${newsInfo.verdict}</span>
          </div>
          <button class="btn btn-sm btn-ghost" onclick="inspectNews('${stock.symbol}', '${stock.name}')">
            Read News
          </button>
        </div>
      `;
    } else {
      overnightBadgeHtml = `
        <div class="overnight-catalyst-card">
          <div class="catalyst-info">
            <span class="badge-catalyst neutral"><i class="fa-solid fa-satellite-dish"></i> News Scanner</span>
            <span class="catalyst-verdict">Click to scan overnight & weekend disclosures</span>
          </div>
          <button class="btn btn-sm btn-ghost" onclick="inspectNews('${stock.symbol}', '${stock.name}')">
            Scan Now
          </button>
        </div>
      `;
    }

    // Trigger state banner
    const isTriggered = stock.alertTriggered;
    const triggerBanner = `
      <div class="trigger-alert-banner">
        <div style="display:flex; flex-direction:column;">
          <span style="font-size:10px; color:var(--text-muted); font-weight:600;">TRIGGER CONDITION</span>
          <span style="font-size:12px; font-weight:700; color:var(--text-primary);">
            ${formatCondition(stock.alertCondition)} ₹${stock.triggerPrice.toFixed(2)}
          </span>
        </div>
        <span class="trigger-status-badge ${isTriggered ? 'triggered' : 'armed'}">
          <i class="fa-solid ${isTriggered ? 'fa-bell fa-shake' : 'fa-crosshairs'}"></i>
          ${isTriggered ? 'TRIGGERED!' : 'ARMED'}
        </span>
      </div>
    `;

    return `
      <div class="stock-card ${isTriggered ? 'triggered-alert' : ''}" id="card-${stock.id}">
        <div class="card-header-row">
          <div class="stock-symbol-group">
            <div class="symbol-line">
              <span class="stock-ticker">${stock.symbol}</span>
              <span class="exchange-tag">${stock.exchange}</span>
            </div>
            <div class="stock-company-name" title="${stock.name}">${stock.name}</div>
          </div>
          <div class="price-box">
            <div class="cmp-val">${cmpStr}</div>
            ${stock.cmp ? `<div class="change-pill ${changeClass}">${changeStr}</div>` : ''}
          </div>
        </div>

        <div class="setup-badge-row">
          <span class="pattern-badge"><i class="fa-solid fa-chart-line"></i> ${stock.pattern || 'Technical Breakout'}</span>
          <span class="timeframe-badge">${stock.timeframe || 'Daily'}</span>
          ${rrRatioHtml}
        </div>

        ${triggerBanner}

        <div class="levels-matrix">
          <div class="level-col">
            <span class="level-title"><i class="fa-solid fa-bullseye"></i> Trigger</span>
            <span class="level-price">₹${stock.triggerPrice.toFixed(2)}</span>
            ${distanceHtml}
          </div>
          <div class="level-col">
            <span class="level-title" style="color:var(--bullish);"><i class="fa-solid fa-arrow-trend-up"></i> Target</span>
            <span class="level-price">${stock.targetPrice ? '₹' + stock.targetPrice.toFixed(2) : '--'}</span>
            ${stock.targetPrice && stock.triggerPrice ? `<span class="level-sub text-bullish">+${(((stock.targetPrice - stock.triggerPrice) / stock.triggerPrice) * 100).toFixed(1)}%</span>` : ''}
          </div>
          <div class="level-col">
            <span class="level-title" style="color:var(--bearish);"><i class="fa-solid fa-shield-halved"></i> Stop Loss</span>
            <span class="level-price">${stock.stopLoss ? '₹' + stock.stopLoss.toFixed(2) : '--'}</span>
            ${stock.stopLoss && stock.triggerPrice ? `<span class="level-sub text-bearish">-${(((stock.triggerPrice - stock.stopLoss) / stock.triggerPrice) * 100).toFixed(1)}%</span>` : ''}
          </div>
        </div>

        ${stock.technicalNotes ? `
          <div class="tech-notes-box" title="${escapeHtml(stock.technicalNotes)}">
            "${escapeHtml(stock.technicalNotes)}"
          </div>
        ` : ''}

        ${preMarketBanner}

        <!-- Interactive Candlestick Chart with Overlaid Levels -->
        <div class="card-chart-container">
          <div class="chart-header-row">
            <span class="chart-title-tag"><i class="fa-solid fa-chart-candlestick"></i> Daily Candlesticks (3M)</span>
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-size:10px; color:var(--accent-cyan); font-family:var(--font-mono); font-weight:700;">
                <i class="fa-solid fa-crosshairs"></i> Trigger: ₹${stock.triggerPrice}
              </span>
              <a href="https://www.tradingview.com/chart/?symbol=${encodeURIComponent((stock.exchange === 'BSE' ? 'BSE' : 'NSE') + ':' + stock.symbol)}" target="_blank" rel="noopener noreferrer" class="btn-expand-chart" title="Open on TradingView.com">
                TradingView ↗
              </a>
            </div>
          </div>
          <div class="card-chart-frame-box" id="chart-lw-${stock.id}">
            <div style="color:var(--text-muted); font-size:11px; padding:40px; text-align:center;">
              <i class="fa-solid fa-spinner fa-spin"></i> Loading Candlestick Data...
            </div>
          </div>
        </div>

        ${overnightBadgeHtml}

        <!-- Pillar 4 Position Sizing & Pillar 2/3 Smart Money Badges -->
        <div class="card-sizing-bar">
          <div class="sizing-col">
            <span class="s-label"><i class="fa-solid fa-calculator"></i> Position Sizing</span>
            <span class="s-val text-accent">${(stock.triggerPrice && stock.stopLoss && Math.abs(stock.triggerPrice - stock.stopLoss) > 0) ? Math.floor(((accountCapital || 500000) * ((maxRiskPct || 1.0) / 100)) / Math.abs(stock.triggerPrice - stock.stopLoss)).toLocaleString('en-IN') + ' Shares' : 'Set Trigger & SL'}</span>
          </div>
          <div class="sizing-col">
            <span class="s-label">Max Risk (1R)</span>
            <span class="s-val text-bearish">₹${Math.round((accountCapital || 500000) * ((maxRiskPct || 1.0) / 100)).toLocaleString('en-IN')} (${maxRiskPct}%)</span>
          </div>
          <div class="sizing-col">
            <span class="s-label">Capital Exposure</span>
            <span class="s-val">₹${(stock.triggerPrice && stock.stopLoss && Math.abs(stock.triggerPrice - stock.stopLoss) > 0) ? Math.round(Math.floor(((accountCapital || 500000) * ((maxRiskPct || 1.0) / 100)) / Math.abs(stock.triggerPrice - stock.stopLoss)) * stock.triggerPrice).toLocaleString('en-IN') : '--'}</span>
          </div>
        </div>

        <div class="smart-badges-row" id="smart-badges-${stock.symbol}">
          <span class="smart-pill rs-normal"><i class="fa-solid fa-bolt"></i> Institutional Footprint Loading...</span>
        </div>

        <div class="card-actions-bar">
          <div class="card-actions-left">
            <button class="btn btn-sm btn-ghost" style="color:var(--bullish); font-weight:800;" onclick="openLogTradeForStock('${stock.symbol}', ${stock.triggerPrice || stock.cmp || 0}, ${stock.stopLoss || 0}, ${stock.targetPrice || 0}, '${(stock.pattern || 'Technical Breakout').replace(/'/g, "\\'")}', '${stock.exchange || 'NSE'}')">
              <i class="fa-solid fa-book-bookmark"></i> + Trade
            </button>
            <button class="btn btn-sm btn-ghost" style="color:var(--accent-purple); font-weight:800;" onclick="inspectSmartMoneyFootprint('${stock.symbol}', '${stock.exchange || 'NSE'}')">
              <i class="fa-solid fa-fingerprint"></i> Footprint
            </button>
            <button class="btn btn-sm btn-ghost" style="color:var(--accent-cyan);" onclick="inspectFundamentals('${stock.symbol}', '${stock.exchange || 'NSE'}')">
              <i class="fa-solid fa-gem"></i> Fundamentals
            </button>
            <button class="btn btn-sm btn-ghost" onclick="openEditStockModal('${stock.id}')">
              <i class="fa-solid fa-pen"></i> Edit
            </button>
            <button class="btn btn-sm btn-ghost" onclick="rearmAlert('${stock.id}')" title="Reset/re-arm alert">
              <i class="fa-solid fa-rotate-left"></i> Re-arm
            </button>
          </div>
          <button class="btn-icon delete" onclick="deleteStock('${stock.id}', '${stock.symbol}')" title="Remove Stock">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      </div>
    `;
  }).join('');

  // Render native high-performance candlestick charts for all stocks
  setTimeout(() => {
    stocks.forEach(stock => {
      renderLightweightCandlestickChart(stock);
      loadSmartMoneyBadges(stock.symbol, stock.exchange || 'NSE');
    });
  }, 50);
}

const chartInstances = new Map();

async function renderLightweightCandlestickChart(stock) {
  const container = document.getElementById(`chart-lw-${stock.id}`);
  if (!container || !window.LightweightCharts) return;

  if (chartInstances.has(stock.id)) {
    try {
      chartInstances.get(stock.id).remove();
    } catch(e) {}
    chartInstances.delete(stock.id);
  }

  try {
    const res = await fetch(`/api/stocks/${stock.symbol}/candles?exchange=${stock.exchange}&range=3mo&interval=1d`);
    const data = await res.json();
    const candles = data.candles || [];

    if (candles.length === 0) {
      container.innerHTML = '<div style="color:var(--text-muted); font-size:11px; padding:40px; text-align:center;">Daily candle data unavailable for this ticker</div>';
      return;
    }

    container.innerHTML = ''; // clear loading state

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const chartBg = isDark ? '#0e131d' : '#ffffff';
    const chartTextColor = isDark ? '#a3b3cc' : '#64748b';
    const chartGridColor = isDark ? 'rgba(31, 44, 66, 0.45)' : 'rgba(226, 232, 240, 0.8)';
    const chartBorderColor = isDark ? '#1f2c42' : '#e2e8f0';
    const bullColor = isDark ? '#10b981' : '#059669';
    const bearColor = isDark ? '#f43f5e' : '#e11d48';
    const triggerColor = isDark ? '#00f0ff' : '#2563eb';

    const chart = LightweightCharts.createChart(container, {
      width: container.clientWidth || 340,
      height: 220,
      layout: {
        background: { color: chartBg },
        textColor: chartTextColor,
        fontSize: 10,
        fontFamily: "'JetBrains Mono', monospace"
      },
      grid: {
        vertLines: { color: chartGridColor },
        horzLines: { color: chartGridColor }
      },
      crosshair: {
        mode: LightweightCharts.CrosshairMode.Normal,
      },
      rightPriceScale: {
        borderColor: chartBorderColor,
        scaleMargins: { top: 0.1, bottom: 0.1 }
      },
      timeScale: {
        borderColor: chartBorderColor,
        timeVisible: true,
        secondsVisible: false
      }
    });

    const candleSeries = chart.addCandlestickSeries({
      upColor: bullColor,
      downColor: bearColor,
      borderVisible: false,
      wickUpColor: bullColor,
      wickDownColor: bearColor
    });

    candleSeries.setData(candles);

    // Overlaid Key Technical Levels directly on the chart
    if (stock.triggerPrice > 0) {
      candleSeries.createPriceLine({
        price: stock.triggerPrice,
        color: triggerColor,
        lineWidth: 2,
        lineStyle: LightweightCharts.LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'TRIGGER'
      });
    }

    if (stock.targetPrice > 0) {
      candleSeries.createPriceLine({
        price: stock.targetPrice,
        color: bullColor,
        lineWidth: 1,
        lineStyle: LightweightCharts.LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'TARGET'
      });
    }

    if (stock.stopLoss > 0) {
      candleSeries.createPriceLine({
        price: stock.stopLoss,
        color: bearColor,
        lineWidth: 1,
        lineStyle: LightweightCharts.LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'STOP LOSS'
      });
    }

    chart.timeScale().fitContent();
    chartInstances.set(stock.id, chart);

    // Auto resize chart if card width changes
    const resizeObserver = new ResizeObserver(entries => {
      if (!entries || entries.length === 0) return;
      const { width } = entries[0].contentRect;
      if (width > 0) {
        chart.applyOptions({ width });
      }
    });
    resizeObserver.observe(container);
  } catch (err) {
    container.innerHTML = `<div style="color:var(--bearish); font-size:11px; padding:30px; text-align:center;">Failed to render chart: ${err.message}</div>`;
  }
}

function formatCondition(cond) {
  if (cond === 'crosses_above') return 'Above';
  if (cond === 'crosses_below') return 'Below';
  if (cond === 'near_1_percent') return 'Within 1% of';
  return 'Hits';
}

function escapeHtml(text) {
  if (!text) return '';
  return text.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function openFullChart(symbol, exchange = 'NSE') {
  const modal = document.getElementById('fullChartModal');
  const clean = symbol.toUpperCase().replace(/\.NS|\.BO/g, '').trim();
  const ex = exchange === 'BSE' ? 'BSE' : 'NSE';
  const tvSymbol = `${ex}:${clean}`;
  
  document.getElementById('fullChartSymbol').textContent = tvSymbol;
  modal.classList.add('active');

  const container = document.getElementById('fullTradingViewContainer');
  container.innerHTML = `
    <iframe
      src="https://s.tradingview.com/widgetembed/?symbol=${encodeURIComponent(tvSymbol)}&interval=D&hidetoptoolbar=0&symboledit=1&saveimage=1&toolbarbg=121824&studies=[%22MASimple@tv-basicstudies%22,%22RSI@tv-basicstudies%22]&theme=dark&style=1&timezone=Asia%2FKolkata&withdateranges=1&showpopupbutton=0"
      style="width:100%; height:100%; border:none;"
      allowfullscreen>
    </iframe>
  `;
}

// Overnight News Inspection
async function inspectNews(symbol, companyName) {
  const modal = document.getElementById('newsModal');
  const titleEl = document.getElementById('newsModalTitle');
  const bannerEl = document.getElementById('newsVerdictBanner');
  const impactBoxEl = document.getElementById('newsImpactBox');
  const listEl = document.getElementById('newsListContainer');

  titleEl.innerHTML = `<i class="fa-solid fa-newspaper"></i> Overnight News Radar: <code>${symbol}</code>`;
  bannerEl.innerHTML = '<div style="color:var(--text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Scanning Google News, BSE filings & financial media...</div>';
  if (impactBoxEl) impactBoxEl.innerHTML = '';
  listEl.innerHTML = '';
  modal.classList.add('active');

  try {
    const res = await fetch(`/api/stocks/${symbol}/news?name=${encodeURIComponent(companyName || '')}`);
    const data = await res.json();
    newsSummaryCache[symbol] = data;

    let verdictColor = 'neutral';
    if (data.overallSentiment === 'bullish') verdictColor = 'bullish';
    if (data.overallSentiment === 'bearish') verdictColor = 'bearish';

    bannerEl.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:4px;">
        <div style="font-size:11px; text-transform:uppercase; color:var(--text-muted); font-weight:700;">Overnight Catalyst Verdict</div>
        <div style="font-size:15px; font-weight:800; color:var(--${verdictColor});">${data.verdict}</div>
      </div>
      <div style="display:flex; gap:16px;">
        <div style="text-align:right;">
          <div style="font-size:10px; color:var(--text-muted);">OVERNIGHT ARTICLES</div>
          <div style="font-family:var(--font-mono); font-size:16px; font-weight:700; color:var(--text-primary);">${data.overnightCount}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:10px; color:var(--text-muted);">HIGH IMPACT</div>
          <div style="font-family:var(--font-mono); font-size:16px; font-weight:700; color:var(--accent-cyan);">${data.highImpactCount}</div>
        </div>
      </div>
    `;

    // Render Deep Price Movement Impact Analysis
    if (impactBoxEl) {
      impactBoxEl.innerHTML = `
        <div class="impact-header-badge">
          <div class="impact-title-lead">
            <i class="fa-solid fa-brain" style="color:var(--accent-cyan);"></i>
            <span>Effect on Stock Price Movement at Market Open</span>
          </div>
          <span class="badge-catalyst ${verdictColor}" style="font-size:11px; padding:4px 8px;">
            ${data.gapProbability || 'In-Line Opening'}
          </span>
        </div>

        <div class="impact-grid">
          <div class="impact-card">
            <span class="impact-card-title"><i class="fa-solid fa-bolt"></i> Expected Opening Price Action</span>
            <p class="impact-card-text">${data.expectedPriceAction || 'Trading will mirror sector momentum.'}</p>
          </div>
          <div class="impact-card">
            <span class="impact-card-title"><i class="fa-solid fa-chart-line"></i> Technical Setup Alignment</span>
            <p class="impact-card-text">${data.technicalAlignment || 'Trade strictly based on your planned chart trigger.'}</p>
          </div>
        </div>

        <div class="impact-gameplan-box">
          <b><i class="fa-solid fa-crosshairs"></i> Opening Tactical Game Plan:</b><br>
          ${data.openGamePlan || 'Wait for initial 15-minute range to establish before taking entries.'}
        </div>
      `;
    }

    if (!data.articles || data.articles.length === 0) {
      listEl.innerHTML = `<div style="text-align:center; padding:30px; color:var(--text-muted);">No major overnight headlines found in the last 72 hours for ${symbol}.</div>`;
      return;
    }

    listEl.innerHTML = data.articles.map(article => {
      const pubDate = article.pubDate ? new Date(article.pubDate).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' }) : '';
      return `
        <div class="news-card-item">
          <div class="news-item-top">
            <div class="news-badges">
              ${article.isOvernight ? `<span class="badge-overnight"><i class="fa-solid fa-moon"></i> OVERNIGHT / WEEKEND</span>` : ''}
              <span class="badge-catalyst ${article.sentiment}">${article.tag}</span>
              ${article.impact === 'high' ? `<span class="badge-catalyst" style="background:rgba(0, 229, 255, 0.15); color:var(--accent-cyan);"><i class="fa-solid fa-fire"></i> HIGH IMPACT</span>` : ''}
            </div>
            <span class="news-time">${pubDate} IST</span>
          </div>
          <a href="${article.link}" target="_blank" rel="noopener noreferrer" class="news-title-link">
            ${article.title} <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:10px; margin-left:4px;"></i>
          </a>
          <span class="news-source">Source: <b>${article.source}</b></span>
        </div>
      `;
    }).join('');

    // Update card on dashboard
    if (currentWatchlist) renderStockCards(currentWatchlist.stocks);
  } catch (err) {
    bannerEl.innerHTML = `<div style="color:var(--bearish);">Failed to fetch news feed: ${err.message}</div>`;
  }
}

// Fundamental & Business Moat Inspection Modal
async function inspectFundamentals(symbol, exchange = 'NSE') {
  const modal = document.getElementById('fundamentalModal');
  const titleSymbol = document.getElementById('fundamentalSymbol');
  const bodyEl = document.getElementById('fundamentalModalBody');

  titleSymbol.textContent = symbol;
  bodyEl.innerHTML = `
    <div style="text-align:center; padding:40px; color:var(--text-muted);">
      <i class="fa-solid fa-spinner fa-spin fa-2x"></i>
      <p style="margin-top:10px;">Analyzing balance sheet, ROE, promoter pledge & business moat for ${symbol}...</p>
    </div>
  `;
  modal.classList.add('active');

  try {
    const res = await fetch(`/api/stocks/${symbol}/fundamentals?exchange=${exchange}`);
    const data = await res.json();
    if (!res.ok || !data) throw new Error(data.error || 'Failed to load fundamental analysis');

    const m = data.moat || {};
    const criteria = data.criteria || [];

    bodyEl.innerHTML = `
      <!-- Verdict & Score Header Banner -->
      <div class="fundamental-verdict-banner">
        <div style="display:flex; flex-direction:column; gap:4px;">
          <div style="font-size:11px; text-transform:uppercase; color:var(--text-muted); font-weight:700;">Naveen Stock Checklist Scorecard</div>
          <div style="font-size:18px; font-weight:800; color:var(--text-primary);">${data.grade}</div>
          <p style="font-size:12px; color:var(--text-secondary); margin-top:2px;">${data.verdict}</p>
        </div>
        <div class="fundamental-score-pill">
          <i class="fa-solid fa-award"></i>
          <span>${data.score}</span>
        </div>
      </div>

      <!-- 7 Criteria Financial Health Table -->
      <div style="margin: 18px 0;">
        <h4 style="font-size:13px; font-weight:800; color:var(--text-primary); margin-bottom:10px; display:flex; align-items:center; gap:6px;">
          <i class="fa-solid fa-list-check text-accent"></i> Key Fundamental Criteria (Financial Check)
        </h4>
        <div class="criteria-table-wrapper">
          <table class="criteria-table">
            <thead>
              <tr>
                <th>Criteria Metric</th>
                <th>Target Benchmark</th>
                <th>Actual Value</th>
                <th>Status</th>
                <th>Analysis & Verdict</th>
              </tr>
            </thead>
            <tbody>
              ${criteria.map(c => `
                <tr>
                  <td><b>${c.name}</b></td>
                  <td style="color:var(--text-muted); font-family:var(--font-mono); font-size:11px;">${c.target}</td>
                  <td style="font-family:var(--font-mono); font-weight:700; color:var(--text-primary);">${c.actual}</td>
                  <td>
                    <span class="status-pill ${c.status.toLowerCase()}">
                      ${c.status === 'PASS' ? '<i class="fa-solid fa-check"></i> PASS' : c.status === 'FAIL' ? '<i class="fa-solid fa-xmark"></i> FAIL' : '<i class="fa-solid fa-triangle-exclamation"></i> WATCH'}
                    </span>
                  </td>
                  <td style="font-size:11px; color:var(--text-secondary);">${c.verdict}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Business Model & Competitive Moat Breakdown -->
      <div class="moat-card-container">
        <h4 style="font-size:13px; font-weight:800; color:var(--text-primary); margin-bottom:12px; display:flex; align-items:center; gap:6px;">
          <i class="fa-solid fa-chess-rook text-accent"></i> Business Model & Competitive Moat Analysis
        </h4>

        <div class="moat-grid">
          <div class="moat-block">
            <span class="moat-label"><i class="fa-solid fa-building text-accent"></i> Industry & Core Business Model</span>
            <p class="moat-text"><b>${m.industry}:</b> ${m.businessModel}</p>
          </div>

          <div class="moat-block">
            <span class="moat-label"><i class="fa-solid fa-shield-halved text-bullish"></i> Competitive Advantages (Moat) & Supply-Demand</span>
            <p class="moat-text">${m.competitiveAdvantage}</p>
          </div>

          <div class="moat-block">
            <span class="moat-label"><i class="fa-solid fa-award text-warning"></i> Brand Reputation & Customer Retention</span>
            <p class="moat-text">${m.brandReputation}</p>
          </div>

          <div class="moat-block">
            <span class="moat-label"><i class="fa-solid fa-network-wired text-accent"></i> Network Strength & Distribution Reach</span>
            <p class="moat-text">${m.networkStrength}</p>
          </div>
        </div>
      </div>
    `;
  } catch (err) {
    bodyEl.innerHTML = `<div style="color:var(--bearish); text-align:center; padding:30px;">Error loading fundamentals: ${err.message}</div>`;
  }
}

const btnCloseFundamentalModal = document.getElementById('btnCloseFundamentalModal');
if (btnCloseFundamentalModal) {
  btnCloseFundamentalModal.addEventListener('click', () => {
    document.getElementById('fundamentalModal').classList.remove('active');
  });
}

// Scan all stocks in watchlist for overnight news
async function scanAllOvernightNews() {
  if (isScanningNews) return;
  isScanningNews = true;
  const btn = document.getElementById('btnScanAllNews');
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Scanning Overnight News...';
  showToast('Scanning Indian media & filings for overnight catalysts...', 'info');

  try {
    const res = await fetch('/api/news/radar');
    const data = await res.json();
    if (data.summary) {
      newsSummaryCache = { ...newsSummaryCache, ...data.summary };
    }
    if (currentWatchlist) {
      renderStockCards(currentWatchlist.stocks);
      updateSummaryStats(currentWatchlist.stocks);
    }
    showToast('Overnight news scan complete!', 'success');
  } catch (err) {
    showToast('Failed to scan overnight news', 'error');
  } finally {
    isScanningNews = false;
    btn.innerHTML = '<i class="fa-solid fa-newspaper"></i> Scan Overnight News';
  }
}

// Alert Polling (Poll every 10 seconds for triggered alerts)
async function pollRecentAlerts() {
  try {
    const res = await fetch('/api/alerts/recent');
    const data = await res.json();
    if (data.alerts && data.alerts.length > 0) {
      for (const alert of data.alerts) {
        audioAlert.playAlertChime();
        showToast(`🚨 PRICE ALERT: ${alert.symbol} hit ₹${alert.currentPrice} (Trigger: ₹${alert.triggerPrice})`, 'alert');

        // Show High-Impact Redesigned Alert Modal Popup
        openPriceAlertPopup(alert);

        // Browser notification if permitted
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification(`🚨 Naveen Stock Radar: ${alert.symbol}`, {
            body: `${alert.symbol} crossed trigger level ₹${alert.triggerPrice} (Current: ₹${alert.currentPrice})\nSetup: ${alert.pattern || 'Technical Breakout'}`,
            icon: '/icon.png'
          });
        }
      }

      // Reload watchlist data to reflect triggered flags
      loadActiveWatchlistData();
    }
  } catch (err) {
    // silent catch on polling
  }
}

let activeAlertForChart = null;

function openPriceAlertPopup(alert) {
  const modal = document.getElementById('priceAlertPopupModal');
  if (!modal) return;

  activeAlertForChart = alert;
  document.getElementById('alertPopupSymbol').textContent = alert.symbol || 'STOCK';
  document.getElementById('alertPopupSetup').textContent = `${alert.pattern || 'Technical Breakout'} (${alert.timeframe || 'Daily'})`;
  document.getElementById('alertPopupCmp').textContent = `₹${(alert.currentPrice || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  document.getElementById('alertPopupTrigger').textContent = `₹${(alert.triggerPrice || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  document.getElementById('alertPopupTarget').textContent = alert.targetPrice ? `₹${alert.targetPrice.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '--';
  document.getElementById('alertPopupStopLoss').textContent = alert.stopLoss ? `₹${alert.stopLoss.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '--';

  modal.classList.add('active');
}

const btnCloseAlertPopup = document.getElementById('btnCloseAlertPopup');
if (btnCloseAlertPopup) {
  btnCloseAlertPopup.addEventListener('click', () => {
    document.getElementById('priceAlertPopupModal').classList.remove('active');
  });
}

const btnAckAlert = document.getElementById('btnAckAlert');
if (btnAckAlert) {
  btnAckAlert.addEventListener('click', () => {
    document.getElementById('priceAlertPopupModal').classList.remove('active');
  });
}

const btnViewChartFromAlert = document.getElementById('btnViewChartFromAlert');
if (btnViewChartFromAlert) {
  btnViewChartFromAlert.addEventListener('click', () => {
    document.getElementById('priceAlertPopupModal').classList.remove('active');
    if (activeAlertForChart) {
      openFullChart(activeAlertForChart.symbol, activeAlertForChart.exchange || 'NSE');
    }
  });
}

// Stock Modals & Actions
function openAddStockModal() {
  document.getElementById('editStockId').value = '';
  document.getElementById('stockModalTitle').innerHTML = '<i class="fa-solid fa-chart-line"></i> Add Technical Setup to Radar';
  document.getElementById('stockForm').reset();
  document.getElementById('inputExchange').value = 'NSE';
  document.getElementById('inputCondition').value = 'crosses_above';
  document.getElementById('inputTimeframe').value = 'Daily';
  document.getElementById('stockModal').classList.add('active');
}

function openEditStockModal(stockId) {
  const stock = currentWatchlist.stocks.find(s => s.id === stockId);
  if (!stock) return;

  document.getElementById('editStockId').value = stock.id;
  document.getElementById('stockModalTitle').innerHTML = `<i class="fa-solid fa-pen"></i> Edit Setup: <code>${stock.symbol}</code>`;
  document.getElementById('inputSymbol').value = stock.symbol;
  document.getElementById('inputSymbol').readOnly = true;
  document.getElementById('inputExchange').value = stock.exchange || 'NSE';
  document.getElementById('inputPattern').value = stock.pattern || '';
  document.getElementById('inputTimeframe').value = stock.timeframe || 'Daily';
  document.getElementById('inputTriggerPrice').value = stock.triggerPrice || '';
  document.getElementById('inputCondition').value = stock.alertCondition || 'crosses_above';
  document.getElementById('inputTargetPrice').value = stock.targetPrice || '';
  document.getElementById('inputStopLoss').value = stock.stopLoss || '';
  document.getElementById('inputNotes').value = stock.technicalNotes || '';

  document.getElementById('stockModal').classList.add('active');
}

async function handleStockSubmit(e) {
  e.preventDefault();
  const editId = document.getElementById('editStockId').value;
  const stockPayload = {
    symbol: document.getElementById('inputSymbol').value.trim().toUpperCase(),
    exchange: document.getElementById('inputExchange').value,
    pattern: document.getElementById('inputPattern').value.trim(),
    timeframe: document.getElementById('inputTimeframe').value,
    triggerPrice: parseFloat(document.getElementById('inputTriggerPrice').value),
    alertCondition: document.getElementById('inputCondition').value,
    targetPrice: document.getElementById('inputTargetPrice').value ? parseFloat(document.getElementById('inputTargetPrice').value) : null,
    stopLoss: document.getElementById('inputStopLoss').value ? parseFloat(document.getElementById('inputStopLoss').value) : null,
    technicalNotes: document.getElementById('inputNotes').value.trim()
  };

  const btn = document.getElementById('btnSaveStock');
  btn.disabled = true;
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';

  try {
    let res;
    if (editId) {
      res = await fetch(`/api/stocks/${editId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(stockPayload)
      });
    } else {
      res = await fetch('/api/stocks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(stockPayload)
      });
    }

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save');

    document.getElementById('stockModal').classList.remove('active');
    document.getElementById('inputSymbol').readOnly = false;
    showToast(`Setup for ${stockPayload.symbol} saved successfully!`, 'success');
    await loadActiveWatchlistData();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-check"></i> Save to Radar';
  }
}

async function deleteStock(stockId, symbol) {
  if (!confirm(`Are you sure you want to remove ${symbol} from the radar?`)) return;
  try {
    // Optimistic removal from UI immediately
    if (currentWatchlist && currentWatchlist.stocks) {
      currentWatchlist.stocks = currentWatchlist.stocks.filter(s => s.id !== stockId && s.symbol !== symbol);
      renderStockCards(currentWatchlist.stocks);
      updateSummaryStats(currentWatchlist.stocks);
    }

    const wlId = currentWatchlist ? currentWatchlist.id : '';
    const res = await fetch(`/api/stocks/${stockId}?watchlistId=${encodeURIComponent(wlId)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Failed to delete');
    showToast(`${symbol} removed from radar`, 'info');
    await loadActiveWatchlistData();
    await loadWatchlists();
  } catch (err) {
    showToast(err.message, 'error');
    await loadActiveWatchlistData();
  }
}

async function rearmAlert(stockId) {
  try {
    await fetch(`/api/stocks/${stockId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ alertTriggered: false, lastAlertAt: null })
    });
    showToast('Alert re-armed! Will trigger on next price breach.', 'success');
    await loadActiveWatchlistData();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Watchlist Modal
document.getElementById('btnNewWatchlist').addEventListener('click', () => {
  document.getElementById('watchlistForm').reset();
  document.getElementById('watchlistModal').classList.add('active');
});

document.getElementById('btnCancelNewWl').addEventListener('click', () => {
  document.getElementById('watchlistModal').classList.remove('active');
});

document.getElementById('btnCloseWlModal').addEventListener('click', () => {
  document.getElementById('watchlistModal').classList.remove('active');
});

document.getElementById('watchlistForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('newWlName').value.trim();
  const description = document.getElementById('newWlDesc').value.trim();

  try {
    const res = await fetch('/api/watchlists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, description })
    });
    if (!res.ok) throw new Error('Failed to create watchlist');
    document.getElementById('watchlistModal').classList.remove('active');
    showToast(`Watchlist "${name}" created!`, 'success');
    await loadWatchlists();
    await loadActiveWatchlistData();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// Settings & Gmail Alerts
async function loadSettings() {
  try {
    const res = await fetch('/api/settings');
    const data = await res.json();
    const s = data.settings || {};

    // Gmail settings
    const gmailUserEl = document.getElementById('settingGmailUser');
    const gmailPassEl = document.getElementById('settingGmailPass');
    const alertEmailEl = document.getElementById('settingAlertEmail');
    const emailEnabledEl = document.getElementById('settingEmailAlertsEnabled');

    if (gmailUserEl) gmailUserEl.value = s.gmailUser || '';
    if (gmailPassEl) gmailPassEl.value = s.gmailAppPassword || '';
    if (alertEmailEl) alertEmailEl.value = s.alertRecipientEmail || '';
    if (emailEnabledEl) emailEnabledEl.checked = s.emailAlertsEnabled !== false;

    // Telegram settings (secondary/optional)
    const tgTokenEl = document.getElementById('settingTgToken');
    const tgChatEl = document.getElementById('settingTgChatId');
    const tgEnabledEl = document.getElementById('settingTgEnabled');

    if (tgTokenEl) tgTokenEl.value = s.telegramBotToken || '';
    if (tgChatEl) tgChatEl.value = s.telegramChatId || '';
    if (tgEnabledEl) tgEnabledEl.checked = !!s.telegramAlertsEnabled;

    const soundEl = document.getElementById('settingSoundEnabled');
    if (soundEl) soundEl.checked = s.soundAlertsEnabled !== false;

    // Pillar 4 Risk parameters
    accountCapital = parseFloat(s.accountCapital) || 500000;
    maxRiskPct = parseFloat(s.maxRiskPct) || 1.0;
    const capEl = document.getElementById('settingAccountCapital');
    const riskEl = document.getElementById('settingMaxRiskPct');
    if (capEl) capEl.value = accountCapital;
    if (riskEl) riskEl.value = maxRiskPct;

    // Gmail Status Badge in footer
    const gmailBadge = document.getElementById('gmailStatusBadge');
    if (gmailBadge) {
      if (s.emailAlertsEnabled && s.gmailUser && s.gmailAppPassword) {
        gmailBadge.className = 'badge-status-on';
        gmailBadge.textContent = 'Active (Connected)';
      } else {
        gmailBadge.className = 'badge-status-off';
        gmailBadge.textContent = 'Disabled';
      }
    }

    const tgBadge = document.getElementById('tgStatusBadge');
    if (tgBadge) {
      if (s.telegramAlertsEnabled && s.telegramBotToken && s.telegramChatId) {
        tgBadge.className = 'badge-status-on';
        tgBadge.textContent = 'Active';
      } else {
        tgBadge.className = 'badge-status-off';
        tgBadge.textContent = 'Disabled';
      }
    }
  } catch (err) {
    console.error('Failed to load settings:', err);
  }
}

document.getElementById('settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    gmailUser: (document.getElementById('settingGmailUser')?.value || '').trim(),
    gmailAppPassword: (document.getElementById('settingGmailPass')?.value || '').trim(),
    alertRecipientEmail: (document.getElementById('settingAlertEmail')?.value || '').trim(),
    emailAlertsEnabled: !!document.getElementById('settingEmailAlertsEnabled')?.checked,

    telegramBotToken: (document.getElementById('settingTgToken')?.value || '').trim(),
    telegramChatId: (document.getElementById('settingTgChatId')?.value || '').trim(),
    telegramAlertsEnabled: !!document.getElementById('settingTgEnabled')?.checked,
    soundAlertsEnabled: !!document.getElementById('settingSoundEnabled')?.checked,
    accountCapital: parseFloat(document.getElementById('settingAccountCapital')?.value) || 500000,
    maxRiskPct: parseFloat(document.getElementById('settingMaxRiskPct')?.value) || 1.0
  };

  try {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('Failed to save settings');
    document.getElementById('settingsModal').classList.remove('active');
    showToast('Settings & Gmail alert preferences saved successfully!', 'success');
    await loadSettings();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// Test Gmail Button
const btnTestEmail = document.getElementById('btnTestEmail');
if (btnTestEmail) {
  btnTestEmail.addEventListener('click', async () => {
    const gmailUser = (document.getElementById('settingGmailUser')?.value || '').trim();
    const gmailPass = (document.getElementById('settingGmailPass')?.value || '').trim();
    const alertEmail = (document.getElementById('settingAlertEmail')?.value || '').trim();

    if (!gmailUser || !gmailPass) {
      showToast('Please enter your Gmail address and 16-character App Password to test', 'error');
      return;
    }

    btnTestEmail.disabled = true;
    btnTestEmail.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending test email...';

    try {
      const res = await fetch('/api/settings/test-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gmailUser,
          gmailAppPassword: gmailPass,
          alertRecipientEmail: alertEmail
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to send test email');
      showToast('📬 Test email delivered successfully to your Gmail inbox!', 'success');
    } catch (err) {
      showToast(`Gmail Error: ${err.message}`, 'error');
    } finally {
      btnTestEmail.disabled = false;
      btnTestEmail.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Send Test Alert Email';
    }
  });
}

const btnTestTg = document.getElementById('btnTestTelegram');
if (btnTestTg) {
  btnTestTg.addEventListener('click', async () => {
    const botToken = (document.getElementById('settingTgToken')?.value || '').trim();
    const chatId = (document.getElementById('settingTgChatId')?.value || '').trim();

    if (!botToken || !chatId) {
      showToast('Please enter both Bot Token and Chat ID to test', 'error');
      return;
    }

    btnTestTg.disabled = true;
    btnTestTg.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending test...';

    try {
      const res = await fetch('/api/settings/test-telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botToken, chatId })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to send');
      showToast('🚀 Test message delivered to your Telegram app!', 'success');
    } catch (err) {
      showToast(`Telegram Error: ${err.message}`, 'error');
    } finally {
      btnTestTg.disabled = false;
      btnTestTg.innerHTML = '<i class="fa-brands fa-telegram"></i> Send Test Message';
    }
  });
}

// Alert History Modal
document.getElementById('btnAlertHistory').addEventListener('click', async () => {
  const modal = document.getElementById('historyModal');
  const listEl = document.getElementById('historyList');
  modal.classList.add('active');
  listEl.innerHTML = '<div style="color:var(--text-muted); padding:20px; text-align:center;">Loading history...</div>';

  try {
    const res = await fetch('/api/alerts/history');
    const data = await res.json();
    const history = data.history || [];

    if (history.length === 0) {
      listEl.innerHTML = '<div style="color:var(--text-muted); padding:30px; text-align:center;">No alerts triggered yet.</div>';
      return;
    }

    listEl.innerHTML = history.map(item => {
      const timeStr = item.timestamp ? new Date(item.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'medium' }) : '';
      return `
        <div class="history-item">
          <div class="history-item-left">
            <span style="font-family:var(--font-mono); font-weight:800; font-size:14px; color:var(--text-primary);">${item.symbol}</span>
            <span style="font-size:12px; color:var(--warning); font-weight:700;">Trigger: ₹${item.triggerPrice} (Hit: ₹${item.currentPrice})</span>
          </div>
          <span class="history-time">${timeStr} IST</span>
        </div>
      `;
    }).join('');
  } catch (err) {
    listEl.innerHTML = `<div style="color:var(--bearish);">Failed to load history: ${err.message}</div>`;
  }
});

document.getElementById('btnClearHistory').addEventListener('click', async () => {
  if (!confirm('Clear all alert trigger records?')) return;
  try {
    await fetch('/api/alerts/history', { method: 'DELETE' });
    document.getElementById('historyList').innerHTML = '<div style="color:var(--text-muted); padding:30px; text-align:center;">No alerts triggered yet.</div>';
    showToast('Alert log cleared', 'info');
  } catch (e) {
    showToast('Failed to clear log', 'error');
  }
});

// Modals Close Listeners
document.getElementById('btnAddStock').addEventListener('click', openAddStockModal);
document.getElementById('btnCloseStockModal').addEventListener('click', () => document.getElementById('stockModal').classList.remove('active'));
document.getElementById('btnCancelStock').addEventListener('click', () => document.getElementById('stockModal').classList.remove('active'));
document.getElementById('stockForm').addEventListener('submit', handleStockSubmit);

document.getElementById('btnCloseNewsModal').addEventListener('click', () => document.getElementById('newsModal').classList.remove('active'));
document.getElementById('btnScanAllNews').addEventListener('click', scanAllOvernightNews);

const briefingBtn = document.getElementById('btnSendBriefing');
if (briefingBtn) {
  briefingBtn.addEventListener('click', async () => {
    briefingBtn.disabled = true;
    briefingBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending Briefing...';
    showToast('Compiling 8:45 AM pre-market briefing...', 'info');

    try {
      const res = await fetch('/api/briefing/send-now', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to dispatch briefing');
      }
      showToast(data.message || '🌅 8:45 AM Pre-Market Briefing dispatched successfully!', 'success');
    } catch (err) {
      showToast(`Briefing: ${err.message}`, 'error');
    } finally {
      briefingBtn.disabled = false;
      briefingBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> 8:45 AM Briefing';
    }
  });
}

document.getElementById('btnSettings').addEventListener('click', () => {
  loadSettings();
  document.getElementById('settingsModal').classList.add('active');
});
document.getElementById('btnCloseSettings').addEventListener('click', () => document.getElementById('settingsModal').classList.remove('active'));
document.getElementById('btnCloseHistory').addEventListener('click', () => document.getElementById('historyModal').classList.remove('active'));
document.getElementById('btnCloseFullChart').addEventListener('click', () => document.getElementById('fullChartModal').classList.remove('active'));

document.getElementById('btnRefreshPrices').addEventListener('click', () => {
  showToast('Refreshing live quotes...', 'info');
  loadIndices();
  loadActiveWatchlistData();
});

// Request Desktop Notifications on first interaction
window.addEventListener('click', () => {
  audioAlert.init();
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
}, { once: true });

// =================== INDEX & MACRO RADAR ENGINE ===================

let currentActiveIndex = 'NIFTY50';
let currentSessionFilter = 'all';
let indexRadarData = null;
let isIndexRadarLoading = false;

// View Mode Switching (Stock Radar vs Index Radar vs Global Cues)
function switchMainView(viewName) {
  document.getElementById('tabBtnStockRadar').classList.remove('active');
  document.getElementById('tabBtnIndexRadar').classList.remove('active');
  document.getElementById('tabBtnGlobalRadar').classList.remove('active');

  document.getElementById('stockRadarView').style.display = 'none';
  document.getElementById('indexRadarView').style.display = 'none';
  document.getElementById('globalRadarView').style.display = 'none';

  if (viewName === 'stock') {
    document.getElementById('tabBtnStockRadar').classList.add('active');
    document.getElementById('stockRadarView').style.display = 'block';
  } else if (viewName === 'index') {
    document.getElementById('tabBtnIndexRadar').classList.add('active');
    document.getElementById('indexRadarView').style.display = 'block';
    loadIndexRadarData();
  } else if (viewName === 'global') {
    document.getElementById('tabBtnGlobalRadar').classList.add('active');
    document.getElementById('globalRadarView').style.display = 'block';
    loadGlobalRadarData();
  }
}

document.getElementById('tabBtnStockRadar').addEventListener('click', () => switchMainView('stock'));
document.getElementById('tabBtnIndexRadar').addEventListener('click', () => switchMainView('index'));
document.getElementById('tabBtnGlobalRadar').addEventListener('click', () => switchMainView('global'));

// Manual Scan for Index News
const scanIndexManualBtn = document.getElementById('btnScanIndexNewsManual');
if (scanIndexManualBtn) {
  scanIndexManualBtn.addEventListener('click', async () => {
    scanIndexManualBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Scanning...';
    showToast('Scanning latest headlines for ' + currentActiveIndex + '...', 'info');
    await loadIndexRadarData();
    showToast('Index news updated!', 'success');
    scanIndexManualBtn.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i> Scan Latest';
  });
}

// =================== GLOBAL CUES & TRANSMISSION ENGINE ===================

let globalOverviewData = null;
let globalNewsData = null;
let isGlobalLoading = false;

async function loadGlobalRadarData(force = false) {
  if (isGlobalLoading) return;
  isGlobalLoading = true;

  const btn = document.getElementById('btnRefreshGlobalNews');
  if (btn) btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Refreshing...';

  try {
    const [overviewRes, newsRes] = await Promise.all([
      fetch(`/api/global/overview?refresh=${force}`),
      fetch(`/api/global/news?refresh=${force}`)
    ]);

    globalOverviewData = await overviewRes.json();
    globalNewsData = await newsRes.json();

    renderGlobalBarometer();
    renderGlobalMarketGrid();
    renderTransmissionGrid();
    renderGlobalNewsStream();

    if (force) showToast('Global market cues & news refreshed!', 'success');
  } catch (err) {
    showToast('Failed to load global market data: ' + err.message, 'error');
  } finally {
    isGlobalLoading = false;
    if (btn) btn.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i> Refresh Global News';
  }
}

const refreshGlobalBtn = document.getElementById('btnRefreshGlobalNews');
if (refreshGlobalBtn) {
  refreshGlobalBtn.addEventListener('click', () => loadGlobalRadarData(true));
}

function renderGlobalBarometer() {
  const container = document.getElementById('globalBarometerBanner');
  if (!globalOverviewData) return;

  const g = globalOverviewData;
  let verdictClass = 'neutral';
  let icon = 'fa-scale-balanced';
  if (g.globalSentiment === 'bullish') {
    verdictClass = 'bullish';
    icon = 'fa-rocket';
  } else if (g.globalSentiment === 'bearish') {
    verdictClass = 'bearish';
    icon = 'fa-triangle-exclamation';
  }

  container.innerHTML = `
    <div class="barometer-left">
      <span class="barometer-subtitle">Global Net Sentiment Barometer (Overnight & Pre-Market)</span>
      <div class="barometer-verdict">
        <i class="fa-solid ${icon}" style="color:var(--${verdictClass});"></i>
        <span style="color:var(--${verdictClass});">${g.globalVerdict}</span>
      </div>
    </div>
    <div class="barometer-right">
      <div style="display:flex; flex-direction:column; align-items:flex-end;">
        <span style="font-size:10px; color:var(--text-muted); font-weight:700;">PROJECTED OPENING BIAS FOR NIFTY</span>
        <span class="barometer-gap-pill" style="margin-top:3px; border-color:var(--accent-cyan);">
          <i class="fa-solid fa-bullseye" style="color:var(--accent-cyan); margin-right:4px;"></i> ${g.indianOpeningBias}
        </span>
      </div>
      <button class="btn btn-sm btn-ghost" onclick="loadGlobalRadarData(true)" title="Force Refresh Global Cues">
        <i class="fa-solid fa-arrows-rotate"></i>
      </button>
    </div>
  `;

  // Render Today's Executive Global Summary
  renderGlobalTodaySummary();
}

function renderGlobalTodaySummary() {
  const container = document.getElementById('globalTodaySummaryCard');
  if (!container) return;

  const summary = (globalNewsData && globalNewsData.todayGlobalSummary) || null;
  if (!summary) {
    container.style.display = 'none';
    return;
  }

  container.style.display = 'block';

  const moodText = summary.globalMood || summary.netGlobalMood || '⚪ Mixed Global Cues';
  let moodClass = 'neutral';
  let moodIcon = 'fa-scale-balanced';
  if (moodText.toLowerCase().includes('bullish') || moodText.toLowerCase().includes('risk-on')) {
    moodClass = 'bullish';
    moodIcon = 'fa-arrow-trend-up';
  } else if (moodText.toLowerCase().includes('bearish') || moodText.toLowerCase().includes('risk-off')) {
    moodClass = 'bearish';
    moodIcon = 'fa-arrow-trend-down';
  }

  const dateStr = summary.generatedAt ? new Date(summary.generatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Today';

  container.innerHTML = `
    <div class="executive-summary-header">
      <div class="summary-header-left">
        <i class="fa-solid fa-earth-americas text-accent"></i>
        <span class="summary-title">Today's Global Transmission & Indian Index Impact Summary</span>
        <span class="summary-date-badge">${dateStr}</span>
      </div>
      <span class="idx-sentiment-tag ${moodClass}" style="font-size:11px; padding:3px 8px;">
        <i class="fa-solid ${moodIcon}"></i> ${moodText}
      </span>
    </div>

    <div class="summary-grid-3col">
      <div class="summary-col">
        <div class="summary-col-label"><i class="fa-solid fa-chart-line text-accent"></i> NIFTY 50 Transmission Effect</div>
        <p class="summary-col-text">${summary.niftyImpact || summary.transmissionToNifty || 'Global cues suggest steady opening for NIFTY 50.'}</p>
      </div>
      <div class="summary-col">
        <div class="summary-col-label"><i class="fa-solid fa-building-columns text-bullish"></i> BANK NIFTY & Banking Channels</div>
        <p class="summary-col-text">${summary.bankNiftyImpact || summary.transmissionToBankNifty || 'Banking index to track US 10-year yield stability.'}</p>
      </div>
      <div class="summary-col">
        <div class="summary-col-label"><i class="fa-solid fa-oil-well text-warning"></i> Key Commodities & FII Channels</div>
        <p class="summary-col-text">${summary.keyGlobalDrivers || `Bullish Cues: ${summary.bullishCues ?? 0} | Bearish Cues: ${summary.bearishCues ?? 0}`}</p>
      </div>
    </div>
  `;
}

function renderGlobalMarketGrid() {
  const container = document.getElementById('globalMarketGrid');
  if (!globalOverviewData || !globalOverviewData.items) return;

  const groups = [
    { title: 'US Wall Street Benchmarks', icon: 'fa-flag-usa', items: globalOverviewData.items.filter(i => i.group === 'US Markets') },
    { title: 'Asia-Pacific & GIFT Nifty', icon: 'fa-globe-asia', items: globalOverviewData.items.filter(i => i.group === 'Asia-Pacific') },
    { title: 'Key Macro Barometers for India', icon: 'fa-gauge-high', items: globalOverviewData.items.filter(i => i.group === 'Macro Drivers') }
  ];

  container.innerHTML = groups.map(grp => {
    return `
      <div class="global-group-card">
        <div class="global-group-header">
          <i class="fa-solid ${grp.icon}"></i>
          <span>${grp.title}</span>
        </div>
        <div class="global-tickers-list">
          ${grp.items.map(item => {
            const isBullish = item.change >= 0;
            const arrow = isBullish ? '▲' : '▼';
            const changeClass = isBullish ? 'bullish' : 'bearish';
            const priceStr = item.price ? `${item.unit || ''}${item.price.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : '--';
            const changeStr = item.price ? `${arrow} ${isBullish ? '+' : ''}${item.changePercent.toFixed(2)}%` : '';

            return `
              <div class="global-ticker-row">
                <span class="global-ticker-name">${item.name}</span>
                <span class="global-ticker-val">${priceStr}</span>
                <span class="global-ticker-change ${changeClass}">${changeStr}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }).join('');
}

function renderTransmissionGrid() {
  const container = document.getElementById('transmissionGrid');
  if (!globalNewsData || !globalNewsData.macroImpactMatrix) return;

  container.innerHTML = globalNewsData.macroImpactMatrix.map(m => {
    return `
      <div class="transmission-card">
        <span class="transmission-driver"><i class="fa-solid fa-arrow-right-arrow-left" style="color:var(--accent-cyan);"></i> ${m.driver}</span>
        <p class="transmission-desc">${m.transmission}</p>
        <span class="transmission-sectors"><i class="fa-solid fa-tags"></i> Heavily Impacts: ${m.affectedSectors}</span>
      </div>
    `;
  }).join('');
}

function renderGlobalNewsStream() {
  const listEl = document.getElementById('globalNewsList');
  if (!globalNewsData || !globalNewsData.articles) return;

  const articles = globalNewsData.articles;
  if (articles.length === 0) {
    listEl.innerHTML = '<div style="text-align:center; padding:30px; color:var(--text-muted);">No global news items available.</div>';
    return;
  }

  listEl.innerHTML = articles.map(a => {
    const pubDate = a.pubDate ? new Date(a.pubDate).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' }) : '';

    return `
      <div class="news-card-item">
        <div class="news-item-top">
          <div class="news-badges">
            <span class="badge-catalyst neutral">${a.category}</span>
            <span class="badge-catalyst ${a.sentiment}">${a.sentiment.toUpperCase()} CUE</span>
          </div>
          <span class="news-time">${pubDate} IST</span>
        </div>
        <a href="${a.link}" target="_blank" rel="noopener noreferrer" class="news-title-link">
          ${a.title} <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:10px; margin-left:4px;"></i>
        </a>
        <div class="global-news-item-impact">
          <b><i class="fa-solid fa-bullseye"></i> Indian Market Transmission:</b> ${a.indianImpact}
        </div>
      </div>
    `;
  }).join('');
}

// Index Selector Buttons
document.querySelectorAll('#indexSelectorTabs .idx-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#indexSelectorTabs .idx-tab-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentActiveIndex = btn.getAttribute('data-index');
    renderActiveIndexAnalysis();
    renderIndexNewsStream();
  });
});

// Session Filter Pills
document.querySelectorAll('#sessionFilterPills .session-pill').forEach(pill => {
  pill.addEventListener('click', () => {
    document.querySelectorAll('#sessionFilterPills .session-pill').forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    currentSessionFilter = pill.getAttribute('data-session');
    renderIndexNewsStream();
  });
});

async function loadIndexRadarData() {
  if (isIndexRadarLoading) return;
  isIndexRadarLoading = true;

  try {
    const res = await fetch('/api/indices/radar');
    const data = await res.json();
    indexRadarData = data;

    renderIndexOverviewCards();
    renderActiveIndexAnalysis();
    renderIndexNewsStream();
  } catch (err) {
    showToast('Failed to load Index Macro Radar: ' + err.message, 'error');
  } finally {
    isIndexRadarLoading = false;
  }
}

function renderIndexOverviewCards() {
  const container = document.getElementById('indexOverviewGrid');
  if (!indexRadarData) return;

  // Render Today's Macro Executive Summary Card
  renderIndexTodaySummary();

  const indicesConfig = [
    { id: 'NIFTY50', quoteId: 'NIFTY50', name: 'NIFTY 50', icon: 'fa-chart-line' },
    { id: 'BANKNIFTY', quoteId: 'BANKNIFTY', name: 'BANK NIFTY', icon: 'fa-building-columns' },
    { id: 'SENSEX', quoteId: 'SENSEX', name: 'BSE SENSEX', icon: 'fa-landmark' }
  ];

  container.innerHTML = indicesConfig.map(cfg => {
    const quote = (indexRadarData.quotes && indexRadarData.quotes[cfg.quoteId]) || {};
    const radar = (indexRadarData.radar && indexRadarData.radar[cfg.id]) || {};
    const analysis = radar.analysis || {};
    const isBullish = (quote.change || 0) >= 0;
    const arrow = isBullish ? '▲' : '▼';
    const changeClass = isBullish ? 'bullish' : 'bearish';
    const isActive = cfg.id === currentActiveIndex;

    const counts = radar.counts || { overnight: 0, live: 0, postMarket: 0 };
    const priceStr = quote.price ? `₹${quote.price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : 'Loading...';
    const changeStr = quote.price ? `${arrow} ${quote.change >= 0 ? '+' : ''}${quote.change.toFixed(2)} (${quote.changePercent.toFixed(2)}%)` : '';

    return `
      <div class="index-card ${isActive ? 'active' : ''}" onclick="selectIndexCard('${cfg.id}')">
        <div class="idx-card-top">
          <span class="idx-title"><i class="fa-solid ${cfg.icon}"></i> ${cfg.name}</span>
          <span class="idx-sentiment-tag ${analysis.sentiment || 'neutral'}">
            ${analysis.sentiment === 'bullish' ? '🟢 Bullish Cues' : analysis.sentiment === 'bearish' ? '🔴 Bearish Drag' : '⚪ Rangebound'}
          </span>
        </div>

        <div class="idx-price-row">
          <span class="idx-cmp">${priceStr}</span>
          ${quote.price ? `<span class="idx-change-badge ${changeClass}">${changeStr}</span>` : ''}
        </div>

        <div class="idx-stats-footer">
          <span>🌙 <b>${counts.overnight}</b> Overnight</span>
          <span>⚡ <b>${counts.live}</b> Live</span>
          <span>🌆 <b>${counts.postMarket}</b> Post</span>
        </div>
      </div>
    `;
  }).join('');
}

function selectIndexCard(indexId) {
  currentActiveIndex = indexId;
  document.querySelectorAll('#indexSelectorTabs .idx-tab-btn').forEach(btn => {
    if (btn.getAttribute('data-index') === indexId) btn.classList.add('active');
    else btn.classList.remove('active');
  });
  renderIndexOverviewCards();
  renderActiveIndexAnalysis();
  renderIndexNewsStream();
}

function renderIndexTodaySummary() {
  const container = document.getElementById('indexTodaySummaryCard');
  if (!container) return;

  const summary = (indexRadarData && indexRadarData.radar && indexRadarData.radar.todaySummary) || null;
  if (!summary) {
    container.style.display = 'none';
    return;
  }

  container.style.display = 'block';

  let moodClass = 'neutral';
  let moodIcon = 'fa-scale-balanced';
  if (summary.expectedMarketMood && summary.expectedMarketMood.toLowerCase().includes('bullish')) {
    moodClass = 'bullish';
    moodIcon = 'fa-arrow-trend-up';
  } else if (summary.expectedMarketMood && summary.expectedMarketMood.toLowerCase().includes('bearish')) {
    moodClass = 'bearish';
    moodIcon = 'fa-arrow-trend-down';
  }

  const dateStr = summary.generatedAt ? new Date(summary.generatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Today';

  // Format catalysts gracefully if they are objects { title, tag, source } or strings
  const catalystsHtml = (summary.topCatalysts || []).map(cat => {
    if (typeof cat === 'object' && cat !== null) {
      const tagBadge = cat.tag ? `<span class="badge-catalyst ${cat.sentiment || 'neutral'}" style="margin-right:6px; font-size:10px;">${cat.tag}</span>` : '';
      return `<div class="catalyst-flow-item"><i class="fa-solid fa-angles-right text-accent"></i> ${tagBadge}${cat.title || ''}</div>`;
    }
    return `<div class="catalyst-flow-item"><i class="fa-solid fa-angles-right text-accent"></i> ${cat}</div>`;
  }).join('');

  container.innerHTML = `
    <div class="executive-summary-header">
      <div class="summary-header-left">
        <i class="fa-solid fa-brain text-accent"></i>
        <span class="summary-title">Today's Executive Index Analysis & Price Impact</span>
        <span class="summary-date-badge">${dateStr}</span>
      </div>
      <span class="idx-sentiment-tag ${moodClass}" style="font-size:11px; padding:3px 8px;">
        <i class="fa-solid ${moodIcon}"></i> ${summary.expectedMarketMood}
      </span>
    </div>

    <div class="today-catalysts-container">
      <div style="font-size:11px; color:var(--text-muted); font-weight:700; margin-bottom:6px; text-transform:uppercase; letter-spacing:0.5px;">
        <i class="fa-solid fa-fire text-warning"></i> Top Day Catalysts:
      </div>
      <div class="catalyst-items-flow">
        ${catalystsHtml || '<div style="color:var(--text-muted); font-size:11px;">No high-impact macro shocks detected. Normal technical trading session.</div>'}
      </div>
    </div>

    <div class="summary-grid-3col">
      <div class="summary-col">
        <div class="summary-col-label"><i class="fa-solid fa-chart-line text-accent"></i> NIFTY 50 Impact</div>
        <p class="summary-col-text">${summary.niftyMovement || '--'}</p>
      </div>
      <div class="summary-col">
        <div class="summary-col-label"><i class="fa-solid fa-building-columns text-bullish"></i> BANK NIFTY Impact</div>
        <p class="summary-col-text">${summary.bankNiftyMovement || '--'}</p>
      </div>
      <div class="summary-col">
        <div class="summary-col-label"><i class="fa-solid fa-landmark text-accent"></i> BSE SENSEX Impact</div>
        <p class="summary-col-text">${summary.sensexMovement || '--'}</p>
      </div>
    </div>
  `;
}

function renderActiveIndexAnalysis() {
  const container = document.getElementById('indexAnalysisCard');
  if (!indexRadarData || !indexRadarData.radar) return;

  const activeRadar = indexRadarData.radar[currentActiveIndex];
  if (!activeRadar) return;

  const analysis = activeRadar.analysis || {};
  const quote = (indexRadarData.quotes && indexRadarData.quotes[currentActiveIndex]) || {};

  container.innerHTML = `
    <div class="idx-analysis-header">
      <div class="idx-analysis-title">
        <i class="fa-solid fa-compass" style="color:var(--accent-cyan);"></i>
        <span>${activeRadar.indexName} - Price Movement & Catalyst Impact</span>
      </div>
      <span class="idx-sentiment-tag ${analysis.sentiment || 'neutral'}" style="font-size:12px; padding:4px 10px;">
        ${analysis.overallDirection || 'Consolidating'}
      </span>
    </div>

    <div class="idx-analysis-grid">
      <div class="idx-analysis-block">
        <span class="idx-block-label"><i class="fa-solid fa-bolt"></i> Expected Opening Gap & Momentum</span>
        <p class="idx-block-content" style="font-weight:700; color:var(--text-primary); font-size:14px;">
          ${analysis.expectedGap || 'In-Line Opening Expected'}
        </p>
        <p class="idx-block-content" style="color:var(--text-secondary); margin-top:4px;">
          ${analysis.priceMovementAnalysis || 'Price action will respect intraday pivot zones.'}
        </p>
      </div>

      <div class="idx-analysis-block">
        <span class="idx-block-label"><i class="fa-solid fa-weight-hanging"></i> Heavyweights & Sector Pull/Push</span>
        <p class="idx-block-content">
          ${analysis.heavyweightMovers || 'Key heavyweights are consolidating inside previous session range.'}
        </p>
      </div>
    </div>

    <div class="idx-tactical-banner">
      <b><i class="fa-solid fa-chess-knight"></i> Tactical Trade Game Plan for ${activeRadar.indexName}:</b><br>
      ${analysis.tacticalStrategy || 'Stick strictly to opening 15-minute range breakout rules.'}
    </div>
  `;
}

function renderIndexNewsStream() {
  const listEl = document.getElementById('indexNewsList');
  const titleEl = document.getElementById('indexStreamTitle');
  const countEl = document.getElementById('indexStreamCount');

  if (!indexRadarData || !indexRadarData.radar) return;
  const activeRadar = indexRadarData.radar[currentActiveIndex];
  if (!activeRadar) return;

  titleEl.textContent = `News Catalysts Affecting ${activeRadar.indexName}`;

  let articles = activeRadar.articles || [];
  if (currentSessionFilter !== 'all') {
    articles = articles.filter(a => a.session === currentSessionFilter);
  }

  countEl.textContent = `${articles.length} Articles (${currentSessionFilter.toUpperCase()})`;

  if (articles.length === 0) {
    listEl.innerHTML = `
      <div style="text-align:center; padding:30px; color:var(--text-muted); background:var(--bg-card); border-radius:var(--radius-md);">
        No specific news headlines recorded in the ${currentSessionFilter.replace('_', ' ').toUpperCase()} session for ${activeRadar.indexName}.
      </div>
    `;
    return;
  }

  listEl.innerHTML = articles.map(article => {
    const pubDate = article.pubDate ? new Date(article.pubDate).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' }) : '';

    let sessionLabel = 'OVERNIGHT';
    if (article.session === 'live') sessionLabel = 'LIVE MARKET';
    if (article.session === 'post_market') sessionLabel = 'POST-MARKET';

    return `
      <div class="news-card-item">
        <div class="news-item-top">
          <div class="news-badges">
            <span class="badge-session-tag ${article.session}"><i class="fa-solid ${article.session === 'live' ? 'fa-bolt' : article.session === 'overnight' ? 'fa-moon' : 'fa-sun'}"></i> ${sessionLabel}</span>
            <span class="badge-catalyst ${article.sentiment}">${article.tag}</span>
            ${article.impact === 'high' ? `<span class="badge-catalyst" style="background:rgba(0, 229, 255, 0.15); color:var(--accent-cyan);"><i class="fa-solid fa-fire"></i> HIGH IMPACT</span>` : ''}
          </div>
          <span class="news-time">${pubDate} IST</span>
        </div>
        <a href="${article.link}" target="_blank" rel="noopener noreferrer" class="news-title-link">
          ${article.title} <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:10px; margin-left:4px;"></i>
        </a>
        <span class="news-source">Source: <b>${article.source}</b></span>
      </div>
    `;
  }).join('');
}

// Update Session Tag in Terminal Header
function updateMarketSessionTag() {
  const now = new Date();
  const istDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const hours = istDate.getHours();
  const minutes = istDate.getMinutes();
  const totalMins = hours * 60 + minutes;
  const day = istDate.getDay();

  const tagEl = document.getElementById('currentSessionTag');
  if (!tagEl) return;

  if (day === 0 || day === 6) {
    tagEl.innerHTML = '<i class="fa-solid fa-moon text-warning"></i> Weekend Overnight Mode';
  } else if (totalMins >= 540 && totalMins < 555) {
    tagEl.innerHTML = '<i class="fa-solid fa-bell text-warning"></i> 09:00 - 09:15 AM Pre-Open Discovery';
  } else if (totalMins >= 555 && totalMins <= 930) {
    tagEl.innerHTML = '<i class="fa-solid fa-bolt text-bullish"></i> Live Market Session (09:15 - 15:30 IST)';
  } else if (totalMins > 930 && totalMins <= 1170) {
    tagEl.innerHTML = '<i class="fa-solid fa-sun text-accent"></i> Post-Market Wrap (FII/DII Cash Flow)';
  } else {
    tagEl.innerHTML = '<i class="fa-solid fa-moon text-warning"></i> Overnight Pre-Market Phase';
  }
}

function updateThemeIcon(theme) {
  const icon = document.getElementById('themeIcon');
  if (!icon) return;
  if (theme === 'dark') {
    icon.className = 'fa-solid fa-sun';
    if (icon.style) icon.style.color = '#f59e0b';
  } else {
    icon.className = 'fa-solid fa-moon';
    if (icon.style) icon.style.color = 'var(--text-secondary)';
  }
}

// Theme Toggle (Light / Dark Mode)
function initTheme() {
  const savedTheme = localStorage.getItem('nsr_theme') || 'light';
  document.documentElement.setAttribute('data-theme', savedTheme);
  updateThemeIcon(savedTheme);

  const btnToggle = document.getElementById('btnThemeToggle');
  if (btnToggle) {
    btnToggle.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'light';
      const next = current === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('nsr_theme', next);
      updateThemeIcon(next);
      
      // Re-render chart instances with updated colors
      if (currentWatchlist && currentWatchlist.stocks) {
        currentWatchlist.stocks.forEach(stock => {
          renderLightweightCandlestickChart(stock);
        });
      }
    });
  }
}

// =================== 6-PILLAR INSTITUTIONAL JAVASCRIPT ENGINE ===================

// Pillar 3: Smart Money & Volume Footprint Loader
async function loadSmartMoneyBadges(symbol, exchange) {
  const container = document.getElementById(`smart-badges-${symbol}`);
  if (!container) return;

  if (smartAnalysisCache[symbol]) {
    renderSmartBadgesHtml(container, smartAnalysisCache[symbol]);
    return;
  }

  try {
    const res = await fetch(`/api/stocks/${encodeURIComponent(symbol)}/smart-analysis?exchange=${encodeURIComponent(exchange || 'NSE')}`);
    if (!res.ok) return;
    const data = await res.json();
    smartAnalysisCache[symbol] = data;
    renderSmartBadgesHtml(container, data);
  } catch (err) {
    // silent catch
  }
}

function renderSmartBadgesHtml(container, data) {
  const rs = data.relativeStrength || {};
  const sm = data.smartMoney || {};

  const rsPillClass = rs.rsScore >= 80 ? 'rs-leader' : 'rs-normal';
  const rsText = `RS ${rs.rsScore || '--'} (${rs.isLeader ? 'Leader 🚀' : 'Contender ⭐'})`;

  container.innerHTML = `
    <div class="smart-footprint-card-box" onclick="inspectSmartMoneyFootprint('${data.symbol}', 'NSE')" title="Click for Institutional Footprint & VCP Diagnostic Deep Dive">
      <div class="smart-footprint-header">
        <span class="sf-title"><i class="fa-solid fa-fingerprint" style="color:var(--accent-cyan);"></i> Pillar 3: Smart Money & Footprint</span>
        <span class="smart-pill ${rsPillClass}"><i class="fa-solid fa-gauge-high"></i> ${rsText}</span>
      </div>
      <div class="smart-footprint-metrics">
        <span style="color:${sm.volumeColor || 'var(--text-primary)'}; font-weight:800;">
          <i class="fa-solid fa-chart-simple"></i> ${sm.volumeBadge || 'Normal Volume'}
        </span>
        <span style="color:var(--text-muted);">•</span>
        <span style="color:var(--text-secondary);">
          ADV: <b>${sm.adv20 ? (sm.adv20 / 100000).toFixed(1) + 'L' : '--'}</b>
        </span>
        <span style="color:var(--text-muted);">•</span>
        <span style="color:${sm.isTightBase ? 'var(--warning)' : 'var(--text-secondary)'}; font-weight:700;">
          <i class="fa-solid fa-compress"></i> ${sm.vcpStatus || 'Consolidation'}
        </span>
      </div>
    </div>
  `;
}

async function inspectSmartMoneyFootprint(symbol, exchange = 'NSE') {
  const modal = document.getElementById('smartMoneyModal');
  const titleSymbol = document.getElementById('smartMoneySymbol');
  const body = document.getElementById('smartMoneyModalBody');
  if (!modal || !body) return;

  if (titleSymbol) titleSymbol.textContent = symbol;
  modal.classList.add('active');

  body.innerHTML = `
    <div style="text-align:center; padding:40px; color:var(--text-muted);">
      <i class="fa-solid fa-spinner fa-spin fa-2x"></i>
      <p style="margin-top:10px;">Compiling institutional volume multiple, VCP base contraction, and relative strength...</p>
    </div>
  `;

  try {
    let data = smartAnalysisCache[symbol];
    if (!data) {
      const res = await fetch(`/api/stocks/${encodeURIComponent(symbol)}/smart-analysis?exchange=${encodeURIComponent(exchange)}`);
      data = await res.json();
      smartAnalysisCache[symbol] = data;
    }

    const sm = data.smartMoney || {};
    const rs = data.relativeStrength || {};
    const volPct = Math.min(250, Math.round((sm.volumeMultiple || 1.0) * 100));

    body.innerHTML = `
      <div class="smart-modal-grid">
        <!-- Card 1: Volume vs 20-Day ADV -->
        <div class="sm-card">
          <span class="sm-card-title"><i class="fa-solid fa-chart-simple" style="color:var(--bullish);"></i> 1. Volume vs 20-Day ADV</span>
          <span class="sm-card-val" style="color:${sm.volumeColor || 'var(--text-primary)'};">${sm.volumeMultiple || 1.0}x ADV</span>
          <div class="sm-progress-bar-bg">
            <div class="sm-progress-bar-fill" style="width:${Math.min(100, Math.round((volPct / 2.5)))}%; background-color:${sm.volumeColor || 'var(--accent-cyan)'};"></div>
          </div>
          <div style="font-size:12px; color:var(--text-secondary); line-height:1.6;">
            Latest Daily Volume: <b>${(sm.latestVolume ? (sm.latestVolume / 100000).toFixed(2) + ' Lakhs' : '--')}</b><br>
            20-Day Avg Daily Volume (ADV): <b>${(sm.adv20 ? (sm.adv20 / 100000).toFixed(2) + ' Lakhs' : '--')}</b><br>
            Pocket Pivot Verdict: <b style="color:${sm.isVolumeSpike ? 'var(--bullish)' : 'var(--text-muted)'};">${sm.isVolumeSpike ? '🔥 Institutional Volume Expansion' : 'Standard Baseline Activity'}</b>
          </div>
        </div>

        <!-- Card 2: Volatility Contraction Pattern (VCP) -->
        <div class="sm-card">
          <span class="sm-card-title"><i class="fa-solid fa-compress" style="color:var(--warning);"></i> 2. VCP Base Contraction Ratio</span>
          <span class="sm-card-val" style="color:${sm.isTightBase ? 'var(--bullish)' : 'var(--text-primary)'};">${sm.contractionRatio || 1.0}</span>
          <div style="font-size:12px; color:var(--text-secondary); line-height:1.6;">
            5-Day Average Daily Range: <b>${sm.rangeLast5 || '--'}%</b><br>
            15-Day Average Daily Range: <b>${sm.rangePrior15 || '--'}%</b><br>
            Coiled Spring Diagnosis: <b style="color:${sm.isTightBase ? 'var(--bullish)' : 'var(--text-primary)'};">${sm.vcpStatus || 'Normal Consolidation'}</b>
          </div>
        </div>

        <!-- Card 3: Relative Strength vs Nifty 50 -->
        <div class="sm-card">
          <span class="sm-card-title"><i class="fa-solid fa-gauge-high" style="color:var(--accent-cyan);"></i> 3. Minervini Relative Strength</span>
          <span class="sm-card-val" style="color:${rs.rsScore >= 80 ? 'var(--bullish)' : 'var(--accent-cyan)'};">RS ${rs.rsScore || '--'}</span>
          <div style="font-size:12px; color:var(--text-secondary); line-height:1.6;">
            Verdict: <b>${rs.ratingText || 'Good Momentum'}</b><br>
            3M Alpha vs Nifty 50: <b style="color:${(rs.alphaSpread3M || 0) >= 0 ? 'var(--bullish)' : 'var(--bearish)'};">${(rs.alphaSpread3M || 0) >= 0 ? '+' : ''}${rs.alphaSpread3M || 0}%</b><br>
            6M Alpha vs Nifty 50: <b style="color:${(rs.alphaSpread6M || 0) >= 0 ? 'var(--bullish)' : 'var(--bearish)'};">${(rs.alphaSpread6M || 0) >= 0 ? '+' : ''}${rs.alphaSpread6M || 0}%</b>
          </div>
        </div>

        <!-- Card 4: Institutional Delivery & Composite Score -->
        <div class="sm-card">
          <span class="sm-card-title"><i class="fa-solid fa-fingerprint" style="color:var(--accent-purple);"></i> 4. Composite Smart Money Score</span>
          <span class="sm-card-val" style="color:var(--accent-cyan);">${sm.smartMoneyScore || 75}<span style="font-size:14px; color:var(--text-muted);">/100</span></span>
          <div style="font-size:12px; color:var(--text-secondary); line-height:1.6;">
            Estimated Delivery %: <b>${sm.estimatedDeliveryPct || 50}%</b><br>
            Institutional Footprint: <b>${sm.smartMoneyScore >= 75 ? 'Institutional Accumulation' : 'Neutral Retail Flow'}</b><br>
            Sector: <b>${rs.sectorId || 'Diversified'}</b>
          </div>
        </div>
      </div>
    `;
  } catch (err) {
    body.innerHTML = `<div style="padding:30px; text-align:center; color:var(--bearish);">Failed to load smart money analysis: ${err.message}</div>`;
  }
}

document.getElementById('btnCloseSmartMoneyModal')?.addEventListener('click', () => {
  document.getElementById('smartMoneyModal')?.classList.remove('active');
});

// Pillar 1: Market Regime Engine
async function loadMarketRegime() {
  try {
    const res = await fetch('/api/market-regime');
    if (!res.ok) return;
    const data = await res.json();
    marketRegimeData = data;

    // Update Quick Bar Banner
    const dot = document.getElementById('regimeLightDot');
    if (dot) {
      dot.className = `regime-light-circle ${data.trafficLight === 'GREEN' ? '' : (data.trafficLight === 'YELLOW' ? 'yellow' : 'red')}`;
    }

    const titleEl = document.getElementById('regimeTitle');
    if (titleEl) titleEl.textContent = `${data.title} (${data.score}/100)`;

    const subEl = document.getElementById('regimeSubtitle');
    if (subEl) subEl.textContent = data.tradingRule;

    const sizingVal = document.getElementById('regimeSizingVal');
    if (sizingVal) sizingVal.textContent = `${data.recommendedSizingPct}% Size`;

    const niftyVal = document.getElementById('regimeNiftyVal');
    if (niftyVal && data.nifty) {
      niftyVal.textContent = `₹${data.nifty.cmp ? data.nifty.cmp.toLocaleString('en-IN') : '--'} (${data.nifty.status})`;
    }

    const vixVal = document.getElementById('regimeVixVal');
    if (vixVal) vixVal.textContent = `${data.vix || '--'}`;

    // Render Deep Dive View if active
    renderRegimeDiagnosticView(data);
  } catch (err) {
    console.warn('Failed to load market regime:', err);
  }
}

function renderRegimeDiagnosticView(data) {
  const diagCard = document.getElementById('regimeDiagnosticCard');
  const metricsGrid = document.getElementById('regimeMetricsGrid');
  if (!diagCard || !metricsGrid) return;

  const scoreColor = data.score >= 70 ? 'var(--bullish)' : (data.score < 40 ? 'var(--bearish)' : 'var(--warning)');

  diagCard.innerHTML = `
    <div class="regime-score-gauge">
      <div>
        <div style="font-size:12px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Composite Market Regime Score</div>
        <div style="font-size:20px; font-weight:900; color:var(--text-primary); margin-top:4px;">${data.title}</div>
      </div>
      <div class="regime-score-circle" style="color:${scoreColor};">${data.score}<span style="font-size:18px; color:var(--text-muted);">/100</span></div>
    </div>

    <div class="regime-rules-box">
      <b><i class="fa-solid fa-shield-halved"></i> Institutional Sizing Mandate:</b><br>
      ${data.tradingRule}
      <div style="margin-top:8px; font-size:12px; color:var(--text-secondary);">
        Recommended Sizing: <b style="color:${scoreColor};">${data.recommendedSizingPct}% of standard position size</b>.
      </div>
    </div>

    <div style="margin-top:16px;">
      <div style="font-size:12px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-bottom:10px;">Macro Signal Diagnostics:</div>
      <div style="display:flex; flex-direction:column; gap:8px;">
        ${(data.signals || []).map(s => `
          <div style="display:flex; justify-content:space-between; align-items:center; background:var(--bg-subtle); padding:8px 12px; border-radius:var(--radius-sm); font-size:12px;">
            <span style="font-weight:700; color:var(--text-primary);">${s.label}</span>
            <span style="color:var(--text-secondary); font-size:11px;">${s.desc}</span>
          </div>
        `).join('')}
      </div>
    </div>
  `;

  metricsGrid.innerHTML = `
    <div class="r-metric-card">
      <span class="r-title"><i class="fa-solid fa-chart-line"></i> NIFTY 50 BENCHMARK</span>
      <span class="r-val">₹${data.nifty?.cmp ? data.nifty.cmp.toLocaleString('en-IN') : '--'}</span>
      <span class="r-sub">20 EMA: ₹${data.nifty?.ema20?.toLocaleString('en-IN') || '--'} | 50 EMA: ₹${data.nifty?.ema50?.toLocaleString('en-IN') || '--'}</span>
    </div>
    <div class="r-metric-card">
      <span class="r-title"><i class="fa-solid fa-building-columns"></i> BANK NIFTY TREND</span>
      <span class="r-val">₹${data.bankNifty?.cmp ? data.bankNifty.cmp.toLocaleString('en-IN') : '--'}</span>
      <span class="r-sub">20 EMA: ₹${data.bankNifty?.ema20?.toLocaleString('en-IN') || '--'} (${data.bankNifty?.status || 'Neutral'})</span>
    </div>
    <div class="r-metric-card">
      <span class="r-title"><i class="fa-solid fa-temperature-half"></i> INDIA VIX (FEAR INDEX)</span>
      <span class="r-val" style="color:${data.vix > 17 ? 'var(--bearish)' : 'var(--bullish)'};">${data.vix || '13.8'}</span>
      <span class="r-sub">${data.vix < 15 ? 'Low Volatility / Steady Breakout Trend' : 'Elevated Volatility / Wide Swings'}</span>
    </div>
    <div class="r-metric-card">
      <span class="r-title"><i class="fa-solid fa-money-bill-transfer"></i> INSTITUTIONAL FLOWS (FII / DII)</span>
      <span class="r-val" style="font-size:16px;">${data.fiiDii?.posture || 'Domestic Support'}</span>
      <span class="r-sub">FII Net: ₹${data.fiiDii?.fiiNetCashCr || -450} Cr | DII Net: +₹${data.fiiDii?.diiNetCashCr || 1280} Cr</span>
    </div>
  `;
}

// Pillar 2: Sector Rotation Engine
async function loadSectorRotation() {
  try {
    const res = await fetch('/api/sectors');
    if (!res.ok) return;
    const data = await res.json();
    sectorRankingsData = data.sectors || [];
    renderSectorRotationView(sectorRankingsData);
  } catch (err) {
    console.warn('Failed to load sector rankings:', err);
  }
}

function renderSectorRotationView(sectors) {
  const container = document.getElementById('sectorCardsGrid');
  if (!container) return;

  if (!sectors || sectors.length === 0) {
    container.innerHTML = '<div style="padding:20px; color:var(--text-muted);">Loading sector momentum data...</div>';
    return;
  }

  container.innerHTML = sectors.map(sec => {
    const isLeading = sec.status === 'LEADING';
    const isLagging = sec.status === 'LAGGING';
    const badgeClass = isLeading ? 'leading' : (isLagging ? 'lagging' : 'neutral');
    const badgeText = isLeading ? `#${sec.rank} LEADING 🔥` : (isLagging ? `#${sec.rank} LAGGING ⚠️` : `#${sec.rank} IN-LINE`);

    const c1d = (sec.change1d || 0) >= 0 ? `+${sec.change1d}%` : `${sec.change1d}%`;
    const c1w = (sec.change1w || 0) >= 0 ? `+${sec.change1w}%` : `${sec.change1w}%`;
    const c1m = (sec.change1m || 0) >= 0 ? `+${sec.change1m}%` : `${sec.change1m}%`;

    return `
      <div class="sector-tile ${isLeading ? 'leading' : (isLagging ? 'lagging' : '')}">
        <div class="sector-tile-top">
          <span class="sector-name">${sec.name}</span>
          <span class="sector-rank-badge ${badgeClass}">${badgeText}</span>
        </div>
        <div style="font-size:11px; color:var(--text-muted);">${sec.category || 'Sector'}</div>
        <div class="sector-returns-row" style="margin-top:6px;">
          <span>1D: <b style="color:${sec.change1d >= 0 ? 'var(--bullish)' : 'var(--bearish)'};">${c1d}</b></span>
          <span>1W: <b style="color:${sec.change1w >= 0 ? 'var(--bullish)' : 'var(--bearish)'};">${c1w}</b></span>
          <span>1M: <b style="color:${sec.change1m >= 0 ? 'var(--bullish)' : 'var(--bearish)'};">${c1m}</b></span>
        </div>
      </div>
    `;
  }).join('');
}

// Pillar 5: Trade Journal & Expectancy Engine
async function loadJournalTrades() {
  try {
    const res = await fetch('/api/journal');
    if (!res.ok) return;
    const data = await res.json();
    journalTrades = data.trades || [];
    renderJournalTable();
  } catch (err) {
    console.warn('Failed to load journal trades:', err);
  }
}

async function loadJournalAnalytics() {
  try {
    const res = await fetch('/api/journal/analytics');
    if (!res.ok) return;
    const data = await res.json();
    const a = data.analytics || {};

    const winRateEl = document.getElementById('jStatWinRate');
    if (winRateEl) winRateEl.textContent = `${a.winRatePct || 0}%`;

    const countEl = document.getElementById('jStatWinLossCount');
    if (countEl) {
      const wins = (journalTrades || []).filter(t => t.pnl > 0).length;
      const losses = (journalTrades || []).filter(t => t.pnl < 0).length;
      countEl.textContent = `${wins} Wins / ${losses} Losses`;
    }

    const pfEl = document.getElementById('jStatProfitFactor');
    if (pfEl) pfEl.textContent = `${a.profitFactor || 0}`;

    const expEl = document.getElementById('jStatExpectancy');
    if (expEl) {
      const isPos = (a.expectancyR || 0) >= 0;
      expEl.textContent = `${isPos ? '+' : ''}${a.expectancyR || 0} R`;
      expEl.className = `j-stat-val ${isPos ? 'text-bullish' : 'text-bearish'}`;
    }

    const totalREl = document.getElementById('jStatTotalR');
    if (totalREl) {
      const isPos = (a.totalRealizedR || 0) >= 0;
      totalREl.textContent = `${isPos ? '+' : ''}${a.totalRealizedR || 0} R`;
      totalREl.className = `j-stat-val ${isPos ? 'text-bullish' : 'text-bearish'}`;
    }

    const avgREl = document.getElementById('jStatAvgR');
    if (avgREl) avgREl.textContent = `Avg Win: +${a.avgWinR || 0}R | Avg Loss: -${a.avgLossR || 0}R`;

    const pnlEl = document.getElementById('jStatTotalPnL');
    if (pnlEl) {
      const isPos = (a.totalRealizedPnL || 0) >= 0;
      pnlEl.textContent = `₹${(a.totalRealizedPnL || 0).toLocaleString('en-IN')}`;
      pnlEl.className = `j-stat-val ${isPos ? 'text-bullish' : 'text-bearish'}`;
    }

    const closedCountEl = document.getElementById('jStatClosedCount');
    if (closedCountEl) closedCountEl.textContent = `${a.closedTradesCount || 0} Closed Positions`;

    // Render Pattern Breakdown
    renderPatternBreakdown(a.patternBreakdown || []);
  } catch (err) {
    console.warn('Failed to load journal analytics:', err);
  }
}

function renderPatternBreakdown(patterns) {
  const container = document.getElementById('patternBreakdownRow');
  if (!container) return;

  if (!patterns || patterns.length === 0) {
    container.innerHTML = '<div style="font-size:12px; color:var(--text-muted);">No closed trades yet to analyze pattern win rates.</div>';
    return;
  }

  container.innerHTML = patterns.map(p => {
    const isProfitable = (p.totalR || 0) >= 0;
    return `
      <div class="pattern-chip">
        <b>${p.pattern}</b>
        <span>(${p.trades} trades)</span>
        <span style="color:${p.winRatePct >= 50 ? 'var(--bullish)' : 'var(--bearish)'}; font-weight:800;">${p.winRatePct}% Win</span>
        <span style="color:${isProfitable ? 'var(--bullish)' : 'var(--bearish)'}; font-weight:800;">${p.totalR >= 0 ? '+' : ''}${p.totalR}R</span>
      </div>
    `;
  }).join('');
}

function filterJournalTrades(status) {
  currentJournalFilter = status;
  const pills = document.querySelectorAll('.filter-pill');
  pills.forEach(p => {
    if (p.getAttribute('data-filter') === status) p.classList.add('active');
    else p.classList.remove('active');
  });
  renderJournalTable();
}

function renderJournalTable() {
  const tbody = document.getElementById('journalTableBody');
  const countTag = document.getElementById('journalCountTag');
  if (!tbody) return;

  let list = journalTrades;
  if (currentJournalFilter !== 'ALL') {
    list = journalTrades.filter(t => t.status === currentJournalFilter);
  }

  if (countTag) countTag.textContent = `Showing ${list.length} of ${journalTrades.length} trades`;

  if (!list || list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:30px; color:var(--text-muted);">No trades match the selected filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map(t => {
    let statusClass = 'open';
    let statusLabel = 'OPEN';
    if (t.status === 'CLOSED_WIN') { statusClass = 'win'; statusLabel = 'WIN ↗'; }
    else if (t.status === 'CLOSED_LOSS') { statusClass = 'loss'; statusLabel = 'LOSS ↘'; }
    else if (t.status === 'CLOSED_BREAKEVEN') { statusClass = 'breakeven'; statusLabel = 'BREAKEVEN'; }

    const dateStr = t.createdAt ? new Date(t.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '--';
    const rMultipleStr = t.status !== 'OPEN' ? `${t.realizedR >= 0 ? '+' : ''}${t.realizedR} R` : `Planned 1:${t.plannedRR}`;
    const pnlStr = t.status !== 'OPEN' ? `₹${(t.pnl || 0).toLocaleString('en-IN')}` : '--';
    const pnlColor = (t.pnl || 0) > 0 ? 'var(--bullish)' : ((t.pnl || 0) < 0 ? 'var(--bearish)' : 'var(--text-muted)');

    return `
      <tr>
        <td>
          <b style="color:var(--text-primary); font-size:14px;">${t.symbol}</b>
          <div style="font-size:11px; color:var(--text-muted);">${t.setupPattern || 'Breakout'} (${t.exchange || 'NSE'})</div>
        </td>
        <td>
          <b>₹${t.entryPrice ? t.entryPrice.toFixed(2) : '--'}</b>
          <div style="font-size:11px; color:var(--text-muted);">${dateStr}</div>
        </td>
        <td style="color:var(--bearish); font-weight:700;">₹${t.stopLoss ? t.stopLoss.toFixed(2) : '--'}</td>
        <td style="color:var(--bullish); font-weight:700;">₹${t.targetPrice ? t.targetPrice.toFixed(2) : '--'}</td>
        <td>
          <b>${(t.quantity || 1).toLocaleString('en-IN')} shares</b>
          <div style="font-size:11px; color:var(--text-muted);">₹${Math.round(t.capitalDeployed || 0).toLocaleString('en-IN')}</div>
        </td>
        <td>
          <b style="color:var(--bearish);">₹${Math.round(t.riskAmount || 0).toLocaleString('en-IN')}</b>
          <div style="font-size:11px; color:var(--text-muted);">${t.plannedRR ? '1:' + t.plannedRR : '--'}</div>
        </td>
        <td>
          <span class="trade-status-badge ${statusClass}">${statusLabel}</span>
        </td>
        <td>
          <b style="color:${pnlColor}; font-size:14px;">${rMultipleStr}</b>
          <div style="font-size:11px; color:${pnlColor}; font-weight:700;">${pnlStr}</div>
        </td>
        <td>
          <div style="display:flex; gap:6px;">
            ${t.status === 'OPEN' ? `
              <button class="btn btn-sm btn-scan" onclick="closeTradePrompt('${t.id}', '${t.symbol}', ${t.entryPrice})" title="Close Position">
                <i class="fa-solid fa-flag-checkered"></i> Close
              </button>
            ` : ''}
            <button class="btn btn-sm btn-ghost delete" onclick="deleteJournalTrade('${t.id}', '${t.symbol}')" title="Delete Trade">
              <i class="fa-solid fa-trash-can"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

// Open Log Trade Modal pre-filled from Stock Card
function openLogTradeForStock(symbol, entryPrice, stopLoss, targetPrice, pattern, exchange) {
  document.getElementById('editTradeId').value = '';
  document.getElementById('logTradeModalTitle').innerHTML = `<i class="fa-solid fa-book-bookmark"></i> Log Trade for ${symbol}`;
  document.getElementById('jInputSymbol').value = symbol;
  document.getElementById('jInputExchange').value = exchange || 'NSE';
  document.getElementById('jInputPattern').value = pattern || 'Breakout';
  document.getElementById('jInputStatus').value = 'OPEN';
  document.getElementById('jInputEntry').value = entryPrice || '';
  document.getElementById('jInputSL').value = stopLoss || '';
  document.getElementById('jInputTarget').value = targetPrice || '';

  // Auto compute shares quantity based on risk
  const riskAmount = (accountCapital || 500000) * ((maxRiskPct || 1.0) / 100);
  const riskPerShare = Math.abs(entryPrice - stopLoss);
  const qty = (riskPerShare > 0) ? Math.floor(riskAmount / riskPerShare) : 100;
  document.getElementById('jInputQty').value = qty;
  document.getElementById('jExitPriceGroup').style.display = 'none';

  updateJournalSizingSummary();
  document.getElementById('logTradeModal').classList.add('active');
}

function updateJournalSizingSummary() {
  const entry = parseFloat(document.getElementById('jInputEntry')?.value) || 0;
  const sl = parseFloat(document.getElementById('jInputSL')?.value) || 0;
  const target = parseFloat(document.getElementById('jInputTarget')?.value) || 0;
  const qty = parseInt(document.getElementById('jInputQty')?.value, 10) || 0;

  const riskPerShare = Math.abs(entry - sl);
  const riskTotal = riskPerShare * qty;
  const capital = entry * qty;
  const rr = riskPerShare > 0 ? (Math.abs(target - entry) / riskPerShare).toFixed(1) : 0;

  const riskEl = document.getElementById('jSummaryRisk');
  const capEl = document.getElementById('jSummaryCapital');
  const rrEl = document.getElementById('jSummaryRR');

  if (riskEl) riskEl.textContent = `₹${Math.round(riskTotal).toLocaleString('en-IN')}`;
  if (capEl) capEl.textContent = `₹${Math.round(capital).toLocaleString('en-IN')}`;
  if (rrEl) rrEl.textContent = `1 : ${rr}`;
}

['jInputEntry', 'jInputSL', 'jInputTarget', 'jInputQty'].forEach(id => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('input', updateJournalSizingSummary);
});

document.getElementById('jInputStatus')?.addEventListener('change', (e) => {
  const exitGroup = document.getElementById('jExitPriceGroup');
  if (exitGroup) {
    if (e.target.value !== 'OPEN') exitGroup.style.display = 'block';
    else exitGroup.style.display = 'none';
  }
});

// Save Trade from Modal
document.getElementById('logTradeForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const tradeId = document.getElementById('editTradeId').value;
  const payload = {
    symbol: document.getElementById('jInputSymbol').value.toUpperCase().trim(),
    exchange: document.getElementById('jInputExchange').value,
    setupPattern: document.getElementById('jInputPattern').value.trim(),
    status: document.getElementById('jInputStatus').value,
    entryPrice: parseFloat(document.getElementById('jInputEntry').value),
    stopLoss: parseFloat(document.getElementById('jInputSL').value),
    targetPrice: parseFloat(document.getElementById('jInputTarget').value),
    quantity: parseInt(document.getElementById('jInputQty').value, 10),
    exitPrice: document.getElementById('jInputExit')?.value ? parseFloat(document.getElementById('jInputExit').value) : null,
    notes: document.getElementById('jInputNotes').value.trim()
  };

  try {
    let res;
    if (tradeId) {
      res = await fetch(`/api/journal/${tradeId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } else {
      res = await fetch('/api/journal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    }

    if (!res.ok) throw new Error('Failed to save trade');
    document.getElementById('logTradeModal').classList.remove('active');
    showToast(`Trade for ${payload.symbol} saved to journal!`, 'success');
    await loadJournalTrades();
    await loadJournalAnalytics();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

async function closeTradePrompt(tradeId, symbol, currentEntry) {
  const exitPriceStr = prompt(`Enter Exit Price for ${symbol} (Entry: ₹${currentEntry}):`);
  if (!exitPriceStr) return;
  const exitPrice = parseFloat(exitPriceStr);
  if (isNaN(exitPrice) || exitPrice <= 0) {
    showToast('Invalid exit price', 'error');
    return;
  }

  try {
    const res = await fetch(`/api/journal/${tradeId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: exitPrice >= currentEntry ? 'CLOSED_WIN' : 'CLOSED_LOSS',
        exitPrice: exitPrice,
        exitDate: new Date().toISOString()
      })
    });
    if (!res.ok) throw new Error('Failed to close trade');
    const data = await res.json();
    const trade = data.trade || {};
    const sign = (trade.pnl || 0) >= 0 ? '+' : '';
    showToast(`Position closed: ${sign}₹${trade.pnl} (${trade.realizedR} R)`, 'success');
    await loadJournalTrades();
    await loadJournalAnalytics();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteJournalTrade(tradeId, symbol) {
  if (!confirm(`Are you sure you want to delete this trade for ${symbol}?`)) return;
  try {
    const res = await fetch(`/api/journal/${tradeId}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Failed to delete trade');
    showToast(`Trade deleted`, 'info');
    await loadJournalTrades();
    await loadJournalAnalytics();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Modal opening / closing helpers
document.getElementById('btnOpenNewTradeModal')?.addEventListener('click', () => {
  document.getElementById('editTradeId').value = '';
  document.getElementById('logTradeForm').reset();
  document.getElementById('logTradeModalTitle').innerHTML = `<i class="fa-solid fa-book-bookmark"></i> Log Trade in Journal`;
  document.getElementById('jExitPriceGroup').style.display = 'none';
  document.getElementById('logTradeModal').classList.add('active');
});

document.getElementById('btnCloseLogTradeModal')?.addEventListener('click', () => {
  document.getElementById('logTradeModal').classList.remove('active');
});

document.getElementById('btnCancelLogTrade')?.addEventListener('click', () => {
  document.getElementById('logTradeModal').classList.remove('active');
});

document.getElementById('btnRefreshRegime')?.addEventListener('click', () => {
  showToast('Refreshing Market Regime & Sectors...', 'info');
  loadMarketRegime();
  loadSectorRotation();
});

document.getElementById('btnRefreshJournal')?.addEventListener('click', () => {
  showToast('Refreshing Trade Journal...', 'info');
  loadJournalTrades();
  loadJournalAnalytics();
});

// ============================================================
// PILLAR 3: SMART MONEY SWING RADAR & BACKTESTED PICKS
// ============================================================
window.swingPicksData = [];
window.allSwingCandidates = [];
window.activeSwingFilter = 'ALL';

async function loadSwingPicks(force = false) {
  const grid = document.getElementById('swingCardsGrid');
  const countBadge = document.getElementById('swingPicksCountBadge');
  const syncBadge = document.getElementById('swingDailySyncBadge');
  const refreshBtn = document.getElementById('btnRefreshSwingPicks');
  if (!grid) return;

  if (refreshBtn) {
    refreshBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Scanning Live Daily Candles...`;
    refreshBtn.disabled = true;
  }

  if (window.swingPicksData.length === 0) {
    grid.innerHTML = `
      <div class="placeholder-shimmer" style="height:340px; border-radius:var(--radius-md);"></div>
      <div class="placeholder-shimmer" style="height:340px; border-radius:var(--radius-md);"></div>
    `;
  }

  try {
    const url = force ? '/api/swing-picks?force=true' : '/api/swing-picks';
    const res = await fetch(url);
    const data = await res.json();
    window.swingPicksData = data.picks || [];
    window.allSwingCandidates = data.allCandidates || [];

    if (countBadge) {
      countBadge.textContent = `${data.totalPicks || window.swingPicksData.length} Actively Forming Bases (${data.readyCount || 0} On-Deck)`;
    }

    if (syncBadge && data.lastDailyScanAt) {
      const scanDate = new Date(data.lastDailyScanAt);
      const timeStr = scanDate.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
      syncBadge.innerHTML = `<i class="fa-solid fa-check-circle" style="color:#10b981;"></i> Synced: ${timeStr} IST • Auto-Daily at 08:30 AM`;
    }

    renderSwingCards();

    if (force) {
      showToast(`✅ Live scan completed: ${window.swingPicksData.length} stocks actively forming bases!`, 'success');
    }
  } catch (err) {
    console.error('[SwingRadar] Failed to load swing recommendations:', err);
    grid.innerHTML = `
      <div style="grid-column:1/-1; text-align:center; padding:40px; color:var(--bearish);">
        <i class="fa-solid fa-triangle-exclamation fa-2x"></i>
        <p style="margin-top:10px; font-weight:700;">Could not load swing recommendations: ${err.message}</p>
        <button class="btn btn-secondary" onclick="loadSwingPicks(true)" style="margin-top:12px;">Try Again</button>
      </div>
    `;
  } finally {
    if (refreshBtn) {
      refreshBtn.innerHTML = `<i class="fa-solid fa-bolt"></i> Run Live AI Scan Now`;
      refreshBtn.disabled = false;
    }
  }
}

function filterSwingPicks(filterType) {
  window.activeSwingFilter = filterType;
  const pills = document.querySelectorAll('#swingPatternFilterRow .filter-pill');
  pills.forEach(p => {
    if (p.getAttribute('data-filter') === filterType) {
      p.classList.add('active');
    } else {
      p.classList.remove('active');
    }
  });
  renderSwingCards();
}

function renderSwingCards() {
  const grid = document.getElementById('swingCardsGrid');
  const countTag = document.getElementById('swingFilterCountTag');
  if (!grid) return;

  let filtered = [];
  if (window.activeSwingFilter === 'ALL') {
    filtered = window.swingPicksData;
  } else if (window.activeSwingFilter === 'READY_ON_DECK') {
    filtered = window.swingPicksData.filter(p => p.setupState === 'READY_ON_DECK');
  } else if (window.activeSwingFilter === 'FORMING_VCP_COIL') {
    filtered = window.swingPicksData.filter(p => p.setupState === 'FORMING_VCP_COIL');
  } else if (window.activeSwingFilter === 'ALREADY_FORMED_EXTENDED') {
    filtered = window.allSwingCandidates.filter(p => p.setupState === 'ALREADY_FORMED_EXTENDED');
  } else {
    filtered = window.swingPicksData.filter(p => p.patternType === window.activeSwingFilter);
  }

  if (countTag) {
    if (window.activeSwingFilter === 'ALREADY_FORMED_EXTENDED') {
      countTag.textContent = `Showing ${filtered.length} extended setups (Avoid chasing)`;
    } else {
      countTag.textContent = `Showing ${filtered.length} of ${window.swingPicksData.length} forming setups`;
    }
  }

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div style="grid-column:1/-1; text-align:center; padding:50px; background:var(--bg-card); border:1px dashed var(--border-color); border-radius:var(--radius-md);">
        <i class="fa-solid fa-filter fa-2x" style="color:var(--text-muted);"></i>
        <h4 style="margin:12px 0 4px 0; color:var(--text-primary);">No setups currently match this filter</h4>
        <p style="font-size:12px; color:var(--text-secondary);">Currently monitoring live daily candles for base contraction.</p>
        <button class="btn btn-secondary" onclick="filterSwingPicks('ALL')" style="margin-top:12px;">View All Forming Setups</button>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map(pick => {
    // State Badge
    let stateBadgeClass = 'state-coiling';
    let stateBadgeText = '🎯 COILING IN BASE';
    if (pick.setupState === 'READY_ON_DECK') {
      stateBadgeClass = 'state-ready';
      stateBadgeText = '⚡ STAGE 2: READY ON-DECK (0-1.8% from Pivot)';
    } else if (pick.setupState === 'FORMING_VCP_COIL') {
      stateBadgeClass = 'state-coiling';
      stateBadgeText = '🎯 STAGE 1: COILING IN BASE (1.8-5.5% from Pivot)';
    } else if (pick.setupState === 'ALREADY_FORMED_EXTENDED') {
      stateBadgeClass = 'state-triggered';
      stateBadgeText = '⚠️ EXTENDED / ALREADY BROKE OUT';
    }

    const chgClass = (pick.changePercent >= 0) ? 'text-bullish' : 'text-bearish';
    const chgPrefix = (pick.changePercent >= 0) ? '+' : '';

    return `
      <div class="swing-card">
        <!-- Header: Identity & Current Quote -->
        <div class="swing-card-header">
          <div class="swing-stock-ident">
            <div class="swing-sym-title">
              <span class="swing-sym-name">${escapeHtml(pick.symbol)}</span>
              <span class="swing-sector-badge">${escapeHtml(pick.sector)}</span>
              <span class="swing-state-badge ${stateBadgeClass}">${stateBadgeText}</span>
            </div>
            <div class="swing-co-name">${escapeHtml(pick.name)} • ${escapeHtml(pick.industry)}</div>
            <!-- Institutional Interlock Strip -->
            <div class="swing-interlock-strip">
              <span class="interlock-chip regime-chip" style="color:${pick.regimeDirective?.regimeBadgeColor || '#10b981'};">
                <i class="fa-solid fa-traffic-light"></i> ${escapeHtml(pick.regimeDirective?.sizingApproval || '100% Size Approved')}
              </span>
              <span class="interlock-chip sector-chip">
                <i class="fa-solid fa-arrows-spin"></i> Sector: ${escapeHtml(pick.sectorRank || 'Leading Momentum')}
              </span>
              <span class="interlock-chip tcount-chip">
                <i class="fa-solid fa-layer-group"></i> ${escapeHtml(pick.tCount || 'VCP Contraction')}
              </span>
            </div>
          </div>
          <div class="swing-price-col">
            <span class="swing-cur-price">₹${Number(pick.currentPrice || 0).toFixed(2)}</span>
            <span class="swing-cur-chg ${chgClass}">${chgPrefix}${Number(pick.changePercent || 0).toFixed(2)}%</span>
            <span style="font-size:11px; color:var(--text-muted); font-family:var(--font-mono); margin-top:2px;">
              ${pick.distanceToEntry >= 0 ? `-${pick.distanceToEntry}% to Pivot` : `+${Math.abs(pick.distanceToEntry)}% past Pivot`}
            </span>
          </div>
        </div>

        <!-- Pillar 3 Footprint Tags Strip -->
        <div class="swing-p3-strip">
          <span class="p3-chip highlight">
            <i class="fa-solid fa-chart-simple"></i> ADV: ${(pick.pillar3.adv20 || 0).toLocaleString()}
          </span>
          <span class="p3-chip highlight" style="color:${pick.pillar3.volumeColor || '#00e5ff'};">
            <i class="fa-solid fa-bolt"></i> ${escapeHtml(pick.pillar3.volumeBadge || 'Normal Volume')}
          </span>
          <span class="p3-chip vcp">
            <i class="fa-solid fa-bullseye"></i> VCP Ratio: ${pick.pillar3.contractionRatio}x (${pick.pillar3.isTightBase ? 'Tight Base' : 'Coiling'})
          </span>
          <span class="p3-chip rs">
            <i class="fa-solid fa-arrow-trend-up"></i> RS: ${pick.pillar3.rsRating}/99 (${escapeHtml(pick.pillar3.rsRatingText || 'Leader')})
          </span>
          <span class="p3-chip">
            <i class="fa-solid fa-shield-halved"></i> Smart Money: ${pick.pillar3.smartMoneyScore}/100
          </span>
        </div>

        <!-- Execution Levels Table -->
        <div class="swing-levels-box">
          <div class="swing-levels-grid">
            <div class="level-cell buy-cell">
              <span class="level-tag" style="color:var(--accent-blue);">WHERE TO BUY</span>
              <span class="level-val" style="color:var(--accent-blue);">₹${Number(pick.entryPrice).toFixed(2)}</span>
              <span class="level-hint">Dynamic Base Pivot</span>
            </div>
            <div class="level-cell sl-cell">
              <span class="level-tag" style="color:var(--bearish);">MAX STOP LOSS</span>
              <span class="level-val" style="color:var(--bearish);">₹${Number(pick.stopLoss).toFixed(2)}</span>
              <span class="level-hint">-${pick.stopLossPct}% Risk <span class="badge-risk-cap">Max 5% Cap</span></span>
            </div>
            <div class="level-cell target-cell">
              <span class="level-tag" style="color:var(--bullish);">TRANCHE 1 (2R)</span>
              <span class="level-val" style="color:var(--bullish);">₹${Number(pick.target1).toFixed(2)}</span>
              <span class="level-hint">+${pick.target1Pct}% (De-Risk 50%)</span>
            </div>
          </div>
          <div class="level-execution-note">
            <span><b>Execution:</b> ${escapeHtml(pick.entryTriggerText)} | Zone: ${escapeHtml(pick.entryZone)}</span>
            <span style="font-family:var(--font-mono); font-weight:800; color:var(--accent-cyan);">${pick.riskRewardRatio}</span>
          </div>
        </div>

        <!-- Dual-Tranche Execution Blueprint -->
        <div class="swing-dual-tranche-box">
          <div class="tranche-header">
            <i class="fa-solid fa-arrows-split-up-and-left" style="color:var(--accent-cyan);"></i> Dual-Tranche Institutional Exit Strategy
          </div>
          <div class="tranche-steps-grid">
            <div class="tranche-step-card">
              <div class="t-title" style="color:var(--bullish);">
                <span>1. De-Risk 50% Position</span>
                <b>${pick.dualTranchePlan?.tranche1?.gainPct || '+10%'}</b>
              </div>
              <div class="t-rule">${escapeHtml(pick.dualTranchePlan?.tranche1?.rule || 'Sell 50% at 2R target and move SL to cost.')}</div>
            </div>
            <div class="tranche-step-card">
              <div class="t-title" style="color:var(--accent-blue);">
                <span>2. Trend Rider 50%</span>
                <b>Trail 20 EMA</b>
              </div>
              <div class="t-rule">${escapeHtml(pick.dualTranchePlan?.tranche2?.rule || 'Hold 50% as long as stock closes daily above 20 EMA.')}</div>
            </div>
          </div>
        </div>

        <!-- Institutional Guardrails (Gap Defense & Morning Volume Pace) -->
        <div class="swing-guardrail-box">
          <div class="guardrail-row">
            <i class="fa-solid fa-shield-halved" style="color:#f59e0b;"></i>
            <span><b>Gap-Up Defense:</b> ${escapeHtml(pick.gapDefense?.instruction || '')}</span>
          </div>
          <div class="guardrail-row">
            <i class="fa-solid fa-stopwatch-20" style="color:var(--accent-cyan);"></i>
            <span><b>First 45-Min Volume Pace:</b> ${escapeHtml(pick.volumeConfirmation?.paceRequirement || '')}</span>
          </div>
        </div>

        <!-- Reason to Buy (Institutional Catalyst & Footprint) -->
        <div class="swing-reason-box">
          <div class="reason-header">
            <i class="fa-solid fa-lightbulb" style="color:#f59e0b;"></i> Reason to Buy (Active Formation & Footprint)
          </div>
          <ul class="reason-bullets">
            ${(pick.reasonToBuy.footprintPoints || []).map(pt => `
              <li><i class="fa-solid fa-circle-check"></i> <span>${escapeHtml(pt)}</span></li>
            `).join('')}
            <li><i class="fa-solid fa-industry" style="color:var(--accent-cyan);"></i> <span><b>Catalyst:</b> ${escapeHtml(pick.reasonToBuy.fundamentalCatalyst || '')}</span></li>
          </ul>
        </div>
          <ul class="reason-bullets">
            ${(pick.reasonToBuy.footprintPoints || []).map(pt => `
              <li><i class="fa-solid fa-circle-check"></i> <span>${escapeHtml(pt)}</span></li>
            `).join('')}
            <li><i class="fa-solid fa-industry" style="color:var(--accent-cyan);"></i> <span><b>Catalyst:</b> ${escapeHtml(pick.reasonToBuy.fundamentalCatalyst || '')}</span></li>
          </ul>
        </div>

        <!-- Backtesting Verification & Win Rate -->
        <div class="swing-backtest-card">
          <div class="sb-header">
            <span class="sb-name">
              <i class="fa-solid fa-microscope" style="color:#f59e0b;"></i> ${escapeHtml(pick.backtest.patternName)}
            </span>
            <span class="sb-badge">${pick.backtest.winRate}% WIN RATE</span>
          </div>
          <div class="sb-metrics-row">
            <span class="sb-metric-item">Sample: <b>${pick.backtest.sampleSize} Swings</b></span>
            <span class="sb-metric-item">Profit Factor: <b>${pick.backtest.profitFactor}</b></span>
            <span class="sb-metric-item">Avg Win: <b>+${pick.backtest.avgWinR}R</b></span>
            <span class="sb-metric-item">Expectancy: <b>+${pick.backtest.expectancyR}R</b></span>
            <span class="sb-metric-item">Avg Hold: <b>${pick.suggestedHolding}</b></span>
          </div>
          <div class="sb-thesis-text">
            "${escapeHtml(pick.backtest.thesis || '')}"
          </div>
        </div>

        <!-- Actions: Add to Radar & Log to Journal -->
        <div class="swing-card-actions">
          <button class="btn-swing-radar" onclick="addSwingPickToRadar('${pick.symbol}')" title="Copy to your Active Watchlist with alerts">
            <i class="fa-solid fa-crosshairs"></i> + Add to My Radar
          </button>
          <button class="btn-swing-journal" onclick="logSwingPickToJournal('${pick.symbol}')" title="Log this trade in Pillar 5 Journal">
            <i class="fa-solid fa-book-bookmark"></i> + Journal
          </button>
          <button class="btn-swing-journal" onclick="inspectSmartMoneyFootprint('${pick.symbol}', 'NSE')" title="Deep Dive Pillar 3 Footprint">
            <i class="fa-solid fa-chart-column"></i> P3 Deep Dive
          </button>
        </div>
      </div>
    `;
  }).join('');
}

// Manual User Search: Analyze Custom Stock for Pillar 3 Base Formation
async function analyzeCustomStockFormation() {
  const input = document.getElementById('inputCustomSwingSymbol');
  const resultArea = document.getElementById('customStockResultArea');
  const btn = document.getElementById('btnAnalyzeCustomStock');
  if (!input || !resultArea) return;

  const symbol = (input.value || '').trim().toUpperCase();
  if (!symbol) {
    showToast('Please type a stock symbol (e.g. TATAPOWER, TITAN, ZOMATO)', 'warning');
    input.focus();
    return;
  }

  if (btn) {
    btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Checking...`;
    btn.disabled = true;
  }

  resultArea.style.display = 'block';
  resultArea.innerHTML = `
    <div style="padding:20px; text-align:center; background:var(--bg-card); border:1px solid var(--border-color); border-radius:var(--radius-sm);">
      <i class="fa-solid fa-spinner fa-spin fa-2x" style="color:var(--accent-cyan);"></i>
      <p style="margin-top:8px; font-size:12px; color:var(--text-secondary);">Fetching daily candles & testing Pillar 3 formation for ${symbol}...</p>
    </div>
  `;

  try {
    const res = await fetch('/api/swing-picks/scan-custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not analyze stock');

    const s = data.setup;
    const isFormingBadge = s.isForming
      ? `<span class="badge-status-on" style="background:#10b981; color:#000; font-weight:800; padding:3px 8px; border-radius:4px;">✅ ACTIVELY FORMING (${s.formingStageTitle})</span>`
      : `<span style="background:#f43f5e; color:#fff; font-weight:800; padding:3px 8px; border-radius:4px; font-size:11px;">⚠️ ${s.formingStageTitle}</span>`;

    resultArea.innerHTML = `
      <div style="background:var(--bg-card); border:2px solid var(--accent-cyan); border-radius:var(--radius-md); padding:18px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
          <div>
            <span style="font-size:20px; font-weight:900; font-family:var(--font-mono); color:var(--text-primary);">${s.symbol}</span>
            <span style="font-size:13px; color:var(--text-secondary); margin-left:8px;">${s.name} (${s.sector})</span>
          </div>
          <div>${isFormingBadge}</div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:10px; margin-bottom:14px; background:var(--bg-subtle); padding:10px; border-radius:var(--radius-sm);">
          <div><span style="font-size:10px; color:var(--text-muted);">CURRENT PRICE</span><br><b style="font-family:var(--font-mono); font-size:16px;">₹${s.currentPrice}</b></div>
          <div><span style="font-size:10px; color:var(--accent-blue);">DYNAMIC PIVOT</span><br><b style="font-family:var(--font-mono); font-size:16px; color:var(--accent-blue);">₹${s.entryPrice}</b></div>
          <div><span style="font-size:10px; color:var(--bearish);">STOP LOSS</span><br><b style="font-family:var(--font-mono); font-size:16px; color:var(--bearish);">₹${s.stopLoss}</b></div>
          <div><span style="font-size:10px; color:var(--bullish);">TARGET 1 (2R)</span><br><b style="font-family:var(--font-mono); font-size:16px; color:var(--bullish);">₹${s.target1}</b></div>
          <div><span style="font-size:10px; color:var(--text-muted);">VCP RATIO</span><br><b style="font-family:var(--font-mono); font-size:16px;">${s.pillar3.contractionRatio}x</b></div>
          <div><span style="font-size:10px; color:var(--text-muted);">DISTANCE</span><br><b style="font-family:var(--font-mono); font-size:16px;">${s.distanceToEntry}%</b></div>
        </div>

        <div style="font-size:12px; color:var(--text-secondary); line-height:1.5; margin-bottom:14px;">
          <b>Pillar 3 Diagnostic:</b> ${escapeHtml(s.formingStageDesc)} • Backtested Pattern Win Rate: <b>${s.backtest.winRate}%</b>.
        </div>

        <div style="display:flex; gap:10px;">
          <button class="btn btn-primary" onclick="addCustomScannedStock('${s.symbol}')" style="font-size:12px;">
            <i class="fa-solid fa-crosshairs"></i> + Add ${s.symbol} to My Radar
          </button>
          <button class="btn btn-secondary" onclick="document.getElementById('customStockResultArea').style.display='none'" style="font-size:12px;">
            Close Preview
          </button>
        </div>
      </div>
    `;

    // Cache setup in window for 1-click addition
    window.customScannedSetup = s;
  } catch (err) {
    resultArea.innerHTML = `
      <div style="padding:16px; background:rgba(244,63,94,0.1); border:1px solid rgba(244,63,94,0.3); border-radius:var(--radius-sm); color:var(--bearish); font-size:12px;">
        <i class="fa-solid fa-triangle-exclamation"></i> <b>Analysis Failed:</b> ${err.message}
      </div>
    `;
  } finally {
    if (btn) {
      btn.innerHTML = `<i class="fa-solid fa-microchip"></i> Check Formation Status`;
      btn.disabled = false;
    }
  }
}

async function addCustomScannedStock(symbol) {
  if (!window.customScannedSetup || window.customScannedSetup.symbol !== symbol) return;
  await addSwingPickToRadar(symbol, window.customScannedSetup);
}

// 1-Click: Add suggested pick to Active Watchlist
async function addSwingPickToRadar(symbol, explicitPick = null) {
  const pick = explicitPick || window.swingPicksData.find(p => p.symbol.toUpperCase() === symbol.toUpperCase()) || window.allSwingCandidates.find(p => p.symbol.toUpperCase() === symbol.toUpperCase());
  if (!pick) return;

  try {
    const res = await fetch('/api/swing-picks/add-to-radar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pick })
    });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error || 'Failed to add setup to Radar');

    showToast(`✅ ${pick.symbol} added to your active Radar with 1% near-pivot alert!`, 'success');
    await loadActiveWatchlistData();
  } catch (err) {
    showToast(err.message, 'warning');
  }
}

// 1-Click: Pre-fill and open Trade Journal modal
function logSwingPickToJournal(symbol) {
  const pick = window.swingPicksData.find(p => p.symbol.toUpperCase() === symbol.toUpperCase()) || window.allSwingCandidates.find(p => p.symbol.toUpperCase() === symbol.toUpperCase());
  if (!pick) return;

  // Open modal
  const modal = document.getElementById('logTradeModal');
  if (!modal) return;

  document.getElementById('editTradeId').value = '';
  document.getElementById('logTradeForm').reset();
  document.getElementById('logTradeModalTitle').innerHTML = `<i class="fa-solid fa-book-bookmark"></i> Log Swing Setup (${pick.symbol})`;

  // Prepopulate
  document.getElementById('jInputSymbol').value = pick.symbol;
  document.getElementById('jInputExchange').value = 'NSE';
  document.getElementById('jInputPattern').value = `${pick.patternName} (Pillar 3 Setup)`;
  document.getElementById('jInputStatus').value = 'OPEN';
  document.getElementById('jInputEntry').value = pick.entryPrice;
  document.getElementById('jInputSL').value = pick.stopLoss;
  document.getElementById('jInputTarget').value = pick.target1;
  document.getElementById('jInputQty').value = Math.max(1, Math.round(50000 / pick.entryPrice)); // default sensible qty
  document.getElementById('jInputNotes').value = `[Pillar 3 Swing Setup] Win Rate: ${pick.backtest.winRate}%, Profit Factor: ${pick.backtest.profitFactor}. Thesis: ${pick.reasonToBuy.summary}`;
  document.getElementById('jExitPriceGroup').style.display = 'none';

  // Trigger sizing update
  calculateJournalPositionSizing();

  modal.classList.add('active');
}

// ============================================================
// MONEY MAKING SWING (EMA 20/200 GOLDEN CROSS & RETEST ENGINE)
// ============================================================
window.goldenSwingsData = [];
window.activeGoldenFilter = 'ALL';

async function loadGoldenSwings(force = false) {
  const grid = document.getElementById('goldenCardsGrid');
  const countBadge = document.getElementById('goldenSetupsCountBadge');
  const syncBadge = document.getElementById('goldenDailySyncBadge');
  const refreshBtn = document.getElementById('btnRefreshGoldenSwings');
  if (!grid) return;

  if (refreshBtn) {
    refreshBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Scanning Indices & Sub-Indices...`;
    refreshBtn.disabled = true;
  }

  if (window.goldenSwingsData.length === 0) {
    grid.innerHTML = `
      <div class="placeholder-shimmer" style="height:340px; border-radius:var(--radius-md);"></div>
      <div class="placeholder-shimmer" style="height:340px; border-radius:var(--radius-md);"></div>
    `;
  }

  try {
    const url = force ? '/api/money-making-swings?force=true' : '/api/money-making-swings';
    const res = await fetch(url);
    const data = await res.json();
    window.goldenSwingsData = data.setups || [];

    if (countBadge) {
      countBadge.textContent = `${window.goldenSwingsData.length} Golden Cross Retests (${data.testingEma20Count || 0} on 20 EMA, ${data.testingEma200Count || 0} on 200 EMA)`;
    }

    if (syncBadge && data.lastDailyScanAt) {
      const scanDate = new Date(data.lastDailyScanAt);
      const timeStr = scanDate.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
      syncBadge.innerHTML = `<i class="fa-solid fa-check-circle" style="color:#10b981;"></i> Synced: ${timeStr} IST • Auto-Daily at 08:35 AM`;
    }

    renderGoldenCards();

    if (force) {
      showToast(`✅ Money Making Swing scan completed: Found ${window.goldenSwingsData.length} stocks in Golden Cross testing EMAs!`, 'success');
    }
  } catch (err) {
    console.error('[GoldenSwing] Failed to load setups:', err);
    grid.innerHTML = `
      <div style="grid-column:1/-1; text-align:center; padding:40px; color:var(--bearish);">
        <i class="fa-solid fa-triangle-exclamation fa-2x"></i>
        <p style="margin-top:10px; font-weight:700;">Could not load Money Making Swing setups: ${err.message}</p>
        <button class="btn btn-secondary" onclick="loadGoldenSwings(true)" style="margin-top:12px;">Try Again</button>
      </div>
    `;
  } finally {
    if (refreshBtn) {
      refreshBtn.innerHTML = `<i class="fa-solid fa-arrows-rotate"></i> Run Live EMA Scan Now`;
      refreshBtn.disabled = false;
    }
  }
}

function filterGoldenSwings(filterType) {
  window.activeGoldenFilter = filterType;
  const pills = document.querySelectorAll('#goldenFilterRow .filter-pill');
  pills.forEach(p => {
    if (p.getAttribute('data-filter') === filterType) {
      p.classList.add('active');
    } else {
      p.classList.remove('active');
    }
  });
  renderGoldenCards();
}

function renderGoldenCards() {
  const grid = document.getElementById('goldenCardsGrid');
  const countTag = document.getElementById('goldenFilterCountTag');
  if (!grid) return;

  let filtered = [];
  if (window.activeGoldenFilter === 'ALL') {
    filtered = window.goldenSwingsData;
  } else {
    filtered = window.goldenSwingsData.filter(s => s.testType === window.activeGoldenFilter);
  }

  if (countTag) {
    countTag.textContent = `Showing ${filtered.length} of ${window.goldenSwingsData.length} Golden Cross Retest Setups`;
  }

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div style="grid-column:1/-1; text-align:center; padding:50px; background:var(--bg-card); border:1px dashed var(--border-color); border-radius:var(--radius-md);">
        <i class="fa-solid fa-filter fa-2x" style="color:var(--text-muted);"></i>
        <h4 style="margin:12px 0 4px 0; color:var(--text-primary);">No stocks currently testing this specific EMA</h4>
        <p style="font-size:12px; color:var(--text-secondary);">Currently monitoring 35+ major Indian index and sub-index constituents for EMA touchpoints.</p>
        <button class="btn btn-secondary" onclick="filterGoldenSwings('ALL')" style="margin-top:12px;">View All Golden Setups</button>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map(pick => {
    const chgClass = (pick.changePercent >= 0) ? 'text-bullish' : 'text-bearish';
    const chgPrefix = (pick.changePercent >= 0) ? '+' : '';

    return `
      <div class="swing-card">
        <!-- Header -->
        <div class="swing-card-header">
          <div class="swing-stock-ident">
            <div class="swing-sym-title">
              <span class="swing-sym-name">${escapeHtml(pick.symbol)}</span>
              <span class="swing-sector-badge">${escapeHtml(pick.sector)}</span>
              <span class="swing-state-badge" style="background:${pick.testBadgeColor}20; color:${pick.testBadgeColor}; border:1px solid ${pick.testBadgeColor}50;">
                ${escapeHtml(pick.testBadgeText)}
              </span>
            </div>
            <div class="swing-co-name">${escapeHtml(pick.name)} • ${escapeHtml(pick.index)}</div>
            <!-- Interlock Badges -->
            <div class="swing-interlock-strip">
              <span class="interlock-chip regime-chip" style="color:#10b981;">
                <i class="fa-solid fa-arrow-trend-up"></i> Golden Crossover (EMA 20 > 200)
              </span>
              <span class="interlock-chip sector-chip">
                <i class="fa-solid fa-arrows-spin"></i> ${escapeHtml(pick.sectorRank)}
              </span>
              <span class="interlock-chip tcount-chip">
                <i class="fa-solid fa-chart-line"></i> Spread: +${pick.goldenSpreadPct}%
              </span>
            </div>
          </div>
          <div class="swing-price-col">
            <span class="swing-cur-price">₹${Number(pick.currentPrice || 0).toFixed(2)}</span>
            <span class="swing-cur-chg ${chgClass}">${chgPrefix}${Number(pick.changePercent || 0).toFixed(2)}%</span>
            <span style="font-size:11px; color:var(--text-muted); font-family:var(--font-mono); margin-top:2px;">
              ${pick.testDistancePct >= 0 ? `+${pick.testDistancePct}% from EMA` : `${pick.testDistancePct}% from EMA`}
            </span>
          </div>
        </div>

        <!-- Visual EMA 20 vs EMA 200 Telemetry Meter -->
        <div class="ema-meter-box">
          <div class="ema-meter-grid">
            <div class="ema-meter-item">
              <span class="ema-meter-label">20-DAY EMA</span>
              <span class="ema-meter-val" style="color:#00e5ff;">₹${Number(pick.ema20).toFixed(2)}</span>
              <span style="font-size:10px; color:var(--text-muted);">${pick.distToEma20Pct >= 0 ? '+' : ''}${pick.distToEma20Pct}%</span>
            </div>
            <div class="ema-meter-item">
              <span class="ema-meter-label">200-DAY EMA</span>
              <span class="ema-meter-val" style="color:#f59e0b;">₹${Number(pick.ema200).toFixed(2)}</span>
              <span style="font-size:10px; color:var(--text-muted);">${pick.distToEma200Pct >= 0 ? '+' : ''}${pick.distToEma200Pct}%</span>
            </div>
            <div class="ema-meter-item">
              <span class="ema-meter-label">GOLDEN SPREAD</span>
              <span class="ema-meter-val text-bullish">+${pick.goldenSpreadPct}%</span>
              <span style="font-size:10px; color:var(--bullish);">Bull Trend</span>
            </div>
            <div class="ema-meter-item">
              <span class="ema-meter-label">TEST DISTANCE</span>
              <span class="ema-meter-val" style="color:${pick.testBadgeColor};">${pick.testDistancePct >= 0 ? '+' : ''}${pick.testDistancePct}%</span>
              <span style="font-size:10px; color:var(--accent-cyan);">At Support</span>
            </div>
          </div>
        </div>

        <!-- Execution Levels Table -->
        <div class="swing-levels-box">
          <div class="swing-levels-grid">
            <div class="level-cell buy-cell">
              <span class="level-tag" style="color:var(--accent-blue);">WHERE TO BUY</span>
              <span class="level-val" style="color:var(--accent-blue);">₹${Number(pick.entryPrice).toFixed(2)}</span>
              <span class="level-hint">Rebound Confirmation</span>
            </div>
            <div class="level-cell sl-cell">
              <span class="level-tag" style="color:var(--bearish);">STOP LOSS (SL)</span>
              <span class="level-val" style="color:var(--bearish);">₹${Number(pick.stopLoss).toFixed(2)}</span>
              <span class="level-hint">-${pick.stopLossPct}% Below Tested EMA</span>
            </div>
            <div class="level-cell target-cell">
              <span class="level-tag" style="color:var(--bullish);">TRANCHE 1 (2R)</span>
              <span class="level-val" style="color:var(--bullish);">₹${Number(pick.target1).toFixed(2)}</span>
              <span class="level-hint">+${pick.target1Pct}% (De-Risk 50%)</span>
            </div>
          </div>
          <div class="level-execution-note">
            <span><b>Execution:</b> ${escapeHtml(pick.entryTriggerText)} | Zone: ${escapeHtml(pick.entryZone)}</span>
            <span style="font-family:var(--font-mono); font-weight:800; color:var(--accent-cyan);">${pick.riskRewardRatio}</span>
          </div>
        </div>

        <!-- Dual-Tranche Plan -->
        <div class="swing-dual-tranche-box">
          <div class="tranche-header">
            <i class="fa-solid fa-arrows-split-up-and-left" style="color:var(--bullish);"></i> Dual-Tranche Institutional Exit Strategy
          </div>
          <div class="tranche-steps-grid">
            <div class="tranche-step-card">
              <div class="t-title" style="color:var(--bullish);">
                <span>1. De-Risk 50% Position</span>
                <b>${pick.dualTranchePlan?.tranche1?.gainPct || '+8%'}</b>
              </div>
              <div class="t-rule">${escapeHtml(pick.dualTranchePlan?.tranche1?.rule || 'Sell 50% at 2R target and move SL to cost.')}</div>
            </div>
            <div class="tranche-step-card">
              <div class="t-title" style="color:var(--accent-blue);">
                <span>2. Trend Runner 50%</span>
                <b>Trail 20 EMA</b>
              </div>
              <div class="t-rule">${escapeHtml(pick.dualTranchePlan?.tranche2?.rule || 'Hold 50% while closing daily above rising 20 EMA.')}</div>
            </div>
          </div>
        </div>

        <!-- Reason to Buy & Golden Cross Analysis -->
        <div class="swing-reason-box">
          <div class="reason-header">
            <i class="fa-solid fa-coins" style="color:#10b981;"></i> Money Making Swing Edge (Golden Cross &amp; EMA Retest)
          </div>
          <ul class="reason-bullets">
            ${(pick.reasonToBuy.footprintPoints || []).map(pt => `
              <li><i class="fa-solid fa-circle-check" style="color:#10b981;"></i> <span>${escapeHtml(pt)}</span></li>
            `).join('')}
          </ul>
        </div>

        <!-- Backtesting Verification Card -->
        <div class="swing-backtest-card" style="background:rgba(16,185,129,0.06); border-color:rgba(16,185,129,0.25);">
          <div class="sb-header">
            <span class="sb-name">
              <i class="fa-solid fa-microscope" style="color:#10b981;"></i> ${escapeHtml(pick.backtest.strategyName)}
            </span>
            <span class="sb-badge" style="background:#10b981; color:#000;">${pick.backtest.winRate}% WIN RATE</span>
          </div>
          <div class="sb-metrics-row">
            <span class="sb-metric-item">Sample: <b>${pick.backtest.sampleSize} Swings</b></span>
            <span class="sb-metric-item">Profit Factor: <b>${pick.backtest.profitFactor}</b></span>
            <span class="sb-metric-item">Avg Win: <b>+${pick.backtest.avgWinR}R</b></span>
            <span class="sb-metric-item">Expectancy: <b>+${pick.backtest.expectancyR}R</b></span>
            <span class="sb-metric-item">Avg Hold: <b>${pick.backtest.holdingPeriodDays}</b></span>
          </div>
          <div class="sb-thesis-text">
            "${escapeHtml(pick.backtest.thesis || '')}"
          </div>
        </div>

        <!-- Action Buttons -->
        <div class="swing-card-actions">
          <button class="btn-swing-radar" onclick="addGoldenPickToRadar('${pick.symbol}')" style="background:linear-gradient(135deg, #10b981 0%, #059669 100%); color:#fff;" title="Copy to active Radar watchlist with alert monitoring">
            <i class="fa-solid fa-crosshairs"></i> + Add to My Radar
          </button>
          <button class="btn-swing-journal" onclick="logGoldenPickToJournal('${pick.symbol}')" title="Log in Pillar 5 Trade Journal">
            <i class="fa-solid fa-book-bookmark"></i> + Journal
          </button>
          <button class="btn-swing-journal" onclick="inspectSmartMoneyFootprint('${pick.symbol}', 'NSE')" title="Deep Dive Volume Footprint">
            <i class="fa-solid fa-chart-column"></i> P3 Deep Dive
          </button>
        </div>
      </div>
    `;
  }).join('');
}

// Manual User Search: Analyze Custom Stock for Golden Cross & EMA Retest
async function analyzeCustomGoldenFormation() {
  const input = document.getElementById('inputCustomGoldenSymbol');
  const resultArea = document.getElementById('customGoldenResultArea');
  const btn = document.getElementById('btnAnalyzeCustomGolden');
  if (!input || !resultArea) return;

  const symbol = (input.value || '').trim().toUpperCase();
  if (!symbol) {
    showToast('Please type a stock symbol (e.g. RELIANCE, DRREDDY, JSWSTEEL)', 'warning');
    input.focus();
    return;
  }

  if (btn) {
    btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Checking EMAs...`;
    btn.disabled = true;
  }

  resultArea.style.display = 'block';
  resultArea.innerHTML = `
    <div style="padding:20px; text-align:center; background:var(--bg-card); border:1px solid var(--border-color); border-radius:var(--radius-sm);">
      <i class="fa-solid fa-spinner fa-spin fa-2x" style="color:#10b981;"></i>
      <p style="margin-top:8px; font-size:12px; color:var(--text-secondary);">Calculating 1-year daily candles & testing EMA 20/200 Golden Cross for ${symbol}...</p>
    </div>
  `;

  try {
    const res = await fetch('/api/money-making-swings/scan-custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not analyze stock');

    const s = data.setup;
    if (!s.qualifies) {
      resultArea.innerHTML = `
        <div style="padding:16px; background:rgba(244,63,94,0.08); border:1px solid rgba(244,63,94,0.3); border-radius:var(--radius-sm); color:var(--text-primary); font-size:12px;">
          <b style="color:var(--bearish);">${s.symbol}: Does not qualify for Money Making Swing</b><br>
          <span style="color:var(--text-secondary);">${escapeHtml(s.reason)}</span>
        </div>
      `;
      return;
    }

    resultArea.innerHTML = `
      <div style="background:var(--bg-card); border:2px solid #10b981; border-radius:var(--radius-md); padding:18px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
          <div>
            <span style="font-size:20px; font-weight:900; font-family:var(--font-mono); color:var(--text-primary);">${s.symbol}</span>
            <span style="font-size:13px; color:var(--text-secondary); margin-left:8px;">${s.name} (${s.sector})</span>
          </div>
          <div>
            <span style="background:#10b981; color:#000; font-weight:800; padding:4px 10px; border-radius:4px; font-size:11px;">
              ✅ ${escapeHtml(s.testBadgeText)}
            </span>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(130px, 1fr)); gap:10px; margin-bottom:14px; background:var(--bg-subtle); padding:10px; border-radius:var(--radius-sm);">
          <div><span style="font-size:10px; color:var(--text-muted);">CURRENT PRICE</span><br><b style="font-family:var(--font-mono); font-size:16px;">₹${s.currentPrice}</b></div>
          <div><span style="font-size:10px; color:#00e5ff;">EMA 20</span><br><b style="font-family:var(--font-mono); font-size:16px; color:#00e5ff;">₹${s.ema20}</b></div>
          <div><span style="font-size:10px; color:#f59e0b;">EMA 200</span><br><b style="font-family:var(--font-mono); font-size:16px; color:#f59e0b;">₹${s.ema200}</b></div>
          <div><span style="font-size:10px; color:var(--bullish);">GOLDEN SPREAD</span><br><b style="font-family:var(--font-mono); font-size:16px; color:var(--bullish);">+${s.goldenSpreadPct}%</b></div>
          <div><span style="font-size:10px; color:var(--accent-blue);">WHERE TO BUY</span><br><b style="font-family:var(--font-mono); font-size:16px; color:var(--accent-blue);">₹${s.entryPrice}</b></div>
          <div><span style="font-size:10px; color:var(--bearish);">STOP LOSS</span><br><b style="font-family:var(--font-mono); font-size:16px; color:var(--bearish);">₹${s.stopLoss}</b></div>
        </div>

        <div style="font-size:12px; color:var(--text-secondary); line-height:1.5; margin-bottom:14px;">
          <b>Analysis:</b> ${escapeHtml(s.reasonToBuy.summary)} • Backtested Strategy Win Rate: <b>${s.backtest.winRate}%</b>.
        </div>

        <div style="display:flex; gap:10px;">
          <button class="btn btn-primary" onclick="addCustomGoldenStock('${s.symbol}')" style="font-size:12px; background:linear-gradient(135deg, #10b981, #059669);">
            <i class="fa-solid fa-crosshairs"></i> + Add ${s.symbol} to My Radar
          </button>
          <button class="btn btn-secondary" onclick="document.getElementById('customGoldenResultArea').style.display='none'" style="font-size:12px;">
            Close Preview
          </button>
        </div>
      </div>
    `;

    window.customGoldenSetup = s;
  } catch (err) {
    resultArea.innerHTML = `
      <div style="padding:16px; background:rgba(244,63,94,0.1); border:1px solid rgba(244,63,94,0.3); border-radius:var(--radius-sm); color:var(--bearish); font-size:12px;">
        <i class="fa-solid fa-triangle-exclamation"></i> <b>Analysis Failed:</b> ${err.message}
      </div>
    `;
  } finally {
    if (btn) {
      btn.innerHTML = `<i class="fa-solid fa-microchip"></i> Check EMA Retest Status`;
      btn.disabled = false;
    }
  }
}

async function addCustomGoldenStock(symbol) {
  if (!window.customGoldenSetup || window.customGoldenSetup.symbol !== symbol) return;
  await addGoldenPickToRadar(symbol, window.customGoldenSetup);
}

// 1-Click: Add Golden Pick to Active Radar Watchlist
async function addGoldenPickToRadar(symbol, explicitPick = null) {
  const pick = explicitPick || window.goldenSwingsData.find(s => s.symbol.toUpperCase() === symbol.toUpperCase());
  if (!pick) return;

  try {
    const res = await fetch('/api/money-making-swings/add-to-radar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pick })
    });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error || 'Failed to add setup to Radar');

    showToast(`✅ ${pick.symbol} added to Radar from Money Making Swing with Stage-1 alert monitoring!`, 'success');
    await loadActiveWatchlistData();
  } catch (err) {
    showToast(err.message, 'warning');
  }
}

// 1-Click: Log Golden Pick to Trade Journal
function logGoldenPickToJournal(symbol) {
  const pick = window.goldenSwingsData.find(s => s.symbol.toUpperCase() === symbol.toUpperCase());
  if (!pick) return;

  const modal = document.getElementById('logTradeModal');
  if (!modal) return;

  document.getElementById('editTradeId').value = '';
  document.getElementById('logTradeForm').reset();
  document.getElementById('logTradeModalTitle').innerHTML = `<i class="fa-solid fa-coins" style="color:#10b981;"></i> Log Money Making Swing (${pick.symbol})`;

  document.getElementById('jInputSymbol').value = pick.symbol;
  document.getElementById('jInputExchange').value = 'NSE';
  document.getElementById('jInputPattern').value = `Golden Cross & Retest (${pick.testType === 'TESTING_EMA_20' ? '20 EMA' : '200 EMA'})`;
  document.getElementById('jInputStatus').value = 'OPEN';
  document.getElementById('jInputEntry').value = pick.entryPrice;
  document.getElementById('jInputSL').value = pick.stopLoss;
  document.getElementById('jInputTarget').value = pick.target1;
  document.getElementById('jInputQty').value = Math.max(1, Math.round(50000 / pick.entryPrice));
  document.getElementById('jInputNotes').value = `[Money Making Swing] EMA20: ₹${pick.ema20} | EMA200: ₹${pick.ema200} | Win Rate: ${pick.backtest.winRate}%, Profit Factor: ${pick.backtest.profitFactor}. ${pick.reasonToBuy.summary}`;
  document.getElementById('jExitPriceGroup').style.display = 'none';

  calculateJournalPositionSizing();
  modal.classList.add('active');
}

// =================== NSE MARK MINERVINI VCP SCREENER ===================
window.vcpScanResult = null;
window.vcpCurrentFilter = 'ALL_VCP';
window.vcpPollTimer = null;
window.customVcpStock = null;

async function loadVcpResults() {
  try {
    const res = await fetch('/api/vcp/results');
    const data = await res.json();
    if (data.result) {
      window.vcpScanResult = data.result;
      renderVcpSummary(data.result);
      renderVcpCards();
    }
    if (data.status && data.status.isScanning) {
      showVcpProgress(data.status);
      startVcpStatusPolling();
    }
  } catch (err) {
    console.warn('[VCP] Could not load cached VCP results:', err.message);
  }
}

async function triggerVcpScan() {
  const select = document.getElementById('vcpUniverseSelect');
  const universe = select ? select.value : 'NIFTYTOTAL';
  const btn = document.getElementById('btnRunVcpScan');

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Scanning ${universe}...`;
  }

  try {
    const res = await fetch('/api/vcp/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ universe })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to start VCP scan');

    if (data.status) {
      showVcpProgress(data.status);
      startVcpStatusPolling();
    }
    showToast(`Scanning ${universe} for all Mark Minervini VCP setups...`, 'info');
  } catch (err) {
    showToast(err.message, 'error');
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `<i class="fa-solid fa-radar"></i> Scan VCP Stocks`;
    }
  }
}

function showVcpProgress(status) {
  const banner = document.getElementById('vcpProgressBanner');
  const textEl = document.getElementById('vcpProgressText');
  const pctEl = document.getElementById('vcpProgressPct');
  const fillEl = document.getElementById('vcpProgressFill');

  if (!banner) return;
  banner.style.display = 'flex';

  let pct = 5;
  if (status.phase === 'UNIVERSE') pct = 8;
  else if (status.phase === 'QUOTES') pct = 20;
  else if (status.phase === 'CANDLES' && status.total > 0) {
    pct = 20 + Math.round((status.processed / status.total) * 78);
  } else if (status.phase === 'DONE') pct = 100;

  if (textEl) {
    const icon = status.isScanning ? '<i class="fa-solid fa-spinner fa-spin" style="color:#8b5cf6;"></i>' : '<i class="fa-solid fa-circle-check" style="color:#10b981;"></i>';
    textEl.innerHTML = `${icon} ${escapeHtml(status.message || 'Scanning...')}`;
  }
  if (pctEl) pctEl.textContent = `${pct}%`;
  if (fillEl) fillEl.style.width = `${pct}%`;
}

function startVcpStatusPolling() {
  if (window.vcpPollTimer) clearInterval(window.vcpPollTimer);

  window.vcpPollTimer = setInterval(async () => {
    try {
      const res = await fetch('/api/vcp/status');
      const status = await res.json();
      showVcpProgress(status);

      if (!status.isScanning) {
        clearInterval(window.vcpPollTimer);
        window.vcpPollTimer = null;

        const btn = document.getElementById('btnRunVcpScan');
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = `<i class="fa-solid fa-radar"></i> Scan VCP Stocks`;
        }

        if (status.phase === 'DONE') {
          const rRes = await fetch('/api/vcp/results');
          const rData = await rRes.json();
          if (rData.result) {
            window.vcpScanResult = rData.result;
            renderVcpSummary(rData.result);
            renderVcpCards();
            const st = rData.result.stats;
            showToast(`✅ Found ${st.totalVcpCount} VCP setups (${st.aPlusCount} A+ Prime, ${st.readyCount} Ready, ${st.strictCount} exact 18/18)!`, 'success');
          }
        } else if (status.phase === 'ERROR') {
          showToast(status.message || 'VCP scan failed', 'error');
        }
      }
    } catch (err) {
      console.warn('[VCP] Poll error:', err.message);
    }
  }, 1200);
}

function renderVcpSummary(result) {
  if (!result || !result.stats) return;
  const s = result.stats;

  const badge = document.getElementById('vcpMatchesBadge');
  if (badge) badge.textContent = `${s.totalVcpCount} VCP Setup${s.totalVcpCount === 1 ? '' : 's'} Found`;

  const lastBadge = document.getElementById('vcpLastScanBadge');
  if (lastBadge) {
    const dt = new Date(result.scanTime).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' });
    lastBadge.innerHTML = `<i class="fa-solid fa-clock-rotate-left"></i> ${result.universe} • ${dt} IST${result.asOfDate ? ` • Bar: ${result.asOfDate}` : ''}`;
  }

  document.getElementById('vcpStatTotalVcp').textContent = s.totalVcpCount ?? 0;
  document.getElementById('vcpStatUniverseSub').textContent = `${s.evaluated || 0} evaluated (${s.totalUniverse || 0} in index)`;
  document.getElementById('vcpStatAPlus').textContent = s.aPlusCount ?? 0;
  document.getElementById('vcpStatReady').textContent = s.readyCount ?? 0;
  document.getElementById('vcpStatForming').textContent = s.formingCount ?? 0;
  document.getElementById('vcpStatPocket').textContent = `${s.pocketPivotCount ?? 0} with Pocket Pivot`;
  document.getElementById('vcpStatStrict').textContent = s.strictCount ?? 0;
  document.getElementById('vcpStatElapsed').textContent = `Scanned in ${result.elapsedSec}s`;
}

function filterVcpResults(filterType) {
  window.vcpCurrentFilter = filterType;
  document.querySelectorAll('#vcpFilterRow .filter-pill').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.filter === filterType);
  });
  renderVcpCards();
}

function getFilteredVcpList() {
  if (!window.vcpScanResult) return [];
  const all = window.vcpScanResult.vcpSetups || [];
  const strict = window.vcpScanResult.candidates || [];

  switch (window.vcpCurrentFilter) {
    case 'A_PLUS': return all.filter(s => s.tier === 'A_PLUS');
    case 'READY': return all.filter(s => s.tier === 'READY');
    case 'FORMING': return all.filter(s => s.tier === 'FORMING');
    case 'POCKET_PIVOT': return all.filter(s => s.pocketPivot?.hasPocketPivot);
    case 'STRICT': return strict;
    case 'ALL_VCP':
    default: return all;
  }
}

function buildVcpChecksHtml(checks) {
  return `
    <div class="vcp-checks-grid">
      ${(checks || []).map(c => `
        <div class="vcp-check-item ${c.pass ? 'pass' : 'fail'}">
          <span>${c.pass ? '✅' : '❌'} ${escapeHtml(c.label)}</span>
          <span class="vcp-check-val">${escapeHtml(c.actual)}</span>
        </div>
      `).join('')}
    </div>
  `;
}

function buildVcpCardHtml(stock) {
  const m = stock.metrics;
  const lv = stock.levels;
  const w = stock.waves || { sequenceText: 'Coil', isMonotonic: false };
  const maxR = Math.max(m.range50Pct, m.range20Pct, m.range10Pct, m.range5Pct, 1);
  const w50 = Math.min(100, Math.round((m.range50Pct / maxR) * 100));
  const w20 = Math.min(100, Math.round((m.range20Pct / maxR) * 100));
  const w10 = Math.min(100, Math.round((m.range10Pct / maxR) * 100));
  const w5 = Math.min(100, Math.round((m.range5Pct / maxR) * 100));
  const dayPos = m.dayChangePct >= 0;
  const lowRisk = lv.riskPct <= 6.5;
  const borderCol = stock.tierColor || '#8b5cf6';

  return `
    <div class="swing-card" style="border-top:3px solid ${borderCol};">
      <div class="swing-card-header">
        <div>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <span class="swing-symbol">${escapeHtml(stock.symbol)}</span>
            <span style="font-size:11px; color:var(--text-muted); font-weight:600;">${escapeHtml(stock.industry || 'NSE')}</span>
          </div>
          <div class="swing-company">${escapeHtml(stock.name || stock.symbol)}</div>
        </div>
        <div style="text-align:right;">
          <div style="display:flex; gap:6px; justify-content:flex-end; align-items:center; flex-wrap:wrap;">
            <span class="vcp-score-pill" style="color:${borderCol}; border-color:${borderCol}66; background:${borderCol}18;">SCORE ${stock.vcpScore}/100</span>
          </div>
          <div style="font-family:var(--font-mono); font-size:13px; font-weight:800; margin-top:5px;">
            ₹${m.close.toFixed(2)}
            <span class="${dayPos ? 'text-bullish' : 'text-bearish'}" style="font-size:11px; margin-left:4px;">${dayPos ? '+' : ''}${m.dayChangePct.toFixed(2)}%</span>
          </div>
        </div>
      </div>

      <!-- Tier & Footprint Tags -->
      <div class="vcp-tag-row">
        <span class="vcp-mini-tag" style="color:${borderCol}; background:${borderCol}1a; border:1px solid ${borderCol}55;">${escapeHtml(stock.tierLabel || 'VCP SETUP')}</span>
        ${stock.strictScriptPass ? `<span class="vcp-mini-tag vcp-tag-strict">📜 18/18 STRICT SCRIPT</span>` : `<span class="vcp-mini-tag" style="background:var(--bg-subtle); color:var(--text-secondary); border:1px solid var(--border-color);">Script: ${stock.passedChecks}/${stock.totalChecks}</span>`}
        ${stock.pocketPivot?.hasPocketPivot ? `<span class="vcp-mini-tag vcp-tag-pocket">💎 Pocket Pivot (${stock.pocketPivot.volRatio}x)</span>` : ''}
        <span class="vcp-mini-tag ${lowRisk ? 'vcp-tag-risk-ok' : 'vcp-tag-risk-warn'}">${lowRisk ? '🛡️ Tight Risk' : '⚠️ Wide Risk'} ${lv.riskPct.toFixed(1)}%</span>
      </div>

      <!-- Detected Contraction Wave Sequence -->
      <div class="vcp-wave-banner">
        <span style="color:var(--text-secondary); font-weight:700;"><i class="fa-solid fa-wave-square" style="color:#8b5cf6;"></i> Contraction Waves:</span>
        <span class="vcp-wave-seq">${escapeHtml(w.sequenceText)} ${w.isMonotonic ? '✅' : ''}</span>
      </div>

      <!-- Key Minervini Trend & Liquidity Metrics -->
      <div class="swing-p3-strip">
        <div class="p3-chip">
          <span class="p3-lbl">MCAP (CR)</span>
          <span class="p3-val">₹${m.marketCapCr !== null ? m.marketCapCr.toLocaleString('en-IN') : 'N/A'}</span>
        </div>
        <div class="p3-chip">
          <span class="p3-lbl">OFF 52W LOW</span>
          <span class="p3-val text-bullish">+${m.above52WLowPct?.toFixed(0) ?? '--'}%</span>
        </div>
        <div class="p3-chip">
          <span class="p3-lbl">OFF 52W HIGH</span>
          <span class="p3-val ${m.below52WHighPct <= 15 ? 'text-bullish' : ''}">-${m.below52WHighPct?.toFixed(1) ?? '--'}%</span>
        </div>
        <div class="p3-chip">
          <span class="p3-lbl">1Y / 6M RET</span>
          <span class="p3-val" style="font-size:11px;">${m.oneYearReturnPct >= 0 ? '+' : ''}${m.oneYearReturnPct.toFixed(0)}% / ${m.sixMonthReturnPct >= 0 ? '+' : ''}${m.sixMonthReturnPct.toFixed(0)}%</span>
        </div>
      </div>

      <!-- Progressive Range Contraction Visualizer -->
      <div class="vcp-contraction-strip">
        <div class="vcp-contraction-label">
          <span><i class="fa-solid fa-compress" style="color:#8b5cf6;"></i> Rolling Contraction (R50 → R20 → R10 → 5D)</span>
          <span>Vol10 vs 50D: <b>${m.volDryUpPct > 0 ? '+' : ''}${m.volDryUpPct}%</b></span>
        </div>
        <div class="vcp-funnel-row">
          <div class="vcp-funnel-box">
            <div class="vf-lbl">RANGE 50D</div>
            <div class="vf-val">${m.range50Pct.toFixed(1)}%</div>
            <div class="vcp-mini-bar"><span style="width:${w50}%;"></span></div>
          </div>
          <div class="vcp-funnel-box">
            <div class="vf-lbl">RANGE 20D</div>
            <div class="vf-val">${m.range20Pct.toFixed(1)}%</div>
            <div class="vcp-mini-bar"><span style="width:${w20}%;"></span></div>
          </div>
          <div class="vcp-funnel-box">
            <div class="vf-lbl">RANGE 10D</div>
            <div class="vf-val">${m.range10Pct.toFixed(1)}%</div>
            <div class="vcp-mini-bar"><span style="width:${w10}%;"></span></div>
          </div>
          <div class="vcp-funnel-box ${m.range5Pct <= 6 ? 'tight' : ''}">
            <div class="vf-lbl">5D TIGHT %</div>
            <div class="vf-val">${m.range5Pct.toFixed(2)}%</div>
            <div class="vcp-mini-bar"><span style="width:${w5}%;"></span></div>
          </div>
        </div>
      </div>

      <!-- EMA Trend Stack -->
      <div class="ema-meter-box">
        <div class="ema-meter-grid">
          <div class="ema-meter-item">
            <span class="ema-meter-label">EMA 20</span>
            <span class="ema-meter-val" style="font-size:12px;">₹${m.ema20.toFixed(1)}</span>
          </div>
          <div class="ema-meter-item">
            <span class="ema-meter-label">EMA 50</span>
            <span class="ema-meter-val" style="font-size:12px;">₹${m.ema50.toFixed(1)}</span>
          </div>
          <div class="ema-meter-item">
            <span class="ema-meter-label">EMA 150</span>
            <span class="ema-meter-val" style="font-size:12px;">₹${m.ema150.toFixed(1)}</span>
          </div>
          <div class="ema-meter-item">
            <span class="ema-meter-label">EMA 200 (↑)</span>
            <span class="ema-meter-val" style="font-size:12px;">₹${m.ema200.toFixed(1)}</span>
          </div>
        </div>
        <div style="display:flex; justify-content:space-between; font-size:11px; color:var(--text-secondary); flex-wrap:wrap; gap:6px;">
          <span>1M Vol: <b>${Math.round(m.avgVol1M/1000)}k</b> • Quiet 3D: <b>${m.quietVolRatio}x</b> ADV</span>
          <span>ATR14/Close: <b>${m.atr14ClosePct}%</b> (ATR ${m.atr14.toFixed(1)} vs ${m.atr50.toFixed(1)})</span>
        </div>
      </div>

      <!-- Actionable Breakout Plan -->
      <div class="swing-levels-box">
        <div class="swing-levels-grid">
          <div class="level-cell">
            <span class="lvl-lbl">BUY PIVOT (BREAKOUT)</span>
            <span class="lvl-val text-accent">₹${lv.pivotHigh.toFixed(2)}</span>
            <span class="lvl-sub">${lv.distanceToPivotPct >= 0 ? '+' : ''}${lv.distanceToPivotPct.toFixed(2)}% from CMP</span>
          </div>
          <div class="level-cell">
            <span class="lvl-lbl">STOP LOSS</span>
            <span class="lvl-val text-bearish">₹${lv.suggestedStopLoss.toFixed(2)}</span>
            <span class="lvl-sub">-${lv.riskPct.toFixed(2)}% risk</span>
          </div>
          <div class="level-cell">
            <span class="lvl-lbl">TARGETS (2R / 3R)</span>
            <span class="lvl-val text-bullish" style="font-size:12.5px;">₹${lv.target2R.toFixed(0)} / ₹${lv.target3R.toFixed(0)}</span>
            <span class="lvl-sub">Trail w/ 20 EMA</span>
          </div>
        </div>
      </div>

      <!-- Dual Expandable Audit Checklists -->
      <details class="vcp-checklist-details">
        <summary><i class="fa-solid fa-trophy" style="color:${borderCol};"></i> Minervini VCP Checklist (Score ${stock.vcpScore}/100)</summary>
        ${buildVcpChecksHtml(stock.minerviniChecks)}
      </details>

      <details class="vcp-checklist-details">
        <summary><i class="fa-solid fa-code" style="color:#f59e0b;"></i> Original 18-Rule Script Check (${stock.passedChecks}/${stock.totalChecks} PASS)</summary>
        ${buildVcpChecksHtml(stock.checks)}
      </details>

      <!-- Actions -->
      <div class="swing-card-actions">
        <button class="btn-swing-radar" style="background:linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%); color:#fff;" onclick="addVcpPickToRadar('${stock.symbol}')">
          <i class="fa-solid fa-crosshairs"></i> + Add to Radar (Pivot Alert)
        </button>
        <button class="btn-swing-journal" onclick="logVcpPickToJournal('${stock.symbol}')">
          <i class="fa-solid fa-book-bookmark"></i> Log Trade
        </button>
      </div>
    </div>
  `;
}

function renderVcpCards() {
  const grid = document.getElementById('vcpCardsGrid');
  const countTag = document.getElementById('vcpFilterCountTag');
  if (!grid) return;

  if (!window.vcpScanResult) {
    if (countTag) countTag.textContent = 'Not scanned yet';
    return;
  }

  const list = getFilteredVcpList();

  if (countTag) {
    countTag.textContent = `Showing ${list.length} stock${list.length === 1 ? '' : 's'}`;
  }

  if (list.length === 0) {
    grid.innerHTML = `
      <div class="vcp-empty-state">
        <i class="fa-solid fa-filter-circle-xmark" style="font-size:32px; color:#f59e0b; margin-bottom:10px;"></i>
        <h3>No Stocks in This Filter Right Now</h3>
        <p>Try switching to <b>All VCP Setups</b> or scanning <b>NIFTY TOTAL MARKET (751 Stocks)</b> to capture mid-cap and small-cap VCP leaders.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = list.map(stock => buildVcpCardHtml(stock)).join('');
}

async function checkCustomVcpStock() {
  const input = document.getElementById('inputCustomVcpSymbol');
  const area = document.getElementById('customVcpResultArea');
  const btn = document.getElementById('btnCheckCustomVcp');
  const symbol = (input?.value || '').trim().toUpperCase();

  if (!symbol) {
    showToast('Please enter an NSE stock symbol (e.g. APOLLOHOSP, BEL, TRENT)', 'warning');
    return;
  }

  area.style.display = 'block';
  area.innerHTML = `<div class="placeholder-shimmer" style="height:100px; border-radius:var(--radius-sm);"></div>`;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Checking...`;
  }

  try {
    const res = await fetch('/api/vcp/check-custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to check stock');

    window.customVcpStock = data.stock;
    const s = data.stock;
    area.innerHTML = `
      <div style="background:var(--bg-subtle); border:1px solid ${s.isVcpCandidate ? s.tierColor : 'rgba(245,158,11,0.4)'}; border-radius:var(--radius-sm); padding:14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
          <div>
            <b style="font-size:15px;">${escapeHtml(s.symbol)}</b> — <span style="color:var(--text-secondary); font-size:12px;">${escapeHtml(s.name)} • CMP ₹${s.metrics.close.toFixed(2)} • Waves: <b>${escapeHtml(s.waves?.sequenceText || 'N/A')}</b> • Bar: ${s.asOfDate}</span>
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <span class="${s.isVcpCandidate ? 'vcp-pass-badge' : 'vcp-near-badge'}">${s.isVcpCandidate ? `${s.tierLabel} • ${s.vcpScore}/100` : `SCORE ${s.vcpScore}/100 • NOT VCP`}</span>
            <span class="vcp-mini-tag vcp-tag-strict">Script: ${s.passedChecks}/${s.totalChecks}</span>
            <button class="btn btn-secondary" onclick="document.getElementById('customVcpResultArea').style.display='none'" style="font-size:11px; padding:4px 8px;">Close</button>
          </div>
        </div>
        <div style="font-size:11px; font-weight:800; color:#a78bfa; margin:6px 0 4px;">MARK MINERVINI VCP CRITERIA</div>
        ${buildVcpChecksHtml(s.minerviniChecks)}
        <div style="font-size:11px; font-weight:800; color:#f59e0b; margin:10px 0 4px;">ORIGINAL 18-RULE STRICT SCRIPT</div>
        ${buildVcpChecksHtml(s.checks)}
        <div style="margin-top:10px; display:flex; gap:10px;">
          <button class="btn btn-primary" style="font-size:12px; background:linear-gradient(135deg, #8b5cf6, #6d28d9);" onclick="addVcpPickToRadar('${s.symbol}', true)">
            <i class="fa-solid fa-crosshairs"></i> + Add ${s.symbol} to Radar
          </button>
        </div>
      </div>
    `;
  } catch (err) {
    area.innerHTML = `<div style="padding:12px; background:rgba(244,63,94,0.1); border:1px solid rgba(244,63,94,0.3); border-radius:var(--radius-sm); color:var(--bearish); font-size:12px;"><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(err.message)}</div>`;
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `<i class="fa-solid fa-list-check"></i> Check VCP Setup`;
    }
  }
}

async function addVcpPickToRadar(symbol, useCustom = false) {
  let stock = null;
  if (useCustom && window.customVcpStock?.symbol === symbol) {
    stock = window.customVcpStock;
  } else if (window.vcpScanResult) {
    stock = (window.vcpScanResult.vcpSetups || []).find(s => s.symbol === symbol)
      || (window.vcpScanResult.candidates || []).find(s => s.symbol === symbol)
      || (window.vcpScanResult.nearMisses || []).find(s => s.symbol === symbol);
  }
  if (!stock) return;

  try {
    const res = await fetch('/api/vcp/add-to-radar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stock })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to add stock to Radar');
    showToast(`✅ ${stock.symbol} added to Radar with Pivot ₹${stock.levels.pivotHigh} alert!`, 'success');
    await loadActiveWatchlistData();
  } catch (err) {
    showToast(err.message, 'warning');
  }
}

function logVcpPickToJournal(symbol) {
  if (!window.vcpScanResult) return;
  const stock = (window.vcpScanResult.vcpSetups || []).find(s => s.symbol === symbol)
    || (window.vcpScanResult.candidates || []).find(s => s.symbol === symbol)
    || (window.vcpScanResult.nearMisses || []).find(s => s.symbol === symbol);
  if (!stock) return;

  const modal = document.getElementById('logTradeModal');
  if (!modal) return;

  const pivot = stock.levels.pivotHigh;
  const sl = stock.levels.suggestedStopLoss;
  const target = stock.levels.target3R || Number((pivot + (pivot - sl) * 3).toFixed(2));

  document.getElementById('editTradeId').value = '';
  document.getElementById('logTradeForm').reset();
  document.getElementById('logTradeModalTitle').innerHTML = `<i class="fa-solid fa-compress" style="color:#8b5cf6;"></i> Log VCP Setup (${stock.symbol})`;

  document.getElementById('jInputSymbol').value = stock.symbol;
  document.getElementById('jInputExchange').value = 'NSE';
  document.getElementById('jInputPattern').value = `${stock.tierLabel || 'Minervini VCP'} (${stock.waves?.sequenceText || ''})`;
  document.getElementById('jInputStatus').value = 'OPEN';
  document.getElementById('jInputEntry').value = pivot;
  document.getElementById('jInputSL').value = sl;
  document.getElementById('jInputTarget').value = target;
  document.getElementById('jInputQty').value = Math.max(1, Math.round(50000 / pivot));
  document.getElementById('jInputNotes').value = `[Minervini VCP] Score: ${stock.vcpScore}/100 | Waves: ${stock.waves?.sequenceText || 'N/A'} | Strict Script: ${stock.passedChecks}/${stock.totalChecks} | MCap: ₹${stock.metrics.marketCapCr} Cr | Risk: ${stock.levels.riskPct}%.`;
  document.getElementById('jExitPriceGroup').style.display = 'none';

  calculateJournalPositionSizing();
  modal.classList.add('active');
}

// =================== LIVE SIGNAL CHART TERMINAL (ANY STOCK / INDEX / TF) ===================
window.sigChartInstance = null;
window.sigChartData = null;
window.sigCurrentTimeframe = '15m';
window.sigAutoRefreshTimer = null;
window.sigLastActiveKey = null;
window.sigSeriesRefs = {};

function openSignalSymbol(sym) {
  const input = document.getElementById('sigSymbolInput');
  if (input) input.value = sym;
  document.querySelectorAll('#sigQuickChips .sig-chip').forEach(btn => {
    btn.classList.toggle('active', btn.textContent.trim().toUpperCase() === sym.toUpperCase());
  });
  loadSignalChart(true);
}

function selectSignalTimeframe(tf) {
  window.sigCurrentTimeframe = tf;
  document.querySelectorAll('#sigTimeframeRow .filter-pill').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tf === tf);
  });
  loadSignalChart(true);
}

function selectSignalStrategy(strategyId) {
  const sel = document.getElementById('sigStrategySelect');
  if (sel) sel.value = strategyId;
  loadSignalChart(true);
}

function toggleSignalAutoRefresh() {
  const btn = document.getElementById('btnSigAutoRefresh');
  if (window.sigAutoRefreshTimer) {
    clearInterval(window.sigAutoRefreshTimer);
    window.sigAutoRefreshTimer = null;
    if (btn) {
      btn.innerHTML = `<i class="fa-solid fa-bolt"></i> Live 15s: OFF`;
      btn.classList.remove('btn-primary');
      btn.classList.add('btn-secondary');
    }
    showToast('Live 15s signal chart auto-refresh paused.', 'info');
  } else {
    window.sigAutoRefreshTimer = setInterval(() => {
      const view = document.getElementById('signalChartView');
      if (view && view.style.display !== 'none') {
        loadSignalChart(false);
      }
    }, 15000);
    if (btn) {
      btn.innerHTML = `<i class="fa-solid fa-bolt"></i> Live 15s: ON`;
      btn.classList.remove('btn-secondary');
      btn.classList.add('btn-primary');
    }
    showToast('⚡ Live 15s auto-refresh enabled! Alerts will notify on new signals.', 'success');
  }
}

async function loadSignalChart(showLoader = true) {
  const sym = (document.getElementById('sigSymbolInput')?.value || 'NIFTY 50').trim().toUpperCase();
  const exchange = document.getElementById('sigExchangeSelect')?.value || 'NSE';
  const strategy = document.getElementById('sigStrategySelect')?.value || 'AUTO';
  const allowShort = document.getElementById('sigModeSelect')?.value || 'true';
  const tf = window.sigCurrentTimeframe || '15m';
  const banner = document.getElementById('sigActiveBanner');

  if (showLoader && banner) {
    banner.className = 'sig-active-banner flat';
    banner.innerHTML = `<div class="sig-active-placeholder"><i class="fa-solid fa-spinner fa-spin" style="color:#06b6d4;"></i> Fetching live ${escapeHtml(sym)} (${tf}) candles &amp; running zero-repaint backtest...</div>`;
  }

  try {
    const qs = new URLSearchParams({ symbol: sym, exchange, timeframe: tf, strategy, allowShort });
    const res = await fetch(`/api/signal-chart/analyze?${qs.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to load signal chart');

    window.sigChartData = data;

    // Alert user if a brand-new live entry signal just fired during auto-refresh
    const newKey = data.activeTrade ? `${data.symbol}-${data.timeframe}-${data.activeTrade.side}-${data.activeTrade.entryTime}` : `${data.symbol}-${data.timeframe}-FLAT`;
    if (!showLoader && window.sigLastActiveKey && window.sigLastActiveKey !== newKey && data.activeTrade) {
      showToast(`🚨 NEW ${data.activeTrade.side} SIGNAL on ${data.symbol} (${data.timeframeLabel}) @ ₹${data.activeTrade.entryPrice}!`, 'alert');
    }
    window.sigLastActiveKey = newKey;

    renderSignalHeaderAndStats(data);
    renderSignalChartCanvas(data);
    renderSignalComparison(data);
    renderSignalTradesTable(data);
  } catch (err) {
    if (banner) {
      banner.className = 'sig-active-banner short';
      banner.innerHTML = `<div style="color:#f43f5e; font-size:13px; font-weight:700;"><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(err.message)}</div>`;
    }
    showToast(err.message, 'error');
  }
}

function renderSignalHeaderAndStats(data) {
  const lb = data.latestBar;
  const bt = data.backtest;
  const at = data.activeTrade;

  const symBadge = document.getElementById('sigChartSymbolBadge');
  if (symBadge) symBadge.textContent = `${data.symbol} • ${data.timeframeLabel} • ${data.strategy.shortName}`;

  const updBadge = document.getElementById('sigChartUpdatedBadge');
  if (updBadge) {
    const t = new Date(data.updatedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    updBadge.innerHTML = `<i class="fa-solid fa-circle-dot" style="color:#10b981;"></i> Last Bar: ${escapeHtml(lb.label)} • Sync ${t} IST`;
  }

  // Active Trade Hero Banner
  const banner = document.getElementById('sigActiveBanner');
  if (banner) {
    if (at) {
      const isLong = at.side === 'LONG';
      const pnlPos = at.unrealizedPct >= 0;
      banner.className = `sig-active-banner ${isLong ? 'long' : 'short'}`;
      banner.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:4px;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <span style="font-size:16px; font-weight:900; color:${isLong ? '#10b981' : '#f43f5e'};">
              ${isLong ? '🟢 ACTIVE BUY (LONG)' : '🔴 ACTIVE SELL (SHORT)'} — ${escapeHtml(data.symbol)}
            </span>
            <span class="vcp-mini-tag" style="background:${pnlPos ? 'rgba(16,185,129,0.18)' : 'rgba(244,63,94,0.18)'}; color:${pnlPos ? '#10b981' : '#f43f5e'};">
              Live P&amp;L: ${pnlPos ? '+' : ''}${at.unrealizedPct}% (${at.unrealizedR >= 0 ? '+' : ''}${at.unrealizedR}R)
            </span>
            ${at.t1Hit ? `<span class="vcp-mini-tag vcp-tag-risk-ok">✅ T1 HIT • SL AT BREAKEVEN</span>` : ''}
          </div>
          <div style="font-size:12px; color:var(--text-secondary);">
            Entry Candle: <b>${escapeHtml(at.entryLabel)}</b> • Trigger: <b>${escapeHtml(at.entryReason)}</b> • Open for ${at.barsOpen} bar(s) • CMP: <b>₹${lb.close.toFixed(2)}</b>
          </div>
        </div>
        <div class="sig-active-levels">
          <div class="sig-lvl-pill"><span>ENTRY</span><b style="color:#06b6d4;">₹${at.entryPrice.toFixed(2)}</b></div>
          <div class="sig-lvl-pill"><span>${at.t1Hit ? 'SL (BE)' : 'STOP LOSS'}</span><b style="color:#f43f5e;">₹${at.currentSL.toFixed(2)}</b></div>
          <div class="sig-lvl-pill"><span>TARGET 1</span><b style="color:#22c55e;">₹${at.target1.toFixed(2)}</b></div>
          <div class="sig-lvl-pill"><span>TARGET 2</span><b style="color:#10b981;">₹${at.target2.toFixed(2)}</b></div>
          <div class="sig-lvl-pill"><span>RISK %</span><b>${at.riskPct.toFixed(2)}%</b></div>
        </div>
      `;
    } else {
      banner.className = 'sig-active-banner flat';
      banner.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:4px;">
          <div style="font-size:15px; font-weight:800; color:var(--text-primary);">
            ⚪ FLAT — No Open ${escapeHtml(data.strategy.shortName)} Signal on ${escapeHtml(data.symbol)} (${data.timeframeLabel})
          </div>
          <div style="font-size:12px; color:var(--text-secondary);">
            Waiting for fresh high-confluence candle close. Current CMP: <b>₹${lb.close.toFixed(2)}</b> (${lb.changePct >= 0 ? '+' : ''}${lb.changePct}%)
          </div>
        </div>
        <div class="sig-active-levels">
          <div class="sig-lvl-pill"><span>SUPERTREND</span><b style="color:${lb.supertrendDir === 'BULLISH' ? '#10b981' : '#f43f5e'};">${lb.supertrendDir}</b></div>
          <div class="sig-lvl-pill"><span>RSI (14)</span><b>${lb.rsi14 ?? '--'}</b></div>
          <div class="sig-lvl-pill"><span>ADX (14)</span><b>${lb.adx14 ?? '--'}</b></div>
          <div class="sig-lvl-pill"><span>VWAP</span><b>${lb.vwap !== null ? '₹' + lb.vwap.toFixed(1) : '--'}</b></div>
        </div>
      `;
    }
  }

  // Honest Backtest KPI Strip
  const wrEl = document.getElementById('sigStatWinRate');
  wrEl.textContent = bt.totalTrades > 0 ? `${bt.winRate}%` : '--%';
  wrEl.className = `sb-value ${bt.winRate >= 60 ? 'text-bullish' : bt.winRate >= 50 ? 'text-accent' : 'text-bearish'}`;
  document.getElementById('sigStatWinLoss').textContent = `${bt.wins} Wins / ${bt.losses} Losses (${bt.totalTrades} total)`;

  document.getElementById('sigStatPF').textContent = bt.totalTrades > 0 ? bt.profitFactor.toFixed(2) : '--';
  const edgeEl = document.getElementById('sigStatEdge');
  edgeEl.textContent = bt.edgeVerdict;
  edgeEl.style.color = bt.edgeColor;
  edgeEl.style.fontWeight = '800';

  const expEl = document.getElementById('sigStatExp');
  expEl.textContent = bt.totalTrades > 0 ? `${bt.expectancyR >= 0 ? '+' : ''}${bt.expectancyR} R` : '-- R';
  expEl.className = `sb-value ${bt.expectancyR >= 0 ? 'text-bullish' : 'text-bearish'}`;

  const retEl = document.getElementById('sigStatReturn');
  retEl.textContent = bt.totalTrades > 0 ? `${bt.totalReturnPct >= 0 ? '+' : ''}${bt.totalReturnPct}%` : '--%';
  retEl.className = `sb-value ${bt.totalReturnPct >= 0 ? 'text-bullish' : 'text-bearish'}`;
  document.getElementById('sigStatAvgWL').textContent = `Avg W: +${bt.avgWinPct}% / L: ${bt.avgLossPct}%`;

  document.getElementById('sigStatDD').textContent = bt.totalTrades > 0 ? `-${bt.maxDrawdownPct}%` : '--%';
  document.getElementById('sigStatBars').textContent = `${data.candlesCount} Bars (${data.timeframeLabel})`;
}

function renderSignalChartCanvas(data) {
  const container = document.getElementById('sigMainChartContainer');
  if (!container || !window.LightweightCharts) return;

  if (window.sigChartInstance) {
    try { window.sigChartInstance.remove(); } catch (_) {}
    window.sigChartInstance = null;
  }
  container.innerHTML = '';

  const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
  const bg = isDark ? '#0b1019' : '#ffffff';
  const textCol = isDark ? '#94a3b8' : '#475569';
  const gridCol = isDark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.06)';
  const borderCol = isDark ? '#1f2c42' : '#e2e8f0';

  const chart = LightweightCharts.createChart(container, {
    width: container.clientWidth || 900,
    height: window.innerWidth <= 768 ? 360 : 500,
    layout: { background: { color: bg }, textColor: textCol },
    grid: { vertLines: { color: gridCol }, horzLines: { color: gridCol } },
    crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
    rightPriceScale: { borderColor: borderCol, scaleMargins: { top: 0.08, bottom: 0.22 } },
    timeScale: {
      borderColor: borderCol,
      timeVisible: data.isIntraday,
      secondsVisible: false
    },
    localization: {
      timeFormatter: (time) => {
        if (typeof time === 'number') {
          return new Date(time * 1000).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
        }
        return String(time);
      }
    }
  });

  // Main Candlesticks
  const candleSeries = chart.addCandlestickSeries({
    upColor: '#10b981',
    downColor: '#f43f5e',
    borderVisible: false,
    wickUpColor: '#10b981',
    wickDownColor: '#f43f5e'
  });
  candleSeries.setData(data.candles);

  // Volume Histogram pinned at bottom
  const volSeries = chart.addHistogramSeries({
    priceFormat: { type: 'volume' },
    priceScaleId: 'vol'
  });
  chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  volSeries.setData(data.volumes);

  // Overlays
  const ema9Series = chart.addLineSeries({ color: '#38bdf8', lineWidth: 1.5, title: 'EMA 9', priceLineVisible: false, lastValueVisible: false });
  const ema21Series = chart.addLineSeries({ color: '#f59e0b', lineWidth: 1.5, title: 'EMA 21', priceLineVisible: false, lastValueVisible: false });
  const ema200Series = chart.addLineSeries({ color: '#a78bfa', lineWidth: 2, title: 'EMA 200', priceLineVisible: false, lastValueVisible: true });
  const stSeries = chart.addLineSeries({ lineWidth: 2, title: 'ST(10,3)', priceLineVisible: false, lastValueVisible: false });
  const vwapSeries = chart.addLineSeries({ color: '#eab308', lineWidth: 1.5, lineStyle: LightweightCharts.LineStyle.Dashed, title: 'VWAP', priceLineVisible: false, lastValueVisible: false });
  const bbUpSeries = chart.addLineSeries({ color: 'rgba(148,163,184,0.6)', lineWidth: 1, lineStyle: LightweightCharts.LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false });
  const bbMidSeries = chart.addLineSeries({ color: 'rgba(148,163,184,0.45)', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
  const bbLowSeries = chart.addLineSeries({ color: 'rgba(148,163,184,0.6)', lineWidth: 1, lineStyle: LightweightCharts.LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false });

  ema9Series.setData(data.overlays.ema9 || []);
  ema21Series.setData(data.overlays.ema21 || []);
  ema200Series.setData(data.overlays.ema200 || []);
  stSeries.setData(data.overlays.supertrend || []);
  vwapSeries.setData(data.overlays.vwap || []);
  bbUpSeries.setData(data.overlays.bbUpper || []);
  bbMidSeries.setData(data.overlays.bbMid || []);
  bbLowSeries.setData(data.overlays.bbLower || []);

  window.sigSeriesRefs = { candleSeries, ema9Series, ema21Series, ema200Series, stSeries, vwapSeries, bbUpSeries, bbMidSeries, bbLowSeries };

  // Auto-enable Bollinger when Mean Reversion is selected
  const bbChk = document.getElementById('ovlBb');
  if (bbChk && data.strategy.id === 'MEAN_REVERSION') bbChk.checked = true;
  toggleSignalOverlays();

  // Exact Candle Entry / T1 / Exit Markers (strictly sorted by time)
  const markers = (data.markers || []).slice().sort((a, b) => {
    if (typeof a.time === 'number' && typeof b.time === 'number') return a.time - b.time;
    return String(a.time).localeCompare(String(b.time));
  });
  candleSeries.setMarkers(markers);

  // Horizontal Price Lines for Active Open Trade
  if (data.activeTrade) {
    const at = data.activeTrade;
    candleSeries.createPriceLine({ price: at.entryPrice, color: '#06b6d4', lineWidth: 2, lineStyle: LightweightCharts.LineStyle.Dashed, axisLabelVisible: true, title: `${at.side} ENTRY` });
    candleSeries.createPriceLine({ price: at.currentSL, color: '#f43f5e', lineWidth: 2, lineStyle: LightweightCharts.LineStyle.Solid, axisLabelVisible: true, title: at.t1Hit ? 'SL (BE)' : 'STOP LOSS' });
    candleSeries.createPriceLine({ price: at.target1, color: '#22c55e', lineWidth: 1.5, lineStyle: LightweightCharts.LineStyle.Dotted, axisLabelVisible: true, title: 'T1 (50%)' });
    candleSeries.createPriceLine({ price: at.target2, color: '#10b981', lineWidth: 2, lineStyle: LightweightCharts.LineStyle.Dashed, axisLabelVisible: true, title: 'T2 (FULL)' });
  }

  // Interactive Crosshair OHLC + Indicator Legend
  const legend = document.getElementById('sigChartLegend');
  const setLegendText = (candle, e9, e21, e200, st, vw) => {
    if (!legend || !candle) return;
    const up = candle.close >= candle.open;
    const col = up ? '#10b981' : '#f43f5e';
    legend.innerHTML = `
      <span><b style="color:var(--text-primary);">${escapeHtml(data.symbol)} (${data.timeframeLabel})</b></span>
      <span>O <b style="color:${col};">${candle.open}</b></span>
      <span>H <b style="color:${col};">${candle.high}</b></span>
      <span>L <b style="color:${col};">${candle.low}</b></span>
      <span>C <b style="color:${col};">${candle.close}</b></span>
      ${e9 !== undefined ? `<span style="color:#38bdf8;">EMA9: <b>${e9}</b></span>` : ''}
      ${e21 !== undefined ? `<span style="color:#f59e0b;">EMA21: <b>${e21}</b></span>` : ''}
      ${e200 !== undefined ? `<span style="color:#a78bfa;">EMA200: <b>${e200}</b></span>` : ''}
      ${st !== undefined ? `<span style="color:#10b981;">ST: <b>${st}</b></span>` : ''}
      ${vw !== undefined ? `<span style="color:#eab308;">VWAP: <b>${vw}</b></span>` : ''}
    `;
  };

  const last = data.candles[data.candles.length - 1];
  setLegendText(last, data.latestBar.ema9 ?? undefined, data.latestBar.ema21 ?? undefined, data.latestBar.ema200 ?? undefined, data.latestBar.supertrend ?? undefined, data.latestBar.vwap ?? undefined);

  chart.subscribeCrosshairMove(param => {
    if (!param || !param.time) return;
    const c = param.seriesData.get(candleSeries);
    if (!c) return;
    const e9 = param.seriesData.get(ema9Series)?.value;
    const e21 = param.seriesData.get(ema21Series)?.value;
    const e200 = param.seriesData.get(ema200Series)?.value;
    const st = param.seriesData.get(stSeries)?.value;
    const vw = param.seriesData.get(vwapSeries)?.value;
    setLegendText(c, e9, e21, e200, st, vw);
  });

  // Focus smoothly on the most recent 140 bars so BUY/SELL markers read clearly
  const total = data.candles.length;
  if (total > 140) {
    chart.timeScale().setVisibleLogicalRange({ from: total - 140, to: total + 5 });
  } else {
    chart.timeScale().fitContent();
  }

  window.sigChartInstance = chart;
  if (!window.sigResizeBound) {
    window.addEventListener('resize', () => {
      const el = document.getElementById('sigMainChartContainer');
      if (window.sigChartInstance && el && el.clientWidth > 0) {
        window.sigChartInstance.applyOptions({ width: el.clientWidth });
      }
    });
    window.sigResizeBound = true;
  }
}

function toggleSignalOverlays() {
  const r = window.sigSeriesRefs;
  if (!r || !r.ema9Series) return;
  const showEma921 = document.getElementById('ovlEma921')?.checked ?? true;
  const showEma200 = document.getElementById('ovlEma200')?.checked ?? true;
  const showSt = document.getElementById('ovlSupertrend')?.checked ?? true;
  const showVwap = document.getElementById('ovlVwap')?.checked ?? true;
  const showBb = document.getElementById('ovlBb')?.checked ?? false;

  r.ema9Series.applyOptions({ visible: showEma921 });
  r.ema21Series.applyOptions({ visible: showEma921 });
  r.ema200Series.applyOptions({ visible: showEma200 });
  r.stSeries.applyOptions({ visible: showSt });
  r.vwapSeries.applyOptions({ visible: showVwap });
  r.bbUpSeries.applyOptions({ visible: showBb });
  r.bbMidSeries.applyOptions({ visible: showBb });
  r.bbLowSeries.applyOptions({ visible: showBb });
}

function renderSignalComparison(data) {
  const grid = document.getElementById('sigComparisonGrid');
  if (!grid || !data.comparison) return;

  grid.innerHTML = data.comparison.map(item => {
    const active = item.strategyId === data.strategy.id;
    return `
      <div class="sig-comp-card ${active ? 'selected' : ''}" onclick="selectSignalStrategy('${item.strategyId}')">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <b style="font-size:12px; color:var(--text-primary);">${escapeHtml(item.shortName)}</b>
          ${active ? `<span style="font-size:9px; font-weight:800; color:#06b6d4;">ACTIVE</span>` : ''}
        </div>
        <div style="display:flex; justify-content:space-between; font-family:var(--font-mono); font-size:12px; margin-bottom:4px;">
          <span>WR: <b class="${item.winRate >= 60 ? 'text-bullish' : item.winRate >= 50 ? 'text-accent' : 'text-bearish'}">${item.winRate}%</b></span>
          <span>PF: <b>${item.profitFactor}</b></span>
          <span>Ret: <b class="${item.totalReturnPct >= 0 ? 'text-bullish' : 'text-bearish'}">${item.totalReturnPct >= 0 ? '+' : ''}${item.totalReturnPct}%</b></span>
        </div>
        <div style="display:flex; justify-content:space-between; font-size:10px; color:var(--text-muted);">
          <span>${item.totalTrades} trades • ${item.expectancyR >= 0 ? '+' : ''}${item.expectancyR}R</span>
          <span style="color:${item.edgeColor}; font-weight:800;">${item.edgeVerdict}</span>
        </div>
      </div>
    `;
  }).join('');
}

function renderSignalTradesTable(data) {
  const tbody = document.getElementById('sigTradesTableBody');
  const tag = document.getElementById('sigTradesCountTag');
  const trades = data.trades || [];
  if (tag) tag.textContent = `${data.backtest.totalTrades} closed trades (showing latest ${trades.length})`;
  if (!tbody) return;

  if (trades.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:24px; color:var(--text-muted);">No closed signals yet on ${escapeHtml(data.symbol)} (${data.timeframeLabel}) with this strategy. Try another timeframe or strategy.</td></tr>`;
    return;
  }

  tbody.innerHTML = trades.map(t => {
    const isLong = t.side === 'LONG';
    const isWin = t.result === 'WIN';
    const pnlPos = t.pnlPct >= 0;
    return `
      <tr>
        <td><span class="vcp-mini-tag" style="background:${isLong ? 'rgba(16,185,129,0.16)' : 'rgba(244,63,94,0.16)'}; color:${isLong ? '#10b981' : '#f43f5e'};">${isLong ? '↗ LONG' : '↘ SHORT'}</span></td>
        <td style="font-size:11px; white-space:nowrap;">${escapeHtml(t.entryLabel)}</td>
        <td style="font-family:var(--font-mono); font-weight:700;">₹${t.entryPrice.toFixed(2)}</td>
        <td style="font-family:var(--font-mono); color:#f43f5e;">₹${t.stopLoss.toFixed(2)}</td>
        <td style="font-family:var(--font-mono); font-size:11px; color:#10b981;">₹${t.target1.toFixed(1)} / ₹${t.target2.toFixed(1)}</td>
        <td style="font-size:11px; white-space:nowrap;">${escapeHtml(t.exitLabel)}</td>
        <td style="font-family:var(--font-mono); font-weight:700;">₹${t.exitPrice.toFixed(2)}</td>
        <td style="font-size:11px;">${escapeHtml(t.exitReason)}</td>
        <td>
          <span class="vcp-mini-tag" style="background:${isWin ? 'rgba(16,185,129,0.15)' : 'rgba(244,63,94,0.15)'}; color:${isWin ? '#10b981' : '#f43f5e'};">
            ${t.result} ${pnlPos ? '+' : ''}${t.pnlPct}% (${t.rMultiple >= 0 ? '+' : ''}${t.rMultiple}R)
          </span>
        </td>
      </tr>
    `;
  }).join('');
}

// =================== LIVE OPTIONS CHAIN (CE/PE) & 15-20 PT SCALP TERMINAL ===================
window.optChainData = null;
window.optSelectedIdentifier = null;
window.optSelectedLabel = '';
window.optSelectedType = 'CE';
window.optSelectedLot = 75;
window.optTfMinutes = 3;
window.optChartInstance = null;
window.optAutoTimer = null;
window.optLastActiveKey = null;
window.optRecommendedIds = new Set();

function setOptPts(tgt, sl) {
  const tEl = document.getElementById('optTargetPts');
  const sEl = document.getElementById('optRiskPts');
  if (tEl) tEl.value = tgt;
  if (sEl) sEl.value = sl;
  document.querySelectorAll('.opt-preset-chips .sig-chip').forEach(btn => {
    btn.classList.toggle('active', btn.textContent.trim() === `${tgt} / ${sl}`);
  });
  if (window.optSelectedIdentifier) loadOptionStrikeChart(true);
  loadOptionAdvisor();
  loadOptionProxyBacktest();
}

function selectOptTimeframe(mins) {
  window.optTfMinutes = mins;
  document.querySelectorAll('#optTfRow .filter-pill').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.tf) === mins);
  });
  if (window.optSelectedIdentifier) loadOptionStrikeChart(true);
  loadOptionAdvisor();
}

function toggleOptAutoRefresh() {
  const btn = document.getElementById('btnOptAutoRefresh');
  if (window.optAutoTimer) {
    clearInterval(window.optAutoTimer);
    window.optAutoTimer = null;
    if (btn) {
      btn.innerHTML = `<i class="fa-solid fa-bolt"></i> Live 10s: OFF`;
      btn.classList.remove('btn-primary');
      btn.classList.add('btn-secondary');
    }
    showToast('Live 10s options auto-refresh paused.', 'info');
  } else {
    window.optAutoTimer = setInterval(() => {
      const view = document.getElementById('optionsView');
      if (view && view.style.display !== 'none') {
        loadOptionsChain(false);
        if (window.optSelectedIdentifier) loadOptionStrikeChart(false);
      }
    }, 10000);
    if (btn) {
      btn.innerHTML = `<i class="fa-solid fa-bolt"></i> Live 10s: ON`;
      btn.classList.remove('btn-secondary');
      btn.classList.add('btn-primary');
    }
    showToast('⚡ Live 10s Options Chain & CE/PE Chart refresh ON!', 'success');
  }
}

async function loadOptionsChain(autoSelectAtm = true) {
  const symbol = document.getElementById('optSymbolSelect')?.value || 'NIFTY';
  const expirySel = document.getElementById('optExpirySelect');
  const requestedExpiry = (expirySel && expirySel.dataset.forSymbol === symbol) ? expirySel.value : '';

  try {
    const qs = new URLSearchParams({ symbol, window: '10' });
    if (requestedExpiry) qs.set('expiry', requestedExpiry);

    const res = await fetch(`/api/options/chain?${qs.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to load NSE option chain');

    window.optChainData = data;
    window.optSelectedLot = data.lotSize || 75;

    // Populate expiry dropdown if changed index or empty
    if (expirySel && (expirySel.dataset.forSymbol !== data.symbol || expirySel.options.length <= 1)) {
      expirySel.innerHTML = (data.expiryDates || []).map(e => `<option value="${escapeHtml(e)}" ${e === data.activeExpiry ? 'selected' : ''}>${escapeHtml(e)}</option>`).join('');
      expirySel.dataset.forSymbol = data.symbol;
    }

    renderOptionsAnalyticsAndTable(data);

    // Run Smart Strike Advisor & 30-Day Spot-Proxy Backtest when loading/changing index/expiry
    if (autoSelectAtm) {
      loadOptionAdvisor();
      loadOptionProxyBacktest();
    }

    // Auto-select ATM CE on first load (or after switching index/expiry)
    if (autoSelectAtm && (!window.optSelectedIdentifier || !data.strikes.some(s => s.CE?.identifier === window.optSelectedIdentifier || s.PE?.identifier === window.optSelectedIdentifier))) {
      const pick = data.atmPicks?.CE || data.atmPicks?.PE;
      if (pick?.identifier) {
        selectOptionStrike(pick.identifier, `${data.symbol} ${pick.strikePrice} CE`, 'CE', data.lotSize);
      }
    }
  } catch (err) {
    showToast(err.message, 'error');
    const tbody = document.getElementById('optChainTableBody');
    if (tbody) tbody.innerHTML = `<tr><td colspan="11" style="text-align:center; padding:24px; color:#f43f5e;">${escapeHtml(err.message)}</td></tr>`;
  }
}

function renderOptionsAnalyticsAndTable(data) {
  const a = data.analytics;
  document.getElementById('optSpotBadge').textContent = `${data.symbol} Spot: ${data.spot.toLocaleString('en-IN')} • Exp ${data.activeExpiry}`;
  document.getElementById('optTimeBadge').innerHTML = `<i class="fa-solid fa-circle-dot" style="color:#10b981;"></i> NSE: ${escapeHtml(data.nseTimestamp)}`;

  document.getElementById('optStatSpot').textContent = data.spot.toLocaleString('en-IN');
  document.getElementById('optStatAtm').textContent = `ATM: ${data.atmStrike} • Lot ${data.lotSize}`;

  const pcrEl = document.getElementById('optStatPcr');
  pcrEl.textContent = a.pcr.toFixed(2);
  pcrEl.style.color = a.biasColor;
  const biasEl = document.getElementById('optStatBias');
  biasEl.textContent = a.marketBias;
  biasEl.style.color = a.biasColor;
  biasEl.style.fontWeight = '800';

  document.getElementById('optStatMaxPain').textContent = a.maxPain ?? '--';
  document.getElementById('optStatSupport').textContent = a.supportStrike ?? '--';
  document.getElementById('optStatSupportOi').textContent = `PE OI: ${Math.round((a.supportPeOI || 0) / 1000)}k`;
  document.getElementById('optStatResistance').textContent = a.resistanceStrike ?? '--';
  document.getElementById('optStatResistanceOi').textContent = `CE OI: ${Math.round((a.resistanceCeOI || 0) / 1000)}k`;

  // Quick 1-click ATM CE & PE buttons
  const atmRow = document.getElementById('optQuickAtmRow');
  if (atmRow && data.atmPicks) {
    const ce = data.atmPicks.CE;
    const pe = data.atmPicks.PE;
    atmRow.innerHTML = `
      ${ce ? `<button class="opt-ltp-btn ce ${window.optSelectedIdentifier === ce.identifier ? 'selected' : ''}" onclick="selectOptionStrike('${ce.identifier}', '${data.symbol} ${ce.strikePrice} CE', 'CE', ${data.lotSize})"><i class="fa-solid fa-arrow-trend-up"></i> ATM ${ce.strikePrice} CE • ₹${ce.ltp}</button>` : ''}
      ${pe ? `<button class="opt-ltp-btn pe ${window.optSelectedIdentifier === pe.identifier ? 'selected' : ''}" onclick="selectOptionStrike('${pe.identifier}', '${data.symbol} ${pe.strikePrice} PE', 'PE', ${data.lotSize})"><i class="fa-solid fa-arrow-trend-down"></i> ATM ${pe.strikePrice} PE • ₹${pe.ltp}</button>` : ''}
    `;
  }

  document.getElementById('optChainCountTag').textContent = `${data.strikes.length} strikes around ATM ${data.atmStrike}`;

  const tbody = document.getElementById('optChainTableBody');
  if (!tbody) return;

  tbody.innerHTML = data.strikes.map(row => {
    const ce = row.CE;
    const pe = row.PE;
    const isRes = row.strikePrice === a.resistanceStrike;
    const isSup = row.strikePrice === a.supportStrike;
    const ceSel = ce && window.optSelectedIdentifier === ce.identifier;
    const peSel = pe && window.optSelectedIdentifier === pe.identifier;

    const fmtOI = (v) => v ? (v >= 100000 ? (v / 100000).toFixed(2) + 'L' : Math.round(v / 1000) + 'k') : '--';
    const fmtChg = (v) => v ? `<span class="${v > 0 ? 'text-bullish' : 'text-bearish'}">${v > 0 ? '+' : ''}${fmtOI(Math.abs(v))}</span>` : '--';

    return `
      <tr class="${row.isATM ? 'opt-atm-row' : ''}">
        <td class="${ce?.isITM ? 'opt-itm-ce' : ''}">${ce ? fmtOI(ce.oi) : '--'}${isRes ? '<span class="opt-wall-badge opt-wall-res">RES</span>' : ''}</td>
        <td class="${ce?.isITM ? 'opt-itm-ce' : ''}">${ce ? fmtChg(ce.chgOi) : '--'}</td>
        <td class="${ce?.isITM ? 'opt-itm-ce' : ''}">${ce ? ce.iv.toFixed(1) : '--'}</td>
        <td class="${ce?.isITM ? 'opt-itm-ce' : ''}">${ce ? fmtOI(ce.volume) : '--'}</td>
        <td class="${ce?.isITM ? 'opt-itm-ce' : ''}">
          ${ce ? `<button class="opt-ltp-btn ce ${ceSel ? 'selected' : ''}" onclick="selectOptionStrike('${ce.identifier}', '${data.symbol} ${row.strikePrice} CE', 'CE', ${data.lotSize})">₹${ce.ltp.toFixed(2)} <i class="fa-solid fa-chart-line" style="font-size:10px;"></i></button>${window.optRecommendedIds.has(ce.identifier) ? '<span class="opt-pick-badge">★ PICK</span>' : ''}` : '--'}
        </td>
        <td class="opt-strike-cell">${row.strikePrice}${row.isATM ? ' ★' : ''}</td>
        <td class="${pe?.isITM ? 'opt-itm-pe' : ''}">
          ${pe ? `<button class="opt-ltp-btn pe ${peSel ? 'selected' : ''}" onclick="selectOptionStrike('${pe.identifier}', '${data.symbol} ${row.strikePrice} PE', 'PE', ${data.lotSize})">₹${pe.ltp.toFixed(2)} <i class="fa-solid fa-chart-line" style="font-size:10px;"></i></button>${window.optRecommendedIds.has(pe.identifier) ? '<span class="opt-pick-badge">★ PICK</span>' : ''}` : '--'}
        </td>
        <td class="${pe?.isITM ? 'opt-itm-pe' : ''}">${pe ? fmtOI(pe.volume) : '--'}</td>
        <td class="${pe?.isITM ? 'opt-itm-pe' : ''}">${pe ? pe.iv.toFixed(1) : '--'}</td>
        <td class="${pe?.isITM ? 'opt-itm-pe' : ''}">${pe ? fmtChg(pe.chgOi) : '--'}</td>
        <td class="${pe?.isITM ? 'opt-itm-pe' : ''}">${pe ? fmtOI(pe.oi) : '--'}${isSup ? '<span class="opt-wall-badge opt-wall-sup">SUP</span>' : ''}</td>
      </tr>
    `;
  }).join('');
}

function selectOptionStrike(identifier, label, optionType, lotSize) {
  window.optSelectedIdentifier = identifier;
  window.optSelectedLabel = label;
  window.optSelectedType = optionType;
  window.optSelectedLot = lotSize || 75;
  if (window.optChainData) renderOptionsAnalyticsAndTable(window.optChainData);
  loadOptionStrikeChart(true);
}

async function loadOptionStrikeChart(showLoader = true) {
  if (!window.optSelectedIdentifier) return;
  const targetPts = Number(document.getElementById('optTargetPts')?.value) || 18;
  const riskPts = Number(document.getElementById('optRiskPts')?.value) || 18;
  const tf = window.optTfMinutes || 3;
  const banner = document.getElementById('optActiveBanner');

  if (showLoader && banner) {
    banner.className = 'sig-active-banner flat';
    banner.innerHTML = `<div class="sig-active-placeholder"><i class="fa-solid fa-spinner fa-spin" style="color:#f97316;"></i> Loading live ${escapeHtml(window.optSelectedLabel)} (${tf}m) intraday chart &amp; ${targetPts}/${riskPts}pt signals...</div>`;
  }

  try {
    const qs = new URLSearchParams({
      identifier: window.optSelectedIdentifier,
      tf: String(tf),
      targetPts: String(targetPts),
      riskPts: String(riskPts),
      lotSize: String(window.optSelectedLot)
    });
    const res = await fetch(`/api/options/chart?${qs.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to load option chart');

    // Toast alert if a brand-new BUY triggers while auto-refreshing
    const key = data.activeTrade ? `${data.identifier}-${data.activeTrade.entryTime}` : `${data.identifier}-FLAT`;
    if (!showLoader && window.optLastActiveKey && window.optLastActiveKey !== key && data.activeTrade) {
      showToast(`🚨 NEW SCALP BUY on ${window.optSelectedLabel} @ ₹${data.activeTrade.entryPrice} | TGT ₹${data.activeTrade.targetPrice} / SL ₹${data.activeTrade.slPrice}!`, 'alert');
    }
    window.optLastActiveKey = key;

    renderOptionChartBannerAndStats(data);
    renderOptionChartCanvas(data);
    renderOptionTradesTable(data);
  } catch (err) {
    if (banner) {
      banner.className = 'sig-active-banner short';
      banner.innerHTML = `<div style="color:#f43f5e; font-weight:700; font-size:13px;"><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(err.message)}</div>`;
    }
    showToast(err.message, 'error');
  }
}

function renderOptionChartBannerAndStats(data) {
  const lb = data.latestBar;
  const st = data.stats;
  const at = data.activeTrade;
  const banner = document.getElementById('optActiveBanner');

  if (banner) {
    if (at) {
      const pos = at.livePoints >= 0;
      banner.className = `sig-active-banner ${pos ? 'long' : 'short'}`;
      banner.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:4px;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <span style="font-size:16px; font-weight:900; color:#10b981;">🟢 ACTIVE BUY — ${escapeHtml(window.optSelectedLabel)} (${data.timeframeMinutes}m)</span>
            <span class="vcp-mini-tag" style="background:${pos ? 'rgba(16,185,129,0.18)' : 'rgba(244,63,94,0.18)'}; color:${pos ? '#10b981' : '#f43f5e'};">
              ${pos ? '+' : ''}${at.livePoints.toFixed(2)} pts (${pos ? '+' : ''}₹${at.livePnlPerLot.toLocaleString('en-IN')}/lot)
            </span>
          </div>
          <div style="font-size:12px; color:var(--text-secondary);">
            Entry Time: <b>${escapeHtml(at.entryLabel)} IST</b> • Trigger: <b>${escapeHtml(at.entryReason)}</b> • <b>${at.ptsToTarget} pts</b> to Target / <b>${at.ptsToSL} pts</b> to SL
          </div>
        </div>
        <div class="sig-active-levels">
          <div class="sig-lvl-pill"><span>BUY ENTRY</span><b style="color:#06b6d4;">₹${at.entryPrice.toFixed(2)}</b></div>
          <div class="sig-lvl-pill"><span>TARGET (+${data.targetPts})</span><b style="color:#10b981;">₹${at.targetPrice.toFixed(2)}</b></div>
          <div class="sig-lvl-pill"><span>STOP (-${data.riskPts})</span><b style="color:#f43f5e;">₹${at.slPrice.toFixed(2)}</b></div>
          <div class="sig-lvl-pill"><span>LIVE LTP</span><b>₹${lb.close.toFixed(2)}</b></div>
        </div>
      `;
    } else {
      banner.className = 'sig-active-banner flat';
      banner.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:4px;">
          <div style="font-size:15px; font-weight:800; color:var(--text-primary);">
            ⚪ ${escapeHtml(window.optSelectedLabel)} (${data.timeframeMinutes}m) — Waiting for Momentum Scalp Entry
          </div>
          <div style="font-size:12px; color:var(--text-secondary);">
            LTP: <b>₹${lb.close.toFixed(2)}</b> (${lb.dayChangePts >= 0 ? '+' : ''}${lb.dayChangePts} pts vs prev close) • Plan: <b>+${data.targetPts} pt Target / -${data.riskPts} pt SL</b> (₹${data.riskRupeesPerLot.toLocaleString('en-IN')} per lot)
          </div>
        </div>
        <div class="sig-active-levels">
          <div class="sig-lvl-pill"><span>SUPERTREND</span><b style="color:${lb.supertrendDir === 'BULLISH' ? '#10b981' : '#f43f5e'};">${lb.supertrendDir}</b></div>
          <div class="sig-lvl-pill"><span>RSI (14)</span><b>${lb.rsi14 ?? '--'}</b></div>
          <div class="sig-lvl-pill"><span>EMA 9 / 21</span><b style="font-size:11.5px;">${lb.ema9 ?? '--'} / ${lb.ema21 ?? '--'}</b></div>
          <div class="sig-lvl-pill"><span>TWAP</span><b>₹${lb.twap.toFixed(1)}</b></div>
        </div>
      `;
    }
  }

  const wrEl = document.getElementById('optScalpWR');
  wrEl.textContent = st.totalTrades > 0 ? `${st.winRate}%` : '--%';
  wrEl.className = `sb-value ${st.winRate >= 55 ? 'text-bullish' : 'text-accent'}`;
  document.getElementById('optScalpWL').textContent = `${st.wins} Target / ${st.losses} SL${st.profitFactor ? ` • PF ${st.profitFactor}` : ''}`;

  const ptsEl = document.getElementById('optScalpPts');
  ptsEl.textContent = `${st.netPoints >= 0 ? '+' : ''}${st.netPoints} pts`;
  ptsEl.className = `sb-value ${st.netPoints >= 0 ? 'text-bullish' : 'text-bearish'}`;
  document.getElementById('optScalpRupees').textContent = `${st.netPnlPerLot >= 0 ? '+' : ''}₹${st.netPnlPerLot.toLocaleString('en-IN')} / lot${st.avgHoldMins ? ` • Avg ${st.avgHoldMins}m` : ''}`;

  // Render Reason to Buy Checklist Card
  const rCard = document.getElementById('optReasonCard');
  if (rCard && data.reasonToBuy) {
    const rb = data.reasonToBuy;
    rCard.style.display = 'block';
    rCard.style.borderLeft = `4px solid ${rb.color}`;
    const vEl = document.getElementById('optReasonVerdict');
    vEl.textContent = rb.verdict;
    vEl.style.color = rb.color;
    vEl.style.background = `${rb.color}1f`;
    vEl.style.border = `1px solid ${rb.color}55`;
    document.getElementById('optReasonScore').textContent = `ENTRY SCORE: ${rb.score}/100 (${rb.passedCount}/${rb.totalCount} PASS)`;
    document.getElementById('optReasonScore').style.color = rb.color;
    document.getElementById('optReasonSummary').textContent = rb.summary;
    document.getElementById('optReasonChecks').innerHTML = (rb.checklist || []).map(c => `
      <div class="vcp-check-item ${c.pass ? 'pass' : 'fail'}">
        <span>${c.pass ? '✅' : '❌'} ${escapeHtml(c.label)}</span>
        <span class="vcp-check-val">${escapeHtml(c.actual)}</span>
      </div>
    `).join('');
  }

  document.getElementById('optScalpTgtInfo').textContent = `+${data.targetPts} pts`;
  document.getElementById('optScalpTgtRs').textContent = `+₹${data.targetRupeesPerLot.toLocaleString('en-IN')} / lot`;
  document.getElementById('optScalpSlInfo').textContent = `-${data.riskPts} pts`;
  document.getElementById('optScalpSlRs').textContent = `-₹${data.riskRupeesPerLot.toLocaleString('en-IN')} / lot`;
  document.getElementById('optScalpTicks').textContent = data.ticksCount.toLocaleString('en-IN');
  document.getElementById('optScalpBars').textContent = `${data.candlesCount} candles (${data.timeframeMinutes}m)`;
}

function renderOptionChartCanvas(data) {
  const container = document.getElementById('optChartContainer');
  if (!container || !window.LightweightCharts) return;

  if (window.optChartInstance) {
    try { window.optChartInstance.remove(); } catch (_) {}
    window.optChartInstance = null;
  }
  container.innerHTML = '';

  const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
  const chart = LightweightCharts.createChart(container, {
    width: container.clientWidth || 900,
    height: window.innerWidth <= 768 ? 320 : 440,
    layout: { background: { color: isDark ? '#0b1019' : '#ffffff' }, textColor: isDark ? '#94a3b8' : '#475569' },
    grid: { vertLines: { color: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.06)' }, horzLines: { color: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.06)' } },
    crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
    rightPriceScale: { borderColor: isDark ? '#1f2c42' : '#e2e8f0', scaleMargins: { top: 0.1, bottom: 0.1 } },
    timeScale: { borderColor: isDark ? '#1f2c42' : '#e2e8f0', timeVisible: true, secondsVisible: false },
    localization: {
      timeFormatter: (time) => new Date(time * 1000).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false })
    }
  });

  const cs = chart.addCandlestickSeries({ upColor: '#10b981', downColor: '#f43f5e', borderVisible: false, wickUpColor: '#10b981', wickDownColor: '#f43f5e' });
  cs.setData(data.candles);

  const e9 = chart.addLineSeries({ color: '#38bdf8', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
  const e21 = chart.addLineSeries({ color: '#f59e0b', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
  const tw = chart.addLineSeries({ color: '#eab308', lineWidth: 1.5, lineStyle: LightweightCharts.LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false });
  const st = chart.addLineSeries({ lineWidth: 2, priceLineVisible: false, lastValueVisible: false });

  e9.setData(data.overlays.ema9 || []);
  e21.setData(data.overlays.ema21 || []);
  tw.setData(data.overlays.twap || []);
  st.setData(data.overlays.supertrend || []);

  const markers = (data.markers || []).slice().sort((a, b) => a.time - b.time);
  cs.setMarkers(markers);

  if (data.activeTrade) {
    cs.createPriceLine({ price: data.activeTrade.entryPrice, color: '#06b6d4', lineWidth: 2, lineStyle: LightweightCharts.LineStyle.Dashed, axisLabelVisible: true, title: 'BUY ENTRY' });
    cs.createPriceLine({ price: data.activeTrade.targetPrice, color: '#10b981', lineWidth: 2, lineStyle: LightweightCharts.LineStyle.Dashed, axisLabelVisible: true, title: `TGT +${data.targetPts}` });
    cs.createPriceLine({ price: data.activeTrade.slPrice, color: '#f43f5e', lineWidth: 2, lineStyle: LightweightCharts.LineStyle.Solid, axisLabelVisible: true, title: `SL -${data.riskPts}` });
  }

  const legend = document.getElementById('optChartLegend');
  const setLeg = (c) => {
    if (!legend || !c) return;
    const col = c.close >= c.open ? '#10b981' : '#f43f5e';
    legend.innerHTML = `
      <span><b style="color:#fb923c;">${escapeHtml(window.optSelectedLabel)} (${data.timeframeMinutes}m)</b></span>
      <span>O <b style="color:${col};">₹${c.open}</b></span>
      <span>H <b style="color:${col};">₹${c.high}</b></span>
      <span>L <b style="color:${col};">₹${c.low}</b></span>
      <span>C <b style="color:${col};">₹${c.close}</b></span>
      <span style="color:#38bdf8;">EMA9</span>
      <span style="color:#f59e0b;">EMA21</span>
      <span style="color:#eab308;">TWAP</span>
      <span style="color:#10b981;">ST(7,2)</span>
    `;
  };
  setLeg(data.candles[data.candles.length - 1]);
  chart.subscribeCrosshairMove(p => {
    const c = p?.seriesData?.get(cs);
    if (c) setLeg(c);
  });

  chart.timeScale().fitContent();
  window.optChartInstance = chart;
  if (!window.optResizeBound) {
    window.addEventListener('resize', () => {
      const el = document.getElementById('optChartContainer');
      if (window.optChartInstance && el && el.clientWidth > 0) {
        window.optChartInstance.applyOptions({ width: el.clientWidth });
      }
    });
    window.optResizeBound = true;
  }
}

function renderOptionTradesTable(data) {
  const tbody = document.getElementById('optTradesTableBody');
  const tag = document.getElementById('optTradesCountTag');
  const trades = data.trades || [];
  if (tag) tag.textContent = `${trades.length} scalp${trades.length === 1 ? '' : 's'} today`;
  if (!tbody) return;

  if (trades.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:20px; color:var(--text-muted);">No triggered ${data.targetPts}/${data.riskPts}pt scalps yet on this strike today. Try another strike or 1m/3m timeframe.</td></tr>`;
    return;
  }

  tbody.innerHTML = trades.map(t => {
    const win = t.result === 'WIN';
    return `
      <tr>
        <td style="font-size:11px;">${escapeHtml(t.entryLabel)} IST</td>
        <td style="font-family:var(--font-mono); font-weight:700;">₹${t.entryPrice.toFixed(2)}</td>
        <td style="font-family:var(--font-mono); color:#10b981;">₹${t.targetPrice.toFixed(2)}</td>
        <td style="font-family:var(--font-mono); color:#f43f5e;">₹${t.slPrice.toFixed(2)}</td>
        <td style="font-size:11px;">${escapeHtml(t.exitLabel)} IST</td>
        <td style="font-family:var(--font-mono); font-weight:700;">₹${t.exitPrice.toFixed(2)}</td>
        <td style="font-size:11px;">${escapeHtml(t.reason)}</td>
        <td><span class="vcp-mini-tag" style="background:${win ? 'rgba(16,185,129,0.15)' : 'rgba(244,63,94,0.15)'}; color:${win ? '#10b981' : '#f43f5e'};">${t.points >= 0 ? '+' : ''}${t.points} pts (${t.pnlPerLot >= 0 ? '+' : ''}₹${t.pnlPerLot.toLocaleString('en-IN')})</span></td>
      </tr>
    `;
  }).join('');
}

async function loadOptionAdvisor() {
  const symbol = document.getElementById('optSymbolSelect')?.value || 'NIFTY';
  const expirySel = document.getElementById('optExpirySelect');
  const expiry = (expirySel && expirySel.dataset.forSymbol === symbol) ? expirySel.value : '';
  const targetPts = Number(document.getElementById('optTargetPts')?.value) || 18;
  const riskPts = Number(document.getElementById('optRiskPts')?.value) || 18;
  const tf = window.optTfMinutes || 3;

  const dirEl = document.getElementById('optAdvisorDirective');
  const grid = document.getElementById('optAdvisorGrid');
  if (dirEl) dirEl.textContent = `Scanning 6 liquid ATM ${symbol} strikes (CE & PE) for best 15–20pt entry...`;

  try {
    const qs = new URLSearchParams({ symbol, tf: String(tf), targetPts: String(targetPts), riskPts: String(riskPts) });
    if (expiry) qs.set('expiry', expiry);
    const res = await fetch(`/api/options/recommend?${qs.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Advisor failed');

    if (dirEl) {
      dirEl.textContent = data.actionDirective;
      dirEl.style.color = data.directiveTone === 'CE' ? '#10b981' : data.directiveTone === 'PE' ? '#f43f5e' : data.directiveTone === 'WATCH' ? '#f59e0b' : '#94a3b8';
    }

    // Track top recommended strike ID(s) to highlight inside Option Chain table
    window.optRecommendedIds = new Set();
    if (data.topPick && data.topPick.score >= 55) window.optRecommendedIds.add(data.topPick.identifier);
    if (window.optChainData) renderOptionsAnalyticsAndTable(window.optChainData);

    const buildPickCard = (pick, sideLabel, isBest) => {
      if (!pick) return `<div class="opt-pick-card">No liquid ${sideLabel} strike data available.</div>`;
      const accent = pick.optionType === 'CE' ? '#10b981' : '#f43f5e';
      return `
        <div class="opt-pick-card ${isBest ? 'best' : ''}" style="border-color:${isBest ? accent : 'var(--border-color)'};">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
            <div>
              <b style="font-size:14px; color:var(--text-primary);">${escapeHtml(pick.label)}</b>
              ${isBest ? `<span class="opt-pick-badge">🏆 #1 PICK</span>` : ''}
              <div style="font-size:11px; color:var(--text-muted);">LTP ₹${pick.ltp.toFixed(2)} • IV ${pick.iv}% • Spread ₹${pick.spread}</div>
            </div>
            <span class="vcp-score-pill" style="color:${pick.color}; border-color:${pick.color}66; background:${pick.color}18;">SCORE ${pick.score}/100</span>
          </div>
          <div style="font-size:11px; font-weight:800; color:${pick.color};">${escapeHtml(pick.verdict)}</div>
          <ul class="opt-pick-reasons">
            ${(pick.reasons || []).map(r => `<li>${escapeHtml(r)}</li>`).join('')}
          </ul>
          <button class="btn-swing-radar" style="background:${accent}; color:#000; font-size:11.5px; padding:7px 10px;" onclick="selectOptionStrike('${pick.identifier}', '${escapeHtml(pick.label)}', '${pick.optionType}', ${pick.lotSize})">
            <i class="fa-solid fa-chart-line"></i> Open ${escapeHtml(pick.label)} Chart (${pick.hasActiveTrade ? 'ACTIVE BUY' : 'Inspect'})
          </button>
        </div>
      `;
    };

    const topId = data.topPick?.identifier;
    if (grid) {
      grid.innerHTML = [
        buildPickCard(data.bestCE, 'CE', data.bestCE && data.bestCE.identifier === topId),
        buildPickCard(data.bestPE, 'PE', data.bestPE && data.bestPE.identifier === topId)
      ].join('');
    }
  } catch (err) {
    if (dirEl) dirEl.textContent = `Advisor unavailable: ${err.message}`;
  }
}

async function loadOptionProxyBacktest() {
  const symbol = document.getElementById('optSymbolSelect')?.value || 'NIFTY';
  const targetPts = Number(document.getElementById('optTargetPts')?.value) || 18;
  const riskPts = Number(document.getElementById('optRiskPts')?.value) || 18;

  try {
    const qs = new URLSearchParams({ symbol, targetPts: String(targetPts), riskPts: String(riskPts) });
    const res = await fetch(`/api/options/backtest?${qs.toString()}`);
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || 'Backtest failed');

    document.getElementById('optProxySubtitle').textContent = `${d.periodLabel} • ${d.symbol} (Lot ${d.lotSize})`;
    document.getElementById('optProxyEqTag').textContent = `Opt +${d.targetOptPts}/-${d.riskOptPts}pt ≈ Spot +${d.equivSpotTargetPts}/-${d.equivSpotSlPts}pt`;

    const wrEl = document.getElementById('optBtWR');
    wrEl.textContent = `${d.winRate}%`;
    wrEl.className = `sb-value ${d.winRate >= 55 ? 'text-bullish' : d.winRate >= 50 ? 'text-accent' : 'text-bearish'}`;
    document.getElementById('optBtWL').textContent = `${d.wins} TGT / ${d.losses} SL (${d.totalTrades} trades)`;

    document.getElementById('optBtPF').textContent = d.profitFactor.toFixed(2);
    document.getElementById('optBtDays').textContent = `${d.tradingDays} trading days`;

    const netEl = document.getElementById('optBtNetPts');
    netEl.textContent = `${d.netOptPoints >= 0 ? '+' : ''}${d.netOptPoints} pts`;
    netEl.className = `sb-value ${d.netOptPoints >= 0 ? 'text-bullish' : 'text-bearish'}`;
    document.getElementById('optBtNetRs').textContent = `${d.netRupeesPerLot >= 0 ? '+' : ''}₹${d.netRupeesPerLot.toLocaleString('en-IN')} / lot`;

    document.getElementById('optBtCePe').textContent = `CE ${d.ceBreakdown.winRate}% / PE ${d.peBreakdown.winRate}%`;
    document.getElementById('optBtAvgHold').textContent = `Avg hold: ${d.avgHoldMins} mins`;
    document.getElementById('optBtMaxDD').textContent = `-${d.maxDrawdownPts} pts`;
    document.getElementById('optBtBars').textContent = `${d.barsAnalyzed} real 5m bars`;
    document.getElementById('optProxyDisclaimer').textContent = d.disclaimer;
  } catch (err) {
    const sub = document.getElementById('optProxySubtitle');
    if (sub) sub.textContent = `Could not load 30D backtest: ${err.message}`;
  }
}

// App Tab Navigation Engine (10 Workspaces)
function switchTerminalTab(targetTab) {
  const views = ['stockRadarView', 'swingRadarView', 'moneyMakingSwingView', 'vcpView', 'signalChartView', 'optionsView', 'regimeSectorsView', 'journalView', 'indexRadarView', 'globalRadarView'];
  const tabBtns = ['tabBtnStockRadar', 'tabBtnSwingRadar', 'tabBtnMoneyMakingSwing', 'tabBtnVcp', 'tabBtnSignalChart', 'tabBtnOptions', 'tabBtnRegimeSectors', 'tabBtnJournal', 'tabBtnIndexRadar', 'tabBtnGlobalRadar'];

  views.forEach(v => {
    const el = document.getElementById(v);
    if (el) el.style.display = (v === targetTab) ? 'block' : 'none';
  });

  tabBtns.forEach(b => {
    const btn = document.getElementById(b);
    if (btn) btn.classList.remove('active');
  });

  if (targetTab === 'stockRadarView') document.getElementById('tabBtnStockRadar')?.classList.add('active');
  else if (targetTab === 'swingRadarView') {
    document.getElementById('tabBtnSwingRadar')?.classList.add('active');
    loadSwingPicks();
  } else if (targetTab === 'moneyMakingSwingView') {
    document.getElementById('tabBtnMoneyMakingSwing')?.classList.add('active');
    loadGoldenSwings();
  } else if (targetTab === 'vcpView') {
    document.getElementById('tabBtnVcp')?.classList.add('active');
    loadVcpResults();
  } else if (targetTab === 'signalChartView') {
    document.getElementById('tabBtnSignalChart')?.classList.add('active');
    setTimeout(() => loadSignalChart(true), 60);
  } else if (targetTab === 'optionsView') {
    document.getElementById('tabBtnOptions')?.classList.add('active');
    setTimeout(() => loadOptionsChain(true), 60);
  } else if (targetTab === 'regimeSectorsView') {
    document.getElementById('tabBtnRegimeSectors')?.classList.add('active');
    loadMarketRegime();
    loadSectorRotation();
  } else if (targetTab === 'journalView') {
    document.getElementById('tabBtnJournal')?.classList.add('active');
    loadJournalTrades();
    loadJournalAnalytics();
  } else if (targetTab === 'indexRadarView') {
    document.getElementById('tabBtnIndexRadar')?.classList.add('active');
    loadIndexRadarData();
  } else if (targetTab === 'globalRadarView') {
    document.getElementById('tabBtnGlobalRadar')?.classList.add('active');
    loadGlobalRadarData();
  }
}

document.getElementById('tabBtnStockRadar')?.addEventListener('click', () => switchTerminalTab('stockRadarView'));
document.getElementById('tabBtnSwingRadar')?.addEventListener('click', () => switchTerminalTab('swingRadarView'));
document.getElementById('tabBtnMoneyMakingSwing')?.addEventListener('click', () => switchTerminalTab('moneyMakingSwingView'));
document.getElementById('tabBtnVcp')?.addEventListener('click', () => switchTerminalTab('vcpView'));
document.getElementById('tabBtnSignalChart')?.addEventListener('click', () => switchTerminalTab('signalChartView'));
document.getElementById('tabBtnOptions')?.addEventListener('click', () => switchTerminalTab('optionsView'));
document.getElementById('btnOptRefresh')?.addEventListener('click', () => {
  loadOptionsChain(false);
  if (window.optSelectedIdentifier) loadOptionStrikeChart(true);
});
document.getElementById('btnOptAutoRefresh')?.addEventListener('click', () => toggleOptAutoRefresh());
document.getElementById('optSymbolSelect')?.addEventListener('change', () => {
  window.optSelectedIdentifier = null;
  loadOptionsChain(true);
});
document.getElementById('optExpirySelect')?.addEventListener('change', () => {
  window.optSelectedIdentifier = null;
  loadOptionsChain(true);
});
document.getElementById('optTargetPts')?.addEventListener('change', () => {
  if (window.optSelectedIdentifier) loadOptionStrikeChart(true);
  loadOptionAdvisor();
  loadOptionProxyBacktest();
});
document.getElementById('optRiskPts')?.addEventListener('change', () => {
  if (window.optSelectedIdentifier) loadOptionStrikeChart(true);
  loadOptionAdvisor();
  loadOptionProxyBacktest();
});
document.getElementById('btnSigLoadChart')?.addEventListener('click', () => loadSignalChart(true));
document.getElementById('btnSigAnalyze')?.addEventListener('click', () => loadSignalChart(true));
document.getElementById('btnSigAutoRefresh')?.addEventListener('click', () => toggleSignalAutoRefresh());
document.getElementById('sigStrategySelect')?.addEventListener('change', () => loadSignalChart(true));
document.getElementById('sigModeSelect')?.addEventListener('change', () => loadSignalChart(true));
document.getElementById('sigExchangeSelect')?.addEventListener('change', () => loadSignalChart(true));
document.getElementById('sigSymbolInput')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    loadSignalChart(true);
  }
});
document.getElementById('btnRunVcpScan')?.addEventListener('click', () => triggerVcpScan());
document.getElementById('btnCheckCustomVcp')?.addEventListener('click', () => checkCustomVcpStock());
document.getElementById('inputCustomVcpSymbol')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    checkCustomVcpStock();
  }
});
document.getElementById('tabBtnRegimeSectors')?.addEventListener('click', () => switchTerminalTab('regimeSectorsView'));
document.getElementById('tabBtnJournal')?.addEventListener('click', () => switchTerminalTab('journalView'));
document.getElementById('btnQuickJournal')?.addEventListener('click', () => switchTerminalTab('journalView'));
document.getElementById('btnOpenRegimeModal')?.addEventListener('click', () => switchTerminalTab('regimeSectorsView'));
document.getElementById('btnRefreshSwingPicks')?.addEventListener('click', () => {
  showToast('Initiating real-time AI scan across liquid Indian equities...', 'info');
  loadSwingPicks(true);
});
document.getElementById('btnRefreshGoldenSwings')?.addEventListener('click', () => {
  showToast('Initiating real-time scan across Indian indices for EMA 20/200 Golden Cross retests...', 'info');
  loadGoldenSwings(true);
});

document.getElementById('btnAnalyzeCustomStock')?.addEventListener('click', () => {
  analyzeCustomStockFormation();
});
document.getElementById('btnAnalyzeCustomGolden')?.addEventListener('click', () => {
  analyzeCustomGoldenFormation();
});

document.getElementById('inputCustomSwingSymbol')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    analyzeCustomStockFormation();
  }
});
document.getElementById('inputCustomGoldenSymbol')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    analyzeCustomGoldenFormation();
  }
});

// Update existing tab handlers for indexRadar & globalRadar
document.getElementById('tabBtnIndexRadar')?.addEventListener('click', () => switchTerminalTab('indexRadarView'));
document.getElementById('tabBtnGlobalRadar')?.addEventListener('click', () => switchTerminalTab('globalRadarView'));

// Init App
(async function init() {
  initTheme();
  updateClock();
  setInterval(updateClock, 1000);

  updateMarketSessionTag();
  setInterval(updateMarketSessionTag, 60000);

  await loadIndices();
  setInterval(loadIndices, 30000); // refresh indices every 30s

  await loadWatchlists();
  await loadActiveWatchlistData();
  await loadSettings();

  // 6-Pillars Institutional Initializations
  loadMarketRegime();
  loadSectorRotation();
  loadJournalTrades();
  loadJournalAnalytics();
  loadSwingPicks();
  loadGoldenSwings();
  setInterval(loadMarketRegime, 60000); // refresh market regime every 60s

  // Background refresh of quotes every 20s
  setInterval(() => {
    loadActiveWatchlistData();
  }, 20000);

  // Poll for triggered alerts every 10s
  setInterval(pollRecentAlerts, 10000);

  // Initial overnight scan on load
  setTimeout(scanAllOvernightNews, 1500);
})();
