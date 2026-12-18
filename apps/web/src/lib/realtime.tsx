'use client';

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Presence, Socket } from 'phoenix';

import { client, unwrap } from './api';
import { PREVIEW } from './host';
import { useMe } from './session';

export type PresenceStatus = 'online' | 'away' | 'busy' | 'offline';

const CHAT_URL = process.env.NEXT_PUBLIC_CHAT_URL ?? 'ws://localhost:4000/socket/member';
const RealtimeContext = createContext<Map<string, PresenceStatus>>(new Map());

/** A domain event relayed from the API's outbox (type, e.g. notification.created, and a small payload). */
export type RealtimeEvent = { id: string; type: string; occurredAt: string; payload: Record<string, unknown> };
type Listener = (event: RealtimeEvent) => void;
const EventsContext = createContext<Set<Listener>>(new Set());
const SocketContext = createContext<Socket | null>(null);

/**
 * Connects to the chat gateway with a one-minute token from the API (fetched again before every
 * reconnect) and keeps who's-online for the current workspace. Live chat arrives in Phase 3.
 */
export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const me = useMe();
  const [online, setOnline] = useState<Map<string, PresenceStatus>>(new Map());
  const listeners = useRef(new Set<Listener>()).current;
  const [connected, setConnected] = useState<Socket | null>(null);

  useEffect(() => {
    if (PREVIEW) return;
    let token = '';
    let cancelled = false;
    const socket = new Socket(CHAT_URL, { params: () => ({ token }) });
    const refreshToken = async () => {
      try {
        token = (await unwrap(client.POST('/api/v1/realtime/token'))).token;
      } catch {
        token = '';
      }
    };
    socket.onError(() => void refreshToken());

    void refreshToken().then(() => {
      if (cancelled) return;
      socket.connect();
      setConnected(socket);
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
      channel.on('event', (event: RealtimeEvent) => listeners.forEach((l) => l(event)));
      channel.join();
    });

    return () => {
      cancelled = true;
      setConnected(null);
      socket.disconnect();
    };
  }, [me.tenant.id, listeners]);

  return (
    <SocketContext.Provider value={connected}>
      <EventsContext.Provider value={listeners}>
        <RealtimeContext.Provider value={online}>{children}</RealtimeContext.Provider>
      </EventsContext.Provider>
    </SocketContext.Provider>
  );
}

/** online | away | busy for people connected now, offline otherwise. */
export function usePresence(membershipId: string): PresenceStatus {
  return useContext(RealtimeContext).get(membershipId) ?? 'offline';
}

export function useOnlineCount(): number {
  return useContext(RealtimeContext).size;
}

/** Calls the handler for every live event in this workspace while the component is mounted. */
export function useRealtimeEvent(handler: Listener) {
  const listeners = useContext(EventsContext);
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const l: Listener = (e) => latest.current(e);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, [listeners]);
}

/** The workspace's gateway socket once connected (null in preview mode or while connecting). */
export function useRealtimeSocket(): Socket | null {
  return useContext(SocketContext);
}
