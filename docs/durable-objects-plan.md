# Run voice-interview-coach on Durable Objects

**Goal:** a public portfolio demo that anyone can try with their own resume, on a computer or phone. Running locally stays the default; Cloudflare is an option.

## Two ways to run it
- **Local (`bun start`):** as today. Files in `data/`, any model, all profiles visible, no links or limits, voice straight to Deepgram. It accepts connections only from this computer, because there is no login.
- **Cloudflare (`bun run deploy:cloudflare`):** each visitor has a private space in their own `UserSpace` Durable Object (DO). There is no "show all profiles" option there.
- `/api/config` tells the screens which mode they are in.

## Runtimes and shared code
- **Local stays on Bun.** The Cloudflare version runs on workerd, Cloudflare's runtime: `wrangler dev` runs it on your computer and `wrangler deploy` publishes it. Bun still installs packages and runs scripts for both.
- **`shared/` (new folder):** prompt texts, prompt building, transcript formatting, local request checks (with the name rule separate), `output.ts`, `openrouter.ts`, voice settings, and nudge and wrap-up texts. Both servers use it, and the frontend uses the parts it needs.
- **Rule for `shared/`:** plain TypeScript, text in and text out. No `Bun.*`, file access or `process.env`; each server passes in its data and settings. A type check without Bun types enforces this.
- **Interviewer personas** stay in `data/interviewers/`, the only copy. `shared/` gets their text as an argument. The local server reads the file; the Worker imports each chosen file by name at build time, so a private local persona is never published by accident.
- **`frontend/`:** one app for both, with small differences per mode.
- **`backend/` (local only):** the Bun server, files in `data/`, and the Claude subscription and LangChain runners.
- **`cloudflare/` (online only):** the Worker, `UserSpace` DO, private links, limits, voice path and scoring job.
- **Tests:** `bun test` for `shared/`, `backend/` and `frontend/`; Vitest with Cloudflare's plugin for `cloudflare/`. `bun run eval` and `bun run compare` test the same prompts the online demo uses.

## Screens
Screens, states and wording are in [ui-redesign.md](ui-redesign.md), to be designed separately. This plan covers only what the server must provide for them:
- a bundled example session, session status ("scoring", "done", "failed") with retry, minutes left, and read, save and download for files
- an error code for each of these, with the wording in the brief: minutes used up, interview starts used up, demo out of credit, bad link, failed bot check, closed to new visitors, another call already running, text too long, voice service down
- the browser gets only the code and a plain message, never setup advice such as "check backend/.env"

## Private link
- The link is `https://<site>/#<space id>.<secret>`. Opening it sets a secure cookie that page scripts can't read, and clears the address bar.
- The cookie holds the same ID and secret, so `GET /api/link` can show the link again later. The DO stores only a hash of the secret and checks it on every request.
- If the device already has another space, ask before switching, and offer to copy the old link first.
- IDs come from `newUniqueId()`, and tables are created only by "create space", so made-up IDs can't fill the storage.
- Anyone with the link can use the space, and a lost link can't be recovered. The page says both.
- **Names:** online, the visitor's name and job titles are only display text, so "José", "Анна" and "C++ Engineer" work. The local rule allows only plain Latin letters, because there names are file names. The transcript formatter removes line breaks itself. The Worker needs its own request checks for starting and ending a session.
- Nothing is deleted automatically. "Delete my data" ends any call, cancels unfinished work, erases everything except the usage counters, and replaces the link. A job checks that its session still exists before saving, so deleted data can't come back. The privacy note says what is stored, who processes it, that you could technically read it, and how to contact you.

## Voice through the DO
- The path is browser → DO → Deepgram. The key, the prompt and the voice settings never reach the browser.
- The DO accepts only audio, keep-alive and named actions such as "nudge" and "wrap up", and writes that text itself. It checks `Origin` when the call connects.
- The DO saves each line of the transcript as it arrives, including app events, which scoring needs. If the phone dies or the tab closes, the DO still finishes the session.
- One call at a time per space. Used seconds are saved every 15 seconds, so a restart can't reset them.
- Each save also moves the DO's alarm forward. If the DO restarts mid-call, the alarm finds no live call, marks the session "dropped" and starts scoring, so the space never stays stuck.
- The length picker offers only what fits in the minutes left, plus "all N minutes left". Changing the length during a call stays local only for now.
- Turn on Deepgram's `mip_opt_out` (keeps audio out of its training program), after checking whether it changes the price.

## Scoring
- Starting an interview creates a session record. Ending it takes only that ID and works once; the browser never sends a transcript.
- One saved job, run by the DO's alarm: score the session, save the score, then update the notes. It continues if the visitor leaves. The score and the notes have separate statuses, so failed notes never hide a good score.
- **Retries:** at most 3 model requests per step in total. Online, the OpenRouter code makes one (`maxAttempts: 1`) and the job does the retrying, only for errors marked `retryable`. "Try again" works once per session.
- A new interview waits up to 60 seconds for unfinished notes, as it does locally.
- **Logs never contain personal text:** no names, resume, transcript or model answers, only the step, time, tokens, cost and error code. Provider errors can quote personal text, so online logs use the error code, never the error message. The quiet log in `shared/` does this by default.
- The model is called through OpenRouter with a plain `fetch`: one call, no tools, an output limit, and only providers that don't keep data (`data_collection: "deny"`, `zdr: true`). The profile and latest session are already in the prompt.

## Limits and keys
- Settings in `wrangler.jsonc`, where `0` or `false` turns one off: `MAX_VOICE_MINUTES` (30 per space), `MAX_INTERVIEW_STARTS` (10), `MAX_RESUME_CHARS`, `MAX_JOB_DESCRIPTION_CHARS`, `MAX_OUTPUT_TOKENS`, `TURNSTILE_ENABLED` (bot check).
- `ALLOW_NEW_SPACES: false` closes a personal copy to strangers. A missing setting uses the demo default, and an invalid one is an error. Use the same rule as `openrouter.ts`: only a missing or empty value means the default.
- **Cost:** Deepgram lists its Standard voice agent at $0.075 a minute, so a full 30 minutes is about $2.25, and $10 covers about 4 full users. Use a prepaid balance with auto top-up off, and a spending limit on the OpenRouter key.
- Keys live only in `wrangler secret` and `.dev.vars`. Git doesn't ignore `.dev.vars` yet, so add that before creating the file.

## Tasks
Groups 1-5 run locally with `wrangler dev`. The only thing deployed before group 6 is the short relay test in group 3, if you agree to it. Automated tests use a fake model and a fake voice service.

### 0. You
- [x] Commit the current work: 21 changed files plus the new file editor and files API, which this plan reuses
- [x] Add `OPENROUTER_API_KEY`, with a small spending limit, to `backend/.env`

### 1. Pick a model
- [x] Add a small `openrouter` runner (the plain `fetch` call above), used by both servers. The Worker passes its `env` to `parseOpenRouterSettings`.
- [x] Try `deepseek/deepseek-v4.1-flash-1214` against Claude with `bun run compare`
- [x] Test it end to end locally: a real voice interview in Chrome, with the prompt, score and notes from DeepSeek
- [x] Add `bun run compare`, which shows where two models differ and suggests prompt fixes
- [x] Fix what it found: `<Prompt>` tags in capitals, "he" or "she" copied from old notes, and topics nobody asked about counted as weaknesses
- [x] Decide: **DeepSeek is good enough for the demo** (2026-12-25). It is faster than Claude and costs well under a cent per session, but it overstates or contradicts itself more often in scores and notes.

### 2. Local improvements
- [x] Fix settings where `0` or `false` is ignored, and pass the logger in, with no personal text by default
- [x] Pass the start time, end time and time zone into transcript formatting
- [x] Move the shared code listed above into `shared/`, with its tests, and let Vite read that folder
- [x] Add a type check for `shared/` without Bun types, so Bun-only code fails `bun run check`
- [x] Add `/api/config`
- [x] Save each score as `<session>.json` next to its transcript
- [x] Make both local servers listen on this computer only
- [x] Put "Recommended Next Focus" first in the coach's notes, by changing the prompt, and add the they/them rule to the two voice prompts, which lack it
- [x] Write one clean example session with a score; the current one contains a voice glitch and has no score
- [x] Add the file list, session list (date, interviewer, score), session reads and the example to the API, then check that `bun run check` and `bun start` work

### 3. Private space
- [ ] Add `.dev.vars` and `.wrangler` to `.gitignore`
- [ ] Build a throwaway browser → DO → Deepgram relay with a fixed prompt, to prove the riskiest idea early. Check it locally, then deploy it privately **with your OK**, because the real delay shows only on Cloudflare's network. Aim for under 200 ms added, then delete it.
- [ ] Check that Wrangler can import the persona `.md` files as text (a `Text` rule)
- [ ] Create `cloudflare/` with the Worker, `UserSpace` DO and Vitest, and add it to `bun run check`
- [ ] Create a space (with the bot check), link, cookie, `/api/link`, files and "delete my data"
- [ ] Test: a second device works, a wrong secret is refused, visitor A can't read visitor B's data, names in other alphabets work, and deleting during a job leaves nothing behind

### 4. Voice
- [ ] Start an interview: check the request (including that the browser's time zone is valid) and the limits, create the session, write the prompt and return the session ID
- [ ] Add the online voice connection to the frontend; today it gets the token and prompt and opens Deepgram itself
- [ ] Connect the voice path with allowed messages, saved transcript and one call at a time
- [ ] Count minutes, and add the other limits and one test covering the settings, including plain `0` and `false`
- [ ] Test a closed tab, a DO restart and a call over 15 minutes. Each must end with a saved transcript and a space that can start a new call.

### 5. Scoring and screens
- [ ] Add the scoring job with its statuses, limited retries and private logs
- [ ] You: finish the design from `ui-redesign.md`. Groups 1-4 don't need it; until then, plain versions of the new screens are enough for testing.
- [ ] Build the designed screens for both modes, and remember the last interviewer, mode and job description too
- [ ] Keep the screen awake during a call, and ask again when the visitor returns to the page
- [ ] Do a full interview locally in both modes

### 6. Go live (only when you say so)
- [ ] Create separate demo keys, and choose a contact address for the privacy note
- [ ] Search the built frontend for keys, and turn on GitHub secret scanning
- [ ] Deploy with very low limits and test a real iPhone or Android phone, including one call over 15 minutes
- [ ] Add "Deploy your own" to `README.md`, raise the limits and share the link

## Later, if needed
Reset a link (until then, a leaked link means deleting the data), zip download, delete single files, change the length during an online call, let the model look up older sessions, a site-wide daily limit, Google or GitHub sign-in.

## Risks
- **Model quality:** DeepSeek sometimes overstates or invents details in scores and notes. It was tested on one fictional candidate only, so check a few real sessions too, and use `bun run compare` after changing a prompt or model.
- **Phones:** locking the screen, switching apps or an incoming call can cut the microphone. The transcript so far is safe.
- **Abuse:** a new space gives a new 30 minutes. The bot check slows this down and the prepaid balance caps the cost, but the demo can go offline until you top it up.
- **Time zones:** Workers run in UTC, so session names need the visitor's time zone.
