import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  ChevronLeft,
  ChevronRight,
  Compass,
  Database,
  Download,
  FolderGit2,
  Layers,
  LayoutDashboard,
  Menu,
  RotateCcw,
  Shield,
  Upload,
  X,
} from 'lucide-react';
import type { ActorIdentity } from './engine/types';
import { amfApi, type BootstrapData, type WorkspaceSnapshot } from './lib/api';
import { OverviewView } from './components/OverviewView';
import { MemoryView } from './components/MemoryView';
import { ContextView } from './components/ContextView';
import { HandoffsView } from './components/HandoffsView';
import { OrchestrationView } from './components/OrchestrationView';
import { McpSecurityView } from './components/McpSecurityView';
import { DiscoverView } from './components/DiscoverView';
import { LandingPage } from './components/LandingPage';
import { QpieIntro } from './components/QpieIntro';
import { BackgroundMusic } from './components/BackgroundMusic';
import { BrandMark, BRAND_NAME } from './components/BrandMark';
import type { SetupMode } from './lib/mcpConfig';

declare global {
  interface Window {
    CairnBG?: {
      init: (opts?: Record<string, unknown>) => {
        supported: boolean;
        preview: (x: number | null) => void;
        setQuality: (q: number) => void;
        destroy: () => void;
      } | null;
    };
    __cairnBG?: {
      supported: boolean;
      preview: (x: number | null) => void;
      setQuality: (q: number) => void;
      destroy: () => void;
    } | null;
  }
}

type TabId = 'overview' | 'discover' | 'memories' | 'context' | 'handoffs' | 'orchestration' | 'mcp';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'discover', label: 'Discover', icon: Compass },
  { id: 'memories', label: 'Memory Fabric', icon: Database },
  { id: 'context', label: 'Context Stack', icon: Layers },
  { id: 'handoffs', label: 'Handoffs', icon: ArrowRightLeft },
  { id: 'orchestration', label: 'Files & Tasks', icon: FolderGit2 },
  { id: 'mcp', label: 'MCP & Security', icon: Shield },
];

export default function App() {
  const [showIntro, setShowIntro] = useState(true);
  const handleIntroDone = useCallback(() => setShowIntro(false), []);
  const [view, setView] = useState<'landing' | 'app'>('landing');
  const [signInOpen, setSignInOpen] = useState(false);
  const [signInMode, setSignInMode] = useState<SetupMode>('personal');
  const [signInUserId, setSignInUserId] = useState('user_elena');
  const [actor, setActor] = useState<ActorIdentity>({
    userId: 'user_elena',
    agentId: 'agent_astra',
  });
  const [activeNamespaceId, setActiveNamespaceId] = useState<string>('ns_proj_commerce');
  const [tab, setTab] = useState<TabId>('overview');
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [bootstrap, setBootstrap] = useState<BootstrapData | null>(null);
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [accessDeniedMessage, setAccessDeniedMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ msg: string; tone: 'info' | 'error' } | null>(null);

  const pushNotice = useCallback((msg: string, tone: 'info' | 'error' = 'info') => {
    setNotice({ msg, tone });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.msg === msg ? null : curr));
    }, 5500);
  }, []);

  const loadData = useCallback(async (targetActor: ActorIdentity, targetNsId: string) => {
    setLoading(true);
    setAccessDeniedMessage(null);
    try {
      const boot = await amfApi.bootstrap(targetActor);
      setBootstrap(boot);

      const nsToFetch = targetNsId || boot.accessibleNamespaces[0]?.id || 'ns_proj_commerce';
      try {
        const snap = await amfApi.snapshot(targetActor, nsToFetch);
        setSnapshot(snap);
        setActiveNamespaceId((prev) => (prev === nsToFetch ? prev : nsToFetch));
      } catch (snapErr) {
        setSnapshot(null);
        setAccessDeniedMessage(snapErr instanceof Error ? snapErr.message : 'Access denied.');
      }
    } catch (err) {
      pushNotice(err instanceof Error ? err.message : 'Failed to load workspace.', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushNotice]);

  useEffect(() => {
    void loadData(actor, activeNamespaceId);
  }, [actor, activeNamespaceId, loadData]);

  // Mount mandatory scroll-driven WebGL2 particle background (cairn-scroll-bg.js)
  useEffect(() => {
    const bg = window.CairnBG?.init({
      zIndex: 0,
      blend: 'normal',
      rail: true,
      grain: true,
      aura: true,
      mouse: true,
      intensity: 1.0,
    });
    return () => {
      bg?.destroy();
    };
  }, []);

  // On landing, hand control back to scroll scenes 0..5 with right-edge trail dots.
  // Inside the dashboard, hold ambient Topology scene (1) and hide the scene rail.
  useEffect(() => {
    document.body.classList.toggle('cairn-in-app', view === 'app');
    window.__cairnBG?.preview(view === 'app' ? 1 : null);
    const raf = window.requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
    });
    return () => {
      window.cancelAnimationFrame(raf);
      document.body.classList.remove('cairn-in-app');
    };
  }, [view]);

  function handleActorChange(nextUserId: string, nextAgentId: string) {
    setActor({ userId: nextUserId, agentId: nextAgentId });
  }

  async function handleResetDemo() {
    try {
      await amfApi.resetDemo(actor);
      pushNotice('Device-local workspace reset to default seed state.');
      const isDefault =
        actor.userId === 'user_elena' &&
        actor.agentId === 'agent_astra' &&
        activeNamespaceId === 'ns_proj_commerce';
      if (isDefault) {
        void loadData({ userId: 'user_elena', agentId: 'agent_astra' }, 'ns_proj_commerce');
      } else {
        setActor({ userId: 'user_elena', agentId: 'agent_astra' });
        setActiveNamespaceId('ns_proj_commerce');
      }
    } catch (err) {
      pushNotice(err instanceof Error ? err.message : 'Reset failed.', 'error');
    }
  }

  function handleExportBackup() {
    const json = amfApi.exportLocalJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cairn-backup.json';
    a.click();
    URL.revokeObjectURL(url);
    pushNotice('Exported local workspace backup JSON.');
  }

  function handleImportBackup(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        amfApi.importLocalJson(String(reader.result ?? ''));
        pushNotice('Imported backup into this device’s local storage.');
        void loadData(actor, activeNamespaceId);
      } catch (err) {
        pushNotice(err instanceof Error ? err.message : 'Invalid backup file.', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  const activeNav = NAV_ITEMS.find((item) => item.id === tab)!;

  const badgeCount = (id: TabId): number | null => {
    if (!snapshot) return null;
    if (id === 'memories') return snapshot.memories.filter((m) => m.status === 'active').length;
    if (id === 'handoffs') return snapshot.handoffs.length || null;
    if (id === 'orchestration') {
      const pending = snapshot.approvals.filter((a) => a.status === 'pending').length;
      return pending > 0 ? pending : null;
    }
    return null;
  };

  const renderSidebar = (collapsed: boolean, isMobile = false) => (
    <div className="amf-panel relative flex h-full flex-col justify-between rounded-[26px] overflow-hidden backdrop-blur-xl">
      <div className={`flex-1 overflow-y-auto overflow-x-hidden ${collapsed ? 'px-2.5 py-5' : 'px-3.5 py-3'} space-y-2.5`}>
        {/* Brand Row — click returns cleanly to Landing Page */}
        <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between px-2'}`}>
          <button
            type="button"
            onClick={() => {
              setView('landing');
              setMobileMenuOpen(false);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            title="Back to landing page"
            className="flex items-center gap-2.5 min-w-0 hover:opacity-90 transition-opacity"
          >
            <BrandMark size={20} />
            {!collapsed && (
              <span className="font-display text-[15px] font-semibold tracking-tight text-[#F2F2F3] whitespace-nowrap truncate">
                {BRAND_NAME}
              </span>
            )}
          </button>
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="rounded-full p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Navigation Links — matching the sleek floating rail & glowing active capsule */}
        <nav aria-label="Primary navigation" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            const count = badgeCount(item.id);
            return (
              <button
                key={item.id}
                type="button"
                title={collapsed ? item.label : undefined}
                aria-label={item.label}
                onClick={() => {
                  setTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`group relative flex w-full items-center transition-all duration-200 ${
                  collapsed
                    ? 'h-12 w-12 mx-auto justify-center rounded-full'
                    : 'h-9 justify-between rounded-full px-3.5'
                } ${
                  active
                    ? 'amf-nav-active'
                    : 'border border-transparent text-zinc-400 hover:bg-white/[0.045] hover:text-zinc-100'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className={`amf-nav-glow-bar absolute top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-full ${
                      collapsed ? '-left-[11px]' : '-left-[15px]'
                    }`}
                  />
                )}
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                      active ? 'text-[#F2F2F3]' : 'text-zinc-400 group-hover:text-zinc-200'
                    }`}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  {!collapsed && (
                    <span className={`text-[13.5px] whitespace-nowrap truncate ${active ? 'font-medium text-white' : 'font-normal'}`}>
                      {item.label}
                    </span>
                  )}
                </span>
                {!collapsed && count !== null && (
                  <span className="font-mono text-[11px] tabular-nums rounded-full bg-white/[0.08] px-2 py-0.5 text-zinc-300 shrink-0">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Namespaces & Identity (visible when expanded) */}
        {!collapsed && bootstrap && (
          <>
            <div className="border-t border-white/[0.06] pt-2.5 space-y-1">
              <p className="px-2.5 text-[11px] font-medium text-zinc-500">Namespaces</p>
              <div className="space-y-0.5">
                {bootstrap.accessibleNamespaces.map((ns) => {
                  const isActive = activeNamespaceId === ns.id && !accessDeniedMessage;
                  return (
                    <button
                      key={ns.id}
                      type="button"
                      onClick={() => {
                        setActiveNamespaceId(ns.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors ${
                        isActive
                          ? 'bg-white/[0.08] text-white font-medium'
                          : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                      }`}
                    >
                      <span className="truncate pr-2">{ns.name}</span>
                      <span className="font-mono text-[10px] text-zinc-500 shrink-0">
                        {ns.scopeType === 'organization' ? 'org' : ns.scopeType}
                      </span>
                    </button>
                  );
                })}
                {bootstrap.accessibleNamespaces.length === 0 && (
                  <p className="px-2.5 text-xs text-red-400">
                    No accessible namespaces (agent revoked or unauthorized).
                  </p>
                )}
              </div>
            </div>

            <div className="border-t border-white/[0.06] pt-2.5 space-y-1.5 px-1">
              <p className="px-1.5 text-[11px] font-medium text-zinc-500">Caller Identity</p>
              <div className="space-y-0.5">
                <label htmlFor="actor-user" className="block px-1.5 text-[11px] text-zinc-500">User</label>
                <select
                  id="actor-user"
                  value={actor.userId}
                  onChange={(e) => {
                    const nextUserId = e.target.value;
                    const matchingAgent = bootstrap.agents.find((a) => a.ownerUserId === nextUserId && a.status === 'active');
                    handleActorChange(nextUserId, matchingAgent?.id ?? actor.agentId);
                  }}
                  className="amf-input w-full rounded-xl px-3 py-1.5 text-xs"
                >
                  {bootstrap.users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.displayName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-0.5">
                <label htmlFor="actor-agent" className="block px-1.5 text-[11px] text-zinc-500">Agent</label>
                <select
                  id="actor-agent"
                  value={actor.agentId}
                  onChange={(e) => handleActorChange(actor.userId, e.target.value)}
                  className="amf-input w-full rounded-xl px-3 py-1.5 text-xs"
                >
                  {bootstrap.agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}{a.status === 'revoked' ? ' (revoked)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Bottom Utilities */}
      <div className={`border-t border-white/[0.06] ${collapsed ? 'p-2.5 space-y-2' : 'px-3.5 py-3 space-y-2'}`}>
        {!collapsed && (
          <>
            <p className="text-[11px] leading-snug text-zinc-500 px-1">
              Stored on this device only. Zero keys required.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleExportBackup}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.09] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/[0.07] hover:text-white transition-colors"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export
              </button>
              <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/[0.09] bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/[0.07] hover:text-white transition-colors">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Import
                <input type="file" accept="application/json" onChange={handleImportBackup} className="sr-only" />
              </label>
            </div>
            <button
              type="button"
              onClick={handleResetDemo}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-400 hover:bg-white/[0.07] hover:text-white transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset Demo
            </button>
          </>
        )}

        {!isMobile && (
          <button
            type="button"
            onClick={() => setRailCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`flex items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors ${
              collapsed ? 'h-10 w-10 mx-auto rounded-full' : 'w-full py-1.5 text-xs gap-1.5'
            }`}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <>
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Compact Rail
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );

  function openDashboard(opts?: { mode?: SetupMode; tab?: 'overview' | 'discover' | 'mcp' }) {
    if (opts?.mode === 'personal') {
      setActor({ userId: 'user_elena', agentId: 'agent_astra' });
      setActiveNamespaceId('ns_personal_elena');
    } else if (opts?.mode === 'team') {
      setActor({ userId: 'user_elena', agentId: 'agent_astra' });
      setActiveNamespaceId('ns_proj_commerce');
    }
    if (opts?.tab) {
      setTab(opts.tab);
    }
    setView('app');
    window.scrollTo({ top: 0 });
  }

  function handleOpenSignIn(defaultMode: SetupMode = 'personal') {
    setSignInMode(defaultMode);
    setSignInUserId(defaultMode === 'team' ? 'user_marcus' : 'user_elena');
    setSignInOpen(true);
  }

  function handleConfirmSignIn(e: React.FormEvent) {
    e.preventDefault();
    const matchedAgent =
      bootstrap?.agents.find((a) => a.ownerUserId === signInUserId && a.status === 'active')?.id ??
      (signInUserId === 'user_marcus'
        ? 'agent_claude_marcus'
        : signInUserId === 'user_priya'
          ? 'agent_codex_priya'
          : 'agent_astra');
    setActor({ userId: signInUserId, agentId: matchedAgent });
    const nextNs =
      signInUserId === 'user_priya'
        ? 'ns_proj_gateway'
        : signInMode === 'personal' && signInUserId === 'user_elena'
          ? 'ns_personal_elena'
          : 'ns_proj_commerce';
    setActiveNamespaceId(nextNs);
    setTab('overview');
    setSignInOpen(false);
    setView('app');
    pushNotice(
      `Signed in locally as ${bootstrap?.users.find((u) => u.id === signInUserId)?.displayName ?? signInUserId} (${signInMode} mode).`,
    );
    window.scrollTo({ top: 0 });
  }

  if (view === 'landing') {
    return (
      <>
        {showIntro && <QpieIntro onDone={handleIntroDone} />}
        <BackgroundMusic />
        <LandingPage
          onOpenDashboard={openDashboard}
          onOpenSignIn={handleOpenSignIn}
          onNotice={pushNotice}
        />

        {notice && (
          <div
            role="status"
            className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border px-4 py-2.5 text-xs flex items-center gap-3 ${
              notice.tone === 'error'
                ? 'border-red-500/35 bg-[#1B1011] text-red-200'
                : 'border-white/[0.16] bg-[#16161A] text-[#F2F2F3]'
            }`}
          >
            <span>{notice.msg}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss message" className="opacity-70 hover:opacity-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {signInOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="signin-modal-title"
              className="w-full max-w-md rounded-[26px] border border-white/[0.10] bg-[#121216] p-6 sm:p-7 shadow-[0_30px_80px_rgba(0,0,0,0.7)]"
            >
              <div className="flex items-center justify-between border-b border-white/[0.07] pb-4">
                <div>
                  <h2 id="signin-modal-title" className="text-lg font-semibold text-white">Sign in locally</h2>
                  <p className="text-xs text-zinc-500 mt-0.5">No password or cloud account — stored on this device.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSignInOpen(false)}
                  aria-label="Close sign in dialog"
                  className="rounded-full p-1.5 text-zinc-500 hover:bg-white/10 hover:text-white transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleConfirmSignIn} className="mt-5 space-y-5">
                <div className="space-y-2">
                  <p className="text-xs font-medium text-zinc-400">Workspace mode</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSignInMode('personal')}
                      className={`rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors ${
                        signInMode === 'personal'
                          ? 'border-white/[0.4] bg-[#F2F2F3] text-[#0B0B0C]'
                          : 'border-white/[0.08] bg-[#0B0B0D] text-[#8E8E93] hover:text-white'
                      }`}
                    >
                      Personal Memory
                    </button>
                    <button
                      type="button"
                      onClick={() => setSignInMode('team')}
                      className={`rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors ${
                        signInMode === 'team'
                          ? 'border-white/[0.4] bg-[#F2F2F3] text-[#0B0B0C]'
                          : 'border-white/[0.08] bg-[#0B0B0D] text-[#8E8E93] hover:text-white'
                      }`}
                    >
                      Team / Company
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="signin-profile" className="block text-xs font-medium text-zinc-400">
                    Choose local profile
                  </label>
                  <select
                    id="signin-profile"
                    value={signInUserId}
                    onChange={(e) => setSignInUserId(e.target.value)}
                    className="amf-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                  >
                    <option value="user_elena">Elena Park (Owner · Personal + Team)</option>
                    <option value="user_marcus">Marcus Chen (Teammate · Shared Project)</option>
                    <option value="user_priya">Priya Nair (API Gateway Team · Isolated)</option>
                  </select>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSignInOpen(false)}
                    className="rounded-full border border-white/[0.11] bg-white/[0.04] px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/[0.08]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="amf-btn-lavender rounded-full px-5 py-2 text-xs font-semibold"
                  >
                    Enter Workspace
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen flex gap-2 sm:gap-3 p-2 sm:p-2.5 lg:p-3.5 text-[#F2F2F3]">
      {showIntro && <QpieIntro onDone={handleIntroDone} />}
        <BackgroundMusic />
      {/* Desktop Floating Rounded Rail (Expanded or Collapsed) */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-3.5 h-[calc(100vh-1.75rem)] transition-[width] duration-200 ease-out ${
          railCollapsed ? 'w-[74px]' : 'w-[264px]'
        }`}
      >
        {renderSidebar(railCollapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex p-3">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full">
            {renderSidebar(false, true)}
          </aside>
        </div>
      )}

      {/* Floating Rounded Main Panel */}
      <div className="amf-panel flex-1 min-w-0 flex flex-col rounded-[20px] sm:rounded-[26px] overflow-hidden min-h-[calc(100vh-1rem)] sm:min-h-[calc(100vh-1.75rem)]">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 sm:gap-4 border-b border-white/[0.06] bg-[#121216]/80 backdrop-blur-xl px-4 sm:px-5 lg:px-8 h-14">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-full p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-zinc-500 truncate hidden sm:inline">
                {snapshot?.namespace.name ?? activeNamespaceId}
              </span>
              <span className="text-zinc-700 hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-medium text-white whitespace-nowrap">{activeNav.label}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setView('landing');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="rounded-full border border-white/[0.09] bg-white/[0.03] px-3.5 py-1.5 text-xs font-medium text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Home
          </button>
        </header>

        {notice && (
          <div
            role="status"
            className={`mx-4 sm:mx-5 lg:mx-8 mt-4 rounded-xl border px-3.5 sm:px-4 py-2.5 text-sm flex items-center justify-between gap-3 ${
              notice.tone === 'error'
                ? 'border-red-500/30 bg-[#1B1011] text-red-200'
                : 'border-white/[0.14] bg-[#16161A] text-[#F2F2F3]'
            }`}
          >
            <span>{notice.msg}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss message"
              className="shrink-0 opacity-70 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <main className="flex-1 px-4 sm:px-5 lg:px-8 py-4 sm:py-6 max-w-6xl w-full mx-auto">
          {loading && !snapshot && !accessDeniedMessage && (
            <div className="amf-card rounded-2xl p-8 text-sm text-zinc-400">
              Loading namespace state…
            </div>
          )}

          {accessDeniedMessage && (
            <section className="rounded-2xl border border-red-500/30 bg-red-950/20 p-8 max-w-xl space-y-4">
              <p className="text-xs font-semibold text-red-400">403 Access Denied · Isolation Enforced</p>
              <h1 className="text-xl font-semibold text-white">Namespace authorization failed</h1>
              <p className="text-sm text-zinc-300">{accessDeniedMessage}</p>
              {bootstrap && bootstrap.accessibleNamespaces.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveNamespaceId(bootstrap.accessibleNamespaces[0].id)}
                  className="amf-btn-primary rounded-full px-5 py-2 text-sm font-medium"
                >
                  Switch to {bootstrap.accessibleNamespaces[0].name}
                </button>
              )}
            </section>
          )}

          {!accessDeniedMessage && bootstrap && snapshot && (
            <>
              {tab === 'overview' && (
                <OverviewView
                  actor={actor}
                  snapshot={snapshot}
                  users={bootstrap.users}
                  agents={bootstrap.agents}
                  onNavigate={setTab}
                  onRefresh={() => void loadData(actor, activeNamespaceId)}
                />
              )}
              {tab === 'discover' && (
                <DiscoverView onNavigate={setTab} onNotice={pushNotice} />
              )}
              {tab === 'memories' && (
                <MemoryView
                  actor={actor}
                  snapshot={snapshot}
                  namespaces={bootstrap.accessibleNamespaces}
                  allNamespacesSummary={bootstrap.allNamespacesSummary}
                  users={bootstrap.users}
                  agents={bootstrap.agents}
                  onRefresh={() => void loadData(actor, activeNamespaceId)}
                  onNotice={pushNotice}
                />
              )}
              {tab === 'context' && (
                <ContextView
                  actor={actor}
                  namespaceId={snapshot.namespace.id}
                  promptTemplates={bootstrap.promptTemplates}
                  onNotice={pushNotice}
                />
              )}
              {tab === 'handoffs' && (
                <HandoffsView
                  actor={actor}
                  snapshot={snapshot}
                  users={bootstrap.users}
                  agents={bootstrap.agents}
                  onRefresh={() => void loadData(actor, activeNamespaceId)}
                  onNotice={pushNotice}
                />
              )}
              {tab === 'orchestration' && (
                <OrchestrationView
                  actor={actor}
                  snapshot={snapshot}
                  agents={bootstrap.agents}
                  onRefresh={() => void loadData(actor, activeNamespaceId)}
                  onNotice={pushNotice}
                />
              )}
              {tab === 'mcp' && (
                <McpSecurityView
                  actor={actor}
                  snapshot={snapshot}
                  users={bootstrap.users}
                  agents={bootstrap.agents}
                  onRefresh={() => void loadData(actor, activeNamespaceId)}
                  onNotice={pushNotice}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
