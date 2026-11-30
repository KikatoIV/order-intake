import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NavigationEnd, Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, firstValueFrom } from 'rxjs';
import { Order } from '../models/order';
import { staffIdInterceptor } from '../staff/staff-interceptor';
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

function writeOrder(component: OrderForm): void {
  const form = (
    component as unknown as {
      form: {
        controls: {
          externalRef: { setValue(value: string): void };
          customer: { setValue(value: { id: string; name: string; email: string }): void };
          currency: { setValue(value: string): void };
          lines: {
            at(index: number): {
              controls: {
                sku: { setValue(value: string): void };
                name: { setValue(value: string): void };
                quantity: { setValue(value: number): void };
                unitPrice: { setValue(value: number): void };
              };
            };
          };
        };
      };
    }
  ).form;
  form.controls.externalRef.setValue('PO-1');
  form.controls.customer.setValue({ id: 'c1', name: 'Ada', email: 'ada@example.com' });
  form.controls.currency.setValue('GBP');
  const line = form.controls.lines.at(0);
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

  function createForm(): HTMLElement {
    localStorage.setItem(STAFF_KEY, 's1');
    fixture = TestBed.createComponent(OrderForm);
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

  it('duplicate SKUs including different case block submit with a message', () => {
    fixture = TestBed.createComponent(OrderForm);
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

  it('with no rep selected, submit is blocked and asks for a sales rep', () => {
    localStorage.removeItem(STAFF_KEY);
    fixture = TestBed.createComponent(OrderForm);
    fixture.detectChanges();
    writeOrder(fixture.componentInstance);
    submit(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();

    TestBed.inject(HttpTestingController).expectNone('/api/orders');
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('.banner-error p')?.textContent?.trim(),
    ).toBe('Select a sales rep.');
  });
});
