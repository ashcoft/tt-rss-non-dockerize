<template>
  <div class="feed-panel">

        <v-tabs v-model="tab" color="primary" class="feed-tabs">
          <v-tab value="add">Add Feed</v-tab>
          <v-tab value="edit">Edit Feed</v-tab>
          <v-tab value="batch">Batch</v-tab>
          <v-tab value="remove">Remove / Purge</v-tab>
          <v-tab value="categories">Categories</v-tab>
          <v-tab value="opml">OPML</v-tab>
          <v-tab value="sharing">Sharing</v-tab>
          <v-tab value="maintenance">Maintenance</v-tab>
        </v-tabs>

        <div class="feed-panel-body">
        <v-window v-model="tab" class="mt-4">
          <!-- Add feed -->
          <v-window-item value="add">
            <v-text-field
              v-model="newFeedUrl"
              label="URL"
              placeholder="https://example.com/"
              prepend-inner-icon="mdi-rss"
            />
            <v-select
              v-model="newFeedCategory"
              :items="categoryOptions"
              label="Category"
              item-title="title"
              item-value="id"
              clearable
            />
            <v-select
              v-model="newFeedUpdateInterval"
              :items="updateIntervals"
              label="Update interval"
              item-title="title"
              item-value="value"
            />
            <v-checkbox
              v-model="newFeedNeedsAuth"
              label="This feed requires authentication"
              hide-details
              density="compact"
            />
            <template v-if="newFeedNeedsAuth">
              <v-text-field v-model="newFeedAuthLogin" label="Login" autocomplete="new-password" />
              <v-text-field
                v-model="newFeedAuthPass"
                label="Password"
                type="password"
                autocomplete="new-password"
              />
            </template>
            <v-btn
              color="primary"
              :loading="busy"
              :disabled="!newFeedUrl"
              @click="addFeed"
            >
              Subscribe
            </v-btn>

            <v-alert
              v-if="rssFinderSuggested"
              type="warning"
              variant="tonal"
              density="compact"
              class="mt-4"
            >
              No feed was found there.
              <a :href="rssFinderLink(rssFinderSuggested)" target="_blank" rel="noopener noreferrer">
                Build one on rss.dony.me
              </a>
              and paste the URL it gives you above.
            </v-alert>

            <p class="text-caption text-medium-emphasis mt-3">
              No feed on the page?
              <a :href="rssFinderLink(newFeedUrl)" target="_blank" rel="noopener noreferrer">
                Generate one on rss.dony.me
              </a>.
            </p>

            <!-- The page advertises more than one feed; the backend adds
                 nothing until one is chosen. -->
            <FeedChoiceSelect
              v-model="chosenFeedUrl"
              :feeds="discoveredFeeds"
              :loading="busy"
              @subscribe="subscribeChosen"
            />
          </v-window-item>

          <!-- Edit feed -->
          <v-window-item value="edit">
            <v-autocomplete
              v-model="editFeedId"
              :items="feedStore.feeds"
              :custom-filter="editFeedAutocompleteFilter"
              :filter-keys="['title']"
              label="Feed"
              placeholder="Search by title, URL or category"
              prepend-inner-icon="mdi-magnify"
              item-title="title"
              item-value="id"
              density="compact"
              clearable
              hide-details
              no-data-text="No feeds match your search"
              class="mb-2"
              @update:model-value="loadFeedDetails"
            />
            <template v-if="editDetails">
              <v-text-field v-model="editDetails.title" label="Title" />
              <v-text-field
                v-model="editDetails.feed_url"
                label="Feed URL"
                placeholder="https://example.com/feed.xml"
                prepend-inner-icon="mdi-rss"
              />
              <v-alert
                v-if="!editDetails.feed_url"
                type="warning"
                variant="tonal"
                density="compact"
                class="mb-3"
              >
                This feed has no RSS URL.
                <a :href="rssFinderLink(editDetails.site_url)" target="_blank" rel="noopener noreferrer">
                  Build one on rss.dony.me
                </a>
                and paste the result into the Feed URL field above.
              </v-alert>
              <v-text-field v-model="editDetails.site_url" label="Site URL" />
              <div class="d-flex align-center ga-3 mb-3">
                <v-avatar size="40" rounded>
                  <v-img v-if="iconPreviewUrl" :src="iconPreviewUrl" alt="Feed icon" />
                  <v-icon v-else icon="mdi-rss" />
                </v-avatar>
                <v-file-input
                  v-model="iconFile"
                  label="Custom icon"
                  accept="image/*"
                  density="compact"
                  hide-details
                  style="max-width: 280px"
                />
                <v-btn
                  size="small"
                  variant="tonal"
                  :disabled="!iconFile"
                  :loading="busy"
                  @click="runDetached(uploadIcon(), 'upload icon')"
                >
                  Upload
                </v-btn>
                <v-btn
                  size="small"
                  variant="text"
                  :loading="busy"
                  @click="runDetached(resetIcon(), 'reset icon')"
                >
                  Reset
                </v-btn>
              </div>
              <v-select
                v-model="editDetails.cat_id"
                :items="categoryOptions"
                label="Category"
                item-title="title"
                item-value="id"
                clearable
              />
              <v-select
                v-model="editDetails.update_interval"
                :items="updateIntervals"
                label="Update interval"
                item-title="title"
                item-value="value"
              />
              <v-select
                v-model="editDetails.purge_interval"
                :items="purgeIntervals"
                label="Purge articles"
                item-title="title"
                item-value="value"
              />

              <v-expansion-panels variant="accordion" class="mb-3">
                <v-expansion-panel title="Advanced">
                  <v-expansion-panel-text>
                    <v-text-field v-model="editDetails.auth_login" label="HTTP username" density="compact" />
                    <v-text-field v-model="editDetails.auth_pass" label="HTTP password" type="password" density="compact" />
                    <v-checkbox v-model="editDetails.private" label="Private" hide-details density="compact" />
                    <v-checkbox v-model="editDetails.cache_images" label="Cache images" hide-details density="compact" />
                    <v-checkbox v-model="editDetails.hide_images" label="Hide images" hide-details density="compact" />
                    <v-checkbox v-model="editDetails.mark_unread_on_update" label="Mark unread on update" hide-details density="compact" />
                    <v-checkbox v-model="editDetails.include_in_digest" label="Include in digest" hide-details density="compact" />
                    <v-checkbox v-model="editDetails.always_display_enclosures" label="Always display enclosures" hide-details density="compact" />
                  </v-expansion-panel-text>
                </v-expansion-panel>
              </v-expansion-panels>

              <!-- HOOK_PREFS_EDIT_FEED: plugin-provided settings for this feed.
                   Their input values are collected on save and posted with the
                   rest of the record, so HOOK_PREFS_SAVE_FEED sees them. -->
              <div v-if="editDetails.pluginMarkup" ref="pluginFieldsRef" class="feed-plugin-fields">
                <PluginSurface :html="editDetails.pluginMarkup" />
              </div>

              <div class="d-flex align-center flex-wrap ga-2">
                <v-btn color="primary" :loading="busy" @click="saveFeedChanges">Save</v-btn>
                <v-spacer />
                <template v-if="pendingFeedRemoval === null">
                  <v-btn
                    color="warning"
                    variant="tonal"
                    :loading="busy"
                    :title="`Unsubscribe from ${editDetails.title}`"
                    @click="startFeedRemoval('unsubscribe')"
                  >
                    Unsubscribe
                  </v-btn>
                  <v-btn
                    color="error"
                    variant="tonal"
                    :loading="busy"
                    :title="`Delete ${editDetails.title} and its articles`"
                    @click="startFeedRemoval('delete')"
                  >
                    Delete
                  </v-btn>
                </template>
              </div>
              <p v-if="pendingFeedRemoval === null" class="text-caption text-grey mt-2">
                Unsubscribe stops following this feed and keeps starred articles in Archived.
                Delete also removes its articles. Both act on the feed you are editing.
              </p>
              <v-alert v-else type="warning" variant="tonal" density="compact" class="mt-2">
                <p class="mb-2">{{ pendingFeedRemovalCopy }}</p>
                <div class="d-flex gap-2">
                  <v-btn
                    size="small"
                    :color="pendingFeedRemoval.action === 'delete' ? 'error' : 'warning'"
                    :loading="busy"
                    @click="confirmFeedRemoval"
                  >
                    {{ pendingFeedRemoval.action === 'delete' ? 'Delete feed and articles' : 'Unsubscribe' }}
                  </v-btn>
                  <v-btn size="small" variant="text" @click="pendingFeedRemoval = null">Cancel</v-btn>
                </div>
              </v-alert>
            </template>
            <p v-else class="text-caption text-grey mt-2">Select a feed to edit.</p>
          </v-window-item>

          <!-- Remove / purge feed -->
          <v-window-item value="remove">
            <v-autocomplete
              v-model="selectedFeedId"
              :items="feedStore.feeds"
              :custom-filter="removeFeedAutocompleteFilter"
              :filter-keys="['title']"
              label="Feed"
              placeholder="Search by title, URL or category"
              prepend-inner-icon="mdi-magnify"
              item-title="title"
              item-value="id"
              density="compact"
              clearable
              hide-details
              no-data-text="No feeds match your search"
              class="mb-2"
            />
            <div class="d-flex gap-2 mt-2">
              <v-btn color="warning" :disabled="!selectedFeedId" :loading="busy" @click="purge">
                Purge articles
              </v-btn>
              <v-btn color="error" :disabled="!selectedFeedId" :loading="busy" @click="remove">
                Unsubscribe
              </v-btn>
            </div>
          </v-window-item>

          <!-- Categories -->
          <v-window-item value="categories">
            <v-text-field v-model="newCategoryTitle" label="New category name" prepend-inner-icon="mdi-folder-plus" />
            <v-btn
              color="primary"
              class="mb-4"
              :disabled="!newCategoryTitle"
              :loading="busy"
              @click="createCategory"
            >
              Create category
            </v-btn>

            <v-list density="compact">
              <v-list-item v-for="cat in feedStore.categories" :key="cat.id">
                <template #prepend>
                  <v-icon>mdi-folder</v-icon>
                </template>
                <v-text-field
                  v-model="cat.title"
                  density="compact"
                  hide-details
                  variant="plain"
                  @change="renameCategory(cat)"
                />
                <template #append>
                  <v-btn icon="mdi-delete" size="small" variant="text" color="error" @click="deleteCategory(cat)" />
                </template>
              </v-list-item>
            </v-list>
          </v-window-item>

          <!-- OPML import / export -->
          <v-window-item value="opml">
            <p class="text-subtitle-2 mb-2">Import</p>
            <v-file-input
              v-model="opmlFile"
              label="OPML file"
              accept=".opml,.xml,text/xml,application/xml"
              density="compact"
              hide-details
              class="mb-2"
            />
            <v-btn
              color="primary"
              :disabled="!opmlFile"
              :loading="busy"
              @click="runDetached(importOpmlFile(), 'import OPML')"
            >
              Import OPML
            </v-btn>
            <v-card v-if="opmlResult" variant="outlined" class="pa-3 mt-3">
              <div class="opml-result" v-html="sanitizedOpmlResult" />
            </v-card>

            <v-divider class="my-4" />

            <p class="text-subtitle-2 mb-2">Export</p>
            <v-checkbox v-model="opmlIncludeSettings" label="Include tt-rss settings" hide-details density="compact" />
            <v-btn class="mt-2" prepend-icon="mdi-download" @click="exportOpml">Export OPML</v-btn>
          </v-window-item>

          <!-- Batch subscribe / edit -->
          <v-window-item value="batch">
            <p class="text-subtitle-2 mb-2">Batch subscribe</p>
            <v-textarea
              v-model="batchFeeds"
              label="One feed URL per line"
              rows="4"
              density="compact"
            />
            <v-select
              v-model="batchCategory"
              :items="categoryOptions"
              item-title="title"
              item-value="id"
              label="Category"
              density="compact"
              clearable
            />
            <v-text-field v-model="batchLogin" label="HTTP username" density="compact" />
            <v-text-field v-model="batchPass" label="HTTP password" type="password" density="compact" />
            <v-btn color="primary" :disabled="!batchFeeds" :loading="busy" @click="submitBatchSubscribe">
              Subscribe
            </v-btn>

            <v-divider class="my-4" />

            <p class="text-subtitle-2 mb-2">Batch edit</p>
            <v-select
              v-model="batchIds"
              :items="feedStore.feeds"
              item-title="title"
              item-value="id"
              label="Feeds"
              multiple
              chips
              density="compact"
            />

            <div class="d-flex align-center ga-2">
              <v-checkbox v-model="batchApply.cat_id" label="Category" hide-details density="compact" />
              <v-select
                v-model="batchCat"
                :items="categoryOptions"
                item-title="title"
                item-value="id"
                density="compact"
                hide-details
                clearable
                :disabled="!batchApply.cat_id"
              />
            </div>
            <div class="d-flex align-center ga-2">
              <v-checkbox v-model="batchApply.update_interval" label="Update interval" hide-details density="compact" />
              <v-select
                v-model="batchUpdateInterval"
                :items="updateIntervals"
                item-title="title"
                item-value="value"
                density="compact"
                hide-details
                :disabled="!batchApply.update_interval"
              />
            </div>
            <div class="d-flex align-center ga-2">
              <v-checkbox v-model="batchApply.purge_interval" label="Purge interval" hide-details density="compact" />
              <v-select
                v-model="batchPurgeInterval"
                :items="purgeIntervals"
                item-title="title"
                item-value="value"
                density="compact"
                hide-details
                :disabled="!batchApply.purge_interval"
              />
            </div>
            <div class="d-flex align-center ga-2">
              <v-checkbox v-model="batchApply.auth_login" label="HTTP username" hide-details density="compact" />
              <v-text-field v-model="batchAuthLogin" density="compact" hide-details :disabled="!batchApply.auth_login" />
            </div>
            <div class="d-flex align-center ga-2">
              <v-checkbox v-model="batchApply.auth_pass" label="HTTP password" hide-details density="compact" />
              <v-text-field
                v-model="batchAuthPass"
                type="password"
                density="compact"
                hide-details
                :disabled="!batchApply.auth_pass"
              />
            </div>
            <v-checkbox v-model="batchFlags.include_in_digest" label="Include in digest" hide-details density="compact" />
            <v-checkbox v-model="batchApply.include_in_digest" label="Apply include-in-digest" hide-details density="compact" />
            <v-checkbox v-model="batchFlags.always_display_enclosures" label="Always display enclosures" hide-details density="compact" />
            <v-checkbox v-model="batchApply.always_display_enclosures" label="Apply enclosure setting" hide-details density="compact" />
            <v-checkbox v-model="batchFlags.hide_images" label="Do not embed media" hide-details density="compact" />
            <v-checkbox v-model="batchApply.hide_images" label="Apply media setting" hide-details density="compact" />
            <v-checkbox v-model="batchFlags.cache_images" label="Cache media" hide-details density="compact" />
            <v-checkbox v-model="batchApply.cache_images" label="Apply caching setting" hide-details density="compact" />
            <v-checkbox v-model="batchFlags.mark_unread_on_update" label="Mark updated articles as unread" hide-details density="compact" />
            <v-checkbox v-model="batchApply.mark_unread_on_update" label="Apply unread-on-update setting" hide-details density="compact" />
            <v-btn color="primary" :disabled="batchIds.length === 0" :loading="busy" @click="submitBatchEdit">
              Apply
            </v-btn>
          </v-window-item>

          <!-- Sharing -->
          <v-window-item value="sharing">
            <p class="text-subtitle-2 mb-2">Published articles feed</p>
            <div class="d-flex ga-2 mb-3">
              <v-btn size="small" variant="tonal" @click="loadPublishedUrl">Display URL</v-btn>
              <v-btn size="small" variant="tonal" @click="regenPublishedKey">Regenerate key</v-btn>
              <v-btn size="small" color="error" variant="tonal" @click="clearKeys">Clear all generated URLs</v-btn>
            </div>
            <v-text-field
              v-if="publishedUrl"
              :model-value="publishedUrl.link"
              label="Published feed URL"
              readonly
              density="compact"
            />
            <p v-if="publishedUrl" class="text-caption text-grey">{{ publishedUrl.title }}</p>

            <v-divider class="my-4" />

            <p class="text-subtitle-2 mb-2">Per-feed sharing</p>
            <v-select
              v-model="shareFeedId"
              :items="feedStore.feeds"
              item-title="title"
              item-value="id"
              label="Feed"
              density="compact"
            />
            <div class="d-flex ga-2 mb-3">
              <v-btn size="small" variant="tonal" :disabled="!shareFeedId" @click="loadFeedUrl">Display URL</v-btn>
              <v-btn size="small" variant="tonal" :disabled="!shareFeedId" @click="regenFeedKey">Regenerate key</v-btn>
            </div>
            <v-text-field
              v-if="feedUrl"
              :model-value="feedUrl.link"
              label="Feed URL"
              readonly
              density="compact"
            />
          </v-window-item>

          <!-- Maintenance -->
          <v-window-item value="maintenance">
            <div class="d-flex flex-wrap ga-2 mb-3">
              <v-btn size="small" variant="tonal" @click="resetFeedSort">Reset feed order</v-btn>
              <v-btn size="small" variant="tonal" @click="resetCatSort">Reset category order</v-btn>
            </div>

            <v-text-field
              v-model="maintenanceSearch"
              label="Search feeds"
              placeholder="Title, URL or category"
              prepend-inner-icon="mdi-magnify"
              density="compact"
              clearable
              hide-details
              class="mb-3"
            />

            <v-tabs v-model="maintenanceTab" density="compact">
              <v-tab value="all">All feeds</v-tab>
              <v-tab value="inactive">Inactive feeds</v-tab>
              <v-tab value="errors">Feeds with errors</v-tab>
            </v-tabs>

            <v-window v-model="maintenanceTab" class="mt-2">
              <v-window-item value="all">
                <v-list v-if="filteredAllFeedGroups.length" density="compact">
                  <template v-for="group in filteredAllFeedGroups" :key="group.key">
                    <v-list-subheader
                      v-show="!hiddenFeedGroups.has(group.key)"
                      class="feed-group-header"
                      :style="{ paddingLeft: `${12 + group.depth * 16}px` }"
                      role="button"
                      :tabindex="maintenanceIsSearching ? -1 : 0"
                      :aria-expanded="maintenanceIsSearching || !collapsedFeedGroups.has(group.key)"
                      :aria-disabled="maintenanceIsSearching"
                      @click="toggleFeedGroup(group.key)"
                      @keydown.enter.prevent="toggleFeedGroup(group.key)"
                      @keydown.space.prevent="toggleFeedGroup(group.key)"
                    >
                      <v-icon size="16" class="feed-group-toggle" aria-hidden="true">
                        {{ !maintenanceIsSearching && collapsedFeedGroups.has(group.key) ? 'mdi-chevron-right' : 'mdi-chevron-down' }}
                      </v-icon>
                      {{ group.title }} {{ feedCountLabel(group.count) }}
                    </v-list-subheader>
                    <v-list-item
                      v-for="feed in group.feeds"
                      v-show="!hiddenFeedGroups.has(group.key) && (maintenanceIsSearching || !collapsedFeedGroups.has(group.key))"
                      :key="feed.id"
                      class="feed-row"
                      :style="{ paddingLeft: `${28 + group.depth * 16}px` }"
                      @click="editFeed(feed.id)"
                    >
                      <template #prepend>
                        <img
                          v-if="!iconFailed.has(feed.id)"
                          :src="feedIconSrc(feed.id)"
                          class="feed-icon"
                          width="16"
                          height="16"
                          alt=""
                          @error="iconFailed.add(feed.id)"
                        />
                        <v-icon v-else size="16" class="feed-fallback-icon">mdi-rss</v-icon>
                      </template>
                      <template #append>
                        <v-icon
                          v-if="feed.error"
                          icon="mdi-alert-circle"
                          color="error"
                          size="16"
                          :title="feed.error"
                        />
                      </template>
                      <v-list-item-title
                        :class="{ 'text-error': feed.error }"
                        :style="inactiveStyleFor(feed)"
                        :title="isInactiveFeed(feed) ? 'Inactive feed' : undefined"
                      >
                        {{ feed.title }}
                      </v-list-item-title>
                      <v-list-item-subtitle v-if="feed.error" class="text-error">
                        {{ feed.error }}
                      </v-list-item-subtitle>
                    </v-list-item>
                  </template>
                </v-list>
                <p v-else class="text-caption text-grey mt-2">
                  {{ maintenanceNeedle ? 'No feeds match your search.' : 'No feeds.' }}
                </p>
              </v-window-item>

              <v-window-item value="inactive">
                <v-list v-if="filteredInactiveFeeds.length" density="compact">
                  <v-list-item
                    v-for="feed in filteredInactiveFeeds"
                    :key="feed.id"
                    class="feed-row"
                    @click="editFeed(feed.id)"
                  >
                    <template #prepend>
                      <img
                        v-if="!iconFailed.has(feed.id)"
                        :src="feedIconSrc(feed.id)"
                        class="feed-icon"
                        width="16"
                        height="16"
                        alt=""
                        @error="iconFailed.add(feed.id)"
                      />
                      <v-icon v-else size="16" class="feed-fallback-icon">mdi-rss</v-icon>
                    </template>
                    <v-list-item-title>{{ feed.title }}</v-list-item-title>
                    <v-list-item-subtitle>
                      last article {{ feed.last_article }} · {{ feed.feed_url }}
                    </v-list-item-subtitle>
                  </v-list-item>
                </v-list>
                <p v-else class="text-caption text-grey mt-2">
                  {{ maintenanceNeedle ? 'No inactive feeds match your search.' : 'No inactive feeds.' }}
                </p>
              </v-window-item>

              <v-window-item value="errors">
                <v-list v-if="filteredFeedsWithErrors.length" density="compact">
                  <v-list-item
                    v-for="feed in filteredFeedsWithErrors"
                    :key="feed.id"
                    class="feed-row"
                    @click="editFeed(feed.id)"
                  >
                    <template #prepend>
                      <img
                        v-if="!iconFailed.has(feed.id)"
                        :src="feedIconSrc(feed.id)"
                        class="feed-icon"
                        width="16"
                        height="16"
                        alt=""
                        @error="iconFailed.add(feed.id)"
                      />
                      <v-icon v-else size="16" class="feed-fallback-icon">mdi-rss</v-icon>
                    </template>
                    <v-list-item-title class="text-error">{{ feed.title }}</v-list-item-title>
                    <v-list-item-subtitle class="text-error">{{ feed.last_error }}</v-list-item-subtitle>
                  </v-list-item>
                </v-list>
                <p v-else class="text-caption text-grey mt-2">
                  {{ maintenanceNeedle ? 'No error feeds match your search.' : 'No feeds with errors.' }}
                </p>
              </v-window-item>
            </v-window>
          </v-window-item>
        </v-window>

        <v-alert v-if="message" :type="messageType" variant="tonal" density="compact" class="mt-4">
          {{ message }}
        </v-alert>
        </div>
  </div>
      </template>

<script setup lang="ts">
import { ref, computed, onUnmounted, watch } from 'vue';
import { useTransientRef } from '../../composables/useTransientRef';
import DOMPurify from 'dompurify';
import { useTheme } from 'vuetify';
import { useFeedsStore, useHeadlinesStore, type Category, type Feed } from '../../stores';
import { runDetached } from '../../utils/runDetached';
import { hiddenByCollapsedAncestor } from '../../utils/feedGroupVisibility';
import { feedAutocompleteMatches, filterFeedGroupsByQuery } from '../../utils/feedSearch';
import { inactiveFeedStyle, isInactiveFeed as isInactiveFeedStatus } from '../../utils/feedStatus';
import api from '../../api/client';
import FeedChoiceSelect from '../FeedChoiceSelect.vue';
import PluginSurface from '../PluginSurface.vue';
import { subscribeFailure } from '../../utils/subscribeFailure';
import {
  FEED_PUBLISHED,
  FEED_PURGE_INTERVALS,
  FEED_UPDATE_INTERVALS,
  ICON_FILE_TOO_LARGE,
  ICON_UPLOAD_SUCCESS,
  type FeedDetails,
  type FeedWithError,
  type InactiveFeed,
} from '../../api/legacyEndpoints';

const props = defineProps<{
  initialTab?: string;
  feedId?: number | null;
}>();

const feedStore = useFeedsStore();
const headlinesStore = useHeadlinesStore();
const theme = useTheme();
const tab = ref(props.initialTab ?? 'add');
const busy = ref(false);
const message = useTransientRef();
const messageType = ref<'success' | 'error' | 'info'>('success');

const newFeedUrl = ref('');
const newFeedCategory = ref<number | null>(null);
const newFeedUpdateInterval = ref(0);
const newFeedNeedsAuth = ref(false);
const newFeedAuthLogin = ref('');
const newFeedAuthPass = ref('');
const selectedFeedId = ref<number | null>(null);
const newCategoryTitle = ref('');

// Feed editing
const editFeedId = ref<number | null>(null);
const editDetails = ref<FeedDetails | null>(null);
type FeedRemoval = 'unsubscribe' | 'delete';

interface PendingFeedRemoval {
  action: FeedRemoval;
  feedId: number;
  title: string;
}

/** Which removal the edit tab is confirming; null means the buttons are idle. */
const pendingFeedRemoval = ref<PendingFeedRemoval | null>(null);
const updateIntervals = FEED_UPDATE_INTERVALS;
const purgeIntervals = FEED_PURGE_INTERVALS;

// OPML import / export
const opmlFile = ref<File | File[] | null>(null);
const opmlResult = ref('');
const opmlIncludeSettings = ref(true);

// Feed icon upload
const iconFile = ref<File | File[] | null>(null);
const iconPreviewUrl = ref('');

// Batch subscribe / edit
const batchFeeds = ref('');
const batchCategory = ref<number | null>(null);
const batchLogin = ref('');
const batchPass = ref('');
const batchIds = ref<number[]>([]);
const batchCat = ref<number | null>(null);
const batchUpdateInterval = ref(0);
const batchPurgeInterval = ref(0);
const batchAuthLogin = ref('');
const batchAuthPass = ref('');
const batchFlags = ref({
  include_in_digest: false,
  always_display_enclosures: false,
  hide_images: false,
  cache_images: false,
  mark_unread_on_update: false,
});
const batchApply = ref({
  cat_id: false,
  update_interval: false,
  purge_interval: false,
  auth_login: false,
  auth_pass: false,
  include_in_digest: false,
  always_display_enclosures: false,
  hide_images: false,
  cache_images: false,
  mark_unread_on_update: false,
});

// Sharing
const publishedUrl = ref<{ title: string; link: string } | null>(null);
const feedUrl = ref<{ title: string; link: string } | null>(null);
const shareFeedId = ref<number | null>(null);

// Maintenance
const maintenanceTab = ref('all');
const maintenanceSearch = ref<string | null>('');
const maintenanceNeedle = computed(() =>
  (maintenanceSearch.value ?? '').trim().toLowerCase());
const maintenanceIsSearching = computed(() => maintenanceNeedle.value !== '');
const inactiveFeeds = ref<InactiveFeed[]>([]);
const inactiveFeedIds = computed(() => new Set(inactiveFeeds.value.map(feed => feed.id)));
const feedsWithErrors = ref<FeedWithError[]>([]);
const isInactiveFeed = (feed: Feed): boolean =>
  isInactiveFeedStatus(feed, inactiveFeedIds.value);

const inactiveStyleFor = (feed: Feed) =>
  inactiveFeedStyle(feed, inactiveFeedIds.value, theme.current.value.dark);
const iconFailed = ref(new Set<number>());
/** Category groups collapsed in the all-feeds list; absent means expanded. */
const collapsedFeedGroups = ref(new Set<string>());

const toggleFeedGroup = (key: string) => {
  // Search temporarily expands every group; a click here would silently
  // change the collapse state the reader gets back after clearing the query.
  if (maintenanceIsSearching.value) return;
  if (collapsedFeedGroups.value.has(key)) collapsedFeedGroups.value.delete(key);
  else collapsedFeedGroups.value.add(key);
};

const feedIconSrc = (feedId: number): string => `/public.php?op=feed_icon&id=${feedId}`;

interface FeedGroup {
  key: string;
  title: string;
  feeds: Feed[];
  depth: number;
  /** Feeds in this category and all of its subcategories. */
  count: number;
}

const sortFeedsByTitle = (feeds: Feed[]): Feed[] =>
  [...feeds].sort((a, b) => a.title.localeCompare(b.title));

const feedCountLabel = (count: number): string =>
  count === 1 ? '(1 feed)' : `(${count} feeds)`;

/**
 * The all-feeds list, grouped by category like the legacy preferences tree:
 * subcategories sit under their parent and each header reports the feed count
 * of its whole subtree.
 */
const allFeedGroups = computed<FeedGroup[]>(() => {
  const byCategory = new Map<number | null, Feed[]>();

  for (const feed of feedStore.feeds) {
    const key = feed.cat_id ?? null;
    const bucket = byCategory.get(key);
    if (bucket) bucket.push(feed);
    else byCategory.set(key, [feed]);
  }

  const categoryIds = new Set(feedStore.categories.map(category => category.id));
  const children = new Map<number | null, typeof feedStore.categories>();

  for (const category of feedStore.categories) {
    const parent = category.parent_id !== null && categoryIds.has(category.parent_id)
      ? category.parent_id
      : null;
    const bucket = children.get(parent);
    if (bucket) bucket.push(category);
    else children.set(parent, [category]);
  }

  const countSubtree = (categoryId: number): number => {
    let total = byCategory.get(categoryId)?.length ?? 0;
    for (const child of children.get(categoryId) ?? []) {
      total += countSubtree(child.id);
    }
    return total;
  };

  const groups: FeedGroup[] = [];

  const visit = (parentId: number | null, depth: number) => {
    for (const category of children.get(parentId) ?? []) {
      const count = countSubtree(category.id);
      const feeds = sortFeedsByTitle(byCategory.get(category.id) ?? []);
      if (count > 0) {
        groups.push({
          key: `cat-${category.id}`,
          title: category.title,
          feeds,
          depth,
          count,
        });
      }
      byCategory.delete(category.id);
      visit(category.id, depth + 1);
    }
  };

  visit(null, 0);

  const uncategorized = sortFeedsByTitle(byCategory.get(null) ?? []);
  if (uncategorized.length) {
    groups.push({
      key: 'uncategorized',
      title: 'Uncategorized',
      feeds: uncategorized,
      depth: 0,
      count: uncategorized.length,
    });
    byCategory.delete(null);
  }

  // Defensive: keep feeds whose category is missing from the category list.
  const orphans = sortFeedsByTitle([...byCategory.values()].flat());
  if (orphans.length) {
    groups.push({ key: 'other', title: 'Other', feeds: orphans, depth: 0, count: orphans.length });
  }

  return groups;
});

/**
 * Groups hidden because a collapsed ancestor already hides them.
 *
 * Always derive this from the full tree: the filtered list can drop a
 * nonmatching parent, and the surviving child's depth would otherwise be
 * attributed to an unrelated earlier group. A search temporarily expands
 * every group so matches are visible even inside a collapsed category.
 */
const hiddenFeedGroups = computed(() =>
  maintenanceIsSearching.value
    ? new Set<string>()
    : hiddenByCollapsedAncestor(allFeedGroups.value, collapsedFeedGroups.value));

/** The import log is an HTML fragment; sanitize it before rendering. */
const sanitizedOpmlResult = computed(() => DOMPurify.sanitize(opmlResult.value));

const categoryOptions = computed(() => feedStore.categories);

const categoryTitleById = computed(
  () => new Map(feedStore.categories.map(category => [category.id, category.title]))
);

/** Category name for a feed, so a search can match the group too. */
const categoryTitle = (feed: Feed): string =>
  feed.cat_id === null ? '' : categoryTitleById.value.get(feed.cat_id) ?? '';

/** Category name for a maintenance result, which only carries a feed id. */
const categoryTitleForFeedId = (feedId: number): string => {
  const feed = feedStore.feeds.find(item => item.id === feedId);
  return feed ? categoryTitle(feed) : '';
};

/**
 * Autocomplete filters for the edit and remove pickers. Vuetify passes its
 * internal item, so the matcher unwraps `item.raw`. The selected feed stays
 * pinned even when the query no longer matches it.
 */
const editFeedAutocompleteFilter = (
  value: unknown,
  query: string,
  item?: { raw?: Feed }
): boolean => feedAutocompleteMatches(value, query, item, editFeedId.value, categoryTitle);

const removeFeedAutocompleteFilter = (
  value: unknown,
  query: string,
  item?: { raw?: Feed }
): boolean => feedAutocompleteMatches(value, query, item, selectedFeedId.value, categoryTitle);

/** Maintenance list filtered live. */
const filteredAllFeedGroups = computed<FeedGroup[]>(() =>
  filterFeedGroupsByQuery(allFeedGroups.value, maintenanceSearch.value, categoryTitle));

const matchesText = (value: unknown, needle: string): boolean =>
  String(value ?? '').toLowerCase().includes(needle);

const filteredInactiveFeeds = computed(() => {
  const needle = maintenanceNeedle.value;
  if (!needle) return inactiveFeeds.value;
  return inactiveFeeds.value.filter(feed =>
    [feed.title, feed.feed_url, feed.site_url, feed.last_article, categoryTitleForFeedId(feed.id)]
      .some(value => matchesText(value, needle)));
});

const filteredFeedsWithErrors = computed(() => {
  const needle = maintenanceNeedle.value;
  if (!needle) return feedsWithErrors.value;
  return feedsWithErrors.value.filter(feed =>
    [feed.title, feed.feed_url, feed.site_url, feed.last_error, categoryTitleForFeedId(feed.id)]
      .some(value => matchesText(value, needle)));
});

/** Pin the feed the confirmation is about; the form may load another one. */
const startFeedRemoval = (action: FeedRemoval) => {
  const details = editDetails.value;
  if (details === null) return;
  pendingFeedRemoval.value = { action, feedId: details.id, title: details.title };
};

const pendingFeedRemovalCopy = computed(() => {
  const pending = pendingFeedRemoval.value;
  if (pending === null) return '';

  const title = pending.title || 'this feed';

  return pending.action === 'delete'
    ? `Delete “${title}” and its articles? Starred articles go too, and this cannot be undone.`
    : `Unsubscribe from “${title}”? Starred articles are kept in Archived.`;
});

/** Forget the edit-tab selection after the feed it pointed at is gone. */
const clearEditSelection = () => {
  editFeedId.value = null;
  editDetails.value = null;
  iconPreviewUrl.value = '';
  iconFile.value = null;
};

/** A feed and a category can share an id, so the kind has to match too. */
const isCurrentFeed = (feedId: number): boolean =>
  feedStore.currentFeedId === feedId && !feedStore.currentIsCat;

/** Drop a removed feed's articles from whatever list is open behind the dialog. */
const refreshAfterFeedRemoval = async (feedId: number, wasCurrent: boolean) => {
  if (wasCurrent) {
    headlinesStore.reset();
    return;
  }

  // An article from the removed feed may still be open in the panel.
  if (headlinesStore.selectedArticle?.feed_id === feedId) headlinesStore.clearSelection();

  const current = feedStore.currentFeedId;

  // Starred, Published, Archived, Fresh, All and categories can still list the
  // removed feed's articles.
  if (current !== null && (feedStore.currentIsCat || current <= 0)) {
    await headlinesStore.loadHeadlines(current, feedStore.currentIsCat);
  }
};

const confirmFeedRemoval = async () => {
  const pending = pendingFeedRemoval.value;
  if (pending === null) return;

  const { action, feedId } = pending;
  const wasCurrent = isCurrentFeed(feedId);

  busy.value = true;
  const ok = action === 'delete'
    ? await feedStore.deleteFeed(feedId)
    : await feedStore.removeFeed(feedId);
  busy.value = false;

  // A newer confirmation may have been opened while this request was running.
  if (pendingFeedRemoval.value === pending) pendingFeedRemoval.value = null;

  if (!ok) {
    notify(
      feedStore.error ?? (action === 'delete' ? 'Failed to delete feed' : 'Failed to unsubscribe'),
      'error'
    );
    return;
  }

  notify(action === 'delete' ? 'Feed deleted' : 'Unsubscribed from feed');

  // The user may have picked another feed while the request was in flight.
  if (editFeedId.value === feedId) clearEditSelection();

  await refreshAfterFeedRemoval(feedId, wasCurrent);
};

const notify = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
  message.value = text;
  messageType.value = type;
};

const discoveredFeeds = ref<Array<{ url: string; title: string }>>([]);
const chosenFeedUrl = ref<string | null>(null);
/** Page that produced no feed, so the RSS Finder builder can be offered. */
const rssFinderSuggested = ref('');

/** Feed builder for pages without an RSS autodiscovery link. */
const rssFinderLink = (pageUrl: string) =>
  `https://rss.dony.me/en/setup?url=${encodeURIComponent(pageUrl.trim())}`;

const clearSubscribeForm = () => {
  newFeedUrl.value = '';
  newFeedUpdateInterval.value = 0;
  newFeedNeedsAuth.value = false;
  newFeedAuthLogin.value = '';
  newFeedAuthPass.value = '';
  discoveredFeeds.value = [];
  chosenFeedUrl.value = null;
  rssFinderSuggested.value = '';
};

const subscribeOptions = () => ({
  categoryId: newFeedCategory.value ?? 0,
  updateInterval: newFeedUpdateInterval.value,
  needsAuth: newFeedNeedsAuth.value,
  authLogin: newFeedAuthLogin.value,
  authPass: newFeedAuthPass.value,
});

const originOf = (value: string): string => {
  try {
    const trimmed = value.trim();
    // UrlHelper::validate() turns a protocol-relative URL into https, whatever
    // scheme this page uses, so the comparison has to do the same. An empty
    // value has no origin and never matches.
    return new URL(trimmed.startsWith('//') ? 'https:' + trimmed : trimmed).origin;
  } catch {
    return '';
  }
};

const sameOrigin = (a: string, b: string): boolean => {
  const left = originOf(a);
  return left !== '' && left === originOf(b);
};

type SubscribeOptions = ReturnType<typeof subscribeOptions>;

/**
 * Options for `url`: the login and password the user typed belong to the page
 * they typed, so a feed on another origin is subscribed without them.
 */
const optionsFor = (url: string): SubscribeOptions => {
  const options = subscribeOptions();
  if (options.needsAuth && !sameOrigin(url, newFeedUrl.value)) {
    return { ...options, needsAuth: false, authLogin: '', authPass: '' };
  }
  return options;
};

const subscribe = async (url: string) => {
  // A hint from the previous attempt must not outlive the URL that caused it.
  rssFinderSuggested.value = '';
  busy.value = true;
  const result = await feedStore.addFeed(url, optionsFor(url));
  busy.value = false;

  if (result.ok) {
    if (result.message) {
      notify(result.message, 'error');
    } else if (result.code === 0) {
      notify('You are already subscribed to this feed.', 'info');
    } else {
      notify(`Subscribed to ${url}`);
      clearSubscribeForm();
    }
    return;
  }

  if (result.feeds.length > 1) {
    // The chooser below the form says what happened; a second message would
    // just repeat it.
    discoveredFeeds.value = result.feeds;
    chosenFeedUrl.value = result.feeds[0]?.url ?? null;
    message.value = '';
    return;
  }

  // 2 invalid URL, 3 HTML page without feeds, 5 download failed, 6 invalid
  // content: the page has no usable feed, so offer the RSS Finder builder.
  rssFinderSuggested.value = [2, 3, 5, 6].includes(result.code) ? url : '';
  notify(subscribeFailure(result.code, result.message), 'error');
};

const addFeed = () => subscribe(newFeedUrl.value);

const subscribeChosen = () => {
  if (chosenFeedUrl.value) return subscribe(chosenFeedUrl.value);
};

const purge = async () => {
  if (!selectedFeedId.value) return;
  busy.value = true;
  const ok = await feedStore.purgeFeed();
  busy.value = false;
  notify(
    ok ? 'Feed purged' : feedStore.error ?? 'Failed to purge feed',
    ok ? 'success' : 'error'
  );
};

const remove = async () => {
  if (!selectedFeedId.value) return;

  const feedId = selectedFeedId.value;
  const wasCurrent = isCurrentFeed(feedId);

  busy.value = true;
  const ok = await feedStore.removeFeed(feedId);
  busy.value = false;

  if (ok) {
    notify('Feed removed');
    selectedFeedId.value = null;
    await refreshAfterFeedRemoval(feedId, wasCurrent);
  } else {
    notify(feedStore.error ?? 'Failed to remove feed', 'error');
  }
};

const createCategory = async () => {
  busy.value = true;
  const ok = await feedStore.createCategory(newCategoryTitle.value);
  busy.value = false;
  if (ok) {
    notify('Category created');
    newCategoryTitle.value = '';
  } else {
    notify(feedStore.error ?? 'Failed to create category', 'error');
  }
};

const loadFeedDetails = async (feedId: number | null) => {
  editDetails.value = null;
  iconPreviewUrl.value = '';
  iconFile.value = null;
  pendingFeedRemoval.value = null;
  if (feedId === null) return;
  busy.value = true;
  const details = await feedStore.loadFeedDetails(feedId);
  busy.value = false;
  // A later selection may have replaced this request while it was in flight;
  // its answer must not overwrite the form (or the pending confirmation).
  if (editFeedId.value !== feedId) return;
  editDetails.value = details;
  if (!details) {
    notify(feedStore.error ?? 'Failed to load feed', 'error');
  } else {
    // public.php?op=feed_icon streams the stored icon; a timestamp makes the
    // browser re-fetch it after an upload or reset.
    iconPreviewUrl.value = `/public.php?op=feed_icon&id=${feedId}&ts=${Date.now()}`;
  }
};

const editFeed = async (feedId: number) => {
  tab.value = 'edit';
  editFeedId.value = feedId;
  await loadFeedDetails(feedId);
};

watch(
  () => [props.initialTab, props.feedId] as const,
  async ([initialTab, feedId]) => {
    if (initialTab) tab.value = initialTab;

    if (typeof feedId !== 'number' || feedId <= 0) return;

    if (initialTab === 'edit') {
      editFeedId.value = feedId;
      await loadFeedDetails(feedId);
    } else if (initialTab === 'remove') {
      selectedFeedId.value = feedId;
    }
  },
  { immediate: true }
);

const uploadIcon = async () => {
  if (!editDetails.value) return;
  const file = Array.isArray(iconFile.value) ? iconFile.value[0] : iconFile.value;
  if (!file) return;
  busy.value = true;
  try {
    const response = await api.uploadFeedIcon(editDetails.value.id, file);
    const result = response.status === 0 ? response.content : null;
    if (result?.rc === ICON_UPLOAD_SUCCESS) {
      iconPreviewUrl.value = result.iconUrl;
      iconFile.value = null;
      notify('Icon updated');
    } else if (result?.rc === ICON_FILE_TOO_LARGE) {
      notify('Icon file is too large', 'error');
    } else {
      notify(response.error ?? 'Failed to upload icon', 'error');
    }
  } finally {
    busy.value = false;
  }
};

const resetIcon = async () => {
  if (!editDetails.value) return;
  busy.value = true;
  try {
    const response = await api.removeFeedIcon(editDetails.value.id);
    if (response.status === 0) {
      iconPreviewUrl.value = `/public.php?op=feed_icon&id=${editDetails.value.id}&ts=${Date.now()}`;
      notify('Icon reset');
    } else {
      notify(response.error ?? 'Failed to reset icon', 'error');
    }
  } finally {
    busy.value = false;
  }
};

const pluginFieldsRef = ref<HTMLElement | null>(null);

/**
 * Read the plugin-provided fields out of the HOOK_PREFS_EDIT_FEED markup.
 * Checkboxes only appear when checked, matching a normal form post.
 */
const collectPluginFields = (): Record<string, string> => {
  const root = pluginFieldsRef.value;
  if (!root) return {};
  const fields = new Map<string, string>();
  root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[name]').forEach((field) => {
    const name = field.getAttribute('name');
    if (!name) return;
    if (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio')) {
      if (field.checked) fields.set(name, field.value || 'on');
      return;
    }
    fields.set(name, field.value);
  });
  return Object.fromEntries(fields);
};

const saveFeedChanges = async () => {
  if (!editDetails.value) return;
  const details = editDetails.value;
  busy.value = true;
  // saveFeed re-reads the record and merges, so passing only the edited fields
  // (including the advanced ones) preserves everything else.
  const ok = await feedStore.saveFeed(details.id, {
    title: details.title,
    feed_url: details.feed_url,
    site_url: details.site_url,
    cat_id: details.cat_id,
    update_interval: details.update_interval,
    purge_interval: details.purge_interval,
    auth_login: details.auth_login,
    auth_pass: details.auth_pass,
    private: details.private,
    cache_images: details.cache_images,
    hide_images: details.hide_images,
    mark_unread_on_update: details.mark_unread_on_update,
    include_in_digest: details.include_in_digest,
    always_display_enclosures: details.always_display_enclosures,
  }, collectPluginFields());
  busy.value = false;
  notify(ok ? 'Feed saved' : feedStore.error ?? 'Failed to save feed', ok ? 'success' : 'error');
  if (ok) {
    // Re-read the record so the form shows what was actually stored, and
    // refresh the maintenance lists (fetched separately from the feed tree).
    await Promise.all([loadFeedDetails(details.id), loadInactive(), loadErrors()]);
  }
};

const renameCategory = async (cat: Category) => {
  await feedStore.renameCategory(cat.id, cat.title);
};

const deleteCategory = async (cat: Category) => {
  busy.value = true;
  const ok = await feedStore.deleteCategory(cat.id);
  busy.value = false;
  if (!ok) notify(feedStore.error ?? 'Failed to delete category', 'error');
};

const importOpmlFile = async () => {
  // v-file-input yields an array when `multiple` is set; this one is single.
  const file = Array.isArray(opmlFile.value) ? opmlFile.value[0] : opmlFile.value;
  if (!file) return;
  busy.value = true;
  try {
    const response = await api.importOpml(file);
    if (response.status === 0) {
      opmlResult.value = response.content;
      notify('OPML imported');
      await feedStore.loadFeeds();
    } else {
      notify(response.error ?? 'Failed to import OPML', 'error');
    }
  } finally {
    busy.value = false;
  }
};

const exportOpml = () => {
  // The export is a GET that sets Content-Disposition; navigate so the browser
  // handles the download instead of fetch returning the XML as text.
  window.open(api.opmlExportUrl(opmlIncludeSettings.value), '_blank', 'noreferrer');
};

const submitBatchSubscribe = async () => {
  busy.value = true;
  try {
    const response = await api.batchAddFeeds(
      batchFeeds.value,
      batchCategory.value ?? 0,
      batchLogin.value,
      batchPass.value
    );
    if (response.status === 0) {
      batchFeeds.value = '';
      notify('Feeds subscribed');
      await feedStore.loadFeeds();
    } else {
      notify(response.error ?? 'Failed to subscribe feeds', 'error');
    }
  } finally {
    busy.value = false;
  }
};

const submitBatchEdit = async () => {
  const fields: Record<string, string> = {};

  if (batchApply.value.cat_id) fields.cat_id = String(batchCat.value ?? 0);
  if (batchApply.value.update_interval) fields.update_interval = String(batchUpdateInterval.value);
  if (batchApply.value.purge_interval) fields.purge_interval = String(batchPurgeInterval.value);
  if (batchApply.value.auth_login) fields.auth_login = batchAuthLogin.value;
  if (batchApply.value.auth_pass) fields.auth_pass = batchAuthPass.value;

  for (const [name, checked] of Object.entries(batchFlags.value)) {
    if (batchApply.value[name as keyof typeof batchApply.value]) {
      fields[name] = checked ? 'on' : '';
    }
  }

  if (Object.keys(fields).length === 0) {
    notify('Select at least one field to apply', 'error');
    return;
  }

  busy.value = true;
  try {
    const response = await api.batchEditFeeds(batchIds.value, fields);
    if (response.status === 0) {
      notify('Feeds updated');
      await feedStore.loadFeeds();
    } else {
      notify(response.error ?? 'Failed to update feeds', 'error');
    }
  } finally {
    busy.value = false;
  }
};

const loadPublishedUrl = async () => {
  const response = await api.getSharedUrl(FEED_PUBLISHED, false);
  if (response.status === 0) publishedUrl.value = response.content;
  else notify(response.error ?? 'Failed to load the published feed URL', 'error');
};

const regenPublishedKey = async () => {
  const response = await api.regenFeedKey(FEED_PUBLISHED, false);
  if (response.status === 0) await loadPublishedUrl();
  else notify(response.error ?? 'Failed to regenerate the key', 'error');
};

const loadFeedUrl = async () => {
  if (shareFeedId.value === null) return;
  const response = await api.getSharedUrl(shareFeedId.value, false);
  if (response.status === 0) feedUrl.value = response.content;
  else notify(response.error ?? 'Failed to load the feed URL', 'error');
};

const regenFeedKey = async () => {
  if (shareFeedId.value === null) return;
  const response = await api.regenFeedKey(shareFeedId.value, false);
  if (response.status === 0) await loadFeedUrl();
  else notify(response.error ?? 'Failed to regenerate the key', 'error');
};

const clearKeys = async () => {
  const response = await api.clearFeedKeys();
  if (response.status === 0) {
    publishedUrl.value = null;
    feedUrl.value = null;
    notify('Generated URLs cleared');
  } else {
    notify(response.error ?? 'Failed to clear generated URLs', 'error');
  }
};

// Selecting tabs quickly can leave an older maintenance request in flight;
// only the newest request may write its list.
let inactiveSequence = 0;
const loadInactive = async () => {
  const sequence = ++inactiveSequence;
  const response = await api.getInactiveFeeds();
  if (sequence !== inactiveSequence) return;
  if (response.status === 0) inactiveFeeds.value = response.content;
  else notify(response.error ?? 'Failed to load inactive feeds', 'error');
};

let errorsSequence = 0;
const loadErrors = async () => {
  const sequence = ++errorsSequence;
  const response = await api.getFeedsWithErrors();
  if (sequence !== errorsSequence) return;
  if (response.status === 0) feedsWithErrors.value = response.content;
  else notify(response.error ?? 'Failed to load feeds with errors', 'error');
};

watch(maintenanceTab, (value) => {
  if (value === 'inactive' || value === 'all') void loadInactive();
  else if (value === 'errors') void loadErrors();
});

// Refresh the open maintenance list when returning from the editor.
watch(tab, (value) => {
  if (value !== 'maintenance') return;
  if (maintenanceTab.value === 'inactive' || maintenanceTab.value === 'all') void loadInactive();
  else if (maintenanceTab.value === 'errors') void loadErrors();
}, { immediate: true });

// A feed-tree refresh can move a feed in or out of the inactive set.
let inactiveRefreshTimer: ReturnType<typeof setTimeout> | null = null;
watch(() => feedStore.feeds, () => {
  if (tab.value !== 'maintenance' || maintenanceTab.value !== 'all') return;
  if (inactiveRefreshTimer) clearTimeout(inactiveRefreshTimer);
  inactiveRefreshTimer = setTimeout(() => {
    inactiveRefreshTimer = null;
    void loadInactive();
  }, 1000);
});

onUnmounted(() => {
  if (inactiveRefreshTimer) clearTimeout(inactiveRefreshTimer);
});

const resetFeedSort = async () => {
  const response = await api.resetFeedOrder();
  if (response.status === 0) {
    notify('Feed order reset');
    await feedStore.loadFeeds();
  } else {
    notify(response.error ?? 'Failed to reset feed order', 'error');
  }
};

const resetCatSort = async () => {
  const response = await api.resetCategoryOrder();
  if (response.status === 0) {
    notify('Category order reset');
    await feedStore.loadFeeds();
  } else {
    notify(response.error ?? 'Failed to reset category order', 'error');
  }
};
</script>

<style scoped>
/* The tab bar sits outside the scrolling box, so it stays put no matter what
   the surrounding dialog does with overflow. */
.feed-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.feed-panel-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  /* Track the dialog, not the viewport: the panel must always fit inside the
     preferences body, otherwise that outer scroller moves the tab bar too. */
  max-height: calc(100vh - 220px);
  max-height: calc(100dvh - 220px);
}

.feed-tabs {
  flex: 0 0 auto;
  background: rgb(var(--v-theme-surface));
  box-shadow: 0 1px 0 rgba(var(--v-theme-on-background), 0.12);
  z-index: 2;
}

.feed-row {
  cursor: pointer;
}

.feed-group-header {
  display: flex;
  align-items: center;
  cursor: pointer;
  user-select: none;
}

.feed-group-toggle {
  margin-right: 4px;
}

.feed-icon {
  width: 16px;
  height: 16px;
  object-fit: contain;
  margin-right: 8px;
}

.feed-fallback-icon {
  margin-right: 8px;
}
</style>
