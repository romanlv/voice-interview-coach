import { useEffect, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { readVolume } from "../features/audio/analyser-volume";
import type { AgentState } from "../hooks/types";
import { orbLook } from "../lib/voices";

interface OrbProps {
  /** Whose colors and line weight to use */
  voice: string;
  status: AgentState;
  /** Read every frame inside the draw loop, so volume never touches React state; none = silent */
  agentAnalyser?: AnalyserNode | null;
  userAnalyser?: AnalyserNode | null;
  className?: string;
}

// Gradient start and end, start angle, speed, center offset, radius offset, width
const LINES = [
  [0.42, 0.61, 3.52, 1.21, 0.01, -0.01, 0.02, 3.4],
  [0.28, 0.62, 1.59, 0.64, -0.03, -0.01, 0.05, 2.4],
  [0.31, 0.66, 2.86, 0.94, 0.02, 0.02, -0.06, 2.6],
  [0.16, 0.62, 0.65, 1.23, 0.01, 0, -0.01, 2.3],
  [0.02, 0.8, 6.19, 1.18, -0.04, 0.02, 0.01, 4],
  [0.47, 0.81, 0.49, 0.51, 0.04, -0.01, -0.04, 1.6],
];
// Each line reacts a frame after the one before it, over a short average
const WINDOW = 3;
const TURN_MS = 6000;

/** Grows with the interviewer's voice, tightens with yours, and shrinks and spins while thinking. */
export default function Orb({
  voice,
  status,
  agentAnalyser = null,
  userAnalyser = null,
  className,
}: OrbProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // The draw loop starts once and reads the latest values from here
  const inputs = useRef({ voice, status, agentAnalyser, userAnalyser });
  const redraw = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    inputs.current = { voice, status, agentAnalyser, userAnalyser };
    redraw.current?.();
  }, [voice, status, agentAnalyser, userAnalyser]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const agentNoise: number[] = Array(LINES.length + WINDOW).fill(0);
    const userNoise: number[] = Array(LINES.length + WINDOW).fill(0);
    let size = 0;
    let time = 1400;
    let last = 0;
    let thinking = inputs.current.status === "THINKING" ? 1 : 0;
    let frame = 0;

    const average = (noise: number[], from: number) =>
      noise.slice(from, from + WINDOW).reduce((a, b) => a + b) / WINDOW;

    const paint = () => {
      const { colors, weight, spread } = orbLook(inputs.current.voice);
      const half = size / 2;
      ctx.clearRect(0, 0, size, size);
      for (const [i, line] of LINES.entries()) {
        const [from, to, start, speed, dx, dy, dr, width] = line;
        const radius =
          half *
          0.76 *
          (1 + 0.02 * Math.sin((time * Math.PI) / 3000)) *
          (1 + 0.15 * average(agentNoise, i)) *
          (1 - 0.13 * average(userNoise, i)) *
          (1 - 0.45 * thinking) *
          (1 + dr * spread);
        const angle = start + ((time * Math.PI) / TURN_MS) * speed;
        const x = half * (1 + dx * spread);
        const y = half * (1 + dy * spread);
        const gx = radius * Math.cos(angle);
        const gy = radius * Math.sin(angle);
        const gradient = ctx.createLinearGradient(x - gx, y - gy, x + gx, y + gy);
        const color = colors[i % 3];
        gradient.addColorStop(from, `${color}00`);
        gradient.addColorStop(to, `${colors[(i + 2) % 3]}cc`);
        gradient.addColorStop(1, `${color}ee`);
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.strokeStyle = gradient;
        ctx.lineWidth = width * weight * 2.4 * (size / 280);
        ctx.stroke();
      }
    };

    const tick = (now: number) => {
      const { status: state, agentAnalyser: agent, userAnalyser: user } = inputs.current;
      const delta = last ? Math.min(now - last, 50) : 0;
      last = now;
      agentNoise.shift();
      agentNoise.push(state === "SPEAKING" ? readVolume(agent) : 0);
      userNoise.shift();
      userNoise.push(state === "LISTENING" ? readVolume(user) : 0);
      thinking += ((state === "THINKING" ? 1 : 0) - thinking) * (1 - Math.exp(-delta / 200));
      time += delta * (1 + 2 * thinking);
      paint();
      frame = requestAnimationFrame(tick);
    };

    const still = () => {
      thinking = inputs.current.status === "THINKING" ? 1 : 0;
      agentNoise.fill(0);
      userNoise.fill(0);
      paint();
    };
    const restart = () => {
      cancelAnimationFrame(frame);
      last = 0;
      redraw.current = reducedMotion.matches ? still : null;
      if (reducedMotion.matches) still();
      else frame = requestAnimationFrame(tick);
    };

    const resize = new ResizeObserver(([entry]) => {
      size = entry.contentRect.width;
      const scale = Math.min(devicePixelRatio || 1, 3);
      canvas.width = Math.round(size * scale);
      canvas.height = Math.round(size * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      paint();
    });
    resize.observe(canvas);
    restart();
    reducedMotion.addEventListener("change", restart);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      reducedMotion.removeEventListener("change", restart);
      redraw.current = null;
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className={cn("block aspect-square", className)} />;
}
