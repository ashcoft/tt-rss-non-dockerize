<template>
  <div ref="rootRef" class="feed-tree">

    <v-list v-model:opened="openedGroups" nav density="compact" class="feed-list">
      <!-- Special Feeds -->
      <v-list-group value="special">
        <template #activator="{ props }">
          <v-list-item v-bind="props" title="Special">
            <template #title>
              <span class="feed-name group-name" :style="{ backgroundColor: tintForName('Special') }">Special</span>
            </template>
            <template #prepend>
              <v-icon>{{ groupIcon('special') }}</v-icon>
            </template>
            <template #append>
              <span v-if="specialUnread > 0" class="counter">{{ specialUnread }}</span>
            </template>
          </v-list-item>
        </template>

        <v-list-item
          v-for="special in specialFeeds"
          :key="special.id"
          :title="special.name"
          :value="String(special.id)"
          @click="handleSelect(String(special.id))"
        >
          <template #title>
            <span class="feed-name" :style="{ backgroundColor: special.bg_color }">{{ special.name }}</span>
          </template>
          <template #prepend>
            <v-icon>{{ special.icon }}</v-icon>
          </template>
          <template #append>
            <span v-if="special.unread > 0 || special.aux > 0" class="counter">
              {{ special.unread > 0 ? special.unread : special.aux }}
            </span>
          </template>
        </v-list-item>
      </v-list-group>

      <!-- Saved searches: recurring queries behave like virtual feeds. -->
      <v-list-group value="saved-searches" v-if="savedSearches.length > 0">
        <template #activator="{ props }">
          <v-list-item v-bind="props" title="Saved searches">
            <template #title>
              <span class="feed-name group-name" :style="{ backgroundColor: tintForName('Saved searches') }">Saved searches</span>
            </template>
            <template #prepend>
              <v-icon>mdi-content-save-search-outline</v-icon>
            </template>
            <template #append>
              <span class="counter">{{ savedSearches.length }}</span>
            </template>
          </v-list-item>
        </template>

        <v-list-item
          v-for="search in savedSearches"
          :key="'saved-' + search.id"
          :title="search.name"
          :value="'saved-' + search.id"
          @click="emit('select-saved-search', search)"
        >
          <template #prepend>
            <v-icon size="16">mdi-magnify</v-icon>
          </template>
          <template #append>
            <v-btn
              icon="mdi-delete-outline"
              size="x-small"
              variant="text"
              title="Delete saved search"
              @click.stop="emit('delete-saved-search', search.id)"
            />
          </template>
        </v-list-item>
      </v-list-group>

      <div v-if="loadingFeeds && categories.length === 0" class="feed-tree-loading" role="status">
        <v-progress-linear class="feed-tree-progress" indeterminate color="primary" />
        <span>Loading feeds…</span>
      </div>

      <!-- Labels -->
      <v-list-group value="labels" v-if="filteredLabels.length > 0">
        <template #activator="{ props }">
          <v-list-item v-bind="props" title="Labels">
            <template #title>
              <span class="feed-name group-name" :style="{ backgroundColor: tintForName('Labels') }">Labels</span>
            </template>
            <template #prepend>
              <v-icon>mdi-label</v-icon>
            </template>
            <template #append>
              <span v-if="labelsUnread > 0" class="counter">{{ labelsUnread }}</span>
            </template>
          </v-list-item>
        </template>

        <v-list-item
          v-for="label in filteredLabels"
          :key="'label-' + label.id"
          :title="label.caption"
          :value="'label-' + label.id"
          @click="handleSelect('label-' + label.id)"
        >
          <template #prepend>
            <div
              class="label-indicator"
              :style="{ backgroundColor: label.bg_color || '#1976d2' }"
            ></div>
          </template>
          <template #append>
            <span v-if="label.unread > 0" class="counter">{{ label.unread }}</span>
          </template>
        </v-list-item>
      </v-list-group>

      <!-- Categories -->
      <v-list-group
        v-for="category in visibleCategories"
        :key="'cat-' + category.id"
        :value="'cat-' + category.id"
        class="category-group"
      >
        <template #activator="{ props }">
          <!-- The category row selects the category on every screen size; the
               +/- icon expands it. v-list-group's own toggle handler is
               dropped so a name click does not also collapse the group. -->
          <v-list-item
            v-bind="groupActivatorProps(props)"
            :title="category.title"
            @click="handleCategoryClick(category.id)"
            @contextmenu.prevent="contextMenuKey = 'cat-' + category.id"
          >
            <v-menu
              :model-value="contextMenuKey === 'cat-' + category.id"
              activator="parent"
              :open-on-click="false"
              location="cursor"
              @update:model-value="(open: boolean) => { if (!open && contextMenuKey === 'cat-' + category.id) contextMenuKey = null; }"
            >
              <v-list density="compact">
                <v-list-item @click="emit('category-action', 'mark_read', category.id)">Mark category as read</v-list-item>
                <v-list-item @click="emit('reorder', 'category', category.id, -1)">Move up</v-list-item>
                <v-list-item @click="emit('reorder', 'category', category.id, 1)">Move down</v-list-item>
              </v-list>
            </v-menu>
            <template #title>
              <span class="feed-name" :style="{ backgroundColor: resolveBgColor(category.title, category.bg_color) }">
                {{ category.title }}
              </span>
            </template>
            <template #prepend>
              <!-- The +/- control only expands or collapses the group. It is a
                   real button so keyboard and screen-reader users can reach it. -->
              <v-btn
                class="category-toggle"
                icon
                size="x-small"
                variant="text"
                density="compact"
                :aria-label="categoryOpen(category.id) ? `Collapse ${category.title}` : `Expand ${category.title}`"
                :aria-expanded="categoryOpen(category.id)"
                @click.stop="toggleCategory(category.id)"
              >
                <v-icon size="18">{{ groupIcon('cat-' + category.id) }}</v-icon>
              </v-btn>
              <v-icon class="category-icon" size="16">mdi-folder-outline</v-icon>
            </template>
            <template #append>
              <span v-if="category.unread > 0" class="counter">{{ category.unread }}</span>
              <span class="feed-actions">
                <v-btn
                  icon="mdi-chevron-up"
                  size="x-small"
                  variant="text"
                  title="Move category up"
                  @click.stop="emit('reorder', 'category', category.id, -1)"
                />
                <v-btn
                  icon="mdi-chevron-down"
                  size="x-small"
                  variant="text"
                  title="Move category down"
                  @click.stop="emit('reorder', 'category', category.id, 1)"
                />
              </span>
            </template>
          </v-list-item>
        </template>

        <v-list-item
          v-for="feed in getFeedsByCategory(category.id)"
          :key="feed.id"
          :title="feed.title"
          :value="String(feed.id)"
          draggable="true"
          :class="{ 'drag-source': draggedFeedId === feed.id, 'drag-over': dragOverFeedId === feed.id }"
          @click="handleSelect(String(feed.id))"
          @contextmenu.prevent="contextMenuKey = 'feed-' + feed.id"
          @dragstart="onDragStart(feed.id, $event)"
          @dragover.prevent="onDragOver(feed.id)"
          @dragleave="dragOverFeedId = null"
          @drop.prevent="onDrop(feed.id)"
          @dragend="onDragEnd"
        >
          <v-menu
            :model-value="contextMenuKey === 'feed-' + feed.id"
            activator="parent"
            :open-on-click="false"
            location="cursor"
            @update:model-value="(open: boolean) => { if (!open && contextMenuKey === 'feed-' + feed.id) contextMenuKey = null; }"
          >
            <v-list density="compact">
              <v-list-item @click="emit('feed-action', 'mark_read', feed.id)">Mark as read</v-list-item>
              <v-list-item @click="emit('feed-action', 'edit', feed.id)">Edit feed</v-list-item>
              <v-list-item @click="emit('feed-action', 'delete', feed.id)">Unsubscribe</v-list-item>
              <v-list-item @click="emit('reorder', 'feed', feed.id, -1)">Move up</v-list-item>
              <v-list-item @click="emit('reorder', 'feed', feed.id, 1)">Move down</v-list-item>
            </v-list>
          </v-menu>
          <template #title>
            <span class="feed-name" :style="{ backgroundColor: resolveBgColor(feed.title, feed.bg_color) }">
              {{ feed.title }}
            </span>
          </template>
          <template #prepend>
            <img
              v-if="feed.has_icon !== false && !iconFailed.has(feed.id)"
              :src="feedIconUrl(feed)"
              class="feed-icon"
              width="16"
              height="16"
              alt=""
              @error="iconFailed.add(feed.id)"
            />
            <v-icon v-else size="16" class="feed-icon-fallback">mdi-rss</v-icon>
          </template>
          <template #append>
            <v-progress-circular
              v-if="loadingFeedId === feed.id"
              class="feed-loading"
              indeterminate
              size="14"
              width="2"
            />
            <v-icon
              v-else-if="feed.error"
              class="feed-error"
              icon="mdi-alert-circle"
              size="14"
              color="warning"
              :title="feed.error"
            />
            <span v-if="feed.unread > 0" class="counter">{{ feed.unread }}</span>
            <span class="feed-actions">
              <v-btn
                icon="mdi-check"
                size="x-small"
                variant="text"
                title="Mark feed as read"
                @click.stop="emit('feed-action', 'mark_read', feed.id)"
              />
              <v-btn
                icon="mdi-pencil"
                size="x-small"
                variant="text"
                title="Edit feed"
                @click.stop="emit('feed-action', 'edit', feed.id)"
              />
              <v-btn
                icon="mdi-chevron-up"
                size="x-small"
                variant="text"
                title="Move feed up"
                @click.stop="emit('reorder', 'feed', feed.id, -1)"
              />
              <v-btn
                icon="mdi-chevron-down"
                size="x-small"
                variant="text"
                title="Move feed down"
                @click.stop="emit('reorder', 'feed', feed.id, 1)"
              />
            </span>
          </template>
        </v-list-item>
      </v-list-group>

      <!-- Uncategorized Feeds -->
      <v-list-group value="uncategorized" v-if="filteredUncategorizedFeeds.length > 0">
        <template #activator="{ props }">
          <v-list-item v-bind="props" title="Uncategorized">
            <template #title>
              <span class="feed-name group-name" :style="{ backgroundColor: uncategorizedBgColor }">Uncategorized</span>
            </template>
            <template #prepend>
              <v-icon>{{ groupIcon('uncategorized') }}</v-icon>
            </template>
            <template #append>
              <span v-if="uncategorizedUnread > 0" class="counter">{{ uncategorizedUnread }}</span>
            </template>
          </v-list-item>
        </template>

        <v-list-item
          v-for="feed in filteredUncategorizedFeeds"
          :key="feed.id"
          :title="feed.title"
          :value="String(feed.id)"
          draggable="true"
          :class="{ 'drag-source': draggedFeedId === feed.id, 'drag-over': dragOverFeedId === feed.id }"
          @click="handleSelect(String(feed.id))"
          @contextmenu.prevent="contextMenuKey = 'feed-' + feed.id"
          @dragstart="onDragStart(feed.id, $event)"
          @dragover.prevent="onDragOver(feed.id)"
          @dragleave="dragOverFeedId = null"
          @drop.prevent="onDrop(feed.id)"
          @dragend="onDragEnd"
        >
          <v-menu
            :model-value="contextMenuKey === 'feed-' + feed.id"
            activator="parent"
            :open-on-click="false"
            location="cursor"
            @update:model-value="(open: boolean) => { if (!open && contextMenuKey === 'feed-' + feed.id) contextMenuKey = null; }"
          >
            <v-list density="compact">
              <v-list-item @click="emit('feed-action', 'mark_read', feed.id)">Mark as read</v-list-item>
              <v-list-item @click="emit('feed-action', 'edit', feed.id)">Edit feed</v-list-item>
              <v-list-item @click="emit('feed-action', 'delete', feed.id)">Unsubscribe</v-list-item>
              <v-list-item @click="emit('reorder', 'feed', feed.id, -1)">Move up</v-list-item>
              <v-list-item @click="emit('reorder', 'feed', feed.id, 1)">Move down</v-list-item>
            </v-list>
          </v-menu>
          <template #title>
            <span class="feed-name" :style="{ backgroundColor: resolveBgColor(feed.title, feed.bg_color) }">
              {{ feed.title }}
            </span>
          </template>
          <template #prepend>
            <img
              v-if="feed.has_icon !== false && !iconFailed.has(feed.id)"
              :src="feedIconUrl(feed)"
              class="feed-icon"
              width="16"
              height="16"
              alt=""
              @error="iconFailed.add(feed.id)"
            />
            <v-icon v-else size="16" class="feed-icon-fallback">mdi-rss</v-icon>
          </template>
          <template #append>
            <v-progress-circular
              v-if="loadingFeedId === feed.id"
              class="feed-loading"
              indeterminate
              size="14"
              width="2"
            />
            <v-icon
              v-else-if="feed.error"
              class="feed-error"
              icon="mdi-alert-circle"
              size="14"
              color="warning"
              :title="feed.error"
            />
            <span v-if="feed.unread > 0" class="counter">{{ feed.unread }}</span>
            <span class="feed-actions">
              <v-btn
                icon="mdi-chevron-up"
                size="x-small"
                variant="text"
                title="Move feed up"
                @click.stop="emit('reorder', 'feed', feed.id, -1)"
              />
              <v-btn
                icon="mdi-chevron-down"
                size="x-small"
                variant="text"
                title="Move feed down"
                @click.stop="emit('reorder', 'feed', feed.id, 1)"
              />
            </span>
          </template>
        </v-list-item>
      </v-list-group>
    </v-list>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import type { Feed, Category, Label } from '../types';
import type { SavedSearch } from '../utils/savedSearches';
import { useLongPressContextMenu } from '../composables/useLongPressContextMenu';
import { resolveBgColor, tintForName } from '../utils/feedColors';

interface Props {
  feeds: Feed[];
  categories: Category[];
  labels?: Label[];
  /** Hide feeds with no unread articles (HIDE_READ_FEEDS). */
  hideRead?: boolean;
  /** Currently selected feed or category, kept visible while hiding read feeds. */
  activeFeedId?: number | string | null;
  /** True when activeFeedId names a category rather than a feed. */
  activeIsCat?: boolean;
  /** Base URL of public.php, which streams each feed's icon. */
  iconsUrl?: string;
  /** Unread counters for the virtual feeds, keyed by feed id. */
  specialCounters?: Record<number, number>;
  /** Total counts for starred/published/archived when they have no unread. */
  specialAuxCounters?: Record<number, number>;
  /** Localized names and tints for the virtual feeds, keyed by feed id. */
  specialMeta?: Partial<Record<number, { name: string; bg_color: string }>>;
  /** HIDE_READ_SHOWS_SPECIAL: keep virtual feeds visible while hiding read ones. */
  hideReadShowsSpecial?: boolean;
  /** FEEDS_SORT_BY_UNREAD: order feeds by their unread count. */
  sortByUnread?: boolean;
  /** Feed currently loading headlines, shown with a spinner. */
  loadingFeedId?: number | null;
  /** The feed tree is still loading; show a hint instead of an empty sidebar. */
  loadingFeeds?: boolean;
  /** Saved searches rendered as a virtual-feed group. */
  savedSearches?: SavedSearch[];
}

const props = withDefaults(defineProps<Props>(), {
  labels: () => [],
  hideRead: false,
  activeFeedId: null,
  activeIsCat: false,
  iconsUrl: '/public.php',
  specialCounters: () => ({}),
  specialAuxCounters: () => ({}),
  specialMeta: () => ({}),
  hideReadShowsSpecial: true,
  sortByUnread: false,
  loadingFeedId: null,
  loadingFeeds: false,
  savedSearches: () => []
});

const emit = defineEmits<{
  (e: 'select', feedId: number | string, isCat: boolean): void;
  (e: 'feed-action', action: string, feedId: number): void;
  (e: 'reorder', kind: 'feed' | 'category', id: number, delta: -1 | 1): void;
  (e: 'select-saved-search', search: SavedSearch): void;
  (e: 'delete-saved-search', id: string): void;
}>();

// Matches LABEL_BASE_INDEX in include/functions.php. Feed ids below it are
// labels; a label's feed id is LABEL_BASE_INDEX - 1 - labelId.
const LABEL_BASE_INDEX = -1024;

// State
const rootRef = ref<HTMLElement | null>(null);
useLongPressContextMenu(rootRef);
const searchQuery = ref('');
const contextMenuKey = ref<string | null>(null);
const draggedFeedId = ref<number | null>(null);
const dragOverFeedId = ref<number | null>(null);

const onDragStart = (feedId: number, event: DragEvent) => {
  draggedFeedId.value = feedId;
  event.dataTransfer?.setData('text/plain', String(feedId));
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
};

const onDragOver = (feedId: number) => {
  dragOverFeedId.value = feedId;
};

const onDrop = (targetFeedId: number) => {
  const sourceFeedId = draggedFeedId.value;
  draggedFeedId.value = null;
  dragOverFeedId.value = null;
  if (sourceFeedId && sourceFeedId !== targetFeedId) {
    emit('move-feed', sourceFeedId, targetFeedId);
  }
};

const onDragEnd = () => {
  draggedFeedId.value = null;
  dragOverFeedId.value = null;
};
// The virtual feed group starts expanded, like the legacy tree.
const openedGroups = ref<string[]>(['special']);

/** Legacy x hotkey: collapse/expand the active category's group. */
const toggleCategory = (categoryId: number) => {
  const key = `cat-${categoryId}`;
  openedGroups.value = openedGroups.value.includes(key)
    ? openedGroups.value.filter(value => value !== key)
    : [...openedGroups.value, key];
};

/** Whether a category's group is currently expanded. */
const categoryOpen = (categoryId: number): boolean =>
  openedGroups.value.includes(`cat-${categoryId}`);

/** A category row click selects it, which loads its articles. */
const handleCategoryClick = (categoryId: number) => {
  handleSelect(`cat-${categoryId}`);
};

/**
 * Drops v-list-group's built-in activator click handler. Without it the row
 * click would toggle the group as well as selecting the category; expansion is
 * driven only by the +/- icon.
 */
const groupActivatorProps = (props: Record<string, unknown>) => {
  const rest = { ...props };
  delete rest.onClick;
  return rest;
};

defineExpose({ toggleCategory });
// Feeds whose icon 404s fall back to the RSS glyph; tracked per feed so one
// broken icon does not hide the rest.
const iconFailed = ref(new Set<number>());

/** URL that streams a feed's cached icon (public.php?op=feed_icon). */
const feedIconUrl = (feed: Feed): string => {
  // getfeedtree already returns an absolute icon URL; use it when present so
  // the tree keeps working when init-params' icons_url is unavailable.
  if (feed.icon && /^(https?:)?\//.test(feed.icon)) return feed.icon;
  return `${props.iconsUrl}?op=feed_icon&id=${feed.id}`;
};

// Special feeds (built-in). IDs mirror the Feeds::FEED_* constants in
// classes/Feeds.php and must not be renumbered. Order and icons match the
// legacy sidebar.
const SPECIAL_FEEDS = [
  { id: -4, name: 'All articles', icon: 'mdi-inbox' },
  { id: -3, name: 'Fresh articles', icon: 'mdi-fire' },
  { id: -1, name: 'Starred articles', icon: 'mdi-star' },
  { id: -2, name: 'Published articles', icon: 'mdi-rss' },
  { id: 0, name: 'Archived articles', icon: 'mdi-archive' },
  { id: -6, name: 'Recently read', icon: 'mdi-restore' },
];

const SPECIAL_ALL_FEED_ID = SPECIAL_FEEDS[0].id;

/**
 * Special feeds with their unread counters. HIDE_READ_FEEDS hides empty
 * virtual feeds unless HIDE_READ_SHOWS_SPECIAL keeps them visible; the active
 * one always stays so the selection is not lost.
 */
const specialFeeds = computed(() => {
  return SPECIAL_FEEDS.map(feed => {
    const meta = props.specialMeta[feed.id];
    const name = meta?.name || feed.name;

    return {
      ...feed,
      name,
      unread: props.specialCounters[feed.id] ?? 0,
      aux: props.specialAuxCounters[feed.id] ?? 0,
      bg_color: meta?.bg_color || tintForName(name),
    };
  }).filter(feed => {
    if (!props.hideRead || props.hideReadShowsSpecial) return true;
    return feed.unread > 0 || feed.id === props.activeFeedId;
  });
});

/** The All articles counter is the total unread shown on the Special group. */
const specialUnread = computed(() =>
  specialFeeds.value.find(feed => feed.id === SPECIAL_ALL_FEED_ID)?.unread ?? 0
);

// Computed
/** Total unread articles across labels, shown on the Labels group header. */
const labelsUnread = computed(() =>
  props.labels.reduce((sum, label) => sum + (label.unread ?? 0), 0)
);

/**
 * Computes the list of labels filtered by the current search query.
 * @returns The filtered array of labels.
 */
const filteredLabels = computed(() => {
  if (!searchQuery.value) return props.labels;
  const query = searchQuery.value.toLowerCase();
  return props.labels.filter(label =>
    label.caption.toLowerCase().includes(query)
  );
});

/**
 * Whether a feed should appear given HIDE_READ_FEEDS. A feed with unread
 * articles always shows; the active feed stays visible so hiding read feeds
 * does not deselect what the user is reading.
 */
const visible = (feed: Feed): boolean => {
  if (!props.hideRead) return true;
  return (feed.unread ?? 0) > 0 ||
    (!props.activeIsCat && feed.id === props.activeFeedId);
};

/**
 * Categories follow the same HIDE_READ_FEEDS rule as their feeds: a read
 * category is hidden unless it still contains a visible feed. The selected
 * category stays so hiding read feeds does not deselect what the user is
 * reading.
 */
const visibleCategories = computed(() => {
  if (!props.hideRead) return props.categories;

  const byId = new Map(props.categories.map(category => [category.id, category]));
  const shown = new Set<number>();

  // Keep a visible category and every ancestor, so nested categories do not
  // disappear while a descendant feed or category is still in use.
  const showWithAncestors = (id: number | null | undefined) => {
    const seen = new Set<number>();

    while (id !== null && id !== undefined && !seen.has(id)) {
      seen.add(id);
      shown.add(id);
      id = byId.get(id)?.parent_id ?? null;
    }
  };

  for (const category of props.categories) {
    if ((category.unread ?? 0) > 0) showWithAncestors(category.id);
    if (props.activeIsCat && category.id === props.activeFeedId) showWithAncestors(category.id);
  }

  for (const feed of props.feeds) {
    if (feed.cat_id && visible(feed)) showWithAncestors(feed.cat_id);
  }

  return props.categories.filter(category => shown.has(category.id));
});

/** +/- toggle glyph for an expandable group, matching the legacy tree. */
const groupIcon = (value: string): string =>
  openedGroups.value.includes(value) ? 'mdi-minus' : 'mdi-plus';

/** Unread articles across all uncategorized feeds, shown on the group row. */
const uncategorizedUnread = computed(() =>
  props.feeds.filter(feed => !feed.cat_id).reduce((sum, feed) => sum + (feed.unread ?? 0), 0)
);

const uncategorizedBgColor = computed(() => tintForName('Uncategorized'));

/**
 * Computes the list of uncategorized feeds filtered by the current search query.
 * @returns The filtered array of uncategorized feeds.
 */
const filteredUncategorizedFeeds = computed(() => {
  const feeds = props.feeds.filter(f => !f.cat_id && visible(f));
  const matched = !searchQuery.value
    ? feeds
    : feeds.filter(feed => feed.title.toLowerCase().includes(searchQuery.value.toLowerCase()));

  return props.sortByUnread
    ? [...matched].sort((a, b) => (b.unread ?? 0) - (a.unread ?? 0))
    : matched;
});

/**
 * Filters feeds by the given category ID and current search query.
 * @param {number} categoryId - The ID of the category to filter feeds by.
 * @returns The filtered array of feeds belonging to the specified category.
 */
const getFeedsByCategory = (categoryId: number) => {
  const feeds = props.feeds.filter(f => f.cat_id === categoryId && visible(f));
  const matched = !searchQuery.value
    ? feeds
    : feeds.filter(feed => feed.title.toLowerCase().includes(searchQuery.value.toLowerCase()));

  return props.sortByUnread
    ? [...matched].sort((a, b) => (b.unread ?? 0) - (a.unread ?? 0))
    : matched;
};

// Handlers
/**
 * Handles selection events from the feed tree.
 * @param {string} index - The index string indicating the selected item (label-, cat-, or feed ID).
 */
const handleSelect = (index: string) => {
  const isLabel = index.startsWith('label-');
  const isCategory = index.startsWith('cat-');

  if (isLabel) {
    // Labels are selected through a synthetic negative feed id: the backend
    // (Feeds::view) treats feed ids below LABEL_BASE_INDEX (-1024) as labels.
    // The label tree reports the raw positive id, so derive the feed id the
    // same way Labels::label_to_feed_id() does: LABEL_BASE_INDEX - 1 - id.
    const labelId = Number.parseInt(index.replace('label-', ''));
    emit('select', LABEL_BASE_INDEX - 1 - Math.abs(labelId), false);
  } else if (isCategory) {
    const catId = Number.parseInt(index.replace('cat-', ''));
    emit('select', catId, true);
  } else {
    const feedId = Number.parseInt(index);
    emit('select', feedId, false);
  }
};
</script>

<style scoped>
.feed-tree {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.search-input {
  flex: 0 0 auto;
  padding: 2px 8px;
}

.feed-tree-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  color: rgba(var(--v-theme-on-background), 0.75);
  font-size: 0.8125rem;
}

.feed-tree-progress {
  flex: 1;
}


.feed-list {
  flex: 1;
  overflow-y: auto;
  background: transparent;
  padding: 2px 0;
  scrollbar-width: thin;
  scroll-behavior: smooth;
  /* Keep a consistent gap between the prepend icon and the label. Vuetify
     otherwise leaves no gap for <img> icons and 32px for <v-icon>. */
  --v-list-prepend-gap: 12px;
}

.feed-list :deep(.v-list-item) {
  min-height: 32px;
  margin: 1px 4px;
  padding: 0 8px;
  border-radius: 6px;
  font-size: 0.875rem;
  transition: background-color 0.18s ease, box-shadow 0.18s ease, color 0.18s ease;
}

/* Feed rows sit one level in so their icon lines up under the folder icon. */
.feed-list :deep(.category-group .v-list-group__items > .v-list-item) {
  padding-inline-start: 30px;
}

.feed-list :deep(.v-list-item-title) {
  min-width: 0;
  font-size: 0.875rem;
}

.feed-list :deep(.v-list-item:hover) {
  background: rgba(var(--v-theme-on-background), 0.065);
}

.feed-list :deep(.v-list-item:focus-visible) {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: -2px;
}

.feed-name {
  display: inline-block;
  max-width: 100%;
  padding: 1px 7px;
  overflow: hidden;
  border-radius: 4px;
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.group-name {
  font-weight: 600;
}

.category-icon {
  margin-left: 2px;
  opacity: 0.55;
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.feed-list :deep(.v-list-item:hover) .category-icon {
  opacity: 0.8;
}

.feed-list :deep(.v-list-group__header) {
  min-height: 30px;
}

.feed-list :deep(.v-list-item.drag-source) {
  opacity: 0.45;
}

.feed-list :deep(.v-list-item.drag-over) {
  box-shadow: inset 0 2px 0 rgb(var(--v-theme-primary));
}

.feed-list :deep(.v-list-item--active) {
  background: rgba(var(--v-theme-primary), 0.12);
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-background));
}

.feed-list :deep(.v-list-item__prepend > .v-icon) {
  font-size: 16px;
  opacity: 0.75;
  transition: opacity 0.18s ease, transform 0.18s cubic-bezier(0.2, 0, 0, 1);
}

.feed-list :deep(.v-list-item:hover) .v-list-item__prepend > .v-icon {
  transform: scale(1.06);
}

/* The category +/- button sits where the legacy tree put its glyph. */
.category-toggle {
  width: 20px;
  height: 20px;
  opacity: 0.75;
  transition: opacity 0.18s ease;
}

.category-toggle :deep(.v-icon) {
  transition: transform 0.18s cubic-bezier(0.2, 0, 0, 1);
}

.category-toggle:hover {
  opacity: 1;
}

.category-toggle:hover :deep(.v-icon) {
  transform: scale(1.1);
}

/* The +/- prepend glyph replaces Vuetify's chevron, as in the legacy tree. */
.feed-list :deep(.v-list-group__header > .v-list-item__append > .v-icon) {
  display: none;
}

.counter {
  min-width: 20px;
  margin-left: auto;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(var(--v-theme-on-background), 0.08);
  color: rgba(var(--v-theme-on-background), 0.8);
  font-size: 0.7rem;
  font-variant-numeric: tabular-nums;
  text-align: center;
  transition: background-color 0.18s ease, color 0.18s ease, transform 0.18s cubic-bezier(0.2, 0, 0, 1);
}

.feed-list :deep(.v-list-item:hover) .counter {
  transform: scale(1.04);
}

.feed-list :deep(.v-list-item--active) .counter {
  background: rgba(var(--v-theme-on-background), 0.14);
  color: rgb(var(--v-theme-on-background));
}

/* Row actions appear on hover, like the legacy tree icons. */
.feed-actions {
  display: inline-flex;
  align-items: center;
  opacity: 0;
  transition: opacity 0.16s ease;
}

.feed-list :deep(.v-list-item:hover .feed-actions),
.feed-list :deep(.v-list-item:focus-within .feed-actions) {
  opacity: 1;
}

.feed-actions :deep(.v-btn) {
  width: 22px;
  height: 22px;
}

.label-indicator {
  width: 8px;
  height: 8px;
  /* Centre the dot in the same 16px column the group icons occupy. */
  margin-inline: 4px;
  border-radius: 50%;
}

.feed-icon,
.feed-icon-fallback {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  object-fit: contain;
  transition: transform 0.18s cubic-bezier(0.2, 0, 0, 1), opacity 0.18s ease;
}

.feed-list :deep(.v-list-item:hover) .feed-icon,
.feed-list :deep(.v-list-item:hover) .feed-icon-fallback {
  transform: scale(1.08);
}

/* Rows fade and lift a touch while their group expands or collapses. */
.feed-list :deep(.expand-transition-enter-active .v-list-item),
.feed-list :deep(.expand-transition-leave-active .v-list-item) {
  transition: opacity 0.22s ease, transform 0.22s cubic-bezier(0.2, 0, 0, 1);
}

.feed-list :deep(.expand-transition-enter-from .v-list-item),
.feed-list :deep(.expand-transition-leave-to .v-list-item) {
  opacity: 0;
  transform: translateY(-4px);
}

@media (max-width: 900px) {
  .feed-actions {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .feed-icon,
  .feed-icon-fallback {
    animation: feed-icon-in 180ms ease backwards;
  }

  @keyframes feed-icon-in {
    from {
      opacity: 0;
      transform: scale(0.9);
    }
  }

  .feed-list :deep(.v-list-item.drag-over) {
    animation: drag-over-pulse 900ms ease-in-out infinite;
  }

  @keyframes drag-over-pulse {
    0%,
    100% {
      box-shadow: inset 0 2px 0 rgba(var(--v-theme-primary), 0.6);
    }

    50% {
      box-shadow: inset 0 2px 0 rgb(var(--v-theme-primary));
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  /* Vuetify animates the group wrapper height; stop it for reduced motion. */
  .feed-list {
    scroll-behavior: auto;
  }

  .feed-list :deep(.v-list-group__items) {
    transition: none !important;
  }

  .feed-icon,
  .feed-icon-fallback,
  .feed-list :deep(.v-list-item.drag-over) {
    animation: none !important;
  }

  .feed-list :deep(.v-list-item),
  .feed-list :deep(.v-list-item__prepend > .v-icon),
  .category-toggle,
  .category-toggle :deep(.v-icon),
  .category-icon,
  .counter,
  .feed-icon,
  .feed-icon-fallback,
  .feed-actions {
    transition-duration: 0.01ms !important;
  }

  .feed-list :deep(.v-list-item:hover) .feed-icon,
  .feed-list :deep(.v-list-item:hover) .feed-icon-fallback,
  .feed-list :deep(.v-list-item:hover) .counter,
  .feed-list :deep(.v-list-item:hover) .v-list-item__prepend > .v-icon,
  .category-toggle:hover :deep(.v-icon) {
    transform: none;
  }

  .feed-list :deep(.expand-transition-enter-from .v-list-item),
  .feed-list :deep(.expand-transition-leave-to .v-list-item) {
    opacity: 1;
    transform: none;
  }
}
</style>
