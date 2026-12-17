'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { Presence, Socket } from 'phoenix';

import { api } from './api';
import { PREVIEW } from './host';
import { useMe } from './session';

export type PresenceStatus = 'online' | 'away' | 'busy' | 'offline';

const CHAT_URL = process.env.NEXT_PUBLIC_CHAT_URL ?? 'ws://localhost:4000/socket/member';
const RealtimeContext = createContext<Map<string, PresenceStatus>>(new Map());

/**
 * Connects to the chat gateway with a one-minute token from the API (fetched again before every
 * reconnect) and keeps who's-online for the current workspace. Live chat arrives in Phase 3.
 */
export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const me = useMe();
  const [online, setOnline] = useState<Map<string, PresenceStatus>>(new Map());

  useEffect(() => {
    if (PREVIEW) return;
    let token = '';
    let cancelled = false;
    const socket = new Socket(CHAT_URL, { params: () => ({ token }) });
    const refreshToken = async () => {
      try {
        token = (await api<{ token: string }>('/realtime/token', { method: 'POST' })).token;
      } catch {
        token = '';
      }
    };
    socket.onError(() => void refreshToken());

    void refreshToken().then(() => {
      if (cancelled) return;
      socket.connect();
      const channel = socket.channel(`tenant:${me.tenant.id}`);
      const presence = new Presence(channel);
      presence.onSync(() => {
        const next = new Map<string, PresenceStatus>();
        presence.list((id, { metas }) => {
          const status = (metas[0] as { status?: PresenceStatus } | undefined)?.status ?? 'online';
          next.set(id, status);
        });
        setOnline(next);
      });
      channel.join();
    });

    return () => {
      cancelled = true;
      socket.disconnect();
    };
  }, [me.tenant.id]);

  return <RealtimeContext.Provider value={online}>{children}</RealtimeContext.Provider>;
}

/** online | away | busy for people connected now, offline otherwise. */
export function usePresence(membershipId: string): PresenceStatus {
  return useContext(RealtimeContext).get(membershipId) ?? 'offline';
}

export function useOnlineCount(): number {
  return useContext(RealtimeContext).size;
}
