-- ========================================================
-- NAVEEN STOCK RADAR - SUPABASE DATABASE SCHEMA
-- Run this script in your Supabase SQL Editor
-- ========================================================

-- 1. Create Watchlists Table
CREATE TABLE IF NOT EXISTS watchlists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Create Stocks Table
CREATE TABLE IF NOT EXISTS stocks (
  id TEXT PRIMARY KEY,
  watchlist_id TEXT REFERENCES watchlists(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  exchange TEXT DEFAULT 'NSE',
  name TEXT NOT NULL,
  pattern TEXT DEFAULT 'Technical Setup',
  timeframe TEXT DEFAULT 'Daily',
  technical_notes TEXT DEFAULT '',
  trigger_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  alert_condition TEXT DEFAULT 'crosses_above',
  target_price NUMERIC(12, 2),
  stop_loss NUMERIC(12, 2),
  alert_triggered BOOLEAN DEFAULT FALSE,
  last_alert_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Create Settings Table
CREATE TABLE IF NOT EXISTS settings (
  id TEXT PRIMARY KEY DEFAULT 'default_settings',
  telegram_bot_token TEXT DEFAULT '',
  telegram_chat_id TEXT DEFAULT '',
  telegram_alerts_enabled BOOLEAN DEFAULT FALSE,
  sound_alerts_enabled BOOLEAN DEFAULT TRUE,
  browser_notifications_enabled BOOLEAN DEFAULT TRUE,
  auto_scan_overnight_news BOOLEAN DEFAULT TRUE,
  refresh_interval_seconds INTEGER DEFAULT 30,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Create Alert History Table
CREATE TABLE IF NOT EXISTS alert_history (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  stock_name TEXT NOT NULL,
  current_price NUMERIC(12, 2),
  trigger_price NUMERIC(12, 2),
  condition TEXT,
  pattern TEXT,
  message TEXT,
  timestamp TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_stocks_watchlist ON stocks(watchlist_id);
CREATE INDEX IF NOT EXISTS idx_stocks_symbol ON stocks(symbol);
CREATE INDEX IF NOT EXISTS idx_alerts_timestamp ON alert_history(timestamp DESC);

-- Enable Row Level Security (RLS)
ALTER TABLE watchlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE stocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE alert_history ENABLE ROW LEVEL SECURITY;

-- Allow full access for anon/authenticated roles (personal dashboard)
CREATE POLICY "Allow public all on watchlists" ON watchlists FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow public all on stocks" ON stocks FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow public all on settings" ON settings FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow public all on alert_history" ON alert_history FOR ALL USING (true) WITH CHECK (true);

-- Seed Initial Default Watchlist & Stocks
INSERT INTO watchlists (id, name, description)
VALUES 
  ('wl-default', 'Monday Breakout Radar', 'Stocks with strong technical chart setups to track for overnight catalysts'),
  ('wl-swing', 'Positional Swing Setups', 'Multi-week positional technical setups')
ON CONFLICT (id) DO NOTHING;

INSERT INTO stocks (id, watchlist_id, symbol, exchange, name, pattern, timeframe, technical_notes, trigger_price, alert_condition, target_price, stop_loss)
VALUES
  ('stock-1', 'wl-default', 'TCS', 'NSE', 'Tata Consultancy Services Ltd', 'Flag & Pole Breakout', 'Daily', 'Bullish pennant breakout retest at 2570. Watching for IT sector momentum.', 2600.00, 'crosses_above', 2750.00, 2520.00),
  ('stock-2', 'wl-default', 'RELIANCE', 'NSE', 'Reliance Industries Ltd', 'Support Bounce', 'Weekly', 'Bounced off 200 EMA support with bullish hammer candle. Tracking tariff/telecom news.', 1310.00, 'crosses_above', 1380.00, 1260.00),
  ('stock-3', 'wl-default', 'INFY', 'NSE', 'Infosys Ltd', 'Range Breakout', 'Daily', 'Tight consolidation ahead of US Fed macro cues. Key resistance at 1920.', 1920.00, 'crosses_above', 2010.00, 1870.00)
ON CONFLICT (id) DO NOTHING;

INSERT INTO settings (id, telegram_alerts_enabled, sound_alerts_enabled)
VALUES ('default_settings', false, true)
ON CONFLICT (id) DO NOTHING;


-- ========================================================
-- PILLAR 5: INSTITUTIONAL TRADE JOURNAL TABLE
-- ========================================================
CREATE TABLE IF NOT EXISTS trades (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  exchange TEXT DEFAULT 'NSE',
  setup_pattern TEXT,
  entry_price NUMERIC(10, 2) NOT NULL,
  stop_loss NUMERIC(10, 2) NOT NULL,
  target_price NUMERIC(10, 2) NOT NULL,
  quantity INTEGER DEFAULT 1,
  capital_deployed NUMERIC(12, 2) DEFAULT 0,
  risk_amount NUMERIC(10, 2) DEFAULT 0,
  planned_rr NUMERIC(5, 2) DEFAULT 1.0,
  status TEXT DEFAULT 'OPEN', -- OPEN, CLOSED_WIN, CLOSED_LOSS, CLOSED_BREAKEVEN
  exit_price NUMERIC(10, 2),
  exit_date TIMESTAMPTZ,
  pnl NUMERIC(12, 2) DEFAULT 0,
  realized_r NUMERIC(5, 2) DEFAULT 0,
  notes TEXT,
  mistake_tag TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE trades ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow public all on trades" ON trades FOR ALL USING (true) WITH CHECK (true);
