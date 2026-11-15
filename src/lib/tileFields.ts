import { useSyncExternalStore } from 'react';

/** The optional extras on a recipe tile (R-036). Photo and title are always there. */
export type TileField = 'rating' | 'total' | 'author' | 'favorite';

export const TILE_FIELDS: readonly TileField[] = ['rating', 'total', 'author', 'favorite'];

const STORAGE_KEY = 'smaakmaker.tileFields';

/** Saved text to a list; anything missing, invalid or unreadable counts as "none". Unknown values and duplicates drop out. */
export function parseTileFields(raw: string | null): TileField[] {
  if (raw === null) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const valid = value.filter((v): v is TileField => typeof v === 'string' && (TILE_FIELDS as readonly string[]).includes(v));
    return [...new Set(valid)];
  } catch {
    return [];
  }
}

// Read lazily on first get; kept on the device only (a display preference, like language and °C/°F).
let current: TileField[] | null = null;
const listeners = new Set<() => void>();

function load(): TileField[] {
  try {
    return parseTileFields(typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

export function getTileFields(): TileField[] {
  current ??= load();
  return current;
}

export function setTileFields(fields: TileField[]): void {
  current = [...new Set(fields)];
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Not saved, but the choice still works until the next reload.
  }
  listeners.forEach((listener) => listener());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useTileFields = (): TileField[] => useSyncExternalStore(subscribe, getTileFields);
