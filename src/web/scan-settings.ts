/**
 * The visitor's scan settings: history depth and the code check. Remembered in localStorage
 * (every access in try/catch: private modes and blocked storage throw), and carried in the report
 * address (?depth=deep&code=1) so a shared link reads the same way. The address wins.
 */
import { isScanDepth } from '../engine/depth';
import type { ScanDepth } from '../engine/types';

export interface ScanSettings {
  depth: ScanDepth;
  code: boolean;
}

export const DEFAULT_SETTINGS: ScanSettings = { depth: 'standard', code: false };

export const SETTINGS_STORAGE_KEY = 'merovi:scan-settings';

export function loadSettings(): ScanSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw === null) return DEFAULT_SETTINGS;
    const v = JSON.parse(raw) as Partial<ScanSettings>;
    return { depth: isScanDepth(v.depth) ? v.depth : 'standard', code: v.code === true };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: ScanSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(s));
  } catch {
    // Storage blocked: the choice still applies to this page.
  }
}

/** Settings from an address's query, over `base`. */
export function settingsFromSearch(search: string, base: ScanSettings): ScanSettings {
  const q = new URLSearchParams(search);
  const depth = q.get('depth');
  const code = q.get('code');
  return {
    depth: isScanDepth(depth) ? depth : base.depth,
    code: code === null ? base.code : code === '1',
  };
}

/**
 * "?depth=deep&code=1" ("" for the defaults). Given an address's query, every other parameter in it
 * (the event dates) is kept.
 */
export function settingsQuery(s: ScanSettings, search = ''): string {
  const q = new URLSearchParams(search);
  if (s.depth !== 'standard') q.set('depth', s.depth);
  else q.delete('depth');
  if (s.code) q.set('code', '1');
  else q.delete('code');
  // ":" and "/" are allowed in a query: keep dates and time zones readable.
  const out = q.toString().replace(/%3A/g, ':').replace(/%2F/g, '/');
  return out === '' ? '' : `?${out}`;
}

export function sameSettings(a: ScanSettings, b: ScanSettings): boolean {
  return a.depth === b.depth && a.code === b.code;
}
