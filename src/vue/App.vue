<template>
  <v-app>
    <!-- Do not mount the login form until the session check finishes: it
         would flash the login screen on every authenticated page load. -->
    <div v-if="!sessionChecked" class="app-boot">
      <v-progress-circular indeterminate color="primary" />
    </div>

    <!-- Login gate (Phase 3) -->
    <LoginForm v-else-if="!authStore.loggedIn" @logged-in="onLoggedIn" />

    <div
      v-else
      id="main"
      class="ttrss-app ttrss_main"
      :class="{ 'wide-screen': feedsStore.wideScreen, 'combined-mode': feedsStore.combinedMode }"
      :style="appStyle"
    >
      <div
        v-if="sidebarOpen"
        class="sidebar-scrim"
        role="button"
        tabindex="0"
        aria-label="Close the feed tree"
        @click="closeSidebarFromScrim"
        @keydown.enter.prevent="closeSidebarFromScrim"
        @keydown.space.prevent="closeSidebarFromScrim"
      />
      <aside
        id="feeds-holder"
        class="sidebar feeds-holder"
        :class="{ open: sidebarOpen }"
        :style="sidebarStyle"
        :inert.prop="isNarrow && !sidebarOpen"
        :aria-hidden="isNarrow && !sidebarOpen ? 'true' : undefined"
      >
        <PluginSurface v-if="pluginFeedTreeHtml" :html="pluginFeedTreeHtml" class="plugin-feed-tree" />
        <FeedTree
          ref="feedTreeRef"
          :feeds="feedsStore.feeds"
          :categories="feedsStore.categories"
          :labels="labelsStore.labels"
          :hide-read="feedsStore.hideReadFeeds"
          :active-feed-id="feedsStore.currentFeedId"
          :active-is-cat="feedsStore.currentIsCat"
          :icons-url="feedsStore.iconsUrl"
          :special-counters="feedsStore.specialCounters"
          :special-aux-counters="feedsStore.specialAuxCounters"
          :special-meta="feedsStore.specialMeta"
          :hide-read-shows-special="feedsStore.hideReadShowsSpecial"
          :sort-by-unread="feedsStore.feedsSortByUnread"
          :loading-feed-id="headlinesStore.loading ? (typeof feedsStore.currentFeedId === 'number' ? feedsStore.currentFeedId : null) : null"
          :loading-feeds="feedsStore.loading"
          :saved-searches="savedSearches"
          :active-saved-search-id="activeSavedSearchId"
          @select="handleFeedSelect"
          @feed-action="handleFeedAction"
          @reorder="handleFeedReorder"
          @move-feed="handleFeedMove"
          @category-action="handleCategoryAction"
          @select-saved-search="runSavedSearch"
          @delete-saved-search="deleteSavedSearch"
          @browse-new-feed="handleBrowseNewFeed"
        />
      </aside>
      <div
        v-if="!treeIsDrawer"
        id="feeds-holder_splitter"
        class="sidebar-splitter"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize feed tree"
        :aria-valuemin="sidebarBounds.min"
        :aria-valuemax="sidebarBounds.max"
        :aria-valuenow="sidebarWidth || measuredSidebarWidth || undefined"
        tabindex="0"
        title="Drag or use the arrow keys to resize the feed tree; double-click resets"
        @pointerdown="startSidebarResize"
        @keydown="onSidebarSplitterKey"
        @dblclick="resetSidebarWidth"
      />

      <div id="content-wrap" class="app-content content-wrap">
        <header id="toolbar-frame" ref="headerRef" class="app-header toolbar-frame">
          <v-btn
            ref="navToggleRef"
            icon="mdi-menu"
            class="nav-toggle"
            variant="text"
            title="Toggle sidebar"
            @click="sidebarOpen = !sidebarOpen"
          />
          <Toolbar
            :feed-info="feedsStore.currentFeed"
            :feed-is-cat="feedsStore.currentIsCat"
            :feed-count="currentCategoryFeedCounts.total"
            :feed-count-unread="currentCategoryFeedCounts.unread"
            :feed-error="headlinesStore.feedError"
            :icons-url="feedsStore.iconsUrl"
            :model-view-mode="headlinesStore.viewMode"
            :model-order-by="headlinesStore.orderBy"
            :plugin-main-html="pluginMainHtml"
            :plugin-toolbar-html="pluginToolbarHtml"
            :plugin-action-html="pluginActionHtml"
            :plugin-headline-html="pluginHeadlineHtml"
            :custom-sort-map="pluginCustomSortMap"
            :update-url="updateUrl"
            :plugin-updates="pluginUpdatesAvailable"
            :cdm-expanded="feedsStore.cdmExpanded"
            :selected-count="headlinesStore.selectionCount"
            :view-count="headlinesStore.loading ? null : headlinesStore.viewCount"
            :search-query="headlinesStore.searchQuery"
            :wide-screen="feedsStore.wideScreen"
            :plugin-menu-items="headlinesStore.pluginMenuItems"
            :recent-log-events="feedsStore.recentLogEvents"
            :network-down="networkDown"
            :daemon-is-running="feedsStore.daemonIsRunning"
            :daemon-stamp-ok="feedsStore.daemonStampOk"
            @action="handleToolbarAction"
            @plugin-select="handlePluginSelectAction"
            @open-system-log="openSystemLog"
          />
        </header>

        <div class="content-body">
        <section id="headlines-wrap-inner" class="content headlines-wrap-inner">
          <v-alert
            v-if="!updateNoticeDismissed && (updateUrl || pluginUpdateNames.length > 0)"
            type="info"
            variant="tonal"
            density="compact"
            closable
            class="mx-2 mt-2"
            @click:close="updateNoticeDismissed = true"
          >
            <div v-if="updateUrl">
              A newer release <strong>{{ latestVersion }}</strong> is available.
              <a href="#" @click.prevent="openSystemUpdates">View release</a>
            </div>
            <div v-if="pluginUpdateNames.length > 0">
              {{ pluginUpdateNames.length }} local plugin update{{ pluginUpdateNames.length === 1 ? '' : 's' }} available.
              <a href="#" @click.prevent="openPluginUpdates">Review in Preferences</a>
            </div>
          </v-alert>

          <v-alert
            v-if="headlinesStore.notice && headlinesStore.headlines.length === 0"
            type="info"
            variant="tonal"
            density="compact"
            class="mx-2"
          >
            {{ headlinesStore.notice }}
            <div v-if="headlinesStore.feedsWithErrors > 0" class="mt-1">
              <a href="#" @click.prevent="feedsWithErrorsOpen = true">
                Some feeds have update errors (click for details)
              </a>
            </div>
          </v-alert>

          <v-alert
            v-if="headlinesStore.error || feedsStore.error"
            type="error"
            variant="tonal"
            density="compact"
            closable
            class="mx-2"
            @click:close="clearErrors"
          >
            {{ headlinesStore.error || feedsStore.error }}
          </v-alert>

          <HeadlinesList
            ref="headlinesListRef"
            :headlines="headlinesStore.headlines"
            :loading="headlinesStore.loading"
            :loading-more="headlinesStore.loadingMore"
            :has-more="headlinesStore.hasMore"
            :active-id="headlinesStore.cursorId"
            :selected-id="headlinesStore.selectedArticle?.id ?? null"
            :combined="feedsStore.combinedMode"
            :grid="feedsStore.gridEnabled"
            :show-preview="feedsStore.showContentPreview"
            :group-by-feed="feedsStore.vfeedGroupByFeed"
            :debug-ids="feedsStore.debugHeadlineIds"
            :selected-ids="headlinesStore.selectedHeadlineIds"
            :cdm-expanded="feedsStore.cdmExpanded"
            :auto-catchup="feedsStore.cdmAutoCatchup"
            :unread-view="headlinesStore.viewMode === 'unread'"
            :feed-site-url="headlinesStore.feedSiteUrl"
            :first-id-changed="headlinesStore.firstIdChanged"
            :icons-url="feedsStore.iconsUrl"
            :is-vfeed="headlinesStore.isVfeed"
            :headlines-before="headlinesStore.headlinesBefore"
            :refreshing="headlinesStore.refreshing"
            :refresh-token="headlinesStore.refreshToken"
            :content-revision="headlinesStore.contentRevision"
            :view-key="`${feedsStore.currentFeedId ?? 'none'}:${feedsStore.currentIsCat ? 1 : 0}:${headlinesStore.searchQuery}`"
            :feed-switch-direction="feedSwitchDirection"
            :feed-switch-seq="feedSwitchSeq"
            :feed-switch-target="feedSwitchTarget"
            :feed-switch-failed="Boolean(headlinesStore.error)"
            @toggle-select="headlinesStore.toggleHeadlineSelected"
            @auto-catchup="handleAutoCatchup"
            @select="handleHeadlineSelect"
            @action="handleHeadlineAction"
            @load-more="handleLoadMore"
            @bulk-action="handleBulkAction"
            @next-unread="handleNextUnread"
            @reload-current="handleReloadCurrent"
            @pull-refresh="handlePullRefresh"
          />
        </section>

        <!-- In combined mode the content is inline in the list, so no panel. -->
        <div
          v-if="headlinesStore.selectedArticle && !feedsStore.combinedMode"
          id="content-insert_splitter"
          class="article-splitter"
          :class="{ 'article-splitter--vertical': feedsStore.wideScreen }"
          role="separator"
          :aria-orientation="feedsStore.wideScreen ? 'vertical' : 'horizontal'"
          aria-label="Resize article pane"
          :aria-valuemin="articlePaneBounds.min"
          :aria-valuemax="articlePaneBounds.max"
          :aria-valuenow="currentArticlePaneSize() || undefined"
          tabindex="0"
          title="Drag or use the arrow keys to resize the article pane; double-click resets"
          @pointerdown="startArticleResize"
          @keydown="onArticleSplitterKey"
          @dblclick="resetArticlePaneSize"
        />
        <Transition name="article-panel">
          <aside
            v-if="headlinesStore.selectedArticle && !feedsStore.combinedMode"
            id="content-insert"
            ref="articlePanelRef"
            class="article-panel content-insert"
            tabindex="-1"
            :style="articleStyle"
          >
            <ArticleView
              :article="headlinesStore.selectedArticle"
              :feed-site-url="headlinesStore.feedSiteUrl"
              :icons-url="feedsStore.iconsUrl"
              :first-id-changed="headlinesStore.firstIdChanged"
              @close="handleArticleClose"
              @mark-relative="handleMarkRelative"
            />
          </aside>
        </Transition>
        </div>
      </div>
    </div>

    <!-- Dialogs (Phase 3/4) -->
    <ManageFeedsDialog
      v-model="feedsDialogOpen"
      :initial-tab="feedsDialogTab"
      :feed-id="feedsDialogFeedId"
    />
    <LabelsDialog v-model="labelsDialogOpen" :article-id="labelArticleId" />
    <FeedsWithErrorsDialog
      v-model="feedsWithErrorsOpen"
      @select="openFeedWithError"
      @edit="editFeedWithError"
      @debug="debugFeedUpdate"
      @changed="handleFeedsChanged"
    />
    <BrowseNewFeedDialog v-model="browseNewFeedOpen" />
    <PreferencesDialog
      v-model="prefsOpen"
      :initial-tab="prefsTab"
      :initial-update-info="updateInfo"
      @notify="showMessage"
      @update-info="onUpdateInfo"
    />
    <HotkeyHelpDialog v-model="hotkeyHelpOpen" />
    <GeneratedFeedDialog
      v-model="generatedFeedOpen"
      :feed-id="generatedFeedId"
      :is-cat="generatedFeedIsCat"
      :search="generatedFeedSearch"
    />

    <!-- Legacy "Search..." dialog: the toolbar has no permanent search box. -->
    <v-dialog v-model="searchDialogOpen" max-width="520">
      <v-card>
        <v-card-title>Search articles</v-card-title>
        <v-card-text>
          <v-text-field
            v-model="searchDraft"
            placeholder="Search articles..."
            autofocus
            hide-details
            @keyup.enter="submitSearch"
          />
          <v-select
            v-if="searchLanguages.length > 1"
            v-model="searchLanguageDraft"
            :items="searchLanguages"
            label="Language"
            title="Used for word stemming"
            density="compact"
            hide-details
            class="mt-3"
          />
          <a
            v-if="showSearchSyntaxHelp"
            class="search-syntax-link"
            href="https://tt-rss.org/wiki/SearchSyntax"
            target="_blank"
            rel="noopener noreferrer"
          >Search syntax help</a>

          <div v-if="savedSearches.length > 0" class="saved-searches">
            <div class="saved-searches-title">Saved searches</div>
            <v-list density="compact" class="saved-searches-list" max-height="200">
              <v-list-item
                v-for="search in savedSearches"
                :key="search.id"
                :title="search.name"
                :subtitle="search.query"
                @click="runSavedSearchFromDialog(search)"
              >
                <template #prepend>
                  <v-icon size="18">mdi-magnify</v-icon>
                </template>
                <template #append>
                  <v-btn
                    icon="mdi-delete-outline"
                    size="x-small"
                    variant="text"
                    title="Delete saved search"
                    @click.stop="deleteSavedSearch(search.id)"
                  />
                </template>
              </v-list-item>
            </v-list>
          </div>

          <div class="saved-search-save">
            <v-text-field
              v-model="savedSearchName"
              placeholder="Name (optional)"
              density="compact"
              hide-details
            />
            <v-btn
              size="small"
              variant="tonal"
              prepend-icon="mdi-content-save-outline"
              :disabled="!searchDraft.trim()"
              @click="saveCurrentSearch"
            >
              Save this search
            </v-btn>
          </div>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="searchDialogOpen = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" @click="submitSearch">Search</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Legacy "Search feeds..." dialog. -->
    <v-dialog v-model="feedSearchOpen" max-width="520">
      <v-card>
        <v-card-title>Search feeds</v-card-title>
        <v-card-text>
          <v-text-field
            v-model="feedSearchDraft"
            placeholder="Search feeds..."
            autofocus
            hide-details
          />
          <v-list class="mt-2 overflow-y-auto" density="compact" max-height="360">
            <v-list-item
              v-for="item in feedSearchResults"
              :key="`${item.isCat ? 'cat' : 'feed'}-${item.id}`"
              @click="selectFeedSearchResult(item)"
            >
              <v-list-item-title>{{ item.title }}</v-list-item-title>
              <template #append>
                <span class="feed-search-counter">{{ item.unread }}</span>
              </template>
            </v-list-item>
          </v-list>
        </v-card-text>
      </v-card>
    </v-dialog>

    <v-snackbar
      v-model="snackbar"
      :color="snackbarColor"
      :timeout="3000"
    >
      {{ snackbarText }}
      <template #actions>
        <v-btn variant="text" @click="snackbar = false">Close</v-btn>
      </template>
    </v-snackbar>
  </v-app>
</template>


<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onUnmounted, watch } from 'vue';
import { useTheme } from 'vuetify';
import api from './api/client';
import { useFeedsStore, useHeadlinesStore, useAuthStore, useLabelsStore, type Headline } from './stores';
import { PartialBatchError } from './stores/headlines';
import FeedTree from './components/FeedTree.vue';
import Toolbar from './components/Toolbar.vue';
import HeadlinesList from './components/HeadlinesList.vue';
import ArticleView from './components/ArticleView.vue';
import LoginForm from './components/LoginForm.vue';
import ManageFeedsDialog from './components/dialogs/ManageFeedsDialog.vue';
import LabelsDialog from './components/dialogs/LabelsDialog.vue';
import FeedsWithErrorsDialog from './components/dialogs/FeedsWithErrorsDialog.vue';
import PreferencesDialog from './components/dialogs/PreferencesDialog.vue';
import HotkeyHelpDialog from './components/dialogs/HotkeyHelpDialog.vue';
import GeneratedFeedDialog from './components/dialogs/GeneratedFeedDialog.vue';
import BrowseNewFeedDialog from './components/dialogs/BrowseNewFeedDialog.vue';
import { useKeyboard } from './composables/useKeyboard';
import { runDetached } from './utils/runDetached';
import { mergeReleaseAnswer } from './utils/updateVersion';
import { clampPaneSize, keyboardPaneSize, type PaneBounds } from './utils/splitter';
import { networkDown } from './utils/networkStatus';
import { HOOKS, runPluginHook, runPluginSelectMenuAction } from './utils/pluginHost';
import { installLegacyPluginBridge, syncLegacyHeadlines } from './utils/legacyPlugins';
import { createNextUnreadGuard, restoreReloadAction } from './utils/headlineNavigation';
import { feedSwitchDirectionForAction, isFeedSwitchTarget } from './utils/feedSwitch';
import { createCursorRenderScheduler } from './utils/cursorRender';
import { hotkeyArticleIds, moveCursorAndOpen, scrollPaneFor } from './utils/hotkeyTargets';
import { shouldAnnounceArticle, viewKey } from './utils/readerPlace';
import { openExternalLink } from './utils/externalLink';
import { formatDocumentTitle } from './utils/documentTitle';
import {
  addSavedSearch,
  LABEL_BASE_INDEX,
  labelIdFromFeedId,
  readSavedSearches,
  removeSavedSearch,
  savedSearchesStorageKey,
  writeSavedSearches,
  type SavedSearch,
} from './utils/savedSearches';
import {
  FEED_ALL,
  FEED_ARCHIVED,
  FEED_FRESH,
  FEED_PUBLISHED,
  FEED_RECENTLY_READ,
  FEED_STARRED,
  type UpdateInfo,
} from './api/legacyEndpoints';

const feedsStore = useFeedsStore();
const headlinesStore = useHeadlinesStore();
const authStore = useAuthStore();
const labelsStore = useLabelsStore();
const theme = useTheme();

// Legacy App.updateTitle(): show the global unread count in the tab title.
watch(
  () => feedsStore.globalUnread,
  (unread) => {
    if (typeof document === 'undefined') return;
    document.title = formatDocumentTitle(unread);
  },
  { immediate: true }
);

// UI State
const sessionChecked = ref(false);
const snackbar = ref(false);
const snackbarText = ref('');
const snackbarColor = ref<'success' | 'error' | 'info' | 'warning'>('info');
const sidebarOpen = ref(false);
const navToggleRef = ref<{ $el?: HTMLElement } | null>(null);

/**
 * Closing the drawer removes the scrim the keyboard user was on, so put focus
 * back on the control that opened it instead of letting it fall to the body.
 */
function closeSidebarFromScrim(): void {
  sidebarOpen.value = false;
  void nextTick(() => navToggleRef.value?.$el?.focus());
}
/** Narrow layout (the drawer cut-off in the stylesheet below). */
const narrowQuery = window.matchMedia('(max-width: 900px)');
const isNarrow = ref(narrowQuery.matches);
const onNarrowChange = (event: MediaQueryListEvent): void => {
  isNarrow.value = event.matches;
};
const articlePanelRef = ref<HTMLElement | null>(null);
// The header can wrap to two rows on phones. Keep the drawer and the article
// panel aligned with its real height instead of a hard-coded offset.
const headerRef = ref<HTMLElement | null>(null);
const headerHeight = ref(0);
const appStyle = computed<Record<string, string>>(() =>
  headerHeight.value > 0 ? { '--app-header-height': `${headerHeight.value}px` } : {}
);
let headerObserver: ResizeObserver | null = null;
watch(headerRef, (element) => {
  headerObserver?.disconnect();
  headerObserver = null;
  if (!element) return;
  headerObserver = new ResizeObserver(() => {
    headerHeight.value = Math.round(element.getBoundingClientRect().height);
  });
  headerObserver.observe(element);
  headerHeight.value = Math.round(element.getBoundingClientRect().height);
});
const feedsDialogOpen = ref(false);
const browseNewFeedOpen = ref(false);
const feedsDialogTab = ref('add');
const feedsDialogFeedId = ref<number | null>(null);

/** Open Manage Feeds on a specific tab, optionally preselecting a feed. */
const openFeedsDialog = (tab = 'add', feedId: number | null = null) => {
  feedsDialogTab.value = tab;
  feedsDialogFeedId.value = feedId;
  feedsDialogOpen.value = true;
};
const labelsDialogOpen = ref(false);
const feedsWithErrorsOpen = ref(false);
// prefs.php serves this shell with __open_preferences=true so the dialog opens
// on mount.
const prefsOpen = ref(
  typeof window !== 'undefined' &&
    (window as unknown as { __open_preferences?: boolean }).__open_preferences === true
);
/** Which preferences tab the dialog opens on (e.g. System from the log alert). */
const prefsTab = ref('general');
const hotkeyHelpOpen = ref(false);
const searchDialogOpen = ref(false);
const searchDraft = ref('');
const searchLanguageDraft = ref(headlinesStore.searchLanguage);
const feedSearchOpen = ref(false);
const feedSearchDraft = ref('');
/** "Show as feed" dialog target. */
const generatedFeedOpen = ref(false);
const generatedFeedId = ref(0);
const generatedFeedIsCat = ref(false);
const generatedFeedSearch = ref('');
/** Saved searches (NewsBlur-style recurring queries shown in the feed tree). */
const savedSearches = ref<SavedSearch[]>([]);
/** Saved search currently driving the list, so its row can stay highlighted. */
const activeSavedSearchId = ref<string | null>(null);
const savedSearchName = ref('');
/** Per-account storage key; empty until init-params report the account id. */
const savedSearchKey = computed(() =>
  feedsStore.userId > 0 ? savedSearchesStorageKey(feedsStore.userId) : ''
);

const loadSavedSearches = () => {
  savedSearches.value = savedSearchKey.value
    ? readSavedSearches(undefined, savedSearchKey.value)
    : [];
};

watch(() => feedsStore.userId, loadSavedSearches, { immediate: true });

/** Keep other tabs in step with saved-search edits. */
const onSavedSearchStorage = (event: StorageEvent) => {
  if (event.key && event.key === savedSearchKey.value) loadSavedSearches();
};
onMounted(() => {
  window.addEventListener('storage', onSavedSearchStorage);
});
onUnmounted(() => {
  window.removeEventListener('storage', onSavedSearchStorage);
});

// Splitter sizes are persisted locally, mirroring the legacy draggable panes.
const SIDEBAR_WIDTH_KEY = 'ttrss.sidebarWidth';
const ARTICLE_HEIGHT_KEY = 'ttrss.articleHeight';
const ARTICLE_WIDTH_KEY = 'ttrss.articleWidth';
/** Matches the legacy client: 200px floor, never more than half the viewport. */
const SIDEBAR_BOUNDS: PaneBounds = { min: 200, max: 600 };
const ARTICLE_MIN_HEIGHT = 150;
const ARTICLE_MIN_WIDTH = 280;
const sidebarWidth = ref(Number(localStorage.getItem(SIDEBAR_WIDTH_KEY)) || 0);
const articleHeight = ref(Number(localStorage.getItem(ARTICLE_HEIGHT_KEY)) || 0);
const articleWidth = ref(Number(localStorage.getItem(ARTICLE_WIDTH_KEY)) || 0);

// The bounds depend on the viewport, and window.innerWidth is not reactive, so
// the size is tracked in refs that the resize listener refreshes.
const windowWidth = ref(window.innerWidth);
const windowHeight = ref(window.innerHeight);

/** Size measured from the DOM, for the ARIA value before anything is stored. */
const measuredSidebarWidth = ref(0);
const measuredArticleHeight = ref(0);
const measuredArticleWidth = ref(0);

const sidebarBounds = computed<PaneBounds>(() => ({
  min: SIDEBAR_BOUNDS.min,
  max: Math.min(windowWidth.value * 0.5, SIDEBAR_BOUNDS.max),
}));

const articleBounds = computed<PaneBounds>(() => ({
  min: ARTICLE_MIN_HEIGHT,
  max: Math.max(ARTICLE_MIN_HEIGHT, windowHeight.value - ARTICLE_MIN_HEIGHT),
}));

/**
 * The article pane is stacked below the list, or beside it in wide-screen mode,
 * so the same handle resizes a height or a width. Both need their own bounds.
 *
 * The width ceiling keeps a usable list beside the pane: the row is a five
 * column grid whose title track is the only flexible one, so a pane dragged
 * over the list squeezes the headline out of the row before anything else.
 */
const ARTICLE_MIN_LIST_WIDTH = 420;

/** Grab strip of a splitter handle; the CSS reads it from --ttrss-splitter-size. */
const SPLITTER_SIZE = 6;

const articleWidthBounds = computed<PaneBounds>(() => ({
  min: ARTICLE_MIN_WIDTH,
  max: Math.max(ARTICLE_MIN_WIDTH, windowWidth.value - ARTICLE_MIN_LIST_WIDTH - SPLITTER_SIZE),
}));

const articlePaneBounds = computed<PaneBounds>(() =>
  feedsStore.wideScreen ? articleWidthBounds.value : articleBounds.value);

/**
 * The stored width clamped to the ceiling for the *current* window. The value
 * in localStorage was saved at whatever width the window had then, so a pane
 * dragged wide on a large screen would otherwise survive a resize or a reload
 * on a smaller one and squeeze the list past its minimum. The stored value is
 * kept, so widening the window again restores the reader's chosen size.
 */
const effectiveArticleWidth = computed<number>(() =>
  articleWidth.value > 0
    ? clampPaneSize(articleWidth.value, articleWidthBounds.value)
    : 0);

/** Viewport and pane sizes change with the window; re-read them together. */
const measurePanes = (): void => {
  windowWidth.value = window.innerWidth;
  windowHeight.value = window.innerHeight;
  measuredSidebarWidth.value = Math.round(
    document.getElementById('feeds-holder')?.getBoundingClientRect().width ?? 0);
  measuredArticleHeight.value = Math.round(
    document.getElementById('content-insert')?.getBoundingClientRect().height ?? 0);
  measuredArticleWidth.value = Math.round(
    document.getElementById('content-insert')?.getBoundingClientRect().width ?? 0);
};

/** Size the drag starts from when nothing has been dragged yet. */
const currentSidebarWidth = (): number => sidebarWidth.value || measuredSidebarWidth.value || 300;
const currentArticleHeight = (): number => articleHeight.value || measuredArticleHeight.value || 400;
const currentArticleWidth = (): number =>
  effectiveArticleWidth.value || measuredArticleWidth.value || 480;

/** Whichever edge the current layout drags: the pane height, or its width. */
const currentArticlePaneSize = (): number =>
  feedsStore.wideScreen ? currentArticleWidth() : currentArticleHeight();

const setSidebarWidth = (width: number, persist = true): void => {
  sidebarWidth.value = clampPaneSize(width, sidebarBounds.value);
  if (persist) localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth.value));
};

const setArticleHeight = (height: number, persist = true): void => {
  articleHeight.value = clampPaneSize(height, articleBounds.value);
  if (persist) localStorage.setItem(ARTICLE_HEIGHT_KEY, String(articleHeight.value));
};

const setArticleWidth = (width: number, persist = true): void => {
  articleWidth.value = clampPaneSize(width, articleWidthBounds.value);
  if (persist) localStorage.setItem(ARTICLE_WIDTH_KEY, String(articleWidth.value));
};

/** Arrow keys resize a focused handle; Shift makes the step coarser. */
const onSidebarSplitterKey = (event: KeyboardEvent): void => {
  const next = keyboardPaneSize(
    currentSidebarWidth(), event.key, event.shiftKey, sidebarBounds.value, 'vertical');
  if (next === null) return;
  event.preventDefault();
  // The reading shortcuts listen on document and do not check defaultPrevented.
  event.stopPropagation();
  setSidebarWidth(next);
};

const onArticleSplitterKey = (event: KeyboardEvent): void => {
  const wide = feedsStore.wideScreen;
  // Beside the list the handle sits on the pane's left edge, so ArrowLeft has
  // to widen the pane. The feed tree handle is on the right edge of its pane,
  // where ArrowLeft shrinks it, so the keys are swapped here rather than
  // teaching the geometry helper two conventions.
  const key = wide
    ? { ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft' }[event.key] ?? event.key
    : event.key;
  const next = keyboardPaneSize(
    currentArticlePaneSize(),
    key,
    event.shiftKey,
    articlePaneBounds.value,
    wide ? 'vertical' : 'horizontal',
  );
  if (next === null) return;
  event.preventDefault();
  // ArrowUp/ArrowDown are also "previous/next article" in the reading shortcuts.
  event.stopPropagation();
  if (wide) setArticleWidth(next);
  else setArticleHeight(next);
};

/** Double-click forgets the stored size and returns to the theme's default. */
const resetSidebarWidth = (): void => {
  sidebarWidth.value = 0;
  localStorage.removeItem(SIDEBAR_WIDTH_KEY);
};

const resetArticleHeight = (): void => {
  articleHeight.value = 0;
  localStorage.removeItem(ARTICLE_HEIGHT_KEY);
};

const resetArticleWidth = (): void => {
  articleWidth.value = 0;
  localStorage.removeItem(ARTICLE_WIDTH_KEY);
};

const resetArticlePaneSize = (): void => {
  if (feedsStore.wideScreen) resetArticleWidth();
  else resetArticleHeight();
};

/**
 * Wide-screen mode hides the tree behind a drawer. Combined mode always keeps it
 * in flow, so it wins when both preferences are on.
 */
const treeIsDrawer = computed(() => feedsStore.wideScreen && !feedsStore.combinedMode);

/**
 * The selected category's feeds, including its subcategories: the total and how
 * many still have unread articles.
 */
const currentCategoryFeedCounts = computed(() => {
  const counts = { total: 0, unread: 0 };
  if (!feedsStore.currentIsCat || feedsStore.currentFeedId == null) return counts;
  const rootId = Number(feedsStore.currentFeedId);
  if (!Number.isFinite(rootId)) return counts;

  const ids = feedsStore.categorySubtreeIds(rootId);
  const feeds = feedsStore.feeds.filter(feed => feed.cat_id !== null && ids.has(feed.cat_id));
  return {
    total: feeds.length,
    unread: feeds.filter(feed => feed.unread > 0).length,
  };
});

const sidebarStyle = computed(() => {
  // A drawer chooses its own width; reusing the in-flow splitter width makes it
  // jump when the mode is toggled.
  if (treeIsDrawer.value) return {};
  return sidebarWidth.value > 0
    ? { flexBasis: `${sidebarWidth.value}px`, width: `${sidebarWidth.value}px` }
    : {};
});

// Switching between the in-flow tree and the drawer must not leave the drawer
// open behind the content.
watch(
  treeIsDrawer,
  () => { sidebarOpen.value = false; },
  { flush: 'sync' }
);
const articleStyle = computed(() => {
  // Wide-screen puts the pane beside the list, so the stored size is a width
  // there and a height when the list sits above it.
  if (feedsStore.wideScreen) {
    return effectiveArticleWidth.value > 0
      ? { flexBasis: `${effectiveArticleWidth.value}px` }
      : {};
  }
  return articleHeight.value > 0 ? { flexBasis: `${articleHeight.value}px` } : {};
});

const startSidebarResize = (event: PointerEvent) => {
  // A drawer has no splitter to drag, even if a stale overlay or theme rule
  // leaves one visible.
  if (treeIsDrawer.value) return;

  event.preventDefault();
  const startX = event.clientX;
  const startWidth = currentSidebarWidth();
  let dragged = false;
  const onMove = (moveEvent: PointerEvent) => {
    dragged = true;
    setSidebarWidth(startWidth + moveEvent.clientX - startX, false);
  };
  const onUp = () => {
    // A click without a drag keeps the current size instead of clamping zero
    // down to the minimum.
    if (dragged) setSidebarWidth(sidebarWidth.value);
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
  };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  // A cancelled pointer (touch interruption, alt-tab, lost capture) never
  // fires pointerup, so the listeners would leak without this.
  document.addEventListener('pointercancel', onUp);
};

const startArticleResize = (event: PointerEvent) => {
  event.preventDefault();
  // Beside the list the handle drags a width, and dragging left widens the
  // pane; stacked below it drags a height, which grows upwards.
  const wide = feedsStore.wideScreen;
  const startPos = wide ? event.clientX : event.clientY;
  const startSize = wide ? currentArticleWidth() : currentArticleHeight();
  let dragged = false;
  const onMove = (moveEvent: PointerEvent) => {
    dragged = true;
    const delta = (wide ? moveEvent.clientX : moveEvent.clientY) - startPos;
    if (wide) setArticleWidth(startSize - delta, false);
    else setArticleHeight(startSize - delta, false);
  };
  const onUp = () => {
    if (dragged) {
      if (wide) setArticleWidth(articleWidth.value);
      else setArticleHeight(articleHeight.value);
    }
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
  };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
};
const labelArticleId = ref<number | null>(null);
/** Exposed methods used by legacy hotkeys (grid span, category collapse). */
const headlinesListRef = ref<{ toggleGridSpan: (id: number) => void } | null>(null);
const feedTreeRef = ref<{ toggleCategory: (id: number) => void } | null>(null);

/** Feed/category matches for the "Search feeds..." dialog. */
const feedSearchResults = computed(() => {
  const query = feedSearchDraft.value.trim().toLowerCase();
  const specialFeeds = [
    { id: -4, title: 'All articles' },
    { id: -3, title: 'Fresh articles' },
    { id: -1, title: 'Starred articles' },
    { id: -2, title: 'Published articles' },
    { id: 0, title: 'Archived articles' },
    { id: -6, title: 'Recently read' },
  ].map(feed => ({
    ...feed,
    unread: feedsStore.specialCounters[feed.id] ?? 0,
    isCat: false,
  }));
  const items = [
    ...specialFeeds,
    ...feedsStore.categories.map(cat => ({ id: cat.id, title: cat.title, unread: cat.unread ?? 0, isCat: true })),
    ...feedsStore.feeds.map(feed => ({ id: feed.id, title: feed.title, unread: feed.unread ?? 0, isCat: false })),
  ];
  return query ? items.filter(item => item.title.toLowerCase().includes(query)) : items;
});
const searchLanguages = ref<string[]>([]);
const showSearchSyntaxHelp = ref(true);
const pluginMainHtml = ref('');
const pluginToolbarHtml = ref('');
const pluginFeedTreeHtml = ref('');
const pluginActionHtml = ref('');
const pluginHeadlineHtml = ref('');
const pluginCustomSortMap = ref<Record<string, string>>({});
const updateUrl = ref('');
const pluginUpdatesAvailable = ref(false);
const currentVersion = ref('');
const latestVersion = ref('');
const latestReleaseUrl = ref('');
const pluginUpdateNames = ref<string[]>([]);
const updateCheckedAt = ref(0);
/** The last release answer, handed to the updates panel so it can open on the
 *  already-known update instead of running the check again. */
const updateInfo = ref<UpdateInfo | null>(null);
const updateNoticeDismissed = ref(false);

// Auto-refresh polling (Phase 5)
const POLL_INTERVAL_MS = 5 * 60 * 1000;
let pollTimer: ReturnType<typeof setInterval> | null = null;

const showMessage = (text: string, color: 'success' | 'error' | 'info' | 'warning' = 'info') => {
  snackbarText.value = text;
  snackbarColor.value = color;
  snackbar.value = true;
};

/** The API layer explains why af_readability is unavailable; show that reason. */
const fullTextErrorMessage = (err: unknown): string =>
  err instanceof Error && err.message !== ''
    ? err.message
    : 'Could not fetch the full article text.';

const clearErrors = () => {
  headlinesStore.error = null;
  feedsStore.error = null;
};

const prefersDark = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches === true;

const prefersContrast = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-contrast: more)').matches === true;

/** Pick the Vuetify palette that belongs to the selected Feedly CSS variant. */
const vuetifyThemeFor = (theme: string): string => {
  const name = theme.toLowerCase();
  const auto = name.includes('auto');
  const dark = /(night|dark)/.test(name) || (auto && prefersDark());
  const contrast = name.includes('contrast') || (auto && prefersContrast());
  const suffix = dark ? 'Night' : '';

  if (!name.includes('feedly')) return dark ? 'night' : 'light';

  if (contrast) {
    return name.includes('sepia') ? `feedlySepiaContrast${suffix}` : `feedlyHighContrast${suffix}`;
  }
  if (name.includes('sepia')) return `feedlySepia${suffix}`;
  return `feedly${suffix}`;
};

/** Match the Vuetify palette to a night/light USER_CSS_THEME. */
const applyThemePalette = () => {
  theme.global.name.value = vuetifyThemeFor(feedsStore.currentTheme);
};

// The signed-out shell has already loaded the configured theme's stylesheet, so
// the palette has to match it before the login form paints. Without this the
// login screen rendered with the default light palette on a dark page, because
// applyThemePalette() only runs once the user's preferences have loaded.
const bootThemeName = (window as unknown as { __ttrss_theme?: unknown }).__ttrss_theme;

if (typeof bootThemeName === 'string' && bootThemeName !== '') {
  theme.global.name.value = vuetifyThemeFor(bootThemeName);
}

const systemThemeQueries =
  typeof window !== 'undefined'
    ? [window.matchMedia('(prefers-color-scheme: dark)'), window.matchMedia('(prefers-contrast: more)')]
    : [];

const onSystemThemeChange = () => {
  applyThemePalette();
};

// Polling (Phase 5: real-time updates)
/** How far the reader has scrolled into the headline list. */
const listScrollTop = (): number => document.querySelector('.headlines-list')?.scrollTop ?? 0;

/**
 * Reload the current feed and its counters.
 *
 * `background` is set by the polling timer: the list is refreshed in place
 * without blanking it, so a tick that finds nothing new costs nothing visible.
 * `onlyAtTop` keeps that refresh off a list the reader has scrolled into - the
 * check runs again when the answer lands, because the reader can scroll away
 * while the request is in flight.
 */
const refreshCurrentFeed = async (options: { background?: boolean; onlyAtTop?: boolean } = {}) => {
  if (feedsStore.currentFeedId === null) return;

  await headlinesStore.loadHeadlines(feedsStore.currentFeedId, feedsStore.currentIsCat, false, {
    background: options.background,
    shouldApply: options.onlyAtTop ? () => listScrollTop() === 0 : undefined,
  });
  await feedsStore.loadFeeds({ background: options.background });
};

/** Phone pull-to-refresh: force the backend to update the feed, then reload. */
const handlePullRefresh = async () => {
  if (feedsStore.currentFeedId === null) return;
  try {
    await headlinesStore.loadHeadlines(feedsStore.currentFeedId, feedsStore.currentIsCat, true, {
      background: true,
    });
    await feedsStore.loadFeeds();
  } catch (err) {
    console.error('Pull-to-refresh failed:', err);
  }
};

/** Start the periodic refresh of the current feed and its counters. */
const startPolling = () => {
  stopPolling();

  // The Dojo client refreshed the counters on its own timer; plugins (favicon
  // badges) and the feed tree depend on that, so keep it going alongside the
  // current feed refresh.
  runDetached(feedsStore.refreshCounters(), 'counter refresh');

  // One tick at a time: a request that stalls must not stack another tick on
  // top of it every interval.
  let ticking = false;

  pollTimer = setInterval(() => {
    if (ticking) return;
    ticking = true;
    runDetached((async () => {
      try {
        await feedsStore.refreshCounters();

        // currentFeedId is null when nothing is selected; 0 is the Archived feed.
        if (feedsStore.currentFeedId === null) return;

        // A tick that finds page one moved replaces every row with a fresh copy,
        // and the reader sees that as the feed refreshing itself: the open
        // article loses its place, its media reloads and the scroll position
        // jumps. Leave a scrolled list alone - the counters above still move -
        // and refresh the rows only while the list is at its top.
        if (listScrollTop() > 0) {
          // Keep the rows and the scroll position, but let the sidebar pick up
          // subscriptions, renames and moves made elsewhere.
          await feedsStore.loadFeeds({ background: true });
          return;
        }

        await refreshCurrentFeed({ background: true, onlyAtTop: true });
      } finally {
        ticking = false;
      }
    })(), 'polling refresh');
  }, POLL_INTERVAL_MS);
};

const stopPolling = () => {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
};

/**
 * The legacy client opens the "Fresh articles" view when the URL has no
 * selection; the hash is `#f=<id>&c=<0|1>`, the same format Dojo used.
 */
const DEFAULT_FEED_ID = FEED_FRESH;

const parseFeedHash = (): { feedId: number; isCat: boolean } | null => {
  if ((window as unknown as { __ttrss_no_url_hashes?: boolean }).__ttrss_no_url_hashes) return null;

  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const raw = params.get('f');
  if (raw === null) return null;

  const feedId = Number.parseInt(raw, 10);
  if (!Number.isFinite(feedId)) return null;

  return { feedId, isCat: params.get('c') === '1' };
};

const syncFeedHash = (feedId: number | string, isCat: boolean) => {
  if ((window as unknown as { __ttrss_no_url_hashes?: boolean }).__ttrss_no_url_hashes) return;

  const hash = `#f=${feedId}&c=${isCat ? 1 : 0}`;
  if (window.location.hash !== hash) {
    window.history.replaceState(null, '', hash);
  }
};

/** Open the hash-selected view, falling back to Fresh articles. Virtual feeds
 *  other than Fresh are deliberately not restored after a reload. */
const openInitialFeed = async () => {
  if (feedsStore.currentFeedId !== null) return;

  const hash = parseFeedHash();
  const target =
    hash && (hash.isCat || hash.feedId > 0 || hash.feedId === FEED_FRESH)
      ? hash
      : { feedId: DEFAULT_FEED_ID, isCat: false };

  feedsStore.selectFeed(target.feedId, target.isCat);
  syncFeedHash(target.feedId, target.isCat);
  await headlinesStore.loadHeadlines(target.feedId, target.isCat);
  await loadPluginButtons(target.feedId, target.isCat);
};

// Auth flow (Phase 3)
const onLoggedIn = async () => {
  authStore.setLoggedIn(true);

  // The shell - and with it the theme stylesheet, the user stylesheet and the
  // plugin CSS - was rendered for an anonymous visitor. Reload once so the
  // authenticated shell is used instead of booting the app against the login
  // page's copy; onMounted then runs the normal startup for a logged-in user.
  window.location.reload();
};

/** Load the plugin-provided toolbar button fragments for this session. */
const loadPluginButtons = async (feedId?: number, isCat?: boolean) => {
  const response = await api.getPluginButtons(feedId, isCat);
  if (response.status === 0) {
    pluginMainHtml.value = response.content.mainToolbar;
    pluginToolbarHtml.value = response.content.toolbar;
    pluginFeedTreeHtml.value = response.content.feedTree;
    pluginActionHtml.value = response.content.actionItems;
    pluginHeadlineHtml.value = response.content.headlineToolbar;
    pluginCustomSortMap.value = response.content.customSortMap;
  }
};

/** Ids of the checks that started, and of the answers the shell is showing. */
let updateRequestId = 0;
let appliedRequestId = 0;
let appliedForcedId = 0;

/** Everything the shell shows about releases, from one answer. */
const applyUpdateInfo = (info: UpdateInfo, requestId = ++updateRequestId) => {
  appliedRequestId = requestId;
  updateInfo.value = info;
  currentVersion.value = info.current_version;
  latestVersion.value = info.changeset?.id ?? info.latest_release?.tag_name ?? '';
  updateUrl.value = info.changeset?.compare_url ?? '';
  latestReleaseUrl.value = info.latest_release?.html_url ?? '';
  pluginUpdateNames.value = info.plugins;
  pluginUpdatesAvailable.value = info.plugins.length > 0;
  updateCheckedAt.value = info.checked_at;
};

/** Report the state of an answer the admin asked for by hand. */
const announceUpdate = (info: UpdateInfo) => {
  // Only an explicit check brings a dismissed notice back.
  updateNoticeDismissed.value = false;
  const messages: string[] = [];

  // Cause-neutral: the flag is also set when GitHub answers with something
  // unusable, not only when it cannot be reached.
  if (info.check_failed) {
    messages.push('Could not check for updates; the latest release could not be retrieved.');
  }

  // Local plugin updates do not depend on GitHub, so they are still reported
  // when the release check failed.
  if (info.changeset) {
    messages.push(`New release ${info.changeset.id} is available`);
  } else if (info.plugins.length > 0) {
    messages.push(`${info.plugins.length} local plugin update(s) available`);
  }

  if (messages.length === 0) {
    messages.push('You are running the latest release');
  }

  let color: 'success' | 'error' | 'info' | 'warning' = 'success';
  if (info.check_failed) color = 'warning';
  else if (info.changeset || info.plugins.length > 0) color = 'info';

  showMessage(messages.join(' '), color);
};

const loadUpdates = async (notify = false, force = false) => {
  const request = ++updateRequestId;
  const response = await api.checkForUpdates(force);

  if (response.status !== 0) {
    if (notify) showMessage(response.error ?? 'Could not check for updates', 'error');
    return;
  }

  // A quiet read gives way to anything newer; a forced check only gives way to a
  // newer forced check, because the admin is waiting for fresh data.
  const newest = force ? request >= appliedForcedId : request >= appliedRequestId;
  const answer = mergeReleaseAnswer(updateInfo.value, response.content);
  if (newest) {
    applyUpdateInfo(answer, request);
    if (force) appliedForcedId = request;
  }

  if (notify) announceUpdate(newest ? answer : updateInfo.value ?? answer);
};

/** Fetch the search stemming languages once the session is available. */
const loadSearchLanguages = async () => {
  const { allLanguages, showSyntaxHelp } = await headlinesStore.loadSearchOptions();
  searchLanguages.value = allLanguages;
  showSearchSyntaxHelp.value = showSyntaxHelp;
};

/**
 * Load startup data one request at a time.
 *
 * The old code fired six requests in parallel; on a small PHP-FPM pool that
 * can exhaust the upstream and make Feeds/view answer 502. Sequential loads
 * cost a little latency but keep the app usable on modest servers.
 */
const loadStartupData = async () => {
  const steps: Array<[string, () => Promise<unknown>]> = [
    ['feeds', () => feedsStore.loadFeeds()],
    ['display preferences', () => feedsStore.loadDisplayPrefs()],
    ['labels', () => labelsStore.loadLabels()],
    ['search languages', () => loadSearchLanguages()],
    ['plugin buttons', () => loadPluginButtons()],
  ];

  for (const [name, step] of steps) {
    try {
      await step();
    } catch (err) {
      console.error(`Startup load failed (${name}):`, err);
    }
  }
};

/** Adopt the legacy default view mode and sort order from init-params. */
const applyDefaultViewPrefs = () => {
  if (feedsStore.defaultViewMode) headlinesStore.setViewMode(feedsStore.defaultViewMode);
  if (feedsStore.defaultViewOrderBy) headlinesStore.setOrderBy(feedsStore.defaultViewOrderBy);
};

/** Run the update check after the initial feed has loaded, off the critical path. */
const scheduleUpdateCheck = () => {
  window.setTimeout(() => {
    void loadUpdates();
  }, 1500);
};

const onLogout = async () => {
  stopPolling();
  headlinesStore.reset();
  feedsStore.reset();
  labelsStore.reset();
  await authStore.logout();
};

/**
 * Mark a feed, category or special view as read.
 * Special feed ids mirror Feeds::FEED_* in classes/Feeds.php:
 * -1 starred, -2 published, -3 fresh, -4 all, -6 recently read, 0 archived.
 */
const markFeedRead = async (feedId: number) => {
  if (feedId > 0 && feedsStore.confirmFeedCatchup && !window.confirm('Mark this feed as read?')) {
    return;
  }

  if (feedId === -4 || feedId === -3) {
    // "All articles" / "Fresh": there is no per-feed catchup for virtual
    // feeds, so use the global mark-all-read handler.
    await headlinesStore.catchupAll();
    showMessage('All headlines marked as read', 'success');
  } else if (feedId < 0) {
    // Other special views (Starred/Published) use the normal mark-read path.
    const ids = headlinesStore.headlines.map(h => h.id);
    await headlinesStore.markAsRead(ids);
    showMessage('Headlines marked as read', 'success');
  } else {
    // A regular feed or category: the backend catchup clears its counters.
    const ok = await feedsStore.catchupFeed(feedId, false);
    showMessage(
      ok ? 'Feed marked as read' : feedsStore.error ?? 'Failed to mark feed as read',
      ok ? 'success' : 'error'
    );
    if (!ok) return;

    // Feeds and categories are separate id spaces, so the category flag has to
    // match too. Loading another feed here would take the list away from the
    // feed the user is reading.
    if (!feedsStore.currentIsCat && feedsStore.currentFeedId === feedId) {
      await headlinesStore.loadHeadlines(feedId, false);
    } else if (feedsStore.currentIsCat || (feedsStore.currentFeedId ?? 0) < 0) {
      // The view on screen can contain this feed's articles (All articles,
      // Fresh, a category), so refresh it rather than leaving rows unread.
      await refreshCurrentFeed({ background: true });
    }
  }
};

/** Feed tree context actions (Phase 3). */
const handleFeedAction = async (action: string, feedId: number) => {
  if (action === 'mark_read') {
    await markFeedRead(feedId);
  } else if (action === 'edit') {
    openFeedsDialog('edit', feedId);
  } else if (action === 'delete') {
    if (!window.confirm('Unsubscribe from this feed?')) return;
    const ok = await feedsStore.removeFeed(feedId);
    if (ok) {
      await feedsStore.loadFeeds();
      await feedsStore.refreshCounters();
      await headlinesStore.loadHeadlines(feedsStore.currentFeedId ?? FEED_ALL, feedsStore.currentIsCat);
    } else {
      showMessage(feedsStore.error ?? 'Failed to unsubscribe', 'error');
    }
  }
};

/** Category context actions. */
const handleCategoryAction = async (action: string, categoryId: number) => {
  if (action === 'mark_read') {
    await catchupCurrentFeed(categoryId, true);
  } else if (action === 'edit') {
    // Categories are renamed and removed in the Manage Feeds categories tab.
    openFeedsDialog('categories');
  }
};

/** Open the in-app feed browser from the sidebar. */
const handleBrowseNewFeed = () => {
  browseNewFeedOpen.value = true;
};

// Handlers
const handleFeedSelect = async (feedId: number | string, isCat: boolean) => {
  activeSavedSearchId.value = null;
  sidebarOpen.value = false;
  pendingAutoCatchup.clear();
  // Drop the checks from the previous feed before the new list starts loading;
  // a poll refresh finishing first must not leave them applying to new rows.
  headlinesStore.clearHeadlineSelection();
  feedsStore.selectFeed(feedId, isCat);
  syncFeedHash(feedId, isCat);
  runPluginHook(HOOKS.FEED_SET_ACTIVE, [feedId, isCat]);
  await headlinesStore.loadHeadlines(feedId, isCat);
  runPluginHook(HOOKS.FEED_LOADED, [feedsStore.currentFeed ?? { id: feedId }, isCat]);
  await loadPluginButtons(typeof feedId === 'number' ? feedId : Number(feedId), isCat);
};

/** Drag-and-drop feed ordering: move a feed next to another feed. */
const handleFeedMove = async (feedId: number, targetFeedId: number) => {
  const ok = await feedsStore.moveFeedTo(feedId, targetFeedId);
  if (ok) {
    await feedsStore.loadFeeds();
  } else if (feedsStore.error) {
    showMessage(feedsStore.error, 'error');
  }
};

/** Move a feed or category one position and persist the new order. */
const handleFeedReorder = async (kind: 'feed' | 'category', id: number, delta: -1 | 1) => {
  const ok =
    kind === 'category'
      ? await feedsStore.moveCategory(id, delta)
      : await feedsStore.moveFeed(id, delta);
  if (ok) {
    await feedsStore.loadFeeds();
  } else if (feedsStore.error) {
    showMessage(feedsStore.error, 'error');
  }
};

/** The toolbar's search payload, when the action carries one. */
interface SearchPayload {
  query?: string;
  language?: string;
}

/** Narrow the toolbar payload to the search shape it sends. */
function asSearchPayload(payload: unknown): SearchPayload {
  if (typeof payload !== 'object' || payload === null) {
    return { query: typeof payload === 'string' ? payload : undefined };
  }

  return payload as SearchPayload;
}

/** Mark the current feed (or category) as read and refresh the list. */
const catchupCurrentFeed = async (feedId: number | string, isCat: boolean, mode = 'all') => {
  const numericId = typeof feedId === 'number' ? feedId : Number(feedId);
  if (feedsStore.confirmFeedCatchup && (isCat || numericId > 0) && !window.confirm('Mark this feed as read?')) {
    return;
  }

  showMessage('Marking feed as read...', 'info');

  if (!(await feedsStore.catchupFeed(feedId, isCat, mode))) {
    showMessage('Failed to mark feed as read', 'error');
    return;
  }

  await headlinesStore.loadHeadlines(feedId, isCat);
  showMessage('Feed marked as read', 'success');
};

/**
 * Run a search. The toolbar sends {query, language} so the stemming language
 * always reaches the backend (an empty one matches nothing); an empty query
 * clears the search instead.
 */
const runSearch = async (
  payload: string | number | object | undefined,
  feedId: number | string | null,
  isCat: boolean
) => {
  const { query, language } = asSearchPayload(payload);
  // A manual search (or clearing one) is not a saved-search view.
  activeSavedSearchId.value = null;

  if (typeof query === 'string' && query.trim()) {
    // Nothing selected yet: search across all feeds, which is what the legacy
    // client does (a null feed id would reach the backend as `feed=null`).
    const target = feedId ?? FEED_ALL;
    await headlinesStore.search(query.trim(), target, isCat, language);
    showMessage(`Searching for "${query}"`, 'info');
    return;
  }

  headlinesStore.setSearchQuery('');
  await headlinesStore.loadHeadlines(feedId ?? FEED_ALL, isCat);
};

/** Read the latest list so another tab's edits are not overwritten. */
const latestSavedSearches = (): SavedSearch[] =>
  savedSearchKey.value ? readSavedSearches(undefined, savedSearchKey.value) : [];

/** Persist the merged list; false when the browser refused the write. */
const persistSavedSearches = (next: SavedSearch[]): boolean => {
  if (!savedSearchKey.value) return false;

  const ok = writeSavedSearches(next, undefined, savedSearchKey.value);
  if (ok) savedSearches.value = next;
  return ok;
};

/** Save the query currently typed in the search dialog. */
const saveCurrentSearch = () => {
  const query = searchDraft.value.trim();
  if (!query) return;

  const next = addSavedSearch(latestSavedSearches(), {
    name: savedSearchName.value,
    query,
    language: searchLanguageDraft.value,
    feedId: feedsStore.currentFeedId ?? FEED_ALL,
    isCat: feedsStore.currentIsCat,
  });

  if (!persistSavedSearches(next)) {
    showMessage('Could not save the search in this browser.', 'warning');
    return;
  }

  savedSearchName.value = '';
  showMessage(`Saved search "${query}"`, 'success');
};

const deleteSavedSearch = (id: string) => {
  if (persistSavedSearches(removeSavedSearch(latestSavedSearches(), id))) {
    if (activeSavedSearchId.value === id) activeSavedSearchId.value = null;
  } else {
    showMessage('Could not update saved searches.', 'warning');
  }
};

const SPECIAL_FEED_IDS = new Set([
  FEED_ALL,
  FEED_FRESH,
  FEED_STARRED,
  FEED_PUBLISHED,
  FEED_ARCHIVED,
  FEED_RECENTLY_READ,
]);

const labelExists = (labelId: number): boolean =>
  Number.isFinite(labelId) && labelsStore.labels.some(label => label.id === labelId);

/** Fall back to All Articles when a saved feed/category/label no longer exists. */
const resolveSavedSearchScope = (
  search: SavedSearch
): { feedId: number | string; isCat: boolean; changed: boolean } => {
  const feedId = search.feedId ?? FEED_ALL;

  // Older callers may keep the string form; the tree stores labels as the
  // synthetic id LABEL_BASE_INDEX - 1 - labelId.
  if (typeof feedId === 'string') {
    if (!labelsStore.loaded) return { feedId, isCat: false, changed: false };

    const labelId = feedId.startsWith('label-') ? Number(feedId.slice(6)) : Number.NaN;
    return labelExists(labelId)
      ? { feedId, isCat: false, changed: false }
      : { feedId: FEED_ALL, isCat: false, changed: true };
  }

  if (feedId < LABEL_BASE_INDEX) {
    if (!labelsStore.loaded) return { feedId, isCat: false, changed: false };

    const labelId = labelIdFromFeedId(feedId);
    return labelId !== null && labelExists(labelId)
      ? { feedId, isCat: false, changed: false }
      : { feedId: FEED_ALL, isCat: false, changed: true };
  }

  // Special feeds always exist; they do not depend on the feed tree.
  if (SPECIAL_FEED_IDS.has(feedId)) return { feedId, isCat: false, changed: false };

  // Do not rewrite a scope when the feed tree failed to load.
  if (!feedsStore.feedsLoaded) {
    return { feedId, isCat: search.isCat, changed: false };
  }

  if (search.isCat) {
    const exists = feedsStore.categories.some(category => category.id === feedId);
    return exists
      ? { feedId, isCat: true, changed: false }
      : { feedId: FEED_ALL, isCat: false, changed: true };
  }

  const exists = feedsStore.feeds.some(feed => feed.id === feedId);
  return exists
    ? { feedId, isCat: false, changed: false }
    : { feedId: FEED_ALL, isCat: false, changed: true };
};

/** Run a saved search against the feed or category it was saved with. */
const runSavedSearch = async (search: SavedSearch) => {
  activeSavedSearchId.value = search.id;
  const scope = resolveSavedSearchScope(search);

  if (scope.changed) {
    const next = latestSavedSearches().map(item =>
      item.id === search.id ? { ...item, feedId: scope.feedId, isCat: scope.isCat } : item
    );
    persistSavedSearches(next);
    showMessage('The saved search scope no longer exists; searching all articles.', 'warning');
  }

  sidebarOpen.value = false;
  pendingAutoCatchup.clear();
  feedsStore.selectFeed(scope.feedId, scope.isCat);
  syncFeedHash(scope.feedId, scope.isCat);
  runPluginHook(HOOKS.FEED_SET_ACTIVE, [scope.feedId, scope.isCat]);
  await headlinesStore.search(search.query, scope.feedId, scope.isCat, search.language);
  runPluginHook(HOOKS.FEED_LOADED, [feedsStore.currentFeed ?? { id: scope.feedId }, scope.isCat]);
  await loadPluginButtons(
    typeof scope.feedId === 'number' ? scope.feedId : Number(scope.feedId),
    scope.isCat
  );
  showMessage(`Searching for "${search.query}"`, 'info');
};

/** A saved search selected from the dialog closes it before running. */
const runSavedSearchFromDialog = async (search: SavedSearch) => {
  searchDialogOpen.value = false;
  await runSavedSearch(search);
};

const handleHeadlineSelect = async (headline: Headline) => {
  // A click or Enter chooses the article outright; a render still queued for a
  // row the cursor passed would replace it a moment later.
  cursorRender.cancel();
  // Keep the cursor on the clicked row so combined mode expands it.
  headlinesStore.setCursor(headline.id);
  // loadArticle promotes the loaded headline and persists the read state,
  // updating feed counters itself.
  await headlinesStore.loadArticle(headline.id);
  // Overlapping opens (a held arrow key) settle out of order, so only the
  // article still on screen may be announced to the plugins.
  if (!shouldAnnounceArticle(headline.id, headlinesStore.selectedArticle?.id ?? null)) return;
  runPluginHook(HOOKS.ARTICLE_SET_ACTIVE, headline.id);
};

const handleHeadlineAction = async (headline: Headline, action: string) => {
  switch (action) {
    case 'toggle_read':
      if (headline.is_read) {
        await headlinesStore.markAsUnread([headline.id]);
      } else {
        await headlinesStore.markAsRead([headline.id]);
      }
      break;
    case 'mark_read':
      await headlinesStore.markAsRead([headline.id]);
      break;
    case 'mark_unread':
      await headlinesStore.markAsUnread([headline.id]);
      break;
    case 'toggle_star':
      await headlinesStore.toggleStar(headline.id);
      break;
    case 'toggle_publish':
      await headlinesStore.togglePublish(headline.id);
      break;
    case 'label':
      labelArticleId.value = headline.id;
      labelsDialogOpen.value = true;
      break;
    case 'open_feed':
      await handleFeedSelect(headline.feed_id, false);
      break;
    case 'catchup_feed':
      await feedsStore.catchupFeed(headline.feed_id, false);
      await headlinesStore.loadHeadlines(feedsStore.currentFeedId, feedsStore.currentIsCat);
      break;
    case 'collapse':
      headlinesStore.setCursor(null);
      headlinesStore.clearSelection();
      break;
    case 'toggle_full_text':
      try {
        await headlinesStore.toggleFullText(headline.id);
      } catch (err) {
        showMessage(fullTextErrorMessage(err), 'warning');
      }
      break;
    case 'delete':
      try {
        await headlinesStore.deleteArticle(headline.id);
        showMessage('Article deleted', 'success');
      } catch {
        showMessage('Failed to delete article', 'error');
      }
      break;
    default:
      showMessage(`Unknown action: ${action}`, 'warning');
  }
};

/**
 * Show the row the cursor stopped on, without repeating the read write.
 *
 * `handleHeadlineSelect` owns that write, but on the keyboard path it already
 * happened when the cursor landed on the row, and repeating it here would undo
 * an explicit "mark unread" pressed while the pane was still catching up.
 */
const showCursorArticle = async (articleId: number) => {
  headlinesStore.showArticle(articleId);
  if (!shouldAnnounceArticle(articleId, headlinesStore.selectedArticle?.id ?? null)) return;
  runPluginHook(HOOKS.ARTICLE_SET_ACTIVE, articleId);
};

/**
 * Render the article under the keyboard cursor once the keys settle.
 *
 * A held arrow key moves the cursor every ~30 ms, and rendering every article
 * the cursor passes costs a sanitize, a DOM swap and the plugin hooks each
 * time. The list follows the cursor at once; the reading pane only has to show
 * the row it stopped on.
 */
const cursorRender = createCursorRenderScheduler((articleId) => {
  // The cursor may have moved on, or the reader may have left list mode, while
  // the render waited; whatever moved the list owns the pane now.
  if (feedsStore.combinedMode || headlinesStore.cursorId !== articleId) return;
  runDetached(showCursorArticle(articleId), 'cursor article', () => {
    showMessage('Could not open the article', 'error');
  });
});

onUnmounted(() => {
  cursorRender.cancel();
});

const handleArticleClose = () => {
  cursorRender.cancel();
  headlinesStore.clearSelection();
};

// ---------------------------------------------------------------------------
// Phone Back gesture: the drawer and an open article get history entries so
// Back dismisses them instead of leaving the app (legacy reconcileOverlayHistory).
// ---------------------------------------------------------------------------
const overlayStack: string[] = [];
let suppressPopstate = 0;
let suppressReconcile = false;

const isNarrowLayout = () =>
  typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches;

const onWindowResize = (): void => {
  reconcileOverlayHistory();
  measurePanes();
};

const reconcileOverlayHistory = () => {
  if (typeof window === 'undefined' || suppressReconcile) return;

  if (!isNarrowLayout()) {
    while (overlayStack.length > 0) {
      overlayStack.pop();
      suppressPopstate++;
      window.history.back();
    }
    return;
  }

  const open: string[] = [];
  if (headlinesStore.selectedArticle) open.push('article');
  if (sidebarOpen.value) open.push('drawer');

  while (overlayStack.length > 0 && !open.includes(overlayStack[overlayStack.length - 1])) {
    overlayStack.pop();
    suppressPopstate++;
    window.history.back();
  }

  for (const name of open) {
    if (!overlayStack.includes(name)) {
      overlayStack.push(name);
      window.history.pushState({ ttrss_overlay: name }, '');
    }
  }
};

const onOverlayPopState = () => {
  if (suppressPopstate > 0) {
    suppressPopstate--;
    return;
  }
  if (overlayStack.length === 0) return;

  const name = overlayStack.pop();
  suppressReconcile = true;

  if (name === 'drawer') {
    sidebarOpen.value = false;
  } else if (name === 'article') {
    handleArticleClose();
  }

  // Let Vue's post-flush watcher run while reconciliation is still suppressed.
  window.setTimeout(() => {
    suppressReconcile = false;
  }, 0);
};

watch([sidebarOpen, () => headlinesStore.selectedArticle], () => reconcileOverlayHistory(), {
  flush: 'post',
});

/** Mark the unread articles above/below one article as read. */
const handleMarkRelative = async (articleId: number, above: boolean) => {
  const ids = headlinesStore.unreadRelativeTo(articleId, above);
  if (ids.length === 0) {
    showMessage('No unread articles to mark', 'info');
    return;
  }
  await headlinesStore.markAsRead(ids);
  showMessage(`Marked ${ids.length} article(s) as read`, 'success');
};

// Read-on-scroll must not shrink the backend result set while the next page is
// being fetched: the offset is computed from the still-unread loaded rows.
const pendingAutoCatchup = new Set<number>();

/** Mark articles that scrolled past the viewport read (CDM_AUTO_CATCHUP). */
const handleAutoCatchup = async (ids: number[]) => {
  if (ids.length === 0) return;

  if (headlinesStore.loadingMore) {
    ids.forEach(id => pendingAutoCatchup.add(id));
    return;
  }

  ids.forEach(id => pendingAutoCatchup.delete(id));
  await headlinesStore.markAsRead(ids);
};

/** Flush read-on-scroll ids queued while a page was loading. */
const flushPendingAutoCatchup = async () => {
  if (pendingAutoCatchup.size === 0) return;

  const ids = [...pendingAutoCatchup];
  pendingAutoCatchup.clear();
  await headlinesStore.markAsRead(ids);
};

/** Bulk actions from the headlines selection bar. */
const handleBulkAction = async (action: string, ids: number[]) => {
  // A view switch replaces the selection, so a late cleanup must not touch it.
  const view = currentView();

  try {
    if (ids.length === 0) return;
    switch (action) {
      case 'mark_read':
        await headlinesStore.markAsRead(ids);
        showMessage(`${ids.length} article(s) marked as read`, 'success');
        break;
      case 'toggle_unread':
        await headlinesStore.toggleUnread(ids);
        showMessage(`${ids.length} article(s) toggled unread`, 'success');
        break;
      case 'toggle_starred':
        await headlinesStore.toggleStarred(ids);
        showMessage(`${ids.length} article(s) toggled starred`, 'success');
        break;
      case 'toggle_published':
        await headlinesStore.togglePublished(ids);
        showMessage(`${ids.length} article(s) toggled published`, 'success');
        break;
      case 'open_original':
        // Open each selected article's link in a new tab (the legacy behaviour).
        for (const id of ids) {
          openExternalLink(headlinesStore.headlines.find(h => h.id === id)?.link);
        }
        break;
      case 'set_score': {
        const input = window.prompt('New score for the selected articles:', '0');
        if (input === null) break;
        const score = Number.parseInt(input, 10);
        if (Number.isNaN(score)) {
          showMessage('Score must be a number', 'warning');
          break;
        }
        await headlinesStore.setScoreFor(ids, score);
        showMessage(`Score set on ${ids.length} article(s)`, 'success');
        break;
      }
      case 'delete':
        await headlinesStore.deleteArticles(ids);
        showMessage(`${ids.length} article(s) deleted`, 'success');
        break;
      default:
        showMessage(`Unknown bulk action: ${action}`, 'warning');
    }
  } catch (err) {
    showMessage(err instanceof Error ? err.message : 'Bulk action failed', 'error');
  } finally {
    // The acted rows leave the selection, even after a failure, so a retry
    // cannot toggle back what the first attempt already changed. Only these
    // rows: anything selected while the request ran stays selected.
    if (currentView() === view) headlinesStore.deselectHeadlineIds(ids);
  }
};

const handleLoadMore = async () => {
  const feedId = feedsStore.currentFeedId;
  const isCat = feedsStore.currentIsCat;
  await headlinesStore.loadMore(feedId, isCat);
  await flushPendingAutoCatchup();
};

/** Reload the current feed after Feeds/view reports a changed first article. */
const handleReloadCurrent = async () => {
  headlinesStore.firstIdChanged = false;
  await headlinesStore.loadHeadlines(feedsStore.currentFeedId ?? FEED_ALL, feedsStore.currentIsCat);
  restoreReloadAction(headlinesStore);
};

/** Open the next feed/category with unread articles, as the legacy end link does. */
const nextUnreadGuard = createNextUnreadGuard();

/**
 * Which way the reader is moving through the account. The headline list
 * animates the incoming feed in that direction; manual picks from the tree
 * leave it at 0 because the tree already shows which feed was chosen.
 */
const feedSwitchDirection = ref(0);
const feedSwitchSeq = ref(0);
const feedSwitchTarget = ref<string | null>(null);

const markFeedSwitch = (
  direction: number,
  feedId: number | string | null | undefined,
  isCat?: boolean
) => {
  if (!isFeedSwitchTarget(direction, feedId)) return;
  feedSwitchDirection.value = direction;
  // A category and a feed can share an id, and the list only knows which one it
  // shows through its view key, so the target keeps the kind too.
  feedSwitchTarget.value = `${feedId}:${isCat ? 1 : 0}`;
  feedSwitchSeq.value += 1;
};

// Selecting another feed (manually or from next-unread) releases the lock even
// if the plugin-button refresh is slow.
watch(
  () => [feedsStore.currentFeedId, feedsStore.currentIsCat] as const,
  () => {
    nextUnreadGuard.release();
  }
);

const handleNextUnread = async () => {
  // A swipe and the end-link click can both fire for the same gesture, and the
  // next feed can render before the request settles. Ignore overlapping or
  // immediately repeated requests so feeds are not skipped in a chain.
  if (!nextUnreadGuard.tryAcquire()) return;

  try {
    const next = feedsStore.nextUnreadFeed();
    if (!next) {
      showMessage('No unread feed found', 'info');
      return;
    }
    markFeedSwitch(1, next.id, next.isCat);
    await handleFeedSelect(next.id, next.isCat);
  } finally {
    nextUnreadGuard.release();
  }
};

/** Open the headline under the cursor, if there is one. */
const openCursorHeadline = async () => {
  const headline = headlinesStore.cursorHeadline;
  if (headline) await handleHeadlineSelect(headline);
};

// The pane outlives the article it shows, so a new one starts at the top.
watch(
  () => headlinesStore.selectedArticle?.id ?? null,
  async () => {
    await nextTick();
    const pane = document.querySelector<HTMLElement>('.article-panel');
    if (pane) pane.scrollTop = 0;
  }
);

/** Legacy Headlines.line_scroll_offset: one line of the reading pane. */
const LINE_SCROLL = 120;

/**
 * Move the keyboard cursor; outside combined mode the reader pane follows it,
 * which is what marks the row read.
 */
const moveCursor = (delta: number) =>
  moveCursorAndOpen(
    {
      cursorId: headlinesStore.cursorId,
      moveCursor: (step) => headlinesStore.moveCursor(step),
      openCursor: () => {
        const headline = headlinesStore.cursorHeadline;
        if (!headline) return;
        // Opening the row is what marked it read, and the pane now lags the
        // cursor, so a row the cursor passes over is flagged here instead.
        if (!headline.is_read) {
          runDetached(headlinesStore.markAsRead([headline.id]), 'mark passed article read');
        }
        // Every move goes through the scheduler, so a held key coalesces into
        // one render even when the pane is still empty.
        cursorRender.request(headline.id);
      },
      combined: feedsStore.combinedMode,
    },
    delta
  );

/** Pane the scroll/page hotkeys drive. */
const activeScrollPane = (): HTMLElement | null => {
  const pane = scrollPaneFor(feedsStore.combinedMode, Boolean(headlinesStore.selectedArticle));
  return document.querySelector<HTMLElement>(pane === 'article' ? '.article-panel' : '.headlines-list');
};

const scrollActivePane = (distance: number) => {
  activeScrollPane()?.scrollBy({ top: distance, behavior: 'smooth' });
};

const scrollActivePaneByPage = (direction: 1 | -1) => {
  const pane = activeScrollPane();
  if (pane) pane.scrollBy({ top: direction * pane.clientHeight * 0.8, behavior: 'smooth' });
};

/** Page through the headline list, whatever pane the article hotkeys target. */
const scrollHeadlinesByPage = (direction: 1 | -1) => {
  const list = document.querySelector<HTMLElement>('.headlines-list');
  if (list) list.scrollBy({ top: direction * list.clientHeight * 0.8, behavior: 'smooth' });
};

/** Articles a toggle hotkey applies to: the selection, else the cursor row. */
const hotkeyTargetIds = (): number[] =>
  hotkeyArticleIds(headlinesStore.selectedHeadlineIds, headlinesStore.cursorId);

/**
 * Apply a toggle to the selection (or the cursor row) and close the selection
 * bar, as the bulk-action bar does, so a later press cannot reuse the same ids.
 */
const toggleHotkeyTargets = async (toggle: (ids: number[]) => Promise<void>, label: string): Promise<void> => {
  const ids = hotkeyTargetIds();
  if (ids.length === 0) return;

  // A view switch replaces the selection, so a late cleanup must not touch it.
  const view = currentView();

  try {
    await toggle(ids);
  } catch (err) {
    // The rows the server accepted already carry the new value: keeping them
    // selected would let a retry toggle them back. The rejected rows stay, so
    // the retry can reach them.
    if (err instanceof PartialBatchError && currentView() === view) {
      headlinesStore.deselectHeadlineIds(err.applied);
    }
    showMessage(err instanceof Error ? err.message : `${label} failed`, 'error');
    return;
  }

  // The rows the batch consumed leave the selection; a no-op when the toggle
  // ran on the cursor row.
  if (currentView() === view) headlinesStore.deselectHeadlineIds(ids);
};

const currentView = (): string =>
  `${viewKey(feedsStore.currentFeedId, feedsStore.currentIsCat, FEED_ALL)}:${headlinesStore.viewMode}`;

// Another feed or filter replaces the rows under the cursor, so a render queued
// for the old list would open an article that is no longer on screen. A reload
// of the same view keeps the queue: the rows stay, and a failed refresh must
// not leave the pane behind the cursor.
watch(currentView, () => {
  cursorRender.cancel();
});

/** Special feeds whose query depends on the read flag. */
const READ_STATE_FEEDS = new Set<number>([FEED_FRESH, FEED_RECENTLY_READ]);

/** `Q`: mark every feed read, after the legacy confirmation. */
const catchupAllFeeds = async () => {
  if (feedsStore.confirmFeedCatchup && !window.confirm('Mark all articles as read?')) return;

  // The reload below is only for the view the catch-up was started in, and the
  // reader may switch views while the request is in flight.
  const view = currentView();
  const search = headlinesStore.searchQuery;
  const feedId = feedsStore.currentFeedId;
  // A view that hides read rows drops them, and Fresh/Recently Read are built
  // from the read flag whatever the view mode is.
  const needsReload =
    headlinesStore.viewMode === 'adaptive' ||
    headlinesStore.viewMode === 'unread' ||
    (typeof feedId === 'number' && READ_STATE_FEEDS.has(feedId));

  await headlinesStore.catchupAll();
  showMessage('All headlines marked as read', 'success');

  // Every other view keeps its articles and only flips their read flags, and
  // reloading it would cost the loaded pages, the cursor and any inline media
  // for no visible gain.
  if (!needsReload || currentView() !== view || headlinesStore.searchQuery !== search) return;

  // The reload resets the cursor to the first row, so the row the reader was on
  // is captured first. The article is read afterwards: they may have closed or
  // changed it while the request ran.
  const resumeRow = headlinesStore.cursorId;
  const generation = headlinesStore.loadGeneration;

  const applied = await headlinesStore.loadHeadlines(feedId ?? FEED_ALL, feedsStore.currentIsCat);

  // A failed reload keeps the old rows and cursor, and a view switch or a newer
  // load meanwhile wins over any of it: that cursor is not ours to move.
  if (!applied || currentView() !== view || headlinesStore.searchQuery !== search) return;
  if (headlinesStore.loadGeneration !== generation + 1) return;

  // Combined mode expands rows without opening them, so `n`/`p` leave the pane
  // on an older article and the cursor row is the reader's place. In three-panel
  // mode the pane is what they read, so it wins after a refresh reset the cursor.
  const articleId = headlinesStore.selectedArticle?.id ?? null;
  const candidates = feedsStore.combinedMode ? [resumeRow, articleId] : [articleId, resumeRow];
  const keep = candidates.find((id) => id !== null && headlinesStore.headlines.some((h) => h.id === id));
  if (keep !== undefined) headlinesStore.setCursor(keep);
};

/** Open the legacy Search... dialog. */
const openArticleSearch = () => {
  searchDraft.value = '';
  savedSearchName.value = '';
  searchLanguageDraft.value = headlinesStore.searchLanguage;
  searchDialogOpen.value = true;
};

/** Run the dialog's search against the current view. */
const submitSearch = async () => {
  const term = searchDraft.value.trim();
  if (!term) return;
  searchDialogOpen.value = false;
  await runSearch(
    { query: term, language: searchLanguageDraft.value },
    feedsStore.currentFeedId,
    feedsStore.currentIsCat
  );
};

const openFeedSearch = () => {
  feedSearchDraft.value = '';
  feedSearchOpen.value = true;
};

const selectFeedSearchResult = async (item: { id: number; isCat: boolean }) => {
  feedSearchOpen.value = false;
  await handleFeedSelect(item.id, item.isCat);
};

/** Open a preferences tab, used by the toolbar's event-log alert. */
const openSystemLog = () => {
  prefsTab.value = 'system';
  prefsOpen.value = true;
};

/** Open the System tab, which hosts the core update panel. */
/**
 * Keep the shell in step with what the updates panel learned, so the notice and
 * a reopened tab cannot disagree about which release is pending.
 */
const onUpdateInfo = (value: UpdateInfo) => {
  const previous = updateInfo.value;
  // A release or a plugin the user has not been told about yet brings the
  // dismissed notice back. A plugin that dropped off the list was installed, so
  // it is not news.
  const differentRelease = Boolean(value.changeset) && value.changeset?.id !== previous?.changeset?.id;
  const unseen = differentRelease
    || value.plugins.some((name) => !(previous?.plugins ?? []).includes(name));
  applyUpdateInfo(value);
  if (unseen) updateNoticeDismissed.value = false;
};

const openSystemUpdates = () => {
  prefsTab.value = 'updates';
  prefsOpen.value = true;
};

/** Open the Preferences → Plugins tab, where local plugin updates live. */
const openPluginUpdates = () => {
  prefsTab.value = 'plugins';
  prefsOpen.value = true;
};

/** Submit a POST form to backend.php in a new window (legacy postOpenWindow). */
const postOpenWindow = (params: Record<string, string | number>) => {
  const token = (window as unknown as { __csrf_token?: string }).__csrf_token ?? '';
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = 'backend.php';
  form.target = '_blank';
  form.rel = 'noopener noreferrer';

  for (const [name, value] of Object.entries({ ...params, csrf_token: token })) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = String(value);
    form.appendChild(input);
  }

  document.body.appendChild(form);
  form.submit();
  form.remove();
};

/** Feeds::updatedebugger in a new window; only regular feeds can be debugged. */
const debugFeedUpdate = (feedIdArg?: number) => {
  const feedId = feedIdArg ?? feedsStore.currentFeedId;
  const isCat = feedIdArg === undefined && feedsStore.currentIsCat;

  if (isCat || typeof feedId !== 'number' || feedId <= 0) {
    showMessage("You can't debug this kind of feed.", 'warning');
    return;
  }
  postOpenWindow({ op: 'Feeds', method: 'updatedebugger', feed_id: feedId });
};

/** Open a feed picked in the update-errors dialog. */
const openFeedWithError = async (feedId: number) => {
  feedsWithErrorsOpen.value = false;
  await handleFeedSelect(feedId, false);
};

/** Edit a feed picked in the update-errors dialog (legacy: the title was a link). */
const editFeedWithError = (feedId: number) => {
  feedsWithErrorsOpen.value = false;
  openFeedsDialog('edit', feedId);
};

/** A feed was unsubscribed from the update-errors dialog; refresh the tree and list. */
const handleFeedsChanged = async () => {
  await feedsStore.loadFeeds();
  await headlinesStore.loadHeadlines(feedsStore.currentFeedId ?? FEED_ALL, feedsStore.currentIsCat);
};

/** Feeds/view with debug=1 in a new window, mirroring the legacy hotkey. */
const debugViewFeed = () => {
  const feedId = feedsStore.currentFeedId;
  if (typeof feedId !== 'number') {
    showMessage("You can't debug this kind of feed.", 'warning');
    return;
  }
  postOpenWindow({
    op: 'Feeds',
    method: 'view',
    feed: feedId,
    cat: feedsStore.currentIsCat ? 1 : 0,
    timestamps: 1,
    debug: 1,
    view_mode: headlinesStore.viewMode,
    order_by: headlinesStore.orderBy,
    query: headlinesStore.searchQuery,
    search_language: headlinesStore.searchLanguage,
  });
};

/** Dispatch a plugin-provided Select-menu entry to plugin JS. */
const handlePluginSelectAction = (value: string) => {
  if (runPluginSelectMenuAction(value)) {
    showMessage('Plugin action dispatched', 'info');
  } else {
    showMessage(`No plugin handler for "${value}"`, 'warning');
  }
};

/** Dispatch a toolbar action (refresh, catchup, search, view mode, sort). */
// eslint-disable-next-line complexity
const handleToolbarAction = async (action: string, payload?: string | number | object) => {
  const feedId = feedsStore.currentFeedId;
  const isCat = feedsStore.currentIsCat;

  switch (action) {
    case 'refresh': {
      // ForceUpdate now fetches the feed on the server instead of only marking
      // it stale for the daemon. Virtual feeds and categories have no RSS URL
      // to fetch, so they still just reload the list.
      const canFetch = typeof feedId === 'number' && feedId > 0 && !isCat;
      await headlinesStore.loadHeadlines(feedId, isCat, canFetch);
      await feedsStore.loadFeeds();
      if (canFetch) {
        showMessage(
          headlinesStore.feedError
            ? `Feed update failed: ${headlinesStore.feedError}`
            : 'Feed updated',
          headlinesStore.feedError ? 'error' : 'success'
        );
      }
      break;
    }
    case 'catchup':
      // The toolbar may send a time window ('1day'/'1week'/'2week'); the
      // keyboard shortcut sends none, which means "all".
      await catchupCurrentFeed(feedId, isCat, typeof payload === 'string' ? payload : 'all');
      break;
    case 'search':
      await runSearch(payload, feedId, isCat);
      break;
    case 'searchLanguage':
      if (typeof payload === 'string') headlinesStore.searchLanguage = payload;
      break;
    case 'viewMode':
      if (typeof payload === 'string') {
        headlinesStore.setViewMode(payload);
        await headlinesStore.loadHeadlines(feedId, isCat);
      }
      break;
    case 'orderBy':
      if (typeof payload === 'string') {
        headlinesStore.setOrderBy(payload);
        await headlinesStore.loadHeadlines(feedId, isCat);
      }
      break;
    case 'selectBy':
      if (typeof payload === 'string') headlinesStore.selectHeadlinesBy(payload);
      break;
    case 'edit':
      openFeedsDialog('edit', typeof feedId === 'number' && feedId > 0 && !isCat ? feedId : null);
      break;
    case 'delete':
      openFeedsDialog('remove', typeof feedId === 'number' && feedId > 0 && !isCat ? feedId : null);
      break;
    case 'toggle_full_text': {
      const id = headlinesStore.cursorId ?? headlinesStore.selectedArticle?.id;
      if (!id) {
        showMessage('Select an article first.', 'info');
        break;
      }
      try {
        await headlinesStore.toggleFullText(id);
      } catch (err) {
        showMessage(fullTextErrorMessage(err), 'warning');
      }
      break;
    }
    case 'toggleHideRead':
      await feedsStore.toggleHideRead();
      showMessage(
        feedsStore.hideReadFeeds ? 'Hiding read feeds' : 'Showing read feeds',
        'info'
      );
      break;
    case 'toggleCombinedMode':
      await feedsStore.toggleCombinedMode();
      showMessage(
        feedsStore.combinedMode ? 'Combined mode on' : 'Combined mode off',
        'info'
      );
      break;
    case 'toggleCdmExpanded':
      await feedsStore.toggleCdmExpanded();
      showMessage(
        feedsStore.cdmExpanded ? 'Expanding all articles' : 'Expanding the selected article only',
        'info'
      );
      break;
    case 'toggleWideScreen':
      await feedsStore.toggleWideScreen();
      showMessage(
        feedsStore.wideScreen ? 'Widescreen mode on' : 'Widescreen mode off',
        'info'
      );
      break;
    case 'focusSearch':
      openArticleSearch();
      break;
    case 'searchFeeds':
      openFeedSearch();
      break;
    case 'cancelSearch':
      activeSavedSearchId.value = null;
      headlinesStore.setSearchQuery('');
      await headlinesStore.loadHeadlines(feedId, isCat);
      break;
    case 'showAsFeed':
      if (typeof feedId === 'number') {
        generatedFeedId.value = feedId;
        generatedFeedIsCat.value = isCat;
        generatedFeedSearch.value = headlinesStore.searchQuery;
        generatedFeedOpen.value = true;
      }
      break;
    case 'hotkeyHelp':
      hotkeyHelpOpen.value = true;
      break;
    case 'debugFeedUpdate':
      debugFeedUpdate();
      break;
    case 'debugViewFeed':
      debugViewFeed();
      break;
    case 'preferences':
      // Reset the requested tab so a previous log/plugin shortcut does not
      // open Preferences on that tab again.
      prefsTab.value = 'general';
      prefsOpen.value = true;
      break;
    case 'pluginUpdates':
      openPluginUpdates();
      break;
    case 'updates':
      openSystemUpdates();
      break;
    case 'checkUpdates':
      await loadUpdates(true, true);
      break;
    case 'manageFeeds':
      openFeedsDialog();
      break;
    case 'logout':
      await onLogout();
      break;
    default:
      showMessage(`Unknown action: ${action}`, 'warning');
  }
};

/** Hotkeys that scroll the article on screen rather than the list. */
const SCROLL_HOTKEYS = new Set([
  'article_scroll_down',
  'article_scroll_up',
  'article_page_down',
  'article_page_up',
]);

// Keyboard shortcuts. Mirrors the legacy Dojo hotkeys that map cleanly onto the
// three-pane layout (see js/App.js get_hotkeys_map): j/k or arrows move the
// cursor, o/Enter opens, r toggles read, s stars, f publishes, g then u
// refreshes the current feed.
/** Dispatch a legacy hotkey action. */
// eslint-disable-next-line complexity
const handleHotkey = (action: string): void => {
  // The scroll shortcuts act on the article in the pane; if a keyboard move is
  // still waiting to render, the pane would catch up afterwards and take the
  // scroll with it (the pane resets to the top on a new article).
  if (SCROLL_HOTKEYS.has(action)) cursorRender.flush();

  const cursor = headlinesStore.cursorHeadline;
  const currentFeed = feedsStore.currentFeedId ?? FEED_ALL;
  const currentIsCat = feedsStore.currentIsCat;

  switch (action) {
    case 'next_feed':
    case 'prev_feed': {
      const next = feedsStore.nextFeed(action === 'next_feed' ? 1 : -1);
      if (next) {
        markFeedSwitch(feedSwitchDirectionForAction(action), next.id, next.isCat);
        runDetached(handleFeedSelect(next.id, next.isCat), 'feed navigation');
      }
      break;
    }
    case 'next_unread_feed':
    case 'prev_unread_feed': {
      const next = feedsStore.nextUnreadFeed(action === 'next_unread_feed' ? 1 : -1);
      if (next) {
        markFeedSwitch(feedSwitchDirectionForAction(action), next.id, next.isCat);
        runDetached(handleFeedSelect(next.id, next.isCat), 'unread feed navigation');
      }
      break;
    }
    case 'open_article':
      runDetached(openCursorHeadline(), 'open article');
      break;
    case 'next_article':
    case 'next_article_noscroll':
    case 'next_article_noexpand':
    case 'prev_article':
    case 'prev_article_noscroll':
    case 'prev_article_noexpand':
    case 'next_article_or_scroll':
    case 'prev_article_or_scroll': {
      // The rows still belong to the previous feed while a new one loads.
      if (headlinesStore.loading) break;

      const forward = action.startsWith('next_');
      if (action.endsWith('_or_scroll') && feedsStore.combinedMode) {
        // Combined mode shows the articles inline, so the arrows scroll them.
        scrollActivePane(forward ? LINE_SCROLL : -LINE_SCROLL);
      } else {
        moveCursor(forward ? 1 : -1);
      }
      break;
    }
    case 'next_headlines_page':
      scrollHeadlinesByPage(1);
      break;
    case 'prev_headlines_page':
      scrollHeadlinesByPage(-1);
      break;
    case 'article_page_down':
      scrollActivePaneByPage(1);
      break;
    case 'article_page_up':
      scrollActivePaneByPage(-1);
      break;
    case 'article_scroll_down':
      scrollActivePane(LINE_SCROLL);
      break;
    case 'article_scroll_up':
      scrollActivePane(-LINE_SCROLL);
      break;
    case 'search_dialog':
      openArticleSearch();
      break;
    case 'cancel_search':
      headlinesStore.setSearchQuery('');
      runDetached(headlinesStore.loadHeadlines(currentFeed, currentIsCat), 'cancel search');
      break;
    case 'toggle_mark':
      runDetached(toggleHotkeyTargets((ids) => headlinesStore.toggleStarred(ids), 'toggle star'), 'toggle star');
      break;
    case 'toggle_publ':
      runDetached(
        toggleHotkeyTargets((ids) => headlinesStore.togglePublished(ids), 'toggle publish'),
        'toggle publish'
      );
      break;
    case 'toggle_unread':
      runDetached(
        toggleHotkeyTargets((ids) => headlinesStore.toggleUnread(ids), 'toggle unread'),
        'toggle unread'
      );
      break;
    case 'edit_tags':
    case 'create_label':
      if (cursor) labelArticleId.value = cursor.id;
      labelsDialogOpen.value = true;
      break;
    case 'open_in_new_window':
      openExternalLink(cursor?.link);
      break;
    case 'catchup_below':
      if (cursor) runDetached(handleMarkRelative(cursor.id, false), 'catchup below');
      break;
    case 'catchup_above':
      if (cursor) runDetached(handleMarkRelative(cursor.id, true), 'catchup above');
      break;
    case 'toggle_widescreen':
      runDetached(handleToolbarAction('toggleWideScreen'), 'toggle widescreen');
      break;
    case 'toggle_full_text':
      if (!cursor) {
        showMessage('Select an article first.', 'info');
      } else {
        headlinesStore.toggleFullText(cursor.id).catch((err) => {
          showMessage(fullTextErrorMessage(err), 'warning');
        });
      }
      break;
    case 'toggle_cdm_expanded':
    case 'toggle_expand':
      runDetached(handleToolbarAction('toggleCdmExpanded'), 'toggle expanded');
      break;
    case 'feed_debug_update':
      debugFeedUpdate();
      break;
    case 'feed_debug_viewfeed':
      debugViewFeed();
      break;
    case 'email_article':
      if (cursor) {
        window.location.href = `mailto:?subject=${encodeURIComponent(cursor.title)}&body=${encodeURIComponent(cursor.link)}`;
      }
      break;
    case 'close_article':
      handleArticleClose();
      break;
    case 'article_span_grid':
      if (cursor) headlinesListRef.value?.toggleGridSpan(cursor.id);
      break;
    case 'cat_toggle_collapse':
      if (feedsStore.currentIsCat && typeof currentFeed === 'number') {
        feedTreeRef.value?.toggleCategory(currentFeed);
      }
      break;
    case 'select_all':
    case 'select_unread':
    case 'select_marked':
    case 'select_published':
    case 'select_invert':
    case 'select_none':
      headlinesStore.selectHeadlinesBy(action.replace('select_', ''));
      break;
    case 'feed_refresh':
      runDetached(handleToolbarAction('refresh'), 'refresh');
      break;
    case 'feed_unhide_read':
      runDetached(handleToolbarAction('toggleHideRead'), 'toggle hide read');
      break;
    case 'feed_subscribe':
      openFeedsDialog();
      break;
    case 'feed_edit': {
      const id = feedsStore.currentFeedId;
      openFeedsDialog('edit', typeof id === 'number' && id > 0 && !feedsStore.currentIsCat ? id : null);
      break;
    }
    case 'feed_catchup':
      runDetached(handleToolbarAction('catchup'), 'catchup');
      break;
    case 'feed_reverse':
      runDetached(
        handleToolbarAction(
          'orderBy',
          headlinesStore.orderBy === 'date_reverse' ? 'feed_dates' : 'date_reverse'
        ),
        'reverse order'
      );
      break;
    case 'feed_toggle_vgroup':
      runDetached(feedsStore.toggleVfeedGroup(), 'toggle group by feed');
      break;
    case 'feed_toggle_grid':
      runDetached(feedsStore.toggleGrid(), 'toggle grid');
      break;
    case 'toggle_combined_mode':
      runDetached(handleToolbarAction('toggleCombinedMode'), 'toggle combined');
      break;
    case 'catchup_all':
      runDetached(catchupAllFeeds(), 'catchup all');
      break;
    case 'goto_all':
      runDetached(handleFeedSelect(FEED_ALL, false), 'goto all');
      break;
    case 'goto_fresh':
      runDetached(handleFeedSelect(FEED_FRESH, false), 'goto fresh');
      break;
    case 'goto_marked':
      runDetached(handleFeedSelect(-1, false), 'goto starred');
      break;
    case 'goto_published':
      runDetached(handleFeedSelect(-2, false), 'goto published');
      break;
    case 'goto_read':
      runDetached(handleFeedSelect(-6, false), 'goto recently read');
      break;
    case 'goto_prefs':
      prefsOpen.value = true;
      break;
    case 'select_article_cursor': {
      // Legacy toggles the Selected flag of the row under the cursor.
      const id = headlinesStore.cursorId ?? headlinesStore.headlines[0]?.id ?? null;
      if (id !== null) {
        headlinesStore.toggleHeadlineSelected(id, !headlinesStore.selectedHeadlineIds.has(id));
      }
      break;
    }
    case 'create_filter':
      prefsTab.value = 'filters';
      prefsOpen.value = true;
      break;
    case 'collapse_sidebar':
      sidebarOpen.value = !sidebarOpen.value;
      break;
    case 'help_dialog':
      hotkeyHelpOpen.value = true;
      break;
    default: {
      // Plugins register their own hotkeys on App.hotkey_actions.
      const pluginActions = (
        window as unknown as { App?: { hotkey_actions?: Record<string, () => void> } }
      ).App?.hotkey_actions;
      const pluginAction = pluginActions?.[action];

      if (typeof pluginAction === 'function') {
        pluginAction();
      }
      break;
    }
  }
};

// The backend table arrives with the display preferences, so it is read per
// key event rather than captured here.
useKeyboard({
  onAction: handleHotkey,
  prefixes: () => feedsStore.hotkeyPrefixes,
  map: () => feedsStore.hotkeyMap,
  isCombined: () => feedsStore.combinedMode,
  // The reader stays mounted behind the login form, which owns the keyboard.
  enabled: () => authStore.loggedIn,
});

// Card-view plugins read the loaded rows through Headlines.headlines.
watch(
  () => [
    headlinesStore.headlines,
    headlinesStore.headlines.length,
    headlinesStore.contentRevision,
  ] as const,
  (rows) => {
    syncLegacyHeadlines(
      rows[0].map((row) => ({
        id: row.id,
        title: row.title,
        link: row.link,
        content_preview: row.excerpt,
        image_preview: row.image_preview,
      }))
    );
  },
  { immediate: true }
);

// Below the drawer cut-off the article is a full-screen panel, so a keyboard
// user would otherwise keep focus on the headline list behind it.
watch(
  () => (feedsStore.combinedMode ? null : headlinesStore.selectedArticle?.id ?? null),
  async (id) => {
    await nextTick();
    // The pane has just mounted (or unmounted), so its height changed.
    measurePanes();
    if (id === null || !isNarrow.value) return;
    articlePanelRef.value?.focus();
  }
);

/** Plugin markup asks for a feed action with data attributes (no inline JS). */
const onDocumentClick = (event: MouseEvent) => {
  const similar = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-check-url]');
  if (similar) {
    const showSimilar = (window as unknown as {
      Plugins?: { Af_Img_Phash?: { showSimilar?: (element: HTMLElement) => void } };
    }).Plugins?.Af_Img_Phash?.showSimilar;

    if (typeof showSimilar === 'function') {
      event.preventDefault();
      showSimilar(similar);
      return;
    }
  }

  const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-feed-open], [data-feed-edit]');
  if (!target) return;

  const raw = target.getAttribute('data-feed-open') ?? target.getAttribute('data-feed-edit');
  if (raw === null || raw.trim() === '') return;

  const feedId = Number(raw);
  if (!Number.isFinite(feedId) || feedId <= 0) return;

  event.preventDefault();

  if (target.hasAttribute('data-feed-open')) {
    void handleFeedSelect(feedId, false);
  } else {
    openFeedsDialog('edit', feedId);
  }
};

// Lifecycle
onMounted(async () => {
  narrowQuery.addEventListener('change', onNarrowChange);
  // The legacy shell only serves this page to an authenticated session, so a
  // readable CSRF token means we are already logged in.
  const authenticated = await api.checkSession().catch(() => false);
  sessionChecked.value = true;

  if (authenticated) {
    authStore.setLoggedIn(true);

    // Install the plugin bridge before anything renders: plugin hooks fire
    // while the first feed loads.
    installLegacyPluginBridge({
      isCombined: () => feedsStore.combinedMode,
      selectArticle: (id) => {
        const headline = headlinesStore.headlines.find((row) => row.id === Number(id));
        if (headline) void handleHeadlineSelect(headline);
      },
      openArticle: (id) => {
        const headline = headlinesStore.headlines.find((row) => row.id === Number(id));
        if (headline) openExternalLink(headline.link);
      },
      collapseArticle: () => {
        headlinesStore.setCursor(null);
        headlinesStore.clearSelection();
      },
      getActive: () => headlinesStore.cursorId,
      getSelectedIds: () => [...headlinesStore.selectedHeadlineIds],
      toggleUnread: (id, read) => {
        // A plugin call cannot await: report a failure instead of leaving the
        // rejection unhandled.
        runDetached(
          read ? headlinesStore.markAsRead([id]) : headlinesStore.markAsUnread([id]),
          'plugin unread toggle'
        );
      },
      selectFeed: (feedId, isCat) => {
        void handleFeedSelect(feedId, isCat);
      },
      getHash: () => {
        const parsed = parseFeedHash();
        return parsed ? { f: String(parsed.feedId), c: parsed.isCat ? '1' : '0' } : {};
      },
      openSearch: () => openArticleSearch(),
      notify: (text, type) => showMessage(text, type === 'error' ? 'error' : 'info'),
    });

    await loadStartupData();
    applyDefaultViewPrefs();

    applyThemePalette();
    systemThemeQueries.forEach((query) => query.addEventListener('change', onSystemThemeChange));

    try {
      await openInitialFeed();
    } catch (err) {
      console.error('Could not open the initial feed:', err);
      showMessage('Could not load headlines', 'error');
    }

    startPolling();
    scheduleUpdateCheck();
    runPluginHook(HOOKS.INIT_COMPLETE, null);
  }

  window.addEventListener('popstate', onOverlayPopState);
  window.addEventListener('resize', onWindowResize);
  document.addEventListener('click', onDocumentClick);
  // The handles announce the measured size until one is stored.
  await nextTick();
  measurePanes();
});

onUnmounted(() => {
  narrowQuery.removeEventListener('change', onNarrowChange);
  systemThemeQueries.forEach((query) => query.removeEventListener('change', onSystemThemeChange));
  headerObserver?.disconnect();
  stopPolling();
  window.removeEventListener('popstate', onOverlayPopState);
  window.removeEventListener('resize', onWindowResize);
  document.removeEventListener('click', onDocumentClick);
});
</script>

<style scoped>
.app-boot {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100vh;
  height: 100dvh;
  background: rgb(var(--v-theme-background));
}

.ttrss-app {
  display: flex;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  background: rgb(var(--v-theme-background));
  /* Grab strip of a splitter handle. The wide-screen pane maths has to reserve
     it too, otherwise the list loses those 6px from its share. */
  --ttrss-splitter-size: 6px;
}

/* Splitter handles: a 6px grab strip with a 1px grip so they are findable,
   and a focus ring because they are keyboard operable. */
.sidebar-splitter,
.article-splitter {
  position: relative;
  flex: 0 0 var(--ttrss-splitter-size);
  background: transparent;
  touch-action: none;
}

.sidebar-splitter {
  cursor: col-resize;
}

.article-splitter {
  cursor: row-resize;
}

/* Beside the list the same handle runs vertically, so it drags a width. */
.article-splitter--vertical {
  cursor: col-resize;
}

.sidebar-splitter::after,
.article-splitter::after {
  content: '';
  position: absolute;
  background: rgba(var(--v-theme-on-background), 0.14);
  border-radius: 1px;
  transition: background-color 120ms ease, width 120ms ease, height 120ms ease;
}

.sidebar-splitter::after {
  inset: 0 auto 0 50%;
  width: 1px;
  transform: translateX(-50%);
}

.article-splitter::after {
  inset: 50% 0 auto 0;
  height: 1px;
  transform: translateY(-50%);
}

.sidebar-splitter:hover::after,
.sidebar-splitter:focus-visible::after {
  width: 2px;
  background: rgb(var(--v-theme-primary));
}

.article-splitter:hover::after,
.article-splitter:focus-visible::after {
  height: 2px;
  background: rgb(var(--v-theme-primary));
}

/* A vertical handle paints a vertical grip, so it thickens in width instead. */
.article-splitter--vertical::after {
  inset: 0 auto 0 50%;
  width: 1px;
  height: auto;
  transform: translateX(-50%);
}

.article-splitter--vertical:hover::after,
.article-splitter--vertical:focus-visible::after {
  width: 2px;
  height: auto;
}

.sidebar-splitter:focus-visible,
.article-splitter:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: -2px;
}

.app-content {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
}

.app-header {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 2px;
  min-height: 44px;
  padding: 0;
  background: rgb(var(--v-theme-background));
}

/* The toolbar is the header's main row, like the legacy shell. */
.app-header .toolbar {
  flex: 1;
  padding: 0;
  border-bottom: 0;
  background: transparent;
}

/* Desktop keeps the tree visible; the toggle is only for the phone drawer. */
.nav-toggle {
  display: none;
}

.sidebar {
  flex: 0 0 20%;
  width: 20%;
  min-width: 200px;
  max-width: 50vw;
  overflow-y: auto;
  border-right: 1px solid rgba(var(--v-theme-on-background), 0.09);
}

/* The Feedly theme forces the tree transparent with a doubled-id rule
   (`#feeds-holder#feeds-holder`), which shows the list through it when the tree
   is a drawer. Match that specificity and paint it with the surface colour. */
#main #feeds-holder#feeds-holder {
  background-color: rgb(var(--v-theme-surface));
}

.content {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  background: rgb(var(--v-theme-surface));
}

.content-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

/* Widescreen mode mirrors the legacy trailing article pane: list and reading
   pane side by side, with the feed tree collapsed. */
.wide-screen .content-body {
  flex-direction: row;
}

/*
 * The feed tree is a drawer here, so the headline list used to grow into the
 * tree's 20% as well and split the row 50/50 with the reading pane. On a
 * desktop that reads as an oversized title list: the pane is what the reader
 * came for, and the list does not need to scale with the monitor.
 *
 * Keep the list's share of the row, but stop it growing past the width the five
 * column row was built for. The bound is the same 420px floor the splitter
 * enforces (ARTICLE_MIN_LIST_WIDTH) so the default and a dragged pane can never
 * disagree. Capping rather than shrinking keeps the row's own breakpoint intact:
 * HeadlinesList stacks the row and drops its action cluster (readability, open
 * original) once its container is 560px, which the theme's own frame padding
 * takes out of the list (about 90px, more with a raised --base-spacing), so a
 * narrower default would take those controls away on a normal desktop.
 *
 * The pane is the rigid side and the list keeps the flexible one, so this basis
 * is the whole split and a dragged width still wins: the splitter writes the
 * stored width into the pane's flex-basis. The handle's own grab strip is
 * reserved here so the list receives its share rather than its share minus 6px.
 */
.wide-screen .article-panel {
  flex: 0 0 calc(100% - clamp(420px, 50%, 700px) - var(--ttrss-splitter-size));
  border-top: 0;
  border-left: 1px solid rgba(var(--v-theme-on-background), 0.12);
}

/* Status alerts must keep their height; the list below takes the rest. */
.content > .v-alert {
  flex: 0 0 auto;
}

/* The Feedly theme reserves a strip on the left of #main for the legacy
   feeds toggle. The Vue shell puts that control in the header, so the strip is
   dead space - and the only thing left behind when the tree is collapsed. */
body.flat.ttrss_index #main {
  padding-left: 0;
}

/* Between 768px and 992px the Feedly theme turns #main into a scroll-snap
   carousel and pins #content-wrap to the viewport width. That layout belongs to
   the legacy shell, where #feeds-holder and #content-wrap are absolutely
   positioned siblings; in the Vue shell they are flex items, so the pinned width
   only makes #main scroll sideways and re-snap whenever the drawer opens.

   The shell owns its responsive layout at every width, so these are dropped
   unconditionally rather than in a matching media query: nothing outside that
   band depends on the theme's overflow, snap or width rules.

   The 4.7.9 theme also narrowed the carousel to that band, which took the
   phone-width `margin-left: 0` reset with it; without it the theme's own -5px
   margin shifts the flex column left of the viewport. */
body.ttrss_index #main {
  overflow-x: visible;
  scroll-snap-type: none;
}

#main #content-wrap {
  width: auto !important;
  margin-left: 0 !important;
}

.article-panel:focus {
  outline: none;
}

.article-panel {
  flex: 0 0 50%;
  min-height: 0;
  overflow-y: auto;
  border-top: 1px solid rgba(var(--v-theme-on-background), 0.12);
  background: rgb(var(--v-theme-surface));
  scroll-behavior: smooth;
}

.article-panel-enter-active,
.article-panel-leave-active {
  transition: opacity 180ms ease, transform 180ms ease;
}

.article-panel-enter-from,
.article-panel-leave-to {
  opacity: 0;
  transform: translateY(8px);
}

@media (prefers-reduced-motion: reduce) {
  .article-panel {
    scroll-behavior: auto;
  }

  .article-panel-enter-active,
  .article-panel-leave-active {
    transition: none;
  }
}

/* WIDESCREEN_MODE reads as a single column, so the tree starts hidden and the
   header toggle opens it as a drawer; the feed list is never lost. Combined
   mode always keeps the in-flow tree, so it overrides the drawer layout and the
   feed list stays visible next to the combined list. */
@media (min-width: 901px) {
  .wide-screen:not(.combined-mode) .sidebar:not(.open) {
    display: none !important;
  }

  .wide-screen:not(.combined-mode) .sidebar.open {
    display: block;
    position: fixed;
    top: var(--app-header-height, 44px);
    bottom: 0;
    left: 0;
    z-index: 1000;
    width: min(85vw, 320px);
    background: rgb(var(--v-theme-surface));
    box-shadow: 2px 0 10px rgba(0, 0, 0, 0.2);
  }

  .wide-screen:not(.combined-mode) .nav-toggle {
    display: inline-flex;
  }

  .wide-screen:not(.combined-mode) .sidebar-splitter {
    display: none !important;
  }

  .wide-screen:not(.combined-mode) .sidebar-scrim {
    display: block;
    position: fixed;
    inset: var(--app-header-height, 44px) 0 0 0;
    z-index: 999;
    background: rgba(0, 0, 0, 0.35);
  }
}

.search-syntax-link {
  display: inline-block;
  margin-top: 8px;
  color: rgb(var(--v-theme-primary));
  font-size: 0.8125rem;
  text-decoration: none;
}

.search-syntax-link:hover {
  text-decoration: underline;
}

.saved-searches {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid rgba(var(--v-theme-on-background), 0.12);
}

.saved-searches-title {
  margin-bottom: 4px;
  color: rgba(var(--v-theme-on-background), 0.7);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.saved-searches-list {
  overflow-y: auto;
}

.saved-search-save {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 16px;
}

.feed-search-counter {
  color: rgba(var(--v-theme-on-background), 0.55);
  font-size: 0.75rem;
}

.sidebar-scrim {
  display: none;
}

/* Phone layout, mirroring the legacy client: the feed tree is a drawer and
   the reading pane covers the screen instead of sitting beside the list. */
@media (max-width: 900px) {
  .app-header {
    min-height: 44px;
    padding: 0 2px;
  }

  .nav-toggle {
    display: inline-flex;
    width: 34px !important;
    height: 34px !important;
    min-width: 34px !important;
  }

  .sidebar-splitter,
  .article-splitter {
    display: none;
  }

  .sidebar {
    position: fixed;
    top: var(--app-header-height, 52px);
    bottom: 0;
    left: 0;
    z-index: 1100;
    width: min(85vw, 320px) !important;
    flex-basis: auto !important;
    min-width: 0;
    max-width: none;
    background: rgb(var(--v-theme-surface));
    box-shadow: 2px 0 10px rgba(0, 0, 0, 0.2);
    transform: translateX(-100%);
    transition: transform 0.2s ease;
  }

  .sidebar.open {
    transform: translateX(0);
  }

  /*
   * The legacy night, night_blue and compact_night themes ship their own
   * mobile drawer rules for #feeds-holder, including `top: 0 !important`,
   * `height: 100% !important` and `transform: translateX(-100%)`. Those
   * selectors win on specificity and left the Vue drawer unable to open.
   * Re-assert the Vue geometry and open state for every theme.
   */
  #main #feeds-holder.sidebar {
    position: fixed !important;
    top: var(--app-header-height, 52px) !important;
    bottom: 0 !important;
    left: 0 !important;
    /* The mobile article panel is 1001; keep the drawer above it. */
    z-index: 1100 !important;
    width: min(85vw, 320px) !important;
    max-width: none !important;
    height: auto !important;
    transform: translateX(-100%);
    transition: transform 0.2s ease;
  }

  #main #feeds-holder.sidebar.open {
    transform: translateX(0) !important;
  }

  .sidebar-scrim {
    display: block;
    position: fixed;
    inset: var(--app-header-height, 52px) 0 0 0;
    /* Above the reading pane, below the drawer (1100). */
    z-index: 1099;
    background: rgba(0, 0, 0, 0.35);
  }

  .content {
    width: 100%;
  }

  /* With an article open the headline list is hidden and the pane fills the
     column directly under the header. No fixed positioning means no measured
     offset, so there is no gap to get wrong. */
  .content-body:has(> .article-panel) > section {
    display: none;
  }

  .article-panel {
    position: static;
    inset: auto;
    flex: 1 1 auto !important;
    height: auto;
    min-height: 0;
    border-top: 0;
    padding-bottom: env(safe-area-inset-bottom, 0);
  }

  /* Title and actions stay reachable while the article body scrolls. */
  .article-panel .header {
    position: sticky;
    top: 0;
    z-index: 1;
    background: rgb(var(--v-theme-surface));
  }
}

@media (prefers-reduced-motion: reduce) {
  .sidebar,
  #main #feeds-holder.sidebar {
    transition: none !important;
  }
}
</style>
