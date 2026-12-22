import React, { useState } from 'react';
import type { ModelOption, ProviderKind } from '../../types/levelgen';

export const PRESET_MODELS_BY_KIND: Record<ProviderKind, ModelOption[]> = {
  agy: [
    { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)' },
    { id: 'gemini-4-neon-medium', label: 'Gemini Neon (Medium)' },
    { id: 'gemini-4-carbon-high', label: 'Gemini Carbon (High)' },
    { id: 'gemini-4-carbon-medium', label: 'Gemini Carbon (Medium)' },
    { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
    { id: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 (Medium)' },
    { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' },
    { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' },
    { id: 'gemini-helium-high', label: 'Gemini Helium (High)' },
    { id: 'gemini-4-hydrogen-high', label: 'Gemini Hydrogen (High)' },
    { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)' },
  ],
  codex: [
    { id: 'gpt-6.2-sol', label: 'gpt-6.2-sol (최신 Sol)' },
    { id: 'gpt-5.4', label: 'gpt-5.4' },
    { id: 'gpt-5.3-codex', label: 'gpt-5.3-codex' },
    { id: 'o4-mini', label: 'o4-mini' },
    { id: 'o3', label: 'o3' },
  ],
  openai_compat: [
    { id: 'gpt-4.1', label: 'gpt-4.1' },
    { id: 'gpt-4.1-mini', label: 'gpt-4.1-mini' },
    { id: 'gpt-4o', label: 'gpt-4o' },
    { id: 'o4-mini', label: 'o4-mini' },
    { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro' },
    { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash' },
    { id: 'claude-sonnet-4-5', label: 'claude-sonnet-4-5' },
  ],
};

interface ModelSelectProps {
  kind: ProviderKind;
  value: string;
  onChange: (next: string) => void;
  liveOptions?: ModelOption[];
  allowDefault?: boolean;
  className?: string;
}

export const ModelSelect: React.FC<ModelSelectProps> = ({
  kind,
  value,
  onChange,
  liveOptions,
  allowDefault = true,
  className = '',
}) => {
  const options =
    liveOptions && liveOptions.length > 0 ? liveOptions : PRESET_MODELS_BY_KIND[kind];
  const isKnown = !value || options.some((o) => o.id === value);
  const [customMode, setCustomMode] = useState(!isKnown);

  if (customMode) {
    return (
      <div className={`flex items-center gap-1 ${className}`}>
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="모델 ID 직접 입력"
          className="flex-1 min-w-0 px-2 py-1 text-[11px] border border-[#d0d7de] rounded bg-white font-mono"
        />
        <button
          type="button"
          onClick={() => setCustomMode(false)}
          className="px-1.5 py-1 text-[10px] rounded border border-[#d0d7de] bg-white hover:bg-[#f3f4f6] text-[#57606a] shrink-0 cursor-pointer"
        >
          목록
        </button>
      </div>
    );
  }

  return (
    <select
      value={value}
      onChange={(e) => {
        if (e.target.value === '__custom__') {
          setCustomMode(true);
        } else {
          onChange(e.target.value);
        }
      }}
      className={`w-full px-2 py-1 text-[11px] border border-[#d0d7de] rounded bg-white font-mono ${className}`}
    >
      {allowDefault && <option value="">(프로바이더 기본 모델)</option>}
      {options.map((opt) => (
        <option key={opt.id} value={opt.id}>
          {opt.label === opt.id ? opt.id : `${opt.label} (${opt.id})`}
        </option>
      ))}
      <option value="__custom__">직접 입력...</option>
    </select>
  );
};
