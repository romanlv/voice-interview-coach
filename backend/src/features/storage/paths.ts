import { resolve } from "node:path";

// DATA_DIR overrides where candidate data lives (the eval CLI points it at a scratch copy)
export const DATA_DIR = resolve(
  process.env.DATA_DIR || resolve(import.meta.dir, "../../../../data"),
);
export const CANDIDATES_DIR = resolve(DATA_DIR, "candidates");
export const INTERVIEWERS_DIR = resolve(DATA_DIR, "interviewers");
export const POSITIONS_DIR = resolve(DATA_DIR, "positions");
