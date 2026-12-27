import {
  BriefcaseBusiness,
  Check,
  ChevronDown,
  ChevronLeft,
  Folder,
  MessageSquareText,
  Monitor,
  Moon,
  Plus,
  Sun,
} from "lucide-react";
import { DropdownMenu } from "radix-ui";
import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { profileName, useApp } from "../hooks/useApp";
import { humanize } from "../lib/library";
import { type Theme, useTheme } from "../lib/theme";
import { hrefFor, navigate, parseRoute, type Route, redirect, tabOf, useHash } from "../lib/router";
import { Ring } from "./OrbArt";
import { Button } from "./ui/button";
import { MENU_ITEM, MenuButton, MenuPanel } from "./ui/menu";

/** The header without a profile, for pages outside the app itself. */
export function BareHeader() {
  return (
    <header className="flex items-center justify-between gap-3 px-6 pt-4 sm:border-b sm:px-12 sm:py-3.5">
      <span className="flex min-h-12 items-center gap-3 text-lg font-semibold">
        <Ring voice="thalia" className="size-[30px]" />
        Interview Coach
      </span>
    </header>
  );
}

const TABS = [
  { route: { page: "home" }, name: "Positions", Icon: BriefcaseBusiness },
  { route: { page: "feedback" }, name: "Feedback", Icon: MessageSquareText },
  { route: { page: "files" }, name: "Files", Icon: Folder },
] as const;

/**
 * On a computer: the main tabs and the profile menu. A phone has the tab bar instead, and the menu
 * at the top of each main tab.
 */
export function Header() {
  const app = useApp();
  const shown = parseRoute(useHash());
  const current = tabOf(shown);
  return (
    <>
      {app.library.candidates.length > 0 && TABS.some((t) => t.route.page === shown.page) && (
        <div className="flex px-6 pt-2 sm:hidden">
          <ProfileMenu />
        </div>
      )}
      <header className="flex items-center justify-between gap-6 border-b px-12 max-sm:hidden">
        <a href={hrefFor({ page: "home" })} className="flex min-h-18 items-center gap-3">
          <Ring voice="thalia" className="size-[30px]" />
          <span className="text-lg font-semibold max-md:sr-only">Interview Coach</span>
        </a>
        {app.library.candidates.length > 0 && (
          <div className="flex min-w-0 items-center gap-6">
            <nav aria-label="Main" className="flex gap-6">
              {TABS.map(({ route, name }) => (
                <a
                  key={name}
                  href={hrefFor(route)}
                  aria-current={route.page === current ? "true" : undefined}
                  className="flex min-h-18 items-center border-b-2 border-transparent pt-0.5 font-medium text-muted-foreground hover:text-foreground aria-[current]:border-foreground aria-[current]:text-foreground"
                >
                  {name}
                </a>
              ))}
            </nav>
            <div className="min-w-0 border-l pl-6">
              <ProfileMenu />
            </div>
          </div>
        )}
      </header>
    </>
  );
}

/** The main tabs at the bottom of a phone. Hidden while a form is open. */
export function TabBar() {
  const current = tabOf(parseRoute(useHash()));
  return (
    <nav
      data-tabs
      aria-label="Main"
      className="sticky bottom-0 z-20 grid h-[calc(3.75rem+env(safe-area-inset-bottom))] shrink-0 grid-cols-3 border-t bg-background pb-[env(safe-area-inset-bottom)] sm:hidden"
    >
      {TABS.map(({ route, name, Icon }) => (
        <a
          key={name}
          href={hrefFor(route)}
          aria-current={route.page === current ? "true" : undefined}
          className="flex flex-col items-center justify-center gap-0.5 text-sm font-medium text-muted-foreground -outline-offset-2 aria-[current]:font-semibold aria-[current]:text-foreground"
        >
          <Icon className="size-[22px]" aria-hidden />
          {name}
        </a>
      ))}
    </nav>
  );
}

const THEMES = [
  { id: "light", name: "Light", Icon: Sun },
  { id: "dark", name: "Dark", Icon: Moon },
  { id: "system", name: "Match device", Icon: Monitor },
] as const;

const MENU_LABEL = "px-3.5 pt-2 pb-1 text-[15px] text-muted-foreground";

function Choice({ value, children }: { value: string; children: ReactNode }) {
  return (
    <DropdownMenu.RadioItem value={value} className={cn(MENU_ITEM, "justify-between")}>
      <span className="wrap-anywhere">{children}</span>
      <DropdownMenu.ItemIndicator>
        <Check className="size-5 text-primary" aria-hidden />
      </DropdownMenu.ItemIndicator>
    </DropdownMenu.RadioItem>
  );
}

/** A setting stays in view when it changes, so that people see what it does */
const keepOpen = (e: Event) => e.preventDefault();

/** The menu itself only knows up and down */
function moveSideways(e: KeyboardEvent<HTMLElement>) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!step) return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
  items[items.findIndex((i) => i === document.activeElement) + step]?.focus();
}

function Settings() {
  const { settings } = useApp();
  const [theme, setTheme] = useTheme();
  return (
    <>
      <DropdownMenu.RadioGroup
        aria-label="Appearance"
        value={theme}
        onValueChange={(t) => setTheme(t as Theme)}
        onKeyDown={moveSideways}
        className="flex min-h-13 items-center justify-between gap-3 pr-1.5 pl-3.5 font-medium sm:min-w-71"
      >
        <span aria-hidden>Appearance</span>
        <span className="flex">
          {THEMES.map(({ id, name, Icon }) => (
            <DropdownMenu.RadioItem
              key={id}
              value={id}
              aria-label={name}
              title={name}
              onSelect={keepOpen}
              className="flex size-11 cursor-pointer items-center justify-center rounded-xl text-muted-foreground outline-none data-highlighted:bg-accent data-[state=checked]:text-foreground data-[state=checked]:inset-ring-2 data-[state=checked]:inset-ring-foreground"
            >
              <Icon className="size-5" aria-hidden />
            </DropdownMenu.RadioItem>
          ))}
        </span>
      </DropdownMenu.RadioGroup>
      <DropdownMenu.CheckboxItem
        checked={settings.captions}
        onCheckedChange={settings.setCaptions}
        onSelect={keepOpen}
        className={cn(MENU_ITEM, "group min-h-13 justify-between")}
      >
        Captions in calls
        <span
          aria-hidden
          className="flex h-7 w-12 shrink-0 rounded-full bg-muted-foreground/70 p-[3px] group-data-[state=checked]:bg-foreground"
        >
          <span className="size-[22px] rounded-full bg-background transition-transform group-data-[state=checked]:translate-x-5" />
        </span>
      </DropdownMenu.CheckboxItem>
    </>
  );
}

/** Whose app this is, and everything that isn't about one interview or file */
function ProfileMenu() {
  const app = useApp();
  const { candidates, candidate, setCandidate } = app.library;
  const name = profileName(app);
  function choose(id: string) {
    if (id === candidate) return;
    setCandidate(id);
    // The open session belongs to the other profile
    if (parseRoute(location.hash).page === "session") redirect({ page: "feedback" });
  }
  return (
    <MenuButton
      className="flex min-h-11 max-w-full items-center gap-1.5 font-medium"
      button={
        <>
          <span className="truncate">{name}</span>
          <ChevronDown className="size-[18px] shrink-0" aria-hidden />
        </>
      }
    >
      <MenuPanel align="start">
        {!app.online && (
          <>
            <DropdownMenu.Label className={MENU_LABEL}>Profile</DropdownMenu.Label>
            <DropdownMenu.RadioGroup value={candidate} onValueChange={choose}>
              {candidates.map((c) => (
                <Choice key={c} value={c}>
                  {humanize(c)}
                </Choice>
              ))}
            </DropdownMenu.RadioGroup>
            <DropdownMenu.Item
              onSelect={() => navigate({ page: "new-profile" })}
              className={MENU_ITEM}
            >
              <Plus className="size-5" aria-hidden />
              Add a profile
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="mx-3.5 my-1.5 border-t" />
          </>
        )}
        <Settings />
        {app.online && (
          <>
            <DropdownMenu.Separator className="mx-3.5 my-1.5 border-t" />
            <DropdownMenu.Item onSelect={() => navigate({ page: "link" })} className={MENU_ITEM}>
              Private link
            </DropdownMenu.Item>
            <DropdownMenu.Item onSelect={() => navigate({ page: "privacy" })} className={MENU_ITEM}>
              Privacy and deleting data
            </DropdownMenu.Item>
          </>
        )}
      </MenuPanel>
    </MenuButton>
  );
}

export function BackLink({ to, children }: { to: Route; children: ReactNode }) {
  return (
    <a
      href={hrefFor(to)}
      className="-ml-1.5 inline-flex min-h-11 max-w-full items-center gap-1 self-start font-medium"
    >
      <ChevronLeft className="size-5 shrink-0" aria-hidden />
      <span className="truncate">{children}</span>
    </a>
  );
}

interface PageProps {
  title: string;
  /** Without it, the page is one of the main tabs */
  back?: Route;
  backLabel?: string;
  subtitle?: string | null;
  /** Beside the title, or below it when there is no room */
  action?: ReactNode;
  /** The title is being edited, so its field takes its place */
  titleHidden?: boolean;
  children: ReactNode;
}

/** The frame of every page that lists or shows something saved. */
export function Page({
  title,
  back,
  backLabel,
  subtitle,
  action,
  titleHidden,
  children,
}: PageProps) {
  return (
    <>
      <Header />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 pt-4 pb-14 sm:px-12 sm:pt-6">
        <div>
          {back && <BackLink to={back}>{backLabel}</BackLink>}
          <div
            className={
              titleHidden
                ? "sr-only"
                : "mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-3"
            }
          >
            {/* As wide as its longest word at least: when that doesn't fit, the buttons go below */}
            <div className="min-w-0 grow basis-[min-content] wrap-break-word">
              <h1 className="text-[28px] leading-tight font-semibold tracking-tight">{title}</h1>
              {subtitle && <p className="mt-1 text-[17px]">{subtitle}</p>}
            </div>
            {action}
          </div>
        </div>
        {children}
      </main>
    </>
  );
}

/** Loading, failed or empty, in the place of the content */
export function Notice({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div role="status" className="flex flex-col items-start gap-3 rounded-[20px] bg-panel p-6">
      <p className="text-lg font-semibold">{title}</p>
      {children && <div className="text-muted-foreground">{children}</div>}
      {action}
    </div>
  );
}

export function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Notice
      title="Couldn't load this"
      action={
        <Button variant="dark" size="sm" onClick={onRetry}>
          Try again
        </Button>
      }
    >
      {message}
    </Notice>
  );
}

export const Loading = () => (
  <p role="status" className="py-6 text-muted-foreground">
    Loading...
  </p>
);
