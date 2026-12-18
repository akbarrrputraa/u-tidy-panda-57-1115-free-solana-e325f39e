// Exposure-scaled relative-strength rotation for hourly Solana bars (bars-replay/v1).
//
// Idea: a 72-hour final window with no warm-up gives almost no history, so the bot starts
// diversified instead of waiting, then rebalances only every 12 bars (hourly/6-hourly
// rotation was mostly noise and fees on the dev window). Total exposure follows the
// universe's own 12-bar trend: about 55% invested in a flat market, rising toward 100%
// in a strong uptrend and falling toward 15% in a strong downtrend, so it can beat
// buy-and-hold in a falling window without sitting in cash through a rising one.
// Within that exposure, weight tilts toward relative strength (6/12/24-bar log returns,
// shorter horizons weighted more, each scaled by sqrt(horizon)), and an asset that is
// both down over 12 bars and below its 24-bar EMA is dropped entirely. Per-asset weight
// is capped at 25% (the harness cap) and trades smaller than 3% of equity are skipped
// to avoid paying fees on drift (a 3% band cut dev-window trades without giving up
// margin over buy-and-hold in rolling 72-bar checks). Deterministic: no clock, no
// randomness, no network.

import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const REBALANCE_BARS = 12;
const INIT_EXPOSURE = 0.7;
const BASE_EXPOSURE = 0.55;
const TREND_GAIN = 3;
const MIN_EXPOSURE = 0.15;
const TILT = 0.5;
const MAX_WEIGHT = 0.25;
const BAND = 0.03;
const MAX_SLIPPAGE_BPS = 2000;
const LOOKBACKS: ReadonlyArray<readonly [number, number]> = [
  [6, 3],
  [12, 2],
  [24, 1],
];

/** Latest close per symbol as of every batch so far (null before its first bar), by seq. */
const history = new Map<string, (number | null)[]>();

function closeAt(symbol: string, seq: number): number | null {
  const closes = history.get(symbol);
  if (closes === undefined || seq < 0 || seq >= closes.length) return null;
  return closes[seq] ?? null;
}

function logReturn(symbol: string, seq: number, lookback: number): number | null {
  const now = closeAt(symbol, seq);
  const then = closeAt(symbol, seq - lookback);
  if (now === null || then === null || now <= 0 || then <= 0) return null;
  return Math.log(now / then);
}

/** 24-bar EMA of closes up to `seq`, seeded with the first close seen; null if none. */
function ema24(symbol: string, seq: number): number | null {
  const closes = history.get(symbol);
  if (closes === undefined) return null;
  const alpha = 2 / 25;
  let value: number | null = null;
  for (let i = 0; i <= seq && i < closes.length; i++) {
    const c = closes[i];
    if (c === null || c === undefined) continue;
    value = value === null ? c : alpha * c + (1 - alpha) * value;
  }
  return value;
}

function strength(symbol: string, seq: number): number | null {
  let total = 0;
  let weight = 0;
  for (const [lookback, w] of LOOKBACKS) {
    const r = logReturn(symbol, seq, lookback);
    if (r !== null) {
      total += (w * r) / Math.sqrt(lookback);
      weight += w;
    }
  }
  return weight === 0 ? null : total / weight;
}

/** Target portfolio weights (fractions of equity) for a rebalance at batch `seq`. */
function targetWeights(state: BarsState, seq: number): Map<string, number> {
  const symbols = state.hello.symbols.map((s) => s.symbol);
  const scores = new Map<string, number>();
  for (const symbol of symbols) {
    const score = strength(symbol, seq);
    if (score !== null) scores.set(symbol, score);
  }
  const weights = new Map<string, number>();
  if (scores.size === 0) return weights;

  // Universe trend over 12 bars drives total exposure.
  let trendSum = 0;
  let trendCount = 0;
  for (const symbol of symbols) {
    const r = logReturn(symbol, seq, 12);
    if (r !== null) {
      trendSum += r;
      trendCount++;
    }
  }
  const trend = trendCount === 0 ? 0 : trendSum / trendCount;
  const exposure = Math.max(MIN_EXPOSURE, Math.min(1, BASE_EXPOSURE + TREND_GAIN * trend));

  const mean = [...scores.values()].reduce((a, b) => a + b, 0) / scores.size;
  const raw = new Map<string, number>();
  for (const [symbol, score] of scores) {
    const r12 = logReturn(symbol, seq, 12);
    const ema = ema24(symbol, seq);
    const now = closeAt(symbol, seq);
    // Drop an asset in a confirmed local downtrend; keep everything else tilted.
    if (r12 !== null && r12 <= 0 && ema !== null && now !== null && now <= ema) {
      raw.set(symbol, 0);
    } else {
      raw.set(symbol, Math.max(0.2, 1 + TILT * (score - mean) * 100));
    }
  }
  const rawTotal = [...raw.values()].reduce((a, b) => a + b, 0);
  if (rawTotal === 0) return weights;
  for (const [symbol, w] of raw) {
    weights.set(symbol, Math.min(MAX_WEIGHT, (exposure * w) / rawTotal));
  }
  return weights;
}

/** Orders moving the portfolio toward `weights`, respecting cash and the weight cap. */
function ordersToward(state: BarsState, weights: Map<string, number>): OrderInput[] {
  const equity = Number(state.equity);
  const minNotional = Number(state.hello.fees.min_notional_quote_units);
  const orders: OrderInput[] = [];
  const buys: { symbol: string; notional: number }[] = [];

  for (const { symbol } of state.hello.symbols) {
    const target = (weights.get(symbol) ?? 0) * equity;
    const position = state.positions.get(symbol);
    const current = position === undefined ? 0 : Number(state.value(symbol, position.qty));
    if (current > target + BAND * equity && position !== undefined && current > 0) {
      const sellValue = target === 0 ? current : current - target;
      const qty =
        target === 0
          ? position.qty
          : (position.qty * BigInt(Math.floor(sellValue))) / BigInt(Math.floor(current));
      if (qty > 0n) orders.push({ side: 'sell', symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
    } else if (target > current + BAND * equity) {
      buys.push({ symbol, notional: target - current });
    }
  }

  // A sell's proceeds never fund a buy in the same reply: scale buys to cash on hand.
  const cashBudget = Number(state.cash) * 0.99;
  const buyTotal = buys.reduce((a, b) => a + b.notional, 0);
  const scale = buyTotal > cashBudget && buyTotal > 0 ? cashBudget / buyTotal : 1;
  for (const buy of buys) {
    const room = Number(state.weightRoom(buy.symbol));
    const notional = Math.floor(Math.min(buy.notional * scale, room));
    if (notional >= minNotional && notional > 0) {
      orders.push({
        side: 'buy',
        symbol: buy.symbol,
        notional_quote_units: BigInt(notional),
        max_slippage_bps: MAX_SLIPPAGE_BPS,
      });
    }
  }
  return orders.slice(0, state.hello.caps.max_orders_per_bar);
}

await runBars({
  onBatch(state, batch) {
    for (const { symbol } of state.hello.symbols) {
      const closes = history.get(symbol) ?? [];
      const close = state.close(symbol);
      closes.push(close === null ? null : Number(close));
      history.set(symbol, closes);
    }
    if (state.warmingUp) return [];
    const age = batch.seq - state.warmupBars;
    if (age === 0) {
      const priced = state.hello.symbols
        .map((s) => s.symbol)
        .filter((symbol) => state.close(symbol) !== null);
      if (priced.length === 0) return [];
      const each = Math.min(MAX_WEIGHT, INIT_EXPOSURE / priced.length);
      return ordersToward(state, new Map(priced.map((symbol) => [symbol, each])));
    }
    if (age % REBALANCE_BARS !== 0) return [];
    return ordersToward(state, targetWeights(state, batch.seq));
  },
});
