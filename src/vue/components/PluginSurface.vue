<template>
  <div
    v-if="sanitizedHtml"
    ref="surfaceRef"
    class="plugin-surface"
    @click="onClick"
    @keydown="onKeydown"
    @change="onChange"
    @submit="onSubmit"
    v-html="sanitizedHtml"
  />

  <v-dialog v-model="dialogOpen" max-width="560">
    <v-card>
      <v-card-title>{{ dialogTitle }}</v-card-title>
      <v-card-text>
        <div
          v-if="dialogIsHtml"
          class="plugin-dialog-body"
          v-html="dialogHtml"
          @plugin-dialog-close="dialogOpen = false"
        />
        <p v-else>{{ dialogText }}</p>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn @click="dialogOpen = false">Close</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <v-snackbar v-model="snackbar" :timeout="4000">{{ snackbarText }}</v-snackbar>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import DOMPurify from 'dompurify';
import api from '../api/client';
import { preparePluginSurfaceHtml } from '../api/legacyEndpoints';

const props = defineProps<{
  /** Raw HTML supplied by the caller. */
  html?: string;
  /** Preferences section id to fetch through `HOOK_PREFS_TAB_SECTION`. */
  section?: string;
}>();

const rawHtml = ref(props.html ?? '');
const surfaceRef = ref<HTMLElement | null>(null);
const dialogOpen = ref(false);
const dialogTitle = ref('');
const dialogHtml = ref('');
const dialogText = ref('');
const dialogIsHtml = ref(false);
const snackbar = ref(false);
const snackbarText = ref('');

// Handlers are rewritten before sanitizing so the container can dispatch them
// without any inline script surviving in the fragment.
const preparedHtml = computed(() => preparePluginSurfaceHtml(rawHtml.value));
const sanitizedHtml = computed(() =>
  preparedHtml.value ? DOMPurify.sanitize(preparedHtml.value) : ''
);

watch(
  () => props.html,
  (value) => {
    rawHtml.value = value ?? '';
  }
);

const PLUGIN_NAMESPACES = new Set(['App', 'Feeds', 'Article', 'Headlines', 'Plugins', 'Notify', 'xhr']);

/** Resolve a dotted window path such as `Feeds.search` and call it. */
function callPluginPath(path: string, element: HTMLElement): void {
  const parts = path.split('.').filter(Boolean);
  if (parts.length < 2 || !PLUGIN_NAMESPACES.has(parts[0])) return;

  let scope: unknown = window;
  for (const part of parts.slice(0, -1)) {
    scope = (scope as Record<string, unknown> | undefined)?.[part];
  }

  const handler = (scope as Record<string, unknown> | undefined)?.[parts[parts.length - 1] ?? ''];
  if (typeof handler === 'function') {
    (handler as (value: HTMLElement) => void).call(scope, element);
  }
}

/** Run `data-plugin-load` hooks once the plugin markup is in the DOM. */
async function runLoadHandlers(): Promise<void> {
  await nextTick();
  const root = surfaceRef.value;
  if (!root) return;

  root.querySelectorAll<HTMLElement>('[data-plugin-load]').forEach((element) => {
    if (element.dataset.pluginLoaded === '1') return;
    element.dataset.pluginLoaded = '1';
    callPluginPath(element.getAttribute('data-plugin-load') ?? '', element);
  });
}

watch(sanitizedHtml, () => {
  void runLoadHandlers();
  void nextTick(makeCustomControlsFocusable);
}, { immediate: true });

watch(
  () => props.section,
  async (section) => {
    if (!section) return;

    const response = await api.getPluginPrefsSection(section);
    if (response.status === 0) {
      rawHtml.value = response.content;
    } else {
      snackbarText.value = response.error ?? 'Failed to load plugin settings';
      snackbar.value = true;
    }
  },
  { immediate: true }
);

/** Show a handler's answer in a dialog (HTML fragment or plain text). */
function showResult(title: string, content: string): void {
  dialogTitle.value = title;
  dialogIsHtml.value = /<\/?[a-z][\s\S]*>/i.test(content);
  dialogHtml.value = dialogIsHtml.value ? DOMPurify.sanitize(content) : '';
  dialogText.value = dialogIsHtml.value ? '' : content || 'Done';
  dialogOpen.value = true;
}

// eslint-disable-next-line complexity
async function onSubmit(event: Event): Promise<void> {
  const form = event.target as HTMLFormElement | null;
  if (!form || form.tagName !== 'FORM') return;

  const data = new FormData(form);
  const plugin = String(data.get('plugin') ?? '');
  const method = String(data.get('plugin_method') ?? data.get('method') ?? '');

  // Forms that target public.php or another endpoint submit natively.
  if (!plugin || !method) {
    const action = form.getAttribute('action') ?? '';
    if (action !== '') {
      const target = new URL(action, window.location.href);
      if (target.origin !== window.location.origin) {
        event.preventDefault();
        snackbarText.value = 'Plugin form targets another origin.';
        snackbar.value = true;
      }
    }
    return;
  }

  event.preventDefault();

  const params: Record<string, string> = {};
  for (const [key, value] of data.entries()) {
    if (key === 'op' || key === 'plugin' || key === 'method' || key === 'plugin_method' || key === 'csrf_token') continue;
    params[key] = typeof value === 'string' ? value : value.name;
  }

  const response = await api.invokePluginHandler(plugin, method, params);
  if (response.status === 0) {
    showResult(method, response.content);
  } else {
    showResult('Plugin action failed', response.error ?? 'Plugin action failed');
  }
}

/** Dispatch a plugin-declared change handler, e.g. the profile chooser. */
function onChange(event: Event): void {
  const source = event.target as HTMLElement | null;
  const jsTarget = source?.closest<HTMLElement>('[data-plugin-js]');
  if (jsTarget) {
    event.preventDefault();
    callPluginPath(jsTarget.getAttribute('data-plugin-js') ?? '', jsTarget);
    return;
  }

  const target = source?.closest<HTMLElement>('[data-plugin-change]');
  if (!target) return;

  callPluginPath(target.getAttribute('data-plugin-change') ?? '', target);
}

// Controls a plugin marks up on a non-native element: they look clickable but
// the browser will not focus or activate them.
const CUSTOM_CONTROL = '[role="button"], [data-plugin], [data-plugin-js], [data-dialog-close]';
const NATIVE_CONTROL = 'a[href], button, input, select, textarea, summary, [contenteditable]';

/**
 * Give plugin-marked controls that are not native elements a tab stop, so a
 * keyboard user can reach what a mouse user can click.
 */
function makeCustomControlsFocusable(): void {
  const root = surfaceRef.value;
  if (!root) return;

  root.querySelectorAll<HTMLElement>(CUSTOM_CONTROL).forEach((element) => {
    if (element.closest(NATIVE_CONTROL)) return;
    if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '0');
    if (!element.hasAttribute('role')) element.setAttribute('role', 'button');
  });
}

/**
 * Enter and Space already become a click on native controls, so only the custom
 * ones need forwarding. Cancelling the native path here would break plugin
 * forms: a submit button would never reach onSubmit, and an anchor marked with
 * data-feed-edit would never dispatch its click.
 */
async function onKeydown(event: KeyboardEvent): Promise<void> {
  if (event.key !== 'Enter' && event.key !== ' ') return;

  const source = event.target as HTMLElement | null;
  if (!source || source.closest(NATIVE_CONTROL)) return;

  const custom = source.closest<HTMLElement>(CUSTOM_CONTROL);
  if (!custom) return;

  event.preventDefault();
  await onClick(event as unknown as MouseEvent);
}

async function onClick(event: MouseEvent): Promise<void> {
  const source = event.target as HTMLElement | null;

  // A plugin dialog's own Cancel button closes the Vue dialog hosting it.
  if (source?.closest('[data-dialog-close]')) {
    event.preventDefault();
    dialogOpen.value = false;
    return;
  }

  const jsTarget = source?.closest<HTMLElement>('[data-plugin-js]');
  if (jsTarget) {
    event.preventDefault();
    callPluginPath(jsTarget.getAttribute('data-plugin-js') ?? '', jsTarget);
    return;
  }

  const target = source?.closest('[data-plugin]');
  if (!target) return;

  event.preventDefault();

  const plugin = target.getAttribute('data-plugin');
  const method = target.getAttribute('data-method');
  if (!plugin || !method) return;

  const response = await api.invokePluginHandler(plugin, method);
  if (response.status === 0) {
    showResult(method, response.content);
  } else {
    showResult('Plugin action failed', response.error ?? 'Plugin action failed');
  }
}
</script>

<style scoped>
.plugin-surface {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.plugin-surface :deep(button) {
  cursor: pointer;
}

.plugin-dialog-body :deep(img) {
  max-width: 100%;
}
</style>
