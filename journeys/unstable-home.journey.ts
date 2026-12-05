import { journey } from '../agent-rails/journey-kit/journey.mjs';
import { existsSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
// A5.4 U5 / R-NORETRY live test: fails on its FIRST attempt in a run and would pass on a second.
// The attempt counter lives next to this run's report file, so each pre-flight starts at attempt 1.
export const contract = { name: 'unstable-home', role: 'visitor', start: '/', ends: [{ kind: 'endsOnPage', path: '/' }], description: 'Opens the home page; deliberately fails on the first attempt.' };
journey(contract, async ({ page }) => {
  const dir = process.env.PLAYWRIGHT_JSON_OUTPUT_FILE ? path.dirname(process.env.PLAYWRIGHT_JSON_OUTPUT_FILE) : os.tmpdir();
  const counter = path.join(dir, 'unstable-home.attempts');
  const n = (existsSync(counter) ? Number(readFileSync(counter, 'utf8')) : 0) + 1;
  writeFileSync(counter, String(n));
  if (n === 1) throw new Error(`unstable-home attempt ${n}: deliberate first-attempt failure`);
  await page.locator('h1').first().waitFor({ state: 'visible' });
});
