import React, { useEffect, useState } from 'react';
import { FileText, Loader2, Plus, Rocket, RotateCcw, Sparkles, Trash2, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  evolveGenerationApi,
  fetchLevelGenDefaults,
  fetchProviderModelsApi,
  startGenerationApi,
} from '../../lib/levelgenApi';
import type {
  DefaultPrompts,
  GenerationRecord,
  LlmProviderRecord,
  ModelOption,
  ProviderSlot,
  SessionRecord,
} from '../../types/levelgen';
import { ModelSelect } from './ModelSelect';

const LAST_CONFIG_KEY = 'wishwalk_levelgen_last_config';

interface SavedConfig {
  targetCount?: number;
  concurrency?: number;
  designerPool?: ProviderSlot[];
  solverPool?: ProviderSlot[];
  criticPool?: ProviderSlot[];
  evolverProviderId?: string;
  evolverModel?: string;
  gmProviderId?: string;
  gmModel?: string;
  docIds?: string[];
}

function loadSavedConfig(): SavedConfig {
  try {
    const raw = localStorage.getItem(LAST_CONFIG_KEY);
    return raw ? (JSON.parse(raw) as SavedConfig) : {};
  } catch {
    return {};
  }
}

export interface SourceGenStats {
  comments: number;
  summaries: number;
  up: number;
  down: number;
  hof: number;
  topCats: Array<[string, number]>;
}

interface NewGenerationModalProps {
  open: boolean;
  launchMode: 'new-session' | 'refine-next';
  nextNumber: number;
  sessionId?: string;
  defaultSessionName?: string;
  survivorCount?: number;
  discardedCount?: number;
  providers: LlmProviderRecord[];
  defaults: DefaultPrompts | null;
  sourceGen?: GenerationRecord | null;
  sourceStats?: SourceGenStats | null;
  onClose: () => void;
  onStarted: (res: { generation: GenerationRecord; session: SessionRecord }) => void;
}

export const NewGenerationModal: React.FC<NewGenerationModalProps> = ({
  open,
  launchMode,
  nextNumber,
  sessionId,
  defaultSessionName,
  survivorCount = 0,
  discardedCount = 0,
  providers,
  defaults,
  sourceGen,
  sourceStats,
  onClose,
  onStarted,
}) => {
  const { files } = useWorkspace();
  const ideaFiles = files.filter((f) => f.type === 'idea');
  const defaultProvId = providers[0]?.id || 'codex-default';
  const isRefine = launchMode === 'refine-next' && Boolean(sourceGen);

  const [sessionName, setSessionName] = useState('');
  const [roundNote, setRoundNote] = useState('');
  const [targetCount, setTargetCount] = useState(10);
  const [concurrency, setConcurrency] = useState(3);
  const [designerPool, setDesignerPool] = useState<ProviderSlot[]>([{ providerId: defaultProvId, model: '' }]);
  const [solverPool, setSolverPool] = useState<ProviderSlot[]>([{ providerId: defaultProvId, model: '' }]);
  const [criticPool, setCriticPool] = useState<ProviderSlot[]>([{ providerId: defaultProvId, model: '' }]);
  const [evolverProviderId, setEvolverProviderId] = useState(defaultProvId);
  const [evolverModel, setEvolverModel] = useState('');
  const [gmProviderId, setGmProviderId] = useState(defaultProvId);
  const [gmModel, setGmModel] = useState('');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [showDocPicker, setShowDocPicker] = useState(true);
  const [designerPrompt, setDesignerPrompt] = useState('');
  const [solverPrompt, setSolverPrompt] = useState('');
  const [criticPrompt, setCriticPrompt] = useState('');
  const [gmPrompt, setGmPrompt] = useState('');
  const [designerFeedback, setDesignerFeedback] = useState('');
  const [solverFeedback, setSolverFeedback] = useState('');
  const [criticFeedback, setCriticFeedback] = useState('');
  const [evolutionNotes, setEvolutionNotes] = useState('');
  const [evolvedFromGenId, setEvolvedFromGenId] = useState<string | null>(null);
  const [evolving, setEvolving] = useState(false);
  const [evolveError, setEvolveError] = useState('');
  const [showDiff, setShowDiff] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [liveModelsByProvider, setLiveModelsByProvider] = useState<Record<string, ModelOption[]>>({});

  useEffect(() => {
    if (!open) return;
    const saved = loadSavedConfig();
    const validProv = (id?: string) =>
      id && providers.some((p) => p.id === id) ? id : defaultProvId;
    const normalizePool = (
      savedPool: ProviderSlot[] | undefined,
      fbId: string | undefined
    ): ProviderSlot[] => {
      const filtered = (savedPool || []).filter((s) => providers.some((p) => p.id === s.providerId));
      if (filtered.length > 0) return filtered;
      return [{ providerId: validProv(fbId), model: '' }];
    };

    setSessionName(defaultSessionName || '');
    setRoundNote('');
    setTargetCount(saved.targetCount ?? 10);
    setConcurrency(saved.concurrency ?? 3);
    setDesignerPool(normalizePool(saved.designerPool, sourceGen?.designerProviderId));
    setSolverPool(normalizePool(saved.solverPool, sourceGen?.solverProviderId));
    setCriticPool(normalizePool(saved.criticPool, sourceGen?.criticProviderId));
    setEvolverProviderId(validProv(saved.evolverProviderId || sourceGen?.evolverProviderId));
    setEvolverModel(saved.evolverModel || '');
    setGmProviderId(validProv(saved.gmProviderId || sourceGen?.gmProviderId || sourceGen?.solverProviderId));
    setGmModel(saved.gmModel || sourceGen?.gmModel || '');
    const allIdeaIds = ideaFiles.map((f) => f.id);
    setSelectedDocIds(
      saved.docIds
        ? saved.docIds.filter((id) => allIdeaIds.includes(id))
        : allIdeaIds
    );
    if (isRefine && sourceGen) {
      setDesignerPrompt(sourceGen.designerPrompt);
      setSolverPrompt(sourceGen.solverPrompt);
      setCriticPrompt(sourceGen.criticPrompt);
      setGmPrompt(sourceGen.gmPrompt || defaults?.gmPrompt || '');
    } else {
      setDesignerPrompt(defaults?.designerPrompt ?? '');
      setSolverPrompt(defaults?.solverPrompt ?? '');
      setCriticPrompt(defaults?.criticPrompt ?? '');
      setGmPrompt(defaults?.gmPrompt ?? '');
    }
    setDesignerFeedback('');
    setSolverFeedback('');
    setCriticFeedback('');
    setEvolutionNotes('');
    setEvolvedFromGenId(null);
    setEvolving(false);
    setEvolveError('');
    setShowDiff(false);
    setError('');
  }, [open, launchMode, isRefine, sourceGen, defaults, defaultProvId, providers, defaultSessionName]);

  // Fetch live model presets for all providers once modal opens
  useEffect(() => {
    if (!open || providers.length === 0) return;
    let cancelled = false;
    for (const p of providers) {
      if (liveModelsByProvider[p.id]) continue;
      void fetchProviderModelsApi(p.id)
        .then((models) => {
          if (!cancelled && models.length > 0) {
            setLiveModelsByProvider((prev) => ({ ...prev, [p.id]: models }));
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [open, providers]);

  if (!open) return null;

  const getKind = (providerId: string) =>
    providers.find((p) => p.id === providerId)?.kind || 'openai_compat';

  const handleResetToDefaults = async () => {
    setEvolveError('');
    try {
      const fresh = await fetchLevelGenDefaults();
      setDesignerPrompt(fresh.designerPrompt);
      setSolverPrompt(fresh.solverPrompt);
      setCriticPrompt(fresh.criticPrompt);
      setGmPrompt(fresh.gmPrompt ?? '');
      setEvolutionNotes('');
      setEvolvedFromGenId(null);
      setShowDiff(false);
    } catch {
      if (defaults) {
        setDesignerPrompt(defaults.designerPrompt);
        setSolverPrompt(defaults.solverPrompt);
        setCriticPrompt(defaults.criticPrompt);
        setGmPrompt(defaults.gmPrompt ?? '');
        setEvolutionNotes('');
        setEvolvedFromGenId(null);
        setShowDiff(false);
      }
    }
  };

  const handleEvolveInPlace = async () => {
    if (!sourceGen) return;
    setEvolving(true);
    setEvolveError('');
    try {
      const res = await evolveGenerationApi(sourceGen.id, {
        designerFeedback,
        solverFeedback,
        criticFeedback,
        evolverProviderId,
        evolverModel: evolverModel || undefined,
      });
      setDesignerPrompt(res.designerPrompt);
      setSolverPrompt(res.solverPrompt);
      setCriticPrompt(res.criticPrompt);
      setEvolutionNotes(res.changeSummary || '');
      setEvolvedFromGenId(sourceGen.id);
      setShowDiff(true);
    } catch (err) {
      setEvolveError(err instanceof Error ? err.message : '프롬프트 진화 실패');
    } finally {
      setEvolving(false);
    }
  };

  const handleStart = async () => {
    setStarting(true);
    setError('');
    try {
      const cfg: SavedConfig = {
        targetCount,
        concurrency,
        designerPool,
        solverPool,
        criticPool,
        evolverProviderId,
        evolverModel,
        gmProviderId,
        gmModel,
        docIds: selectedDocIds,
      };
      try {
        localStorage.setItem(LAST_CONFIG_KEY, JSON.stringify(cfg));
      } catch {}

      const dLead = designerPool[0] || { providerId: defaultProvId, model: '' };
      const sLead = solverPool[0] || { providerId: defaultProvId, model: '' };
      const cLead = criticPool[0] || { providerId: defaultProvId, model: '' };

      const result = await startGenerationApi({
        sessionId: isRefine ? sessionId || sourceGen?.sessionId : undefined,
        sessionName: isRefine ? undefined : sessionName.trim() || undefined,
        mode: isRefine ? 'refine' : 'fresh',
        roundNote: isRefine ? roundNote.trim() : undefined,
        targetCount: isRefine ? survivorCount : targetCount,
        concurrency,
        designerPrompt,
        solverPrompt,
        criticPrompt,
        gmPrompt,
        designerProviderId: dLead.providerId,
        designerModel: dLead.model,
        solverProviderId: sLead.providerId,
        solverModel: sLead.model,
        criticProviderId: cLead.providerId,
        criticModel: cLead.model,
        evolverProviderId,
        evolverModel,
        gmProviderId,
        gmModel,
        designerPool,
        solverPool,
        criticPool,
        docIds: selectedDocIds,
        parentGenerationId: isRefine ? sourceGen?.id || null : evolvedFromGenId || null,
        evolutionNotes,
      });
      onStarted(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : '세대 양산 시작 실패');
    } finally {
      setStarting(false);
    }
  };

  const renderPoolEditor = (
    label: string,
    pool: ProviderSlot[],
    setPool: React.Dispatch<React.SetStateAction<ProviderSlot[]>>
  ) => (
    <div className="p-2.5 rounded-lg border border-[#e5e7eb] bg-[#fafbfc] space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-[#1f2328]">
          {label}{' '}
          <span className="text-[10px] font-normal text-[#656d76]">
            ({pool.length}개 병렬)
          </span>
        </span>
        <button
          type="button"
          onClick={() => setPool((prev) => [...prev, { providerId: defaultProvId, model: '' }])}
          className="px-1.5 py-0.5 rounded bg-white border border-[#d0d7de] hover:bg-[#f3f4f6] text-[10px] font-semibold text-blue-600 flex items-center gap-0.5 cursor-pointer"
        >
          <Plus className="w-2.5 h-2.5" />
          추가
        </button>
      </div>

      <div className="space-y-1.5">
        {pool.map((slot, idx) => (
          <div key={idx} className="space-y-1 p-1.5 rounded bg-white border border-[#e5e7eb]">
            <div className="flex items-center gap-1">
              <select
                value={slot.providerId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setPool((prev) =>
                    prev.map((s, i) => (i === idx ? { providerId: nextId, model: '' } : s))
                  );
                }}
                className="flex-1 min-w-0 px-1.5 py-1 text-[11px] border border-[#d0d7de] rounded bg-white"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.kind})
                  </option>
                ))}
              </select>
              {pool.length > 1 && (
                <button
                  type="button"
                  onClick={() => setPool((prev) => prev.filter((_, i) => i !== idx))}
                  className="p-1 rounded hover:bg-rose-50 text-rose-500 cursor-pointer shrink-0"
                  title="슬롯 삭제"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
            <ModelSelect
              kind={getKind(slot.providerId)}
              value={slot.model}
              onChange={(m) =>
                setPool((prev) => prev.map((s, i) => (i === idx ? { ...s, model: m } : s)))
              }
              liveOptions={liveModelsByProvider[slot.providerId]}
            />
          </div>
        ))}
      </div>
    </div>
  );

  const toggleDoc = (id: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-5xl max-h-[92vh] bg-white rounded-2xl shadow-2xl border border-[#d0d7de] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#e5e7eb] flex items-center justify-between bg-[#f8f9fa]">
          <div className="flex items-center gap-2 font-bold text-sm text-[#1f2328]">
            <Sparkles className="w-4 h-4 text-purple-600" />
            {isRefine && sourceGen
              ? `Gen ${sourceGen.number} 생존 ${survivorCount}건 → Gen ${nextNumber} 개선 라운드`
              : '새 세션 시작 (Gen 1 초안 생성)'}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#e5e7eb] text-[#57606a] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* 1. Session Info / Refine Banner & Concurrency */}
          {isRefine && sourceGen ? (
            <div className="p-3.5 rounded-xl border border-emerald-300 bg-emerald-50/70 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-emerald-950">
                  Gen {sourceGen.number}의 생존 후보 {survivorCount}건을 그대로 들고 개선해 Gen {nextNumber}을 만듭니다.
                  {discardedCount > 0 && (
                    <span className="ml-2 text-rose-700 font-semibold">
                      (탈락 {discardedCount}건 제외됨)
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[#1f2328]">동시 실행 수</span>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={concurrency}
                    onChange={(e) => setConcurrency(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
                    className="w-14 px-2 py-1 border border-[#d0d7de] rounded bg-white text-center font-mono"
                  />
                </div>
              </div>
              <input
                type="text"
                value={roundNote}
                onChange={(e) => setRoundNote(e.target.value)}
                placeholder="이번 개선 라운드 공통 지시 (선택 — 예: 각 후보의 단서를 더 눈에 띄게, 1단계 더 깊게 만들기)"
                className="w-full px-3 py-2 border border-emerald-200 bg-white rounded-lg text-xs focus:outline-none focus:border-emerald-500"
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-4 p-3 rounded-xl border border-[#e5e7eb] bg-[#fafbfc] text-xs">
              <div className="flex items-center gap-2">
                <span className="font-bold text-[#1f2328]">세션 이름</span>
                <input
                  type="text"
                  value={sessionName}
                  onChange={(e) => setSessionName(e.target.value)}
                  placeholder="예: 저울/링크 실험 (비워두면 자동 번호)"
                  className="w-56 px-2.5 py-1 border border-[#d0d7de] rounded bg-white"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="font-bold text-[#1f2328]">초안 개수</span>
                {[5, 10, 20, 30].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTargetCount(preset)}
                    className={`px-2 py-0.5 rounded-full border text-[11px] cursor-pointer ${
                      targetCount === preset
                        ? 'bg-purple-600 text-white border-purple-600'
                        : 'bg-white text-[#57606a] border-[#d0d7de] hover:bg-[#f3f4f6]'
                    }`}
                  >
                    {preset}개
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={targetCount}
                  onChange={(e) => setTargetCount(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
                  className="w-16 px-2 py-1 border border-[#d0d7de] rounded bg-white text-center font-mono"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="font-bold text-[#1f2328]">동시 실행 수</span>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={concurrency}
                  onChange={(e) => setConcurrency(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
                  className="w-14 px-2 py-1 border border-[#d0d7de] rounded bg-white text-center font-mono"
                />
              </div>
            </div>
          )}

          {/* Multi-API Parallel Pools + GM Engine + Evolver */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-2.5">
            {renderPoolEditor('1. 제작기 (Designer)', designerPool, setDesignerPool)}
            {renderPoolEditor('2. 플레이어 (Solver)', solverPool, setSolverPool)}

            <div className="p-2.5 rounded-lg border border-emerald-200 bg-emerald-50/40 space-y-2">
              <div className="text-[11px] font-bold text-emerald-950">
                2-B. GM 엔진{' '}
                <span className="text-[10px] font-normal text-emerald-700">(flash/mini 권장)</span>
              </div>
              <select
                value={gmProviderId}
                onChange={(e) => {
                  setGmProviderId(e.target.value);
                  setGmModel('');
                }}
                className="w-full px-1.5 py-1 text-[11px] border border-[#d0d7de] rounded bg-white"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.kind})
                  </option>
                ))}
              </select>
              <ModelSelect
                kind={getKind(gmProviderId)}
                value={gmModel}
                onChange={setGmModel}
                liveOptions={liveModelsByProvider[gmProviderId]}
              />
            </div>

            {renderPoolEditor('3. 평가기 (Critic)', criticPool, setCriticPool)}

            <div className="p-2.5 rounded-lg border border-[#e5e7eb] bg-[#fafbfc] space-y-2">
              <div className="text-[11px] font-bold text-[#1f2328]">4. 진화기 (Evolver)</div>
              <select
                value={evolverProviderId}
                onChange={(e) => {
                  setEvolverProviderId(e.target.value);
                  setEvolverModel('');
                }}
                className="w-full px-1.5 py-1 text-[11px] border border-[#d0d7de] rounded bg-white"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.kind})
                  </option>
                ))}
              </select>
              <ModelSelect
                kind={getKind(evolverProviderId)}
                value={evolverModel}
                onChange={setEvolverModel}
                liveOptions={liveModelsByProvider[evolverProviderId]}
              />
            </div>
          </div>

          {/* Concept / Idea Docs Context Picker */}
          {ideaFiles.length > 0 && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowDocPicker((v) => !v)}
                  className="font-bold text-blue-950 flex items-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-blue-600" />
                  참고할 컨셉 / 아이디어 문서 ({selectedDocIds.length}/{ideaFiles.length})
                </button>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSelectedDocIds(ideaFiles.map((f) => f.id))}
                    className="text-blue-700 hover:underline cursor-pointer"
                  >
                    전체 선택
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDocIds([])}
                    className="text-[#57606a] hover:underline cursor-pointer"
                  >
                    해제
                  </button>
                </div>
              </div>
              {showDocPicker && (
                <div className="flex flex-wrap gap-2">
                  {ideaFiles.map((f) => {
                    const checked = selectedDocIds.includes(f.id);
                    return (
                      <label
                        key={f.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border cursor-pointer text-[11px] ${
                          checked
                            ? 'bg-white border-blue-400 text-blue-900 font-medium'
                            : 'bg-white/60 border-[#d0d7de] text-[#57606a]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDoc(f.id)}
                        />
                        {f.name}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 4. Optional In-Place Prompt Evolution from Previous Generation */}
          {sourceGen && (
            <div className="rounded-xl border border-purple-300 bg-purple-50/50 p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-purple-950 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                  <span>Gen {sourceGen.number} 피드백으로 프롬프트 자동 진화 (선택)</span>
                </div>
                {sourceStats && (
                  <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[#475569]">
                    <span>댓글 {sourceStats.comments}</span>
                    <span>메모 {sourceStats.summaries}</span>
                    <span>👍{sourceStats.up} / 👎{sourceStats.down}</span>
                    <span>우수작 {sourceStats.hof}</span>
                    {sourceStats.topCats.length > 0 && (
                      <span className="text-purple-700 font-semibold">
                        Top 문제: {sourceStats.topCats.map(([n, c]) => `${n}(${c})`).join(', ')}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <p className="text-[11px] text-purple-900/80">
                아래 지시사항을 비워두어도 Gen {sourceGen.number}의 사람 피드백과 LLM 평가·풀이기 결과를 자동으로 분석해 위 <strong>4. 진화기(Evolver)</strong> 모델로 아래 3개 프롬프트를 업그레이드합니다.
              </p>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5">
                <textarea
                  rows={2}
                  value={designerFeedback}
                  onChange={(e) => setDesignerFeedback(e.target.value)}
                  placeholder="제작기(Designer) 추가 지시 (선택)"
                  className="p-2 border border-purple-200 bg-white rounded-lg text-xs leading-relaxed"
                />
                <textarea
                  rows={2}
                  value={solverFeedback}
                  onChange={(e) => setSolverFeedback(e.target.value)}
                  placeholder="풀이기(Solver) 추가 지시 (선택)"
                  className="p-2 border border-purple-200 bg-white rounded-lg text-xs leading-relaxed"
                />
                <textarea
                  rows={2}
                  value={criticFeedback}
                  onChange={(e) => setCriticFeedback(e.target.value)}
                  placeholder="평가기(Critic) 추가 지시 (선택)"
                  className="p-2 border border-purple-200 bg-white rounded-lg text-xs leading-relaxed"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] text-rose-600 font-medium">
                  {evolveError}
                </div>
                <button
                  type="button"
                  disabled={evolving || starting}
                  onClick={handleEvolveInPlace}
                  className="px-3.5 py-1.5 rounded-lg bg-purple-700 hover:bg-purple-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  {evolving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {evolving ? '진화 분석 중...' : 'AI 프롬프트 업그레이드 실행'}
                </button>
              </div>

              {evolutionNotes && (
                <div className="rounded-lg border border-purple-200 bg-white p-3 text-purple-950 space-y-1">
                  <div className="font-bold flex items-center justify-between text-[11px]">
                    <span>✓ 프롬프트 진화 적용됨 — 변경 요약</span>
                    <button
                      type="button"
                      onClick={() => setShowDiff((v) => !v)}
                      className="text-purple-700 underline cursor-pointer font-semibold"
                    >
                      {showDiff ? '이전 프롬프트 비교 숨기기' : '이전 프롬프트 비교 보기'}
                    </button>
                  </div>
                  <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-[#334155]">
                    {evolutionNotes}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* 5. Prompts to Run */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#1f2328]">
                실행할 4개 프롬프트 (제작기 / 풀이기 / GM 엔진 / 평가기)
              </div>
              <div className="flex items-center gap-2">
                {sourceGen && !evolutionNotes && (
                  <span className="text-[11px] text-[#64748b]">
                    현재 Gen {sourceGen.number} 프롬프트가 기본 입력되어 있습니다.
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleResetToDefaults}
                  className="px-2 py-1 rounded-md border border-[#d0d7de] bg-white hover:bg-[#f3f4f6] text-[11px] font-medium text-[#334155] flex items-center gap-1 cursor-pointer"
                  title="서버의 최신 기본 프롬프트(고점 극대화 구조)로 3개 프롬프트를 덮어씁니다"
                >
                  <RotateCcw className="w-3 h-3" />
                  최신 기본 프롬프트로 초기화
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {[
                {
                  label: '제작기 프롬프트 (Designer)',
                  val: designerPrompt,
                  set: setDesignerPrompt,
                  prev: sourceGen?.designerPrompt,
                },
                {
                  label: '풀이기 프롬프트 (Solver)',
                  val: solverPrompt,
                  set: setSolverPrompt,
                  prev: sourceGen?.solverPrompt,
                },
                {
                  label: 'GM 엔진 프롬프트 (3D 물리·규칙 판정)',
                  val: gmPrompt,
                  set: setGmPrompt,
                  prev: sourceGen?.gmPrompt,
                },
                {
                  label: '평가기 프롬프트 (Critic)',
                  val: criticPrompt,
                  set: setCriticPrompt,
                  prev: sourceGen?.criticPrompt,
                },
              ].map((item) => (
                <div key={item.label} className="space-y-1.5">
                  <div className="text-xs font-bold text-[#1f2328]">{item.label}</div>
                  {showDiff && item.prev && (
                    <div className="max-h-24 overflow-y-auto p-2 rounded-lg bg-[#f6f8fa] border border-[#e5e7eb] text-[10px] text-[#656d76] whitespace-pre-wrap">
                      <span className="font-bold text-slate-500 block mb-0.5">[이전 세대 Gen {sourceGen?.number}]</span>
                      {item.prev}
                    </div>
                  )}
                  <textarea
                    rows={7}
                    value={item.val}
                    onChange={(e) => item.set(e.target.value)}
                    className="w-full p-2.5 text-xs border border-[#d0d7de] rounded-xl leading-relaxed focus:outline-none focus:ring-2 focus:ring-purple-400"
                  />
                </div>
              ))}
            </div>
          </div>

          {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}
        </div>

        <div className="px-5 py-3 border-t border-[#e5e7eb] bg-[#f8f9fa] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg border border-[#d0d7de] bg-white hover:bg-[#f3f4f6] text-xs font-medium cursor-pointer"
          >
            취소
          </button>
          <button
            type="button"
            disabled={starting || (isRefine && survivorCount <= 0)}
            onClick={handleStart}
            className={`px-4 py-1.5 rounded-lg disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              isRefine ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-purple-600 hover:bg-purple-700'
            }`}
          >
            <Rocket className="w-3.5 h-3.5" />
            {starting
              ? '시작 중...'
              : isRefine
                ? `Gen ${nextNumber} 개선 시작 (생존 ${survivorCount}건)`
                : `새 세션 Gen 1 시작 (${targetCount}건)`}
          </button>
        </div>
      </div>
    </div>
  );
};
