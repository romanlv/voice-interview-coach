import { resolve } from "node:path";

export const DATA_DIR = resolve(import.meta.dir, "../../../../data");
export const CANDIDATES_DIR = resolve(DATA_DIR, "candidates");
export const INTERVIEWERS_DIR = resolve(DATA_DIR, "interviewers");
export const POSITIONS_DIR = resolve(DATA_DIR, "positions");
