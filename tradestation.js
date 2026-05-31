/**
 * TradeStation API Client
 * Supports both real API (with OAuth) and simulated mode.
 * Docs: https://api.tradestation.com/docs
 */

const TS_BASE = 'https://api.tradestation.com/v3';
const TS_AUTH_URL = 'https://signin.tradestation.com/oauth/token';
const TS_SIM_BASE = 'https://sim-api.tradestation.com/v3';

class TradeStationClient {
  constructor() {
    this.clientId = null;
    this.clientSecret = null;
    this.accessToken = null;
    this.accountId = null;
    this.simMode = true;
    this._simState = this._initSimState();
  }

  _initSimState() {
    const saved = localStorage.getItem('ts_sim_state');
    if (saved) return JSON.parse(saved);
    return {
      cash: 100000,
      positions: {},
      orders: [],
      prices: {
        AAPL: 189.50, MSFT: 415.20, TSLA: 242.10, NVDA: 875.40,
        SPY: 530.15, QQQ: 455.80, AMZN: 186.30, GOOGL: 178.90,
        META: 502.30, AMD: 162.50,
      },
    };
  }

  _saveSimState() {
    localStorage.setItem('ts_sim_state', JSON.stringify(this._simState));
  }

  _tickPrices() {
    for (const sym of Object.keys(this._simState.prices)) {
      const pct = (Math.random() - 0.495) * 0.004;
      this._simState.prices[sym] = +(this._simState.prices[sym] * (1 + pct)).toFixed(2);
    }
    this._saveSimState();
  }

  init(clientId, clientSecret) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.simMode = !clientId;
    return this.simMode ? Promise.resolve({ mode: 'sim' }) : this._authenticate();
  }

  async _authenticate() {
    try {
      const resp = await fetch(TS_AUTH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: this.clientId,
          client_secret: this.clientSecret,
          audience: 'https://api.tradestation.com',
        }),
      });
      if (!resp.ok) throw new Error(`Auth failed: ${resp.status}`);
      const data = await resp.json();
      this.accessToken = data.access_token;
      return { mode: 'live', token: data.access_token };
    } catch (err) {
      console.warn('TS auth failed, falling back to sim:', err.message);
      this.simMode = true;
      return { mode: 'sim', error: err.message };
    }
  }

  async _tsGet(path) {
    const base = this.simMode ? TS_SIM_BASE : TS_BASE;
    const resp = await fetch(`${base}${path}`, {
      headers: { Authorization: `Bearer ${this.accessToken}` },
    });
    if (!resp.ok) throw new Error(`TS API ${path}: ${resp.status}`);
    return resp.json();
  }

  async _tsPost(path, body) {
    const base = this.simMode ? TS_SIM_BASE : TS_BASE;
    const resp = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!resp.ok) throw new Error(`TS API ${path}: ${resp.status}`);
    return resp.json();
  }

  // ── Accounts ─────────────────────────────────────────────
  async getAccounts() {
    if (this.simMode) {
      this._tickPrices();
      const posVal = Object.entries(this._simState.positions).reduce((sum, [sym, pos]) => {
        const price = this._simState.prices[sym] || pos.avgCost;
        return sum + pos.qty * price;
      }, 0);
      return [{
        AccountID: 'SIM-001',
        Name: 'Simulated Account',
        Cash: this._simState.cash,
        BuyingPower: this._simState.cash * 4,
        TotalValue: this._simState.cash + posVal,
        DayPnL: Object.entries(this._simState.positions).reduce((sum, [sym, pos]) => {
          const price = this._simState.prices[sym] || pos.avgCost;
          return sum + pos.qty * (price - pos.avgCost);
        }, 0),
      }];
    }
    const data = await this._tsGet('/brokerage/accounts');
    return data.Accounts || [];
  }

  // ── Quotes ────────────────────────────────────────────────
  async getQuote(symbols) {
    const syms = Array.isArray(symbols) ? symbols : [symbols];
    const upper = syms.map(s => s.toUpperCase());

    if (this.simMode) {
      this._tickPrices();
      return upper.map(sym => {
        const price = this._simState.prices[sym] || null;
        if (!price) return { Symbol: sym, error: 'Unknown symbol in sim mode' };
        const change = +(price * (Math.random() - 0.5) * 0.02).toFixed(2);
        return {
          Symbol: sym,
          Last: price,
          Bid: +(price - 0.01).toFixed(2),
          Ask: +(price + 0.01).toFixed(2),
          Open: +(price * 0.998).toFixed(2),
          High: +(price * 1.012).toFixed(2),
          Low: +(price * 0.988).toFixed(2),
          Volume: Math.floor(Math.random() * 10000000),
          NetChange: change,
          NetChangePct: +((change / price) * 100).toFixed(2),
        };
      });
    }

    const data = await this._tsGet(`/marketdata/stream/quotes/${upper.join(',')}`);
    return data.Quotes || data;
  }

  // ── Positions ─────────────────────────────────────────────
  async getPositions(accountId) {
    const acct = accountId || this.accountId || 'SIM-001';

    if (this.simMode) {
      return Object.entries(this._simState.positions).map(([sym, pos]) => {
        const last = this._simState.prices[sym] || pos.avgCost;
        return {
          Symbol: sym,
          Quantity: pos.qty,
          AveragePrice: pos.avgCost,
          Last: last,
          UnrealizedPnL: +((last - pos.avgCost) * pos.qty).toFixed(2),
          MarketValue: +(last * pos.qty).toFixed(2),
        };
      });
    }

    const data = await this._tsGet(`/brokerage/accounts/${acct}/positions`);
    return data.Positions || [];
  }

  // ── Orders ────────────────────────────────────────────────
  async getOrders(accountId) {
    const acct = accountId || this.accountId || 'SIM-001';

    if (this.simMode) {
      return this._simState.orders.slice().reverse();
    }

    const data = await this._tsGet(`/brokerage/accounts/${acct}/orders`);
    return data.Orders || [];
  }

  async placeOrder(accountId, { symbol, qty, side, orderType = 'Market', limitPrice = null }) {
    const acct = accountId || this.accountId || 'SIM-001';
    const upperSym = symbol.toUpperCase();

    if (this.simMode) {
      this._tickPrices();
      const price = this._simState.prices[upperSym];
      if (!price) throw new Error(`Unknown symbol: ${upperSym}`);

      const fillPrice = limitPrice
        ? (side === 'BUY' ? Math.min(price, limitPrice) : Math.max(price, limitPrice))
        : price;

      const cost = fillPrice * qty;
      if (side === 'BUY') {
        if (cost > this._simState.cash) throw new Error(`Insufficient funds. Need $${fmt(cost)}, have $${fmt(this._simState.cash)}`);
        this._simState.cash -= cost;
        const pos = this._simState.positions[upperSym];
        if (pos) {
          const totalQty = pos.qty + qty;
          pos.avgCost = +((pos.avgCost * pos.qty + fillPrice * qty) / totalQty).toFixed(4);
          pos.qty = totalQty;
        } else {
          this._simState.positions[upperSym] = { qty, avgCost: fillPrice };
        }
      } else {
        const pos = this._simState.positions[upperSym];
        if (!pos || pos.qty < qty) throw new Error(`Insufficient shares. Have ${pos?.qty || 0}, trying to sell ${qty}`);
        this._simState.cash += fillPrice * qty;
        pos.qty -= qty;
        if (pos.qty === 0) delete this._simState.positions[upperSym];
      }

      const order = {
        OrderID: 'SIM-' + Date.now(),
        Symbol: upperSym,
        Quantity: qty,
        Side: side,
        OrderType: orderType,
        FilledPrice: fillPrice,
        Status: 'FLL',
        Time: new Date().toISOString(),
      };
      this._simState.orders.push(order);
      this._saveSimState();
      return order;
    }

    const body = {
      AccountID: acct,
      Symbol: upperSym,
      Quantity: qty,
      TradeAction: side === 'BUY' ? 'BUY' : 'SELL',
      OrderType: orderType,
      TimeInForce: { Duration: 'DAY' },
      ...(limitPrice ? { LimitPrice: limitPrice } : {}),
    };

    return this._tsPost('/orderexecution/orders', body);
  }

  async closePosition(accountId, symbol) {
    const positions = await this.getPositions(accountId);
    const pos = positions.find(p => p.Symbol === symbol.toUpperCase());
    if (!pos) throw new Error(`No open position for ${symbol.toUpperCase()}`);
    return this.placeOrder(accountId, {
      symbol,
      qty: Math.abs(pos.Quantity),
      side: pos.Quantity > 0 ? 'SELL' : 'BUY',
    });
  }

  async closeAllPositions(accountId) {
    const positions = await this.getPositions(accountId);
    const results = [];
    for (const pos of positions) {
      const result = await this.closePosition(accountId, pos.Symbol);
      results.push(result);
    }
    return results;
  }

  // Add a new symbol to sim prices
  addSimSymbol(symbol, price) {
    const upper = symbol.toUpperCase();
    if (!this._simState.prices[upper]) {
      this._simState.prices[upper] = price || 100;
      this._saveSimState();
    }
  }
}

const fmt = n => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtPct = n => (n >= 0 ? '+' : '') + Number(n).toFixed(2) + '%';

window.tsClient = new TradeStationClient();
window.fmt = fmt;
window.fmtPct = fmtPct;
