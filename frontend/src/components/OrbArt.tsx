import { useId } from "react";
import { cn } from "@/lib/utils";
import { orbLook } from "../lib/voices";

const RING_MASK = "radial-gradient(farthest-side, transparent 64%, #000 67%)";

/** A small flat ring in a voice's colors, for lists and buttons */
export function Ring({ voice, className }: { voice: string; className?: string }) {
  const [a, b, c] = orbLook(voice).colors;
  return (
    <span
      aria-hidden
      className={cn("block size-10 shrink-0 rounded-full", className)}
      style={{
        background: `conic-gradient(${a}, ${b}, ${c}, ${a})`,
        mask: RING_MASK,
        WebkitMask: RING_MASK,
      }}
    />
  );
}

// Radius, center offset, line width, gradient angle
const RINGS = [
  [70, 0, 0, 9, 20],
  [66, 5, -3, 6, 140],
  [74, -4, 4, 5, 250],
  [62, 2, 6, 4, 80],
  [78, 3, 2, 3, 310],
];

/** A still picture of a voice's orb, for the position tiles */
export function OrbArt({ voice, className }: { voice: string; className?: string }) {
  const id = useId();
  const { colors, weight } = orbLook(voice);
  return (
    <svg viewBox="0 0 200 200" aria-hidden className={className}>
      {RINGS.map(([r, dx, dy, width, angle], i) => {
        const x = 80 * Math.cos((angle * Math.PI) / 180);
        const y = 80 * Math.sin((angle * Math.PI) / 180);
        const from = colors[i % 3];
        return (
          <g key={angle}>
            <linearGradient
              id={`${id}-${i}`}
              gradientUnits="userSpaceOnUse"
              x1={100 - x}
              y1={100 - y}
              x2={100 + x}
              y2={100 + y}
            >
              <stop offset="0.1" stopColor={from} stopOpacity="0.05" />
              <stop offset="0.6" stopColor={colors[(i + 1) % 3]} stopOpacity="0.85" />
              <stop offset="1" stopColor={from} />
            </linearGradient>
            <circle
              cx={100 + dx}
              cy={100 + dy}
              r={r}
              fill="none"
              stroke={`url(#${id}-${i})`}
              strokeWidth={width * weight * 0.9}
            />
          </g>
        );
      })}
    </svg>
  );
}
