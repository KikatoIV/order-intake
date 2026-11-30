import { Routes } from '@angular/router';
import { InboxPage } from './inbox/inbox-page';
import { OrderDetail } from './orders/order-detail';
import { OrderForm } from './orders/order-form';
import { OrderList } from './orders/order-list';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'orders' },
  { path: 'orders', component: OrderList },
  { path: 'orders/new', component: OrderForm },
  { path: 'orders/:id', component: OrderDetail },
  { path: 'inbox', component: InboxPage },
  { path: '**', redirectTo: 'orders' },
];
