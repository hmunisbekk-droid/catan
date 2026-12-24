import { create } from 'zustand';
import { io, type Socket } from 'socket.io-client';
import type { Action, Color, GameSettings, GameView } from '@hex/engine';
import { ensureSession, getSession } from './api';
import { initialLang, saveLang, type Lang } from './i18n/lang';
import { message, tNow } from './i18n';

export interface SeatInfo {
  id: string;
  name: string;
  color: Color;
  ready: boolean;
  connected: boolean;
  bot?: boolean;
  botLevel?: 'easy' | 'normal' | 'hard';
}

export interface RoomInfo {
  code: string;
  hostId: string;
  settings: GameSettings;
  isPublic: boolean;
  status: 'lobby' | 'playing' | 'finished';
  seats: SeatInfo[];
  deadline: number | null;
  vote: VoteInfo | null;
}

export interface VoteInfo {
  target: string;
  startedAt: number;
  endsAt: number;
  holdMs: number;
  votes: Record<string, 'wait' | 'end'>;
}

export interface ChatMessage {
  id: number;
  from: string;
  name: string;
  text: string;
  time: number;
  emote?: boolean;
}

interface Toast {
  id: number;
  text: string;
  kind: 'error' | 'info';
}

interface Store {
  socket: Socket | null;
  connected: boolean;
  room: RoomInfo | null;
  game: GameView | null;
  chat: ChatMessage[];
  toasts: Toast[];
  notFound: boolean;
  muted: string[];
  soundOn: boolean;
  reduceMotion: boolean;
  lang: Lang;
  setLang: (l: Lang) => void;
  /** Draw the board in 3D (the flat board stays available in settings). */
  board3d: boolean;
  confirmBox: { text: string; resolve: (ok: boolean) => void } | null;
  ask(text: string): Promise<boolean>;
  join(code: string, spectate?: boolean): void;
  leave(): void;
  emit(event: string, payload?: unknown): void;
  act(action: Action): void;
  toast(text: string, kind?: Toast['kind']): void;
  toggleMute(id: string): void;
  setSound(on: boolean): void;
  setReduceMotion(on: boolean): void;
  setBoard3d(on: boolean): void;
}

let toastId = 0;

const pref = (k: string, d: boolean) => {
  const v = localStorage.getItem(k);
  return v === null ? d : v === '1';
};

export const useStore = create<Store>((set, get) => ({
  socket: null,
  connected: false,
  room: null,
  game: null,
  chat: [],
  toasts: [],
  notFound: false,
  muted: [],
  soundOn: pref('hex-sound', !/Mobi|Android/i.test(navigator.userAgent)),
  reduceMotion: pref('hex-reduce-motion', matchMedia('(prefers-reduced-motion: reduce)').matches),
  // The flat board is the default; the 3D board is an option in settings.
  board3d: pref('hex-board-3d', false) && hasWebGL(),
  confirmBox: null,
  lang: initialLang(),
  setLang(l) {
    saveLang(l);
    set({ lang: l });
  },

  ask(text) {
    return new Promise((resolve) =>
      set({
        confirmBox: {
          text,
          resolve: (ok) => {
            set({ confirmBox: null });
            resolve(ok);
          },
        },
      }),
    );
  },

  join(code, spectate) {
    get().socket?.disconnect();
    const session = getSession();
    const socket = io({ auth: { token: session?.token } });
    set({ socket, room: null, game: null, chat: [], notFound: false });
    socket.on('connect', () => {
      set({ connected: true });
      // (Re)join on every connect, so a dropped connection resumes the same seat.
      socket.emit('room:join', { code, spectate });
    });
    socket.on('disconnect', () => set({ connected: false }));
    socket.on('room:state', (room: RoomInfo) => set({ room, ...(room.status === 'lobby' ? { game: null } : {}) }));
    socket.on('game:state', (game: GameView) => set({ game }));
    socket.on('room:notFound', () => set({ notFound: true }));
    socket.on('room:kicked', () => get().toast(tNow().toasts.kicked, 'error'));
    socket.on('room:closed', () => get().toast(tNow().toasts.closed, 'error'));
    socket.on('server:restarting', (p?: { kept?: boolean }) =>
      p?.kept ? get().toast(tNow().toasts.restartingKept) : get().toast(tNow().toasts.restarting, 'error'),
    );
    socket.on('chat:history', (chat: ChatMessage[]) => set({ chat }));
    socket.on('chat:message', (m: ChatMessage) => set({ chat: [...get().chat.slice(-199), m] }));
    socket.on('game:error', (e: { code: string; message: string }) => get().toast(message(e.message), 'error'));
    // The server forgot this login (it restarted): sign in again with the same nickname and
    // rejoin once. A second rejection means something else is wrong, so say so.
    socket.on('auth:error', async () => {
      const before = session?.token;
      const fresh = await ensureSession();
      if (fresh && fresh.token !== before) get().join(code, spectate);
      else get().toast(tNow().toasts.expired, 'error');
    });
  },

  leave() {
    const s = get().socket;
    // Disconnecting at once can drop the leave on its way, leaving the seat (and lobby) behind.
    s?.timeout(2000).emit('room:leave', () => s.disconnect());
    set({ socket: null, room: null, game: null, chat: [] });
  },

  emit(event, payload) {
    get().socket?.emit(event, payload);
  },

  act(action) {
    const { socket, game } = get();
    if (!socket || !game) return;
    socket.emit('game:action', { version: game.version, action });
  },

  toast(text, kind = 'info') {
    const id = ++toastId;
    set({ toasts: [...get().toasts, { id, text, kind }] });
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), 4000);
  },

  toggleMute(id) {
    const m = get().muted;
    set({ muted: m.includes(id) ? m.filter((x) => x !== id) : [...m, id] });
  },
  setSound(on) {
    localStorage.setItem('hex-sound', on ? '1' : '0');
    set({ soundOn: on });
  },
  setReduceMotion(on) {
    localStorage.setItem('hex-reduce-motion', on ? '1' : '0');
    document.documentElement.classList.toggle('reduce-motion', on);
    set({ reduceMotion: on });
  },
  setBoard3d(on) {
    localStorage.setItem('hex-board-3d', on ? '1' : '0');
    set({ board3d: on });
  },
}));

function hasWebGL() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

document.documentElement.classList.toggle('reduce-motion', useStore.getState().reduceMotion);
document.documentElement.lang = useStore.getState().lang;
