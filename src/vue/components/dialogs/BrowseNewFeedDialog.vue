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
          @click:clear="input = ''"
          @keyup.enter="handleEnter"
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
            :disabled="!input?.trim() || searching"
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
        <p v-else-if="input?.trim()" class="text-caption text-medium-emphasis mt-3 mb-0">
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
        <FeedChoiceSelect
          v-model="chosenFeedUrl"
          :feeds="discoveredFeeds"
          :loading="busy"
          @subscribe="subscribeChosen"
        />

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
          :disabled="!targetUrl || busy"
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
import FeedChoiceSelect from '../FeedChoiceSelect.vue';
import { FEED_SOURCES, buildFeedUrl, type FeedSource, type FeedSourceId } from '../../utils/feedSources';
import { subscribeFailure } from '../../utils/subscribeFailure';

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
const input = ref<string | null>('');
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

/** Invalidates in-flight requests when the dialog closes or the view changes. */
let subscribeSeq = 0;
let searchSeq = 0;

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

  return buildFeedUrl(source.value, input.value ?? '', rsshubInstance.value);
});

const notify = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
  message.value = text;
  messageType.value = type;
};

const reset = () => {
  // A request that finishes after this point must not touch the new session.
  subscribeSeq++;
  searchSeq++;

  source.value = 'url';
  input.value = '';
  categoryId.value = 0;
  message.value = '';
  busy.value = false;
  searching.value = false;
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

// A changed URL or source invalidates the previous page's discoveries and
// podcast results; otherwise the chooser can still subscribe the old feed.
watch([source, input], () => {
  searchSeq++;
  searching.value = false;
  discoveredFeeds.value = [];
  chosenFeedUrl.value = null;
  message.value = '';
  podcastResults.value = [];
  podcastFeed.value = null;
  searched.value = false;
});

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
  const term = input.value?.trim() ?? '';

  if (!term || searching.value) {
    return;
  }

  const seq = ++searchSeq;
  searching.value = true;
  message.value = '';

  try {
    const response = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=podcast&limit=10`
    );

    if (seq !== searchSeq) return;

    if (!response.ok) {
      throw new Error(`search failed with ${response.status}`);
    }

    const payload = (await response.json()) as {
      results?: Array<{ collectionName?: string; feedUrl?: string }>;
    };

    if (seq !== searchSeq) return;

    podcastResults.value = (payload.results ?? [])
      .filter(result => typeof result.feedUrl === 'string' && result.feedUrl !== '')
      .map(result => ({
        url: result.feedUrl as string,
        title: result.collectionName ?? (result.feedUrl as string),
      }));
    podcastFeed.value = podcastResults.value[0]?.url ?? null;
  } catch {
    if (seq !== searchSeq) return;
    notify('Podcast search failed.', 'error');
    podcastResults.value = [];
    podcastFeed.value = null;
  } finally {
    if (seq === searchSeq) {
      searching.value = false;
      searched.value = true;
    }
  }
};

const handleEnter = () => {
  if (busy.value || searching.value) return;

  if (source.value === 'podcast') {
    void searchPodcasts();
  } else {
    void subscribe();
  }
};

const subscribe = async (url: string | null = targetUrl.value) => {
  if (!url || busy.value) {
    return;
  }

  const seq = ++subscribeSeq;
  busy.value = true;
  message.value = '';

  try {
    const result = await feedsStore.addFeed(url, { categoryId: categoryId.value });

    // The dialog was closed or reopened, or a newer request took over.
    if (seq !== subscribeSeq) return;

    if (result.ok) {
      if (result.message) {
        notify(result.message, 'error');
        return;
      }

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

    discoveredFeeds.value = [];
    chosenFeedUrl.value = null;
    notify(subscribeFailure(result.code, result.message || 'Failed to add feed'), 'error');
  } catch (err) {
    if (seq !== subscribeSeq) return;
    notify(err instanceof Error ? err.message : 'Failed to add feed', 'error');
  } finally {
    if (seq === subscribeSeq) {
      busy.value = false;
    }
  }
};

const subscribeChosen = () => {
  if (busy.value || !chosenFeedUrl.value) return;
  void subscribe(chosenFeedUrl.value);
};
</script>
