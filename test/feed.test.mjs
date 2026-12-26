import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { createClients, createFeed } from "../dist/feed.js";
import { exchanges } from "../dist/matrix.js";

test("client configuration preserves each SDK's default partner settings", () => {
  for (const [id, client] of Object.entries(createClients())) {
    const original = new client.constructor();
    assert.deepEqual(client.options, original.options, id);
    assert.deepEqual(
      client.globalRequestOptions.headers,
      original.globalRequestOptions.headers,
      id,
    );
    assert.equal(client.baseUrl, original.baseUrl);
    if (id === "hyperliquid")
      assert.deepEqual(
        client.actionBuilder.partnerConfiguration(),
        original.actionBuilder.partnerConfiguration(),
      );
  }
});

async function fixture(t) {
  const ts = Date.now();
  const replies = {
    "/api/v4/spot/tickers?currency_pair=BTC_USDT": [
      { highest_bid: "99", lowest_ask: "100" },
    ],
    "/api/v1/market/orderbook/level1?symbol=BTC-USDT": {
      code: "200000",
      data: { time: ts, bestBid: "101", bestAsk: "102" },
    },
    "/products/BTC-USD/book?level=1": {
      bids: [["103"]],
      asks: [["104"]],
      time: new Date(ts).toISOString(),
    },
    allPerpMetas: [{ universe: [{ name: "BTC", szDecimals: 5 }] }],
    perpDexs: [null],
    spotMeta: { universe: [], tokens: [] },
    l2Book: { time: ts, levels: [[{ px: "105" }], [{ px: "106" }]] },
    "/0/public/Ticker?pair=XBTUSDT": {
      error: [],
      result: { XBTUSDT: { b: ["107"], a: ["108"] } },
    },
    "/market/detail/merged?symbol=btcusdt": {
      status: "ok",
      ts,
      tick: { bid: [109], ask: [110] },
    },
    "/api/v3/ticker/bookTicker?symbol=BTCUSDT": {
      symbol: "BTCUSDT",
      bidPrice: "111",
      askPrice: "112",
    },
    "/v5/market/tickers?category=spot&symbol=BTCUSDT": {
      retCode: 0,
      time: ts,
      result: { list: [{ bid1Price: "113", ask1Price: "114" }] },
    },
    "/api/v5/market/ticker?instId=BTC-USDT": {
      code: "0",
      msg: "",
      data: [{ bidPx: "115", askPx: "116", ts: String(ts) }],
    },
    "/api/v3/market/orderbook?category=SPOT&limit=5&symbol=BTCUSDT": {
      code: "00000",
      data: { ts: String(ts), b: [["117"]], a: [["118"]] },
    },
  };
  const requests = {};
  const mock = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    const url = new URL(req.url, "http://localhost");
    url.searchParams.sort();
    const key =
      req.method === "POST" && req.url === "/info"
        ? JSON.parse(body).type
        : url.pathname + url.search;
    requests[key] = { headers: req.headers, body, method: req.method };
    res.writeHead(replies[key] ? 200 : 404, {
      "Content-Type": "application/json",
    });
    res.end(JSON.stringify(replies[key] ?? {}));
  });
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  t.after(() => mock.close());
  const clients = createClients(mock.address().port);
  for (const client of Object.values(clients))
    assert.equal(
      new URL(client.baseUrl).origin,
      "http://127.0.0.1:" + mock.address().port,
    );
  return { requests, replies, clients };
}
test("all ten SDKs issue public loopback requests and normalize both sides", async (t) => {
  const { clients, requests, replies } = await fixture(t);
  const feed = createFeed({}, clients);
  const snapshot = await feed();
  assert.deepEqual(Object.keys(requests).sort(), Object.keys(replies).sort());
  assert.equal(JSON.parse(requests.l2Book.body).coin, "BTC");
  for (const [path, { headers, method }] of Object.entries(requests)) {
    assert.equal(method, path.startsWith("/") ? "GET" : "POST");
    assert.ok(
      !Object.keys(headers).some((h) =>
        /authorization|api[-]?key|signature/i.test(h),
      ),
    );
  }
  for (const [id, path, header] of [
    ["gateio", "/api/v4", "x-gate-channel-id"],
    ["bybit", "/v5/", "x-referer"],
    ["bitget", "/api/v3/market", "x-channel-api-code"],
  ]) {
    const { headers } =
      requests[Object.keys(requests).find((k) => k.startsWith(path))];
    assert.ok(headers[header]);
    const defaults = clients[id].globalRequestOptions.headers;
    assert.equal(
      headers[header],
      defaults[Object.keys(defaults).find((k) => k.toLowerCase() === header)],
    );
  }
  assert.deepEqual(
    snapshot.quotes.map((q) => [q.exchange, q.bid, q.ask, q.status]),
    exchanges.map((id, i) => [
      id,
      String(99 + i * 2),
      String(100 + i * 2),
      "fresh",
    ]),
  );
  assert.equal(snapshot.matrix.flat().filter(Boolean).length, 90);
  assert.equal(snapshot.routes[0].grossBps, "1700.000000");
  replies["/api/v1/market/orderbook/level1?symbol=BTC-USDT"].data.time = 1;
  delete replies["/products/BTC-USD/book?level=1"];
  const partial = await feed();
  assert.equal(partial.quotes[1].status, "stale");
  assert.equal(partial.quotes[2].status, "missing");
  assert.ok(partial.matrix[2].every((cell) => cell === null));
});

test("server shares a snapshot across embeds, refreshes and only serves read-only paths", async (t) => {
  const { clients } = await fixture(t);
  const { matrixServer } = await import("../dist/server.js");
  const server = matrixServer(createFeed({}, clients), 100);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const root = "http://127.0.0.1:" + server.address().port;
  const api = root + "/api/matrix.json";
  const [one, two] = await Promise.all([fetch(api), fetch(api)]);
  assert.equal(one.headers.get("access-control-allow-origin"), "*");
  const snapshot = await one.json();
  assert.deepEqual(await two.json(), snapshot);
  assert.equal(snapshot.matrix.flat().filter(Boolean).length, 90);
  await new Promise((resolve) => setTimeout(resolve, 110));
  assert.ok(
    (await (await fetch(api)).json()).generatedAt > snapshot.generatedAt,
  );
  for (const path of ["/", "/demo/index.html"]) {
    const html = await (await fetch(root + path)).text();
    assert.match(
      html,
      /<arb-spread-matrix src="\/api\/matrix.json" refresh-ms="100">/,
    );
  }
  assert.match(
    await (await fetch(root + "/dist/widget.js")).text(),
    /arb-spread-matrix/,
  );
  assert.equal((await fetch(api, { method: "POST" })).status, 405);
  assert.equal((await fetch(root + "/package.json")).status, 404);
});

test("cached API results expire without triggering a second exchange batch", async (t) => {
  const { matrixServer } = await import("../dist/server.js");
  const { demoSnapshot } = await import("../dist/demo.js");
  let batches = 0;
  const server = matrixServer(async () => {
    batches++;
    const frozen = demoSnapshot({ now: 10000 }, ["gateio", "kraken"]);
    return frozen;
  }, 60000);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const api = "http://127.0.0.1:" + server.address().port + "/api/matrix.json";
  for (let i = 0; i < 2; i++) {
    const response = await (await fetch(api)).json();
    assert.ok(response.quotes.every((q) => q.status === "stale"));
    assert.equal(response.routes.length, 0);
  }
  assert.equal(batches, 1);
});

test("selected markets only and invalid options rejected before SDK requests", async (t) => {
  const { clients, requests } = await fixture(t);
  assert.throws(() => createFeed({ symbol: "../" }, clients));
  assert.throws(() => createFeed({ fees: { kraken: "invalid" } }, clients));
  const selected = await createFeed(
    { exchanges: ["kucoin", "gateio"] },
    clients,
  )();
  assert.deepEqual(
    selected.quotes.map((q) => q.exchange),
    ["kucoin", "gateio"],
  );
  assert.equal(Object.keys(requests).length, 2);
});
