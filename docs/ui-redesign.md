# UI redesign brief: AI Interview Coach

This brief stands on its own, so you don't need the code to design from it. It says what each screen must do. Layout and visual style are open unless listed under "Keep".

## Status
Roman approved variant A ("Modeled on Airbnb"). The local version and the online-only screens are built in `frontend/src`; the page asks the server which version it is. Where this section and the rest of the brief differ, this section wins.

- **Three tabs:** Positions, Feedback and Files. They are at the bottom on a phone and in the header on a computer, and hidden in calls and, on a phone, while a form is open. Everything is 1 to 3 taps away.
- **Positions** is the first screen. "Up next" starts the next interview directly, with **Interview** (scored at the end) or **Practice** (tips as you go). Below it is a row per position.
- **A position has its own page:** what to work on next, its interviewers with their last score, length, voice, orb, past feedback, the job description and archiving. The same two buttons start the call, so there is no mode to pick first. Practicing without a position uses the same page.
- **Pasting a job description** always saves a position. There is no one-off description any more.
- **An orb always means an interviewer.** A position has its company's first letter, or its title's, on a color of its own that never changes. "Up next" and the call are about the interviewer, so they show the orb, on the position's color.
- **Every interviewer has a voice, and the orb follows the voice.** Both can be changed. Where you choose a voice before a call, each has a button to hear a short clip of it; there are none during a call. `backend/voice-samples.ts` makes the clips. During a call the voice changes from the next thing they say.
- **Dark version:** yes. Light is the default, with Dark and Match device in the menu under your name.
- **Feedback** has the coach's notes and every session, which can be filtered by position.
- **A session** shows its score and title, then Feedback or Transcript as a switch on the page, and "Interview again" and "Practice again".
- **Menus** are a small list under their button on a computer and open from the bottom on a phone.
- **Files** lists the resume, every job description and every interviewer, one tap from each.
- **The menu under your name** has what isn't a file: profiles, appearance, captions in calls and, online, the private link and privacy. Appearance and captions take one line each, and changing them leaves the menu open. It is in the header on a computer and at the top of each tab on a phone.
- **Editing and adding happen on a page with nothing else on it, not in a dialog.** A resume, job description or interviewer turns into editable text in the same place. Adding a position, interviewer or profile has a page of its own, and Back returns to where it was opened. Leaving with unsaved text keeps it until the app is closed; Cancel asks before discarding it.
- **The interviewer decides the questions and the score.** See "Editable scoring" below.
- **Too short to score:** such a session keeps its transcript, but has no score and doesn't count as having tried that interviewer.
- **Online lengths** are 5, 10, 15, 20 and 30 minutes or a typed number, and the length can't change during a call. The minutes left are shown where a call starts; a call that asks for more is cut to them.
- **Private link and privacy** are pages in the menu under your name, online only. Deleting the data is on the privacy page.
- **Not built:** the QR code for the private link, because it needs a new dependency, and the link to the source code. On a phone, share or copy the link instead.
- **Font:** Figtree, served by the app itself. Colors, shadows and tints are named values in `frontend/src/index.css`.

## Editable scoring (built 2026-12-26)
What an interviewer scores on can be seen and changed. The data rule is in `docs/data-design.md`, Grading: one list counts, and it is the one on screen.

**In the form for an interviewer**, in this order: name, title, company, kind of interview, position, voice, You're scored on, Description.
- **You're scored on** starts with the list of the chosen kind. Before a kind is chosen it says "Choose the kind of interview to see its list."
- Each point is a line of editable text with a remove button. "Add a point" is below the last one. Enter adds a point below, and Backspace in an empty point removes it. There is no reordering, because the order means nothing.
- Under the heading, one line says whose list it is: "Default list for Hiring manager", or "Your list" with a "Use the default list" button. After using that button, "Undo" is there until the next change. A list edited back to the default counts as the default.
- **Changing the kind:** a default list changes with it. Your own list stays, and the button then names the new kind: "Use the default list for Recruiter".
- **Empty list:** the form says "With no points, the default list for Hiring manager is used." After saving, the default list is shown. Empty points are dropped.
- **Limits:** 10 points of 200 characters. A file that already has more keeps them, but none can be added. Online, the list counts toward the length limit of the interviewer's file.
- Below the list, once: "The 1–10 scale is the same for every interviewer. Points the interview doesn't reach don't lower your score."
- **Description** hint: "What they ask about, which points matter most to them, and how strict they are. If this is a real person, write only what you need."
- A description with an "Evaluation Criteria" heading, typed or uploaded, has that section moved to the list when the field is left, with a line saying so. There is never a second list hidden in the text.

**On the position page and an interviewer's own page**
- The panel shows the description, then You're scored on, with the same "Default list for …" or "Your list" line and the scale line. The note that the description wins goes away.
- People you added have Edit. Built-in interviewers have **Make your own version** in the same place.
- An older file with no kind and no list says "No list. They score by what their description says they care about."

**Make your own version** opens the page for a new interviewer, titled "Your version of Recruiter". The kind, title and voice are filled in, and the list is ready to change. From a position page that position is filled in too, and saving returns there with the new interviewer chosen. The name and description are empty: the built-in one's questions still apply through its kind. A card with no name and the same title as a built-in one says "Your version", so the two can be told apart.

The list is read and written by `shared/criteria.ts`, which the scoring uses too.

## The product
You practice a job interview by talking to an AI interviewer. It reads your resume, holds a spoken interview of 5 to 30 minutes, then scores you and remembers what to work on next time.

**Who it's for**
- **Someone practicing:** adds a resume on a computer, then mostly practices on a phone, hands-free. This matters most.
- **A recruiter or engineer looking at a portfolio project:** has two minutes and probably won't talk to it. They should understand it and see a real result without signing up or using a microphone.
- **The owner, running it locally:** switches between several saved profiles.

## Goals
1. Phone first: every screen works at 375 px wide and with one hand.
2. A first-time visitor can start an interview with a resume and one button; everything else has a good default.
3. During the call, it's clear at a glance whose turn it is and how much time is left.
4. Waiting never looks broken.
5. Every screen feels calm. If in doubt, leave it out.

## Look and feel
The current look is dark, heavy and busy. **Don't start from it.**
- **Light by default:** a bright background, dark text and one accent color. A dark version is an option in the appearance menu.
- **Mood:** calm, warm and encouraging, like a good coach. Interviews are stressful, so the app shouldn't add to it. Not a developer tool or a dashboard.
- **One main action per screen.** Everything else is visibly quieter or one tap away.
- **Space and type size do the grouping.** Avoid boxes inside boxes, borders around everything, and rows of small links or icons.
- **Few colors:** the accent for the main action, and color with a meaning only where it helps, such as an error. Strengths, needs work and next steps don't each need their own colored panel.
- **Little text:** short labels, and help only where someone could get stuck.

## Keep
- The animated orb that reacts to both voices. It is the product's identity. It was drawn for a black background, so give it colors that work on a light one.
- Three call states with their own look: **Listening**, **Thinking**, **Speaking**. Don't rely on color alone.
- The light humor in the loading messages ("Brewing coffee for your interviewer...").

## Two versions of the app
The same screens run in two modes. Design the online one first, then show what differs.

- **Online demo:** one private space per visitor, a private link, 30 minutes in total, privacy note, bot check.
- States and features marked (online) or (local) belong to that version only. Everything else is in both.
- **Local:** a profile picker with every saved profile, and a way to add one. With no profiles yet, the first screen is Add resume. No Welcome screen, link, limits, privacy note or bot check.

## Screens

### 1. Welcome (online, first visit)
- One sentence on what it does.
- Main action: **Use my resume**. Second action: **See an example**.
- Small print: free demo, 30 minutes of talking, no sign-up. Links to the privacy note and the source code.

### 2. Add resume
- A name for the profile, then the resume: paste text, upload a `.md` or `.txt` file, or use a sample. PDF and Word aren't supported, so say "copy and paste the text".
- Privacy note (online), short: what is stored, that OpenRouter and Deepgram process it, that the site owner could technically read it, and how to have it deleted. It also asks people to add only what they need about another person, such as an interviewer.
- Online, leave room for a bot check of about 300 x 65 px before saving a new resume.
- States: empty, filled, saving, too long, wrong file type, name already used, name not allowed (local: letters A-Z, numbers, spaces, dots and dashes only), bot check failed (online), save failed (the text must stay).
- The same form edits a saved resume, and adds or edits a job description. Then the name is the job title. Canceling with unsaved text asks first.
- **Specific interviewers** use the same kind of form to add and edit a real person. It must ask which of the four built-in interviewers they build on. Name, title, company and linked job are all optional, and the text is what you know about them.
- Online, visitors can add their own jobs and interviewers, private to their space, up to 30 saved files.

### 3. Save your link (online, right after the resume is saved)
- The private link, a **copy** button, and a **QR code** to continue on a phone.
- Two warnings in plain words: anyone with this link can open your space, and a lost link can't be recovered.
- Must be easy to find again later from the setup screen.

### 4. Setup
- **Always visible:** whose resume it is (with edit), interviewer, length, and **Start interview**.
- **Can be tucked away:** job description (none, saved, or pasted), mode, voice.
- A job stays optional: there must be a clear way to practice without one.
- Archived jobs, and the specific interviewers linked to them, don't appear here.
- Interviewer: one of four built-in ones, or a specific person you added. Hiring manager is the starting point. Show a name and title, or whichever exists. The names and focus lines come from the server, so don't write them into the screens:
  - Recruiter: Your background, motivation and practical fit.
  - Hiring manager: Whether you can do this job, with real examples.
  - Job skills: Practical knowledge and problem solving in your field.
  - Final round: Judgment, working with others and long-term fit.
- The app is for any job, so no wording may assume a technical one.
- An old session can name an interviewer that no longer exists. Show the name as plain text.
- Mode: **Interview** (realistic, no feedback during the call) or **Practice** (coaching after each answer).
- Length: 5, 10, 15 (default) or 30 minutes, or Custom, which turns into a field for a whole number from 1 to 120. Local also has no limit. Online also has 20 minutes, and no length can be more than the minutes left: longer buttons are off, and a longer remembered length shows as the minutes left. While the typed number isn't allowed, no call starts: the field stays open with its message.
- Voice: 21 voices in two groups. Today it's one long list. Each has a name and two words, such as "Thalia: clear, confident".
- Choices are remembered, so a returning person only has to press Start.
- Links: My files, my link (online), delete my data (online).
- Before the first call, explain that the browser will ask for the microphone.
- States: loading, minutes left (online), no minutes left (online), start failed with a reason.

### 5. Preparing
- The orb and rotating messages. Usually well under 90 seconds, but it can take that long, so show that it's still working and offer **Cancel**.

### 6. Interview
- The orb, the current state, time left, and **End interview**, which needs protection from accidental taps.
- Transcript: hidden by default and easy to open, also on a phone. Show app events such as a silence nudge as quiet notes, not raw codes like `[silence-nudge]`.
- Add or remove 5 minutes (local). With no limit (local), show time passed instead of time left.
- The interviewer always speaks first, then waits. Make it obvious when it's the person's turn, and that their voice is being picked up.
- **Captions** are off by default, as in a real interview. When on, they show under a smaller orb, one sentence at a time as the interviewer says it. While the person answers, the question stays, and their own last sentence shows below it once they finish. The area has a fixed height, so nothing moves; a long sentence is shown in parts, and one that still doesn't fit ends in "…". A question too long to stay in full above the answer loses its start instead, because what is asked usually comes last. Screen readers don't announce them over the voice. The CC button by the time turns them on and off, and so does the menu under your name.
- With captions off, only the orb, the state, the time and End are visible.
- Today's status panel repeats most of this information. Merge it or remove it.
- States: listening, thinking, speaking, last minutes, voice service problem, connection lost, microphone cut off.
- On a phone the screen stays awake by itself, so no control is needed.

### 7. Results
- Score out of 10, a one or two sentence summary, strengths, needs work, next steps.
- Order: score and summary first, then the one thing to work on next. The details follow below.
- Next actions: **Practice again** (same settings, one tap), read the transcript, open My files.
- States: scoring (usually under a minute, but up to a few; online, the visitor may leave and come back), done, scoring failed, call interrupted ("we saved what you said so far").
- When scoring fails, say the transcript is saved. Online there is one **Try again**; after that, and locally, only the message.

### 8. My files
- A list of: resume, job descriptions, specific interviewers, coach's notes, and past sessions with date, interviewer and score. Locally, pick a profile first.
- **Keep the list quiet.** A first prototype of this screen felt busy: too many groups, second lines and buttons at once. Show the coach's notes and recent sessions first. Older sessions, the resume, job descriptions and interviewers can be a step away.
- Jobs are active or archived, and can be archived and restored here. Past sessions stay.
- Opening one shows formatted text. **Copy** and **download** can sit in a small menu. The resume, job descriptions and specific interviewers can be edited; the rest is read-only.
- A session opens on its feedback, with the transcript one tap away. The transcript shows who spoke, and long ones must stay easy to read.
- The coach's notes have: what to practice next, strong areas, needs work, not yet assessed, and patterns. "Practice next" comes first. They have no history table: past sessions and scores come from the sessions themselves.
- Phone: the list and the open file are separate views. Computer: side by side.
- States: loading, no sessions yet, coach's notes being updated, notes update failed (the old notes stay), session still being scored, an older session with a transcript but no saved feedback, couldn't load.
### 9. See an example (online)
- A finished session from a made-up person, using the Results and My files designs, clearly marked as an example.
- Always shows a way to **Use my resume**.

### 10. Messages
- Your 30 minutes are used up, or all 10 interview starts are used (files stay available). (online)
- You've reached the limit of 30 saved files. (online)
- This copy is closed to new visitors. (online)
- Another call is already running in this space, perhaps on your other device. (online)
- The demo is out of credit (offer the example instead). (online)
- Microphone blocked, not found, or in use by another app.
- The voice service or the server can't be reached.
- Leaving or reloading the page during a call: a warning.
- This link doesn't work. (online)
- Opening a link when this device already has a space: "Switch to this space?", with a chance to copy the current link first. (online)
- Delete my data: a confirmation that says it can't be undone, doesn't reset the minutes, and stops the old link from working. Afterwards, show that it's done and offer to start again. (online)

## Content to design with
Use realistic text, not placeholder text. This person is made up.
- **Person:** Alex Rivera, web developer at an online store. **Job:** Web Developer at Juniper Books. **Interviewer:** Hiring manager. The full example is in `shared/example/`.
- **Score:** 7/10. "You gave clear, specific examples with real results and a sensible plan for the slow-phone situation."
- **Strengths:** "Shows the result and what you learned: abandoned carts fell from about 70% to 61%."
- **Needs work:** "You would wait until a fix is fully done before going back to support."
- **Next steps:** "Rehearse an early update: what you know so far, what you're checking, and when you'll come back with more."
- **App event in the transcript:** "You went quiet, so the interviewer checked in."
- **Interviewer line:** "You reworked the checkout at Maple & Main. How did that go?"
- Also try a very long answer, a long job title, and 20 past sessions.

## Accessibility
- Readable contrast, visible keyboard focus, touch targets of at least 44 px, and labels on icon-only buttons.
- A calmer orb for people who turn on reduced motion.
- State changes and errors are announced to screen readers.

## Technical limits
- React, Tailwind CSS 4, shadcn/ui with Radix, and lucide icons. Designs that use these are the quickest to build.
- The orb is drawn on a canvas in code and can be resized and recolored.
- Web app only, no native app.

## Not part of this redesign
Accounts or sign-in, payments, an admin screen, PDF upload, zip download, resetting a link, a marketing site.

## What to deliver
1. The phone flow first: Welcome → Add resume → Save your link → Setup → Interview → Results.
2. The same screens on a computer, then My files and the example.
3. The states listed for each screen, and the messages.
4. Colors, type sizes, spacing, corner radius and the orb's colors as named values, so they can become Tailwind theme settings. Use shadcn's color names (`background`, `foreground`, `card`, `primary`, `muted`, `border`, `destructive`) where they fit.
5. The font, which must be free to use on the web.

## Prompt to start with in Claude Design
> Read the attached brief. Start at 375 px wide with four screens: Setup, Interview (listening, thinking and speaking), Results and My files. Show me three clearly different visual directions for those screens before designing the rest. All three are light, calm and uncluttered, with one main action per screen. They should differ in color, type and layout, not just in accent color. Use the sample content from the brief.
