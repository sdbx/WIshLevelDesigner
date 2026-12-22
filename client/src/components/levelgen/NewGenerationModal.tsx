import React, { useEffect, useState } from 'react';
import { Rocket, Sparkles, X } from 'lucide-react';
import { startGenerationApi } from '../../lib/levelgenApi';
import type {
  DefaultPrompts,
  GenerationRecord,
  LlmProviderRecord,
} from '../../types/levelgen';

interface NewGenerationModalProps {
  open: boolean;
  nextNumber: number;
  providers: LlmProviderRecord[];
  defaults: DefaultPrompts | null;
  initial?: {
    designerPrompt: string;
    solverPrompt: string;
    criticPrompt: string;
    prevDesignerPrompt?: string;
    prevSolverPrompt?: string;
    prevCriticPrompt?: string;
    parentGenerationId?: string;
    evolutionNotes?: string;
    targetCount?: number;
    concurrency?: number;
    designerProviderId?: string;
    solverProviderId?: string;
    criticProviderId?: string;
    evolverProviderId?: string;
  } | null;
  onClose: () => void;
  onStarted: (gen: GenerationRecord) => void;
}

export const NewGenerationModal: React.FC<NewGenerationModalProps> = ({
  open,
  nextNumber,
  providers,
  defaults,
  initial,
  onClose,
  onStarted,
}) => {
  const defaultProvId = providers[0]?.id || 'codex-default';

  const [targetCount, setTargetCount] = useState(10);
  const [concurrency, setConcurrency] = useState(2);
  const [designerProviderId, setDesignerProviderId] = useState(defaultProvId);
  const [designerModel, setDesignerModel] = useState('');
  const [solverProviderId, setSolverProviderId] = useState(defaultProvId);
  const [solverModel, setSolverModel] = useState('');
  const [criticProviderId, setCriticProviderId] = useState(defaultProvId);
  const [criticModel, setCriticModel] = useState('');
  const [evolverProviderId, setEvolverProviderId] = useState(defaultProvId);
  const [evolverModel, setEvolverModel] = useState('');
  const [designerPrompt, setDesignerPrompt] = useState('');
  const [solverPrompt, setSolverPrompt] = useState('');
  const [criticPrompt, setCriticPrompt] = useState('');
  const [showDiff, setShowDiff] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setTargetCount(initial?.targetCount ?? 10);
    setConcurrency(initial?.concurrency ?? 2);
    setDesignerProviderId(initial?.designerProviderId || defaultProvId);
    setSolverProviderId(initial?.solverProviderId || defaultProvId);
    setCriticProviderId(initial?.criticProviderId || defaultProvId);
    setEvolverProviderId(initial?.evolverProviderId || defaultProvId);
    setDesignerModel('');
    setSolverModel('');
    setCriticModel('');
    setEvolverModel('');
    setDesignerPrompt(initial?.designerPrompt ?? defaults?.designerPrompt ?? '');
    setSolverPrompt(initial?.solverPrompt ?? defaults?.solverPrompt ?? '');
    setCriticPrompt(initial?.criticPrompt ?? defaults?.criticPrompt ?? '');
    setShowDiff(Boolean(initial?.parentGenerationId));
    setError('');
  }, [open, initial, defaults, defaultProvId]);

  if (!open) return null;

  const handleStart = async () => {
    setStarting(true);
    setError('');
    try {
      const gen = await startGenerationApi({
        targetCount,
        concurrency,
        designerPrompt,
        solverPrompt,
        criticPrompt,
        designerProviderId,
        designerModel,
        solverProviderId,
        solverModel,
        criticProviderId,
        criticModel,
        evolverProviderId,
        evolverModel,
        parentGenerationId: initial?.parentGenerationId || null,
        evolutionNotes: initial?.evolutionNotes || '',
      });
      onStarted(gen);
    } catch (err) {
      setError(err instanceof Error ? err.message : '세대 양산 시작 실패');
    } finally {
      setStarting(false);
    }
  };

  const renderRoleSelector = (
    label: string,
    provId: string,
    setProvId: (v: string) => void,
    model: string,
    setModel: (v: string) => void
  ) => (
    <div className="p-2.5 rounded-lg border border-[#e5e7eb] bg-[#fafbfc] space-y-1.5">
      <div className="text-[11px] font-bold text-[#1f2328]">{label}</div>
      <select
        value={provId}
        onChange={(e) => setProvId(e.target.value)}
        className="w-full px-2 py-1 text-xs border border-[#d0d7de] rounded bg-white"
      >
        {providers.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} ({p.kind})
          </option>
        ))}
      </select>
      <input
        value={model}
        onChange={(e) => setModel(e.target.value)}
        placeholder="모델 오버라이드 (비우면 기본값)"
        className="w-full px-2 py-1 text-[11px] border border-[#d0d7de] rounded bg-white font-mono"
      />
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-5xl max-h-[90vh] bg-white rounded-2xl shadow-2xl border border-[#d0d7de] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#e5e7eb] flex items-center justify-between bg-[#f8f9fa]">
          <div className="flex items-center gap-2 font-bold text-sm text-[#1f2328]">
            <Sparkles className="w-4 h-4 text-purple-600" />
            {initial?.parentGenerationId
              ? `Gen ${nextNumber} 진화 프롬프트 검토 & 양산 시작`
              : `새 세대 (Gen ${nextNumber}) 양산 설정`}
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
          {initial?.evolutionNotes && (
            <div className="rounded-xl border border-purple-200 bg-purple-50/60 p-3 text-xs text-purple-950 space-y-1">
              <div className="font-bold flex items-center justify-between">
                <span>프롬프트 진화 변경 요약</span>
                {initial.prevDesignerPrompt && (
                  <button
                    type="button"
                    onClick={() => setShowDiff((v) => !v)}
                    className="text-[11px] font-semibold text-purple-700 underline cursor-pointer"
                  >
                    {showDiff ? '이전 프롬프트 비교 숨기기' : '이전 프롬프트 비교 보기'}
                  </button>
                )}
              </div>
              <p className="whitespace-pre-wrap text-[11px] leading-relaxed">
                {initial.evolutionNotes}
              </p>
            </div>
          )}

          {/* Count & Concurrency */}
          <div className="flex flex-wrap items-center gap-4 p-3 rounded-xl border border-[#e5e7eb] bg-[#fafbfc] text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-[#1f2328]">생성 개수</span>
              {[10, 30, 50, 100].map((preset) => (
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

          {/* Per-Role Model Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {renderRoleSelector('1. 제작기 (Designer)', designerProviderId, setDesignerProviderId, designerModel, setDesignerModel)}
            {renderRoleSelector('2. 풀이기 (Solver)', solverProviderId, setSolverProviderId, solverModel, setSolverModel)}
            {renderRoleSelector('3. 평가기 (Critic)', criticProviderId, setCriticProviderId, criticModel, setCriticModel)}
            {renderRoleSelector('4. 진화기 (Evolver)', evolverProviderId, setEvolverProviderId, evolverModel, setEvolverModel)}
          </div>

          {/* 3 Prompts */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {[
              {
                label: '제작기 프롬프트 (Designer)',
                val: designerPrompt,
                set: setDesignerPrompt,
                prev: initial?.prevDesignerPrompt,
              },
              {
                label: '풀이기 프롬프트 (Solver)',
                val: solverPrompt,
                set: setSolverPrompt,
                prev: initial?.prevSolverPrompt,
              },
              {
                label: '평가기 프롬프트 (Critic)',
                val: criticPrompt,
                set: setCriticPrompt,
                prev: initial?.prevCriticPrompt,
              },
            ].map((item) => (
              <div key={item.label} className="space-y-1.5">
                <div className="text-xs font-bold text-[#1f2328]">{item.label}</div>
                {showDiff && item.prev && (
                  <div className="max-h-24 overflow-y-auto p-2 rounded-lg bg-[#f6f8fa] border border-[#e5e7eb] text-[10px] text-[#656d76] whitespace-pre-wrap">
                    <span className="font-bold text-slate-500 block mb-0.5">[이전 세대]</span>
                    {item.prev}
                  </div>
                )}
                <textarea
                  rows={8}
                  value={item.val}
                  onChange={(e) => item.set(e.target.value)}
                  className="w-full p-2.5 text-xs border border-[#d0d7de] rounded-xl leading-relaxed focus:outline-none focus:ring-2 focus:ring-purple-400"
                />
              </div>
            ))}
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
            disabled={starting}
            onClick={handleStart}
            className="px-4 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Rocket className="w-3.5 h-3.5" />
            {starting ? '시작 중...' : `Gen ${nextNumber} 양산 시작 (${targetCount}개)`}
          </button>
        </div>
      </div>
    </div>
  );
};
