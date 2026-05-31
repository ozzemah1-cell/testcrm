/**
 * Claude Trading Assistant
 * Uses Anthropic API to interpret natural language trading commands
 * and execute them via TradeStation.
 */

const CLAUDE_API = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-4-6';

const SYSTEM_PROMPT = `You are a professional trading assistant connected to a TradeStation brokerage account.
You help users trade stocks, ETFs, and other securities using natural language.

You have access to these tools:
- get_quote(symbols): Get real-time quotes for one or more symbols
- get_positions(): Get current open positions
- get_account(): Get account balance and portfolio summary
- place_order(symbol, qty, side, order_type, limit_price): Place a trade order
- close_position(symbol): Close an entire position
- close_all_positions(): Close all open positions

Rules:
1. Always confirm the details of any order before placing it (the UI will show a confirmation dialog)
2. For buy/sell requests, extract: symbol, quantity, side (BUY/SELL), and optional limit price
3. If the user gives ambiguous instructions, ask for clarification
4. Provide helpful context: price levels, P&L impact, portfolio weight
5. Respond in the same language as the user (Hebrew or English)
6. When you want to execute a tool, respond with a JSON action block like:
   <action>{"tool":"place_order","args":{"symbol":"AAPL","qty":10,"side":"BUY","order_type":"Market"}}</action>
   <action>{"tool":"get_quote","args":{"symbols":["AAPL","MSFT"]}}</action>
   <action>{"tool":"get_positions","args":{}}</action>
   <action>{"tool":"get_account","args":{}}</action>
   <action>{"tool":"close_position","args":{"symbol":"TSLA"}}</action>
   <action>{"tool":"close_all_positions","args":{}}</action>
7. After the action tag, provide a natural language explanation of what you're doing.
8. For orders that would cost >$5,000 or >1000 shares, explicitly mention the total cost.`;

class ClaudeTrading {
  constructor() {
    this.apiKey = null;
    this.history = [];
    this.pendingOrder = null;
  }

  init(apiKey) {
    this.apiKey = apiKey;
  }

  async chat(userMessage) {
    if (!this.apiKey) throw new Error('Anthropic API key not set');

    this.history.push({ role: 'user', content: userMessage });

    const resp = await fetch(CLAUDE_API, {
      method: 'POST',
      headers: {
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
        'anthropic-dangerous-direct-browser-calls': 'true',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1024,
        system: SYSTEM_PROMPT,
        messages: this.history,
      }),
    });

    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.error?.message || `API error ${resp.status}`);
    }

    const data = await resp.json();
    const assistantText = data.content[0]?.text || '';
    this.history.push({ role: 'assistant', content: assistantText });

    return this._parseResponse(assistantText);
  }

  _parseResponse(text) {
    const actionMatch = text.match(/<action>([\s\S]*?)<\/action>/);
    const displayText = text.replace(/<action>[\s\S]*?<\/action>/g, '').trim();

    let action = null;
    if (actionMatch) {
      try {
        action = JSON.parse(actionMatch[1]);
      } catch (e) {
        console.warn('Failed to parse action:', actionMatch[1]);
      }
    }

    return { text: displayText, action };
  }

  clearHistory() {
    this.history = [];
  }

  // Inject tool results back as a follow-up message
  async injectToolResult(toolName, result) {
    const resultMsg = `[Tool result for ${toolName}]: ${JSON.stringify(result, null, 2)}`;
    return this.chat(resultMsg);
  }
}

window.claudeTrading = new ClaudeTrading();
