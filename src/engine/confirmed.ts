import type { Evidence } from './types';

/**
 * Confirmed AI use: a tier A signature or a tier B declaration (disclosures included) on a commit or
 * a pull request. Config files, tier C agents and agent-named branches are never confirmed.
 */
export function isConfirmed(e: Pick<Evidence, 'tier' | 'source'>): boolean {
  return (e.tier === 'A' || e.tier === 'B') && e.source !== 'repo-file';
}
