import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { InboxItem } from '../models/order';
import { staffIdInterceptor } from '../staff/staff-interceptor';
import { InboxPage } from './inbox-page';

function item(id: string, externalRef: string, overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    id,
    orderId: 'order-1',
    externalRef,
    requester: { id: 's2', name: 'Grace' },
    comment: null,
    createdAt: '2026-03-01T12:00:00Z',
    current: {
      customer: { id: 'c1', email: 'a@example.com', name: 'Acme' },
      currency: 'GBP',
      notes: 'Original',
      lines: [{ sku: 'SKU-1', name: 'Widget', quantity: 1, unitPrice: 5, lineTotal: 5 }],
      subtotal: 5,
      total: 5,
    },
    proposed: {
      customer: { id: 'c1', email: 'a@example.com', name: 'Acme' },
      currency: 'GBP',
      notes: 'Proposed',
      lines: [{ sku: 'SKU-1', name: 'Widget', quantity: 1, unitPrice: 5, lineTotal: 5 }],
      subtotal: 5,
      total: 5,
    },
    ...overrides,
  };
}

describe('inbox', () => {
  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [InboxPage],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptors([staffIdInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();
  });

  afterEach(() => {
    localStorage.clear();
    TestBed.inject(HttpTestingController).verify();
  });

  it('accept and reject call the update-request endpoints and refresh the view', () => {
    localStorage.setItem('order-intake.staff-id', 's1');
    const fixture = TestBed.createComponent(InboxPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/inbox').flush([item('req-1', 'PO-1'), item('req-2', 'PO-2')]);
    fixture.detectChanges();

    const articles = (): NodeListOf<HTMLElement> =>
      fixture.nativeElement.querySelectorAll('article');
    expect(articles().length).toBe(2);

    const accept = articles()[0].querySelector(
      'button[aria-label="Accept changes to PO-1"]',
    ) as HTMLButtonElement;
    accept.click();
    const acceptReq = http.expectOne('/api/update-requests/req-1/accept');
    expect(acceptReq.request.method).toBe('POST');
    acceptReq.flush({});
    fixture.detectChanges();
    expect(articles().length).toBe(1);

    const reject = articles()[0].querySelector(
      'button[aria-label="Reject changes to PO-2"]',
    ) as HTMLButtonElement;
    reject.click();
    http.expectOne('/api/update-requests/req-2/reject');
  });

  it('a notes-only inbox change shows markers, customer and both note texts', () => {
    localStorage.setItem('order-intake.staff-id', 's1');
    const fixture = TestBed.createComponent(InboxPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/inbox').flush([
      item('req-1', 'PO-NOTES', {
        proposed: {
          customer: { id: 'c1', email: 'a@example.com', name: 'Acme Retail' },
          currency: 'GBP',
          notes: 'Proposed',
          lines: [{ sku: 'SKU-1', name: 'Widget', quantity: 1, unitPrice: 5, lineTotal: 5 }],
        },
      }),
    ]);
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const text = root.textContent ?? '';
    expect(text).toContain('Original');
    expect(text).toContain('Proposed');
    expect(text).toContain('Acme');
    expect(text).toContain('Acme Retail');
    expect(text).toContain('Lines unchanged');

    const notesCells = [...root.querySelectorAll('dd.notes')];
    expect(
      notesCells.some(
        (cell) => cell.textContent?.includes('Proposed') && cell.querySelector('.changed'),
      ),
    ).toBe(true);

    const nameCells = [...root.querySelectorAll('dd')].filter((cell) =>
      cell.textContent?.includes('Acme Retail'),
    );
    expect(nameCells.some((cell) => cell.querySelector('.changed'))).toBe(true);
  });

  it('a customer-only change shows customer markers and lines unchanged', () => {
    localStorage.setItem('order-intake.staff-id', 's1');
    const fixture = TestBed.createComponent(InboxPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/inbox').flush([
      item('req-1', 'PO-CUSTOMER', {
        current: {
          customer: { id: 'c1', email: 'old@example.com', name: 'Acme' },
          currency: 'GBP',
          notes: null,
          lines: [{ sku: 'SKU-1', name: 'Widget', quantity: 1, unitPrice: 5, lineTotal: 5 }],
        },
        proposed: {
          customer: { id: 'c1', email: 'new@example.com', name: 'Acme Revised' },
          currency: 'GBP',
          notes: null,
          lines: [{ sku: 'SKU-1', name: 'Widget', quantity: 1, unitPrice: 5, lineTotal: 5 }],
        },
      }),
    ]);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).toContain('Acme Revised');
    expect(text).toContain('new@example.com');
    expect(text).toContain('Changed');
    expect(text).toContain('Lines unchanged');
  });

  it('when lines differ, lines unchanged is not shown', () => {
    localStorage.setItem('order-intake.staff-id', 's1');
    const fixture = TestBed.createComponent(InboxPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/inbox').flush([
      item('req-1', 'PO-LINES', {
        proposed: {
          customer: { id: 'c1', email: 'a@example.com', name: 'Acme' },
          currency: 'GBP',
          notes: 'Original',
          lines: [{ sku: 'SKU-1', name: 'Widget', quantity: 2, unitPrice: 5, lineTotal: 10 }],
        },
      }),
    ]);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('Lines unchanged');
  });

  it('a failed accept keeps the item, shows the server error, and sends the decision comment', () => {
    localStorage.setItem('order-intake.staff-id', 's1');
    const fixture = TestBed.createComponent(InboxPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/inbox').flush([item('req-1', 'PO-FAIL')]);
    fixture.detectChanges();

    const textarea = fixture.nativeElement.querySelector('#decision-req-1');
    if (!(textarea instanceof HTMLTextAreaElement)) {
      throw new Error('missing decision textarea');
    }
    textarea.value = 'Looks good';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();

    const accept = fixture.nativeElement.querySelector(
      'button[aria-label="Accept changes to PO-FAIL"]',
    ) as HTMLButtonElement;
    accept.click();
    const req = http.expectOne('/api/update-requests/req-1/accept');
    expect(req.request.body).toEqual({ comment: 'Looks good' });
    req.flush(
      { title: 'Conflict', status: 409, detail: 'Already decided.' },
      { status: 409, statusText: 'Conflict' },
    );
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('article').length).toBe(1);
    expect(fixture.nativeElement.textContent).toContain('Already decided.');
  });
});