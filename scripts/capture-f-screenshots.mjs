import { chromium, devices } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const ARTIFACTS = '/opt/cursor/artifacts';
const BASE = process.env.F_SCREENSHOT_BASE ?? 'http://localhost:4200';
const API = process.env.F_SCREENSHOT_API ?? 'http://localhost:5000';

const STAFF_ID = '6f1c5c2e-1b7a-4c0d-9a11-0b5d2e6a7c31';
const STAFF_NAME = 'Ada Okonkwo';

async function waitForApiReady() {
  const deadline = Date.now() + 120_000;
  let lastStatus = 'unreachable';
  while (Date.now() < deadline) {
    try {
      const direct = await fetch(`${API}/api/staff`);
      if (direct.ok) {
        return;
      }
      lastStatus = `direct ${direct.status}`;
    } catch {
      lastStatus = 'direct unreachable';
    }
    try {
      const proxied = await fetch(`${BASE}/api/staff`);
      if (proxied.ok) {
        return;
      }
      lastStatus = `proxy ${proxied.status}`;
    } catch {
      lastStatus = 'proxy unreachable';
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`API not ready (${lastStatus})`);
}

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
  await context.addInitScript(
    ({ staffId, onboarded }) => {
      localStorage.setItem('order-intake.staff-id', staffId);
      localStorage.setItem('order-intake.staff-onboarded', onboarded);
    },
    { staffId: STAFF_ID, onboarded: '1' },
  );
  return context;
}

async function ensureAppReady(page) {
  await waitForApiReady();
  await page.goto(`${BASE}/orders/new`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#sales-rep:not([disabled])');
  const banner = page.locator('.shell > .banner-error');
  if (await banner.isVisible()) {
    const text = await banner.textContent();
    throw new Error(`Unexpected shell error banner: ${text?.trim()}`);
  }
  const rep = page.locator('#sales-rep');
  const current = await rep.inputValue();
  if (!current) {
    await rep.selectOption({ label: STAFF_NAME });
  }
  await page.waitForFunction(() => {
    const select = document.querySelector('#sales-rep');
    return select instanceof HTMLSelectElement && select.value !== '';
  });
  const modal = page.locator('.rep-slot--modal');
  if (await modal.isVisible()) {
    throw new Error('Sales rep modal still open');
  }
}

async function shot(page, name, width, ready) {
  await ready(page);
  await page.waitForTimeout(300);
  const banner = page.locator('.shell > .banner-error');
  if (await banner.isVisible()) {
    const text = await banner.textContent();
    throw new Error(`Refusing screenshot ${name}: banner shown (${text?.trim()})`);
  }
  const file = path.join(ARTIFACTS, `f-${name}-${width}.png`);
  await page.screenshot({ path: file, fullPage: true });
  console.log('wrote', file);
}

async function main() {
  await mkdir(ARTIFACTS, { recursive: true });
  await waitForApiReady();

  const browser = await chromium.launch();
  for (const width of [1440, 375]) {
    const context = await prepContext(browser, width);
    const page = await context.newPage();

    await shot(page, 'empty', width, async (p) => {
      await ensureAppReady(p);
      await p.waitForSelector('#customer-search');
    });

    await shot(page, 'customer-suggest', width, async (p) => {
      await ensureAppReady(p);
      await p.fill('#customer-search', 'northwind');
      await p.waitForTimeout(350);
      await p.waitForSelector('.suggest-list li');
    });

    await shot(page, 'sku-suggest', width, async (p) => {
      await ensureAppReady(p);
      await p.fill('#line-0-sku', 'TSH-M');
      await p.waitForTimeout(350);
      await p.waitForSelector('.suggest-list li');
    });

    await shot(page, 'customer-addnew', width, async (p) => {
      await ensureAppReady(p);
      await p.getByRole('button', { name: 'Add new customer' }).click();
      await p.waitForSelector('#customer-id');
    });

    await context.close();
  }

  await seedOrders();

  for (const width of [1440, 375]) {
    const context = await prepContext(browser, width);
    const page = await context.newPage();

    await shot(page, 'email-match', width, async (p) => {
      await ensureAppReady(p);
      await p.getByRole('button', { name: 'Add new customer' }).click();
      await p.fill('#customer-email', 'ada.north@example.com');
      await p.waitForSelector('#customer-email-reuse');
    });

    await shot(page, 'lines', width, async (p) => {
      await ensureAppReady(p);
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
      await ensureAppReady(p);
      await p.getByRole('button', { name: 'Add new customer' }).click();
      await p.fill('#customer-id', 'cust-ada');
      await p.fill('#customer-name', 'Ada North');
      await p.fill('#customer-email', 'ada.north@example.com');
      await p.fill('#externalRef', 'PO-COMMENT');
      await p.waitForSelector('#changeComment-exists-hint');
    });

    if (width === 375) {
      const orders = await fetch(`${API}/api/orders`, {
        headers: { 'X-Staff-Id': STAFF_ID },
      }).then((res) => res.json());
      const orderId = orders[0]?.id;
      if (orderId) {
        const file = path.join(ARTIFACTS, 'detail-375-bottom.png');
        await ensureAppReady(page);
        await page.goto(`${BASE}/orders/${orderId}`, { waitUntil: 'networkidle' });
        await page.evaluate(() => {
          const shell = document.querySelector('.shell');
          if (shell instanceof HTMLElement) {
            shell.scrollTop = shell.scrollHeight;
          }
          window.scrollTo(0, document.body.scrollHeight);
        });
        await page.waitForTimeout(300);
        await page.screenshot({ path: file, fullPage: false });
        console.log('wrote', file);
      }
    }

    await context.close();
  }

  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});