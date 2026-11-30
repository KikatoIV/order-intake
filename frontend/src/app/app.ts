import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ApiError, errorMessage } from './api/api-error';
import { InboxStore } from './inbox/inbox-store';
import { CurrentStaff } from './staff/current-staff';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
})
export class App {
  protected readonly staff = inject(CurrentStaff);
  protected readonly inbox = inject(InboxStore);

  constructor() {
    this.inbox.refresh();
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
    this.staff.select(select.value || null);
    this.inbox.refresh();
  }
}
