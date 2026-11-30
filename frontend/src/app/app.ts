import {
  ChangeDetectorRef,
  Component,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ApiError, errorMessage } from './api/api-error';
import { InboxStore } from './inbox/inbox-store';
import { CurrentStaff } from './staff/current-staff';

const FLIP_MS = 300;

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
})
export class App {
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly repSlot = viewChild<ElementRef<HTMLElement>>('repSlot');

  protected readonly staff = inject(CurrentStaff);
  protected readonly inbox = inject(InboxStore);
  protected readonly staffModalOpen = signal(false);

  constructor() {
    effect(() => {
      if (this.staff.loaded() && !this.staff.staffId() && !this.staff.staffOnboarded()) {
        this.staffModalOpen.set(true);
      }
    });

    effect(() => {
      if (this.staffModalOpen()) {
        queueMicrotask(() => document.getElementById('sales-rep')?.focus());
      }
    });

    this.staff.load().subscribe({
      next: (people) => {
        this.staff.applyDirectory(people);
        this.inbox.refresh();
      },
      error: (error: ApiError) => this.staff.fail(errorMessage(error)),
    });
  }

  protected async onStaff(event: Event): Promise<void> {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) {
      return;
    }
    const id = select.value || null;
    const wasModal = this.staffModalOpen();

    if (!wasModal) {
      this.staff.select(id);
      this.inbox.refresh();
      return;
    }

    if (!id) {
      return;
    }

    const slot = this.repSlot()?.nativeElement;
    const from = slot?.getBoundingClientRect();
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.staff.select(id);
    this.staffModalOpen.set(false);
    this.inbox.refresh();
    this.cdr.detectChanges();

    if (!slot || !from || reduced) {
      return;
    }

    const to = slot.getBoundingClientRect();
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    slot.style.transition = 'none';
    slot.style.transform = `translate(${dx}px, ${dy}px)`;

    requestAnimationFrame(() => {
      slot.style.transition = `transform ${FLIP_MS}ms ease`;
      slot.style.transform = '';
      window.setTimeout(() => {
        slot.style.transition = '';
      }, FLIP_MS);
    });
  }
}