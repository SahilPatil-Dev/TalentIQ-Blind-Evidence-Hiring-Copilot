"use client";
/**
 * Scene3D.tsx — a slowly turning "talent network": dots on a sphere joined by thin
 * lines, drawn with a simple 3D projection on a <canvas>. No libraries needed.
 *
 *  - follows the mouse a little (parallax), and the page scroll adds a gentle turn
 *  - pauses when scrolled out of view or when the tab is hidden (saves battery)
 *  - draws one still frame for people who prefer reduced motion
 */
import { useEffect, useRef } from "react";

interface Props {
  variant?: "light" | "dark";
  className?: string;
  density?: number; // number of dots (default adapts to screen size)
}

interface Dot { x: number; y: number; z: number; hot: boolean }

function makeDots(count: number): Dot[] {
  // Fibonacci sphere: evenly spread points.
  const dots: Dot[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const a = i * golden;
    dots.push({ x: Math.cos(a) * r, y, z: Math.sin(a) * r, hot: i % 11 === 0 });
  }
  return dots;
}

export function Scene3D({ variant = "light", className = "", density }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const small = window.innerWidth < 720;
    const dots = makeDots(density ?? (small ? 70 : 120));
    const ink = variant === "light" ? "47, 75, 255" : "170, 190, 255";
    const hot = variant === "light" ? "231, 168, 58" : "255, 226, 122";

    let width = 0, height = 0, dpr = 1;
    let raf = 0, visible = true, last = performance.now();
    let spin = 0, mx = 0, my = 0, tx = 0, ty = 0;

    function resize() {
      const box = canvas!.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = box.width; height = box.height;
      canvas!.width = Math.max(1, Math.round(width * dpr));
      canvas!.height = Math.max(1, Math.round(height * dpr));
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function draw(time: number) {
      const dt = Math.min(48, time - last); last = time;
      spin += dt * 0.00014;
      mx += (tx - mx) * 0.05; my += (ty - my) * 0.05;

      ctx!.clearRect(0, 0, width, height);
      const radius = Math.min(width, height) * 0.42;
      const cx = width * 0.5, cy = height * 0.5;
      const ay = spin + mx * 0.6 + window.scrollY * 0.0006, ax = 0.35 + my * 0.4;
      const sy = Math.sin(ay), cyy = Math.cos(ay), sx = Math.sin(ax), cxx = Math.cos(ax);

      const pts = dots.map((d) => {
        const x1 = d.x * cyy + d.z * sy;
        const z1 = -d.x * sy + d.z * cyy;
        const y2 = d.y * cxx - z1 * sx;
        const z2 = d.y * sx + z1 * cxx;
        const persp = 1 / (1.9 - z2 * 0.55); // nearer dots look bigger
        return { px: cx + x1 * radius * persp * 1.9, py: cy + y2 * radius * persp * 1.9, z: z2, persp, hot: d.hot };
      });

      // links between neighbours
      const maxDist = radius * 0.42;
      ctx!.lineWidth = 1;
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const dx = pts[i].px - pts[j].px, dy = pts[i].py - pts[j].py;
          const d2 = dx * dx + dy * dy;
          if (d2 < maxDist * maxDist) {
            const depth = (pts[i].z + pts[j].z + 2) / 4;
            ctx!.strokeStyle = `rgba(${ink}, ${(1 - Math.sqrt(d2) / maxDist) * 0.28 * (0.25 + depth)})`;
            ctx!.beginPath(); ctx!.moveTo(pts[i].px, pts[i].py); ctx!.lineTo(pts[j].px, pts[j].py); ctx!.stroke();
          }
        }
      }
      // dots, far ones first
      pts.sort((a, b) => a.z - b.z);
      for (const p of pts) {
        const depth = (p.z + 1) / 2;
        const size = (p.hot ? 3.6 : 2.2) * p.persp * 1.7;
        ctx!.fillStyle = `rgba(${p.hot ? hot : ink}, ${0.18 + depth * (p.hot ? 0.85 : 0.6)})`;
        ctx!.beginPath(); ctx!.arc(p.px, p.py, size, 0, Math.PI * 2); ctx!.fill();
        if (p.hot && depth > 0.5) {
          ctx!.strokeStyle = `rgba(${hot}, ${0.25 * depth})`;
          ctx!.beginPath(); ctx!.arc(p.px, p.py, size * 2.6, 0, Math.PI * 2); ctx!.stroke();
        }
      }
    }

    function loop(time: number) {
      if (visible && !document.hidden) draw(time);
      raf = requestAnimationFrame(loop);
    }

    const onMove = (event: PointerEvent) => {
      tx = (event.clientX / window.innerWidth - 0.5) * 2;
      ty = (event.clientY / window.innerHeight - 0.5) * 2;
    };
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    observer.observe(canvas);
    const resizer = new ResizeObserver(() => { resize(); if (reduce) draw(performance.now()); });
    resizer.observe(canvas);
    resize();

    if (reduce) {
      draw(performance.now());
    } else {
      window.addEventListener("pointermove", onMove, { passive: true });
      raf = requestAnimationFrame(loop);
    }
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect(); resizer.disconnect();
      window.removeEventListener("pointermove", onMove);
    };
  }, [variant, density]);

  return <canvas ref={ref} className={`scene3d ${className}`} aria-hidden="true" />;
}
