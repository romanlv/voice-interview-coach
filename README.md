# AI Voice Interview Coach

**Try it: [interview-coach.romanlv.dev](https://interview-coach.romanlv.dev)**, a free demo with 30 minutes of talking and no sign-up. It works on a phone, and has a finished example if you only want to look.

A voice-based AI interview coach that conducts realistic mock interviews using your resume, gives real-time feedback, and helps you practice for the real thing. Talk to it like a real interviewer — it listens, responds, and coaches you on the spot.

## How It Works

- Pick an **interviewer persona** (recruiter, hiring manager, job skills, final round, or one of your own) and optionally a **target position**
- Before each session, an LLM agent reads your resume, profile and past sessions and writes the voice agent's prompt
- The live interview runs on the Deepgram Voice Agent API: Flux speech-to-text, a fast LLM for replies, Aura-2 speech
- After each session, the agent scores it from that interviewer's point of view and updates the coach's notes; each transcript is saved as a markdown file, with its score and feedback next to it as `.json`

## Two Ways to Run It: Local or Cloudflare

**Local is the default.** It's for your own practice: everything stays in plain files you can read and edit. **The Cloudflare version** is for sharing it with others, or for practicing on your phone. It is optional, and the local app doesn't need it.

| | Local | Cloudflare |
| --- | --- | --- |
| Server | Bun, in `backend/` | A Worker, in `cloudflare/` |
| Who can use it | You, on this computer; no login | Anyone with the address; each visitor gets a private space |
| Where data lives | Markdown and JSON files in `data/` | A SQLite database per visitor, inside their own Durable Object |
| Profiles | You see all of them | You see only your own space, through its private link |
| Voice call | The browser talks to Deepgram directly, with a short-lived token | The browser talks to the Durable Object, which passes the call on to Deepgram |
| Model for prompts and scoring | Claude, OpenRouter or any LangChain provider | OpenRouter, only with hosts that don't keep the data |
| Limits | None | 30 minutes of talking per space by default; you can change it or turn it off |

Both use the same code for the page (`frontend/`) and for the prompts, scoring rules and file formats (`shared/`), so an interview works the same way in both. Only the server differs.

**Why Durable Objects?** Each visitor gets one small server with its own database. It keeps the visitor's data apart from everyone else's, holds the voice call open, and finishes the scoring even if they close the page. There are no accounts: the private link is the key to a space, so it also opens it on another device. A lost link can't be recovered.

The two don't share data: what you do locally isn't sent to your Cloudflare version, or the other way around.

The sections below set up the local version. For Cloudflare, see [Deploy your own](#deploy-your-own).

## Data Setup

Everything runs off markdown files in `data/`. Set this up first — without a resume, there's nothing to interview you on.

```
data/
  candidates/{your-name}/
    resume.md              ← your resume (required)
  interviewers/
    recruiter.md           ← included: background, motivation, practical fit
    hiring-manager.md      ← included: whether you can do this job
    job-skills.md          ← included: knowledge and problem solving in your field
    final-round.md         ← included: judgment, working with others
    your-interviewer.md    ← your own (optional, ignored by git)
  positions/
    your-target-role.md    ← job description (optional, tailors questions)
```

**To get started:** open the app and choose **Add your resume** on the setup screen: paste it, upload a file, or use the sample. Your LLM turns a PDF, Word file, photo or almost any other format into markdown, without your name and contact details, for you to check before saving. You can add saved positions there too. Or create the files yourself, as `data/candidates/{your-name}/resume.md`. Plain markdown, no special format required.

Positions are optional — add one to get role-specific questions. In the app, give a link to the job ad: your LLM keeps the part that matters in an interview and leaves out benefits and legal text, for you to check before saving. Some sites, such as Indeed, can't be read, so paste the text instead. The link is saved with the position (`url` at the top of its file), so you can open the original ad later. You can also add a markdown file with the job description yourself. How links were tested: [`docs/job-link.md`](docs/job-link.md).

**Add your own interviewer** to prepare for a specific person or round, as `data/interviewers/{name}.md`:

```markdown
---
name: Dana Reyes
title: Staff Engineer
based_on: job-skills
---
Runs the platform team. This round is about incidents and on-call.

## Evaluation Criteria
- Stays calm and explains what they checked first
```

Every fact at the top is optional. `based_on` names one of the four included interviewers, whose text comes first. Each session is graded on the interviewer's `Evaluation Criteria`: every line under that heading is one point. Your own list replaces the included one; without one, the included list is used. The rest of your text only decides which points matter most and how strictly they are judged. Write only what you know about the person, because the file is sent to the model.

## Prerequisites

- [Bun](https://bun.sh) (v1.0+)
- A **Deepgram** API key with **Member** role (not just API-only — Member role is required for streaming STT)
  - New accounts get **$200 in free credits** at [deepgram.com](https://deepgram.com)
- For the prep/analysis agent, one of:
  - a **Claude subscription** (personal use, via the Claude Agent SDK): run `claude setup-token`
  - an API key for OpenRouter or any LangChain-supported provider (Anthropic, OpenAI, Google, …)

## Setup

```bash
git clone https://github.com/romanlv/voice-interview-coach.git
cd voice-interview-coach

# Install dependencies
bun install
cd backend && bun install && cd ..
cd frontend && bun install && cd ..
cd cloudflare && bun install && cd ..   # for the online version and `bun run check`

# Configure environment
cp backend/.env.example backend/.env
# Edit backend/.env:
#   DEEPGRAM_API_KEY=your-key-here
#   LLM_MODEL=claude-code:claude-opus-5-5     # "<provider>:<model>"
#   CLAUDE_CODE_OAUTH_TOKEN=...               # from `claude setup-token`
```

### Choosing the LLM

Set `LLM_MODEL` in `backend/.env` to `<provider>:<model>`, for example `claude-code:claude-opus-5-5` (your Claude subscription), `openrouter:deepseek/deepseek-v4.1-flash-1214` (cheap, and what the live demo uses) or any provider LangChain supports, such as `openai:gpt-5.5`. Add that provider's key to the same file; [`backend/.env.example`](backend/.env.example) lists the keys and optional settings.

## Evals

`bun run eval` (in `backend/`) runs the real prompt, summary and profile-update paths end to end against a scratch copy of the data, checks each output, and has a judge model grade the reasoning against a rubric. It never writes to `data/`; each run's copy and outputs stay in a `coach-eval-*` folder under `$TMPDIR` (delete it after a `--data real` run if you don't want your data lying around). It exits non-zero if any check fails.

```bash
bun run eval                                  # everything, on the synthetic fixture candidate
bun run eval prompt --mode practice           # one step
bun run eval grading notes                    # interviewers' criteria, and the notes over six sessions
bun run eval --data real --candidate roman    # your own data (copied, not modified)
bun run eval --model openai:gpt-5.5 --no-judge
```

`bun run compare` runs the eval on two models with the same input. It shows how often each passes every check, how long each step takes, and what differs in their reasoning, with suggested prompt fixes. The judge isn't told which model wrote which answer in that last part.

```bash
bun run compare                               # LLM_MODEL against the default Claude model, 3 runs each
bun run compare summary --runs 1              # one step, quickest
bun run compare --baseline claude-code:claude-opus-5-6 --effort high
```

## Running

```bash
bun start   # backend + frontend together
```

Or separately:

```bash
# Terminal 1 — backend (port 8082)
cd backend && bun run dev

# Terminal 2 — frontend (port 8080)
cd frontend && bun run dev
```

Open [http://localhost:8080](http://localhost:8080) in your browser. Grant microphone access, pick a position and an interviewer, and choose **Interview** (scored at the end) or **Practice** (tips as you go).

Both servers accept connections only from this computer, because there is no login. `HOST=0.0.0.0 bun start` opens them to your network: anyone on it can then read and change your files.

`bun run check` runs lint, format check, typecheck and tests for all parts.

## Deploy your own

The online version is one Cloudflare Worker. Each visitor gets their own Durable Object with a SQLite database, which holds their resume, sessions and notes, and passes the voice call on to Deepgram, so your keys never reach the browser. You need a Cloudflare account, a Deepgram key and an OpenRouter key.

Try it on your computer first, with both keys in `cloudflare/.dev.vars` (ignored by git):

```bash
cd cloudflare
bun run dev   # http://localhost:8791, with Cloudflare's test keys for the bot check
```

To put it online:

1. Create a [Turnstile](https://developers.cloudflare.com/turnstile/) widget for your domain. It keeps bots from creating spaces.
2. In `cloudflare/wrangler.jsonc`, set `CONTACT` to your own address or link, and check the limits. `0` or `false` turns one off.
3. Put `DEEPGRAM_API_KEY`, `OPENROUTER_API_KEY` and `TURNSTILE_SECRET_KEY` in a file outside the repo, and deploy. The domain must be in your Cloudflare account:

```bash
npx wrangler deploy --secrets-file ~/interview-coach.env --domain coach.example.com --var TURNSTILE_SITE_KEY:your-site-key
```

Later deployments keep the secrets, so leave out `--secrets-file`, but repeat the other options.

### Deploy from GitHub

`.github/workflows/ci.yml` runs `bun run check` on every pull request and on every push to `main`. After a push to `main` it can also deploy; **Run workflow** on the Actions page does the same by hand. Without the settings below it only checks.

Deploy once from your computer first, as above: that creates the Worker, its domain and its secrets, and the workflow leaves the domain and the secrets as they are. Then add these on GitHub, under **Settings > Secrets and variables > Actions**:

| Kind | Name | Value |
| --- | --- | --- |
| Variable | `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare account ID |
| Variable | `DEPLOY_DOMAIN` | The domain, such as `coach.example.com`; used to check that the site answers |
| Variable | `TURNSTILE_SITE_KEY` | The site key of your Turnstile widget, which is public |
| Secret | `CLOUDFLARE_API_TOKEN` | An account API token with the Workers role **Editor**, only for this Worker |

The Deepgram, OpenRouter and Turnstile secret keys stay in Cloudflare; don't add them to GitHub.

**Costs:** you pay for every visitor. The voice call is most of it, at about $0.075 a minute in December 2026, so 30 minutes cost about $2.25; preparing and scoring an interview costs well under a cent. The limits are per space, and nothing limits the whole site, so use a prepaid Deepgram balance without auto top-up and a spending limit on the OpenRouter key. `ALLOW_NEW_SPACES: false` closes the site to new visitors.

## Stack

| Layer    | Tech                                  |
| -------- | ------------------------------------- |
| Runtime  | Bun + TypeScript; Cloudflare Workers online |
| Voice    | Deepgram Voice Agent: Flux STT, Gemini Flash replies, Aura-2 TTS |
| Prep LLM | Configurable: Claude Agent SDK, OpenRouter or any LangChain provider |
| Frontend | Vite + React + Tailwind               |
| Storage  | Markdown files on disk; SQLite in Durable Objects online |

## License

MIT
