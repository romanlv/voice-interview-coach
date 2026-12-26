import { expect, test } from "bun:test";
import { hrefFor, parseRoute, type Route, tabOf } from "./router.ts";

test("every page survives a round trip through the address", () => {
  const routes: Route[] = [
    { page: "home" },
    { page: "position", id: "Acme – C++ (EU)" },
    { page: "position", id: null },
    { page: "position", id: "a/b", interviewer: "dana kim" },
    { page: "position", id: null, interviewer: "dana kim" },
    { page: "feedback" },
    { page: "feedback", position: "a/b" },
    { page: "files" },
    { page: "notes" },
    { page: "resume" },
    { page: "session", name: "2026-12-08-1000", view: "feedback" },
    { page: "session", name: "2026-12-08-1000", view: "transcript" },
    { page: "session", name: "2026-12-08-1000", view: "feedback", from: "feedback" },
    { page: "session", name: "2026-12-08-1000", view: "transcript", from: "feedback" },
    { page: "session", name: "2026-12-08-1000", view: "feedback", from: "filtered" },
    { page: "session", name: "2026-12-08-1000", view: "transcript", from: "filtered" },
    { page: "job", id: "a/b" },
    { page: "job", id: "a/b", from: "position" },
    { page: "job", id: "a/b", from: "home", edit: true },
    { page: "new-position", from: "home" },
    { page: "new-position", from: "files" },
    { page: "interviewer", id: "dana kim" },
    { page: "interviewer", id: "dana kim", editFor: "a/b" },
    { page: "interviewer", id: "dana kim", editFor: null },
    { page: "new-interviewer" },
    { page: "new-interviewer", position: null },
    { page: "new-interviewer", position: "a/b" },
    { page: "new-interviewer", basedOn: "recruiter" },
    { page: "new-interviewer", position: null, basedOn: "recruiter" },
    { page: "new-interviewer", position: "like", basedOn: "recruiter" },
    { page: "new-profile" },
  ];
  for (const r of routes) expect(parseRoute(hrefFor(r))).toEqual(r);
});

test("anything unknown or malformed opens the home page", () => {
  for (const h of ["", "#", "#/nope", "#/positions", "#/%E0%A4%A", "#abc.secret"])
    expect(parseRoute(h)).toEqual({ page: "home" });
});

test("addresses from before the tabs still open the right page", () => {
  for (const h of ["#/profile", "#/jobs", "#/interviewers"])
    expect(parseRoute(h)).toEqual({ page: "files" });
  expect(parseRoute("#/sessions")).toEqual({ page: "feedback" });
  expect(parseRoute("#/new-position/jobs")).toEqual({ page: "new-position", from: "files" });
});

test("a page opened from a position stays on the Positions tab", () => {
  expect(tabOf({ page: "job", id: "a", from: "position" })).toBe("home");
  expect(tabOf({ page: "job", id: "a" })).toBe("files");
  expect(tabOf({ page: "interviewer", id: "a", editFor: null })).toBe("home");
  expect(tabOf({ page: "session", name: "a", view: "feedback" })).toBe("feedback");
});
