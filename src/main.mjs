// Run the full Shorts pipeline: topic -> script -> voice -> captions -> render -> upload.
// Usage:
//   node src/main.mjs --auto                                   # next history topic from the queue, render, no upload
//   node src/main.mjs --auto --upload --privacy public         # make and post
//   node src/main.mjs --topic "Why Abuja became the capital"   # one-off topic, render, no upload
//   node src/main.mjs --skip-script --upload                   # reuse data/script.json
// Flags: --auto --topic-id <id> --topic "..." --skip-script --skip-voice --skip-transcribe
//        --skip-render --upload --privacy public|private|unlisted --quality draft|looks|delivery
//        --dry-run --list-topics

import process from "node:process";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadEnv } from "./llm.mjs";
import { pickTopic, loadTopics, loadState, markUsed } from "./topic.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
const DATA = path.join(ROOT, "data");

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return def;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : true;
}
const has = (name) => process.argv.includes(`--${name}`);

const isWin = process.platform === "win32";

function run(label, cmd, args) {
  console.log(`\n=== ${label} ===`);
  // On Windows npx is a .cmd file. Node needs a shell to start it.
  const shell = isWin && /^npx$/i.test(cmd);
  const r = spawnSync(cmd, args, { stdio: "inherit", cwd: ROOT, env: process.env, shell });
  if (r.status !== 0) {
    console.error(`${label} failed (exit ${r.status}).`);
    process.exit(r.status || 1);
  }
}

function findPython() {
  for (const [c, pre] of [["python", []], ["python3", []], ["py", ["-3"]]]) {
    const r = spawnSync(c, [...pre, "-c", "import faster_whisper"], { encoding: "utf8" });
    if (r.status === 0) return [c, pre];
  }
  throw new Error("Python with faster-whisper not found. Run: pip install faster-whisper");
}

function ffprobeHasAudio(file) {
  const r = spawnSync(
    "ffprobe",
    ["-v", "error", "-select_streams", "a", "-show_entries", "stream=codec_type", "-of", "csv=p=0", file],
    { encoding: "utf8" }
  );
  return r.status === 0 && r.stdout.trim().length > 0;
}

function probeDuration(file) {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], {
    encoding: "utf8",
  });
  return r.status === 0 ? parseFloat(r.stdout.trim()) || 0 : 0;
}

loadEnv();
fs.mkdirSync(DATA, { recursive: true });

if (has("list-topics")) {
  const used = new Set(loadState(ROOT).used.map((u) => u.id));
  for (const t of loadTopics(ROOT)) {
    console.log(`${used.has(t.id) ? "done" : "next".padEnd(4)}  ${t.id}  ${t.title}`);
  }
  process.exit(0);
}

const scriptPath = path.join(DATA, "script.json");
const voicePath = path.join(DATA, "voice.mp3");
const wordsPath = path.join(DATA, "words.json");
const projectDir = path.join(ROOT, "project");
const mp4Path = path.join(DATA, "short.mp4");
const uploadsPath = path.join(DATA, "uploads.json");

// 1. Script
if (has("skip-script")) {
  if (!fs.existsSync(scriptPath)) {
    console.error("--skip-script given but data/script.json is missing.");
    process.exit(1);
  }
  console.log("Script: reusing data/script.json");
} else if (has("auto") || typeof arg("topic-id") === "string" || typeof arg("topic-file") === "string") {
  let topicFile;
  if (typeof arg("topic-file") === "string") {
    topicFile = path.resolve(ROOT, arg("topic-file"));
  } else {
    const picked = pickTopic(ROOT, { id: typeof arg("topic-id") === "string" ? arg("topic-id") : undefined });
    topicFile = path.join(DATA, "topic.json");
    fs.writeFileSync(topicFile, JSON.stringify(picked.topic, null, 2) + "\n");
    console.log(
      `Topic ${picked.topic.id}: ${picked.topic.title} (theme ${picked.topic.theme}; ${picked.left} more in queue, ${picked.total} total)`
    );
  }
  run("Script (online LLM)", process.execPath, [path.join(SRC, "generate.mjs"), "--topic-file", topicFile]);
} else {
  const topic = arg("topic");
  if (typeof topic !== "string") {
    console.error('Give a topic: node src/main.mjs --topic "..."  or use --auto for the next topic in the queue.');
    process.exit(1);
  }
  run("Script (online LLM)", process.execPath, [path.join(SRC, "generate.mjs"), "--topic", topic]);
}
const script = JSON.parse(fs.readFileSync(scriptPath, "utf8"));

// 2. Voice
if (has("skip-voice") && fs.existsSync(voicePath)) {
  console.log("Voice: reusing data/voice.mp3");
} else {
  run("Voice (Edge TTS)", process.execPath, [path.join(SRC, "voice.mjs")]);
}

// 3. Word timings for captions (script text as prompt fixes names like Lagos)
if (!has("skip-transcribe") || !fs.existsSync(wordsPath)) {
  const [py, pyPre] = findPython();
  run("Captions (Whisper)", py, [...pyPre, path.join(SRC, "transcribe.py"), voicePath, wordsPath, script.script]);
}

// 4. Compose Hyperframes project
run("Compose 1080x1920", process.execPath, [path.join(SRC, "compose.mjs")]);

// 5. Render
if (!has("skip-render")) {
  const quality = typeof arg("quality") === "string" ? arg("quality") : "looks";
  if (has("dry-run")) {
    console.log("\nDry run: skipping render.");
  } else {
    if (fs.existsSync(mp4Path)) fs.rmSync(mp4Path);
    // Use a browser that is already installed, unless HYPERFRAMES_BROWSER_PATH is set.
    if (!process.env.HYPERFRAMES_BROWSER_PATH) {
      const candidates = isWin
        ? [
            "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
            "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
            "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
          ]
        : ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
      for (const p of candidates) {
        if (fs.existsSync(p)) {
          process.env.HYPERFRAMES_BROWSER_PATH = p;
          break;
        }
      }
    }
    run("Render (Hyperframes)", "npx", [
      "--yes",
      "hyperframes@0.10.82",
      "render",
      projectDir,
      "--output",
      mp4Path,
      "--quality",
      quality,
      "--quiet",
    ]);
    if (!fs.existsSync(mp4Path)) {
      console.error("Render finished but data/short.mp4 is missing.");
      process.exit(1);
    }
    // Safety net: if Hyperframes did not mix the voice track, add it with ffmpeg.
    if (fs.existsSync(voicePath) && !ffprobeHasAudio(mp4Path)) {
      console.log("Video has no audio stream. Adding voice track with ffmpeg...");
      const tmp = mp4Path.replace(/\.mp4$/i, ".mux.mp4");
      run("Mux voice (FFmpeg)", "ffmpeg", [
        "-y",
        "-v",
        "error",
        "-i",
        mp4Path,
        "-i",
        voicePath,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        "-shortest",
        tmp,
      ]);
      fs.renameSync(tmp, mp4Path);
    }
    const dur = probeDuration(mp4Path);
    console.log(`\nDone. Video: ${mp4Path} (${dur.toFixed(1)}s)`);
    if (dur > 60.5) {
      console.error("Video is over 60 seconds. A Short must stay under 60 seconds. Not uploading.");
      process.exit(1);
    }
  }
}

// 6. Upload
if (has("upload")) {
  const args = [path.join(SRC, "upload.mjs"), "--file", mp4Path];
  if (typeof arg("privacy") === "string") args.push("--privacy", arg("privacy"));
  if (has("dry-run")) args.push("--dry-run");
  run("Upload (YouTube)", process.execPath, args);

  // Mark the topic as done only after a real upload.
  if (!has("dry-run") && script.meta && script.meta.topicId) {
    const uploads = fs.existsSync(uploadsPath) ? JSON.parse(fs.readFileSync(uploadsPath, "utf8")) : [];
    const rec = uploads[uploads.length - 1];
    const state = markUsed(
      ROOT,
      { id: script.meta.topicId, title: script.meta.topic, theme: script.meta.theme ?? 0 },
      rec && rec.title === script.title ? rec : null
    );
    const total = loadTopics(ROOT).length;
    console.log(`Topic saved in data/state.json (${state.used.length}/${total} used).`);
  }
} else {
  console.log("\nNot uploaded. Add --upload to post it (or run: node src/upload.mjs --file data/short.mp4).");
}
