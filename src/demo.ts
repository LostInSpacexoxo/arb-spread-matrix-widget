import {
  buildMatrix,
  exchanges,
  type Exchange,
  type MatrixOptions,
} from "./matrix.js";

// Synthetic BTC quotes. Keep prices fixed and anchor quote ages to the preview.
const prices: Record<Exchange, [string, string]> = {
  gateio: ["67412.40", "67415.20"],
  kucoin: ["67526.10", "67527.80"],
  coinbase: ["67609.50", "67610.20"],
  hyperliquid: ["67515.30", "67517.40"],
  kraken: ["67665.80", "67668.10"],
  htx: ["67483.60", "67486.10"],
  binance: ["67568.90", "67569.00"],
  bybit: ["67439.20", "67441.60"],
  okx: ["67592.30", "67593.10"],
  bitget: ["67462.80", "67465.90"],
};

export function demoSnapshot(options: MatrixOptions = {}, ids = exchanges) {
  const now = options.now ?? Date.now();
  return buildMatrix(
    ids.map((exchange) => {
      const [bid, ask] = prices[exchange];
      return {
        exchange,
        bid,
        ask,
        timestamp: now - 150 * exchanges.indexOf(exchange),
      };
    }),
    { ...options, now, symbol: "BTC" },
  );
}
