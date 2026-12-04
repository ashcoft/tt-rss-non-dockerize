<template>
  <v-dialog
    :model-value="modelValue"
    max-width="640"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card>
      <v-card-title>Browse new feed</v-card-title>

      <v-card-text>
        <p class="text-body-2 text-medium-emphasis mb-3">
          Find a feed in the Feedspot widget, then paste the feed or site URL here and pick
          the category it belongs to.
        </p>

        <!-- Feedspot sends `X-Frame-Options: SAMEORIGIN`, so the widget cannot be
             framed here; it opens in its own tab instead. -->
        <v-btn
          variant="tonal"
          prepend-icon="mdi-open-in-new"
          :href="FEEDSPOT_WIDGET_URL"
          target="_blank"
          rel="noopener noreferrer"
          class="mb-4"
        >
          Open Feedspot widget
        </v-btn>

        <v-text-field
          v-model="feedUrl"
          label="Feed or site URL"
          placeholder="https://example.com/feed.xml"
          prepend-inner-icon="mdi-rss"
          clearable
          @keyup.enter="subscribe()"
        />

        <v-select
          v-model="categoryId"
          :items="categoryOptions"
          label="Category"
          item-title="title"
          item-value="id"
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
          :disabled="!feedUrl.trim()"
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

const props = defineProps<{ modelValue: boolean }>();
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void }>();

const feedsStore = useFeedsStore();

/** Feedspot's widget builder; the embed code it produces needs a paid plan. */
const FEEDSPOT_WIDGET_URL = 'https://www.feedspot.com/widget';

const feedUrl = ref('');
const categoryId = ref(0);
const busy = ref(false);
const message = ref('');
const messageType = ref<'success' | 'error' | 'info'>('success');
const discoveredFeeds = ref<Array<{ url: string; title: string }>>([]);
const chosenFeedUrl = ref<string | null>(null);

/** Categories the feed can be filed under; 0 is "Uncategorized". */
const categoryOptions = computed(() => [
  { id: 0, title: 'Uncategorized' },
  ...feedsStore.categories.map(category => ({ id: category.id, title: category.title })),
]);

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
  feedUrl.value = '';
  categoryId.value = 0;
  message.value = '';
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

const subscribe = async (url: string = feedUrl.value) => {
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

  notify(
    subscribeFailure(result.code, feedsStore.error ?? 'Failed to add feed'),
    'error'
  );
};

const subscribeChosen = () => {
  if (chosenFeedUrl.value) return subscribe(chosenFeedUrl.value);
};
</script>
