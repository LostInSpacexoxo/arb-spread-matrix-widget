import {
  buildMatrix,
  venues,
  type Snapshot,
  type Exchange,
  type Fees,
} from "./matrix.js";
import { demoSnapshot } from "./demo.js";
import css from "./widget.css";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = "",
  className = "",
) {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
function icon(path: string) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const line = document.createElementNS(svg.namespaceURI, "path");
  line.setAttribute("d", path);
  svg.append(line);
  return svg;
}
const marks: Record<Exchange, [string, string]> = {
  gateio: ["G", "#2464fb"],
  kucoin: ["K", "#009f80"],
  coinbase: ["C", "#1754ee"],
  hyperliquid: ["H", "#106562"],
  kraken: ["K", "#7044ec"],
  htx: ["H", "#294083"],
  binance: ["B", "#bd7900"],
  bybit: ["B", "#202632"],
  okx: ["O", "#13171c"],
  bitget: ["B", "#008b9d"],
};
function badge(id: Exchange) {
  const [letter, color] = marks[id];
  const mark = el("span", letter, "mark");
  mark.style.backgroundColor = color;
  mark.setAttribute("aria-hidden", "true");
  return mark;
}
function signed(bps: string) {
  return (Number(bps) > 0 ? "+" : "") + Number(bps).toFixed(2);
}
function time(ms: number) {
  return new Date(ms).toISOString().slice(11, 19);
}
function grid(s: Snapshot) {
  const table = el("table");
  table.style.setProperty("--venues", String(s.quotes.length));
  table.setAttribute(
    "aria-label",
    s.symbol +
      " spreads in basis points. Buy on row, sell on column. Net above gross.",
  );
  const head = table.createTHead().insertRow();
  const axis = el("th", "", "axis");
  axis.append(el("span", "Sell →"), el("span", "Buy ↓"));
  head.append(axis);
  for (const q of s.quotes) {
    const th = el("th");
    th.scope = "col";
    th.append(badge(q.exchange), el("span", venues[q.exchange]));
    th.title = q.market + " · Bid " + (q.bid ?? "unavailable");
    head.append(th);
  }
  const body = table.createTBody();
  const best = s.routes[0];
  s.quotes.forEach((q, i) => {
    const row = body.insertRow();
    const label = el("th");
    label.scope = "row";
    const name = el("span", venues[q.exchange]);
    name.append(
      el(
        "small",
        q.status === "fresh" ? time(q.timestamp!) + " UTC" : q.status,
      ),
    );
    label.append(badge(q.exchange), name);
    label.title =
      q.market +
      " · Ask " +
      (q.ask ?? "unavailable") +
      " · " +
      q.feeBps +
      " bps";
    row.append(label);
    s.matrix[i].forEach((route, j) => {
      const cell = row.insertCell();
      if (!route) {
        cell.textContent = "—";
        cell.className = "empty";
        return;
      }
      const net = Number(route.netBps);
      cell.className = route.executable ? "gain" : net < 0 ? "loss" : "flat";
      cell.style.setProperty(
        "--depth",
        Math.min(1, Math.abs(net) / (route.executable ? 18 : 60)).toString(),
      );
      if (route === best) cell.classList.add("best");
      cell.title = `Buy ${venues[q.exchange]} at ${q.ask} → Sell ${venues[route.sell]} at ${s.quotes[j].bid}\nNet ${route.netBps} bps · Gross ${route.grossBps} bps`;
      cell.append(
        el("strong", signed(route.netBps)),
        el("small", signed(route.grossBps)),
      );
    });
  });
  return table;
}

class ArbSpreadMatrix extends HTMLElement {
  static observedAttributes = [
    "src",
    "snapshot",
    "refresh-ms",
    "fees",
    "max-age-ms",
  ];
  private root = this.attachShadow({ mode: "open" });
  private request?: AbortController;
  private poll?: number;
  private expire?: number;
  private inline?: Snapshot;
  private latest?: Snapshot;
  private overrides: Fees = {};
  private panel = el("form");
  private area = el("div", "", "scroll");
  private card = el("article");

  set snapshot(value: Snapshot | undefined) {
    this.inline = value;
    if (this.isConnected) this.start();
  }
  connectedCallback() {
    this.root.replaceChildren(el("style", css), this.card);
    this.start();
  }
  disconnectedCallback() {
    this.stop();
  }
  private stop() {
    this.request?.abort();
    window.clearTimeout(this.poll);
    window.clearTimeout(this.expire);
  }
  attributeChangedCallback(name: string) {
    if (name === "fees") this.overrides = {};
    if (this.isConnected) this.start();
  }
  private start() {
    this.stop();
    this.panel.hidden = true;
    this.request = new AbortController();
    const signal = this.request.signal;
    const src = this.getAttribute("src");
    const inline = this.getAttribute("snapshot");
    const remote = src && inline === null && !this.inline;
    const demo = !src && inline === null && !this.inline;
    const delay = Number(this.getAttribute("refresh-ms"));
    const load = async () => {
      try {
        let data = this.inline;
        if (!data && inline !== null) data = JSON.parse(inline);
        else if (!data && src) {
          const url = new URL(src, document.baseURI);
          if (
            !["https:", "http:"].includes(url.protocol) ||
            url.username ||
            url.password
          )
            throw new Error();
          const response = await fetch(url, {
            signal,
            credentials: "omit",
            cache: "no-store",
            referrerPolicy: "no-referrer",
          });
          if (!response.ok) throw new Error();
          data = await response.json();
        }
        if (signal.aborted) return;
        if (demo) data = demoSnapshot();
        if (!data) throw new Error();
        this.render(data, demo);
      } catch {
        if (!signal.aborted) {
          window.clearTimeout(this.expire);
          this.card.replaceChildren(
            el(
              "p",
              "Snapshot unavailable. Check the source and settings.",
              "message",
            ),
          );
        }
      }
      if (!signal.aborted && remote && delay > 0 && delay <= 2147483647)
        this.poll = window.setTimeout(load, delay);
    };
    this.card.replaceChildren(el("p", "Loading quotes…", "message"));
    void load();
  }

  private render(data: Snapshot, demo: boolean) {
    window.clearTimeout(this.expire);
    // Always derive routes from validated quotes, including for downloaded snapshots.
    const fees = Object.fromEntries(
      data.quotes.map((q) => [q.exchange, q.feeBps ?? 10]),
    );
    const now = demo ? data.generatedAt : Date.now();
    const s = buildMatrix(data.quotes, {
      now,
      symbol: data.symbol,
      maxAgeMs: Number(
        this.getAttribute("max-age-ms") ?? data.maxAgeMs ?? 30000,
      ),
      fees: {
        ...fees,
        ...JSON.parse(this.getAttribute("fees") ?? "{}"),
        ...this.overrides,
      },
    });
    this.latest = data;
    if (!demo) {
      const next = Math.min(
        ...s.quotes
          .filter((q) => q.status === "fresh")
          .map((q) => q.timestamp! + s.maxAgeMs + 1),
      );
      if (next < Infinity)
        this.expire = window.setTimeout(
          () => this.render(data, false),
          Math.min(2147483647, next - now),
        );
    }
    const header = el("header");
    const logo = el("div", "", "logo");
    logo.append(icon("M5 18V11 M12 18V5 M19 18V8"));
    const symbol = el("span", s.symbol, "symbol");
    if (s.symbol === "BTC") symbol.prepend(el("b", "₿"));
    const source = el("span", demo ? "Demo data" : "Snapshot", "source");
    const settings = el("button", "Fees");
    settings.prepend(
      icon("M3 7h3m4 0h11M3 17h11m4 0h3M6 5h4v4H6zM14 15h4v4h-4z"),
    );
    settings.onclick = () => this.editFees(s, demo);
    const toggle = el("button", "", "theme");
    toggle.title = "Toggle light and dark theme";
    toggle.setAttribute("aria-label", toggle.title);
    toggle.append(
      icon("M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z"),
      icon(
        "M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
      ),
    );
    toggle.onclick = () =>
      this.setAttribute(
        "theme",
        this.getAttribute("theme") === "dark" ? "light" : "dark",
      );
    header.append(
      logo,
      el("h1", "Spread matrix"),
      symbol,
      source,
      settings,
      toggle,
    );
    const band = el("div", "", "band");
    const best = s.routes[0];
    band.append(
      icon("M2 17l7-7 4 4 9-10m-7 0h7v7"),
      el("strong", "Best route"),
    );
    if (best) {
      band.append(
        el("b", venues[best.buy]),
        el("span", "→", "arrow"),
        el("b", venues[best.sell]),
        el("b", signed(best.netBps) + " bps", "result"),
      );
    } else band.append(el("span", "No executable routes"));
    const count = s.matrix.flat().filter((c) => c?.executable).length;
    band.append(
      el(
        "span",
        count + " executable · " + s.quotes.length + " exchanges",
        "count",
      ),
    );
    const footer = el("footer");
    footer.append(
      el("span", "Net / gross · bps", "key"),
      el("span", "Executable", "positive"),
      el("span", "Negative net", "negative"),
      el("span", "USD and USDT at parity · Hyperliquid perpetual", "note"),
    );
    const left = this.area.scrollLeft;
    this.area.replaceChildren(grid(s));
    // Keep an open editor mounted while new snapshots arrive.
    if (this.card.contains(this.panel)) {
      this.card.firstElementChild!.replaceWith(header);
      this.area.previousElementSibling!.replaceWith(band);
      this.area.nextElementSibling!.replaceWith(footer);
    } else
      this.card.replaceChildren(header, this.panel, band, this.area, footer);
    this.area.scrollLeft = left;
  }
  private editFees(s: Snapshot, demo: boolean) {
    this.panel.hidden = !this.panel.hidden;
    if (this.panel.hidden) return;
    this.panel.replaceChildren(el("strong", "Taker fees (bps)"));
    const inputs = s.quotes.map((q) => {
      const label = el("label", venues[q.exchange]);
      const input = el("input");
      input.type = "number";
      input.min = "0";
      input.max = "9999.999999";
      input.step = "any";
      input.required = true;
      input.value = q.feeBps;
      label.append(input);
      this.panel.append(label);
      return input;
    });
    const apply = el("button", "Apply");
    this.panel.append(apply);
    this.panel.onsubmit = (event) => {
      event.preventDefault();
      this.overrides = Object.fromEntries(
        inputs.map((input, i) => [s.quotes[i].exchange, input.value]),
      );
      this.panel.hidden = true;
      this.render(this.latest!, demo);
    };
  }
}
if (!customElements.get("arb-spread-matrix"))
  customElements.define("arb-spread-matrix", ArbSpreadMatrix);
