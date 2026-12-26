# Arbitrage spread matrix v0.1.0

## Goal

Ship a Node 20+ ESM library, CLI and self-contained Shadow DOM element for comparing public bid and ask quotes from all ten requested Siebly SDKs.

## Decisions

- Use each SDK's public REST methods with its original broker settings. Fetch concurrently, keep unavailable venues on both axes and report the instrument and quote time. Compare USDT spot with Coinbase USD spot and Hyperliquid USD perpetual at parity, and label the markets.
- Compute gross return relative to the ask, and net return relative to fee-inclusive cost using decimal inputs and an illustrative default of 10 bps per leg. Rank positive net routes before rounding. Treat stale and missing quotes as unavailable.
- Use one snapshot format for JSON, inline data and the loopback CORS server. Share fixed synthetic BTC prices between the offline widget and `snapshot --demo`. Recheck freshness during cache intervals. Render text with DOM nodes. Keep SDKs out of the browser.
- Keep the package keyless and read-only. No production calls during development.

## Acceptance criteria

All ten venues appear by default for BTC. Selection, fee configuration, freshness checks, CLI table and JSON files, cached local service with clean shutdown, theme switching and the iframe demo work from the packed distribution.

## Test plan

Exercise math and freshness boundaries, real SDK calls to local HTTP fixtures including default client settings, server routes, CLI and bundled widget rendering including hostile input. Run typecheck, build, Prettier, offline tests, the unset live gate (exit 2) and a temporary tarball installation. Leave live exchange verification opt-in.
