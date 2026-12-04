<template>
  <v-dialog
    :model-value="modelValue"
    max-width="640"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card>
      <v-card-title>Browse new feed</v-card-title>

      <v-card-text>
        <v-select
          v-model="source"
          :items="FEED_SOURCES"
          item-title="title"
          item-value="id"
          label="Source"
        />

        <v-text-field
          v-model="input"
          :label="selectedSource.label"
          :placeholder="selectedSource.placeholder"
          :hint="selectedSource.hint"
          :prepend-inner-icon="source === 'podcast' ? 'mdi-magnify' : 'mdi-rss'"
          persistent-hint
          clearable
          class="mt-2"
          @keyup.enter="source === 'podcast' ? searchPodcasts() : subscribe()"
        />

        <!-- RSSHub routes are paths, so the instance they belong to is part of
             the address. It is kept locally: a per-device convenience, not
             something the server needs to know. -->
        <v-text-field
          v-if="source === 'rsshub'"
          v-model="rsshubInstance"
          label="RSSHub instance"
          placeholder="https://rsshub.example.com"
          hint="The public rsshub.app now rate-limits most routes, so point this at your own instance."
          persistent-hint
          class="mt-2"
        />

        <!-- Podcasts are picked from search results rather than built from a
             URL, so they get their own step. -->
        <template v-if="source === 'podcast'">
          <v-btn
            variant="tonal"
            prepend-icon="mdi-magnify"
            :loading="searching"
            :disabled="!input.trim()"
            class="mt-2"
            @click="searchPodcasts"
          >
            Search podcasts
          </v-btn>
          <v-select
            v-if="podcastResults.length > 0"
            v-model="podcastFeed"
            :items="podcastResults"
            item-title="title"
            item-value="url"
            label="Podcast"
            class="mt-3"
          />
          <v-alert
            v-else-if="searched && !searching"
            type="info"
            variant="tonal"
            density="compact"
            class="mt-3"
          >
            No podcast matched that search.
          </v-alert>
        </template>

        <p v-if="targetUrl" class="text-caption text-medium-emphasis mt-3 mb-0">
          Feed: <span class="text-mono">{{ targetUrl }}</span>
        </p>
        <p v-else-if="input.trim()" class="text-caption text-medium-emphasis mt-3 mb-0">
          That does not look like a {{ selectedSource.title.toLowerCase() }} yet.
        </p>

        <v-select
          v-model="categoryId"
          :items="categoryOptions"
          label="Category"
          item-title="title"
          item-value="id"
          class="mt-3"
        />

        <!-- The page advertises several feeds; the backend adds nothing until
             one is chosen. -->
        <template v-if="discoveredFeeds.length > 1">
          <v-alert type="info" variant="tonal" density="compact" class="mt-2">
            That page advertises {{ discoveredFeeds.length }} feeds.
          </v-alert>
          <v-select
            v-model="chosenFeedUrl"
            :items="discoveredFeeds"
            item-title="title"
            item-value="url"
            label="Feed found on that page"
            class="mt-2"
          />
          <v-btn
            color="primary"
            variant="tonal"
            :disabled="!chosenFeedUrl"
            class="mt-2"
            @click="subscribeChosen"
          >
            Subscribe to selected feed
          </v-btn>
        </template>

        <v-alert v-if="message" :type="messageType" variant="tonal" density="compact" class="mt-4">
          {{ message }}
        </v-alert>
      </v-card-text>

      <v-card-actions>
        <v-spacer />
        <v-btn @click="emit('update:modelValue', false)">Close</v-btn>
        <v-btn
          color="primary"
          :loading="busy"
          :disabled="!targetUrl"
          @click="subscribe()"
        >
          Subscribe
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useFeedsStore } from '../../stores';
import { FEED_SOURCES, buildFeedUrl, type FeedSource, type FeedSourceId } from '../../utils/feedSources';

const props = defineProps<{ modelValue: boolean }>();
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void }>();

const feedsStore = useFeedsStore();

/** Remembered per device; see the RSSHub instance field. */
const RSSHUB_INSTANCE_KEY = 'ttrss-browse-new-feed-rsshub';

const readStoredInstance = (): string => {
  try {
    return localStorage.getItem(RSSHUB_INSTANCE_KEY) ?? '';
  } catch {
    // Private mode or a blocked store: the field simply starts empty.
    return '';
  }
};

const source = ref<FeedSourceId>('url');
const input = ref('');
const rsshubInstance = ref(readStoredInstance());
const categoryId = ref(0);
const busy = ref(false);
const searching = ref(false);
const searched = ref(false);
const message = ref('');
const messageType = ref<'success' | 'error' | 'info'>('success');
const discoveredFeeds = ref<Array<{ url: string; title: string }>>([]);
const chosenFeedUrl = ref<string | null>(null);
const podcastResults = ref<Array<{ url: string; title: string }>>([]);
const podcastFeed = ref<string | null>(null);

const selectedSource = computed<FeedSource>(
  () => FEED_SOURCES.find(entry => entry.id === source.value) ?? FEED_SOURCES[0]
);

/** Categories the feed can be filed under; 0 is "Uncategorized". */
const categoryOptions = computed(() => [
  { id: 0, title: 'Uncategorized' },
  ...feedsStore.categories.map(category => ({ id: category.id, title: category.title })),
]);

/** What Subscribe will add, or null while the input is incomplete. */
const targetUrl = computed<string | null>(() => {
  if (source.value === 'podcast') {
    return podcastFeed.value;
  }

  return buildFeedUrl(source.value, input.value, rsshubInstance.value);
});

const notify = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
  message.value = text;
  messageType.value = type;
};

/** Human text for the legacy Feeds/add status codes. */
const subscribeFailure = (code: number, fallback: string): string => {
  switch (code) {
    case 2:
      return 'Specified URL seems to be invalid.';
    case 3:
      return "Specified URL doesn't seem to contain any feeds.";
    case 5:
      return "Couldn't download the specified URL.";
    case 6:
      return 'Invalid content.';
    case 8:
      return 'You are not allowed to perform this operation.';
    default:
      return fallback;
  }
};

const reset = () => {
  source.value = 'url';
  input.value = '';
  categoryId.value = 0;
  message.value = '';
  searched.value = false;
  podcastResults.value = [];
  podcastFeed.value = null;
  discoveredFeeds.value = [];
  chosenFeedUrl.value = null;
};

// A dialog that reopens should not show the previous attempt's result.
watch(
  () => props.modelValue,
  open => {
    if (!open) reset();
  }
);

// Keep the RSSHub instance across sessions, but never let a blocked store
// break the dialog.
watch(rsshubInstance, value => {
  try {
    localStorage.setItem(RSSHUB_INSTANCE_KEY, value);
  } catch {
    // Ignored: the value still works for this session.
  }
});

const searchPodcasts = async () => {
  const term = input.value.trim();

  if (!term) {
    return;
  }

  searching.value = true;
  message.value = '';

  try {
    const response = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=podcast&limit=10`
    );

    if (!response.ok) {
      throw new Error(`search failed with ${response.status}`);
    }

    const payload = (await response.json()) as {
      results?: Array<{ collectionName?: string; feedUrl?: string }>;
    };

    podcastResults.value = (payload.results ?? [])
      .filter(result => typeof result.feedUrl === 'string' && result.feedUrl !== '')
      .map(result => ({
        url: result.feedUrl as string,
        title: result.collectionName ?? (result.feedUrl as string),
      }));
    podcastFeed.value = podcastResults.value[0]?.url ?? null;
  } catch {
    notify('Podcast search failed.', 'error');
    podcastResults.value = [];
    podcastFeed.value = null;
  } finally {
    searching.value = false;
    searched.value = true;
  }
};

const subscribe = async (url: string | null = targetUrl.value) => {
  if (!url) {
    return;
  }

  busy.value = true;
  const result = await feedsStore.addFeed(url, { categoryId: categoryId.value });
  busy.value = false;

  if (result.ok) {
    if (result.code === 0) {
      notify('You are already subscribed to this feed.', 'info');
      return;
    }
    emit('update:modelValue', false);
    return;
  }

  if (result.feeds.length > 1) {
    discoveredFeeds.value = result.feeds;
    chosenFeedUrl.value = result.feeds[0]?.url ?? null;
    message.value = '';
    return;
  }

  notify(subscribeFailure(result.code, feedsStore.error ?? 'Failed to add feed'), 'error');
};

const subscribeChosen = () => {
  if (chosenFeedUrl.value) return subscribe(chosenFeedUrl.value);
};
</script>
