import test from "node:test";
import assert from "node:assert/strict";
import { buildMatrix } from "../dist/matrix.js";

const now = 100000;
const quotes = [
  { exchange: "gateio", bid: "99", ask: "100", timestamp: now },
  { exchange: "kucoin", bid: "101", ask: "102", timestamp: now },
  { exchange: "coinbase", bid: "100.20", ask: "100.3", timestamp: now },
];

test("buy the row ask, sell the column bid, charge fees on each leg", () => {
  const { matrix, routes } = buildMatrix(quotes, {
    now,
    fees: { gateio: "5", kucoin: "12.5" },
    top: 1,
  });
  assert.deepEqual(
    matrix.map((row) => row.length),
    [3, 3, 3],
  );
  assert.equal(matrix[0][0], null);
  assert.deepEqual(matrix[0][1], {
    buy: "gateio",
    sell: "kucoin",
    grossBps: "100.000000",
    netBps: "82.333833",
    executable: true,
  });
  assert.equal(matrix[1][0].executable, false);
  assert.equal(matrix[2][1].executable, true);
  assert.deepEqual(routes, [matrix[0][1]]);
});

test("strict positivity and ordering use unrounded decimals", () => {
  const inputs = quotes.map((q, i) => ({
    ...q,
    bid: ["99", "100.00000000000000001", "100.00000000000000002"][i],
  }));
  const options = { now, fees: { gateio: 0, kucoin: 0, coinbase: 0 } };
  assert.deepEqual(
    buildMatrix(inputs, options).routes.map((x) => x.sell),
    ["coinbase", "kucoin"],
  );
  inputs[1].bid = "100";
  assert.equal(buildMatrix(inputs, options).matrix[0][1].executable, false);
  const equal = buildMatrix(
    [
      { ...quotes[0], ask: "99.9" },
      { ...quotes[1], bid: "100.1" },
    ],
    { now },
  );
  assert.equal(equal.matrix[0][1].netBps, "0.000000");
  assert.deepEqual(equal.routes, []);
});

test("preserves stale and missing axes without suggesting any trade", () => {
  const {
    quotes: rows,
    matrix,
    routes,
  } = buildMatrix(
    [
      quotes[0],
      { ...quotes[1], timestamp: now - 51 },
      { exchange: "coinbase" },
      { ...quotes[2], exchange: "okx", bid: "0" },
    ],
    { now, maxAgeMs: 50 },
  );
  assert.deepEqual(
    rows.map((q) => q.status),
    ["fresh", "stale", "missing", "missing"],
  );
  assert.equal(matrix.length, 4);
  assert.ok(matrix.flat().every((cell) => cell === null));
  assert.deepEqual(routes, []);
  assert.throws(() => buildMatrix(quotes, { fees: { okx: -1 } }));
  assert.throws(() => buildMatrix([quotes[0], quotes[0]]));
});
