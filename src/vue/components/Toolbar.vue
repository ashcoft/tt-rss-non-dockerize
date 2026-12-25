<template>
  <div class="toolbar">
    <div class="toolbar-left">
      <template v-if="feedInfo">
        <img
          v-if="showFeedIcon"
          :src="feedIconUrl"
          class="feed-icon"
          width="18"
          height="18"
          alt=""
          @error="iconFailed = true"
        />
        <v-icon v-else icon="mdi-rss" size="18" class="feed-icon" />
        <span class="toolbar-feed-title">{{ feedInfo.title }}</span>
        <span
          v-if="feedBadge"
          class="toolbar-feed-count"
          :title="feedBadge.title"
        >{{ feedBadge.value }} {{ feedBadge.value === 1 ? 'feed' : 'feeds' }}</span>
      </template>
      <span
        v-if="counter"
        class="toolbar-counter"
        :title="counter.title"
        :aria-label="counter.title"
      >{{ counter.value }}</span>
      <span v-if="selectedCount > 0" class="selection-count">
        {{ selectedCount }} article{{ selectedCount === 1 ? '' : 's' }} selected
      </span>
      <template v-if="searchQuery">
        <span class="search-query" :title="searchQuery">Search: {{ searchQuery }}</span>
        <v-btn size="small" variant="text" @click="emit('action', 'cancelSearch')">Cancel search</v-btn>
      </template>
      <v-btn
        v-if="feedInfo"
        icon="mdi-rss-box"
        variant="text"
        size="small"
        title="Show as feed"
        @click="emit('action', 'showAsFeed')"
      />
      <span class="toolbar-center">
        <!-- Feed update error, mirroring the legacy toolbar's error icon. -->
        <v-icon
          v-if="feedError"
          icon="mdi-alert-circle"
          color="error"
          size="18"
          class="ml-2"
          :title="feedError"
        />
      </span>

      <!-- Plugin-provided main toolbar buttons (HOOK_MAIN_TOOLBAR_BUTTON). -->
      <PluginSurface v-if="pluginMainHtml" :html="pluginMainHtml" class="plugin-main-toolbar" />
      <PluginSurface v-if="pluginHeadlineHtml" :html="pluginHeadlineHtml" class="plugin-headline-toolbar" />

      <!-- Legacy alert icons: server reachability, error log, daemon health. -->
      <v-icon
        v-if="networkDown"
        class="net-alert"
        icon="mdi-wifi-off"
        color="warning"
        size="18"
        title="Communication problem with server."
      />
      <v-icon
        v-if="recentLogEvents > 0"
        class="log-alert"
        icon="mdi-alert"
        color="warning"
        size="18"
        title="Recent entries found in event log."
        @click="emit('open-system-log')"
      />
      <v-icon
        v-if="daemonIsRunning === false"
        class="daemon-alert"
        icon="mdi-heart-pulse"
        color="warning"
        size="18"
        title="Update daemon is not running."
      />
      <v-icon
        v-else-if="daemonStampOk === false"
        class="daemon-alert"
        icon="mdi-clock-alert-outline"
        color="warning"
        size="18"
        title="Update daemon is not updating feeds."
      />

      <a
        v-if="updateUrl"
        href="#"
        class="update-link"
        title="A newer release is available"
        @click.prevent="handleAction('updates')"
      >
        <v-icon icon="mdi-new-releases" color="primary" />
      </a>
      <v-btn
        v-if="pluginUpdates"
        icon="mdi-puzzle"
        variant="text"
        title="Plugin updates are available"
        @click="handleAction('pluginUpdates')"
      />
    </div>

    <div class="toolbar-right">


      <!-- Legacy Select menu; bulk actions appear in the list bar. -->
      <v-menu>
        <template #activator="{ props }">
          <v-btn v-bind="props" class="select-button" variant="text">
            Select
            <v-icon end>mdi-chevron-down</v-icon>
          </v-btn>
        </template>
        <v-list>
          <v-list-item
            v-for="item in selectOptions"
            :key="item.value"
            @click="handleAction('selectBy', item.value)"
          >
            <v-list-item-title>{{ item.title }}</v-list-item-title>
          </v-list-item>
          <template v-if="pluginMenuItems.length > 0">
            <v-divider />
            <template v-for="(item, index) in pluginMenuItems" :key="`plugin-${index}`">
              <v-divider v-if="item.separator" />
              <v-list-item
                v-else
                @click="emit('plugin-select', item.value)"
              >
                <v-list-item-title>{{ item.title }}</v-list-item-title>
              </v-list-item>
            </template>
          </template>
        </v-list>
      </v-menu>

      <!-- Values must match the backend's accepted view_mode set. -->
      <v-select
        v-model="viewMode"
        :items="viewModeOptions"
        aria-label="Show"
        density="compact"
        variant="plain"
        hide-details
        class="view-mode"
        @update:model-value="setViewMode"
      />

      <v-menu>
        <template #activator="{ props }">
          <v-btn v-bind="props" class="sort-button" variant="text" :title="`Order by: ${sortLabel}`" :aria-label="`Sort: ${sortLabel}`">
            {{ sortLabel }}
            <v-icon end class="sort-icon">mdi-sort</v-icon>
          </v-btn>
        </template>
        <v-list>
          <v-list-item
            v-for="item in sortOptions"
            :key="item.value"
            :value="item.value"
            :class="{ active: item.value === sortBy }"
            :active="item.value === sortBy"
            @click="handleSort(item.value)"
          >
            <v-list-item-title>{{ item.title }}</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>

      <!-- Mark as read: the default marks everything; the menu items carry the
           time window the backend accepts (1day/1week/2week). -->
      <v-menu>
        <template #activator="{ props }">
          <v-btn v-bind="props" class="catchup-button" variant="text" prepend-icon="mdi-check-all" title="Mark as read">
            Mark as read
            <v-icon end>mdi-chevron-down</v-icon>
          </v-btn>
        </template>
        <v-list>
          <v-list-item
            v-for="item in catchupOptions"
            :key="item.value"
            @click="handleAction('catchup', item.value)"
          >
            <v-list-item-title>{{ item.title }}</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>

      <v-menu>
        <template #activator="{ props }">
          <v-btn icon="mdi-menu" v-bind="props" class="toolbar-menu-button" title="Actions" />
        </template>
        <v-list>
          <!-- Plugin-provided action-menu buttons (HOOK_TOOLBAR_BUTTON). -->
          <PluginSurface
            v-if="pluginToolbarHtml"
            :html="pluginToolbarHtml"
            class="plugin-toolbar-buttons"
          />
          <v-divider v-if="pluginToolbarHtml" />
          <PluginSurface
            v-if="pluginActionHtml"
            :html="pluginActionHtml"
            class="plugin-action-items"
          />
          <v-divider v-if="pluginActionHtml" />
          <v-list-item
            v-for="item in actionOptions"
            :key="item.value"
            :value="item.value"
            @click="handleAction(item.value)"
          >
            <template #prepend>
              <v-icon>{{ item.icon }}</v-icon>
            </template>
            <v-list-item-title>{{ item.title }}</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import type { Feed } from '../types';
import PluginSurface from './PluginSurface.vue';

interface Props {
  feedInfo: Feed | null;
  /** True when the toolbar title is a category rather than a feed. */
  feedIsCat?: boolean;
  /** Feeds in the selected category, including subcategories. */
  feedCount?: number;
  /** Feeds in the selected category that still have unread articles. */
  feedCountUnread?: number;
  /** The current feed's last update error, shown as an icon when set. */
  feedError?: string | null;
  modelViewMode?: string;
  modelOrderBy?: string;
  /** Plugin HTML for HOOK_MAIN_TOOLBAR_BUTTON. */
  pluginMainHtml?: string;
  /** Plugin HTML for HOOK_TOOLBAR_BUTTON. */
  pluginToolbarHtml?: string;
  /** Plugin HTML for HOOK_ACTION_ITEM. */
  pluginActionHtml?: string;
  /** Plugin HTML for HOOK_HEADLINE_TOOLBAR_BUTTON. */
  pluginHeadlineHtml?: string;
  /** Extra sort options from HOOK_HEADLINES_CUSTOM_SORT_MAP. */
  customSortMap?: Record<string, string>;
  /** Link to a newer core release, when one is available. */
  updateUrl?: string;
  /** Base URL of public.php, used to stream feed icons. */
  iconsUrl?: string;
  /** True when one or more local plugins have updates. */
  pluginUpdates?: boolean;
  /** CDM_EXPANDED: every combined row is expanded. */
  cdmExpanded?: boolean;
  /** Number of headlines checked for bulk actions. */
  selectedCount?: number;
  /** Current search term, shown with a cancel link like the legacy toolbar. */
  searchQuery?: string;
  /** WIDESCREEN_MODE: the feed tree is hidden. */
  wideScreen?: boolean;
  /** Number of headlines the active view mode lists, when the list is loaded. */
  viewCount?: number | null;
  /** Plugin `<option>` entries for the Select menu. */
  pluginMenuItems?: Array<{ value: string; title: string; separator: boolean }>;
  /** Recent event-log entries (0 hides the alert icon). */
  recentLogEvents?: number;
  /** Backend reachability, from the transport. */
  networkDown?: boolean;
  /** False when the update daemon is known to be stopped. */
  daemonIsRunning?: boolean | null;
  /** False when the daemon's update stamp is stale. */
  daemonStampOk?: boolean | null;
}

const props = withDefaults(defineProps<Props>(), {
  feedError: null,
  modelViewMode: 'adaptive',
  modelOrderBy: 'default',
  pluginMainHtml: '',
  pluginToolbarHtml: '',
  pluginActionHtml: '',
  pluginHeadlineHtml: '',
  customSortMap: () => ({}),
  updateUrl: '',
  iconsUrl: '/public.php',
  pluginUpdates: false,
  cdmExpanded: true,
  selectedCount: 0,
  feedCountUnread: 0,
  searchQuery: '',
  wideScreen: false,
  viewCount: null,
  pluginMenuItems: () => [],
  recentLogEvents: 0,
  networkDown: false,
  daemonIsRunning: null,
  daemonStampOk: null,
});

const emit = defineEmits<{
  (e: 'action', action: string, payload?: string | number | object): void;
  (e: 'plugin-select', value: string): void;
  (e: 'open-system-log'): void;
}>();

// State
// These mirror the <select> values in index.php and the strings Feeds/view
// understands; arbitrary values are silently ignored by the backend.
const viewMode = ref(props.modelViewMode);
const sortBy = ref(props.modelOrderBy);
const iconFailed = ref(false);

/** Real feed favicon when the feed has one; categories and virtual feeds use the glyph. */
const showFeedIcon = computed(
  () =>
    props.feedInfo !== null &&
    'feed_url' in props.feedInfo &&
    props.feedInfo.id > 0 &&
    props.feedInfo.has_icon !== false &&
    props.iconsUrl !== '' &&
    !iconFailed.value
);

const feedIconUrl = computed(() =>
  props.feedInfo !== null ? `${props.iconsUrl}?op=feed_icon&id=${props.feedInfo.id}` : ''
);

watch(
  () => props.feedInfo?.id,
  () => {
    iconFailed.value = false;
  }
);

// Startup applies the legacy default view/sort after the first render, so the
// local selects must follow the props instead of only initialising from them.
watch(() => props.modelViewMode, (value) => { viewMode.value = value; });
watch(() => props.modelOrderBy, (value) => { sortBy.value = value; });

/**
 * The `N feeds` badge. In the unread view it counts the feeds that still have
 * unread articles, so it drops as the reader clears them; otherwise it is the
 * plain size of the category.
 */
const feedBadge = computed<{ value: number; title: string } | null>(() => {
  if (!props.feedIsCat) return null;

  if (props.modelViewMode === 'unread') {
    const unreadFeeds = props.feedCountUnread ?? 0;
    if (unreadFeeds <= 0) return null;
    return { value: unreadFeeds, title: `${unreadFeeds} feeds with unread in this category` };
  }

  const total = props.feedCount ?? 0;
  if (total <= 0) return null;
  return { value: total, title: `${total} feeds in this category` };
});

/** View modes the server does not count per feed; the loaded rows describe them. */
const SELECTION_MODES = new Set(['marked', 'published', 'has_note']);

/** Virtual feeds whose list ignores the unread filter, so "0 unread" would lie. */
const UNFILTERED_FEED_IDS = new Set([-6]);


const COUNTER_UNITS = new Map<string, string>([
  ['unread', 'unread'],
  ['marked', 'starred'],
  ['published', 'published'],
  ['has_note', 'with a note'],
]);

/**
 * The badge above the articles.
 *
 * Unread and adaptive show the feed's unread total: it is the number the reader
 * is working through, and catch-up lowers it row by row. Every other mode shows
 * the article total, except the selections the server does not count per feed
 * (starred, published, with note) and labels, which report no feed info at all;
 * those count the rows the list holds. Zero still renders, so an emptied unread
 * view reads 0 instead of disappearing.
 */
const counter = computed<{ value: number; title: string } | null>(() => {
  const info = props.feedInfo;
  const mode = props.modelViewMode;
  // null while a foreground load runs, so a stale page never labels the new view.
  const loaded = props.viewCount;

  // The unread view shows the queue the reader is working through, which
  // catch-up lowers row by row. Feeds that ignore the unread filter would
  // report a meaningless zero here.
  const unreadApplies = info !== null
    && (mode === 'unread' ? !UNFILTERED_FEED_IDS.has(info.id) : mode === 'adaptive');

  if (info && mode === 'unread' && unreadApplies) {
    return { value: info.unread, title: `${info.unread} unread` };
  }

  if (info && mode === 'adaptive' && unreadApplies && info.unread > 0) {
    return { value: info.unread, title: `${info.unread} unread` };
  }

  // Starred, published and with-note have no per-feed counter, so the loaded
  // rows are the only source; labels report no feed info at all.
  if (SELECTION_MODES.has(mode) && loaded !== null) {
    const unit = COUNTER_UNITS.get(mode) ?? 'articles';
    return { value: loaded, title: `${loaded} ${unit}` };
  }

  if (info && unreadApplies && info.unread > 0) {
    return { value: info.unread, title: `${info.unread} unread` };
  }
  // Starred/published/archived have no unread counter once read; show their
  // total so the count above the articles is not blank.
  if (info && (info.aux ?? 0) > 0) return { value: info.aux, title: `${info.aux} articles` };

  if (loaded !== null) {
    const unit = COUNTER_UNITS.get(mode) ?? 'articles';
    return { value: loaded, title: `${loaded} ${unit}` };
  }

  return null;
});

const viewModeOptions = [
  { title: 'Adaptive', value: 'adaptive' },
  { title: 'All Articles', value: 'all_articles' },
  { title: 'Starred', value: 'marked' },
  { title: 'Published', value: 'published' },
  { title: 'Unread', value: 'unread' },
  { title: 'With Note', value: 'has_note' },
];

const selectOptions = [
  { title: 'All', value: 'all' },
  { title: 'Unread', value: 'unread' },
  { title: 'Invert', value: 'invert' },
  { title: 'None', value: 'none' },
];

const sortOptions = computed(() => [
  { title: 'Default', value: 'default' },
  { title: 'Newest first', value: 'feed_dates' },
  { title: 'Oldest first', value: 'date_reverse' },
  { title: 'Title', value: 'title' },
  ...Object.entries(props.customSortMap ?? {}).map(([value, title]) => ({ value, title })),
]);

// Mirrors the legacy actions menu (index.php #toolbar .action-button). Labels
// that depend on state are computed so they describe the next action.
const actionOptions = computed(() => [
  { title: 'Preferences...', value: 'preferences', icon: 'mdi-cog' },
  { title: 'Refresh', value: 'refresh', icon: 'mdi-refresh' },
  { title: 'Search...', value: 'focusSearch', icon: 'mdi-magnify' },
  { title: 'Search feeds...', value: 'searchFeeds', icon: 'mdi-filter-outline' },
  { title: 'Show as feed...', value: 'showAsFeed', icon: 'mdi-rss-box' },
  { title: 'Subscribe to feed...', value: 'manageFeeds', icon: 'mdi-plus-box' },
  { title: 'Edit this feed...', value: 'edit', icon: 'mdi-pencil' },
  { title: 'Unsubscribe', value: 'delete', icon: 'mdi-delete' },
  { title: 'Mark as read', value: 'catchup', icon: 'mdi-check-all' },
  { title: '(Un)hide read feeds', value: 'toggleHideRead', icon: 'mdi-eye-off-outline' },
  { title: 'Debug feed update', value: 'debugFeedUpdate', icon: 'mdi-bug-outline' },
  { title: 'Debug viewfeed()', value: 'debugViewFeed', icon: 'mdi-code-json' },
  { title: 'Toggle combined mode', value: 'toggleCombinedMode', icon: 'mdi-view-agenda-outline' },
  {
    title: props.wideScreen ? 'Disable widescreen mode' : 'Enable widescreen mode',
    value: 'toggleWideScreen',
    icon: 'mdi-arrow-expand-horizontal',
  },
  {
    title: props.cdmExpanded ? 'Expand selected article only' : 'Expand all articles',
    value: 'toggleCdmExpanded',
    icon: 'mdi-unfold-more-horizontal',
  },
  { title: 'Check for updates', value: 'checkUpdates', icon: 'mdi-update' },
  { title: 'Keyboard shortcuts help', value: 'hotkeyHelp', icon: 'mdi-keyboard' },
  { title: 'Logout', value: 'logout', icon: 'mdi-logout' },
]);

// Mirrors the legacy #main-catchup-dropdown: the empty value marks everything,
// the others only articles older than the window.
const catchupOptions = [
  { title: 'All articles', value: 'all' },
  { title: 'Older than one day', value: '1day' },
  { title: 'Older than one week', value: '1week' },
  { title: 'Older than two weeks', value: '2week' },
];

// Computed
const sortLabel = computed(() => {
  return sortOptions.value.find(o => o.value === sortBy.value)?.title ?? 'Default';
});

// Methods
/**
 * Sets the view mode and emits an action event.
 * @param mode - The view mode to set ('list', 'grid', or 'expanded').
 */
const setViewMode = (mode: string) => {
  viewMode.value = mode;
  emit('action', 'viewMode', mode);
};

/**
 * Handles sorting by updating sortBy and emitting a sort action.
 * @param command - The command indicating the sort criterion.
 */
const handleSort = (command: string) => {
  sortBy.value = command;
  emit('action', 'orderBy', command);
};

/**
 * Handles a generic action by emitting an action event.
 * @param command - The action command to emit.
 */
const handleAction = (command: string, payload?: string | number | object) => {
  emit('action', command, payload);
};

</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 44px;
  padding: 0 var(--ttrss-space-2, 8px);
  background: rgb(var(--v-theme-background));
  border-bottom: 1px solid rgba(var(--v-theme-on-background), 0.09);
  gap: var(--ttrss-space-2, 8px);
}

.toolbar-left {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.toolbar-right {
  display: flex;
  align-items: center;
  gap: 4px;
}

.toolbar-center {
  display: inline-flex;
  align-items: center;
}

.feed-icon {
  margin-left: 4px;
  color: rgba(var(--v-theme-on-background), 0.65);
}

.search-query {
  max-width: 220px;
  overflow: hidden;
  color: rgba(var(--v-theme-on-background), 0.68);
  font-size: var(--ttrss-text-sm, 0.8125rem);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.selection-count {
  margin-left: 8px;
  color: rgba(var(--v-theme-on-background), 0.68);
  font-size: var(--ttrss-text-sm, 0.8125rem);
  white-space: nowrap;
}

.toolbar-right :deep(.v-btn) {
  font-size: var(--ttrss-text-sm, 0.8125rem);
  text-transform: none;
}

.view-mode :deep(.v-field__outline) {
  display: none;
}

/* The plain select otherwise keeps Vuetify's default 16px, which makes
   "Adaptive" larger than the neighbouring Select / sort / catchup buttons. */
.view-mode :deep(.v-field__input),
.view-mode :deep(.v-select__selection-text) {
  font-size: var(--ttrss-text-sm, 0.8125rem);
}

.view-mode :deep(.v-field) {
  background: transparent;
}

.toolbar-feed-title {
  overflow: hidden;
  color: rgb(var(--v-theme-on-background));
  font-size: var(--ttrss-text-base, 0.9375rem);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Counts mirror the feed tree pane: feed total for categories, unread badge. */
.toolbar-feed-count {
  flex: 0 0 auto;
  margin-left: 8px;
  color: rgba(var(--v-theme-on-background), 0.62);
  font-size: var(--ttrss-text-xs, 0.75rem);
  white-space: nowrap;
}

.toolbar-counter {
  flex: 0 0 auto;
  min-width: 20px;
  margin-left: 8px;
  padding: 1px 6px;
  border-radius: var(--ttrss-radius-pill, 999px);
  background: rgba(var(--v-theme-on-background), 0.08);
  color: rgba(var(--v-theme-on-background), 0.8);
  font-size: var(--ttrss-text-2xs, 0.6875rem);
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.view-mode {
  min-width: 130px;
  max-width: 150px;
}

/* Phone layout: keep the feed title, view/sort and overflow menu; the rest of
   the toolbar lives behind the menu, as in the legacy client. */
@media (max-width: 900px) {
  .toolbar {
    flex: 1 1 auto;
    flex-wrap: wrap;
    min-width: 0;
    gap: 2px;
    padding: 0;
  }

  /* On a phone the title and the controls do not fit on one line: the title
     was left with ~25px and read "All". Give each group its own row. */
  .toolbar-left,
  .toolbar-right {
    flex: 1 1 100%;
    min-width: 0;
  }

  .toolbar-right {
    justify-content: flex-end;
  }

  .toolbar-left {
    gap: 2px;
  }

  .catchup-button,
  .update-link,
  .plugin-main-toolbar,
  .select-button {
    display: none;
  }

  .toolbar-center {
    min-width: 0;
  }

  .toolbar-feed-title {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .toolbar-right {
    gap: 2px;
  }

  .view-mode {
    --v-field-input-min-height: 34px;
    --v-field-padding-top: 0px;
    --v-field-padding-bottom: 0px;
    min-width: 96px;
    max-width: 104px;
    min-height: 34px;
  }

  .toolbar-menu-button {
    width: 34px !important;
    height: 34px !important;
    min-width: 34px !important;
  }

  .view-mode :deep(.v-field__input) {
    padding-left: 4px;
    padding-right: 0;
  }

  .view-mode :deep(.v-select__selection-text) {
    font-size: 13px;
  }

  /* Icon-only: the label does not fit next to the view selector and the
     actions menu on a phone. The menu still carries every sort option. */
  .sort-button {
    width: 34px !important;
    min-width: 34px !important;
    max-width: 34px !important;
    padding: 0 !important;
    font-size: 0 !important;
  }

  .sort-button .sort-icon {
    margin: 0 !important;
    font-size: 18px !important;
  }
}
</style>
