import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  FlaskConical,
  Loader2,
  Map as MapIcon,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Square,
  Star,
  Terminal,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  addCandidateCommentApi,
  deleteCandidateCommentApi,
  deleteGenerationApi,
  evolveGenerationApi,
  fetchCandidates,
  fetchGenerationLogs,
  fetchGenerations,
  fetchLevelGenDefaults,
  fetchProviders,
  stopGenerationApi,
  updateCandidateApi,
} from '../../lib/levelgenApi';
import type {
  CandidateRecord,
  CriticItem,
  DefaultPrompts,
  GenerationLogEntry,
  GenerationRecord,
  LlmProviderRecord,
} from '../../types/levelgen';
import { ExportCandidateModal } from './ExportCandidateModal';
import { NewGenerationModal } from './NewGenerationModal';
import { ProviderSettingsModal } from './ProviderSettingsModal';

interface LevelGenStudioProps {
  onOpenMapFile: (mapId: string, name: string) => void;
}

type PaneKey = 'problem' | 'solver' | 'critic';
type FilterMode = 'all' | 'passed' | 'hof' | 'accepted' | 'discarded';

export const LevelGenStudio: React.FC<LevelGenStudioProps> = ({ onOpenMapFile }) => {
  const [providers, setProviders] = useState<LlmProviderRecord[]>([]);
  const [defaults, setDefaults] = useState<DefaultPrompts | null>(null);
  const [generations, setGenerations] = useState<GenerationRecord[]>([]);
  const [selectedGenId, setSelectedGenId] = useState<string>('');
  const [candidates, setCandidates] = useState<CandidateRecord[]>([]);
  const [selectedCandId, setSelectedCandId] = useState<string>('');
  const [loading, setLoading] = useState(true);

  const [sortBy, setSortBy] = useState<'score' | 'idx'>('score');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('');

  const [showProviders, setShowProviders] = useState(false);
  const [showNewGen, setShowNewGen] = useState(false);
  const [newGenInitial, setNewGenInitial] = useState<
    React.ComponentProps<typeof NewGenerationModal>['initial']
  >(null);
  const [exportTarget, setExportTarget] = useState<CandidateRecord | null>(null);

  // Per-candidate editable summary/hof
  const [summaryDraft, setSummaryDraft] = useState('');
  const [hofCategoryDraft, setHofCategoryDraft] = useState('');
  const [savingCand, setSavingCand] = useState(false);

  // Drag-to-comment state
  const [selectionPopup, setSelectionPopup] = useState<{
    pane: PaneKey;
    quote: string;
    x: number;
    y: number;
  } | null>(null);
  const [pendingComment, setPendingComment] = useState<{
    pane: PaneKey;
    quote: string;
    text: string;
  } | null>(null);
  const studioRef = useRef<HTMLDivElement | null>(null);

  // Next-gen evolution console
  const [designerFeedback, setDesignerFeedback] = useState('');
  const [solverFeedback, setSolverFeedback] = useState('');
  const [criticFeedback, setCriticFeedback] = useState('');
  const [nextGenCount, setNextGenCount] = useState(10);
  const [nextGenConcurrency, setNextGenConcurrency] = useState(2);
  const [evolving, setEvolving] = useState(false);
  const [evolveError, setEvolveError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [logs, setLogs] = useState<GenerationLogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const logBottomRef = useRef<HTMLDivElement | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [provs, defs, gens] = await Promise.all([
        fetchProviders(),
        fetchLevelGenDefaults(),
        fetchGenerations(),
      ]);
      setProviders(provs);
      setDefaults(defs);
      setGenerations(gens);
      setSelectedGenId((cur) => (cur && gens.some((g) => g.id === cur) ? cur : gens[0]?.id || ''));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshCandidates = useCallback(async (genId: string) => {
    if (!genId) {
      setCandidates([]);
      return;
    }
    const list = await fetchCandidates(genId);
    setCandidates(list);
    setSelectedCandId((cur) =>
      cur && list.some((c) => c.id === cur) ? cur : list[0]?.id || ''
    );
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (selectedGenId) {
      void refreshCandidates(selectedGenId);
      void fetchGenerationLogs(selectedGenId)
        .then(setLogs)
        .catch(() => setLogs([]));
    } else {
      setCandidates([]);
      setSelectedCandId('');
      setLogs([]);
    }
  }, [selectedGenId, refreshCandidates]);

  const activeGen = generations.find((g) => g.id === selectedGenId) || null;
  const activeCand = candidates.find((c) => c.id === selectedCandId) || null;

  // Poll live progress & logs while any generation is running
  useEffect(() => {
    const anyRunning = generations.some((g) => g.status === 'running');
    if (!anyRunning) return;
    setShowLogs(true);
    const pollTimer = window.setInterval(async () => {
      const gens = await fetchGenerations().catch(() => null);
      if (gens) setGenerations(gens);
      if (selectedGenId) {
        const [list, nextLogs] = await Promise.all([
          fetchCandidates(selectedGenId).catch(() => null),
          fetchGenerationLogs(selectedGenId).catch(() => null),
        ]);
        if (list) setCandidates(list);
        if (nextLogs) setLogs(nextLogs);
      }
    }, 1500);
    const tickTimer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      clearInterval(pollTimer);
      clearInterval(tickTimer);
    };
  }, [generations, selectedGenId]);

  useEffect(() => {
    if (showLogs) {
      logBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs.length, showLogs]);

  useEffect(() => {
    setSummaryDraft(activeCand?.humanSummary || '');
    setHofCategoryDraft(activeCand?.hallCategory || '');
    setPendingComment(null);
    setSelectionPopup(null);
  }, [activeCand?.id]);

  const allCategories = useMemo(() => {
    const s = new Map<string, number>();
    for (const c of candidates) {
      for (const cat of c.categories || []) {
        s.set(cat, (s.get(cat) || 0) + 1);
      }
    }
    return Array.from(s.entries()).sort((a, b) => b[1] - a[1]);
  }, [candidates]);

  const filteredCandidates = useMemo(() => {
    const list = candidates.filter((c) => {
      if (filterMode === 'passed' && !c.passedStage1) return false;
      if (filterMode === 'hof' && !c.hallOfFame) return false;
      if (filterMode === 'accepted' && c.decision !== 'accepted') return false;
      if (filterMode === 'discarded' && c.decision !== 'discarded') return false;
      if (categoryFilter && !(c.categories || []).includes(categoryFilter)) return false;
      return true;
    });
    return [...list].sort((a, b) =>
      sortBy === 'score' ? b.score - a.score || a.idx - b.idx : a.idx - b.idx
    );
  }, [candidates, filterMode, categoryFilter, sortBy]);

  const genStats = useMemo(() => {
    let comments = 0;
    let summaries = 0;
    let up = 0;
    let down = 0;
    let hof = 0;
    for (const c of candidates) {
      comments += c.comments.length;
      if (c.humanSummary.trim()) summaries++;
      if (c.hallOfFame) hof++;
      for (const cr of c.critic.critiques || []) {
        if (cr.vote === 'up') up++;
        if (cr.vote === 'down') down++;
      }
    }
    return { comments, summaries, up, down, hof, topCats: allCategories.slice(0, 3) };
  }, [candidates, allCategories]);

  const patchActiveCandidate = async (
    patch: Parameters<typeof updateCandidateApi>[1]
  ) => {
    if (!activeCand) return;
    setSavingCand(true);
    try {
      const updated = await updateCandidateApi(activeCand.id, patch);
      setCandidates((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } finally {
      setSavingCand(false);
    }
  };

  const handleCritiqueVoteOrReply = async (
    critiqueId: string,
    patch: { vote?: 'up' | 'down' | null; humanReply?: string }
  ) => {
    if (!activeCand) return;
    const list: CriticItem[] = (activeCand.critic.critiques || []).map((cr) =>
      cr.id === critiqueId ? { ...cr, ...patch } : cr
    );
    await patchActiveCandidate({ critic: { ...activeCand.critic, critiques: list } });
  };

  const handlePaneMouseUp = (pane: PaneKey) => {
    const sel = window.getSelection();
    const quote = sel?.toString().trim() || '';
    if (!quote || quote.length < 2) {
      setSelectionPopup(null);
      return;
    }
    const range = sel?.rangeCount ? sel.getRangeAt(0) : null;
    if (!range || !studioRef.current) return;
    const rect = range.getBoundingClientRect();
    const rootRect = studioRef.current.getBoundingClientRect();
    setSelectionPopup({
      pane,
      quote: quote.slice(0, 400),
      x: Math.max(16, Math.min(rect.left - rootRect.left, rootRect.width - 180)),
      y: Math.max(8, rect.top - rootRect.top - 36),
    });
  };

  const handleAddComment = async () => {
    if (!activeCand || !pendingComment || !pendingComment.text.trim()) return;
    const saved = await addCandidateCommentApi(activeCand.id, {
      pane: pendingComment.pane,
      quote: pendingComment.quote,
      comment: pendingComment.text.trim(),
    });
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === activeCand.id ? { ...c, comments: [...c.comments, saved] } : c
      )
    );
    setPendingComment(null);
    window.getSelection()?.removeAllRanges();
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!activeCand) return;
    await deleteCandidateCommentApi(commentId);
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === activeCand.id
          ? { ...c, comments: c.comments.filter((cm) => cm.id !== commentId) }
          : c
      )
    );
  };

  const handleEvolve = async () => {
    if (!activeGen) return;
    setEvolving(true);
    setEvolveError('');
    try {
      const res = await evolveGenerationApi(activeGen.id, {
        designerFeedback,
        solverFeedback,
        criticFeedback,
      });
      setNewGenInitial({
        designerPrompt: res.designerPrompt,
        solverPrompt: res.solverPrompt,
        criticPrompt: res.criticPrompt,
        prevDesignerPrompt: activeGen.designerPrompt,
        prevSolverPrompt: activeGen.solverPrompt,
        prevCriticPrompt: activeGen.criticPrompt,
        parentGenerationId: activeGen.id,
        evolutionNotes: res.changeSummary,
        targetCount: nextGenCount,
        concurrency: nextGenConcurrency,
        designerProviderId: activeGen.designerProviderId,
        solverProviderId: activeGen.solverProviderId,
        criticProviderId: activeGen.criticProviderId,
        evolverProviderId: activeGen.evolverProviderId,
      });
      setShowNewGen(true);
    } catch (err) {
      setEvolveError(err instanceof Error ? err.message : '프롬프트 진화 실패');
    } finally {
      setEvolving(false);
    }
  };

  const handleStopGen = async () => {
    if (!activeGen) return;
    await stopGenerationApi(activeGen.id);
    const gens = await fetchGenerations();
    setGenerations(gens);
  };

  const handleDeleteGen = async () => {
    if (!activeGen) return;
    if (!window.confirm(`Gen ${activeGen.number} 세대와 모든 후보·피드백을 삭제할까요?`)) return;
    await deleteGenerationApi(activeGen.id);
    const gens = await fetchGenerations();
    setGenerations(gens);
    setSelectedGenId(gens[0]?.id || '');
  };

  const renderPaneComments = (pane: PaneKey) => {
    const list = (activeCand?.comments || []).filter((cm) => cm.pane === pane);
    if (list.length === 0) return null;
    return (
      <div className="pt-2 border-t border-[#eaeef2] space-y-1.5">
        <div className="text-[10px] font-bold text-indigo-700">
          사람 인라인 댓글 ({list.length})
        </div>
        {list.map((cm) => (
          <div
            key={cm.id}
            className="p-2 rounded-lg bg-indigo-50/70 border border-indigo-200 text-[11px] space-y-0.5"
          >
            {cm.quote && (
              <div className="text-[10px] text-indigo-700 italic border-l-2 border-indigo-400 pl-1.5 line-clamp-2">
                &ldquo;{cm.quote}&rdquo;
              </div>
            )}
            <div className="text-[#1f2328] whitespace-pre-wrap">{cm.comment}</div>
            <div className="flex items-center justify-between text-[10px] text-[#656d76]">
              <span>{cm.author}</span>
              <button
                type="button"
                onClick={() => handleDeleteComment(cm.id)}
                className="text-rose-500 hover:underline cursor-pointer"
              >
                삭제
              </button>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const nextGenNumber = (generations.reduce((m, g) => Math.max(m, g.number), 0) || 0) + 1;

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-[#656d76]">
        레벨디자인 양산 스튜디오를 불러오는 중...
      </div>
    );
  }

  return (
    <div ref={studioRef} className="relative h-full flex flex-col bg-[#f6f8fa] overflow-hidden">
      {/* Top Studio Header */}
      <div className="px-4 py-2 bg-white border-b border-[#d0d7de] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-1.5 font-bold text-sm text-[#1f2328]">
            <FlaskConical className="w-4 h-4 text-purple-600" />
            레벨디자인 양산 · 진화 스튜디오
          </div>

          <select
            value={selectedGenId}
            onChange={(e) => setSelectedGenId(e.target.value)}
            className="px-2.5 py-1 text-xs font-semibold border border-[#d0d7de] rounded-lg bg-white"
          >
            {generations.length === 0 ? (
              <option value="">(생성된 세대 없음)</option>
            ) : (
              generations.map((g) => (
                <option key={g.id} value={g.id}>
                  Gen {g.number} · {g.completedCount}/{g.targetCount} ({g.status})
                </option>
              ))
            )}
          </select>

          {activeGen && (
            <div className="flex items-center gap-2 text-[11px]">
              <div className="w-28 h-2 rounded-full bg-[#e5e7eb] overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    activeGen.status === 'running' ? 'bg-purple-600 animate-pulse' : 'bg-emerald-500'
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((activeGen.completedCount / Math.max(1, activeGen.targetCount)) * 100)
                    )}%`,
                  }}
                />
              </div>
              <span className="text-[#57606a] font-mono">
                {activeGen.completedCount}/{activeGen.targetCount} · 통과 {activeGen.passedCount}
                {activeGen.failedCount > 0 ? ` · 실패 ${activeGen.failedCount}` : ''}
              </span>
              {activeGen.status === 'running' && (
                <button
                  type="button"
                  onClick={handleStopGen}
                  className="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  중단
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void loadAll();
                  if (selectedGenId) void refreshCandidates(selectedGenId);
                }}
                className="p-1 rounded hover:bg-[#f3f4f6] text-[#57606a] cursor-pointer"
                title="새로고침"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleDeleteGen}
                className="p-1 rounded hover:bg-rose-50 text-rose-500 cursor-pointer"
                title="현재 세대 삭제"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowLogs((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
              showLogs
                ? 'bg-slate-900 border-slate-900 text-white'
                : 'bg-white border-[#d0d7de] text-[#1f2328] hover:bg-[#f3f4f6]'
            }`}
            title="실시간 LLM API / CLI 로그 보기"
          >
            <Terminal className="w-3.5 h-3.5" />
            실시간 로그 ({logs.length})
          </button>
          <button
            type="button"
            onClick={() => setShowProviders(true)}
            className="px-2.5 py-1.5 rounded-lg border border-[#d0d7de] bg-white hover:bg-[#f3f4f6] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-indigo-600" />
            프로바이더 / AGY 설정
          </button>
          <button
            type="button"
            onClick={() => {
              setNewGenInitial(
                activeGen
                  ? {
                      designerPrompt: activeGen.designerPrompt,
                      solverPrompt: activeGen.solverPrompt,
                      criticPrompt: activeGen.criticPrompt,
                      designerProviderId: activeGen.designerProviderId,
                      solverProviderId: activeGen.solverProviderId,
                      criticProviderId: activeGen.criticProviderId,
                      evolverProviderId: activeGen.evolverProviderId,
                    }
                  : null
              );
              setShowNewGen(true);
            }}
            className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />새 세대 양산 시작
          </button>
        </div>
      </div>

      {/* Live Execution Log Console */}
      {showLogs && (
        <div className="shrink-0 max-h-40 overflow-y-auto bg-[#0f172a] text-slate-100 border-b border-slate-700 px-3 py-2 font-mono text-[11px] leading-relaxed">
          {logs.length === 0 ? (
            <div className="text-slate-400">
              아직 기록된 실행 로그가 없습니다. (새 세대 실행 시 API/CLI 호출·스트리밍·오류 내역이 여기에 실시간으로 찍힙니다. 서버 재시작 이전 로그는 초기화됩니다.)
            </div>
          ) : (
            logs.map((entry, idx) => (
              <div key={idx} className="flex items-start gap-2">
                <span className="text-slate-500 shrink-0">
                  {new Date(entry.ts).toLocaleTimeString('ko-KR', {
                    hour12: false,
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
                {entry.candIdx !== undefined && (
                  <span className="text-purple-300 shrink-0">#{entry.candIdx}</span>
                )}
                {entry.stage && (
                  <span className="text-cyan-300 shrink-0">[{entry.stage}]</span>
                )}
                <span
                  className={`break-all whitespace-pre-wrap ${
                    entry.level === 'error'
                      ? 'text-rose-400 font-semibold'
                      : entry.level === 'warn'
                        ? 'text-amber-300'
                        : 'text-slate-200'
                  }`}
                >
                  {entry.message}
                </span>
              </div>
            ))
          )}
          <div ref={logBottomRef} />
        </div>
      )}

      {/* Main Split: Left Candidate List + Right Review & Evolution */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left List */}
        <aside className="w-72 shrink-0 bg-white border-r border-[#d0d7de] flex flex-col min-h-0">
          <div className="p-2.5 border-b border-[#eaeef2] space-y-2 text-[11px]">
            <div className="flex items-center justify-between gap-1">
              <span className="font-bold text-[#1f2328]">후보 ({filteredCandidates.length})</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'score' | 'idx')}
                className="px-1.5 py-0.5 border border-[#d0d7de] rounded bg-white text-[10px]"
              >
                <option value="score">우수 점수순</option>
                <option value="idx">생성 번호순</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['all', '전체'],
                  ['passed', '1차 통과'],
                  ['hof', '우수작'],
                  ['accepted', '수용'],
                  ['discarded', '폐기'],
                ] as Array<[FilterMode, string]>
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilterMode(k)}
                  className={`px-1.5 py-0.5 rounded-full border text-[10px] cursor-pointer ${
                    filterMode === k
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-[#57606a] border-[#d0d7de] hover:bg-[#f6f8fa]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {allCategories.length > 0 && (
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full px-2 py-1 border border-[#d0d7de] rounded bg-white text-[10px]"
              >
                <option value="">모든 문제 카테고리</option>
                {allCategories.map(([cat, cnt]) => (
                  <option key={cat} value={cat}>
                    {cat} ({cnt})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#f0f2f4]">
            {filteredCandidates.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#8c959f]">
                {generations.length === 0
                  ? '우측 상단 [새 세대 양산 시작]을 눌러 첫 배치를 생성해보세요.'
                  : '조건에 맞는 후보가 없습니다.'}
              </div>
            ) : (
              filteredCandidates.map((c) => {
                const selected = c.id === selectedCandId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    title={c.status === 'failed' ? c.errorMessage || '실패' : undefined}
                    onClick={() => setSelectedCandId(c.id)}
                    className={`w-full p-2.5 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-purple-50 border-l-3 border-l-purple-600'
                        : 'hover:bg-[#f6f8fa]'
                    } ${c.decision === 'discarded' ? 'opacity-60' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-1.5 mb-1">
                      <span className="text-[10px] font-mono text-[#656d76]">#{c.idx}</span>
                      <div className="flex items-center gap-1">
                        {c.hallOfFame && <Star className="w-3 h-3 text-amber-500 fill-amber-400" />}
                        {c.exportedMapId && (
                          <span className="px-1 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold">
                            제작됨
                          </span>
                        )}
                        {c.decision === 'discarded' && (
                          <span className="px-1 rounded bg-rose-100 text-rose-700 text-[9px] font-bold">
                            폐기
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold font-mono ${
                            c.status === 'failed'
                              ? 'bg-rose-100 text-rose-700'
                              : c.status === 'running'
                                ? 'bg-blue-100 text-blue-700'
                                : c.score >= 75
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : c.score >= 50
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {c.status === 'running'
                            ? `${
                                c.concept?.includes('3/3')
                                  ? '3/3'
                                  : c.concept?.includes('2/3')
                                    ? '2/3'
                                    : '1/3'
                              } · ${Math.max(
                                0,
                                Math.floor((nowMs - new Date(c.createdAt).getTime()) / 1000)
                              )}s`
                            : c.status === 'failed'
                              ? '실패'
                              : `${c.score}점`}
                        </span>
                      </div>
                    </div>
                    <div className="text-xs font-semibold text-[#1f2328] truncate">
                      {c.title || `후보 #${c.idx}`}
                    </div>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      {c.passedStage1 ? (
                        <span className="text-[9px] px-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                          1차 통과
                        </span>
                      ) : c.status === 'done' ? (
                        <span className="text-[9px] px-1 rounded bg-rose-50 text-rose-700 border border-rose-200">
                          1차 보류
                        </span>
                      ) : null}
                      {c.comments.length > 0 && (
                        <span className="text-[9px] text-indigo-600 font-semibold">
                          댓글 {c.comments.length}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Main Area */}
        <main className="flex-1 min-w-0 flex flex-col overflow-y-auto p-3 gap-3">
          {!activeCand ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-xs text-[#656d76] bg-white rounded-xl border border-[#d0d7de] p-10 gap-2">
              <FlaskConical className="w-8 h-8 text-purple-400" />
              <p className="font-bold text-sm text-[#1f2328]">
                레벨디자인 양산 · 세대 진화 스튜디오
              </p>
              <p>
                제작기 → 독립 풀이기 → 평가기 3단계로 대량 생성하고, 3단 화면에서 드래그 댓글·평가 검증 후
                다음 세대 프롬프트를 진화시키세요.
              </p>
            </div>
          ) : activeCand.status === 'failed' ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1">
              <div className="font-bold">후보 #{activeCand.idx} 생성 실패</div>
              <pre className="whitespace-pre-wrap text-[11px]">{activeCand.errorMessage}</pre>
            </div>
          ) : (
            <>
              {activeCand.status === 'running' && (
                activeGen?.status === 'running' ? (
                  <div className="px-3.5 py-2.5 rounded-xl bg-purple-50 border border-purple-200 text-xs text-purple-950 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Loader2 className="w-4 h-4 text-purple-600 animate-spin shrink-0" />
                      <div className="min-w-0">
                        <div className="font-bold truncate">
                          {activeCand.concept?.startsWith('[')
                            ? activeCand.concept
                            : activeCand.title || '생성 중...'}
                        </div>
                        <div className="text-[11px] text-purple-700">
                          완료된 단계는 아래 3단 패널에 즉시 표시됩니다.
                          {activeGen && (
                            <span className="ml-2 font-mono text-[10px] text-purple-600">
                              (제작: {activeGen.designerProviderId} / 풀이: {activeGen.solverProviderId} / 평가: {activeGen.criticProviderId})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-white border border-purple-200 font-mono text-[11px] font-bold text-purple-800 shrink-0">
                      경과 {Math.max(0, Math.floor((nowMs - new Date(activeCand.createdAt).getTime()) / 1000))}초
                    </span>
                  </div>
                ) : (
                  <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-center justify-between gap-2">
                    <div className="font-bold">
                      중단됨 (서버 재시작 또는 수동 중단)
                    </div>
                    <span className="text-[11px] text-amber-800">
                      새 세대를 시작해 다시 생성해주세요.
                    </span>
                  </div>
                )
              )}

              {/* 3-Column Parallel Review Area */}
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-3 min-h-[380px]">
                {/* Pane 1: Problem (Level Design Narrative) */}
                <section
                  onMouseUp={() => handlePaneMouseUp('problem')}
                  className="bg-white rounded-xl border border-[#d0d7de] flex flex-col overflow-hidden"
                >
                  <div className="px-3 py-2 bg-blue-50/70 border-b border-blue-200 font-bold text-xs text-blue-950 flex items-center justify-between shrink-0">
                    <span>1. 문제 (레벨디자인 서술)</span>
                    <span className="text-[10px] font-normal text-blue-700">드래그 → 댓글</span>
                  </div>
                  <div className="p-3 space-y-3 text-xs overflow-y-auto flex-1 max-h-[52vh]">
                    <div>
                      <h3 className="font-bold text-sm text-[#1f2328]">{activeCand.title}</h3>
                      <p className="text-[#57606a] mt-0.5">{activeCand.concept}</p>
                      {activeCand.design._meta?.designer && (
                        <div className="mt-1 flex flex-wrap gap-1 text-[9px] font-mono text-[#656d76]">
                          <span className="px-1.5 py-0.5 rounded bg-[#f1f5f9] border border-[#e2e8f0]">
                            제작: {activeCand.design._meta.designer}
                          </span>
                          {activeCand.design._meta.solver && (
                            <span className="px-1.5 py-0.5 rounded bg-[#f1f5f9] border border-[#e2e8f0]">
                              풀이: {activeCand.design._meta.solver}
                            </span>
                          )}
                          {activeCand.design._meta.critic && (
                            <span className="px-1.5 py-0.5 rounded bg-[#f1f5f9] border border-[#e2e8f0]">
                              평가: {activeCand.design._meta.critic}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#f8f9fa] border border-[#e5e7eb] whitespace-pre-wrap leading-relaxed text-[#1f2328]">
                      {activeCand.design.narrative || activeCand.design.roomDescription}
                    </div>

                    {(activeCand.design.clues || []).length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold text-[#57606a]">관찰 가능한 단서</div>
                        <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[#1f2328]">
                          {(activeCand.design.clues || []).map((clue, i) => (
                            <li key={i}>{clue}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {(activeCand.design.roomsSummary || []).length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold text-[#57606a]">구성 구역 / 방</div>
                        {(activeCand.design.roomsSummary || []).map((rm, i) => (
                          <div key={i} className="text-[11px] bg-[#f8fafc] border border-[#e2e8f0] rounded px-2 py-1.5">
                            <strong className="text-[#1f2328]">{rm.name || `구역 ${i + 1}`}</strong>
                            {rm.role && (
                              <span className="ml-1 text-[10px] px-1 py-0.5 rounded bg-slate-200 text-slate-700">
                                {rm.role}
                              </span>
                            )}
                            <div className="text-[#57606a] mt-0.5">{rm.description}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Existing DB */}
                    <div className="space-y-1">
                      <div className="text-[10px] font-bold text-[#57606a]">기존 DB 활용</div>
                      <div className="flex flex-wrap gap-1 text-[10px]">
                        {(activeCand.design.usedExistingDb?.items || []).map((x, i) => (
                          <span key={`ei-${i}`} className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                            아이템: {x}
                          </span>
                        ))}
                        {(activeCand.design.usedExistingDb?.attributes || []).map((x, i) => (
                          <span key={`ea-${i}`} className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                            속성: {x}
                          </span>
                        ))}
                        {(activeCand.design.usedExistingDb?.actions || []).map((x, i) => (
                          <span key={`eac-${i}`} className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                            행위: {x}
                          </span>
                        ))}
                        {(activeCand.design.usedExistingDb?.rooms || []).map((x, i) => (
                          <span key={`er-${i}`} className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">
                            방: {x}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Proposed New DB */}
                    <div className="p-2.5 rounded-lg bg-purple-50/60 border border-purple-200 space-y-1.5">
                      <div className="text-[10px] font-bold text-purple-800">
                        추가 필요한 신규 DB 제안
                      </div>
                      {(activeCand.design.proposedNewDb?.attributes || []).map((a, i) => (
                        <div key={`na-${i}`} className="text-[11px]">
                          <span className="font-semibold text-amber-700">[신규 속성]</span>{' '}
                          <strong>{a.name}</strong> ({a.type}): {a.description}
                        </div>
                      ))}
                      {(activeCand.design.proposedNewDb?.items || []).map((it, i) => (
                        <div key={`ni-${i}`} className="text-[11px]">
                          <span className="font-semibold text-blue-700">[신규 아이템]</span>{' '}
                          <strong>{it.name}</strong> (가치 {it.value ?? 0}): {it.description}
                        </div>
                      ))}
                      {(activeCand.design.proposedNewDb?.actions || []).map((ac, i) => (
                        <div key={`nac-${i}`} className="text-[11px]">
                          <span className="font-semibold text-emerald-700">[신규 행위]</span>{' '}
                          <strong>{ac.name}</strong> ({ac.category}): {ac.description}
                        </div>
                      ))}
                      {(activeCand.design.proposedNewDb?.rooms || []).map((rm, i) => (
                        <div key={`nr-${i}`} className="text-[11px]">
                          <span className="font-semibold text-purple-700">[신규 방]</span>{' '}
                          <strong>{rm.name}</strong>: {rm.description}
                        </div>
                      ))}
                      {(activeCand.design.proposedNewDb?.items || []).length === 0 &&
                        (activeCand.design.proposedNewDb?.attributes || []).length === 0 &&
                        (activeCand.design.proposedNewDb?.actions || []).length === 0 &&
                        (activeCand.design.proposedNewDb?.rooms || []).length === 0 && (
                          <p className="text-[10px] text-[#8c959f]">신규 DB 추가 없음</p>
                        )}
                    </div>

                    <details className="rounded-lg border border-[#e5e7eb] p-2 bg-[#fafbfc]">
                      <summary className="text-[11px] font-bold text-[#57606a] cursor-pointer">
                        제작기 의도된 해법 보기
                      </summary>
                      <div className="mt-1.5 space-y-1 text-[11px] text-[#1f2328]">
                        <p>{activeCand.design.intendedSolution?.summary}</p>
                        <ol className="list-decimal pl-4 space-y-0.5">
                          {(activeCand.design.intendedSolution?.steps || []).map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ol>
                      </div>
                    </details>

                    {renderPaneComments('problem')}
                  </div>
                </section>

                {/* Pane 2: Solver Thought Process */}
                <section
                  onMouseUp={() => handlePaneMouseUp('solver')}
                  className="bg-white rounded-xl border border-[#d0d7de] flex flex-col overflow-hidden"
                >
                  <div className="px-3 py-2 bg-emerald-50/70 border-b border-emerald-200 font-bold text-xs text-emerald-950 flex items-center justify-between shrink-0">
                    <span>2. 풀이 (독립 풀이기 사고 과정)</span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold">
                      {activeCand.passedStage1 ? (
                        <span className="text-emerald-700 flex items-center gap-0.5">
                          <CheckCircle2 className="w-3 h-3" /> 1차 통과
                        </span>
                      ) : (
                        <span className="text-rose-700 flex items-center gap-0.5">
                          <XCircle className="w-3 h-3" /> 1차 보류
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="p-3 space-y-2.5 text-xs overflow-y-auto flex-1 max-h-[52vh]">
                    <div className="p-2.5 rounded-lg bg-[#f8f9fa] border border-[#e5e7eb] text-[11px]">
                      <strong className="text-[#1f2328]">자연스러움 판정: </strong>
                      {activeCand.solver.naturalnessReason}
                    </div>

                    <div className="space-y-2">
                      {(activeCand.solver.steps || []).map((st, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 rounded-lg border border-emerald-200 bg-emerald-50/30 space-y-1 text-[11px]"
                        >
                          <div className="font-bold text-emerald-800">
                            Step {st.stepNumber ?? idx + 1}
                          </div>
                          <div><strong>단서:</strong> {st.observedCue}</div>
                          <div><strong>사고:</strong> {st.thoughtProcess}</div>
                          <div><strong>행동:</strong> {st.actionTaken}</div>
                          <div className="text-[#57606a]"><strong>결과:</strong> {st.result}</div>
                        </div>
                      ))}
                    </div>

                    {activeCand.solver.finalSolution && (
                      <div className="p-2.5 rounded-lg bg-blue-50/60 border border-blue-200 text-[11px]">
                        <strong className="text-blue-800 block mb-0.5">최종 도출 풀이</strong>
                        {activeCand.solver.finalSolution}
                      </div>
                    )}

                    {(activeCand.solver.frictionPoints || []).length > 0 && (
                      <div className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200 text-[11px] space-y-0.5">
                        <strong className="text-amber-800 block">막히거나 어색했던 지점</strong>
                        <ul className="list-disc pl-4">
                          {(activeCand.solver.frictionPoints || []).map((fp, i) => (
                            <li key={i}>{fp}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {renderPaneComments('solver')}
                  </div>
                </section>

                {/* Pane 3: LLM Critic & Human Meta-Feedback */}
                <section
                  onMouseUp={() => handlePaneMouseUp('critic')}
                  className="bg-white rounded-xl border border-[#d0d7de] flex flex-col overflow-hidden"
                >
                  <div className="px-3 py-2 bg-amber-50/70 border-b border-amber-200 font-bold text-xs text-amber-950 flex items-center justify-between shrink-0">
                    <span>3. LLM 평가 & 피드백 검증</span>
                    <span className="font-mono text-amber-800">{activeCand.score} / 100</span>
                  </div>
                  <div className="p-3 space-y-2.5 text-xs overflow-y-auto flex-1 max-h-[52vh]">
                    <div className="flex flex-wrap gap-1">
                      {(activeCand.categories || []).map((cat) => (
                        <span
                          key={cat}
                          className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-semibold"
                        >
                          #{cat}
                        </span>
                      ))}
                    </div>

                    <div className="p-2.5 rounded-lg bg-[#f8f9fa] border border-[#e5e7eb] text-[11px] leading-relaxed">
                      {activeCand.critic.summary}
                    </div>

                    <div className="space-y-2">
                      {(activeCand.critic.critiques || []).map((cr) => (
                        <div
                          key={cr.id}
                          className="p-2.5 rounded-lg border border-[#d0d7de] bg-[#fafbfc] space-y-1.5 text-[11px]"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-bold mr-1 ${
                                  cr.severity === 'major'
                                    ? 'bg-rose-100 text-rose-700'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {cr.category}
                              </span>
                              <strong className="text-[#1f2328]">{cr.title}</strong>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  handleCritiqueVoteOrReply(cr.id, {
                                    vote: cr.vote === 'up' ? null : 'up',
                                  })
                                }
                                className={`p-1 rounded border cursor-pointer ${
                                  cr.vote === 'up'
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-white text-[#57606a] border-[#d0d7de] hover:bg-emerald-50'
                                }`}
                                title="적절한 피드백"
                              >
                                <ThumbsUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleCritiqueVoteOrReply(cr.id, {
                                    vote: cr.vote === 'down' ? null : 'down',
                                  })
                                }
                                className={`p-1 rounded border cursor-pointer ${
                                  cr.vote === 'down'
                                    ? 'bg-rose-600 text-white border-rose-600'
                                    : 'bg-white text-[#57606a] border-[#d0d7de] hover:bg-rose-50'
                                }`}
                                title="부적절한 피드백"
                              >
                                <ThumbsDown className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                          <p className="text-[#57606a] leading-relaxed">{cr.detail}</p>
                          <input
                            type="text"
                            defaultValue={cr.humanReply || ''}
                            onBlur={(e) => {
                              if (e.target.value !== (cr.humanReply || '')) {
                                void handleCritiqueVoteOrReply(cr.id, {
                                  humanReply: e.target.value,
                                });
                              }
                            }}
                            placeholder="이 LLM 피드백에 대한 사람 피드백(대댓글)..."
                            className="w-full px-2 py-1 text-[10px] border border-[#d0d7de] rounded bg-white"
                          />
                        </div>
                      ))}
                    </div>

                    {renderPaneComments('critic')}
                  </div>
                </section>
              </div>

              {/* Bottom 1: Current Candidate Summary Controls */}
              <section className="bg-white rounded-xl border border-[#d0d7de] p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-[#1f2328]">
                    현재 레벨디자인 종합 피드백 & 판정 (사람 의견 최우선)
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        patchActiveCandidate({
                          decision: activeCand.decision === 'accepted' ? 'discarded' : 'accepted',
                        })
                      }
                      className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${
                        activeCand.decision === 'accepted'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                          : 'bg-rose-600 text-white border-rose-600'
                      }`}
                    >
                      {activeCand.decision === 'accepted' ? '상태: 수용 (클릭 시 폐기)' : '상태: 폐기됨 (클릭 시 복구)'}
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          patchActiveCandidate({
                            hallOfFame: !activeCand.hallOfFame,
                            hallCategory: hofCategoryDraft,
                          })
                        }
                        className={`px-2.5 py-1 rounded-lg font-bold border flex items-center gap-1 cursor-pointer ${
                          activeCand.hallOfFame
                            ? 'bg-amber-400 text-amber-950 border-amber-500'
                            : 'bg-white text-[#57606a] border-[#d0d7de] hover:bg-amber-50'
                        }`}
                      >
                        <Star className={`w-3.5 h-3.5 ${activeCand.hallOfFame ? 'fill-amber-950' : ''}`} />
                        우수작
                      </button>
                      {activeCand.hallOfFame && (
                        <input
                          value={hofCategoryDraft}
                          onChange={(e) => setHofCategoryDraft(e.target.value)}
                          onBlur={() => patchActiveCandidate({ hallCategory: hofCategoryDraft })}
                          placeholder="카테고리 (예: 공간퍼즐)"
                          className="w-32 px-2 py-1 border border-amber-300 rounded-lg text-[11px]"
                        />
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setExportTarget(activeCand)}
                      className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <MapIcon className="w-3.5 h-3.5" />
                      {activeCand.exportedMapId ? '다시 제작 / 내보내기' : '실제 레벨디자인 파일로 제작'}
                    </button>
                  </div>
                </div>

                <div className="flex gap-2">
                  <textarea
                    rows={2}
                    value={summaryDraft}
                    onChange={(e) => setSummaryDraft(e.target.value)}
                    onBlur={() => {
                      if (summaryDraft !== activeCand.humanSummary) {
                        void patchActiveCandidate({ humanSummary: summaryDraft });
                      }
                    }}
                    placeholder="이 레벨디자인의 전체 문제점, 장점, 수정 방향을 자유롭게 기록하세요 (다음 세대 프롬프트 진화에 최우선 반영)"
                    className="flex-1 p-2 border border-[#d0d7de] rounded-lg text-xs"
                  />
                  <button
                    type="button"
                    disabled={savingCand}
                    onClick={() => patchActiveCandidate({ humanSummary: summaryDraft })}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-semibold shrink-0 cursor-pointer"
                  >
                    {savingCand ? '저장 중' : '메모 저장'}
                  </button>
                </div>
              </section>
            </>
          )}

          {/* Bottom 2: Next-Generation Prompt Evolution Console */}
          {activeGen && (
            <section className="bg-white rounded-xl border border-purple-200 p-3.5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-purple-950 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-purple-600" />
                  다음 세대 (Gen {nextGenNumber}) 진화 콘솔
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#57606a]">
                  <span>인라인 댓글 {genStats.comments}</span>
                  <span>종합 메모 {genStats.summaries}</span>
                  <span>LLM 평가 👍{genStats.up} / 👎{genStats.down}</span>
                  <span>우수작 {genStats.hof}</span>
                  {genStats.topCats.length > 0 && (
                    <span className="text-purple-700 font-semibold">
                      Top 문제: {genStats.topCats.map(([n, c]) => `${n}(${c})`).join(', ')}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <textarea
                  rows={2}
                  value={designerFeedback}
                  onChange={(e) => setDesignerFeedback(e.target.value)}
                  placeholder="제작기(Designer) 전체 피드백 (예: 단순 열쇠 퍼즐 금지, 2단계 이상 사고 강제)"
                  className="p-2 border border-[#d0d7de] rounded-lg text-[11px]"
                />
                <textarea
                  rows={2}
                  value={solverFeedback}
                  onChange={(e) => setSolverFeedback(e.target.value)}
                  placeholder="풀이기(Solver) 전체 피드백 (예: 억지 추론은 엄격히 실패 처리)"
                  className="p-2 border border-[#d0d7de] rounded-lg text-[11px]"
                />
                <textarea
                  rows={2}
                  value={criticFeedback}
                  onChange={(e) => setCriticFeedback(e.target.value)}
                  placeholder="평가기(Critic) 전체 피드백 (예: 분위기 점수보다 논리적 공정성 우선)"
                  className="p-2 border border-[#d0d7de] rounded-lg text-[11px]"
                />
              </div>

              {evolveError && <p className="text-rose-600 font-medium">{evolveError}</p>}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <label className="flex items-center gap-1 text-[11px] text-[#57606a]">
                  생성 개수
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={nextGenCount}
                    onChange={(e) => setNextGenCount(Math.max(1, Math.min(200, Number(e.target.value) || 10)))}
                    className="w-16 px-2 py-1 border border-[#d0d7de] rounded text-center font-mono"
                  />
                </label>
                <label className="flex items-center gap-1 text-[11px] text-[#57606a]">
                  동시 실행
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={nextGenConcurrency}
                    onChange={(e) => setNextGenConcurrency(Math.max(1, Math.min(8, Number(e.target.value) || 2)))}
                    className="w-12 px-2 py-1 border border-[#d0d7de] rounded text-center font-mono"
                  />
                </label>
                <button
                  type="button"
                  disabled={evolving}
                  onClick={handleEvolve}
                  className="px-4 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {evolving ? '프롬프트 진화 분석 중...' : '프롬프트 업그레이드 & 다음 세대 준비'}
                </button>
              </div>
            </section>
          )}
        </main>
      </div>

      {/* Floating Selection Comment Trigger */}
      {selectionPopup && !pendingComment && (
        <button
          type="button"
          style={{ left: selectionPopup.x, top: selectionPopup.y }}
          onMouseDown={(e) => {
            e.preventDefault();
            setPendingComment({
              pane: selectionPopup.pane,
              quote: selectionPopup.quote,
              text: '',
            });
            setSelectionPopup(null);
          }}
          className="absolute z-40 px-2.5 py-1 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shadow-lg flex items-center gap-1 cursor-pointer"
        >
          <MessageSquarePlus className="w-3 h-3" />
          선택 영역에 댓글 달기
        </button>
      )}

      {/* Inline Comment Composer Popup */}
      {pendingComment && (
        <div className="fixed bottom-6 right-6 z-50 w-80 bg-white border border-indigo-300 rounded-2xl shadow-2xl p-3 space-y-2 text-xs">
          <div className="font-bold text-indigo-900 flex items-center justify-between">
            <span>인라인 댓글 작성 ({pendingComment.pane})</span>
            <button
              type="button"
              onClick={() => setPendingComment(null)}
              className="text-[11px] text-[#656d76] cursor-pointer"
            >
              취소
            </button>
          </div>
          <div className="text-[10px] text-indigo-700 italic bg-indigo-50 p-1.5 rounded border-l-2 border-indigo-400 line-clamp-2">
            &ldquo;{pendingComment.quote}&rdquo;
          </div>
          <textarea
            autoFocus
            rows={2}
            value={pendingComment.text}
            onChange={(e) => setPendingComment({ ...pendingComment, text: e.target.value })}
            placeholder="이게 왜 문제인지 입력하세요..."
            className="w-full p-2 border border-[#d0d7de] rounded-lg text-xs"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleAddComment}
              className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center gap-1 cursor-pointer"
            >
              <Send className="w-3 h-3" />
              댓글 저장
            </button>
          </div>
        </div>
      )}

      <ProviderSettingsModal
        open={showProviders}
        providers={providers}
        onClose={() => setShowProviders(false)}
        onProvidersChanged={() => void loadAll()}
      />

      <NewGenerationModal
        open={showNewGen}
        nextNumber={nextGenNumber}
        providers={providers}
        defaults={defaults}
        initial={newGenInitial}
        onClose={() => {
          setShowNewGen(false);
          setNewGenInitial(null);
        }}
        onStarted={(gen) => {
          setShowNewGen(false);
          setNewGenInitial(null);
          setGenerations((prev) => [gen, ...prev]);
          setSelectedGenId(gen.id);
        }}
      />

      <ExportCandidateModal
        candidate={exportTarget}
        onClose={() => setExportTarget(null)}
        onExported={() => {
          if (selectedGenId) void refreshCandidates(selectedGenId);
        }}
        onOpenMapFile={onOpenMapFile}
      />
    </div>
  );
};
