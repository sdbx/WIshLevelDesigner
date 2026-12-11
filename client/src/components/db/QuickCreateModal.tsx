import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { AttributeType, EntityType } from '../../types/workspace';
import { MentionEditor } from '../editor/MentionEditor';

interface QuickCreateModalProps {
  type: EntityType;
  initialName?: string;
  onClose: () => void;
  onCreated?: (id: string) => void;
}

const PRESET_COLORS = ['#d97706', '#dc2626', '#2563eb', '#059669', '#7c3aed', '#db2777'];

export const QuickCreateModal: React.FC<QuickCreateModalProps> = ({
  type,
  initialName = '',
  onClose,
  onCreated,
}) => {
  const {
    items,
    attributes,
    actions,
    upsertItem,
    upsertAttribute,
    upsertAction,
    createRoom,
  } = useWorkspace();

  const [name, setName] = useState(initialName);
  const [value, setValue] = useState(0);
  const [category, setCategory] = useState('상호작용');
  const [attrType, setAttrType] = useState<AttributeType>('tag');
  const [color, setColor] = useState(PRESET_COLORS[0]);
  const [selectedAttrs, setSelectedAttrs] = useState<string[]>([]);
  const [description, setDescription] = useState('');

  const titles: Record<EntityType, string> = {
    item: '새 아이템 만들기',
    action: '새 행위 만들기',
    attr: '새 속성 만들기',
    room: '새 방 만들기',
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    if (type === 'item') {
      const id = `item-${uuidv4().slice(0, 8)}`;
      upsertItem({
        id,
        name: trimmed,
        value,
        description,
        attributes: selectedAttrs.map((attributeId) => ({ attributeId, value: true })),
        images: [],
        order: items.length,
      });
      onCreated?.(id);
    } else if (type === 'action') {
      const id = `act-${uuidv4().slice(0, 8)}`;
      upsertAction({
        id,
        name: trimmed,
        category: category.trim() || '일반',
        description,
        order: actions.length,
      });
      onCreated?.(id);
    } else if (type === 'attr') {
      const id = `attr-${uuidv4().slice(0, 8)}`;
      upsertAttribute({
        id,
        name: trimmed,
        type: attrType,
        color,
        description,
        order: attributes.length,
      });
      onCreated?.(id);
    } else if (type === 'room') {
      const room = createRoom({ name: trimmed, description });
      onCreated?.(room.id);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4">
      <div className="bg-white border border-[#d0d7de] rounded-xl shadow-xl w-full max-w-md overflow-hidden">
        <div className="px-4 py-3 border-b border-[#e5e7eb] bg-[#f9fafb] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#1f2328]">{titles[type]}</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#eaeef2] text-[#656d76] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          <div>
            <label className="block text-xs font-semibold text-[#1f2328] mb-1">이름</label>
            <input
              type="text"
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="이름을 입력하세요"
              className="w-full px-3 py-1.5 text-sm border border-[#d0d7de] rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>

          {type === 'item' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-[#1f2328] mb-1">가치</label>
                <input
                  type="number"
                  value={value}
                  onChange={(e) => setValue(Number(e.target.value) || 0)}
                  className="w-full px-3 py-1.5 text-sm border border-[#d0d7de] rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>
              {attributes.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-[#1f2328] mb-1">속성</label>
                  <div className="flex flex-wrap gap-1.5">
                    {attributes.map((attr) => {
                      const active = selectedAttrs.includes(attr.id);
                      return (
                        <button
                          key={attr.id}
                          type="button"
                          onClick={() =>
                            setSelectedAttrs((prev) =>
                              active ? prev.filter((a) => a !== attr.id) : [...prev, attr.id]
                            )
                          }
                          className={`px-2 py-0.5 rounded-full text-xs border cursor-pointer transition-colors ${
                            active
                              ? 'bg-amber-100 border-amber-400 text-amber-900 font-semibold'
                              : 'bg-white border-[#d0d7de] text-[#656d76] hover:bg-[#f6f8fa]'
                          }`}
                        >
                          {attr.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

          {type === 'action' && (
            <div>
              <label className="block text-xs font-semibold text-[#1f2328] mb-1">분류</label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="예: 상호작용, 퍼즐, 이동"
                className="w-full px-3 py-1.5 text-sm border border-[#d0d7de] rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>
          )}

          {type === 'attr' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#1f2328] mb-1">유형</label>
                <select
                  value={attrType}
                  onChange={(e) => setAttrType(e.target.value as AttributeType)}
                  className="w-full px-2.5 py-1.5 text-sm border border-[#d0d7de] rounded-lg bg-white"
                >
                  <option value="tag">태그형</option>
                  <option value="number">수치형</option>
                  <option value="text">텍스트형</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1f2328] mb-1">색상</label>
                <div className="flex items-center gap-1.5 pt-1">
                  {PRESET_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      style={{ backgroundColor: c }}
                      className={`w-5 h-5 rounded-full cursor-pointer ${
                        color === c ? 'ring-2 ring-offset-1 ring-blue-500' : ''
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#1f2328] mb-1">
              설명 (/ 로 다른 DB 연결 가능)
            </label>
            <MentionEditor
              value={description}
              onChange={setDescription}
              minHeight="70px"
              compact
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#e5e7eb]">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-medium text-[#656d76] hover:bg-[#f6f8fa] rounded-lg border border-[#d0d7de] cursor-pointer"
            >
              취소
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              생성 및 추가
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
