import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { InboxItem } from '../models/order';
import { staffIdInterceptor } from '../staff/staff-interceptor';
import { InboxPage } from './inbox-page';

function item(id: string, externalRef: string): InboxItem {
  return {
    id,
    orderId: 'order-1',
    externalRef,
    requester: { id: 's2', name: 'Grace' },
    comment: null,
    createdAt: '2026-03-01T12:00:00Z',
    current: {
      currency: 'GBP',
      lines: [{ sku: 'SKU-1', name: 'Widget', quantity: 1, unitPrice: 5 }],
    },
    proposed: {
      currency: 'GBP',
      lines: [{ sku: 'SKU-1', name: 'Widget', quantity: 2, unitPrice: 5 }],
    },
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

    articles()[0].querySelector('button.btn-primary')?.dispatchEvent(new Event('click'));
    const accept = http.expectOne('/api/update-requests/req-1/accept');
    expect(accept.request.method).toBe('POST');
    accept.flush({});
    fixture.detectChanges();
    expect(articles().length).toBe(1);
    expect(fixture.nativeElement.textContent).not.toContain('PO-1');

    articles()[0].querySelector('button.btn-danger')?.dispatchEvent(new Event('click'));
    const reject = http.expectOne('/api/update-requests/req-2/reject');
    expect(reject.request.method).toBe('POST');
    reject.flush({});
    fixture.detectChanges();
    expect(articles().length).toBe(0);
  });
});
