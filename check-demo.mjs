// Checks the static demo from a subfolder, as GitHub Pages serves it.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
const URL = "http://127.0.0.1:8792/dist-demo/";
const notice = "No real servers are being monitored";
const bundle = (dir) =>
  readdirSync(dir + "/assets")
    .filter((f) => f.endsWith(".js"))
    .map((f) => readFileSync(dir + "/assets/" + f, "utf8"))
    .join("");
// The self-hosted build must keep calling the real API.
assert.match(bundle("dist"), /\/api\?h=/);
assert.doesNotMatch(bundle("dist"), /\.\/data\//);
const web = spawn(
  process.env.PYTHON || "python",
  ["-m", "http.server", "8792", "--bind", "127.0.0.1"],
  { stdio: "ignore" },
);
let browser;
try {
  for (let i = 0; ; i++) {
    const up = await fetch(URL).then(
      (r) => r.ok,
      () => false,
    );
    if (up) break;
    assert(i < 50, "Static server did not start");
    await new Promise((r) => setTimeout(r, 200));
  }
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL,
    headless: true,
  });
  for (const width of [1366, 390]) {
    const p = await browser.newPage({
      viewport: { width, height: 1110 },
      locale: "en-US",
      colorScheme: "dark",
    });
    p.setDefaultTimeout(6000);
    const problems = [];
    p.on("pageerror", (e) => problems.push(e.message));
    p.on("requestfailed", (r) => problems.push(r.url()));
    p.on("response", (r) => r.ok() || problems.push(r.status() + r.url()));
    // A visitor may arrive long after the last build.
    const later = new Date(Date.now() + 200 * 86400e3);
    await p.clock.setFixedTime(later);
    await p.goto(URL);
    await p.getByText(notice).waitFor();
    await p.getByText("4 of 4 servers connected").waitFor();
    await p.getByText("Storage · Disk nearly full").waitFor();
    assert.equal(await p.getByText("Samples are late").count(), 0);
    const day = later.toLocaleString("en-GB", {
      timeZone: "Asia/Jakarta",
      day: "numeric",
      month: "short",
    });
    await p.locator(".legend small", { hasText: day }).waitFor();
    assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
    for (const range of ["24 hours", "7 days", "30 days", "90 days"])
      await Promise.all([
        p.waitForResponse((r) => r.url().endsWith(".json") && r.ok()),
        p.getByRole("button", { name: range }).click(),
      ]);
    const csv = await p.getByRole("link", { name: "CSV" }).getAttribute("href");
    const file = await p.request.get(URL + csv);
    assert.match(await file.text(), /^unix,server/);
    await p.getByRole("button", { name: /Incidents/ }).click();
    await p.getByText("Worker · worker").first().waitFor();
    await p.getByText("Peer · Unreachable").first().waitFor();
    await p.getByRole("button", { name: "Ganti ke Bahasa Indonesia" }).click();
    await p.getByText("Demo · data simulasi").waitFor();
    await p.getByText("Peer · Tidak terjangkau").first().waitFor();
    assert.deepEqual(problems, []);
    console.log(width, "static demo ok");
    await p.close();
  }
} finally {
  web.kill();
  await browser?.close();
}
