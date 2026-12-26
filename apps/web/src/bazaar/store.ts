// The Bazaar game as this browser sees it: one socket, the lobby, the game view and the chat.
import { create } from 'zustand';
import { io, type Socket } from 'socket.io-client';
import type { Move, Settings, View } from '@hex/bazaar';
import { ensureSession, getSession } from '../api';
import { useStore } from '../store';
import { bNow } from './words';

export interface BazaarRoomInfo {
  code: string;
  hostId: string;
  isPublic: boolean;
  status: 'lobby' | 'playing' | 'finished';
  settings: Settings;
  seats: { id: string; name: string; bot: boolean; ready: boolean; connected: boolean }[];
}

export interface BazaarChat {
  id: number;
  from: string;
  name: string;
  text: string;
  time: number;
}

interface BazaarStore {
  socket: Socket | null;
  connected: boolean;
  room: BazaarRoomInfo | null;
  game: View | null;
  chat: BazaarChat[];
  notFound: boolean;
  join(code: string): void;
  leave(): void;
  disconnect(): void;
  emit(event: string, payload?: unknown): void;
  act(move: Move): void;
}

const toast = (text: string, kind: 'error' | 'info' = 'error') => useStore.getState().toast(text, kind);

export const useBazaar = create<BazaarStore>((set, get) => ({
  socket: null,
  connected: false,
  room: null,
  game: null,
  chat: [],
  notFound: false,

  join(code) {
    get().socket?.disconnect();
    const session = getSession();
    const socket = io({ auth: { token: session?.token } });
    set({ socket, room: null, game: null, chat: [], notFound: false });
    socket.on('connect', () => {
      set({ connected: true });
      socket.emit('bz:join', { code });
    });
    socket.on('disconnect', () => set({ connected: false }));
    socket.on('bz:room', (room: BazaarRoomInfo) => set({ room }));
    socket.on('bz:state', (game: View | null) => set({ game }));
    socket.on('bz:chatHistory', (chat: BazaarChat[]) => set({ chat }));
    socket.on('bz:chat', (m: BazaarChat) => set({ chat: [...get().chat.slice(-299), m] }));
    socket.on('bz:notFound', () => set({ notFound: true }));
    socket.on('bz:closed', () => set({ notFound: true }));
    socket.on('bz:kicked', () => toast(bNow().kicked));
    socket.on('bz:error', (e: { message: string }) => toast(bNow().errors[e.message] ?? e.message));
    socket.on('server:restarting', () => toast(bNow().restarting));
    // A login the server forgot: sign in again with the same nickname, and rejoin once.
    socket.on('auth:error', async () => {
      const fresh = await ensureSession();
      if (fresh && fresh.token !== session?.token) get().join(code);
    });
  },

  leave() {
    const s = get().socket;
    // Disconnecting at once can drop the leave on its way, leaving the seat (and lobby) behind.
    s?.timeout(2000).emit('bz:leave', () => s.disconnect());
    set({ socket: null, room: null, game: null, chat: [] });
  },

  disconnect() {
    get().socket?.disconnect();
    set({ socket: null });
  },

  emit(event, payload) {
    get().socket?.emit(event, payload);
  },

  act(move) {
    get().socket?.emit('bz:act', { move });
  },
}));
