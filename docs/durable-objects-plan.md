# Run voice-interview-coach on Durable Objects

**Goal:** a public portfolio demo that anyone can try with their own resume, on a computer or phone. Running locally stays the default; Cloudflare is an option.

## Two ways to run it
- **Local (`bun start`):** as today. Files in `data/`, any model, all profiles visible, no links or limits, voice straight to Deepgram. It should accept connections only from this computer; today anyone on your Wi-Fi can reach it, without a login.
- **Cloudflare (`bun run deploy:cloudflare`):** each visitor has a private space in their own `UserSpace` Durable Object (DO). There is no "show all profiles" option there.
- **Shared:** the screens, `system-prompt.ts`, `params.ts`, `output.ts`, and plain functions that build prompts and format transcripts. Each server loads and saves its own data. `/api/config` tells the screens which mode they are in.

## Screens
Screens, states and wording are in [ui-redesign.md](ui-redesign.md), to be designed separately. This plan covers only what the server must provide for them:
- a bundled example session, session status ("scoring", "done", "failed") with retry, minutes left, and read, save and download for files
- clear error codes for: minutes used up, demo out of credit, bad link, and failed bot check

## Private link
- The link is `https://<site>/#<space id>.<secret>`. Opening it sets a secure cookie that page scripts can't read, and clears the address bar.
- The cookie holds the same ID and secret, so `GET /api/link` can show the link again later. The DO stores only a hash of the secret and checks it on every request.
- If the device already has another space, ask before switching, and offer to copy the old link first.
- IDs come from `newUniqueId()`, and tables are created only by "create space", so made-up IDs can't fill the storage.
- Anyone with the link can use the space, and a lost link can't be recovered. The page says both.
- Nothing is deleted automatically. "Delete my data" keeps only the usage counters. The privacy note says what is stored, who processes it, that you could technically read it, and how to contact you.

## Voice through the DO
- The path is browser → DO → Deepgram. The key, the prompt and the voice settings never reach the browser.
- The DO accepts only audio, keep-alive and named actions such as "nudge" and "wrap up", and writes that text itself. It checks `Origin` when the call connects.
- The DO saves each line of the transcript as it arrives, including app events, which scoring needs. If the phone dies or the tab closes, the DO still finishes the session.
- One call at a time per space. Used seconds are saved every 15 seconds, so a restart can't reset them.
- The length picker and "add time" offer only the minutes left, so the interviewer can wrap up properly.
- Turn on Deepgram's `mip_opt_out` (keeps audio out of its training program), after checking whether it changes the price.

## Scoring
- Starting an interview creates a session record. Ending it takes only that ID and works once; the browser never sends a transcript.
- One saved job, run by the DO's alarm: score the session, save the score, then update the notes. It continues if the visitor leaves, and stops after 3 failed tries with a "failed" status.
- The model is called through OpenRouter with a plain `fetch`: one call, no tools, an output limit, and only providers that don't keep data (`data_collection: "deny"`, `zdr: true`). The profile and latest session are already in the prompt.

## Limits and keys
- Settings in `wrangler.jsonc`, where `0` or `false` turns one off: `MAX_VOICE_MINUTES` (30 per space), `MAX_INTERVIEW_STARTS` (10), `MAX_RESUME_CHARS`, `MAX_JOB_DESCRIPTION_CHARS`, `MAX_OUTPUT_TOKENS`, `TURNSTILE_ENABLED` (bot check).
- `ALLOW_NEW_SPACES: false` closes a personal copy to strangers. A missing setting uses the demo default, and an invalid one is an error.
- **Cost:** Deepgram lists its Standard voice agent at $0.075 a minute, so a full 30 minutes is about $2.25, and $10 covers about 4 full users. Use a prepaid balance with auto top-up off, and a spending limit on the OpenRouter key.
- Keys live only in `wrangler secret` and `.dev.vars`. Git doesn't ignore `.dev.vars` yet, so add that before creating the file.

## Tasks
Groups 1-5 run locally with `wrangler dev`, with nothing deployed. Automated tests use a fake model and a fake voice service.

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
- [ ] Move the shared code into plain functions, and add `/api/config`
- [x] Save each score as `<session>.json` next to its transcript
- [ ] Make both local servers listen on this computer only, and add the "needs HTTPS" message
- [ ] Add the file list, session reads and the bundled example to the API, then check that `bun run check` and `bun start` work

### 3. Private space
- [ ] Add `.dev.vars` and `.wrangler` to `.gitignore`, then create `cloudflare/` with the Worker and `UserSpace` DO
- [ ] Create a space, link, cookie, `/api/link`, files and "delete my data"
- [ ] Test: a second device works, a wrong secret is refused, and visitor A can't read visitor B's data

### 4. Voice, the riskiest part
- [ ] Connect the voice path with allowed messages, saved transcript and one call at a time
- [ ] Count minutes, and add the other limits, Turnstile and one test covering the settings
- [ ] Test a closed tab, a DO restart and a call over 15 minutes, and measure the added delay

### 5. Scoring and screens
- [ ] Add the scoring job with its status and retry
- [ ] You: finish the design from `ui-redesign.md`. Groups 1-4 don't need it; until then, plain versions of the new screens are enough for testing.
- [ ] Build the designed screens for both modes
- [ ] Keep the screen awake during a call, and ask again when the visitor returns to the page
- [ ] Do a full interview locally in both modes

### 6. Go live (only when you say so)
- [ ] Create separate demo keys, and choose a contact address for the privacy note
- [ ] Search the built frontend for keys, and turn on GitHub secret scanning
- [ ] Deploy with very low limits and test a real iPhone or Android phone, including one call over 15 minutes
- [ ] Add "Deploy your own" to `README.md`, raise the limits and share the link

## Later, if needed
Reset a link (until then, a leaked link means deleting the data), zip download, delete single files, let the model look up older sessions, a site-wide daily limit, Google or GitHub sign-in.

## Risks
- **Model quality:** DeepSeek sometimes overstates or invents details in scores and notes. It was tested on one fictional candidate only, so check a few real sessions too, and use `bun run compare` after changing a prompt or model.
- **Phones:** locking the screen, switching apps or an incoming call can cut the microphone. The transcript so far is safe.
- **Abuse:** a new space gives a new 30 minutes. The bot check slows this down and the prepaid balance caps the cost, but the demo can go offline until you top it up.
- **Time zones:** Workers run in UTC, so session names need the visitor's time zone.
