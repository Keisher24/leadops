// Films a Playwright page: frames from Chrome, a visible cursor, and captions in a strip below
// the app so they never cover it. ffmpeg joins the two.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const VIEW = { width: 1280, height: 660 };
const SCALE = 1.5; // 1920 x 990, plus a 90 px caption strip = 1080p
// The scale must be Chrome's own. An emulated one films at 1x and mixes frame sizes.
export const LAUNCH = {
  args: [
    `--force-device-scale-factor=${SCALE}`,
    `--window-size=${VIEW.width},${VIEW.height}`,
    "--hide-scrollbars",
  ],
};
const STRIP = 60;

const cursor = () => {
  const add = () => {
    if (document.getElementById("demo-cursor") || !document.body) return;
    const el = document.createElement("div");
    el.id = "demo-cursor";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML =
      '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l15 9-7 1.5L8 19z" fill="#0a0a0a" stroke="#fff" stroke-width="1.5"/></svg>';
    el.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none";
    const at = JSON.parse(sessionStorage.getItem("demo-cursor") ?? "[640,330]");
    const put = (x, y) => {
      el.style.transform = `translate(${x - 3}px,${y - 2}px)`;
      sessionStorage.setItem("demo-cursor", JSON.stringify([x, y]));
    };
    put(...at);
    document.documentElement.append(el);
    addEventListener("mousemove", (e) => put(e.clientX, e.clientY), true);
    addEventListener(
      "mousedown",
      (e) => {
        const ring = document.createElement("div");
        ring.style.cssText = `position:fixed;left:${e.clientX - 16}px;top:${e.clientY - 16}px;width:32px;height:32px;border-radius:50%;background:rgb(0 105 98/.35);z-index:2147483646;pointer-events:none`;
        document.documentElement.append(ring);
        ring.animate([{ transform: "scale(.4)" }, { transform: "scale(1.3)", opacity: 0 }], 450).onfinish =
          () => ring.remove();
      },
      true,
    );
  };
  addEventListener("load", () => setTimeout(add, 50));
};

export async function studio(browser, out) {
  const frames = join(out, "frames");
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
  const context = await browser.newContext({ viewport: null });
  await context.addInitScript(cursor);
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const cdp = await context.newCDPSession(page);

  let rolling = false;
  let elapsed = 0; // seconds of finished video before the current take
  let started = 0;
  let count = 0;
  const shots = [];
  const captions = [];
  const now = () => elapsed + (rolling ? (Date.now() - started) / 1000 : 0);
  const keep = (data) => {
    const file = join(frames, `${String(count++).padStart(5, "0")}.jpg`);
    writeFileSync(file, data);
    shots.push({ at: now(), file });
  };
  cdp.on("Page.screencastFrame", (f) => {
    if (rolling) keep(Buffer.from(f.data, "base64"));
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 95,
    maxWidth: VIEW.width * SCALE,
    maxHeight: VIEW.height * SCALE,
  });

  // DEMO_FAST=1 rehearses the steps without the reading pauses.
  const wait = (seconds) => page.waitForTimeout(seconds * (process.env.DEMO_FAST ? 100 : 1000));
  const center = async (locator) => {
    await locator.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "smooth" }));
    // Smooth scrolling moves the target, so aim only once it has stopped.
    let box = await locator.boundingBox();
    for (let last = null; box && box.y !== last; box = await locator.boundingBox()) {
      last = box.y;
      await page.waitForTimeout(120);
    }
    if (!box) throw new Error(`Not on screen: ${locator}`);
    return [box.x + Math.min(box.width / 2, 200), box.y + box.height / 2];
  };
  const film = {
    page,
    context,
    wait,
    now,
    /** Starts filming. Everything between cut() and roll() is left out of the video. */
    async roll() {
      started = Date.now();
      rolling = true;
      keep(await page.screenshot({ type: "jpeg", quality: 95 }));
    },
    cut() {
      elapsed = now();
      rolling = false;
    },
    async say(text, seconds = 0) {
      captions.push({ at: now(), text });
      if (seconds) await wait(seconds);
    },
    async point(locator) {
      const [x, y] = await center(locator);
      await page.mouse.move(x, y, { steps: 18 });
    },
    async click(locator) {
      const [x, y] = await center(locator);
      await page.mouse.move(x, y, { steps: 18 });
      await wait(0.2);
      await page.mouse.click(x, y);
      await wait(0.3);
    },
    async type(locator, text) {
      await film.click(locator);
      await locator.fill("");
      await locator.pressSequentially(text, { delay: Math.min(45, 1800 / text.length) });
    },
    async scroll(y) {
      await page.evaluate((top) => scrollTo({ top, behavior: "smooth" }), y);
      await wait(0.8);
    },
    async finish(video) {
      film.cut();
      const length = elapsed;
      await context.close();
      const strip = await browser.newPage({
        viewport: { width: VIEW.width, height: STRIP },
        deviceScaleFactor: SCALE,
      });
      const list = (items) =>
        `ffconcat version 1.0\n${items
          .map(
            (s, i) =>
              `file '${s.file}'\nduration ${Math.max(0.01, (items[i + 1]?.at ?? length) - s.at).toFixed(3)}`,
          )
          .join("\n")}\nfile '${items.at(-1).file}'\n`;
      for (const [i, c] of captions.entries()) {
        await strip.setContent(
          `<body style="margin:0;height:${STRIP}px;display:grid;place-items:center;background:#0a0a0a;color:#fafafa;font:500 19px/1.3 Geist,-apple-system,'Segoe UI',sans-serif"><div></div></body>`,
        );
        await strip.locator("div").evaluate((el, text) => {
          el.textContent = text;
        }, c.text);
        c.file = join(frames, `caption-${i}.png`);
        await strip.screenshot({ path: c.file });
      }
      writeFileSync(join(frames, "video.txt"), list(shots));
      writeFileSync(join(frames, "captions.txt"), list([{ ...captions[0], at: 0 }, ...captions.slice(1)]));
      const stamp = (t) => new Date(t * 1000).toISOString().slice(11, 23);
      writeFileSync(
        video.replace(/\.mp4$/, ".vtt"),
        `WEBVTT\n\n${captions
          .map((c, i) => `${stamp(c.at)} --> ${stamp(captions[i + 1]?.at ?? length)}\n${c.text}\n`)
          .join("\n")}`,
      );
      const size = `${VIEW.width * SCALE}:${VIEW.height * SCALE}`;
      const input = (name) => ["-f", "concat", "-safe", "0", "-i", join(frames, name)];
      execFileSync("ffmpeg", [
        ...["-y", "-loglevel", "error", ...input("video.txt"), ...input("captions.txt")],
        "-filter_complex",
        `[0]fps=30,scale=${size}:flags=lanczos,setsar=1[a];[1]fps=30,scale=1920:90,setsar=1[b];[a][b]vstack=shortest=1`,
        ...["-t", length.toFixed(2), "-c:v", "libx264", "-preset", "slow", "-crf", "24"],
        ...["-pix_fmt", "yuv420p", "-movflags", "+faststart", video],
      ]);
      const encoded = Number(
        execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video]),
      );
      if (Math.abs(encoded - length) > 1) throw new Error(`Video is ${encoded} s, expected ${length} s`);
      rmSync(frames, { recursive: true, force: true });
      return length;
    },
  };
  return film;
}
