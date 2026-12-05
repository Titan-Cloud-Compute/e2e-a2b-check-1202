import { journey } from '../agent-rails/journey-kit/journey.mjs';
export const contract = { name: 'home-page', role: 'visitor', start: '/', ends: [{ kind: 'endsOnPage', path: '/' }], description: 'A visitor opens the home page and sees its title.' };
journey(contract, async ({ page }) => {
  await page.locator('h1').first().waitFor({ state: 'visible' });
});
