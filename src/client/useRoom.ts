import { useCallback, useEffect, useRef, useState } from "react";

import type { ClientAction, RoomSnapshot, SocketServerMessage } from "../shared/types";
import { ApiError, applyAction as postAction, getSnapshot, roomSocketUrl } from "./api";
import type { AppSession } from "./session";

export type ConnectionStatus = "connecting" | "online" | "offline";

export function useRoom(session: AppSession) {
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const aliveRef = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const next = await getSnapshot(session.code, session.token);
      if (aliveRef.current) {
        setSnapshot((current) => current && current.room.version > next.room.version ? current : next);
        setError(null);
      }
      return next;
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "部屋の状態を取得できませんでした。";
      if (aliveRef.current) setError(message);
      throw caught;
    }
  }, [session.code, session.token]);

  useEffect(() => {
    aliveRef.current = true;
    void refresh().catch(() => undefined);

    const connect = () => {
      if (!aliveRef.current) return;
      setConnectionStatus("connecting");
      const socket = new WebSocket(roomSocketUrl(session.code, session.token));
      socketRef.current = socket;

      socket.addEventListener("open", () => {
        if (socket !== socketRef.current) return;
        reconnectAttemptRef.current = 0;
        setConnectionStatus("online");
      });
      socket.addEventListener("message", (event) => {
        if (socket !== socketRef.current) return;
        try {
          const message = JSON.parse(String(event.data)) as SocketServerMessage;
          if (message.type === "SNAPSHOT") {
            setSnapshot((current) => current && current.room.version > message.snapshot.room.version ? current : message.snapshot);
            setError(null);
          } else if (message.type === "ROOM_UPDATED") {
            void refresh().catch(() => undefined);
          } else if (message.type === "PRESENCE") {
            setSnapshot((current) =>
              current
                ? {
                    ...current,
                    room: {
                      ...current.room,
                      participants: current.room.participants.map((participant) =>
                        participant.id === message.participantId
                          ? { ...participant, connectionState: message.connectionState }
                          : participant,
                      ),
                    },
                  }
                : current,
            );
          } else if (message.type === "ERROR") {
            setError(message.message);
          }
        } catch {
          setError("リアルタイム更新を読み取れませんでした。");
        }
      });
      socket.addEventListener("close", () => {
        if (!aliveRef.current || socket !== socketRef.current) return;
        setConnectionStatus("offline");
        const attempt = reconnectAttemptRef.current + 1;
        reconnectAttemptRef.current = attempt;
        const delay = Math.min(10_000, 750 * 2 ** Math.min(attempt, 4));
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      });
      socket.addEventListener("error", () => { if (socket === socketRef.current) setConnectionStatus("offline"); });
    };

    connect();
    const pingTimer = window.setInterval(() => {
      const socket = socketRef.current;
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "PING", lastEventId: snapshot?.room.latestEvents.at(-1)?.id ?? 0 }));
      }
    }, 20_000);

    return () => {
      aliveRef.current = false;
      window.clearInterval(pingTimer);
      if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
      socketRef.current?.close(1000, "page changed");
      socketRef.current = null;
    };
  }, [refresh, session.code, session.token]);

  const performAction = useCallback(
    async (action: ClientAction) => {
      if (!snapshot) return;
      setBusy(true);
      setError(null);
      try {
        const { event } = await postAction(session.code, session.token, { roomVersion: snapshot.room.version, action });
        const next = await refresh();
        if (action.type === "RUN_DIAGNOSTIC") {
          // The rolling history is shared. Its size and last item cannot identify our request.
          const result = next.room.diagnostics.find((item) => item.id === event?.payload.diagnosticId);
          if (!result) throw new Error("履歴が更新され、実行結果を取得できませんでした。もう一度実行してください。");
          return result;
        }
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 409) await refresh().catch(() => undefined);
        setError(caught instanceof Error ? caught.message : "操作に失敗しました。");
        throw caught;
      } finally {
        setBusy(false);
      }
    },
    [refresh, session.code, session.token, snapshot],
  );

  const act = useCallback(async (action: ClientAction) => { await performAction(action); }, [performAction]);
  return { snapshot, connectionStatus, error, busy, refresh, act, performAction, dismissError: () => setError(null) };
}
