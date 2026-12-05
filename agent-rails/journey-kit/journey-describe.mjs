// What a journey is, in plain words, read from its file for the owner's release check (owner 2026-12-02):
// the contract's description, who it signs in as, where it starts. The steps come from the run (journey-steps.mjs).
import { readJourneyFile } from './journey-file.mjs';

/** { description, role, start, screen } from a journey file's contract; empty strings when it cannot be read. */
export function describeJourney(source) {
  let c = null;
  try { c = readJourneyFile(source).contract; } catch { c = null; }
  const str = (v) => (typeof v === 'string' ? v : '');
  return { description: str(c?.description), role: str(c?.role), start: str(c?.start), screen: c?.screen === 'phone' ? 'phone' : 'desktop' };
}
