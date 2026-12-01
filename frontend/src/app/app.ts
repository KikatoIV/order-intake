import {
  ChangeDetectorRef,
  Component,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { ApiError, errorMessage } from './api/api-error';
import { InboxStore } from './inbox/inbox-store';
import { CurrentStaff } from './staff/current-staff';

const FLIP_MS = 300;

function createFabVisible(url: string): boolean {
  const path = url.split(/[?#]/)[0];
  return path === '/orders' || path === '/inbox';
}

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
})
export class App {
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly router = inject(Router);
  private readonly repSlot = viewChild<ElementRef<HTMLElement>>('repSlot');
  private readonly repInner = viewChild<ElementRef<HTMLElement>>('repInner');

  protected readonly staff = inject(CurrentStaff);
  protected readonly inbox = inject(InboxStore);
  protected readonly staffModalOpen = signal(false);
  protected readonly showCreateFab = signal(createFabVisible(this.router.url));

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.showCreateFab.set(createFabVisible(this.router.url));
      });

    effect(() => {
      if (
        this.staff.loaded() &&
        !this.staff.staffId() &&
        !this.staff.staffOnboarded() &&
        !this.staff.loadError()
      ) {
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

  protected onStaff(event: Event): void {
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

    const inner = this.repInner()?.nativeElement;
    const first = inner?.getBoundingClientRect();
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.staff.select(id);
    this.inbox.refresh();
    this.staffModalOpen.set(false);
    this.cdr.detectChanges();

    if (!inner || !first || reduced) {
      return;
    }

    const last = inner.getBoundingClientRect();
    const dx = first.left - last.left;
    const dy = first.top - last.top;

    inner.style.transition = 'none';
    inner.style.transform = `translate(${dx}px, ${dy}px)`;
    inner.getBoundingClientRect();

    requestAnimationFrame(() => {
      inner.style.transition = `transform ${FLIP_MS}ms ease`;
      inner.style.transform = '';
      window.setTimeout(() => {
        inner.style.transition = '';
        inner.style.transform = '';
      }, FLIP_MS);
    });
  }
}