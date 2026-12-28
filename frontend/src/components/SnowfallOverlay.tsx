import { useEffect, useRef } from 'react';

interface Snowflake {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  driftAmp: number;
  driftSpeed: number;
  phase: number;
  opacity: number;
  blur: boolean;
}

interface SnowfallOverlayProps {
  enabled: boolean;
}

export function SnowfallOverlay({ enabled }: SnowfallOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!enabled) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    // Balanced density matching LeetCode's winter bokeh aesthetic without hurting code readability
    const count = Math.min(72, Math.max(38, Math.floor((width * height) / 22000)));
    const flakes: Snowflake[] = Array.from({ length: count }, () => {
      const isBokeh = Math.random() < 0.28;
      const radius = isBokeh ? 2.4 + Math.random() * 2.8 : 0.9 + Math.random() * 1.5;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        radius,
        speedY: isBokeh ? 0.28 + Math.random() * 0.35 : 0.45 + Math.random() * 0.75,
        driftAmp: 12 + Math.random() * 24,
        driftSpeed: 0.004 + Math.random() * 0.008,
        phase: Math.random() * Math.PI * 2,
        opacity: isBokeh ? 0.14 + Math.random() * 0.16 : 0.28 + Math.random() * 0.34,
        blur: isBokeh,
      };
    });

    let rafId = 0;
    let tick = 0;

    const render = () => {
      tick += 1;
      ctx.clearRect(0, 0, width, height);

      for (const f of flakes) {
        f.y += f.speedY;
        const swayX = f.x + Math.sin(tick * f.driftSpeed + f.phase) * f.driftAmp;

        if (f.y - f.radius > height) {
          f.y = -f.radius * 2;
          f.x = Math.random() * width;
        }

        if (f.blur) {
          // Soft Warm Ivory bokeh glow harmonized with Obsidian #101615 canvas
          const grad = ctx.createRadialGradient(swayX, f.y, 0, swayX, f.y, f.radius * 2.1);
          grad.addColorStop(0, `rgba(233, 232, 225, ${f.opacity})`);
          grad.addColorStop(0.5, `rgba(184, 243, 107, ${f.opacity * 0.14})`);
          grad.addColorStop(1, 'rgba(233, 232, 225, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(swayX, f.y, f.radius * 2.1, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = `rgba(233, 232, 225, ${f.opacity})`;
          ctx.beginPath();
          ctx.arc(swayX, f.y, f.radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-40"
    />
  );
}

