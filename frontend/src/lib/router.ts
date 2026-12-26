import { useSyncExternalStore } from "react";

/**
 * Pages live in the address after "#/", so Back works and a reload stays on the page. The online
 * version's private links use "#<id>.<secret>" without the slash, so the two can't be confused.
 */
export type Route =
  | { page: "home" }
  /** id null: practice without a position. interviewer: chosen when it opens */
  | { page: "position"; id: string | null; interviewer?: string }
  /** position: only its sessions, "none" for those without one */
  | { page: "feedback"; position?: string }
  | { page: "files" }
  | { page: "notes" }
  | { page: "resume" }
  /** from: opened from the Feedback tab, all sessions or only its position's, so Back goes there */
  | {
      page: "session";
      name: string;
      view: "feedback" | "transcript";
      from?: "feedback" | "filtered";
    }
  /** from: where Back and Cancel go */
  | { page: "new-position"; from: "home" | "files" }
  /** from: where it was opened, if not from Files */
  | { page: "job"; id: string; from?: "home" | "position"; edit?: boolean }
  /** editFor: opened to be edited from this position's page, null for practice */
  | { page: "interviewer"; id: string; editFor?: string | null }
  /** position: the page it was opened from, null for practice; without it, Files. basedOn: a version of this built-in one */
  | { page: "new-interviewer"; position?: string | null; basedOn?: string }
  // Only local
  | { page: "new-profile" }
  // Only online
  | { page: "link" }
  | { page: "privacy" }
  | { page: "example" };

/** What follows "new-interviewer": where it was opened, then "like" and the one it starts from */
function parseNewInterviewer(parts: string[]): Route {
  const [where, id] = parts;
  const place =
    where === "practice"
      ? { position: null, rest: parts.slice(1) }
      : where === "position" && id
        ? { position: id, rest: parts.slice(2) }
        : { rest: parts };
  const { rest, ...position } = place;
  const basedOn = rest[0] === "like" ? rest[1] : undefined;
  return { page: "new-interviewer", ...position, ...(basedOn && { basedOn }) };
}

export function parseRoute(hash: string): Route {
  let parts: string[];
  try {
    parts = hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  } catch {
    return { page: "home" };
  }
  const [page, id, view, action] = parts;
  switch (page) {
    case "positions":
      return id ? { page: "position", id, ...(view && { interviewer: view }) } : { page: "home" };
    case "practice":
      return { page: "position", id: null, ...(id && { interviewer: id }) };
    case "files":
    case "notes":
    case "resume":
    case "link":
    case "privacy":
    case "example":
    case "new-profile":
      return { page };
    case "new-interviewer":
      return parseNewInterviewer(parts.slice(1));
    // Addresses from before the tabs
    case "profile":
      return { page: "files" };
    case "feedback":
      return { page, ...(id && { position: id }) };
    case "sessions":
      if (!id) return { page: "feedback" };
      return {
        page: "session",
        name: id,
        view: view === "transcript" ? view : "feedback",
        ...((view === "all" || action === "all") && { from: "feedback" as const }),
        ...((view === "filtered" || action === "filtered") && { from: "filtered" as const }),
      };
    case "new-position":
      return { page, from: id === "files" || id === "jobs" ? "files" : "home" };
    case "jobs":
      if (!id) return { page: "files" };
      return {
        page: "job",
        id,
        ...((view === "home" || view === "position") && { from: view }),
        ...(action === "edit" && { edit: true }),
      };
    case "interviewers":
      if (!id) return { page: "files" };
      if (view === "edit-practice") return { page: "interviewer", id, editFor: null };
      if (view === "edit" && action) return { page: "interviewer", id, editFor: action };
      return { page: "interviewer", id };
    default:
      return { page: "home" };
  }
}

export function hrefFor(route: Route): string {
  switch (route.page) {
    case "home":
      return "#/";
    case "position": {
      const base = route.id === null ? "#/practice" : `#/positions/${encodeURIComponent(route.id)}`;
      return route.interviewer ? `${base}/${encodeURIComponent(route.interviewer)}` : base;
    }
    case "new-interviewer": {
      const place =
        route.position === undefined
          ? ""
          : route.position === null
            ? "/practice"
            : `/position/${encodeURIComponent(route.position)}`;
      const like = route.basedOn ? `/like/${encodeURIComponent(route.basedOn)}` : "";
      return `#/new-interviewer${place}${like}`;
    }
    case "session":
      return `#/sessions/${encodeURIComponent(route.name)}${route.view === "transcript" ? "/transcript" : ""}${route.from ? (route.from === "filtered" ? "/filtered" : "/all") : ""}`;
    case "feedback":
      return route.position ? `#/feedback/${encodeURIComponent(route.position)}` : "#/feedback";
    case "new-position":
      return route.from === "files" ? "#/new-position/files" : "#/new-position";
    case "job":
      return `#/jobs/${encodeURIComponent(route.id)}${route.from ? `/${route.from}` : ""}${route.edit ? "/edit" : ""}`;
    case "interviewer": {
      const base = `#/interviewers/${encodeURIComponent(route.id)}`;
      if (route.editFor === undefined) return base;
      return route.editFor === null
        ? `${base}/edit-practice`
        : `${base}/edit/${encodeURIComponent(route.editFor)}`;
    }
    default:
      return `#/${route.page}`;
  }
}

export type Tab = "home" | "feedback" | "files";

/** The main tab a page belongs to; null for what opens from the profile menu */
export function tabOf(route: Route): Tab | null {
  switch (route.page) {
    case "home":
    case "position":
      return "home";
    case "feedback":
    case "session":
    case "notes":
      return "feedback";
    // Opened from a position, they stay on its tab
    case "new-position":
      return route.from;
    case "job":
      return route.from ? "home" : "files";
    case "interviewer":
      return route.editFor === undefined ? "files" : "home";
    case "new-interviewer":
      return route.position === undefined ? "files" : "home";
    case "new-profile":
    case "link":
    case "privacy":
      return null;
    default:
      return "files";
  }
}

export const navigate = (route: Route) => {
  location.hash = hrefFor(route);
};

/** Without leaving this page in the history, so Back doesn't return to it */
export const redirect = (route: Route) => location.replace(hrefFor(route));

// False until the first move inside the app: before that, Back would leave it
let moved = false;

/** Closes a page that was opened from another one; `otherwise` is for a page opened by its address */
export const leave = (otherwise: Route) => {
  if (moved) history.back();
  else redirect(otherwise);
};

const subscribe = (onChange: () => void) => {
  const onMove = () => {
    moved = true;
    onChange();
  };
  addEventListener("hashchange", onMove);
  return () => removeEventListener("hashchange", onMove);
};

/** The current address as a string, which is stable between renders; parse it with parseRoute */
export const useHash = () => useSyncExternalStore(subscribe, () => location.hash);
