import { chromium, devices } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const ARTIFACTS = '/opt/cursor/artifacts';
const BASE = process.env.F_SCREENSHOT_BASE ?? 'http://localhost:4200';
const API = process.env.F_SCREENSHOT_API ?? 'http://localhost:5000';

const STAFF_ID = '6f1c5c2e-1b7a-4c0d-9a11-0b5d2e6a7c31';
const STAFF_NAME = 'Ada Okonkwo';
const PAUSE_MS = 3200;

async function pause(ms = PAUSE_MS) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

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
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error(`API not ready (${lastStatus})`);
}

async function assertNoBanners(page, label) {
  const banners = page.locator('.banner-error');
  const count = await banners.count();
  for (let i = 0; i < count; i++) {
    const item = banners.nth(i);
    if (await item.isVisible()) {
      const text = await item.textContent();
      throw new Error(`${label}: error banner shown (${text?.trim()})`);
    }
  }
}

async function selectRep(page) {
  const rep = page.locator('#sales-rep');
  await rep.waitFor({ state: 'visible' });
  const disabled = await rep.isDisabled();
  if (disabled) {
    await page.waitForSelector('#sales-rep:not([disabled])', { timeout: 30_000 });
  }
  const current = await rep.inputValue();
  if (!current) {
    await rep.selectOption({ label: STAFF_NAME });
  }
  await page.waitForFunction(() => {
    const select = document.querySelector('#sales-rep');
    return select instanceof HTMLSelectElement && select.value !== '';
  });
  if (await page.locator('.rep-slot--modal').isVisible()) {
    throw new Error('Sales rep modal still open');
  }
}

async function ensureAppReady(page) {
  await page.goto(`${BASE}/orders/new`, { waitUntil: 'load' });
  await selectRep(page);
  await assertNoBanners(page, 'ensureAppReady');
}

async function seedScreenshotData() {
  const headers = { 'Content-Type': 'application/json', 'X-Staff-Id': STAFF_ID };
  const detailBody = {
    externalRef: 'PO-DETAIL-LINES',
    customer: { id: 'cust-detail', name: 'Detail Demo Co', email: 'detail@example.com' },
    currency: 'GBP',
    notes: 'Three lines for detail screenshot.',
    lines: [
      { sku: 'SH-40-GRN', name: 'Green shirt size 40', quantity: 2, unitPrice: 24.5 },
      { sku: 'TSH-M-BLK-COT-001', name: 'Black cotton tee M', quantity: 1, unitPrice: 12 },
      { sku: 'CAP-ADJ-GRN-OS', name: 'Green adjustable cap OS', quantity: 3, unitPrice: 18.5 },
    ],
  };
  const detailRes = await fetch(`${API}/api/orders`, {
    method: 'POST',
    headers,
    body: JSON.stringify(detailBody),
  });
  if (!detailRes.ok) {
    throw new Error(`detail seed failed: ${detailRes.status}`);
  }
  const detail = await detailRes.json();
  await pause(1500);
  const commentRes = await fetch(`${API}/api/orders`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      externalRef: 'PO-COMMENT',
      customer: { id: 'cust-ada', name: 'Ada North', email: 'ada.north@example.com' },
      currency: 'GBP',
      lines: [{ sku: 'WIDGET-A', name: 'Widget Alpha', quantity: 1, unitPrice: 10 }],
    }),
  });
  if (!commentRes.ok) {
    throw new Error(`comment seed failed: ${commentRes.status}`);
  }
  await pause(1500);
  return detail.order.id;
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

async function shot(page, name, width, ready) {
  await ready(page);
  await pause(800);
  await assertNoBanners(page, `f-${name}-${width}`);
  const file = path.join(ARTIFACTS, `f-${name}-${width}.png`);
  await page.screenshot({ path: file, fullPage: true });
  console.log('wrote', file);
  await pause();
}

const FAB_CLEARANCE_PX = 16;

async function waitForScrollSettle(page) {
  await page.evaluate(async () => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    let lastY = -1;
    for (let i = 0; i < 40; i++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const y = window.scrollY;
      const maxY = document.documentElement.scrollHeight - window.innerHeight;
      if (Math.abs(y - lastY) < 0.5 && (maxY <= 0 || y >= maxY - 1)) {
        return;
      }
      lastY = y;
    }
  });
  await pause(400);
}

async function assertDetailBottomAboveFab(page) {
  const result = await page.evaluate((gap) => {
    const fabEl = document.querySelector('.fab-create');
    const main = document.querySelector('#content');
    if (!(fabEl instanceof HTMLElement && main instanceof HTMLElement)) {
      return { ok: false, reason: 'missing fab or #content' };
    }
    const blocks = main.querySelectorAll(
      'p.back, .page-head, .actions, section.panel, section.section, form.comment-form',
    );
    let lastEl = null;
    let docBottom = -Infinity;
    for (const el of blocks) {
      if (!(el instanceof HTMLElement)) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0 || rect.width <= 0) {
        continue;
      }
      const bottom = rect.bottom + window.scrollY;
      if (bottom > docBottom) {
        docBottom = bottom;
        lastEl = el;
      }
    }
    if (!lastEl) {
      return { ok: false, reason: 'no page content blocks found' };
    }
    const lastRect = lastEl.getBoundingClientRect();
    const fabRect = fabEl.getBoundingClientRect();
    const limit = fabRect.top - gap;
    const ok = lastRect.bottom <= limit + 0.5;
    return {
      ok,
      lastTag: lastEl.tagName,
      lastClass: lastEl.className,
      lastBottom: lastRect.bottom,
      fabTop: fabRect.top,
      limit,
      gap,
    };
  }, FAB_CLEARANCE_PX);
  if (!result.ok) {
    throw new Error(`detail-375-bottom FAB clearance: ${JSON.stringify(result)}`);
  }
  console.log('detail-375-bottom FAB clearance:', result);
  return result;
}

async function assertCustomerMetaVisible(page) {
  const nameDd = page.locator('.detail-meta-row .meta dd').first();
  const emailDd = page.locator('.detail-meta-row .meta dd').nth(1);
  await nameDd.waitFor({ state: 'visible' });
  const name = (await nameDd.textContent())?.trim() ?? '';
  const email = (await emailDd.textContent())?.trim() ?? '';
  if (name !== 'Detail Demo Co') {
    throw new Error(`detail customer name expected full text, saw "${name}"`);
  }
  if (email !== 'detail@example.com') {
    throw new Error(`detail customer email expected full text, saw "${email}"`);
  }
}

async function captureDetailShots(browser, orderId) {
  await pause(5000);

  const context375 = await prepContext(browser, 375);
  const page375 = await context375.newPage();
  await page375.goto(`${BASE}/orders/${orderId}`, { waitUntil: 'load' });
  await selectRep(page375);
  await assertNoBanners(page375, 'detail shots (after load)');
  await page375.waitForSelector('table.data-table tbody tr', { timeout: 20_000 });
  const lineCount = await page375.locator('table.data-table tbody tr').count();
  if (lineCount < 3) {
    throw new Error(`detail page expected at least 3 lines, saw ${lineCount}`);
  }
  await page375.waitForSelector('.detail-meta-row .meta');
  const customerPanel = page375.locator('.detail-meta-row section.panel').first();
  await customerPanel.scrollIntoViewIfNeeded();
  await pause(500);
  await assertCustomerMetaVisible(page375);
  await assertNoBanners(page375, 'detail-375-top (before capture)');
  const topFile = path.join(ARTIFACTS, 'detail-375-top.png');
  await page375.screenshot({ path: topFile, fullPage: false });
  console.log('wrote', topFile);

  await page375.waitForSelector('form.comment-form');
  await page375.locator('.fab-create').waitFor({ state: 'visible' });
  await waitForScrollSettle(page375);
  const clearance = await assertDetailBottomAboveFab(page375);
  await pause(500);
  await assertNoBanners(page375, 'detail-375-bottom (before capture)');
  const viewportFile = path.join(ARTIFACTS, 'detail-375-bottom.png');
  await page375.screenshot({ path: viewportFile, fullPage: false });
  console.log('wrote', viewportFile);
  const fullFile = path.join(ARTIFACTS, 'detail-375-bottom-full.png');
  await page375.screenshot({ path: fullFile, fullPage: true });
  console.log('wrote', fullFile);
  await context375.close();

  await pause();
  const context1440 = await prepContext(browser, 1440);
  const page1440 = await context1440.newPage();
  await page1440.goto(`${BASE}/orders/${orderId}`, { waitUntil: 'load' });
  await selectRep(page1440);
  await assertNoBanners(page1440, 'detail-1440 (after load)');
  await page1440.waitForSelector('table.data-table tbody tr', { timeout: 20_000 });
  await assertCustomerMetaVisible(page1440);
  await pause(500);
  await assertNoBanners(page1440, 'detail-1440 (before capture)');
  const detail1440File = path.join(ARTIFACTS, 'detail-1440.png');
  await page1440.screenshot({ path: detail1440File, fullPage: true });
  console.log('wrote', detail1440File);
  await context1440.close();

  return clearance;
}

async function main() {
  await mkdir(ARTIFACTS, { recursive: true });
  await waitForApiReady();
  await pause(2000);

  if (process.env.SCREENSHOT_DETAIL_ONLY === '1') {
    const browser = await chromium.launch();
    const orderId = process.env.DETAIL_ORDER_ID ?? (await seedScreenshotData());
    await captureDetailShots(browser, orderId);
    await browser.close();
    return;
  }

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
      await p.waitForTimeout(400);
      await p.waitForSelector('.suggest-list li');
    });

    await shot(page, 'sku-suggest', width, async (p) => {
      await ensureAppReady(p);
      await p.fill('#line-0-sku', 'TSH-M');
      await p.waitForTimeout(400);
      await p.waitForSelector('.suggest-list li');
    });

    await shot(page, 'customer-addnew', width, async (p) => {
      await ensureAppReady(p);
      await p.getByRole('button', { name: 'Add new customer' }).click();
      await p.waitForSelector('#customer-id');
    });

    await context.close();
    await pause(3000);
  }

  const detailOrderId = await seedScreenshotData();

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

    await context.close();
    await pause(3000);
  }

  await captureDetailShots(browser, detailOrderId);
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});