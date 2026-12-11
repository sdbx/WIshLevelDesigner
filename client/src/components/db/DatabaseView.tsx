import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Box,
  DoorOpen,
  GripVertical,
  Maximize2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { AttributeType, EntityType } from '../../types/workspace';
import { MentionText } from '../editor/MentionText';

export type DbKind = 'db-items' | 'db-attributes' | 'db-actions' | 'db-rooms';

interface DatabaseViewProps {
  kind: DbKind;
  onInspect: (type: EntityType, id: string) => void;
  onOpenRoomEditor: (roomId: string) => void;
}

export const DatabaseView: React.FC<DatabaseViewProps> = ({
  kind,
  onInspect,
  onOpenRoomEditor,
}) => {
  const {
    items,
    attributes,
    actions,
    rooms,
    upsertItem,
    deleteItem,
    upsertAttribute,
    deleteAttribute,
    upsertAction,
    deleteAction,
    createRoom,
    deleteRoom,
    getBacklinks,
  } = useWorkspace();

  const [search, setSearch] = useState('');
  const [filterVal, setFilterVal] = useState('all');
  const [sortKey, setSortKey] = useState<'order' | 'name' | 'value' | 'type' | 'category'>('order');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [dragId, setDragId] = useState<string | null>(null);

  const toggleSort = (key: typeof sortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const handleAddRow = () => {
    if (kind === 'db-items') {
      const id = `item-${uuidv4().slice(0, 8)}`;
      upsertItem({
        id,
        name: `새 아이템 ${items.length + 1}`,
        value: 0,
        description: '',
        attributes: [],
        images: [],
        order: items.length,
      });
      onInspect('item', id);
    } else if (kind === 'db-attributes') {
      const id = `attr-${uuidv4().slice(0, 8)}`;
      upsertAttribute({
        id,
        name: `새 속성 ${attributes.length + 1}`,
        type: 'tag',
        color: '#2563eb',
        description: '',
        order: attributes.length,
      });
      onInspect('attr', id);
    } else if (kind === 'db-actions') {
      const id = `act-${uuidv4().slice(0, 8)}`;
      upsertAction({
        id,
        name: `새 행위 ${actions.length + 1}`,
        category: '상호작용',
        description: '',
        order: actions.length,
      });
      onInspect('action', id);
    } else if (kind === 'db-rooms') {
      const room = createRoom();
      onInspect('room', room.id);
    }
  };

  const reorderList = <T extends { id: string; order: number }>(
    list: T[],
    sourceId: string,
    targetId: string,
    saveFn: (row: T) => void
  ) => {
    if (sourceId === targetId) return;
    const copy = [...list];
    const fromIdx = copy.findIndex((x) => x.id === sourceId);
    const toIdx = copy.findIndex((x) => x.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    copy.forEach((row, idx) => {
      if (row.order !== idx) saveFn({ ...row, order: idx });
    });
  };

  const q = search.trim().toLowerCase();

  const filteredItems = useMemo(() => {
    return items
      .filter((it) => {
        if (q && !it.name.toLowerCase().includes(q) && !it.description.toLowerCase().includes(q)) {
          return false;
        }
        if (filterVal !== 'all') {
          return (it.attributes || []).some((a) => a.attributeId === filterVal);
        }
        return true;
      })
      .sort((a, b) => {
        const dir = sortDir === 'asc' ? 1 : -1;
        if (sortKey === 'name') return a.name.localeCompare(b.name) * dir;
        if (sortKey === 'value') return (a.value - b.value) * dir;
        return (a.order - b.order) * dir;
      });
  }, [items, q, filterVal, sortKey, sortDir]);

  const filteredAttrs = useMemo(() => {
    return attributes
      .filter((at) => {
        if (q && !at.name.toLowerCase().includes(q) && !at.description.toLowerCase().includes(q)) {
          return false;
        }
        if (filterVal !== 'all') return at.type === filterVal;
        return true;
      })
      .sort((a, b) => {
        const dir = sortDir === 'asc' ? 1 : -1;
        if (sortKey === 'name') return a.name.localeCompare(b.name) * dir;
        if (sortKey === 'type') return a.type.localeCompare(b.type) * dir;
        return (a.order - b.order) * dir;
      });
  }, [attributes, q, filterVal, sortKey, sortDir]);

  const actionCategories = useMemo(
    () => Array.from(new Set(actions.map((a) => a.category).filter(Boolean))),
    [actions]
  );

  const filteredActions = useMemo(() => {
    return actions
      .filter((ac) => {
        if (q && !ac.name.toLowerCase().includes(q) && !ac.description.toLowerCase().includes(q)) {
          return false;
        }
        if (filterVal !== 'all') return ac.category === filterVal;
        return true;
      })
      .sort((a, b) => {
        const dir = sortDir === 'asc' ? 1 : -1;
        if (sortKey === 'name') return a.name.localeCompare(b.name) * dir;
        if (sortKey === 'category') return a.category.localeCompare(b.category) * dir;
        return (a.order - b.order) * dir;
      });
  }, [actions, q, filterVal, sortKey, sortDir]);

  const filteredRooms = useMemo(() => {
    return rooms
      .filter((rm) => {
        if (q && !rm.name.toLowerCase().includes(q) && !rm.description.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const dir = sortDir === 'asc' ? 1 : -1;
        if (sortKey === 'name') return a.name.localeCompare(b.name) * dir;
        return (a.order - b.order) * dir;
      });
  }, [rooms, q, sortKey, sortDir]);

  const headerMeta: Record<DbKind, { title: string; desc: string; icon: React.ReactNode }> = {
    'db-items': {
      title: '아이템 DB',
      desc: '아이템의 가치, 속성, 설명(/ 멘션), 참고 이미지를 관리합니다.',
      icon: <Box className="w-4 h-4 text-blue-600" />,
    },
    'db-attributes': {
      title: '속성 DB',
      desc: '아이템에 부착할 태그형/수치형/텍스트형 속성을 정의합니다.',
      icon: <Sparkles className="w-4 h-4 text-amber-600" />,
    },
    'db-actions': {
      title: '행위 DB',
      desc: '게임 내 행동과 기믹을 자연어와 / 멘션으로 정의합니다.',
      icon: <Zap className="w-4 h-4 text-emerald-600" />,
    },
    'db-rooms': {
      title: '방 DB',
      desc: '레벨에 배치되는 모든 방 목록입니다. 10×10 방 에디터로 바로 진입할 수 있습니다.',
      icon: <DoorOpen className="w-4 h-4 text-purple-600" />,
    },
  };

  const meta = headerMeta[kind];

  return (
    <div className="h-full flex flex-col bg-white">
      {/* Header & Controls */}
      <div className="px-5 py-3.5 border-b border-[#e5e7eb] bg-[#f9fafb] flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 font-bold text-sm text-[#1f2328]">
            {meta.icon}
            <span>{meta.title}</span>
          </div>
          <p className="text-xs text-[#656d76] mt-0.5">{meta.desc}</p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8c959f] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="검색..."
              className="pl-8 pr-3 py-1.5 text-xs bg-white border border-[#d0d7de] rounded-lg w-44 focus:outline-none focus:border-blue-500"
            />
          </div>

          {kind === 'db-items' && (
            <select
              value={filterVal}
              onChange={(e) => setFilterVal(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-[#d0d7de] rounded-lg"
            >
              <option value="all">모든 속성</option>
              {attributes.map((a) => (
                <option key={a.id} value={a.id}>
                  속성: {a.name}
                </option>
              ))}
            </select>
          )}

          {kind === 'db-attributes' && (
            <select
              value={filterVal}
              onChange={(e) => setFilterVal(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-[#d0d7de] rounded-lg"
            >
              <option value="all">모든 유형</option>
              <option value="tag">태그형</option>
              <option value="number">수치형</option>
              <option value="text">텍스트형</option>
            </select>
          )}

          {kind === 'db-actions' && (
            <select
              value={filterVal}
              onChange={(e) => setFilterVal(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-[#d0d7de] rounded-lg"
            >
              <option value="all">모든 분류</option>
              {actionCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={handleAddRow}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            추가
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-[#f6f8fa] border-b border-[#d0d7de] sticky top-0 z-10 text-[#57606a]">
            <tr>
              <th className="w-8 px-2 py-2.5 text-center" title="드래그하여 순서 변경">
                ≡
              </th>
              <th className="px-3 py-2.5 font-semibold">
                <button
                  type="button"
                  onClick={() => toggleSort('name')}
                  className="inline-flex items-center gap-1 hover:text-[#1f2328] cursor-pointer"
                >
                  이름 <ArrowUpDown className="w-3 h-3" />
                </button>
              </th>
              {kind === 'db-items' && (
                <>
                  <th className="px-3 py-2.5 font-semibold w-24">
                    <button
                      type="button"
                      onClick={() => toggleSort('value')}
                      className="inline-flex items-center gap-1 hover:text-[#1f2328] cursor-pointer"
                    >
                      가치 <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 font-semibold">속성</th>
                </>
              )}
              {kind === 'db-attributes' && (
                <>
                  <th className="px-3 py-2.5 font-semibold w-28">
                    <button
                      type="button"
                      onClick={() => toggleSort('type')}
                      className="inline-flex items-center gap-1 hover:text-[#1f2328] cursor-pointer"
                    >
                      유형 <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 font-semibold w-20">색상</th>
                </>
              )}
              {kind === 'db-actions' && (
                <th className="px-3 py-2.5 font-semibold w-32">
                  <button
                    type="button"
                    onClick={() => toggleSort('category')}
                    className="inline-flex items-center gap-1 hover:text-[#1f2328] cursor-pointer"
                  >
                    분류 <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
              )}
              {kind === 'db-rooms' && (
                <>
                  <th className="px-3 py-2.5 font-semibold">배치 아이템</th>
                  <th className="px-3 py-2.5 font-semibold w-24">해법 / 문</th>
                </>
              )}
              <th className="px-3 py-2.5 font-semibold">설명</th>
              <th className="px-3 py-2.5 font-semibold w-16 text-center">역링크</th>
              <th className="px-3 py-2.5 font-semibold w-24 text-right">작업</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[#eaeef2]">
            {kind === 'db-items' &&
              filteredItems.map((item) => (
                <tr
                  key={item.id}
                  draggable
                  onDragStart={() => setDragId(item.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragId) reorderList(items, dragId, item.id, upsertItem);
                    setDragId(null);
                  }}
                  onClick={() => onInspect('item', item.id)}
                  className="hover:bg-blue-50/40 cursor-pointer group"
                >
                  <td className="px-2 py-2 text-center text-[#afb8c1] cursor-grab">
                    <GripVertical className="w-3.5 h-3.5 mx-auto" />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="text"
                      value={item.name}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => upsertItem({ ...item, name: e.target.value })}
                      className="w-full font-semibold text-[#1f2328] bg-transparent border border-transparent hover:border-[#d0d7de] focus:border-blue-500 focus:bg-white rounded px-1.5 py-0.5"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="number"
                      value={item.value}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        upsertItem({ ...item, value: Number(e.target.value) || 0 })
                      }
                      className="w-20 bg-transparent border border-transparent hover:border-[#d0d7de] focus:border-blue-500 focus:bg-white rounded px-1.5 py-0.5"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {(item.attributes || []).map((ia) => {
                        const attr = attributes.find((a) => a.id === ia.attributeId);
                        if (!attr) return null;
                        return (
                          <span
                            key={attr.id}
                            style={{
                              borderColor: attr.color,
                              backgroundColor: `${attr.color}15`,
                              color: attr.color,
                            }}
                            className="px-1.5 py-0.5 rounded-full text-[10px] font-medium border"
                          >
                            {attr.name}
                            {attr.type !== 'tag' && ia.value !== undefined && ia.value !== true
                              ? `: ${ia.value}`
                              : ''}
                          </span>
                        );
                      })}
                    </div>
                  </td>
                  <td className="px-3 py-2 max-w-xs">
                    <MentionText text={item.description} onSelectEntity={onInspect} />
                  </td>
                  <td className="px-3 py-2 text-center">
                    <span className="px-1.5 py-0.5 rounded-full bg-[#eaeef2] text-[10px] font-medium text-[#57606a]">
                      {getBacklinks('item', item.id).length}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteItem(item.id);
                      }}
                      className="p-1 text-[#8c959f] hover:text-red-600 rounded cursor-pointer"
                      title="삭제"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}

            {kind === 'db-attributes' &&
              filteredAttrs.map((attr) => (
                <tr
                  key={attr.id}
                  draggable
                  onDragStart={() => setDragId(attr.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragId) reorderList(attributes, dragId, attr.id, upsertAttribute);
                    setDragId(null);
                  }}
                  onClick={() => onInspect('attr', attr.id)}
                  className="hover:bg-blue-50/40 cursor-pointer"
                >
                  <td className="px-2 py-2 text-center text-[#afb8c1] cursor-grab">
                    <GripVertical className="w-3.5 h-3.5 mx-auto" />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="text"
                      value={attr.name}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => upsertAttribute({ ...attr, name: e.target.value })}
                      className="w-full font-semibold text-[#1f2328] bg-transparent border border-transparent hover:border-[#d0d7de] focus:border-blue-500 focus:bg-white rounded px-1.5 py-0.5"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={attr.type}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        upsertAttribute({ ...attr, type: e.target.value as AttributeType })
                      }
                      className="px-1.5 py-0.5 border border-[#d0d7de] rounded bg-white text-[11px]"
                    >
                      <option value="tag">태그형</option>
                      <option value="number">수치형</option>
                      <option value="text">텍스트형</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="color"
                      value={attr.color}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => upsertAttribute({ ...attr, color: e.target.value })}
                      className="w-7 h-5 border border-[#d0d7de] rounded cursor-pointer"
                    />
                  </td>
                  <td className="px-3 py-2 max-w-sm">
                    <MentionText text={attr.description} onSelectEntity={onInspect} />
                  </td>
                  <td className="px-3 py-2 text-center">
                    <span className="px-1.5 py-0.5 rounded-full bg-[#eaeef2] text-[10px] font-medium text-[#57606a]">
                      {getBacklinks('attr', attr.id).length}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteAttribute(attr.id);
                      }}
                      className="p-1 text-[#8c959f] hover:text-red-600 rounded cursor-pointer"
                      title="삭제"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}

            {kind === 'db-actions' &&
              filteredActions.map((act) => (
                <tr
                  key={act.id}
                  draggable
                  onDragStart={() => setDragId(act.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragId) reorderList(actions, dragId, act.id, upsertAction);
                    setDragId(null);
                  }}
                  onClick={() => onInspect('action', act.id)}
                  className="hover:bg-blue-50/40 cursor-pointer"
                >
                  <td className="px-2 py-2 text-center text-[#afb8c1] cursor-grab">
                    <GripVertical className="w-3.5 h-3.5 mx-auto" />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="text"
                      value={act.name}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => upsertAction({ ...act, name: e.target.value })}
                      className="w-full font-semibold text-[#1f2328] bg-transparent border border-transparent hover:border-[#d0d7de] focus:border-blue-500 focus:bg-white rounded px-1.5 py-0.5"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="text"
                      value={act.category}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => upsertAction({ ...act, category: e.target.value })}
                      className="w-28 bg-transparent border border-transparent hover:border-[#d0d7de] focus:border-blue-500 focus:bg-white rounded px-1.5 py-0.5"
                    />
                  </td>
                  <td className="px-3 py-2 max-w-md">
                    <MentionText text={act.description} onSelectEntity={onInspect} />
                  </td>
                  <td className="px-3 py-2 text-center">
                    <span className="px-1.5 py-0.5 rounded-full bg-[#eaeef2] text-[10px] font-medium text-[#57606a]">
                      {getBacklinks('action', act.id).length}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteAction(act.id);
                      }}
                      className="p-1 text-[#8c959f] hover:text-red-600 rounded cursor-pointer"
                      title="삭제"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}

            {kind === 'db-rooms' &&
              filteredRooms.map((rm) => (
                <tr
                  key={rm.id}
                  onClick={() => onInspect('room', rm.id)}
                  className="hover:bg-blue-50/40 cursor-pointer"
                >
                  <td className="px-2 py-2 text-center text-[#afb8c1]">
                    <GripVertical className="w-3.5 h-3.5 mx-auto" />
                  </td>
                  <td className="px-3 py-2 font-semibold text-[#1f2328]">{rm.name}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {rm.itemIds.map((iid) => {
                        const it = items.find((x) => x.id === iid);
                        return (
                          <span
                            key={iid}
                            className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-700 text-[10px]"
                          >
                            {it?.name || '(삭제됨)'}
                          </span>
                        );
                      })}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-[11px] text-[#57606a]">
                    해법 {rm.solutions?.length || 0} · 문 {rm.doors?.length || 0}
                  </td>
                  <td className="px-3 py-2 max-w-xs">
                    <MentionText text={rm.description} onSelectEntity={onInspect} />
                  </td>
                  <td className="px-3 py-2 text-center">
                    <span className="px-1.5 py-0.5 rounded-full bg-[#eaeef2] text-[10px] font-medium text-[#57606a]">
                      {getBacklinks('room', rm.id).length}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenRoomEditor(rm.id);
                        }}
                        className="px-2 py-1 rounded bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
                        title="단순 방 에디터 열기"
                      >
                        <Maximize2 className="w-3 h-3" />
                        편집
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteRoom(rm.id);
                        }}
                        className="p-1 text-[#8c959f] hover:text-red-600 rounded cursor-pointer"
                        title="삭제"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
