import React, { useEffect, useState } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { Workbench } from './components/layout/Workbench';
import { WorkspaceProvider } from './context/WorkspaceContext';
import { fetchCurrentUser, getStoredToken, logoutUser } from './lib/api';
import type { AuthUser } from './types/workspace';

export const App: React.FC = () => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(getStoredToken());
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    fetchCurrentUser()
      .then((res) => {
        if (res?.user) {
          setUser(res.user);
          if (res.token) setToken(res.token);
        }
      })
      .finally(() => setChecking(false));
  }, []);

  if (checking) {
    return (
      <div className="min-h-screen bg-[#f8f9fa] flex items-center justify-center text-sm text-[#656d76]">
        워크스페이스 불러오는 중...
      </div>
    );
  }

  if (!user || !token) {
    return (
      <AuthScreen
        onAuthenticated={(authUser, jwtToken) => {
          setUser(authUser);
          setToken(jwtToken);
        }}
      />
    );
  }

  return (
    <WorkspaceProvider user={user} token={token}>
      <Workbench
        onLogout={async () => {
          await logoutUser();
          setUser(null);
          setToken(null);
        }}
      />
    </WorkspaceProvider>
  );
};

export default App;
