import React from 'react';
import { mergeAttributes, Node, wrappingInputRule } from '@tiptap/core';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';

export type CalloutTone = 'blue' | 'amber' | 'emerald' | 'rose' | 'gray';

const EMOJI_CHOICES = ['💡', '⚠️', '🔥', '📌', '✅', '🎮', '📝'];

const TONE_STYLES: Record<CalloutTone, { box: string; dot: string; label: string }> = {
  blue: {
    box: 'bg-blue-50/75 border-blue-200 text-[#1f2328]',
    dot: 'bg-blue-500',
    label: '파랑',
  },
  amber: {
    box: 'bg-amber-50/80 border-amber-200 text-[#1f2328]',
    dot: 'bg-amber-500',
    label: '노랑',
  },
  emerald: {
    box: 'bg-emerald-50/80 border-emerald-200 text-[#1f2328]',
    dot: 'bg-emerald-500',
    label: '초록',
  },
  rose: {
    box: 'bg-rose-50/80 border-rose-200 text-[#1f2328]',
    dot: 'bg-rose-500',
    label: '빨강',
  },
  gray: {
    box: 'bg-[#f6f8fa] border-[#d8dee4] text-[#1f2328]',
    dot: 'bg-slate-400',
    label: '회색',
  },
};

const TONE_KEYS: CalloutTone[] = ['blue', 'amber', 'emerald', 'rose', 'gray'];

const CalloutNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes }) => {
  const emoji = String(node.attrs.emoji || '💡');
  const rawTone = String(node.attrs.tone || 'blue') as CalloutTone;
  const tone: CalloutTone = TONE_KEYS.includes(rawTone) ? rawTone : 'blue';
  const style = TONE_STYLES[tone];

  const cycleEmoji = () => {
    const idx = EMOJI_CHOICES.indexOf(emoji);
    const next = EMOJI_CHOICES[(idx + 1) % EMOJI_CHOICES.length];
    updateAttributes({ emoji: next });
  };

  return (
    <NodeViewWrapper
      className={`notion-callout group relative my-2.5 flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 ${style.box}`}
    >
      <button
        type="button"
        contentEditable={false}
        onClick={cycleEmoji}
        className="mt-0.5 text-lg leading-none select-none cursor-pointer rounded hover:bg-black/5 p-0.5 shrink-0"
        title="클릭해 아이콘 변경"
      >
        {emoji}
      </button>

      <div className="min-w-0 flex-1 notion-callout-body">
        <NodeViewContent />
      </div>

      <div
        contentEditable={false}
        className="absolute top-1.5 right-2 hidden group-hover:flex items-center gap-1 bg-white/90 border border-[#d8dee4] rounded-full px-1.5 py-0.5 shadow-xs"
      >
        {TONE_KEYS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => updateAttributes({ tone: t })}
            className={`w-2.5 h-2.5 rounded-full cursor-pointer ${TONE_STYLES[t].dot} ${
              t === tone ? 'ring-1 ring-offset-1 ring-slate-600' : 'opacity-65 hover:opacity-100'
            }`}
            title={`${TONE_STYLES[t].label} 테마`}
          />
        ))}
      </div>
    </NodeViewWrapper>
  );
};

export const NotionCalloutExtension = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      emoji: {
        default: '💡',
        parseHTML: (el) => el.getAttribute('data-emoji') || '💡',
        renderHTML: (attrs) => ({ 'data-emoji': attrs.emoji }),
      },
      tone: {
        default: 'blue',
        parseHTML: (el) => el.getAttribute('data-tone') || 'blue',
        renderHTML: (attrs) => ({ 'data-tone': attrs.tone }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-callout]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-callout': 'true' }, HTMLAttributes), 0];
  },

  addInputRules() {
    return [
      wrappingInputRule({
        find: /^:::\s$/,
        type: this.type,
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutNodeView);
  },
});
