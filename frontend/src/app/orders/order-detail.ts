import { DatePipe, Location } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApiError, errorMessage } from '../api/api-error';
import { OrdersApi } from '../api/orders-api';
import { Order, OrderComment } from '../models/order';
import { CurrentStaff } from '../staff/current-staff';
import { formatMoney } from './money';

@Component({
  selector: 'app-order-detail',
  imports: [DatePipe, RouterLink],
  templateUrl: './order-detail.html',
})
export class OrderDetail {
  private readonly api = inject(OrdersApi);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly title = inject(Title);

  protected readonly staff = inject(CurrentStaff);
  protected readonly order = signal<Order | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<ApiError | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly noticeKind = signal<'info' | 'warning'>('info');
  protected readonly updating = signal(false);
  protected readonly statusError = signal<string | null>(null);
  protected readonly comments = signal<OrderComment[]>([]);
  protected readonly commentsError = signal<string | null>(null);
  protected readonly commentDraft = signal('');
  protected readonly postingComment = signal(false);
  protected readonly message = errorMessage;
  protected readonly formatMoney = formatMoney;

  private request = 0;
  private commentRequest = 0;
  private currentId = '';

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id = params.get('id');
      if (!id) {
        return;
      }
      this.currentId = id;
      const notice = this.readNoticeState(id);
      this.notice.set(notice?.text ?? null);
      this.noticeKind.set(notice?.kind ?? 'info');
      this.statusError.set(null);
      this.commentDraft.set('');
      this.postingComment.set(false);
      this.load(id);
    });
  }

  protected reload(): void {
    if (this.currentId) {
      this.load(this.currentId);
    }
  }

  protected changeStatus(status: string): void {
    const current = this.order();
    if (!current || this.updating()) {
      return;
    }
    if (!this.staff.staffId()) {
      this.statusError.set('Select a sales rep.');
      return;
    }
    if (status === 'Cancelled') {
      const ok = globalThis.confirm(
        `Cancel ${current.externalRef}? This cannot be undone.`,
      );
      if (!ok) {
        return;
      }
    }
    this.updating.set(true);
    this.statusError.set(null);
    this.api.setStatus(current.id, status).subscribe({
      next: (order) => {
        this.order.set(order);
        this.updating.set(false);
        this.title.setTitle(`${order.externalRef} · Order intake`);
      },
      error: (error: ApiError) => {
        this.updating.set(false);
        this.statusError.set(errorMessage(error));
        this.reloadQuiet();
      },
    });
  }

  protected onCommentInput(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLTextAreaElement) {
      this.commentDraft.set(target.value);
    }
  }

  protected addComment(event: Event): void {
    event.preventDefault();
    const id = this.currentId;
    if (!this.staff.staffId()) {
      this.commentsError.set('Select a sales rep.');
      return;
    }
    const body = this.commentDraft().trim();
    if (!body) {
      this.commentsError.set('Enter a comment.');
      return;
    }
    if (body.length > 2000) {
      this.commentsError.set('Use 2000 characters or fewer.');
      return;
    }
    const token = this.commentRequest;
    this.postingComment.set(true);
    this.commentsError.set(null);
    this.api.addComment(id, body).subscribe({
      next: (comment) => {
        if (token !== this.commentRequest || this.currentId !== id) {
          this.postingComment.set(false);
          return;
        }
        this.comments.set([...this.comments(), comment]);
        this.commentDraft.set('');
        this.postingComment.set(false);
      },
      error: (error: ApiError) => {
        this.postingComment.set(false);
        if (this.currentId !== id) {
          return;
        }
        this.commentsError.set(errorMessage(error));
      },
    });
  }

  protected statusClass(status: string): string {
    const key = status.toLowerCase();
    if (key === 'pending' || key === 'confirmed' || key === 'fulfilled' || key === 'cancelled') {
      return key;
    }
    return 'unknown';
  }

  protected actionLabel(status: string): string {
    switch (status) {
      case 'Confirmed':
        return 'Confirm order';
      case 'Cancelled':
        return 'Cancel order';
      case 'Fulfilled':
        return 'Mark fulfilled';
      default:
        return `Set ${status}`;
    }
  }

  protected notesText(notes: string | null | undefined): string {
    const trimmed = notes?.trim() ?? '';
    return trimmed === '' ? 'No notes' : trimmed;
  }

  private load(id: string): void {
    const token = ++this.request;
    this.loading.set(true);
    this.error.set(null);
    this.api.get(id).subscribe({
      next: (order) => {
        if (token !== this.request) {
          return;
        }
        this.order.set(order);
        this.loading.set(false);
        this.title.setTitle(`${order.externalRef} · Order intake`);
        this.loadComments(id);
      },
      error: (error: ApiError) => {
        if (token !== this.request) {
          return;
        }
        this.order.set(null);
        this.comments.set([]);
        this.error.set(error);
        this.loading.set(false);
        this.title.setTitle('Order · Order intake');
      },
    });
  }

  private loadComments(id: string): void {
    const token = ++this.commentRequest;
    this.comments.set([]);
    this.commentsError.set(null);
    this.api.listComments(id).subscribe({
      next: (comments) => {
        if (token !== this.commentRequest) {
          return;
        }
        this.comments.set(comments);
      },
      error: (error: ApiError) => {
        if (token !== this.commentRequest) {
          return;
        }
        this.commentsError.set(errorMessage(error));
      },
    });
  }

  private reloadQuiet(): void {
    const id = this.currentId;
    if (!id) {
      return;
    }
    const token = ++this.request;
    this.api.get(id).subscribe({
      next: (order) => {
        if (token !== this.request) {
          return;
        }
        this.order.set(order);
        this.title.setTitle(`${order.externalRef} · Order intake`);
      },
      error: () => {
        /* keep the last good view */
      },
    });
  }

  private readNoticeState(id: string): { text: string; kind: 'info' | 'warning' } | null {
    const state = this.location.getState() as {
      notice?: unknown;
      noticeKind?: unknown;
      noticeOrderId?: unknown;
    } | null;
    if (typeof state?.notice === 'string' && state.noticeOrderId === id) {
      const kind = state.noticeKind === 'warning' ? 'warning' : 'info';
      return { text: state.notice, kind };
    }
    return null;
  }
}
