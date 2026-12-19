import { useEffect, useState } from 'react';
import { Copy, Layers, ShieldCheck } from 'lucide-react';
import type { ActorIdentity, ContextPacket } from '../engine/types';
import type { PromptTemplate } from '../engine/prompts';
import { amfApi } from '../lib/api';

interface ContextViewProps {
  actor: ActorIdentity;
  namespaceId: string;
  promptTemplates: PromptTemplate[];
  onNotice: (msg: string, tone?: 'info' | 'error') => void;
}

export function ContextView({
  actor,
  namespaceId,
  promptTemplates,
  onNotice,
}: ContextViewProps) {
  const [taskQuery, setTaskQuery] = useState('Implement Google authentication and fix refresh token concurrency');
  const [tokenBudget, setTokenBudget] = useState(320);
  const [packet, setPacket] = useState<ContextPacket | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<'stack' | 'raw' | 'templates'>('stack');
  const [selectedTemplateId, setSelectedTemplateId] = useState(promptTemplates[0]?.id ?? 'start_project_task');

  async function assemble() {
    setLoading(true);
    try {
      const next = await amfApi.assembleContext(actor, {
        namespaceId,
        taskQuery,
        tokenBudget,
      });
      setPacket(next);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to assemble context packet.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void assemble();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actor.userId, actor.agentId, namespaceId]);

  function copyText(text: string, label: string) {
    navigator.clipboard?.writeText(text).then(
      () => onNotice(`Copied ${label} to clipboard.`),
      () => onNotice('Clipboard permission denied.', 'error'),
    );
  }

  const budgetPct = packet ? Math.min(100, Math.round((packet.usedMemoryTokens / Math.max(1, packet.tokenBudget)) * 100)) : 0;
  const activeTemplate = promptTemplates.find((p) => p.id === selectedTemplateId) ?? promptTemplates[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.06] pb-6">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-white">10-Layer Context Assembler</h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            Separates platform rules (L0–L1), namespace identity (L2), files (L4), orchestration (L5), and untrusted retrieved memories (L7).
          </p>
        </div>
        {packet && (
          <button
            type="button"
            onClick={() => copyText(packet.assembledPrompt, 'assembled 10-layer prompt')}
            className="inline-flex items-center gap-2 rounded-full border border-white/[0.11] bg-white/[0.04] px-5 py-2.5 text-sm font-medium text-zinc-200 hover:bg-white/[0.09] hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copy Packet
          </button>
        )}
      </div>

      {/* Controls */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void assemble();
        }}
        className="amf-card rounded-2xl p-4 sm:p-5 space-y-4"
      >
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          <div className="lg:col-span-3">
            <label htmlFor="ctx-query" className="block text-xs font-medium text-zinc-400">
              Current Task Objective (L8)
            </label>
            <input
              id="ctx-query"
              value={taskQuery}
              onChange={(e) => setTaskQuery(e.target.value)}
              className="amf-input mt-1.5 w-full rounded-xl px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="ctx-budget" className="block text-xs font-medium text-zinc-400 tabular-nums">
              Memory Token Budget ({tokenBudget})
            </label>
            <input
              id="ctx-budget"
              type="range"
              min={80}
              max={1200}
              step={40}
              value={tokenBudget}
              onChange={(e) => setTokenBudget(Number(e.target.value))}
              className="mt-3.5 w-full accent-[#F2F2F3]"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-full border border-white/[0.06] bg-white/[0.04] p-1 overflow-x-auto touch-pan-x max-w-full">
            {[
              { id: 'stack', label: 'Layer Stack (L0–L9)' },
              { id: 'raw', label: 'Assembled Prompt' },
              { id: 'templates', label: 'Prompt Templates (9)' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveSubTab(t.id as 'stack' | 'raw' | 'templates')}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                  activeSubTab === t.id
                    ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={loading}
            className="amf-btn-primary inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-medium disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Layers className="h-4 w-4" aria-hidden="true" />
            {loading ? 'Assembling…' : 'Assemble Packet'}
          </button>
        </div>
      </form>

      {/* Token Budget Bar */}
      {packet && activeSubTab !== 'templates' && (
        <div className="amf-card rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-medium text-white">
              Context Budget Optimizer
            </span>
            <span className="font-mono text-xs text-zinc-400 tabular-nums break-words">
              {packet.usedMemoryTokens} / {packet.tokenBudget} tokens used · {packet.selectedMemories.length} kept · {packet.excludedMemories.length} excluded (saved ~{Math.max(0, packet.totalCandidateTokens - packet.usedMemoryTokens)} tokens)
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
            <div
              className="h-full rounded-full bg-[#C7BAD4] transition-all duration-300"
              style={{ width: `${budgetPct}%` }}
            />
          </div>
          {packet.excludedMemories.length > 0 && (
            <div className="pt-1 text-xs text-zinc-500">
              Excluded: {packet.excludedMemories.map((m) => `${m.memory.title} (~${m.estimatedTokens}t)`).join(' · ')}
            </div>
          )}
        </div>
      )}

      {/* Subviews */}
      {packet && activeSubTab === 'stack' && (
        <div className="space-y-3">
          {packet.layers.map((layer) => {
            const isUntrusted = layer.authority === 'untrusted_data';
            const isHighest = layer.authority === 'highest';
            return (
              <section
                key={layer.code}
                className={`rounded-2xl border p-4 sm:p-5 ${
                  isUntrusted
                    ? 'border-amber-400/25 bg-amber-500/[0.05]'
                    : isHighest
                      ? 'border-white/[0.18] bg-[#16161B]'
                      : 'amf-card'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className={`font-mono text-xs font-semibold ${isUntrusted ? 'text-amber-300' : 'text-[#C7BAD4]'}`}>
                      {layer.code}
                    </span>
                    <h2 className="text-sm font-semibold text-white">{layer.name}</h2>
                    {isUntrusted && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-300">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Fenced Untrusted Data
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-xs text-zinc-500 tabular-nums">
                    ~{layer.estimatedTokens} tokens
                  </span>
                </div>
                <pre className="mt-3 whitespace-pre-wrap break-words rounded-xl border border-white/[0.06] bg-[#0A0A0D] p-4 font-mono text-xs leading-relaxed text-zinc-300">
                  {layer.content}
                </pre>
              </section>
            );
          })}
        </div>
      )}

      {packet && activeSubTab === 'raw' && (
        <section className="amf-card rounded-2xl p-5">
          <pre className="max-h-[600px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-white/[0.06] bg-[#0A0A0D] p-5 font-mono text-xs leading-relaxed text-zinc-200">
            {packet.assembledPrompt}
          </pre>
        </section>
      )}

      {activeSubTab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="amf-card rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
            {promptTemplates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setSelectedTemplateId(tpl.id)}
                className={`block w-full px-4 py-3 text-left transition-colors ${
                  tpl.id === activeTemplate.id
                    ? 'bg-[#1D1D23] text-white'
                    : 'hover:bg-white/[0.03] text-zinc-300'
                }`}
              >
                <div className={`text-sm font-medium ${tpl.id === activeTemplate.id ? 'text-[#F2F2F3]' : 'text-zinc-200'}`}>
                  {tpl.name}
                </div>
                <div className="mt-0.5 text-xs text-zinc-500">{tpl.category} · {tpl.id}</div>
              </button>
            ))}
          </div>
          <div className="amf-card lg:col-span-2 rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#C7BAD4]">{activeTemplate.category} · {activeTemplate.id}</p>
                <h2 className="mt-1 text-lg font-semibold text-white">{activeTemplate.name}</h2>
                <p className="mt-1 text-sm text-zinc-400">{activeTemplate.description}</p>
              </div>
              <button
                type="button"
                onClick={() => copyText(activeTemplate.body, activeTemplate.name)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.11] bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.09] hover:text-white shrink-0 whitespace-nowrap"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy
              </button>
            </div>
            <div className="text-xs text-zinc-500 break-words">
              Arguments: <span className="font-mono text-zinc-300">{activeTemplate.arguments.join(', ')}</span>
            </div>
            <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-xl border border-white/[0.06] bg-[#0A0A0D] p-4 font-mono text-xs leading-relaxed text-zinc-300">
              {activeTemplate.body}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
