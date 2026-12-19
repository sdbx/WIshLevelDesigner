import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import Collaboration from '@tiptap/extension-collaboration';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import { TableKit } from '@tiptap/extension-table';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { TextStyle } from '@tiptap/extension-text-style';
import StarterKit from '@tiptap/starter-kit';
import { marked } from 'marked';
import type * as Y from 'yjs';
import {
  ArrowDown,
  ArrowUp,
  Bold,
  CheckSquare,
  ChevronRight,
  Code,
  Code2,
  Copy,
  FileText,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  ImagePlus,
  Italic,
  Link2,
  Link as LinkIcon,
  List,
  ListOrdered,
  MessageSquareQuote,
  Minus,
  Pilcrow,
  Plus,
  Quote,
  Redo2,
  SlidersHorizontal,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
  Unlink,
} from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { useWorkspace } from '../../context/WorkspaceContext';
import { uploadImageFile } from '../../lib/api';
import { extractMentions } from '../../lib/backlinks';
import { resolveMentionToken, type EntityLookup } from '../../lib/mentions';
import type { EntityType } from '../../types/workspace';
import { EntityMentionExtension } from '../editor/EntityMentionExtension';
import { NotionCalloutExtension } from '../editor/NotionCalloutExtension';
import { NotionCodeBlockExtension } from '../editor/NotionCodeBlockExtension';
import { NotionToggleExtension } from '../editor/NotionToggleExtension';
import { ENTITY_META, EntityIcon } from '../editor/MentionText';

interface IdeaDocEditorProps {
  docId: string;
  onSelectEntity: (type: EntityType, id: string) => void;
}

interface SlashPopupState {
  open: boolean;
  rawQuery: string;
  from: number;
  to: number;
  top: number;
  left: number;
}

interface BubbleState {
  open: boolean;
  top: number;
  left: number;
}

interface HoveredBlockState {
  index: number;
  top: number;
  height: number;
}

interface BlockMenuState {
  index: number;
  top: number;
  left: number;
}

type SlashOption =
  | {
      kind: 'block';
      id: string;
      label: string;
      hint: string;
      icon: React.ReactNode;
      run: () => void;
    }
  | {
      kind: 'entity';
      type: EntityType;
      id: string;
      name: string;
      subtitle?: string;
    }
  | {
      kind: 'create';
      type: EntityType;
      name: string;
    };

const PREFIX_MAP: Array<{ prefix: string; type: EntityType }> = [
  { prefix: 'item', type: 'item' },
  { prefix: '아이템', type: 'item' },
  { prefix: 'action', type: 'action' },
  { prefix: '행위', type: 'action' },
  { prefix: '행동', type: 'action' },
  { prefix: 'attr', type: 'attr' },
  { prefix: '속성', type: 'attr' },
  { prefix: 'room', type: 'room' },
  { prefix: '방', type: 'room' },
];

const TEXT_COLORS = [
  { label: '기본', value: '' },
  { label: '회색', value: '#6b7280' },
  { label: '빨강', value: '#dc2626' },
  { label: '주황', value: '#d97706' },
  { label: '초록', value: '#059669' },
  { label: '파랑', value: '#2563eb' },
  { label: '보라', value: '#7c3aed' },
];

const HIGHLIGHT_COLORS = [
  { label: '없음', value: '' },
  { label: '노랑', value: '#fef08a' },
  { label: '초록', value: '#bbf7d0' },
  { label: '파랑', value: '#bfdbfe' },
  { label: '분홍', value: '#fbcfe8' },
  { label: '주황', value: '#fed7aa' },
];

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function makeMentionSpan(type: EntityType, id: string): string {
  return `<span data-entity-mention="true" data-entity-type="${escapeHtml(
    type
  )}" data-entity-id="${escapeHtml(id)}"></span>`;
}

function healEscapedMentionSpans(str: string): string {
  return str.replace(
    /(?:<code>)?&lt;span\b(?:(?!&gt;).)*?data-entity-mention=(?:&quot;|"|')true(?:&quot;|"|')(?:(?!&gt;).)*?&gt;\s*&lt;\/span&gt;(?:<\/code>)?/gi,
    (match) => {
      const typeMatch = match.match(/data-entity-type=(&quot;|"|')(.+?)\1/i);
      const idMatch = match.match(/data-entity-id=(&quot;|"|')(.+?)\1/i);
      if (!typeMatch || !idMatch) return match;
      const rawType = typeMatch[2].trim().toLowerCase();
      if (
        rawType !== 'item' &&
        rawType !== 'attr' &&
        rawType !== 'action' &&
        rawType !== 'room'
      ) {
        return match;
      }
      return makeMentionSpan(rawType as EntityType, idMatch[2].trim());
    }
  );
}

function docContentToHtml(raw: unknown, lookup: EntityLookup): string {
  if (typeof raw !== 'string' || !raw) return '<p></p>';
  try {
    const healed = healEscapedMentionSpans(raw);
    const trimmed = healed.trimStart();
    const isAlreadyHtml =
      trimmed.startsWith('<p') ||
      trimmed.startsWith('<h') ||
      trimmed.startsWith('<ul') ||
      trimmed.startsWith('<ol') ||
      trimmed.startsWith('<table') ||
      trimmed.startsWith('<blockquote') ||
      trimmed.startsWith('<pre') ||
      trimmed.startsWith('<img') ||
      trimmed.startsWith('<hr') ||
      trimmed.startsWith('<div');

    const tokenToSpan = (inner: string): string | null => {
      const resolved = resolveMentionToken(inner, lookup);
      if (!resolved) return null;
      return makeMentionSpan(resolved.type, resolved.id);
    };

    if (isAlreadyHtml) {
      return healed
        .replace(/<code>\s*\[\[([^\]]+)\]\]\s*<\/code>/g, (full, inner: string) => {
          return tokenToSpan(inner) ?? full;
        })
        .replace(/\[\[([^\]]+)\]\]/g, (full, inner: string) => {
          return tokenToSpan(inner) ?? full;
        })
        .replace(
          /\[이미지:\s*([^\]]+)\]/g,
          (_m, url: string) => `\n<img src="${escapeHtml(url.trim())}" />\n`
        );
    }

    const placeholders: string[] = [];
    const stashMention = (full: string, inner: string): string => {
      const span = tokenToSpan(inner);
      if (!span) return full;
      const idx = placeholders.length;
      placeholders.push(span);
      return `WWMENTION${idx}WW`;
    };

    const segments = healed.split(/(```[\s\S]*?```)/g);
    const processed = segments
      .map((seg, i) => {
        if (i % 2 === 1) return seg;
        return seg
          .replace(/`\[\[([^\]]+)\]\]`/g, stashMention)
          .replace(/\[\[([^\]]+)\]\]/g, stashMention)
          .replace(
            /\[이미지:\s*([^\]]+)\]/g,
            (_m, url: string) => `\n<img src="${escapeHtml(url.trim())}" />\n`
          );
      })
      .join('');

    const parsed = marked.parse(processed, { gfm: true, breaks: true, async: false });
    if (typeof parsed !== 'string' || !parsed.trim()) return '<p></p>';
    return parsed.replace(/WWMENTION(\d+)WW/g, (_m, idxStr: string) => {
      return placeholders[Number(idxStr)] ?? '';
    });
  } catch {
    return `<p>${escapeHtml(raw)}</p>`;
  }
}

function getTopLevelBlockRange(
  docNode: { childCount: number; child: (i: number) => { nodeSize: number } },
  index: number
): { from: number; to: number } | null {
  if (index < 0 || index >= docNode.childCount) return null;
  let pos = 0;
  for (let i = 0; i < index; i++) {
    pos += docNode.child(i).nodeSize;
  }
  const size = docNode.child(index).nodeSize;
  return { from: pos, to: pos + size };
}

const IdeaDocEditorInner: React.FC<{
  docId: string;
  ydoc: Y.Doc;
  onSelectEntity: (type: EntityType, id: string) => void;
}> = ({ docId, ydoc, onSelectEntity }) => {
  const {
    connectionStatus,
    files,
    ideaDocs,
    items,
    attributes,
    actions,
    rooms,
    upsertFile,
    updateIdeaDoc,
    upsertItem,
    upsertAttribute,
    upsertAction,
    createRoom,
    getEntityName,
  } = useWorkspace();

  const file = files.find((f) => f.id === docId);
  const doc = ideaDocs[docId] || { id: docId, content: '' };
  const entityLookup = useMemo<EntityLookup>(
    () => ({ items, attributes, actions, rooms }),
    [items, attributes, actions, rooms]
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorWrapRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mirrorTimerRef = useRef<number | null>(null);
  const pendingHtmlRef = useRef<string | null>(null);
  const seededRef = useRef(false);
  const lastExternalAtRef = useRef<number>(doc.externalUpdatedAt ?? 0);
  const onSelectEntityRef = useRef(onSelectEntity);
  onSelectEntityRef.current = onSelectEntity;

  const [uploading, setUploading] = useState(false);
  const [showClassicBar, setShowClassicBar] = useState(false);
  const [slash, setSlash] = useState<SlashPopupState | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [bubble, setBubble] = useState<BubbleState | null>(null);
  const [showColorPalette, setShowColorPalette] = useState<'none' | 'text' | 'highlight'>('none');
  const [hoveredBlock, setHoveredBlock] = useState<HoveredBlockState | null>(null);
  const [blockMenu, setBlockMenu] = useState<BlockMenuState | null>(null);
  const [dragState, setDragState] = useState<{
    fromIndex: number;
    dropIndex: number;
    indicatorTop: number;
  } | null>(null);
  const [isTableActive, setIsTableActive] = useState(false);

  const slashRef = useRef<SlashPopupState | null>(null);
  slashRef.current = slash;
  const editorRef = useRef<ReturnType<typeof useEditor>>(null);
  const slashKeyHandlerRef = useRef<(e: KeyboardEvent) => boolean>(() => false);
  const fieldName = `ideaDocXml:${docId}`;

  const flushMirror = useCallback(() => {
    if (mirrorTimerRef.current !== null) {
      window.clearTimeout(mirrorTimerRef.current);
      mirrorTimerRef.current = null;
    }
    if (pendingHtmlRef.current !== null) {
      const html = pendingHtmlRef.current;
      pendingHtmlRef.current = null;
      updateIdeaDoc(docId, html);
    }
  }, [docId, updateIdeaDoc]);

  useEffect(() => {
    return () => {
      flushMirror();
    };
  }, [flushMirror]);

  const insertUploadedImage = useCallback(
    async (fileObj: File, targetEditor: ReturnType<typeof useEditor>) => {
      if (!targetEditor || !fileObj.type.startsWith('image/')) return;
      setUploading(true);
      try {
        const url = await uploadImageFile(fileObj);
        targetEditor.chain().focus().setImage({ src: url }).run();
      } finally {
        setUploading(false);
      }
    },
    []
  );

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
          codeBlock: false,
          undoRedo: false,
          link: false,
        }),
        Collaboration.configure({
          document: ydoc,
          field: fieldName,
        }),
        NotionCodeBlockExtension,
        NotionCalloutExtension,
        NotionToggleExtension,
        Image.configure({
          inline: false,
          allowBase64: true,
        }),
        TableKit.configure({
          table: { resizable: false },
        }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Highlight.configure({ multicolor: true }),
        TextStyle,
        Color,
        Link.configure({
          openOnClick: false,
          autolink: true,
          HTMLAttributes: {
            class: 'text-blue-600 underline decoration-blue-300 hover:decoration-blue-600 cursor-pointer',
          },
        }),
        Placeholder.configure({
          placeholder: ({ node }) => {
            if (node.type.name === 'heading') return '제목 입력...';
            return "내용을 입력하거나 '/' 를 눌러 블록·DB를 삽입하세요...";
          },
        }),
        EntityMentionExtension.configure({
          onSelectEntity: (type, id) => onSelectEntityRef.current(type, id),
        }),
      ],
      editorProps: {
        attributes: {
          class: 'tiptap-notion',
        },
        handleKeyDown: (_view, event) => {
          if (slashRef.current?.open) {
            return slashKeyHandlerRef.current(event);
          }
          return false;
        },
        handlePaste: (_view, event) => {
          const clipItems = Array.from(event.clipboardData?.items || []);
          const imgItem = clipItems.find((ci) => ci.type.startsWith('image/'));
          if (imgItem) {
            const imgFile = imgItem.getAsFile();
            if (imgFile && editorRef.current) {
              event.preventDefault();
              void insertUploadedImage(imgFile, editorRef.current);
              return true;
            }
          }
          return false;
        },
        handleDrop: (_view, event) => {
          const dropFiles = Array.from(event.dataTransfer?.files || []).filter((f) =>
            f.type.startsWith('image/')
          );
          if (dropFiles.length > 0 && editorRef.current) {
            event.preventDefault();
            for (const f of dropFiles) {
              void insertUploadedImage(f, editorRef.current);
            }
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor: ed }) => {
        pendingHtmlRef.current = ed.getHTML();
        if (mirrorTimerRef.current !== null) {
          window.clearTimeout(mirrorTimerRef.current);
        }
        mirrorTimerRef.current = window.setTimeout(() => {
          mirrorTimerRef.current = null;
          if (pendingHtmlRef.current !== null) {
            const html = pendingHtmlRef.current;
            pendingHtmlRef.current = null;
            updateIdeaDoc(docId, html);
          }
        }, 500);
      },
    },
    [docId, ydoc, fieldName]
  );

  editorRef.current = editor;

  // One-time seed from legacy HTML/Markdown ideaDocs[docId].content into Y.XmlFragment
  useEffect(() => {
    if (!editor || seededRef.current || connectionStatus !== 'connected') return;
    const fragment = ydoc.getXmlFragment(fieldName);
    if (fragment.length === 0 && doc.content && doc.content.trim()) {
      const html = docContentToHtml(doc.content, entityLookup);
      editor.commands.setContent(html, { emitUpdate: false });
    }
    seededRef.current = true;
    lastExternalAtRef.current = doc.externalUpdatedAt ?? 0;
  }, [editor, ydoc, fieldName, connectionStatus, doc.content, doc.externalUpdatedAt, entityLookup]);

  // Reload ONLY when server explicitly stamps externalUpdatedAt (AI update / rollback)
  useEffect(() => {
    if (!editor || !seededRef.current) return;
    const incomingAt = doc.externalUpdatedAt;
    if (typeof incomingAt === 'number' && incomingAt > lastExternalAtRef.current) {
      lastExternalAtRef.current = incomingAt;
      const html = docContentToHtml(doc.content, entityLookup);
      editor.commands.setContent(html, { emitUpdate: false });
    }
  }, [editor, doc.externalUpdatedAt, doc.content, entityLookup]);

  // Track `/` slash trigger, selection bubble menu, and active table state
  useEffect(() => {
    if (!editor) return;

    const syncUiState = () => {
      const { state, view } = editor;
      const { selection } = state;

      setIsTableActive(editor.isActive('table'));

      // Bubble menu for non-empty text selection outside codeBlock
      if (
        !selection.empty &&
        editor.isFocused &&
        !editor.isActive('codeBlock') &&
        !editor.isActive('image')
      ) {
        const containerRect = containerRef.current?.getBoundingClientRect();
        if (containerRect) {
          const fromCoords = view.coordsAtPos(selection.from);
          const toCoords = view.coordsAtPos(selection.to);
          const midX = (fromCoords.left + toCoords.right) / 2 - containerRect.left;
          const topY = Math.min(fromCoords.top, toCoords.top) - containerRect.top - 48;
          setBubble({
            open: true,
            top: Math.max(8, topY),
            left: Math.max(12, Math.min(midX - 150, Math.max(12, containerRect.width - 330))),
          });
        }
      } else {
        setBubble(null);
        setShowColorPalette('none');
      }

      // Slash command detection
      if (!selection.empty || editor.isActive('codeBlock')) {
        setSlash(null);
        return;
      }
      const { $from } = selection;
      const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
      const slashIdx = textBefore.lastIndexOf('/');
      if (slashIdx === -1) {
        setSlash(null);
        return;
      }
      const charBefore = slashIdx > 0 ? textBefore[slashIdx - 1] : '';
      if (charBefore && !/\s/.test(charBefore)) {
        setSlash(null);
        return;
      }
      const rawQuery = textBefore.slice(slashIdx + 1);
      if (rawQuery.includes('\n')) {
        setSlash(null);
        return;
      }

      const from = $from.start() + slashIdx;
      const to = selection.from;
      const coords = view.coordsAtPos(selection.from);
      const containerRect = containerRef.current?.getBoundingClientRect();
      const top = containerRect ? coords.bottom - containerRect.top + 6 : 120;
      const left = containerRect
        ? Math.max(0, Math.min(coords.left - containerRect.left, containerRect.width - 300))
        : 0;

      setSlash({ open: true, rawQuery, from, to, top, left });
    };

    const handleBlur = () => {
      window.setTimeout(() => {
        if (!editor.isFocused) {
          setBubble(null);
          setShowColorPalette('none');
        }
      }, 160);
    };

    editor.on('selectionUpdate', syncUiState);
    editor.on('update', syncUiState);
    editor.on('blur', handleBlur);
    return () => {
      editor.off('selectionUpdate', syncUiState);
      editor.off('update', syncUiState);
      editor.off('blur', handleBlur);
    };
  }, [editor]);

  // Close block menu on outside click
  useEffect(() => {
    if (!blockMenu) return;
    const onDown = () => setBlockMenu(null);
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [blockMenu]);

  const parsedSlash = useMemo(() => {
    if (!slash) return { filterType: null as EntityType | null, search: '' };
    const raw = slash.rawQuery.trimStart();
    for (const entry of PREFIX_MAP) {
      const lower = raw.toLowerCase();
      if (lower === entry.prefix || lower.startsWith(`${entry.prefix} `)) {
        return {
          filterType: entry.type,
          search: raw.slice(entry.prefix.length).trim(),
        };
      }
    }
    return { filterType: null as EntityType | null, search: raw.trim() };
  }, [slash]);

  const slashOptions = useMemo<SlashOption[]>(() => {
    if (!slash?.open || !editor) return [];
    const { filterType, search } = parsedSlash;
    const q = search.toLowerCase();
    const out: SlashOption[] = [];

    const runBlock = (fn: () => void) => {
      editor.chain().focus().deleteRange({ from: slash.from, to: slash.to }).run();
      fn();
      setSlash(null);
    };

    if (!filterType) {
      const blocks: Array<{
        id: string;
        label: string;
        keywords: string;
        hint: string;
        icon: React.ReactNode;
        run: () => void;
      }> = [
        {
          id: 'text',
          label: '본문 텍스트',
          keywords: 'text paragraph p 본문 텍스트',
          hint: 'Enter',
          icon: <Pilcrow className="w-3.5 h-3.5" />,
          run: () => editor.chain().focus().setParagraph().run(),
        },
        {
          id: 'h1',
          label: '제목 1',
          keywords: 'h1 heading1 제목',
          hint: '# ',
          icon: <Heading1 className="w-3.5 h-3.5" />,
          run: () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
        },
        {
          id: 'h2',
          label: '제목 2',
          keywords: 'h2 heading2 제목',
          hint: '## ',
          icon: <Heading2 className="w-3.5 h-3.5" />,
          run: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
        },
        {
          id: 'h3',
          label: '제목 3',
          keywords: 'h3 heading3 제목',
          hint: '### ',
          icon: <Heading3 className="w-3.5 h-3.5" />,
          run: () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
        },
        {
          id: 'bullet',
          label: '글머리 목록',
          keywords: 'bullet list ul 목록',
          hint: '- ',
          icon: <List className="w-3.5 h-3.5" />,
          run: () => editor.chain().focus().toggleBulletList().run(),
        },
        {
          id: 'ordered',
          label: '번호 목록',
          keywords: 'ordered list ol 번호',
          hint: '1. ',
          icon: <ListOrdered className="w-3.5 h-3.5" />,
          run: () => editor.chain().focus().toggleOrderedList().run(),
        },
        {
          id: 'task',
          label: '할 일 체크리스트',
          keywords: 'todo task check 체크리스트 할일',
          hint: '[ ] ',
          icon: <CheckSquare className="w-3.5 h-3.5" />,
          run: () => editor.chain().focus().toggleTaskList().run(),
        },
        {
          id: 'toggle',
          label: '토글 블록 (접기/펼치기)',
          keywords: 'toggle fold collapse details 토글 접기 펼치기',
          hint: '>> ',
          icon: <ChevronRight className="w-3.5 h-3.5" />,
          run: () =>
            editor
              .chain()
              .focus()
              .insertContent({
                type: 'toggleBlock',
                attrs: { summary: '토글 제목', open: true },
                content: [{ type: 'paragraph' }],
              })
              .run(),
        },
        {
          id: 'callout',
          label: '콜아웃 박스',
          keywords: 'callout note info box 콜아웃 강조 박스 메모',
          hint: '::: ',
          icon: <MessageSquareQuote className="w-3.5 h-3.5" />,
          run: () =>
            editor
              .chain()
              .focus()
              .insertContent({
                type: 'callout',
                attrs: { emoji: '💡', tone: 'blue' },
                content: [{ type: 'paragraph' }],
              })
              .run(),
        },
        {
          id: 'code',
          label: '코드 블록 (구문 강조)',
          keywords: 'code block syntax 코드',
          hint: '```',
          icon: <Code2 className="w-3.5 h-3.5" />,
          run: () => editor.chain().focus().toggleCodeBlock().run(),
        },
        {
          id: 'quote',
          label: '인용구',
          keywords: 'quote blockquote 인용',
          hint: '> ',
          icon: <Quote className="w-3.5 h-3.5" />,
          run: () => editor.chain().focus().toggleBlockquote().run(),
        },
        {
          id: 'hr',
          label: '구분선',
          keywords: 'divider hr line 구분선',
          hint: '---',
          icon: <Minus className="w-3.5 h-3.5" />,
          run: () => editor.chain().focus().setHorizontalRule().run(),
        },
        {
          id: 'table',
          label: '표 (3×3)',
          keywords: 'table grid 표 테이블',
          hint: '| 표 |',
          icon: <TableIcon className="w-3.5 h-3.5" />,
          run: () =>
            editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
        },
        {
          id: 'image',
          label: '이미지 삽입',
          keywords: 'image img picture 이미지 그림 사진',
          hint: '파일',
          icon: <ImagePlus className="w-3.5 h-3.5" />,
          run: () => fileInputRef.current?.click(),
        },
      ];

      for (const b of blocks) {
        if (!q || b.label.toLowerCase().includes(q) || b.keywords.includes(q)) {
          out.push({
            kind: 'block',
            id: b.id,
            label: b.label,
            hint: b.hint,
            icon: b.icon,
            run: () => runBlock(b.run),
          });
        }
      }
    }

    if (!filterType || filterType === 'item') {
      for (const it of items) {
        if (!q || it.name.toLowerCase().includes(q)) {
          out.push({
            kind: 'entity',
            type: 'item',
            id: it.id,
            name: it.name,
            subtitle: `가치 ${it.value}`,
          });
        }
      }
    }
    if (!filterType || filterType === 'attr') {
      for (const at of attributes) {
        if (!q || at.name.toLowerCase().includes(q)) {
          out.push({
            kind: 'entity',
            type: 'attr',
            id: at.id,
            name: at.name,
            subtitle: at.type,
          });
        }
      }
    }
    if (!filterType || filterType === 'action') {
      for (const ac of actions) {
        if (!q || ac.name.toLowerCase().includes(q)) {
          out.push({
            kind: 'entity',
            type: 'action',
            id: ac.id,
            name: ac.name,
            subtitle: ac.category,
          });
        }
      }
    }
    if (!filterType || filterType === 'room') {
      for (const rm of rooms) {
        if (!q || rm.name.toLowerCase().includes(q)) {
          out.push({
            kind: 'entity',
            type: 'room',
            id: rm.id,
            name: rm.name,
            subtitle: `아이템 ${rm.itemIds.length}`,
          });
        }
      }
    }

    if (search.trim()) {
      out.push({
        kind: 'create',
        type: filterType || 'item',
        name: search.trim(),
      });
    }

    return out.slice(0, 18);
  }, [slash, editor, parsedSlash, items, attributes, actions, rooms]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [slashOptions.length, slash?.rawQuery]);

  const executeOption = useCallback(
    (opt: SlashOption) => {
      if (!editor || !slash) return;
      if (opt.kind === 'block') {
        opt.run();
        return;
      }

      let entityType: EntityType;
      let entityId: string;

      if (opt.kind === 'entity') {
        entityType = opt.type;
        entityId = opt.id;
      } else {
        entityType = opt.type;
        if (entityType === 'item') {
          entityId = `item-${uuidv4().slice(0, 8)}`;
          upsertItem({
            id: entityId,
            name: opt.name,
            value: 0,
            description: '',
            attributes: [],
            images: [],
            order: items.length,
          });
        } else if (entityType === 'attr') {
          entityId = `attr-${uuidv4().slice(0, 8)}`;
          upsertAttribute({
            id: entityId,
            name: opt.name,
            type: 'tag',
            color: '#d97706',
            description: '',
            order: attributes.length,
          });
        } else if (entityType === 'action') {
          entityId = `act-${uuidv4().slice(0, 8)}`;
          upsertAction({
            id: entityId,
            name: opt.name,
            category: '일반',
            description: '',
            order: actions.length,
          });
        } else {
          entityId = createRoom({ name: opt.name }).id;
        }
      }

      editor
        .chain()
        .focus()
        .deleteRange({ from: slash.from, to: slash.to })
        .insertContent([
          { type: 'entityMention', attrs: { entityType, entityId } },
          { type: 'text', text: ' ' },
        ])
        .run();
      setSlash(null);
    },
    [
      editor,
      slash,
      items.length,
      attributes.length,
      actions.length,
      upsertItem,
      upsertAttribute,
      upsertAction,
      createRoom,
    ]
  );

  slashKeyHandlerRef.current = (event: KeyboardEvent) => {
    if (!slash?.open || slashOptions.length === 0) return false;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedIdx((i) => (i + 1) % slashOptions.length);
      return true;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedIdx((i) => (i - 1 + slashOptions.length) % slashOptions.length);
      return true;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const chosen = slashOptions[selectedIdx];
      if (chosen) executeOption(chosen);
      return true;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      setSlash(null);
      return true;
    }
    return false;
  };

  // Top-level block actions (move, duplicate, delete, insert below, convert)
  const moveBlock = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (!editor) return;
      const { doc: pmDoc, tr } = editor.state;
      if (
        fromIndex < 0 ||
        fromIndex >= pmDoc.childCount ||
        toIndex < 0 ||
        toIndex > pmDoc.childCount ||
        fromIndex === toIndex ||
        fromIndex + 1 === toIndex
      ) {
        return;
      }
      const fromRange = getTopLevelBlockRange(pmDoc, fromIndex);
      if (!fromRange) return;
      const movingNode = pmDoc.child(fromIndex);

      let insertPos = 0;
      for (let i = 0; i < toIndex; i++) {
        insertPos += pmDoc.child(i).nodeSize;
      }

      if (toIndex > fromIndex) {
        tr.insert(insertPos, movingNode);
        tr.delete(fromRange.from, fromRange.to);
      } else {
        tr.delete(fromRange.from, fromRange.to);
        tr.insert(insertPos, movingNode);
      }
      editor.view.dispatch(tr);
      editor.view.focus();
    },
    [editor]
  );

  const duplicateBlock = useCallback(
    (index: number) => {
      if (!editor) return;
      const { doc: pmDoc, tr } = editor.state;
      const range = getTopLevelBlockRange(pmDoc, index);
      if (!range) return;
      const copyNode = pmDoc.child(index).copy(pmDoc.child(index).content);
      tr.insert(range.to, copyNode);
      editor.view.dispatch(tr);
      editor.view.focus();
      setBlockMenu(null);
    },
    [editor]
  );

  const deleteBlock = useCallback(
    (index: number) => {
      if (!editor) return;
      const { doc: pmDoc, tr } = editor.state;
      const range = getTopLevelBlockRange(pmDoc, index);
      if (!range) return;
      if (pmDoc.childCount <= 1) {
        const emptyP = editor.schema.nodes.paragraph.create();
        tr.replaceWith(range.from, range.to, emptyP);
      } else {
        tr.delete(range.from, range.to);
      }
      editor.view.dispatch(tr);
      editor.view.focus();
      setBlockMenu(null);
      setHoveredBlock(null);
    },
    [editor]
  );

  const insertSlashBlockBelow = useCallback(
    (index: number) => {
      if (!editor) return;
      const { doc: pmDoc, schema } = editor.state;
      const range = getTopLevelBlockRange(pmDoc, index);
      if (!range) return;
      editor
        .chain()
        .focus()
        .insertContentAt(range.to, {
          type: schema.nodes.paragraph.name,
          content: [{ type: 'text', text: '/' }],
        })
        .setTextSelection(range.to + 2)
        .run();
    },
    [editor]
  );

  const convertBlock = useCallback(
    (index: number, kind: string) => {
      if (!editor) return;
      const { doc: pmDoc } = editor.state;
      const range = getTopLevelBlockRange(pmDoc, index);
      if (!range) return;
      const innerPos = Math.min(range.from + 1, range.to - 1);
      const chain = editor.chain().focus().setTextSelection(innerPos);

      switch (kind) {
        case 'paragraph':
          chain.setParagraph().run();
          break;
        case 'h1':
          chain.setHeading({ level: 1 }).run();
          break;
        case 'h2':
          chain.setHeading({ level: 2 }).run();
          break;
        case 'h3':
          chain.setHeading({ level: 3 }).run();
          break;
        case 'bullet':
          chain.toggleBulletList().run();
          break;
        case 'ordered':
          chain.toggleOrderedList().run();
          break;
        case 'task':
          chain.toggleTaskList().run();
          break;
        case 'quote':
          chain.toggleBlockquote().run();
          break;
        case 'code':
          chain.toggleCodeBlock().run();
          break;
        case 'callout': {
          const text = pmDoc.child(index).textContent;
          editor
            .chain()
            .focus()
            .insertContentAt(
              { from: range.from, to: range.to },
              {
                type: 'callout',
                attrs: { emoji: '💡', tone: 'blue' },
                content: [
                  {
                    type: 'paragraph',
                    content: text ? [{ type: 'text', text }] : [],
                  },
                ],
              }
            )
            .run();
          break;
        }
        case 'toggle': {
          const text = pmDoc.child(index).textContent;
          editor
            .chain()
            .focus()
            .insertContentAt(
              { from: range.from, to: range.to },
              {
                type: 'toggleBlock',
                attrs: { summary: text || '토글 제목', open: true },
                content: [{ type: 'paragraph' }],
              }
            )
            .run();
          break;
        }
      }
      setBlockMenu(null);
    },
    [editor]
  );

  // Track hovered top-level block for left-gutter + / ⋮⋮ handle
  const handleBodyMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!editor || dragState || blockMenu) return;
      const proseEl = editor.view.dom as HTMLElement;
      const containerEl = containerRef.current;
      if (!proseEl || !containerEl) return;

      const children = Array.from(proseEl.children) as HTMLElement[];
      if (children.length === 0) return;

      const containerRect = containerEl.getBoundingClientRect();
      const pointerY = e.clientY;
      let matchIdx = -1;
      for (let i = 0; i < children.length; i++) {
        const r = children[i].getBoundingClientRect();
        if (pointerY >= r.top - 4 && pointerY <= r.bottom + 4) {
          matchIdx = i;
          break;
        }
      }
      if (matchIdx === -1) return;

      const targetRect = children[matchIdx].getBoundingClientRect();
      setHoveredBlock({
        index: matchIdx,
        top: targetRect.top - containerRect.top,
        height: targetRect.height,
      });
    },
    [editor, dragState, blockMenu]
  );

  const handleDragOverBody = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (!editor || !dragState) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const proseEl = editor.view.dom as HTMLElement;
      const containerEl = containerRef.current;
      if (!proseEl || !containerEl) return;

      const children = Array.from(proseEl.children) as HTMLElement[];
      if (children.length === 0) return;
      const containerRect = containerEl.getBoundingClientRect();
      const y = e.clientY;

      let dropIndex = children.length;
      let indicatorTop =
        children[children.length - 1].getBoundingClientRect().bottom - containerRect.top + 2;

      for (let i = 0; i < children.length; i++) {
        const r = children[i].getBoundingClientRect();
        const mid = r.top + r.height / 2;
        if (y < mid) {
          dropIndex = i;
          indicatorTop = r.top - containerRect.top - 2;
          break;
        }
      }
      if (dropIndex !== dragState.dropIndex || indicatorTop !== dragState.indicatorTop) {
        setDragState({ fromIndex: dragState.fromIndex, dropIndex, indicatorTop });
      }
    },
    [editor, dragState]
  );

  const handleDropBody = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (!dragState) return;
      e.preventDefault();
      moveBlock(dragState.fromIndex, dragState.dropIndex);
      setDragState(null);
    },
    [dragState, moveBlock]
  );

  const handleSetLink = useCallback(() => {
    if (!editor) return;
    const prev = String(editor.getAttributes('link').href || '');
    const url = window.prompt('연결할 링크 URL을 입력하세요 (비우면 해제):', prev);
    if (url === null) return;
    const trimmed = url.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    } else {
      const normalized = /^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')
        ? trimmed
        : `https://${trimmed}`;
      editor.chain().focus().extendMarkRange('link').setLink({ href: normalized }).run();
    }
  }, [editor]);

  const mentions = useMemo(() => {
    const raw = extractMentions(doc.content);
    const seen = new Set<string>();
    return raw.filter((m) => {
      const k = `${m.type}:${m.id}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [doc.content]);

  if (!file) {
    return (
      <div className="h-full flex items-center justify-center text-sm text-[#8c959f]">
        문서를 찾을 수 없습니다.
      </div>
    );
  }

  const ToolbarBtn: React.FC<{
    active?: boolean;
    title: string;
    onClick: () => void;
    children: React.ReactNode;
  }> = ({ active, title, onClick, children }) => (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => {
        e.preventDefault();
        onClick();
      }}
      className={`p-1.5 rounded text-xs cursor-pointer transition-colors ${
        active
          ? 'bg-blue-50 text-blue-700'
          : 'text-[#57606a] hover:bg-[#f3f4f6] hover:text-[#1f2328]'
      }`}
    >
      {children}
    </button>
  );

  return (
    <div className="h-full overflow-y-auto bg-white">
      {/* Minimal Notion Top Utility Bar */}
      {editor && (
        <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-xs border-b border-[#eaeef2] px-4 py-1.5 flex flex-wrap items-center gap-1">
          <ToolbarBtn
            title="실행 취소 (Ctrl+Z)"
            onClick={() => editor.chain().focus().undo().run()}
          >
            <Undo2 className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="다시 실행 (Ctrl+Y)"
            onClick={() => editor.chain().focus().redo().run()}
          >
            <Redo2 className="w-3.5 h-3.5" />
          </ToolbarBtn>

          <div className="w-px h-4 bg-[#e5e7eb] mx-1" />

          <button
            type="button"
            onClick={() => setShowClassicBar((v) => !v)}
            className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
              showClassicBar
                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                : 'text-[#57606a] hover:bg-[#f3f4f6] hover:text-[#1f2328] border border-transparent'
            }`}
            title="상단 고정 서식 툴바 토글"
          >
            <SlidersHorizontal className="w-3 h-3" />
            서식 바
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2 py-1 rounded text-[11px] font-medium text-[#57606a] hover:bg-[#f3f4f6] hover:text-[#1f2328] flex items-center gap-1 cursor-pointer"
          >
            <ImagePlus className="w-3.5 h-3.5 text-blue-600" />
            {uploading ? '업로드 중...' : '이미지'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              const list = Array.from(e.target.files || []);
              for (const f of list) {
                void insertUploadedImage(f, editor);
              }
              e.target.value = '';
            }}
          />

          <span className="ml-auto hidden md:inline text-[11px] text-[#8c959f]">
            <code className="px-1 py-0.5 rounded bg-[#f6f8fa]">/</code> 블록·DB ·{' '}
            <code className="px-1 py-0.5 rounded bg-[#f6f8fa]">```</code> 코드 ·{' '}
            <code className="px-1 py-0.5 rounded bg-[#f6f8fa]">&gt;&gt;</code> 토글 ·{' '}
            <code className="px-1 py-0.5 rounded bg-[#f6f8fa]">:::</code> 콜아웃
          </span>
        </div>
      )}

      {/* Optional Classic Formatting Toolbar */}
      {editor && showClassicBar && (
        <div className="sticky top-[37px] z-20 bg-[#fafbfc]/95 backdrop-blur-xs border-b border-[#eaeef2] px-4 py-1 flex flex-wrap items-center gap-0.5">
          <ToolbarBtn
            title="제목 1 (# )"
            active={editor.isActive('heading', { level: 1 })}
            onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          >
            <Heading1 className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="제목 2 (## )"
            active={editor.isActive('heading', { level: 2 })}
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          >
            <Heading2 className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="제목 3 (### )"
            active={editor.isActive('heading', { level: 3 })}
            onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          >
            <Heading3 className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <div className="w-px h-4 bg-[#e5e7eb] mx-1" />
          <ToolbarBtn
            title="굵게"
            active={editor.isActive('bold')}
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <Bold className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="기울임"
            active={editor.isActive('italic')}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <Italic className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="밑줄"
            active={editor.isActive('underline')}
            onClick={() => editor.chain().focus().toggleUnderline().run()}
          >
            <UnderlineIcon className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="취소선"
            active={editor.isActive('strike')}
            onClick={() => editor.chain().focus().toggleStrike().run()}
          >
            <Strikethrough className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="인라인 코드"
            active={editor.isActive('code')}
            onClick={() => editor.chain().focus().toggleCode().run()}
          >
            <Code className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="링크"
            active={editor.isActive('link')}
            onClick={handleSetLink}
          >
            <LinkIcon className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <div className="w-px h-4 bg-[#e5e7eb] mx-1" />
          <ToolbarBtn
            title="글머리 목록"
            active={editor.isActive('bulletList')}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            <List className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="번호 목록"
            active={editor.isActive('orderedList')}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          >
            <ListOrdered className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="체크리스트"
            active={editor.isActive('taskList')}
            onClick={() => editor.chain().focus().toggleTaskList().run()}
          >
            <CheckSquare className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="인용구"
            active={editor.isActive('blockquote')}
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
          >
            <Quote className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="코드 블록 (```)"
            active={editor.isActive('codeBlock')}
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          >
            <Code2 className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="콜아웃 (::: )"
            onClick={() =>
              editor
                .chain()
                .focus()
                .insertContent({
                  type: 'callout',
                  attrs: { emoji: '💡', tone: 'blue' },
                  content: [{ type: 'paragraph' }],
                })
                .run()
            }
          >
            <MessageSquareQuote className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="토글 (>> )"
            onClick={() =>
              editor
                .chain()
                .focus()
                .insertContent({
                  type: 'toggleBlock',
                  attrs: { summary: '토글 제목', open: true },
                  content: [{ type: 'paragraph' }],
                })
                .run()
            }
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="표 (3×3)"
            onClick={() =>
              editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
            }
          >
            <TableIcon className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="구분선"
            onClick={() => editor.chain().focus().setHorizontalRule().run()}
          >
            <Minus className="w-3.5 h-3.5" />
          </ToolbarBtn>
        </div>
      )}

      {/* Notion Page Body */}
      <div
        ref={containerRef}
        onMouseMove={handleBodyMouseMove}
        onMouseLeave={() => {
          if (!blockMenu && !dragState) setHoveredBlock(null);
        }}
        onDragOver={handleDragOverBody}
        onDrop={handleDropBody}
        className="relative max-w-3xl mx-auto pl-14 pr-8 sm:pl-16 sm:pr-12 py-10 space-y-5"
      >
        <div className="flex items-center justify-between text-xs text-[#8c959f]">
          <div className="flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-blue-600" />
            <span>아이디어 문서 · 블록 기반 실시간 동시편집</span>
          </div>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#f6f8fa] border border-[#eaeef2]">
            {connectionStatus === 'connected' ? 'CRDT 동기화됨' : '연결 중...'}
          </span>
        </div>

        <input
          type="text"
          value={file.name}
          onChange={(e) => upsertFile({ ...file, name: e.target.value })}
          placeholder="제목 없음"
          className="w-full text-3xl sm:text-4xl font-bold text-[#111827] placeholder:text-[#d0d7de] focus:outline-none bg-transparent tracking-tight"
        />

        {/* Table Quick Controls */}
        {editor && isTableActive && (
          <div className="inline-flex flex-wrap items-center gap-1 px-2 py-1 rounded-lg bg-[#f6f8fa] border border-[#d8dee4] text-[11px] font-medium text-[#57606a]">
            <TableIcon className="w-3 h-3 text-blue-600 mr-0.5" />
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().addRowAfter().run();
              }}
              className="px-1.5 py-0.5 rounded hover:bg-[#e5e7eb] cursor-pointer"
            >
              + 행
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().addColumnAfter().run();
              }}
              className="px-1.5 py-0.5 rounded hover:bg-[#e5e7eb] cursor-pointer"
            >
              + 열
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().deleteRow().run();
              }}
              className="px-1.5 py-0.5 rounded hover:bg-[#e5e7eb] cursor-pointer"
            >
              행 삭제
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().deleteColumn().run();
              }}
              className="px-1.5 py-0.5 rounded hover:bg-[#e5e7eb] cursor-pointer"
            >
              열 삭제
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                editor.chain().focus().deleteTable().run();
              }}
              className="px-1.5 py-0.5 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              표 삭제
            </button>
          </div>
        )}

        {/* Drag Drop Indicator */}
        {dragState && (
          <div
            style={{ top: dragState.indicatorTop }}
            className="pointer-events-none absolute left-14 right-8 sm:left-16 sm:right-12 h-0.5 bg-blue-500 rounded-full z-30 shadow-xs"
          />
        )}

        {/* Left Gutter Block Handle (+ and ⋮⋮) */}
        {editor && hoveredBlock && (
          <div
            style={{ top: hoveredBlock.top + Math.min(2, Math.max(0, hoveredBlock.height / 2 - 12)) }}
            className="absolute left-2 sm:left-3 z-20 flex items-center gap-0.5 select-none"
          >
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                insertSlashBlockBelow(hoveredBlock.index);
              }}
              className="w-5 h-5 rounded flex items-center justify-center text-[#9ca3af] hover:text-[#374151] hover:bg-[#eef1f4] cursor-pointer transition-colors"
              title="아래에 블록 추가 (/)"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(hoveredBlock.index));
                setBlockMenu(null);
                setDragState({
                  fromIndex: hoveredBlock.index,
                  dropIndex: hoveredBlock.index,
                  indicatorTop: hoveredBlock.top,
                });
              }}
              onDragEnd={() => setDragState(null)}
              onClick={(e) => {
                e.stopPropagation();
                setBlockMenu({
                  index: hoveredBlock.index,
                  top: hoveredBlock.top + 24,
                  left: 16,
                });
              }}
              className="w-5 h-5 rounded flex items-center justify-center text-[#9ca3af] hover:text-[#374151] hover:bg-[#eef1f4] cursor-grab active:cursor-grabbing transition-colors"
              title="드래그해 순서 이동 · 클릭해 블록 메뉴 열기"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Block Context Menu */}
        {blockMenu && (
          <div
            style={{ top: blockMenu.top, left: blockMenu.left }}
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute z-50 w-52 bg-white border border-[#d0d7de] rounded-xl shadow-xl py-1.5 text-xs"
          >
            <div className="px-3 py-1 text-[10px] font-semibold text-[#656d76] border-b border-[#f0f2f4]">
              블록 전환
            </div>
            <div className="grid grid-cols-2 gap-0.5 px-1.5 py-1 border-b border-[#f0f2f4]">
              {[
                { kind: 'paragraph', label: '본문' },
                { kind: 'h1', label: '제목 1' },
                { kind: 'h2', label: '제목 2' },
                { kind: 'h3', label: '제목 3' },
                { kind: 'bullet', label: '목록' },
                { kind: 'ordered', label: '번호' },
                { kind: 'task', label: '할 일' },
                { kind: 'quote', label: '인용' },
                { kind: 'callout', label: '콜아웃' },
                { kind: 'code', label: '코드' },
                { kind: 'toggle', label: '토글' },
              ].map((item) => (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() => convertBlock(blockMenu.index, item.kind)}
                  className="px-2 py-1 rounded text-left text-[11px] text-[#1f2328] hover:bg-[#f3f4f6] cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                moveBlock(blockMenu.index, blockMenu.index - 1);
                setBlockMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[#f3f4f6] cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5 text-[#656d76]" />
              위로 이동
            </button>
            <button
              type="button"
              onClick={() => {
                moveBlock(blockMenu.index, blockMenu.index + 2);
                setBlockMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[#f3f4f6] cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5 text-[#656d76]" />
              아래로 이동
            </button>
            <button
              type="button"
              onClick={() => duplicateBlock(blockMenu.index)}
              className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[#f3f4f6] cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-[#656d76]" />
              복제
            </button>
            <button
              type="button"
              onClick={() => deleteBlock(blockMenu.index)}
              className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              삭제
            </button>
          </div>
        )}

        {/* Floating Selection Bubble Toolbar */}
        {editor && bubble?.open && (
          <div
            style={{ top: bubble.top, left: bubble.left }}
            onMouseDown={(e) => e.preventDefault()}
            className="absolute z-40 flex flex-col gap-1"
          >
            <div className="flex items-center gap-0.5 px-1.5 py-1 rounded-xl bg-white border border-[#d0d7de] shadow-lg">
              <ToolbarBtn
                title="굵게"
                active={editor.isActive('bold')}
                onClick={() => editor.chain().focus().toggleBold().run()}
              >
                <Bold className="w-3.5 h-3.5" />
              </ToolbarBtn>
              <ToolbarBtn
                title="기울임"
                active={editor.isActive('italic')}
                onClick={() => editor.chain().focus().toggleItalic().run()}
              >
                <Italic className="w-3.5 h-3.5" />
              </ToolbarBtn>
              <ToolbarBtn
                title="밑줄"
                active={editor.isActive('underline')}
                onClick={() => editor.chain().focus().toggleUnderline().run()}
              >
                <UnderlineIcon className="w-3.5 h-3.5" />
              </ToolbarBtn>
              <ToolbarBtn
                title="취소선"
                active={editor.isActive('strike')}
                onClick={() => editor.chain().focus().toggleStrike().run()}
              >
                <Strikethrough className="w-3.5 h-3.5" />
              </ToolbarBtn>
              <ToolbarBtn
                title="인라인 코드"
                active={editor.isActive('code')}
                onClick={() => editor.chain().focus().toggleCode().run()}
              >
                <Code className="w-3.5 h-3.5" />
              </ToolbarBtn>
              <div className="w-px h-4 bg-[#e5e7eb] mx-0.5" />
              <ToolbarBtn
                title="링크 설정"
                active={editor.isActive('link')}
                onClick={handleSetLink}
              >
                <LinkIcon className="w-3.5 h-3.5" />
              </ToolbarBtn>
              {editor.isActive('link') && (
                <ToolbarBtn
                  title="링크 해제"
                  onClick={() => editor.chain().focus().unsetLink().run()}
                >
                  <Unlink className="w-3.5 h-3.5 text-rose-600" />
                </ToolbarBtn>
              )}
              <div className="w-px h-4 bg-[#e5e7eb] mx-0.5" />
              <button
                type="button"
                onClick={() =>
                  setShowColorPalette((p) => (p === 'text' ? 'none' : 'text'))
                }
                className={`px-1.5 py-1 rounded text-xs font-bold cursor-pointer ${
                  showColorPalette === 'text' ? 'bg-blue-50 text-blue-700' : 'hover:bg-[#f3f4f6] text-[#1f2328]'
                }`}
                title="글자 색"
              >
                A
              </button>
              <ToolbarBtn
                title="형광펜 강조"
                active={showColorPalette === 'highlight' || editor.isActive('highlight')}
                onClick={() =>
                  setShowColorPalette((p) => (p === 'highlight' ? 'none' : 'highlight'))
                }
              >
                <Highlighter className="w-3.5 h-3.5" />
              </ToolbarBtn>
            </div>

            {showColorPalette !== 'none' && (
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-[#d0d7de] shadow-lg self-end">
                <span className="text-[10px] text-[#656d76] mr-0.5">
                  {showColorPalette === 'text' ? '글자색' : '배경색'}
                </span>
                {(showColorPalette === 'text' ? TEXT_COLORS : HIGHLIGHT_COLORS).map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    title={c.label}
                    onClick={() => {
                      if (showColorPalette === 'text') {
                        if (!c.value) editor.chain().focus().unsetColor().run();
                        else editor.chain().focus().setColor(c.value).run();
                      } else {
                        if (!c.value) editor.chain().focus().unsetHighlight().run();
                        else editor.chain().focus().setHighlight({ color: c.value }).run();
                      }
                      setShowColorPalette('none');
                    }}
                    className="w-4 h-4 rounded-full border border-[#d0d7de] cursor-pointer hover:scale-110 transition-transform"
                    style={{
                      backgroundColor:
                        c.value || (showColorPalette === 'text' ? '#1f2328' : '#ffffff'),
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        <div ref={editorWrapRef} className="pt-1">
          <EditorContent editor={editor} />
        </div>

        {/* Slash Command & DB Mention Popup */}
        {slash?.open && slashOptions.length > 0 && (
          <div
            style={{ top: slash.top, left: slash.left }}
            onMouseDown={(e) => e.preventDefault()}
            className="absolute z-50 w-80 max-h-80 overflow-y-auto bg-white border border-[#d0d7de] rounded-xl shadow-xl py-1.5"
          >
            <div className="px-3 py-1 text-[10px] font-semibold text-[#656d76] border-b border-[#f0f2f4] flex items-center justify-between">
              <span>
                {parsedSlash.filterType
                  ? `${ENTITY_META[parsedSlash.filterType].label} 연결`
                  : '블록 서식 · DB 객체 (/아이템 /속성 /행위 /방)'}
              </span>
              <span>↑↓ Enter</span>
            </div>

            {slashOptions.map((opt, idx) => {
              const active = idx === selectedIdx;
              if (opt.kind === 'block') {
                return (
                  <button
                    key={`block-${opt.id}`}
                    type="button"
                    onClick={() => executeOption(opt)}
                    className={`w-full px-3 py-1.5 text-left flex items-center justify-between text-xs cursor-pointer ${
                      active ? 'bg-blue-50 text-blue-900' : 'hover:bg-[#f6f8fa] text-[#1f2328]'
                    }`}
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <span className="text-[#57606a]">{opt.icon}</span>
                      {opt.label}
                    </span>
                    <span className="text-[10px] font-mono text-[#8c959f]">{opt.hint}</span>
                  </button>
                );
              }

              if (opt.kind === 'entity') {
                const meta = ENTITY_META[opt.type];
                return (
                  <button
                    key={`${opt.type}:${opt.id}`}
                    type="button"
                    onClick={() => executeOption(opt)}
                    className={`w-full px-3 py-1.5 text-left flex items-center gap-2 text-xs cursor-pointer ${
                      active ? 'bg-blue-50 text-blue-900' : 'hover:bg-[#f6f8fa] text-[#1f2328]'
                    }`}
                  >
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border ${meta.bg} ${meta.text} ${meta.border}`}
                    >
                      <EntityIcon type={opt.type} className="w-2.5 h-2.5" />
                      {meta.label}
                    </span>
                    <span className="font-medium truncate flex-1">{opt.name}</span>
                    {opt.subtitle && (
                      <span className="text-[10px] text-[#8c959f] shrink-0">{opt.subtitle}</span>
                    )}
                  </button>
                );
              }

              return (
                <button
                  key={`create-${opt.type}-${opt.name}`}
                  type="button"
                  onClick={() => executeOption(opt)}
                  className={`w-full px-3 py-1.5 text-left flex items-center gap-2 text-xs border-t border-[#f0f2f4] mt-1 cursor-pointer ${
                    active ? 'bg-blue-50 text-blue-700' : 'text-blue-600 hover:bg-[#f6f8fa]'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    새 {ENTITY_META[opt.type].label} &ldquo;{opt.name}&rdquo; 만들기
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {mentions.length > 0 && (
          <div className="pt-6 border-t border-[#eaeef2] space-y-2">
            <div className="text-xs font-semibold text-[#57606a] flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5" />이 문서에서 참조 중인 DB 객체 ({mentions.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {mentions.map((m) => {
                const meta = ENTITY_META[m.type];
                return (
                  <button
                    key={`${m.type}:${m.id}`}
                    type="button"
                    onClick={() => onSelectEntity(m.type, m.id)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium border ${meta.bg} ${meta.text} ${meta.border} hover:brightness-95 cursor-pointer`}
                  >
                    <EntityIcon type={m.type} className="w-3 h-3" />
                    <span>{getEntityName(m.type, m.id)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const IdeaDocEditor: React.FC<IdeaDocEditorProps> = ({ docId, onSelectEntity }) => {
  const { ydoc } = useWorkspace();
  if (!ydoc) {
    return (
      <div className="h-full flex items-center justify-center text-sm text-[#8c959f]">
        문서 동기화 준비 중...
      </div>
    );
  }
  return <IdeaDocEditorInner key={docId} docId={docId} ydoc={ydoc} onSelectEntity={onSelectEntity} />;
};
