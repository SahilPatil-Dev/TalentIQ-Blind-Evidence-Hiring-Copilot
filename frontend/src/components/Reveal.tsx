"use client";
/**
 * Reveal.tsx — fades and lifts its content in when it scrolls into view.
 * Content is fully visible without JavaScript and for people who prefer reduced motion.
 *   <Reveal delay={120}> ... </Reveal>
 */
import { useEffect, useRef, type CSSProperties, type ElementType, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  delay?: number; // ms
  className?: string;
  as?: ElementType;
}

export function Reveal({ children, delay = 0, className = "", as: Tag = "div" }: Props) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const box = el.getBoundingClientRect();
    if (box.top < window.innerHeight * 0.9 && box.bottom > 0) return; // already on screen: leave it
    el.classList.add("reveal-armed");
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          el.classList.add("reveal-in");
          observer.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -6% 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <Tag ref={ref} className={`reveal ${className}`} style={{ "--d": `${delay}ms` } as CSSProperties}>
      {children}
    </Tag>
  );
}
