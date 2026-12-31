// Build the 1080x1920 Hyperframes project (index.html) from the script and word timings.
// Usage: node src/compose.mjs [--out project] [--script data/script.json] [--words data/words.json] [--voice data/voice.mp3]
// Output: project/index.html + project/assets/voice.mp3 (plus project config files)
//
// Look: one caption at a time, a thin progress bar, one small "Subscribe" pill, and a
// 1.8 s end card that animates "Homiebear" / "STUDIOS". No channel header, no other brand.
// The palette and font rotate with script.meta.theme (0..3).
// Hard limit: the finished video must stay under 60 seconds.

import process from "node:process";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const END_CARD = 1.8;
const MAX_TOTAL = 60;

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
}

const scriptPath = path.resolve(ROOT, arg("script", "data/script.json"));
const wordsPath = path.resolve(ROOT, arg("words", "data/words.json"));
const voicePath = path.resolve(ROOT, arg("voice", "data/voice.mp3"));
const outDir = path.resolve(ROOT, arg("out", "project"));

const script = JSON.parse(fs.readFileSync(scriptPath, "utf8"));
const { words } = JSON.parse(fs.readFileSync(wordsPath, "utf8"));
if (!words || !words.length) throw new Error("No words in " + wordsPath);

function voiceDuration(file) {
  if (!fs.existsSync(file)) return 0;
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], {
    encoding: "utf8",
  });
  return r.status === 0 ? parseFloat(r.stdout.trim()) || 0 : 0;
}

function chunkWords(ws) {
  const groups = [];
  let cur = [];
  const flush = () => {
    if (cur.length) groups.push(cur);
    cur = [];
  };
  for (const w of ws) {
    cur.push(w);
    const t = w.word;
    const chars = cur.reduce((n, x) => n + x.word.length + 1, 0);
    const sentenceEnd = /[.!?]["')\]]*$/.test(t);
    const comma = /[,;:]$/.test(t);
    if (sentenceEnd || (comma && cur.length >= 2) || cur.length >= 3 || chars >= 22) flush();
  }
  flush();
  return groups.map((g, i, arr) => {
    const start = g[0].start;
    const end = g[g.length - 1].end;
    const nextStart = arr[i + 1] ? arr[i + 1][0].start : null;
    const duration = nextStart ? Math.max(0.25, nextStart - start) : Math.max(0.6, end - start + 0.45);
    const text = g
      .map((x) => x.word)
      .join(" ")
      .replace(/[.,;:!?]+$/g, "")
      .trim()
      .toUpperCase();
    return { text, start: +start.toFixed(2), duration: +duration.toFixed(2) };
  });
}

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const THEMES = [
  {
    name: "ink",
    display: `"Anton", "Arial Black", Impact, sans-serif`,
    bg: "radial-gradient(760px 760px at 84% 10%, rgba(255, 212, 0, 0.20), transparent 70%), radial-gradient(860px 860px at 10% 90%, rgba(0, 140, 255, 0.24), transparent 70%), linear-gradient(180deg, #0a0e1a 0%, #101a33 55%, #0a0e1a 100%)",
    glow: "radial-gradient(circle, rgba(255, 212, 0, 0.18) 0%, rgba(255, 212, 0, 0) 65%)",
    accent: "#ffd400",
    capColor: "#ffffff",
    capStroke: "-webkit-text-stroke: 14px #000; paint-order: stroke fill;",
    capShadow: "0 10px 0 rgba(0,0,0,0.55)",
    capSize: "112px",
    endBg: "#080b12",
    endSub: "#9fb3d9",
    logoColor: "#ffd400",
    logoSize: "132px",
  },
  {
    name: "paper",
    display: `"Bebas Neue", "Arial Narrow", Impact, sans-serif`,
    bg: "radial-gradient(760px 760px at 86% 8%, rgba(179, 38, 30, 0.10), transparent 70%), radial-gradient(820px 820px at 8% 92%, rgba(120, 90, 40, 0.14), transparent 70%), linear-gradient(180deg, #f3e9d2 0%, #e8dabd 100%)",
    glow: "radial-gradient(circle, rgba(179, 38, 30, 0.10) 0%, rgba(179, 38, 30, 0) 65%)",
    accent: "#b3261e",
    capColor: "#1c1712",
    capStroke: "",
    capShadow: "0 3px 0 rgba(0,0,0,0.14)",
    capSize: "128px",
    endBg: "#1b1510",
    endSub: "#e8dabd",
    logoColor: "#f3e9d2",
    logoSize: "156px",
  },
  {
    name: "ember",
    display: `"Anton", "Arial Black", Impact, sans-serif`,
    bg: "radial-gradient(760px 760px at 82% 12%, rgba(255, 122, 26, 0.24), transparent 70%), radial-gradient(860px 860px at 12% 88%, rgba(170, 24, 24, 0.28), transparent 70%), linear-gradient(180deg, #150703 0%, #3a1408 55%, #150703 100%)",
    glow: "radial-gradient(circle, rgba(255, 122, 26, 0.18) 0%, rgba(255, 122, 26, 0) 65%)",
    accent: "#ff8a3d",
    capColor: "#fff7ea",
    capStroke: "-webkit-text-stroke: 14px #1a0b05; paint-order: stroke fill;",
    capShadow: "0 10px 0 rgba(0,0,0,0.55)",
    capSize: "112px",
    endBg: "#100603",
    endSub: "#d9a384",
    logoColor: "#ff8a3d",
    logoSize: "132px",
  },
  {
    name: "moss",
    display: `"Bebas Neue", "Arial Narrow", Impact, sans-serif`,
    bg: "radial-gradient(760px 760px at 84% 10%, rgba(142, 240, 176, 0.16), transparent 70%), radial-gradient(820px 820px at 10% 90%, rgba(30, 120, 90, 0.26), transparent 70%), linear-gradient(180deg, #06140d 0%, #0d2b1c 55%, #06140d 100%)",
    glow: "radial-gradient(circle, rgba(142, 240, 176, 0.14) 0%, rgba(142, 240, 176, 0) 65%)",
    accent: "#8ef0b0",
    capColor: "#f4fff7",
    capStroke: "-webkit-text-stroke: 14px #031008; paint-order: stroke fill;",
    capShadow: "0 10px 0 rgba(0,0,0,0.5)",
    capSize: "128px",
    endBg: "#04100a",
    endSub: "#9cc7ad",
    logoColor: "#8ef0b0",
    logoSize: "156px",
  },
];

const themeIdx = Number.isInteger(script.meta && script.meta.theme) ? script.meta.theme : 0;
const theme = THEMES[((themeIdx % THEMES.length) + THEMES.length) % THEMES.length];

const chunks = chunkWords(words);
const vDur = voiceDuration(voicePath);
const lastWordEnd = words[words.length - 1].end;
const endStart = +Math.max(vDur || 0, lastWordEnd + 0.3, lastWordEnd + 0.35).toFixed(2);
const total = +(endStart + END_CARD).toFixed(2);

if (total > MAX_TOTAL) {
  console.error(
    `Video would be ${total}s. Shorts must stay under ${MAX_TOTAL}s. ` +
      `Voice is ${vDur.toFixed(1)}s. Lower MAX_VOICE_SECONDS or make the script shorter.`
  );
  process.exit(1);
}

// The last caption must end before the end card starts.
const last = chunks[chunks.length - 1];
last.duration = +Math.min(last.duration, Math.max(0.3, endStart - last.start)).toFixed(2);

const subIn = +Math.min(2.6, Math.max(1.4, total * 0.18)).toFixed(2);
const pulseAt = +Math.max(subIn + 1, endStart - 1.05).toFixed(2);

const captionHtml = chunks
  .map(
    (c, i) =>
      `      <div id="c${i}" class="clip cap${i === 0 ? " hook" : ""}" data-start="${c.start}" data-duration="${c.duration}" data-track-index="0">${esc(c.text)}</div>`
  )
  .join("\n");

const animLines = chunks
  .map(
    (c, i) =>
      `      tl.fromTo("#c${i}", { y: 46, opacity: 0, scale: 0.9 }, { y: 0, opacity: 1, scale: 1, duration: 0.18, ease: "back.out(2.2)" }, ${c.start});`
  )
  .join("\n");

const logoHtml = esc("Homiebear")
  .split("")
  .map((ch) => `<span class="ltr">${ch === " " ? "&nbsp;" : ch}</span>`)
  .join("");

const audioDur = vDur || endStart;
const audioTag = fs.existsSync(voicePath)
  ? `    <audio id="voice" src="assets/voice.mp3" data-start="0" data-duration="${audioDur}" data-track-index="1" data-has-audio="true"></audio>`
  : "";

const strokeRule = theme.capStroke ? `\n        ${theme.capStroke}` : "";

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1080, height=1920" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Anton&family=Bebas+Neue&display=swap" rel="stylesheet" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      :root {
        --accent: ${theme.accent};
        --cap-color: ${theme.capColor};
        --cap-size: ${theme.capSize};
        --cap-shadow: ${theme.capShadow};
        --end-bg: ${theme.endBg};
        --end-sub: ${theme.endSub};
        --logo: ${theme.logoColor};
        --logo-size: ${theme.logoSize};
        --display: ${theme.display};
      }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body {
        margin: 0; width: 1080px; height: 1920px; overflow: hidden;
        background: #000; font-family: var(--display);
      }
      .clip { position: absolute; inset: 0; box-sizing: border-box; }
      /* Background: gradients + one slow glow. No blur filters, so CPU renders stay fast. */
      #bgwrap { position: absolute; inset: 0; z-index: 0;
        background:
          ${theme.bg};
      }
      #glow { position: absolute; width: 900px; height: 900px; left: -110px; top: 420px; z-index: 1;
        border-radius: 50%;
        background: ${theme.glow};
      }
      .cap { z-index: 5; display: flex; align-items: center; justify-content: center; text-align: center;
        padding: 300px 60px 470px; color: var(--cap-color); font-family: var(--display);
        font-size: var(--cap-size); line-height: 1.1; letter-spacing: 1px;
        text-transform: uppercase; word-break: break-word;
        text-shadow: var(--cap-shadow);${strokeRule} }
      .cap.hook { color: var(--accent); }
      #bar { z-index: 6; left: 120px; right: 120px; top: auto; bottom: 238px; height: 8px; border-radius: 999px;
        background: var(--accent); opacity: 0.85; transform-origin: 0 50%; transform: scaleX(0); }
      .pill { display: inline-flex; align-items: center; gap: 14px;
        background: rgba(10, 10, 12, 0.72); color: #ffffff;
        border: 2px solid rgba(255, 255, 255, 0.28);
        font-family: Arial, Helvetica, sans-serif; font-weight: 700; font-size: 32px; letter-spacing: 1px;
        padding: 16px 36px; border-radius: 999px; }
      .pill .dot { width: 16px; height: 16px; border-radius: 50%; background: #ff2d3a; }
      #sub { z-index: 7; }
      #sub .pill { position: absolute; left: 50%; bottom: 292px; opacity: 0; }
      /* End card: dark panel, "Homiebear" letters rise, STUDIOS fades in, then the pill. */
      #endcard { z-index: 20; opacity: 0; }
      #endbg { position: absolute; inset: 0; background: var(--end-bg); }
      #endinner { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center;
        justify-content: center; padding-bottom: 220px; }
      #endlogo { display: flex; font-family: var(--display); color: var(--logo); font-size: var(--logo-size);
        line-height: 1; letter-spacing: 2px; text-transform: uppercase; }
      #endlogo .ltr { display: inline-block; }
      #endstudios { margin-top: 18px; color: var(--end-sub); font-family: Arial, Helvetica, sans-serif;
        font-weight: 700; font-size: 32px; letter-spacing: 12px; padding-left: 12px; }
      #endpill { margin-top: 56px; opacity: 0; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="1080" data-height="1920" data-fps="30">
      <div id="bgwrap"></div>
      <div id="glow"></div>
${captionHtml}
      <div id="bar" class="clip" data-start="0" data-duration="${total}" data-track-index="0"></div>
      <div id="sub" class="clip" data-start="0" data-duration="${total}" data-track-index="0">
        <div class="pill"><span class="dot"></span>Subscribe</div>
      </div>
      <div id="endcard" class="clip" data-start="0" data-duration="${total}" data-track-index="0">
        <div id="endbg"></div>
        <div id="endinner">
          <div id="endlogo">${logoHtml}</div>
          <div id="endstudios">STUDIOS</div>
          <div id="endpill" class="pill"><span class="dot"></span>Subscribe</div>
        </div>
      </div>
${audioTag}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      var g = window.gsap || {
        set: function () {},
        timeline: function () {
          return { fromTo: function () { return this; }, to: function () { return this; }, set: function () { return this; }, seek: function () { return this; } };
        }
      };
      g.set("#sub .pill", { xPercent: -50 });
      var tl = g.timeline({ paused: true });
      tl.fromTo("#bar", { scaleX: 0, opacity: 0.85 }, { scaleX: 1, opacity: 0.85, duration: ${total}, ease: "none" }, 0);
      tl.fromTo("#glow", { y: -120, opacity: 0.55 }, { y: 160, opacity: 1, duration: ${total}, ease: "none" }, 0);
${animLines}
      // Small subscribe pill: slides in once, gives one soft pulse near the end, then leaves.
      tl.fromTo("#sub .pill", { opacity: 0, y: 24 }, { opacity: 0.92, y: 0, duration: 0.45, ease: "power2.out" }, ${subIn});
      tl.to("#sub .pill", { scale: 1.05, duration: 0.3, yoyo: true, repeat: 1, ease: "sine.inOut" }, ${pulseAt});
      // End card.
      tl.to("#sub .pill", { opacity: 0, duration: 0.2, ease: "none" }, ${endStart});
      tl.to(".cap", { opacity: 0, duration: 0.2, ease: "none" }, ${endStart});
      tl.to("#bar", { opacity: 0, duration: 0.2, ease: "none" }, ${endStart});
      tl.to("#endcard", { opacity: 1, duration: 0.25, ease: "none" }, ${endStart});
      tl.fromTo("#endlogo .ltr", { y: 60, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, ease: "power3.out", stagger: 0.035 }, ${+(endStart + 0.15).toFixed(2)});
      tl.fromTo("#endstudios", { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.45, ease: "power2.out" }, ${+(endStart + 0.55).toFixed(2)});
      tl.fromTo("#endpill", { opacity: 0, y: 18, scale: 0.9 }, { opacity: 0.95, y: 0, scale: 1, duration: 0.35, ease: "back.out(1.8)" }, ${+(endStart + 0.8).toFixed(2)});
      window.__timelines["main"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
`;

fs.mkdirSync(path.join(outDir, "assets"), { recursive: true });
fs.writeFileSync(path.join(outDir, "index.html"), html, "utf8");
fs.writeFileSync(
  path.join(outDir, "hyperframes.json"),
  JSON.stringify(
    {
      $schema: "https://hyperframes.heygen.com/schema/hyperframes.json",
      registry: "https://raw.githubusercontent.com/heygen-com/hyperframes/main/registry",
      paths: { blocks: "compositions", components: "compositions/components", assets: "assets" },
      media: { autoProxy: true },
    },
    null,
    2
  ) + "\n"
);
fs.writeFileSync(path.join(outDir, "meta.json"), JSON.stringify({ id: "shorts", name: "shorts" }, null, 2) + "\n");
fs.writeFileSync(
  path.join(outDir, "package.json"),
  JSON.stringify(
    {
      name: "shorts",
      private: true,
      type: "module",
      scripts: {
        dev: "npx --yes hyperframes@0.10.82 preview",
        check: "npx --yes hyperframes@0.10.82 check",
        render: "npx --yes hyperframes@0.10.82 render",
      },
    },
    null,
    2
  ) + "\n"
);
if (fs.existsSync(voicePath)) {
  fs.copyFileSync(voicePath, path.join(outDir, "assets", "voice.mp3"));
}

console.log(`Composed ${path.join(outDir, "index.html")}`);
console.log(
  `Theme: ${theme.name}. ${chunks.length} caption chunks. Voice ${vDur ? vDur.toFixed(2) + "s" : "missing"}, ` +
    `end card at ${endStart}s, total ${total}s (limit ${MAX_TOTAL}s).`
);
