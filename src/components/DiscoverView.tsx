import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowRightLeft,
  Check,
  Code2,
  Compass,
  Copy,
  Cpu,
  Database,
  FolderGit2,
  HardDrive,
  Layers,
  Lock,
  Radio,
  Shield,
  Sparkles,
  Terminal,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

type TargetTab = 'overview' | 'memories' | 'context' | 'handoffs' | 'orchestration' | 'mcp';

interface WheelItem {
  id: string;
  label: string;
  subtitle: string;
  description: string;
  meta: string;
  ctaLabel: string;
  icon: LucideIcon;
  targetTab?: TargetTab;
  copyCommand?: string;
}

const DISCOVER_ITEMS: WheelItem[] = [
  {
    id: 'memory-fabric',
    label: 'Memory Fabric',
    subtitle: '4-Layer Ranked Recall',
    description:
      'Semantic, episodic, procedural, and working memory scored by S = 0.50R + 0.20I + 0.15C + 0.15T with automatic secret redaction and conflict checks.',
    meta: 'Core Engine · Versioned',
    ctaLabel: 'Open Memory Fabric',
    icon: Database,
    targetTab: 'memories',
  },
  {
    id: 'context-stack',
    label: 'Context Stack',
    subtitle: '10-Layer Prompt Assembler',
    description:
      'Strictly separates system authority (L0–L1), namespace charter (L2), files (L4), and untrusted retrieved memories inside L7 XML fences.',
    meta: 'Token Optimizer · L0–L9',
    ctaLabel: 'Open Context Stack',
    icon: Layers,
    targetTab: 'context',
  },
  {
    id: 'handoffs',
    label: 'Agent Handoffs',
    subtitle: 'Structured Ownership Transfer',
    description:
      'Pass decisions, changed files, test counts, blockers, and next steps directly from one AI coding agent to another without dumping raw chat logs.',
    meta: 'Cross-Agent · Audited',
    ctaLabel: 'Open Handoffs',
    icon: ArrowRightLeft,
    targetTab: 'handoffs',
  },
  {
    id: 'extractor',
    label: 'Salient Extractor',
    subtitle: 'Zero-LLM Noise Filtering',
    description:
      'Deterministic extractor that segments raw transcripts, strips filler chatter, redacts API keys, and recommends exact visibility scopes.',
    meta: 'Deterministic · Local',
    ctaLabel: 'Try Extractor',
    icon: Sparkles,
    targetTab: 'handoffs',
  },
  {
    id: 'file-leases',
    label: 'Files & Leases',
    subtitle: 'Conflict-Safe Orchestration',
    description:
      'Canonical file identities with version pinning, expiring edit leases, line-range staged patches, and task dependency gating.',
    meta: 'Optimistic Locking',
    ctaLabel: 'Open Files & Tasks',
    icon: FolderGit2,
    targetTab: 'orchestration',
  },
  {
    id: 'mcp-gateway',
    label: 'MCP Gateway',
    subtitle: 'JSON-RPC 2.0 · 17 Tools',
    description:
      'Connect Claude Code, Cursor, Gemini, or custom agents over Streamable HTTP (/mcp) or STDIO transport with identical authorization checks.',
    meta: 'POST /mcp · STDIO',
    ctaLabel: 'Open MCP Inspector',
    icon: Radio,
    targetTab: 'mcp',
  },
  {
    id: 'security',
    label: 'Isolation & RLS',
    subtitle: 'Zero-Trust Access Model',
    description:
      'Enforces personal vs team vs org scoping, immediate agent revocation, prompt-injection fencing, and a 27-table PostgreSQL RLS migration.',
    meta: '403 Enforced · Audited',
    ctaLabel: 'Inspect Security',
    icon: Shield,
    targetTab: 'mcp',
  },
  {
    id: 'localhost',
    label: 'Localhost Host',
    subtitle: 'Self-Hosted & Device-Local',
    description:
      'Runs completely locally with zero paid API keys. Browser workbench saves to your device’s localStorage; CLI/server stores outside the repo.',
    meta: 'http://localhost:3000',
    ctaLabel: 'Copy Dev Command',
    icon: Terminal,
    copyCommand: 'npm install && npm run dev',
  },
];

const CREDITS_ITEMS: WheelItem[] = [
  {
    id: 'architecture',
    label: 'Isomorphic Core',
    subtitle: 'Shared TS Engine',
    description:
      'Pure TypeScript memory, ranking, security, extraction, and MCP protocol modules that execute identically in Node.js and browser localStorage.',
    meta: 'src/engine/ · Zero Deps Leak',
    ctaLabel: 'Open Overview',
    icon: Cpu,
    targetTab: 'overview',
  },
  {
    id: 'react-vite',
    label: 'React 19 + Vite',
    subtitle: 'Frontend Runtime',
    description:
      'Fast SPA bundled with Vite, styled with Tailwind CSS v4 matte anodized carbon surfaces, crisp DM Sans / Plus Jakarta Sans typography, and JetBrains Mono metrics.',
    meta: 'Client Workbench',
    ctaLabel: 'Open Memory Fabric',
    icon: Code2,
    targetTab: 'memories',
  },
  {
    id: 'mcp-spec',
    label: 'MCP Protocol',
    subtitle: '17 Tools · 5 Resources · 9 Prompts',
    description:
      'Built natively around Model Context Protocol JSON-RPC 2.0 with Streamable HTTP and standalone STDIO server adapters.',
    meta: 'npm run mcp:stdio',
    ctaLabel: 'Copy STDIO Command',
    icon: Radio,
    copyCommand: 'npm run mcp:stdio',
  },
  {
    id: 'device-storage',
    label: 'Device Storage',
    subtitle: 'Private By Default',
    description:
      'Every visitor’s state lives strictly on their own device in localStorage with one-click JSON export/import backup and demo reset.',
    meta: 'No Cloud Keys Needed',
    ctaLabel: 'Inspect Workspace',
    icon: HardDrive,
    targetTab: 'overview',
  },
  {
    id: 'postgres-rls',
    label: 'Supabase Schema',
    subtitle: 'Optional Production Upgrade',
    description:
      'Includes a complete 27-table PostgreSQL migration with full-text GIN indexes and Row-Level Security policies whenever you deploy for a team.',
    meta: 'migrations/001_initial_schema.sql',
    ctaLabel: 'View SQL Schema',
    icon: Lock,
    targetTab: 'mcp',
  },
  {
    id: 'express-host',
    label: 'Express Server',
    subtitle: 'Localhost Ready',
    description:
      'Single-command local server serving the REST API, live /mcp endpoint, and Vite app together on port 3000.',
    meta: 'tsx server.ts · Port 3000',
    ctaLabel: 'Copy Start Command',
    icon: Terminal,
    copyCommand: 'npm run build && npm start',
  },
];

interface DiscoverViewProps {
  onNavigate: (tab: TargetTab) => void;
  onNotice: (msg: string, tone?: 'info' | 'error') => void;
}

const ROW_SPACING = 66;
const ARC_RADIUS = 370;

export function DiscoverView({ onNavigate, onNotice }: DiscoverViewProps) {
  const [mode, setMode] = useState<'discover' | 'credits'>('discover');
  const [isCompact, setIsCompact] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  );
  const items = mode === 'discover' ? DISCOVER_ITEMS : CREDITS_ITEMS;

  // Target index & smoothly interpolated float position for silky curved roll physics
  const [activeIndex, setActiveIndex] = useState(2);
  const [visualIndex, setVisualIndex] = useState(2);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const targetRef = useRef(2);
  const visualRef = useRef(2);
  const rafRef = useRef<number | null>(null);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartIndexRef = useRef<number>(0);
  const wheelAccumRef = useRef(0);
  const wheelStageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsCompact(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const rowSpacing = isCompact ? 56 : ROW_SPACING;
  const arcRadius = isCompact ? 260 : ARC_RADIUS;

  const clampIndex = useCallback(
    (idx: number) => Math.max(0, Math.min(items.length - 1, idx)),
    [items.length],
  );

  const runSpring = useCallback(() => {
    const diff = targetRef.current - visualRef.current;
    if (Math.abs(diff) < 0.002) {
      visualRef.current = targetRef.current;
      setVisualIndex(targetRef.current);
      rafRef.current = null;
      return;
    }
    visualRef.current += diff * 0.16;
    setVisualIndex(visualRef.current);
    rafRef.current = requestAnimationFrame(runSpring);
  }, []);

  const setTarget = useCallback(
    (next: number, snapIndex = true) => {
      const clamped = Math.max(0, Math.min(items.length - 1, next));
      targetRef.current = clamped;
      if (snapIndex) {
        setActiveIndex(Math.round(clamped));
      }
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(runSpring);
      }
    },
    [items.length, runSpring],
  );

  // Reset wheel selection smoothly when switching Discover <-> Credits
  useEffect(() => {
    const initial = mode === 'discover' ? 2 : 1;
    targetRef.current = initial;
    visualRef.current = initial;
    setActiveIndex(initial);
    setVisualIndex(initial);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, [mode]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // Native non-passive wheel listener so rolling the wheel scrolls the arc smoothly without hijacking the page
  useEffect(() => {
    const el = wheelStageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      wheelAccumRef.current += e.deltaY;
      const stepThreshold = 42;
      if (Math.abs(wheelAccumRef.current) >= stepThreshold) {
        const deltaSteps = Math.sign(wheelAccumRef.current);
        wheelAccumRef.current = 0;
        const next = clampIndex(Math.round(targetRef.current) + deltaSteps);
        setTarget(next);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [clampIndex, setTarget]);

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    // Allow clicking individual buttons directly without initiating a drag jump
    if ((e.target as HTMLElement).closest('button')) return;
    dragStartYRef.current = e.clientY;
    dragStartIndexRef.current = targetRef.current;
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (dragStartYRef.current === null) return;
    const dy = dragStartYRef.current - e.clientY;
    const floatNext = Math.max(0, Math.min(items.length - 1, dragStartIndexRef.current + dy / ROW_SPACING));
    setTarget(floatNext, false);
    setActiveIndex(Math.round(floatNext));
  }

  function handlePointerUp() {
    if (dragStartYRef.current === null) return;
    dragStartYRef.current = null;
    setTarget(Math.round(targetRef.current), true);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setTarget(clampIndex(activeIndex + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setTarget(clampIndex(activeIndex - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      handlePrimaryAction(items[activeIndex]);
    }
  }

  function copyCommand(cmd: string, id: string, label: string) {
    navigator.clipboard?.writeText(cmd).then(
      () => {
        setCopiedId(id);
        onNotice(`Copied "${cmd}" for ${label}.`);
        window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
      },
      () => onNotice('Clipboard permission denied.', 'error'),
    );
  }

  function handlePrimaryAction(item: WheelItem) {
    if (item.copyCommand) {
      copyCommand(item.copyCommand, item.id, item.label);
    } else if (item.targetTab) {
      onNavigate(item.targetTab);
    }
  }

  const activeItem = items[activeIndex] ?? items[0];
  const ActiveIcon = activeItem.icon;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.06] pb-6">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-white">
            {mode === 'discover' ? 'Discover Cairn' : 'Credits & Stack'}
          </h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            Scroll, drag, or use arrow keys along the curved dial to explore capabilities, credits, and localhost setup.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-full border border-white/[0.06] bg-white/[0.04] p-1 shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setMode('discover')}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
              mode === 'discover'
                ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            Discover
          </button>
          <button
            type="button"
            onClick={() => setMode('credits')}
            className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
              mode === 'credits'
                ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Credits
          </button>
        </div>
      </div>

      {/* Main Radial Dial Stage — Matte carbon canvas with curved right arc & tactile chalk pill */}
      <section className="relative overflow-hidden rounded-[20px] sm:rounded-[22px] border border-white/[0.09] bg-[#0B0B0D]">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch min-h-0 lg:min-h-[500px]">
          {/* Left Panel: Selected Detail & Matte Chalk Continue Pill */}
          <div className="relative z-10 lg:col-span-5 flex flex-col justify-between p-5 sm:p-10 border-b lg:border-b-0 lg:border-r border-white/[0.06]">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F2F2F3] text-[#0B0B0C]">
                  <ActiveIcon className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
                </div>
                <div>
                  <p className="font-mono text-[11px] text-[#C7BAD4]">{activeItem.meta}</p>
                  <p className="text-xs text-[#71717A]">{activeItem.subtitle}</p>
                </div>
              </div>

              <div className="pt-2">
                <h2 className="text-3xl sm:text-[34px] font-semibold leading-[1.1] tracking-tight text-[#F2F2F3]">
                  {activeItem.label}
                </h2>
                <p className="mt-4 text-sm leading-relaxed text-[#8E8E93]">
                  {activeItem.description}
                </p>
              </div>
            </div>

            <div className="pt-8 space-y-4">
              <div className="flex items-center justify-between text-xs text-[#63636B] tabular-nums">
                <span>
                  Option {activeIndex + 1} of {items.length}
                </span>
                <span className="font-mono">Scroll · Drag · ↑ ↓</span>
              </div>

              <button
                type="button"
                onClick={() => handlePrimaryAction(activeItem)}
                className="amf-btn-primary flex w-full items-center justify-center gap-2 rounded-full px-6 py-3.5 text-sm font-semibold whitespace-nowrap"
              >
                {activeItem.copyCommand && copiedId === activeItem.id ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden="true" />
                    Copied to clipboard
                  </>
                ) : (
                  <>
                    {activeItem.ctaLabel}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Right Panel: Curved Radial Scroll Roll Wheel */}
          <div
            ref={wheelStageRef}
            tabIndex={0}
            role="listbox"
            aria-label={mode === 'discover' ? 'Discover options wheel' : 'Credits options wheel'}
            aria-activedescendant={`wheel-opt-${activeItem.id}`}
            onKeyDown={handleKeyDown}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="relative lg:col-span-7 h-[380px] sm:h-[460px] lg:h-[520px] overflow-hidden select-none cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-1 focus-visible:ring-[#C7BAD4]/40"
          >
            {/* Huge fine SVG vertical arc on the right edge */}
            <svg
              aria-hidden="true"
              className={`pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 ${
                isCompact ? 'h-[420px] w-[68px]' : 'h-[540px] w-[140px]'
              }`}
              viewBox={isCompact ? '0 0 68 420' : '0 0 140 540'}
              fill="none"
            >
              <defs>
                <linearGradient id="amf-arc-fade" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(255,255,255,0)" />
                  <stop offset="22%" stopColor="rgba(255,255,255,0.16)" />
                  <stop offset="50%" stopColor="rgba(199,186,212,0.34)" />
                  <stop offset="78%" stopColor="rgba(255,255,255,0.16)" />
                  <stop offset="100%" stopColor="rgba(255,255,255,0)" />
                </linearGradient>
              </defs>
              {/* Circle whose leftmost vertex aligns with the active indicator tick */}
              <circle
                cx={(isCompact ? 36 : 44) + arcRadius}
                cy={isCompact ? 210 : 270}
                r={arcRadius}
                stroke="url(#amf-arc-fade)"
                strokeWidth="1.25"
              />
            </svg>

            {/* Subtle horizontal mineral-stone indicator tick at the arc vertex */}
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute top-1/2 -translate-y-1/2 h-[6px] rounded-full bg-[#C7BAD4] ${
                isCompact ? 'right-[22px] w-5' : 'right-[84px] w-7'
              }`}
            />

            {/* Soft top & bottom matte fade masks */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 z-10 h-16 sm:h-20 bg-gradient-to-b from-[#0B0B0D] via-[#0B0B0D]/80 to-transparent"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-16 sm:h-20 bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/80 to-transparent"
            />

            {/* Items curving gracefully along the exact arc equation */}
            {items.map((item, idx) => {
              const offset = idx - visualIndex;
              const absOffset = Math.abs(offset);
              if (absOffset > 4.2) return null;

              const dy = offset * rowSpacing;
              const arcCurve =
                absOffset * rowSpacing < arcRadius
                  ? arcRadius - Math.sqrt(arcRadius * arcRadius - dy * dy)
                  : arcRadius;

              // Active item sits furthest left; items above/below bend gracefully right along the circle
              const rightOffset = (isCompact ? 56 : 148) - arcCurve;
              const opacity = Math.max(0.14, 1 - absOffset * 0.25);
              const scale = Math.max(0.84, 1 - absOffset * 0.045);
              const isActive = idx === activeIndex;
              const proximity = Math.max(0, 1 - absOffset);
              const Icon = item.icon;

              return (
                <button
                  key={item.id}
                  id={`wheel-opt-${item.id}`}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  onClick={() => {
                    if (isActive) {
                      handlePrimaryAction(item);
                    } else {
                      setTarget(idx);
                    }
                  }}
                  style={{
                    transform: `translate3d(${-rightOffset}px, calc(-50% + ${dy}px), 0) scale(${scale})`,
                    opacity,
                  }}
                  className="group absolute right-0 top-1/2 flex items-center justify-end gap-2.5 sm:gap-4 will-change-transform focus:outline-none origin-right"
                >
                  <span
                    className={`whitespace-nowrap text-right transition-colors duration-200 max-w-[190px] sm:max-w-none truncate ${
                      isActive
                        ? 'text-[15px] sm:text-[19px] font-semibold text-white'
                        : 'text-[13px] sm:text-[15.5px] font-normal text-zinc-400 group-hover:text-zinc-200'
                    }`}
                  >
                    {item.label}
                  </span>

                  <span
                    className={`flex shrink-0 items-center justify-center transition-all duration-200 ${
                      proximity > 0.55
                        ? 'h-[44px] w-[50px] sm:h-[52px] sm:w-[62px] rounded-[15px] sm:rounded-[18px] bg-[#F2F2F3] text-[#0B0B0C]'
                        : 'h-[38px] w-[38px] sm:h-[44px] sm:w-[44px] rounded-full border border-white/[0.08] bg-[#161619] text-[#A1A1AA] group-hover:bg-[#1E1E24] group-hover:text-white'
                    }`}
                  >
                    <Icon
                      className={
                        proximity > 0.55
                          ? 'h-[19px] w-[19px] sm:h-[22px] sm:w-[22px]'
                          : 'h-[16px] w-[16px] sm:h-[18px] sm:w-[18px]'
                      }
                      strokeWidth={proximity > 0.55 ? 2 : 1.75}
                      aria-hidden="true"
                    />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Localhost Quick-Start Strip */}
      <section className="amf-card rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[#C7BAD4]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#F2F2F3]">Host locally on your machine</h3>
          </div>
          <p className="text-xs text-[#8E8E93]">
            Serves the web UI, REST API, and live <span className="font-mono text-[#E4E4E7]">/mcp</span> gateway on{' '}
            <span className="font-mono text-[#C7BAD4]">http://localhost:3000</span> — zero API keys required.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0 max-w-full">
          <code className="rounded-xl border border-white/[0.08] bg-[#0A0A0D] px-3.5 py-2 font-mono text-xs text-zinc-200 whitespace-nowrap max-w-full overflow-x-auto">
            npm install &amp;&amp; npm run dev
          </code>
          <button
            type="button"
            onClick={() => copyCommand('npm install && npm run dev', 'strip-dev', 'localhost server')}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.05] px-4 py-2 text-xs font-medium text-white hover:bg-white/[0.10] transition-colors whitespace-nowrap shrink-0"
          >
            {copiedId === 'strip-dev' ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {copiedId === 'strip-dev' ? 'Copied' : 'Copy'}
          </button>
        </div>
      </section>
    </div>
  );
}
