// The Mafia room as this browser sees it: one socket, the lobby, the game view and the chat.
import { create } from 'zustand';
import { io, type Socket } from 'socket.io-client';
import type { Move, Settings, View } from '@hex/mafia';
import { ensureSession, getSession } from '../api';
import { useStore } from '../store';
import { mNow } from './words';

export interface MafiaRoomInfo {
  code: string;
  hostId: string;
  isPublic: boolean;
  status: 'lobby' | 'playing' | 'finished';
  settings: Settings;
  callUrl: string;
  chatOn: boolean;
  seats: { id: string; name: string; ready: boolean; connected: boolean }[];
}

export type Channel = 'town' | 'mafia' | 'dead';

export interface MafiaChat {
  id: number;
  from: string;
  name: string;
  text: string;
  time: number;
  channel: Channel;
}

interface MafiaStore {
  socket: Socket | null;
  connected: boolean;
  room: MafiaRoomInfo | null;
  game: View | null;
  chat: MafiaChat[];
  notFound: boolean;
  join(code: string): void;
  leave(): void;
  disconnect(): void;
  emit(event: string, payload?: unknown): void;
  act(move: Move): void;
}

const toast = (text: string, kind: 'error' | 'info' = 'error') => useStore.getState().toast(text, kind);

export const useMafia = create<MafiaStore>((set, get) => ({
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
      socket.emit('mafia:join', { code });
    });
    socket.on('disconnect', () => set({ connected: false }));
    socket.on('mafia:room', (room: MafiaRoomInfo) => set({ room }));
    socket.on('mafia:state', (game: View | null) => set({ game }));
    socket.on('mafia:chatHistory', (chat: MafiaChat[]) => set({ chat }));
    socket.on('mafia:chat', (m: MafiaChat) => set({ chat: [...get().chat.slice(-299), m] }));
    socket.on('mafia:notFound', () => set({ notFound: true }));
    socket.on('mafia:closed', () => set({ notFound: true }));
    socket.on('mafia:kicked', () => toast(mNow().kicked));
    socket.on('mafia:error', (e: { message: string }) => toast(mNow().errors[e.message] ?? e.message));
    socket.on('server:restarting', () => toast(mNow().restarting));
    // A login the server forgot: sign in again with the same nickname, and rejoin once.
    socket.on('auth:error', async () => {
      const fresh = await ensureSession();
      if (fresh && fresh.token !== session?.token) get().join(code);
    });
  },

  leave() {
    const s = get().socket;
    // Disconnecting at once can drop the leave on its way, leaving the seat (and lobby) behind.
    s?.timeout(2000).emit('mafia:leave', () => s.disconnect());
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
    get().socket?.emit('mafia:act', { move });
  },
}));
