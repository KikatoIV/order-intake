import { chromium, devices } from 'playwright';
import AxeBuilder from '@axe-core/playwright';

const BASE = process.env.F_SCREENSHOT_BASE ?? 'http://localhost:4200';
const STAFF_ID = '6f1c5c2e-1b7a-4c0d-9a11-0b5d2e6a7c31';

async function scan(width) {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width, height: width === 375 ? 812 : 900 },
    ...(width === 375 ? devices['iPhone SE'] : {}),
  });
  await context.addInitScript(
    ({ staffId, onboarded }) => {
      localStorage.setItem('order-intake.staff-id', staffId);
      localStorage.setItem('order-intake.staff-onboarded', onboarded);
    },
    { staffId: STAFF_ID, onboarded: '1' },
  );
  const page = await context.newPage();
  await page.goto(`${BASE}/orders/new`, { waitUntil: 'networkidle' });
  const results = await new AxeBuilder({ page })
    .withRules(['aria-allowed-attr'])
    .analyze();
  await browser.close();
  const violations = results.violations.filter((v) => v.id === 'aria-allowed-attr');
  if (violations.length > 0) {
    console.error(JSON.stringify(violations, null, 2));
    process.exit(1);
  }
  console.log(`axe aria-allowed-attr: clean at ${width}`);
}

for (const width of [1440, 375]) {
  await scan(width);
}