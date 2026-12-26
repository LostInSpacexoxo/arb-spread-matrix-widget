import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const run = (...args) =>
  execFileSync(
    process.execPath,
    [
      "dist/cli.js",
      "snapshot",
      "--demo",
      "--exchanges",
      "gateio,kraken",
      ...args,
    ],
    { encoding: "utf8" },
  );
test("CLI table, JSON and output file share selected markets", async (t) => {
  assert.match(run(), /Best: Gate.io -> Kraken/);
  const data = JSON.parse(run("--json", "--fee", "kraken=50"));
  assert.equal(data.quotes[1].feeBps, "50");
  assert.equal(data.routes.length, 0);
  const dir = await mkdtemp(join(tmpdir(), "arb-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "quotes.json");
  assert.equal(run("--out", file), "");
  assert.equal(JSON.parse(await readFile(file)).matrix.length, 2);
});
test(
  "CLI binds locally and stops cleanly on SIGINT",
  { timeout: 10000 },
  async (t) => {
    const child = spawn(process.execPath, [
      "dist/cli.js",
      "serve",
      "--port",
      "0",
      "--symbol",
      "ETH",
      "--refresh-ms",
      "1234",
    ]);
    t.after(() => child.kill());
    const [line] = await once(child.stdout, "data");
    const url = line.toString().trim();
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    assert.match(await (await fetch(url)).text(), /refresh-ms="1234"/);
    const done = once(child, "exit");
    child.kill("SIGINT");
    assert.deepEqual(await done, [0, null]);
  },
);
