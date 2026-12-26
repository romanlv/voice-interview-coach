# AI Voice Interview Coach

A voice-based AI interview coach that conducts realistic mock interviews using your resume, gives real-time feedback, and helps you practice for the real thing. Talk to it like a real interviewer — it listens, responds, and coaches you on the spot.

## How It Works

- Pick an **interviewer persona** (recruiter, hiring manager, job skills, final round, or one of your own) and optionally a **target position**
- Before each session, an LLM agent reads your resume, profile and past sessions and writes the voice agent's prompt
- The live interview runs on the Deepgram Voice Agent API: Flux speech-to-text, a fast LLM for replies, Aura-2 speech
- After each session, the agent scores it and updates your profile; each transcript is saved as a markdown file, with its score and feedback next to it as `.json`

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

**To get started:** open the app and choose **Add your resume** on the setup screen: paste it, upload a `.md` or `.txt` file, or use the sample. You can add saved positions there too. Or create the files yourself, as `data/candidates/{your-name}/resume.md`. Plain markdown, no special format required.

Positions are optional — add a markdown file with the job description and requirements to get role-specific questions.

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
git clone <repo-url>
cd voice-interview-coach

# Install dependencies
bun install
cd backend && bun install && cd ..
cd frontend && bun install && cd ..

# Configure environment
cp backend/.env.example backend/.env
# Edit backend/.env:
#   DEEPGRAM_API_KEY=your-key-here
#   LLM_MODEL=claude-code:claude-opus-5-5     # "<provider>:<model>"
#   CLAUDE_CODE_OAUTH_TOKEN=...               # from `claude setup-token`
```

### Choosing the LLM

`LLM_MODEL` is `<provider>:<model>`; `LLM_EFFORT` is `low`, `medium` or `high`; unset uses the provider's default and sends no reasoning params, for models that don't support them.

| `LLM_MODEL`                     | Runs through              | Credential                                       |
| ------------------------------- | ------------------------- | ------------------------------------------------ |
| `claude-code:claude-opus-5-5`   | Claude Agent SDK          | `CLAUDE_CODE_OAUTH_TOKEN` (subscription) or `ANTHROPIC_API_KEY` |
| `anthropic:claude-opus-5-5`     | LangChain + deepagents    | `ANTHROPIC_API_KEY`                              |
| `openai:gpt-5.5`                | LangChain + deepagents    | `OPENAI_API_KEY` (`bun add @langchain/openai`)   |
| `google-genai:gemini-3.5-flash` | LangChain + deepagents    | `GOOGLE_API_KEY` (`bun add @langchain/google-genai`) |
| `openrouter:deepseek/deepseek-v4.1-flash-1214` | OpenRouter API | `OPENROUTER_API_KEY`                      |

Any provider LangChain's `initChatModel` supports works the same way. The Claude Agent SDK and LangChain runners give the agent the same read-only view of `data/`; the app writes files itself.

OpenRouter models get one request with the resume, profile and latest session, and no file tools, so they can't look up older sessions. Optional settings: `MAX_OUTPUT_TOKENS` (default 16000, `0` = no limit), `OPENROUTER_ZDR` (default `true`: only hosts that don't keep or train on your data) and `OPENROUTER_SORT` (`price`, `throughput` or `latency`).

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

Open [http://localhost:8080](http://localhost:8080) in your browser. Grant microphone access, pick your interviewer and position, and hit Connect.

Both servers accept connections only from this computer, because there is no login. `HOST=0.0.0.0 bun start` opens them to your network: anyone on it can then read and change your files.

`bun run check` runs lint, format check, typecheck and tests for both apps.

## Stack

| Layer    | Tech                                  |
| -------- | ------------------------------------- |
| Runtime  | Bun + TypeScript                      |
| Voice    | Deepgram Voice Agent: Flux STT, Gemini Flash replies, Aura-2 TTS |
| Prep LLM | Configurable: Claude Agent SDK, OpenRouter or any LangChain provider |
| Frontend | Vite + React + Tailwind               |
| Storage  | Markdown files on disk                |

## License

MIT
