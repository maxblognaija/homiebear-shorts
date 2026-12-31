"""Word-level caption timings with faster-whisper (CPU).

Usage: python transcribe.py voice.mp3 data/words.json ["original script text"]
Env:   WHISPER_MODEL (default base.en)

Audio is decoded by ffmpeg to raw 16 kHz mono float32, so no PyAV is needed.

Whisper gives the timing. When the original script is given, the script words
are aligned to the heard words. Captions then show the correct spelling of
names such as "Lagos", even when Whisper hears "LEGO's".
"""
import difflib
import json
import os
import re
import subprocess
import sys
import tempfile

import numpy as np
from faster_whisper import WhisperModel


def norm(word: str) -> str:
    return re.sub(r"[^a-z0-9']", "", word.lower())


def align(script_text: str, heard: list) -> list:
    """Map script words to heard word timings. Returns [{word, start, end}]."""
    script_words = [w for w in script_text.split() if w.strip()]
    a = [norm(w) for w in script_words]
    b = [norm(h["word"]) for h in heard]
    out = [None] * len(script_words)
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)

    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                out[i1 + k] = {
                    "word": script_words[i1 + k],
                    "start": heard[j1 + k]["start"],
                    "end": heard[j1 + k]["end"],
                }
        elif tag == "replace" and j2 > j1:
            n_s, n_h = i2 - i1, j2 - j1
            hs, he = heard[j1]["start"], heard[j2 - 1]["end"]
            if n_h >= n_s:
                # More heard words than script words: spread the heard span.
                seg = (he - hs) / max(n_s, 1)
                for k in range(n_s):
                    out[i1 + k] = {"word": script_words[i1 + k], "start": hs + k * seg, "end": hs + (k + 1) * seg}
            else:
                # Fewer heard words (for example "30" heard as "thirty"): share the span.
                seg = (he - hs) / max(n_s, 1)
                for k in range(n_s):
                    out[i1 + k] = {"word": script_words[i1 + k], "start": hs + k * seg, "end": hs + (k + 1) * seg}

    fallback_end = (heard[-1]["end"] if heard else 0.0) + 0.35
    # Fill gaps (script words Whisper did not hear) by even spacing between neighbours.
    i = 0
    while i < len(out):
        if out[i] is not None:
            i += 1
            continue
        j = i
        while j < len(out) and out[j] is None:
            j += 1
        prev_end = out[i - 1]["end"] if i > 0 else 0.0
        next_start = out[j]["start"] if j < len(out) else fallback_end
        span = max(next_start - prev_end, 0.05)
        n = j - i
        for k in range(n):
            out[i + k] = {
                "word": script_words[i + k],
                "start": round(prev_end + span * k / n, 2),
                "end": round(prev_end + span * (k + 1) / n, 2),
            }
        i = j

    # Make times rounded and monotonic.
    result = []
    for w in out:
        start = round(float(w["start"]), 2)
        end = round(float(w["end"]), 2)
        if end <= start:
            end = round(start + 0.08, 2)
        if result and start < result[-1]["end"] - 0.3:
            start = result[-1]["end"]
            end = max(end, round(start + 0.08, 2))
        result.append({"word": w["word"], "start": start, "end": end})
    return result


def main() -> int:
    if len(sys.argv) < 3:
        print("Usage: python transcribe.py <audio file> <out json> [script text]", file=sys.stderr)
        return 1
    src, out = sys.argv[1], sys.argv[2]
    script_text = " ".join(sys.argv[3:]).strip()
    model_name = os.environ.get("WHISPER_MODEL", "base.en")

    raw = tempfile.mktemp(suffix=".raw")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", src, "-ar", "16000", "-ac", "1", "-f", "f32le", raw],
        check=True,
    )
    try:
        audio = np.fromfile(raw, dtype=np.float32)
    finally:
        if os.path.exists(raw):
            os.remove(raw)

    model = WhisperModel(model_name, device="cpu", compute_type="int8")
    segments, _info = model.transcribe(
        audio, word_timestamps=True, vad_filter=False, condition_on_previous_text=False
    )

    heard = []
    for seg in segments:
        for w in seg.words or []:
            text = (w.word or "").strip()
            if text:
                heard.append({"word": text, "start": round(w.start, 2), "end": round(w.end, 2)})
    if not heard:
        print("Whisper heard no speech in " + src, file=sys.stderr)
        return 1

    if script_text:
        words = align(script_text, heard)
    else:
        words = heard

    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, "w", encoding="utf-8") as f:
        json.dump(
            {
                "text": " ".join(w["word"] for w in words),
                "heardText": " ".join(w["word"] for w in heard),
                "duration": words[-1]["end"] if words else 0,
                "words": words,
            },
            f,
            ensure_ascii=False,
            indent=1,
        )
    print(f"Wrote {len(words)} words to {out} (model {model_name}, aligned={bool(script_text)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
