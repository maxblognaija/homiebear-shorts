// Voice-over with Edge TTS. Reads data/script.json unless --text/--file is given.
// Usage: node src/voice.mjs [--text "..."] [--out data/voice.mp3] [--max-seconds 54]
// Env:   TTS_VOICE (default en-NG-AbeoNeural), TTS_RATE (default +12%), MAX_VOICE_SECONDS (default 54)
//
// Shorts must stay under 60 seconds. If the voice file is longer than MAX_VOICE_SECONDS,
// the voice is re-made a little faster until it fits.

import process from "node:process";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadEnv } from "./llm.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FALLBACK_VOICES = ["en-NG-AbeoNeural", "en-NG-EzinneNeural", "en-US-BrianNeural", "en-US-GuyNeural"];

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function findPython() {
  for (const [cmd, pre] of [["python", []], ["python3", []], ["py", ["-3"]]]) {
    const r = spawnSync(cmd, [...pre, "-c", "import edge_tts"], { encoding: "utf8" });
    if (r.status === 0) return [cmd, pre];
  }
  throw new Error("Python with edge-tts not found. Run: pip install edge-tts");
}

function duration(file) {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], {
    encoding: "utf8",
  });
  return r.status === 0 ? parseFloat(r.stdout.trim()) || 0 : 0;
}

loadEnv();

let text = arg("text");
if (!text && arg("file")) text = fs.readFileSync(arg("file"), "utf8");
if (!text) {
  const scriptPath = path.resolve(ROOT, arg("script") || "data/script.json");
  if (!fs.existsSync(scriptPath)) throw new Error(`No text given and ${scriptPath} is missing.`);
  text = JSON.parse(fs.readFileSync(scriptPath, "utf8")).script;
}
text = (text || "").trim();
if (!text) throw new Error("Voice text is empty.");

const outPath = path.resolve(ROOT, arg("out") || "data/voice.mp3");
fs.mkdirSync(path.dirname(outPath), { recursive: true });

const wanted = arg("voice") || process.env.TTS_VOICE || FALLBACK_VOICES[0];
const baseRate = parseInt((arg("rate") || process.env.TTS_RATE || "+12%").replace(/[^0-9-]/g, ""), 10) || 0;
const maxSeconds = Number(arg("max-seconds") || process.env.MAX_VOICE_SECONDS || 54);
const voices = [...new Set([wanted, ...FALLBACK_VOICES])];

const [py, pyPre] = findPython();
const tmpText = outPath.replace(/\.mp3$/i, "") + ".txt";
fs.writeFileSync(tmpText, text, "utf8");

let ok = false;
let lastErr = "";
let finalDur = 0;
let finalRate = baseRate;

for (const voice of voices) {
  let rate = baseRate;
  let fails = 0;
  let speedTries = 0;
  while (!ok && fails < 2 && speedTries < 3) {
    const rateStr = (rate >= 0 ? "+" : "") + rate + "%";
    console.log(`Edge TTS voice ${voice} at ${rateStr}...`);
    const r = spawnSync(
      py,
      [...pyPre, "-m", "edge_tts", "--voice", voice, "--rate", rateStr, "--file", tmpText, "--write-media", outPath],
      { encoding: "utf8" }
    );
    const size = fs.existsSync(outPath) ? fs.statSync(outPath).size : 0;
    if (r.status !== 0 || size <= 2000) {
      lastErr = (r.stderr || r.stdout || "").trim().split("\n").pop() || "no audio returned";
      console.warn(`  failed: ${lastErr.slice(0, 160)}`);
      fails++;
      sleep(1500);
      continue;
    }
    const dur = duration(outPath);
    if (dur > maxSeconds) {
      speedTries++;
      const next = Math.min(45, Math.max(rate + 4, rate + Math.ceil((dur / maxSeconds - 1) * 100) + 2));
      lastErr = `voice file is ${dur.toFixed(1)}s, max is ${maxSeconds}s`;
      console.warn(`  ${lastErr}. Speeding up to +${next}%.`);
      rate = next;
      if (speedTries >= 3) break;
      continue;
    }
    ok = true;
    finalDur = dur;
    finalRate = rate;
    console.log(`Saved ${outPath} (${(size / 1024).toFixed(0)} KB, voice ${voice}, ${dur.toFixed(1)}s at ${rateStr})`);
  }
  if (ok) break;
}
fs.rmSync(tmpText, { force: true });

if (!ok) {
  console.error("Edge TTS failed for all voices. Last error: " + lastErr.slice(0, 300));
  console.error("Check your internet connection, or set TTS_VOICE to another voice (edge-tts --list-voices).");
  process.exit(1);
}
console.log(`Voice OK: ${finalDur.toFixed(1)}s (limit ${maxSeconds}s, rate +${finalRate}%)`);
