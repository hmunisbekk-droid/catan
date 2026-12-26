// The 101 table as this browser sees it: one socket, the lobby, the game view and the chat.
import { create } from 'zustand';
import { io, type Socket } from 'socket.io-client';
import type { Move, Settings, View } from '@hex/sto';
import { ensureSession, getSession } from '../api';
import { useStore } from '../store';
import { sNow } from './words';

export interface StoRoomInfo {
  code: string;
  hostId: string;
  isPublic: boolean;
  status: 'lobby' | 'playing' | 'finished';
  settings: Settings;
  seats: { id: string; name: string; bot: boolean; ready: boolean; connected: boolean }[];
}

export interface StoChat {
  id: number;
  from: string;
  name: string;
  text: string;
  time: number;
}

interface StoStore {
  socket: Socket | null;
  connected: boolean;
  room: StoRoomInfo | null;
  game: View | null;
  chat: StoChat[];
  notFound: boolean;
  join(code: string): void;
  leave(): void;
  disconnect(): void;
  emit(event: string, payload?: unknown): void;
  act(move: Move): void;
}

const toast = (text: string, kind: 'error' | 'info' = 'error') => useStore.getState().toast(text, kind);

export const useSto = create<StoStore>((set, get) => ({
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
      socket.emit('sto:join', { code });
    });
    socket.on('disconnect', () => set({ connected: false }));
    socket.on('sto:room', (room: StoRoomInfo) => set({ room }));
    socket.on('sto:state', (game: View | null) => set({ game }));
    socket.on('sto:chatHistory', (chat: StoChat[]) => set({ chat }));
    socket.on('sto:chat', (m: StoChat) => set({ chat: [...get().chat.slice(-299), m] }));
    socket.on('sto:notFound', () => set({ notFound: true }));
    socket.on('sto:closed', () => set({ notFound: true }));
    socket.on('sto:kicked', () => toast(sNow().kicked));
    socket.on('sto:error', (e: { message: string }) => toast(sNow().errors[e.message] ?? e.message));
    socket.on('server:restarting', () => toast(sNow().restarting));
    // A login the server forgot: sign in again with the same nickname, and rejoin once.
    socket.on('auth:error', async () => {
      const fresh = await ensureSession();
      if (fresh && fresh.token !== session?.token) get().join(code);
    });
  },

  leave() {
    const s = get().socket;
    // Disconnecting at once can drop the leave on its way, leaving the seat (and lobby) behind.
    s?.timeout(2000).emit('sto:leave', () => s.disconnect());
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
    get().socket?.emit('sto:act', { move });
  },
}));
