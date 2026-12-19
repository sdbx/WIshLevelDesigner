import React, { useState } from 'react';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { common, createLowlight } from 'lowlight';
import { Check, Copy } from 'lucide-react';

const lowlight = createLowlight(common);

const LANGUAGES = [
  { value: '', label: '자동 감지 (auto)' },
  { value: 'plaintext', label: 'Plain Text' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
  { value: 'csharp', label: 'C#' },
  { value: 'cpp', label: 'C++' },
  { value: 'json', label: 'JSON' },
  { value: 'xml', label: 'HTML / XML' },
  { value: 'css', label: 'CSS' },
  { value: 'bash', label: 'Bash / Shell' },
  { value: 'sql', label: 'SQL' },
  { value: 'yaml', label: 'YAML' },
  { value: 'markdown', label: 'Markdown' },
];

const CodeBlockNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes }) => {
  const [copied, setCopied] = useState(false);
  const rawLang = String(node.attrs.language || '');
  const normalizedLang = rawLang === 'html' ? 'xml' : rawLang;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(node.textContent || '');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <NodeViewWrapper className="notion-code-block group relative my-3 rounded-lg border border-[#d8dee4] bg-[#f6f8fa] overflow-hidden">
      <div
        contentEditable={false}
        className="flex items-center justify-between px-3 py-1.5 bg-[#eef1f4] border-b border-[#e1e6eb] select-none"
      >
        <select
          value={LANGUAGES.some((l) => l.value === normalizedLang) ? normalizedLang : ''}
          onChange={(e) => updateAttributes({ language: e.target.value || null })}
          className="text-[11px] font-medium text-[#57606a] bg-transparent hover:bg-[#e2e7ec] rounded px-1.5 py-0.5 cursor-pointer focus:outline-none focus:ring-1 focus:ring-blue-400"
          title="코드 언어 선택"
        >
          {LANGUAGES.map((l) => (
            <option key={l.value || 'auto'} value={l.value}>
              {l.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium text-[#57606a] hover:text-[#1f2328] hover:bg-[#e2e7ec] cursor-pointer transition-colors"
          title="코드 복사"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-600" />
              <span className="text-emerald-700">복사됨</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>복사</span>
            </>
          )}
        </button>
      </div>

      <pre className="!m-0 !border-0 !rounded-none !bg-transparent !px-4 !py-3 overflow-x-auto text-[13px] leading-[1.6] font-mono">
        <NodeViewContent<'code'> as="code" className={normalizedLang ? `language-${normalizedLang}` : ''} />
      </pre>
    </NodeViewWrapper>
  );
};

export const NotionCodeBlockExtension = CodeBlockLowlight.extend({
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      Tab: () => {
        if (!this.editor.isActive('codeBlock')) return false;
        return this.editor.commands.insertContent('  ');
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockNodeView);
  },
}).configure({
  lowlight,
  defaultLanguage: null,
});
