import React from 'react';
import { mergeAttributes, Node, wrappingInputRule } from '@tiptap/core';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { ChevronRight } from 'lucide-react';

const ToggleNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes }) => {
  const summary = String(node.attrs.summary ?? '토글 제목');
  const open = node.attrs.open !== false;

  return (
    <NodeViewWrapper className="notion-toggle my-2 rounded-lg border border-transparent hover:border-[#eaeef2] transition-colors">
      <div
        contentEditable={false}
        className="flex items-center gap-1 px-1 py-0.5 select-none"
      >
        <button
          type="button"
          onClick={() => updateAttributes({ open: !open })}
          className="p-0.5 rounded hover:bg-[#eef1f4] text-[#57606a] cursor-pointer shrink-0"
          title={open ? '접기' : '펼치기'}
        >
          <ChevronRight
            className={`w-4 h-4 transition-transform duration-150 ${
              open ? 'rotate-90' : ''
            }`}
          />
        </button>
        <input
          type="text"
          value={summary}
          onChange={(e) => updateAttributes({ summary: e.target.value })}
          onKeyDown={(e) => {
            e.stopPropagation();
          }}
          placeholder="토글 제목"
          className="flex-1 min-w-0 bg-transparent text-[15px] font-medium text-[#1f2328] placeholder:text-[#adb5bd] focus:outline-none px-1 py-0.5 rounded focus:bg-[#f6f8fa]"
        />
      </div>

      <div className={`pl-6 pr-2 pb-1 pt-0.5 notion-toggle-body ${open ? '' : 'hidden'}`}>
        <NodeViewContent />
      </div>
    </NodeViewWrapper>
  );
};

export const NotionToggleExtension = Node.create({
  name: 'toggleBlock',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      summary: {
        default: '토글 제목',
        parseHTML: (el) => el.getAttribute('data-summary') || '토글 제목',
        renderHTML: (attrs) => ({ 'data-summary': attrs.summary }),
      },
      open: {
        default: true,
        parseHTML: (el) => el.getAttribute('data-open') !== 'false',
        renderHTML: (attrs) => ({ 'data-open': attrs.open === false ? 'false' : 'true' }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-toggle-block]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-toggle-block': 'true' }, HTMLAttributes), 0];
  },

  addInputRules() {
    return [
      wrappingInputRule({
        find: /^>>\s$/,
        type: this.type,
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ToggleNodeView);
  },
});
