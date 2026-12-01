import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { InboxItem, Staff } from './models/order';
import { staffIdInterceptor } from './staff/staff-interceptor';
import { CurrentStaff } from './staff/current-staff';
import { App } from './app';

@Component({ selector: 'app-quiet', template: '' })
class QuietPage {}

@Component({ selector: 'app-stub-new-order', template: '' })
class StubNewOrderPage {}

@Component({ selector: 'app-stub-orders', template: '' })
class StubOrdersPage {}

@Component({ selector: 'app-stub-order-detail', template: '' })
class StubOrderDetailPage {}

@Component({ selector: 'app-stub-inbox', template: '' })
class StubInboxPage {}

const STAFF_KEY = 'order-intake.staff-id';
const ONBOARDED_KEY = 'order-intake.staff-onboarded';
const ada: Staff = { id: 's1', name: 'Ada', email: 'ada@example.com' };

function inboxItem(id: string): InboxItem {
  return {
    id,
    orderId: 'order-1',
    externalRef: `PO-${id}`,
    requester: { id: 's2', name: 'Grace' },
    comment: null,
    createdAt: '2026-03-01T12:00:00Z',
    current: {
      customer: { id: 'c1', email: 'a@example.com', name: 'Acme' },
      currency: 'GBP',
      notes: null,
      lines: [],
    },
    proposed: {
      customer: { id: 'c1', email: 'a@example.com', name: 'Acme' },
      currency: 'GBP',
      notes: null,
      lines: [],
    },
  };
}

describe('shell', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  async function start(storedId: string | null): Promise<ComponentFixture<App>> {
    TestBed.resetTestingModule();
    if (storedId) {
      localStorage.setItem(STAFF_KEY, storedId);
    }
    await TestBed.configureTestingModule({
      imports: [App, QuietPage, StubNewOrderPage],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptors([staffIdInterceptor])),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'orders', component: StubOrdersPage },
          { path: 'orders/new', component: StubNewOrderPage },
          { path: 'orders/:id', component: StubOrderDetailPage },
          { path: 'inbox', component: StubInboxPage },
          { path: '**', component: QuietPage },
        ]),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    return fixture;
  }

  it('the inbox badge count reflects the pending requests', async () => {
    const fixture = await start('s1');
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/staff').flush([ada]);
    const inbox = http.expectOne('/api/inbox');
    expect(inbox.request.method).toBe('GET');
    inbox.flush([inboxItem('a'), inboxItem('b'), inboxItem('c')]);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.nav-count')?.textContent?.trim()).toBe('3');
    http.verify();
  });

  it('the rep picker shows the stored rep and clears an id that is not in the staff list', async () => {
    const shown = await start('s1');
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/staff').flush([ada]);
    shown.detectChanges();
    const select = shown.nativeElement.querySelector('#sales-rep') as HTMLSelectElement;
    expect(select.value).toBe('s1');
    expect(select.selectedOptions[0]?.textContent).toContain('Ada');
    http.expectOne('/api/inbox').flush([]);
    http.verify();
    shown.destroy();

    const cleared = await start('ghost');
    const next = TestBed.inject(HttpTestingController);
    const staff = next.expectOne('/api/staff');
    staff.flush([ada]);
    cleared.detectChanges();

    expect(localStorage.getItem(STAFF_KEY)).toBeNull();
    expect(TestBed.inject(CurrentStaff).staffId()).toBeNull();
    expect((cleared.nativeElement.querySelector('#sales-rep') as HTMLSelectElement).value).toBe('');

    TestBed.inject(HttpClient).get('/api/orders').subscribe();
    const orders = next.expectOne('/api/orders');
    expect(orders.request.headers.has('X-Staff-Id')).toBe(false);
    orders.flush([]);
    next.verify();
  });

  it('with no rep selected, the inbox is not requested', async () => {
    const fixture = await start(null);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/staff').flush([ada]);
    fixture.detectChanges();

    http.expectNone('/api/inbox');
    expect(fixture.nativeElement.querySelector('.nav-count')).toBeNull();
    http.verify();
  });

  it('on first visit with no stored rep, the sales rep picker opens in a labelled modal', async () => {
    const fixture = await start(null);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/staff').flush([ada]);
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('.rep-slot--modal[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(fixture.nativeElement.querySelector('#staff-modal-title')?.textContent).toContain(
      'Choose your sales rep',
    );
    await new Promise<void>((resolve) => queueMicrotask(() => resolve()));
    await new Promise<void>((resolve) => queueMicrotask(() => resolve()));
    expect(document.activeElement?.id).toBe('sales-rep');

    const content = fixture.nativeElement.querySelector('#content') as HTMLElement;
    expect(content?.hasAttribute('inert')).toBe(true);
    const fab = fixture.nativeElement.querySelector('.fab-create') as HTMLElement | null;
    expect(fab).toBeNull();
    http.verify();
  });

  it('with a stored rep, the onboarding modal does not open on load', async () => {
    const fixture = await start('s1');
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/staff').flush([ada]);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.rep-slot--modal')).toBeNull();
    http.expectOne('/api/inbox').flush([]);
    http.verify();
  });

  it('when a rep was onboarded before but no id is stored, the modal does not open', async () => {
    localStorage.setItem(ONBOARDED_KEY, '1');
    const fixture = await start(null);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/staff').flush([ada]);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.rep-slot--modal')).toBeNull();
    http.verify();
  });

  it('when staff load fails on first visit, the modal stays closed and the error banner shows', async () => {
    const fixture = await start(null);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/staff').flush(
      { title: 'Service Unavailable', status: 503, detail: 'Staff directory is down.' },
      { status: 503, statusText: 'Service Unavailable' },
    );
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.rep-slot--modal')).toBeNull();
    expect(fixture.nativeElement.querySelector('.banner-error')?.textContent).toContain(
      'Staff directory is down.',
    );
    http.verify();
  });

  it('after the first rep is chosen, the modal closes and there is no New order button in the top bar', async () => {
    const fixture = await start(null);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/staff').flush([ada]);
    fixture.detectChanges();

    expect(localStorage.getItem(ONBOARDED_KEY)).toBeNull();

    const select = fixture.nativeElement.querySelector('#sales-rep') as HTMLSelectElement;
    select.value = 's1';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    http.expectOne('/api/inbox').flush([]);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.rep-slot--modal')).toBeNull();
    expect(fixture.nativeElement.querySelector('.topbar a[href="/orders/new"]')).toBeNull();
    expect(localStorage.getItem(ONBOARDED_KEY)).toBe('1');
    http.verify();
  });

  it('the create-order fab is shown on orders list and inbox only', async () => {
    const fixture = await start('s1');
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/staff').flush([ada]);
    fixture.detectChanges();
    http.expectOne('/api/inbox').flush([]);
    fixture.detectChanges();

    const router = TestBed.inject(Router);
    const fab = () => fixture.nativeElement.querySelector('.fab-create');

    await router.navigateByUrl('/orders');
    fixture.detectChanges();
    expect(fab()).not.toBeNull();

    await router.navigateByUrl('/inbox');
    fixture.detectChanges();
    expect(fab()).not.toBeNull();

    await router.navigateByUrl('/orders/new');
    fixture.detectChanges();
    expect(fab()).toBeNull();

    await router.navigateByUrl('/orders/order-abc');
    fixture.detectChanges();
    expect(fab()).toBeNull();
    http.verify();
  });

  it('when the staff load fails, the stored id is cleared and is not sent', async () => {
    const fixture = await start('s1');
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/staff').flush(
      { title: 'Service Unavailable', status: 503, detail: 'Staff directory is down.' },
      { status: 503, statusText: 'Service Unavailable' },
    );
    fixture.detectChanges();

    http.expectNone('/api/inbox');
    expect(localStorage.getItem(STAFF_KEY)).toBeNull();
    expect(TestBed.inject(CurrentStaff).staffId()).toBeNull();
    expect((fixture.nativeElement.querySelector('#sales-rep') as HTMLSelectElement).value).toBe('');

    TestBed.inject(HttpClient).get('/api/orders').subscribe();
    const orders = http.expectOne('/api/orders');
    expect(orders.request.headers.has('X-Staff-Id')).toBe(false);
    orders.flush([]);
    http.verify();
  });
});