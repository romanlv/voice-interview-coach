export { DEFAULT_VOICE, FEMININE_VOICES, MASCULINE_VOICES } from "../../shared/voices.ts";

export const DEFAULT_DURATION_MINUTES = 15;

export const CONNECTING_MESSAGES = [
  "Reviewing your resume...",
  "Brewing coffee for your interviewer...",
  "Practicing firm handshakes...",
  "Googling 'what is your biggest weakness'...",
  "Ironing the interviewer's suit...",
  "Preparing thoughtful follow-up questions...",
  "Calibrating the awkward silence detector...",
  "Loading decades of interview wisdom...",
  "Warming up the microphone...",
  "Clearing the interview room...",
  "Hiding the 'we'll call you back' script...",
  "Polishing the whiteboard markers...",
  "Rehearsing nodding techniques...",
  "Stacking the motivational books...",
  "Tuning the small-talk generator...",
  "Inflating the interviewer's ego...",
  "Alphabetizing behavioral questions...",
  "Double-checking the dress code...",
  "Sharpening pencils... digitally...",
  "Queuing up the elevator music...",
];

export const ENDING_MESSAGES = [
  "Consulting the hiring committee...",
  "Crunching your performance data...",
  "Writing your recommendation letter...",
  "Tallying up the scores...",
  "Reviewing your body language... just kidding",
  "Comparing notes with the panel...",
  "Generating constructive feedback...",
  "Calculating your interview mojo...",
  "Counting how many times you said 'um'...",
  "Checking if you remembered to smile...",
  "Debating internally... it's heated...",
  "Running your answers through the vibe check...",
  "Measuring your confidence in decibels...",
  "Drafting a very diplomatic email...",
  "Asking the magic 8-ball for a second opinion...",
  "Cross-referencing with LinkedIn... just kidding",
];

/** Select values; "none" means no time limit (see useSetupForm's durationToValue) */
export const DURATION_OPTIONS = [
  { value: "5", label: "5 minutes" },
  { value: "10", label: "10 minutes" },
  { value: "15", label: "15 minutes" },
  { value: "30", label: "30 minutes" },
  { value: "45", label: "45 minutes" },
  { value: "none", label: "No limit" },
];
