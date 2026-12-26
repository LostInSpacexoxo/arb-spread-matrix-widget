import { RestClient as Gate } from "gateio-api";
import { SpotClient as KuCoin } from "kucoin-api";
import { CBExchangeClient as Coinbase } from "coinbase-api";
import { RestClient as Hyperliquid } from "@siebly/hyperliquid-api";
import { SpotClient as Kraken } from "@siebly/kraken-api";
import { SpotClient as HTX } from "@siebly/htx-api";
import { MainClient as Binance } from "binance";
import { RestClientV5 as Bybit } from "bybit-api";
import { RestClient as OKX } from "okx-api";
import { RestClientV3 as Bitget } from "bitget-api";
import {
  buildMatrix,
  exchanges,
  validateSymbol,
  validateOptions,
  validateExchanges,
  type Exchange,
  type MatrixOptions,
  type Quote,
} from "./matrix.js";

export interface FeedOptions extends Omit<MatrixOptions, "now"> {
  exchanges?: Exchange[];
}

// A loopback port is only used by integration tests. Never forward user options
// to SDK constructors. In particular, leave partner identifiers and headers alone.
export function createClients(port?: number) {
  const local = port ? { baseUrl: "http://127.0.0.1:" + port } : undefined;
  const network = { timeout: 8000 };
  return {
    gateio: new Gate(
      local ? { baseUrl: local.baseUrl + "/api/v4" } : undefined,
      network,
    ),
    kucoin: new KuCoin(local, network),
    coinbase: new Coinbase(local, network),
    hyperliquid: new Hyperliquid(local, network),
    kraken: new Kraken(local, network),
    htx: new HTX(local, network),
    binance: new Binance(local, network),
    bybit: new Bybit(local, network),
    okx: new OKX(local, network),
    bitget: new Bitget(local, network),
  };
}

async function readQuote(
  c: ReturnType<typeof createClients>,
  exchange: Exchange,
  base: string,
): Promise<Quote> {
  const symbol = base + "USDT";
  function quote(
    bid: string | number,
    ask: string | number,
    time: string | number = Date.now(),
  ) {
    return {
      exchange,
      bid: String(bid),
      ask: String(ask),
      timestamp: Number(time),
    };
  }
  switch (exchange) {
    case "gateio": {
      const [q] = await c.gateio.getSpotTicker({
        currency_pair: base + "_USDT",
      });
      return quote(q.highest_bid, q.lowest_ask);
    }
    case "kucoin": {
      const { data: q } = await c.kucoin.getTicker({ symbol: base + "-USDT" });
      return quote(q.bestBid, q.bestAsk, q.time);
    }
    case "coinbase": {
      const q = await c.coinbase.getProductBook({
        product_id: base + "-USD",
        level: 1,
      });
      return quote(
        q.bids[0][0],
        q.asks[0][0],
        q.time ? Date.parse(q.time) : undefined,
      );
    }
    case "hyperliquid": {
      const q = await c.hyperliquid.getOrderBook({ coin: base });
      return quote(q.levels[0][0].px, q.levels[1][0].px, q.time);
    }
    case "kraken": {
      const { result } = await c.kraken.getTicker({
        pair: base === "BTC" ? "XBTUSDT" : symbol,
      });
      const [q] = Object.values(result);
      return quote(q.b[0], q.a[0]);
    }
    case "htx": {
      const { tick, ts } = await c.htx.getTicker({
        symbol: symbol.toLowerCase(),
      });
      return quote(tick.bid[0], tick.ask[0], ts);
    }
    case "binance": {
      const q = await c.binance.getSymbolOrderBookTicker({ symbol });
      if (Array.isArray(q)) throw new Error("Expected one book");
      return quote(q.bidPrice, q.askPrice);
    }
    case "bybit": {
      const { result, time } = await c.bybit.getTickers({
        category: "spot",
        symbol,
      });
      const [q] = result.list;
      return quote(q.bid1Price, q.ask1Price, time);
    }
    case "okx": {
      const [q] = await c.okx.getTicker({ instId: base + "-USDT" });
      return quote(q.bidPx, q.askPx, q.ts);
    }
    case "bitget": {
      const { data: q } = await c.bitget.getOrderBook({
        category: "SPOT",
        symbol,
        limit: "5",
      });
      return quote(q.b[0][0], q.a[0][0], q.ts);
    }
  }
}

export function createFeed(
  options: FeedOptions = {},
  clients = createClients(),
) {
  const { exchanges: ids = exchanges, fees, top, maxAgeMs } = options;
  const symbol = validateSymbol(options.symbol ?? "BTC");
  validateExchanges(ids);
  validateOptions(options);
  return async () => {
    const quotes = await Promise.all(
      ids.map(async (exchange) => {
        try {
          return await readQuote(clients, exchange, symbol);
        } catch {
          return { exchange };
        }
      }),
    );
    return buildMatrix(quotes, { symbol, fees, top, maxAgeMs });
  };
}

export function fetchSnapshot(options: FeedOptions = {}) {
  return createFeed(options)();
}
