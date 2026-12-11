import React, { useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  DoorOpen,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Map as MapIcon,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Sparkles,
  Trash2,
  Workflow,
  Zap,
} from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { FileNode, FileNodeType, TabKind } from '../../types/workspace';

interface SidebarExplorerProps {
  activeTabKind?: TabKind;
  activeResourceId?: string;
  onOpenDb: (kind: 'db-items' | 'db-attributes' | 'db-actions' | 'db-rooms', title: string) => void;
  onOpenFile: (file: FileNode) => void;
}

export const SidebarExplorer: React.FC<SidebarExplorerProps> = ({
  activeTabKind,
  activeResourceId,
  onOpenDb,
  onOpenFile,
}) => {
  const {
    files,
    items,
    attributes,
    actions,
    rooms,
    upsertFile,
    deleteFileRecursive,
  } = useWorkspace();

  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({
    'file-folder-stage1': true,
  });
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [dragFileId, setDragFileId] = useState<string | null>(null);

  const toggleFolder = (id: string) => {
    setExpandedFolders((prev) => ({ ...prev, [id]: !prev[id] }));
    setSelectedFolderId(id);
  };

  const createEntry = (type: FileNodeType) => {
    const id = `file-${type}-${uuidv4().slice(0, 8)}`;
    const parentId = selectedFolderId;
    const defaultName =
      type === 'folder'
        ? '새 폴더'
        : type === 'idea'
          ? '새 아이디어 문서'
          : type === 'pipeline'
            ? '새 AI 파이프라인'
            : type === 'aichat'
              ? '새 공유 AI 채팅'
              : '새 레벨디자인 맵';

    const node: FileNode = {
      id,
      parentId,
      name: defaultName,
      type,
      order: files.filter((f) => f.parentId === parentId).length,
      createdAt: new Date().toISOString(),
    };
    upsertFile(node);
    if (parentId) {
      setExpandedFolders((prev) => ({ ...prev, [parentId]: true }));
    }
    if (type === 'folder') {
      setExpandedFolders((prev) => ({ ...prev, [id]: true }));
      setRenamingId(id);
      setRenameText(defaultName);
    } else {
      onOpenFile(node);
    }
  };

  const commitRename = (file: FileNode) => {
    const trimmed = renameText.trim();
    if (trimmed && trimmed !== file.name) {
      upsertFile({ ...file, name: trimmed });
    }
    setRenamingId(null);
  };

  const isDescendant = (candidateParentId: string, nodeId: string): boolean => {
    let cur: string | null = candidateParentId;
    while (cur) {
      if (cur === nodeId) return true;
      const found = files.find((f) => f.id === cur);
      cur = found?.parentId || null;
    }
    return false;
  };

  const moveFileToFolder = (fileId: string, targetFolderId: string | null) => {
    const moving = files.find((f) => f.id === fileId);
    if (!moving) return;
    if (targetFolderId && (targetFolderId === fileId || isDescendant(targetFolderId, fileId))) {
      return;
    }
    upsertFile({ ...moving, parentId: targetFolderId });
    if (targetFolderId) {
      setExpandedFolders((prev) => ({ ...prev, [targetFolderId]: true }));
    }
  };

  const renderTree = (parentId: string | null, depth = 0) => {
    const children = files
      .filter((f) => (f.parentId || null) === parentId)
      .sort((a, b) => {
        if (a.type === 'folder' && b.type !== 'folder') return -1;
        if (a.type !== 'folder' && b.type === 'folder') return 1;
        return a.order - b.order;
      });

    return children.map((node) => {
      const isFolder = node.type === 'folder';
      const isOpen = !!expandedFolders[node.id];
      const isActive =
        (node.type === 'idea' && activeTabKind === 'idea' && activeResourceId === node.id) ||
        (node.type === 'levelmap' && activeTabKind === 'levelmap' && activeResourceId === node.id) ||
        (node.type === 'pipeline' && activeTabKind === 'pipeline' && activeResourceId === node.id) ||
        (node.type === 'aichat' && activeTabKind === 'aichat' && activeResourceId === node.id);

      return (
        <div key={node.id}>
          <div
            draggable
            onDragStart={(e) => {
              e.stopPropagation();
              setDragFileId(node.id);
            }}
            onDragOver={(e) => {
              if (isFolder) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (dragFileId && isFolder) {
                moveFileToFolder(dragFileId, node.id);
              }
              setDragFileId(null);
            }}
            onClick={() => {
              if (isFolder) {
                toggleFolder(node.id);
              } else {
                setSelectedFolderId(node.parentId);
                onOpenFile(node);
              }
            }}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            className={`group pr-2 py-1 flex items-center gap-1.5 text-xs cursor-pointer rounded-md mx-1 ${
              isActive
                ? 'bg-blue-50 text-blue-700 font-semibold'
                : selectedFolderId === node.id && isFolder
                  ? 'bg-[#eaeef2] text-[#1f2328]'
                  : 'text-[#1f2328] hover:bg-[#eaeef2]/70'
            }`}
          >
            {isFolder ? (
              <>
                {isOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[#656d76] shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[#656d76] shrink-0" />
                )}
                {isOpen ? (
                  <FolderOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                ) : (
                  <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                )}
              </>
            ) : node.type === 'levelmap' ? (
              <MapIcon className="w-3.5 h-3.5 text-purple-600 shrink-0 ml-4" />
            ) : node.type === 'pipeline' ? (
              <Workflow className="w-3.5 h-3.5 text-indigo-600 shrink-0 ml-4" />
            ) : node.type === 'aichat' ? (
              <MessageSquare className="w-3.5 h-3.5 text-emerald-600 shrink-0 ml-4" />
            ) : (
              <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0 ml-4" />
            )}

            {renamingId === node.id ? (
              <input
                type="text"
                autoFocus
                value={renameText}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setRenameText(e.target.value)}
                onBlur={() => commitRename(node)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename(node);
                  if (e.key === 'Escape') setRenamingId(null);
                }}
                className="flex-1 min-w-0 px-1 py-0 text-xs bg-white border border-blue-500 rounded focus:outline-none"
              />
            ) : (
              <span
                className="flex-1 truncate"
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setRenamingId(node.id);
                  setRenameText(node.name);
                }}
              >
                {node.name}
              </span>
            )}

            <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRenamingId(node.id);
                  setRenameText(node.name);
                }}
                className="p-0.5 rounded hover:bg-black/10 text-[#656d76]"
                title="이름 변경"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (window.confirm(`"${node.name}"을(를) 삭제할까요?`)) {
                    deleteFileRecursive(node.id);
                  }
                }}
                className="p-0.5 rounded hover:bg-red-100 text-[#656d76] hover:text-red-600"
                title="삭제"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          {isFolder && isOpen && renderTree(node.id, depth + 1)}
        </div>
      );
    });
  };

  const dbEntries: Array<{
    kind: 'db-items' | 'db-attributes' | 'db-actions' | 'db-rooms';
    label: string;
    count: number;
    icon: React.ReactNode;
  }> = [
    {
      kind: 'db-items',
      label: '아이템 DB',
      count: items.length,
      icon: <Box className="w-3.5 h-3.5 text-blue-600" />,
    },
    {
      kind: 'db-attributes',
      label: '속성 DB',
      count: attributes.length,
      icon: <Sparkles className="w-3.5 h-3.5 text-amber-600" />,
    },
    {
      kind: 'db-actions',
      label: '행위 DB',
      count: actions.length,
      icon: <Zap className="w-3.5 h-3.5 text-emerald-600" />,
    },
    {
      kind: 'db-rooms',
      label: '방 DB',
      count: rooms.length,
      icon: <DoorOpen className="w-3.5 h-3.5 text-purple-600" />,
    },
  ];

  return (
    <aside className="w-60 bg-[#f8f9fa] border-r border-[#d0d7de] flex flex-col shrink-0 select-none">
      {/* Databases Section */}
      <div className="p-2 border-b border-[#e5e7eb]">
        <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[#656d76]">
          데이터베이스
        </div>
        <div className="space-y-0.5 mt-0.5">
          {dbEntries.map((dbItem) => {
            const active = activeTabKind === dbItem.kind;
            return (
              <button
                key={dbItem.kind}
                type="button"
                onClick={() => onOpenDb(dbItem.kind, dbItem.label)}
                className={`w-full px-2 py-1.5 rounded-md flex items-center justify-between text-xs cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-700 font-semibold'
                    : 'text-[#1f2328] hover:bg-[#eaeef2]/70'
                }`}
              >
                <span className="flex items-center gap-2">
                  {dbItem.icon}
                  {dbItem.label}
                </span>
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-white border border-[#e5e7eb] text-[#656d76]">
                  {dbItem.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Explorer Tree */}
      <div className="flex-1 flex flex-col min-h-0">
        <div className="px-3 py-2 flex items-center justify-between border-b border-[#e5e7eb]">
          <span
            onClick={() => setSelectedFolderId(null)}
            className="text-[10px] font-bold uppercase tracking-wider text-[#656d76] cursor-pointer hover:text-[#1f2328]"
            title="클릭하여 루트 선택"
          >
            탐색기 (Explorer)
          </span>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => createEntry('aichat')}
              className="p-1 rounded hover:bg-[#eaeef2] text-emerald-600 cursor-pointer"
              title="새 공유 AI 채팅"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => createEntry('pipeline')}
              className="p-1 rounded hover:bg-[#eaeef2] text-indigo-600 cursor-pointer"
              title="새 AI 파이프라인"
            >
              <Workflow className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => createEntry('levelmap')}
              className="p-1 rounded hover:bg-[#eaeef2] text-purple-600 cursor-pointer"
              title="새 레벨디자인 맵"
            >
              <MapIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => createEntry('idea')}
              className="p-1 rounded hover:bg-[#eaeef2] text-blue-600 cursor-pointer"
              title="새 아이디어 문서"
            >
              <FilePlus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => createEntry('folder')}
              className="p-1 rounded hover:bg-[#eaeef2] text-amber-600 cursor-pointer"
              title="새 폴더"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div
          className="flex-1 overflow-y-auto py-1.5"
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            if (dragFileId) moveFileToFolder(dragFileId, null);
            setDragFileId(null);
          }}
        >
          {renderTree(null)}
        </div>
      </div>
    </aside>
  );
};
