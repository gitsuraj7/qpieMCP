import { useEffect, useRef, useState } from 'react';
import { Check, Cpu, Lock, ShieldCheck, Terminal } from 'lucide-react';

interface Stage {
  id: string;
  index: string;
  title: string;
  caption: string;
  range: [number, number];
}

const STAGES: Stage[] = [
  {
    id: 'capture',
    index: '01',
    title: 'Raw agent chatter enters',
    caption: 'One messy chat line arrives from any coding session — with a real decision buried beside an accidental API key.',
    range: [0, 0.28],
  },
  {
    id: 'redact',
    index: '02',
    title: 'Secrets shutter out automatically',
    caption: 'Before anything touches disk, deterministic scanners redact credentials and box untrusted instructions safely.',
    range: [0.28, 0.56],
  },
  {
    id: 'scope',
    index: '03',
    title: 'Stamped, ranked, and scoped',
    caption: 'The clean note becomes a versioned record — locked private to your laptop or routed into a shared team namespace.',
    range: [0.56, 0.80],
  },
  {
    id: 'fanout',
    index: '04',
    title: 'Synced to every connected agent',
    caption: 'Claude Code, Cursor, Codex, and Gemini all pull the exact same marker the instant their next task starts.',
    range: [0.80, 1.01],
  },
];

const RECEIVERS = [
  { name: 'Claude Code', role: 'Terminal', threshold: 0.78 },
  { name: 'Cursor', role: 'Editor', threshold: 0.84 },
  { name: 'Codex', role: 'Patch runner', threshold: 0.90 },
  { name: 'Gemini', role: 'Reviewer', threshold: 0.95 },
];

export function MemoryFlowScroll() {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const totalScrollable = Math.max(1, el.offsetHeight - window.innerHeight);
      const raw = -rect.top / totalScrollable;
      setProgress(Math.min(1, Math.max(0, raw)));
    };

    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  const activeStageIdx = Math.min(
    STAGES.length - 1,
    Math.max(0, STAGES.findIndex((s) => progress >= s.range[0] && progress < s.range[1])),
  );
  const activeStage = STAGES[activeStageIdx] ?? STAGES[0];

  // Smooth sub-progress values for mechanical transitions
  const redactSweep = Math.min(1, Math.max(0, (progress - 0.24) / 0.22));
  const scopeLock = Math.min(1, Math.max(0, (progress - 0.52) / 0.20));
  const fanOutProgress = Math.min(1, Math.max(0, (progress - 0.72) / 0.26));

  return (
    <section id="flow" className="scroll-mt-20 border-t border-white/[0.07]">
      {/* Scroll track container: sticky stage holds smoothly while you scrub 0 → 100% */}
      <div ref={trackRef} className="relative h-[280vh] lg:h-[310vh]">
        {/* Scroll anchors for CairnBG: Topology (1) morphs into Redaction (2) mid-pipeline */}
        <div data-cairn-scene="1" aria-hidden="true" className="pointer-events-none absolute left-0 top-[8%] h-px w-px" />
        <div data-cairn-scene="2" aria-hidden="true" className="pointer-events-none absolute left-0 top-[56%] h-px w-px" />
        <div className="sticky top-0 flex min-h-screen flex-col justify-center py-14 sm:py-16">
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 space-y-8">
            {/* Compact Header + Live Mechanical Counter */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8E8E93]">
                  Scroll Sequence · Live Pipeline
                </p>
                <h2 className="mt-2 text-2xl sm:text-4xl font-semibold tracking-tight text-[#F2F2F3]">
                  Watch a raw message become shared memory.
                </h2>
              </div>
              <div className="flex items-center gap-3 font-mono text-xs text-[#8E8E93] tabular-nums shrink-0">
                <span className="text-[#F2F2F3]">STEP {activeStage.index}</span>
                <span>/ 04</span>
                <span className="h-px w-10 bg-white/[0.12] relative overflow-hidden">
                  <span
                    className="absolute inset-y-0 left-0 bg-[#F2F2F3]"
                    style={{ width: `${Math.round(progress * 100)}%` }}
                  />
                </span>
              </div>
            </div>

            {/* Interactive Scrubbed Matte Stage */}
            <div className="relative overflow-hidden rounded-[22px] border border-white/[0.09] bg-[#101012]/62 backdrop-blur-md p-5 sm:p-8 lg:p-10">
              {/* Architectural subtle hairline grid inside stage */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-[0.035]"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)',
                  backgroundSize: '48px 48px',
                }}
              />

              <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
                {/* Left: Vertical Step Track synced to scroll */}
                <div className="lg:col-span-5 space-y-2">
                  {STAGES.map((stage, i) => {
                    const isActive = i === activeStageIdx;
                    const isDone = i < activeStageIdx;
                    return (
                      <div
                        key={stage.id}
                        className={`relative rounded-xl border px-4 py-3.5 transition-colors duration-200 ${
                          isActive
                            ? 'border-white/[0.18] bg-[#17171B]'
                            : 'border-transparent bg-transparent'
                        }`}
                      >
                        <div className="flex items-start gap-3.5">
                          <span
                            className={`mt-0.5 font-mono text-[11px] tabular-nums shrink-0 ${
                              isActive
                                ? 'text-[#F2F2F3] font-semibold'
                                : isDone
                                  ? 'text-[#B8A9C9]'
                                  : 'text-[#52525B]'
                            }`}
                          >
                            {isDone ? '✓' : stage.index}
                          </span>
                          <div className="min-w-0">
                            <h3
                              className={`text-sm font-medium transition-colors ${
                                isActive ? 'text-[#F2F2F3]' : isDone ? 'text-[#A1A1AA]' : 'text-[#5A5A60]'
                              }`}
                            >
                              {stage.title}
                            </h3>
                            <p
                              className={`mt-1 text-xs leading-relaxed transition-opacity duration-200 ${
                                isActive ? 'text-[#9A9AA2] opacity-100' : 'hidden sm:block text-[#52525B] opacity-65'
                              }`}
                            >
                              {stage.caption}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Right: Live Transforming Memory Artifact + Drawn SVG Conduit */}
                <div className="lg:col-span-7 space-y-5">
                  {/* Transforming Artifact Card */}
                  <div className="relative rounded-2xl border border-white/[0.10] bg-[#0B0B0D]/72 p-5 sm:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-3">
                      <div className="flex items-center gap-2 font-mono text-[11px] text-[#8E8E93]">
                        <Terminal className="h-3.5 w-3.5 text-[#F2F2F3]" aria-hidden="true" />
                        <span>session.log</span>
                      </div>

                      <div className="flex items-center gap-2">
                        {redactSweep > 0.45 && (
                          <span className="inline-flex items-center gap-1 rounded border border-white/[0.12] bg-[#16161A] px-2 py-0.5 font-mono text-[10px] text-[#B8A9C9]">
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            SANITIZED
                          </span>
                        )}
                        {scopeLock > 0.4 && (
                          <span className="inline-flex items-center gap-1 rounded border border-white/[0.16] bg-[#F2F2F3] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#0B0B0D]">
                            <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                            v2 · SCOPED
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Morphing content line */}
                    <div className="mt-4 space-y-3 font-mono text-xs sm:text-[13px] leading-relaxed">
                      <p className="text-[#D4D4D8]">
                        &ldquo;Decision: keep existing AuthProvider and use Supabase JWT validation.&rdquo;
                      </p>

                      {/* Secret line physically sweeps into [REDACTED] as you scroll */}
                      <div className="relative overflow-hidden rounded-lg border border-white/[0.07] bg-[#131317] px-3 py-2">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[#71717A] shrink-0">TOKEN=</span>
                          <span className="relative flex-1 overflow-hidden">
                            <span
                              className="block text-[#A1A1AA] transition-opacity duration-150"
                              style={{ opacity: Math.max(0, 1 - redactSweep * 1.4) }}
                            >
                              sk-live-98f2a4c71d9e03b...
                            </span>
                            <span
                              className="absolute inset-0 flex items-center text-[#F2F2F3] font-medium transition-opacity duration-150"
                              style={{ opacity: redactSweep > 0.35 ? 1 : 0 }}
                            >
                              [REDACTED_SECRET]
                            </span>
                          </span>
                        </div>
                        {/* Matte mechanical shutter bar sweeping across */}
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 bg-[#F2F2F3]"
                          style={{
                            width: '3px',
                            left: `${Math.round(redactSweep * 100)}%`,
                            opacity: redactSweep > 0.02 && redactSweep < 0.96 ? 0.9 : 0,
                          }}
                        />
                      </div>

                      {/* Metadata row snaps into place at Step 03 */}
                      <div
                        className="grid grid-cols-3 gap-2 pt-1 text-[11px] transition-all duration-300"
                        style={{
                          opacity: scopeLock,
                          transform: `translateY(${(1 - scopeLock) * 10}px)`,
                        }}
                      >
                        <div className="rounded-md border border-white/[0.07] bg-[#131317] px-2.5 py-1.5">
                          <span className="block text-[9px] text-[#71717A]">LAYER</span>
                          <span className="text-[#F2F2F3]">semantic</span>
                        </div>
                        <div className="rounded-md border border-white/[0.07] bg-[#131317] px-2.5 py-1.5">
                          <span className="block text-[9px] text-[#71717A]">TRUST</span>
                          <span className="text-[#F2F2F3]">verified</span>
                        </div>
                        <div className="rounded-md border border-white/[0.07] bg-[#131317] px-2.5 py-1.5">
                          <span className="block text-[9px] text-[#71717A]">SCORE</span>
                          <span className="text-[#F2F2F3] tabular-nums">0.94</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Continuous Scroll-Drawn Vector Conduit (individual paths so stroke starts after stem/bus) */}
                  <div className="hidden sm:block -my-2 px-4">
                    {(() => {
                      const seg = (start: number, end: number) =>
                        Math.min(1, Math.max(0, (progress - start) / (end - start)));
                      const stem = seg(0.10, 0.42);
                      const leftBus = seg(0.42, 0.74);
                      const rightBus = seg(0.42, 0.74);
                      const drops = [
                        { x: 70, p: seg(0.72, 0.78) },
                        { x: 210, p: seg(0.78, 0.84) },
                        { x: 350, p: seg(0.84, 0.90) },
                        { x: 490, p: seg(0.89, 0.95) },
                      ];
                      return (
                        <svg viewBox="0 0 560 44" className="w-full h-11" fill="none" aria-hidden="true">
                          <path
                            d="M 280 0 L 280 18 M 70 18 L 490 18 M 70 18 L 70 44 M 210 18 L 210 44 M 350 18 L 350 44 M 490 18 L 490 44"
                            stroke="rgba(255,255,255,0.09)"
                            strokeWidth="1.25"
                          />
                          <path d="M 280 0 L 280 18" stroke="#F2F2F3" strokeWidth="1.5" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - stem} />
                          <path d="M 280 18 L 70 18" stroke="#F2F2F3" strokeWidth="1.5" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - leftBus} />
                          <path d="M 280 18 L 490 18" stroke="#F2F2F3" strokeWidth="1.5" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - rightBus} />
                          {drops.map((d) => (
                            <path
                              key={d.x}
                              d={`M ${d.x} 18 L ${d.x} 44`}
                              stroke="#F2F2F3"
                              strokeWidth="1.5"
                              pathLength={1}
                              strokeDasharray={1}
                              strokeDashoffset={1 - d.p}
                            />
                          ))}
                        </svg>
                      );
                    })()}
                  </div>

                  {/* 4 Receiver Agent Tiles illuminating sequentially with scroll */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {RECEIVERS.map((rec) => {
                      const online = progress >= rec.threshold || fanOutProgress > 0.98;
                      return (
                        <div
                          key={rec.name}
                          className={`rounded-xl border px-3 py-3 transition-all duration-300 ${
                            online
                              ? 'border-white/[0.26] bg-[#19191D] text-[#F2F2F3]'
                              : 'border-white/[0.06] bg-[#0D0D10] text-[#52525B]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Cpu className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="font-mono text-[10px]">
                              {online ? <Check className="h-3 w-3 text-[#F2F2F3]" aria-hidden="true" /> : 'IDLE'}
                            </span>
                          </div>
                          <p className="mt-2 text-xs font-medium truncate">{rec.name}</p>
                          <p className="font-mono text-[10px] opacity-65 truncate">{rec.role}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-[#5A5A60]">
              <span>Keep scrolling to step through the pipeline</span>
              <span>{Math.round(progress * 100)}%</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
