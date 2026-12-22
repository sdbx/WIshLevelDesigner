import React, { useRef, useState } from 'react';
import {
  Bot,
  Compass,
  Download,
  FlaskConical,
  History,
  KeyRound,
  LogOut,
  PanelRight,
  Settings,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { InviteModal } from '../InviteModal';

interface TopBarProps {
  rightPanelMode: 'none' | 'inspector' | 'ai-chat';
  onToggleInspector: () => void;
  onToggleAiChat: () => void;
  onOpenHistory: () => void;
  onOpenAiSettings: () => void;
  onOpenLevelGen: () => void;
  onLogout: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  rightPanelMode,
  onToggleInspector,
  onToggleAiChat,
  onOpenHistory,
  onOpenAiSettings,
  onOpenLevelGen,
  onLogout,
}) => {
  const {
    user,
    connectionStatus,
    peers,
    exportWorkspaceJson,
    importWorkspaceJson,
  } = useWorkspace();

  const [showInvites, setShowInvites] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleExport = () => {
    const json = exportWorkspaceJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wishwalk-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (window.confirm('현재 워크스페이스 데이터를 선택한 JSON 파일로 덮어쓸까요?')) {
        importWorkspaceJson(text);
      }
    } catch {
      alert('올바른 WishWalk JSON 파일이 아닙니다.');
    }
    e.target.value = '';
  };

  const uniquePeers = peers.filter(
    (p, idx, arr) =>
      p.user && arr.findIndex((x) => x.user?.userId === p.user?.userId) === idx
  );

  return (
    <>
      <header className="h-11 bg-[#f3f3f3] border-b border-[#d0d7de] px-3 flex items-center justify-between gap-3 shrink-0 select-none">
        <div className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded-md bg-blue-600 text-white flex items-center justify-center">
            <Compass className="w-4 h-4" />
          </div>
          <span className="font-bold text-sm text-[#1f2328] tracking-tight">WishWalk</span>

          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
              connectionStatus === 'connected'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : connectionStatus === 'connecting'
                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                  : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            {connectionStatus === 'connected' ? (
              <Wifi className="w-3 h-3" />
            ) : (
              <WifiOff className="w-3 h-3" />
            )}
            {connectionStatus === 'connected'
              ? '실시간 동기화'
              : connectionStatus === 'connecting'
                ? '연결 중...'
                : '연결 끊김'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Online Collaborators */}
          <div className="hidden sm:flex items-center -space-x-1.5 mr-2">
            {uniquePeers.map((peer) => (
              <div
                key={peer.clientId}
                style={{ backgroundColor: peer.user!.color }}
                title={`${peer.user!.displayName}${
                  peer.activeTabTitle ? ` · ${peer.activeTabTitle}` : ''
                }`}
                className="w-6 h-6 rounded-full border-2 border-white text-white text-[10px] font-bold flex items-center justify-center shadow-xs"
              >
                {peer.user!.displayName.slice(0, 1).toUpperCase()}
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExport}
            className="px-2 py-1 rounded-md bg-white hover:bg-[#eaeef2] border border-[#d0d7de] text-[11px] font-medium text-[#1f2328] flex items-center gap-1 cursor-pointer"
            title="전체 데이터 JSON 내보내기"
          >
            <Download className="w-3.5 h-3.5 text-[#57606a]" />
            <span className="hidden md:inline">JSON 내보내기</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2 py-1 rounded-md bg-white hover:bg-[#eaeef2] border border-[#d0d7de] text-[11px] font-medium text-[#1f2328] flex items-center gap-1 cursor-pointer"
            title="JSON 불러오기"
          >
            <Upload className="w-3.5 h-3.5 text-[#57606a]" />
            <span className="hidden md:inline">불러오기</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={handleImport}
          />

          <button
            type="button"
            onClick={onOpenHistory}
            className="px-2 py-1 rounded-md bg-white hover:bg-[#eaeef2] border border-[#d0d7de] text-[11px] font-medium text-[#1f2328] flex items-center gap-1 cursor-pointer"
            title="수정 히스토리 & 롤백"
          >
            <History className="w-3.5 h-3.5 text-[#57606a]" />
            <span className="hidden md:inline">히스토리</span>
          </button>

          <button
            type="button"
            onClick={onOpenAiSettings}
            className="px-2 py-1 rounded-md bg-white hover:bg-[#eaeef2] border border-[#d0d7de] text-[11px] font-medium text-[#1f2328] flex items-center gap-1 cursor-pointer"
            title="Codex 구독 / AI 설정"
          >
            <Settings className="w-3.5 h-3.5 text-[#57606a]" />
            <span className="hidden lg:inline">AI 설정</span>
          </button>

          <button
            type="button"
            onClick={onOpenLevelGen}
            className="px-2.5 py-1 rounded-md bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer shadow-xs"
            title="레벨디자인 양산 · 세대 진화 스튜디오 열기"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">양산 스튜디오</span>
          </button>

          <button
            type="button"
            onClick={onToggleAiChat}
            className={`px-2 py-1 rounded-md border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
              rightPanelMode === 'ai-chat'
                ? 'bg-blue-600 border-blue-600 text-white'
                : 'bg-blue-50 hover:bg-blue-100 border-blue-200 text-blue-700'
            }`}
            title="AI 챗봇 열기/닫기"
          >
            <Bot className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">AI 챗봇</span>
          </button>

          <button
            type="button"
            onClick={() => setShowInvites(true)}
            className="px-2 py-1 rounded-md bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[11px] font-medium text-amber-800 flex items-center gap-1 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span className="hidden md:inline">초대코드</span>
          </button>

          <button
            type="button"
            onClick={onToggleInspector}
            className={`p-1.5 rounded-md border text-xs cursor-pointer ${
              rightPanelMode === 'inspector'
                ? 'bg-blue-50 border-blue-300 text-blue-700'
                : 'bg-white border-[#d0d7de] text-[#57606a] hover:bg-[#eaeef2]'
            }`}
            title="우측 인스펙터 토글"
          >
            <PanelRight className="w-4 h-4" />
          </button>

          <div className="h-4 w-px bg-[#d0d7de] mx-0.5" />

          <div className="flex items-center gap-1.5 text-xs">
            <span
              style={{ backgroundColor: user.color }}
              className="w-5 h-5 rounded-full text-white text-[10px] font-bold flex items-center justify-center"
            >
              {user.displayName.slice(0, 1).toUpperCase()}
            </span>
            <span className="hidden sm:inline font-medium text-[#1f2328] max-w-[90px] truncate">
              {user.displayName}
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="p-1 rounded hover:bg-[#eaeef2] text-[#656d76] cursor-pointer"
              title="로그아웃"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {showInvites && <InviteModal onClose={() => setShowInvites(false)} />}
    </>
  );
};
