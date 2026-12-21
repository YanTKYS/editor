import { expect, test, type Page } from '@playwright/test';
import { activeTab, editor, editorText, openApp } from './helpers';

interface AppHandle {
  layout: { count: number; active: number; tabs: (string | null)[] };
  store: { all: { id: string; name: string }[]; activeTabId: string | null };
  editor: { getContent(id: string): string };
}

async function createTabs(page: Page, items: [string, string][]) {
  for (let i = 0; i < items.length; i++) {
    if (i > 0) await page.keyboard.press('Alt+n');
    await page.keyboard.press('F2');
    await page.getByRole('dialog').getByRole('textbox').fill(items[i][0]);
    await page.keyboard.press('Enter');
    if (items[i][1]) await page.keyboard.type(items[i][1]);
  }
}

async function layoutState(page: Page) {
  return page.evaluate(() => {
    const app = (window as unknown as { __editorApp: AppHandle }).__editorApp;
    const name = (id: string | null) => (id ? (app.store.all.find((t) => t.id === id)?.name ?? '?') : null);
    return { count: app.layout.count, active: app.layout.active, tabs: app.layout.tabs.map(name) };
  });
}

const listButton = (page: Page) => page.getByRole('button', { name: 'タブ一覧', exact: true });
const filterInput = (page: Page) => page.getByRole('textbox', { name: 'タブ名で絞り込み' });
const menuItems = (page: Page) => page.locator('.tab-list-popup').getByRole('menuitemcheckbox');

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test('部分一致（大文字小文字を区別しない）・空欄・一致なし・本文検索との独立', async ({ page }) => {
  await createTabs(page, [
    ['README.md', 'alpha'],
    ['notes.txt', 'beta'],
    ['議事録.md', 'gamma'],
  ]);

  await listButton(page).click();
  await expect(filterInput(page)).toBeFocused();
  await expect(menuItems(page)).toHaveCount(3);

  // 大文字・小文字を区別しない部分一致
  await filterInput(page).fill('read');
  await expect(menuItems(page)).toHaveCount(1);
  await expect(menuItems(page).first()).toContainText('README.md');

  // 日本語部分一致
  await filterInput(page).fill('議事');
  await expect(menuItems(page)).toHaveCount(1);
  await expect(menuItems(page).first()).toContainText('議事録.md');

  // 一致なし
  await filterInput(page).fill('nope');
  await expect(menuItems(page)).toHaveCount(0);
  await expect(page.locator('.tab-list-empty')).toBeVisible();
  await expect(page.locator('.tab-list-empty')).toHaveText('一致するタブはありません');
  // 一致なしの Enter では閉じず、タブも切り替わらない
  await page.keyboard.press('Enter');
  await expect(page.locator('.tab-list-popup')).toBeVisible();
  await expect(activeTab(page)).toHaveText('議事録.md');

  // 空欄に戻すと全件表示
  await filterInput(page).fill('');
  await expect(menuItems(page)).toHaveCount(3);
  await expect(page.locator('.tab-list-empty')).toBeHidden();

  // Esc で中止すると開く前のフォーカスへ戻る
  await page.keyboard.press('Escape');
  await expect(page.locator('.tab-list-popup')).toBeHidden();
  await expect(listButton(page)).toBeFocused();

  // 絞り込みは一時的で、次に開くと空欄。本文検索パネルも開かない
  await expect(page.locator('.find-panel')).toBeHidden();
  await listButton(page).click();
  await expect(filterInput(page)).toHaveValue('');
  // 開いている状態で ▾ を再クリックすると閉じる
  await listButton(page).click();
  await expect(page.locator('.tab-list-popup')).toBeHidden();
});

test('同名タブを区別でき、別ペインのタブへ移動しても配置を変えない', async ({ page }) => {
  await createTabs(page, [
    ['memo.txt', 'first'],
    ['other.txt', 'second'],
    ['memo.txt', 'third'],
  ]);
  await page.locator('.tab').nth(0).click();
  await page.locator('.split-button[data-split="2"]').click();
  expect(await layoutState(page)).toEqual({ count: 2, active: 0, tabs: ['memo.txt', 'other.txt'] });

  // 別ペイン表示中のタブを選ぶ → そのペインへフォーカスし、配置は変えない
  await listButton(page).click();
  await filterInput(page).fill('OTHER');
  await expect(menuItems(page)).toHaveCount(1);
  await expect(menuItems(page).first()).toContainText('ペイン 2');
  await page.keyboard.press('Enter');
  expect(await layoutState(page)).toEqual({ count: 2, active: 1, tabs: ['memo.txt', 'other.txt'] });
  expect(await editorText(page)).toBe('second');
  await expect(page.locator('.pane[data-pane="1"] .cm-content')).toBeFocused();

  // 同名タブはタブ番号で区別され、未表示の側を選べる
  await listButton(page).click();
  await filterInput(page).fill('memo');
  await expect(menuItems(page)).toHaveCount(2);
  await expect(menuItems(page).nth(0)).toContainText('ペイン 1（タブ 1）');
  await expect(menuItems(page).nth(1)).toContainText('未表示（タブ 3）');
  await menuItems(page).nth(1).click();
  expect(await layoutState(page)).toEqual({ count: 2, active: 1, tabs: ['memo.txt', 'memo.txt'] });
  expect(await editorText(page)).toBe('third');
});

test('キーボードの矢印移動・Esc・IME 変換中の Enter を安全に扱う', async ({ page }) => {
  await createTabs(page, [
    ['alpha.txt', 'A'],
    ['beta.txt', 'B'],
    ['gamma.txt', 'C'],
  ]);

  await listButton(page).click();
  // 空欄で Enter を押しても誤って切り替えない
  await page.keyboard.press('Enter');
  await expect(page.locator('.tab-list-popup')).toBeVisible();
  await expect(activeTab(page)).toHaveText('gamma.txt');

  // ArrowDown → ArrowDown → Enter で 2 件目を選ぶ
  await page.keyboard.press('ArrowDown');
  await expect(menuItems(page).nth(0)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menuItems(page).nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(activeTab(page)).toHaveText('beta.txt');
  await expect(editor(page)).toBeFocused();

  // 絞り込み中に isComposing=true の Enter が来ても確定扱いしない
  await listButton(page).click();
  await filterInput(page).fill('alpha');
  const closed = await filterInput(page).evaluate((el) => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true }));
    return document.querySelector('.tab-list-popup') === null;
  });
  expect(closed).toBe(false);
  await expect(activeTab(page)).toHaveText('beta.txt');

  // 外側クリックで閉じ、クリック先（エディタ）のフォーカスを奪わない
  await editor(page).click();
  await expect(page.locator('.tab-list-popup')).toBeHidden();
  await expect(editor(page)).toBeFocused();
});

test('長いファイル名や狭幅でもペイン・タブ番号が隠れない', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  const prefix = 'very-long-project-document-name-for-checking-wrap-';
  await createTabs(page, [
    [`${prefix}first-part.txt`, '1'],
    [`${prefix}second-part.txt`, '2'],
  ]);
  await page.getByRole('menuitem', { name: '表示' }).click();
  await page.getByRole('menuitemcheckbox', { name: '2 分割' }).click();

  await listButton(page).click();
  await filterInput(page).fill('second-part');
  await expect(menuItems(page)).toHaveCount(1);
  const item = menuItems(page).first();
  await expect(item).toContainText('second-part.txt');
  await expect(item).toContainText('ペイン 1');
  const box = await item.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
