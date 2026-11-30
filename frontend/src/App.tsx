import { useState } from 'react';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { LobbyPage } from './pages/LobbyPage';
import { RoomPage } from './pages/RoomPage';
import type { UserPublic } from './types';

type Screen =
  | { name: 'auth' }
  | { name: 'dashboard' }
  | { name: 'lobby'; roomCode: string }
  | {
      name: 'room';
      roomCode: string;
      stream: MediaStream | null;
      micOn: boolean;
      camOn: boolean;
      passcode?: string;
      selectedMic: string;
      selectedCam: string;
      selectedSpeaker: string;
    };

function getInitialRoomFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('room');
  return code ? code.trim() : null;
}

export function App() {
  const [user, setUser] = useState<UserPublic | null>(() => {
    const saved = localStorage.getItem('novameet_user');
    return saved ? (JSON.parse(saved) as UserPublic) : null;
  });

  const [screen, setScreen] = useState<Screen>(() => {
    const saved = localStorage.getItem('novameet_user');
    const urlRoom = getInitialRoomFromUrl();
    if (!saved) return { name: 'auth' };
    if (urlRoom) return { name: 'lobby', roomCode: urlRoom };
    return { name: 'dashboard' };
  });

  const handleAuthSuccess = (u: UserPublic, token: string) => {
    localStorage.setItem('novameet_user', JSON.stringify(u));
    localStorage.setItem('novameet_token', token);
    setUser(u);
    const urlRoom = getInitialRoomFromUrl();
    setScreen(urlRoom ? { name: 'lobby', roomCode: urlRoom } : { name: 'dashboard' });
  };

  const handleUserUpdated = (u: UserPublic) => {
    localStorage.setItem('novameet_user', JSON.stringify(u));
    setUser(u);
  };

  const handleLogout = () => {
    localStorage.removeItem('novameet_user');
    localStorage.removeItem('novameet_token');
    setUser(null);
    setScreen({ name: 'auth' });
  };

  if (!user || screen.name === 'auth') {
    return <AuthPage onSuccess={handleAuthSuccess} />;
  }

  if (screen.name === 'lobby') {
    return (
      <LobbyPage
        roomCode={screen.roomCode}
        userName={user.full_name}
        avatarColor={user.avatar_color || '#4f46e5'}
        onJoin={(opts) =>
          setScreen({
            name: 'room',
            roomCode: screen.roomCode,
            ...opts,
          })
        }
        onBack={() => {
          window.history.replaceState({}, '', window.location.pathname);
          setScreen({ name: 'dashboard' });
        }}
      />
    );
  }

  if (screen.name === 'room') {
    return (
      <RoomPage
        roomCode={screen.roomCode}
        userId={user.id}
        userName={user.full_name}
        avatarColor={user.avatar_color || '#4f46e5'}
        passcode={screen.passcode}
        localStream={screen.stream}
        initialMicOn={screen.micOn}
        initialCamOn={screen.camOn}
        initialMicId={screen.selectedMic}
        initialCamId={screen.selectedCam}
        initialSpeakerId={screen.selectedSpeaker}
        onStreamReplaced={(nextStream) =>
          setScreen((prev) =>
            prev.name === 'room' ? { ...prev, stream: nextStream } : prev,
          )
        }
        onLeave={(notice) => {
          if (notice) alert(notice);
          window.history.replaceState({}, '', window.location.pathname);
          setScreen({ name: 'dashboard' });
        }}
      />
    );
  }

  return (
    <DashboardPage
      user={user}
      onUserUpdated={handleUserUpdated}
      onEnterLobby={(roomCode) => setScreen({ name: 'lobby', roomCode })}
      onLogout={handleLogout}
    />
  );
}

export default App;
