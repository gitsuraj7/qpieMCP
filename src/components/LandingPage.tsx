import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowRightLeft,
  Building2,
  Check,
  Compass,
  Copy,
  Database,
  Layers,
  Lock,
  Shield,
  Terminal,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { BrandMark, BRAND_NAME } from './BrandMark';
import { MemoryFlowScroll } from './MemoryFlowScroll';
import {
  CLIENT_LABELS,
  generateMcpConfig,
  getRecommendedCommand,
  type AgentClient,
  type SetupMode,
  type StorageTarget,
} from '../lib/mcpConfig';

interface LandingPageProps {
  onOpenDashboard: (opts?: { mode?: SetupMode; tab?: 'overview' | 'discover' | 'mcp' }) => void;
  onOpenSignIn: (defaultMode?: SetupMode) => void;
  onNotice: (msg: string, tone?: 'info' | 'error') => void;
}

/** Matte architectural SVG hub showing 1 Person · Many Agents OR Team · Shared Brain */
function TopologyDiagram({ mode }: { mode: SetupMode }) {
  const nodes =
    mode === 'personal'
      ? [
          { id: 'n1', label: 'Claude Code', sub: 'Terminal', x: 76, y: 58 },
          { id: 'n2', label: 'Cursor', sub: 'Editor', x: 76, y: 152 },
          { id: 'n3', label: 'Codex', sub: 'Patch runner', x: 76, y: 246 },
          { id: 'n4', label: 'Gemini', sub: 'Research', x: 464, y: 105 },
          { id: 'n5', label: 'Custom MCP', sub: 'Any client', x: 464, y: 200 },
        ]
      : [
          { id: 't1', label: 'Elena · Cairn', sub: 'Private + Team', x: 76, y: 58 },
          { id: 't2', label: 'Marcus · Claude', sub: 'Shared repo', x: 76, y: 152 },
          { id: 't3', label: 'Priya · Codex', sub: 'Isolated team', x: 76, y: 246 },
          { id: 't4', label: 'File Leases', sub: 'No overwrites', x: 464, y: 105 },
          { id: 't5', label: 'RLS Rules', sub: '403 enforced', x: 464, y: 200 },
        ];

  return (
    <div className="relative w-full overflow-hidden rounded-[18px] border border-white/[0.08] bg-[#0B0B0D] p-4 sm:p-6">
      <svg
        viewBox="0 0 540 304"
        className="relative z-10 w-full h-auto"
        role="img"
        aria-label={mode === 'personal' ? 'One person connecting multiple AI agents to one local memory' : 'Multiple teammates connecting agents to one shared workspace memory'}
      >
        {nodes.map((node) => {
          const isLeft = node.x < 270;
          const x1 = isLeft ? node.x + 56 : node.x - 56;
          const y1 = node.y;
          const cx = isLeft ? 196 : 344;
          return (
            <g key={`line-${node.id}`}>
              <path
                d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} 152, ${isLeft ? 216 : 324} 152`}
                fill="none"
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="1.25"
              />
              <path
                d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} 152, ${isLeft ? 216 : 324} 152`}
                fill="none"
                stroke="#C7BAD4"
                strokeWidth="1.4"
                strokeOpacity="0.78"
                className="amf-flow-line"
              />
            </g>
          );
        })}

        {/* Central Matte Stone Memory Core */}
        <g transform="translate(270, 152)">
          <circle r="62" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="1" strokeDasharray="3 4" />
          <circle r="50" fill="#141417" stroke="rgba(255,255,255,0.34)" strokeWidth="1.25" />
          <text y="-7" textAnchor="middle" fill="#8E8E93" fontSize="9" fontFamily="JetBrains Mono, monospace" fontWeight="500" letterSpacing="0.08em">
            {mode === 'personal' ? 'PERSONAL' : 'TEAM CORE'}
          </text>
          <text y="11" textAnchor="middle" fill="#F2F2F3" fontSize="11.5" fontFamily="Plus Jakarta Sans, sans-serif" fontWeight="600">
            Cairn Store
          </text>
        </g>

        {nodes.map((node) => (
          <g key={node.id} transform={`translate(${node.x}, ${node.y})`}>
            <rect
              x="-58"
              y="-23"
              width="116"
              height="46"
              rx="12"
              fill="#131316"
              stroke="rgba(255,255,255,0.11)"
              strokeWidth="1"
            />
            <text y="-3" textAnchor="middle" fill="#F2F2F3" fontSize="11.5" fontFamily="DM Sans, sans-serif" fontWeight="600">
              {node.label}
            </text>
            <text y="12" textAnchor="middle" fill="#71717A" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
              {node.sub}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function Reveal({ children, className = '', delayMs = 0 }: { children: React.ReactNode; className?: string; delayMs?: number }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.14, rootMargin: '0px 0px -30px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delayMs}ms` }}
      className={`amf-reveal ${visible ? 'is-visible' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

export function LandingPage({ onOpenDashboard, onOpenSignIn, onNotice }: LandingPageProps) {
  const [heroMode, setHeroMode] = useState<SetupMode>('personal');
  const [scrollProgress, setScrollProgress] = useState(0);

  const [setupMode, setSetupMode] = useState<SetupMode>('personal');
  const [client, setClient] = useState<AgentClient>('claude');
  const [storage, setStorage] = useState<StorageTarget>('local');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const max = Math.max(1, doc.scrollHeight - window.innerHeight);
      setScrollProgress(Math.min(1, Math.max(0, window.scrollY / max)));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const generatedJson = generateMcpConfig({ mode: setupMode, client, storage });
  const recommendedCmd = getRecommendedCommand({ mode: setupMode, client, storage });

  function handleCopy(text: string, key: string, label: string) {
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopiedKey(key);
        onNotice(`Copied ${label} to clipboard.`);
        window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
      },
      () => onNotice('Clipboard permission denied.', 'error'),
    );
  }

  return (
    <div className="relative min-h-screen text-[#F2F2F3]">
      {/* Thin hairline scroll progress bar — matte chalk */}
      <div
        aria-hidden="true"
        className="fixed left-0 top-0 z-50 h-[2px] bg-[#F2F2F3] transition-[width] duration-75"
        style={{ width: `${scrollProgress * 100}%` }}
      />

      {/* Clean Matte Sticky Header */}
      <header className="sticky top-0 z-40 px-3 pt-3 sm:px-5">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 rounded-full border border-white/[0.09] bg-[#101012]/90 px-4 sm:px-5 backdrop-blur-md">
          <a href="#top" className="flex items-center gap-2.5 min-w-0">
            <BrandMark size={20} />
            <span className="font-display text-[15px] font-semibold tracking-tight text-[#F2F2F3] whitespace-nowrap">
              {BRAND_NAME}
            </span>
          </a>

          <nav aria-label="Landing sections" className="hidden md:flex items-center gap-6 text-xs font-medium text-[#8E8E93]">
            <a href="#flow" className="hover:text-[#F2F2F3] transition-colors whitespace-nowrap">Memory Flow</a>
            <a href="#modes" className="hover:text-[#F2F2F3] transition-colors whitespace-nowrap">Solo vs Team</a>
            <a href="#connect" className="hover:text-[#F2F2F3] transition-colors whitespace-nowrap">MCP Setup</a>
            <button
              type="button"
              onClick={() => onOpenDashboard({ tab: 'discover' })}
              className="hover:text-[#F2F2F3] transition-colors whitespace-nowrap"
            >
              Discover Dial
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenSignIn('personal')}
              className="rounded-full border border-white/[0.12] bg-[#161619] px-3.5 py-1.5 text-xs font-medium text-[#D4D4D8] hover:border-white/[0.24] hover:text-white transition-colors whitespace-nowrap"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onOpenDashboard({ tab: 'overview' })}
              className="amf-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold whitespace-nowrap"
            >
              Open App
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="relative z-10">
        {/* 1. MATTE STUDIO HERO */}
        <section data-cairn-scene="0" className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-16 sm:py-24 lg:py-28">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="inline-flex items-center gap-2.5 rounded-full border border-white/[0.10] bg-[#141417] px-3.5 py-1 text-[11px] font-mono text-[#A1A1AA]">
                <BrandMark size={13} className="text-[#C7BAD4]" />
                <span>LOCAL-FIRST MCP MEMORY · ZERO KEYS</span>
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-semibold tracking-[-0.03em] leading-[1.06] text-[#F2F2F3]">
                Shared memory, built like a trail marker.
              </h1>

              <p className="max-w-xl text-base sm:text-[17px] leading-relaxed text-[#8E8E93]">
                Connect every AI agent you run to one quiet, private memory on your laptop — or link your entire company&apos;s agents to a single scoped workspace database.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenDashboard({ mode: heroMode, tab: 'overview' })}
                  className="amf-btn-primary inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold whitespace-nowrap"
                >
                  Open Dashboard
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <a
                  href="#flow"
                  className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#141417] px-6 py-3 text-sm font-medium text-[#D4D4D8] hover:border-white/[0.24] hover:text-white transition-colors whitespace-nowrap"
                >
                  Watch the Flow
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-3 font-mono text-[11px] text-[#63636B]">
                <span className="whitespace-nowrap">17 MCP tools</span>
                <span aria-hidden="true">/</span>
                <span className="whitespace-nowrap">localhost:3000</span>
                <span aria-hidden="true">/</span>
                <span className="whitespace-nowrap">Device-local</span>
                <span aria-hidden="true">/</span>
                <span className="whitespace-nowrap">Postgres RLS</span>
              </div>
            </div>

            {/* Interactive Matte Hub Preview */}
            <div className="lg:col-span-6">
              <div className="amf-panel rounded-[22px] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <span className="font-mono text-[11px] text-[#71717A]">TOPOLOGY · INTERACTIVE</span>
                  <div className="flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#0B0B0D] p-1">
                    <button
                      type="button"
                      onClick={() => setHeroMode('personal')}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        heroMode === 'personal' ? 'bg-[#F2F2F3] text-[#0B0B0C]' : 'text-[#8E8E93] hover:text-white'
                      }`}
                    >
                      Solo · Many Agents
                    </button>
                    <button
                      type="button"
                      onClick={() => setHeroMode('team')}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        heroMode === 'team' ? 'bg-[#F2F2F3] text-[#0B0B0C]' : 'text-[#8E8E93] hover:text-white'
                      }`}
                    >
                      Team / Company
                    </button>
                  </div>
                </div>

                <TopologyDiagram mode={heroMode} />

                <div className="grid grid-cols-3 gap-2.5 text-center">
                  {(heroMode === 'personal'
                    ? [
                        ['STORAGE', 'On device'],
                        ['PRIVACY', '100% local'],
                        ['SETUP', 'npm run setup'],
                      ]
                    : [
                        ['ACCESS', 'Role-based'],
                        ['CONFLICTS', 'File leases'],
                        ['SECURITY', '403 + RLS'],
                      ]
                  ).map(([k, v]) => (
                    <div key={k} className="rounded-xl border border-white/[0.07] bg-[#0B0B0D] px-2 py-2.5">
                      <p className="font-mono text-[10px] text-[#63636B]">{k}</p>
                      <p className="mt-0.5 font-mono text-xs font-medium text-[#E4E4E7]">{v}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. CREATIVE SCROLL-CHOREOGRAPHED MEMORY FLOW PIPELINE */}
        <MemoryFlowScroll />

        {/* 3. TWO MODES: SOLO vs TEAM / COMPANY */}
        <section id="modes" data-cairn-scene="3" className="scroll-mt-24 border-t border-white/[0.07] py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <Reveal className="max-w-2xl">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8E8E93]">
                Two Modes · One Server
              </p>
              <h2 className="mt-2 text-3xl sm:text-4xl font-semibold tracking-tight text-[#F2F2F3]">
                Starts private on one laptop. Scales to an entire company.
              </h2>
              <p className="mt-3 text-sm sm:text-base text-[#8E8E93] leading-relaxed">
                Same MCP server, same 17 tools, zero duplicate plumbing. Your private notes remain strictly isolated even when you connect to a shared team database.
              </p>
            </Reveal>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-5">
              <Reveal delayMs={40}>
                <article className="amf-panel h-full rounded-[22px] p-7 sm:p-8 flex flex-col justify-between space-y-6">
                  <div className="space-y-4">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F2F2F3] text-[#0B0B0C]">
                      <UserIcon className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
                    </div>
                    <div>
                      <p className="font-mono text-[11px] text-[#71717A]">MODE 01 · DEFAULT</p>
                      <h3 className="mt-1 text-2xl font-semibold text-[#F2F2F3]">Personal Memory</h3>
                      <p className="mt-1 text-sm text-[#71717A]">One person · many AI agents</p>
                    </div>
                    <p className="text-sm leading-relaxed text-[#9A9AA2]">
                      Tie Claude Code, Cursor, Codex, and Gemini to a single private store on your machine. Every agent inherits your architecture rules, preferences, and past bug fixes automatically.
                    </p>
                    <ul className="space-y-2 text-sm text-[#D4D4D8] pt-1">
                      <li className="flex items-center gap-2.5"><Check className="h-4 w-4 text-[#C7BAD4] shrink-0" /> Stored on your device (~/.cairn)</li>
                      <li className="flex items-center gap-2.5"><Check className="h-4 w-4 text-[#C7BAD4] shrink-0" /> Zero API keys or cloud signups required</li>
                      <li className="flex items-center gap-2.5"><Check className="h-4 w-4 text-[#C7BAD4] shrink-0" /> Deterministic credential redaction on write</li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenSignIn('personal')}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-white/[0.14] bg-[#16161A] px-5 py-3 text-sm font-medium text-[#F2F2F3] hover:bg-[#1E1E24] transition-colors"
                  >
                    Launch Personal Workspace
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </article>
              </Reveal>

              <Reveal delayMs={100}>
                <article className="amf-panel h-full rounded-[22px] p-7 sm:p-8 flex flex-col justify-between space-y-6 border-white/[0.14]">
                  <div className="space-y-4">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.16] bg-[#1A1A1F] text-[#F2F2F3]">
                      <Building2 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                    </div>
                    <div>
                      <p className="font-mono text-[11px] text-[#71717A]">MODE 02 · SHARED</p>
                      <h3 className="mt-1 text-2xl font-semibold text-[#F2F2F3]">Team &amp; Company</h3>
                      <p className="mt-1 text-sm text-[#71717A]">Many teammates · one shared database</p>
                    </div>
                    <p className="text-sm leading-relaxed text-[#9A9AA2]">
                      Connect everyone&apos;s coding agents to scoped project, team, and org namespaces. Personal drafts stay private while verified decisions, handoffs, and file leases sync cleanly.
                    </p>
                    <ul className="space-y-2 text-sm text-[#D4D4D8] pt-1">
                      <li className="flex items-center gap-2.5"><Check className="h-4 w-4 text-[#C7BAD4] shrink-0" /> Strict role checks + instant agent revocation</li>
                      <li className="flex items-center gap-2.5"><Check className="h-4 w-4 text-[#C7BAD4] shrink-0" /> Metadata-only cross-team knowledge discovery</li>
                      <li className="flex items-center gap-2.5"><Check className="h-4 w-4 text-[#C7BAD4] shrink-0" /> Includes 27-table PostgreSQL RLS migration</li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenSignIn('team')}
                    className="amf-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold"
                  >
                    Explore Team Workspace
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </article>
              </Reveal>
            </div>
          </div>
        </section>

        {/* 4. EASY 1-COMMAND INSTALL & 3-QUESTION MCP CONFIGURATOR */}
        <section id="connect" data-cairn-scene="4" className="scroll-mt-24 border-t border-white/[0.07] py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <Reveal className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div className="max-w-2xl">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8E8E93]">
                  Easy MCP Connection
                </p>
                <h2 className="mt-2 text-3xl sm:text-4xl font-semibold tracking-tight text-[#F2F2F3]">
                  One command installs everything and asks what you need.
                </h2>
                <p className="mt-3 text-sm sm:text-base text-[#8E8E93] leading-relaxed">
                  Run <span className="font-mono text-[#F2F2F3]">npm run setup</span> in your terminal. It installs packages, asks 3 quick questions, and writes your git-ignored MCP config.
                </p>
              </div>

              <div className="flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#131316] p-1.5 pl-4 shrink-0 self-start lg:self-auto">
                <code className="font-mono text-xs sm:text-sm text-[#F2F2F3] whitespace-nowrap">npm run setup</code>
                <button
                  type="button"
                  onClick={() => handleCopy('npm run setup', 'setup-top', 'setup command')}
                  className="amf-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold whitespace-nowrap"
                >
                  {copiedKey === 'setup-top' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'setup-top' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </Reveal>

            <Reveal delayMs={60} className="mt-10 amf-panel rounded-[22px] p-5 sm:p-8">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                <div className="lg:col-span-5 space-y-6">
                  <div className="space-y-2.5">
                    <p className="text-xs font-medium text-[#A1A1AA]">1. Who is connecting to this memory?</p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setSetupMode('personal')}
                        className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors ${
                          setupMode === 'personal'
                            ? 'border-white/[0.45] bg-[#F2F2F3] text-[#0B0B0C]'
                            : 'border-white/[0.08] bg-[#0B0B0D] text-[#8E8E93] hover:text-white'
                        }`}
                      >
                        <UserIcon className="h-3.5 w-3.5" aria-hidden="true" />
                        Personal
                      </button>
                      <button
                        type="button"
                        onClick={() => setSetupMode('team')}
                        className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors ${
                          setupMode === 'team'
                            ? 'border-white/[0.45] bg-[#F2F2F3] text-[#0B0B0C]'
                            : 'border-white/[0.08] bg-[#0B0B0D] text-[#8E8E93] hover:text-white'
                        }`}
                      >
                        <Users className="h-3.5 w-3.5" aria-hidden="true" />
                        Team / Company
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <p className="text-xs font-medium text-[#A1A1AA]">2. Which AI agent / client?</p>
                    <div className="grid grid-cols-2 gap-2">
                      {(Object.keys(CLIENT_LABELS) as AgentClient[]).map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setClient(key)}
                          className={`rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors text-left ${
                            client === key
                              ? 'border-white/[0.34] bg-[#1C1C22] text-[#F2F2F3]'
                              : 'border-white/[0.08] bg-[#0B0B0D] text-[#8E8E93] hover:text-white'
                          }`}
                        >
                          <div>{CLIENT_LABELS[key].label}</div>
                          <div className="mt-0.5 font-mono text-[10px] opacity-60">{CLIENT_LABELS[key].configPath}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <p className="text-xs font-medium text-[#A1A1AA]">3. Where should memory live?</p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setStorage('local')}
                        className={`rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors ${
                          storage === 'local'
                            ? 'border-white/[0.34] bg-[#1C1C22] text-[#F2F2F3]'
                            : 'border-white/[0.08] bg-[#0B0B0D] text-[#8E8E93] hover:text-white'
                        }`}
                      >
                        This Device Only
                      </button>
                      <button
                        type="button"
                        onClick={() => setStorage('server')}
                        className={`rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors ${
                          storage === 'server'
                            ? 'border-white/[0.34] bg-[#1C1C22] text-[#F2F2F3]'
                            : 'border-white/[0.08] bg-[#0B0B0D] text-[#8E8E93] hover:text-white'
                        }`}
                      >
                        Local / Team Server
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/[0.08] bg-[#0B0B0D] p-3.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Terminal className="h-3.5 w-3.5 text-[#71717A] shrink-0" aria-hidden="true" />
                      <code className="font-mono text-xs text-[#E4E4E7] truncate">{recommendedCmd}</code>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(recommendedCmd, 'rec-cmd', 'start command')}
                      className="text-xs font-medium text-[#C7BAD4] hover:text-white shrink-0 whitespace-nowrap"
                    >
                      {copiedKey === 'rec-cmd' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7 flex flex-col">
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <div>
                      <p className="text-xs font-medium text-[#F2F2F3]">Generated MCP Config</p>
                      <p className="text-[11px] text-[#71717A]">
                        Paste into <span className="font-mono text-[#D4D4D8]">{CLIENT_LABELS[client].configPath}</span> or let <span className="font-mono text-[#D4D4D8]">npm run setup</span> write it.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(generatedJson, 'mcp-json', 'MCP JSON config')}
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#16161A] px-3.5 py-1.5 text-xs font-medium text-[#E4E4E7] hover:bg-[#1E1E24] shrink-0 whitespace-nowrap"
                    >
                      {copiedKey === 'mcp-json' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedKey === 'mcp-json' ? 'Copied JSON' : 'Copy JSON'}
                    </button>
                  </div>

                  <pre className="flex-1 min-h-[260px] overflow-auto whitespace-pre rounded-2xl border border-white/[0.08] bg-[#0B0B0D] p-5 font-mono text-xs leading-relaxed text-[#D4D4D8]">
                    {generatedJson}
                  </pre>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#63636B]">
                    <span>Works with Claude Code, Cursor, VS Code, Gemini &amp; any MCP client.</span>
                    <button
                      type="button"
                      onClick={() => onOpenDashboard({ mode: setupMode, tab: 'mcp' })}
                      className="font-medium text-[#D4D4D8] hover:text-white whitespace-nowrap"
                    >
                      Test live /mcp inspector →
                    </button>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* 5. GUARANTEES BENTO */}
        <section id="features" className="scroll-mt-24 border-t border-white/[0.07] py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <Reveal className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="max-w-xl">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8E8E93]">
                  Under the Hood
                </p>
                <h2 className="mt-2 text-3xl sm:text-4xl font-semibold tracking-tight text-[#F2F2F3]">
                  Minimal code. Serious memory guarantees.
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onOpenDashboard({ tab: 'discover' })}
                className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#141417] px-5 py-2.5 text-xs font-medium text-[#D4D4D8] hover:border-white/[0.24] hover:text-white transition-colors self-start sm:self-auto whitespace-nowrap"
              >
                <Compass className="h-4 w-4 text-[#C7BAD4]" aria-hidden="true" />
                Spin the Discover Dial
              </button>
            </Reveal>

            <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  icon: Database,
                  title: '4-Layer Recall',
                  body: 'Semantic, episodic, procedural, and working records ranked with recency and trust weighting.',
                },
                {
                  icon: Layers,
                  title: 'L0–L9 Fencing',
                  body: 'Untrusted memories stay boxed inside XML tags so injected text can never hijack your agent.',
                },
                {
                  icon: ArrowRightLeft,
                  title: 'Agent Handoffs',
                  body: 'Structured summaries, changed files, test counts, and blockers pass cleanly across tools.',
                },
                {
                  icon: Shield,
                  title: 'Zero-Trust Roles',
                  body: 'Personal isolation, team promotion approvals, expiring file leases, and instant revocation.',
                },
              ].map((feat, idx) => {
                const Icon = feat.icon;
                return (
                  <Reveal key={feat.title} delayMs={idx * 60}>
                    <div className="amf-card amf-card-interactive h-full rounded-2xl p-6 space-y-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-[#1B1B20] text-[#E4E4E7]">
                        <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      </div>
                      <h3 className="text-base font-semibold text-[#F2F2F3]">{feat.title}</h3>
                      <p className="text-sm leading-relaxed text-[#8E8E93]">{feat.body}</p>
                    </div>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        {/* 6. SIGN IN / LOCAL HOST BAND */}
        <section data-cairn-scene="5" className="py-16 sm:py-24 px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl">
            <Reveal>
              <div className="rounded-[24px] border border-white/[0.10] bg-[#111114]/70 backdrop-blur-md p-8 sm:p-14 text-center">
                <div className="mx-auto max-w-2xl space-y-5">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.12] bg-[#18181D] text-[#F2F2F3]">
                    <Lock className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight text-[#F2F2F3]">
                    Sign in locally. Keep every marker yours.
                  </h2>
                  <p className="text-sm sm:text-base text-[#8E8E93]">
                    No mandatory cloud account or API key walls. Open a local workspace profile right in your browser or self-host on <span className="font-mono text-[#E4E4E7]">localhost:3000</span>.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => onOpenSignIn('personal')}
                      className="amf-btn-primary inline-flex items-center gap-2 rounded-full px-7 py-3 text-sm font-semibold whitespace-nowrap"
                    >
                      Sign In &amp; Open Workspace
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenDashboard({ tab: 'discover' })}
                      className="rounded-full border border-white/[0.12] bg-[#161619] px-6 py-3 text-sm font-medium text-[#D4D4D8] hover:border-white/[0.24] hover:text-white transition-colors whitespace-nowrap"
                    >
                      Explore Credits &amp; Dial
                    </button>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* 7. DEMO SHOWCASE VIDEO (muted initially; unmutes & ducks site music on play; mutes on scroll up) */}
        <DemoVideoEndingSection />
      </main>

      <footer className="relative z-10 border-t border-white/[0.07] py-8 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-6xl flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#63636B]">
          <div className="flex items-center gap-2.5 text-[#D4D4D8]">
            <BrandMark size={16} />
            <span className="font-medium">{BRAND_NAME}</span>
            <span className="text-[#52525B]">· Quiet, device-local MCP memory</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#flow" className="hover:text-white transition-colors">Flow</a>
            <a href="#modes" className="hover:text-white transition-colors">Modes</a>
            <a href="#connect" className="hover:text-white transition-colors">Setup</a>
            <button type="button" onClick={() => onOpenDashboard({ tab: 'discover' })} className="hover:text-white transition-colors">
              Discover
            </button>
            <button type="button" onClick={() => onOpenSignIn('personal')} className="hover:text-white transition-colors">
              Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

function DemoVideoEndingSection() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoMuted, setVideoMuted] = useState(true);

  const notifySiteMusic = (active: boolean) => {
    window.dispatchEvent(new CustomEvent('cairn-video-audio', { detail: { active } }));
  };

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = true;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        // When user scrolls up / leaves the video section, mute video and restore site music
        if (!entry.isIntersecting && el) {
          if (!el.muted) {
            el.muted = true;
            setVideoMuted(true);
          }
          notifySiteMusic(false);
        }
      },
      { threshold: 0.2 },
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      notifySiteMusic(false);
    };
  }, []);

  return (
    <section id="demo-video" className="pb-20 sm:pb-28 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl">
        <Reveal>
          <div className="rounded-[24px] border border-white/[0.10] bg-[#111114]/80 backdrop-blur-md p-4 sm:p-6 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 px-2 pb-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#8E8E93]">
                  40s Matte 3D Showcase
                </p>
                <h3 className="mt-1 text-lg sm:text-xl font-semibold text-[#F2F2F3]">
                  Watch Cairn in action
                </h3>
              </div>
              <span className="rounded-full border border-white/[0.10] bg-[#18181D] px-3 py-1 font-mono text-[11px] text-[#A1A1AA]">
                {videoMuted ? 'Muted until played' : 'Video audio active'}
              </span>
            </div>

            <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#070708]">
              <video
                ref={videoRef}
                src="/cairn-demo.mp4"
                controls
                muted
                playsInline
                preload="metadata"
                onPlay={() => {
                  const el = videoRef.current;
                  if (!el) return;
                  el.muted = false;
                  el.volume = 0.85;
                  setVideoMuted(false);
                  notifySiteMusic(true);
                }}
                onPause={() => {
                  notifySiteMusic(false);
                }}
                onEnded={() => {
                  const el = videoRef.current;
                  if (el) {
                    el.muted = true;
                  }
                  setVideoMuted(true);
                  notifySiteMusic(false);
                }}
                onVolumeChange={() => {
                  const el = videoRef.current;
                  if (!el) return;
                  setVideoMuted(el.muted);
                  notifySiteMusic(!el.paused && !el.muted);
                }}
                className="w-full aspect-video object-cover block"
              />
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
