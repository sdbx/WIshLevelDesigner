import React, { useState } from 'react';
import {
  Box,
  DoorOpen,
  ImagePlus,
  Lightbulb,
  Maximize2,
  Plus,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { useWorkspace } from '../../context/WorkspaceContext';
import { uploadImageFile } from '../../lib/api';
import type { BacklinkRef, DoorSide, EntityType, RoomDoor, RoomRecord, RoomSolution } from '../../types/workspace';
import { QuickCreateModal } from '../db/QuickCreateModal';
import { MentionEditor } from '../editor/MentionEditor';
import { ImageLightboxModal } from '../common/ImageLightboxModal';
import { BacklinksList } from '../inspector/BacklinksList';

interface RoomDetailPanelProps {
  room: RoomRecord;
  onOpenRoomEditor?: (roomId: string) => void;
  onSelectEntity?: (type: EntityType, id: string) => void;
  onNavigateBacklink?: (ref: BacklinkRef) => void;
}

export const RoomDetailPanel: React.FC<RoomDetailPanelProps> = ({
  room,
  onOpenRoomEditor,
  onSelectEntity,
  onNavigateBacklink,
}) => {
  const { items, actions, upsertRoom } = useWorkspace();
  const [quickCreate, setQuickCreate] = useState<{
    type: 'item' | 'action';
    target: 'room-items' | { solutionId: string };
  } | null>(null);
  const [itemPick, setItemPick] = useState('');
  const [uploading, setUploading] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [draggingDoor, setDraggingDoor] = useState<{
    doorId: string;
    origX: number;
    origY: number;
    hoverX: number;
    hoverY: number;
  } | null>(null);

  const patchRoom = (patch: Partial<RoomRecord>) => {
    upsertRoom({ ...room, ...patch });
  };

  const addRoomItem = (itemId: string) => {
    if (!itemId || room.itemIds.includes(itemId)) return;
    patchRoom({ itemIds: [...room.itemIds, itemId] });
  };

  const removeRoomItem = (itemId: string) => {
    patchRoom({ itemIds: room.itemIds.filter((id) => id !== itemId) });
  };

  const addSolution = () => {
    const nextIdx = (room.solutions?.length || 0) + 1;
    const nextSol: RoomSolution = {
      id: `sol-${uuidv4().slice(0, 8)}`,
      title: `해법 ${nextIdx}`,
      actionIds: [],
      itemIds: [],
      note: '',
    };
    patchRoom({ solutions: [...(room.solutions || []), nextSol] });
  };

  const updateSolution = (solId: string, patch: Partial<RoomSolution>) => {
    patchRoom({
      solutions: (room.solutions || []).map((s) => (s.id === solId ? { ...s, ...patch } : s)),
    });
  };

  const removeSolution = (solId: string) => {
    patchRoom({
      solutions: (room.solutions || []).filter((s) => s.id !== solId),
    });
  };

  const addDoor = () => {
    const nextDoor: RoomDoor = {
      id: `door-${uuidv4().slice(0, 8)}`,
      label: `문 ${(room.doors?.length || 0) + 1}`,
      gridX: 10,
      gridY: 5,
      side: 'right',
    };
    patchRoom({ doors: [...(room.doors || []), nextDoor] });
  };

  const toggleDoorAtCell = (gx: number, gy: number) => {
    const existing = (room.doors || []).find((d) => d.gridX === gx && d.gridY === gy);
    if (existing) {
      patchRoom({ doors: (room.doors || []).filter((d) => d.id !== existing.id) });
      return;
    }
    const distTop = gy;
    const distBottom = 10 - gy;
    const distLeft = gx;
    const distRight = 10 - gx;
    const min = Math.min(distTop, distBottom, distLeft, distRight);
    const side: DoorSide =
      min === distTop
        ? 'top'
        : min === distRight
          ? 'right'
          : min === distBottom
            ? 'bottom'
            : 'left';
    const nextDoor: RoomDoor = {
      id: `door-${uuidv4().slice(0, 8)}`,
      label: `문 ${(room.doors?.length || 0) + 1}`,
      gridX: gx,
      gridY: gy,
      side,
    };
    patchRoom({ doors: [...(room.doors || []), nextDoor] });
  };

  const updateDoor = (doorId: string, patch: Partial<RoomDoor>) => {
    patchRoom({
      doors: (room.doors || []).map((d) => (d.id === doorId ? { ...d, ...patch } : d)),
    });
  };

  const removeDoor = (doorId: string) => {
    patchRoom({ doors: (room.doors || []).filter((d) => d.id !== doorId) });
  };

  const handleImageFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    setUploading(true);
    try {
      const urls = await Promise.all(files.map((f) => uploadImageFile(f)));
      patchRoom({ images: [...(room.images || []), ...urls] });
    } finally {
      setUploading(false);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const imgs = Array.from(e.clipboardData?.items || [])
      .filter((i) => i.type.startsWith('image/'))
      .map((i) => i.getAsFile())
      .filter((f): f is File => f !== null);
    if (imgs.length > 0) {
      e.preventDefault();
      await handleImageFiles(imgs);
    }
  };

  return (
    <div className="space-y-5 text-xs" onPaste={handlePaste}>
      {/* Room Name + Open 10x10 Editor */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-semibold text-[#656d76] uppercase tracking-wider">
            방 이름
          </label>
          {onOpenRoomEditor && (
            <button
              type="button"
              onClick={() => onOpenRoomEditor(room.id)}
              className="px-2 py-1 rounded-md bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 font-medium flex items-center gap-1 cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" />
              11×11 방 에디터 열기
            </button>
          )}
        </div>
        <input
          type="text"
          value={room.name}
          onChange={(e) => patchRoom({ name: e.target.value })}
          placeholder="방 이름"
          className="w-full px-2.5 py-1.5 text-sm font-bold text-[#1f2328] bg-white border border-[#d0d7de] rounded-lg focus:outline-none focus:border-blue-500"
        />
      </div>

      {/* Room Items List (Items physically in the room) */}
      <div className="space-y-2 border-t border-[#e5e7eb] pt-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[#1f2328] flex items-center gap-1.5">
            <Box className="w-3.5 h-3.5 text-blue-600" />
            방 아이템 리스트 ({room.itemIds.length})
          </span>
          <button
            type="button"
            onClick={() => setQuickCreate({ type: 'item', target: 'room-items' })}
            className="text-[11px] text-blue-600 hover:underline flex items-center gap-0.5 cursor-pointer"
          >
            <Plus className="w-3 h-3" />새 아이템 생성
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {room.itemIds.length === 0 && (
            <span className="text-[11px] text-[#8c959f]">방에 배치된 아이템이 없습니다.</span>
          )}
          {room.itemIds.map((itemId) => {
            const item = items.find((i) => i.id === itemId);
            return (
              <span
                key={itemId}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-medium"
              >
                <button
                  type="button"
                  onClick={() => onSelectEntity?.('item', itemId)}
                  className="hover:underline cursor-pointer"
                >
                  {item?.name || '(삭제된 아이템)'}
                </button>
                <button
                  type="button"
                  onClick={() => removeRoomItem(itemId)}
                  className="text-blue-400 hover:text-red-600 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>

        <div className="flex gap-1.5">
          <select
            value={itemPick}
            onChange={(e) => {
              if (e.target.value) {
                addRoomItem(e.target.value);
                setItemPick('');
              }
            }}
            className="flex-1 px-2 py-1 text-xs border border-[#d0d7de] rounded-lg bg-white"
          >
            <option value="">+ DB에서 아이템 추가...</option>
            {items
              .filter((i) => !room.itemIds.includes(i.id))
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} (가치 {i.value})
                </option>
              ))}
          </select>
        </div>
      </div>

      {/* Solutions (해법 1, 해법 2... each with Actions + Items) */}
      <div className="space-y-2 border-t border-[#e5e7eb] pt-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[#1f2328] flex items-center gap-1.5">
            <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
            클리어 해법 ({room.solutions?.length || 0})
          </span>
          <button
            type="button"
            onClick={addSolution}
            className="px-2 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-medium flex items-center gap-0.5 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            해법 추가
          </button>
        </div>

        {(room.solutions || []).length === 0 && (
          <div className="text-[11px] text-[#8c959f] bg-[#f6f8fa] border border-[#e5e7eb] rounded-lg px-3 py-2">
            &ldquo;해법 추가&rdquo;를 눌러 해법 1, 해법 2별로 필요한 행동과 아이템을 설계하세요.
          </div>
        )}

        <div className="space-y-2.5">
          {(room.solutions || []).map((sol) => (
            <div
              key={sol.id}
              className="rounded-lg border border-[#d0d7de] bg-[#f9fafb] p-2.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={sol.title}
                  onChange={(e) => updateSolution(sol.id, { title: e.target.value })}
                  className="font-bold text-xs text-[#1f2328] bg-white border border-[#d0d7de] rounded px-2 py-0.5 flex-1"
                />
                <button
                  type="button"
                  onClick={() => removeSolution(sol.id)}
                  className="p-1 text-[#8c959f] hover:text-red-600 cursor-pointer"
                  title="해법 삭제"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Solution Actions */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[#57606a]">
                  <span className="flex items-center gap-1 font-medium">
                    <Zap className="w-3 h-3 text-emerald-600" />
                    필요 행동
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuickCreate({ type: 'action', target: { solutionId: sol.id } })}
                    className="text-emerald-700 hover:underline cursor-pointer"
                  >
                    + 새 행동
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {sol.actionIds.map((actId) => {
                    const act = actions.find((a) => a.id === actId);
                    return (
                      <span
                        key={actId}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectEntity?.('action', actId)}
                          className="hover:underline cursor-pointer"
                        >
                          {act?.name || '(삭제된 행위)'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateSolution(sol.id, {
                              actionIds: sol.actionIds.filter((id) => id !== actId),
                            })
                          }
                          className="text-emerald-500 hover:text-red-600 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    );
                  })}
                </div>
                <select
                  value=""
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val && !sol.actionIds.includes(val)) {
                      updateSolution(sol.id, { actionIds: [...sol.actionIds, val] });
                    }
                  }}
                  className="w-full px-2 py-1 text-[11px] border border-[#d0d7de] rounded bg-white"
                >
                  <option value="">+ 행위 DB에서 추가...</option>
                  {actions
                    .filter((a) => !sol.actionIds.includes(a.id))
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        [{a.category}] {a.name}
                      </option>
                    ))}
                </select>
              </div>

              {/* Solution Items */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[#57606a]">
                  <span className="flex items-center gap-1 font-medium">
                    <Box className="w-3 h-3 text-blue-600" />
                    필요 아이템
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuickCreate({ type: 'item', target: { solutionId: sol.id } })}
                    className="text-blue-600 hover:underline cursor-pointer"
                  >
                    + 새 아이템
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {sol.itemIds.map((itemId) => {
                    const item = items.find((i) => i.id === itemId);
                    return (
                      <span
                        key={itemId}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-800 text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectEntity?.('item', itemId)}
                          className="hover:underline cursor-pointer"
                        >
                          {item?.name || '(삭제된 아이템)'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateSolution(sol.id, {
                              itemIds: sol.itemIds.filter((id) => id !== itemId),
                            })
                          }
                          className="text-blue-400 hover:text-red-600 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    );
                  })}
                </div>
                <select
                  value=""
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val && !sol.itemIds.includes(val)) {
                      updateSolution(sol.id, { itemIds: [...sol.itemIds, val] });
                    }
                  }}
                  className="w-full px-2 py-1 text-[11px] border border-[#d0d7de] rounded bg-white"
                >
                  <option value="">+ 아이템 DB에서 추가...</option>
                  {items
                    .filter((i) => !sol.itemIds.includes(i.id))
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                      </option>
                    ))}
                </select>
              </div>

              {/* Solution Note */}
              <MentionEditor
                value={sol.note}
                onChange={(note) => updateSolution(sol.id, { note })}
                placeholder="해법 상세 메모... (/ 로 링크)"
                minHeight="46px"
                compact
                onSelectEntity={onSelectEntity}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Doors */}
      <div className="space-y-2 border-t border-[#e5e7eb] pt-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[#1f2328] flex items-center gap-1.5">
            <DoorOpen className="w-3.5 h-3.5 text-purple-600" />
            문 위치 ({room.doors?.length || 0})
          </span>
          <button
            type="button"
            onClick={addDoor}
            className="text-[11px] text-purple-700 hover:underline flex items-center gap-0.5 cursor-pointer"
          >
            <Plus className="w-3 h-3" />문 추가
          </button>
        </div>

        {/* Clickable & Draggable 11x11 Mini Door Grid */}
        <div className="space-y-1">
          <div
            onPointerUp={() => {
              if (!draggingDoor) return;
              const { doorId, origX, origY, hoverX, hoverY } = draggingDoor;
              const moved = hoverX !== origX || hoverY !== origY;
              const occupied = (room.doors || []).some(
                (d) => d.id !== doorId && d.gridX === hoverX && d.gridY === hoverY
              );
              if (moved && !occupied) {
                const distTop = hoverY;
                const distBottom = 10 - hoverY;
                const distLeft = hoverX;
                const distRight = 10 - hoverX;
                const min = Math.min(distTop, distBottom, distLeft, distRight);
                const side: DoorSide =
                  min === distTop
                    ? 'top'
                    : min === distRight
                      ? 'right'
                      : min === distBottom
                        ? 'bottom'
                        : 'left';
                updateDoor(doorId, { gridX: hoverX, gridY: hoverY, side });
              } else if (!moved) {
                toggleDoorAtCell(origX, origY);
              }
              setDraggingDoor(null);
            }}
            onPointerLeave={() => {
              if (draggingDoor) setDraggingDoor(null);
            }}
            style={{
              gridTemplateColumns: 'repeat(11, minmax(0, 1fr))',
              gridTemplateRows: 'repeat(11, minmax(0, 1fr))',
            }}
            className="w-full max-w-[220px] aspect-square mx-auto grid border border-[#cbd5e1] rounded-md bg-white overflow-hidden select-none shadow-2xs"
          >
            {Array.from({ length: 121 }).map((_, idx) => {
              const gx = idx % 11;
              const gy = Math.floor(idx / 11);
              const doorHere = (room.doors || []).find((d) => d.gridX === gx && d.gridY === gy);
              const isEdge = gx === 0 || gx === 10 || gy === 0 || gy === 10;
              const isDropTarget =
                draggingDoor &&
                draggingDoor.hoverX === gx &&
                draggingDoor.hoverY === gy &&
                (draggingDoor.origX !== gx || draggingDoor.origY !== gy);

              return (
                <div
                  key={`${gx}-${gy}`}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    if (doorHere) {
                      e.stopPropagation();
                      setDraggingDoor({
                        doorId: doorHere.id,
                        origX: gx,
                        origY: gy,
                        hoverX: gx,
                        hoverY: gy,
                      });
                    }
                  }}
                  onPointerEnter={() => {
                    if (draggingDoor) {
                      setDraggingDoor((prev) =>
                        prev ? { ...prev, hoverX: gx, hoverY: gy } : null
                      );
                    }
                  }}
                  onClick={() => {
                    if (!doorHere && !draggingDoor) toggleDoorAtCell(gx, gy);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (doorHere) removeDoor(doorHere.id);
                  }}
                  className={`border border-[#f1f5f9] flex items-center justify-center transition-colors ${
                    doorHere
                      ? 'bg-purple-200 hover:bg-purple-300 cursor-grab active:cursor-grabbing'
                      : `${isEdge ? 'bg-slate-50/90' : 'bg-white'} hover:bg-purple-100 cursor-pointer`
                  } ${isDropTarget ? 'ring-2 ring-inset ring-purple-600 bg-purple-100' : ''}`}
                  title={
                    doorHere
                      ? `${doorHere.label} (${gx},${gy}) · 드래그 이동 · 클릭/우클릭 삭제`
                      : `(${gx},${gy}) 클릭하여 문 추가`
                  }
                >
                  {doorHere && (
                    <span className="w-2 h-2 rounded-full bg-purple-700 block pointer-events-none" />
                  )}
                </div>
              );
            })}
          </div>
          <p className="text-[10px] text-center text-[#8c959f]">
            빈 칸 클릭: 문 추가 · 문 드래그: 위치 이동 · 문 클릭/우클릭: 삭제
          </p>
        </div>

        <div className="space-y-1.5">
          {(room.doors || []).map((door) => (
            <div
              key={door.id}
              className="flex items-center gap-1.5 bg-[#f6f8fa] border border-[#e5e7eb] rounded-lg px-2 py-1.5"
            >
              <input
                type="text"
                value={door.label}
                onChange={(e) => updateDoor(door.id, { label: e.target.value })}
                className="flex-1 min-w-0 px-1.5 py-0.5 text-[11px] bg-white border border-[#d0d7de] rounded"
              />
              <select
                value={door.side}
                onChange={(e) => updateDoor(door.id, { side: e.target.value as DoorSide })}
                className="px-1 py-0.5 text-[11px] bg-white border border-[#d0d7de] rounded"
              >
                <option value="top">상</option>
                <option value="right">우</option>
                <option value="bottom">하</option>
                <option value="left">좌</option>
              </select>
              <span className="text-[10px] text-[#656d76] font-mono">
                ({door.gridX},{door.gridY})
              </span>
              <button
                type="button"
                onClick={() => removeDoor(door.id)}
                className="text-[#8c959f] hover:text-red-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Description */}
      <div className="space-y-1.5 border-t border-[#e5e7eb] pt-3">
        <label className="block font-semibold text-[#1f2328]">방 설명 (/ 멘션 지원)</label>
        <MentionEditor
          value={room.description}
          onChange={(description) => patchRoom({ description })}
          minHeight="76px"
          compact
          onSelectEntity={onSelectEntity}
        />
      </div>

      {/* Example Images */}
      <div className="space-y-2 border-t border-[#e5e7eb] pt-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[#1f2328] flex items-center gap-1.5">
            <ImagePlus className="w-3.5 h-3.5 text-[#656d76]" />
            예시 이미지 (Ctrl+V 붙여넣기 가능)
          </span>
          <label className="text-[11px] text-blue-600 hover:underline cursor-pointer">
            {uploading ? '업로드 중...' : '+ 파일 첨부'}
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) handleImageFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {(room.images || []).length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {room.images.map((url, idx) => (
              <div
                key={`${url}-${idx}`}
                className="relative group rounded-lg overflow-hidden border border-[#d0d7de] bg-[#f6f8fa]"
              >
                <img
                  src={url}
                  alt="예시 이미지"
                  onClick={() => setLightboxUrl(url)}
                  className="w-full h-24 object-cover cursor-zoom-in"
                />
                <button
                  type="button"
                  onClick={() =>
                    patchRoom({ images: room.images.filter((_, i) => i !== idx) })
                  }
                  className="absolute top-1 right-1 p-1 rounded bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Backlinks */}
      <div className="border-t border-[#e5e7eb] pt-3">
        <BacklinksList type="room" id={room.id} onNavigate={onNavigateBacklink} />
      </div>

      {quickCreate && (
        <QuickCreateModal
          type={quickCreate.type}
          onClose={() => setQuickCreate(null)}
          onCreated={(createdId) => {
            if (quickCreate.target === 'room-items') {
              addRoomItem(createdId);
            } else {
              const targetSol = (room.solutions || []).find(
                (s) => s.id === (quickCreate.target as { solutionId: string }).solutionId
              );
              if (targetSol) {
                if (quickCreate.type === 'action') {
                  updateSolution(targetSol.id, {
                    actionIds: [...targetSol.actionIds, createdId],
                  });
                } else {
                  updateSolution(targetSol.id, {
                    itemIds: [...targetSol.itemIds, createdId],
                  });
                }
              }
            }
          }}
        />
      )}

      <ImageLightboxModal
        src={lightboxUrl}
        alt={room.name}
        onClose={() => setLightboxUrl(null)}
      />
    </div>
  );
};
