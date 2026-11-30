import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { ApiError } from '../api/api-error';
import { OrdersApi } from '../api/orders-api';
import { InboxItem, MoneySide } from '../models/order';
import { CurrentStaff } from '../staff/current-staff';

@Injectable({ providedIn: 'root' })
export class InboxStore {
  private readonly api = inject(OrdersApi);
  private readonly staff = inject(CurrentStaff);
  private readonly router = inject(Router);

  readonly items = signal<InboxItem[]>([]);
  readonly error = signal<ApiError | null>(null);
  readonly loading = signal(false);

  private request = 0;

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.refresh());
  }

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
  const raw = item as InboxItem & { orderRef?: string };
  return {
    ...item,
    externalRef: item.externalRef || raw.orderRef || '',
    comment: item.comment ?? null,
    requester: item.requester ?? { id: '', name: 'Unknown' },
    current: normalizeSide(item.current),
    proposed: normalizeSide(item.proposed),
  };
}

function normalizeSide(side: MoneySide | undefined): MoneySide {
  return {
    currency: side?.currency ?? '',
    lines: Array.isArray(side?.lines) ? [...side.lines] : [],
    ...(typeof side?.subtotal === 'number' ? { subtotal: side.subtotal } : {}),
    ...(typeof side?.total === 'number' ? { total: side.total } : {}),
  };
}
