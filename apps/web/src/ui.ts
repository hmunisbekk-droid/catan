import type { Color, Resource, Terrain } from '@hex/engine';

export const RES_ICON: Record<Resource, string> = { brick: '🧱', lumber: '🪵', wool: '🐑', grain: '🌾', ore: '🪨' };
export const RES_LABEL: Record<Resource, string> = { brick: 'Brick', lumber: 'Lumber', wool: 'Wool', grain: 'Grain', ore: 'Ore' };
export const RES_COLOR: Record<Resource, string> = {
  brick: '#c4643b', lumber: '#2f7a3a', wool: '#9ccf5b', grain: '#e8c547', ore: '#8a8f99',
};

export const TERRAIN: Record<Terrain, { fill: string; icon: string; label: string }> = {
  hills: { fill: '#c97a4a', icon: '🧱', label: 'Hills' },
  forest: { fill: '#3f8a46', icon: '🌲', label: 'Forest' },
  pasture: { fill: '#a6d46a', icon: '🐑', label: 'Pasture' },
  fields: { fill: '#e9d27a', icon: '🌾', label: 'Fields' },
  mountains: { fill: '#9aa0a8', icon: '⛰️', label: 'Mountains' },
  desert: { fill: '#e6d3a3', icon: '🏜️', label: 'Desert' },
  gold: { fill: '#e0a800', icon: '💰', label: 'Gold field' },
  sea: { fill: '#3b7fc4', icon: '', label: 'Sea' },
  fog: { fill: '#b9c3cc', icon: '☁️', label: 'Fog' },
  village: { fill: '#d9b98c', icon: '🛖', label: 'Village' },
};

export const PLAYER_COLOR: Record<Color, { fill: string; stroke: string; text: string }> = {
  red: { fill: '#d63a3a', stroke: '#5c0d0d', text: '#fff' },
  blue: { fill: '#2f6fd6', stroke: '#0c2457', text: '#fff' },
  white: { fill: '#f4f1ea', stroke: '#3a3a3a', text: '#222' },
  orange: { fill: '#f08a24', stroke: '#6a3304', text: '#222' },
};

export const PIPS: Record<number, number> = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };

export const COST_LIST = {
  road: { brick: 1, lumber: 1 },
  ship: { lumber: 1, wool: 1 },
  settlement: { brick: 1, lumber: 1, wool: 1, grain: 1 },
  city: { grain: 2, ore: 3 },
  devCard: { ore: 1, wool: 1, grain: 1 },
} as const;

export const EMOTES = [
  { icon: '🍀', text: 'Good luck!' },
  { icon: '👏', text: 'Nice!' },
  { icon: '🪨', text: 'Anyone have ore?' },
  { icon: '🪵', text: 'Need wood!' },
  { icon: '🙏', text: 'Thanks!' },
  { icon: '🤝', text: 'GG' },
];

/** One-tap reactions, shown large in the chat. */
export const REACTIONS = ['👍', '😂', '😮', '😡', '🎉', '🦹'];
