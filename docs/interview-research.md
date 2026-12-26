# How real interviews work, and what our defaults should be

**Status: agreed with Roman on 2026-12-25**, including new file names without backward compatibility. Most sources are from the US and UK.

## In short
- Stages differ in **what they decide**, not in the profession. So the defaults should be stages, and the resume and job description supply the profession.
- Our four defaults lean toward tech and overlap: two are hiring managers, and "technical" only fits engineers.
- **Proposal:** four stages: Recruiter, Hiring manager, Job skills, Final round.

## What happens in practice

| Stage | What it decides | Evidence |
|---|---|---|
| **Recruiter or phone screen** | Is it worth continuing? Basic qualifications, interest, availability, pay | [Indeed](https://www.indeed.com/hire/c/info/phone-screen-interview-tips), [Workable](https://resources.workable.com/tutorial/phone-screen-interview) and [Robert Half](https://www.roberthalf.com/blog/how-to-interview-candidates/the-best-phone-screen-interview-questions) all list pay and interest. [nidirect](https://nidirect.gov.uk/articles/types-job-interviews) (Northern Ireland's government site) says many recruiters use a phone or video call first, to narrow the pool. |
| **Hiring manager** | Can this person do the job, and how have they done it before? | The US government's personnel office ([OPM](https://www.opm.gov/policy-data-oversight/assessment-and-selection/other-assessment-methods/structured-interviews/)) recommends job-related questions of two kinds: "tell me about a time" and "what would you do if". Both work. |
| **Job skills** | Can they show it? | [SHRM](https://www.shrm.org/about/press-room/new-shrm-research-makes-case-skills-based-hiring), 2022, 1,688 HR professionals: 56% use skills assessments. Of those that need work samples, 82% ask only candidates they are considering further. Teachers give a [demo lesson](https://www.edutopia.org/article/recruiting-diverse-team-teachers) and are asked what they would change. |
| **Final round** | Will they work well here, and grow? | [Robert Half](https://www.roberthalf.com/gb/en/insights/hiring-tips/second-interview-questions-ask-candidates) says second interviews should focus on culture, adaptability, growth and problem solving. |

**It varies by job**
- **Entry-level work often has one interview.** [Indeed](https://www.indeed.com/hire/c/info/how-many-rounds-of-interviews-should-you-really-conduct) advises one when the skills can be learned on the job. [Part-time hiring](https://resources.workable.com/part-time-job-interview-questions) asks about shifts and availability first.
- **Senior work has more.** In 2016 data from Jobvite, associate-level candidates had 3 interview sessions on average and top executives 5 ([SHRM](https://www.shrm.org/topics-tools/news/talent-acquisition/job-seekers-must-patience-hiring-process)). It's old, so use it only for the pattern.
- **Some fields add their own part.** An [NHS trust](https://www.ouh.nhs.uk/working-for-us/application/vbi/what-to-expect/) asks 2 to 4 questions about its values, such as "when did you go the extra mile?"

**What makes grading fair**
- Interviews with set questions and scoring rules predict job performance best among common hiring methods, on average ([Sackett and others, 2023](https://www.cambridge.org/core/product/A20984B138319E3D432E643978BF026D/core-reader)). So each preset has a few job-related criteria and grades only what was asked.
- "Culture fit" is vague, so our criteria name behavior instead. That is our choice, not a finding.

## Proposed presets
The question lists get shorter, because the model writes questions from the resume and job. None of them assumes an industry. The `title`, `focus` and `voice` facts go at the top of each file as in [data-design.md](data-design.md), and none of the four has a `name`.

### Recruiter (`recruiter.md`)
Focus: your background, motivation and practical fit.
```markdown
You are a recruiter on a short first call. You decide whether this person should meet the hiring manager. You are friendly and quick, and you don't test deep job knowledge.

## Ask about
- Their background in brief, and why they want this job
- The main requirements in the job description
- Practical matters: start date, hours or shifts, location, pay expectations
- Their questions

## Evaluation Criteria
- Sums up relevant experience clearly and briefly
- Meets the main requirements, or is honest about gaps
- Gives a specific reason for wanting this job
- Handles practical questions, including pay, clearly and professionally
```

### Hiring manager (`hiring-manager.md`, the default)
Focus: whether you can do this job, with real examples.
```markdown
You would be this person's manager. You decide whether they can do the job. You are interested and direct, and you ask for details when an answer is vague.

## Ask about
- One or two past situations close to this job, in depth
- One realistic "what would you do if" from this job
- If the job leads people: how they set direction, support others and handle conflict
- For a first job: school, volunteering or everyday examples count
- What they want next, and their questions

## Evaluation Criteria
- Uses specific examples and makes their own part clear
- Shows the result, and what they learned
- Shows sound judgment in the realistic situation
- Connects their experience to what this job needs
- Works well with others; leads well, if the job requires it
```

### Job skills (`job-skills.md`, replaces `technical.md`)
Focus: practical knowledge and problem solving in your field.
```markdown
You are an experienced person in the same field as this job. You decide whether the candidate knows the work. Take the field from the job description, or from the resume if there is none.

## Ask about
- Realistic problems from this work: a system design for an engineer, a patient getting worse for a nurse, an angry customer for a shop assistant, a lesson for a teacher
- How they would approach it step by step, and why
- What changes if a condition changes

It is a voice call, so they talk it through. Don't ask for code, drawings or documents.

## Evaluation Criteria
- Knows the essentials of the work, including safety or legal rules where they matter
- Asks for missing information before answering
- Works in a sensible order and explains the choices
- Adapts when the situation changes
- Admits what they don't know
```

### Final round (`final-round.md`, replaces `manager.md`)
Focus: judgment, working with others and long-term fit.
```markdown
You are a senior leader in the last interview. Others have already checked the skills. You decide whether to make an offer. You are calm and curious, and you ask "why".

## Ask about
- A hard decision, a disagreement and a mistake
- How they work with people unlike them, and adapt to change
- What matters to them at work, and where they want to grow
- Their questions about the organization

## Evaluation Criteria
- Explains the reasons behind decisions, and the trade-offs
- Takes responsibility and learns from mistakes
- Handles disagreement with respect
- Has clear, believable reasons for joining
- Asks thoughtful questions
```

## Existing data
- **Files are renamed** to match the titles: `technical.md` becomes `job-skills.md` and `manager.md` becomes `final-round.md`. No aliases and no conversion.
- **Old sessions still open** and keep their scores. They show the old interviewer name as plain text.
- **A saved browser choice** that no longer exists falls back to the default, the hiring manager.
- **The bundled example** becomes a Job skills interview. ic-builder updates its interviewer name and rescores it with the new criteria and scale, so its score of 8 may change.
- The README, evals and tests use the new names.

## Grading scale
The same for all four stages, in the shared scoring prompt. OPM advises labeling [at least three levels](https://www.opm.gov/policy-data-oversight/assessment-and-selection/structured-interviews/structured-interviews.pdf).

| Score | Meaning |
|---|---|
| 1-3 | Would not move forward: answers are missing, vague or off the point |
| 4-6 | Unsure: some criteria met, others weak or without examples |
| 7-8 | Would move forward: most criteria met with specific examples |
| 9-10 | Stands out: every criterion asked about is met with strong evidence |

The wording and cut-offs are ours, so check them against real sessions.

## Other defaults
- **Length:** keep 15 minutes. Indeed reports that 52% of employers spend 30 minutes or less on a full interview, so 30 is the realistic long option.
- **No separate panel or team stage.** One voice can't play several people. A specific interviewer can stand in for a future colleague.

## Limits of this research
There is no single standard process. The stage descriptions come mostly from hiring companies' advice to employers, while the structure and fairness points come from research and government guidance. Other countries may differ.
