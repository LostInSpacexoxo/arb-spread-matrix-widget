export const venues = {
  gateio: "Gate.io",
  kucoin: "KuCoin",
  coinbase: "Coinbase",
  hyperliquid: "Hyperliquid",
  kraken: "Kraken",
  htx: "HTX",
  binance: "Binance",
  bybit: "Bybit",
  okx: "OKX",
  bitget: "Bitget",
} as const;
export type Exchange = keyof typeof venues;
export const exchanges = Object.keys(venues) as Exchange[];
export type Fees = Partial<Record<Exchange, string | number>>;
export interface Quote {
  exchange: Exchange;
  bid?: string;
  ask?: string;
  timestamp?: number;
}
export interface MatrixOptions {
  symbol?: string;
  fees?: Fees;
  now?: number;
  maxAgeMs?: number;
  top?: number;
}
export interface Route {
  buy: Exchange;
  sell: Exchange;
  grossBps: string;
  netBps: string;
  executable: boolean;
}
export interface Snapshot {
  symbol: string;
  generatedAt: number;
  maxAgeMs: number;
  quotes: (Quote & {
    market: string;
    feeBps: string;
    status: "fresh" | "missing" | "stale";
  })[];
  matrix: (Route | null)[][];
  routes: Route[];
}

export function validateSymbol(symbol: string) {
  if (typeof symbol !== "string" || !/^[a-zA-Z0-9]{1,16}$/.test(symbol))
    throw new Error("Expected a base symbol such as BTC");
  return symbol.toUpperCase();
}
export function validateExchanges(ids: Exchange[]) {
  if (
    !ids.length ||
    ids.length > exchanges.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !exchanges.includes(id))
  )
    throw new Error("Expected unique exchanges from " + exchanges.join(", "));
}
export function market(id: Exchange) {
  return id === "hyperliquid"
    ? "USD perp"
    : id === "coinbase"
      ? "USD spot"
      : "USDT spot";
}

// Fixed point, with no rounding of inputs. Reject excess precision.
const scale = 10n ** 30n;
const basis = 10000n * scale;
function decimal(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return;
  const parts = /^(\d{1,40})(?:\.(\d{1,40}))?(?:[eE]([+-]?\d{1,2}))?$/.exec(
    String(value),
  );
  if (!parts) return;
  const fraction = parts[2] ?? "";
  const shift = 30 - fraction.length + Number(parts[3] ?? 0);
  if (shift < 0) return;
  return BigInt(parts[1] + fraction) * 10n ** BigInt(shift);
}
function formatBps(delta: bigint, cost: bigint) {
  const magnitude = delta < 0n ? -delta : delta;
  const rounded = (magnitude * 10000n * 1000000n + cost / 2n) / cost;
  const digits = rounded.toString().padStart(7, "0");
  return (
    (delta < 0n && rounded ? "-" : "") +
    digits.slice(0, -6) +
    "." +
    digits.slice(-6)
  );
}

export function validateOptions({
  fees = {},
  now = Date.now(),
  maxAgeMs = 30000,
  top = 5,
}: MatrixOptions) {
  if (
    !Number.isSafeInteger(maxAgeMs) ||
    maxAgeMs < 0 ||
    !Number.isSafeInteger(now) ||
    !Number.isSafeInteger(top) ||
    top < 0
  )
    throw new Error("Invalid freshness or route limit");
  for (const [id, value] of Object.entries(fees)) {
    const fee = decimal(value);
    if (!Object.hasOwn(venues, id) || fee === undefined || fee >= basis)
      throw new Error("Expected taker fees from 0 to below 10000 bps");
  }
}

export function buildMatrix(
  inputs: Quote[],
  {
    symbol = "BTC",
    fees = {},
    now = Date.now(),
    maxAgeMs = 30000,
    top = 5,
  }: MatrixOptions = {},
): Snapshot {
  symbol = validateSymbol(symbol);
  validateExchanges(inputs.map((q) => q.exchange));
  validateOptions({ fees, now, maxAgeMs, top });
  const quotes: Snapshot["quotes"] = inputs.map(
    ({ exchange, bid, ask, timestamp }) => {
      const info = {
        exchange,
        market: market(exchange),
        feeBps: String(fees[exchange] ?? 10),
      };
      if (
        !decimal(bid) ||
        !decimal(ask) ||
        typeof timestamp !== "number" ||
        !Number.isSafeInteger(timestamp) ||
        timestamp < 0 ||
        timestamp > 8640000000000000
      )
        return { ...info, status: "missing" };
      return {
        ...info,
        bid,
        ask,
        timestamp,
        status: Math.abs(now - timestamp) > maxAgeMs ? "stale" : "fresh",
      };
    },
  );
  const ranked: { route: Route; delta: bigint; cost: bigint }[] = [];
  const legs = quotes.map((q) => {
    if (q.status !== "fresh") return null;
    const bid = decimal(q.bid)!;
    const ask = decimal(q.ask)!;
    const fee = decimal(q.feeBps)!;
    return {
      exchange: q.exchange,
      bid,
      ask,
      cost: ask * (basis + fee),
      proceeds: bid * (basis - fee),
    };
  });
  const matrix = legs.map((buy) =>
    legs.map((sell) => {
      if (!buy || !sell || buy === sell) return null;
      const { cost, ask } = buy;
      const { bid } = sell;
      const delta = sell.proceeds - cost;
      const route = {
        buy: buy.exchange,
        sell: sell.exchange,
        grossBps: formatBps(bid - ask, ask),
        netBps: formatBps(delta, cost),
        executable: delta > 0n,
      };
      if (route.executable) ranked.push({ route, delta, cost });
      return route;
    }),
  );
  ranked.sort((a, b) => {
    const difference = b.delta * a.cost - a.delta * b.cost;
    return difference > 0n ? 1 : difference < 0n ? -1 : 0;
  });
  return {
    symbol,
    generatedAt: now,
    maxAgeMs,
    quotes,
    matrix,
    routes: ranked.slice(0, top).map((x) => x.route),
  };
}
