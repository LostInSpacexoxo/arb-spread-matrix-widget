import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { buildMatrix, type Snapshot } from "./matrix.js";

// Cache one in-flight request too, so multiple embeds share the same SDK calls.
export function matrixServer(feed: () => Promise<Snapshot>, refreshMs: number) {
  let cached: Promise<Snapshot> | undefined;
  let expires = 0;
  function load() {
    if (!cached || Date.now() >= expires) {
      expires = Infinity;
      cached = feed().finally(() => {
        expires = Date.now() + refreshMs;
      });
    }
    return cached;
  }
  return createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    const path = req.url?.split("?")[0];
    try {
      if (path === "/api/matrix.json") {
        let snapshot = await load();
        // Recheck freshness without starting another SDK batch during the cache interval.
        const now = Date.now();
        if (
          snapshot.quotes.some(
            (q) =>
              q.status === "fresh" && now - q.timestamp! > snapshot.maxAgeMs,
          )
        ) {
          snapshot = buildMatrix(snapshot.quotes, {
            now,
            symbol: snapshot.symbol,
            maxAgeMs: snapshot.maxAgeMs,
            top: snapshot.routes.length,
            fees: Object.fromEntries(
              snapshot.quotes.map((q) => [q.exchange, q.feeBps]),
            ),
          });
        }
        res
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify(snapshot));
      } else if (path === "/dist/widget.js") {
        const code = await readFile(new URL("./widget.js", import.meta.url));
        res
          .writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" })
          .end(code);
      } else if (path === "/" || path === "/demo/index.html") {
        const page = await readFile(
          new URL("../demo/index.html", import.meta.url),
          "utf8",
        );
        res
          .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
          .end(
            page.replace(
              "<arb-spread-matrix>",
              `<arb-spread-matrix src="/api/matrix.json" refresh-ms="${refreshMs}">`,
            ),
          );
      } else res.writeHead(404).end();
    } catch {
      res.writeHead(500).end("Unable to load matrix");
    }
  });
}
