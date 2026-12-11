import React, { useRef, useState } from 'react';
import { DoorOpen, ImagePlus, MousePointer, StickyNote, X } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { useWorkspace } from '../../context/WorkspaceContext';
import { uploadImageFile } from '../../lib/api';
import type { AnnotationBox, BacklinkRef, DoorSide, EntityType, RoomDoor } from '../../types/workspace';
import { RoomDetailPanel } from './RoomDetailPanel';

interface RoomEditorProps {
  roomId: string;
  onSelectEntity: (type: EntityType, id: string) => void;
  onNavigateBacklink: (ref: BacklinkRef) => void;
}

const ROOM_GRID_SIZE = 11;

function inferWallSide(gridX: number, gridY: number): DoorSide {
  const distTop = gridY;
  const distBottom = ROOM_GRID_SIZE - 1 - gridY;
  const distLeft = gridX;
  const distRight = ROOM_GRID_SIZE - 1 - gridX;
  const min = Math.min(distTop, distBottom, distLeft, distRight);
  if (min === distTop) return 'top';
  if (min === distRight) return 'right';
  if (min === distBottom) return 'bottom';
  return 'left';
}

export const RoomEditor: React.FC<RoomEditorProps> = ({
  roomId,
  onSelectEntity,
  onNavigateBacklink,
}) => {
  const { rooms, upsertRoom } = useWorkspace();
  const room = rooms.find((r) => r.id === roomId);

  const [toolMode, setToolMode] = useState<'select' | 'door'>('select');
  const [selectedDoorId, setSelectedDoorId] = useState<string | null>(null);
  const [dragAnn, setDragAnn] = useState<
    | { kind: 'move'; annId: string; startX: number; startY: number; origX: number; origY: number }
    | { kind: 'resize'; annId: string; startX: number; startY: number; origW: number; origH: number }
    | null
  >(null);

  const gridRef = useRef<HTMLDivElement | null>(null);

  if (!room) {
    return (
      <div className="h-full flex items-center justify-center text-sm text-[#8c959f]">
        방을 찾을 수 없습니다. (삭제되었을 수 있습니다.)
      </div>
    );
  }

  const handleCellClick = (gx: number, gy: number) => {
    const existingDoor = room.doors.find((d) => d.gridX === gx && d.gridY === gy);
    if (existingDoor) {
      if (toolMode === 'door') {
        upsertRoom({
          ...room,
          doors: room.doors.filter((d) => d.id !== existingDoor.id),
        });
        if (selectedDoorId === existingDoor.id) setSelectedDoorId(null);
      } else {
        setSelectedDoorId(existingDoor.id);
      }
      return;
    }
    if (toolMode === 'door') {
      const side = inferWallSide(gx, gy);
      const nextDoor: RoomDoor = {
        id: `door-${uuidv4().slice(0, 8)}`,
        label: `문 ${room.doors.length + 1}`,
        gridX: gx,
        gridY: gy,
        side,
      };
      upsertRoom({ ...room, doors: [...room.doors, nextDoor] });
      setSelectedDoorId(nextDoor.id);
    }
  };

  const handleCellRightClick = (e: React.MouseEvent, gx: number, gy: number) => {
    e.preventDefault();
    const existingDoor = room.doors.find((d) => d.gridX === gx && d.gridY === gy);
    if (existingDoor) {
      upsertRoom({
        ...room,
        doors: room.doors.filter((d) => d.id !== existingDoor.id),
      });
      if (selectedDoorId === existingDoor.id) setSelectedDoorId(null);
    } else {
      const side = inferWallSide(gx, gy);
      const nextDoor: RoomDoor = {
        id: `door-${uuidv4().slice(0, 8)}`,
        label: `문 ${room.doors.length + 1}`,
        gridX: gx,
        gridY: gy,
        side,
      };
      upsertRoom({ ...room, doors: [...room.doors, nextDoor] });
      setSelectedDoorId(nextDoor.id);
    }
  };

  const addTextBox = () => {
    const ann: AnnotationBox = {
      id: `rann-${uuidv4().slice(0, 8)}`,
      type: 'text',
      x: 18,
      y: 18,
      width: 32,
      height: 18,
      content: '설명용 텍스트',
      bgColor: '#fef9c3',
    };
    upsertRoom({ ...room, annotations: [...(room.annotations || []), ann] });
  };

  const addImagesToGrid = async (files: FileList | File[]) => {
    const valid = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (valid.length === 0) return;
    const urls = await Promise.all(valid.map((f) => uploadImageFile(f)));
    const newAnns: AnnotationBox[] = urls.map((url, idx) => ({
      id: `rann-${uuidv4().slice(0, 8)}`,
      type: 'image',
      x: 15 + idx * 5,
      y: 15 + idx * 5,
      width: 36,
      height: 30,
      content: url,
    }));
    upsertRoom({ ...room, annotations: [...(room.annotations || []), ...newAnns] });
  };

  const updateAnn = (annId: string, patch: Partial<AnnotationBox>) => {
    upsertRoom({
      ...room,
      annotations: (room.annotations || []).map((a) => (a.id === annId ? { ...a, ...patch } : a)),
    });
  };

  const removeAnn = (annId: string) => {
    upsertRoom({
      ...room,
      annotations: (room.annotations || []).filter((a) => a.id !== annId),
    });
  };

  const handleGridPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragAnn || !gridRef.current) return;
    const rect = gridRef.current.getBoundingClientRect();
    const dxPct = ((e.clientX - dragAnn.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - dragAnn.startY) / rect.height) * 100;

    if (dragAnn.kind === 'move') {
      updateAnn(dragAnn.annId, {
        x: Math.max(-65, Math.min(155, Math.round((dragAnn.origX + dxPct) * 10) / 10)),
        y: Math.max(-65, Math.min(155, Math.round((dragAnn.origY + dyPct) * 10) / 10)),
      });
    } else {
      updateAnn(dragAnn.annId, {
        width: Math.max(14, Math.min(150, Math.round((dragAnn.origW + dxPct) * 10) / 10)),
        height: Math.max(10, Math.min(150, Math.round((dragAnn.origH + dyPct) * 10) / 10)),
      });
    }
  };

  const selectedDoor = room.doors.find((d) => d.id === selectedDoorId);

  return (
    <div
      className="h-full flex flex-col lg:flex-row bg-[#f6f8fa] overflow-hidden"
      onPaste={async (e) => {
        const imgs = Array.from(e.clipboardData?.items || [])
          .filter((i) => i.type.startsWith('image/'))
          .map((i) => i.getAsFile())
          .filter((f): f is File => f !== null);
        if (imgs.length > 0 && !(e.target instanceof HTMLTextAreaElement)) {
          e.preventDefault();
          await addImagesToGrid(imgs);
        }
      }}
    >
      {/* Left: 11x11 Grid Area + Outer Free Annotation Margin */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <div className="px-4 py-2 bg-white border-b border-[#d0d7de] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 text-[11px] font-semibold">
              단순 방 에디터 (11×11)
            </span>
            <button
              type="button"
              onClick={() => setToolMode('select')}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 border cursor-pointer ${
                toolMode === 'select'
                  ? 'bg-blue-50 border-blue-400 text-blue-700'
                  : 'bg-white border-[#d0d7de] text-[#57606a]'
              }`}
            >
              <MousePointer className="w-3.5 h-3.5" />
              선택/이동
            </button>
            <button
              type="button"
              onClick={() => setToolMode('door')}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 border cursor-pointer ${
                toolMode === 'door'
                  ? 'bg-purple-50 border-purple-400 text-purple-700'
                  : 'bg-white border-[#d0d7de] text-[#57606a]'
              }`}
              title="셀 클릭 또는 우클릭으로 문 토글"
            >
              <DoorOpen className="w-3.5 h-3.5" />
              문 배치 (우클릭 토글)
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={addTextBox}
              className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer"
            >
              <StickyNote className="w-3.5 h-3.5" />
              설명 텍스트
            </button>
            <label className="px-2.5 py-1 bg-white hover:bg-[#f6f8fa] text-[#1f2328] border border-[#d0d7de] text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer">
              <ImagePlus className="w-3.5 h-3.5" />
              그리드 이미지
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) addImagesToGrid(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        {/* Selected Door Bar */}
        {selectedDoor && (
          <div className="px-4 py-1.5 bg-purple-50 border-b border-purple-200 flex items-center gap-3 text-xs">
            <span className="font-semibold text-purple-800">선택된 문:</span>
            <input
              type="text"
              value={selectedDoor.label}
              onChange={(e) =>
                upsertRoom({
                  ...room,
                  doors: room.doors.map((d) =>
                    d.id === selectedDoor.id ? { ...d, label: e.target.value } : d
                  ),
                })
              }
              className="px-2 py-0.5 bg-white border border-purple-300 rounded text-xs"
            />
            <select
              value={selectedDoor.side}
              onChange={(e) =>
                upsertRoom({
                  ...room,
                  doors: room.doors.map((d) =>
                    d.id === selectedDoor.id ? { ...d, side: e.target.value as DoorSide } : d
                  ),
                })
              }
              className="px-2 py-0.5 bg-white border border-purple-300 rounded text-xs"
            >
              <option value="top">위쪽 벽</option>
              <option value="right">오른쪽 벽</option>
              <option value="bottom">아래쪽 벽</option>
              <option value="left">왼쪽 벽</option>
            </select>
            <span className="font-mono text-[11px] text-purple-700">
              ({selectedDoor.gridX}, {selectedDoor.gridY})
            </span>
            <button
              type="button"
              onClick={() => {
                upsertRoom({
                  ...room,
                  doors: room.doors.filter((d) => d.id !== selectedDoor.id),
                });
                setSelectedDoorId(null);
              }}
              className="ml-auto text-red-600 hover:underline cursor-pointer"
            >
              문 삭제
            </button>
          </div>
        )}

        {/* 11x11 Grid Container with generous surrounding space for outside annotations */}
        <div
          className="flex-1 overflow-auto p-28 flex items-center justify-center"
          onPointerMove={handleGridPointerMove}
          onPointerUp={() => setDragAnn(null)}
        >
          <div
            ref={gridRef}
            style={{
              gridTemplateColumns: 'repeat(11, minmax(0, 1fr))',
              gridTemplateRows: 'repeat(11, minmax(0, 1fr))',
            }}
            className="relative w-[462px] h-[462px] shrink-0 bg-white border-2 border-[#8c959f] rounded-lg shadow-sm grid select-none overflow-visible"
          >
            {Array.from({ length: ROOM_GRID_SIZE * ROOM_GRID_SIZE }).map((_, idx) => {
              const gx = idx % ROOM_GRID_SIZE;
              const gy = Math.floor(idx / ROOM_GRID_SIZE);
              const doorHere = room.doors.find((d) => d.gridX === gx && d.gridY === gy);

              const sideBorderClass = doorHere
                ? doorHere.side === 'top'
                  ? 'border-t-4 border-t-purple-600'
                  : doorHere.side === 'right'
                    ? 'border-r-4 border-r-purple-600'
                    : doorHere.side === 'bottom'
                      ? 'border-b-4 border-b-purple-600'
                      : 'border-l-4 border-l-purple-600'
                : '';

              return (
                <div
                  key={`${gx}-${gy}`}
                  onClick={() => handleCellClick(gx, gy)}
                  onContextMenu={(e) => handleCellRightClick(e, gx, gy)}
                  className={`border border-[#eaeef2] relative flex items-center justify-center transition-colors ${
                    toolMode === 'door' ? 'hover:bg-purple-50 cursor-crosshair' : 'hover:bg-[#f6f8fa]'
                  } ${doorHere ? `bg-purple-100/80 ${sideBorderClass}` : ''}`}
                >
                  {doorHere ? (
                    <div className="flex flex-col items-center justify-center text-purple-800 px-0.5">
                      <DoorOpen className="w-3.5 h-3.5" />
                      <span className="text-[9px] font-bold truncate max-w-[40px]">
                        {doorHere.label}
                      </span>
                    </div>
                  ) : (
                    <span className="text-[9px] text-[#d0d7de] pointer-events-none">
                      {gx},{gy}
                    </span>
                  )}
                </div>
              );
            })}

            {/* Free Text & Image Overlays (can be placed inside or outside the 10x10 grid) */}
            {(room.annotations || []).map((ann) => (
              <div
                key={ann.id}
                style={{
                  left: `${ann.x}%`,
                  top: `${ann.y}%`,
                  width: `${ann.width}%`,
                  height: `${ann.height}%`,
                  backgroundColor: ann.type === 'text' ? ann.bgColor || '#fef9c3' : '#ffffff',
                }}
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).tagName === 'TEXTAREA') return;
                  e.stopPropagation();
                  setDragAnn({
                    kind: 'move',
                    annId: ann.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: ann.x,
                    origY: ann.y,
                  });
                }}
                className="absolute rounded border border-[#afb8c1] shadow-md flex flex-col overflow-hidden z-20"
              >
                <div className="h-4 px-1.5 bg-black/5 flex items-center justify-between text-[9px] text-[#57606a] cursor-move shrink-0">
                  <span>{ann.type === 'text' ? '텍스트' : '그림'}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeAnn(ann.id);
                    }}
                    className="hover:text-red-600 cursor-pointer"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
                {ann.type === 'text' ? (
                  <textarea
                    value={ann.content}
                    onChange={(e) => updateAnn(ann.id, { content: e.target.value })}
                    className="flex-1 w-full p-1.5 text-[11px] bg-transparent resize-none focus:outline-none text-[#1f2328]"
                  />
                ) : (
                  <img
                    src={ann.content}
                    alt=""
                    draggable={false}
                    className="flex-1 w-full h-full object-contain pointer-events-none"
                  />
                )}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragAnn({
                      kind: 'resize',
                      annId: ann.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origW: ann.width,
                      origH: ann.height,
                    });
                  }}
                  className="absolute bottom-0 right-0 w-3 h-3 cursor-nwse-resize bg-blue-500/30 hover:bg-blue-500/60"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right: Room Detail Panel */}
      <div className="w-full lg:w-96 border-t lg:border-t-0 lg:border-l border-[#d0d7de] bg-white overflow-y-auto p-4 shrink-0">
        <RoomDetailPanel
          room={room}
          onSelectEntity={onSelectEntity}
          onNavigateBacklink={onNavigateBacklink}
        />
      </div>
    </div>
  );
};
