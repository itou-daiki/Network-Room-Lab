import { localRooms, tabRooms } from "./roomStorage";
import { useState } from "react";

import { HomePage } from "./components/HomePage";
import { RoomPage } from "./components/RoomPage";
import { clearSession, readSession, saveSession, type AppSession } from "./session";

export function App() {
  const [session, setSession] = useState<AppSession | null>(() => readSession());

  const enterRoom = (next: AppSession) => {
    saveSession(next);
    setSession(next);
  };

  const leaveRoom = (lastActivity?: string) => {
    clearSession(lastActivity);
    setSession(null);
  };

  return <>
    {(localRooms.temporary || tabRooms.temporary) && <p role="status">この端末では再読み込み後に部屋へ戻れないことがあります。授業中はこのタブを開いたままにしてください。</p>}
    {session ? (
    <RoomPage session={session} onLeave={leaveRoom} />
  ) : (
    <HomePage onEnterRoom={enterRoom} />
  )}
  </>;
}
