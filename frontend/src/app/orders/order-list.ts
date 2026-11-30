import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { ApiError, errorMessage } from '../api/api-error';
import { OrdersApi } from '../api/orders-api';
import { Order } from '../models/order';
import { formatMoney } from './money';

@Component({
  selector: 'app-order-list',
  imports: [DatePipe, RouterLink],
  templateUrl: './order-list.html',
})
export class OrderList {
  private readonly api = inject(OrdersApi);
  private readonly router = inject(Router);
  private readonly title = inject(Title);

  protected readonly orders = signal<Order[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<ApiError | null>(null);
  protected readonly message = errorMessage;
  protected readonly formatMoney = formatMoney;

  private request = 0;

  constructor() {
    this.title.setTitle('Orders · Order intake');
    this.load();
  }

  protected load(): void {
    const token = ++this.request;
    this.error.set(null);
    if (this.orders().length === 0) {
      this.loading.set(true);
    }
    this.api.list().subscribe({
      next: (orders) => {
        if (token !== this.request) {
          return;
        }
        this.orders.set(
          [...orders].sort(
            (left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt),
          ),
        );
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

  protected open(event: Event, id: string): void {
    const target = event.target;
    if (target instanceof Element && target.closest('a')) {
      return;
    }
    void this.router.navigate(['/orders', id]);
  }

  protected statusClass(status: string): string {
    const key = status.toLowerCase();
    if (key === 'pending' || key === 'confirmed' || key === 'fulfilled' || key === 'cancelled') {
      return key;
    }
    return 'unknown';
  }
}
