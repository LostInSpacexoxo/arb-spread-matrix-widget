# arb-spread-matrix-widget

Compare public best bids and asks across ten exchanges in a Shadow DOM Web Component, Node.js ESM library or CLI. Buy on the row at its ask and sell on the column at its bid. Green cells have positive net spread after both taker fees.

## Install and run

Use Node.js 20 or newer. After npm publication, install v0.1.0 and run the local binary with npx.

```sh
npm install arb-spread-matrix-widget@0.1.0
npx arb-spread-matrix snapshot --demo
npx arb-spread-matrix snapshot --symbol BTC --json
npx arb-spread-matrix snapshot --symbol ETH --exchanges binance,bybit,okx --fee binance=7.5 --fee okx=8 --out snapshot.json
npx arb-spread-matrix serve --symbol BTC --port 8787 --refresh-ms 5000
```

Open [the local demo](http://127.0.0.1:8787/) and stop it with Ctrl+C. The loopback server shares a cached snapshot across requests to `/api/matrix.json` and refreshes on demand. Any origin can read it via CORS. Only public, keyless SDK market data is used. There is no trading, telemetry or postinstall hook.

To run from GitHub instead, build once and use `node dist/cli.js` in place of `npx arb-spread-matrix`.

```sh
git clone https://github.com/LostInSpacexoxo/arb-spread-matrix-widget.git
cd arb-spread-matrix-widget
npm ci --ignore-scripts
npm run build
node dist/cli.js snapshot --demo --exchanges gateio,kucoin,kraken
```

The last command produced this output from the bundled synthetic BTC quotes.

```text
BTC | net (gross) bps | * executable
Buy / Sell          Gate.io           KuCoin          Kraken
Gate.io                   -    -3.56 (16.45)  17.12* (37.17)
KuCoin      -37.04 (-17.09)                -   0.42* (20.44)
Kraken      -57.69 (-37.79)  -40.92 (-20.98)               -
Best: Gate.io -> Kraken  17.118335 bps net
```

Omit `--demo` for current public quotes. Both commands default to BTC, all exchanges, 10 bps per leg, `--max-age-ms 30000` and `--top 5` ranked routes in JSON. The default fees are illustrative. Set your own using repeated `--fee exchange=bps` flags.

## Embed

Copy `dist/widget.js` from the installed package or local build to your site. This standalone script includes the styles and demo data. Without a source the widget makes no requests.

```html
<script defer src="/dist/widget.js"></script>
<arb-spread-matrix theme="light"></arb-spread-matrix>
```

For the running local service, use the following on a local page.

```html
<script defer src="http://127.0.0.1:8787/dist/widget.js"></script>
<arb-spread-matrix
  src="http://127.0.0.1:8787/api/matrix.json"
  refresh-ms="5000"
  theme="dark"
  fees='{"kraken":25,"gateio":8.5}'
></arb-spread-matrix>
```

Set `src` to a hosted `snapshot.json` and omit `refresh-ms` for a single fetch. For inline JSON set the `snapshot` attribute or assign a parsed snapshot to the element's `.snapshot` property after registration. The widget recomputes routes from quotes, applies fee edits locally and expires quotes using the snapshot limit or the `max-age-ms` attribute. The upper number is net bps and the lower number is gross bps. Row times are UTC.

For an offline iframe, keep `demo/index.html` and `dist/widget.js` in their package layout. For a live local iframe, use the same path under `http://127.0.0.1:8787`.

```html
<iframe
  title="Cross-exchange spread matrix"
  src="/demo/index.html"
  width="100%"
  height="1020"
  style="border: 0"
></iframe>
```

## ESM and calculation

```js
import { fetchSnapshot, buildMatrix } from "arb-spread-matrix-widget";

const snapshot = await fetchSnapshot({ symbol: "BTC" });
const { routes } = buildMatrix(snapshot.quotes, {
  symbol: snapshot.symbol,
  fees: { gateio: "8.5", kucoin: 12 },
  top: 3,
});
console.table(routes);
```

For math alone, import `buildMatrix` from `arb-spread-matrix-widget/matrix`. Each quote has an `exchange` ID, decimal-string `bid` and `ask`, and a Unix millisecond `timestamp`. The feed uses receipt time when the SDK response lacks a timestamp. Missing and stale venues retain their positions with null cells, as does the diagonal.

Gross bps equal `10000 × (bid / ask − 1)`. Net bps use `10000 × (proceeds / cost − 1)`, where `proceeds = bid × (1 − sellFee / 10000)` and `cost = ask × (1 + buyFee / 10000)`. Fixed-point integers support 30 fractional digits. The engine compares proceeds with cost and sorts exact ratios before rounding JSON spreads to six decimals.

**Market assumptions.** Coinbase uses USD spot, Hyperliquid uses the USD perpetual and the other eight use USDT spot. The matrix treats USD and USDT at parity. “Executable” only checks fresh top-of-book prices and fees. Size, slippage, funding, transfers and settlement differences can change the outcome.

## Siebly SDKs

The Node feed calls the Siebly SDKs directly because they make signing, types and reconnects easy to use. This widget uses their public REST methods with the SDKs' default broker, referral and channel settings.

| Exchange ID   | npm                                                                              | GitHub                                                                  |
| ------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `gateio`      | [gateio-api](https://www.npmjs.com/package/gateio-api)                           | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api)           |
| `kucoin`      | [kucoin-api](https://www.npmjs.com/package/kucoin-api)                           | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api)           |
| `coinbase`    | [coinbase-api](https://www.npmjs.com/package/coinbase-api)                       | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api)       |
| `hyperliquid` | [@siebly/hyperliquid-api](https://www.npmjs.com/package/@siebly/hyperliquid-api) | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) |
| `kraken`      | [@siebly/kraken-api](https://www.npmjs.com/package/@siebly/kraken-api)           | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api)           |
| `htx`         | [@siebly/htx-api](https://www.npmjs.com/package/@siebly/htx-api)                 | [sieblyio/htx-api](https://github.com/sieblyio/htx-api)                 |
| `binance`     | [binance](https://www.npmjs.com/package/binance)                                 | [sieblyio/binance](https://github.com/sieblyio/binance)                 |
| `bybit`       | [bybit-api](https://www.npmjs.com/package/bybit-api)                             | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api)             |
| `okx`         | [okx-api](https://www.npmjs.com/package/okx-api)                                 | [sieblyio/okx-api](https://github.com/sieblyio/okx-api)                 |
| `bitget`      | [bitget-api](https://www.npmjs.com/package/bitget-api)                           | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api)           |

## Verification

```sh
npm run typecheck
npm run build
npm run lint
npm test
npm run verify:package
```

The offline suite uses all ten SDKs against local HTTP fixtures. Package verification installs the tarball with `--ignore-scripts` in a temporary directory. `npm run test:live` exits 2 unless explicitly enabled. `ARB_MATRIX_LIVE_DATA=1 npm run test:live` calls all ten public markets and requires ten fresh quotes and 90 off-diagonal cells.

[MIT license](LICENSE)
