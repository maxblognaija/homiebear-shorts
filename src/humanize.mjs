// Clean up LLM text so titles, descriptions and scripts do not look or sound AI-made.
// Removes em dashes, curly quotes, emojis, markdown, clickbait, calls to action and AI filler.
// A sentence with a banned phrase is dropped whole, so the text never keeps a broken half-sentence.

const CTA = /\b(in today'?s video|in this video|welcome back|let'?s dive(?: in)?|let'?s explore|dive into|delve into|unlock(?:ing|s|ed)?|game[- ]changer|buckle up|stay tuned|did you know|here'?s why|here is why|join us|follow (?:for|me) more|follow for more|like and subscribe|subscribe|smash that|hit the bell|thanks for watching|don'?t forget to|watch (?:this|till the end)|in conclusion|to sum up)\b/i;

const FILLER = /\b(tapestry|testament|vibrant|rich history|rich culture|fascinating|seamless|hidden gem|ever[- ]evolving|realm|leverage|embark|unleash|elevate|myriad|pivotal|paramount|it'?s important to note|it is important to note|it'?s worth noting|more than just|dive right in|long story short|discover(?:y|ed|ing)?|shocking|you won'?t believe|the truth about|what happens next|nobody (?:talks|tells) about|changes everything|this is why)\b/i;

const NOT_JUST_BUT = /\bnot just\b[^.!?]{0,40}\bbut\b/i;

const BANNED_WORDS = new RegExp(`${CTA.source}|${FILLER.source}|${NOT_JUST_BUT.source}`, "gi");

const MARKERS = [
  ["em dash", /\u2014/],
  ["en dash", /\u2013/],
  ["curly quote", /[\u2018\u2019\u201C\u201D]/],
  ["ellipsis character", /\u2026/],
  ["emoji", /\p{Extended_Pictographic}/u],
  ["markdown", /\*\*|__|`|^\s{0,3}#{1,6}\s/m],
];

function hasBanned(sentence) {
  return CTA.test(sentence) || FILLER.test(sentence) || NOT_JUST_BUT.test(sentence);
}

export function tidy(input) {
  let s = String(input ?? "");
  s = s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
  s = s.replace(/\u2026/g, "...");
  s = s.replace(/\s*[\u2014\u2013]\s*/g, ", ");
  s = s.replace(/\p{Extended_Pictographic}/gu, "");
  s = s.replace(/[\uFE0F\u200D]/g, "");
  s = s.replace(/\*\*|__|~~|`/g, "");
  s = s.replace(/^\s{0,3}#{1,6}\s+/gm, "");
  s = s.replace(/[ \t]+/g, " ");
  s = s.replace(/ +([,.!?;:])/g, "$1");
  s = s.replace(/,([,.;:!?])/g, "$1");
  s = s.replace(/,{2,}/g, ",");
  s = s.replace(/^[\s,;:.-]+/, "");
  s = s.replace(/\s{2,}/g, " ").trim();
  return s;
}

export function fixCaps(s) {
  return String(s ?? "").replace(/(^\s*[a-z])|([.!?]\s+[a-z])/g, (m) => m.toUpperCase());
}

export function stripBanned(input) {
  let s = String(input ?? "").replace(BANNED_WORDS, " ");
  return tidy(s)
    .replace(/\s+([,.!?;:])/g, "$1")
    .replace(/([,;:])\s*([.!?])/g, "$2")
    .replace(/,\s*,/g, ",")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,;:]+/, "")
    .replace(/[\s,;:]+$/, "")
    .trim();
}

// Split text into sentences, drop every sentence that has a banned phrase, clean the rest.
export function cleanSentences(input) {
  const sentences = String(input ?? "")
    .replace(/\r/g, " ")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const kept = [];
  for (const sentence of sentences) {
    if (hasBanned(sentence)) continue;
    const t = tidy(sentence);
    if (t) kept.push(fixCaps(t));
  }
  return kept.join(" ").replace(/\s{2,}/g, " ").trim();
}

// List of AI-looking markers still present in a piece of text.
export function findAiMarkers(text) {
  const s = String(text ?? "");
  const found = [];
  for (const [name, re] of MARKERS) if (re.test(s)) found.push(name);
  if (hasBanned(s) || new RegExp(CTA.source, "i").test(s) || new RegExp(FILLER.source, "i").test(s)) {
    found.push("banned phrase");
  }
  return [...new Set(found)];
}

// A plain, sentence-case title: no hashtags, no emoji, no dashes, no clickbait phrases.
export function humanTitle(raw, fallback, maxLen = 65) {
  let s = tidy(raw).replace(/#[\p{L}\p{N}_]+/gu, " ");
  s = stripBanned(s);
  s = s.replace(/^["'\s]+|["'\s]+$/g, "");
  s = s.replace(/[\s.!?,;:]+$/g, "");
  s = fixCaps(s.replace(/\s{2,}/g, " ").trim());
  if (!s) {
    s = fixCaps(stripBanned(tidy(fallback || "").replace(/#[\p{L}\p{N}_]+/gu, " ")).replace(/[\s.!?,;:]+$/g, ""));
  }
  // All-caps titles look like spam. Make them sentence case.
  if (s.length > 6 && s === s.toUpperCase() && /[A-Z]{3}/.test(s)) {
    s = s.toLowerCase();
    s = s.charAt(0).toUpperCase() + s.slice(1);
  }
  if (s.length > maxLen) {
    const cut = s.slice(0, maxLen + 1);
    const sp = cut.lastIndexOf(" ");
    s = (sp > maxLen * 0.6 ? cut.slice(0, sp) : s.slice(0, maxLen)).replace(/[\s,;:.-]+$/g, "");
  }
  return s;
}

// Plain description text, one line: no hashtags (they are added later), no emoji, no filler.
export function humanDescriptionText(raw) {
  return cleanSentences(raw).slice(0, 320);
}

export function countWords(text) {
  return String(text ?? "").trim().split(/\s+/).filter(Boolean).length;
}

// Keep the first and last sentence and drop the longest middle ones until the script fits.
export function fitWords(text, maxWords = 118) {
  const sentences = String(text ?? "")
    .split(/(?<=[.!?])\s+/)
    .map((x) => x.trim())
    .filter(Boolean);
  while (countWords(sentences.join(" ")) > maxWords && sentences.length > 2) {
    let worst = -1;
    let worstWords = -1;
    for (let i = 1; i < sentences.length - 1; i++) {
      const w = countWords(sentences[i]);
      if (w > worstWords) {
        worst = i;
        worstWords = w;
      }
    }
    sentences.splice(worst, 1);
  }
  return sentences.join(" ");
}

// Spoken script: clean text, no stage directions, no call to action, safe word count.
export function humanScript(raw, maxWords = 118) {
  const s = tidy(raw).replace(/\[[^\]]*\]/g, " ");
  return fitWords(cleanSentences(s), maxWords);
}
