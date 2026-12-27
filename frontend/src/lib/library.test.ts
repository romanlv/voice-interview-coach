import { expect, test } from "bun:test";
import type { InterviewerItem, PositionItem, SessionItem } from "../features/api/library.ts";
import {
  samePoints,
  compareScore,
  fullName,
  humanize,
  interviewerName,
  interviewersFor,
  isProfileName,
  positionLabel,
  positionLetter,
  suggestInterviewer,
  tintFor,
  toFileId,
  upNext,
} from "./library.ts";

const person = (id: string, more: Partial<InterviewerItem> = {}): InterviewerItem => ({
  id,
  name: id,
  kind: "generic",
  voice: null,
  focus: null,
  title: null,
  company: null,
  basedOn: null,
  position: null,
  status: "active",
  ...more,
});
const job = (id: string, status: PositionItem["status"] = "active"): PositionItem => ({
  id,
  title: id,
  company: null,
  url: null,
  status,
});
const session = (interviewer: string, score: number | null, position = "a"): SessionItem => ({
  name: "2026-12-08-1000",
  date: null,
  interviewer,
  score,
  position,
  mode: "interview",
  summaryText: null,
  scoreStatus: null,
  notesStatus: null,
});

test("names", () => {
  expect(humanize("alex-rivera")).toBe("Alex Rivera");
  expect(humanize("Dana McKay")).toBe("Dana McKay");
  expect(positionLabel({ id: "x", company: "Fleetline", title: "Engineer" })).toEqual({
    primary: "Fleetline",
    secondary: "Engineer",
  });
  expect(
    positionLabel({ id: "platform-engineer", company: null, title: "platform-engineer" }),
  ).toEqual({
    primary: "Platform Engineer",
    secondary: null,
  });
  expect(positionLabel({ id: "x", company: "Fleetline", title: "x" }).secondary).toBeNull();
});

test("a position's letter is from its company, else its title", () => {
  const letter = (company: string | null, title: string) =>
    positionLetter({ id: "platform-engineer", company, title });
  expect(letter("Casper Studios", "AI Product Engineer")).toBe("C");
  expect(letter(null, "nurse")).toBe("N");
  expect(letter(null, "platform-engineer")).toBe("P");
  expect(letter("«école 42»", "Teacher")).toBe("É");
  expect(letter("3M", "Chemist")).toBe("3");
  expect(letter("…", "Chemist")).toBe("");
});

test("interviewers show their name, their title, or the file name", () => {
  const dana = person("dana-kim", { name: "Dana Kim", title: "Director" });
  const recruiter = person("recruiter", { name: null, title: "Recruiter" });
  const plain = person("old-file", { name: null });
  expect([dana, recruiter, plain].map(fullName)).toEqual([
    "Dana Kim, Director",
    "Recruiter",
    "Old File",
  ]);
  const all = [dana, recruiter, plain];
  expect(interviewerName(all, "dana-kim")).toBe("Dana Kim");
  expect(interviewerName(all, "recruiter")).toBe("Recruiter");
  expect(interviewerName(all, "since-removed")).toBe("Since Removed");
});

test("file names keep only what the server allows", () => {
  expect(toFileId("Ölwerk", "C++ Engineer")).toBe("olwerk-c-engineer");
  expect(toFileId("Анна")).toBe("");
  expect(isProfileName(toFileId("x".repeat(200)))).toBe(true);
  expect(isProfileName("José")).toBe(false);
  expect(isProfileName("a..b")).toBe(false);
});

test("a position offers generic interviewers and its own people", () => {
  const all = [
    person("recruiter"),
    person("job-skills"),
    person("dana", { position: "a" }),
    person("sam", { position: "b" }),
    person("kim"),
    person("gone", { status: "archived" }),
  ];
  const ids = (position: string | null) =>
    interviewersFor(all, [job("a"), job("b")], position).map((i) => i.id);
  expect(ids("a")).toEqual(["recruiter", "job-skills", "dana", "kim"]);
  expect(ids(null)).toEqual(["recruiter", "job-skills", "kim"]);
});

test("suggests the hiring manager first, then someone new, then the lowest score", () => {
  const all = [person("recruiter"), person("hiring-manager")];
  const best = (...sessions: SessionItem[]) => suggestInterviewer(all, sessions)?.id;
  expect(best()).toBe("hiring-manager");
  expect(best(session("hiring-manager", 7))).toBe("recruiter");
  expect(best(session("recruiter", 7), session("hiring-manager", 5))).toBe("hiring-manager");
  const short: SessionItem = { ...session("hiring-manager", null), scoreStatus: "too_short" };
  expect(best(short)).toBe("hiring-manager");
  expect(suggestInterviewer([person("dana")], [])?.id).toBe("dana");
  expect(suggestInterviewer([], [])).toBeNull();
});

test("up next skips archived positions", () => {
  expect(upNext([job("a", "archived"), job("b")], [session("recruiter", 7, "a")])?.id).toBe("b");
  expect(upNext([job("a"), job("b")], [session("recruiter", 7, "b")])?.id).toBe("b");
  expect(upNext([], [])).toBeNull();
});

test("a score is only called the best when it beats every earlier one", () => {
  const earlier = [session("job-skills", 6), session("job-skills", 8), session("job-skills", null)];
  expect(compareScore(9, earlier).title).toBe("Your best score yet");
  // A low score is never called the best, even when it is
  expect(compareScore(4, [session("recruiter", 2)])).toEqual({
    title: "Better than last time",
    detail: "Up from 2 to 4 out of 10",
  });
  expect(compareScore(7, earlier).title).toBe("Better than last time");
  expect(compareScore(6, earlier).title).toBe("Same as last time");
  expect(compareScore(5, earlier).detail).toBe("Last time 6, your best is 8");
  expect(compareScore(5, []).title).toBe("Your first score here");
});

test("a position keeps its color when others come and go", () => {
  expect(tintFor("fleetline")).toBe(tintFor("fleetline"));
  const ids = Array.from({ length: 40 }, (_, i) => `position-${i}`);
  expect(new Set(ids.map(tintFor)).size).toBe(6);
});

test("a list edited back to the default counts as the default", () => {
  expect(samePoints(["One", "Two"], [" Two", "One", ""])).toBe(true);
  expect(samePoints(["One", "Two"], ["One"])).toBe(false);
  expect(samePoints([], ["One"])).toBe(false);
});
