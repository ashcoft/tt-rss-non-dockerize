<template>
  <v-dialog
    :model-value="modelValue"
    max-width="720"
    @update:model-value="emit('update:modelValue', $event)"
    @after-enter="load"
  >
    <v-card>
      <v-card-title class="d-flex align-center">
        Feeds with update errors
        <v-spacer />
        <v-btn
          icon="mdi-refresh"
          size="small"
          variant="text"
          title="Reload"
          :loading="loading"
          @click="load"
        />
      </v-card-title>

      <v-card-text>
        <v-alert v-if="error" type="error" variant="tonal" density="compact">
          {{ error }}
        </v-alert>

        <v-alert
          v-else-if="!loading && feeds.length === 0"
          type="success"
          variant="tonal"
          density="compact"
        >
          Every feed updated successfully.
        </v-alert>

        <v-list v-else density="compact" class="error-feeds-list">
          <v-list-item
            v-for="feed in feeds"
            :key="feed.id"
            title="Click to edit feed"
            class="error-feed-row"
            @click="emit('edit', feed.id)"
          >
            <v-list-item-title class="feed-title">{{ feed.title || feed.feed_url }}</v-list-item-title>
            <v-list-item-subtitle class="error-message">{{ feed.last_error }}</v-list-item-subtitle>
            <v-list-item-subtitle>{{ feed.feed_url }}</v-list-item-subtitle>

            <template #append>
              <v-btn
                icon="mdi-pencil-outline"
                size="small"
                variant="text"
                title="Edit feed"
                @click.stop="emit('edit', feed.id)"
              />
              <v-btn
                icon="mdi-open-in-app"
                size="small"
                variant="text"
                title="Open feed"
                @click.stop="emit('select', feed.id)"
              />
              <v-btn
                icon="mdi-bug-outline"
                size="small"
                variant="text"
                title="Debug feed update"
                @click.stop="emit('debug', feed.id)"
              />
              <v-btn
                icon="mdi-delete-outline"
                size="small"
                variant="text"
                title="Unsubscribe"
                @click.stop="confirmRemove(feed)"
              />
            </template>
          </v-list-item>
        </v-list>
      </v-card-text>

      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="emit('update:modelValue', false)">Close</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <v-dialog v-model="confirmOpen" max-width="420">
    <v-card>
      <v-card-title class="text-subtitle-1">Unsubscribe?</v-card-title>
      <v-card-text>
        Remove <strong>{{ pendingRemoval?.title || pendingRemoval?.feed_url }}</strong> and its
        articles? This cannot be undone.
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="confirmOpen = false">Cancel</v-btn>
        <v-btn color="error" variant="flat" :loading="removing" @click="removePending">Unsubscribe</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useFeedsStore } from '../../stores';
import api from '../../api/client';
import type { FeedWithError } from '../../api/legacyEndpoints';

defineProps<{ modelValue: boolean }>();
const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'select', feedId: number): void;
  (e: 'edit', feedId: number): void;
  (e: 'debug', feedId: number): void;
  (e: 'changed'): void;
}>();

const feedsStore = useFeedsStore();

const feeds = ref<FeedWithError[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);

const confirmOpen = ref(false);
const removing = ref(false);
const pendingRemoval = ref<FeedWithError | null>(null);

const load = async () => {
  loading.value = true;
  error.value = null;
  try {
    const response = await api.getFeedsWithErrors();
    if (response.status === 0) {
      feeds.value = response.content;
    } else {
      error.value = response.error ?? 'Could not load feeds with errors.';
    }
  } finally {
    loading.value = false;
  }
};

const confirmRemove = (feed: FeedWithError) => {
  pendingRemoval.value = feed;
  confirmOpen.value = true;
};

const removePending = async () => {
  const feed = pendingRemoval.value;
  if (!feed) return;

  removing.value = true;
  error.value = null;

  try {
    const ok = await feedsStore.removeFeed(feed.id);
    confirmOpen.value = false;

    if (!ok) {
      error.value = feedsStore.error ?? 'Could not remove the feed.';
      return;
    }

    emit('changed');
    await load();
  } finally {
    removing.value = false;
  }
};
</script>

<style scoped>
.error-feeds-list {
  max-height: 60vh;
  overflow-y: auto;
}

/* The backend message is the useful part; keep it readable next to the URL. */
.error-message {
  color: rgb(var(--v-theme-error));
  opacity: 1;
  white-space: normal;
}

/* Rows are clickable: the legacy dialog opened the feed editor from the title. */
.error-feed-row {
  cursor: pointer;
}

.error-feed-row:hover .feed-title {
  text-decoration: underline;
}
</style>
