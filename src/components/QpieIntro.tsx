import { useEffect, useRef, useState } from 'react';

interface QpieIntroProps {
  onDone: () => void;
}

interface Particle {
  x0: number;
  y0: number;
  lx: number;
  ly: number;
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  r: number;
  accent: boolean;
  delay: number;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * 2.7-second particle preloader:
 * 1) Dots enter from all 4 edges -> form 4 equal-length small lines
 * 2) Disintegrate & randomly shuffle
 * 3) Coalesce into "a qpie production"
 * 4) Fade out to reveal the app
 */
export function QpieIntro({ onDone }: QpieIntroProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      onDone();
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Sample pixel coordinates for "a qpie production"
    const off = document.createElement('canvas');
    off.width = width;
    off.height = height;
    const octx = off.getContext('2d');
    const textTargets: Array<{ x: number; y: number }> = [];

    if (octx) {
      const fontSize = Math.max(24, Math.min(54, Math.round(width * 0.048)));
      octx.fillStyle = '#ffffff';
      octx.textAlign = 'center';
      octx.textBaseline = 'middle';
      octx.font = `600 ${fontSize}px "Plus Jakarta Sans", "DM Sans", system-ui, sans-serif`;
      octx.fillText('a qpie production', width / 2, height / 2);

      const img = octx.getImageData(0, 0, width, height).data;
      const step = width < 640 ? 3 : 4;
      for (let y = 0; y < height; y += step) {
        for (let x = 0; x < width; x += step) {
          if (img[(y * width + x) * 4 + 3] > 140) {
            textTargets.push({ x, y });
          }
        }
      }
    }

    // Shuffle text targets so dots interleave organically
    for (let i = textTargets.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = textTargets[i];
      textTargets[i] = textTargets[j];
      textTargets[j] = tmp;
    }

    const total = Math.max(480, Math.min(920, textTargets.length || 640));

    // 2. Build 4 equal-length small horizontal lines centered on screen
    const lineLen = Math.max(76, Math.min(132, Math.round(width * 0.14)));
    const lineGap = 14;
    const cx = width / 2;
    const cy = height / 2;
    const lineYs = [
      cy - lineGap * 1.5,
      cy - lineGap * 0.5,
      cy + lineGap * 0.5,
      cy + lineGap * 1.5,
    ];

    const particles: Particle[] = [];
    for (let i = 0; i < total; i++) {
      // Spawn from all 4 edges (0: top, 1: right, 2: bottom, 3: left)
      const edge = i % 4;
      let x0 = 0;
      let y0 = 0;
      if (edge === 0) {
        x0 = Math.random() * width;
        y0 = -20 - Math.random() * 60;
      } else if (edge === 1) {
        x0 = width + 20 + Math.random() * 60;
        y0 = Math.random() * height;
      } else if (edge === 2) {
        x0 = Math.random() * width;
        y0 = height + 20 + Math.random() * 60;
      } else {
        x0 = -20 - Math.random() * 60;
        y0 = Math.random() * height;
      }

      // Target on one of the 4 equal-length lines
      const lineIdx = i % 4;
      const posAlong = ((Math.floor(i / 4) + 0.5) / Math.ceil(total / 4));
      const lx = cx - lineLen / 2 + posAlong * lineLen;
      const ly = lineYs[lineIdx] + (Math.random() - 0.5) * 1.2;

      // Random shuffle/disintegration scatter around center
      const angle = Math.random() * Math.PI * 2;
      const radius = 60 + Math.random() * Math.min(width, height) * 0.34;
      const sx = cx + Math.cos(angle) * radius;
      const sy = cy + Math.sin(angle) * radius;

      // Final text target
      const tPt = textTargets[i % Math.max(1, textTargets.length)] ?? { x: cx, y: cy };

      particles.push({
        x0,
        y0,
        lx,
        ly,
        sx,
        sy,
        tx: tPt.x,
        ty: tPt.y,
        r: Math.random() < 0.18 ? 1.8 : 1.35,
        accent: Math.random() < 0.22,
        delay: Math.random() * 0.08,
      });
    }

    // Timeline (ms) ~ 2.7s total before fade
    const T_LINES_END = 850;
    const T_SHUFFLE_END = 1400;
    const T_TEXT_END = 2350;
    const T_FADE_START = 2550;
    const T_DONE = 2900;

    let rafId = 0;
    let finished = false;
    let fadeTriggered = false;
    const start = performance.now();

    const finish = () => {
      if (finished) return;
      finished = true;
      window.cancelAnimationFrame(rafId);
      onDone();
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!fadeTriggered) {
          fadeTriggered = true;
          setFading(true);
        }
        window.setTimeout(finish, 180);
      }
    };
    window.addEventListener('keydown', onKey);

    const frame = (now: number) => {
      const elapsed = now - start;
      ctx.clearRect(0, 0, width, height);

      if (elapsed >= T_FADE_START && !fadeTriggered) {
        fadeTriggered = true;
        setFading(true);
      }
      if (elapsed >= T_DONE) {
        finish();
        return;
      }

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        let x = p.lx;
        let y = p.ly;

        if (elapsed <= T_LINES_END) {
          const t = easeOutCubic(clamp01((elapsed - p.delay * 500) / (T_LINES_END - p.delay * 500)));
          x = lerp(p.x0, p.lx, t);
          y = lerp(p.y0, p.ly, t);
        } else if (elapsed <= T_SHUFFLE_END) {
          const t = easeInOutCubic(clamp01((elapsed - T_LINES_END) / (T_SHUFFLE_END - T_LINES_END)));
          x = lerp(p.lx, p.sx, t);
          y = lerp(p.ly, p.sy, t);
        } else {
          const t = easeOutCubic(clamp01((elapsed - T_SHUFFLE_END) / (T_TEXT_END - T_SHUFFLE_END)));
          x = lerp(p.sx, p.tx, t);
          y = lerp(p.sy, p.ty, t);
        }

        ctx.fillStyle = p.accent ? 'rgba(255, 176, 92, 0.92)' : 'rgba(232, 236, 248, 0.90)';
        ctx.beginPath();
        ctx.arc(x, y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKey);
    };
  }, [onDone]);

  return (
    <div
      onClick={() => {
        setFading(true);
        window.setTimeout(onDone, 180);
      }}
      className={`fixed inset-0 z-[100] bg-[#0B0B0C] transition-opacity duration-300 select-none cursor-pointer ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      aria-label="a qpie production intro animation"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
      <span className="pointer-events-none absolute bottom-6 right-6 font-mono text-[11px] uppercase tracking-[0.18em] text-white/35">
        click to skip
      </span>
    </div>
  );
}
