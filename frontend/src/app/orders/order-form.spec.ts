import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NavigationEnd, Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, firstValueFrom } from 'rxjs';
import { Order } from '../models/order';
import { staffIdInterceptor } from '../staff/staff-interceptor';
import { DEMO_CUSTOMERS } from './demo-catalogue';
import { OrderDetail } from './order-detail';
import { OrderForm } from './order-form';

@Component({ selector: 'app-quiet', template: '' })
class QuietPage {}

const STAFF_KEY = 'order-intake.staff-id';

function sampleOrder(): Order {
  return {
    id: 'order-1',
    externalRef: 'PO-1',
    customer: { id: 'c1', email: 'ada@example.com', name: 'Ada' },
    currency: 'GBP',
    notes: null,
    lines: [{ sku: 'SKU-1', name: 'Widget', quantity: 2, unitPrice: 10, lineTotal: 20 }],
    subtotal: 20,
    total: 20,
    status: 'Pending',
    allowedTransitions: ['Confirmed'],
    createdAt: '2026-01-02T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
    createdBy: { id: 's1', name: 'Ada' },
    pendingUpdateRequestCount: 0,
  };
}

type OrderFormHarness = OrderForm & {
  startNewCustomer(): void;
  pickCustomer(customer: { id: string; name: string; email: string }): void;
  useEmailReuse(): void;
  orders: { set(value: Order[]): void };
  form: {
    controls: {
      externalRef: { setValue(value: string): void };
      customer: {
        setValue(value: { id: string; name: string; email: string }): void;
        controls: {
          id: { value: string; disabled: boolean };
          email: { setValue(value: string): void };
        };
      };
      currency: { setValue(value: string): void };
      lines: {
        length: number;
        at(index: number): {
          controls: {
            sku: { setValue(value: string): void; value: string };
            name: { setValue(value: string): void; value: string };
            quantity: { setValue(value: number): void };
            unitPrice: { setValue(value: number): void; value: number };
          };
        };
      };
    };
  };
  lines: { length: number };
};

function asHarness(component: OrderForm): OrderFormHarness {
  return component as unknown as OrderFormHarness;
}

function writeOrder(component: OrderForm, customerMode: 'new' | 'picked' = 'new'): void {
  const typed = asHarness(component);
  const customer = { id: 'c1', name: 'Ada', email: 'ada@example.com' };
  if (customerMode === 'picked') {
    typed.pickCustomer(customer);
  } else {
    typed.startNewCustomer();
    typed.form.controls.customer.setValue(customer);
  }
  typed.form.controls.externalRef.setValue('PO-1');
  typed.form.controls.currency.setValue('GBP');
  const line = typed.form.controls.lines.at(0);
  line.controls.sku.setValue('SKU-1');
  line.controls.name.setValue('Widget');
  line.controls.quantity.setValue(2);
  line.controls.unitPrice.setValue(10);
}

function setInput(root: ParentNode, id: string, value: string): void {
  const input = root.querySelector(`#${id}`);
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`missing #${id}`);
  }
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('blur', { bubbles: true }));
}

function externalRefInput(root: ParentNode): HTMLInputElement {
  const input = root.querySelector('#externalRef');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error('missing #externalRef');
  }
  return input;
}

function refDateStamp(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}${month}${day}`;
}

function fillLine(component: OrderForm): void {
  const line = asHarness(component).form.controls.lines.at(0);
  line.controls.sku.setValue('SKU-1');
  line.controls.name.setValue('Widget');
  line.controls.quantity.setValue(2);
  line.controls.unitPrice.setValue(10);
}

function submit(root: ParentNode): void {
  const button = root.querySelector('button[type="submit"]');
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error('missing submit button');
  }
  button.click();
}

describe('new order form', () => {
  let fixture: ComponentFixture<OrderForm>;

  beforeEach(async () => {
    localStorage.clear();
    HTMLElement.prototype.scrollIntoView = () => {};
    await TestBed.configureTestingModule({
      imports: [OrderForm, OrderDetail, QuietPage],
      teardown: { destroyAfterEach: true },
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptors([staffIdInterceptor])),
        provideHttpClientTesting(),
        provideRouter([
          { path: '', pathMatch: 'full', component: QuietPage },
          { path: 'orders/new', component: OrderForm },
          { path: 'orders/:id', component: OrderDetail },
          { path: 'quiet', component: QuietPage },
        ]),
      ],
    }).compileComponents();
  });

  afterEach(() => {
    localStorage.clear();
    TestBed.inject(HttpTestingController).verify();
  });

  function flushOrderCatalog(orders: Order[] = []): void {
    TestBed.inject(HttpTestingController).expectOne('/api/orders').flush(orders);
  }

  function createForm(): HTMLElement {
    localStorage.setItem(STAFF_KEY, 's1');
    fixture = TestBed.createComponent(OrderForm);
    fixture.detectChanges();
    flushOrderCatalog();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('the create POST payload never sends totals', () => {
    const root = createForm();
    writeOrder(fixture.componentInstance);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    submit(root);

    const http = TestBed.inject(HttpTestingController);
    const post = http.expectOne('/api/orders');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({
      externalRef: 'PO-1',
      customer: { id: 'c1', email: 'ada@example.com', name: 'Ada' },
      currency: 'GBP',
      lines: [{ sku: 'SKU-1', name: 'Widget', quantity: 2, unitPrice: 10 }],
    });
    post.flush({ outcome: 'created', message: 'Created.', order: sampleOrder() });
    navigate.mockRestore();
  });

  it('quantity must be a positive integer', () => {
    fixture = TestBed.createComponent(OrderForm);
    fixture.detectChanges();
    flushOrderCatalog();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    for (const value of ['0', '-1', '1.5']) {
      setInput(root, 'line-0-qty', value);
      fixture.detectChanges();
      expect(root.querySelector('#line-0-qty-error')?.textContent).toContain(
        'Enter a whole number greater than 0.',
      );
    }
  });

  it('unit price must be at least 0 with at most 2 decimal places', () => {
    fixture = TestBed.createComponent(OrderForm);
    fixture.detectChanges();
    flushOrderCatalog();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    setInput(root, 'line-0-price', '-0.01');
    fixture.detectChanges();
    expect(root.querySelector('#line-0-price-error')?.textContent).toContain(
      'Unit price cannot be negative.',
    );

    setInput(root, 'line-0-price', '1.234');
    fixture.detectChanges();
    expect(root.querySelector('#line-0-price-error')?.textContent).toContain(
      'Use at most 2 decimal places.',
    );
  });

  it('ProblemDetails 400 field errors map inline to the matching form fields', () => {
    const root = createForm();
    writeOrder(fixture.componentInstance);
    submit(root);

    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/orders').flush(
      {
        title: 'One or more validation errors occurred.',
        status: 400,
        detail: 'See the errors property for details.',
        errors: {
          ExternalRef: ['Ref is already used.'],
          'Lines[0].UnitPrice': ['Price is not allowed.'],
          'Mystery.Field': ['This does not match a control.'],
        },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    fixture.detectChanges();

    const banner = root.querySelector('.banner-error');
    expect(banner?.querySelector('p')?.textContent?.trim()).toBe('Some fields need attention.');
    expect(banner?.querySelector('p')?.textContent).not.toContain(
      'See the errors property for details.',
    );
    expect(banner?.querySelector('li')?.textContent?.trim()).toBe(
      'Mystery field: This does not match a control.',
    );
    expect(root.querySelector('#externalRef-error')?.textContent).toContain('Ref is already used.');
    expect(root.querySelector('#line-0-price-error')?.textContent).toContain(
      'Price is not allowed.',
    );
  });

  it('each submit outcome maps to the right banner', async () => {
    localStorage.setItem(STAFF_KEY, 's1');
    const http = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);
    const harness = await RouterTestingHarness.create('/quiet');
    const cases = [
      { outcome: 'created', message: 'Created.', banner: 'Order created.' },
      {
        outcome: 'existing',
        message: 'Order PO-1 already exists. No changes were made.',
        banner: 'Order PO-1 already exists. No changes were made.',
      },
      { outcome: 'updated', message: 'Applied.', banner: 'Your changes were applied.' },
      {
        outcome: 'updateRequested',
        message: 'Sent to Ada for review.',
        banner: 'Sent to Ada for review.',
      },
    ] as const;

    for (const item of cases) {
      const form = await harness.navigateByUrl('/orders/new', OrderForm);
      http.expectOne('/api/orders').flush([]);
      harness.detectChanges();
      writeOrder(form);
      harness.detectChanges();
      const landed = firstValueFrom(
        router.events.pipe(
          filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        ),
      );
      submit(harness.routeNativeElement!);
      const post = http.expectOne('/api/orders');
      post.flush({ outcome: item.outcome, message: item.message, order: sampleOrder() });

      if (item.outcome === 'updateRequested') {
        harness.detectChanges();
        expect(harness.routeNativeElement?.querySelector('.banner-info')?.textContent).toContain(
          item.banner,
        );
        expect(router.url).toBe('/orders/new');
      } else {
        await landed;
        http.expectOne('/api/orders/order-1').flush(sampleOrder());
        http.expectOne('/api/orders/order-1/comments').flush([]);
        harness.detectChanges();
        const selector =
          item.outcome === 'existing' ? '.banner-warning' : '.banner-info';
        const banner = harness.routeNativeElement?.querySelector(selector);
        if (item.banner) {
          expect(banner?.textContent ?? '').toContain(item.banner);
        } else {
          expect(banner).toBeNull();
        }
        expect(router.url).toBe('/orders/order-1');
      }

      await harness.navigateByUrl('/quiet');
    }
  });

  it("a 409 on resubmit shows the server's detail and a link to the existing order", () => {
    const root = createForm();
    writeOrder(fixture.componentInstance);
    submit(root);

    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/orders').flush(
      {
        title: 'Conflict',
        status: 409,
        detail: "Order PO-1 is Confirmed; changes can't be requested.",
        existingOrderId: 'order-9',
      },
      { status: 409, statusText: 'Conflict' },
    );
    fixture.detectChanges();

    const banner = root.querySelector('.banner-error');
    expect(banner?.querySelector('p')?.textContent?.trim()).toBe(
      "Order PO-1 is Confirmed; changes can't be requested.",
    );
    expect(banner?.querySelector('a')?.getAttribute('href')).toBe('/orders/order-9');
  });

  it('D9 duplicate SKUs including different case block submit with a message', () => {
    fixture = TestBed.createComponent(OrderForm);
    fixture.detectChanges();
    flushOrderCatalog();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    writeOrder(fixture.componentInstance);
    setInput(root, 'line-0-sku', 'widget');
    const addLine = [...root.querySelectorAll('button.btn')].find((button) =>
      button.textContent?.includes('Add line'),
    );
    if (!(addLine instanceof HTMLButtonElement)) {
      throw new Error('missing Add line button');
    }
    addLine.click();
    fixture.detectChanges();
    setInput(root, 'line-1-sku', 'WIDGET');
    fixture.detectChanges();
    submit(root);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectNone('/api/orders');
    expect(root.textContent).toContain('Each line needs a different SKU.');
  });

  it('picking an existing customer keeps the catalog id on the form', () => {
    localStorage.setItem(STAFF_KEY, 's1');
    fixture = TestBed.createComponent(OrderForm);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne('/api/orders').flush([]);
    const typed = asHarness(fixture.componentInstance);
    typed.orders.set([
      {
        ...sampleOrder(),
        customer: { id: 'legacy-42', name: 'Legacy Co', email: 'legacy@example.com' },
      },
    ]);
    fixture.detectChanges();
    typed.pickCustomer({
      id: 'legacy-42',
      name: 'Legacy Co',
      email: 'legacy@example.com',
    });
    fixture.detectChanges();
    const idInput = fixture.nativeElement.querySelector('#customer-id');
    expect(idInput).toBeNull();
    expect(typed.form.controls.customer.controls.id.value).toBe('legacy-42');
    expect(typed.form.controls.customer.controls.id.disabled).toBe(true);
  });

  it('add-new-customer reveals editable fields with a generated id', () => {
    fixture = TestBed.createComponent(OrderForm);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne('/api/orders').flush([]);
    fixture.detectChanges();
    const typed = asHarness(fixture.componentInstance);
    typed.startNewCustomer();
    fixture.detectChanges();
    const id = typed.form.controls.customer.controls.id.value;
    expect(id).toMatch(/^CUST-[A-Z0-9]{8}$/);
    expect(fixture.nativeElement.querySelector('#customer-id')).not.toBeNull();
    expect(typed.form.controls.customer.controls.id.disabled).toBe(false);
  });

  it('shows the change comment only when customer and external ref match an existing order', () => {
    const root = createForm();
    const typed = asHarness(fixture.componentInstance);
    typed.orders.set([sampleOrder()]);
    typed.startNewCustomer();
    typed.form.controls.customer.setValue({
      id: 'c1',
      name: 'Ada',
      email: 'ada@example.com',
    });
    typed.form.controls.externalRef.setValue('PO-1');
    fixture.detectChanges();
    expect(root.querySelector('#changeComment')).not.toBeNull();
    typed.form.controls.externalRef.setValue('PO-other');
    fixture.detectChanges();
    expect(root.querySelector('#changeComment')).toBeNull();
  });

  it('offers to reuse an existing customer when a new email matches case-insensitively', () => {
    fixture = TestBed.createComponent(OrderForm);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne('/api/orders').flush([]);
    const typed = asHarness(fixture.componentInstance);
    fixture.detectChanges();
    typed.startNewCustomer();
    typed.form.controls.customer.controls.email.setValue('ORDERS@northwind-traders.example');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Northwind Traders');
    expect(fixture.nativeElement.textContent).toContain('CUST-NW-001');
    typed.useEmailReuse();
    fixture.detectChanges();
    expect(typed.form.controls.customer.controls.id.value).toBe('CUST-NW-001');
    expect(typed.form.controls.customer.controls.id.disabled).toBe(true);
  });

  it('demo catalogue customers appear in search when the orders list is empty', async () => {
    vi.useFakeTimers();
    const root = createForm();
    const search = root.querySelector('#customer-search');
    if (!(search instanceof HTMLInputElement)) {
      throw new Error('missing customer search');
    }
    search.value = 'northwind';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    vi.advanceTimersByTime(250);
    fixture.detectChanges();
    expect(root.textContent).toContain(DEMO_CUSTOMERS[0].name);
    vi.useRealTimers();
  });

  it('choosing a line suggestion fills sku, name and unit price', async () => {
    vi.useFakeTimers();
    const root = createForm();
    const typed = asHarness(fixture.componentInstance);
    typed.startNewCustomer();
    fixture.detectChanges();
    const sku = root.querySelector('#line-0-sku');
    if (!(sku instanceof HTMLInputElement)) {
      throw new Error('missing sku input');
    }
    sku.value = 'sh';
    sku.dispatchEvent(new Event('input', { bubbles: true }));
    vi.advanceTimersByTime(250);
    fixture.detectChanges();
    const option = root.querySelector('.suggest-list li');
    if (!(option instanceof HTMLLIElement)) {
      throw new Error('missing suggestion');
    }
    option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    fixture.detectChanges();
    const line = typed.form.controls.lines.at(0).controls;
    expect(line.sku).toEqual(expect.objectContaining({ value: 'SH-40-GRN' }));
    expect(line.name).toEqual(expect.objectContaining({ value: 'Green shirt size 40' }));
    expect(line.unitPrice).toEqual(expect.objectContaining({ value: 24.5 }));
    vi.useRealTimers();
  });

  it('remove line drops a row from the form', () => {
    const root = createForm();
    writeOrder(fixture.componentInstance);
    const addLine = [...root.querySelectorAll('button.btn')].find((button) =>
      button.textContent?.includes('Add line'),
    );
    if (!(addLine instanceof HTMLButtonElement)) {
      throw new Error('missing Add line button');
    }
    addLine.click();
    fixture.detectChanges();
    expect(asHarness(fixture.componentInstance).lines.length).toBe(2);
    const remove = root.querySelector('.line-card .btn-icon');
    if (!(remove instanceof HTMLButtonElement)) {
      throw new Error('missing remove button');
    }
    remove.click();
    fixture.detectChanges();
    expect(asHarness(fixture.componentInstance).lines.length).toBe(1);
  });

  it('M3 generated customer id stays editable on the add-new path', () => {
    fixture = TestBed.createComponent(OrderForm);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne('/api/orders').flush([]);
    const typed = asHarness(fixture.componentInstance);
    typed.startNewCustomer();
    fixture.detectChanges();
    const idInput = fixture.nativeElement.querySelector('#customer-id') as HTMLInputElement;
    expect(idInput.readOnly).toBe(false);
    expect(typed.form.controls.customer.controls.id.disabled).toBe(false);
  });

  it('M6 trimmed email with surrounding spaces still shows reuse warning and POST trims email', () => {
    const root = createForm();
    const typed = asHarness(fixture.componentInstance);
    typed.orders.set([
      {
        ...sampleOrder(),
        customer: { id: 'seen-cust', name: 'Seen Customer', email: 'SEEN@example.com' },
      },
    ]);
    fixture.detectChanges();
    typed.startNewCustomer();
    typed.form.controls.customer.controls.email.setValue('  SEEN@example.com  ');
    fixture.detectChanges();
    expect(root.querySelector('#customer-email-reuse')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('This email belongs to');
    typed.form.controls.customer.setValue({
      id: 'CUST-TEST01',
      name: 'Tester',
      email: '  ada@example.com  ',
    });
    typed.form.controls.externalRef.setValue('PO-trim');
    typed.form.controls.currency.setValue('GBP');
    const line = typed.form.controls.lines.at(0);
    line.controls.sku.setValue('SKU-1');
    line.controls.name.setValue('Widget');
    line.controls.quantity.setValue(2);
    line.controls.unitPrice.setValue(10);
    submit(root);
    const post = TestBed.inject(HttpTestingController).expectOne('/api/orders');
    expect(post.request.body.customer.email).toBe('ada@example.com');
    post.flush({ outcome: 'created', message: 'Created.', order: sampleOrder() });
  });

  it('M11 picked customer is sent on create POST', () => {
    const root = createForm();
    writeOrder(fixture.componentInstance, 'picked');
    submit(root);
    const post = TestBed.inject(HttpTestingController).expectOne('/api/orders');
    expect(post.request.body.customer).toEqual({
      id: 'c1',
      email: 'ada@example.com',
      name: 'Ada',
    });
    post.flush({ outcome: 'created', message: 'Created.', order: sampleOrder() });
  });

  it('M15 remove deletes the targeted line row', () => {
    const root = createForm();
    const typed = asHarness(fixture.componentInstance);
    typed.startNewCustomer();
    const addLine = [...root.querySelectorAll('button.btn')].find((b) => b.textContent?.includes('Add line'));
    (addLine as HTMLButtonElement).click();
    fixture.detectChanges();
    typed.form.controls.lines.at(0).controls.sku.setValue('DROP');
    typed.form.controls.lines.at(1).controls.sku.setValue('KEEP');
    fixture.detectChanges();
    const firstCard = root.querySelector('.line-card');
    const remove = firstCard?.querySelector('.btn-icon');
    if (!(remove instanceof HTMLButtonElement)) {
      throw new Error('missing remove on first line card');
    }
    remove.click();
    fixture.detectChanges();
    expect(typed.form.controls.lines.length).toBe(1);
    expect(typed.form.controls.lines.at(0).controls.sku.value).toBe('KEEP');
  });

  it('B1 line card height stays stable when hovering a SKU suggestion', async () => {
    vi.useFakeTimers();
    const root = createForm();
    const typed = asHarness(fixture.componentInstance);
    typed.startNewCustomer();
    fixture.detectChanges();
    const card = root.querySelector('.line-card') as HTMLElement;
    const heightBefore = Math.round(card.getBoundingClientRect().height);
    const sku = root.querySelector('#line-0-sku') as HTMLInputElement;
    sku.value = 'sh';
    sku.dispatchEvent(new Event('input', { bubbles: true }));
    vi.advanceTimersByTime(250);
    fixture.detectChanges();
    const option = root.querySelector('.suggest-list li') as HTMLLIElement;
    option.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    fixture.detectChanges();
    const heightAfter = Math.round(card.getBoundingClientRect().height);
    expect(heightAfter).toBe(heightBefore);
    const preview = root.querySelector('.line-preview-slot') as HTMLElement;
    expect(preview.getAttribute('title')).toContain('Preview:');
    expect(preview.textContent).toContain('Preview:');
    vi.useRealTimers();
  });

  it('M19 hovering a suggestion previews without committing values until pick', async () => {
    vi.useFakeTimers();
    const root = createForm();
    const typed = asHarness(fixture.componentInstance);
    typed.startNewCustomer();
    fixture.detectChanges();
    const sku = root.querySelector('#line-0-sku') as HTMLInputElement;
    sku.value = 'sh';
    sku.dispatchEvent(new Event('input', { bubbles: true }));
    vi.advanceTimersByTime(250);
    fixture.detectChanges();
    const option = root.querySelector('.suggest-list li') as HTMLLIElement;
    option.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    fixture.detectChanges();
    expect(typed.form.controls.lines.at(0).controls.name.value).toBe('');
    expect(typed.form.controls.lines.at(0).controls.unitPrice.value).toBeNull();
    expect(root.textContent).toContain('Preview:');
    option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    fixture.detectChanges();
    expect(typed.form.controls.lines.at(0).controls.sku.value).toBe('SH-40-GRN');
    vi.useRealTimers();
  });

  it('stale line suggestions do not leak onto a new row after remove and add', async () => {
    vi.useFakeTimers();
    const root = createForm();
    const typed = asHarness(fixture.componentInstance);
    typed.startNewCustomer();
    fixture.detectChanges();
    const addLine = [...root.querySelectorAll('button.btn')].find((b) =>
      b.textContent?.includes('Add line'),
    ) as HTMLButtonElement;
    addLine.click();
    addLine.click();
    fixture.detectChanges();
    const sku = root.querySelector('#line-2-sku') as HTMLInputElement;
    sku.value = 'hat';
    sku.dispatchEvent(new Event('input', { bubbles: true }));
    vi.advanceTimersByTime(250);
    fixture.detectChanges();
    expect(root.querySelectorAll('#line-2-sku ~ .suggest-list li, .line-card:nth-child(3) .suggest-list li').length).toBeGreaterThan(0);
    const removes = [...root.querySelectorAll('.line-card .btn-icon')] as HTMLButtonElement[];
    removes[2].click();
    fixture.detectChanges();
    addLine.click();
    fixture.detectChanges();
    const newSku = root.querySelector('#line-2-sku') as HTMLInputElement;
    expect(newSku.value).toBe('');
    expect(root.querySelector('.line-card:nth-child(3) .suggest-list')).toBeNull();
    vi.useRealTimers();
  });

  it('with no rep selected, submit is blocked and asks for a sales rep', () => {
    localStorage.removeItem(STAFF_KEY);
    fixture = TestBed.createComponent(OrderForm);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne('/api/orders').flush([]);
    fixture.detectChanges();
    writeOrder(fixture.componentInstance);
    submit(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();

    TestBed.inject(HttpTestingController).expectNone('/api/orders');
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('.banner-error p')?.textContent?.trim(),
    ).toBe('Select a sales rep.');
  });

  it('currency defaults to GBP and offers GBP, EUR, USD and ZAR', () => {
    const root = createForm();
    const select = root.querySelector('#currency');
    if (!(select instanceof HTMLSelectElement)) {
      throw new Error('missing #currency select');
    }
    expect([...select.options].map((option) => option.value)).toEqual(['GBP', 'EUR', 'USD', 'ZAR']);
    expect(select.value).toBe('GBP');
    expect(root.querySelector('label[for="currency"]')?.textContent?.trim()).toBe('Currency');
    expect(root.querySelector('#currency-hint')).toBeNull();
  });

  it('an untouched external ref suggestion regenerates when the customer changes', () => {
    const root = createForm();
    const typed = asHarness(fixture.componentInstance);
    const stamp = refDateStamp();
    typed.pickCustomer({ id: 'c1', name: 'Ada', email: 'ada@example.com' });
    fixture.detectChanges();
    const input = externalRefInput(root);
    expect(input.readOnly).toBe(false);
    expect(input.maxLength).toBe(64);
    expect(input.value).toMatch(new RegExp(`^ADA-${stamp}-[A-Z0-9]{4}$`));
    expect(root.querySelector('#externalRef-hint')?.textContent).toContain(
      "Suggested from customer and date. Use the client's PO number if they have one.",
    );

    const first = input.value;
    typed.pickCustomer({ id: 'c2', name: 'Globex', email: 'globex@example.com' });
    fixture.detectChanges();
    expect(input.value).toMatch(new RegExp(`^GLOBEX-${stamp}-[A-Z0-9]{4}$`));
    expect(input.value).not.toBe(first);
  });

  it('an edited external ref is kept when the customer changes', () => {
    const root = createForm();
    const typed = asHarness(fixture.componentInstance);
    typed.pickCustomer({ id: 'c1', name: 'Ada', email: 'ada@example.com' });
    fixture.detectChanges();
    setInput(root, 'externalRef', 'PO-1001');
    fixture.detectChanges();
    typed.pickCustomer({ id: 'c2', name: 'Globex', email: 'globex@example.com' });
    fixture.detectChanges();
    expect(externalRefInput(root).value).toBe('PO-1001');
  });

  it('the external ref stays the same when submit is retried', () => {
    const root = createForm();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    asHarness(fixture.componentInstance).pickCustomer({
      id: 'c1',
      name: 'Ada',
      email: 'ada@example.com',
    });
    fillLine(fixture.componentInstance);
    fixture.detectChanges();
    const ref = externalRefInput(root).value;
    expect(ref).toMatch(/^ADA-\d{8}-[A-Z0-9]{4}$/);

    submit(root);
    const http = TestBed.inject(HttpTestingController);
    const first = http.expectOne('/api/orders');
    expect(first.request.body.externalRef).toBe(ref);
    first.flush(
      { title: 'Request failed', status: 500, detail: 'The request could not be completed.' },
      { status: 500, statusText: 'Server Error' },
    );
    fixture.detectChanges();

    submit(root);
    const second = http.expectOne('/api/orders');
    expect(second.request.body.externalRef).toBe(ref);
    second.flush({ outcome: 'created', message: 'Created.', order: sampleOrder() });
    navigate.mockRestore();
  });

  it('a typed external ref is sent again when submit is retried after a 500', () => {
    const root = createForm();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    asHarness(fixture.componentInstance).pickCustomer({
      id: 'c1',
      name: 'Ada',
      email: 'ada@example.com',
    });
    fillLine(fixture.componentInstance);
    setInput(root, 'externalRef', 'PO-1001');
    fixture.detectChanges();

    submit(root);
    const http = TestBed.inject(HttpTestingController);
    const first = http.expectOne('/api/orders');
    expect(first.request.body.externalRef).toBe('PO-1001');
    first.flush(
      { title: 'Request failed', status: 500, detail: 'The request could not be completed.' },
      { status: 500, statusText: 'Server Error' },
    );
    fixture.detectChanges();

    submit(root);
    const second = http.expectOne('/api/orders');
    expect(second.request.body.externalRef).toBe('PO-1001');
    second.flush({ outcome: 'created', message: 'Created.', order: sampleOrder() });
    navigate.mockRestore();
  });

  it('a fresh form resubmits the same typed ref for the same customer as a replay', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const http = TestBed.inject(HttpTestingController);
    const ada = { id: 'c1', name: 'Ada', email: 'ada@example.com' };

    const first = createForm();
    asHarness(fixture.componentInstance).pickCustomer(ada);
    fillLine(fixture.componentInstance);
    setInput(first, 'externalRef', 'PO-1001');
    fixture.detectChanges();
    submit(first);
    const created = http.expectOne('/api/orders');
    expect(created.request.body.externalRef).toBe('PO-1001');
    created.flush({ outcome: 'created', message: 'Created.', order: sampleOrder() });

    const second = createForm();
    asHarness(fixture.componentInstance).pickCustomer(ada);
    fixture.detectChanges();
    const suggestion = externalRefInput(second).value;
    expect(suggestion).toMatch(/^ADA-\d{8}-[A-Z0-9]{4}$/);
    expect(suggestion).not.toBe('PO-1001');
    fillLine(fixture.componentInstance);
    setInput(second, 'externalRef', 'PO-1001');
    fixture.detectChanges();
    submit(second);
    const replay = http.expectOne('/api/orders');
    expect(replay.request.body.externalRef).toBe('PO-1001');
    replay.flush({
      outcome: 'existing',
      message: 'Order PO-1001 already exists. No changes were made.',
      order: sampleOrder(),
    });
    expect(navigate).toHaveBeenLastCalledWith(['/orders', 'order-1'], {
      state: {
        notice: 'Order PO-1001 already exists. No changes were made.',
        noticeKind: 'warning',
        noticeOrderId: 'order-1',
      },
    });
    navigate.mockRestore();
  });
});
