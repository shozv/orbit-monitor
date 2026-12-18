import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
const demo = spawn(process.env.PYTHON || "python", ["demo.py"], {
  stdio: ["ignore", "pipe", "inherit"],
});
let browser;
try {
  await Promise.race([
    once(demo.stdout, "data"),
    once(demo, "exit").then(() => {
      throw Error("Demo failed");
    }),
  ]);
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL,
    headless: true,
  });
  for (const width of [1366, 390]) {
    const p = await browser.newPage({
      viewport: { width, height: 920 },
      deviceScaleFactor: 1,
    });
    p.setDefaultTimeout(6000);
    p.on("pageerror", (e) => console.log(e.message));
    await p.goto("http://127.0.0.1:8791/");
    await p.waitForSelector("canvas");
    await p.getByText("4 dari 4 server terhubung").waitFor();
    assert.equal(await p.locator(".identity").count(), 4);
    await p.screenshot({ path: width + ".png", fullPage: true });
    assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
    await p.getByText("Detail", { exact: true }).last().click();
    await p.getByText("RAM tersedia").waitFor();
    await p.keyboard.press("Escape");
    await p.getByText("24 jam", { exact: true }).click();
    await p.locator("select").selectOption("1");
    await p.getByRole("button", { name: "Layanan" }).click();
    await p.locator(".row").filter({ hasText: "worker" }).first().waitFor();
    await p.getByRole("button", { name: /Insiden/ }).click();
    await p.getByText("Riwayat insiden").waitFor();
    const resp = await p.request.get("http://127.0.0.1:8791/export.csv?h=24");
    assert.equal(resp.status(), 200);
    assert.match(await resp.text(), /Hub/);
    console.log(width, resp.status(), (await resp.text()).split("\n").length);
    await p.close();
  }
} finally {
  demo.kill();
  await browser?.close();
}
