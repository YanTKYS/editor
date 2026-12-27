import type { TabMeta } from './types';

export interface TabListEntry {
  tab: TabMeta;
  /** 1 始まりのタブ番号（TabStore.all 上の位置） */
  tabNumber: number;
  /** 同じ表示名のタブが複数あるか */
  duplicateName: boolean;
  /** 表示先ペイン番号（0 始まり、未表示なら -1） */
  pane: number;
  /** アクティブタブか */
  active: boolean;
}

/** 開いているタブから、表示先ペインと重複判定を付けた一覧を作る */
export function buildTabListEntries(
  tabs: readonly TabMeta[],
  activeTabId: string | null,
  paneOf: (id: string) => number,
): TabListEntry[] {
  const counts = new Map<string, number>();
  for (const t of tabs) counts.set(t.name, (counts.get(t.name) ?? 0) + 1);
  return tabs.map((tab, i) => ({
    tab,
    tabNumber: i + 1,
    duplicateName: (counts.get(tab.name) ?? 0) > 1,
    pane: paneOf(tab.id),
    active: tab.id === activeTabId,
  }));
}

/**
 * 表示名（ファイル名）の部分一致で絞り込む。英字は大文字・小文字を区別しない。
 * 空欄（空白のみを含む）では全件を返す。
 */
export function filterTabEntries(entries: readonly TabListEntry[], query: string): TabListEntry[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return entries.slice();
  return entries.filter((entry) => entry.tab.name.toLowerCase().includes(normalized));
}

/** 一覧表示の補足ラベル（表示先ペイン・重複時のタブ番号・ファイル未書き出し状態） */
export function formatTabEntryMeta(entry: TabListEntry, paneCount: number): string {
  const location = paneCount > 1 ? (entry.pane >= 0 ? ` — ペイン ${entry.pane + 1}` : ' — 未表示') : '';
  const dup = entry.duplicateName ? `（タブ ${entry.tabNumber}）` : '';
  const dirty = entry.tab.modifiedSinceFile ? '（ファイル未書き出し）' : '';
  return `${location}${dup}${dirty}`;
}
