<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import type { Article, ArticleAttachment } from '@/types';
import DOMPurify from 'dompurify';
import { useHeadlinesStore } from '@/stores';
import api from '@/api/client';
import { pluginIcon } from '../utils/pluginIcons';
import { contentHasAnyImage, contentHasImage, contentHasYoutubeIframe, sanitizeArticleHtml, stripDuplicateTitleHtml, youtubeVideoId } from '../utils/sanitizeArticle';
import { canInlineMedia as articleCanInlineMedia, mediaDisabled as articleMediaDisabled, youtubeEnclosureIds } from '../utils/articleMedia';
import { createSanitizeCache } from '../utils/sanitizeCache';
import { HOOKS, runPluginHook } from '../utils/pluginHost';
import ShareDialog from './dialogs/ShareDialog.vue';
import ArticleAttachments from './ArticleAttachments.vue';

const props = defineProps<{
  article: Article;
  /** The current feed's site URL, for the feed pill link. */
  feedSiteUrl?: string;
  /** Base URL of public.php, which streams feed icons. */
  iconsUrl?: string;
}>();

const emit = defineEmits<{
  close: [];
  'mark-relative': [articleId: number, above: boolean];
}>();

const headlinesStore = useHeadlinesStore();
const rootEl = ref<HTMLElement | null>(null);
const iconFailed = ref(false);
const pluginDialog = ref<{ title: string; html: string } | null>(null);

/** Feed favicon streamed by public.php; empty when icons are unavailable. */
const feedIconUrl = computed(() =>
  props.iconsUrl ? `${props.iconsUrl}?op=feed_icon&id=${props.article.feed_id}` : ''
);
const showFeedIcon = computed(
  () => props.article.feed_has_icon !== false && feedIconUrl.value !== '' && !iconFailed.value
);

/** af_readability renders its own button; the app provides one consistently. */
const isReadabilityButton = (button: { plugin: string; method: string }): boolean =>
  button.plugin.toLowerCase() === 'af_readability' && button.method === 'embed';

const articlePluginButtons = computed(() =>
  (props.article.pluginButtons ?? []).filter(button => !isReadabilityButton(button))
);

// The reading pane owns the readability toggle (the plugin's own button is
// filtered above so there is only one).
const readabilityBusy = ref(false);
/** Invalidates in-flight readability work when the article changes. */
const readabilityRequest = ref(0);

const toggleReadability = async () => {
  const articleId = props.article.id;
  const request = ++readabilityRequest.value;
  readabilityBusy.value = true;

  try {
    await headlinesStore.toggleFullText(articleId);
  } catch (err) {
    if (request !== readabilityRequest.value) return;
    pluginDialog.value = {
      title: 'Readability',
      html: `<p>${err instanceof Error ? err.message : 'Could not fetch the full article text.'}</p>`,
    };
  } finally {
    if (request === readabilityRequest.value) readabilityBusy.value = false;
  }
};

/**
 * HOOK_ARTICLE_RENDERED receives the rendered `.post` node, as in the Dojo
 * client. The hooks highlight code and size images, which is cosmetic work that
 * would otherwise hold the previous article on screen while the next one is
 * being prepared; letting the pane paint first keeps navigation responsive.
 */
let hookFrame = 0;

const runRenderedHooks = () => {
  window.cancelAnimationFrame(hookFrame);
  hookFrame = window.requestAnimationFrame(() => {
    // The first frame only gets the callback in before the paint, so the hooks
    // wait for the frame after it: the pane is on screen first, and a hook that
    // takes its time cannot delay it.
    hookFrame = window.requestAnimationFrame(() => {
      hookFrame = 0;
      if (rootEl.value) runPluginHook(HOOKS.ARTICLE_RENDERED, rootEl.value);
    });
  });
};

onMounted(runRenderedHooks);
watch(() => props.article?.id, runRenderedHooks);
onUnmounted(() => {
  window.cancelAnimationFrame(hookFrame);
});

// Plugin article buttons run their handler through PluginHandler and render the
// returned HTML fragment in a dialog. Icons are mapped to MDI in pluginIcons.
const pluginBusy = ref(false);
const shareDialogOpen = ref(false);
const shareArticleId = ref(props.article.id);
const zoomOpen = ref(false);

/** Sanitize the plugin's dialog body before rendering it. */
const sanitizedPluginHtml = computed(() =>
  pluginDialog.value ? DOMPurify.sanitize(pluginDialog.value.html) : ''
);

/**
 * A plugin dialog's own Cancel button closes the Vue dialog hosting it. The
 * keydown handler gives the container the keyboard equivalent the a11y rules
 * want; the button itself is already keyboard-activatable.
 */
function onPluginDialogClick(event: Event): void {
  if ((event.target as HTMLElement | null)?.closest('[data-dialog-close]')) {
    event.preventDefault();
    pluginDialog.value = null;
  }
}

/** Dispatch a plugin button implemented in the plugin's own Vue-safe JS. */
function runClientPluginButton(plugin: string, method: string, id: number): boolean {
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

async function runPluginButton(button: { plugin: string; method: string; title: string }): Promise<void> {
  // The share plugin's legacy JS owned its dialog; the Vue app does the same.
  if (button.plugin.toLowerCase() === 'share' && button.method === 'shareArticle') {
    shareArticleId.value = props.article.id;
    shareDialogOpen.value = true;
    return;
  }

  // af_readability's legacy button swapped the body in place; its embed method
  // returns JSON, not an HTML dialog fragment.
  if (button.plugin.toLowerCase() === 'af_readability' && button.method === 'embed') {
    pluginBusy.value = true;
    try {
      await headlinesStore.toggleFullText(props.article.id);
    } catch (err) {
      pluginDialog.value = {
        title: button.title,
        html: `<p>${err instanceof Error ? err.message : 'Could not fetch full text.'}</p>`,
      };
    } finally {
      pluginBusy.value = false;
    }
    return;
  }

  if (runClientPluginButton(button.plugin, button.method, props.article.id)) return;

  pluginBusy.value = true;
  try {
    const response = await api.invokePluginHandler(button.plugin, button.method, {
      id: props.article.id,
    });
    if (response.status === 0) {
      pluginDialog.value = { title: button.title, html: response.content };
    } else {
      pluginDialog.value = {
        title: button.title,
        html: `<p>${response.error ?? 'Plugin handler failed.'}</p>`,
      };
    }
  } finally {
    pluginBusy.value = false;
  }
}
const noteDraft = ref(props.article.note ?? '');
const tagDraft = ref<string[]>([...(props.article.tags ?? [])]);
const tagSuggestions = ref<string[]>([]);
const saving = ref(false);

/** Whether the reader's settings disable media entirely. */
const mediaDisabled = computed(() => articleMediaDisabled(props.article));

/** Whether enclosure media may be rendered inline for this article. */
const canInlineMedia = computed(() => articleCanInlineMedia(props.article));

/** Attachments the backend reports, with duplicate videos/images collapsed. */
const attachments = computed(() => {
  const seenVideos = new Set<string>();
  const seenImages = new Set<string>();
  const result: ArticleAttachment[] = [];

  for (const enc of props.article.enclosures ?? []) {
    const youtubeId = enc.youtube_id || youtubeVideoId(enc.content_url);

    if (youtubeId) {
      if (seenVideos.has(youtubeId)) continue;
      if (canInlineMedia.value && contentHasYoutubeIframe(props.article.content, youtubeId)) continue;
      seenVideos.add(youtubeId);
    } else if (enc.content_type.startsWith('image/')) {
      const key = enc.content_url;
      if (seenImages.has(key)) continue;
      seenImages.add(key);
    }

    result.push({
      ...enc,
      youtubeId,
      isImage: enc.content_type.startsWith('image/'),
      inBody: enc.content_type.startsWith('image/')
        ? contentHasImage(props.article.content, enc.content_url)
        : false,
    });
  }

  return result;
});

/** First YouTube enclosure, used to render a player and suppress its poster. */
const youtubeEnclosureId = computed(() => youtubeEnclosureIds(props.article)[0] ?? null);

/** True when the body already renders images, so a preview would duplicate them. */
const contentHasImages = computed(() => contentHasAnyImage(props.article.content));

/**
 * Article thumbnail. Skip it when the body already shows images, when an image
 * enclosure will render them, or when a YouTube player replaces it.
 */
const articlePreviewImage = computed(() => {
  const preview = props.article.image_preview;
  if (!preview || mediaDisabled.value) return '';
  if (youtubeEnclosureId.value) return '';
  const previewVideoId = youtubeVideoId(preview);
  if (previewVideoId && contentHasYoutubeIframe(props.article.content, previewVideoId)) return '';
  if (contentHasImages.value) return '';
  if (attachments.value.some((enc) => enc.isImage)) return '';
  return preview;
});

// App.vue reuses this component when the selected article changes (no :key),
// so the drafts must follow the new article. Without this, the previous
// article's note or tags stay on screen and would be saved onto the new one.
watch(
  () => props.article.id,
  () => {
    noteDraft.value = props.article.note ?? '';
    tagDraft.value = [...(props.article.tags ?? [])];
    tagSuggestions.value = [];
    readabilityRequest.value += 1;
    readabilityBusy.value = false;
  }
);

const closeArticle = () => {
  emit('close');
};

/** Open the article on its original site. */
const openOriginal = () => {
  window.open(props.article.link, '_blank', 'noopener,noreferrer');
};

/** Print just the article body in a clean window, not the app chrome. */
const printArticle = () => {
  const printWindow = window.open('', '_blank');
  if (!printWindow) return;

  const title = props.article.title.replace(/[<>&]/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[char] ?? char));
  const meta = [props.article.feed_title, props.article.updated_long || props.article.updated]
    .filter(Boolean)
    .join(' · ');

  printWindow.document.write(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title>` +
      '<style>body{font-family:system-ui,sans-serif;line-height:1.55;margin:2rem auto;max-width:46rem;padding:0 1rem;color:#222}' +
      'img{max-width:100%;height:auto}h1{font-size:1.6rem;line-height:1.25}.meta{color:#666;font-size:.875rem;margin-bottom:1.5rem}</style>' +
      `</head><body><h1>${title}</h1><p class="meta">${meta}</p>${sanitizedContent.value}</body></html>`
  );
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
};

/** Clicking the body/image opens the original site, but links and text
 * selections keep their normal behaviour. */
const onBodyClick = (event: Event) => {
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    target.closest('a, button, summary, video, audio, iframe, input, select, textarea, label, details, [contenteditable="true"]')
  ) return;
  if (window.getSelection()?.toString()) return;
  openOriginal();
};

/** Persist the current tag list when the combobox changes. */
const saveTags = async (value: unknown) => {
  const tags = (Array.isArray(value) ? value : []).map((t) => String(t).trim()).filter(Boolean);
  try {
    await headlinesStore.updateTags(props.article.id, tags);
  } catch {
    // Keep the draft as typed; the store logs the failure.
  }
};

/** Fetch autocomplete suggestions as the user types. */
const onTagSearch = async (query: string) => {
  const search = query.trim();
  if (search.length < 1) {
    tagSuggestions.value = [];
    return;
  }
  tagSuggestions.value = await headlinesStore.suggestTags(search);
};

const bumpScore = async (delta: number) => {
  const next = delta === 0 ? 0 : (props.article.score ?? 0) + delta;
  await headlinesStore.setScore(props.article.id, next);
};

const saveNote = async () => {
  if (props.article.note === noteDraft.value) return;
  saving.value = true;
  try {
    await headlinesStore.updateNote(props.article.id, noteDraft.value);
  } finally {
    saving.value = false;
  }
};

// Sanitize HTML content client-side using DOMPurify to prevent XSS
// Note: Content is also sanitized server-side via Sanitizer::sanitize()
// in API.php and Feeds.php, but we add client-side sanitization as
// an additional security layer.
//
// The result is kept per article: walking the list reopens rows that were
// rendered moments ago, and DOMPurify on a long article is the most expensive
// step of the pane.
const sanitizeCache = createSanitizeCache<string>();

const sanitizedContent = computed(() =>
  sanitizeCache.get(props.article.id, props.article.content, props.article.title, mediaDisabled.value, () =>
    sanitizeArticleHtml(
      stripDuplicateTitleHtml(props.article.content, props.article.title),
      mediaDisabled.value
    )
  )
);
</script>

<template>
  <div ref="rootEl" class="article-view post" :data-article-id="article.id">
    <article class="article-content content">
      <header class="article-header header">
        <div class="article-header-inner">
          <!-- On a phone the pane covers the list, so the way out has to name
               itself: an arrow with the word "Articles" instead of a bare X. -->
          <v-btn
            variant="text"
            class="article-close mr-2"
            title="Back to the article list"
            aria-label="Back to the article list"
            @click="closeArticle"
          >
            <v-icon class="article-close-icon">mdi-close</v-icon>
            <v-icon class="article-close-arrow">mdi-arrow-left</v-icon>
            <span class="article-close-label">Articles</span>
          </v-btn>
          <h1 class="title">
            <a :href="article.link" target="_blank" rel="noopener noreferrer">
              {{ article.title }}
            </a>
          </h1>
          <!-- A phone has no room for the icons next to the title, so they move
               into a menu there; the desktop pane keeps them inline. -->
          <div class="article-actions">
            <!-- Plugin article buttons (HOOK_ARTICLE_BUTTON), dispatched
                 through the Vue plugin registry. -->
            <v-btn
              v-for="button in articlePluginButtons"
              :key="`${button.plugin}.${button.method}`"
              class="article-action"
              icon
              variant="text"
              size="small"
              :title="button.title"
              @click="runPluginButton(button)"
            >
              <v-icon>{{ pluginIcon(button.icon) }}</v-icon>
            </v-btn>
            <v-btn
              class="article-action"
              icon="mdi-text-box-outline"
              variant="text"
              size="small"
              title="Toggle full article text (readability)"
              :loading="readabilityBusy"
              @click="toggleReadability"
            />
            <v-btn class="article-action" icon="mdi-magnify-plus-outline" variant="text" size="small" title="Zoom article" @click="zoomOpen = true" />
            <v-btn class="article-action" icon="mdi-printer-outline" variant="text" size="small" title="Print article" @click="printArticle" />
            <v-menu location="bottom end">
              <template #activator="{ props: activatorProps }">
                <v-btn
                  v-bind="activatorProps"
                  class="article-actions-toggle"
                  icon="mdi-dots-vertical"
                  variant="text"
                  size="small"
                  title="Article actions"
                  aria-label="Article actions"
                />
              </template>
              <v-list density="compact">
                <v-list-item
                  v-for="button in articlePluginButtons"
                  :key="`menu-${button.plugin}.${button.method}`"
                  :prepend-icon="pluginIcon(button.icon)"
                  :title="button.title"
                  @click="runPluginButton(button)"
                />
                <v-list-item
                  prepend-icon="mdi-text-box-outline"
                  title="Toggle full article text"
                  @click="toggleReadability"
                />
                <v-list-item prepend-icon="mdi-magnify-plus-outline" title="Zoom article" @click="zoomOpen = true" />
                <v-list-item prepend-icon="mdi-printer-outline" title="Print article" @click="printArticle" />
              </v-list>
            </v-menu>
          </div>
        </div>
        <div class="article-meta row">
          <a
            v-if="feedSiteUrl"
            class="feed"
            :style="{ backgroundColor: article.feed_bg_color || undefined }"
            :href="feedSiteUrl"
            target="_blank"
            rel="noopener noreferrer"
          >
            <img
              v-if="showFeedIcon"
              :src="feedIconUrl"
              class="feed-icon"
              width="16"
              height="16"
              alt=""
              @error="iconFailed = true"
            />
            <v-icon v-else size="14">mdi-rss</v-icon>
            <span>{{ article.feed_title }}</span>
          </a>
          <span v-else class="feed" :style="{ backgroundColor: article.feed_bg_color || undefined }">
            <img
              v-if="showFeedIcon"
              :src="feedIconUrl"
              class="feed-icon"
              width="16"
              height="16"
              alt=""
              @error="iconFailed = true"
            />
            <v-icon v-else size="14">mdi-rss</v-icon>
            <span>{{ article.feed_title }}</span>
          </span>
          <span v-if="article.author" class="author">by {{ article.author }}</span>
          <!-- The legacy header shows the long date here, not the short one. -->
          <time :datetime="article.updated">{{ article.updated_long || article.updated }}</time>
          <!-- Comments link, mirroring the legacy article header. -->
          <a
            v-if="article.comments_count > 0 || article.comments_link"
            class="comments"
            :href="article.comments_link || article.link"
            target="_blank"
            rel="noopener noreferrer"
          >
            ({{ article.comments_count }} {{ article.comments_count === 1 ? 'comment' : 'comments' }})
          </a>
        </div>
      </header>

      <!-- Content is sanitized client-side using DOMPurify for XSS prevention -->
      <div
        v-if="!zoomOpen"
        class="article-body content"
        tabindex="0"
        @click="onBodyClick"
        @keydown.enter="onBodyClick"
      >
        <img
          v-if="articlePreviewImage"
          :src="articlePreviewImage"
          class="article-preview-image"
          alt=""
          loading="lazy"
        />
        <div class="content-inner" v-html="sanitizedContent"></div>
      </div>

      <ArticleAttachments
        v-if="!zoomOpen"
        :attachments="attachments"
        :content-has-images="contentHasImages"
        :can-inline-media="canInlineMedia"
        :always-display-enclosures="article.enclosuresAlwaysDisplay === true"
      />

      <!-- Score, note and tags, compacted to the legacy post footer. -->
      <div class="article-tools">
        <div class="article-toolrow">
          <div class="score-row">
            <span class="score-label">Score: {{ article.score ?? 0 }}</span>
            <v-btn size="x-small" variant="text" @click="bumpScore(-100)">-100</v-btn>
            <v-btn size="x-small" variant="text" @click="bumpScore(0)">0</v-btn>
            <v-btn size="x-small" variant="text" @click="bumpScore(100)">+100</v-btn>
          </div>
          <div class="article-tags-row">
            <v-icon size="16">mdi-tag-outline</v-icon>
            <v-combobox
              v-model="tagDraft"
              :items="tagSuggestions"
              chips
              multiple
              closable-chips
              density="compact"
              variant="plain"
              hide-details
              placeholder="Tags"
              class="article-tags-input"
              @update:model-value="saveTags"
              @update:search="onTagSearch"
            />
          </div>
        </div>
        <div class="note-row">
          <v-textarea
            v-model="noteDraft"
            placeholder="Note"
            density="compact"
            rows="1"
            auto-grow
            variant="plain"
            hide-details
            @blur="saveNote"
          />
          <v-btn
            size="x-small"
            variant="text"
            :loading="saving"
            @click="saveNote"
          >
            Save note
          </v-btn>
        </div>
      </div>

      <!-- Article metadata footer -->
      <footer class="article-footer">
        <a class="original-link" :href="article.link" target="_blank" rel="noopener noreferrer">
          <v-icon size="16">mdi-open-in-new</v-icon>
          <span>View original</span>
        </a>
        <div class="relative-actions">
          <v-btn size="x-small" variant="text" @click="emit('mark-relative', article.id, true)">
            Mark above as read
          </v-btn>
          <v-btn size="x-small" variant="text" @click="emit('mark-relative', article.id, false)">
            Mark below as read
          </v-btn>
        </div>
      </footer>
    </article>

    <!-- Zoom: a readable full-screen view of the sanitized article body. -->
    <v-dialog v-model="zoomOpen" fullscreen scrollable>
      <v-card class="zoom-card">
        <v-toolbar density="compact" color="surface">
          <v-toolbar-title>{{ article.title }}</v-toolbar-title>
          <v-spacer />
          <v-btn icon="mdi-printer-outline" variant="text" title="Print article" @click="printArticle" />
          <v-btn icon="mdi-close" variant="text" title="Close" @click="zoomOpen = false" />
        </v-toolbar>
        <v-card-text class="zoom-content">
          <h1>{{ article.title }}</h1>
          <div class="zoom-meta">
            <span>{{ article.feed_title }}</span>
            <time>{{ article.updated_long || article.updated }}</time>
          </div>
          <img
            v-if="articlePreviewImage"
            :src="articlePreviewImage"
            class="article-preview-image"
            alt=""
            loading="lazy"
          />
          <div class="content-inner" v-html="sanitizedContent"></div>
          <ArticleAttachments
            :attachments="attachments"
            :content-has-images="contentHasImages"
            :can-inline-media="canInlineMedia"
            :always-display-enclosures="article.enclosuresAlwaysDisplay === true"
          />
        </v-card-text>
      </v-card>
    </v-dialog>

    <!-- Share plugin: the legacy JS drove this dialog, so the Vue app owns it. -->
    <ShareDialog v-model="shareDialogOpen" :article-id="shareArticleId" />

    <!-- Plugin handler output (a dialog body from the backend). -->
    <v-dialog
      :model-value="pluginDialog !== null"
      max-width="640"
      @update:model-value="pluginDialog = null"
    >
      <v-card>
        <v-card-title>{{ pluginDialog?.title || 'Plugin' }}</v-card-title>
        <v-card-text>
          <div
            tabindex="-1"
            @click="onPluginDialogClick"
            @keydown.enter="onPluginDialogClick"
            @plugin-dialog-close="pluginDialog = null"
          >
            <div class="plugin-dialog-body" v-html="sanitizedPluginHtml"></div>
          </div>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn @click="pluginDialog = null">Close</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
/* stylelint-disable selector-pseudo-class-no-unknown -- Vue scoped :deep */
.article-view {
  height: 100%;
  background: rgb(var(--v-theme-surface));
}

.article-header {
  position: sticky;
  z-index: 1;
  top: 0;
  padding: var(--ttrss-space-3, 12px) clamp(12px, 3vw, 24px);
  border-bottom: 1px solid rgba(var(--v-theme-on-background), 0.09);
  background: rgba(var(--v-theme-surface), 0.94);
  box-shadow: 0 1px 0 rgba(var(--v-theme-on-background), 0.04);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
}

.article-header-inner {
  display: flex;
  align-items: flex-start;
  gap: 4px;
}

/* Desktop keeps the bare X; the phone layout (below) swaps in a back arrow
   with a label, because there the pane covers the whole list. The selectors
   carry the theme's `#content-wrap#content-wrap` prefix so they outrank the
   icon rule that restores `.v-icon`'s display. */
#content-wrap#content-wrap .article-view .article-header .article-close-arrow,
#content-wrap#content-wrap .article-view .article-header .article-close-label {
  display: none;
}

.article-close {
  text-transform: none;
  letter-spacing: normal;
}

.article-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 2px;
  margin-left: auto;
}

/* The menu is the phone layout only; a desktop has room for the icons. */
.article-actions-toggle {
  display: none;
}

/* The Feedly theme hides empty elements inside the article to strip junk out of
   feed HTML. A Vuetify icon *is* empty — the glyph comes from a pseudo-element —
   so that rule hid the pane's whole control row, close X included, which left
   no visible way back to the list. */
#content-wrap#content-wrap .article-view .article-header :deep(.v-icon:not(.article-close-arrow):not(.article-close-icon)) {
  display: inline-flex;
}

/* The Feedly theme gives every sibling inside `.post .content` a reading-rhythm
   `margin-top`. Inside the header rows it only misaligns the controls. */
#content-wrap#content-wrap .article-view .article-header .article-header-inner,
#content-wrap#content-wrap .article-view .article-header .article-header-inner :deep(*),
#content-wrap#content-wrap .article-view .article-header .article-meta :deep(*) {
  margin-top: 0 !important;
}

/* The theme's `.row` spreads the row out; the feed and the date belong on the
   reading column's left edge. */
#content-wrap#content-wrap .article-view .article-header .article-meta {
  justify-content: flex-start;
  margin-top: var(--ttrss-space-1, 4px) !important;
}

.article-view .article-header h1 {
  flex: 1;
  /* A flex item's automatic minimum is its min-content width, which lets a
     long unbroken title push the header actions out of the pane. */
  min-width: 0;
  margin: 0;
  color: rgb(var(--v-theme-on-background));
  font-size: clamp(1.15rem, 2.5vw, 1.45rem);
  font-weight: 650;
  line-height: var(--ttrss-leading-tight, 1.3);
  text-wrap: balance;
}

.article-view .article-header h1 a {
  color: inherit;
  text-decoration: none;
}

.article-view .article-header h1 a:hover {
  text-decoration: underline;
}

/* The themes set `word-break: break-all` on the article title, the same way
   they split headline titles in the list, so "major" renders as "m / ajor".
   Only break inside a word when the word genuinely does not fit. The theme's
   selector is id-qualified, so this one is too. */
#content-wrap#content-wrap .article-view .article-header h1.title {
  word-break: normal;
  overflow-wrap: break-word;
  hyphens: none;
}

.article-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--ttrss-space-2, 8px);
  margin-top: var(--ttrss-space-1, 4px);
  color: rgba(var(--v-theme-on-background), 0.68);
  font-size: var(--ttrss-text-sm, 0.8125rem);
}

.article-meta .feed {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border: 0;
  border-radius: 99px;
  background: rgba(var(--v-theme-on-background), 0.06);
  color: rgb(var(--v-theme-on-background));
  font-weight: 500;
}

.article-meta .feed-icon {
  width: 16px;
  height: 16px;
  object-fit: contain;
}

.article-meta .comments {
  color: rgb(var(--v-theme-primary));
  text-decoration: none;
}

.article-meta .comments:hover {
  text-decoration: underline;
}

.article-body {
  width: 100%;
  max-width: var(--ttrss-measure, 46rem);
  margin: 0 auto;
  padding: var(--ttrss-space-5, 24px) clamp(14px, 3vw, 24px) var(--ttrss-space-6, 32px);
  color: rgb(var(--v-theme-on-background));
  font-size: clamp(1rem, 1.15vw, 1.0625rem);
  line-height: var(--ttrss-leading-relaxed, 1.65);
  overflow-wrap: break-word;
  cursor: pointer;
}

.article-body :deep(p),
.article-body :deep(li),
.article-body :deep(blockquote) {
  text-wrap: pretty;
}

.article-body :deep(img) {
  max-width: 100%;
  height: auto;
  cursor: pointer;
}

.article-preview-image {
  display: block;
  width: auto;
  max-width: 100%;
  height: auto;
  margin: 0 auto 12px;
  border-radius: 4px;
}

@media (prefers-reduced-motion: no-preference) {
  .article-body :deep(img),
  .article-preview-image {
    animation: article-image-in 220ms ease backwards;
  }

  @keyframes article-image-in {
    from {
      opacity: 0;
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  .article-body :deep(img),
  .article-preview-image {
    animation: none;
  }
}

.article-body :deep(video),
.article-body :deep(iframe) {
  max-width: 100%;
}

.article-body :deep(.embed-responsive) {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  margin: 8px 0;
}

.article-body :deep(.embed-responsive iframe) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
}

/* The theme pads the post blocks itself and paints them with its own palette,
   so header, text, tools and footer each landed on a different inset and the
   tool strips lost their contrast. A single inset, shared by all four, puts the
   pane back on one column; the colours come from the app tokens so both
   palettes stay readable. */
#content-wrap#content-wrap .article-view {
  --article-inset: clamp(12px, 3vw, 22px);
  color: rgb(var(--v-theme-on-surface));
}

#content-wrap#content-wrap .article-view .article-content {
  padding: 0;
}

#content-wrap#content-wrap .article-view :is(.article-header, .article-body, .article-tools, .article-footer) {
  padding-inline: var(--article-inset);
  color: rgb(var(--v-theme-on-surface));
}

/* The theme's `.post .content` padding still wins over the plain class, so the
   body has to be qualified the same way as the strips below it. */
#content-wrap#content-wrap .article-view .article-body {
  margin-inline: auto;
  padding: var(--ttrss-space-4, 16px) var(--article-inset) var(--ttrss-space-6, 32px);
}

/* The header spans the pane so its backdrop covers the scroll area, but its
   contents stay on the reading column, matching the text below it. */
#content-wrap#content-wrap .article-view .article-header {
  padding-block: 10px 8px;
  padding-inline: calc(max(0px, (100% - var(--ttrss-measure, 46rem)) / 2) + var(--article-inset));
  border-bottom: 1px solid rgba(var(--v-theme-on-background), 0.1);
  background-color: rgb(var(--v-theme-surface));
}

#content-wrap#content-wrap .article-view .article-header-inner {
  max-width: none;
}

#content-wrap#content-wrap .article-view .article-header :is(.title, .title a) {
  color: rgb(var(--v-theme-on-surface));
}

#content-wrap#content-wrap .article-view .article-header .title {
  font-size: clamp(1.15rem, 2.5vw, 1.45rem);
  font-weight: 650;
  line-height: var(--ttrss-leading-tight, 1.3);
}

#content-wrap#content-wrap .article-view .article-meta {
  color: rgba(var(--v-theme-on-background), 0.72);
}

/* The strips sit on the reading column and share one rule above them. */
#content-wrap#content-wrap .article-view :is(.article-tools, .article-footer) {
  width: 100%;
  max-width: var(--ttrss-measure, 46rem);
  margin: 0 auto;
  border-top: 1px solid rgba(var(--v-theme-on-background), 0.09);
}

#content-wrap#content-wrap .article-view .article-tools {
  padding-block: 6px 8px;
  font-size: var(--ttrss-text-sm, 0.8125rem);
}

#content-wrap#content-wrap .article-view .article-toolrow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
}

#content-wrap#content-wrap .article-view :is(.article-tags-row, .note-row) {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}

#content-wrap#content-wrap .article-view .article-tags-row {
  flex: 1 1 12rem;
  align-items: center;
  min-width: 0;
  color: rgba(var(--v-theme-on-background), 0.72);
}

#content-wrap#content-wrap .article-view .article-tags-input {
  flex: 1;
  min-width: 0;
}

#content-wrap#content-wrap .article-view .article-tags-input :deep(.v-field__outline) {
  display: none;
}

#content-wrap#content-wrap .article-view .article-tags-input :deep(.v-field) {
  background: transparent;
}

/* Feedly's `* + *` rhythm also runs inside the strips, where it pushed the tag
   row below the score and stacked the footer actions. */
#content-wrap#content-wrap .article-view :is(.article-toolrow, .score-row, .note-row, .article-tags-row, .article-footer, .relative-actions) :deep(*) {
  margin-top: 0;
}

/* The theme hides empty elements to strip junk out of feed HTML, and a note
   field with nothing typed in it is one of them. The quiet surface keeps the
   empty field visible when it is not focused. */
#content-wrap#content-wrap .article-view .note-row :deep(textarea) {
  display: block;
  padding: 4px 8px;
  border-radius: 4px;
  background: rgba(var(--v-theme-on-background), 0.04);
  font-size: var(--ttrss-text-sm, 0.8125rem);
  line-height: 1.5;
}

/* The row shrinks and wraps: on a touch screen the three 44px buttons plus a
   wide score would otherwise run past a narrow pane. */
#content-wrap#content-wrap .article-view .score-row {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  min-width: 0;
  margin: 0;
  color: rgba(var(--v-theme-on-background), 0.72);
  font-size: var(--ttrss-text-sm, 0.8125rem);
}

#content-wrap#content-wrap .article-view .score-label {
  margin-right: 4px;
}

#content-wrap#content-wrap .article-view .article-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  padding-block: 6px 12px;
  color: rgba(var(--v-theme-on-background), 0.72);
  font-size: var(--ttrss-text-sm, 0.8125rem);
  line-height: 1.5;
}

/* x-small buttons are still 36px tall, which turned the strip into a stack of
   rows; at text size it reads as the legacy one-line footer. The 24px floor is
   the smallest target WCAG 2.5.8 accepts, and coarse pointers get the touch
   token instead. */
#content-wrap#content-wrap .article-view :is(.article-footer, .score-row, .note-row) :deep(.v-btn) {
  height: 24px;
  min-width: 24px;
  min-height: 24px;
  padding-inline: 6px;
  color: rgba(var(--v-theme-on-background), 0.72);
  font-size: var(--ttrss-text-sm, 0.8125rem);
  font-weight: 400;
  letter-spacing: 0;
  text-transform: none;
}

@media (pointer: coarse) {
  #content-wrap#content-wrap .article-view :is(.article-footer, .score-row, .note-row) :deep(.v-btn) {
    height: var(--ttrss-touch-target, 44px);
    min-width: var(--ttrss-touch-target, 44px);
    min-height: var(--ttrss-touch-target, 44px);
  }
}

/* The footer link carries an MDI icon, which the theme's empty-element rule
   hides; the header's icons need the same override. */
#content-wrap#content-wrap .article-view .article-footer :deep(.v-icon) {
  display: inline-flex;
}

#content-wrap#content-wrap .article-view .article-footer .relative-actions {
  display: flex;
  gap: 2px;
  margin: 0 0 0 auto;
}

#content-wrap#content-wrap .article-view .article-footer .original-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: rgb(var(--v-theme-primary));
  text-decoration: none;
}

#content-wrap#content-wrap .article-view .article-footer .original-link:hover {
  text-decoration: underline;
}

.zoom-card {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.zoom-content {
  flex: 1;
  overflow-y: auto;
  max-width: var(--ttrss-measure, 46rem);
  margin: 0 auto;
  padding: var(--ttrss-space-5, 24px) var(--ttrss-space-4, 16px);
}

.zoom-content h1 {
  margin: 0 0 4px;
  font-size: 1.6rem;
  line-height: 1.25;
}

.zoom-meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ttrss-space-2, 8px);
  margin-bottom: var(--ttrss-space-5, 24px);
  color: rgba(var(--v-theme-on-background), 0.68);
  font-size: var(--ttrss-text-sm, 0.8125rem);
}

.zoom-content :deep(img) {
  max-width: 100%;
  height: auto;
}

.zoom-content :deep(video),
.zoom-content :deep(iframe) {
  max-width: 100%;
}

.zoom-content :deep(.embed-responsive) {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  margin: 8px 0;
}

.zoom-content :deep(.embed-responsive iframe) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
}

/* Phone: keep the reading-pane header directly under the main toolbar and
   keep the title and feed metadata close without letting them collide.
   The Feedly theme styles `.post .header` with id-qualified selectors, so
   these overrides need matching specificity. */
@media (max-width: 900px) {
  /* The theme also pads the article wrapper, which left a blank strip above
     the header. The inner header and body own their spacing on phones. */
  #content-wrap#content-wrap .article-view > .article-content.content {
    padding: 0 !important;
  }

  /* The wrapper reset must not leave the body text against the screen edge. */
  #content-wrap#content-wrap .article-view .article-body.content {
    padding: 10px var(--article-inset) 24px !important;
  }

  /* Flush against the main toolbar: no top padding, so no strip of empty
     header background between the toolbar and the article title. */
  #content-wrap#content-wrap .article-view .article-header.header {
    padding: 0 var(--article-inset) var(--ttrss-space-1, 4px) !important;
  }

  /* One row: back control, title, actions menu. Wrapping here used to leave a
     stray icon on a second line and squeeze the title into a narrow column. */
  #content-wrap#content-wrap .article-view .article-header .article-header-inner {
    flex-wrap: nowrap;
    align-items: center;
    gap: var(--ttrss-space-1, 4px);
  }

  #content-wrap#content-wrap .article-view .article-header h1.title {
    flex: 1 1 auto;
    min-width: 0;
    /* Two lines and an ellipsis: the header is sticky, so a five-line title
       would eat the screen while scrolling. */
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow-wrap: break-word;
    word-break: normal !important;
    font-size: 1rem !important;
    line-height: 1.25;
    text-wrap: pretty;
  }

  /* The icon row does not fit beside the title on a phone. */
  #content-wrap#content-wrap .article-view .article-header .article-actions .article-action {
    display: none;
  }

  #content-wrap#content-wrap .article-view .article-header .article-actions-toggle {
    display: inline-flex;
  }

  #content-wrap#content-wrap .article-view .article-header .article-header-inner :deep(.v-btn) {
    flex: 0 0 auto;
  }

  #content-wrap#content-wrap .article-view .article-header .article-meta.row {
    flex-wrap: wrap !important;
    justify-content: flex-start !important;
    align-items: baseline !important;
    gap: 4px;
    margin-top: 2px !important;
    margin-bottom: 0 !important;
  }

  /* The pane is the whole screen on a phone, so the control that leaves it has
     to say what it does. */
  #content-wrap#content-wrap .article-view .article-header .article-close-icon {
    display: none;
  }

  #content-wrap#content-wrap .article-view .article-header .article-close-arrow {
    display: inline-flex;
  }

  #content-wrap#content-wrap .article-view .article-header .article-close-label {
    display: inline;
    flex: 0 0 auto;
    margin-left: 2px;
    font-size: 0.8125rem;
    font-weight: 600;
  }

  /* Without this the arrow and the label wrap inside the button's 36px box and
     the label is clipped away by its `overflow: hidden`. */
  #content-wrap#content-wrap .article-view .article-header .article-close {
    min-width: 0;
    padding: 0 var(--ttrss-space-2, 8px);
    white-space: nowrap;
  }

  #content-wrap#content-wrap .article-view .article-header .article-close :deep(.v-btn__content) {
    flex-wrap: nowrap;
    white-space: nowrap;
  }

}
</style>
