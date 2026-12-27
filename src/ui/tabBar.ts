import { buildTabListEntries } from '../core/tabFilter';
import type { TabStore } from '../core/tabStore';
import type { TabMeta } from '../core/types';
import { h } from './dom';
import { TAB_DRAG_TYPE } from './paneArea';
import { PopupMenu, type MenuItem } from './popupMenu';
import { TabListPopup } from './tabListPopup';

export interface TabBarActions {
  activate(id: string, focus?: boolean): void;
  close(id: string): void;
  rename(id: string): void;
  create(): void;
  move(id: string, toIndex: number): void;
  contextMenu(id: string): MenuItem[];
  /** タブを表示しているペインの番号（表示していなければ -1） */
  paneOf(id: string): number;
  /** 分割数 */
  paneCount(): number;
}

/**
 * タブバー。クリックで切り替え、ダブルクリックで名前変更、中クリック・×で閉じる、
 * ドラッグ＆ドロップで並べ替え。キーボードでは ←→ で移動、Delete で閉じる、F2 で名前変更。
 */
export class TabBar {
  readonly el: HTMLElement;
  private readonly list: HTMLElement;
  private readonly addButton: HTMLButtonElement;
  private readonly listButton: HTMLButtonElement;
  private dragId: string | null = null;
  private renderQueued = false;
  private tabListPopup: TabListPopup | null = null;
  /** ▾ ボタン押下で一覧を閉じた直後の click で再度開かないようにする（未記録は -Infinity。0 だとページ表示直後の click も無視してしまう） */
  private lastTabListClosedAt = -Infinity;

  constructor(
    private readonly store: TabStore,
    private readonly actions: TabBarActions,
  ) {
    this.list = h('div', {
      class: 'tab-list',
      attrs: { role: 'tablist', 'aria-label': '開いているタブ' },
    });
    this.addButton = h('button', {
      class: 'tab-action',
      text: '+',
      type: 'button',
      title: '新規タブ (Ctrl+N / Alt+N)',
      attrs: { 'aria-label': '新規タブ' },
      on: { click: () => this.actions.create() },
    });
    this.listButton = h('button', {
      class: 'tab-action',
      text: '▾',
      type: 'button',
      title: 'タブ一覧（名前で絞り込み）',
      attrs: { 'aria-label': 'タブ一覧', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
      on: { click: () => this.showTabList() },
    });
    this.el = h('div', { class: 'tabbar' }, [this.list, this.addButton, this.listButton]);

    // ホイールで横スクロール
    this.list.addEventListener(
      'wheel',
      (e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          this.list.scrollLeft += e.deltaY;
          e.preventDefault();
        }
      },
      { passive: false },
    );
    this.list.addEventListener('dragover', (e) => this.onDragOver(e));
    this.list.addEventListener('drop', (e) => this.onDrop(e));
    this.list.addEventListener('dragleave', (e) => {
      if (!this.list.contains(e.relatedTarget as Node)) this.clearDropMarker();
    });
    // 空き領域のダブルクリックで新規タブ
    this.list.addEventListener('dblclick', (e) => {
      if (e.target === this.list) this.actions.create();
    });

    store.events.on('change', () => this.queueRender());
    this.render();
  }

  private queueRender(): void {
    if (this.renderQueued) return;
    this.renderQueued = true;
    queueMicrotask(() => {
      this.renderQueued = false;
      this.render();
    });
  }

  render(): void {
    const activeId = this.store.activeTabId;
    const hadFocus = this.list.contains(document.activeElement);
    const existing = new Map<string, HTMLElement>();
    for (const el of Array.from(this.list.children) as HTMLElement[]) {
      existing.set(el.dataset.id ?? '', el);
    }
    const fragment: HTMLElement[] = [];
    for (const tab of this.store.all) {
      const el = existing.get(tab.id) ?? this.createTab(tab.id);
      existing.delete(tab.id);
      this.updateTab(el, tab, tab.id === activeId);
      fragment.push(el);
    }
    for (const el of existing.values()) el.remove();
    fragment.forEach((el, i) => {
      if (this.list.children[i] !== el) this.list.insertBefore(el, this.list.children[i] ?? null);
    });
    if (activeId) {
      const activeEl = this.tabElement(activeId);
      activeEl?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (hadFocus) activeEl?.focus();
    }
  }

  private tabElement(id: string): HTMLElement | null {
    return this.list.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
  }

  /** アクティブなタブ要素にフォーカスする */
  focusActive(): void {
    const id = this.store.activeTabId;
    if (id) this.tabElement(id)?.focus();
  }

  private createTab(id: string): HTMLElement {
    const label = h('span', { class: 'tab-label' });
    const pane = h('span', { class: 'tab-pane', attrs: { 'aria-hidden': 'true' } });
    const dirty = h('span', { class: 'tab-dirty', attrs: { 'aria-hidden': 'true' } });
    const close = h('button', {
      class: 'tab-close',
      text: '×',
      type: 'button',
      attrs: { tabindex: '-1', 'aria-label': 'タブを閉じる' },
    });
    const el = h(
      'div',
      {
        class: 'tab',
        dataset: { id },
        attrs: { role: 'tab', draggable: 'true', tabindex: '-1' },
      },
      [dirty, label, pane, close],
    );
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      this.actions.close(id);
    });
    el.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault(); // 中クリックの自動スクロールを抑止
    });
    el.addEventListener('auxclick', (e) => {
      if (e.button === 1) {
        e.preventDefault();
        this.actions.close(id);
      }
    });
    el.addEventListener('click', () => this.actions.activate(id));
    el.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this.actions.rename(id);
    });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.actions.activate(id);
      new PopupMenu(this.actions.contextMenu(id), { label: 'タブ' }).showAt({ x: e.clientX, y: e.clientY });
    });
    el.addEventListener('keydown', (e) => this.onTabKey(e, id));
    el.addEventListener('dragstart', (e) => {
      this.dragId = id;
      el.classList.add('dragging');
      e.dataTransfer?.setData(TAB_DRAG_TYPE, id);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });
    el.addEventListener('dragend', () => {
      this.dragId = null;
      el.classList.remove('dragging');
      this.clearDropMarker();
    });
    return el;
  }

  private updateTab(el: HTMLElement, tab: TabMeta, active: boolean): void {
    const label = el.querySelector('.tab-label') as HTMLElement;
    if (label.textContent !== tab.name) label.textContent = tab.name;
    el.title = `${tab.name}${tab.modifiedSinceFile ? '（ファイル未書き出しの変更あり）' : ''}\nダブルクリックで名前変更、中クリックで閉じる`;
    const paneIndex = this.actions.paneCount() > 1 ? this.actions.paneOf(tab.id) : -1;
    const paneEl = el.querySelector('.tab-pane') as HTMLElement;
    paneEl.textContent = paneIndex >= 0 ? String(paneIndex + 1) : '';
    paneEl.hidden = paneIndex < 0;
    if (paneIndex >= 0) el.title += `\nペイン ${paneIndex + 1} に表示中`;
    el.classList.toggle('displayed', paneIndex >= 0);
    el.classList.toggle('active', active);
    el.classList.toggle('modified', tab.modifiedSinceFile);
    el.setAttribute('aria-label', `${tab.name}${paneIndex >= 0 ? `、ペイン ${paneIndex + 1}` : ''}${tab.modifiedSinceFile ? '、ファイル未書き出し' : ''}`);
    el.setAttribute('aria-selected', String(active));
    el.setAttribute('tabindex', active ? '0' : '-1');
    el.setAttribute('aria-controls', 'editor-area');
    (el.querySelector('.tab-dirty') as HTMLElement).textContent = tab.modifiedSinceFile ? '●' : '';
  }

  private onTabKey(e: KeyboardEvent, id: string): void {
    const idx = this.store.indexOf(id);
    const tabs = this.store.all;
    let target: string | null = null;
    switch (e.key) {
      case 'ArrowRight':
        if (e.altKey && e.shiftKey) {
          this.actions.move(id, idx + 1);
          break;
        }
        target = tabs[(idx + 1) % tabs.length].id;
        break;
      case 'ArrowLeft':
        if (e.altKey && e.shiftKey) {
          this.actions.move(id, idx - 1);
          break;
        }
        target = tabs[(idx - 1 + tabs.length) % tabs.length].id;
        break;
      case 'Home':
        target = tabs[0].id;
        break;
      case 'End':
        target = tabs[tabs.length - 1].id;
        break;
      case 'Delete':
        this.actions.close(id);
        break;
      case 'F2':
        this.actions.rename(id);
        break;
      case 'Enter':
        this.actions.activate(id);
        (document.querySelector('.pane.active .cm-content') as HTMLElement | null)?.focus();
        break;
      case 'ContextMenu': {
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        new PopupMenu(this.actions.contextMenu(id), { label: 'タブ' }).showAt({ x: r.left, y: r.bottom });
        break;
      }
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (target) {
      this.actions.activate(target);
      queueMicrotask(() => this.tabElement(target)?.focus());
    }
  }

  private dropIndex(e: DragEvent): number {
    const tabs = Array.from(this.list.children) as HTMLElement[];
    for (let i = 0; i < tabs.length; i++) {
      const r = tabs[i].getBoundingClientRect();
      if (e.clientX < r.left + r.width / 2) return i;
    }
    return tabs.length;
  }

  private clearDropMarker(): void {
    for (const el of this.list.querySelectorAll('.drop-before, .drop-after')) {
      el.classList.remove('drop-before', 'drop-after');
    }
  }

  private onDragOver(e: DragEvent): void {
    if (!this.dragId) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    this.clearDropMarker();
    const idx = this.dropIndex(e);
    const tabs = this.list.children;
    if (idx < tabs.length) tabs[idx].classList.add('drop-before');
    else tabs[tabs.length - 1]?.classList.add('drop-after');
    // 端に近づいたら自動スクロール
    const r = this.list.getBoundingClientRect();
    if (e.clientX < r.left + 24) this.list.scrollLeft -= 12;
    else if (e.clientX > r.right - 24) this.list.scrollLeft += 12;
  }

  private onDrop(e: DragEvent): void {
    if (!this.dragId) return;
    e.preventDefault();
    e.stopPropagation();
    const id = this.dragId;
    let idx = this.dropIndex(e);
    const from = this.store.indexOf(id);
    if (from < idx) idx--;
    this.clearDropMarker();
    this.dragId = null;
    this.actions.move(id, idx);
  }

  private showTabList(): void {
    if (this.tabListPopup) {
      this.tabListPopup.close('cancel', true);
      return;
    }
    if (performance.now() - this.lastTabListClosedAt < 400) return;
    const opener =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : this.listButton;
    const entries = buildTabListEntries(this.store.all, this.store.activeTabId, (id) => this.actions.paneOf(id));
    this.listButton.setAttribute('aria-expanded', 'true');
    const popup = new TabListPopup(entries, {
      paneCount: this.actions.paneCount(),
      label: 'タブ一覧',
      onSelect: (id) => this.actions.activate(id, true),
      onClose: (reason, restoreFocus, pointerTarget) => {
        this.listButton.setAttribute('aria-expanded', 'false');
        if (this.tabListPopup === popup) this.tabListPopup = null;
        if (reason === 'cancel' && pointerTarget instanceof Node && this.listButton.contains(pointerTarget)) {
          this.lastTabListClosedAt = performance.now();
        }
        if (restoreFocus) {
          if (opener.isConnected) opener.focus();
          else this.listButton.focus();
        }
      },
    });
    this.tabListPopup = popup;
    popup.showAt(this.listButton);
  }
}
