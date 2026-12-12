// Records the film at /trailer to an MP4: opens the page in Chrome without a
// window, waits until the crowd is ready, records from Play to the end.
import puppeteer from "puppeteer-core";
import ffmpegPath from "ffmpeg-static";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [url, out] = process.argv.slice(2);
const browser = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  userDataDir: mkdtempSync(join(tmpdir(), "sylo-rec-")), // a throwaway profile, not the user's
  args: ["--window-size=1920,1080", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  defaultViewport: { width: 1920, height: 1080, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("page error:", e.message)); page.on("console", (m) => { if (m.type() === "error") console.log("console:", m.text().slice(0, 300)); });
await page.goto(url, { waitUntil: "domcontentloaded" });
console.log("waiting for the crowd…");
await page.waitForFunction("window.__trailerReady === true", { timeout: 180000, polling: 250 });
// Hide the "press Play" screen so the film opens on black.
await page.evaluate(() => {
  const b = document.querySelector("[data-play]");
  if (b && b.parentElement) b.parentElement.style.visibility = "hidden";
});
const rec = await page.screencast({ path: out, format: "webm", fps: 30, quality: 12, ffmpegPath, overwrite: true });
const t0 = Date.now();
await page.evaluate(() => document.querySelector("[data-play]").click());
console.log("recording…");
await page.waitForFunction("window.__trailerDone === true", { timeout: 90000, polling: 100 });
await new Promise((r) => setTimeout(r, 400));
await rec.stop();
console.log("recorded", ((Date.now() - t0) / 1000).toFixed(1), "s ->", out);
await browser.close();
