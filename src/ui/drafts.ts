/**
 * Lightweight auto-saved comment drafts in page localStorage (capped at 30 most recent).
 * Never throws when storage is unavailable or blocked.
 */

const STORAGE_KEY = 'margin:drafts';
const MAX_DRAFTS = 30;

type DraftEntry = { text: string; updatedAt: number };
type DraftMap = Record<string, DraftEntry>;

const readAll = (): DraftMap => {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: DraftMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (v && typeof v === 'object' && typeof (v as DraftEntry).text === 'string' && typeof (v as DraftEntry).updatedAt === 'number') {
        out[k] = { text: (v as DraftEntry).text, updatedAt: (v as DraftEntry).updatedAt };
      }
    }
    return out;
  } catch {
    return {};
  }
};

const writeAll = (map: DraftMap): void => {
  try {
    const entries = Object.entries(map);
    if (entries.length === 0) {
      globalThis.localStorage?.removeItem(STORAGE_KEY);
      return;
    }
    entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries.slice(0, MAX_DRAFTS))));
  } catch {
    // Ignore quota / privacy-mode errors cleanly.
  }
};

export const loadDraft = (key: string): string => readAll()[key]?.text ?? '';

export const saveDraft = (key: string, text: string, now = Date.now()): void => {
  const map = readAll();
  if (!text.trim()) {
    if (key in map) {
      delete map[key];
      writeAll(map);
    }
    return;
  }
  map[key] = { text, updatedAt: now };
  writeAll(map);
};

export const clearDraft = (key: string): void => {
  const map = readAll();
  if (!(key in map)) return;
  delete map[key];
  writeAll(map);
};
