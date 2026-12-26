import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Script } from "node:vm";

const cwd = await mkdtemp(join(tmpdir(), "arb-package-"));
const npm = (args, dir) =>
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd: dir,
    encoding: "utf8",
  });
try {
  const [{ filename }] = JSON.parse(
    npm(
      ["pack", "--json", "--ignore-scripts", "--pack-destination", cwd],
      process.cwd(),
    ),
  );
  await writeFile(
    join(cwd, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  npm(
    [
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      join(cwd, filename),
    ],
    cwd,
  );
  const bin = join(cwd, "node_modules", ".bin", "arb-spread-matrix");
  const help = execFileSync(bin, ["--help"], { cwd, encoding: "utf8" });
  assert.match(help, /arb-spread-matrix snapshot/);
  assert.match(help, /arb-spread-matrix serve/);
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
 import {fetchSnapshot,demoSnapshot} from "arb-spread-matrix-widget";
 import {buildMatrix} from "arb-spread-matrix-widget/matrix";
 if(typeof fetchSnapshot!=="function"||buildMatrix(demoSnapshot().quotes).matrix.length!==10)process.exit(1);
 `,
    ],
    { cwd },
  );
  const root = join(cwd, "node_modules", "arb-spread-matrix-widget");
  const bundle = await readFile(join(root, "dist/widget.js"), "utf8");
  new Script(bundle);
  assert.match(bundle, /arb-spread-matrix/);
  assert.match(
    await readFile(join(root, "demo/index.html"), "utf8"),
    /\.\.\/dist\/widget\.js/,
  );
  console.log(filename, "passed CLI, ESM, widget and demo checks");
} finally {
  await rm(cwd, { recursive: true, force: true });
}
