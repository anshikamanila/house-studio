import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const row = (page: Page, name: string) => page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
const status = (page: Page) => page.getByRole('banner').getByRole('status');
const saved = (page: Page) => expect(status(page)).toHaveText('Saved');

async function createProject(page: Page, name: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByLabel('Project name').fill(name);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

async function setField(page: Page, label: string | RegExp, value: string) {
  const field = page.getByLabel(label);
  await field.fill(value);
  await field.press('Enter');
}

/** Changes the stored record directly, as damage or another app version would. */
async function changeStored(page: Page, change: Record<string, unknown>) {
  await page.evaluate(async (fields) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('house-studio');
      request.onsuccess = () => { resolve(request.result); };
      request.onerror = () => { reject(new Error('open failed')); };
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('projects', 'readwrite');
      const store = tx.objectStore('projects');
      const all = store.getAll();
      all.onsuccess = () => {
        const record = all.result[0] as { document: object };
        store.put({ ...record, document: { ...record.document, ...fields } });
      };
      tx.oncomplete = () => { resolve(); };
      tx.onerror = () => { reject(new Error('write failed')); };
    });
    db.close();
  }, change);
}

test('AT-001: a new project survives a reload and is listed', async ({ page }) => {
  await createProject(page, 'Lake house');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lake house');
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(row(page, 'Lake house')).toBeVisible();
  await page.reload();
  await row(page, 'Lake house').getByRole('link').click();
  await expect(page.getByLabel('Floor name')).toHaveValue('Ground floor');
});

test('AT-002: rename from the dashboard and inside the project', async ({ page }) => {
  await createProject(page, 'First');
  await setField(page, 'Project name', 'Second');
  await saved(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await row(page, 'Second').getByRole('button', { name: 'Rename' }).click();
  await page.getByLabel('Project name').fill('Third');
  await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click();
  await expect(row(page, 'Third')).toBeVisible();
  await page.reload();
  await row(page, 'Third').getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Third');
});

test('AT-003: editing a duplicate leaves the original alone', async ({ page }) => {
  await createProject(page, 'Original');
  await page.getByRole('link', { name: 'Projects' }).click();
  await row(page, 'Original').getByRole('button', { name: 'Duplicate' }).click();
  await expect(page.getByText('Created “Original (copy)”.')).toBeVisible();
  await row(page, 'Original (copy)').getByRole('link').click();
  await setField(page, 'Floor name', 'Changed floor');
  await saved(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await row(page, 'Original').getByRole('link').click();
  await expect(page.getByLabel('Floor name')).toHaveValue('Ground floor');
});

test('AT-004: delete can be cancelled, then confirmed', async ({ page }) => {
  await createProject(page, 'Temporary');
  await page.getByRole('link', { name: 'Projects' }).click();
  await row(page, 'Temporary').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Keep project' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(row(page, 'Temporary')).toBeVisible();
  await row(page, 'Temporary').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete project' }).click();
  await expect(page.getByText('No projects yet.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('No projects yet.')).toBeVisible();
});

test('AT-005: changes autosave, and units change the display but not the value', async ({ page }) => {
  await createProject(page, 'Autosave');
  await setField(page, /^Floor level/, '2.85 m');
  await expect(page.getByLabel(/^Floor level/)).toHaveValue('2850');
  await page.getByLabel('Show lengths in').selectOption('m');
  await expect(page.getByLabel('Floor level (m)')).toHaveValue('2.85');
  await saved(page);
  await page.reload();
  await expect(page.getByLabel('Floor level (m)')).toHaveValue('2.85');
});

test('AT-005: leaving straight after a change still saves it', async ({ page }) => {
  await createProject(page, 'Quick exit');
  await page.getByLabel('Project name').fill('Quick exit 2');
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(row(page, 'Quick exit 2')).toBeVisible();
});

test('AT-006: a failed save is reported, blocks leaving, and can be retried', async ({ page }) => {
  await page.addInitScript(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with an explicit `this` below
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, value: unknown) {
      if ((window as { diskFull?: boolean }).diskFull) throw new DOMException('full', 'QuotaExceededError');
      return put.call(this, value);
    };
  });
  await createProject(page, 'Full disk');
  await page.evaluate(() => { (window as { diskFull?: boolean }).diskFull = true; });
  await setField(page, 'Project name', 'Still here');
  await expect(status(page)).toContainText('Not saved. This browser has no storage space left.');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Still here');

  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Leave without saving?' })).toBeVisible();
  await page.getByRole('button', { name: 'Stay' }).click();
  await expect(page.getByLabel('Project name')).toHaveValue('Still here');

  await page.evaluate(() => { (window as { diskFull?: boolean }).diskFull = false; });
  await page.getByRole('button', { name: 'Try again' }).click();
  await saved(page);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Still here');
});

test.describe('AT-007: the same project in two tabs', () => {
  test('keeps both versions when the second is saved as a copy', async ({ page, context }) => {
    await createProject(page, 'Shared');
    const other = await context.newPage();
    await other.goto(page.url());
    await setField(other, 'Project name', 'From other tab');
    await saved(other);
    await setField(page, 'Project name', 'From this tab');
    await expect(page.getByRole('heading', { name: 'This project was changed in another tab' })).toBeVisible();
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    await page.getByRole('button', { name: 'Save as a copy' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('From this tab (copy)');
    await page.getByRole('link', { name: 'Projects' }).click();
    await expect(row(page, 'From this tab (copy)')).toBeVisible();
    await expect(row(page, 'From other tab')).toBeVisible();
  });

  test('can discard and open the other version', async ({ page, context }) => {
    await createProject(page, 'Shared');
    const other = await context.newPage();
    await other.goto(page.url());
    await setField(other, 'Project name', 'From other tab');
    await saved(other);
    await setField(page, 'Project name', 'From this tab');
    await page.getByRole('button', { name: 'Discard my changes' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('From other tab');
    await setField(page, 'Project name', 'Continued');
    await saved(page);
  });

  test('does not bring back a project deleted in the other tab', async ({ page, context }) => {
    await createProject(page, 'Doomed');
    const other = await context.newPage();
    await other.goto('/');
    await row(other, 'Doomed').getByRole('button', { name: 'Delete' }).click();
    await other.getByRole('button', { name: 'Delete project' }).click();
    await expect(other.getByText('No projects yet.')).toBeVisible();
    await setField(page, 'Project name', 'Mine');
    await expect(page.getByRole('heading', { name: 'This project was deleted in another tab' })).toBeVisible();
    await page.getByRole('button', { name: 'Discard my version' }).click();
    await expect(page.getByText('No projects yet.')).toBeVisible();
  });
});

test('AT-008: damaged and newer projects explain themselves and can be downloaded', async ({ page }) => {
  await createProject(page, 'Broken');
  await changeStored(page, { floors: 'gone' });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'This project is damaged' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download project data' }).click();
  const data = JSON.parse(await readFile(await (await download).path(), 'utf8')) as Record<string, unknown>;
  expect(data).toMatchObject({ name: 'Broken', floors: 'gone' });

  await changeStored(page, { schemaVersion: 42 });
  await page.reload();
  await expect(page.getByText('file version 42')).toBeVisible();
});

test('AT-009, AT-010: undo, redo and refused values', async ({ page }) => {
  await createProject(page, 'History');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();

  await setField(page, 'Floor name', '   ');
  await expect(page.getByText('Enter a name.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await page.getByLabel('Floor name').press('Escape');
  await expect(page.getByLabel('Floor name')).toHaveValue('Ground floor');

  await setField(page, /^Floor level/, 'tall');
  await expect(page.getByText('Enter a length, such as 150 or 0.15 m.')).toBeVisible();
  await page.getByLabel(/^Floor level/).press('Escape');

  await setField(page, 'Floor name', 'Level 0');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByLabel('Floor name')).toHaveValue('Ground floor');
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(page.getByLabel('Floor name')).toHaveValue('Level 0');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByLabel('Floor name')).toHaveValue('Ground floor');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(page.getByLabel('Floor name')).toHaveValue('Level 0');
  await saved(page);
});

/** Lowest text contrast on the page, using each element's nearest solid background. */
const lowestContrast = (page: Page) => page.evaluate(() => {
  const parse = (colour: string) => (colour.match(/[\d.]+/g) ?? []).map(Number);
  const luminance = (rgb: number[]) => {
    const [r = 0, g = 0, b = 0] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  let lowest = { ratio: 21, text: '' };
  for (const element of document.querySelectorAll<HTMLElement>('body *')) {
    const text = [...element.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? '').join('').trim();
    if (!text || !element.checkVisibility() || element.closest(':disabled')) continue;
    let behind: Element | null = element;
    while (behind && parse(getComputedStyle(behind).backgroundColor)[3] === 0) behind = behind.parentElement;
    const a = luminance(parse(getComputedStyle(element).color).slice(0, 3));
    const b = luminance(parse(getComputedStyle(behind ?? document.body).backgroundColor).slice(0, 3));
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < lowest.ratio) lowest = { ratio, text };
  }
  return lowest;
});

test('AT-013: the theme is kept, and text contrast meets AA in both', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await createProject(page, 'Contrast');
  await setField(page, 'Floor name', ' ');
  for (const theme of ['light', 'dark']) {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const workspace = await lowestContrast(page);
    expect(workspace.ratio, `${theme}: ${workspace.text}`).toBeGreaterThanOrEqual(4.5);
    if (theme === 'light') await page.getByRole('button', { name: 'Use dark mode' }).click();
  }
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await row(page, 'Contrast').getByRole('button', { name: 'Delete' }).click();
  for (const theme of ['dark', 'light']) {
    const dashboard = await lowestContrast(page);
    expect(dashboard.ratio, `${theme}: ${dashboard.text}`).toBeGreaterThanOrEqual(4.5);
    if (theme === 'dark') {
      await page.getByRole('button', { name: 'Keep project' }).click();
      await page.getByRole('button', { name: 'Use light mode' }).click();
      await row(page, 'Contrast').getByRole('button', { name: 'Delete' }).click();
    }
  }
});

test('AT-014: the dashboard works by keyboard alone', async ({ page, browserName }) => {
  // Safari moves between links and buttons with Option+Tab unless the user changes a setting.
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  const tabTo = async (name: string) => {
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press(tab);
      const focused = page.locator(':focus');
      if ((await focused.count()) === 0) continue;
      const label = (await focused.getAttribute('aria-label')) ?? (await focused.textContent());
      if (label !== name) continue;
      expect(await focused.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('solid');
      return;
    }
    throw new Error(`Could not reach "${name}" by keyboard`);
  };

  await page.goto('/');
  await tabTo('New project');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Keys');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Keys');
  await tabTo('Projects');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Keys')).toBeVisible();

  await tabTo('Rename Keys');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Keyboard');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Keyboard')).toBeVisible();

  await tabTo('Duplicate Keyboard');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Keyboard (copy)')).toBeVisible();

  await tabTo('Delete Keyboard');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(row(page, 'Keyboard')).toBeVisible();
});

test('small windows show a notice', async ({ page }) => {
  await createProject(page, 'Small');
  const notice = page.getByText('This window is smaller than House Studio is designed for.');
  await expect(notice).toBeHidden();
  await page.setViewportSize({ width: 1100, height: 800 });
  await expect(notice).toBeVisible();
});
