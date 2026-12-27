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

## Data
What is stored, in which files and tables, is in [data-design.md](data-design.md), agreed on 2026-12-25. Local data stays in files; online, each space has the same content in SQLite.

## Private link
- The link is `https://<site>/#<space id>.<secret>`. Opening it sets a secure cookie that page scripts can't read, and clears the address bar.
- The cookie holds the same ID and secret, so `GET /api/link` can show the link again later. The DO stores only a hash of the secret and checks it on every request.
- If the device already has another space, ask before switching, and offer to copy the old link first.
- IDs come from `newUniqueId()`, and tables are created only by "create space", so made-up IDs can't fill the storage.
- Anyone with the link can use the space, and a lost link can't be recovered. The page says both.
- **Names:** online, the visitor's name and job titles are only display text, so "José", "Анна" and "C++ Engineer" work. The local rule allows only plain Latin letters, because there names are file names. The transcript formatter removes line breaks itself. The Worker needs its own request checks for starting and ending a session.
- Nothing is deleted automatically. "Delete my data" ends any call, cancels unfinished work, erases everything except the usage counters, and replaces the link. A job checks that its session still exists before saving, so deleted data can't come back. The privacy note says what is stored, who processes it, that you could technically read it, and how to contact you. It also says that deleted data can be restored for up to 30 days, because Cloudflare keeps that much history for every Durable Object with SQLite.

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
- Settings in `wrangler.jsonc`, where `0` or `false` turns one off: `MAX_VOICE_MINUTES` (30 per space), `MAX_INTERVIEW_STARTS` (off since 2026-12-26, Roman's choice), `MAX_RESUME_CHARS`, `MAX_JOB_DESCRIPTION_CHARS`, `MAX_INTERVIEWER_CHARS` (5,000), `MAX_SAVED_FILES` (30 jobs and interviewers per space), `MAX_OUTPUT_TOKENS`, `TURNSTILE_ENABLED` (bot check).
- `ALLOW_NEW_SPACES: false` closes a personal copy to strangers. A missing setting uses the demo default, and an invalid one is an error. Use the same rule as `openrouter.ts`: only a missing or empty value means the default.
- **Cost:** Deepgram lists its Standard voice agent at $0.075 a minute, so a full 30 minutes is about $2.25, and $10 covers about 4 full users. Use a prepaid balance with auto top-up off, and a spending limit on the OpenRouter key.
- Keys live only in `wrangler secret` and `.dev.vars`, which git ignores.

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

### 2b. Data design, locally
From [data-design.md](data-design.md). Existing files must keep working without changes.
- [x] First: make git ignore `data/interviewers/` except the four generic files, so a real person's file can't be committed
- [x] Add one reader for the facts block at the top of files, in `shared/`, and give the four generic interviewers a `name` and `focus`
- [x] Specific interviewers: combine with the generic one in `based_on`, and read and save them through the files API
- [x] Return details instead of only names for interviewers and jobs, add archive and restore for jobs, and keep the current setup screen working
- [x] Sessions: always save the job text in the transcript, and save the score and notes statuses
- [x] Make an interviewer's `name` optional and add `title`
- [x] Editable scoring: an interviewer's own list replaces the default one, and the form can edit it. The scoring part and the screens go live together. See Grading in [data-design.md](data-design.md) and Editable scoring in [ui-redesign.md](ui-redesign.md)
- [x] Remove the made-up name "Bo" from the default hiring manager. Built-in interviewers never have a name; names are only for interviewers a user adds. A test checks this
- [x] Scoring: judge each session as its interviewer, by the "Evaluation Criteria" in the interviewer's file, with one shared scale for 1-10
- [x] New built-in interviewers from [interview-research.md](interview-research.md), for any job and not only developers: `recruiter`, `hiring-manager` (the default), `job-skills` (was `technical`) and `final-round` (was `manager`). No aliases for the old names, but old sessions still open. Update git ignore, the Worker's imports, the example and its score, evals, tests and README.
- [x] Coach's notes: the new prompt, feedback from the last 10 sessions, no history table and one backup; update the example's notes too
- [x] Evals. Scoring: two interviewers grade the same transcript by their own criteria, and changing the criteria changes the feedback. Notes over several sessions: they stay short, one odd remark doesn't take over, and a fixed weakness disappears
- [x] From my test call: in interview mode, the interviewer must not mention earlier practice sessions, and feedback should say "you"
- [x] Changing the voice more than 30 seconds into a call ended it, because Deepgram's temporary token had expired. Ask for a longer one.
- [x] Don't score a call that was too short to judge: show "too short to score" instead of 1/10, and leave the coach's notes alone

### 3. Private space
- [x] Add `.dev.vars` and `.wrangler` to `.gitignore`
- [x] Build a throwaway browser → DO → Deepgram relay with a fixed prompt, to prove the riskiest idea early. It works locally, and the relay itself adds about 0.7 ms per round trip.
- [x] Put a secret on the relay, deploy it with your OK, measure and delete it (2026-12-25, six calls each way from one computer). Speech was recognized about 40 ms later than without the relay. The spoken reply came about 225 ms later, but the model's own time varies too much for six calls to settle that. Starting a call took about 260 ms longer. **Good enough to continue;** check it again on a phone in group 6.
- [x] Check that Wrangler can import the persona `.md` files as text (a `Text` rule)
- [x] Create `cloudflare/` with the Worker, `UserSpace` DO and Vitest, and add it to `bun run check`
- [x] Create a space (with the bot check), link, cookie, `/api/link`, files and "delete my data"
- [x] Test: a second device works, a wrong secret is refused, visitor A can't read visitor B's data, names in other alphabets work, and deleting during a job leaves nothing behind

### 4. Voice
- [x] Serve the built frontend from the Worker, so the online screens can be built and tested
- [x] Start an interview: check the request (including that the browser's time zone is valid) and the limits, create the session, write the prompt and return the session ID
- [x] Add the online voice connection to the frontend; today it gets the token and prompt and opens Deepgram itself
- [x] Connect the voice path with allowed messages, saved transcript and one call at a time, then delete the throwaway relay code
- [x] Count minutes, and add the other limits and one test covering the settings, including plain `0` and `false`
- [x] Don't give a start back when the model was paid but its answer was unusable, or a crafted resume could cause unlimited paid calls
- [x] Test a closed tab and a DO restart. Each must end with a saved transcript and a space that can start a new call.
- [ ] Test a real call over 15 minutes; so far tested only with a fake clock

### 5. Scoring and screens
- [x] Add the scoring job with its statuses, limited retries and private logs
- [x] You: choose the design (variant A)
- [x] Build the designed screens for local use, including wake lock
- [x] Add the online-only screens: new space, private link, privacy note, minutes left, limits and the example
- [ ] Test on a real phone, Safari and Firefox, including that the screen stays awake
- [x] Do a full interview locally in both modes

### 6. Go live (only when you say so)
- [ ] Create separate demo keys, and choose a contact address for the privacy note
- [ ] Search the built frontend for keys, and turn on GitHub secret scanning
- [x] Set up `interview-coach.romanlv.dev` as the Worker's custom domain (Roman's choice), with a Turnstile widget for that address
- [x] Deploy with very low limits (2026-12-26: 20 voice minutes and 3 interviews per space, given as options to `wrangler deploy`, not in `wrangler.jsonc`)
- [ ] Close it to new spaces once Roman has one, and test a real iPhone or Android phone, including one call over 15 minutes
- [x] Add "Deploy your own" and the live link to `README.md`, and raise the limits to 30 minutes with no interview limit
- [x] Deploy from GitHub: every push to `main` runs the checks and then deploys (2026-12-26). The keys stay in Cloudflare; GitHub has only a token for this Worker
- [x] New example (Alex Rivera, a web developer), shorter feedback, and an interviewer told not to make up company facts (2026-12-26). The notes prompt keeps its old wording, because the new one was no better in the evals
- [ ] The coach's notes sometimes include a detail the candidate didn't say (the `notes: supported` eval fails now and then). Try a stronger model just for the notes
- [x] Upload a resume in any format, without the name and contact details (2026-12-26)
- [ ] Add a position from a link to the job ad, keeping only what matters in an interview ([job-link.md](job-link.md)): built and tested on this computer, not live yet. After the deploy, try a few links, because sites may refuse Cloudflare more often than a home connection
- [ ] Share the link

## Later, if needed
Reset a link (until then, a leaked link means deleting the data), zip download, delete single files, change the length during an online call, let the model look up older sessions, a site-wide daily limit, Google or GitHub sign-in.

## Risks
- **Table changes after launch:** there are no database migrations yet. The first change to a table in `cloudflare/src/store.ts` needs a version number and upgrade steps, or existing spaces will break.
- **Model quality:** DeepSeek sometimes overstates or invents details in scores and notes. It was tested on one fictional candidate only, so check a few real sessions too, and use `bun run compare` after changing a prompt or model.
- **Phones:** locking the screen, switching apps or an incoming call can cut the microphone. The transcript so far is safe.
- **Abuse:** a new space gives a new 30 minutes. The bot check slows this down and the prepaid balance caps the cost, but the demo can go offline until you top it up.
- **Time zones:** Workers run in UTC, so session names need the visitor's time zone.
