if (process.env.ARB_MATRIX_LIVE_DATA !== "1") {
  console.error("Set ARB_MATRIX_LIVE_DATA=1 to request public market data.");
  process.exit(2);
}
const { execFileSync } = await import("node:child_process");
execFileSync(process.execPath, [process.env.npm_execpath, "run", "build"], {
  stdio: "inherit",
});
const { fetchSnapshot, exchanges } = await import("../dist/index.js");
const snapshot = await fetchSnapshot();
console.table(snapshot.quotes);
console.table(snapshot.routes);
if (
  snapshot.quotes.length !== exchanges.length ||
  snapshot.quotes.some((q) => q.status !== "fresh") ||
  snapshot.matrix.flat().filter(Boolean).length !== 90
) {
  console.error(
    "Expected fresh quotes and 90 spreads across all ten exchanges.",
  );
  process.exitCode = 1;
}
