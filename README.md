# 🚀 Naveen Stock Radar (Production Build)

A personal full-stack trading radar designed for the Indian Stock Market (NSE/BSE). Built with ₹0 recurring cost using standard web APIs, Yahoo Finance, Supabase PostgreSQL, and Gmail SMTP alerts.

---

## 🌟 Core Features

- **Technical Radar & Watchlists**:
  - Add stocks with technical breakout setups, chart patterns, timeframes, trigger levels, targets, stop losses, and trade notes.
  - Interactive **TradingView Lightweight Candlestick Charts** embedded directly into each stock card with overlaid trigger, target, and stop-loss price lines.
- **Pre-Market 9:08 AM Discovery**:
  - Automatically matches pre-open indicative prices to show opening gap % before 9:15 AM trading starts.
- **Overnight & Session News Catalyst Scanner**:
  - Scans real-time Indian financial media (Moneycontrol, CNBC-TV18, Economic Times, NDTV Profit) for corporate disclosures, earnings surprises, USFDA approvals, and leadership changes.
  - Automatically classifies sentiment as Bullish, Bearish, or Routine.
- **Index Macro Radar & Global Transmission**:
  - Deep macro coverage for **NIFTY 50**, **BANK NIFTY**, and **BSE SENSEX**.
  - **Executive Day Summaries** breaking down opening momentum, heavyweight pulls (Reliance, HDFC Bank, TCS), and international cues (Wall Street, GIFT Nifty, Brent Crude, US 10-Year Yields).
- **Primary Alert Channel: Gmail Notifications**:
  - Instant price breach alerts delivered directly to **`tradewithnaveen1014@gmail.com`**.
  - Overnight high-impact catalyst notifications.
  - Scheduled **Daily 08:45 AM Pre-Market Summary Briefing** sent straight to your email.
- **Light & Dark Theme Switch**:
  - One-click toggle between Clean Institutional Light Theme (Zerodha/TradingView style) and Obsidian Dark Mode.
- **iOS Home Screen App (PWA)**:
  - Add to Home Screen on iPhone or iPad to run full-screen as a standalone native app.

---

## 🛠️ Tech Stack & Architecture

- **Backend**: Node.js & Express 5 (REST API, RSS Parser, Yahoo Finance historical daily candles).
- **Frontend**: Vanilla JavaScript (ES6+), TradingView `lightweight-charts@4.1.3`, CSS3 CSS Variables (Responsive for Desktop, Tablet, and Mobile).
- **Database**:
  - **Cloud Mode**: Supabase PostgreSQL with Row Level Security (`supabase_schema.sql`).
  - **Local Mode**: Zero-config in-memory/JSON storage fallback (`data/storage.js`).
- **Alert Dispatcher**: `nodemailer` via Gmail SMTP (`smtp.gmail.com:465`).
- **Deployment**: Vercel Serverless Ready (`vercel.json`) or local Node server.

---

## 🚀 Quick Start (Local Run)

```bash
# 1. Install dependencies
npm install

# 2. Copy environment file and add your credentials
cp .env.example .env

# 3. Start the production server
npm start
```
The server will start at: `http://localhost:3000`.

---

## ☁️ Production Cloud Deployment Guide

### Option A: Deploying to Vercel (Recommended, ₹0 Budget)
1. Push this repository to your **GitHub** account:
   ```bash
   git remote add origin https://github.com/<your-username>/naveen-stock-radar.git
   git push -u origin main
   ```
2. Log into [Vercel](https://vercel.com) and click **"Add New Project"**.
3. Import your `naveen-stock-radar` repository.
4. Under **Environment Variables**, add:
   - `NODE_ENV`: `production`
   - `GMAIL_USER`: `tradewithnaveen1014@gmail.com`
   - `GMAIL_APP_PASSWORD`: `<your-16-character-google-app-password>`
   - `ALERT_RECIPIENT_EMAIL`: `tradewithnaveen1014@gmail.com`
   - `SUPABASE_URL`: `https://<your-project-id>.supabase.co`
   - `SUPABASE_ANON_KEY`: `<your-anon-public-key>`
5. Click **Deploy**. Your terminal is now live on a global HTTPS URL!

---

### Option B: Supabase Database Setup (1 Minute)
1. Go to your [Supabase Dashboard](https://supabase.com).
2. Open the **SQL Editor** tab on the left menu.
3. Open `supabase_schema.sql` from this project, copy all contents, paste it into the Supabase SQL editor, and click **Run**.
4. Go to **Project Settings** → **API** to copy your `Project URL` and `anon public` key.

---

## 🔒 Security & Best Practices
- Keep your Google 16-character App Password private. Never commit `.env` into public Git repositories.
- Use the **Settings Modal** in the UI to test and re-arm your alert triggers anytime.
