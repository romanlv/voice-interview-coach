export const DEFAULT_VOICE = "thalia";
export const DEFAULT_DURATION_MINUTES = 15;

export const FEMININE_VOICES = [
  { value: "thalia", label: "Thalia - Clear, Confident" },
  { value: "andromeda", label: "Andromeda - Casual, Expressive" },
  { value: "helena", label: "Helena - Caring, Friendly" },
  { value: "asteria", label: "Asteria - Confident, Knowledgeable" },
  { value: "athena", label: "Athena - Calm, Professional" },
  { value: "aurora", label: "Aurora - Cheerful, Energetic" },
  { value: "harmonia", label: "Harmonia - Empathetic, Calm" },
  { value: "hera", label: "Hera - Smooth, Professional" },
  { value: "luna", label: "Luna - Friendly, Natural" },
  { value: "pandora", label: "Pandora - Smooth, British" },
  { value: "vesta", label: "Vesta - Patient, Empathetic" },
];

export const MASCULINE_VOICES = [
  { value: "apollo", label: "Apollo - Confident, Casual" },
  { value: "arcas", label: "Arcas - Natural, Smooth" },
  { value: "aries", label: "Aries - Warm, Energetic" },
  { value: "atlas", label: "Atlas - Enthusiastic, Friendly" },
  { value: "draco", label: "Draco - Warm, British" },
  { value: "hermes", label: "Hermes - Expressive, Professional" },
  { value: "jupiter", label: "Jupiter - Knowledgeable, Deep" },
  { value: "orion", label: "Orion - Calm, Polite" },
  { value: "orpheus", label: "Orpheus - Professional, Confident" },
  { value: "zeus", label: "Zeus - Deep, Trustworthy" },
];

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
