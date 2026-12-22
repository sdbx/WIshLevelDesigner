import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Columns3,
  FlaskConical,
  FolderOpen,
  Loader2,
  Map as MapIcon,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  PanelLeft,
  Play,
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
  X,
  XCircle,
} from 'lucide-react';
import {
  addCandidateCommentApi,
  deleteCandidateCommentApi,
  deleteGenerationApi,
  deleteSessionApi,
  fetchCandidates,
  fetchGenerationLogs,
  fetchGenerations,
  fetchLevelGenDefaults,
  fetchProviders,
  fetchSessions,
  resumeGenerationApi,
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
  SessionRecord,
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
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [generations, setGenerations] = useState<GenerationRecord[]>([]);
  const [selectedGenId, setSelectedGenId] = useState<string>('');
  const [candidates, setCandidates] = useState<CandidateRecord[]>([]);
  const [selectedCandId, setSelectedCandId] = useState<string>('');
  const [loading, setLoading] = useState(true);

  const [sortBy, setSortBy] = useState<'score' | 'idx'>('score');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('');

  // Layout controls for comfortable reading
  const [showSidebar, setShowSidebar] = useState(true);
  const [viewMode, setViewMode] = useState<'3col' | 'focus'>('3col');
  const [focusPane, setFocusPane] = useState<PaneKey>('problem');
  const [expandSummary, setExpandSummary] = useState(false);

  const [showProviders, setShowProviders] = useState(false);
  const [showNewGen, setShowNewGen] = useState(false);
  const [modalMode, setModalMode] = useState<'new-session' | 'refine-next'>('new-session');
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

  // Live logs & timer
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [logs, setLogs] = useState<GenerationLogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const logBottomRef = useRef<HTMLDivElement | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [provs, defs, sess, allGens] = await Promise.all([
        fetchProviders(),
        fetchLevelGenDefaults(),
        fetchSessions(),
        fetchGenerations(),
      ]);
      setProviders(provs);
      setDefaults(defs);
      setSessions(sess);
      setGenerations(allGens);
      setSelectedSessionId((cur) => {
        if (cur && sess.some((s) => s.id === cur)) return cur;
        return sess[0]?.id || '';
      });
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

  const sessionGenerations = useMemo(() => {
    if (!selectedSessionId) return generations;
    return generations
      .filter((g) => g.sessionId === selectedSessionId)
      .sort((a, b) => b.number - a.number);
  }, [generations, selectedSessionId]);

  useEffect(() => {
    if (selectedGenId && sessionGenerations.some((g) => g.id === selectedGenId)) {
      return;
    }
    setSelectedGenId(sessionGenerations[0]?.id || '');
  }, [sessionGenerations, selectedGenId]);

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

  const activeSession = sessions.find((s) => s.id === selectedSessionId) || null;
  const activeGen = sessionGenerations.find((g) => g.id === selectedGenId) || null;
  const activeCand = candidates.find((c) => c.id === selectedCandId) || null;

  // Poll live progress & logs while any generation is running
  useEffect(() => {
    const anyRunning = generations.some((g) => g.status === 'running');
    if (!anyRunning) return;
    const pollTimer = window.setInterval(async () => {
      const [sess, gens] = await Promise.all([
        fetchSessions().catch(() => null),
        fetchGenerations().catch(() => null),
      ]);
      if (sess) setSessions(sess);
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
    let survivors = 0;
    let discarded = 0;
    for (const c of candidates) {
      comments += c.comments.length;
      if (c.humanSummary.trim()) summaries++;
      if (c.hallOfFame) hof++;
      if (c.status === 'done') {
        if (c.decision === 'accepted') survivors++;
        else discarded++;
      }
      for (const cr of c.critic.critiques || []) {
        if (cr.vote === 'up') up++;
        if (cr.vote === 'down') down++;
      }
    }
    return {
      comments,
      summaries,
      up,
      down,
      hof,
      survivors,
      discarded,
      topCats: allCategories.slice(0, 3),
    };
  }, [candidates, allCategories]);

  const goToNextCandidate = () => {
    if (!activeCand || filteredCandidates.length === 0) return;
    const idx = filteredCandidates.findIndex((c) => c.id === activeCand.id);
    const next = filteredCandidates[idx + 1] || filteredCandidates[0];
    if (next) setSelectedCandId(next.id);
  };

  const handleDiscardAndNext = async () => {
    if (!activeCand) return;
    const idx = filteredCandidates.findIndex((c) => c.id === activeCand.id);
    const next = filteredCandidates[idx + 1] || null;
    await patchActiveCandidate({ decision: 'discarded' });
    if (next) setSelectedCandId(next.id);
  };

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
      x: Math.max(16, Math.min(rect.left - rootRect.left, rootRect.width - 190)),
      y: Math.max(8, rect.top - rootRect.top - 40),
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

  const handleStopGen = async () => {
    if (!activeGen) return;
    await stopGenerationApi(activeGen.id);
    const gens = await fetchGenerations();
    setGenerations(gens);
  };

  const handleResumeGen = async () => {
    if (!activeGen) return;
    await resumeGenerationApi(activeGen.id);
    const [sess, gens] = await Promise.all([fetchSessions(), fetchGenerations()]);
    setSessions(sess);
    setGenerations(gens);
    void refreshCandidates(activeGen.id);
  };

  const handleDeleteGen = async () => {
    if (!activeGen) return;
    if (!window.confirm(`Gen ${activeGen.number} 세대와 모든 후보·피드백을 삭제할까요?`)) return;
    await deleteGenerationApi(activeGen.id);
    const [sess, gens] = await Promise.all([fetchSessions(), fetchGenerations()]);
    setSessions(sess);
    setGenerations(gens);
    setSelectedGenId(gens.find((g) => g.sessionId === selectedSessionId)?.id || '');
  };

  const handleDeleteSession = async () => {
    if (!activeSession) return;
    if (
      !window.confirm(
        `[${activeSession.name}] 세션과 안의 모든 세대(${activeSession.generationCount}개)·후보·피드백을 삭제할까요?`
      )
    ) {
      return;
    }
    await deleteSessionApi(activeSession.id);
    const [sess, gens] = await Promise.all([fetchSessions(), fetchGenerations()]);
    setSessions(sess);
    setGenerations(gens);
    const nextSessId = sess[0]?.id || '';
    setSelectedSessionId(nextSessId);
    setSelectedGenId(gens.find((g) => g.sessionId === nextSessId)?.id || '');
  };

  const toggleZoomPane = (pane: PaneKey) => {
    if (viewMode === 'focus' && focusPane === pane) {
      setViewMode('3col');
    } else {
      setFocusPane(pane);
      setViewMode('focus');
    }
  };

  const renderPaneComments = (pane: PaneKey) => {
    const list = (activeCand?.comments || []).filter((cm) => cm.pane === pane);
    if (list.length === 0) return null;
    return (
      <div className="pt-4 mt-4 border-t border-[#e5e7eb] space-y-2.5">
        <div className="text-xs font-bold text-indigo-700">
          내 인라인 댓글 ({list.length})
        </div>
        {list.map((cm) => (
          <div
            key={cm.id}
            className="p-3 rounded-xl bg-indigo-50/75 border border-indigo-200 text-[13px] leading-relaxed space-y-1.5"
          >
            {cm.quote && (
              <div className="text-xs text-indigo-800 italic border-l-2 border-indigo-400 pl-2.5 line-clamp-3">
                &ldquo;{cm.quote}&rdquo;
              </div>
            )}
            <div className="text-[#1f2328] whitespace-pre-wrap">{cm.comment}</div>
            <div className="flex items-center justify-between text-[11px] text-[#656d76]">
              <span>{cm.author}</span>
              <button
                type="button"
                onClick={() => handleDeleteComment(cm.id)}
                className="text-rose-600 hover:underline cursor-pointer"
              >
                삭제
              </button>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderProblemPane = () => {
    if (!activeCand) return null;
    const isFocused = viewMode === 'focus';
    return (
      <section
        onMouseUp={() => handlePaneMouseUp('problem')}
        className="bg-white rounded-xl border border-[#d0d7de] flex flex-col min-h-0 h-full overflow-hidden shadow-2xs"
      >
        <div className="px-4 py-2.5 bg-blue-50/70 border-b border-blue-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-bold text-[13px] text-blue-950 truncate">
              1. 문제 · 레벨디자인 서술
            </span>
            <span className="hidden sm:inline text-[11px] text-blue-700/80">
              드래그 → 댓글
            </span>
          </div>
          <button
            type="button"
            onClick={() => toggleZoomPane('problem')}
            className="p-1 rounded hover:bg-blue-100 text-blue-800 cursor-pointer shrink-0"
            title={isFocused ? '3단 나란히 보기' : '이 패널 크게 보기'}
          >
            {isFocused ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
          <div className={`${isFocused ? 'max-w-3xl mx-auto' : ''} space-y-5`}>
            <header className="space-y-1.5 pb-3 border-b border-[#f0f2f4]">
              <div className="flex flex-wrap items-center gap-1.5">
                {activeCand.design.stageType && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                      activeCand.design.stageType.includes('해금')
                        ? 'bg-purple-100 text-purple-800 border border-purple-200'
                        : 'bg-slate-100 text-slate-700 border border-slate-200'
                    }`}
                  >
                    {activeCand.design.stageType}
                  </span>
                )}
                {(activeCand.design.abilities || []).length > 0 ? (
                  (activeCand.design.abilities || []).map((ab, i) => (
                    <span
                      key={i}
                      className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] font-semibold"
                    >
                      권한: {ab}
                    </span>
                  ))
                ) : activeCand.design.objects ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                    순수 기본 링크 (권한 없음)
                  </span>
                ) : null}
              </div>
              <h2 className="text-lg font-bold text-[#111827] leading-snug">
                {activeCand.title}
              </h2>
              {activeCand.design.roomConcept && (
                <p className="text-xs font-medium text-[#475569]">
                  {activeCand.design.roomConcept}
                </p>
              )}
              {activeCand.concept && activeCand.concept !== activeCand.design.coreGimmick && (
                <p className="text-sm text-[#4b5563] leading-relaxed">
                  {activeCand.concept}
                </p>
              )}
              {activeCand.design._meta?.designer && (
                <div className="pt-1 flex flex-wrap gap-1.5 text-[11px] font-mono text-[#656d76]">
                  <span className="px-2 py-0.5 rounded bg-[#f1f5f9] border border-[#e2e8f0]">
                    제작: {activeCand.design._meta.designer}
                  </span>
                  {activeCand.design._meta.solver && (
                    <span className="px-2 py-0.5 rounded bg-[#f1f5f9] border border-[#e2e8f0]">
                      플레이어: {activeCand.design._meta.solver}
                    </span>
                  )}
                  {activeCand.design._meta.gm && (
                    <span className="px-2 py-0.5 rounded bg-[#f1f5f9] border border-[#e2e8f0]">
                      GM: {activeCand.design._meta.gm}
                    </span>
                  )}
                  {activeCand.design._meta.critic && (
                    <span className="px-2 py-0.5 rounded bg-[#f1f5f9] border border-[#e2e8f0]">
                      평가: {activeCand.design._meta.critic}
                    </span>
                  )}
                </div>
              )}
            </header>

            {/* v11 Developer Spec Format */}
            {Array.isArray(activeCand.design.objects) && activeCand.design.objects.length > 0 ? (
              <div className="space-y-4">
                {activeCand.design.unlock && (
                  <div className="p-3.5 rounded-xl bg-purple-50 border border-purple-200 text-[13.5px] leading-relaxed text-purple-950">
                    <span className="text-xs font-bold text-purple-800 block mb-0.5">
                      챕터 핵심 해금 아이템
                    </span>
                    {activeCand.design.unlock}
                  </div>
                )}

                {(activeCand.design.coreGimmick || activeCand.design.whyFun) && (
                  <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-1.5 text-[13.5px] leading-[1.7]">
                    {activeCand.design.coreGimmick && (
                      <div>
                        <span className="text-xs font-bold text-blue-900 mr-1.5">핵심 발상</span>
                        <span className="text-[#111827] font-medium">{activeCand.design.coreGimmick}</span>
                      </div>
                    )}
                    {activeCand.design.whyFun && (
                      <p className="text-[#334155] text-[13px]">{activeCand.design.whyFun}</p>
                    )}
                  </div>
                )}

                {activeCand.design.goal && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-[13px] text-emerald-950">
                    <span className="font-bold mr-1.5">탈출 조건:</span>
                    {activeCand.design.goal}
                  </div>
                )}

                {(activeCand.design.rooms || []).length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold text-[#334155]">방 배치 &amp; 시야선</h3>
                    <div className="space-y-2">
                      {(activeCand.design.rooms || []).map((rm, i) => (
                        <div
                          key={i}
                          className="p-3.5 rounded-xl bg-[#f8fafc] border border-[#e2e8f0] text-[13.5px] leading-[1.65] space-y-1.5"
                        >
                          <div className="font-bold text-[#111827]">{rm.name || `방 ${i + 1}`}</div>
                          {rm.layout && <p className="text-[#334155]">{rm.layout}</p>}
                          {(rm.doors || []).length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {(rm.doors || []).map((d, di) => (
                                <span
                                  key={di}
                                  className="px-2 py-0.5 rounded bg-white border border-[#cbd5e1] text-[11.5px] text-[#475569]"
                                >
                                  문 · {d}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold text-[#334155]">
                    오브젝트 명세 ({activeCand.design.objects.length}개)
                  </h3>
                  {activeCand.design.objects.map((obj, oi) => (
                    <div
                      key={oi}
                      className="p-3.5 rounded-xl border border-[#d0d7de] bg-white space-y-2 text-[13.5px] leading-[1.65]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-[#111827]">{obj.name || `오브젝트 ${oi + 1}`}</strong>
                        {obj.room && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                            {obj.room}
                          </span>
                        )}
                      </div>
                      {obj.state && (
                        <div className="text-[13px] text-[#475569]">{obj.state}</div>
                      )}
                      {(obj.interactions || []).length > 0 && (
                        <ul className="list-disc pl-5 space-y-1 text-[13px] text-[#1f2328]">
                          {(obj.interactions || []).map((it, ii) => (
                            <li key={ii}>{it}</li>
                          ))}
                        </ul>
                      )}
                      {(obj.hiddenLinks || []).length > 0 && (
                        <div className="pt-1.5 border-t border-[#f0f2f4] space-y-1">
                          {(obj.hiddenLinks || []).map((lk, li) => (
                            <div
                              key={li}
                              className="text-[11.5px] font-mono px-2.5 py-1 rounded bg-violet-50 text-violet-900 border border-violet-200"
                            >
                              엔진 링크: {lk}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {((activeCand.design.solution || []).length > 0 ||
                  (activeCand.design.altSolutions || []).length > 0) && (
                  <details className="rounded-xl border border-[#e5e7eb] p-3.5 bg-[#fafbfc]" open>
                    <summary className="text-xs font-bold text-[#374151] cursor-pointer select-none">
                      정배 해법 &amp; 창발적 대안
                    </summary>
                    <div className="mt-2.5 space-y-2.5 text-[13.5px] leading-[1.7] text-[#1f2328]">
                      {(activeCand.design.solution || []).length > 0 && (
                        <ol className="list-decimal pl-5 space-y-1">
                          {(activeCand.design.solution || []).map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ol>
                      )}
                      {(activeCand.design.altSolutions || []).length > 0 && (
                        <div className="pt-2 border-t border-[#e5e7eb] space-y-1">
                          <div className="text-xs font-bold text-emerald-800">창발적 대안 해법</div>
                          <ul className="list-disc pl-5 space-y-1 text-[13px] text-[#334155]">
                            {(activeCand.design.altSolutions || []).map((a, i) => (
                              <li key={i}>{a}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </details>
                )}
              </div>
            ) : (
              <>
                <div className="text-[15px] leading-[1.85] text-[#1f2328] whitespace-pre-wrap">
                  {activeCand.design.narrative || activeCand.design.roomDescription}
                </div>

                {(activeCand.design.clues || []).length > 0 && (
                  <div className="p-4 rounded-xl bg-[#f8fafc] border border-[#e2e8f0] space-y-2">
                    <h3 className="text-xs font-bold text-[#334155] uppercase tracking-wide">
                      관찰 가능한 단서
                    </h3>
                    <ul className="list-disc pl-5 space-y-1.5 text-[13.5px] leading-[1.7] text-[#1f2328]">
                      {(activeCand.design.clues || []).map((clue, i) => (
                        <li key={i}>{clue}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {(activeCand.design.roomsSummary || []).length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold text-[#334155]">구성 구역 / 방</h3>
                    <div className="space-y-2">
                      {(activeCand.design.roomsSummary || []).map((rm, i) => (
                        <div
                          key={i}
                          className="p-3.5 rounded-xl bg-[#f8fafc] border border-[#e2e8f0] text-[13.5px] leading-[1.65]"
                        >
                          <div className="flex items-center gap-2 mb-1">
                            <strong className="text-[#111827]">{rm.name || `구역 ${i + 1}`}</strong>
                            {rm.role && (
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 font-medium">
                                {rm.role}
                              </span>
                            )}
                          </div>
                          <p className="text-[#475569]">{rm.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Existing DB */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-[#57606a]">기존 DB 활용</h3>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {(activeCand.design.usedExistingDb?.items || []).map((x, i) => (
                  <span key={`ei-${i}`} className="px-2 py-1 rounded-md bg-blue-50 text-blue-800 border border-blue-200 font-medium">
                    아이템 · {x}
                  </span>
                ))}
                {(activeCand.design.usedExistingDb?.attributes || []).map((x, i) => (
                  <span key={`ea-${i}`} className="px-2 py-1 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-medium">
                    속성 · {x}
                  </span>
                ))}
                {(activeCand.design.usedExistingDb?.actions || []).map((x, i) => (
                  <span key={`eac-${i}`} className="px-2 py-1 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-medium">
                    행위 · {x}
                  </span>
                ))}
                {(activeCand.design.usedExistingDb?.rooms || []).map((x, i) => (
                  <span key={`er-${i}`} className="px-2 py-1 rounded-md bg-purple-50 text-purple-800 border border-purple-200 font-medium">
                    방 · {x}
                  </span>
                ))}
              </div>
            </div>

            {/* Proposed New DB */}
            <div className="p-4 rounded-xl bg-purple-50/55 border border-purple-200 space-y-2.5 text-[13px] leading-[1.65]">
              <h3 className="text-xs font-bold text-purple-900">
                추가 필요한 신규 DB 제안
              </h3>
              {(activeCand.design.proposedNewDb?.attributes || []).map((a, i) => (
                <div key={`na-${i}`}>
                  <span className="font-bold text-amber-700 mr-1">[신규 속성]</span>
                  <strong>{a.name}</strong> ({a.type}): <span className="text-[#374151]">{a.description}</span>
                </div>
              ))}
              {(activeCand.design.proposedNewDb?.items || []).map((it, i) => (
                <div key={`ni-${i}`}>
                  <span className="font-bold text-blue-700 mr-1">[신규 아이템]</span>
                  <strong>{it.name}</strong> (가치 {it.value ?? 0}): <span className="text-[#374151]">{it.description}</span>
                </div>
              ))}
              {(activeCand.design.proposedNewDb?.actions || []).map((ac, i) => (
                <div key={`nac-${i}`}>
                  <span className="font-bold text-emerald-700 mr-1">[신규 행위]</span>
                  <strong>{ac.name}</strong> ({ac.category}): <span className="text-[#374151]">{ac.description}</span>
                </div>
              ))}
              {(activeCand.design.proposedNewDb?.rooms || []).map((rm, i) => (
                <div key={`nr-${i}`}>
                  <span className="font-bold text-purple-700 mr-1">[신규 방]</span>
                  <strong>{rm.name}</strong>: <span className="text-[#374151]">{rm.description}</span>
                </div>
              ))}
              {(activeCand.design.proposedNewDb?.items || []).length === 0 &&
                (activeCand.design.proposedNewDb?.attributes || []).length === 0 &&
                (activeCand.design.proposedNewDb?.actions || []).length === 0 &&
                (activeCand.design.proposedNewDb?.rooms || []).length === 0 && (
                  <p className="text-xs text-[#6b7280]">신규 DB 추가 없음</p>
                )}
            </div>

            {!(Array.isArray(activeCand.design.objects) && activeCand.design.objects.length > 0) && (
              <details className="rounded-xl border border-[#e5e7eb] p-3.5 bg-[#fafbfc]">
                <summary className="text-xs font-bold text-[#374151] cursor-pointer select-none">
                  제작기 의도된 해법 펼치기
                </summary>
                <div className="mt-2.5 space-y-2 text-[13.5px] leading-[1.7] text-[#1f2328]">
                  <p className="font-medium">{activeCand.design.intendedSolution?.summary}</p>
                  <ol className="list-decimal pl-5 space-y-1">
                    {(activeCand.design.intendedSolution?.steps || []).map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </div>
              </details>
            )}

            {renderPaneComments('problem')}
          </div>
        </div>
      </section>
    );
  };

  const renderSolverPane = () => {
    if (!activeCand) return null;
    const isFocused = viewMode === 'focus';
    return (
      <section
        onMouseUp={() => handlePaneMouseUp('solver')}
        className="bg-white rounded-xl border border-[#d0d7de] flex flex-col min-h-0 h-full overflow-hidden shadow-2xs"
      >
        <div className="px-4 py-2.5 bg-emerald-50/75 border-b border-emerald-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-bold text-[13px] text-emerald-950 truncate">
              2. 풀이 · 독립 풀이기 사고 과정
            </span>
            {activeCand.status === 'done' && (
              activeCand.passedStage1 ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold shrink-0">
                  <CheckCircle2 className="w-3 h-3" /> 1차 통과
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[11px] font-bold shrink-0">
                  <XCircle className="w-3 h-3" /> 1차 보류
                </span>
              )
            )}
          </div>
          <button
            type="button"
            onClick={() => toggleZoomPane('solver')}
            className="p-1 rounded hover:bg-emerald-100 text-emerald-800 cursor-pointer shrink-0"
            title={isFocused ? '3단 나란히 보기' : '이 패널 크게 보기'}
          >
            {isFocused ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
          <div className={`${isFocused ? 'max-w-3xl mx-auto' : ''} space-y-4`}>
            {activeCand.solver.naturalnessReason && (
              <div className="p-3.5 rounded-xl bg-[#f8fafc] border border-[#e2e8f0] text-sm leading-[1.7] text-[#1f2328]">
                <strong className="text-[#0f172a] block text-xs mb-1">블라인드 플레이 결과</strong>
                {activeCand.solver.naturalnessReason}
              </div>
            )}

            {activeCand.solver.initialScene && (
              <div className="p-3.5 rounded-xl bg-slate-900 text-slate-100 text-[13px] leading-[1.7] space-y-1">
                <div className="text-[11px] font-bold text-slate-400">0턴 GM 진입 묘사 (블라인드 시작 시점)</div>
                <div className="whitespace-pre-wrap">{activeCand.solver.initialScene}</div>
              </div>
            )}

            {Array.isArray(activeCand.solver.turns) && activeCand.solver.turns.length > 0 ? (
              <div className="space-y-3">
                {activeCand.solver.turns.map((tr, idx) => (
                  <div
                    key={idx}
                    className={`p-4 rounded-xl border space-y-2 text-[13.5px] leading-[1.7] ${
                      tr.cleared
                        ? 'border-emerald-400 bg-emerald-50/50'
                        : 'border-emerald-200 bg-emerald-50/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-emerald-900">
                        Turn {tr.turn ?? idx + 1}
                      </span>
                      {tr.cleared && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                          탈출 성공
                        </span>
                      )}
                    </div>
                    {tr.thought && (
                      <div>
                        <span className="font-bold text-indigo-700 mr-1.5">생각</span>
                        <span className="text-[#1f2328]">{tr.thought}</span>
                      </div>
                    )}
                    <div>
                      <span className="font-bold text-emerald-800 mr-1.5">행동</span>
                      <span className="text-[#111827] font-medium">{tr.action}</span>
                    </div>
                    {tr.impression && tr.impression !== '없음' && (
                      <div className="px-2.5 py-1.5 rounded-lg bg-amber-50/80 border border-amber-200 text-[12.5px] text-amber-950">
                        <span className="font-bold mr-1">체감:</span>
                        {tr.impression}
                      </div>
                    )}
                    <div className="pt-1.5 border-t border-emerald-200/70 text-[#334155]">
                      <span className="font-bold text-slate-700 mr-1.5">GM 판정</span>
                      {tr.gmOutcome}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                {(activeCand.solver.steps || []).map((st, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/30 space-y-2 text-[13.5px] leading-[1.7]"
                  >
                    <div className="text-xs font-bold text-emerald-800">
                      Step {st.stepNumber ?? idx + 1}
                    </div>
                    <div>
                      <span className="font-bold text-slate-700 mr-1.5">단서</span>
                      <span className="text-[#1f2328]">{st.observedCue}</span>
                    </div>
                    <div>
                      <span className="font-bold text-indigo-700 mr-1.5">사고</span>
                      <span className="text-[#1f2328]">{st.thoughtProcess}</span>
                    </div>
                    <div>
                      <span className="font-bold text-emerald-700 mr-1.5">행동</span>
                      <span className="text-[#1f2328]">{st.actionTaken}</span>
                    </div>
                    <div className="pt-1 border-t border-emerald-200/70 text-[#475569]">
                      <span className="font-bold text-slate-600 mr-1.5">결과</span>
                      {st.result}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {activeCand.solver.finalSolution && (
              <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 text-sm leading-[1.75] text-[#1f2328]">
                <strong className="text-blue-900 text-xs block mb-1">최종 도출 풀이</strong>
                {activeCand.solver.finalSolution}
              </div>
            )}

            {(activeCand.solver.frictionPoints || []).length > 0 && (
              <div className="p-4 rounded-xl bg-amber-50/75 border border-amber-200 text-[13.5px] leading-[1.7] space-y-1.5">
                <strong className="text-amber-900 text-xs block">막히거나 어색했던 지점</strong>
                <ul className="list-disc pl-5 space-y-1 text-[#1f2328]">
                  {(activeCand.solver.frictionPoints || []).map((fp, i) => (
                    <li key={i}>{fp}</li>
                  ))}
                </ul>
              </div>
            )}

            {renderPaneComments('solver')}
          </div>
        </div>
      </section>
    );
  };

  const renderCriticPane = () => {
    if (!activeCand) return null;
    const isFocused = viewMode === 'focus';
    return (
      <section
        onMouseUp={() => handlePaneMouseUp('critic')}
        className="bg-white rounded-xl border border-[#d0d7de] flex flex-col min-h-0 h-full overflow-hidden shadow-2xs"
      >
        <div className="px-4 py-2.5 bg-amber-50/75 border-b border-amber-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-bold text-[13px] text-amber-950 truncate">
              3. LLM 평가 · 피드백 검증
            </span>
            {activeCand.status === 'done' && (
              <span className="px-2 py-0.5 rounded-full bg-amber-200/80 text-amber-950 font-mono text-xs font-bold shrink-0">
                {activeCand.score} / 100
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => toggleZoomPane('critic')}
            className="p-1 rounded hover:bg-amber-100 text-amber-800 cursor-pointer shrink-0"
            title={isFocused ? '3단 나란히 보기' : '이 패널 크게 보기'}
          >
            {isFocused ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
          <div className={`${isFocused ? 'max-w-3xl mx-auto' : ''} space-y-4`}>
            {activeCand.critic.verdict && (
              <div className="flex items-center gap-2">
                <span
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                    activeCand.critic.verdict.includes('채용')
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      : activeCand.critic.verdict.includes('다듬기')
                        ? 'bg-amber-50 text-amber-900 border-amber-300'
                        : 'bg-rose-50 text-rose-800 border-rose-300'
                  }`}
                >
                  판정: {activeCand.critic.verdict}
                </span>
              </div>
            )}

            {activeCand.critic.breakdown && (
              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  ['일상·분위기', activeCand.critic.breakdown.atmosphereAndNaturalness],
                  ['재미·아하', activeCand.critic.breakdown.funAndAha],
                  ['인지 개연성', activeCand.critic.breakdown.playerDiscovery],
                  ['3D 구현성', activeCand.critic.breakdown.implementability],
                ].map(([label, val]) => {
                  const num = Number(val ?? 0);
                  return (
                    <div
                      key={String(label)}
                      className="p-2.5 rounded-lg bg-[#f8fafc] border border-[#e2e8f0] space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#334155]">{label}</span>
                        <span className="font-mono font-bold text-[#0f172a]">{num}/25</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#e2e8f0] overflow-hidden">
                        <div
                          className={`h-full ${
                            num >= 20 ? 'bg-emerald-500' : num >= 14 ? 'bg-amber-500' : 'bg-rose-500'
                          }`}
                          style={{ width: `${Math.min(100, Math.round((num / 25) * 100))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {(activeCand.categories || []).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {(activeCand.categories || []).map((cat) => (
                  <span
                    key={cat}
                    className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-950 text-xs font-semibold"
                  >
                    #{cat}
                  </span>
                ))}
              </div>
            )}

            {activeCand.critic.summary && (
              <div className="p-4 rounded-xl bg-[#f8fafc] border border-[#e2e8f0] text-sm leading-[1.75] text-[#1f2328]">
                {activeCand.critic.summary}
              </div>
            )}

            {activeCand.critic.naturalnessReview && (
              <div className="p-4 rounded-xl bg-indigo-50/60 border border-indigo-200 text-[13.5px] leading-[1.7] text-indigo-950 space-y-1">
                <strong className="text-xs text-indigo-900 block">
                  분위기 · 스토리 · 일상 자연스러움 진단
                </strong>
                <div className="whitespace-pre-wrap">{activeCand.critic.naturalnessReview}</div>
              </div>
            )}

            <div className="space-y-3">
              {(activeCand.critic.critiques || []).map((cr) => (
                <div
                  key={cr.id}
                  className="p-4 rounded-xl border border-[#d0d7de] bg-[#fafbfc] space-y-2.5 text-[13px] leading-[1.65]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${
                          cr.severity === 'major'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {cr.category}
                      </span>
                      <div className="font-bold text-sm text-[#111827]">{cr.title}</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleCritiqueVoteOrReply(cr.id, {
                            vote: cr.vote === 'up' ? null : 'up',
                          })
                        }
                        className={`p-1.5 rounded-lg border cursor-pointer ${
                          cr.vote === 'up'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-[#57606a] border-[#d0d7de] hover:bg-emerald-50'
                        }`}
                        title="적절한 피드백"
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleCritiqueVoteOrReply(cr.id, {
                            vote: cr.vote === 'down' ? null : 'down',
                          })
                        }
                        className={`p-1.5 rounded-lg border cursor-pointer ${
                          cr.vote === 'down'
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-white text-[#57606a] border-[#d0d7de] hover:bg-rose-50'
                        }`}
                        title="부적절한 피드백"
                      >
                        <ThumbsDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-[#374151] whitespace-pre-wrap">{cr.detail}</p>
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
                    placeholder="이 LLM 피드백에 대한 사람 의견 (대댓글)..."
                    className="w-full px-3 py-1.5 text-xs border border-[#d0d7de] rounded-lg bg-white focus:outline-none focus:border-indigo-400"
                  />
                </div>
              ))}
            </div>

            {renderPaneComments('critic')}
          </div>
        </div>
      </section>
    );
  };

  const nextGenNumber = (sessionGenerations.reduce((m, g) => Math.max(m, g.number), 0) || 0) + 1;

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center text-sm text-[#656d76]">
        레벨디자인 양산 스튜디오를 불러오는 중...
      </div>
    );
  }

  return (
    <div ref={studioRef} className="relative h-full flex flex-col bg-[#f3f4f6] overflow-hidden">
      {/* Slim Top Studio Bar */}
      <div className="px-3 py-2 bg-white border-b border-[#d0d7de] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowSidebar((v) => !v)}
            className={`p-1.5 rounded-lg border cursor-pointer ${
              showSidebar
                ? 'bg-[#f1f5f9] border-[#cbd5e1] text-[#0f172a]'
                : 'bg-white border-[#d0d7de] text-[#64748b] hover:bg-[#f8fafc]'
            }`}
            title={showSidebar ? '후보 목록 접기' : '후보 목록 펼치기'}
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1.5 font-bold text-sm text-[#111827] mr-1">
            <FlaskConical className="w-4 h-4 text-purple-600" />
            <span>양산 스튜디오</span>
          </div>

          {/* Session Picker */}
          <div className="flex items-center gap-1">
            <FolderOpen className="w-3.5 h-3.5 text-[#64748b]" />
            <select
              value={selectedSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              className="px-2 py-1 text-xs font-semibold border border-[#d0d7de] rounded-lg bg-[#f8fafc] max-w-[180px]"
              title="세션 선택"
            >
              {sessions.length === 0 ? (
                <option value="">(세션 없음)</option>
              ) : (
                sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.generationCount}세대)
                  </option>
                ))
              )}
            </select>
            {activeSession && (
              <button
                type="button"
                onClick={handleDeleteSession}
                className="p-1 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-500 cursor-pointer"
                title="현재 세션 전체 삭제"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <span className="text-[#cbd5e1]">/</span>

          {/* Generation (Step) Picker inside Session */}
          <select
            value={selectedGenId}
            onChange={(e) => setSelectedGenId(e.target.value)}
            className="px-2.5 py-1 text-xs font-semibold border border-[#d0d7de] rounded-lg bg-white"
            title="세션 내 세대(스텝) 선택"
          >
            {sessionGenerations.length === 0 ? (
              <option value="">(세대 없음)</option>
            ) : (
              sessionGenerations.map((g) => (
                <option key={g.id} value={g.id}>
                  Gen {g.number} ({g.mode === 'refine' ? '개선' : '초안'}) · {g.completedCount}/{g.targetCount}
                </option>
              ))
            )}
          </select>

          {activeGen && (
            <div className="flex items-center gap-2 text-xs">
              <div className="w-24 h-2 rounded-full bg-[#e5e7eb] overflow-hidden">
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
              <span className="text-[#475569] font-mono text-[11px]">
                {activeGen.completedCount}/{activeGen.targetCount} · 통과 {activeGen.passedCount}
                {activeGen.failedCount > 0 ? ` · 실패 ${activeGen.failedCount}` : ''}
              </span>
              {activeGen.status === 'running' ? (
                <button
                  type="button"
                  onClick={handleStopGen}
                  className="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  중단
                </button>
              ) : (
                (() => {
                  const doneOnly = Math.max(0, activeGen.completedCount - activeGen.failedCount);
                  const remaining = Math.max(0, activeGen.targetCount - doneOnly);
                  if (remaining <= 0) return null;
                  return (
                    <button
                      type="button"
                      onClick={handleResumeGen}
                      className="px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      title="완료된 후보는 유지하고 미완료/실패한 후보만 이어서 다시 실행합니다"
                    >
                      <Play className="w-2.5 h-2.5 fill-current" />
                      이어하기 ({remaining}건)
                    </button>
                  );
                })()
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

        <div className="flex items-center gap-1.5 flex-wrap">
          {/* View Mode Toggle */}
          <div className="inline-flex rounded-lg border border-[#d0d7de] bg-[#f8fafc] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('3col')}
              className={`px-2 py-1 rounded-md font-medium flex items-center gap-1 cursor-pointer ${
                viewMode === '3col' ? 'bg-white text-[#111827] shadow-2xs' : 'text-[#64748b]'
              }`}
              title="3단 나란히 보기"
            >
              <Columns3 className="w-3.5 h-3.5" />
              3단
            </button>
            <button
              type="button"
              onClick={() => setViewMode('focus')}
              className={`px-2 py-1 rounded-md font-medium flex items-center gap-1 cursor-pointer ${
                viewMode === 'focus' ? 'bg-white text-[#111827] shadow-2xs' : 'text-[#64748b]'
              }`}
              title="1단 집중 읽기 모드"
            >
              <Maximize2 className="w-3 h-3" />
              집중
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowLogs((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1 cursor-pointer ${
              showLogs
                ? 'bg-slate-900 border-slate-900 text-white'
                : 'bg-white border-[#d0d7de] text-[#1f2328] hover:bg-[#f3f4f6]'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            로그 ({logs.length})
          </button>

          <button
            type="button"
            onClick={() => setShowProviders(true)}
            className="px-2.5 py-1.5 rounded-lg border border-[#d0d7de] bg-white hover:bg-[#f3f4f6] text-xs font-medium flex items-center gap-1 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-indigo-600" />
            API/AGY
          </button>

          <button
            type="button"
            onClick={() => {
              setModalMode('new-session');
              setShowNewGen(true);
            }}
            className="px-2.5 py-1.5 rounded-lg border border-purple-300 bg-purple-50 hover:bg-purple-100 text-purple-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            새 세션
          </button>

          {activeGen && (
            <button
              type="button"
              disabled={activeGen.status === 'running' || genStats.survivors === 0}
              onClick={() => {
                setModalMode('refine-next');
                setShowNewGen(true);
              }}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              title="탈락시킨 후보를 제외한 생존 후보들을 피드백과 함께 다음 세대로 개선합니다"
            >
              <Sparkles className="w-3.5 h-3.5" />
              생존 {genStats.survivors}건 → Gen {nextGenNumber} 개선
            </button>
          )}
        </div>
      </div>

      {/* Live Execution Log Console */}
      {showLogs && (
        <div className="shrink-0 max-h-36 overflow-y-auto bg-[#0f172a] text-slate-100 border-b border-slate-700 px-3 py-2 font-mono text-[11px] leading-relaxed">
          {logs.length === 0 ? (
            <div className="text-slate-400">
              아직 기록된 실행 로그가 없습니다. (새 세대 실행 시 API/CLI 호출·스트리밍·오류 내역이 여기에 표시됩니다.)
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

      {/* Main Split: Collapsible Left List + Full-Height Right Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {showSidebar && (
          <aside className="w-64 shrink-0 bg-white border-r border-[#d0d7de] flex flex-col min-h-0">
            <div className="p-3 border-b border-[#eaeef2] space-y-2 text-xs">
              <div className="flex items-center justify-between gap-1">
                <span className="font-bold text-[#111827]">
                  후보 ({filteredCandidates.length})
                  <span className="ml-1.5 text-[10px] font-medium text-emerald-700">
                    생존 {genStats.survivors}
                  </span>
                  {genStats.discarded > 0 && (
                    <span className="ml-1 text-[10px] font-medium text-rose-600">
                      탈락 {genStats.discarded}
                    </span>
                  )}
                </span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'score' | 'idx')}
                  className="px-1.5 py-0.5 border border-[#d0d7de] rounded bg-white text-[11px]"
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
                    className={`px-2 py-0.5 rounded-full border text-[11px] cursor-pointer ${
                      filterMode === k
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-[#475569] border-[#d0d7de] hover:bg-[#f6f8fa]'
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
                  className="w-full px-2 py-1 border border-[#d0d7de] rounded bg-white text-[11px]"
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
                <div className="p-6 text-center text-xs text-[#64748b] leading-relaxed">
                  {generations.length === 0
                    ? '우측 상단 [새 세대] 버튼을 눌러 첫 양산을 시작해보세요.'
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
                      className={`w-full p-3 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-purple-50 border-l-4 border-l-purple-600'
                          : 'hover:bg-[#f8fafc]'
                      } ${c.decision === 'discarded' ? 'opacity-60' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-1.5 mb-1">
                        <span className="text-[11px] font-mono text-[#64748b]">#{c.idx}</span>
                        <div className="flex items-center gap-1">
                          {c.hallOfFame && <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />}
                          {c.exportedMapId && (
                            <span className="px-1.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              제작됨
                            </span>
                          )}
                          {c.decision === 'discarded' && (
                            <span className="px-1.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                              폐기
                            </span>
                          )}
                          <span
                            className={`px-1.5 py-0.5 rounded text-[11px] font-bold font-mono ${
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
                                : c.prevScore !== null
                                  ? `${c.prevScore}→${c.score}점`
                                  : `${c.score}점`}
                          </span>
                        </div>
                      </div>
                      <div className="text-[13px] font-semibold text-[#111827] leading-snug line-clamp-2">
                        {c.title || `후보 #${c.idx}`}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                        {c.passedStage1 ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                            1차 통과
                          </span>
                        ) : c.status === 'done' ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                            1차 보류
                          </span>
                        ) : null}
                        {c.comments.length > 0 && (
                          <span className="text-[10px] text-indigo-600 font-semibold">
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
        )}

        {/* Full-Height Right Workspace */}
        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {!activeCand ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-sm text-[#64748b] p-10 gap-2">
              <FlaskConical className="w-10 h-10 text-purple-400" />
              <p className="font-bold text-base text-[#111827]">
                레벨디자인 양산 · 세대 진화 스튜디오
              </p>
              <p className="max-w-md leading-relaxed">
                제작기 → 독립 풀이기 → 평가기 3단계로 서술형 레벨디자인을 양산하고, 넓은 화면에서 편하게 읽으며 드래그 댓글·평가 검증 후 다음 세대로 진화시키세요.
              </p>
            </div>
          ) : activeCand.status === 'failed' ? (
            <div className="m-4 p-5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-900 space-y-3 overflow-y-auto">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="font-bold text-base">후보 #{activeCand.idx} 생성 실패</div>
                {activeGen && activeGen.status !== 'running' && (
                  <button
                    type="button"
                    onClick={handleResumeGen}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    실패/미완료 후보 다시 돌리기
                  </button>
                )}
              </div>
              <pre className="whitespace-pre-wrap text-xs leading-relaxed font-mono bg-white p-3 rounded-lg border border-rose-200">
                {activeCand.errorMessage}
              </pre>
            </div>
          ) : (
            <>
              {/* Running / Stopped Banner */}
              {activeCand.status === 'running' && (
                <div className="px-3 pt-3 shrink-0">
                  {activeGen?.status === 'running' ? (
                    <div className="px-4 py-2.5 rounded-xl bg-purple-50 border border-purple-200 text-xs text-purple-950 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Loader2 className="w-4 h-4 text-purple-600 animate-spin shrink-0" />
                        <div className="font-bold truncate">
                          {activeCand.concept?.startsWith('[')
                            ? activeCand.concept
                            : activeCand.title || '생성 중...'}
                        </div>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-white border border-purple-200 font-mono font-bold text-purple-800 shrink-0">
                        경과 {Math.max(0, Math.floor((nowMs - new Date(activeCand.createdAt).getTime()) / 1000))}초
                      </span>
                    </div>
                  ) : (
                    <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-center justify-between gap-2">
                      <div className="font-bold">중단됨 (서버 재시작 또는 수동 중단)</div>
                      <span className="text-amber-800">새 세대를 시작해 다시 생성해주세요.</span>
                    </div>
                  )}
                </div>
              )}

              {/* Change Note Banner for Refined Candidates */}
              {activeCand.changeNote && activeCand.status === 'done' && (
                <div className="px-3 pt-2.5 shrink-0">
                  <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-start gap-2 leading-relaxed">
                    <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white font-mono text-[10px] font-bold shrink-0 mt-0.5">
                      {activeCand.prevScore !== null
                        ? `${activeCand.prevScore}→${activeCand.score}점`
                        : '개선됨'}
                    </span>
                    <div className="min-w-0">
                      <span className="font-bold mr-1">이번 라운드 수정 내역:</span>
                      <span>{activeCand.changeNote}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Focus Mode Tab Switcher */}
              {viewMode === 'focus' && (
                <div className="px-3 pt-3 flex items-center justify-center gap-1.5 shrink-0">
                  {(
                    [
                      ['problem', '1. 문제 서술', 'blue'],
                      ['solver', '2. 풀이기 사고', 'emerald'],
                      ['critic', `3. LLM 평가 (${activeCand.score}점)`, 'amber'],
                    ] as Array<[PaneKey, string, string]>
                  ).map(([k, label, color]) => {
                    const active = focusPane === k;
                    const activeClass =
                      color === 'blue'
                        ? 'bg-blue-600 text-white border-blue-600'
                        : color === 'emerald'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-amber-500 text-white border-amber-500';
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setFocusPane(k)}
                        className={`px-4 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                          active ? activeClass : 'bg-white border-[#d0d7de] text-[#475569] hover:bg-[#f8fafc]'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Full-Height Panes */}
              <div className="flex-1 min-h-0 p-3 overflow-hidden">
                {viewMode === '3col' ? (
                  <div className="h-full grid grid-cols-1 xl:grid-cols-3 gap-3 min-h-0">
                    {renderProblemPane()}
                    {renderSolverPane()}
                    {renderCriticPane()}
                  </div>
                ) : (
                  <div className="h-full min-h-0">
                    {focusPane === 'problem' && renderProblemPane()}
                    {focusPane === 'solver' && renderSolverPane()}
                    {focusPane === 'critic' && renderCriticPane()}
                  </div>
                )}
              </div>

              {/* Compact Bottom Action Bar for Current Candidate */}
              <div className="shrink-0 bg-white border-t border-[#d0d7de] px-4 py-2.5 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={summaryDraft}
                    onChange={(e) => setSummaryDraft(e.target.value)}
                    onBlur={() => {
                      if (summaryDraft !== activeCand.humanSummary) {
                        void patchActiveCandidate({ humanSummary: summaryDraft });
                      }
                    }}
                    placeholder="현재 레벨디자인 종합 피드백 (사람 의견 최우선 반영)..."
                    className="flex-1 min-w-[220px] px-3 py-1.5 border border-[#d0d7de] rounded-lg text-xs focus:outline-none focus:border-purple-500"
                  />
                  <button
                    type="button"
                    onClick={() => setExpandSummary((v) => !v)}
                    className="px-2 py-1.5 rounded-lg border border-[#d0d7de] bg-white hover:bg-[#f3f4f6] text-xs text-[#475569] cursor-pointer"
                    title="종합 메모 크게 쓰기"
                  >
                    {expandSummary ? '접기' : '확대'}
                  </button>
                  <button
                    type="button"
                    disabled={savingCand}
                    onClick={() => patchActiveCandidate({ humanSummary: summaryDraft })}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    {savingCand ? '저장 중' : '저장'}
                  </button>

                  <div className="w-px h-5 bg-[#e5e7eb] mx-0.5 hidden sm:block" />

                  <button
                    type="button"
                    onClick={() =>
                      patchActiveCandidate({
                        decision: activeCand.decision === 'accepted' ? 'discarded' : 'accepted',
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      activeCand.decision === 'accepted'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                        : 'bg-rose-600 text-white border-rose-600'
                    }`}
                  >
                    {activeCand.decision === 'accepted' ? '수용됨' : '폐기됨'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      patchActiveCandidate({
                        hallOfFame: !activeCand.hallOfFame,
                        hallCategory: hofCategoryDraft,
                      })
                    }
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border flex items-center gap-1 cursor-pointer ${
                      activeCand.hallOfFame
                        ? 'bg-amber-400 text-amber-950 border-amber-500'
                        : 'bg-white text-[#475569] border-[#d0d7de] hover:bg-amber-50'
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
                      placeholder="카테고리"
                      className="w-28 px-2 py-1.5 border border-amber-300 rounded-lg text-xs"
                    />
                  )}

                  <button
                    type="button"
                    onClick={() => setExportTarget(activeCand)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <MapIcon className="w-3.5 h-3.5" />
                    {activeCand.exportedMapId ? '다시 제작' : '파일로 제작'}
                  </button>

                  <div className="w-px h-5 bg-[#e5e7eb] mx-0.5 hidden sm:block" />

                  <button
                    type="button"
                    disabled={savingCand || activeCand.decision === 'discarded'}
                    onClick={handleDiscardAndNext}
                    className="px-2.5 py-1.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 text-rose-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    title="근본적 문제가 있는 아이디어를 탈락시키고 다음 후보로 이동"
                  >
                    탈락 &amp; 다음
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={goToNextCandidate}
                    className="px-2.5 py-1.5 rounded-lg border border-[#d0d7de] bg-white hover:bg-[#f3f4f6] text-[#1f2328] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    title="다음 후보 보기"
                  >
                    다음
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {expandSummary && (
                  <textarea
                    rows={4}
                    value={summaryDraft}
                    onChange={(e) => setSummaryDraft(e.target.value)}
                    onBlur={() => {
                      if (summaryDraft !== activeCand.humanSummary) {
                        void patchActiveCandidate({ humanSummary: summaryDraft });
                      }
                    }}
                    placeholder="자세한 종합 피드백 메모를 작성하세요..."
                    className="w-full p-3 border border-[#d0d7de] rounded-xl text-[13.5px] leading-relaxed focus:outline-none focus:border-purple-500"
                  />
                )}
              </div>
            </>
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
          className="absolute z-40 px-3 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-lg flex items-center gap-1.5 cursor-pointer"
        >
          <MessageSquarePlus className="w-3.5 h-3.5" />
          선택 영역에 댓글 달기
        </button>
      )}

      {/* Inline Comment Composer Popup */}
      {pendingComment && (
        <div className="fixed bottom-16 right-6 z-50 w-96 max-w-[92vw] bg-white border border-indigo-300 rounded-2xl shadow-2xl p-4 space-y-2.5 text-xs">
          <div className="font-bold text-sm text-indigo-950 flex items-center justify-between">
            <span>인라인 댓글 작성 ({pendingComment.pane})</span>
            <button
              type="button"
              onClick={() => setPendingComment(null)}
              className="text-xs text-[#64748b] hover:text-[#111827] cursor-pointer"
            >
              취소
            </button>
          </div>
          <div className="text-xs text-indigo-800 italic bg-indigo-50 p-2 rounded-lg border-l-2 border-indigo-400 line-clamp-3">
            &ldquo;{pendingComment.quote}&rdquo;
          </div>
          <textarea
            autoFocus
            rows={3}
            value={pendingComment.text}
            onChange={(e) => setPendingComment({ ...pendingComment, text: e.target.value })}
            placeholder="이게 왜 문제인지 입력하세요..."
            className="w-full p-2.5 border border-[#d0d7de] rounded-xl text-[13px] leading-relaxed"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleAddComment}
              className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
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
        launchMode={modalMode}
        nextNumber={modalMode === 'refine-next' ? nextGenNumber : 1}
        sessionId={modalMode === 'refine-next' ? selectedSessionId : undefined}
        defaultSessionName={`세션 #${sessions.length + 1}`}
        survivorCount={genStats.survivors}
        discardedCount={genStats.discarded}
        providers={providers}
        defaults={defaults}
        sourceGen={modalMode === 'refine-next' ? activeGen : null}
        sourceStats={modalMode === 'refine-next' ? genStats : null}
        onClose={() => setShowNewGen(false)}
        onStarted={({ generation, session }) => {
          setShowNewGen(false);
          setSessions((prev) => {
            const exists = prev.some((s) => s.id === session.id);
            return exists
              ? prev.map((s) => (s.id === session.id ? session : s))
              : [session, ...prev];
          });
          setSelectedSessionId(session.id);
          setGenerations((prev) => [generation, ...prev]);
          setSelectedGenId(generation.id);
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
