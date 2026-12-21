import { filterTabEntries, formatTabEntryMeta, type TabListEntry } from '../core/tabFilter';
import { h } from './dom';
import { claimPopup, positionPopup, releasePopup } from './popupMenu';

export interface TabListPopupOptions {
  paneCount: number;
  label?: string;
  onSelect(tabId: string): void;
  /** restoreFocus: キーボード操作（Esc / Tab）で中止した場合は true */
  onClose?(reason: 'select' | 'cancel' | 'navigate', restoreFocus: boolean, pointerTarget?: EventTarget | null): void;
}

/** 日本語 IME の変換確定中かどうかを判定する */
function isComposingEvent(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229;
}

/**
 * 絞り込み検索欄付きのタブ一覧ポップアップ。
 * PopupMenu と共通の単一表示管理・位置調整・配色を使う。
 */
export class TabListPopup {
  readonly el: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly itemsEl: HTMLElement;
  private readonly emptyEl: HTMLElement;
  private filtered: TabListEntry[] = [];
  private itemEls: HTMLElement[] = [];
  private highlightedIndex = -1;
  private closed = false;
  private readonly onDocPointer = (e: PointerEvent) => {
    if (!this.el.contains(e.target as Node)) this.close('cancel', false, e.target);
  };
  private readonly onWindowBlur = () => this.close('cancel', false);

  constructor(
    private readonly entries: readonly TabListEntry[],
    private readonly options: TabListPopupOptions,
  ) {
    claimPopup(this);
    const label = options.label ?? 'タブ一覧';
    this.input = h('input', {
      class: 'input tab-list-filter-input',
      type: 'text',
      attrs: {
        placeholder: 'タブ名で絞り込み',
        'aria-label': 'タブ名で絞り込み',
        autocomplete: 'off',
        spellcheck: 'false',
      },
    });
    const filterBox = h('div', { class: 'tab-list-filter' }, [this.input]);
    this.itemsEl = h('div', {
      class: 'tab-list-items',
      attrs: { role: 'menu', 'aria-label': label },
    });
    this.emptyEl = h('p', {
      class: 'tab-list-empty',
      text: '一致するタブはありません',
      attrs: { role: 'status' },
    });
    this.el = h(
      'div',
      {
        class: 'popup-menu tab-list-popup',
        attrs: { 'aria-label': label },
      },
      [filterBox, this.itemsEl, this.emptyEl],
    );

    this.input.addEventListener('input', () => this.renderItems());
    this.input.addEventListener('compositionend', () => this.renderItems());
    this.input.addEventListener('keydown', (e) => this.onInputKey(e));
    this.itemsEl.addEventListener('keydown', (e) => this.onListKey(e));

    this.renderItems();
    document.body.append(this.el);
    setTimeout(() => {
      if (this.closed) return;
      document.addEventListener('pointerdown', this.onDocPointer, true);
      window.addEventListener('blur', this.onWindowBlur);
    });
  }

  /** アンカー要素の下に表示し、検索欄にフォーカスする */
  showAt(anchor: HTMLElement): this {
    const availableBelow = document.documentElement.clientHeight - anchor.getBoundingClientRect().bottom - 8;
    if (availableBelow >= 160) this.el.style.maxHeight = `${Math.min(480, availableBelow)}px`;
    positionPopup(this.el, anchor, 'below');
    this.input.focus({ preventScroll: true });
    return this;
  }

  private renderItems(): void {
    const query = this.input.value;
    this.filtered = filterTabEntries(this.entries, query);
    this.highlightedIndex = query.trim() && this.filtered.length > 0 ? 0 : -1;
    this.itemEls = this.filtered.map((entry, i) => this.createItem(entry, i));
    this.itemsEl.replaceChildren(...this.itemEls);
    const empty = this.filtered.length === 0;
    this.itemsEl.hidden = empty;
    this.emptyEl.hidden = !empty;
  }

  private createItem(entry: TabListEntry, index: number): HTMLElement {
    const meta = formatTabEntryMeta(entry, this.options.paneCount);
    const fullLabel = `${entry.tab.name}${meta}`;
    const el = h(
      'div',
      {
        class: `menu-item tab-list-item${index === this.highlightedIndex ? ' is-highlighted' : ''}`,
        title: fullLabel,
        attrs: {
          role: 'menuitemcheckbox',
          tabindex: '-1',
          'aria-checked': String(entry.active),
        },
      },
      [
        h('span', { class: 'menu-check', text: entry.active ? '✓' : '' }),
        h('span', { class: 'tab-list-content' }, [
          h('span', { class: 'tab-list-name', text: entry.tab.name }),
          meta ? h('span', { class: 'tab-list-meta', text: meta }) : null,
        ]),
      ],
    );
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      this.select(entry.tab.id);
    });
    el.addEventListener('pointermove', () => el.focus({ preventScroll: true }));
    return el;
  }

  private onInputKey(e: KeyboardEvent): void {
    if (isComposingEvent(e)) return;
    switch (e.key) {
      case 'ArrowDown':
        if (this.itemEls.length > 0) this.itemEls[0].focus({ preventScroll: false });
        break;
      case 'ArrowUp':
        if (this.itemEls.length > 0) this.itemEls[this.itemEls.length - 1].focus({ preventScroll: false });
        break;
      case 'Enter':
        if (this.highlightedIndex >= 0 && this.filtered[this.highlightedIndex]) {
          this.select(this.filtered[this.highlightedIndex].tab.id);
        }
        break;
      case 'Escape':
      case 'Tab':
        this.close('cancel', true);
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  }

  private onListKey(e: KeyboardEvent): void {
    if (isComposingEvent(e)) return;
    const idx = this.itemEls.indexOf(document.activeElement as HTMLElement);
    const n = this.itemEls.length;
    switch (e.key) {
      case 'ArrowDown':
        if (n > 0) this.itemEls[(idx + 1) % n].focus({ preventScroll: false });
        break;
      case 'ArrowUp':
        if (idx === 0) this.input.focus({ preventScroll: false });
        else if (n > 0) this.itemEls[(idx - 1 + n) % n].focus({ preventScroll: false });
        break;
      case 'Home':
        if (n > 0) this.itemEls[0].focus({ preventScroll: false });
        break;
      case 'End':
        if (n > 0) this.itemEls[n - 1].focus({ preventScroll: false });
        break;
      case 'Enter':
      case ' ':
        if (idx >= 0 && this.filtered[idx]) this.select(this.filtered[idx].tab.id);
        break;
      case 'Escape':
      case 'Tab':
        this.close('cancel', true);
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  }

  private select(tabId: string): void {
    this.close('select', false);
    this.options.onSelect(tabId);
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  close(reason: 'select' | 'cancel' | 'navigate', restoreFocus = false, pointerTarget?: EventTarget | null): void {
    if (this.closed) return;
    this.closed = true;
    releasePopup(this);
    document.removeEventListener('pointerdown', this.onDocPointer, true);
    window.removeEventListener('blur', this.onWindowBlur);
    this.el.remove();
    this.options.onClose?.(reason, restoreFocus, pointerTarget);
  }
}
