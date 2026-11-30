import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { ApiError, errorMessage } from '../api/api-error';
import { OrdersApi } from '../api/orders-api';
import { InboxStore } from './inbox-store';
import { formatMoney } from '../orders/money';
import { CurrentStaff } from '../staff/current-staff';

@Component({
  selector: 'app-inbox',
  imports: [DatePipe, NgTemplateOutlet, RouterLink],
  templateUrl: './inbox-page.html',
})
export class InboxPage {
  private readonly api = inject(OrdersApi);
  private readonly title = inject(Title);

  protected readonly inbox = inject(InboxStore);
  protected readonly staff = inject(CurrentStaff);
  protected readonly message = errorMessage;
  protected readonly formatMoney = formatMoney;

  protected readonly decidingId = signal<string | null>(null);
  protected readonly comments = signal<Readonly<Record<string, string>>>({});
  protected readonly itemErrors = signal<Readonly<Record<string, string>>>({});

  constructor() {
    this.title.setTitle('Inbox · Order intake');
    this.inbox.refresh();
  }

  protected onComment(id: string, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLTextAreaElement)) {
      return;
    }
    this.comments.set({ ...this.comments(), [id]: target.value });
  }

  protected decide(id: string, decision: 'accept' | 'reject'): void {
    if (this.decidingId()) {
      return;
    }
    if (!this.staff.staffId()) {
      this.itemErrors.set({ ...this.itemErrors(), [id]: 'Select a sales rep.' });
      return;
    }
    const comment = (this.comments()[id] ?? '').trim();
    this.decidingId.set(id);
    this.clearItemError(id);
    this.api.decideUpdate(id, decision, comment || undefined).subscribe({
      next: () => {
        this.inbox.remove(id);
        this.decidingId.set(null);
        const nextComments = { ...this.comments() };
        delete nextComments[id];
        this.comments.set(nextComments);
      },
      error: (error: ApiError) => {
        this.decidingId.set(null);
        this.itemErrors.set({ ...this.itemErrors(), [id]: errorMessage(error) });
      },
    });
  }

  protected moneyText(amount: number | undefined, currency: string): string {
    return typeof amount === 'number' ? formatMoney(amount, currency) : '—';
  }

  private clearItemError(id: string): void {
    if (!this.itemErrors()[id]) {
      return;
    }
    const next = { ...this.itemErrors() };
    delete next[id];
    this.itemErrors.set(next);
  }
}
