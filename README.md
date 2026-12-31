# Homiebear History Shorts

Automated YouTube Shorts about Nigerian history. One Short every 8 hours, 3 a day.
The whole job (script, voice, captions, video, upload) runs in the cloud on
GitHub Actions, so it keeps going while your computer is off or you are asleep.

| Step | Tool (all free / open source) | Job |
|---|---|---|
| 1. Topic | `data/topics.json` + `src/topic.mjs` | Picks the next unused history topic with its facts and source |
| 2. Script | Free online LLM API | Writes the script, title, description, tags from the facts |
| 3. Clean text | `src/humanize.mjs` | Removes AI markers from the listing (see below) |
| 4. Voice | Edge TTS (`rany2/edge-tts`) | Nigerian English voice (`en-NG-AbeoNeural`), speed guard at 54 s |
| 5. Captions | Whisper (`SYSTRAN/faster-whisper`) | Finds the start and end time of each word |
| 6. Video | `src/compose.mjs` + Hyperframes (`heygen-com/hyperframes`) | Builds and renders the 1080×1920 MP4 |
| 7. Upload | YouTube Data API v3 | Posts the Short as public (or private), saves the link |
| 8. Cloud | GitHub Actions + repo + artifacts | Runs on a schedule, stores the progress and video files |

## What a Short looks like

- **Under 60 seconds, always.** Script is 85–115 words. The voice is capped at 54 s
  (`MAX_VOICE_SECONDS`) and made faster if it runs long. The end card adds 1.8 s.
  The run stops if the final MP4 is over 60 s.
- **Straight to the point.** Sentence 1 is the hook. Then 3–4 facts. The last
  sentence is the payoff. No greeting and no "follow for more". The voice never
  asks for a like or a subscribe. The video earns it.
- **Only two marks on screen:** one small "Subscribe" pill that slides in and
  pulses once, and a 1.8 s end card that animates **Homiebear** / **STUDIOS**
  with a Subscribe pill under it. No brand header, no Maxblog mark, no watermark.
- **Four looks that rotate** with the topic order so back-to-back Shorts do not
  look the same: `ink` (navy + yellow, Anton), `paper` (cream + red, Bebas Neue),
  `ember` (dark red + orange, Anton), `moss` (green + lime, Bebas Neue).
- **Captions** are drawn from the script words, one short line at a time, so names
  like Nzeogwu or Ojukwu stay spelled right (Whisper gives only the timing).

## Titles and descriptions that do not look AI

`src/humanize.mjs` runs on every LLM reply before it is saved. It removes or
replaces:

- em dashes and en dashes, curly quotes, `…`, emojis, markdown (`**`, `#`, backticks)
- calls to action: "follow for more", "like and subscribe", "subscribe", "welcome back"
- AI filler: "dive into", "unlock", "discover", "fascinating", "tapestry", "in today's video", "it's important to note", "not just ... but", "you won't believe", "the shocking truth", "buckle up", "stay tuned" and more
- any sentence that contains one of those phrases is dropped whole, so no broken half-sentence is left

Rules for the listing:

- **Title:** plain phrase, sentence case, under 65 characters. No hashtags, no
  emoji, no exclamation mark, no ALL CAPS.
- **Description:** two short plain sentences, then `Source: <name> - <link>`,
  then 3 hashtags and `#shorts`. `#shorts` is never put in the title.
- **Tags:** 6–8 lowercase search terms.
- **Script:** the LLM may use only the facts listed for the topic. No invented
  numbers, names or dates.

## Schedule (Nigeria time, WAT = UTC+1)

| Slot | WAT | UTC | Cron (in `.github/workflows/shorts.yml`) |
|---|---|---|---|
| 1 | 07:00 | 06:00 | `0 6 * * *` |
| 2 | 15:00 | 14:00 | `0 14 * * *` |
| 3 | 23:00 | 22:00 | `0 22 * * *` |

Slots are 8 hours apart. GitHub can start a run a few minutes late.

## Put it in the cloud (one-time setup)

The workflow file is `.github/workflows/shorts.yml` inside `shorts-pipeline/`.
Push the `shorts-pipeline` folder as its own GitHub repository (for example
`homiebear-shorts`), with `main` as the default branch.

1. **Secrets** (Settings → Secrets and variables → Actions → Secrets):

   | Secret | Value |
   |---|---|
   | `YOUTUBE_CLIENT_ID` | OAuth client ID from Google Cloud |
   | `YOUTUBE_CLIENT_SECRET` | OAuth client secret |
   | `YOUTUBE_REFRESH_TOKEN` | Refresh token for the Homiebear channel with the `youtube.upload` scope |
   | `GEMINI_API_KEY` | Free key from https://aistudio.google.com/apikey (or set `GROQ_API_KEY` instead) |

   If you already have the Homiebear refresh token from the clipper repo, copy
   it here as `YOUTUBE_REFRESH_TOKEN`.

2. **Variables** (same page, Variables tab, optional):

   | Variable | Default | Meaning |
   |---|---|---|
   | `YOUTUBE_PRIVACY` | `public` | `public`, `private` or `unlisted` |
   | `GEMINI_MODEL` | `gemini-3.6-flash` | Model id |

3. **Test it:** Actions → *Homiebear History Shorts* → Run workflow. Choose a
   topic id (or leave empty for the next in the queue), privacy `private` for the
   first try, or tick `dry_run` to build the video without uploading.
4. **Let it run.** Each run commits `data/state.json` (used topics) and
   `data/uploads.json` (video link) back to the repo, and keeps the MP4, script
   and topic as a build artifact for 14 days (free storage).
5. **Add topics.** Put new topics at the end of `data/topics.json`, each with a
   title, 3–5 facts and one source link. 15 topics = 5 days at 3 a day. When the
   queue is empty the run stops with a clear message.

### YouTube OAuth (if you do not have the token yet)

1. Google Cloud Console → enable **YouTube Data API v3**.
2. Google Auth Platform → Clients → create an OAuth client of type **Web
   application** with redirect URI `https://developers.google.com/oauthplayground`.
3. Open https://developers.google.com/oauthplayground → gear → tick **Use your
   own OAuth credentials**, paste the client id and secret, keep **Access type:
   Offline** and **Force prompt: Consent Screen**.
4. Step 1: scope `https://www.googleapis.com/auth/youtube.upload` → Authorize
   APIs → sign in with the account that owns **Homiebear** (@_homiebear_).
5. Step 2: Exchange authorization code for tokens → copy the refresh token.
6. Google Auth Platform → Audience → set **Publishing status: In production**.
   In Testing mode the refresh token stops working after 7 days.

### Limits to know

- YouTube API default quota is 10,000 units a day. One upload costs 1,600, so
  about 6 uploads a day. 3 a day fits.
- A new API project can upload, but YouTube may keep videos private until the
  project passes the API audit. Check the first uploads in YouTube Studio.
- A scheduled workflow runs only from the default branch. The workflow must be
  on GitHub before the cron times apply.
- GitHub may delay a scheduled run by a few minutes. Two runs will not overlap
  (concurrency group). If you miss a slot, use **Run workflow**.
- Public repos: free Actions minutes. Private repos: 2,000 free minutes a month;
  one run takes about 5–10 minutes.
- The topic facts in `data/topics.json` were checked against the listed source.
  Read them again before you add a new topic.

## Run it on your computer

```bash
cd shorts-pipeline
cp .env.example .env            # add one LLM key
pip install edge-tts faster-whisper
# needs: Node.js 24, FFmpeg, Google Chrome

node src/main.mjs --list-topics                  # show the queue
node src/main.mjs --auto                         # next topic, build, no upload
node src/main.mjs --auto --upload --privacy public
node src/main.mjs --topic "Why Abuja became the capital"   # one-off topic
node src/main.mjs --skip-script --upload         # reuse data/script.json
node src/main.mjs --auto --quality draft         # faster, lower quality render
node src/upload.mjs --file data/short.mp4 --dry-run   # show the upload plan
```

Flags: `--auto --topic-id <id> --topic "..." --skip-script --skip-voice
--skip-transcribe --skip-render --upload --privacy public|private|unlisted
--quality draft|looks|delivery --dry-run --list-topics`.

Output files:

| File | Content |
|---|---|
| `data/topics.json` | Topic queue: title, facts, source link |
| `data/state.json` | Used topics (with video link and date) |
| `data/topic.json` | Topic picked for the current run |
| `data/script.json` | Cleaned title, description, tags, script |
| `data/voice.mp3` | Edge TTS voice-over (54 s max) |
| `data/words.json` | Word timings (aligned to the script text) |
| `project/index.html` | Generated 1080×1920 Hyperframes composition |
| `data/short.mp4` | Final Short (under 60 s, voice-over inside) |
| `data/uploads.json` | Upload history (id, link, time) |

## Files

| File | Purpose |
|---|---|
| `src/main.mjs` | Runs all steps in order, enforces the 60 s limit, marks the topic used after upload |
| `src/topic.mjs` | Topic queue: pick the next topic, rotate the theme, save progress |
| `src/generate.mjs` | Writes `data/script.json` from a topic with the online LLM |
| `src/humanize.mjs` | Removes AI markers from title, description and script |
| `src/llm.mjs` | Provider router (Gemini, Groq, OpenRouter, GitHub, Pollinations) |
| `src/voice.mjs` | Edge TTS voice-over with voice fallback and the 54 s speed guard |
| `src/transcribe.py` | Whisper timings + script-word alignment |
| `src/compose.mjs` | Builds the 1080×1920 Hyperframes project (themes, pill, end card) |
| `src/upload.mjs` | YouTube resumable upload, `#shorts` in the description, not made for kids |
| `.github/workflows/shorts.yml` | Cloud workflow: 3 runs a day, 8 hours apart |
| `data/topics.json` | 15 history topics with facts and sources |
| `.env.example` | All settings and keys |
