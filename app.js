// ── Init ─────────────────────────────────────────────────────────────────────

const CFG_KEY = 'trading_config';

function loadConfig() {
  try { return JSON.parse(localStorage.getItem(CFG_KEY)) || {}; } catch { return {}; }
}
function saveConfig(cfg) {
  localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
}

async function startApp(cfg) {
  saveConfig(cfg);
  claudeTrading.init(cfg.anthropicKey);

  const result = await tsClient.init(cfg.tsClientId || '', cfg.tsClientSecret || '');
  const badge = document.getElementById('ts-badge');
  if (result.mode === 'live') {
    badge.textContent = '● Live';
    badge.style.color = '#22c55e';
  } else {
    badge.textContent = '● Simulated';
    badge.style.color = '#f59e0b';
  }

  document.getElementById('setup-overlay').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');

  await refreshAll();

  // Auto-refresh every 30s
  setInterval(refreshAll, 30000);
}

async function refreshAll() {
  await Promise.all([refreshAccount(), refreshPositions(), refreshOrders()]);
}

// ── Account ───────────────────────────────────────────────────────────────────

async function refreshAccount() {
  try {
    const accounts = await tsClient.getAccounts();
    if (!accounts.length) return;
    const acct = accounts[0];
    tsClient.accountId = acct.AccountID;

    document.getElementById('account-value').textContent = `Portfolio: $${fmt(acct.TotalValue)}`;
    document.getElementById('stat-total').textContent = '$' + fmt(acct.TotalValue);
    document.getElementById('stat-cash').textContent = '$' + fmt(acct.Cash);
    document.getElementById('stat-bp').textContent = '$' + fmt(acct.BuyingPower);

    const pnlEl = document.getElementById('stat-pnl');
    const pnl = acct.DayPnL || 0;
    pnlEl.textContent = (pnl >= 0 ? '+' : '') + '$' + fmt(Math.abs(pnl));
    pnlEl.className = 'stat-value ' + (pnl >= 0 ? 'positive' : 'negative');
  } catch (err) {
    console.error('refreshAccount:', err);
  }
}

// ── Positions ─────────────────────────────────────────────────────────────────

async function refreshPositions() {
  const tbody = document.getElementById('positions-body');
  try {
    const positions = await tsClient.getPositions();
    if (!positions.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-row">No open positions</td></tr>';
      return;
    }
    tbody.innerHTML = positions.map(p => {
      const pnl = p.UnrealizedPnL || 0;
      const cls = pnl >= 0 ? 'positive' : 'negative';
      return `<tr>
        <td><strong>${esc(p.Symbol)}</strong></td>
        <td>${p.Quantity}</td>
        <td>$${fmt(p.AveragePrice)}</td>
        <td>$${fmt(p.Last)}</td>
        <td class="${cls}">${pnl >= 0 ? '+' : ''}$${fmt(Math.abs(pnl))}</td>
        <td>
          <button class="btn btn-danger btn-sm" onclick="quickClose('${esc(p.Symbol)}')">Close</button>
        </td>
      </tr>`;
    }).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-row error-row">${esc(err.message)}</td></tr>`;
  }
}

// ── Orders ────────────────────────────────────────────────────────────────────

async function refreshOrders() {
  const tbody = document.getElementById('orders-body');
  try {
    const orders = await tsClient.getOrders();
    if (!orders.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-row">No orders today</td></tr>';
      return;
    }
    tbody.innerHTML = orders.slice(0, 20).map(o => {
      const sideCls = o.Side === 'BUY' ? 'badge-active' : 'badge-inactive';
      const statusMap = { FLL: 'Filled', NEW: 'Working', CAN: 'Cancelled', REJ: 'Rejected' };
      const statusLabel = statusMap[o.Status] || o.Status;
      const time = new Date(o.Time).toLocaleTimeString();
      return `<tr>
        <td class="muted">${time}</td>
        <td><strong>${esc(o.Symbol)}</strong></td>
        <td><span class="badge ${sideCls}">${o.Side}</span></td>
        <td>${o.Quantity}</td>
        <td>${o.FilledPrice ? '$' + fmt(o.FilledPrice) : '—'}</td>
        <td>${statusLabel}</td>
      </tr>`;
    }).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-row error-row">${esc(err.message)}</td></tr>`;
  }
}

// ── Quick Close ───────────────────────────────────────────────────────────────

async function quickClose(symbol) {
  if (!confirm(`Close entire ${symbol} position?`)) return;
  try {
    await tsClient.closePosition(tsClient.accountId, symbol);
    appendSystemMessage(`✅ Closed ${symbol} position`);
    await refreshAll();
  } catch (err) {
    appendSystemMessage(`❌ Failed to close ${symbol}: ${err.message}`);
  }
}

// ── Quote ─────────────────────────────────────────────────────────────────────

async function getQuote() {
  const input = document.getElementById('quote-input').value.trim();
  if (!input) return;
  const symbols = input.split(/[\s,]+/).filter(Boolean);
  const resultEl = document.getElementById('quote-result');
  resultEl.innerHTML = '<p class="muted">Loading...</p>';
  try {
    const quotes = await tsClient.getQuote(symbols);
    resultEl.innerHTML = quotes.map(q => {
      if (q.error) return `<div class="quote-item error-row">${esc(q.Symbol)}: ${esc(q.error)}</div>`;
      const chgCls = (q.NetChange || 0) >= 0 ? 'positive' : 'negative';
      return `<div class="quote-item">
        <span class="quote-sym">${esc(q.Symbol)}</span>
        <span class="quote-price">$${fmt(q.Last)}</span>
        <span class="${chgCls}">${fmtPct(q.NetChangePct)}</span>
        <span class="muted quote-vol">Vol: ${(q.Volume / 1e6).toFixed(1)}M</span>
      </div>`;
    }).join('');
  } catch (err) {
    resultEl.innerHTML = `<p class="error-row">${esc(err.message)}</p>`;
  }
}

document.getElementById('quote-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') getQuote();
});

// ── Chat ──────────────────────────────────────────────────────────────────────

function appendMsg(role, html) {
  const container = document.getElementById('chat-messages');
  const div = document.createElement('div');
  div.className = `msg msg-${role}`;
  div.innerHTML = `<div class="msg-bubble">${html}</div>`;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
  return div;
}

function appendSystemMessage(text) {
  const container = document.getElementById('chat-messages');
  const div = document.createElement('div');
  div.className = 'msg msg-system';
  div.innerHTML = `<div class="msg-system-text">${esc(text)}</div>`;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

function clearChat() {
  document.getElementById('chat-messages').innerHTML = '';
  claudeTrading.clearHistory();
  appendMsg('assistant', 'Chat cleared. How can I help?');
}

async function sendMessage() {
  const input = document.getElementById('chat-input');
  const text = input.value.trim();
  if (!text) return;

  input.value = '';
  appendMsg('user', esc(text));

  const btn = document.getElementById('btn-send');
  btn.disabled = true;
  btn.textContent = '...';

  const thinkingDiv = appendMsg('assistant', '<span class="typing">●●●</span>');

  try {
    const response = await claudeTrading.chat(text);
    thinkingDiv.remove();

    if (response.text) {
      appendMsg('assistant', mdToHtml(response.text));
    }

    if (response.action) {
      await executeAction(response.action);
    }
  } catch (err) {
    thinkingDiv.remove();
    appendMsg('assistant', `❌ Error: ${esc(err.message)}`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'שלח';
    input.focus();
  }
}

async function executeAction(action) {
  const { tool, args } = action;

  try {
    let result;

    switch (tool) {
      case 'get_quote': {
        const syms = args.symbols || [args.symbol];
        result = await tsClient.getQuote(syms);
        const followup = await claudeTrading.injectToolResult(tool, result);
        if (followup.text) appendMsg('assistant', mdToHtml(followup.text));
        break;
      }

      case 'get_positions': {
        result = await tsClient.getPositions();
        const followup = await claudeTrading.injectToolResult(tool, result);
        if (followup.text) appendMsg('assistant', mdToHtml(followup.text));
        break;
      }

      case 'get_account': {
        result = await tsClient.getAccounts();
        const followup = await claudeTrading.injectToolResult(tool, result);
        if (followup.text) appendMsg('assistant', mdToHtml(followup.text));
        break;
      }

      case 'place_order': {
        // Show confirmation dialog
        window._pendingOrderArgs = args;
        const total = (args.qty * (args.limit_price || getSimPrice(args.symbol))).toFixed(2);
        document.getElementById('order-modal-title').textContent =
          args.side === 'BUY' ? '🟢 Confirm Buy Order' : '🔴 Confirm Sell Order';
        document.getElementById('order-modal-body').innerHTML = `
          <table class="confirm-table">
            <tr><td>Symbol</td><td><strong>${esc(args.symbol)}</strong></td></tr>
            <tr><td>Side</td><td><strong>${esc(args.side)}</strong></td></tr>
            <tr><td>Quantity</td><td>${args.qty} shares</td></tr>
            <tr><td>Order Type</td><td>${args.order_type || 'Market'}</td></tr>
            ${args.limit_price ? `<tr><td>Limit Price</td><td>$${fmt(args.limit_price)}</td></tr>` : ''}
            <tr><td>Est. Total</td><td><strong>$${fmt(total)}</strong></td></tr>
          </table>
        `;
        document.getElementById('order-overlay').classList.remove('hidden');
        break;
      }

      case 'close_position': {
        window._pendingOrderArgs = { _closeSymbol: args.symbol };
        document.getElementById('order-modal-title').textContent = '⚠️ Close Position';
        document.getElementById('order-modal-body').innerHTML = `
          <p>Close entire <strong>${esc(args.symbol)}</strong> position at market price?</p>`;
        document.getElementById('order-overlay').classList.remove('hidden');
        break;
      }

      case 'close_all_positions': {
        window._pendingOrderArgs = { _closeAll: true };
        document.getElementById('order-modal-title').textContent = '⚠️ Close All Positions';
        document.getElementById('order-modal-body').innerHTML = `
          <p>This will close <strong>all open positions</strong> at market price. Are you sure?</p>`;
        document.getElementById('order-overlay').classList.remove('hidden');
        break;
      }

      default:
        console.warn('Unknown tool:', tool);
    }
  } catch (err) {
    appendMsg('assistant', `❌ Tool error (${tool}): ${esc(err.message)}`);
  }
}

function getSimPrice(symbol) {
  return tsClient._simState?.prices?.[symbol?.toUpperCase()] || 100;
}

function cancelOrder() {
  document.getElementById('order-overlay').classList.add('hidden');
  window._pendingOrderArgs = null;
  appendSystemMessage('Order cancelled.');
}

async function confirmOrder() {
  const args = window._pendingOrderArgs;
  if (!args) return;
  document.getElementById('order-overlay').classList.add('hidden');
  window._pendingOrderArgs = null;

  try {
    let result;
    if (args._closeAll) {
      result = await tsClient.closeAllPositions(tsClient.accountId);
      appendSystemMessage(`✅ Closed ${result.length} positions`);
    } else if (args._closeSymbol) {
      result = await tsClient.closePosition(tsClient.accountId, args._closeSymbol);
      appendSystemMessage(`✅ Closed ${args._closeSymbol} position — filled at $${fmt(result.FilledPrice)}`);
    } else {
      result = await tsClient.placeOrder(tsClient.accountId, {
        symbol: args.symbol,
        qty: args.qty,
        side: args.side,
        orderType: args.order_type || 'Market',
        limitPrice: args.limit_price || null,
      });
      appendSystemMessage(
        `✅ Order placed — ${args.side} ${args.qty} ${args.symbol} @ $${fmt(result.FilledPrice)} (ID: ${result.OrderID})`
      );
    }
    await refreshAll();

    // Let Claude know the order was placed
    const followup = await claudeTrading.injectToolResult('place_order', result);
    if (followup.text) appendMsg('assistant', mdToHtml(followup.text));
  } catch (err) {
    appendSystemMessage(`❌ Order failed: ${err.message}`);
  }
}

// ── Chat Input Keyboard ───────────────────────────────────────────────────────

document.getElementById('chat-input').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

// ── Markdown Helper ───────────────────────────────────────────────────────────

function mdToHtml(text) {
  return text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/`(.*?)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br>');
}

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Setup ─────────────────────────────────────────────────────────────────────

document.getElementById('btn-setup-save').addEventListener('click', async () => {
  const key = document.getElementById('setup-anthropic').value.trim();
  const errEl = document.getElementById('setup-error');
  errEl.classList.add('hidden');

  if (!key) {
    errEl.textContent = 'Anthropic API key is required.';
    errEl.classList.remove('hidden');
    return;
  }

  const cfg = {
    anthropicKey: key,
    tsClientId: document.getElementById('setup-ts-client').value.trim(),
    tsClientSecret: document.getElementById('setup-ts-secret').value.trim(),
  };

  document.getElementById('btn-setup-save').disabled = true;
  document.getElementById('btn-setup-save').textContent = 'Connecting...';

  try {
    await startApp(cfg);
  } catch (err) {
    errEl.textContent = 'Error: ' + err.message;
    errEl.classList.remove('hidden');
    document.getElementById('btn-setup-save').disabled = false;
    document.getElementById('btn-setup-save').textContent = 'Connect & Start Trading';
  }
});

document.getElementById('btn-settings').addEventListener('click', () => {
  document.getElementById('setup-overlay').classList.remove('hidden');
  document.getElementById('app').classList.add('hidden');
});

// Auto-load if config exists
(async () => {
  const cfg = loadConfig();
  if (cfg.anthropicKey) {
    document.getElementById('setup-anthropic').value = cfg.anthropicKey;
    document.getElementById('setup-ts-client').value = cfg.tsClientId || '';
    document.getElementById('setup-ts-secret').value = cfg.tsClientSecret || '';
    await startApp(cfg).catch(console.error);
  }
})();

// Expose globals
window.refreshPositions = refreshPositions;
window.refreshOrders = refreshOrders;
window.quickClose = quickClose;
window.getQuote = getQuote;
window.sendMessage = sendMessage;
window.clearChat = clearChat;
window.cancelOrder = cancelOrder;
window.confirmOrder = confirmOrder;
