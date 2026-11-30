import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Order } from '../models/order';
import { OrderList } from './order-list';

function order(id: string, externalRef: string, createdAt: string): Order {
  return {
    id,
    externalRef,
    customer: { id: 'c1', email: 'ada@example.com', name: 'Ada' },
    currency: 'GBP',
    notes: null,
    lines: [],
    subtotal: 1,
    total: 1,
    status: 'Pending',
    allowedTransitions: [],
    createdAt,
    updatedAt: createdAt,
    createdBy: { id: 's1', name: 'Ada' },
    pendingUpdateRequestCount: 0,
  };
}

describe('order list', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [OrderList],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  it('the order list keeps the server order and does not re-sort', () => {
    const fixture = TestBed.createComponent(OrderList);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/orders')
      .flush([
        order('older', 'OLDER', '2026-01-01T00:00:00Z'),
        order('newer', 'NEWER', '2026-06-01T00:00:00Z'),
      ]);
    fixture.detectChanges();

    const refs = [...(fixture.nativeElement as HTMLElement).querySelectorAll('a.ref')].map((link) =>
      link.textContent?.trim(),
    );
    expect(refs).toEqual(['OLDER', 'NEWER']);
  });

  it('the orders list has one floating create button and no empty-state create button', () => {
    const fixture = TestBed.createComponent(OrderList);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne('/api/orders').flush([]);
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('.fab-create')).toHaveLength(1);
    expect(root.querySelector('.empty .btn')).toBeNull();
    expect(root.querySelector('.empty-fill p')?.textContent?.trim()).toBe('No orders yet.');
  });
});
