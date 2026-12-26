import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";

// Covers what the saved files contain: headings, lists, tables, quotes, code, bold, italics and
// links. It builds elements, never HTML, so text in a file can't run anything.

const INLINE =
  /\*\*(.+?)\*\*|__(.+?)__|\*(\S(?:.*?\S)?)\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let end = 0;
  for (const m of text.matchAll(INLINE)) {
    const [whole, bold, bold2, italic, code, label, url] = m;
    out.push(text.slice(end, m.index));
    const key = m.index;
    if (bold ?? bold2) out.push(<strong key={key}>{inline(bold ?? bold2)}</strong>);
    else if (italic) out.push(<em key={key}>{inline(italic)}</em>);
    else if (code) out.push(<code key={key}>{code}</code>);
    else
      out.push(
        <a key={key} href={url} target="_blank" rel="noreferrer" className="underline">
          {label}
        </a>,
      );
    end = m.index + whole.length;
  }
  out.push(text.slice(end));
  return out;
}

const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

const HEADING = /^(#{1,6})\s+(.*)$/;
const ITEM = /^(\s*)(?:[-*+•]|(\d+)[.)])\s+(.*)$/;
const DIVIDER = /^\s*\|?[\s:|-]*-[\s:|-]*$/;

const startsBlock = (line: string, next: string | undefined) =>
  !line.trim() ||
  HEADING.test(line) ||
  ITEM.test(line) ||
  /^\s*(>|```|---+\s*$)/.test(line) ||
  (line.includes("|") && next !== undefined && next.includes("|") && DIVIDER.test(next));

/** A saved file as formatted text. Its headings start at h2, under the page's own title. */
export function Markdown({ children }: { children: string }) {
  const lines = children.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = i;
    const heading = HEADING.exec(line);
    if (!line.trim() || /^\s*---+\s*$/.test(line)) {
      i++;
    } else if (heading) {
      const level = heading[1].length;
      i++;
      blocks.push(
        level <= 2 ? (
          <h2 key={key} className="mt-6 text-xl font-semibold first:mt-0">
            {inline(heading[2])}
          </h2>
        ) : (
          <h3 key={key} className="mt-3 text-lg font-semibold first:mt-0">
            {inline(heading[2])}
          </h3>
        ),
      );
    } else if (/^\s*```/.test(line)) {
      const start = ++i;
      while (i < lines.length && !/^\s*```/.test(lines[i])) i++;
      blocks.push(
        <pre key={key} className="overflow-x-auto rounded-xl bg-panel p-4 text-sm">
          {lines.slice(start, i).join("\n")}
        </pre>,
      );
      i++;
    } else if (line.includes("|") && lines[i + 1]?.includes("|") && DIVIDER.test(lines[i + 1])) {
      const head = cells(line);
      i += 2;
      const rows: { at: number; cells: string[] }[] = [];
      while (i < lines.length && lines[i].includes("|")) {
        rows.push({ at: i, cells: cells(lines[i]) });
        i++;
      }
      blocks.push(<Table key={key} head={head} rows={rows} />);
    } else if (ITEM.test(line)) {
      const items: { at: number; depth: number; mark: string; text: string }[] = [];
      while (i < lines.length) {
        const item = ITEM.exec(lines[i]);
        if (item) {
          const mark = item[2] ? `${item[2]}.` : "•";
          items.push({ at: i, depth: Math.min(item[1].length >> 1, 3), mark, text: item[3] });
        } else if (lines[i].trim() && /^\s/.test(lines[i])) {
          // A long item that goes on in the next line
          items[items.length - 1].text += ` ${lines[i].trim()}`;
        } else break;
        i++;
      }
      blocks.push(
        <ul key={key} className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.at} className="flex gap-2.5" style={{ paddingLeft: item.depth * 20 }}>
              <span
                aria-hidden={item.mark === "•"}
                className="shrink-0 text-muted-foreground tabular-nums"
              >
                {item.mark}
              </span>
              <span className="min-w-0">{inline(item.text)}</span>
            </li>
          ))}
        </ul>,
      );
    } else if (/^\s*>/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote key={key} className="border-l-2 pl-4 text-muted-foreground">
          {inline(quote.join(" "))}
        </blockquote>,
      );
    } else {
      const start = i++;
      while (i < lines.length && !startsBlock(lines[i], lines[i + 1])) i++;
      blocks.push(
        <p key={key}>
          {lines.slice(start, i).map((l, n) => (
            <Fragment key={start + n}>
              {n > 0 && <br />}
              {inline(l.trim())}
            </Fragment>
          ))}
        </p>,
      );
    }
  }
  return <div className="flex flex-col gap-3 wrap-anywhere">{blocks}</div>;
}

/** A table on a computer; on a phone each row becomes a short list, so nothing scrolls sideways */
function Table({ head, rows }: { head: string[]; rows: { at: number; cells: string[] }[] }) {
  // Short columns, such as dates and scores, stay on one line. The longest one gets the rest.
  const lengths = head.map((h, n) =>
    Math.max(h.length, ...rows.map((r) => (r.cells[n] ?? "").length)),
  );
  const longest = lengths.indexOf(Math.max(...lengths));
  const column = (n: number) =>
    cn(
      "border-b py-2 pr-4",
      n === longest ? "w-full" : lengths[n] <= 20 ? "whitespace-nowrap" : "wrap-break-word",
    );
  return (
    <>
      <table className="hidden w-full text-left text-[15px] sm:table">
        <thead>
          <tr>
            {head.map((h, n) => (
              <th key={h} className={cn(column(n), "font-semibold")}>
                {inline(h)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.at}>
              {head.map((h, n) => (
                <td key={h} className={cn(column(n), "align-top")}>
                  {inline(r.cells[n] ?? "")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="flex flex-col divide-y sm:hidden">
        {rows.map((r) => (
          <li key={r.at} className="py-3 text-[15px]">
            <dl>
              {head.map((h, n) => (
                <div key={h} className="flex gap-3">
                  <dt className="w-24 shrink-0 text-muted-foreground">{inline(h)}</dt>
                  <dd className="min-w-0">{inline(r.cells[n] ?? "")}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
