import { describe, expect, it } from 'vitest';
import { buildTabListEntries, filterTabEntries, formatTabEntryMeta } from '../../src/core/tabFilter';
import { TabStore } from '../../src/core/tabStore';

describe('tabFilter', () => {
  function sampleEntries() {
    const store = new TabStore();
    const a = store.create({ name: 'README.md' });
    const b = store.create({ name: 'memo.txt' });
    const c = store.create({ name: 'memo.txt', modifiedSinceFile: true });
    const d = store.create({ name: '設計メモ.md' });
    const panes = new Map<string, number>([
      [a.id, 0],
      [b.id, 1],
    ]);
    return {
      ids: { a: a.id, b: b.id, c: c.id, d: d.id },
      entries: buildTabListEntries(store.all, a.id, (id) => panes.get(id) ?? -1),
    };
  }

  it('空欄または空白のみでは全件を返す', () => {
    const { entries } = sampleEntries();
    expect(filterTabEntries(entries, '')).toHaveLength(4);
    expect(filterTabEntries(entries, '   ')).toHaveLength(4);
  });

  it('英字の大文字・小文字を区別せず、部分一致で絞り込む', () => {
    const { entries, ids } = sampleEntries();
    expect(filterTabEntries(entries, 'read').map((e) => e.tab.id)).toEqual([ids.a]);
    expect(filterTabEntries(entries, 'MEMO').map((e) => e.tab.id)).toEqual([ids.b, ids.c]);
    expect(filterTabEntries(entries, '設計').map((e) => e.tab.id)).toEqual([ids.d]);
    expect(filterTabEntries(entries, '存在しない')).toEqual([]);
  });

  it('重複するタブ名・表示先ペイン・未書き出し状態を区別して表示文字列を作る', () => {
    const { entries } = sampleEntries();
    expect(entries.map((e) => e.duplicateName)).toEqual([false, true, true, false]);
    expect(entries.map((e) => e.tabNumber)).toEqual([1, 2, 3, 4]);

    // 分割時
    expect(entries.map((e) => formatTabEntryMeta(e, 2))).toEqual([
      ' — ペイン 1',
      ' — ペイン 2（タブ 2）',
      ' — 未表示（タブ 3）（ファイル未書き出し）',
      ' — 未表示',
    ]);

    // 単一ペイン時
    expect(entries.map((e) => formatTabEntryMeta(e, 1))).toEqual([
      '',
      '（タブ 2）',
      '（タブ 3）（ファイル未書き出し）',
      '',
    ]);
  });
});
