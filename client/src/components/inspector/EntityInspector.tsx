import React, { useState } from 'react';
import { Box, DoorOpen, ImagePlus, Sparkles, X, Zap } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { uploadImageFile } from '../../lib/api';
import type {
  AttributeType,
  BacklinkRef,
  EntityType,
  InspectorTarget,
} from '../../types/workspace';
import { MentionEditor } from '../editor/MentionEditor';
import { ImageLightboxModal } from '../common/ImageLightboxModal';
import { RoomDetailPanel } from '../room/RoomDetailPanel';
import { BacklinksList } from './BacklinksList';

interface EntityInspectorProps {
  target: InspectorTarget | null;
  onClose: () => void;
  onSelectEntity: (type: EntityType, id: string) => void;
  onOpenRoomEditor: (roomId: string) => void;
  onNavigateBacklink: (ref: BacklinkRef) => void;
}

const PRESET_COLORS = ['#d97706', '#dc2626', '#2563eb', '#059669', '#7c3aed', '#db2777'];

export const EntityInspector: React.FC<EntityInspectorProps> = ({
  target,
  onClose,
  onSelectEntity,
  onOpenRoomEditor,
  onNavigateBacklink,
}) => {
  const {
    items,
    attributes,
    actions,
    rooms,
    upsertItem,
    upsertAttribute,
    upsertAction,
  } = useWorkspace();
  const [uploading, setUploading] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [lightboxAlt, setLightboxAlt] = useState<string>('');

  if (!target) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-6 text-center text-xs text-[#8c959f]">
        <p className="font-medium text-[#57606a] mb-1">인스펙터</p>
        <p>방, 아이템, 속성, 행위를 선택하거나</p>
        <p>멘션 칩을 클릭하면 상세 정보와 역링크가 표시됩니다.</p>
      </div>
    );
  }

  const headerInfo: Record<EntityType, { label: string; icon: React.ReactNode }> = {
    item: { label: '아이템 상세', icon: <Box className="w-4 h-4 text-blue-600" /> },
    attr: { label: '속성 상세', icon: <Sparkles className="w-4 h-4 text-amber-600" /> },
    action: { label: '행위 상세', icon: <Zap className="w-4 h-4 text-emerald-600" /> },
    room: { label: '방 상세', icon: <DoorOpen className="w-4 h-4 text-purple-600" /> },
  };

  const renderBody = () => {
    if (target.type === 'room') {
      const room = rooms.find((r) => r.id === target.id);
      if (!room) return <div className="text-xs text-[#8c959f]">삭제된 방입니다.</div>;
      return (
        <RoomDetailPanel
          room={room}
          onOpenRoomEditor={onOpenRoomEditor}
          onSelectEntity={onSelectEntity}
          onNavigateBacklink={onNavigateBacklink}
        />
      );
    }

    if (target.type === 'item') {
      const item = items.find((i) => i.id === target.id);
      if (!item) return <div className="text-xs text-[#8c959f]">삭제된 아이템입니다.</div>;

      const handleImages = async (files: FileList | File[]) => {
        const valid = Array.from(files).filter((f) => f.type.startsWith('image/'));
        if (valid.length === 0) return;
        setUploading(true);
        try {
          const urls = await Promise.all(valid.map((f) => uploadImageFile(f)));
          upsertItem({ ...item, images: [...(item.images || []), ...urls] });
        } finally {
          setUploading(false);
        }
      };

      const toggleAttr = (attrId: string) => {
        const exists = (item.attributes || []).some((a) => a.attributeId === attrId);
        const nextAttrs = exists
          ? item.attributes.filter((a) => a.attributeId !== attrId)
          : [...(item.attributes || []), { attributeId: attrId, value: true }];
        upsertItem({ ...item, attributes: nextAttrs });
      };

      const updateAttrVal = (attrId: string, val: string) => {
        upsertItem({
          ...item,
          attributes: (item.attributes || []).map((a) =>
            a.attributeId === attrId ? { ...a, value: val } : a
          ),
        });
      };

      return (
        <div
          className="space-y-4 text-xs"
          onPaste={async (e) => {
            const imgs = Array.from(e.clipboardData?.items || [])
              .filter((i) => i.type.startsWith('image/'))
              .map((i) => i.getAsFile())
              .filter((f): f is File => f !== null);
            if (imgs.length > 0) {
              e.preventDefault();
              await handleImages(imgs);
            }
          }}
        >
          <div>
            <label className="block text-[11px] font-semibold text-[#656d76] mb-1">이름</label>
            <input
              type="text"
              value={item.name}
              onChange={(e) => upsertItem({ ...item, name: e.target.value })}
              className="w-full px-2.5 py-1.5 text-sm font-bold border border-[#d0d7de] rounded-lg bg-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#656d76] mb-1">가치</label>
            <input
              type="number"
              value={item.value}
              onChange={(e) => upsertItem({ ...item, value: Number(e.target.value) || 0 })}
              className="w-full px-2.5 py-1.5 text-sm border border-[#d0d7de] rounded-lg bg-white"
            />
          </div>

          <div className="space-y-1.5 border-t border-[#e5e7eb] pt-3">
            <label className="block font-semibold text-[#1f2328]">속성 설정</label>
            <div className="flex flex-wrap gap-1.5">
              {attributes.map((attr) => {
                const attached = (item.attributes || []).find((a) => a.attributeId === attr.id);
                return (
                  <button
                    key={attr.id}
                    type="button"
                    onClick={() => toggleAttr(attr.id)}
                    style={
                      attached
                        ? { borderColor: attr.color, backgroundColor: `${attr.color}18`, color: attr.color }
                        : undefined
                    }
                    className={`px-2 py-0.5 rounded-full text-[11px] border cursor-pointer ${
                      attached
                        ? 'font-semibold'
                        : 'border-[#d0d7de] text-[#656d76] bg-white hover:bg-[#f6f8fa]'
                    }`}
                  >
                    {attr.name}
                  </button>
                );
              })}
            </div>
            {(item.attributes || [])
              .map((ia) => ({ ia, attr: attributes.find((a) => a.id === ia.attributeId) }))
              .filter((x) => x.attr && x.attr.type !== 'tag')
              .map(({ ia, attr }) => (
                <div key={ia.attributeId} className="flex items-center gap-2 pt-1">
                  <span className="text-[11px] font-medium text-[#57606a] w-20 truncate">
                    {attr!.name}
                  </span>
                  <input
                    type={attr!.type === 'number' ? 'number' : 'text'}
                    value={String(ia.value ?? '')}
                    onChange={(e) => updateAttrVal(ia.attributeId, e.target.value)}
                    placeholder="값 입력"
                    className="flex-1 px-2 py-1 text-xs border border-[#d0d7de] rounded bg-white"
                  />
                </div>
              ))}
          </div>

          <div className="space-y-1.5 border-t border-[#e5e7eb] pt-3">
            <label className="block font-semibold text-[#1f2328]">설명 (/ 멘션 지원)</label>
            <MentionEditor
              value={item.description}
              onChange={(description) => upsertItem({ ...item, description })}
              minHeight="84px"
              compact
              onSelectEntity={onSelectEntity}
            />
          </div>

          <div className="space-y-2 border-t border-[#e5e7eb] pt-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#1f2328] flex items-center gap-1">
                <ImagePlus className="w-3.5 h-3.5 text-[#656d76]" />
                참고 이미지 (Ctrl+V 가능)
              </span>
              <label className="text-[11px] text-blue-600 hover:underline cursor-pointer">
                {uploading ? '업로드 중...' : '+ 첨부'}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) handleImages(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            {(item.images || []).length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {item.images.map((url, idx) => (
                  <div key={idx} className="relative group rounded-lg overflow-hidden border border-[#d0d7de] bg-[#f6f8fa]">
                    <img
                      src={url}
                      alt={item.name}
                      onClick={() => {
                        setLightboxAlt(item.name);
                        setLightboxUrl(url);
                      }}
                      className="w-full h-28 object-cover cursor-zoom-in hover:brightness-95 transition"
                      title="클릭하여 크게 보기 / 확대"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        upsertItem({ ...item, images: item.images.filter((_, i) => i !== idx) })
                      }
                      className="absolute top-1 right-1 p-1 rounded bg-black/60 text-white opacity-0 group-hover:opacity-100 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-[#e5e7eb] pt-3">
            <BacklinksList type="item" id={item.id} onNavigate={onNavigateBacklink} />
          </div>
        </div>
      );
    }

    if (target.type === 'attr') {
      const attr = attributes.find((a) => a.id === target.id);
      if (!attr) return <div className="text-xs text-[#8c959f]">삭제된 속성입니다.</div>;
      return (
        <div className="space-y-4 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-[#656d76] mb-1">속성 이름</label>
            <input
              type="text"
              value={attr.name}
              onChange={(e) => upsertAttribute({ ...attr, name: e.target.value })}
              className="w-full px-2.5 py-1.5 text-sm font-bold border border-[#d0d7de] rounded-lg bg-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-[#656d76] mb-1">유형</label>
              <select
                value={attr.type}
                onChange={(e) =>
                  upsertAttribute({ ...attr, type: e.target.value as AttributeType })
                }
                className="w-full px-2 py-1.5 text-xs border border-[#d0d7de] rounded-lg bg-white"
              >
                <option value="tag">태그형</option>
                <option value="number">수치형</option>
                <option value="text">텍스트형</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#656d76] mb-1">색상</label>
              <div className="flex items-center gap-1 pt-1.5">
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => upsertAttribute({ ...attr, color: c })}
                    style={{ backgroundColor: c }}
                    className={`w-4 h-4 rounded-full cursor-pointer ${
                      attr.color === c ? 'ring-2 ring-offset-1 ring-blue-500' : ''
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
          <div>
            <label className="block font-semibold text-[#1f2328] mb-1">설명 (/ 멘션 지원)</label>
            <MentionEditor
              value={attr.description}
              onChange={(description) => upsertAttribute({ ...attr, description })}
              minHeight="84px"
              compact
              onSelectEntity={onSelectEntity}
            />
          </div>
          <div className="border-t border-[#e5e7eb] pt-3">
            <BacklinksList type="attr" id={attr.id} onNavigate={onNavigateBacklink} />
          </div>
        </div>
      );
    }

    const action = actions.find((a) => a.id === target.id);
    if (!action) return <div className="text-xs text-[#8c959f]">삭제된 행위입니다.</div>;
    return (
      <div className="space-y-4 text-xs">
        <div>
          <label className="block text-[11px] font-semibold text-[#656d76] mb-1">행위 이름</label>
          <input
            type="text"
            value={action.name}
            onChange={(e) => upsertAction({ ...action, name: e.target.value })}
            className="w-full px-2.5 py-1.5 text-sm font-bold border border-[#d0d7de] rounded-lg bg-white"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-[#656d76] mb-1">분류</label>
          <input
            type="text"
            value={action.category}
            onChange={(e) => upsertAction({ ...action, category: e.target.value })}
            className="w-full px-2.5 py-1.5 text-xs border border-[#d0d7de] rounded-lg bg-white"
          />
        </div>
        <div>
          <label className="block font-semibold text-[#1f2328] mb-1">자연어 설명 (/ 멘션 지원)</label>
          <MentionEditor
            value={action.description}
            onChange={(description) => upsertAction({ ...action, description })}
            minHeight="110px"
            compact
            onSelectEntity={onSelectEntity}
          />
        </div>
        <div className="border-t border-[#e5e7eb] pt-3">
          <BacklinksList type="action" id={action.id} onNavigate={onNavigateBacklink} />
        </div>
      </div>
    );
  };

  const info = headerInfo[target.type];

  return (
    <div className="h-full flex flex-col bg-white border-l border-[#d0d7de]">
      <div className="px-3.5 py-2.5 border-b border-[#e5e7eb] bg-[#f9fafb] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 font-semibold text-xs text-[#1f2328]">
          {info.icon}
          <span>{info.label}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded hover:bg-[#eaeef2] text-[#656d76] cursor-pointer"
          title="인스펙터 닫기"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-3.5">{renderBody()}</div>
      <ImageLightboxModal
        src={lightboxUrl}
        alt={lightboxAlt}
        onClose={() => setLightboxUrl(null)}
      />
    </div>
  );
};
