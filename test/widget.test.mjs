import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script, createContext } from "node:vm";
import { Window } from "happy-dom";
import { demoSnapshot } from "../dist/index.js";

const bundle = await readFile(
  new URL("../dist/widget.js", import.meta.url),
  "utf8",
);
const script = new Script(bundle);

function setup(t) {
  const window = new Window({ url: "http://localhost/" });
  t.after(() => window.happyDOM.close());
  const { document, customElements, HTMLElement } = window;
  const context = createContext({
    window,
    document,
    customElements,
    HTMLElement,
    URL,
    AbortController,
    fetch: (...args) => window.fetch(...args),
  });
  script.runInContext(context);
  script.runInContext(context);
  assert.ok(window.customElements.get("arb-spread-matrix"));
  const widget = window.document.createElement("arb-spread-matrix");
  window.document.body.append(widget);
  return { widget, window, root: widget.shadowRoot };
}
test("standalone script registers once, renders demo in shadow DOM and updates fees and theme", (t) => {
  const { root, widget } = setup(t);
  assert.equal(root.querySelectorAll("td").length, 100);
  assert.equal(root.querySelectorAll(".gain").length, 12);
  assert.ok(root.querySelector(".best").textContent.includes("+17.12"));
  root.querySelector(".theme").click();
  assert.equal(widget.getAttribute("theme"), "dark");
  root.querySelector("header button").click();
  root.querySelector("input").value = "70";
  root.querySelector("form button").click();
  assert.ok(root.querySelector(".band").textContent.includes("Bybit"));
  widget.setAttribute(
    "fees",
    JSON.stringify({
      gateio: 90,
      kraken: 90,
      coinbase: 90,
      okx: 90,
      binance: 90,
    }),
  );
  assert.equal(root.querySelectorAll(".gain").length, 0);
});
test("inline JSON and property input cannot inject markup or forge a route", (t) => {
  const { root, widget } = setup(t);
  const snapshot = demoSnapshot({}, ["gateio", "kraken"]);
  widget.setAttribute("snapshot", JSON.stringify(snapshot));
  assert.equal(root.querySelectorAll("td").length, 4);
  widget.removeAttribute("snapshot");
  const payload = '<img src=x onerror="globalThis.injected=true">';
  snapshot.quotes[1].bid = payload;
  snapshot.routes[0].sell = payload;
  widget.snapshot = snapshot;
  assert.equal(root.querySelectorAll(".gain,img,script").length, 0);
  assert.ok(root.textContent.includes("missing"));
  widget.snapshot = { ...snapshot, symbol: payload };
  assert.ok(root.textContent.includes("unavailable"));
  assert.equal(root.querySelectorAll("img,script").length, 0);
  assert.doesNotMatch(bundle, /innerHTML|insertAdjacentHTML|api\.binance\.com/);
});
test("URL mode omits credentials, expires quotes and cancels polling on disconnect", async (t) => {
  const { root, widget, window } = setup(t);
  let calls = 0;
  let request;
  window.fetch = async (url, options) => {
    calls++;
    request = { url, options };
    return {
      ok: true,
      json: async () => demoSnapshot({}, ["gateio", "kucoin"]),
    };
  };
  widget.setAttribute("refresh-ms", "500");
  widget.setAttribute("max-age-ms", "200");
  widget.setAttribute("src", "/api/matrix.json");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(request.url.href, "http://localhost/api/matrix.json");
  assert.equal(request.options.credentials, "omit");
  assert.equal(root.querySelectorAll("td strong").length, 2);
  await new Promise((resolve) => setTimeout(resolve, 220));
  assert.equal(root.querySelectorAll("td strong").length, 0);
  assert.ok(root.textContent.includes("stale"));
  widget.remove();
  assert.equal(request.options.signal.aborted, true);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(calls, 1);
});
