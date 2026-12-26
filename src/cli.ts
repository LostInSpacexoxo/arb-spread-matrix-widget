#!/usr/bin/env node
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { once } from "node:events";
import { createFeed } from "./feed.js";
import { matrixServer } from "./server.js";
import { demoSnapshot } from "./demo.js";
import {
  exchanges,
  validateSymbol,
  venues,
  type Exchange,
  type Snapshot,
} from "./matrix.js";

const help = `arb-spread-matrix snapshot [--json | --out FILE] [--demo]
arb-spread-matrix serve [--port 8787] [--refresh-ms 5000]

Options for either command
  --symbol BTC                Base asset
  --exchanges gateio,kraken   Comma-separated subset (default all)
  --fee gateio=8.5             Taker bps, repeatable (default 10)
  --max-age-ms 30000          Discard older quotes
  --top 5                     Maximum ranked routes in JSON
  --help                      Show usage

Exchanges: ${exchanges.join(", ")}
Public quotes only. Coinbase uses USD spot, Hyperliquid USD perpetual,
others USDT spot. Prices are compared at parity.`;

function table(s: Snapshot) {
  const labels = s.quotes.map((q) => venues[q.exchange]);
  const rows = [
    ["Buy / Sell", ...labels],
    ...s.matrix.map((row, i) => [
      labels[i],
      ...row.map((cell) =>
        cell
          ? `${Number(cell.netBps).toFixed(2)}${cell.executable ? "*" : ""} (${Number(cell.grossBps).toFixed(2)})`
          : "-",
      ),
    ]),
  ];
  const widths = rows[0].map((_, i) =>
    Math.max(...rows.map((row) => row[i].length)),
  );
  const best = s.routes[0];
  return [
    `${s.symbol} | net (gross) bps | * executable`,
    ...rows.map((row) =>
      row
        .map((v, i) => (i ? v.padStart(widths[i]) : v.padEnd(widths[i])))
        .join("  "),
    ),
    best
      ? `Best: ${venues[best.buy]} -> ${venues[best.sell]}  ${best.netBps} bps net`
      : "No ranked executable routes",
    ...s.quotes
      .filter((q) => q.status !== "fresh")
      .map((q) => venues[q.exchange] + " " + q.status),
  ].join("\n");
}

function integer(value: string, min = 0, max = 2147483647) {
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max)
    throw new Error(`Expected an integer between ${min} and ${max}`);
  return Number(value);
}
async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || ["--help", "-h"].includes(command) || args.includes("--help"))
    return console.log(help);
  if (command !== "snapshot" && command !== "serve")
    throw new Error("Expected snapshot or serve. See --help");
  const { values } = parseArgs({
    args,
    options: {
      symbol: { type: "string", default: "BTC" },
      exchanges: { type: "string" },
      fee: { type: "string", multiple: true },
      top: { type: "string", default: "5" },
      "max-age-ms": { type: "string", default: "30000" },
      json: { type: "boolean" },
      out: { type: "string" },
      demo: { type: "boolean" },
      port: { type: "string" },
      "refresh-ms": { type: "string" },
    },
  });
  const fees = Object.fromEntries(
    (values.fee ?? []).map((entry) => {
      if (entry.split("=").length !== 2)
        throw new Error("Use --fee exchange=bps");
      return entry.split("=");
    }),
  );
  const options = {
    exchanges: (values.exchanges?.split(",") as Exchange[]) ?? exchanges,
    symbol: validateSymbol(values.symbol),
    fees,
    top: integer(values.top),
    maxAgeMs: integer(values["max-age-ms"]),
  };
  if (command === "snapshot") {
    if (values.port !== undefined || values["refresh-ms"] !== undefined)
      throw new Error("Use port and refresh options with serve");
    if (values.demo && options.symbol !== "BTC")
      throw new Error("Demo prices are BTC only");
    const snapshot = values.demo
      ? demoSnapshot(options, options.exchanges)
      : await createFeed(options)();
    if (values.out !== undefined)
      await writeFile(values.out, JSON.stringify(snapshot, null, 2) + "\n");
    else
      console.log(
        values.json ? JSON.stringify(snapshot, null, 2) : table(snapshot),
      );
    if (snapshot.quotes.every((q) => q.status === "missing"))
      process.exitCode = 1;
    return;
  }
  if (values.out !== undefined || values.json || values.demo)
    throw new Error("Use output and demo options with snapshot");
  const refresh = integer(values["refresh-ms"] ?? "5000", 1);
  const server = matrixServer(createFeed(options), refresh);
  server.listen(integer(values.port ?? "8787", 0, 65535), "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address && typeof address !== "string")
    console.log("http://127.0.0.1:" + address.port + "/");
  process.once("SIGINT", () => server.close());
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
