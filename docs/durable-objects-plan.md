# Run voice-interview-coach on Durable Objects with OpenRouter

**Goal:** a public portfolio demo that anyone can try with their own resume, each in a private space, with a cheaper model for prep and scoring. `bun start` keeps working locally as it does now.

**Stays the same:** the interview screen, the results screen (plus a link to "My files") and most `/api/...` routes. OpenRouter replaces only the model that writes the prompt, scores the session and updates the profile.

## Two ways to run it
**Local is the default. Cloudflare is an option.** Both use the same screens and the same coaching code.
- **Local (`bun start`):** works as today, with files in `data/` and any model you configure, including your Claude subscription. The candidate picker shows **all profiles**, and "My files" can open any of them. No links, limits or bot check. Voice goes straight to Deepgram.
- **Cloudflare (`bun run deploy:cloudflare`):** each visitor sees only their own space. Personal links, limits and voice through the DO apply only here.
- **How the screens know:** the server reports its mode at `/api/config`, and the app shows the matching setup screen. The Cloudflare Worker has no "show all profiles" mode, so a wrong setting can't expose everyone's data.
- **How the code is shared:** the coaching code talks to a small storage interface with two versions, files on disk and DO SQLite.
- **On your network:** the local server accepts connections from other devices on your Wi-Fi today, and has no login, so they could open every profile. The plan changes the default to this computer only, with `bun run start:lan` for practicing on your phone.

## What changes for Cloudflare
- **LLM:** add an `openrouter` runner in `backend/src/features/llm/runners/`, using `ai` + `@openrouter/ai-sdk-provider`. The local backend and Cloudflare both use it. It gets one tool, `read_session`, for opening older sessions.
- **Storage:** one `UserSpace` DO per visitor, with SQLite tables for resume, positions, profile, sessions and jobs. This replaces the files in `data/candidates/` and `data/positions/`. Interviewer personas are shared and bundled with the Worker.
- **Profile updates:** a `jobs` table plus an alarm replaces the in-memory `profileQueue`, so a restart can't lose an update. The new profile and the job's removal are saved together, so a retry can't apply a session twice.
- **Server:** a Worker replaces `Bun.serve`: it serves `frontend/dist`, checks the visitor's link or cookie and routes to the right DO.
- **Live voice:** the audio goes browser → `UserSpace` DO → Deepgram, instead of straight to Deepgram. The DO writes the voice settings and ends the call when the visitor's minutes run out. In a public demo, a token in the browser would let a visitor run long calls or use your Deepgram account for something else.
- **Shared code:** reuse `system-prompt.ts`, `params.ts` and `output.ts`. Move the prompt-building and transcript-formatting code out of `agent.ts` and `session-writer.ts`, away from the Bun file calls.
- **Setup screen:** on Cloudflare, the candidate picker becomes "paste your resume" or "try a sample resume" (`alex-rivera`), plus a "delete my data" button.

## New "My files" screen
Today you open the markdown files in your editor. Online they sit in the DO's database, so the app has to show them. The same screen works locally, where you first pick a profile.
- **What it shows:** resume, job descriptions, the coach's notes (`profile.md`), and every past session with its transcript, score and feedback. Scores aren't saved as their own record today, so the `sessions` table will store them.
- **Layout:** a file list on the left and the formatted text on the right, opened from the setup and results screens. It looks like today's folders: `resume.md`, `profile.md`, `positions/`, `sessions/`.
- **Editing:** visitors can edit the resume and job descriptions, and delete single files. The coach's notes and transcripts are read-only, because the app writes them.
- **Update status:** the notes show "updating..." while a profile update is still running after an interview.
- **Download all:** one zip of markdown files, in the same folder layout as `data/`, so it also works with the local version.
- **API:** `/api/files` routes to list, read, save, delete and download, on Cloudflare always for the visitor's own space, and locally for the chosen profile, limited to `data/`. HTML inside a file is shown as text, never run, because files hold pasted and AI-written content.

## Private spaces with a personal link
**Do you need authentication? Not a sign-up.** Each visitor gets a private link that opens the same space on any device. The main use is practicing on a phone.
- **Personal link:** pasting a resume creates a space and a link like `https://<site>/#<space id>.<secret>`. The setup screen has "copy my link" and "continue on your phone", which shows a QR code.
- **Opening it:** the page sends the secret to the Worker once, gets a secure cookie that page scripts can't read, and removes the secret from the address bar. The part after `#` isn't sent when a page loads, so it stays out of server logs.
- **Checking it:** the space ID picks the DO, and the DO checks the secret. It stores only a hash (a one-way fingerprint) of the secret. No route lists spaces.
- **The trade-off:** anyone who has the link can read and use that space, so the page says "keep this link private". "Reset my link" makes a new one and signs out the other devices.
- **Lost link:** with no email on file, a lost link can't be recovered once the cookie is gone too. Google or GitHub sign-in can be added later.
- **Deleting data:** nothing is deleted automatically. A space stays until the visitor clicks "delete my data". If they lose both the link and the cookie, they can no longer reach it, so the privacy note gives a contact address for deletion requests.
- **Privacy note on the setup screen:** what is stored, that it stays until deleted, that OpenRouter and Deepgram process it, and that you, as the site owner, could technically read it.

## Limits on Cloudflare, so strangers can't run up your bill
- **Bot check:** Cloudflare Turnstile before an interview starts.
- **30 minutes of voice in total per visitor**, across all their interviews. The `UserSpace` DO counts the minutes, shows how many are left, and ends the call when they run out.
- **10 interview starts per visitor**, because preparing an interview costs model credits even if the call never happens.
- "Delete my data" keeps these two counters, so it doesn't reset the limit.
- **Size limits** on the resume, job description and model output.
- **Final safety net:** a spending limit on the OpenRouter key, and a small prepaid Deepgram balance with auto top-up off.

### All limits are settings
Someone who deploys this with their own keys can change or remove them in `wrangler.jsonc`, without touching code.
- `MAX_VOICE_MINUTES` (30), `MAX_INTERVIEW_STARTS` (10), `MAX_RESUME_CHARS`, `MAX_JOB_DESCRIPTION_CHARS` and `MAX_OUTPUT_TOKENS`: `0` means no limit.
- `TURNSTILE_ENABLED`: `false` removes the bot check, so no Turnstile account is needed.
- `ALLOW_NEW_SPACES`: `false` stops new visitors from creating a space, while existing links keep working. Use it when the limits are off, or anyone who finds the site can spend your credits.
- A missing setting uses the demo's default, and an invalid one gives a clear error. A typo never turns a limit off.
- With no minute limit, the "minutes left" display is hidden.

## Keeping API keys safe
- `DEEPGRAM_API_KEY`, `OPENROUTER_API_KEY` and the Turnstile secret live only in `wrangler secret` (deployed) and `.dev.vars` (local, ignored by git). They never go in `wrangler.jsonc`, frontend code, logs or error messages.
- The browser gets no Deepgram key or token at all.
- A check before each deploy searches the built frontend and the files in git for keys, and stops the deploy if it finds one.
- The demo uses its own keys, separate from your personal ones.
- Checked on 2026-12-25: a pattern search of the repo and its git history found no keys, no `.env` file, and no candidate data except the fake `alex-rivera`.

## Tasks

**Groups 1-5 can start right away and are tested locally:** no deploy, and nothing is created on Cloudflare. `wrangler dev` runs the Worker, DO, database and alarms on your machine, and Turnstile has test keys for local use. Automated tests use a fake model and a fake voice service, so they need no keys and cost nothing. Only group 6 goes online.

### 0. Before starting (you)
- [ ] Commit or stash the 11 files with uncommitted changes
- [ ] Create `backend/.env` (it doesn't exist in this folder yet) with `OPENROUTER_API_KEY` (small spending limit), `DEEPGRAM_API_KEY` for the voice test, and `CLAUDE_CODE_OAUTH_TOKEN` for the Claude judge
- [ ] If the keys aren't ready, start with groups 2 and 3 and do the model comparison later

### 1. Pick a cheaper model
- [ ] Add the `openrouter` runner with the `read_session` tool, the privacy settings and an output limit
- [ ] Add tests for it, and document it in `README.md` and `.env.example`
- [ ] Run `bun run eval` on 2-3 cheap models with the fake `alex-rivera` data, using Claude as the judge (`--judge-model`)
- [ ] Compare quality, speed and cost, then choose one. **Stop here if none is good enough.**

### 2. Share the code
- [ ] Move prompt building out of `agent.ts` and transcript formatting out of `session-writer.ts`, away from the Bun file calls
- [ ] Add the storage interface, with the files-on-disk version
- [ ] Add `/api/config` and the local `/api/files` routes
- [ ] Make the local servers listen on this computer only, and add `bun run start:lan`
- [ ] Pass the user's time zone into session names
- [ ] Check that `bun run check` passes and `bun start` works as before

### 3. Worker and private storage
- [ ] Create `cloudflare/` with the Worker, the `UserSpace` DO and its tables
- [ ] Add personal links, the cookie and "reset my link", and route each visitor to their own DO
- [ ] Add the prompt and session-end routes, using the chosen model
- [ ] Add the `jobs` table and the alarm for profile updates
- [ ] Add the `/api/files` routes, the zip download and "delete my data"
- [ ] Test: the link opens the same space on a second device, a wrong or reset link is refused, visitor A can't read visitor B's data, files and deletion work, and a profile update survives a restart

### 4. Voice and limits
- [ ] Connect browser → DO → Deepgram, with the voice settings written by the DO
- [ ] Count minutes, and end the call when the 30 minutes run out
- [ ] Add the 10-start limit, the size limits and the Turnstile check
- [ ] Read every limit from settings, with `0` or `false` turning it off
- [ ] Test every limit switched on, switched off, missing and invalid, and measure the added voice delay

### 5. Screens
- [ ] Local setup screen: keep the picker with all profiles, and add a link to "My files"
- [ ] Cloudflare setup screen: paste a resume or try the sample, see minutes left, read the privacy note, copy or reset my link, QR code, delete my data
- [ ] "My files" screen: list, read, edit, delete and download
- [ ] Make every screen work on a phone, with "My files" as one column, and keep the screen awake during a call
- [ ] Do one full voice interview with `bun start`, one with the Cloudflare version running locally, and one on a real phone (iPhone Safari or Android Chrome) over local HTTPS, which the microphone requires

### 6. Go live (only when you say so)
- [ ] Add a "Deploy your own" section to `README.md`: keys, settings, and closing the site to new visitors
- [ ] Add the key check that runs before each deploy
- [ ] You: create the demo's own Deepgram key (small prepaid balance, auto top-up off) and OpenRouter key, and choose a contact address for the privacy note
- [ ] Check Deepgram's opt-out from using audio for training
- [ ] Deploy with very low limits, test from two browsers and try to break the limits
- [ ] Raise the limits to 30 minutes and 10 starts, then share the link

## Risks
- **Phones:** locking the screen, switching apps or taking a call can cut the microphone. The app should save the transcript so far and say what happened.
- **Quality:** a cheap model may invent resume facts or break the output format. Task group 1 checks this before we build the rest.
- **Privacy:** resumes hold personal data. OpenRouter requests use `data_collection: "deny"` and `zdr: true` (zero data retention), which leaves fewer models to pick from.
- **Times:** Workers run in UTC, so session names need the user's time zone passed in.
- **Voice delay:** sending audio through the DO adds a hop. Task group 4 measures how much.
- **Abuse:** creating a new space gives a visitor a new 30 minutes. The bot check slows this down and the spending limits cap the cost, but a determined person could use up the balance and take the demo offline until you top it up. If that happens, add a daily limit for the whole site.
