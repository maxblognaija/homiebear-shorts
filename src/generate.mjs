// Write a tight history Short for Homiebear with an online LLM.
// Usage:
//   node src/generate.mjs --topic-file data/topic.json      (from the topic queue)
//   node src/generate.mjs --topic "Why Abuja became the capital"
// Output: shorts-pipeline/data/script.json
//
// The listing (title, description, tags) is cleaned by humanize.mjs so it does not
// read like AI text: no em dashes, no emoji, no filler, no "follow for more".

import process from "node:process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chat, parseJsonReply, loadEnv, pickProvider } from "./llm.mjs";
import {
  tidy,
  humanTitle,
  humanDescriptionText,
  humanScript,
  countWords,
  findAiMarkers,
} from "./humanize.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIN_WORDS = 70;
const MAX_WORDS = 118;

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

let topic;
if (typeof arg("topic-file") === "string") {
  topic = JSON.parse(fs.readFileSync(path.resolve(ROOT, arg("topic-file")), "utf8"));
} else if (typeof arg("topic") === "string") {
  topic = { id: null, title: arg("topic"), facts: [], source: null, theme: 0 };
} else {
  console.error('Usage: node src/generate.mjs --topic-file data/topic.json   or   --topic "your topic"');
  process.exit(1);
}
topic.title = String(topic.title || "").trim();
if (!topic.title) {
  console.error("The topic has no title.");
  process.exit(1);
}
const facts = Array.isArray(topic.facts) ? topic.facts.filter(Boolean) : [];
const source = topic.source && topic.source.url ? topic.source : null;

const SYSTEM =
  "You write tight YouTube Shorts voice-overs about Nigerian history for a channel called Homiebear. " +
  "You write like a sharp, well-read person talking to a friend. Simple English, short sentences. Reply with JSON only.";

function buildUser(extra = "") {
  const factBlock = facts.length
    ? facts.map((f) => `- ${f}`).join("\n")
    : "- (No fact list was given. Use only well-known facts you are sure of. Never invent a number, name or date.)";
  return `Make one YouTube Short for Homiebear (Nigerian history, simple English).

TOPIC: ${topic.title}
FACTS (use only these; do not add numbers, names or dates that are not here):
${factBlock}
${source ? `SOURCE: ${source.name || "link"} - ${source.url}` : ""}

Write the voice-over first. Rules:
- ${MIN_WORDS + 15} to ${MAX_WORDS - 3} words in total. That is about 30 to 45 seconds when read aloud. Never more than ${MAX_WORDS} words.
- The first sentence is the hook: a surprising fact, a number or a question. Start in the action. No greeting, no "Did you know", no "in this video".
- Then give 3 or 4 short sentences with the real facts from the list. One idea per sentence.
- The last sentence is the payoff. It must make the viewer feel they learned something worth telling a friend.
- Do not ask for a follow, like, comment or subscribe. Never say "follow", "subscribe", "like", "comment" or "share". The video earns the subscription by being good.
- Spoken, natural English. Short sentences. Active voice.
- No emoji. No dash of any kind. No parentheses. No stage directions. No markdown. No "imagine".
- If the facts say a popular story is not true, say so plainly.

Then write the listing the way a person who knows this history would write it:
- title: a plain phrase under 65 characters that says what the Short answers. Sentence case. No hashtags, no emoji, no dash, no "you won't believe", no ALL CAPS, no exclamation mark.
- description: two short plain sentences about the story. No hashtags (they are added later). No emoji. No dash. Do not start with "Discover", "Unlock", "Dive" or "In this video".
- hashtags: exactly 3, written like "#NigerianHistory".
- tags: 6 to 8 short lowercase search terms.

Return JSON only, with these keys:
{"title":"...","description":"...","hashtags":["#..."],"tags":["..."],"script":"..."}${extra}`;
}

loadEnv();
const p = pickProvider();
console.log(`Writing script with ${p.name} (${arg("model") || process.env[p.modelEnv] || p.defaultModel})...`);

let parsed = null;
let replyMeta = { provider: p.name, model: "" };
let lastWords = 0;
let lastErr = "";

for (let attempt = 1; attempt <= 2; attempt++) {
  const extra =
    attempt === 1
      ? ""
      : `\n\nYour last try had ${lastWords} words in the script. ${
          lastWords > MAX_WORDS ? "Make it shorter." : "Add a little more."
        } Stay between ${MIN_WORDS + 15} and ${MAX_WORDS - 3} words.`;
  let reply;
  try {
    reply = await chat({ system: SYSTEM, user: buildUser(extra), model: arg("model") });
  } catch (err) {
    console.error("LLM error:", err.message);
    process.exit(1);
  }
  replyMeta = { provider: reply.provider, model: reply.model };
  let candidate;
  try {
    candidate = parseJsonReply(reply.text);
  } catch (err) {
    lastErr = err.message;
    console.warn(`Bad model reply (try ${attempt}): ${err.message}`);
    continue;
  }
  const okKeys = ["title", "description", "script"].every(
    (k) => typeof candidate[k] === "string" && candidate[k].trim()
  );
  if (!okKeys) {
    lastErr = 'the reply is missing "title", "description" or "script"';
    console.warn(`Model reply is incomplete (try ${attempt})`);
    continue;
  }
  lastWords = countWords(humanScript(candidate.script, 999));
  parsed = candidate;
  if (lastWords >= MIN_WORDS && lastWords <= MAX_WORDS) break;
  console.warn(`Script has ${lastWords} words (target ${MIN_WORDS}-${MAX_WORDS}).`);
}

if (!parsed) {
  console.error("The model did not return a usable script. Last problem: " + lastErr);
  process.exit(1);
}

// ---- Clean the listing -------------------------------------------------------

const rawMarkers = [
  ...findAiMarkers(parsed.title),
  ...findAiMarkers(parsed.description),
  ...findAiMarkers(parsed.script),
];
if (rawMarkers.length) console.log("Removed AI markers: " + [...new Set(rawMarkers)].join(", "));

const title = humanTitle(parsed.title, topic.title);

const descText =
  humanDescriptionText(parsed.description) ||
  title;

let hashtags = (Array.isArray(parsed.hashtags) ? parsed.hashtags : [])
  .map((h) => tidy(String(h)).replace(/[^\p{L}\p{N}#_]/gu, ""))
  .map((h) => (h.startsWith("#") ? h : "#" + h))
  .filter((h) => h.length > 1 && !/^#shorts$/i.test(h));
hashtags = [...new Set(hashtags)].slice(0, 3);
if (!hashtags.length) hashtags = ["#NigerianHistory", "#Nigeria", "#History"];

let tags = (Array.isArray(parsed.tags) ? parsed.tags : [])
  .map((t) => tidy(String(t)).toLowerCase().replace(/^#/, "").replace(/[^\p{L}\p{N} '&-]/gu, "").trim())
  .filter(Boolean);
tags = [...new Set(tags)].slice(0, 8);
if (!tags.length) tags = ["nigerian history", "nigeria", "african history", "history"];

const descriptionParts = [];
if (descText) descriptionParts.push(descText);
if (source) descriptionParts.push(`Source: ${source.name || "link"} - ${source.url}`);
descriptionParts.push([...hashtags, "#shorts"].join(" "));
const description = descriptionParts.join("\n\n");

// ---- Clean the script -------------------------------------------------------

const scriptText = humanScript(parsed.script, MAX_WORDS);
const words = countWords(scriptText);
if (words < 30) {
  console.error(`The script is too short (${words} words). Try again or change the model.`);
  process.exit(1);
}

const script = {
  title,
  description,
  tags,
  script: scriptText,
  meta: {
    topic: topic.title,
    topicId: topic.id || null,
    theme: Number.isInteger(topic.theme) ? topic.theme : 0,
    source: source ? source.name || "" : "",
    url: source ? source.url : "",
    provider: replyMeta.provider,
    model: replyMeta.model,
    words,
    estSeconds: Math.round((words / 150) * 60),
    createdAt: new Date().toISOString(),
  },
};

const outPath = path.resolve(ROOT, arg("out") || "data/script.json");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(script, null, 2) + "\n");

console.log(`Title: ${script.title}`);
console.log(`${words} words, about ${script.meta.estSeconds}s. Saved to ${outPath}`);
