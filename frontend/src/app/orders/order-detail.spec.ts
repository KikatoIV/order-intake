import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Order } from '../models/order';
import { staffIdInterceptor } from '../staff/staff-interceptor';
import { OrderDetail } from './order-detail';

function sampleOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'order-1',
    externalRef: 'PO-1',
    customer: { id: 'c1', email: 'ada@example.com', name: 'Ada' },
    currency: 'GBP',
    notes: null,
    lines: [{ sku: 'SKU-1', name: 'Widget', quantity: 3, unitPrice: 0.2, lineTotal: 1.11 }],
    subtotal: 4.44,
    total: 8.88,
    status: 'Pending',
    allowedTransitions: ['Confirmed'],
    createdAt: '2026-01-02T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
    createdBy: { id: 's1', name: 'Ada' },
    pendingUpdateRequestCount: 0,
    ...overrides,
  };
}

async function showOrder(order: Order): Promise<RouterTestingHarness> {
  const harness = await RouterTestingHarness.create(`/orders/${order.id}`);
  const http = TestBed.inject(HttpTestingController);
  http.expectOne(`/api/orders/${order.id}`).flush(order);
  http.expectOne(`/api/orders/${order.id}/comments`).flush([]);
  harness.detectChanges();
  return harness;
}

describe('order detail', () => {
  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [OrderDetail],
      teardown: { destroyAfterEach: true },
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptors([staffIdInterceptor])),
        provideHttpClientTesting(),
        provideRouter([{ path: 'orders/:id', component: OrderDetail }]),
      ],
    }).compileComponents();
  });

  afterEach(() => {
    localStorage.clear();
    TestBed.inject(HttpTestingController).verify();
  });

  it('order detail shows the server totals, not client-side maths', async () => {
    const harness = await showOrder(sampleOrder());
    const root = harness.routeNativeElement!;
    const lineTotal = root.querySelector('[data-label="Line total"]')?.textContent ?? '';
    const subtotal = root.querySelector('.totals div:not(.grand)')?.textContent ?? '';
    const total = root.querySelector('.totals .grand')?.textContent ?? '';

    expect(lineTotal).toContain('1.11');
    expect(lineTotal).not.toContain('0.60');
    expect(subtotal).toContain('4.44');
    expect(total).toContain('8.88');
    expect(total).not.toContain('4.44');
  });

  it("a blocked status transition shows the server's 409 detail", async () => {
    localStorage.setItem('order-intake.staff-id', 's1');
    const harness = await showOrder(sampleOrder({ allowedTransitions: ['Confirmed'] }));
    const root = harness.routeNativeElement!;
    const confirm = [...root.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Confirm order'),
    );
    if (!(confirm instanceof HTMLButtonElement)) {
      throw new Error('missing confirm button');
    }
    confirm.click();

    const http = TestBed.inject(HttpTestingController);
    const post = http.expectOne('/api/orders/order-1/status');
    expect(post.request.body).toEqual({ status: 'Confirmed' });
    post.flush(
      {
        title: 'Conflict',
        status: 409,
        detail: 'order is Fulfilled; this transition is not allowed.',
      },
      { status: 409, statusText: 'Conflict' },
    );
    http.expectOne('/api/orders/order-1').flush(sampleOrder({ allowedTransitions: [] }));
    http.expectOne('/api/orders/order-1/comments').flush([]);
    harness.detectChanges();

    expect(root.querySelector('.banner-error')?.textContent).toContain(
      'order is Fulfilled; this transition is not allowed.',
    );
  });

  it("a status 400 shows the server's detail", async () => {
    localStorage.setItem('order-intake.staff-id', 's1');
    const harness = await showOrder(sampleOrder({ allowedTransitions: ['Confirmed'] }));
    const root = harness.routeNativeElement!;
    const confirm = [...root.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Confirm order'),
    );
    if (!(confirm instanceof HTMLButtonElement)) {
      throw new Error('missing confirm button');
    }
    confirm.click();

    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/orders/order-1/status').flush(
      {
        title: 'Bad Request',
        status: 400,
        detail: 'Status Shipped is not a valid status.',
      },
      { status: 400, statusText: 'Bad Request' },
    );
    http.expectOne('/api/orders/order-1').flush(sampleOrder({ allowedTransitions: ['Confirmed'] }));
    http.expectOne('/api/orders/order-1/comments').flush([]);
    harness.detectChanges();

    expect(root.querySelector('.banner-error')?.textContent).toContain(
      'Status Shipped is not a valid status.',
    );
  });

  it('posting a comment adds it to the thread with its author', async () => {
    localStorage.setItem('order-intake.staff-id', 's1');
    const harness = await showOrder(sampleOrder());
    const root = harness.routeNativeElement!;
    const input = root.querySelector('#new-comment');
    if (!(input instanceof HTMLTextAreaElement)) {
      throw new Error('missing comment box');
    }
    input.value = 'Ship it tomorrow.';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const add = root.querySelector('.comment-form button[type="submit"]');
    if (!(add instanceof HTMLButtonElement)) {
      throw new Error('missing add comment button');
    }
    add.click();

    const http = TestBed.inject(HttpTestingController);
    const post = http.expectOne('/api/orders/order-1/comments');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ body: 'Ship it tomorrow.' });
    post.flush({
      id: 'comment-1',
      author: { id: 's1', name: 'Ada' },
      body: 'Ship it tomorrow.',
      createdAt: '2026-04-01T12:00:00Z',
    });
    harness.detectChanges();

    const thread = root.querySelector('.thread')?.textContent ?? '';
    expect(thread).toContain('Ada');
    expect(thread).toContain('Ship it tomorrow.');
  });

  it('status buttons come only from allowedTransitions', async () => {
    const harness = await showOrder(sampleOrder({ allowedTransitions: ['Confirmed'] }));
    const labels = [...harness.routeNativeElement!.querySelectorAll('.actions button')].map(
      (button) => button.textContent?.trim(),
    );

    expect(labels).toEqual(['Confirm order']);
  });
});
