# Data design

**Status: agreed with Roman on 2026-12-25.** It adds to [durable-objects-plan.md](durable-objects-plan.md), which has no storage details.

## Intent
- **Local data stays in files** you can open, edit and back up. No local database.
- **Same content online.** Cloudflare stores the same text and fields in SQLite, and the code that reads them lives in `shared/`.
- **Interviewers can be generic or a specific person** you are preparing for.
- **The coach's notes stay short and get more accurate with practice.** One odd word in one session must not steer the next ten.

## One format
Every file is Markdown. It can start with a small block of facts the app uses; the text below is for the model and for you.
- Only flat `key: value` lines, as transcripts already have, so no YAML library is needed.
- Every key is optional. A file without the block still works, and its file name is its title.
- The app ignores keys it doesn't know, and never removes them.

## Interviewers
**Generic** ones are the four that come with the app. **Specific** ones build on a generic one and add only what is different:

```markdown
---
name: Dana Reyes
based_on: job-skills
title: Staff Engineer
company: Example Corp
position: platform-engineer
---
Runs the platform team. The recruiter said this round is about incidents and on-call.
Likely to ask: a migration that went wrong.
```

- The model gets the generic text first, then this file, so improving `job-skills.md` improves every interviewer based on it.
- `position` preselects the saved job. You can still change it.
- **`name` is optional** and is the person's name. `title` is the role, such as "Hiring manager". Setup shows both, or only the title when there is no name; with neither, it shows the file name.
- The name belongs in `name`, not in the text. Without one, the interviewer goes by the role and doesn't make up a name.
- Generic files get `title` and `focus`, the one line the setup screen shows. They never have a `name`: names are only for the interviewers a user adds to prepare for a specific interview. So `hiring-manager.md` loses `name: Bo`.
- Any interviewer file can have an optional `voice`: one of the names in `shared/voices.ts`, ignored if unknown. It is never sent to the model that writes the prompt.
- The model uses only what the file says about a person and never invents details, because this may be a real person.
- **Privacy:** `data/interviewers/` is in git today, so a real person's file could be committed by accident. Ignore everything there except the four generic files.

### Grading
Each session is graded **from that interviewer's point of view**, and the interviewer file says how.
- **The file's `## Evaluation Criteria` section is the setting.** It is plain text, so you can change it without touching code.
- The scoring prompt says: judge as this interviewer, by these criteria, for this job.
- **One list counts, and it is the one on screen.** A specific interviewer without a criteria section uses the list of the one it is based on. With its own section, that list **replaces** the other. (Before 2026-12-26 the two were added together.)
- **The list is edited in the app**, as its own part of the interviewer form and not as a heading inside the description. The form starts with the list of the chosen kind. The section is saved only when the list was changed, and "Use the default list" removes it.
- **How the list is read:** every line under the heading is a point, with or without a bullet, and an empty section counts as no section. Scoring and screens use the same function in `shared/`. The order of the points means nothing. The form allows 10 points of 200 characters.
- **The description** still guides the questions, and which points on the list matter most and how strictly they are judged. It adds no criteria.
- **Built-in interviewers stay read-only.** "Make your own version" opens the form for a new interviewer based on that one, with its list ready to change.
- **No criteria section:** the model judges by what the file says the interviewer cares about. All built-in ones have a list.
- **The meaning of 1-10 is the same for everyone** and lives in the shared scoring prompt: how well the answers met this interviewer's criteria. Criteria the interview never reached don't lower the score.
- The feedback names the criteria behind the main strengths and weaknesses, so the score can be understood.

## Jobs and resume
- **Job:** optional `title`, `company` and `status`, then the description.
- **Status** is `active` or `archived`. No status means active, so existing files need no change.
- **Archived** jobs leave the setup screen but stay in My files, where you can make them active again. Past sessions and the coach's notes don't change.
- **Specific interviewers** linked to an archived job are hidden from setup with it. One without a job can have its own `status`.
- **Resume:** plain text, no change.

## Sessions: the permanent record
- Still `<date-time>.md` for the transcript and `<date-time>.json` for the feedback. Neither is rewritten later, except to fill in feedback.
- **Always save the job text in the transcript**, not only when it was pasted. Then scoring can see it, which it can't today for a saved job, and later edits don't change old sessions.
- **Scoring uses the interviewer's current text**, not a copy. It normally runs right after the call, so the two rarely differ.
- **Save statuses**, with the same words locally and online, so "failed" no longer looks like "no feedback":

| | Values |
|---|---|
| Session | `live`, `ended` (online only; a local session is saved when it ends) |
| End reason | `user`, `time`, `dropped`, as today |
| Score | `scoring`, `done`, `failed` |
| Notes | empty until the score is done, then `updating`, `done`, `failed` |

Locally the last two are in the `.json`. One without a status is from before this change and counts as done. If the local server restarts mid-way, a leftover `scoring` or `updating` counts as failed.

## Coach's notes: current abilities
The sessions are the memory. The notes are a short summary of **what the candidate can do now**, not a history of what once happened.

- **The model manages them.** It decides what to keep, change or drop, and still writes `profile.md` as Markdown. The app doesn't check individual points.
- **Enough context:** each update gets the new transcript, the current notes, and the dated feedback from the last 10 sessions. Today it gets only the first two, so it can't see a trend.
- **The prompt asks for:**
  - Describe current ability, and give recent sessions the most weight.
  - Remove a weakness once recent sessions show it is handled. Don't keep it as history.
  - Don't build the notes around one remark from one session.
  - Leave out remarks that only matter for one company or interviewer; they stay in that session.
  - Keep it short: up to 3 things to practice next, and about 5 points per list.
- **No history table.** The app shows past sessions and scores from the sessions themselves.
- **One backup:** the app keeps the previous version as `.profile.previous.md`. An incomplete answer never replaces the notes, as today.

Preparing for a specific person again also uses the feedback from earlier sessions with the same interviewer or job.

## Folders
```
data/
  interviewers/<name>.md         four generic in git, yours ignored
  positions/<name>.md
  candidates/<name>/
    resume.md
    profile.md                   coach's notes, written by the app
    .profile.previous.md
    sessions/<date-time>.md      transcript
    sessions/<date-time>.json    feedback and status
```

## Online: one database per visitor
One space is one person with one resume.

| Table | Holds |
|---|---|
| `space` | display name, hash of the link secret, seconds and starts used |
| `documents` | id, kind (resume, job, interviewer, notes, previous notes), name, text in the format above, including a job's status |
| `sessions` | id, name, time zone, interviewer, job title, **copy of the job text**, mode, time limit, start and end time, seconds used, voice prompt, statuses and end reason from above, attempts for the score and the notes, whether "Try again" was used, feedback |
| `lines` | session id, order, role, text; saved as they arrive |

- The voice prompt is saved before the call, so a restart doesn't lose it, and cleared once the session ends.
- **"Delete my data"** empties `documents`, `sessions` and `lines`. The `space` row stays with its usage counters, the name cleared and a new secret hash.
- Rows have their own ids, so names can use any alphabet.
- The four generic interviewers ship with the app. A visitor's own are rows in `documents`.
- **Visitors can add their own resume, jobs and interviewers.** Everything they add is private to their space: other visitors never see it, and it never joins the generic interviewers. Two more settings protect the storage, where `0` turns one off: `MAX_INTERVIEWER_CHARS` (5,000) and `MAX_SAVED_FILES` (30 jobs and interviewers per space, archived ones included). The privacy note says that visitors may store details about another person, and asks them to add only what they need.
- The readable transcript is built from `sessions` and `lines` by the same `shared/` code as locally.

## What changes in the code
1. `shared/`: one reader for the facts block (extend `parseTranscriptHeader`).
2. Interviewers: combine with `based_on`, return details instead of only names, and add them to the files API and the add and edit form.
3. Jobs: return title, company and status instead of only names, and add archive and restore. These change only the `status` line in the file.
4. Sessions: always save the job text, and save the statuses.
5. Scoring: new prompt that uses the interviewer's criteria, and criteria for `hiring-manager.md`.
6. Notes: new prompt without the history table, recent feedback as input, one backup. Update the notes in `shared/example/` to match.
7. `.gitignore`: the interviewer rule. **Do this first.**
8. Evals: the same transcript graded by two interviewers follows each one's criteria, and changing the criteria changes the feedback. Over several sessions, the notes stay short, one odd remark doesn't take over, and a weakness the candidate has fixed disappears.

**Existing data:** nothing to convert. Old files work as they are, and old notes move to the new format at the next scored session, with a backup.

## Not now
- **Scores per skill and progress charts.** Transcripts are kept, so old sessions can be scored again later.
- Resume versions, several people per online space, and looking people up online.
