// Upload a finished Short to YouTube with the YouTube Data API v3 (resumable upload).
// Usage: node src/upload.mjs --file data/short.mp4 [--privacy public|private|unlisted] [--dry-run]
// Env:   YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN,
//        YOUTUBE_PRIVACY (default private), YOUTUBE_CATEGORY_ID (default 27, Education),
//        YOUTUBE_SYNTHETIC (default false; true marks the video as altered/synthetic content)

import process from "node:process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "./llm.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return def;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : true;
}

loadEnv();

const filePath = path.resolve(ROOT, typeof arg("file") === "string" ? arg("file") : "data/short.mp4");
if (!fs.existsSync(filePath)) throw new Error(`Video not found: ${filePath}`);

const scriptPath = path.resolve(ROOT, arg("script", "data/script.json"));
const script = fs.existsSync(scriptPath) ? JSON.parse(fs.readFileSync(scriptPath, "utf8")) : {};

const privacyArg = arg("privacy");
const privacy = typeof privacyArg === "string" ? privacyArg : process.env.YOUTUBE_PRIVACY || "private";
if (!["public", "private", "unlisted"].includes(privacy)) throw new Error(`Bad privacy: ${privacy}`);

let title = (typeof arg("title") === "string" ? arg("title") : script.title || path.basename(filePath)).slice(0, 100);
let description = typeof arg("description") === "string" ? arg("description") : script.description || "";
const tags = Array.isArray(script.tags) ? script.tags.slice(0, 8).map(String) : [];
// #shorts goes in the description only. A hashtag in the title looks spammy.
if (!/#shorts\b/i.test(description)) {
  description = (description ? description.replace(/\s+$/, "") + "\n\n" : "") + "#shorts";
}
const categoryId = String(arg("category", process.env.YOUTUBE_CATEGORY_ID || "27"));
const synthetic = String(arg("synthetic", process.env.YOUTUBE_SYNTHETIC || "false")).toLowerCase() === "true";

const size = fs.statSync(filePath).size;
const snippet = { title, description, tags, categoryId };
const status = { privacyStatus: privacy, selfDeclaredMadeForKids: false, containsSyntheticMedia: synthetic };

console.log("Upload plan:");
console.log("  file:      " + filePath + " (" + (size / 1e6).toFixed(1) + " MB)");
console.log("  title:     " + title);
console.log("  privacy:   " + privacy + " | category: " + categoryId + " | synthetic: " + synthetic);
console.log("  tags:      " + tags.join(", "));

if (arg("dry-run", false)) {
  console.log("Dry run. Nothing uploaded.");
  process.exit(0);
}

const { YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN } = process.env;
if (!YOUTUBE_CLIENT_ID || !YOUTUBE_CLIENT_SECRET || !YOUTUBE_REFRESH_TOKEN) {
  console.error("Missing YouTube credentials. Set YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET and YOUTUBE_REFRESH_TOKEN in shorts-pipeline/.env");
  console.error("See youtube-shorts-automation/README.md for the OAuth Playground steps.");
  process.exit(1);
}

console.log("Requesting access token...");
const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    client_id: YOUTUBE_CLIENT_ID.trim(),
    client_secret: YOUTUBE_CLIENT_SECRET.trim(),
    refresh_token: YOUTUBE_REFRESH_TOKEN.trim(),
    grant_type: "refresh_token",
  }),
});
const tokenData = await tokenRes.json().catch(() => ({}));
if (!tokenRes.ok || !tokenData.access_token) {
  console.error("Token error: " + (tokenData.error_description || tokenData.error || "HTTP " + tokenRes.status));
  console.error("Refresh tokens in Testing mode expire after 7 days. Make a new one (see README).");
  process.exit(1);
}
const auth = { authorization: "Bearer " + tokenData.access_token };

console.log("Starting resumable upload...");
const initRes = await fetch(
  "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
  {
    method: "POST",
    headers: {
      ...auth,
      "content-type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(size),
    },
    body: JSON.stringify({ snippet, status }),
  }
);
if (!initRes.ok) {
  const err = await initRes.text().catch(() => "");
  console.error(`Upload start failed (HTTP ${initRes.status}): ${err.slice(0, 400)}`);
  if (initRes.status === 403) {
    console.error("Hint: quota is about 1600 units per upload (10,000 per day = about 6 uploads), or the API is not enabled.");
  }
  process.exit(1);
}
const location = initRes.headers.get("location");
if (!location) {
  console.error("No upload URL returned by YouTube.");
  process.exit(1);
}

console.log(`Sending ${(size / 1e6).toFixed(1)} MB...`);
const putRes = await fetch(location, {
  method: "PUT",
  headers: { "content-type": "video/mp4", "content-length": String(size) },
  body: fs.readFileSync(filePath),
});
const video = await putRes.json().catch(() => ({}));
if (!putRes.ok || !video.id) {
  console.error(`Upload failed (HTTP ${putRes.status}): ${JSON.stringify(video).slice(0, 400)}`);
  process.exit(1);
}

const record = {
  id: video.id,
  url: "https://youtube.com/shorts/" + video.id,
  title,
  privacy,
  file: path.relative(ROOT, filePath),
  uploadedAt: new Date().toISOString(),
};
const historyPath = path.join(ROOT, "data", "uploads.json");
fs.mkdirSync(path.dirname(historyPath), { recursive: true });
const history = fs.existsSync(historyPath) ? JSON.parse(fs.readFileSync(historyPath, "utf8")) : [];
history.push(record);
fs.writeFileSync(historyPath, JSON.stringify(history, null, 2) + "\n");

console.log("Uploaded: " + record.url + (privacy === "public" ? "" : ` (${privacy})`));
if (privacy !== "public") console.log("If the API project is new or unverified, YouTube may keep the video private until the API audit.");
