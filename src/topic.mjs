// Topic queue: pick the next history topic and remember which ones are done.
// Files: data/topics.json (queue), data/state.json (used topics).

import fs from "node:fs";
import path from "node:path";

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export function loadTopics(root) {
  const data = readJson(path.join(root, "data", "topics.json"), { topics: [] });
  return Array.isArray(data.topics) ? data.topics : [];
}

export function loadState(root) {
  const s = readJson(path.join(root, "data", "state.json"), {});
  return {
    used: Array.isArray(s.used) ? s.used : [],
    startedAt: s.startedAt || new Date().toISOString().slice(0, 10),
  };
}

export function saveState(root, state) {
  const file = path.join(root, "data", "state.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ startedAt: state.startedAt, used: state.used }, null, 2) + "\n");
}

// Pick one unused topic (or a given id). Returns the topic with a theme index.
export function pickTopic(root, { id } = {}) {
  const topics = loadTopics(root);
  if (!topics.length) {
    throw new Error("No topics in data/topics.json. Add history topics first.");
  }
  const state = loadState(root);
  const usedIds = new Set(state.used.map((u) => u.id));
  const topic = id ? topics.find((t) => t.id === id) : topics.find((t) => !usedIds.has(t.id));
  if (!topic) {
    throw new Error(
      id
        ? `Topic "${id}" is not in data/topics.json.`
        : "The topic queue is empty. Add more topics to data/topics.json."
    );
  }
  const left = topics.filter((t) => !usedIds.has(t.id) && t.id !== topic.id).length;
  const themed = { ...topic, theme: state.used.length % 4 };
  return { topic: themed, state, left, total: topics.length };
}

// Save a finished topic in data/state.json, with the upload result when there is one.
export function markUsed(root, topic, upload) {
  const state = loadState(root);
  if (state.used.some((u) => u.id === topic.id)) return state;
  state.used.push({
    id: topic.id,
    title: topic.title || "",
    theme: topic.theme ?? 0,
    videoId: upload?.id || null,
    url: upload?.url || null,
    date: new Date().toISOString(),
  });
  saveState(root, state);
  return state;
}
