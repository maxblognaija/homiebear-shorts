// Online LLM client. Replaces local Ollama.
// Supports Gemini, Groq, OpenRouter, GitHub Models (OpenAI-compatible) and Pollinations.
// Run `node src/llm.mjs --test` to check the active provider.

import process from "node:process";
import { fileURLToPath } from "node:url";
import path from "node:path";

export function loadEnv() {
  const envPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".env");
  try {
    process.loadEnvFile(envPath);
  } catch {
    // No .env file. Use the real environment.
  }
}

function readOpenAIJson(data) {
  const text = data?.choices?.[0]?.message?.content;
  return typeof text === "string" ? text : "";
}

const PROVIDERS = {
  gemini: {
    keyEnv: "GEMINI_API_KEY",
    modelEnv: "GEMINI_MODEL",
    defaultModel: "gemini-3.6-flash",
    keyUrl: "https://aistudio.google.com/apikey",
    base: "https://generativelanguage.googleapis.com/v1beta",
    async call({ key, model, system, user, base }) {
      const res = await fetch(`${base}/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: { temperature: 0.85, responseMimeType: "application/json" },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${data?.error?.message || JSON.stringify(data).slice(0, 200)}`);
      return (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
    },
  },
  groq: {
    keyEnv: "GROQ_API_KEY",
    modelEnv: "GROQ_MODEL",
    defaultModel: "llama-3.3-70b-versatile",
    keyUrl: "https://console.groq.com/keys",
    base: "https://api.groq.com/openai/v1",
    path: "/chat/completions",
    async call(args) { return openaiChat(args); },
  },
  openrouter: {
    keyEnv: "OPENROUTER_API_KEY",
    modelEnv: "OPENROUTER_MODEL",
    defaultModel: "google/gemma-4-31b-it:free",
    keyUrl: "https://openrouter.ai/keys",
    base: "https://openrouter.ai/api/v1",
    path: "/chat/completions",
    extraHeaders: { "HTTP-Referer": "https://maxblognaija.com", "X-Title": "Shorts Pipeline" },
    async call(args) { return openaiChat(args); },
  },
  github: {
    keyEnv: "GITHUB_TOKEN",
    modelEnv: "GITHUB_MODEL",
    defaultModel: "openai/gpt-4o-mini",
    keyUrl: "https://github.com/settings/tokens",
    base: "https://models.github.ai/inference",
    path: "/chat/completions",
    async call(args) { return openaiChat(args); },
  },
  pollinations: {
    keyEnv: "POLLINATIONS_TOKEN",
    modelEnv: "POLLINATIONS_MODEL",
    defaultModel: "openai",
    keyUrl: "https://enter.pollinations.ai/",
    base: "https://text.pollinations.ai",
    path: "/openai",
    keyOptional: true,
    async call(args) { return openaiChat(args); },
  },
};

async function openaiChat({ key, model, system, user, base, path: ep, extraHeaders }) {
  const headers = { "content-type": "application/json", ...(extraHeaders || {}) };
  if (key) headers.authorization = `Bearer ${key}`;
  const res = await fetch(`${base}${ep}`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0.85,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || data?.message || JSON.stringify(data).slice(0, 200);
    throw new Error(`HTTP ${res.status}: ${msg}`);
  }
  return readOpenAIJson(data);
}

// Pick the provider: explicit arg, then LLM_PROVIDER, then first with a key, then pollinations.
export function pickProvider(explicit) {
  const wanted = (explicit || process.env.LLM_PROVIDER || "").trim().toLowerCase();
  if (wanted) {
    const p = PROVIDERS[wanted];
    if (!p) throw new Error(`Unknown LLM_PROVIDER "${wanted}". Use: ${Object.keys(PROVIDERS).join(", ")}`);
    return { name: wanted, ...p };
  }
  for (const [name, p] of Object.entries(PROVIDERS)) {
    if (p.keyOptional) continue;
    if ((process.env[p.keyEnv] || "").trim()) return { name, ...p };
  }
  return { name: "pollinations", ...PROVIDERS.pollinations };
}

export async function chat({ system, user, provider: explicitProvider, model: explicitModel }) {
  loadEnv();
  const p = pickProvider(explicitProvider);
  const key = (process.env[p.keyEnv] || "").trim();
  if (!p.keyOptional && !key) {
    throw new Error(
      `No key for provider "${p.name}". Set ${p.keyEnv} in shorts-pipeline/.env. Free key: ${p.keyUrl}`
    );
  }
  const model = explicitModel || process.env[p.modelEnv] || p.defaultModel;
  const base = (process.env.LLM_BASE_URL || "").trim() || p.base;
  try {
    const text = await p.call({ key, model, system, user, base, path: p.path, extraHeaders: p.extraHeaders });
    if (!text.trim()) throw new Error("Provider returned an empty reply.");
    return { text, provider: p.name, model };
  } catch (err) {
    throw new Error(`${p.name} (${model}) failed: ${err.message}`);
  }
}

// Pull the first JSON object out of a reply, even if the model added text around it.
export function parseJsonReply(text) {
  const cleaned = text.replace(/^```(?:json)?/i, "").replace(/```$/m, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error("Reply is not valid JSON: " + cleaned.slice(0, 160));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]) && process.argv.includes("--test")) {
  loadEnv();
  const p = pickProvider();
  console.log(`provider=${p.name} model=${process.env[p.modelEnv] || p.defaultModel} keyEnv=${p.keyEnv}`);
  try {
    const { text, provider, model } = await chat({
      system: "You answer in one short sentence.",
      user: "Say hello and name one benefit of YouTube Shorts.",
    });
    console.log(`OK from ${provider} (${model}): ${text.trim().slice(0, 300)}`);
  } catch (err) {
    console.error("FAIL:", err.message);
    process.exitCode = 1;
  }
}
