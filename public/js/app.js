// Naveen Stock Radar - Frontend Application Engine

let currentWatchlist = null;
let watchlistsList = [];
let newsSummaryCache = {};
let isScanningNews = false;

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
    currentWatchlist = data.watchlist;

    document.getElementById('currentWlName').textContent = currentWatchlist.name;
    document.getElementById('currentWlDesc').textContent = currentWatchlist.description || 'Custom technical setups and price triggers';

    renderStockCards(currentWatchlist.stocks || []);
    updateSummaryStats(currentWatchlist.stocks || []);
  } catch (err) {
    console.error('Failed to load watchlist data:', err);
  }
}

function updateSummaryStats(stocks) {
  document.getElementById('statTotalSetups').textContent = stocks.length;
  const armedCount = stocks.filter(s => s.triggerPrice > 0).length;
  document.getElementById('statArmedAlerts').textContent = armedCount;

  let totalOvernightNews = 0;
  for (const s of stocks) {
    if (newsSummaryCache[s.symbol] && newsSummaryCache[s.symbol].overnightCount) {
      totalOvernightNews += newsSummaryCache[s.symbol].overnightCount;
    }
  }
  document.getElementById('statOvernightNews').textContent = totalOvernightNews;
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

        <div class="card-actions-bar">
          <div class="card-actions-left">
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
    stocks.forEach(stock => renderLightweightCandlestickChart(stock));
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
    soundAlertsEnabled: !!document.getElementById('settingSoundEnabled')?.checked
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
          renderLightweightChart(stock);
        });
      }
    });
  }
}

function updateThemeIcon(theme) {
  const icon = document.getElementById('themeIcon');
  if (!icon) return;
  if (theme === 'dark') {
    icon.className = 'fa-solid fa-sun';
    icon.style.color = '#f59e0b';
  } else {
    icon.className = 'fa-solid fa-moon';
    icon.style.color = 'var(--text-secondary)';
  }
}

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

  // Background refresh of quotes every 20s
  setInterval(() => {
    loadActiveWatchlistData();
  }, 20000);

  // Poll for triggered alerts every 10s
  setInterval(pollRecentAlerts, 10000);

  // Initial overnight scan on load
  setTimeout(scanAllOvernightNews, 1500);
})();
