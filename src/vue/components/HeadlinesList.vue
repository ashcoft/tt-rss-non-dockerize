<template>
  <div
    ref="listRef"
    id="headlines-frame"
    class="headlines-list"
    :class="{ cdm: combined }"
    :data-enable-grid="grid ? 'true' : 'false'"
    :data-is-cdm-expanded="cdmExpanded ? 'true' : 'false'"
    :data-auto-catchup="catchupActive ? 'true' : 'false'"
    :is-vfeed="isVfeed ? '1' : '0'"
    :data-is-vfeed="isVfeed ? 'true' : 'false'"
  >
    <div
      v-if="refreshing || pullDistance > 0"
      class="pull-refresh"
      :class="{ ready: pullDistance >= 64, spinning: refreshing }"
      :style="{
        transform: `translate(-50%, ${pullDistance}px)`,
        opacity: refreshing ? 1 : Math.min(1, pullDistance / 64),
      }"
    >
      <v-progress-circular v-if="refreshing" indeterminate size="18" width="2" />
      <v-icon v-else size="20">mdi-refresh</v-icon>
    </div>

    <!-- Legacy HOOK_HEADLINES_BEFORE: plugin markup that belongs above the list. -->
    <PluginSurface
      v-if="headlinesBefore"
      :html="headlinesBefore"
      class="headlines-before"
    />

    <div v-if="loading" class="headlines-loading">
      <v-progress-circular indeterminate color="primary" />
      <span>Loading headlines...</span>
    </div>

    <div v-else-if="headlines.length === 0" class="headlines-empty">
      <p>No headlines to display</p>
      <a
        v-if="firstIdChanged"
        href="#"
        class="headlines-empty-action headlines-empty-reload"
        @click.prevent="emit('reload-current')"
      >New articles found, reload feed to continue.</a>
      <button
        v-else-if="!hasMore && !loading"
        type="button"
        class="headlines-empty-action headlines-end-next-unread"
        :class="{ armed: nextUnreadPull >= 1 }"
        :style="nextUnreadStyle"
        @click="emit('next-unread')"
      >
        <span class="headlines-end-label">
          <span class="headlines-end-label-rest">Click to open next unread feed.</span>
          <span class="headlines-end-label-swipe" aria-hidden="true">Swipe up to open next unread feed.</span>
        </span>
        <v-icon class="headlines-end-arrow" size="18">mdi-chevron-up</v-icon>
      </button>
    </div>

    <div v-else>
      <!-- Bulk actions appear once articles are selected from the top bar. -->
      <div v-if="selectedIds.size > 0" class="bulk-bar">
        <span class="bulk-count">{{ selectedIds.size }} selected</span>
        <v-spacer />
        <v-btn size="small" variant="text" @click="emit('bulk-action', 'open_original', [...selectedIds])">
          Open original
        </v-btn>
        <v-btn size="small" variant="text" @click="emit('bulk-action', 'mark_read', [...selectedIds])">
          Mark read
        </v-btn>
        <v-btn size="small" variant="text" @click="emit('bulk-action', 'toggle_unread', [...selectedIds])">
          Toggle unread
        </v-btn>
        <v-btn size="small" variant="text" @click="emit('bulk-action', 'toggle_starred', [...selectedIds])">
          Toggle starred
        </v-btn>
        <v-btn size="small" variant="text" @click="emit('bulk-action', 'toggle_published', [...selectedIds])">
          Toggle published
        </v-btn>
        <v-btn size="small" variant="text" @click="emit('bulk-action', 'set_score', [...selectedIds])">
          Set score
        </v-btn>
        <v-btn size="small" variant="text" color="error" @click="emit('bulk-action', 'delete', [...selectedIds])">
          Delete
        </v-btn>
      </div>

      <div
        class="headlines-list-content"
        :class="[{ 'headlines-grid': combined && grid }, switchMotion]"
      >
        <template v-for="(headline, headlineIndex) in displayHeadlines" :key="headline.id">
        <div
          v-if="groupByFeed && (headlineIndex === 0 || displayHeadlines[headlineIndex - 1].feed_id !== headline.feed_id)"
          class="feed-title"
        >
          <span class="title">{{ headline.feed_title }}</span>
          <a
            href="#"
            class="catchup"
            title="Mark feed as read"
            @click.prevent.stop="emit('action', headline, 'catchup_feed')"
          ><v-icon size="14">mdi-done-all</v-icon></a>
        </div>
        <div
          class="v-list-item"
          :class="[
            combined ? 'cdm' : 'hl',
            {
              Unread: !headline.is_read,
              'headline-read': headline.is_read,
              'headline-active': headline.id === activeId,
              active: headline.id === activeId,
              expanded: combined && isExpanded(headline),
              expandable: combined && !isExpanded(headline),
              marked: headline.is_marked,
              published: headline.is_published,
              'grid-span': gridSpanIds.has(headline.id),
            },
          ]"
          :id="`RROW-${headline.id}`"
          :data-headline-id="headline.id"
          :data-article-id="headline.id"
          :data-orig-feed-id="headline.feed_id"
          :data-orig-feed-title="headline.feed_title"
          :data-score="headline.score"
          :style="{ '--row-index': Math.min(headlineIndex, 8) }"
          tabindex="0"
          @click="onRowClick($event, headline)"
          @keydown.enter.self="selectHeadline(headline)"
          @contextmenu.prevent="contextMenuId = headline.id"
        >
          <v-menu
            :model-value="contextMenuId === headline.id"
            activator="parent"
            :open-on-click="false"
            location="cursor"
            @update:model-value="(open: boolean) => { if (!open && contextMenuId === headline.id) contextMenuId = null; }"
          >
            <v-list density="compact">
              <v-list-item @click="copyArticleLink(headline)">Copy link</v-list-item>
              <v-list-item @click="openOriginal(headline)">Open original</v-list-item>
              <v-list-item @click="emit('action', headline, 'toggle_read')">
                {{ headline.is_read ? 'Mark as unread' : 'Mark as read' }}
              </v-list-item>
              <v-list-item @click="emit('action', headline, 'toggle_star')">
                {{ headline.is_marked ? 'Unstar' : 'Star' }}
              </v-list-item>
              <v-list-item @click="emit('action', headline, 'toggle_publish')">
                {{ headline.is_published ? 'Unpublish' : 'Publish' }}
              </v-list-item>
              <v-list-item @click="emit('action', headline, 'label')">Assign labels...</v-list-item>
              <v-list-item @click="emit('action', headline, 'open_feed')">Open feed</v-list-item>
              <v-divider />
              <v-list-item @click="emit('action', headline, 'delete')">Delete article</v-list-item>
            </v-list>
          </v-menu>

          <!-- Combined rows use the legacy .cdm/.header markup; three-panel
               rows use the legacy single .hl grid. Both keep the Vue classes
               the E2E suite and the app's own styles rely on. -->
          <template v-if="combined">
            <div class="header-sticky-guard"></div>
            <div class="header">
              <div class="left hl-left">
                <v-checkbox
                  :model-value="selectedIds.has(headline.id)"
                  hide-details
                  density="compact"
                  title="Select article"
                  @click.stop
                  @update:model-value="(checked: boolean) => emit('toggle-select', headline.id, checked)"
                />
                <!-- Collapse lives in the always-visible left cluster: the
                     right cluster is hidden on phones, which left an expanded
                     article with no way to close it. -->
                <button
                  v-if="combined && isExpanded(headline) && !cdmExpanded"
                  type="button"
                  class="hl-icon hl-close"
                  title="Close article"
                  aria-label="Close article"
                  @click.stop="emit('action', headline, 'collapse')"
                >
                  <v-icon size="18">mdi-close</v-icon>
                </button>
                <button
                  type="button"
                  class="hl-icon marked-pic"
                  :class="{ active: headline.is_marked }"
                  :title="headline.is_marked ? 'Unstar' : 'Star'"
                  @click.stop="emit('action', headline, 'toggle_star')"
                >
                  <v-icon size="18">{{ headline.is_marked ? 'mdi-star' : 'mdi-star-outline' }}</v-icon>
                </button>
                <button
                  type="button"
                  class="hl-icon pub-pic"
                  :class="{ active: headline.is_published }"
                  :title="headline.is_published ? 'Unpublish' : 'Publish'"
                  @click.stop="emit('action', headline, 'toggle_publish')"
                >
                  <v-icon size="18">mdi-rss</v-icon>
                </button>
                <button
                  v-if="headline.is_read"
                  type="button"
                  class="hl-icon"
                  title="Mark as unread"
                  @click.stop="emit('action', headline, 'toggle_read')"
                >
                  <v-icon size="16">mdi-circle-outline</v-icon>
                </button>
                <span v-if="!headline.is_read" class="unread-dot" title="Unread"></span>
                <button
                  v-if="!isVideoOnlyArticle(headline)"
                  type="button"
                  class="hl-icon mobile-readability"
                  title="Toggle full article text (readability)"
                  @click.stop="emit('action', headline, 'toggle_full_text')"
                >
                  <v-icon size="16">mdi-text-box-outline</v-icon>
                </button>
              </div>

              <span
                class="titleWrap hl-title v-list-item-title headline-title"
                @click.stop="selectHeadline(headline)"
                @keydown.enter.self.stop="selectHeadline(headline)"
              >
                <span v-if="debugIds" class="hl-debug">{{ headline.id }}/{{ headline.feed_id }}</span>
                <a
                  class="title hl-title-link"
                  :href="headline.link"
                  :title="headline.title"
                  @click.stop="onTitleClick($event, headline)"
                >{{ headline.title }}</a>
                <span v-if="headline.author" class="author headline-author">{{ headline.author }}</span>
                <span
                  v-if="headline.excerpt && !isExpanded(headline) && showPreview !== false"
                  class="preview headline-preview"
                  v-html="sanitizePreview(headline)"
                ></span>
              </span>

              <span class="feed hl-feed headline-feed-label">
                <a
                  :style="{ backgroundColor: headline.feed_bg_color || undefined }"
                  :href="feedSiteUrl || '#'"
                  :target="feedSiteUrl ? '_blank' : undefined"
                  :rel="feedSiteUrl ? 'noopener noreferrer' : undefined"
                  :title="feedSiteUrl ? 'Open site' : 'Open feed'"
                  @click="onFeedPillClick($event, headline)"
                >
                  <span v-if="isVfeed" class="icon-feed" aria-hidden="true">
                    <img
                      v-if="headline.feed_has_icon && !iconFailed.has(headline.feed_id)"
                      :src="feedIconUrl(headline.feed_id)"
                      class="feed-icon"
                      width="16"
                      height="16"
                      alt=""
                      @error="iconFailed.add(headline.feed_id)"
                    />
                    <v-icon v-else size="16">mdi-rss</v-icon>
                  </span>
                  <span>{{ headline.feed_title }}</span>
                </a>
              </span>

              <span v-if="headline.updated" class="updated hl-updated headline-date">
                {{ formatDate(headline.updated) }}
              </span>

              <div class="right hl-right">
                <v-icon
                  class="icon-score"
                  :icon="headline.score > 0 ? 'mdi-trending-up' : headline.score < 0 ? 'mdi-trending-down' : 'mdi-trending-neutral'"
                  :color="headline.score > 0 ? 'green' : headline.score < 0 ? 'red' : undefined"
                  size="16"
                  :title="String(headline.score)"
                />
                <button
                  v-if="combined && grid"
                  type="button"
                  class="hl-icon icon-grid-span"
                  :class="{ active: gridSpanIds.has(headline.id) }"
                  title="Span all columns"
                  @click.stop="toggleGridSpan(headline.id)"
                >
                  <v-icon size="16">mdi-arrow-expand-horizontal</v-icon>
                </button>
                <button
                  v-if="!isVideoOnlyArticle(headline)"
                  type="button"
                  class="hl-icon"
                  title="Toggle full article text (readability)"
                  @click.stop="emit('action', headline, 'toggle_full_text')"
                >
                  <v-icon size="16">mdi-text-box-outline</v-icon>
                </button>
                <button
                  type="button"
                  class="hl-icon"
                  title="Open original"
                  @click.stop="openOriginal(headline)"
                >
                  <v-icon size="16">mdi-arrow-right</v-icon>
                </button>
                <span
                  v-if="!isVfeed"
                  class="icon-feed"
                  role="button"
                  tabindex="0"
                  :title="headline.feed_title"
                  @click.stop="emit('action', headline, 'open_feed')"
                  @keydown.enter.stop="emit('action', headline, 'open_feed')"
                  @keydown.space.stop.prevent="emit('action', headline, 'open_feed')"
                >
                  <img
                    v-if="headline.feed_has_icon && !iconFailed.has(headline.feed_id)"
                    :src="feedIconUrl(headline.feed_id)"
                    class="feed-icon"
                    width="16"
                    height="16"
                    alt=""
                    @error="iconFailed.add(headline.feed_id)"
                  />
                  <v-icon v-else size="16">mdi-rss</v-icon>
                </span>
              </div>
            </div>
            <img
              v-if="showImagePreview(headline)"
              class="headline-image-preview"
              :src="headline.image_preview"
              alt=""
              role="button"
              :aria-label="`Open article: ${headline.title}`"
              loading="lazy"
              tabindex="0"
              @click.stop="openOriginal(headline)"
              @keydown.enter.stop="openOriginal(headline)"
              @keydown.space.stop.prevent="openOriginal(headline)"
            />
          </template>

          <template v-else>
            <div class="left hl-left">
              <v-checkbox
                :model-value="selectedIds.has(headline.id)"
                hide-details
                density="compact"
                title="Select article"
                @click.stop
                @update:model-value="(checked: boolean) => emit('toggle-select', headline.id, checked)"
              />
              <button
                type="button"
                class="hl-icon marked-pic"
                :class="{ active: headline.is_marked }"
                :title="headline.is_marked ? 'Unstar' : 'Star'"
                @click.stop="emit('action', headline, 'toggle_star')"
              >
                <v-icon size="18">{{ headline.is_marked ? 'mdi-star' : 'mdi-star-outline' }}</v-icon>
              </button>
              <button
                type="button"
                class="hl-icon pub-pic"
                :class="{ active: headline.is_published }"
                :title="headline.is_published ? 'Unpublish' : 'Publish'"
                @click.stop="emit('action', headline, 'toggle_publish')"
              >
                <v-icon size="18">mdi-rss</v-icon>
              </button>
              <button
                v-if="headline.is_read"
                type="button"
                class="hl-icon"
                title="Mark as unread"
                @click.stop="emit('action', headline, 'toggle_read')"
              >
                <v-icon size="16">mdi-circle-outline</v-icon>
              </button>
              <span v-if="!headline.is_read" class="unread-dot" title="Unread"></span>
              <button
                v-for="button in headline.pluginLeftButtons ?? []"
                :key="`left-${button.plugin}.${button.method}`"
                type="button"
                class="hl-icon"
                :title="button.title"
                @click.stop="runPluginLeftButton(headline, button)"
              >
                <v-icon size="16">{{ pluginIcon(button.icon) }}</v-icon>
              </button>
              <button
                v-if="!isVideoOnlyArticle(headline)"
                type="button"
                class="hl-icon mobile-readability"
                title="Toggle full article text (readability)"
                @click.stop="emit('action', headline, 'toggle_full_text')"
              >
                <v-icon size="16">mdi-text-box-outline</v-icon>
              </button>
            </div>

            <div
              class="title hl-title v-list-item-title headline-title"
              @click.stop="selectHeadline(headline)"
              @keydown.enter.self.stop="selectHeadline(headline)"
            >
              <span class="hl-content">
                <span v-if="debugIds" class="hl-debug">{{ headline.id }}/{{ headline.feed_id }}</span>
                <a
                  class="title hl-title-link"
                  :href="headline.link"
                  :title="headline.title"
                  @click.stop="onTitleClick($event, headline)"
                >{{ headline.title }}</a>
                <span v-if="headline.author" class="author headline-author">{{ headline.author }}</span>
                <span
                  v-if="headline.excerpt && showPreview !== false"
                  class="preview headline-preview"
                  v-html="sanitizePreview(headline)"
                ></span>
              </span>
            </div>

            <!-- Labels get their own line under the headline. -->
            <span v-if="headline.tags.length > 0" class="tags hl-tags">
              <v-icon size="14">mdi-tag-outline</v-icon>
              <span v-for="tag in headline.tags" :key="tag" class="hl-tag">{{ tag }}</span>
              <a
                href="#"
                class="headline-label-add"
                title="Assign labels"
                @click.prevent.stop="emit('action', headline, 'label')"
              >(+)</a>
            </span>

            <span class="feed hl-feed headline-feed-label">
              <a
                :style="{ backgroundColor: headline.feed_bg_color || undefined }"
                :href="feedSiteUrl || '#'"
                :target="feedSiteUrl ? '_blank' : undefined"
                :rel="feedSiteUrl ? 'noopener noreferrer' : undefined"
                :title="feedSiteUrl ? 'Open site' : 'Open feed'"
                @click="onFeedPillClick($event, headline)"
              >
                <span v-if="isVfeed" class="icon-feed" aria-hidden="true">
                  <img
                    v-if="headline.feed_has_icon && !iconFailed.has(headline.feed_id)"
                    :src="feedIconUrl(headline.feed_id)"
                    class="feed-icon"
                    width="16"
                    height="16"
                    alt=""
                    @error="iconFailed.add(headline.feed_id)"
                  />
                  <v-icon v-else size="16">mdi-rss</v-icon>
                </span>
                <span>{{ headline.feed_title }}</span>
              </a>
            </span>

            <div class="updated-wrap">
              <span v-if="headline.updated" class="updated hl-updated headline-date">
                {{ formatDate(headline.updated) }}
              </span>
            </div>

            <div class="right hl-right">
              <v-icon
                class="icon-score"
                :icon="headline.score > 0 ? 'mdi-trending-up' : headline.score < 0 ? 'mdi-trending-down' : 'mdi-trending-neutral'"
                :color="headline.score > 0 ? 'green' : headline.score < 0 ? 'red' : undefined"
                size="16"
                :title="String(headline.score)"
              />
              <button
                v-if="!isVideoOnlyArticle(headline)"
                type="button"
                class="hl-icon"
                title="Toggle full article text (readability)"
                @click.stop="emit('action', headline, 'toggle_full_text')"
              >
                <v-icon size="16">mdi-text-box-outline</v-icon>
              </button>
              <button
                type="button"
                class="hl-icon hl-open-original"
                title="Open original"
                @click.stop="openOriginal(headline)"
              >
                <v-icon size="16">mdi-arrow-right</v-icon>
              </button>
              <span
                v-if="!isVfeed"
                class="icon-feed"
                role="button"
                tabindex="0"
                :title="headline.feed_title"
                @click.stop="emit('action', headline, 'open_feed')"
                @keydown.enter.stop="emit('action', headline, 'open_feed')"
                @keydown.space.stop.prevent="emit('action', headline, 'open_feed')"
              >
                <img
                  v-if="headline.feed_has_icon && !iconFailed.has(headline.feed_id)"
                  :src="feedIconUrl(headline.feed_id)"
                  class="feed-icon"
                  width="16"
                  height="16"
                  alt=""
                  @error="iconFailed.add(headline.feed_id)"
                />
                <v-icon v-else size="16">mdi-rss</v-icon>
              </span>
            </div>
          </template>

          <!-- Combined mode: full body only when the row is expanded. -->
          <div
            v-if="combined && isExpanded(headline)"
            class="content headline-content"
            tabindex="0"
            @click="onContentClick($event, headline)"
            @keydown.enter.self.stop="openOriginal(headline)"
          >
            <div
              v-for="videoId in headlineYoutubeEmbeds(headline)"
              :key="videoId"
              class="embed-responsive"
            >
              <button
                v-if="!isEmbedPlaying(headline, videoId)"
                type="button"
                class="youtube-poster"
                :aria-label="`Play video: ${headline.title}`"
                @click.stop="playEmbed(headline, videoId)"
              >
                <img :src="youtubePosterUrl(videoId)" alt="" loading="lazy" />
                <span class="youtube-play" aria-hidden="true">
                  <v-icon size="48">mdi-play-circle</v-icon>
                </span>
              </button>
              <iframe
                v-else
                :src="`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1`"
                title="YouTube video player"
                loading="lazy"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowfullscreen
                referrerpolicy="strict-origin-when-cross-origin"
                sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
              ></iframe>
            </div>
            <div
              class="content-inner cdm-content-inner"
              :lang="headline.lang || 'en'"
              v-html="sanitizeContent(headline)"
            ></div>
          </div>

          <!-- Tags sit at the bottom of the row; the footer is also rendered
               while collapsed so tags stay reachable. -->
          <div
            v-if="combined && (headline.tags.length > 0 || isExpanded(headline))"
            class="footer cdm-footer"
          >
            <div class="left">
              <span v-if="headline.tags.length > 0" class="tags hl-tags">
                <v-icon size="14">mdi-tag-outline</v-icon>
                <span v-for="tag in headline.tags" :key="tag" class="hl-tag">{{ tag }}</span>
                <a
                  href="#"
                  class="headline-label-add"
                  title="Assign labels"
                  @click.prevent.stop="emit('action', headline, 'label')"
                >(+)</a>
              </span>
              <template v-if="isExpanded(headline)">
                <button
                  v-for="button in headline.pluginLeftButtons ?? []"
                  :key="`footer-${button.plugin}.${button.method}`"
                  type="button"
                  class="hl-icon"
                  :title="button.title"
                  @click.stop="runPluginLeftButton(headline, button)"
                >
                  <v-icon size="16">{{ pluginIcon(button.icon) }}</v-icon>
                </button>
                <a
                  v-if="headline.comments_link"
                  class="comments headline-comments-link"
                  :href="headline.comments_link"
                  target="_blank"
                  rel="noopener noreferrer"
                  @click.stop
                >({{ headline.comments_count }} {{ headline.comments_count === 1 ? 'comment' : 'comments' }})</a>
              </template>
            </div>
            <div class="right">
              <template v-if="isExpanded(headline)">
                <button
                  v-for="button in withoutReadability(headline.pluginButtons)"
                  :key="`${button.plugin}.${button.method}`"
                  type="button"
                  class="hl-icon"
                  :title="button.title"
                  @click.stop="runPluginLeftButton(headline, button)"
                >
                  <v-icon size="16">{{ pluginIcon(button.icon) }}</v-icon>
                </button>
              </template>
            </div>
          </div>
        </div>
        </template>
      </div>

      <div v-if="firstIdChanged && !loading" class="headlines-end">
        <a href="#" @click.prevent="emit('reload-current')">New articles found, reload feed to continue.</a>
      </div>

      <div v-if="hasMore && !loading" class="load-more">
        <v-btn
          color="primary"
          variant="flat"
          :loading="loadingMore"
          @click="emit('load-more')"
        >
          Load more
        </v-btn>
      </div>

      <!-- The end-of-list affordance is always the last thing in the list, so
           the next unread feed is reachable without paging through the whole
           feed first. It stays hidden while a page is in flight: the store
           shares `loading`/`loadingMore` across feeds, so switching feeds
           mid-request leaves the destination unable to page. While more pages
           remain it is a footer, not the tall trailing spacer the final page
           needs. -->
      <div
        v-if="headlines.length > 0 && !loading"
        class="headlines-end"
        :class="{ 'headlines-end--inline': hasMore }"
      >
        <button
          type="button"
          class="headlines-end-next-unread"
          :class="{ armed: nextUnreadPull >= 1 }"
          :style="nextUnreadStyle"
          @click="emit('next-unread')"
        >
          <span class="headlines-end-label">
            <span class="headlines-end-label-rest">Click to open next unread feed.</span>
            <span class="headlines-end-label-swipe" aria-hidden="true">Swipe up to open next unread feed.</span>
          </span>
          <v-icon class="headlines-end-arrow" size="18">mdi-chevron-up</v-icon>
        </button>
      </div>
    </div>

    <!-- Plugin article-button output, sanitized before rendering. -->
    <v-dialog :model-value="pluginDialog !== null" max-width="640" @update:model-value="(open: boolean) => { if (!open) pluginDialog = null; }">
      <v-card>
        <v-card-title>{{ pluginDialog?.title || 'Plugin' }}</v-card-title>
        <v-card-text>
          <div v-if="pluginBusy" class="text-center py-4">
            <v-progress-circular indeterminate color="primary" />
          </div>
          <div v-else class="plugin-dialog-html" v-html="sanitizedPluginHtml" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="pluginDialog = null">Close</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-snackbar v-model="copySnackbar" :timeout="2500" location="bottom">
      {{ copySnackbarText }}
    </v-snackbar>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue';
import DOMPurify from 'dompurify';
import type { Headline } from '@/types';
import { useInfiniteScroll } from '@/composables/useInfiniteScroll';
import { usePullAndSwipe } from '@/composables/usePullAndSwipe';
import { useLongPressContextMenu } from '@/composables/useLongPressContextMenu';
import { canAdvanceToNextUnread } from '../utils/headlineNavigation';
import { approachProgress, labelSwap } from '../utils/nextUnreadAffordance';
import { feedSwitchClass } from '../utils/feedSwitch';
import { catchUpIds, catchupEnabled, passedDuringScroll } from '../utils/autoCatchup';
import { rowScrollOffset } from '../utils/rowScroll';
import { contentHasAnyImage, contentHasYoutubeIframe, sanitizeArticleHtml, stripDuplicateTitleHtml, stripDuplicateTitleFromText, youtubeVideoId } from '../utils/sanitizeArticle';
import { isVideoOnlyArticle, mediaDisabled as articleMediaDisabled, youtubeEnclosureIds } from '../utils/articleMedia';
import { copyText } from '../utils/clipboard';
import { pluginIcon } from '../utils/pluginIcons';
import { HOOKS, runPluginHook } from '../utils/pluginHost';
import api from '@/api/client';
import PluginSurface from './PluginSurface.vue';

const props = defineProps<{
  headlines: Headline[];
  loading: boolean;
  loadingMore?: boolean;
  hasMore?: boolean;
  /** Id of the headline under the keyboard cursor, highlighted in the list. */
  activeId?: number | null;
  /** Id of the article open in the reading pane (three-pane layout). */
  selectedId?: number | null;
  /** Combined mode: render each article's content inline instead of a panel. */
  combined?: boolean;
  /** Grid: tile the inline articles on wide screens (only meaningful with combined). */
  grid?: boolean;
  /** SHOW_CONTENT_PREVIEW: render the content preview under the title. */
  showPreview?: boolean;
  /** VFEED_GROUP_BY_FEED: insert feed headings in virtual-feed lists. */
  groupByFeed?: boolean;
  /** DEBUG_HEADLINE_IDS: show article/feed ids in the row. */
  debugIds?: boolean;
  /** CDM_EXPANDED: expand every combined row instead of only the active one. */
  cdmExpanded?: boolean;
  /** The current feed's site URL, for the feed pill link. */
  feedSiteUrl?: string;
  /** Feeds/view reports that the first article changed while paging. */
  firstIdChanged?: boolean;
  /** Ids currently checked for bulk actions. */
  selectedIds?: Set<number>;
  /** CDM_AUTO_CATCHUP: mark articles read as they scroll past. */
  autoCatchup?: boolean;
  /** The unread view: rows scrolled past are marked read so the counter drops. */
  unreadView?: boolean;
  /** Base URL for public.php feed icons. */
  iconsUrl?: string;
  /** True when the list mixes several feeds. */
  isVfeed?: boolean;
  /** Changes when the list is replaced (feed, category or search). */
  viewKey?: string;
  /** Plugin markup rendered above the list (HOOK_HEADLINES_BEFORE). */
  headlinesBefore?: string;
  /** True while a background refresh is in flight (the rows stay visible). */
  refreshing?: boolean;
  /** Bumped after an explicit pull-to-refresh. */
  refreshToken?: number;
  /** Bumped when a refresh replaced article bodies. */
  contentRevision?: number;
  /** Direction of the feed change that produced this list: 1 next, -1 prev, 0 none. */
  feedSwitchDirection?: number;
  /** Bumped for every feed switch so a repeat in the same direction replays. */
  feedSwitchSeq?: number;
  /** Feed id the pending switch expects to land on; anything else is not a switch. */
  feedSwitchTarget?: string | null;
  /** The switch's load failed, so the rows on screen still belong to the old feed. */
  feedSwitchFailed?: boolean;
}>();

const emit = defineEmits<{
  select: [headline: Headline];
  action: [headline: Headline, action: string];
  'toggle-select': [id: number, checked: boolean];
  'auto-catchup': [ids: number[]];
  'load-more': [];
  'bulk-action': [action: string, ids: number[]];
  'next-unread': [];
  'reload-current': [];
  'pull-refresh': [];
}>();

// Infinite scroll wiring (Phase 5)
const listRef = ref<HTMLElement | null>(null);

/**
 * Fire the legacy per-row and per-list hooks after a render. Plugins use
 * `HOOK_HEADLINE_RENDERED` for row decoration and `HOOK_ARTICLE_RENDERED_CDM`
 * to rewrite the body of a combined row (card views do exactly that).
 */
const dispatchRenderHooks = async () => {
  await nextTick();

  const root = listRef.value;
  if (!root || typeof root.querySelectorAll !== 'function') return;

  for (const row of root.querySelectorAll<HTMLElement>('[data-article-id]')) {
    runPluginHook(HOOKS.HEADLINE_RENDERED, row);

    if (row.querySelector('.headline-content')) {
      runPluginHook(HOOKS.ARTICLE_RENDERED_CDM, row);
      dropDuplicateCardPosters(row);
      dedupeRenderedImages(row);
    }
  }

  runPluginHook(HOOKS.HEADLINES_RENDERED);
};

/** Compare image URLs the same way the sanitizer does. */
const imageKey = (src: string | null): string => {
  if (!src) return '';
  try {
    return new URL(src, window.location.origin).href;
  } catch {
    return src;
  }
};

/**
 * Card-view plugins replace the body with the article image. The inline video
 * already renders that same image as a click-to-play poster, so drop the
 * duplicate body image and keep the playable poster.
 */
const dropDuplicateCardPosters = (row: HTMLElement): void => {
  const content = row.querySelector('.content-inner');
  if (!content?.querySelector('.card-title')) return;

  const posterIds = new Set(
    [...row.querySelectorAll<HTMLElement>('.headline-content > .embed-responsive')]
      .map(embed => youtubeVideoId(
        embed.querySelector<HTMLImageElement>('.youtube-poster img')?.getAttribute('src') ?? ''
      ))
      .filter((id): id is string => id !== null)
  );
  if (posterIds.size === 0) return;

  for (const img of content.querySelectorAll('img')) {
    const id = youtubeVideoId(img.getAttribute('src') ?? '');
    if (id && posterIds.has(id)) img.remove();
  }
};

/**
 * Plugins such as card_view rewrite `.content-inner` after Vue has rendered the
 * preview thumbnail and can insert the same image again. Remove the standalone
 * preview (and any exact duplicate body image) once the plugin has run.
 */
const dedupeRenderedImages = (row: HTMLElement): void => {
  const content = row.querySelector('.content-inner');
  if (!content) return;

  const seen = new Set<string>();

  for (const img of content.querySelectorAll('img')) {
    const key = imageKey(img.getAttribute('src'));
    if (!key) continue;
    if (seen.has(key)) img.remove();
    else seen.add(key);
  }

  const preview = row.querySelector<HTMLImageElement>('.headline-image-preview');
  if (preview && seen.has(imageKey(preview.getAttribute('src')))) preview.remove();
};

watch(
  () => [
    props.headlines,
    props.combined,
    props.cdmExpanded,
    props.activeId,
    props.headlines.length,
    props.contentRevision,
  ] as const,
  () => {
    void dispatchRenderHooks();
  },
  { flush: 'post' }
);

/**
 * Catch-up runs in combined mode when CDM_AUTO_CATCHUP is on, and in the unread
 * view regardless of it: the view exists to clear the unread queue, and its
 * counter is expected to drop as rows scroll past.
 */
const catchupActive = computed(() =>
  catchupEnabled({
    unreadView: props.unreadView,
    autoCatchup: props.autoCatchup,
    combined: props.combined,
  })
);

// Legacy CDM_AUTO_CATCHUP: rows that have scrolled above the viewport are
// marked read. An IntersectionObserver is more reliable than scroll math and
// also fires for programmatic scrolling and after new pages are appended.
let autoCatchupObserver: IntersectionObserver | null = null;
let observedRows = new WeakSet<Element>();
// Rows that have been inside the viewport at least once since the list was
// rendered. Only those can be "scrolled past"; a row that was never visible
// (a reload keeps the scroll position, and new articles land above it) must
// not be marked read.
let visibleRows = new WeakSet<Element>();
const pendingCatchup = new Set<number>();

const emitAutoCatchup = (ids: number[]) => {
  const fresh = ids.filter(id => !pendingCatchup.has(id));
  if (fresh.length === 0) return;
  fresh.forEach(id => pendingCatchup.add(id));
  emit('auto-catchup', fresh);
  // Let the store mark the rows read before allowing the same id again.
  window.setTimeout(() => {
    fresh.forEach(id => pendingCatchup.delete(id));
  }, 2000);
};

const observeAutoCatchupRows = () => {
  if (!catchupActive.value) return;
  const container = listRef.value;
  if (!container) return;

  autoCatchupObserver ??= new IntersectionObserver((entries) => {
    if (!catchupActive.value || props.loading) return;
    const rootTop = entries[0]?.rootBounds?.top ?? container.getBoundingClientRect().top;
    const ids = catchUpIds(
      entries.map((entry) => {
        const row = entry.target as HTMLElement;
        if (entry.isIntersecting && entry.intersectionRect.height > 0) visibleRows.add(row);
        return {
          id: Number(row.dataset.headlineId),
          isIntersecting: entry.isIntersecting,
          wasVisible: visibleRows.has(row),
          height: entry.boundingClientRect.height,
          bottom: entry.boundingClientRect.bottom,
          isRead: row.classList.contains('headline-read'),
        };
      }),
      rootTop
    );
    if (ids.length > 0) emitAutoCatchup(ids);
  }, { root: container, threshold: 0 });

  container.querySelectorAll<HTMLElement>('.v-list-item[data-headline-id]').forEach((row) => {
    if (observedRows.has(row)) return;
    observedRows.add(row);
    autoCatchupObserver!.observe(row);
  });
};

// CDM sticky header: the guard above the header tells us when the header has
// scrolled past, and the content observer parks the header while the body is
// still visible (mirrors Headlines.sticky_*_observer).
let stickyHeaderObserver: IntersectionObserver | null = null;
let stickyContentObserver: IntersectionObserver | null = null;
let observedSticky = new WeakSet<Element>();

const observeStickyRows = () => {
  const container = listRef.value;
  if (!container || !props.combined) return;

  if (!stickyHeaderObserver) {
    stickyHeaderObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const row = entry.target.closest<HTMLElement>('[data-headline-id]');
          const header = entry.target.closest('.cdm')?.querySelector<HTMLElement>('.header');
          if (!header) continue;
          const visible = !entry.isIntersecting;
          if (entry.isIntersecting) delete header.dataset.isStuck;
          else header.dataset.isStuck = 'true';
          const titleElement = header.querySelector<HTMLElement>('.title');
          const title = titleElement ? titleElement.textContent.trim() : '';
          // Upstream declares HOOK_FLOATING_TITLE but never fires it; report the
          // header going in and out of the pinned state so plugins can react.
          runPluginHook(HOOKS.FLOATING_TITLE, {
            visible,
            id: row ? Number(row.dataset.headlineId) : null,
            title,
          });
        }
      },
      { threshold: [0, 1], root: container }
    );

    stickyContentObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const header = entry.target.closest('.cdm')?.querySelector<HTMLElement>('.header');
          if (header) header.style.position = entry.isIntersecting ? 'sticky' : 'unset';
        }
      },
      { threshold: [0, 1], root: container }
    );
  }

  container.querySelectorAll('.cdm .header-sticky-guard').forEach((guard) => {
    if (observedSticky.has(guard)) return;
    observedSticky.add(guard);
    stickyHeaderObserver!.observe(guard);
  });
  container.querySelectorAll('.cdm .content').forEach((content) => {
    if (observedSticky.has(content)) return;
    observedSticky.add(content);
    stickyContentObserver!.observe(content);
  });
};

// Scroll fallback: marks rows whose midpoint the scroll just moved above the
// viewport. The observer handles rows that leave the viewport, while this
// catches rows a fast jump (Home/End or a large wheel scroll) skips past the
// observer. Comparing against the previous offset keeps the fresh rows a reload
// leaves above the preserved scroll position unread.
let catchupScheduled = false;
// Scroll offset the last fallback run observed, so a jump can tell the rows it
// crossed from the rows that were already above the viewport.
let lastScrollTop = 0;
/** How often the scroll scan may measure every row, in milliseconds. */
const CATCHUP_SCAN_INTERVAL_MS = 120;

let lastCatchupScan = 0;
let trailingCatchupTimer: ReturnType<typeof setTimeout> | null = null;

const runCatchupScan = () => {
  const container = listRef.value;
  if (!container) return;
  const top = container.getBoundingClientRect().top;
  const scrollTop = container.scrollTop;
  const previousScrollTop = lastScrollTop;
  lastScrollTop = scrollTop;
  const ids: number[] = [];
  container
    .querySelectorAll<HTMLElement>('.v-list-item[data-headline-id]:not(.headline-read)')
    .forEach((row) => {
      const rect = row.getBoundingClientRect();
      if (rect.height <= 0) return;
      const midpointInContent = rect.top + rect.height / 2 - top + scrollTop;
      if (!passedDuringScroll(midpointInContent, scrollTop, previousScrollTop)) return;
      const id = Number(row.dataset.headlineId);
      if (Number.isFinite(id)) ids.push(id);
    });
  if (ids.length > 0) emitAutoCatchup(ids);
};

const autoCatchupOnScroll = () => {
  if (!catchupActive.value || props.loading || catchupScheduled) return;
  catchupScheduled = true;
  requestAnimationFrame(() => {
    catchupScheduled = false;
    // Measuring every row forces layout, so one pass per frame is wasted work
    // while the user scrolls fast. Rows that come to rest in view are covered
    // by the IntersectionObserver; this scan only catches rows that flew past,
    // which a coarse interval does fine.
    const now = Date.now();
    const wait = CATCHUP_SCAN_INTERVAL_MS - (now - lastCatchupScan);
    if (wait > 0) {
      // A jump can end inside the window and never scroll again, so schedule
      // the scan that would otherwise be skipped. `lastScrollTop` is untouched
      // here, so the trailing pass still sees the whole crossed range.
      if (trailingCatchupTimer === null) {
        trailingCatchupTimer = setTimeout(() => {
          trailingCatchupTimer = null;
          if (!catchupActive.value || props.loading) return;
          lastCatchupScan = Date.now();
          runCatchupScan();
        }, wait);
      }
      return;
    }
    lastCatchupScan = now;
    runCatchupScan();
  });
};

const { setupScrollListener, checkNow: checkInfiniteScroll } = useInfiniteScroll({
  enabled: computed(() =>
    Boolean(props.hasMore) && !props.loading && !props.loadingMore && !props.firstIdChanged
  ),
  onScroll: () => {
    // Legacy HOOK_HEADLINES_SCROLL_HANDLER: fired on every scroll of the list,
    // before the auto-catchup work, with no arguments (as upstream did).
    runPluginHook(HOOKS.HEADLINES_SCROLL_HANDLER);
    autoCatchupOnScroll();
    scheduleEndApproach();
  },
  onLoadMore: () => {
    emit('load-more');
  },
  // Load more when only 8 articles remain below the viewport, so on-the-fly
  // loading starts well before the user reaches the bottom of the page.
  getRemaining: () => {
    const root = listRef.value;
    if (!root || typeof root.getBoundingClientRect !== 'function') return 0;
    const containerRect = root.getBoundingClientRect();
    let belowViewport = 0;
    root.querySelectorAll<HTMLElement>('[data-headline-id]').forEach((row) => {
      const rect = row.getBoundingClientRect();
      if (rect.bottom > containerRect.bottom) {
        belowViewport++;
      }
    });
    return belowViewport;
  },
});

// Legacy onLoaded() re-runs the scroll handler after appending a page. Without
// this, a page that still does not fill the viewport waits for another scroll
// event before requesting the next one.
watch(
  () => [props.loadingMore, props.hasMore, props.headlines.length, props.firstIdChanged] as const,
  async () => {
    await nextTick();
    checkInfiniteScroll();
  },
  { flush: 'post' }
);

onMounted(() => {
  if (listRef.value) setupScrollListener(listRef.value);
  scheduleEndApproach();
  observeAutoCatchupRows();
  observeStickyRows();
  void dispatchRenderHooks();
  // Check immediately on mount in case the initial page already leaves the
  // user within the load-more threshold of the bottom.
  void nextTick().then(() => checkInfiniteScroll());
});

/**
 * How long the list is held at the top after a view change.
 *
 * A feed switch is usually triggered by an upward swipe. The browser keeps
 * applying that gesture's momentum after the rows are replaced, so a single
 * `scrollTop = 0` is immediately scrolled away again and the new feed opens
 * partway down instead of at its first article. Holding the offset for a short
 * window lets the momentum decay; a fresh touch cancels it at once, so the
 * reader is never fought once they take over.
 */
const SCROLL_PIN_MS = 500;

/**
 * Set while a next-unread gesture is being followed by a feed switch.
 *
 * Only a swipe needs the pin: momentum is a gesture artefact. Pinning every view
 * change would fight a desktop reader who picks a feed and immediately presses
 * Page Down or drags the scrollbar inside the window.
 */
let pinAfterViewChange = false;

const pinScrollToTop = (element: HTMLElement): void => {
  const until = performance.now() + SCROLL_PIN_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const release = (): void => {
    element.removeEventListener('scroll', enforce);
    element.removeEventListener('touchstart', release);
    element.removeEventListener('pointerdown', release);
    element.removeEventListener('wheel', release);
    // The reading shortcuts listen on document, so focus may be outside the
    // list; capture phase sees the key before anything consumes it.
    window.removeEventListener('keydown', release, true);
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const enforce = (): void => {
    if (performance.now() >= until) {
      release();
      return;
    }
    if (element.scrollTop !== 0) element.scrollTop = 0;
  };

  element.addEventListener('scroll', enforce, { passive: true });
  element.addEventListener('touchstart', release, { passive: true });
  // A scrollbar drag or a mouse-drag scroll fires neither touchstart nor wheel.
  element.addEventListener('pointerdown', release, { passive: true });
  element.addEventListener('wheel', release, { passive: true });
  window.addEventListener('keydown', release, true);
  // Never leave the listeners attached if nothing scrolls again.
  timer = setTimeout(release, SCROLL_PIN_MS + 200);
  enforce();
};

/**
 * A new feed/category/search replaces the rows but keeps the scroll container
 * position. Without rewinding it, the new top rows sit above the viewport and
 * read-on-scroll marks them read immediately, even though nobody scrolled.
 */
const resetForNewView = async () => {
  const fromSwipe = pinAfterViewChange;
  pinAfterViewChange = false;

  if (listRef.value) {
    listRef.value.scrollTop = 0;
    if (fromSwipe) pinScrollToTop(listRef.value);
  }

  if (trailingCatchupTimer !== null) {
    clearTimeout(trailingCatchupTimer);
    trailingCatchupTimer = null;
  }
  lastCatchupScan = 0;
  pendingCatchup.clear();
  swipedIds.value = new Set();
  observedRows = new WeakSet<Element>();
  visibleRows = new WeakSet<Element>();
  observedSticky = new WeakSet<Element>();
  lastScrollTop = listRef.value?.scrollTop ?? 0;
  autoCatchupObserver?.disconnect();
  autoCatchupObserver = null;
  stickyHeaderObserver?.disconnect();
  stickyContentObserver?.disconnect();
  stickyHeaderObserver = null;
  stickyContentObserver = null;

  await nextTick();
  // The rows were swapped after the offset was reset; rewind again so a taller
  // list cannot leave the reader below the first article.
  if (listRef.value) listRef.value.scrollTop = 0;
  observeAutoCatchupRows();
  checkInfiniteScroll();
  observeStickyRows();
};

watch(
  () => props.viewKey,
  () => {
    void resetForNewView();
  }
);

watch(
  () => [props.headlines.length, props.combined, props.autoCatchup, props.unreadView, props.cdmExpanded] as const,
  () => {
    if (!catchupActive.value) {
      autoCatchupObserver?.disconnect();
      autoCatchupObserver = null;
      observedRows = new WeakSet<Element>();
    } else {
      // Catch-up may have been off while the reader scrolled, and the fallback
      // only tracks the offset while it runs. Start from the current position,
      // or the next small scroll would catch up the rows that were already
      // above the viewport when it was enabled.
      lastScrollTop = listRef.value?.scrollTop ?? 0;
      void nextTick(observeAutoCatchupRows);
    }

    if (!props.combined) {
      stickyHeaderObserver?.disconnect();
      stickyContentObserver?.disconnect();
      stickyHeaderObserver = null;
      stickyContentObserver = null;
      observedSticky = new WeakSet<Element>();
    } else {
      void nextTick(observeStickyRows);
    }
  }
);

/**
 * Re-point the observers at the rendered rows.
 *
 * A reload replaces the rows with new DOM nodes, and a failed refresh brings
 * them back after the loading state removed them. Neither changes the view key,
 * and a reload of the same page length does not change `headlines.length`
 * either, so without this the fresh rows are never observed and could not be
 * caught up — not even by the scroll fallback, which only trusts rows the
 * observer has seen.
 */
const rearmObservers = async () => {
  observedRows = new WeakSet<Element>();
  observedSticky = new WeakSet<Element>();
  // Rows above the viewport now were not passed by a scroll, so the fallback
  // must not treat them as crossed.
  lastScrollTop = listRef.value?.scrollTop ?? 0;
  autoCatchupObserver?.disconnect();
  autoCatchupObserver = null;
  stickyHeaderObserver?.disconnect();
  stickyContentObserver?.disconnect();
  stickyHeaderObserver = null;
  stickyContentObserver = null;

  await nextTick();
  observeAutoCatchupRows();
  observeStickyRows();
};

watch(
  () => [props.headlines, props.loading] as const,
  () => {
    if (props.loading) return;
    void rearmObservers();
  }
);

onUnmounted(() => {
  if (approachFrame !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(approachFrame);
    approachFrame = null;
  }
  autoCatchupObserver?.disconnect();
  autoCatchupObserver = null;
  stickyHeaderObserver?.disconnect();
  stickyContentObserver?.disconnect();
  stickyHeaderObserver = null;
  stickyContentObserver = null;
});


const contextMenuId = ref<number | null>(null);
const copySnackbar = ref(false);
const copySnackbarText = ref('');

/** Right-click "Copy link": the article's own URL, not the tt-rss one. */
const copyArticleLink = async (headline: Headline): Promise<void> => {
  const copied = await copyText(headline.link);
  copySnackbarText.value = copied
    ? 'Link copied to the clipboard'
    : 'Could not copy the link';
  copySnackbar.value = true;
};
/** Feed ids whose icon failed to load, so the RSS glyph is used instead. */
const iconFailed = ref<Set<number>>(new Set());

/** The app renders its own readability button; hide the plugin's duplicate. */
const withoutReadability = (buttons: Headline['pluginButtons']): NonNullable<Headline['pluginButtons']> =>
  (buttons ?? []).filter(
    button => !(button.plugin.toLowerCase() === 'af_readability' && button.method === 'embed')
  );

/** Feed icon URL, matching FeedTree's public.php?op=feed_icon form. */
const feedIconUrl = (feedId: number): string =>
  `${props.iconsUrl ?? '/public.php'}?op=feed_icon&id=${feedId}`;

// Plugin buttons on the left of a row run through PluginHandler; the returned
// fragment is shown in a sanitized dialog, like the reading pane does.
const pluginDialog = ref<{ title: string; html: string } | null>(null);
const pluginBusy = ref(false);
const sanitizedPluginHtml = computed(() =>
  pluginDialog.value ? DOMPurify.sanitize(pluginDialog.value.html) : ''
);

function runClientPluginButton(
  plugin: string,
  method: string,
  id: number
): boolean {
  const namespace = (window as unknown as {
    Plugins?: Record<string, Record<string, unknown>>;
  }).Plugins?.[plugin];
  const handler = namespace?.[method];

  if (typeof handler === 'function') {
    (handler as (value: number) => void).call(namespace, id);
    return true;
  }

  return false;
}

async function runPluginLeftButton(
  headline: Headline,
  button: { plugin: string; method: string; title: string }
): Promise<void> {
  if (button.plugin.toLowerCase() === 'af_readability' && button.method === 'embed') {
    emit('action', headline, 'toggle_full_text');
    return;
  }

  if (runClientPluginButton(button.plugin, button.method, headline.id)) return;

  pluginBusy.value = true;
  try {
    const response = await api.invokePluginHandler(button.plugin, button.method, {
      id: headline.id,
    });
    pluginDialog.value = {
      title: button.title,
      html: response.status === 0 ? response.content : `<p>${response.error ?? 'Plugin handler failed.'}</p>`,
    };
  } finally {
    pluginBusy.value = false;
  }
}
/** Rows swiped away on the phone layout, hidden until the list reloads. */
const swipedIds = ref<Set<number>>(new Set());

/**
 * VFEED_GROUP_BY_FEED: the backend returns virtual-feed rows in feed order and
 * the template inserts a heading whenever the feed changes. Do not regroup here:
 * regrouping moves newly appended rows into an earlier group above the viewport,
 * which shifts the list while the reader is scrolling.
 */
const displayHeadlines = computed(() =>
  props.headlines.filter(headline => !swipedIds.value.has(headline.id))
);

const gridSpanIds = ref<Set<number>>(new Set());

// The end link is the only next-unread affordance; swiping up at it does the
// same thing. Wait until the link itself is reachable so a short last row does
// not advance before the reader sees the end of the list. A changed first
// article shows a reload link instead, which disables the gesture.
//
// A feed with a single short article keeps the end link on screen, so the
// gesture must start on the end affordance. Otherwise a normal upward scroll
// through the article would jump to the next feed.
const nextUnreadReady = (target?: EventTarget | null) => {
  const element = listRef.value;
  const link = element?.querySelector<HTMLElement>('.headlines-end-next-unread');
  if (!element || !link) return false;

  const containerRect = element.getBoundingClientRect();
  const startInEndRegion = Boolean(
    (target as HTMLElement | null)?.closest?.('.headlines-end')
  );

  return canAdvanceToNextUnread({
    hasMore: Boolean(props.hasMore),
    loading: props.loading,
    loadingMore: Boolean(props.loadingMore),
    firstIdChanged: Boolean(props.firstIdChanged),
    // Use the visible rows: swipe-to-read removes rows locally while the
    // underlying page still reports them as loaded.
    headlineCount: displayHeadlines.value.length,
    linkVisible: link.getBoundingClientRect().top <= containerRect.bottom + 4,
    startInEndRegion,
  });
};

/**
 * Feed-switch motion.
 *
 * App reports which way the reader moved. The class is cleared first and set on
 * the next tick so two switches in the same direction play twice, and it is
 * only applied once the incoming rows exist: during `loading` the old rows are
 * still on screen and animating them would look like the current feed moving.
 */
const switchMotion = ref('');
let pendingSwitch = 0;

const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const runSwitchMotion = (direction: number) => {
  // Nothing to animate for a reader who asked for no motion, and leaving the
  // class on would replay the slide if they turn motion back on later.
  if (prefersReducedMotion()) {
    switchMotion.value = '';
    return;
  }
  // Clear first: re-applying the same class is a no-op for the animation, so a
  // second switch in the same direction would not play.
  switchMotion.value = '';
  void nextTick(() => {
    switchMotion.value = feedSwitchClass(direction);
    if (switchTimer) clearTimeout(switchTimer);
    switchTimer = setTimeout(finishSwitchMotion, SWITCH_MOTION_MS);
  });
};

const settleSwitch = () => {
  const direction = pendingSwitch;
  pendingSwitch = 0;
  if (!direction) return;
  // A manual selection or a failed load replaces the request the reader made
  // with the shortcut. Only the feed the switch asked for gets the motion.
  const shown = String(props.viewKey ?? '').split(':');
  const shownTarget = `${shown[0]}:${shown[1]}`;
  if (props.feedSwitchFailed || shownTarget !== String(props.feedSwitchTarget ?? '')) return;
  // An empty feed renders the end affordance instead of the rows, so there is
  // nothing to slide and no element left to report the animation's end.
  if (!props.headlines.length) return;
  runSwitchMotion(direction);
};

// Generous next to the 240ms animation: the class must outlive it, but not the
// reader's attention. A timer rather than `animationend` because the animation
// does not start at all when the list is hidden or motion is turned off
// mid-flight, and the class would then stay to play later.
const SWITCH_MOTION_MS = 320;
let switchTimer: ReturnType<typeof setTimeout> | null = null;

const finishSwitchMotion = () => {
  // `feed-switch-done` keeps the plain entrance from replaying on the element
  // the switch just used.
  switchMotion.value = 'feed-switch-done';
};

// Rows can also disappear after the switch settled (a poll emptying the feed),
// which drops the element that would have ended the animation.
watch(
  () => props.headlines.length === 0,
  (empty) => {
    if (empty) switchMotion.value = '';
  }
);

watch(
  () => props.feedSwitchSeq ?? 0,
  () => {
    pendingSwitch = props.feedSwitchDirection ?? 0;
    // While the feed is loading the loading watcher below plays the motion once
    // the rows arrive; a feed that is already cached never loads.
    if (!pendingSwitch || props.loading) return;
    settleSwitch();
  },
  { flush: 'post' }
);

watch(
  () => props.loading,
  (loading) => {
    if (loading) {
      // The rows are about to be replaced, which remounts the content and
      // would otherwise replay the previous switch's animation.
      switchMotion.value = '';
      return;
    }
    settleSwitch();
  }
);

onUnmounted(() => {
  if (switchTimer) clearTimeout(switchTimer);
  switchTimer = null;
});

const { pullDistance, refreshing, nextUnreadPull, stopRefreshing } = usePullAndSwipe(listRef, {
  onRefresh: () => emit('pull-refresh'),
  onSwipeRead: (articleId) => {
    swipedIds.value = new Set([...swipedIds.value, articleId]);
    const headline = props.headlines.find(item => item.id === articleId);
    if (headline) emit('action', headline, 'mark_read');
  },
  nextUnreadReady,
  nextUnreadViewKey: () => props.viewKey,
  onNextUnread: () => {
    // The view is about to change; hold the new list at the top until the
    // gesture's momentum decays.
    pinAfterViewChange = true;
    emit('next-unread');
  },
});

/**
 * The pill stays clickable everywhere; this only governs how it looks while the
 * list scrolls. It fades in as the end of the list comes into reach and its
 * label dissolves while the opening swipe commits, so the offer appears with the
 * list instead of sitting at full strength from the first render.
 */

/** 0..1 how close the end affordance sits to the fold. */
const endApproach = ref(1);
let approachFrame: number | null = null;

const measureEndApproach = () => {
  const container = listRef.value;
  const pill = container?.querySelector<HTMLElement>('.headlines-end-next-unread');
  if (!container || !pill) {
    endApproach.value = 0;
    return;
  }
  endApproach.value = approachProgress(
    pill.getBoundingClientRect().top - container.getBoundingClientRect().bottom
  );
};

const scheduleEndApproach = () => {
  if (approachFrame !== null) return;
  // Test environments mount without a frame loop; measure inline there.
  if (typeof requestAnimationFrame === 'undefined') {
    measureEndApproach();
    return;
  }
  approachFrame = requestAnimationFrame(() => {
    approachFrame = null;
    measureEndApproach();
  });
};

/** Drives the end affordance while an upward swipe is armed. */
const nextUnreadStyle = computed(() => {
  const label = labelSwap(nextUnreadPull.value);
  return {
    '--next-unread-pull': String(Math.min(1, nextUnreadPull.value)),
    '--next-unread-rest-opacity': String(label.rest),
    '--next-unread-swipe-opacity': String(label.swipe),
    '--next-unread-approach': String(endApproach.value),
  };
});

useLongPressContextMenu(listRef);

watch(
  () => props.loading,
  (loading) => {
    if (loading) {
      swipedIds.value = new Set();
    } else {
      stopRefreshing();
      scheduleEndApproach();
    }
  }
);

// A background refresh never flips `loading`, so the pull gesture needs its own
// completion signal; otherwise the spinner runs until the 15s safety timer.
watch(
  () => props.refreshing,
  (busy) => {
    if (!busy) stopRefreshing();
  }
);

// An explicit pull-to-refresh may bring back rows the user swiped away.
watch(
  () => props.refreshToken,
  () => {
    swipedIds.value = new Set();
  }
);

const toggleGridSpan = (id: number) => {
  const next = new Set(gridSpanIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  gridSpanIds.value = next;
};

defineExpose({ toggleGridSpan });

/** The feed pill opens the feed site; fall back to selecting the feed. */
const onFeedPillClick = (event: MouseEvent, headline: Headline) => {
  event.stopPropagation();
  if (!props.feedSiteUrl) {
    event.preventDefault();
    emit('action', headline, 'open_feed');
  }
};

/** Clicking the inline body/image opens the original article, not the row. */
const onContentClick = (event: MouseEvent, headline: Headline) => {
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    target.closest('a, button, summary, video, audio, iframe, input, select, textarea, label, details, [contenteditable="true"]')
  ) {
    event.stopPropagation();
    return;
  }
  if (window.getSelection()?.toString()) return;
  event.stopPropagation();

  const pluginClick = pluginHeadlinesClick();
  if (pluginClick) {
    if (pluginClick(event, headline.id, true) !== true) return;
  }

  openOriginal(headline);
};

/** In combined mode, only the active row is expanded unless CDM_EXPANDED is on. */
const isExpanded = (headline: Headline): boolean => {
  return Boolean(props.combined) && (Boolean(props.cdmExpanded) || headline.id === props.activeId);
};

/** True when the inline article body already renders images. */
const contentHasImage = (headline: Headline): boolean => contentHasAnyImage(headline.content);

/** Whether the reader's settings disable media entirely. */
const mediaDisabled = (headline: Headline): boolean => articleMediaDisabled(headline);

/** YouTube ids for a headline's video enclosures, without duplicates. */
const headlineYoutubeEmbeds = (headline: Headline): string[] => youtubeEnclosureIds(headline);

/** Poster thumbnail for a YouTube video id. */
const youtubePosterUrl = (videoId: string): string =>
  `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

// Videos are click-to-play so a combined row shows the thumbnail instead of a
// black iframe until the reader asks for the player.
const playingEmbeds = ref(new Set<string>());
const embedKey = (headline: Headline, videoId: string): string => `${headline.id}:${videoId}`;
const isEmbedPlaying = (headline: Headline, videoId: string): boolean =>
  playingEmbeds.value.has(embedKey(headline, videoId));
const playEmbed = (headline: Headline, videoId: string): void => {
  playingEmbeds.value.add(embedKey(headline, videoId));
};

// Reopening a collapsed row should show the poster again, not autoplay the
// video that was running before the row unmounted.
watch(
  () => props.activeId,
  (id, previous) => {
    if (props.cdmExpanded || previous === null || previous === undefined) return;
    const prefix = `${previous}:`;
    for (const key of playingEmbeds.value) {
      if (key.startsWith(prefix)) playingEmbeds.value.delete(key);
    }
  }
);

// Drop playback state for rows that are no longer loaded so the set does not
// grow across feed switches.
/** Set while a replaced page of rows, not a keypress, explains a cursor change. */
let rowsReplaced = false;

watch(
  () => props.headlines,
  (headlines) => {
    const ids = new Set(headlines.map(headline => headline.id));
    for (const key of playingEmbeds.value) {
      const id = Number.parseInt(key, 10);
      if (!ids.has(id)) playingEmbeds.value.delete(key);
    }
    // A refresh moves the cursor to the first row when the old one disappears;
    // scrolling there would throw away the reader's position.
    rowsReplaced = true;
    void nextTick(() => {
      rowsReplaced = false;
    });
  }
);

// Leaving combined mode unmounts every inline body; drop the playback state so
// switching back does not autoplay a video without another click.
watch(
  () => props.combined,
  (combined) => {
    if (!combined) playingEmbeds.value.clear();
  }
);

/** True when the preview thumbnail belongs to a video already embedded. */
const previewIsEmbeddedVideo = (headline: Headline): boolean => {
  const preview = headline.image_preview;
  if (!preview) return false;

  const id = youtubeVideoId(preview);
  return id !== null && contentHasYoutubeIframe(headline.content, id);
};

/** Show one thumbnail per row: the preview when collapsed, or when the body
 * does not already include it. An inline YouTube player replaces its poster. */
const showImagePreview = (headline: Headline): boolean =>
  Boolean(headline.image_preview) &&
  !mediaDisabled(headline) &&
  !(isExpanded(headline) && headlineYoutubeEmbeds(headline).length > 0) &&
  !(isExpanded(headline) && previewIsEmbeddedVideo(headline)) &&
  (!isExpanded(headline) || !contentHasImage(headline));

// Legacy Article.cdmMoveToId(): when a collapsed row expands, scroll it to the
// top if it does not already fit in the viewport.
watch(
  () => props.activeId,
  async (id) => {
    if (!id || !props.combined || props.cdmExpanded) return;
    const legacyHeadlines = (window as unknown as { Headlines?: { default_move_on_expand?: boolean } }).Headlines;
    if (legacyHeadlines?.default_move_on_expand === false) return;
    await nextTick();
    const container = listRef.value;
    const row = container?.querySelector<HTMLElement>(`[data-headline-id="${id}"]`);
    if (!container || !row) return;
    const containerRect = container.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    if (rowRect.top < containerRect.top || rowRect.bottom > containerRect.bottom) {
      container.scrollTop += rowRect.top - containerRect.top;
    }
  }
);

/**
 * Keep the row under the keyboard cursor on screen.
 *
 * Combined mode expands the row in place and scrolls to its top; beside a
 * reading pane the row only has to stay visible, and moving the list with the
 * cursor is what makes holding an arrow key feel immediate.
 */
watch(
  () => props.activeId,
  async (id) => {
    if (!id || props.combined || rowsReplaced) return;
    await nextTick();
    const container = listRef.value;
    const row = container?.querySelector<HTMLElement>(`[data-headline-id="${id}"]`);
    if (!container || !row) return;
    const containerRect = container.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const offset = rowScrollOffset({
      containerTop: containerRect.top,
      containerHeight: containerRect.height,
      rowTop: rowRect.top,
      rowHeight: rowRect.height,
    });
    if (offset !== null) container.scrollTop += offset;
  }
);

// Legacy HOOK_ARTICLE_EXPANDED / HOOK_ARTICLE_COLLAPSED. Upstream declares both
// but never fires them; with the Vue client in charge, an inline row opening or
// closing reports itself (the row element, or null when it is not rendered).
watch(
  () => props.activeId,
  (id, previousId) => {
    if (!props.combined || props.cdmExpanded) return;
    const rowFor = (value?: number | null): HTMLElement | null =>
      value
        ? (listRef.value?.querySelector<HTMLElement>(`[data-headline-id="${value}"]`) ?? null)
        : null;
    if (previousId) runPluginHook(HOOKS.ARTICLE_COLLAPSED, rowFor(previousId));
    if (id) runPluginHook(HOOKS.ARTICLE_EXPANDED, rowFor(id));
  }
);

/** Clicking a row selects it; App marks it read and moves the cursor. */
const selectHeadline = (headline: Headline) => {
  emit('select', headline);
};

/** Legacy plugin override installed by hl_legacy/article_headline_toggle. */
const pluginHeadlinesClick = (): ((event: MouseEvent, id: number, inBody?: boolean) => unknown) | null => {
  const click = (window as unknown as {
    Headlines?: { click?: ((event: MouseEvent, id: number, inBody?: boolean) => unknown) & { __vueDefault?: boolean } };
  }).Headlines?.click;

  return typeof click === 'function' && !click.__vueDefault && !click.__vueStub ? click : null;
};

const onRowClick = (event: MouseEvent, headline: Headline) => {
  const pluginClick = pluginHeadlinesClick();
  if (pluginClick) {
    pluginClick(event, headline.id, false);
    return;
  }
  selectHeadline(headline);
};

/**
 * A title click opens the article the first time. Clicking the title of an
 * already expanded/selected article opens the original page instead, so the
 * link never becomes a dead click in combined mode.
 */
const onTitleClick = (event: MouseEvent, headline: Headline) => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) {
    return;
  }

  const pluginClick = pluginHeadlinesClick();
  if (pluginClick) {
    if (pluginClick(event, headline.id, false) !== true) event.preventDefault();
    return;
  }

  event.preventDefault();

  if (isExpanded(headline) || (!props.combined && headline.id === props.selectedId)) {
    openOriginal(headline);
    return;
  }

  selectHeadline(headline);
};

const openOriginal = (headline: Headline) => {
  window.open(headline.link, '_blank', 'noopener,noreferrer');
};

// Feeds/view returns pre-localised date strings ("14:05", "Mar 03, 9:12",
// "Never"), not Unix timestamps, so they are rendered as-is.
const formatDate = (updated: string): string => updated;

// Combined mode renders article HTML inline; sanitize it client-side, matching
// ArticleView (content is also sanitized server-side).
const sanitize = sanitizeArticleHtml;
const sanitizeContent = (headline: Headline): string =>
  sanitize(stripDuplicateTitleHtml(headline.content, headline.title), mediaDisabled(headline));
const sanitizePreview = (headline: Headline): string => {
  const source = headline.excerpt;
  const stripped = /<[a-z][^>]*>/i.test(source)
    ? stripDuplicateTitleHtml(source, headline.title)
    : stripDuplicateTitleFromText(source, headline.title);
  return sanitize(stripped, mediaDisabled(headline));
};
</script>

<style scoped>
/* stylelint-disable selector-pseudo-class-no-unknown -- Vue scoped :deep */
.headlines-list {
  height: 100%;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  background: rgb(var(--v-theme-surface));
}

/* Pull-to-refresh badge (phone layout only). */
.pull-refresh {
  position: fixed;
  top: 56px;
  left: 50%;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: 1px solid rgba(var(--v-theme-on-background), 0.15);
  border-radius: 50%;
  background: rgb(var(--v-theme-surface));
  box-shadow: 0 1px 6px rgba(0, 0, 0, 0.3);
  color: rgb(var(--v-theme-primary));
  pointer-events: none;
  transition: opacity 0.15s ease;
}

.pull-refresh.ready {
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
}

.pull-refresh.spinning {
  color: rgb(var(--v-theme-primary));
}

/* Swipe-to-read: the row follows the finger and the affordance rides in. */
.headlines-list-content > .v-list-item.swiping {
  position: relative;
  overflow: hidden;
}

.headlines-list-content > .v-list-item.swipe-anim {
  transition: transform 0.2s ease, height 0.2s ease, opacity 0.2s ease,
    margin 0.2s ease, padding 0.2s ease;
}

.headlines-loading,
.headlines-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 200px;
  gap: var(--ttrss-space-4, 1rem);
  color: rgba(var(--v-theme-on-background), 0.66);
  font-size: var(--ttrss-text-sm, 0.8125rem);
}

.headlines-empty .headlines-empty-action {
  color: rgb(var(--v-theme-on-background));
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.headlines-list-content {
  /* Measure the list, not the viewport: in wide-screen mode the article pane
     takes half the width, so a row can be far narrower than the window. */
  container-type: inline-size;
  background: transparent;
  padding: 0;
}

@media (prefers-reduced-motion: no-preference) {
  .headlines-list-content {
    animation: headlines-in 220ms ease backwards;
  }

  @keyframes headlines-in {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
  }

  /* A feed switch reads as movement through the account, not a redraw: the new
     feed arrives from the side it was reached from. The rows are the only thing
     that move; the scroll offset stays a hard cut so a swipe's momentum cannot
     drag the destination down (see pinScrollToTop). */
  .headlines-list-content.feed-switch-next {
    animation: feed-switch-next var(--ttrss-motion-slow, 240ms)
      var(--ttrss-ease-emphasized, cubic-bezier(0.2, 0.8, 0.2, 1)) backwards;
  }

  @keyframes feed-switch-next {
    from {
      opacity: 0;
      transform: translateY(14px);
    }
  }

  .headlines-list-content.feed-switch-prev {
    animation: feed-switch-prev var(--ttrss-motion-slow, 240ms)
      var(--ttrss-ease-emphasized, cubic-bezier(0.2, 0.8, 0.2, 1)) backwards;
  }

  .headlines-list-content.feed-switch-done {
    animation: none;
  }

  @keyframes feed-switch-prev {
    from {
      opacity: 0;
      transform: translateY(-14px);
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  .headlines-list-content,
  .headlines-list-content.feed-switch-next,
  .headlines-list-content.feed-switch-prev {
    animation: none;
  }
}

/* Rows mirror the legacy .hl / .cdm header: compact, separated by rules, not
   cards. A list row stacks three lines: the feed, its controls and the date;
   the headline, up to three lines; then the labels. The legacy row put all of
   it on one line, which left a long headline with an ellipsis after twenty
   characters. */
/* `:not(.cdm)`: a combined row is also a `.v-list-item`, and it lays out its
   own `.header` grid instead of this one. */
#content-wrap#content-wrap .headlines-list-content > .v-list-item:not(.cdm) {
  display: grid;
  /* A theme can also put the rows into a grid of its own shape
     (`data-enable-grid`, `data-is-wide-screen`), so the template above only
     holds if it outranks that too. */
  grid-template-areas:
    "left feed updated right"
    "title title title title"
    "tags tags tags tags" !important;
  grid-template-columns: auto minmax(0, 1fr) auto auto !important;
  grid-template-rows: auto auto auto !important;
  align-items: center;
  row-gap: 2px;
  min-height: 32px;
  margin: 0;
  padding: 4px var(--ttrss-space-2, 8px);
  border: 0;
  border-bottom: 1px solid rgba(var(--v-theme-on-background), 0.09);
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  cursor: pointer;
}

.headlines-list-content > .v-list-item:hover {
  background: rgba(var(--v-theme-on-background), 0.035);
}

.headlines-list-content > .v-list-item.Unread {
  background: rgb(var(--v-theme-surface));
}

.headlines-list-content > .v-list-item.headline-active {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-success));
}

/* Combined rows keep the legacy .cdm/.header shape: the row itself is a
   block, and the controls sit in a single-row header grid. */
.headlines-list-content > .cdm {
  display: block;
  padding: 0;
}

/* A pinned CDM header has to sit exactly at the top of the list in every theme.
   The themes were written for the legacy layout, where #headlines-frame began at
   the viewport top: Feedly pushes every row down by a headline height and pulls
   its expanded header up by the same amount, and the grid cards lift theirs by
   8px. The Vue list already starts below the app header, so those offsets left
   the header short of the list top - a gap above it that the article kept
   scrolling through. */
#content-wrap#content-wrap .headlines-list-content > .cdm > .header {
  top: 0 !important;
  display: grid;
  grid-template-areas: "left title feed updated right" !important;
  grid-template-columns: auto minmax(0, 1fr) auto auto auto !important;
  align-items: center;
  min-height: 32px;
  padding: 1px 8px;
}

/* The Feedly theme places these cells for its own one-line row - the controls
   in `actions`, the action cluster in `icon`, the fourth child in `updated` -
   so in the Vue templates above those cells have no area and get auto-placed
   into extra implicit rows. Restate the areas the templates use, at the theme's
   specificity, and drop the 43px per-cell floor it also sets. */
#content-wrap#content-wrap .headlines-list-content > .hl > *,
#content-wrap#content-wrap .headlines-list-content > .cdm > .header > * {
  min-height: 0;
  padding-block: 0;
}

#content-wrap#content-wrap .headlines-list-content > .hl > .hl-left,
#content-wrap#content-wrap .headlines-list-content > .cdm > .header > .hl-left {
  grid-area: left;
  flex-direction: row;
}

#content-wrap#content-wrap .headlines-list-content > .hl > .hl-title,
#content-wrap#content-wrap .headlines-list-content > .cdm > .header > .hl-title {
  grid-area: title;
}

#content-wrap#content-wrap .headlines-list-content > .hl > .hl-tags,
#content-wrap#content-wrap .headlines-list-content > .cdm > .header > .hl-tags {
  grid-area: tags;
}

#content-wrap#content-wrap .headlines-list-content > .hl > .hl-feed,
#content-wrap#content-wrap .headlines-list-content > .cdm > .header > .hl-feed {
  grid-area: feed;
}

#content-wrap#content-wrap .headlines-list-content > .hl > .updated-wrap,
#content-wrap#content-wrap .headlines-list-content > .cdm > .header > .updated-wrap {
  grid-area: updated;
}

#content-wrap#content-wrap .headlines-list-content > .hl > .hl-right,
#content-wrap#content-wrap .headlines-list-content > .cdm > .header > .hl-right {
  grid-area: right;
}

/* Only the title track flexes, so once the fixed columns (controls, feed pill,
   date, actions) fill the row the headline is the first thing squeezed out: it
   collapses to zero while the rest of the row still looks fine. Stack the row
   instead, the shape the phone layout already uses.

   This has to come after both row templates above: it matches them at equal
   specificity, so declaration order decides. */
@container (max-width: 560px) {
  #content-wrap#content-wrap .headlines-list-content > .v-list-item,
  #content-wrap#content-wrap .headlines-list-content > .cdm > .header {
    grid-template-areas:
      'left updated updated updated'
      'feed feed feed feed'
      'title title title title'
      'tags tags tags tags' !important;
    grid-template-columns: auto minmax(0, 1fr) auto auto !important;
    grid-template-rows: auto auto auto auto !important;
  }

  /* The action cluster does not fit beside the feed pill and date, so the
     narrow template has no `right` area for it - the phone layout drops it for
     the same reason. Without this it is auto-placed into an implicit row. */
  .headlines-list-content > .v-list-item > .right,
  .headlines-list-content > .cdm > .header > .right {
    display: none;
  }
}

/* An open row's header sticks while the article underneath scrolls (see the
   sticky observers below), so it has to paint an opaque surface: neither the
   theme nor the core sets one, which let the article text scroll straight
   through the header. Painting it for the whole expanded row, not only once
   data-is-stuck arrives, also covers the frame where CSS has already pinned the
   header but the observer has not run yet. Collapsed rows are untouched - they
   keep the theme's own row background, which is where Feedly paints the unread
   and selected colours. */
.headlines-list-content > .cdm.expanded > .header {
  /* The feedly theme hard-codes `background: #ffffffe6 !important` for the
     stuck state, which is a near-white band over the sepia and night palettes.
     A themed colour has to outrank it, so this one is important as well. */
  background: rgb(var(--v-theme-surface)) !important;
  z-index: 3;
}

/* The theme applies `word-break: break-all` and automatic hyphenation to the
   row text, which splits words like "distrib-uted" in a headline. Only break
   inside a word when the word genuinely does not fit. */
.headlines-list-content > .cdm .hl-title-link,
.headlines-list-content > .cdm .headline-author,
.headlines-list-content > .cdm .hl-tags {
  word-break: normal;
  overflow-wrap: break-word;
  hyphens: none;
}

/* The title line holds the title and author. */
.headlines-list-content > .cdm .hl-title {
  flex-wrap: wrap;
}

.updated-wrap {
  grid-area: updated;
}

.hl-content {
  display: flex;
  flex: 1 1 auto;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
  overflow: hidden;
}

.hl-feed a {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 0;
  padding: 1px 6px;
  overflow: hidden;
  border-radius: 4px;
  /* Fallback for feeds without a backend tint; inline feed_bg_color wins. */
  background-color: rgba(var(--v-theme-on-background), 0.06);
  color: inherit;
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hl-feed .icon-feed {
  flex: 0 0 auto;
}

.hl-feed a:hover {
  text-decoration: underline;
}

/* The pill paints the icon against its own tinted background, so it needs
   rounded corners of its own and a little air before the feed name. */
.feed-icon {
  flex: 0 0 auto;
  border-radius: 3px;
  object-fit: contain;
  vertical-align: middle;
}

.icon-feed {
  display: inline-flex;
  align-items: center;
  margin-right: 4px;
  cursor: pointer;
}

.hl-left {
  grid-area: left;
  display: flex;
  align-items: center;
  gap: 1px;
}

.hl-left :deep(.v-selection-control) {
  min-height: 20px;
}

.hl-left :deep(.v-checkbox .v-icon) {
  font-size: 18px;
}

.hl-left :deep(.v-input__details) {
  display: none;
}

.hl-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px;
  border: 0;
  background: transparent;
  color: rgba(var(--v-theme-on-background), 0.45);
  cursor: pointer;
  opacity: 0.45;
  transition: opacity 0.12s ease;
}

.v-list-item:hover .hl-icon,
.hl-icon.active,
.hl-icon:focus-visible {
  opacity: 1;
}

.hl-icon.active {
  color: rgb(var(--v-theme-primary));
}

/* The collapse control is an action, not a hover-revealed row ornament. */
.hl-icon.hl-close {
  border-radius: var(--ttrss-radius-sm, 4px);
  color: rgb(var(--v-theme-primary));
  opacity: 1;
}

.hl-icon.hl-close:hover,
.hl-icon.hl-close:focus-visible {
  background: rgba(var(--v-theme-primary), 0.1);
}

/* The desktop row has readability in the right-hand cluster; the phone hides
   that cluster, so the action moves into the left one. */
.hl-icon.mobile-readability {
  display: none;
}

.hl-title {
  grid-area: title;
  display: flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
  /* The compact themes set width: 0 for the flex layout, which collapses this
     grid item to nothing. Let the title track size it instead. */
  width: auto !important;
  overflow: hidden;
  white-space: nowrap;
  /* Some local plugins (card_view) hide .titleWrap and render the title inside
     .content-inner instead. Keep the Vue title visible even when that CSS is
     loaded. */
  opacity: 1 !important;
  visibility: visible !important;
  font-size: var(--ttrss-text-base, 0.9375rem);
  line-height: 1.4;
}

.hl-title-link {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  color: rgb(var(--v-theme-on-background));
  font-weight: 600;
  text-decoration: none;
  text-overflow: ellipsis;
}

.hl-title-link:hover {
  text-decoration: underline;
}

/* The headline gets the full row width on its own line, up to three lines, in
   the list as well as in a collapsed card, instead of squeezing past the feed
   pill, the date and the controls.

   The card rule tests `.expanded`, not `.active`: with CDM_EXPANDED every row
   is expanded while only one carries `.active`, and an expanded card keeps its
   one-line sticky header. Both selectors match the theme's
   `#content-wrap#content-wrap` specificity. */
#content-wrap#content-wrap #headlines-frame
  .headlines-list-content > .v-list-item.hl > .hl-title {
  display: block !important;
  min-width: 0 !important;
  max-width: 100% !important;
  overflow: hidden !important;
  white-space: normal !important;
}

#content-wrap#content-wrap #headlines-frame
  .headlines-list-content > .v-list-item.hl > .hl-title .hl-content {
  display: block !important;
  white-space: normal !important;
}

#content-wrap#content-wrap #headlines-frame
  .headlines-list-content > .v-list-item.hl > .hl-title .hl-title-link {
  display: -webkit-box !important;
  overflow: hidden !important;
  white-space: normal !important;
  overflow-wrap: break-word !important;
  /* Three lines, then an ellipsis: enough for a long headline and still a
     predictable row height. */
  -webkit-box-orient: vertical !important;
  -webkit-line-clamp: 3 !important;
  /* The focus ring would be clipped by the clamp box. */
  outline-offset: -2px !important;
}

#content-wrap#content-wrap #headlines-frame.card-view-vue
  .headlines-list-content > .cdm:not(.expanded) > .header > .hl-title,
#content-wrap#content-wrap #headlines-frame.card-view-vue
  .headlines-list-content > .cdm:not(.expanded) > .header > .titleWrap {
  display: flex !important;
  flex-wrap: wrap !important;
  align-items: baseline !important;
  max-width: 100% !important;
  /* Anything wider than the title track (a long excerpt, the debug IDs) is
     clipped here instead of running over the feed pill and the date. */
  overflow: hidden !important;
  white-space: normal !important;
}

#content-wrap#content-wrap #headlines-frame.card-view-vue
  .headlines-list-content > .cdm:not(.expanded) > .header .hl-title-link {
  /* Not `flex-grow: 1`: a short headline must not stretch across the row, or a
     click on the blank space beside it opens the article instead of selecting
     the row. Shrinking is enough for a long one to use the full track. */
  flex: 0 1 auto !important;
  min-width: 0 !important;
  overflow: visible !important;
  white-space: normal !important;
  text-overflow: clip !important;
  overflow-wrap: break-word !important;
  /* Feedly clamps `.cdm .title` to three lines with -webkit-box; unset it or a
     long headline stops at line three however much room there is. */
  display: block !important;
  -webkit-line-clamp: unset !important;
  -webkit-box-orient: initial !important;
  /* The wrapper clips, so keep the focus ring inside the link's box (the phone
     layout draws it 2px outside, where it would be cut off). The padding gives
     the ring its 2px inside without covering the first or last letter; a
     negative margin would push the box out and lose the leading edge. */
  outline-offset: -2px !important;
  padding: 0 2px !important;
}

/* The excerpt keeps its single clipped line and its share of the row (the base
   rule's `flex: 1 1 0` and `min-width: 10ch` stay). */
#content-wrap#content-wrap #headlines-frame .headlines-list-content > .v-list-item.hl > .hl-title .headline-preview,
#content-wrap#content-wrap #headlines-frame.card-view-vue
  .headlines-list-content > .cdm:not(.expanded) > .header .hl-title .headline-preview {
  overflow: hidden !important;
  white-space: nowrap !important;
  text-overflow: ellipsis !important;
}

/* A wrapped card header puts the byline and the excerpt on the line below the
   headline when they do not fit beside it. */
#content-wrap#content-wrap #headlines-frame.card-view-vue
  .headlines-list-content > .cdm:not(.expanded) > .header > .hl-title .hl-content {
  flex-wrap: wrap !important;
}

/* The byline may shrink so its own ellipsis draws (a `flex: 0 0 auto` box is
   as wide as its text, so the container clipped it with no ellipsis). */
#content-wrap#content-wrap #headlines-frame .headlines-list-content > .v-list-item.hl > .hl-title .headline-author {
  overflow: hidden !important;
  text-overflow: ellipsis !important;
}

#content-wrap#content-wrap #headlines-frame.card-view-vue
  .headlines-list-content > .cdm:not(.expanded) > .header .hl-title .headline-author {
  flex: 0 1 auto !important;
  min-width: 0 !important;
  overflow: hidden !important;
  white-space: nowrap !important;
  text-overflow: ellipsis !important;
}

/* The legacy theme styles `.hl div.title a` directly; this selector has
   enough specificity to keep read rows visibly muted. */
.headlines-list-content .hl-title .hl-title-link {
  color: rgb(var(--v-theme-on-background));
}

.headlines-list-content .headline-read .hl-title .hl-title-link {
  color: rgba(var(--v-theme-on-background), 0.62);
  font-weight: 400;
}

.headlines-list-content > .v-list-item.headline-read {
  background: rgba(var(--v-theme-on-background), 0.035);
}

.unread-dot {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  margin: 0 2px;
  border-radius: 50%;
  background: rgb(var(--v-theme-primary));
}

.headline-author {
  flex: 0 0 auto;
  color: rgba(var(--v-theme-on-background), 0.66);
  font-size: var(--ttrss-text-sm, 0.8125rem);
  font-weight: 400;
}

.feed-title {
  display: flex;
  align-items: center;
  gap: var(--ttrss-space-2, 8px);
  padding: var(--ttrss-space-3, 12px) var(--ttrss-space-2, 8px) var(--ttrss-space-1, 4px);
  color: rgba(var(--v-theme-on-background), 0.66);
  font-size: var(--ttrss-text-2xs, 0.6875rem);
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}

.feed-title .catchup {
  color: rgb(var(--v-theme-primary));
  opacity: 0.7;
}

.feed-title .catchup:hover {
  opacity: 1;
}

.hl-debug {
  color: rgba(var(--v-theme-on-background), 0.35);
  font-family: monospace;
  font-size: 0.6875rem;
  font-weight: 400;
}

.hl-tags {
  grid-area: tags;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--ttrss-space-1, 4px);
  min-width: 0;
  padding: 0 0 2px;
  color: rgba(var(--v-theme-on-background), 0.66);
  font-size: var(--ttrss-text-xs, 0.75rem);
}

/* Labels own the last line of a list row, so a long one truncates there
   instead of pushing the headline or the controls out of the row. */
.headlines-list-content > .v-list-item.hl > .hl-tags {
  padding: 0;
  overflow: hidden;
}

.headline-preview {
  flex: 1 1 0;
  /* The title link keeps its content width, so without a floor the preview
     collapses to a few pixels on long titles. */
  min-width: 10ch;
  overflow: hidden;
  color: rgba(var(--v-theme-on-background), 0.68);
  font-size: var(--ttrss-text-sm, 0.8125rem);
  font-weight: 400;
  text-overflow: ellipsis;
}

.headline-preview :deep(img) {
  display: none;
}

.hl-feed {
  grid-area: feed;
  justify-self: start;
  max-width: 100%;
  min-width: 0;
  margin: 0 4px;
  padding: 0 6px;
  overflow: hidden;
  border: 0;
  border-radius: 99px;
  color: rgb(var(--v-theme-on-background));
  font-size: 0.75rem;
  line-height: 1.35;
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The Feedly theme caps the combined header's feed pill at 25% width and the
   small font size, which truncates longer feed names. Match its specificity so
   the name has room; the cap stays at the width of the pill's own grid track,
   or a long name would spill out of it. */
.headlines-list-content > .cdm > .header > .feed.hl-feed,
.headlines-list-content > .v-list-item > .feed.hl-feed {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  color: rgba(var(--v-theme-on-background), 0.82);
  font-size: 0.8125rem;
}

/* The theme reserves 26px for an absolutely positioned icon; the Vue pill puts
   the icon inside the link, so that offset only wastes space. */
.headlines-list-content .hl-feed a {
  min-width: 0;
  max-width: 100% !important;
  margin-left: 0 !important;
  overflow: hidden;
  text-overflow: ellipsis;
}

.headlines-list-content .hl-feed a > span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
}

.hl-updated {
  grid-area: updated;
  color: rgba(var(--v-theme-on-background), 0.66);
  font-size: var(--ttrss-text-xs, 0.75rem);
  white-space: nowrap;
}

.hl-right {
  grid-area: right;
  display: flex;
  align-items: center;
  gap: 1px;
}

/* Combined mode: the body spans the full row below the header. */
.cdm > .headline-content {
  grid-column: 1 / -1;
  grid-row: 3;
  padding: 8px 8px 14px 42px;
  border-top: 1px solid rgba(var(--v-theme-on-background), 0.09);
}

.cdm-content-inner {
  max-width: var(--ttrss-measure-prose, 68ch);
  font-size: var(--ttrss-text-base, 0.9375rem);
  line-height: var(--ttrss-leading-normal, 1.55);
  white-space: normal;
  word-wrap: break-word;
}

.cdm-content-inner :deep(img) {
  max-width: 100%;
  height: auto;
}

/* Newsletter markup ships images inside width-attributed tables. The image is
   then 98% of the table, not of the column, so it never shrinks with the pane
   and the row overflows. Cap the table and the image follows the column. */
.cdm-content-inner :deep(table) {
  max-width: 100%;
}

.cdm-content-inner :deep(video),
.cdm-content-inner :deep(iframe) {
  max-width: 100%;
}

.cdm-content-inner :deep(.embed-responsive) {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  margin: 8px 0;
}

.cdm-content-inner :deep(.embed-responsive iframe) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
}

.headline-content > .embed-responsive {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  margin: 8px 0;
}

.headline-content > .embed-responsive iframe {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
}

.headline-content > .embed-responsive .youtube-poster {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  background: #000;
  cursor: pointer;
}

.headline-content > .embed-responsive .youtube-poster img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.headline-content > .embed-responsive .youtube-poster:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: -2px;
}

.headline-content > .embed-responsive .youtube-play {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: #fff;
  filter: drop-shadow(0 2px 8px rgba(0, 0, 0, 0.55));
  pointer-events: none;
}

@media (prefers-reduced-motion: no-preference) {
  .headline-content > .embed-responsive .youtube-poster img {
    transition: transform 0.25s ease, opacity 0.25s ease;
  }

  .headline-content > .embed-responsive .youtube-poster:hover img,
  .headline-content > .embed-responsive .youtube-poster:focus-visible img {
    transform: scale(1.03);
    opacity: 0.85;
  }

  .headline-content > .embed-responsive .youtube-play {
    transition: transform 0.2s ease;
  }

  .headline-content > .embed-responsive .youtube-poster:hover .youtube-play {
    transform: scale(1.08);
  }
}

/* A list row is three text lines high, so the thumbnail would only push the
   labels down; the card view keeps it. */
.headlines-list-content > .v-list-item.hl > .headline-image-preview {
  display: none;
}

.headline-image-preview {
  float: right;
  max-width: 200px;
  max-height: 150px;
  width: auto;
  height: auto;
  margin: 8px 10px;
  border-radius: 4px;
  object-fit: cover;
  cursor: pointer;
  transition: transform 180ms ease;
}

@media (hover: hover) {
  .headline-image-preview:hover {
    transform: scale(1.02);
  }
}

@media (prefers-reduced-motion: no-preference) {
  .headline-image-preview,
  .cdm-content-inner :deep(img),
  .youtube-poster img {
    animation: headline-image-in 220ms ease backwards;
  }

  @keyframes headline-image-in {
    from {
      opacity: 0;
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  .headline-image-preview,
  .cdm-content-inner :deep(img),
  .youtube-poster img {
    animation: none;
  }

  .headline-image-preview {
    transition: none;
  }

  .headline-image-preview:hover {
    transform: none;
  }
}

/* Cards use a flex column, where floats are ignored. */
.headlines-grid > .v-list-item .headline-image-preview {
  float: none;
  width: 100%;
  max-height: 180px;
  margin: 0 0 8px;
  object-fit: cover;
}

/* stylelint-disable-next-line media-feature-range-notation -- max-width for older Safari */
@media (max-width: 600px) {
  .headline-image-preview {
    float: none;
    display: block;
    max-width: 100%;
    max-height: none;
    margin: 8px 0;
  }
}

.cdm-footer {
  display: flex;
  clear: both;
  align-items: center;
  gap: var(--ttrss-space-1, 4px);
  padding: 2px var(--ttrss-space-2, 8px) var(--ttrss-space-1, 4px);
  color: rgba(var(--v-theme-on-background), 0.66);
  font-size: var(--ttrss-text-xs, 0.75rem);
}

.cdm > .cdm-footer .left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

/* Tags live in the footer, so the list-grid tag area does not apply here. */
.cdm > .cdm-footer .hl-tags {
  grid-area: auto;
  padding: 0;
}

/* The theme hides the feed icon in single-feed views and absolutely positions
   it at the row's edge; keep it visible in the row's control cluster. */
.headlines-list-content .icon-feed {
  position: static !important;
  left: auto !important;
  display: inline-flex !important;
}

.hl-tag {
  color: rgb(var(--v-theme-primary));
}

.headline-label-add,
.headline-comments-link {
  color: rgb(var(--v-theme-primary));
  text-decoration: none;
}

.headline-label-add:hover,
.headline-comments-link:hover {
  text-decoration: underline;
}

/* Grid view: tile the inline articles on wide screens (combined mode only).
   The track floor must not exceed the container, or a phone-sized pane gets a
   520px column and the cards are clipped past the right edge. */
.headlines-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(520px, 100%), 1fr));
  align-items: start;
  gap: 12px;
  padding: 12px;
}

.headlines-grid > .v-list-item {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  border: 1px solid rgba(var(--v-theme-on-background), 0.12);
  border-radius: 4px;
}

.headlines-grid > .v-list-item.grid-span {
  grid-column: 1 / -1;
}

.bulk-bar {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0 8px;
  border-bottom: 1px solid rgba(var(--v-theme-on-background), 0.09);
}

.bulk-count {
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-background), 0.65);
}

.load-more {
  display: flex;
  justify-content: center;
  padding: 16px;
}

/* The end of the list is an affordance, not a full blank screen. */
.headlines-end {
  display: flex;
  align-items: flex-start;
  justify-content: center;
  min-height: clamp(96px, 24vh, 220px);
  padding: var(--ttrss-space-5, 24px) var(--ttrss-space-4, 16px);
  color: rgba(var(--v-theme-on-background), 0.66);
  font-size: var(--ttrss-text-sm, 0.8125rem);
  text-align: center;
}

/* The end affordance is a button, not a line of text: it is the only way out of
   the feed without paging, so it has to read as something you can press. */
.headlines-end-next-unread {
  display: inline-flex;
  align-items: center;
  gap: var(--ttrss-space-1, 4px);
  padding: var(--ttrss-space-2, 8px) var(--ttrss-space-4, 16px);
  border: 1px solid rgba(var(--v-theme-primary), 0.4);
  border-radius: var(--ttrss-radius-pill, 999px);
  background: rgba(var(--v-theme-primary), 0.08);
  color: rgb(var(--v-theme-primary));
  font: inherit;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  /* The end affordance is the target of an upward swipe and the end of the list
     cannot scroll, so it follows the finger to show that lifting it opens the
     next feed instead of scrolling further. The transform is deliberately not
     transitioned: a transition on a value driven by touch position trails the
     finger instead of tracking it. */
  /* At the end of the list the spacer holds the affordance at the top of the
     scroll area, where the sticky header would cover it and swallow the tap.
     Sticking a little below the top keeps the pill fully visible and clickable
     whatever the header measures. */
  position: sticky;
  top: var(--ttrss-space-2, 8px);
  z-index: 1;
  transform: translateY(calc(var(--next-unread-pull, 0) * -6px))
    scale(calc(1 + var(--next-unread-pull, 0) * 0.06));
  /* The offer fades in as the end of the list comes into reach instead of
     sitting at full strength from the first render. */
  opacity: calc(0.15 + 0.85 * var(--next-unread-approach, 1));
  transition: background-color var(--ttrss-motion-fast, 120ms) ease,
    border-color var(--ttrss-motion-fast, 120ms) ease,
    opacity var(--ttrss-motion-fast, 120ms) linear;
}

/* The reveal belongs to the phone layout, where the pill shares the screen with
   the list; a wide window has room for the offer to stay visible. */
@media (min-width: 901px) {
  .headlines-end-next-unread {
    opacity: 1;
  }
}

/* The label names what the next movement does. The two lines share one grid
   cell so the pill keeps its width while they trade places: the resting line
   gives way to the swipe line as the pull commits, instead of both dissolving
   and leaving the pill blank at the moment the gesture works. */
.headlines-end-label {
  display: inline-grid;
}

.headlines-end-label > span {
  grid-area: 1 / 1;
  text-align: center;
}

.headlines-end-label-rest {
  opacity: var(--next-unread-rest-opacity, 1);
}

.headlines-end-label-swipe {
  opacity: var(--next-unread-swipe-opacity, 0);
}

/* Past the commit threshold the pill commits on its own, so the armed state
   reads even where the arrow cannot move. */
.headlines-end-next-unread.armed {
  border-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.2);
}

/* The empty state centres a plain action link; keep the pill there too. */
.headlines-empty .headlines-end-next-unread {
  text-decoration: none;
}

/* The chevron marks the upward swipe on a phone. Desktop has no swipe, so it
   stays out of the way there. */
.headlines-end-arrow {
  display: none;
}

/* With pages still to load the link is a footer under the Load more button, so
   it drops the trailing spacer. The auto-catchup rule below excludes this
   variant for the same reason: a full-viewport spacer between pages is a screen
   of blank space the reader can scroll into. */
.headlines-end--inline {
  min-height: 0;
}

.headlines-end-next-unread:hover,
.headlines-end-next-unread:focus-visible {
  background: rgba(var(--v-theme-primary), 0.16);
  border-color: rgb(var(--v-theme-primary));
  outline: none;
}

.headlines-end-next-unread:focus-visible {
  box-shadow: 0 0 0 2px rgba(var(--v-theme-primary), 0.35);
}

/* Auto-catchup needs a full viewport of trailing space so the final row can
   scroll above the list top and be marked read. The spacer has to fit the
   visible list exactly: counted on top of its own padding it grew past the
   viewport and dragged the end affordance up under the header. */
.headlines-list[data-auto-catchup='true'] .headlines-end:not(.headlines-end--inline) {
  box-sizing: border-box;
  min-height: calc(100vh - var(--app-header-height, 44px));
  min-height: calc(100dvh - var(--app-header-height, 44px));
}

.v-application[class*='v-theme--feedly'] #content-wrap#content-wrap #headlines-frame > :not(.pull-refresh) {
  transform: none !important;
}

/* Icons were translated down inside the padding the expanded header no longer
   needs, to keep the title row centred. */
.v-application[class*='v-theme--feedly'] #content-wrap#content-wrap .headlines-list-content > .cdm > .header[data-is-stuck] :is(.icon-feed, .feed, .updated, .left, .right > *) {
  transform: none !important;
}

/* Feedly pads the expanded header by a headline height, which was there to
   hide that row shift behind the toolbar. Without it the pinned band is one
   row, like every other theme. Scoped to the expanded header so collapsed rows
   and the grid overlay keep the theme's own insets, and to the complement of
   the phone breakpoint so no fractional width falls between the two blocks. */
@media not all and (max-width: 900px) {
  .v-application[class*='v-theme--feedly'] #content-wrap#content-wrap .headlines-list-content > .cdm.expanded > .header {
    padding: 1px 8px !important;
  }

  /* A card-view tile is 340-520px wide, so the one-line header runs out of
     room: the controls, the feed pill and the date take ~350px and the title
     track collapses to a sliver, which reads as the article having no title at
     all. Stack the headline under them, as the phone layout does. */
  #content-wrap#content-wrap #headlines-frame[data-enable-grid='true']
    .headlines-list-content > .cdm > .header {
    grid-template-areas:
      'left feed updated right'
      'title title title title' !important;
    grid-template-columns: auto minmax(0, 1fr) auto auto !important;
    grid-template-rows: auto auto !important;
  }

  /* The feedly theme pins the title of a collapsed card to the first row, which
     would put the headline back on top of the controls. */
  #content-wrap#content-wrap #headlines-frame[data-enable-grid='true']
    .headlines-list-content > .cdm > .header > .titleWrap {
    grid-row-start: 2 !important;
  }
}

/* Phone layout, proportional to the legacy Feedly client: feed and date on
   the first row, the headline across the full width below it. The theme sets
   these columns with id-qualified selectors, so the phone overrides need
   matching specificity and `!important`. */
@media (max-width: 900px) {
  /* The theme gives every header cell a 43px minimum height, which turned the
     phone header into several tall rows and pushed the title far below the
     feed pill. Let the grid rows size to their content. */
  #content-wrap#content-wrap .headlines-list-content > .cdm > .header > *,
  #content-wrap#content-wrap .headlines-list-content > .v-list-item > * {
    min-height: 0 !important;
    padding-block: 0 !important;
  }

  #content-wrap#content-wrap .headlines-list-content > .v-list-item,
  #content-wrap#content-wrap .headlines-list-content > .cdm > .header {
    grid-template-areas:
      'left feed right updated'
      'title title title title'
      'tags tags tags tags' !important;
    grid-template-columns: auto minmax(0, 1fr) auto auto !important;
    grid-template-rows: auto auto auto !important;
    gap: 2px 6px !important;
    min-height: 0 !important;
    padding: 4px 6px !important;
  }

  #content-wrap#content-wrap .headlines-list-content > .cdm > .header > .feed,
  #content-wrap#content-wrap .headlines-list-content > .cdm > .header > .updated,
  #content-wrap#content-wrap .headlines-list-content > .cdm > .header > .updated-wrap,
  #content-wrap#content-wrap .headlines-list-content > .v-list-item > .feed,
  #content-wrap#content-wrap .headlines-list-content > .v-list-item > .updated,
  #content-wrap#content-wrap .headlines-list-content > .v-list-item > .updated-wrap {
    display: inline-flex !important;
    min-width: 0 !important;
  }

  /* Only the open-original action fits beside the feed pill and the date; the
     score, the readability toggle and the feed icon would push the row over the
     screen edge. Scoped to the header so footer plugin buttons and article
     `.right` elements stay visible. */
  #content-wrap#content-wrap .headlines-list-content > .cdm > .header > .right > :not(.hl-open-original),
  #content-wrap#content-wrap .headlines-list-content > .v-list-item > .right > :not(.hl-open-original) {
    display: none !important;
  }

  #content-wrap#content-wrap .headlines-list-content > .cdm > .header > .left,
  #content-wrap#content-wrap .headlines-list-content > .v-list-item > .left {
    grid-area: left !important;
    align-self: center;
  }

  #content-wrap#content-wrap .headlines-list-content > .cdm > .header > .hl-title,
  #content-wrap#content-wrap .headlines-list-content > .cdm > .header > .titleWrap,
  #content-wrap#content-wrap .headlines-list-content > .v-list-item > .hl-title,
  #content-wrap#content-wrap .headlines-list-content > .v-list-item > .titleWrap {
    grid-area: title !important;
    display: flex !important;
    flex-wrap: wrap !important;
    align-items: baseline !important;
    width: auto !important;
    max-width: 100% !important;
    margin: 2px 0 0 !important;
    padding: 0 !important;
    white-space: normal !important;
  }

  #content-wrap#content-wrap .headlines-list-content .hl-title-link {
    flex: 1 1 auto !important;
    white-space: normal !important;
  }

  #content-wrap#content-wrap .headlines-list-content .hl-feed {
    max-width: 100% !important;
    justify-self: start !important;
  }

  /* The Feedly theme indents feed pills by 26px for its legacy icon column.
     The Vue pill already contains the icon, so remove the indent and let it
     use the full row width instead of truncating at 25%. */
  #content-wrap#content-wrap .headlines-list-content .hl-feed a {
    margin-left: 0 !important;
    max-width: 100% !important;
  }

  #content-wrap#content-wrap .headlines-list-content .hl-updated {
    font-size: 0.72rem !important;
  }

  #content-wrap#content-wrap .headlines-list-content .cdm > .headline-content {
    padding: 8px 0 12px !important;
  }

  #content-wrap#content-wrap .headlines-list-content > .cdm {
    margin-bottom: 10px !important;
  }

  .hl-icon {
    opacity: 1;
  }

  .hl-icon.mobile-readability {
    display: inline-flex;
  }

  .bulk-bar {
    overflow-x: auto;
  }

  .bulk-bar .v-btn {
    flex: 0 0 auto;
  }
}

/* Touch devices get larger hit areas without changing the desktop density. */
@media (pointer: coarse) {
  .hl-icon {
    min-width: 36px;
    min-height: 36px;
    opacity: 0.72;
  }

  .hl-left {
    gap: var(--ttrss-space-1, 4px);
  }

  .hl-left :deep(.v-selection-control) {
    min-height: 36px;
  }
}

/* Phones: show the chevron and make it bob, so the end of the list reads as
   "swipe up" rather than only as a button. */
@media (max-width: 900px) {
  .headlines-end-arrow {
    display: inline-flex;
    animation: headlines-end-arrow-bob 1.6s ease-in-out infinite;
  }
}

@keyframes headlines-end-arrow-bob {
  0%,
  100% {
    transform: translateY(2px);
  }

  50% {
    transform: translateY(-3px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .headlines-end-next-unread {
    transition: none;
  }

  .headlines-end-arrow {
    animation: none;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .headlines-end-next-unread.armed .headlines-end-arrow {
    animation: next-unread-armed 900ms var(--ttrss-ease-emphasized, ease-out) infinite;
  }

  @keyframes next-unread-armed {
    0%,
    100% {
      transform: translateY(0);
    }

    50% {
      transform: translateY(-5px);
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  .headlines-end-next-unread {
    transform: none;
    transition: none;
  }

  .headlines-end-next-unread.armed .headlines-end-arrow {
    animation: none;
  }
}
</style>
