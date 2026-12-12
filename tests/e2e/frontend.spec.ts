import { test, expect, type Page } from '@playwright/test';

/**
 * End-to-end tests for the Vue front-end against a real tt-rss instance.
 *
 * These need a running backend (`index.php` serving the built Vue app, talking
 * to `backend.php`) with the seeded test data. Set E2E_BASE_URL to point at it.
 * The whole file is skipped when that instance is not reachable, so it never
 * breaks a unit-test run.
 *
 * Credentials come from E2E_USER / E2E_PASSWORD (default admin / password,
 * which is the seeded tt-rss admin).
 */

const USER = process.env.E2E_USER ?? 'admin';
const PASSWORD = process.env.E2E_PASSWORD ?? 'password';

async function backendReachable(page: Page): Promise<boolean> {
  try {
    const response = await page.request.get('/index.php', { timeout: 5000 });
    return response.ok();
  } catch {
    return false;
  }
}

/** Log in through the Vue login form, or adopt an existing session. */
async function login(page: Page): Promise<void> {
  await page.goto('/index.php');

  const shell = page.locator('.feed-list');

  // In single-user mode the shell is served to an already-authenticated
  // session. Wait for it; fall back to the login form only if it never appears
  // (the form briefly renders before the session is adopted, so we must not
  // act on it while the shell is on its way).
  try {
    await expect(shell).toBeVisible({ timeout: 15000 });
    return;
  } catch {
    // No existing session: sign in.
  }

  await page.getByLabel('Username').fill(USER);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(shell).toBeVisible({ timeout: 15000 });
}

/** Expand a feed-tree category group so its feeds become visible. */
async function expandCategory(page: Page, title: string): Promise<void> {
  const header = page
    .locator('.feed-list .v-list-group__header')
    .filter({ hasText: title })
    .first();
  // The tree loads its feeds just after login, so wait for the group first.
  await header.waitFor({ state: 'visible', timeout: 15000 });
  // The Special group starts expanded; clicking it would collapse it.
  const isOpen = await header.evaluate((el) =>
    el.parentElement?.classList.contains('v-list-group--open')
  );

  if (isOpen === true) return;

  // Categories expand from their accessible +/- button. Special, Labels and
  // Uncategorized still toggle from the group row itself.
  const toggle = header.locator('.category-toggle');
  if ((await toggle.count()) > 0) {
    await toggle.first().click();
  } else {
    await header.click();
  }
}

/** Open the legacy Search... dialog from the actions menu and run a query. */
async function searchArticles(page: Page, term: string): Promise<void> {
  await page.locator('.toolbar-right button[title="Actions"]').click();
  await page
    .locator('.v-overlay-container .v-list-item')
    .filter({ hasText: 'Search...' })
    .first()
    .click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Search articles...').fill(term);
  await dialog.getByRole('button', { name: 'Search' }).click();
}

/** Open Preferences from the legacy actions menu. */
async function openPreferences(page: Page): Promise<void> {
  await page.locator('.toolbar-right button[title="Actions"]').click();
  await page
    .locator('.v-overlay-container .v-list-item')
    .filter({ hasText: 'Preferences...' })
    .first()
    .click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

test.describe('Vue front-end', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!(await backendReachable(page)), 'no tt-rss backend reachable at baseURL');
  });

  test('logs in and shows the three-pane shell', async ({ page }) => {
    await login(page);
    await expect(page.locator('.feed-list')).toBeVisible();
    await expect(page.locator('.toolbar .toolbar-feed-title')).toBeVisible();
  });

  test('lists seeded feeds and loads headlines when a feed is selected', async ({ page }) => {
    await login(page);

    // The seeded "Hacker News" feed is nested in the "Technology" category, so
    // expand that group before clicking it.
    await expandCategory(page, 'Technology');

    const feed = page.getByText('Hacker News', { exact: true });
    await expect(feed).toBeVisible({ timeout: 15000 });
    await feed.click();

    await expect(
      page.getByText('Show HN: I built a distributed task queue in Rust')
    ).toBeVisible({ timeout: 15000 });
  });

  test('editing the active feed opens the Edit Feed tab with that feed', async ({ page }) => {
    await login(page);

    if (!((await page.locator('.sidebar').getAttribute('class')) ?? '').includes('open')) {
      await page.getByRole('button', { name: 'Toggle sidebar' }).click();
    }

    await expandCategory(page, 'Technology');
    if (!((await page.locator('.sidebar').getAttribute('class')) ?? '').includes('open')) {
      await page.getByRole('button', { name: 'Toggle sidebar' }).click();
    }
    await page.locator('.feed-list').getByText('Hacker News', { exact: true }).click();
    await expect(page.locator('.toolbar-feed-title')).toHaveText('Hacker News', { timeout: 15000 });

    await page.locator('.toolbar-right button').last().click();
    await page
      .locator('.v-overlay-container .v-list-item')
      .filter({ hasText: 'Edit this feed' })
      .first()
      .click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.v-tab--selected')).toHaveText('Edit Feed');
    await expect(dialog.getByLabel('Title')).toHaveValue('Hacker News');
  });

  test('opens the preferences dialog and shows the Plugins tab', async ({ page }) => {
    await login(page);
    await openPreferences(page);

    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('tab', { name: 'Plugins' }).click();
    await expect(page.locator('.plugin-list .v-list-item').first()).toBeVisible({ timeout: 15000 });
  });

  test('opens the keyboard-shortcuts help', async ({ page }) => {
    await login(page);
    await page.locator('.toolbar-right button').last().click();
    await page.locator('.v-overlay-container .v-list-item').filter({ hasText: 'Keyboard shortcuts' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    // The dialog title and the help content both mention "Keyboard shortcuts".
    await expect(page.getByRole('dialog').getByText('Keyboard shortcuts').first()).toBeVisible();
  });

  test('renders an icon (or RSS fallback) for each seeded feed', async ({ page }) => {
    await login(page);
    await expandCategory(page, 'Technology');
    await expect(page.getByText('Hacker News', { exact: true })).toBeVisible({ timeout: 15000 });

    // Each feed row shows either its real icon or the RSS glyph fallback once
    // the icon request settles (the seed data has no cached icons, so the
    // glyph is the expected steady state here).
    const rows = page.locator('.feed-list .v-list-item').filter({ hasText: /Hacker News|Ars Technica/ });
    const count = await rows.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const row = rows.nth(i);
      await expect(row.locator('.feed-icon, .mdi-rss').first()).toBeVisible();
    }
  });

  test('opens an article in the reading pane', async ({ page }) => {
    await login(page);
    // Search covers the selected view, so search All articles.
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();
    // Search finds the article regardless of read state, unlike the default
    // (adaptive) list which hides articles earlier tests marked read.
    await searchArticles(page, 'PostgreSQL');

    const headline = page.getByText('PostgreSQL 18 released with major performance improvements');
    await expect(headline).toBeVisible({ timeout: 15000 });
    await headline.click();

    // The reading pane (ArticleView) shows the article body and its actions.
    await expect(page.getByText('View Original')).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: 'Mark above as read' })).toBeVisible();
  });

  test('bulk-selects headlines and marks them read', async ({ page }) => {
    await login(page);
    // Use Ars Technica: no other test reads its articles, and marking read
    // removes them from the default (unread) view.
    await expandCategory(page, 'Technology');
    await page.getByText('Ars Technica', { exact: true }).click();
    await expect(
      page.getByText('Apple announces new M5 chip with 40% faster neural engine')
    ).toBeVisible({ timeout: 15000 });

    // The Select menu offers All/Unread/Invert/None; pick "All".
    await page.getByRole('button', { name: 'Select' }).click();
    await page.locator('.v-overlay-container .v-list-item').filter({ hasText: 'All' }).first().click();

    await expect(page.locator('.bulk-count')).toHaveText(/selected/);
    await page.getByRole('button', { name: 'Mark read' }).click();
    // The action reports success through the app snackbar.
    await expect(page.locator('.v-snackbar')).toContainText(/marked as read/i, { timeout: 10000 });
  });

  test('marks a feed as read from its row action', async ({ page }) => {
    await login(page);
    await expandCategory(page, 'Technology');

    // The per-feed action buttons sit in the row; "Mark feed as read" calls the
    // backend catchup and reports through the snackbar.
    const row = page.locator('.feed-list .v-list-item').filter({ hasText: 'The Register' }).first();
    await expect(row).toBeVisible({ timeout: 15000 });
    // CONFIRM_FEED_CATCHUP defaults to on, like the legacy client.
    page.once('dialog', (dialog) => dialog.accept());
    await row.getByRole('button', { name: 'Mark feed as read' }).click();

    await expect(page.locator('.v-snackbar')).toContainText(/marked as read/i, { timeout: 10000 });
  });

  test('renders article attachments (enclosures)', async ({ page }) => {
    await login(page);

    // Use the "All Articles" special feed: it includes read articles, so this
    // test does not depend on running before the one that opens an article.
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();

    const headline = page.getByText('Show HN: I built a distributed task queue in Rust');
    await expect(headline).toBeVisible({ timeout: 15000 });
    await headline.click();

    // The seeded article has an mp4 enclosure (played inline) and an image
    // enclosure (shown as a link).
    const attachments = page.locator('.article-attachments');
    await expect(attachments).toBeVisible({ timeout: 15000 });
    await expect(attachments.locator('video')).toHaveCount(1);
    await expect(attachments.locator('a')).toContainText('Thumbnail');
  });

  test('bulk-sets a score on the selected headlines', async ({ page }) => {
    await login(page);
    // Use All articles so earlier tests marking articles read cannot hide them.
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();
    await expect(page.locator('.headlines-list-content .v-list-item').first()).toBeVisible({
      timeout: 15000,
    });

    await page.getByRole('button', { name: 'Select' }).click();
    await page.locator('.v-overlay-container .v-list-item').filter({ hasText: 'All' }).first().click();
    await expect(page.locator('.bulk-count')).toHaveText(/selected/);

    // The score prompt is a native dialog; answer it, then expect success.
    page.once('dialog', (dialog) => dialog.accept('5'));
    await page.getByRole('button', { name: 'Set score' }).click();
    await expect(page.locator('.v-snackbar')).toContainText(/score set/i, { timeout: 10000 });
  });

  test('stars a headline and it appears in the Starred feed', async ({ page }) => {
    await login(page);
    // Use "All Articles" so the row is present regardless of read state.
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();

    const row = page.locator('.headlines-list-content .v-list-item').first();
    await expect(row).toBeVisible({ timeout: 15000 });
    const title = (await row.locator('.hl-title-link').innerText()).trim();

    // The theme hides the star control until the row is hovered.
    await row.hover();
    await row.getByRole('button', { name: 'Star' }).click();
    await page.locator('.feed-list').getByText('Starred articles', { exact: true }).click();
    const starred = page.locator('.headlines-list-content .v-list-item').filter({ hasText: title });
    await expect(starred).toHaveCount(1, { timeout: 15000 });

    // Unstar it again; the button flips back and the article leaves the feed on
    // the next load (the list is not re-fetched in place).
    await starred.first().hover();
    await starred.first().getByRole('button', { name: 'Unstar' }).click();
    await page.reload();
    await page.locator('.toolbar .toolbar-feed-title').waitFor({ timeout: 15000 });
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('Starred articles', { exact: true }).click();
    await expect(
      page.locator('.headlines-list-content .v-list-item').filter({ hasText: title })
    ).toHaveCount(0, { timeout: 15000 });
  });

  test('selecting a category shows its feeds\' articles', async ({ page }) => {
    await login(page);
    // The "Technology" category holds Hacker News, The Register and Ars Technica.
    const header = page.locator('.feed-list .v-list-group__header').filter({ hasText: 'Technology' }).first();
    await header.waitFor({ state: 'visible', timeout: 15000 });

    // Selecting the category must request the category itself (cat=1), not
    // one of its member feeds.
    const categoryView = page.waitForResponse((response) => {
      const body = response.request().postData() ?? '';
      return body.includes('op=Feeds') && body.includes('method=view') && body.includes('cat=1');
    });
    await header.click();
    await categoryView;

    // The category's list is populated (the request above proves it asked for
    // the category rather than a single feed; the rows depend on read state).
    const titles = page.locator('.headlines-list-content .v-list-item-title');
    await expect(titles.first()).toBeVisible({ timeout: 15000 });
  });

  test('the Starred feed lists exactly the starred articles', async ({ page }) => {
    await login(page);
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('Starred articles', { exact: true }).click();

    // The seed stars articles 3, 8 and 11; the feed must show exactly those
    // and nothing else (verifies the special-feed id maps to the right view).
    const titles = page.locator('.headlines-list-content .v-list-item-title');
    await expect(titles).toHaveCount(3, { timeout: 15000 });
    await expect(titles).toContainText(['The rise of WebAssembly in server-side applications']);
  });

  test('the label feed lists the labelled articles', async ({ page }) => {
    await login(page);
    await expandCategory(page, 'Labels');
    // Selecting the label must request the synthetic label feed id
    // (LABEL_BASE_INDEX - 1 - labelId), not the raw id (which the backend would
    // treat as a regular feed). Wait for that request before touching the
    // toolbar: its re-render would otherwise close the view-mode menu.
    const labelView = page.waitForResponse((response) => {
      const body = response.request().postData() ?? '';
      if (!body.includes('op=Feeds') || !body.includes('method=view')) return false;
      return Number(new URLSearchParams(body).get('feed')) < -1024;
    });
    await page.locator('.feed-list').getByText('test-label-1', { exact: true }).click();
    const request = await labelView;

    // The backend treats ids below LABEL_BASE_INDEX (-1024) as labels; the raw
    // positive label id would be requested as a regular feed.
    const feedParam = new URLSearchParams(request.request().postData() ?? '').get('feed');
    expect(Number(feedParam)).toBeLessThan(-1024);

    // The adapter/backend mapping is what this test guards; the exact number
    // of rows also depends on read state left by earlier tests, so assert that
    // every listed article is one of the labelled ones.
    const titles = page.locator('.headlines-list-content .v-list-item-title');
    await expect(titles.first()).toBeVisible({ timeout: 15000 });

    const labelled = [
      'Show HN: I built a distributed task queue in Rust',
      'New battery technology could double electric vehicle range',
    ];
    for (const text of await titles.allInnerTexts()) {
      expect(labelled.some((title) => text.trim().startsWith(title))).toBe(true);
    }
  });

  test('shows a feed update error in the toolbar', async ({ page }) => {
    await login(page);
    // The seed marks Hacker News (feed 1) with a last_error; opening it shows
    // the error icon next to the feed title.
    await expandCategory(page, 'Technology');
    await page.getByText('Hacker News', { exact: true }).click();

    const errorIcon = page.locator('.toolbar-center .v-icon.mdi-alert-circle');
    await expect(errorIcon).toBeVisible({ timeout: 15000 });
    await expect(errorIcon).toHaveAttribute('title', /error|not found/i);
  });

  test('toggles combined display mode', async ({ page }) => {
    await login(page);
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();
    await expect(page.locator('.headlines-list-content .v-list-item').first()).toBeVisible({
      timeout: 15000,
    });

    // No inline content in the default (three-pane) layout.
    await expect(page.locator('.headline-content')).toHaveCount(0);

    // Toggle combined mode from the toolbar's action menu.
    await page.locator('.toolbar-right button').last().click();
    await page.locator('.v-overlay-container .v-list-item').filter({ hasText: 'Toggle combined mode' }).first().click();

    // Every loaded headline now renders its body inline, with its feed label.
    await expect(page.locator('.headline-content').first()).toBeVisible({ timeout: 10000 });
    const count = await page.locator('.headlines-list-content .v-list-item').count();
    await expect(page.locator('.headline-content')).toHaveCount(count);
    await expect(page.locator('.headline-feed-label').first()).toBeVisible();

    // Combined mode keeps the feed tree in flow next to the list: neither the
    // tree nor its splitter may collapse into a closed drawer.
    await expect(page.locator('#feeds-holder')).toBeVisible();
    await expect(page.locator('#feeds-holder_splitter')).toBeVisible();

    // Turn it back off: it is a persisted preference, so leaving it on would
    // change the layout for later tests.
    await page.locator('.toolbar-right button').last().click();
    await page.locator('.v-overlay-container .v-list-item').filter({ hasText: 'Toggle combined mode' }).first().click();
    await expect(page.locator('.headline-content')).toHaveCount(0, { timeout: 10000 });
  });

  test('shows the article image preview in combined mode', async ({ page }) => {
    await login(page);
    // Search covers the selected view, so search All articles.
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();

    // Search finds the seeded article with an image enclosure regardless of
    // read state.
    await searchArticles(page, 'distributed task queue');
    await expect(page.locator('.headlines-list-content .v-list-item').first()).toBeVisible({
      timeout: 15000,
    });

    await page.locator('.toolbar-right button').last().click();
    await page.locator('.v-overlay-container .v-list-item').filter({ hasText: 'Toggle combined mode' }).first().click();

    const preview = page.locator('.headline-image-preview');
    await expect(preview.first()).toBeVisible({ timeout: 10000 });
    await expect(preview.first()).toHaveAttribute('src', /hqdefault\.jpg/);

    // Reset the preference.
    await page.locator('.toolbar-right button').last().click();
    await page.locator('.v-overlay-container .v-list-item').filter({ hasText: 'Toggle combined mode' }).first().click();
    await expect(page.locator('.headline-content')).toHaveCount(0, { timeout: 10000 });
  });

  test('the empty-state notice opens the feeds-with-update-errors dialog', async ({ page }) => {
    await login(page);
    await expandCategory(page, 'Special');
    // The seed has no published articles, so this view renders the notice.
    await page.locator('.feed-list').getByText('Published articles', { exact: true }).click();

    const link = page.getByRole('link', { name: /Some feeds have update errors/i });
    await expect(link).toBeVisible({ timeout: 15000 });
    await link.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Feeds with update errors');
    // seed.sql marks feed 1 with this update error.
    await expect(dialog).toContainText('HTTP 404 Not Found');

    // Rows open the feed editor, like the legacy dialog's title link did.
    await dialog.getByRole('listitem').first().click();
    const editor = page.getByRole('dialog').filter({ hasText: 'Hacker News' });
    await expect(editor).toBeVisible();
    // The editor shows the site URL; the feed URL is not editable.
    await expect(editor.getByLabel('Site URL')).toHaveValue(/news\.ycombinator\.com/);
    await expect(editor.getByLabel('Feed URL')).toHaveCount(0);
    await editor.getByRole('button', { name: 'Close' }).click();
  });

  test('marks the articles below one as read', async ({ page }) => {
    await login(page);
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();

    // Open the first article and mark everything below it read. The exact count
    // depends on what earlier tests read, so assert the action reports a result
    // rather than a fixed number.
    const rows = page.locator('.headlines-list-content .v-list-item');
    await expect(rows.first()).toBeVisible({ timeout: 15000 });
    await rows.first().locator('.headline-title').click();

    await page.getByRole('button', { name: 'Mark below as read' }).click();
    await expect(page.locator('.v-snackbar')).toContainText(/as read|No unread/i, {
      timeout: 10000,
    });
  });

  test('shows the comments link for an article with comments', async ({ page }) => {
    await login(page);
    // Search covers the selected view, so search All articles.
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();
    // Search finds the article regardless of read state, unlike the default
    // (adaptive) list which hides articles earlier tests marked read.
    await searchArticles(page, 'PostgreSQL');

    const row = page
      .locator('.headlines-list-content .v-list-item')
      .filter({ hasText: 'PostgreSQL 18' })
      .first();
    await expect(row).toBeVisible({ timeout: 15000 });
    await row.locator('.headline-title').click();

    // The seed gives "PostgreSQL 18" a two-comment thread.
    await expect(page.locator('.article-meta .comments')).toContainText('2 comments', {
      timeout: 15000,
    });
  });

  test('adds a tag to an article', async ({ page }) => {
    await login(page);
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();

    await page.locator('.headlines-list-content .v-list-item-title').first().click();

    // Type a tag into the combobox and commit it with Enter; the store saves
    // the whole tag list via Article/setArticleTags. Vuetify renders a hidden
    // input before the real one, so target the last.
    const input = page.locator('.article-view .v-combobox input').last();
    await input.fill('e2etag');
    await input.press('Enter');

    // The chip is rendered once the list round-trips.
    await expect(page.locator('.article-view .v-chip').filter({ hasText: 'e2etag' })).toBeVisible({
      timeout: 15000,
    });
  });

  test('shows the headline excerpt in the list', async ({ page }) => {
    await login(page);
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();

    // Each row renders its content preview, with the HTML entity decoded.
    const preview = page.locator('.headline-preview').first();
    await expect(preview).toBeVisible({ timeout: 15000 });
    await expect(preview).toContainText('—');
  });

  test('searches articles by term', async ({ page }) => {
    await login(page);
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();

    await searchArticles(page, 'kubernetes');

    // The seeded "Kubernetes" article is the only match.
    const titles = page.locator('.headlines-list-content .v-list-item-title');
    await expect(titles).toHaveCount(1, { timeout: 15000 });
    await expect(titles).toContainText(['How Kubernetes evolved']);
  });

  test('applies the grid view in combined mode', async ({ page }) => {
    await login(page);

    // Enable combined mode and the grid preference via the preferences dialog,
    // then reload: display preferences are read from init-params on load.
    await openPreferences(page);
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/Combined mode/).first().check();
    await dialog.getByLabel(/Grid view/).first().check();
    await dialog.getByRole('button', { name: 'Close' }).click();

    await page.reload();
    await expect(page.locator('.toolbar .toolbar-feed-title')).toBeVisible({ timeout: 15000 });
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();

    // The list is now a CSS grid with inline article content.
    const list = page.locator('.headlines-list-content');
    await expect(list).toHaveClass(/headlines-grid/, { timeout: 15000 });
    expect(await list.evaluate((el) => getComputedStyle(el).display)).toBe('grid');
    await expect(page.locator('.headline-content').first()).toBeVisible();

    // A phone-sized pane must not clip the cards: the track floor is capped to
    // the container instead of a fixed 520px column.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const cards = document.querySelectorAll('.headlines-list-content > .v-list-item');
            return [...cards].every(
              (card) => card.getBoundingClientRect().right <= window.innerWidth + 1
            );
          }),
        { timeout: 5000 }
      )
      .toBe(true);

    // Reset both preferences so later tests see the default layout.
    await openPreferences(page);
    await dialog.getByLabel(/Combined mode/).first().uncheck();
    await dialog.getByLabel(/Grid view/).first().uncheck();
    await dialog.getByRole('button', { name: 'Close' }).click();
  });

  test('lists plugins and saves the enabled set', async ({ page }) => {
    await login(page);
    await openPreferences(page);
    await page.getByRole('tab', { name: 'Plugins' }).click();

    // The bundled plugins are listed (auth_internal is system-enabled).
    const rows = page.locator('.plugin-list .v-list-item');
    await expect(rows.first()).toBeVisible({ timeout: 15000 });
    expect(await rows.count()).toBeGreaterThan(0);

    // Saving the current selection round-trips to the backend.
    await page.getByRole('button', { name: 'Enable selected' }).click();
    await expect(page.getByRole('dialog').locator('.v-alert')).toContainText(/plugins updated/i, {
      timeout: 10000,
    });
  });

  test('prefs.php serves the Vue app with the preferences dialog open', async ({ page }) => {
    await page.goto('/prefs.php');
    await expect(page.locator('.toolbar .toolbar-feed-title')).toBeVisible({ timeout: 15000 });

    // The legacy Dojo preferences page is gone; the dialog opens on mount.
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('tab', { name: 'Plugins' })).toBeVisible();
  });

  test('runs a plugin article button and shows its dialog', async ({ page }) => {
    await login(page);
    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();
    await expect(page.locator('.headlines-list-content .v-list-item-title').first()).toBeVisible({
      timeout: 15000,
    });

    await page.locator('.headlines-list-content .v-list-item-title').first().click();

    // The `note` plugin's HOOK_ARTICLE_BUTTON renders an "Edit article note"
    // button; clicking it invokes PluginHandler and shows the returned form.
    const noteButton = page.getByRole('button', { name: 'Edit article note' });
    await expect(noteButton).toBeVisible({ timeout: 15000 });
    await noteButton.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.plugin-dialog-body textarea')).toBeVisible();
  });

  test('the preferences dialog surfaces the full backend preference set', async ({ page }) => {
    await login(page);
    await openPreferences(page);
    const dialog = page.getByRole('dialog');

    // The General tab lists the curated preferences.
    await expect(dialog.locator('.v-window-item').nth(0).locator('.v-list-item').first()).toBeVisible({
      timeout: 15000,
    });

    // The theme selector lives here too.
    await expect(dialog.getByRole('combobox', { name: 'Theme' })).toBeVisible();

    // Every tab uses the same fixed dialog size.
    const card = dialog.locator('.v-card').first();
    const generalSize = await card.boundingBox();
    await dialog.getByRole('tab', { name: 'Advanced' }).click();
    await page.waitForTimeout(300);
    const advancedSize = await card.boundingBox();
    // Allow sub-pixel/scrollbar rounding; the card itself is fixed at 80vh.
    expect(Math.abs(Math.round(advancedSize!.height) - Math.round(generalSize!.height))).toBeLessThanOrEqual(16);
    const advanced = dialog.locator('.v-window-item').nth(1);
    await expect(advanced.locator('.v-list-item').first()).toBeVisible();
    expect(await advanced.locator('.v-list-item').count()).toBeGreaterThan(0);
  });

  test('creates a content filter from the preferences dialog', async ({ page }) => {
    await login(page);
    await openPreferences(page);
    await page.getByRole('tab', { name: 'Filters' }).click();
    await page.getByRole('button', { name: 'New filter' }).click();

    const editor = page.getByRole('dialog').last();
    await editor.getByLabel('Title').fill('E2E Filter');
    await editor.getByRole('button', { name: 'Add rule' }).click();
    await editor.getByLabel('Regular expression').first().fill('test');
    await editor.getByRole('button', { name: 'Save' }).click();

    // The editor reports success; the filter is now in the list.
    await expect(editor.locator('.v-alert')).toContainText(/filter saved/i, { timeout: 10000 });
    await expect(page.getByText('E2E Filter').first()).toBeVisible({ timeout: 10000 });
  });

  test('toggles a boolean preference and persists it', async ({ page }) => {
    await login(page);
    await openPreferences(page);
    await expect(page.getByRole('dialog')).toBeVisible();

    // The first preference is "Combined mode"; toggling it saves immediately and
    // the dialog reports the result in its own alert (not the app snackbar).
    const checkbox = page.getByLabel(/Combined mode/).first();
    const before = await checkbox.isChecked();
    await checkbox.click();
    await expect(page.getByRole('dialog').locator('.v-alert')).toContainText(/saved/i, {
      timeout: 10000,
    });

    // Reloading keeps the new value (it round-tripped through the backend).
    await page.reload();
    await openPreferences(page);
    const after = page.getByLabel(/Combined mode/).first();
    await expect(after).toBeChecked({ checked: !before });

    // Put the preference back so the run leaves the database as it found it.
    await after.click();
    await expect(page.getByRole('dialog').locator('.v-alert')).toContainText(/saved/i, {
      timeout: 10000,
    });
  });

  test('switches themes from the preferences dialog', async ({ page }) => {
    await login(page);
    await openPreferences(page);
    await page.waitForTimeout(800);

    const theme = page.getByRole('combobox', { name: 'Theme' });
    await expect(theme).toBeVisible();
    const current = await theme.inputValue();
    const target = current === 'Feedly' ? 'Feedly Night' : 'Feedly';

    await theme.focus();
    await page.keyboard.press('ArrowDown');
    const option = page.getByRole('option', { name: target, exact: true });
    await expect(option).toBeVisible({ timeout: 5000 });
    await option.evaluate((el) => (el as HTMLElement).click());

    // The app reloads with the selected stylesheet and palette.
    const expected = target === 'Feedly Night' ? /v-theme--feedlyNight/ : /v-theme--feedly/;
    const expectedCss = target === 'Feedly Night' ? /feedly_night\.css/ : /feedly\.css/;
    await expect(page.locator('.v-application')).toHaveClass(expected, { timeout: 15000 });
    await expect(page.locator('#theme_css')).toHaveAttribute('href', expectedCss);

    // Restore the original theme for the rest of the run.
    await openPreferences(page);
    await page.waitForTimeout(800);
    const themeAgain = page.getByRole('combobox', { name: 'Theme' });
    await themeAgain.focus();
    await page.keyboard.press('ArrowDown');
    const original = page.getByRole('option', { name: current, exact: true });
    await expect(original).toBeVisible({ timeout: 5000 });
    await original.evaluate((el) => (el as HTMLElement).click());
    const originalExpected = current === 'Feedly Night' ? /v-theme--feedlyNight/ : /v-theme--feedly/;
    await expect(page.locator('.v-application')).toHaveClass(originalExpected, { timeout: 15000 });
  });

  test('mobile layout uses a drawer and fits the viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page);

    // No horizontal scrolling on a phone-sized viewport.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    // The feed tree is off-canvas until the header toggle opens it.
    const sidebar = page.locator('.sidebar');
    await expect(sidebar).not.toHaveClass(/open/);
    await page.getByRole('button', { name: 'Toggle sidebar' }).click();
    await expect(sidebar).toHaveClass(/open/);

    // The +/- control expands the category in place and keeps the drawer open.
    const technology = page
      .locator('.feed-list .v-list-group__header')
      .filter({ hasText: 'Technology' })
      .first();
    await technology.locator('.category-toggle').click();
    await expect(sidebar).toHaveClass(/open/);
    await expect(page.locator('.feed-list').getByText('Hacker News', { exact: true })).toBeVisible();

    // Tapping the category name selects it and closes the drawer.
    await technology.locator('.v-list-item-title').click();
    await expect(sidebar).not.toHaveClass(/open/);
    await expect(page.locator('.headlines-list-content .v-list-item').first()).toBeVisible({
      timeout: 15000,
    });

    // Reopen the drawer to check that a virtual feed also closes it.
    await page.getByRole('button', { name: 'Toggle sidebar' }).click();
    await expect(sidebar).toHaveClass(/open/);
    await sidebar.getByText('All articles', { exact: true }).click();
    await expect(sidebar).not.toHaveClass(/open/);
    await expect(page.locator('.headlines-list-content .v-list-item').first()).toBeVisible({
      timeout: 15000,
    });

    // No floating feed-tree button on phones; the header toggle is the only entry point.
    await expect(page.locator('.mobile-fab')).toHaveCount(0);

    // Preferences remains reachable through the toolbar overflow menu.
    await page.locator('.toolbar-right button').last().click();
    await page
      .locator('.v-overlay-container .v-list-item')
      .filter({ hasText: 'Preferences' })
      .first()
      .click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  });

  test('mobile article pane docks below the headline list', async ({ page }) => {
    // The pane enters with a short transition; reduced motion makes the geometry
    // deterministic and also exercises the reduced-motion path.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page);

    await page.getByRole('button', { name: 'Toggle sidebar' }).click();
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();
    await expect(page.locator('.headlines-list-content .v-list-item-title').first()).toBeVisible({
      timeout: 15000,
    });

    await page.locator('.headlines-list-content .v-list-item-title').first().click();
    const panel = page.locator('.article-panel');
    await expect(panel).toBeVisible({ timeout: 15000 });

    const readLayout = () =>
      page.evaluate(() => {
        const pane = document.querySelector('.article-panel') as HTMLElement;
        const header = pane.querySelector('.header') as HTMLElement;
        const list = document.querySelector('#headlines-frame') as HTMLElement;
        const paneRect = pane.getBoundingClientRect();
        const headerRect = header.getBoundingClientRect();
        const listRect = list.getBoundingClientRect();
        return {
          position: getComputedStyle(pane).position,
          headerPosition: getComputedStyle(header).position,
          paneTop: paneRect.top,
          paneBottom: paneRect.bottom,
          paneHeight: paneRect.height,
          headerTop: headerRect.top,
          listBottom: listRect.bottom,
          viewportHeight: innerHeight,
        };
      });

    // Poll instead of measuring mid-transition.
    await expect.poll(async () => Math.round((await readLayout()).paneBottom)).toBe(844);
    const layout = await readLayout();

    // In flow instead of core's fixed full-screen pane.
    expect(layout.position).toBe('static');
    expect(layout.headerPosition).toBe('sticky');
    // Docked to the bottom of the window without hiding the list above it.
    expect(Math.abs(layout.paneBottom - layout.viewportHeight)).toBeLessThanOrEqual(1);
    expect(layout.paneHeight).toBeLessThanOrEqual(844 * 0.55);
    expect(layout.paneTop).toBeGreaterThan(844 * 0.35);
    // Flush with the list: no gap, no overlap.
    expect(Math.abs(layout.listBottom - layout.paneTop)).toBeLessThanOrEqual(1);

    // Scrolling the list must not move the docked pane.
    await page.locator('#headlines-frame').evaluate((el) => el.scrollTo(0, 200));
    const afterListScroll = await readLayout();
    expect(Math.abs(afterListScroll.paneTop - layout.paneTop)).toBeLessThanOrEqual(1);

    // The height is configurable, and the header stays pinned while the body scrolls.
    await page.evaluate(() => document.documentElement.style.setProperty('--article-pane-height', '240px'));
    await expect.poll(async () => Math.round((await readLayout()).paneHeight)).toBe(240);
    const scrollable = await panel.evaluate((el) => el.scrollHeight > el.clientHeight + 1);
    if (scrollable) {
      await panel.evaluate((el) => el.scrollTo(0, 120));
      const scrolled = await readLayout();
      expect(Math.abs(scrolled.headerTop - scrolled.paneTop)).toBeLessThanOrEqual(1);
    }
  });

  test('widescreen mode collapses the feed tree and removes its splitter', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await login(page);

    const app = page.locator('#main');
    const toggleWidescreen = async () => {
      await page.locator('.toolbar-right button').last().click();
      await page
        .locator('.v-overlay-container .v-list-item')
        .filter({ hasText: /widescreen mode/i })
        .first()
        .click();
      await page.waitForTimeout(500);
    };

    if ((await app.getAttribute('class') ?? '').includes('wide-screen')) {
      await toggleWidescreen();
    }

    // Combined mode keeps the tree in flow, so it overrides the widescreen
    // drawer; clear it in case an earlier run left the preference on.
    if ((await app.getAttribute('class') ?? '').includes('combined-mode')) {
      await page.locator('.toolbar-right button').last().click();
      await page
        .locator('.v-overlay-container .v-list-item')
        .filter({ hasText: 'Toggle combined mode' })
        .first()
        .click();
      await page.waitForTimeout(500);
    }

    await toggleWidescreen();

    await expect(app).toHaveClass(/wide-screen/);
    await expect(page.locator('.sidebar')).toBeHidden();
    await expect(page.locator('.sidebar-splitter')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Toggle sidebar' })).toBeVisible();
  });

  test('marks articles read while scrolling in combined mode', async ({ page }) => {
    // A short viewport makes even a few combined-mode cards overflow the list.
    await page.setViewportSize({ width: 1280, height: 500 });
    await login(page);

    // Enable the two preferences this behaviour depends on (only if needed, so
    // re-running against a dirty database still enables rather than disables).
    await openPreferences(page);
    const combinedPref = page.getByLabel(/Combined mode/).first();
    if (!(await combinedPref.isChecked())) {
      await combinedPref.click();
      await page.waitForTimeout(800);
    }
    const autoCatchupPref = page.getByLabel(/Automatically mark articles as read in combined mode/).first();
    if (!(await autoCatchupPref.isChecked())) {
      await autoCatchupPref.click();
      await page.waitForTimeout(800);
    }
    await expect(combinedPref).toBeChecked();
    await expect(autoCatchupPref).toBeChecked();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

    await expandCategory(page, 'Special');
    await page.locator('.feed-list').getByText('All articles', { exact: true }).click();
    await expect(page.locator('.headlines-list-content .v-list-item').first()).toBeVisible({
      timeout: 15000,
    });

    // Adaptive hides read articles; switch to the All Articles view so there
    // are enough rows to scroll a full card past the top. Vuetify's option is
    // animated, so dispatch the click directly on the option element.
    const show = page.getByRole('combobox', { name: 'Show' });
    await show.focus();
    await page.keyboard.press('ArrowDown');
    const allArticlesView = page.getByRole('option', { name: 'All Articles', exact: true });
    await expect(allArticlesView).toBeVisible({ timeout: 5000 });
    await allArticlesView.evaluate((el) => (el as HTMLElement).click());
    await expect(page.locator('.headlines-list-content .v-list-item')).toHaveCount(11, {
      timeout: 15000,
    });

    // Use a row in the middle of the list: the last row cannot scroll far
    // enough for its midpoint to pass the top. Make it unread first so the
    // scroll must flip it back to read.
    const rows = page.locator('.headlines-list-content .v-list-item');
    const row = rows.nth(4);
    await expect(row).toBeVisible({ timeout: 15000 });
    if (await row.evaluate((el) => el.classList.contains('headline-read'))) {
      await row.getByRole('button', { name: 'Mark as unread' }).click();
    }
    await expect(row).not.toHaveClass(/headline-read/);
    const articleId = await row.getAttribute('data-headline-id');

    // Scroll so that row's midpoint passes above the viewport top.
    await page.locator('.headlines-list').evaluate((el, id) => {
      const target = el.querySelector(`[data-headline-id="${id}"]`);
      if (!target) return;
      const rowRect = target.getBoundingClientRect();
      const containerRect = el.getBoundingClientRect();
      el.scrollTo(
        0,
        el.scrollTop + (rowRect.top - containerRect.top) + rowRect.height / 2 + 10
      );
    }, articleId);

    await expect(row).toHaveClass(/headline-read/, { timeout: 15000 });
  });
});
