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

async function assertNoFab(page, label) {
  const count = await page.locator('.fab-create').count();
  if (count > 0) {
    throw new Error(`${label}: expected no FAB, saw ${count}`);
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

async function seedListOrders(count = 33) {
  const headers = { 'Content-Type': 'application/json', 'X-Staff-Id': STAFF_ID };
  for (let i = 0; i < count; i++) {
    const res = await fetch(`${API}/api/orders`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        externalRef: `PO-LIST-${String(i + 1).padStart(3, '0')}`,
        customer: {
          id: `cust-list-${i + 1}`,
          name: `List Customer ${i + 1}`,
          email: `list${i + 1}@example.com`,
        },
        currency: 'GBP',
        lines: [{ sku: 'WIDGET-A', name: 'Widget Alpha', quantity: 1, unitPrice: 10 }],
      }),
    });
    if (!res.ok) {
      throw new Error(`list seed ${i + 1} failed: ${res.status}`);
    }
    await pause(3500);
  }
}

async function scrollOrdersCardToEnd(page) {
  await page.evaluate(async () => {
    const scroller = document.querySelector('.orders-scroll');
    if (!(scroller instanceof HTMLElement)) {
      throw new Error('missing .orders-scroll');
    }
    scroller.scrollTop = scroller.scrollHeight;
    let lastTop = -1;
    for (let i = 0; i < 40; i++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const top = scroller.scrollTop;
      const maxTop = scroller.scrollHeight - scroller.clientHeight;
      if (Math.abs(top - lastTop) < 0.5 && top >= maxTop - 1) {
        return;
      }
      lastTop = top;
      scroller.scrollTop = scroller.scrollHeight;
    }
  });
  await pause(400);
}

async function assertOrdersListLastRowAboveFab(page, label) {
  await page.locator('.fab-create').waitFor({ state: 'visible' });
  await page.waitForSelector('.orders-scroll tbody tr', { timeout: 30_000 });
  const rowCount = await page.locator('.orders-scroll tbody tr').count();
  if (rowCount < 30) {
    throw new Error(`${label}: expected 30+ orders, saw ${rowCount}`);
  }
  await scrollOrdersCardToEnd(page);
  const result = await page.evaluate((gap) => {
    const scroller = document.querySelector('.orders-scroll');
    const lastRow = scroller?.querySelector('tbody tr:last-child');
    const fabEl = document.querySelector('.fab-create');
    if (!(lastRow instanceof HTMLElement && fabEl instanceof HTMLElement)) {
      return { ok: false, reason: 'missing last row or fab' };
    }
    const lastBottom = lastRow.getBoundingClientRect().bottom;
    const fabTop = fabEl.getBoundingClientRect().top;
    const limit = fabTop - gap;
    const ok = lastBottom <= limit + 0.5;
    return {
      ok,
      lastBottom,
      fabTop,
      limit,
      gap,
      rowCount: scroller?.querySelectorAll('tbody tr').length ?? 0,
    };
  }, FAB_CLEARANCE_PX);
  if (!result.ok) {
    throw new Error(`${label} FAB clearance: ${JSON.stringify(result)}`);
  }
  console.log(`${label} FAB clearance:`, result);
  return result;
}

async function captureOrdersListBottomShots(browser) {
  await seedListOrders(33);
  await pause(5000);
  const results = {};
  for (const width of [1440, 375]) {
    await pause(3000);
    const context = await prepContext(browser, width);
    const page = await context.newPage();
    await page.goto(`${BASE}/orders`, { waitUntil: 'load' });
    await selectRep(page);
    await assertNoBanners(page, `list-${width} (after load)`);
    await page.waitForSelector('.orders-scroll', { timeout: 30_000 });
    results[width] = await assertOrdersListLastRowAboveFab(page, `list-${width}-bottom`);
    await pause(500);
    const file = path.join(ARTIFACTS, `list-${width}-bottom.png`);
    await page.screenshot({ path: file, fullPage: false });
    console.log('wrote', file);
    await context.close();
  }
  return results;
}

async function assertInboxBottomAboveFab(page, label) {
  await page.locator('.fab-create').waitFor({ state: 'visible' });
  await waitForScrollSettle(page);
  const result = await page.evaluate((gap) => {
    const fabEl = document.querySelector('.fab-create');
    const main = document.querySelector('#content');
    if (!(fabEl instanceof HTMLElement && main instanceof HTMLElement)) {
      return { ok: false, reason: 'missing fab or #content' };
    }
    const blocks = main.querySelectorAll(
      '.page-head, .stack article, .empty.panel, .banner, form.comment-form',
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
      return { ok: false, reason: 'no inbox content blocks found' };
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
    throw new Error(`${label} FAB clearance: ${JSON.stringify(result)}`);
  }
  console.log(`${label} FAB clearance:`, result);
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

async function measureLineCardHoverHeights(browser) {
  for (const width of [1440, 1024, 375]) {
    const context = await prepContext(browser, width);
    const page = await context.newPage();
    await ensureAppReady(page);
    await page.fill('#line-0-sku', 'TSH-M');
    await page.waitForTimeout(400);
    await page.waitForSelector('.suggest-list li');
    const heights = await page.evaluate(async () => {
      const card = document.querySelector('.line-card');
      if (!(card instanceof HTMLElement)) {
        return { before: null, after: null };
      }
      const before = card.getBoundingClientRect().height;
      const option = document.querySelector('.suggest-list li');
      option?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
      await new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      });
      const after = card.getBoundingClientRect().height;
      return { before, after };
    });
    console.log('line-card-hover-height', { width, ...heights });
    await context.close();
    await pause(1500);
  }
}

async function assertDetailCardGaps(page, label) {
  const result = await page.evaluate(() => {
    const lines = document.querySelector('.lines-card');
    const meta = document.querySelector('.detail-meta-row');
    const customer = meta?.querySelector('section.panel');
    const details = meta?.querySelectorAll('section.panel')[1];
    const comments = document.querySelector('.detail-stack > section.panel.section');
    if (
      !(lines instanceof HTMLElement) ||
      !(customer instanceof HTMLElement) ||
      !(details instanceof HTMLElement) ||
      !(comments instanceof HTMLElement)
    ) {
      return { ok: false, reason: 'missing detail cards' };
    }
    const linesRect = lines.getBoundingClientRect();
    const customerRect = customer.getBoundingClientRect();
    const detailsRect = details.getBoundingClientRect();
    const commentsRect = comments.getBoundingClientRect();
    const stacked = customerRect.bottom <= detailsRect.top + 1;
    const gaps = stacked
      ? [
          customerRect.top - linesRect.bottom,
          detailsRect.top - customerRect.bottom,
          commentsRect.top - detailsRect.bottom,
        ]
      : [
          customerRect.top - linesRect.bottom,
          detailsRect.left - customerRect.right,
          commentsRect.top - Math.max(customerRect.bottom, detailsRect.bottom),
        ];
    const rounded = gaps.map((gap) => Math.round(gap * 10) / 10);
    const min = Math.min(...rounded);
    const max = Math.max(...rounded);
    const topsAligned = Math.abs(customerRect.top - detailsRect.top) < 1;
    const customerShorter = customerRect.height + 1 < detailsRect.height;
    return {
      ok: max - min < 1 && (stacked || (topsAligned && customerShorter)),
      stacked,
      gaps: rounded,
      topsAligned,
      customerShorter,
      linesBottom: linesRect.bottom,
      customerTop: customerRect.top,
      detailsTop: detailsRect.top,
    };
  });
  console.log(`${label} card gaps px:`, result.gaps, result);
  if (!result.ok) {
    throw new Error(`${label} card gaps are not equal: ${JSON.stringify(result)}`);
  }
  return result;
}

async function captureDetailShots(browser, orderId) {
  for (const { width, suffix } of [
    { width: 375, suffix: '375' },
    { width: 1440, suffix: '1440' },
  ]) {
    await pause(3000);
    const context = await prepContext(browser, width);
    const page = await context.newPage();
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.goto(`${BASE}/orders/${orderId}`, { waitUntil: 'load' });
    await selectRep(page);
    await assertNoBanners(page, `detail-${suffix} (after load)`);
    await assertNoFab(page, `detail-${suffix}`);
    await page.waitForSelector('table.data-table tbody tr', { timeout: 20_000 });
    await page.waitForSelector('.detail-stack > section.panel.section');
    await assertDetailCardGaps(page, `detail-${suffix}`);
    const gapsFile = path.join(ARTIFACTS, `detail-gaps-${suffix}.png`);
    await page.screenshot({ path: gapsFile, fullPage: true });
    console.log('wrote', gapsFile);

    if (width === 375) {
      await page.waitForSelector('.detail-meta-row .meta');
      const customerPanel = page.locator('.detail-meta-row section.panel').first();
      await customerPanel.scrollIntoViewIfNeeded();
      await pause(500);
      await assertCustomerMetaVisible(page);
      await assertNoBanners(page, 'detail-375-top (before capture)');
      const topFile = path.join(ARTIFACTS, 'detail-375-top.png');
      await page.screenshot({ path: topFile, fullPage: false });
      console.log('wrote', topFile);
    } else {
      await assertCustomerMetaVisible(page);
      const fullFile = path.join(ARTIFACTS, 'detail-1440.png');
      await page.screenshot({ path: fullFile, fullPage: true });
      console.log('wrote', fullFile);
    }

    await page.evaluate(() => window.scrollTo(0, 0));
    await pause(300);
    await waitForScrollSettle(page);
    await assertNoBanners(page, `detail-${suffix}-bottom (before capture)`);
    const bottomFile = path.join(ARTIFACTS, `detail-${suffix}-bottom.png`);
    await page.screenshot({ path: bottomFile, fullPage: false });
    console.log('wrote', bottomFile);

    if (width === 375) {
      const fullScroll = path.join(ARTIFACTS, 'detail-375-bottom-full.png');
      await page.screenshot({ path: fullScroll, fullPage: true });
      console.log('wrote', fullScroll);
    }

    await context.close();
  }
}

async function captureInboxBottomShots(browser) {
  for (const width of [375, 1440]) {
    await pause(3000);
    const context = await prepContext(browser, width);
    const page = await context.newPage();
    await page.goto(`${BASE}/inbox`, { waitUntil: 'load' });
    await selectRep(page);
    await assertNoBanners(page, `inbox-${width} (after load)`);
    await page.waitForSelector('.page-head h1', { timeout: 20_000 });
    await assertInboxBottomAboveFab(page, `inbox-${width}-bottom`);
    await pause(500);
    const file = path.join(ARTIFACTS, `inbox-${width}-bottom.png`);
    await page.screenshot({ path: file, fullPage: false });
    console.log('wrote', file);
    await context.close();
  }
}

async function capturePickedLongEmail375(browser) {
  const context = await prepContext(browser, 375);
  const page = await context.newPage();
  await ensureAppReady(page);
  await page.fill('#customer-search', 'harbor');
  await page.waitForTimeout(400);
  await page.waitForSelector('.suggest-list li');
  await page.locator('.suggest-list li').first().click();
  await pause(500);
  await assertNoBanners(page, 'f-picked-long-email-375');
  const file = path.join(ARTIFACTS, 'f-picked-long-email-375.png');
  await page.screenshot({ path: file, fullPage: true });
  console.log('wrote', file);
  await context.close();
}

async function captureSkuSuggest(browser) {
  for (const width of [1440, 375]) {
    await pause(3000);
    const context = await prepContext(browser, width);
    const page = await context.newPage();
    await shot(page, 'sku-suggest', width, async (p) => {
      await ensureAppReady(p);
      await p.fill('#line-0-sku', 'TSH-M');
      await p.waitForTimeout(400);
      await p.waitForSelector('.suggest-list li');
    });
    await context.close();
  }
}

async function captureReviewBatch(browser) {
  const orderId = process.env.DETAIL_ORDER_ID ?? (await seedScreenshotData());
  await measureLineCardHoverHeights(browser);
  await captureSkuSuggest(browser);
  await capturePickedLongEmail375(browser);
  await captureDetailShots(browser, orderId);
  await captureInboxBottomShots(browser);
  await captureOrdersListBottomShots(browser);
}

async function main() {
  await mkdir(ARTIFACTS, { recursive: true });
  await waitForApiReady();
  await pause(2000);

  const browser = await chromium.launch();

  if (process.env.SCREENSHOT_LIST_ONLY === '1') {
    await captureOrdersListBottomShots(browser);
    await browser.close();
    return;
  }

  if (process.env.SCREENSHOT_DETAIL_GAPS_ONLY === '1') {
    const orderId = await seedScreenshotData();
    await captureDetailShots(browser, orderId);
    await browser.close();
    return;
  }

  if (
    process.env.SCREENSHOT_DETAIL_ONLY === '1' ||
    process.env.SCREENSHOT_REVIEW_BATCH === '1'
  ) {
    await captureReviewBatch(browser);
    await browser.close();
    return;
  }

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

  await captureReviewBatch(browser);
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});