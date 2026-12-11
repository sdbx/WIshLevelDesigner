import React, { useMemo, useState } from 'react';
import { FileText, ImagePlus, Link2 } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { uploadImageFile } from '../../lib/api';
import { extractMentions } from '../../lib/backlinks';
import type { EntityType } from '../../types/workspace';
import { MentionEditor } from '../editor/MentionEditor';
import { ENTITY_META, EntityIcon } from '../editor/MentionText';

interface IdeaDocEditorProps {
  docId: string;
  onSelectEntity: (type: EntityType, id: string) => void;
}

export const IdeaDocEditor: React.FC<IdeaDocEditorProps> = ({ docId, onSelectEntity }) => {
  const { files, ideaDocs, upsertFile, updateIdeaDoc, getEntityName } = useWorkspace();
  const file = files.find((f) => f.id === docId);
  const doc = ideaDocs[docId] || { id: docId, content: '' };
  const [attachedImages, setAttachedImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);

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

  const handleImagePasteOrUpload = async (fileObj: File) => {
    setUploading(true);
    try {
      const url = await uploadImageFile(fileObj);
      setAttachedImages((prev) => [...prev, url]);
      updateIdeaDoc(docId, `${doc.content}${doc.content ? '\n' : ''}[이미지: ${url}]`);
    } finally {
      setUploading(false);
    }
  };

  if (!file) {
    return (
      <div className="h-full flex items-center justify-center text-sm text-[#8c959f]">
        문서를 찾을 수 없습니다.
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-white">
      <div className="max-w-3xl mx-auto px-8 py-8 space-y-6">
        <div className="flex items-center gap-2 text-xs text-[#656d76]">
          <FileText className="w-4 h-4 text-blue-600" />
          <span>아이디어 문서 · 실시간 동시편집</span>
        </div>

        <input
          type="text"
          value={file.name}
          onChange={(e) => upsertFile({ ...file, name: e.target.value })}
          placeholder="문서 제목"
          className="w-full text-2xl font-bold text-[#1f2328] border-b border-transparent focus:border-[#d0d7de] focus:outline-none pb-2"
        />

        <div className="flex items-center justify-between text-xs text-[#656d76]">
          <span>
            본문에서 <code className="px-1.5 py-0.5 rounded bg-[#f6f8fa] border border-[#e5e7eb]">/</code>를 입력해{' '}
            <code className="px-1 rounded bg-blue-50 text-blue-700">/아이템</code>,{' '}
            <code className="px-1 rounded bg-amber-50 text-amber-700">/속성</code>,{' '}
            <code className="px-1 rounded bg-emerald-50 text-emerald-700">/행위</code>,{' '}
            <code className="px-1 rounded bg-purple-50 text-purple-700">/방</code>을 연결하세요.
          </span>
          <label className="text-blue-600 hover:underline flex items-center gap-1 cursor-pointer shrink-0">
            <ImagePlus className="w-3.5 h-3.5" />
            {uploading ? '업로드 중...' : '이미지 첨부'}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImagePasteOrUpload(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        <MentionEditor
          value={doc.content}
          onChange={(content) => updateIdeaDoc(docId, content)}
          minHeight="360px"
          onSelectEntity={onSelectEntity}
          onPasteImage={handleImagePasteOrUpload}
          placeholder="여기에 자유롭게 게임 기획 아이디어를 작성하세요... (/ 를 입력해 DB 객체 연결, Ctrl+V로 이미지 첨부)"
        />

        {attachedImages.length > 0 && (
          <div className="grid grid-cols-2 gap-3 pt-2">
            {attachedImages.map((url, idx) => (
              <img
                key={idx}
                src={url}
                alt="첨부 이미지"
                className="rounded-lg border border-[#d0d7de] max-h-56 object-contain bg-[#f6f8fa]"
              />
            ))}
          </div>
        )}

        {mentions.length > 0 && (
          <div className="pt-4 border-t border-[#e5e7eb] space-y-2">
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
