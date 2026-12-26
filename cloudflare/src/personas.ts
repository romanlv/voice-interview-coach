import finalRound from "../../data/interviewers/final-round.md";
import hiringManager from "../../data/interviewers/hiring-manager.md";
import jobSkills from "../../data/interviewers/job-skills.md";
import recruiter from "../../data/interviewers/recruiter.md";

/**
 * The interviewers the online version offers. Each is named here on purpose: a private persona
 * added to data/interviewers/ must not go online by itself.
 */
export const PERSONAS = new Map([
  ["recruiter", recruiter],
  ["hiring-manager", hiringManager],
  ["job-skills", jobSkills],
  ["final-round", finalRound],
]);
