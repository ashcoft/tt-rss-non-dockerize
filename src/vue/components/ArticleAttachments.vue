<template>
  <div v-if="attachments.length > 0" class="article-attachments">
    <h3>Attachments</h3>
    <div v-for="(enc, index) in attachments" :key="index" class="attachment">
      <div v-if="enc.youtubeId && canInlineMedia" class="embed-responsive">
        <iframe
          :src="`https://www.youtube-nocookie.com/embed/${enc.youtubeId}`"
          title="YouTube video player"
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowfullscreen
          referrerpolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        ></iframe>
      </div>
      <audio v-else-if="enc.content_type.startsWith('audio/') && canInlineMedia" :src="enc.content_url" controls />
      <video v-else-if="enc.content_type.startsWith('video/') && canInlineMedia" :src="enc.content_url" controls />
      <img
        v-else-if="enc.isImage && canInlineMedia && (!contentHasImages || (alwaysDisplayEnclosures && !enc.inBody))"
        :src="enc.content_url"
        class="attachment-image"
        :alt="enc.title"
        loading="lazy"
      />
      <a v-else :href="enc.content_url" target="_blank" rel="noopener noreferrer">
        {{ enc.title || enc.content_url }}
      </a>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ArticleAttachment } from '@/types';

defineProps<{
  attachments: ArticleAttachment[];
  contentHasImages: boolean;
  canInlineMedia: boolean;
  alwaysDisplayEnclosures?: boolean;
}>();
</script>

<style scoped>
.article-attachments {
  width: 100%;
  max-width: var(--ttrss-measure, 46rem);
  margin: 0 auto;
  padding: 0 var(--article-inset, clamp(12px, 3vw, 22px));
}

/* Feed enclosures are often bare URLs without spaces; let them wrap inside the
   reading column instead of running off the pane. */
.attachment a {
  overflow-wrap: anywhere;
}

.article-attachments h3 {
  margin: 0 0 6px;
  font-size: 0.95rem;
}

.attachment {
  margin-bottom: 6px;
}

.attachment audio,
.attachment video {
  max-width: 100%;
}

.attachment-image {
  display: block;
  width: auto;
  max-width: 100%;
  height: auto;
  margin: 0 auto 12px;
  border-radius: 4px;
}

.embed-responsive {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  margin: 8px 0;
}

.embed-responsive iframe {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
}
</style>
