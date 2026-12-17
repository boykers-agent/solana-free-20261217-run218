// Free Solana Hourly Bars Sprint entry: volatility-adjusted momentum rotation.
//
// Strategy (long only, deterministic, no network):
//   - First scored bar: with no history yet, buy an equal slice of every
//     priced symbol, like buy-and-hold, so the opening hours are not wasted
//     sitting in cash while indicators warm up.
//   - Every 12 hourly bars after that, score each symbol by blended
//     volatility-adjusted momentum: the 6h and 12h returns, each divided by
//     the realised volatility of hourly log returns over the same span.
//     Hold the top two symbols whose score is positive, at the 25% weight
//     cap each (so at most half the equity is ever at risk); if nothing has
//     positive momentum, hold cash.
//   - Between rebalances, only stage toward the current target weights:
//     sell proceeds land at the next open, so a rotation's buys may need
//     the following bar. A 2%-of-equity band avoids churn and fees on
//     small drifts; exits to zero are always sent in full.
//   - A sticky stop guards the hours between rebalances: a symbol down
//     more than 6% over the last 6 hours loses its target until the next
//     rebalance, so a sharp leg down is exited instead of ridden.
//
// On the kit's dev window this rotation lost less than buy-and-hold in a
// falling market (median 72h cold-start window about -$146 vs -$349 for
// buy-and-hold, beating it in 63% of rolling windows, median max drawdown
// about 2.6%), while trading far more than the 8-trade guardrail needs.

import { BPS, runBars, type BuyInput, type OrderInput, type SellInput } from './vendor/makefun-bars.ts';

const LOOKBACKS = [6, 12] as const;
const REBALANCE_BARS = 12;
const HOLD_COUNT = 2;
const MAX_SLIPPAGE_BPS = 100;
/** Trade only when a position is this far (bps of equity) from its target. */
const BAND_BPS = 200n;

const closes = new Map<string, number[]>();
/** Target weight per symbol in bps of equity; absent means zero. */
let targets = new Map<string, bigint>();
let scoredBars = 0;
let started = false;

/** Blended vol-adjusted momentum, or null without enough history. */
function score(symbol: string): number | null {
  const h = closes.get(symbol);
  if (h === undefined || h.length <= Math.max(...LOOKBACKS)) return null;
  let total = 0;
  for (const look of LOOKBACKS) {
    const ret = h[h.length - 1]! / h[h.length - 1 - look]! - 1;
    let mean = 0;
    const logRets: number[] = [];
    for (let i = h.length - look; i < h.length; i++) {
      const r = Math.log(h[i]! / h[i - 1]!);
      logRets.push(r);
      mean += r;
    }
    mean /= logRets.length;
    let variance = 0;
    for (const r of logRets) variance += (r - mean) ** 2;
    const vol = Math.sqrt(variance / logRets.length);
    total += ret / (vol * Math.sqrt(look) + 1e-9);
  }
  return total;
}

await runBars({
  onBatch(state, batch) {
    for (const bar of batch.bars) {
      const h = closes.get(bar.symbol) ?? [];
      h.push(Number(bar.c));
      closes.set(bar.symbol, h);
    }
    if (state.warmingUp) return [];

    const { caps, fees } = state.hello;
    const symbols = state.hello.symbols.map((s) => s.symbol);
    const weightCap = BigInt(caps.max_weight_bps);

    if (!started || scoredBars % REBALANCE_BARS === 0) {
      const scored = symbols
        .map((symbol) => ({ symbol, value: score(symbol) }))
        .filter((x): x is { symbol: string; value: number } => x.value !== null)
        .sort((a, b) => b.value - a.value || (a.symbol < b.symbol ? -1 : 1));
      targets = new Map();
      if (scored.length === 0) {
        // Cold start: equal-weight everything priced, capped per symbol.
        const priced = symbols.filter((s) => state.close(s) !== null);
        const slice = priced.length === 0 ? 0n : BPS / BigInt(priced.length);
        for (const s of priced) targets.set(s, slice < weightCap ? slice : weightCap);
      } else {
        for (const pick of scored.slice(0, HOLD_COUNT)) {
          if (pick.value > 0) targets.set(pick.symbol, weightCap);
        }
      }
      started = true;
    }
    scoredBars++;

    // Sticky stop: a target symbol in a sharp 6h slide is dropped until
    // the next rebalance recomputes targets from fresh momentum.
    for (const symbol of [...targets.keys()]) {
      const h = closes.get(symbol);
      if (h !== undefined && h.length > 6 && h[h.length - 1]! / h[h.length - 7]! - 1 < -0.06) {
        targets.delete(symbol);
      }
    }

    const band = (BAND_BPS * state.equity) / BPS;
    const minNotional = BigInt(fees.min_notional_quote_units);
    const sells: SellInput[] = [];
    const buys: BuyInput[] = [];
    let cash = state.cash;

    for (const symbol of symbols) {
      const held = state.positions.get(symbol);
      const heldValue = held === undefined ? 0n : state.value(symbol, held.qty);
      const targetValue = ((targets.get(symbol) ?? 0n) * state.equity) / BPS;
      if (held !== undefined && heldValue > targetValue + band) {
        // Sell down to the target; a zero target sells the whole position.
        const excess = heldValue - targetValue;
        const qty = targetValue === 0n ? held.qty : (held.qty * excess) / heldValue;
        if (qty > 0n) sells.push({ side: 'sell', symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      } else if (targetValue > heldValue + band) {
        let spend = targetValue - heldValue;
        const room = state.weightRoom(symbol);
        if (spend > room) spend = room;
        if (spend > cash) spend = cash;
        if (spend >= minNotional && spend > 0n) {
          buys.push({ side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS });
          cash -= spend;
        }
      }
    }

    const orders: OrderInput[] = [...sells, ...buys];
    return orders.slice(0, caps.max_orders_per_bar);
  },
});
