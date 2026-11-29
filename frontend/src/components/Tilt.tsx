"use client";
/**
 * Tilt.tsx — wraps content so it leans toward the pointer in 3D, with a soft light
 * glare that follows it. Pure CSS variables (no re-rendering while you move).
 * Does nothing on touch screens or when the device asks for reduced motion.
 *
 *   <Tilt max={8}> ...anything... </Tilt>
 * Children can pop out of the surface with the CSS class `.z1`, `.z2`, `.z3`.
 */
import { useRef, type CSSProperties, type ElementType, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  max?: number;       // largest tilt in degrees
  className?: string;
  as?: ElementType;
  style?: CSSProperties;
}

export function Tilt({ children, max = 8, className = "", as: Tag = "div", style }: Props) {
  const ref = useRef<HTMLElement>(null);
  const frame = useRef(0);

  function enabled(event: React.PointerEvent) {
    return event.pointerType === "mouse" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function move(event: React.PointerEvent) {
    const el = ref.current;
    if (!el || !enabled(event)) return;
    const box = el.getBoundingClientRect();
    const px = (event.clientX - box.left) / box.width;
    const py = (event.clientY - box.top) / box.height;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      el.style.setProperty("--ry", `${((px - 0.5) * 2 * max).toFixed(2)}deg`);
      el.style.setProperty("--rx", `${((0.5 - py) * 2 * max).toFixed(2)}deg`);
      el.style.setProperty("--gx", `${(px * 100).toFixed(1)}%`);
      el.style.setProperty("--gy", `${(py * 100).toFixed(1)}%`);
      el.dataset.tilting = "1";
    });
  }

  function leave() {
    const el = ref.current;
    if (!el) return;
    cancelAnimationFrame(frame.current);
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
    delete el.dataset.tilting;
  }

  return (
    <Tag ref={ref} className={`tilt ${className}`} style={style} onPointerMove={move} onPointerLeave={leave}>
      {children}
    </Tag>
  );
}
