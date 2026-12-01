import { Component, ElementRef, computed, inject, OnDestroy, signal, viewChild } from '@angular/core';
import {
  AbstractControl,
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
} from '@angular/forms';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiError, applyFieldErrors, errorMessage } from '../api/api-error';
import { OrdersApi } from '../api/orders-api';
import { CreateOrderRequest, Order } from '../models/order';
import { CurrentStaff } from '../staff/current-staff';
import { generateCustomerId } from './customer-id';
import { debounceMs } from './debounce';
import { formatMoney, hasAtMostTwoDecimalPlaces, previewTotals } from './money';
import {
  CatalogCustomer,
  CatalogLine,
  customerSuggestionCatalog,
  findCustomerByEmail,
  findOrderByCustomerAndRef,
  lineSuggestionCatalog,
} from './order-catalog';
import { fuzzyTopN } from './fuzzy-match';

interface LineControls {
  sku: FormControl<string>;
  name: FormControl<string>;
  quantity: FormControl<number | null>;
  unitPrice: FormControl<number | null>;
}

interface OrderControls {
  externalRef: FormControl<string>;
  customer: FormGroup<{
    id: FormControl<string>;
    name: FormControl<string>;
    email: FormControl<string>;
  }>;
  currency: FormControl<string>;
  notes: FormControl<string>;
  changeComment: FormControl<string>;
  lines: FormArray<FormGroup<LineControls>>;
}

type CustomerMode = 'search' | 'picked' | 'new';

interface LineSuggestState {
  open: boolean;
  items: CatalogLine[];
  highlight: number;
  hoverPreview: CatalogLine | null;
  anchor: 'sku' | 'name';
}

@Component({
  selector: 'app-order-form',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './order-form.html',
})
export class OrderForm implements OnDestroy {
  private readonly api = inject(OrdersApi);
  private readonly staff = inject(CurrentStaff);
  private readonly router = inject(Router);
  private readonly formBuilder = inject(FormBuilder);
  private readonly title = inject(Title);
  private readonly formAlert = viewChild<ElementRef<HTMLElement>>('formAlert');
  private readonly reviewAlert = viewChild<ElementRef<HTMLElement>>('reviewAlert');
  private nextLineId = 1;
  private readonly lineIds = new WeakMap<AbstractControl, number>();

  protected readonly submitting = signal(false);
  protected readonly attempted = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly reviewNotice = signal<{ message: string; orderId: string } | null>(null);
  protected readonly existingOrderId = signal<string | null>(null);
  protected readonly unmatched = signal<string[]>([]);
  protected readonly formatMoney = formatMoney;

  protected readonly orders = signal<readonly Order[]>([]);
  protected readonly customerSearch = signal('');
  protected readonly customerSuggestions = signal<CatalogCustomer[]>([]);
  protected readonly customerMode = signal<CustomerMode>('search');
  protected readonly customerSuggestOpen = signal(false);
  protected readonly customerHighlight = signal(0);
  protected readonly emailReuse = signal<CatalogCustomer | null>(null);

  protected readonly lineSuggest = signal<Record<number, LineSuggestState>>({});
  protected readonly currencies = ['GBP', 'EUR', 'USD', 'ZAR'] as const;

  private readonly refDate = formatRefDate(new Date());
  private readonly refSuffix = randomRefSuffix();
  private externalRefEdited = false;

  protected readonly form: FormGroup<OrderControls> = this.formBuilder.group({
    externalRef: this.formBuilder.nonNullable.control('', requiredTrimmed(64)),
    customer: this.formBuilder.group({
      id: this.formBuilder.nonNullable.control('', requiredTrimmed(64)),
      name: this.formBuilder.nonNullable.control('', requiredTrimmed(200)),
      email: this.formBuilder.nonNullable.control('', customerEmail),
    }),
    currency: this.formBuilder.nonNullable.control('GBP', currencyCode),
    notes: this.formBuilder.nonNullable.control('', optionalMax(1000)),
    changeComment: this.formBuilder.nonNullable.control('', optionalMax(1000)),
    lines: this.formBuilder.array<FormGroup<LineControls>>([this.createLine()], {
      validators: [atLeastOneLine, uniqueSkus],
    }),
  });

  private readonly draft = signal(this.form.getRawValue());
  protected readonly preview = computed(() => previewTotals(this.draft().lines));
  protected readonly duplicateFlags = computed(() =>
    duplicateSkuFlags(this.draft().lines.map((line) => line.sku)),
  );

  protected readonly catalogCustomers = computed(() => customerSuggestionCatalog(this.orders()));
  protected readonly catalogLines = computed(() => lineSuggestionCatalog(this.orders()));

  protected readonly showChangeComment = computed(() => {
    const draft = this.draft();
    const customerId = draft.customer.id.trim();
    const ref = draft.externalRef.trim();
    return !!findOrderByCustomerAndRef(this.orders(), customerId, ref);
  });

  private readonly debouncedCustomerSearch = debounceMs((query: string) => {
    const items = this.catalogCustomers();
  const matches = fuzzyTopN(
      query,
      items,
      (c) => `${c.name} ${c.email}`,
      5,
    );
    this.customerSuggestions.set(matches);
    this.customerSuggestOpen.set(query.trim().length > 0 && matches.length > 0);
    this.customerHighlight.set(0);
  }, 250);

  private readonly debouncedLineSearch = debounceMs(
    (rowKey: number, query: string, anchor: 'sku' | 'name') => {
      const items = this.catalogLines();
      const matches = fuzzyTopN(
        query,
        items,
        (line) => `${line.sku} ${line.name}`,
        5,
      );
      const prev = this.lineSuggest();
      this.lineSuggest.set({
        ...prev,
        [rowKey]: {
          open: query.trim().length > 0 && matches.length > 0,
          items: matches,
          highlight: 0,
          hoverPreview: prev[rowKey]?.hoverPreview ?? null,
          anchor,
        },
      });
    },
    250,
  );

  constructor() {
    this.title.setTitle('New order · Order intake');
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.draft.set(this.form.getRawValue());
      this.refreshEmailReuse();
    });
    this.form.controls.customer.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.applySuggestedRef();
    });
    this.api.list().pipe(takeUntilDestroyed()).subscribe({
      next: (orders) => this.orders.set(orders),
      error: () => this.orders.set([]),
    });
  }

  ngOnDestroy(): void {
    this.debouncedCustomerSearch.cancel();
    this.debouncedLineSearch.cancel();
  }

  protected get lines(): FormArray<FormGroup<LineControls>> {
    return this.form.controls.lines;
  }

  protected onCustomerSearchInput(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) {
      return;
    }
    const value = input.value;
    this.customerSearch.set(value);
    if (this.customerMode() === 'picked') {
      return;
    }
    this.debouncedCustomerSearch(value);
  }

  protected onCustomerSearchKeydown(event: KeyboardEvent): void {
    if (!this.customerSuggestOpen()) {
      return;
    }
    const items = this.customerSuggestions();
    if (items.length === 0) {
      return;
    }
  let highlight = this.customerHighlight();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      highlight = (highlight + 1) % items.length;
      this.customerHighlight.set(highlight);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      highlight = (highlight - 1 + items.length) % items.length;
      this.customerHighlight.set(highlight);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.pickCustomer(items[highlight]);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      this.customerSuggestOpen.set(false);
    }
  }

  protected onCustomerComboboxFocusOut(event: FocusEvent): void {
    if (!this.comboboxKeepsFocus(event)) {
      this.customerSuggestOpen.set(false);
    }
  }

  protected pickCustomer(customer: CatalogCustomer): void {
    this.form.controls.customer.setValue({
      id: customer.id,
      name: customer.name,
      email: customer.email,
    });
    this.customerMode.set('picked');
    this.customerSearch.set(`${customer.name} (${customer.email})`);
    this.customerSuggestOpen.set(false);
    this.setCustomerFieldsDisabled(true);
    this.emailReuse.set(null);
    this.applySuggestedRef();
  }

  protected clearCustomerPick(): void {
    this.customerMode.set('search');
    this.customerSearch.set('');
    this.form.controls.customer.setValue({ id: '', name: '', email: '' });
    this.setCustomerFieldsDisabled(false);
    this.customerSuggestions.set([]);
    this.customerSuggestOpen.set(false);
    this.emailReuse.set(null);
    this.applySuggestedRef();
  }

  protected startNewCustomer(): void {
    const id = generateCustomerId();
    this.form.controls.customer.setValue({ id, name: '', email: '' });
    this.customerMode.set('new');
    this.customerSearch.set('');
    this.customerSuggestOpen.set(false);
    this.setCustomerFieldsDisabled(false);
    this.refreshEmailReuse();
    this.applySuggestedRef();
  }

  protected useEmailReuse(): void {
    const reuse = this.emailReuse();
    if (!reuse) {
      return;
    }
    this.pickCustomer(reuse);
  }

  protected onLineInput(rowKey: number, anchor: 'sku' | 'name', event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) {
      return;
    }
    this.debouncedLineSearch(rowKey, input.value, anchor);
  }

  protected onLineKeydown(rowKey: number, index: number, event: KeyboardEvent): void {
    const state = this.lineSuggest()[rowKey];
    if (!state?.open || state.items.length === 0) {
      return;
    }
    let highlight = state.highlight;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      highlight = (highlight + 1) % state.items.length;
      this.patchLineSuggest(rowKey, { highlight });
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      highlight = (highlight - 1 + state.items.length) % state.items.length;
      this.patchLineSuggest(rowKey, { highlight });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.applyLineCatalog(rowKey, index, state.items[highlight]);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      this.closeLineSuggest(rowKey);
    }
  }

  protected onLineComboboxFocusOut(rowKey: number, event: FocusEvent): void {
    if (!this.comboboxKeepsFocus(event)) {
      this.closeLineSuggest(rowKey);
    }
  }

  protected onLineSuggestHover(rowKey: number, line: CatalogLine): void {
    this.patchLineSuggest(rowKey, { hoverPreview: line });
  }

  protected onLineSuggestLeave(rowKey: number): void {
    this.patchLineSuggest(rowKey, { hoverPreview: null });
  }

  protected applyLineCatalog(rowKey: number, index: number, line: CatalogLine): void {
    const group = this.lines.at(index);
    group.controls.sku.setValue(line.sku);
    group.controls.name.setValue(line.name);
    group.controls.unitPrice.setValue(line.unitPrice);
    this.closeLineSuggest(rowKey);
  }

  protected lineHoverPreview(rowKey: number): CatalogLine | null {
    return this.lineSuggest()[rowKey]?.hoverPreview ?? null;
  }

  protected lineHoverPreviewTitle(rowKey: number): string | null {
    const hover = this.lineHoverPreview(rowKey);
    if (!hover) {
      return null;
    }
    const currency = this.form.controls.currency.value || '—';
    return `Preview: ${hover.sku} · ${hover.name} · ${this.formatMoney(hover.unitPrice, currency)}`;
  }

  protected lineSuggestions(rowKey: number): CatalogLine[] {
    return this.lineSuggest()[rowKey]?.items ?? [];
  }

  protected lineSuggestOpen(rowKey: number): boolean {
    return this.lineSuggest()[rowKey]?.open ?? false;
  }

  protected lineSuggestHighlight(rowKey: number): number {
    return this.lineSuggest()[rowKey]?.highlight ?? 0;
  }

  protected addLine(): void {
    this.lines.push(this.createLine());
    const index = this.lines.length - 1;
    setTimeout(() => document.getElementById(`line-${index}-sku`)?.focus());
  }

  protected removeLine(index: number): void {
    const control = this.lines.at(index);
    const rowKey = this.lineKey(control);
    this.lines.removeAt(index);
    this.lines.markAsTouched();
    const prev = { ...this.lineSuggest() };
    delete prev[rowKey];
    this.lineSuggest.set(prev);
  }

  protected lineKey(control: AbstractControl): number {
    const existing = this.lineIds.get(control);
    if (existing !== undefined) {
      return existing;
    }
    const id = this.nextLineId++;
    this.lineIds.set(control, id);
    return id;
  }

  protected onExternalRefInput(): void {
    this.externalRefEdited = true;
  }

  protected invalid(path: string): boolean {
    const control = this.form.get(path);
    return !!control && control.invalid && (control.touched || this.attempted());
  }

  protected errorText(path: string): string {
    const control = this.form.get(path);
    return control?.errors ? describeErrors(control.errors) : '';
  }

  protected describedBy(path: string, hintId: string, errorId: string): string {
    return this.invalid(path) ? `${hintId} ${errorId}` : hintId;
  }

  protected lineSkuError(index: number): string | null {
    const control = this.lines.at(index)?.controls.sku;
    if (!control) {
      return null;
    }
    const show = control.touched || this.attempted();
    if (!show) {
      return null;
    }
    if (control.errors) {
      return describeErrors(control.errors);
    }
    if (this.duplicateFlags()[index]) {
      return 'This SKU is already on the order.';
    }
    return null;
  }

  protected lineError(index: number, name: keyof LineControls): string | null {
    if (name === 'sku') {
      return this.lineSkuError(index);
    }
    const control = this.lines.at(index)?.controls[name];
    if (!control || !control.errors || !(control.touched || this.attempted())) {
      return null;
    }
    return describeErrors(control.errors);
  }

  protected linesError(): string | null {
    const server = this.lines.errors?.['server'];
    if (typeof server === 'string' && (this.attempted() || this.lines.touched)) {
      return server;
    }
    if (!this.attempted() && !this.lines.touched) {
      return null;
    }
    if (this.lines.hasError('atLeastOne')) {
      return 'Add at least one line.';
    }
    if (this.lines.hasError('duplicateSku')) {
      return 'Each line needs a different SKU.';
    }
    return null;
  }

  protected lineTotalText(index: number): string {
    const total = this.preview().lineTotals[index];
    if (total === null || total === undefined) {
      return '—';
    }
    return formatMoney(total, this.form.controls.currency.value);
  }

  protected submit(): void {
    this.formError.set(null);
    this.reviewNotice.set(null);
    this.existingOrderId.set(null);
    this.unmatched.set([]);

    if (!this.staff.staffId()) {
      this.attempted.set(true);
      this.form.markAllAsTouched();
      this.formError.set('Select a sales rep.');
      this.focusAlert();
      return;
    }

    if (this.customerMode() === 'search') {
      this.attempted.set(true);
      this.formError.set('Pick an existing customer or add a new one.');
      this.focusAlert();
      return;
    }

    if (this.form.invalid) {
      this.attempted.set(true);
      this.form.markAllAsTouched();
      this.formError.set('Some fields need attention.');
      if (this.lines.length === 0) {
        this.focusAlert();
      } else {
        this.focusFirstInvalid();
      }
      return;
    }

    this.submitting.set(true);
    this.api.create(toCreateRequest(this.form.getRawValue())).subscribe({
      next: (result) => {
        this.submitting.set(false);
        if (result.outcome === 'updateRequested') {
          this.reviewNotice.set({
            message: result.message || 'Your changes were sent to the order owner for review.',
            orderId: result.order.id,
          });
          this.focusReview();
          return;
        }
        let notice: string | null = null;
        let noticeKind: 'info' | 'warning' = 'info';
        if (result.outcome === 'created') {
          notice = 'Order created.';
        } else if (result.outcome === 'updated') {
          notice = 'Your changes were applied.';
        } else if (result.outcome === 'existing') {
          notice = result.message || 'This order already exists. No changes were made.';
          noticeKind = 'warning';
        }
        void this.router.navigate(['/orders', result.order.id], {
          state: notice
            ? { notice, noticeKind, noticeOrderId: result.order.id }
            : {},
        });
      },
      error: (error: ApiError) => {
        this.submitting.set(false);
        this.showServerError(error);
      },
    });
  }

  private applySuggestedRef(): void {
    if (this.externalRefEdited) {
      return;
    }
    const customer = this.form.controls.customer.getRawValue();
    const suggestion = suggestedExternalRef(
      customer.id,
      customer.name,
      this.refDate,
      this.refSuffix,
    );
    const control = this.form.controls.externalRef;
    if (control.value === suggestion) {
      return;
    }
    control.setValue(suggestion, { emitEvent: false });
    this.draft.set(this.form.getRawValue());
  }

  private refreshEmailReuse(): void {
    if (this.customerMode() !== 'new') {
      this.emailReuse.set(null);
      return;
    }
    const email = this.form.controls.customer.controls.email.value;
    const match = findCustomerByEmail(this.catalogCustomers(), email);
    const currentId = this.form.controls.customer.controls.id.value.trim();
    if (match && match.id.trim() !== currentId) {
      this.emailReuse.set(match);
    } else {
      this.emailReuse.set(null);
    }
  }

  private setCustomerFieldsDisabled(disabled: boolean): void {
    const action = disabled ? 'disable' : 'enable';
    this.form.controls.customer.controls.id[action]({ emitEvent: false });
    this.form.controls.customer.controls.name[action]({ emitEvent: false });
    this.form.controls.customer.controls.email[action]({ emitEvent: false });
  }

  private comboboxKeepsFocus(event: FocusEvent): boolean {
    const root = event.currentTarget;
    if (!(root instanceof HTMLElement)) {
      return false;
    }
    const next = event.relatedTarget;
    return next instanceof Node && root.contains(next);
  }

  private patchLineSuggest(rowKey: number, patch: Partial<LineSuggestState>): void {
    const prev = this.lineSuggest();
    const current = prev[rowKey] ?? {
      open: false,
      items: [],
      highlight: 0,
      hoverPreview: null,
      anchor: 'sku' as const,
    };
    this.lineSuggest.set({ ...prev, [rowKey]: { ...current, ...patch } });
  }

  private closeLineSuggest(rowKey: number): void {
    this.patchLineSuggest(rowKey, { open: false, hoverPreview: null, items: [] });
  }

  private showServerError(error: ApiError): void {
    if (error.status === 400) {
      const unmatched = applyFieldErrors(this.form, error.fieldErrors);
      this.unmatched.set(unmatched);
      this.attempted.set(true);
      this.formError.set('Some fields need attention.');
      if (unmatched.length === Object.keys(error.fieldErrors).length) {
        this.focusAlert();
      } else {
        this.focusFirstInvalid();
      }
      return;
    }

    if (error.status === 409) {
      this.formError.set(error.detail || "Those changes can't be requested.");
      this.existingOrderId.set(error.existingOrderId ?? null);
      this.focusAlert();
      return;
    }

    this.formError.set(errorMessage(error));
    this.focusAlert();
  }

  private focusFirstInvalid(): void {
    setTimeout(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  }

  private focusAlert(): void {
    setTimeout(() => this.formAlert()?.nativeElement.focus());
  }

  private focusReview(): void {
    setTimeout(() => {
      const element = this.reviewAlert()?.nativeElement;
      if (!element) {
        return;
      }
      element.focus();
      element.scrollIntoView({ block: 'start' });
    });
  }

  private createLine(): FormGroup<LineControls> {
    return this.formBuilder.group({
      sku: this.formBuilder.nonNullable.control('', requiredText()),
      name: this.formBuilder.nonNullable.control('', requiredText()),
      quantity: this.formBuilder.control<number | null>(1, positiveInteger),
      unitPrice: this.formBuilder.control<number | null>(null, nonNegativePrice),
    });
  }
}

function toCreateRequest(value: {
  externalRef: string;
  customer: { id: string; email: string; name: string };
  currency: string;
  notes: string;
  changeComment: string;
  lines: { sku: string; name: string; quantity: number | null; unitPrice: number | null }[];
}): CreateOrderRequest {
  const notes = value.notes.trim();
  const changeComment = value.changeComment.trim();
  const request: CreateOrderRequest = {
    externalRef: value.externalRef.trim(),
    customer: {
      id: value.customer.id.trim(),
      email: value.customer.email.trim(),
      name: value.customer.name.trim(),
    },
    currency: value.currency.trim().toUpperCase(),
    lines: value.lines.map((line) => ({
      sku: line.sku.trim(),
      name: line.name.trim(),
      quantity: Number(line.quantity),
      unitPrice: Number(line.unitPrice),
    })),
  };
  if (notes) {
    request.notes = notes;
  }
  if (changeComment) {
    request.changeComment = changeComment;
  }
  return request;
}

function duplicateSkuFlags(skus: readonly string[]): boolean[] {
  const keys = skus.map((sku) => sku.trim().toUpperCase());
  const counts = new Map<string, number>();
  for (const key of keys) {
    if (key === '') {
      continue;
    }
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return keys.map((key) => key !== '' && (counts.get(key) ?? 0) > 1);
}

function requiredTrimmed(max: number): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const value = typeof control.value === 'string' ? control.value.trim() : '';
    if (!value) {
      return { required: true };
    }
    if (value.length > max) {
      return { maxlength: { requiredLength: max, actualLength: value.length } };
    }
    return null;
  };
}

function requiredText(): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const value = typeof control.value === 'string' ? control.value.trim() : '';
    return value ? null : { required: true };
  };
}

function optionalMax(max: number): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const value = typeof control.value === 'string' ? control.value.trim() : '';
    if (value.length > max) {
      return { maxlength: { requiredLength: max, actualLength: value.length } };
    }
    return null;
  };
}

function customerEmail(control: AbstractControl): ValidationErrors | null {
  const value = typeof control.value === 'string' ? control.value.trim() : '';
  if (!value) {
    return { required: true };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return { email: true };
  }
  return null;
}

function currencyCode(control: AbstractControl): ValidationErrors | null {
  const value = typeof control.value === 'string' ? control.value.trim() : '';
  if (!value) {
    return { required: true };
  }
  if (!/^[A-Z]{3}$/.test(value)) {
    return { currency: true };
  }
  return null;
}

function positiveInteger(control: AbstractControl): ValidationErrors | null {
  const raw: unknown = control.value;
  if (raw === null || raw === undefined || raw === '') {
    return { required: true };
  }
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    return { positiveInteger: true };
  }
  return null;
}

function nonNegativePrice(control: AbstractControl): ValidationErrors | null {
  const raw: unknown = control.value;
  if (raw === null || raw === undefined || raw === '') {
    return { required: true };
  }
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    return { min: { min: 0, actual: value } };
  }
  if (!hasAtMostTwoDecimalPlaces(value)) {
    return { decimals: true };
  }
  return null;
}

function atLeastOneLine(control: AbstractControl): ValidationErrors | null {
  const array = control as FormArray;
  return array.length > 0 ? null : { atLeastOne: true };
}

function uniqueSkus(control: AbstractControl): ValidationErrors | null {
  const array = control as FormArray<FormGroup<LineControls>>;
  const flags = duplicateSkuFlags(array.controls.map((group) => group.controls.sku.value));
  return flags.some(Boolean) ? { duplicateSku: true } : null;
}

const REF_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const REF_SLUG_MAX = 16;

function formatRefDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}${month}${day}`;
}

function randomRefSuffix(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  let suffix = '';
  for (const byte of bytes) {
    suffix += REF_ALPHABET[byte % REF_ALPHABET.length];
  }
  return suffix;
}

function slugPart(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, REF_SLUG_MAX);
}

function suggestedExternalRef(id: string, name: string, date: string, suffix: string): string {
  const slug = slugPart(name) || slugPart(id);
  if (!slug) {
    return '';
  }
  return `${slug}-${date}-${suffix}`;
}

function describeErrors(errors: ValidationErrors): string {
  const server = errors['server'];
  if (typeof server === 'string') {
    return server;
  }
  if (errors['required']) {
    return 'This field is required.';
  }
  if (errors['email']) {
    return 'Enter a valid email address.';
  }
  if (errors['currency']) {
    return 'Use exactly 3 uppercase letters, such as GBP.';
  }
  if (errors['positiveInteger']) {
    return 'Enter a whole number greater than 0.';
  }
  if (errors['min']) {
    return 'Unit price cannot be negative.';
  }
  if (errors['decimals']) {
    return 'Use at most 2 decimal places.';
  }
  const maxlength = errors['maxlength'] as { requiredLength: number } | undefined;
  if (maxlength) {
    return `Use ${maxlength.requiredLength} characters or fewer.`;
  }
  return 'Check this field.';
}