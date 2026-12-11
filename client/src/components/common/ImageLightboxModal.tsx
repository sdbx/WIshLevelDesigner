import React, { useEffect, useState } from 'react';
import { Download, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';

interface ImageLightboxModalProps {
  src: string | null;
  alt?: string;
  onClose: () => void;
}

export function ImageLightboxModal({ src, alt, onClose }: ImageLightboxModalProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [src]);

  useEffect(() => {
    if (!src) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [src, onClose]);

  if (!src) return null;

  const adjustZoom = (delta: number) => {
    setZoom((prev) => Math.min(4, Math.max(0.5, Number((prev + delta).toFixed(2)))));
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-slate-950/85 backdrop-blur-sm select-none"
      onClick={onClose}
    >
      {/* Top Toolbar */}
      <div
        className="flex items-center justify-between px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 text-xs font-medium truncate">
          <span className="truncate max-w-[300px]">{alt || '이미지 보기'}</span>
          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-300">
            {Math.round(zoom * 100)}%
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => adjustZoom(-0.25)}
            className="rounded p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            title="축소"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => adjustZoom(0.25)}
            className="rounded p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            title="확대"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={resetView}
            className="rounded p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            title="원래 크기"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <a
            href={src}
            download
            target="_blank"
            rel="noreferrer"
            className="rounded p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            title="다운로드 / 새 탭 열기"
          >
            <Download className="h-4 w-4" />
          </a>
          <button
            type="button"
            onClick={onClose}
            className="ml-1 rounded p-1.5 text-slate-300 hover:bg-rose-600 hover:text-white"
            title="닫기 (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Image Viewport */}
      <div
        className="relative flex-1 overflow-hidden flex items-center justify-center cursor-grab active:cursor-grabbing"
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.2 : -0.2;
          adjustZoom(delta);
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          setDragging({
            startX: e.clientX,
            startY: e.clientY,
            origX: pan.x,
            origY: pan.y,
          });
        }}
        onPointerMove={(e) => {
          if (!dragging) return;
          setPan({
            x: dragging.origX + (e.clientX - dragging.startX),
            y: dragging.origY + (e.clientY - dragging.startY),
          });
        }}
        onPointerUp={() => setDragging(null)}
        onPointerCancel={() => setDragging(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget && !dragging) onClose();
        }}
      >
        <img
          src={src}
          alt={alt || '참고 이미지'}
          draggable={false}
          onClick={(e) => e.stopPropagation()}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transition: dragging ? 'none' : 'transform 120ms ease-out',
          }}
          className="max-h-[85vh] max-w-[90vw] object-contain rounded shadow-2xl"
        />
      </div>
      <div className="py-1.5 text-center text-[11px] text-slate-400 bg-slate-900/70">
        마우스 휠로 확대/축소 · 드래그로 이동 · Esc 또는 배경 클릭으로 닫기
      </div>
    </div>
  );
}
