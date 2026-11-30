import { Injectable, inject, signal } from '@angular/core';
import { ApiError } from '../api/api-error';
import { OrdersApi } from '../api/orders-api';
import { InboxItem, OrderSnapshot } from '../models/order';
import { CurrentStaff } from '../staff/current-staff';

@Injectable({ providedIn: 'root' })
export class InboxStore {
  private readonly api = inject(OrdersApi);
  private readonly staff = inject(CurrentStaff);

  readonly items = signal<InboxItem[]>([]);
  readonly error = signal<ApiError | null>(null);
  readonly loading = signal(false);

  private request = 0;

  refresh(): void {
    const token = ++this.request;
    if (!this.staff.staffId()) {
      this.items.set([]);
      this.error.set(null);
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    this.api.inbox().subscribe({
      next: (items) => {
        if (token !== this.request) {
          return;
        }
        this.items.set(items.map(normalizeItem));
        this.loading.set(false);
      },
      error: (error: ApiError) => {
        if (token !== this.request) {
          return;
        }
        this.error.set(error);
        this.loading.set(false);
      },
    });
  }

  remove(id: string): void {
    this.items.set(this.items().filter((item) => item.id !== id));
  }
}

function normalizeItem(item: InboxItem): InboxItem {
  return {
    ...item,
    current: normalizeSide(item.current),
    proposed: normalizeSide(item.proposed),
  };
}

function normalizeSide(side: OrderSnapshot | undefined): OrderSnapshot {
  const customer = side?.customer;
  return {
    customer: {
      id: customer?.id ?? '',
      email: customer?.email ?? '',
      name: customer?.name ?? '',
    },
    currency: side?.currency ?? '',
    notes: side?.notes ?? null,
    lines: Array.isArray(side?.lines) ? [...side.lines] : [],
    ...(typeof side?.subtotal === 'number' ? { subtotal: side.subtotal } : {}),
    ...(typeof side?.total === 'number' ? { total: side.total } : {}),
  };
}
