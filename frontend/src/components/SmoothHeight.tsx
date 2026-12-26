import { type ReactNode, useLayoutEffect, useRef } from "react";

/** Moves to a new height when its content changes, so what is below glides instead of jumping */
export function SmoothHeight({ children }: { children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!outer.current || !inner.current) return;
    const box = outer.current;
    const content = inner.current;
    const fit = () => {
      box.style.height = `${content.offsetHeight}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={outer}
      className="overflow-clip rounded-[20px] transition-[height] duration-250 ease-out"
    >
      <div ref={inner}>{children}</div>
    </div>
  );
}
