import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { TableKit } from '@tiptap/extension-table';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import StarterKit from '@tiptap/starter-kit';
import { marked } from 'marked';
import {
  Bold,
  CheckSquare,
  Code,
  Code2,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Plus,
  Quote,
  Strikethrough,
  Table as TableIcon,
  Underline as UnderlineIcon,
} from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { useWorkspace } from '../../context/WorkspaceContext';
import { uploadImageFile } from '../../lib/api';
import { extractMentions } from '../../lib/backlinks';
import { resolveMentionToken, type EntityLookup } from '../../lib/mentions';
import type { EntityType } from '../../types/workspace';
import { EntityMentionExtension } from '../editor/EntityMentionExtension';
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
      const typeMatch = match.match(
        /data-entity-type=(&quot;|"|')(.+?)\1/i
      );
      const idMatch = match.match(
        /data-entity-id=(&quot;|"|')(.+?)\1/i
      );
      if (!typeMatch || !idMatch) return match;
      const rawType = typeMatch[2].trim().toLowerCase();
      if (rawType !== 'item' && rawType !== 'attr' && rawType !== 'action' && rawType !== 'room') {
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

export const IdeaDocEditor: React.FC<IdeaDocEditorProps> = ({ docId, onSelectEntity }) => {
  const {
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
  const initialHtml = useMemo(() => docContentToHtml(doc.content, entityLookup), [docId]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastHtmlRef = useRef<string>(initialHtml);
  const onSelectEntityRef = useRef(onSelectEntity);
  onSelectEntityRef.current = onSelectEntity;

  const [uploading, setUploading] = useState(false);
  const [slash, setSlash] = useState<SlashPopupState | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);

  const slashRef = useRef<SlashPopupState | null>(null);
  slashRef.current = slash;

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

  const editorRef = useRef<ReturnType<typeof useEditor>>(null);
  const slashKeyHandlerRef = useRef<(e: KeyboardEvent) => boolean>(() => false);

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
        }),
        Image.configure({
          inline: false,
          allowBase64: true,
        }),
        TableKit.configure({
          table: { resizable: false },
        }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Placeholder.configure({
          placeholder:
            '내용을 자유롭게 작성하세요. 마크다운(# 제목, - 목록, [ ] 할일, > 인용, ``` 코드) 및 / 명령어를 지원합니다.',
        }),
        EntityMentionExtension.configure({
          onSelectEntity: (type, id) => onSelectEntityRef.current(type, id),
        }),
      ],
      content: initialHtml,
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
        const html = ed.getHTML();
        lastHtmlRef.current = html;
        updateIdeaDoc(docId, html);
      },
    },
    [docId]
  );

  editorRef.current = editor;

  // Sync external Yjs updates cleanly
  useEffect(() => {
    if (!editor) return;
    const incomingHtml = docContentToHtml(doc.content, entityLookup);
    if (incomingHtml !== lastHtmlRef.current && incomingHtml !== editor.getHTML()) {
      lastHtmlRef.current = incomingHtml;
      editor.commands.setContent(incomingHtml, { emitUpdate: false });
    }
  }, [doc.content, editor, entityLookup]);

  // Detect `/` slash trigger on selection/update
  useEffect(() => {
    if (!editor) return;

    const updateSlash = () => {
      const { state, view } = editor;
      const { selection } = state;
      if (!selection.empty) {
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

    editor.on('selectionUpdate', updateSlash);
    editor.on('update', updateSlash);
    return () => {
      editor.off('selectionUpdate', updateSlash);
      editor.off('update', updateSlash);
    };
  }, [editor]);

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
          id: 'quote',
          label: '인용구',
          keywords: 'quote blockquote 인용',
          hint: '> ',
          icon: <Quote className="w-3.5 h-3.5" />,
          run: () => editor.chain().focus().toggleBlockquote().run(),
        },
        {
          id: 'code',
          label: '코드 블록',
          keywords: 'code block 코드',
          hint: '```',
          icon: <Code2 className="w-3.5 h-3.5" />,
          run: () => editor.chain().focus().toggleCodeBlock().run(),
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
          out.push({ kind: 'entity', type: 'item', id: it.id, name: it.name, subtitle: `가치 ${it.value}` });
        }
      }
    }
    if (!filterType || filterType === 'attr') {
      for (const at of attributes) {
        if (!q || at.name.toLowerCase().includes(q)) {
          out.push({ kind: 'entity', type: 'attr', id: at.id, name: at.name, subtitle: at.type });
        }
      }
    }
    if (!filterType || filterType === 'action') {
      for (const ac of actions) {
        if (!q || ac.name.toLowerCase().includes(q)) {
          out.push({ kind: 'entity', type: 'action', id: ac.id, name: ac.name, subtitle: ac.category });
        }
      }
    }
    if (!filterType || filterType === 'room') {
      for (const rm of rooms) {
        if (!q || rm.name.toLowerCase().includes(q)) {
          out.push({ kind: 'entity', type: 'room', id: rm.id, name: rm.name, subtitle: `아이템 ${rm.itemIds.length}` });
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

    return out.slice(0, 14);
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
      {/* Minimal Notion-style Sticky Formatting Bar */}
      {editor && (
        <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-xs border-b border-[#eaeef2] px-4 py-1.5 flex flex-wrap items-center gap-0.5">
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
            title="굵게 (**텍스트**)"
            active={editor.isActive('bold')}
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <Bold className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="기울임 (*텍스트*)"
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
            title="취소선 (~~텍스트~~)"
            active={editor.isActive('strike')}
            onClick={() => editor.chain().focus().toggleStrike().run()}
          >
            <Strikethrough className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="인라인 코드 (`코드`)"
            active={editor.isActive('code')}
            onClick={() => editor.chain().focus().toggleCode().run()}
          >
            <Code className="w-3.5 h-3.5" />
          </ToolbarBtn>

          <div className="w-px h-4 bg-[#e5e7eb] mx-1" />

          <ToolbarBtn
            title="글머리 목록 (- )"
            active={editor.isActive('bulletList')}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            <List className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="번호 목록 (1. )"
            active={editor.isActive('orderedList')}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          >
            <ListOrdered className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="체크리스트 ([ ] )"
            active={editor.isActive('taskList')}
            onClick={() => editor.chain().focus().toggleTaskList().run()}
          >
            <CheckSquare className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="인용구 (> )"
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
            title="구분선 (---)"
            onClick={() => editor.chain().focus().setHorizontalRule().run()}
          >
            <Minus className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="표 삽입 (3×3)"
            onClick={() =>
              editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
            }
          >
            <TableIcon className="w-3.5 h-3.5" />
          </ToolbarBtn>

          <div className="w-px h-4 bg-[#e5e7eb] mx-1" />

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

          <span className="ml-auto hidden sm:inline text-[11px] text-[#8c959f]">
            마크다운 · <code className="px-1 py-0.5 rounded bg-[#f6f8fa]">/</code> 블록·DB 연결 · Ctrl+V 이미지
          </span>
        </div>
      )}

      {/* Notion Page Body */}
      <div ref={containerRef} className="relative max-w-3xl mx-auto px-8 sm:px-12 py-10 space-y-5">
        <div className="flex items-center gap-1.5 text-xs text-[#8c959f]">
          <FileText className="w-3.5 h-3.5 text-blue-600" />
          <span>아이디어 문서 · 실시간 동시편집</span>
        </div>

        <input
          type="text"
          value={file.name}
          onChange={(e) => upsertFile({ ...file, name: e.target.value })}
          placeholder="제목 없음"
          className="w-full text-3xl font-bold text-[#111827] placeholder:text-[#d0d7de] focus:outline-none bg-transparent"
        />

        <div className="pt-1">
          <EditorContent editor={editor} />
        </div>

        {/* Slash Command & DB Mention Popup */}
        {slash?.open && slashOptions.length > 0 && (
          <div
            style={{ top: slash.top, left: slash.left }}
            onMouseDown={(e) => e.preventDefault()}
            className="absolute z-50 w-76 max-h-72 overflow-y-auto bg-white border border-[#d0d7de] rounded-xl shadow-xl py-1.5"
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
