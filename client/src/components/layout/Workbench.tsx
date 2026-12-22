import React, { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  Box,
  Columns2,
  DoorOpen,
  FileText,
  FlaskConical,
  Map as MapIcon,
  MessageSquare,
  Sparkles,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import type {
  BacklinkRef,
  EntityType,
  FileNode,
  InspectorTarget,
  TabKind,
  WorkspaceTab,
} from '../../types/workspace';
import { AiChatPanel } from '../ai/AiChatPanel';
import { AiSettingsModal } from '../ai/AiSettingsModal';
import { HistoryModal } from '../ai/HistoryModal';
import { GlobalTeamChatWidget } from '../chat/GlobalTeamChatWidget';
import { DatabaseView, type DbKind } from '../db/DatabaseView';
import { IdeaDocEditor } from '../idea/IdeaDocEditor';
import { EntityInspector } from '../inspector/EntityInspector';
import { LevelDesignCanvas } from '../level/LevelDesignCanvas';
import { LevelGenStudio } from '../levelgen/LevelGenStudio';
import { AiPipelineCanvas } from '../pipeline/AiPipelineCanvas';
import { RoomEditor } from '../room/RoomEditor';
import { SidebarExplorer } from './SidebarExplorer';
import { TopBar } from './TopBar';

interface PaneState {
  tabs: WorkspaceTab[];
  activeTabId: string | null;
}

class TabErrorBoundary extends React.Component<
  { tabKey: string; children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { tabKey: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || '렌더링 오류' };
  }

  componentDidUpdate(prevProps: { tabKey: string }) {
    if (prevProps.tabKey !== this.props.tabKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-full flex flex-col items-center justify-center p-6 text-center text-xs text-[#57606a] gap-2">
          <p className="font-bold text-red-600">문서/탭을 표시하는 중 오류가 발생했습니다.</p>
          <p className="text-[11px] text-[#8c959f]">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer"
          >
            다시 열기
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function getTabIcon(kind: TabKind) {
  if (kind === 'db-items') return <Box className="w-3.5 h-3.5 text-blue-600 shrink-0" />;
  if (kind === 'db-attributes') return <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />;
  if (kind === 'db-actions') return <Zap className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
  if (kind === 'db-rooms') return <DoorOpen className="w-3.5 h-3.5 text-purple-600 shrink-0" />;
  if (kind === 'levelmap') return <MapIcon className="w-3.5 h-3.5 text-purple-600 shrink-0" />;
  if (kind === 'pipeline') return <Workflow className="w-3.5 h-3.5 text-indigo-600 shrink-0" />;
  if (kind === 'levelgen') return <FlaskConical className="w-3.5 h-3.5 text-purple-600 shrink-0" />;
  if (kind === 'aichat') return <MessageSquare className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
  if (kind === 'room-editor') return <DoorOpen className="w-3.5 h-3.5 text-indigo-600 shrink-0" />;
  return <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />;
}

export const Workbench: React.FC<{ onLogout: () => void }> = ({ onLogout }) => {
  const {
    files,
    rooms,
    items,
    attributes,
    actions,
    ideaDocs,
    levelMaps,
    updatePresence,
  } = useWorkspace();

  const [panes, setPanes] = useState<[PaneState, PaneState | null]>([
    {
      tabs: [{ id: 'db-items', kind: 'db-items', title: '아이템 DB' }],
      activeTabId: 'db-items',
    },
    null,
  ]);
  const [focusedPane, setFocusedPane] = useState<0 | 1>(0);
  const [splitRatio, setSplitRatio] = useState(50);
  const [draggingSplit, setDraggingSplit] = useState(false);

  const [rightPanelMode, setRightPanelMode] = useState<'none' | 'inspector' | 'ai-chat'>('inspector');
  const [rightPanelWidth, setRightPanelWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('wishwalk_right_panel_width'));
      if (Number.isFinite(saved) && saved >= 280 && saved <= 780) return saved;
    } catch {
      // ignore
    }
    return 380;
  });
  const [draggingRightPanel, setDraggingRightPanel] = useState(false);
  const [inspectorTarget, setInspectorTarget] = useState<InspectorTarget | null>(null);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showAiSettingsModal, setShowAiSettingsModal] = useState(false);
  const [initializedDefault, setInitializedDefault] = useState(false);

  // Open starter level map automatically once workspace syncs
  useEffect(() => {
    if (initializedDefault || files.length === 0) return;
    const starterMap = files.find((f) => f.type === 'levelmap');
    const starterIdea = files.find((f) => f.type === 'idea');
    const initialTabs: WorkspaceTab[] = [];
    if (starterMap) {
      initialTabs.push({
        id: `levelmap:${starterMap.id}`,
        kind: 'levelmap',
        title: starterMap.name,
        resourceId: starterMap.id,
      });
    }
    if (starterIdea) {
      initialTabs.push({
        id: `idea:${starterIdea.id}`,
        kind: 'idea',
        title: starterIdea.name,
        resourceId: starterIdea.id,
      });
    }
    if (initialTabs.length > 0) {
      setPanes([
        { tabs: initialTabs, activeTabId: initialTabs[0].id },
        null,
      ]);
    }
    setInitializedDefault(true);
  }, [files, initializedDefault]);

  // Keep tab titles synced with renamed files or rooms
  const resolveTabTitle = (tab: WorkspaceTab): string => {
    if (
      (tab.kind === 'idea' ||
        tab.kind === 'levelmap' ||
        tab.kind === 'pipeline' ||
        tab.kind === 'aichat') &&
      tab.resourceId
    ) {
      return files.find((f) => f.id === tab.resourceId)?.name || tab.title;
    }
    if (tab.kind === 'room-editor' && tab.resourceId) {
      const rm = rooms.find((r) => r.id === tab.resourceId);
      return rm ? `${rm.name} (10×10)` : tab.title;
    }
    return tab.title;
  };

  const openTabInPane = (tab: WorkspaceTab, paneIdx: 0 | 1 = focusedPane) => {
    setPanes((prev) => {
      const next: [PaneState, PaneState | null] = [
        { ...prev[0], tabs: [...prev[0].tabs] },
        prev[1] ? { ...prev[1], tabs: [...prev[1].tabs] } : null,
      ];
      const targetPane = paneIdx === 1 && next[1] ? next[1] : next[0];
      const actualIdx: 0 | 1 = paneIdx === 1 && next[1] ? 1 : 0;
      if (!targetPane.tabs.some((t) => t.id === tab.id)) {
        targetPane.tabs.push(tab);
      }
      targetPane.activeTabId = tab.id;
      setFocusedPane(actualIdx);
      return next;
    });
    updatePresence({ activeTabId: tab.id, activeTabTitle: tab.title });
  };

  const closeTab = (paneIdx: 0 | 1, tabId: string) => {
    setPanes((prev) => {
      const next: [PaneState, PaneState | null] = [
        { ...prev[0], tabs: [...prev[0].tabs] },
        prev[1] ? { ...prev[1], tabs: [...prev[1].tabs] } : null,
      ];
      const pane = next[paneIdx];
      if (!pane) return prev;
      const idx = pane.tabs.findIndex((t) => t.id === tabId);
      pane.tabs = pane.tabs.filter((t) => t.id !== tabId);

      if (pane.activeTabId === tabId) {
        pane.activeTabId = pane.tabs[Math.min(idx, pane.tabs.length - 1)]?.id || null;
      }

      if (paneIdx === 1 && pane.tabs.length === 0) {
        next[1] = null;
        setFocusedPane(0);
      }
      return next;
    });
  };

  const handleSplitToggle = () => {
    setPanes((prev) => {
      if (prev[1]) {
        // Merge pane 1 tabs back into pane 0
        const merged = [...prev[0].tabs];
        for (const t of prev[1].tabs) {
          if (!merged.some((x) => x.id === t.id)) merged.push(t);
        }
        setFocusedPane(0);
        return [{ tabs: merged, activeTabId: prev[0].activeTabId || merged[0]?.id || null }, null];
      }
      const sourcePane = prev[0];
      const activeTab =
        sourcePane.tabs.find((t) => t.id === sourcePane.activeTabId) ||
        ({ id: 'db-items', kind: 'db-items', title: '아이템 DB' } as WorkspaceTab);
      setFocusedPane(1);
      return [sourcePane, { tabs: [activeTab], activeTabId: activeTab.id }];
    });
  };

  const moveTabToOtherPane = (fromIdx: 0 | 1, tab: WorkspaceTab) => {
    setPanes((prev) => {
      const toIdx: 0 | 1 = fromIdx === 0 ? 1 : 0;
      const next: [PaneState, PaneState | null] = [
        { ...prev[0], tabs: [...prev[0].tabs] },
        prev[1] ? { ...prev[1], tabs: [...prev[1].tabs] } : { tabs: [], activeTabId: null },
      ];
      const dst = next[toIdx]!;
      if (!dst.tabs.some((t) => t.id === tab.id)) {
        dst.tabs.push(tab);
      }
      dst.activeTabId = tab.id;
      setFocusedPane(toIdx);
      return next;
    });
  };

  const handleInspect = (type: EntityType, id: string) => {
    setInspectorTarget({ type, id });
    setRightPanelMode('inspector');
  };

  const handleOpenRoomEditor = (roomId: string) => {
    const rm = rooms.find((r) => r.id === roomId);
    openTabInPane({
      id: `room-editor:${roomId}`,
      kind: 'room-editor',
      title: rm ? `${rm.name} (10×10)` : '방 에디터',
      resourceId: roomId,
    });
  };

  const handleNavigateBacklink = (ref: BacklinkRef) => {
    if (ref.sourceType === 'room') {
      handleInspect('room', ref.sourceId);
    } else if (ref.sourceType === 'item') {
      handleInspect('item', ref.sourceId);
    } else if (ref.sourceType === 'action') {
      handleInspect('action', ref.sourceId);
    } else if (ref.sourceType === 'attribute') {
      handleInspect('attr', ref.sourceId);
    } else if (ref.sourceType === 'idea') {
      openTabInPane({
        id: `idea:${ref.sourceId}`,
        kind: 'idea',
        title: ref.sourceName,
        resourceId: ref.sourceId,
      });
    } else if (ref.sourceType === 'levelmap') {
      openTabInPane({
        id: `levelmap:${ref.sourceId}`,
        kind: 'levelmap',
        title: ref.sourceName,
        resourceId: ref.sourceId,
      });
    }
  };

  const handleOpenDb = (kind: DbKind, title: string) => {
    openTabInPane({ id: kind, kind, title });
  };

  const handleOpenFile = (file: FileNode) => {
    if (file.type === 'folder') return;
    openTabInPane({
      id: `${file.type}:${file.id}`,
      kind: file.type,
      title: file.name,
      resourceId: file.id,
    });
  };

  const activePane = panes[focusedPane] || panes[0];
  const activeTab = activePane.tabs.find((t) => t.id === activePane.activeTabId);

  const buildPageContext = (): Record<string, unknown> | null => {
    if (!activeTab) return null;
    const base: Record<string, unknown> = {
      tabKind: activeTab.kind,
      tabTitle: resolveTabTitle(activeTab),
      resourceId: activeTab.resourceId || null,
    };
    if (activeTab.kind === 'db-items') base.items = items;
    if (activeTab.kind === 'db-attributes') base.attributes = attributes;
    if (activeTab.kind === 'db-actions') base.actions = actions;
    if (activeTab.kind === 'db-rooms') base.rooms = rooms;
    if (activeTab.kind === 'idea' && activeTab.resourceId) {
      base.ideaDoc = ideaDocs[activeTab.resourceId] || null;
    }
    if (activeTab.kind === 'levelmap' && activeTab.resourceId) {
      base.levelMap = levelMaps[activeTab.resourceId] || null;
      base.rooms = rooms;
    }
    if (activeTab.kind === 'room-editor' && activeTab.resourceId) {
      base.room = rooms.find((r) => r.id === activeTab.resourceId) || null;
    }
    if (inspectorTarget) {
      base.selectedInspector = inspectorTarget;
    }
    return base;
  };

  const pageContext = buildPageContext();

  const renderPaneContent = (tab: WorkspaceTab | undefined) => {
    if (!tab) {
      return (
        <div className="h-full flex flex-col items-center justify-center text-xs text-[#8c959f] bg-[#f8f9fa] gap-1">
          <p className="font-semibold text-[#57606a]">열려 있는 탭이 없습니다.</p>
          <p>좌측 탐색기 또는 데이터베이스에서 항목을 선택하세요.</p>
        </div>
      );
    }

    if (
      tab.kind === 'db-items' ||
      tab.kind === 'db-attributes' ||
      tab.kind === 'db-actions' ||
      tab.kind === 'db-rooms'
    ) {
      return (
        <DatabaseView
          key={tab.id}
          kind={tab.kind}
          onInspect={handleInspect}
          onOpenRoomEditor={handleOpenRoomEditor}
        />
      );
    }

    if (tab.kind === 'idea' && tab.resourceId) {
      return (
        <IdeaDocEditor
          key={tab.id}
          docId={tab.resourceId}
          onSelectEntity={handleInspect}
        />
      );
    }

    if (tab.kind === 'levelmap' && tab.resourceId) {
      return (
        <LevelDesignCanvas
          key={tab.id}
          mapId={tab.resourceId}
          pageContext={pageContext}
          onInspect={handleInspect}
          onOpenRoomEditor={handleOpenRoomEditor}
          onOpenIdeaDoc={(docId, name) =>
            openTabInPane({
              id: `idea:${docId}`,
              kind: 'idea',
              title: name,
              resourceId: docId,
            })
          }
        />
      );
    }

    if (tab.kind === 'room-editor' && tab.resourceId) {
      return (
        <RoomEditor
          key={tab.id}
          roomId={tab.resourceId}
          onSelectEntity={handleInspect}
          onNavigateBacklink={handleNavigateBacklink}
        />
      );
    }

    if (tab.kind === 'pipeline' && tab.resourceId) {
      return (
        <AiPipelineCanvas
          key={tab.id}
          pipelineId={tab.resourceId}
          pageContext={pageContext}
          onInspect={handleInspect}
          onOpenIdeaDoc={(docId, name) =>
            openTabInPane({
              id: `idea:${docId}`,
              kind: 'idea',
              title: name,
              resourceId: docId,
            })
          }
        />
      );
    }

    if (tab.kind === 'levelgen') {
      return (
        <LevelGenStudio
          key={tab.id}
          onOpenMapFile={(mapId, name) =>
            openTabInPane({
              id: `levelmap:${mapId}`,
              kind: 'levelmap',
              title: name,
              resourceId: mapId,
            })
          }
        />
      );
    }

    if (tab.kind === 'aichat' && tab.resourceId) {
      return (
        <AiChatPanel
          key={tab.id}
          chatFileId={tab.resourceId}
          fullPage
          pageContext={pageContext}
          onOpenSettings={() => setShowAiSettingsModal(true)}
          onSelectEntity={handleInspect}
        />
      );
    }

    return null;
  };

  const renderPane = (paneIdx: 0 | 1, pane: PaneState) => {
    const currentTab = pane.tabs.find((t) => t.id === pane.activeTabId);
    const isFocused = focusedPane === paneIdx;

    return (
      <div
        key={paneIdx}
        onMouseDown={() => setFocusedPane(paneIdx)}
        style={
          panes[1]
            ? { width: paneIdx === 0 ? `${splitRatio}%` : `${100 - splitRatio}%` }
            : { width: '100%' }
        }
        className="flex flex-col min-w-0 h-full bg-white"
      >
        {/* Tab Strip */}
        <div
          className={`h-9 bg-[#f3f3f3] border-b border-[#d0d7de] flex items-center justify-between shrink-0 ${
            isFocused ? '' : 'opacity-90'
          }`}
        >
          <div className="flex items-center overflow-x-auto h-full flex-1 min-w-0">
            {pane.tabs.map((tab) => {
              const active = pane.activeTabId === tab.id;
              return (
                <div
                  key={tab.id}
                  onClick={() => {
                    setPanes((prev) => {
                      const next: [PaneState, PaneState | null] = [...prev] as [
                        PaneState,
                        PaneState | null,
                      ];
                      if (next[paneIdx]) next[paneIdx] = { ...next[paneIdx]!, activeTabId: tab.id };
                      return next;
                    });
                    setFocusedPane(paneIdx);
                    updatePresence({ activeTabId: tab.id, activeTabTitle: resolveTabTitle(tab) });
                  }}
                  className={`h-full px-3 flex items-center gap-1.5 text-xs border-r border-[#e5e7eb] cursor-pointer shrink-0 max-w-[190px] group ${
                    active
                      ? `bg-white text-[#1f2328] font-semibold border-t-2 ${
                          isFocused ? 'border-t-blue-600' : 'border-t-[#afb8c1]'
                        }`
                      : 'bg-[#eceef1] text-[#57606a] hover:bg-[#f6f8fa]'
                  }`}
                >
                  {getTabIcon(tab.kind)}
                  <span className="truncate">{resolveTabTitle(tab)}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(paneIdx, tab.id);
                    }}
                    className="p-0.5 rounded hover:bg-[#d0d7de]/70 text-[#656d76] opacity-70 group-hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-1 px-2 shrink-0">
            {currentTab && (
              <button
                type="button"
                onClick={() => moveTabToOtherPane(paneIdx, currentTab)}
                className="p-1 rounded hover:bg-[#e5e7eb] text-[#57606a] cursor-pointer"
                title={paneIdx === 0 ? '오른쪽 분할 창으로 열기' : '왼쪽 창으로 이동'}
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
              </button>
            )}
            {paneIdx === 0 && (
              <button
                type="button"
                onClick={handleSplitToggle}
                className={`p-1 rounded cursor-pointer ${
                  panes[1]
                    ? 'bg-blue-100 text-blue-700'
                    : 'hover:bg-[#e5e7eb] text-[#57606a]'
                }`}
                title={panes[1] ? '화면 분할 닫기' : '화면 분할 (Split View)'}
              >
                <Columns2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Tab Body */}
        <div className="flex-1 min-h-0 overflow-hidden">
          <TabErrorBoundary tabKey={currentTab?.id || 'empty'}>
            {renderPaneContent(currentTab)}
          </TabErrorBoundary>
        </div>
      </div>
    );
  };

  const rightPanelOpen = rightPanelMode !== 'none';

  return (
    <div
      className="h-screen flex flex-col bg-[#f8f9fa] text-[#1f2328] overflow-hidden"
      onMouseMove={(e) => {
        if (draggingRightPanel) {
          const newWidth = Math.max(280, Math.min(780, window.innerWidth - e.clientX));
          setRightPanelWidth(newWidth);
          return;
        }
        if (!draggingSplit) return;
        const sidebarWidth = 240;
        const rightWidth = rightPanelOpen ? rightPanelWidth : 0;
        const avail = window.innerWidth - sidebarWidth - rightWidth;
        if (avail > 200) {
          const pct = ((e.clientX - sidebarWidth) / avail) * 100;
          setSplitRatio(Math.max(25, Math.min(75, pct)));
        }
      }}
      onMouseUp={() => {
        if (draggingRightPanel) {
          try {
            localStorage.setItem('wishwalk_right_panel_width', String(rightPanelWidth));
          } catch {
            // ignore
          }
          setDraggingRightPanel(false);
        }
        setDraggingSplit(false);
      }}
    >
      <TopBar
        rightPanelMode={rightPanelMode}
        onToggleInspector={() =>
          setRightPanelMode((m) => (m === 'inspector' ? 'none' : 'inspector'))
        }
        onToggleAiChat={() =>
          setRightPanelMode((m) => (m === 'ai-chat' ? 'none' : 'ai-chat'))
        }
        onOpenHistory={() => setShowHistoryModal(true)}
        onOpenAiSettings={() => setShowAiSettingsModal(true)}
        onOpenLevelGen={() =>
          openTabInPane({
            id: 'levelgen-studio',
            kind: 'levelgen',
            title: '양산 스튜디오',
          })
        }
        onLogout={onLogout}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <SidebarExplorer
          activeTabKind={activeTab?.kind}
          activeResourceId={activeTab?.resourceId}
          onOpenDb={handleOpenDb}
          onOpenFile={handleOpenFile}
        />

        {/* Center Editor Panes (with optional Split View) */}
        <div className="flex-1 flex min-w-0 min-h-0 relative">
          {renderPane(0, panes[0])}
          {panes[1] && (
            <>
              <div
                onMouseDown={() => setDraggingSplit(true)}
                className="w-1.5 bg-[#e5e7eb] hover:bg-blue-400 cursor-col-resize shrink-0 transition-colors"
                title="드래그하여 분할 비율 조절"
              />
              {renderPane(1, panes[1])}
            </>
          )}
        </div>

        {/* Right Panel Resize Handle */}
        {rightPanelOpen && (
          <div
            onMouseDown={() => setDraggingRightPanel(true)}
            className={`w-1.5 shrink-0 cursor-col-resize transition-colors ${
              draggingRightPanel ? 'bg-blue-500' : 'bg-[#e5e7eb] hover:bg-blue-400'
            }`}
            title="드래그하여 우측 패널 너비 조절"
          />
        )}

        {/* Right Panel (Inspector or AI Chat) */}
        {rightPanelMode === 'inspector' && (
          <div
            style={{ width: rightPanelWidth }}
            className="shrink-0 h-full overflow-hidden"
          >
            <EntityInspector
              target={inspectorTarget}
              onClose={() => setRightPanelMode('none')}
              onSelectEntity={handleInspect}
              onOpenRoomEditor={handleOpenRoomEditor}
              onNavigateBacklink={handleNavigateBacklink}
            />
          </div>
        )}

        {rightPanelMode === 'ai-chat' && (
          <div
            style={{ width: rightPanelWidth }}
            className="shrink-0 h-full overflow-hidden"
          >
            <AiChatPanel
              pageContext={pageContext}
              onClose={() => setRightPanelMode('none')}
              onOpenSettings={() => setShowAiSettingsModal(true)}
              onSelectEntity={handleInspect}
              onOpenChatFile={(fileId, name) =>
                openTabInPane({
                  id: `aichat:${fileId}`,
                  kind: 'aichat',
                  title: name,
                  resourceId: fileId,
                })
              }
            />
          </div>
        )}
      </div>

      {showHistoryModal && <HistoryModal onClose={() => setShowHistoryModal(false)} />}
      {showAiSettingsModal && <AiSettingsModal onClose={() => setShowAiSettingsModal(false)} />}
      <GlobalTeamChatWidget onSelectEntity={handleInspect} />
    </div>
  );
};
