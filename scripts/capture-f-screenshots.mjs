import { chromium, devices } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const ARTIFACTS = '/opt/cursor/artifacts';
const BASE = process.env.F_SCREENSHOT_BASE ?? 'http://localhost:4200';
const API = process.env.F_SCREENSHOT_API ?? 'http://localhost:5000';

const STAFF_ID = '6f1c5c2e-1b7a-4c0d-9a11-0b5d2e6a7c31';

async function seedOrders() {
  const payload = (ref, customerId, customerName, email, sku, name, price) => ({
    externalRef: ref,
    customer: { id: customerId, name: customerName, email },
    currency: 'GBP',
    lines: [{ sku, name, quantity: 2, unitPrice: price }],
    notes: 'Seed for screenshot catalog.',
  });
  await fetch(`${API}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Staff-Id': STAFF_ID },
    body: JSON.stringify(
      payload('PO-SCREEN', 'cust-ada', 'Ada North', 'ada.north@example.com', 'SH-40-GRN', 'Green shirt 40', 24.5),
    ),
  });
  await fetch(`${API}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Staff-Id': STAFF_ID },
    body: JSON.stringify(
      payload(
        'PO-COMMENT',
        'cust-ada',
        'Ada North',
        'ada.north@example.com',
        'TSH-M-BLK-COT-001',
        'Black tee M',
        12,
      ),
    ),
  });
}

async function prepContext(browser, width) {
  const context = await browser.newContext({
    viewport: { width, height: width === 375 ? 812 : 900 },
    ...(width === 375 ? devices['iPhone SE'] : {}),
  });
  await context.addInitScript((staffId) => {
    localStorage.setItem('order-intake.staff-id', staffId);
    localStorage.setItem('order-intake.staff-onboarded', '1');
  }, STAFF_ID);
  return context;
}

async function shot(page, name, width, ready) {
  await ready(page);
  await page.waitForTimeout(300);
  const file = path.join(ARTIFACTS, `f-${name}-${width}.png`);
  await page.screenshot({ path: file, fullPage: true });
  console.log('wrote', file);
}

async function suggestOnly(page, name, width, run) {
  const context = await page.context();
  const fresh = await context.newPage();
  await shot(fresh, name, width, run);
  await fresh.close();
}

async function main() {
  await mkdir(ARTIFACTS, { recursive: true });

  const browser = await chromium.launch();
  for (const width of [1440, 375]) {
    const context = await prepContext(browser, width);
    const page = await context.newPage();

    await shot(page, 'empty', width, async (p) => {
      await p.goto(`${BASE}/orders/new`);
      await p.waitForSelector('#customer-search');
    });

    await suggestOnly(page, 'customer-suggest', width, async (p) => {
      await p.goto(`${BASE}/orders/new`);
      await p.fill('#customer-search', 'northwind');
      await p.waitForTimeout(350);
      await p.waitForSelector('.suggest-list li');
    });

    await suggestOnly(page, 'sku-suggest', width, async (p) => {
      await p.goto(`${BASE}/orders/new`);
      await p.fill('#line-0-sku', 'TSH-M');
      await p.waitForTimeout(350);
      await p.waitForSelector('.suggest-list li');
    });

    await shot(page, 'customer-addnew', width, async (p) => {
      await p.goto(`${BASE}/orders/new`);
      await p.getByRole('button', { name: 'Add new customer' }).click();
      await p.waitForSelector('#customer-id');
    });

    await context.close();
  }

  await seedOrders().catch(() => {
    console.warn('seed skipped; is the API running?');
  });

  for (const width of [1440, 375]) {
    const context = await prepContext(browser, width);
    const page = await context.newPage();

    await shot(page, 'email-match', width, async (p) => {
      await p.goto(`${BASE}/orders/new`);
      await p.getByRole('button', { name: 'Add new customer' }).click();
      await p.fill('#customer-email', 'ada.north@example.com');
      await p.waitForSelector('#customer-email-reuse');
    });

    await shot(page, 'lines', width, async (p) => {
      await p.goto(`${BASE}/orders/new`);
      await p.getByRole('button', { name: 'Add line' }).click();
      await p.fill('#line-0-sku', 'SH-40-GRN');
      await p.fill('#line-0-name', 'Green shirt 40');
      await p.fill('#line-0-qty', '2');
      await p.fill('#line-0-price', '24.5');
      await p.fill('#line-1-sku', 'TSH-M-BLK-COT-001');
      await p.fill('#line-1-name', 'Black tee M');
      await p.fill('#line-1-qty', '1');
      await p.fill('#line-1-price', '12');
    });

    await shot(page, 'comment-hint', width, async (p) => {
      await p.goto(`${BASE}/orders/new`);
      await p.getByRole('button', { name: 'Add new customer' }).click();
      await p.fill('#customer-id', 'cust-ada');
      await p.fill('#customer-name', 'Ada North');
      await p.fill('#customer-email', 'ada.north@example.com');
      await p.fill('#externalRef', 'PO-COMMENT');
      await p.waitForSelector('#changeComment-exists-hint');
    });

    await context.close();
  }

  await browser.close();
}

main();