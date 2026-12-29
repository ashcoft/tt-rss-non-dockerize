<template>
  <div class="updates-panel">
    <div class="d-flex align-center flex-wrap gap-2 mb-4">
      <div>
        <div>
          {{ version.label }}:
          <strong>{{ version.value }}</strong>
        </div>
        <div v-if="info?.latest_release" class="text-caption text-medium-emphasis">
          Latest release:
          <a :href="info.latest_release.html_url" target="_blank" rel="noopener noreferrer">
            {{ info.latest_release.tag_name }}
          </a>
          <span v-if="publishedLabel"> · {{ publishedLabel }}</span>
        </div>
      </div>
      <v-spacer />
      <v-btn size="small" variant="tonal" :loading="checking" :disabled="updateRunning" @click="check(true)">
        Check again
      </v-btn>
    </div>

    <v-alert v-if="checking && !updateRunning" type="info" variant="tonal" density="compact">
      Checking for updates...
    </v-alert>

    <v-card v-if="showUpdateCard" variant="tonal" class="update-card mb-3">
      <v-card-text>
        <div class="d-flex align-center mb-3">
          <v-progress-circular v-if="!updateComplete" indeterminate size="24" width="2" color="primary" class="mr-3" />
          <v-icon v-else icon="mdi-check-circle" color="success" size="24" class="mr-3" />
          <div class="min-width-0">
            <div class="text-subtitle-1 font-weight-medium">
              Updating to {{ statusTag }}
            </div>
            <div class="text-caption text-medium-emphasis update-stage">
              {{ updateStatus?.message }}
            </div>
          </div>
          <v-spacer />
          <div class="update-percent">{{ progressPercent }}%</div>
        </div>

        <v-progress-linear
          :model-value="progress"
          :height="12"
          :transition="false"
          rounded
          striped
          color="primary"
          bg-color="surface-variant"
        />

        <div class="d-flex justify-space-between text-caption text-medium-emphasis mt-2">
          <span>{{ updateStatus?.backup ? 'Backup before update: on' : 'Backup before update: off' }}</span>
          <span>Do not close this tab</span>
        </div>
      </v-card-text>
    </v-card>

    <v-alert v-if="checked && info?.check_failed" type="warning" variant="tonal" density="compact" class="mb-3">
      Could not check for updates. A newer release may have appeared since the last check.
    </v-alert>

    <v-alert v-if="updateStatus?.state === 'success' && !info?.changeset && !showUpdateCard" type="success" variant="tonal" class="mb-3 update-result">
      <div class="font-weight-medium">Update complete</div>
      <div>{{ updateStatus.message }}</div>
      <div v-if="updateStatus.backup_file" class="text-caption mt-1">
        Backup: {{ updateStatus.backup_file }}
      </div>
      <v-btn size="small" color="success" variant="flat" class="mt-3" @click="reloadPage">
        Reload now
      </v-btn>
    </v-alert>

    <v-alert v-else-if="updateStatus?.state === 'failed'" type="error" variant="tonal" class="mb-3 update-result">
      <div class="font-weight-medium">Update failed</div>
      <div>{{ updateStatus.message }}</div>
      <v-expansion-panels v-if="updateStatus.log" variant="accordion" class="mt-3 log-panels">
        <v-expansion-panel title="Update log">
          <v-expansion-panel-text>
            <pre class="update-log">{{ updateStatus.log }}</pre>
          </v-expansion-panel-text>
        </v-expansion-panel>
      </v-expansion-panels>
      <v-btn
        v-if="info?.changeset"
        size="small"
        color="primary"
        variant="flat"
        class="mt-3"
        @click="confirmOpen = true"
      >
        Retry update
      </v-btn>
    </v-alert>

    <v-alert v-else-if="info?.changeset" type="info" variant="tonal" density="compact" class="mb-3">
      <div>
        A newer release <strong>{{ info.changeset.id }}</strong> is available.
      </div>
      <div v-if="releaseNotes.length > 0" class="release-notes">
        <pre v-for="(notes, index) in releaseNotes" :key="index">{{ notes }}</pre>
      </div>
      <div class="d-flex align-center flex-wrap ga-2 mt-3">
        <v-btn size="small" color="primary" variant="flat" @click="confirmOpen = true">
          Update now
        </v-btn>
        <v-btn
          size="small"
          variant="text"
          :href="info.latest_release?.html_url || info.changeset.compare_url"
          target="_blank"
          rel="noopener noreferrer"
        >
          View release
        </v-btn>
      </div>
    </v-alert>

    <v-alert
      v-else-if="checked && !info?.check_failed && info?.latest_release"
      type="success"
      variant="tonal"
      density="compact"
      class="mb-3"
    >
      You are running the latest release.
    </v-alert>

    <v-alert
      v-else-if="checked && !info?.check_failed && !info?.latest_release"
      type="info"
      variant="tonal"
      density="compact"
      class="mb-3"
    >
      Update checks are disabled, or the release feed is currently unavailable.
    </v-alert>

    <v-alert v-if="pluginNames.length > 0" type="warning" variant="tonal" density="compact" class="mb-3">
      <div class="font-weight-medium mb-1">Local plugin updates available</div>
      <ul class="plugin-list">
        <li v-for="name in pluginNames" :key="name">{{ name }}</li>
      </ul>
      <v-btn
        size="small"
        color="warning"
        variant="flat"
        :loading="updatingPlugins"
        :disabled="updateRunning"
        class="mt-2"
        @click="updatePlugins"
      >
        Update local plugins
      </v-btn>
    </v-alert>

    <v-alert v-if="message" :type="messageType" variant="tonal" density="compact">
      {{ message }}
    </v-alert>

    <v-alert
      v-if="recoveryWarning"
      type="info"
      variant="tonal"
      density="compact"
      class="mt-2"
      closable
      @click:close="recoveryWarning = ''"
    >
      {{ recoveryWarning }}
      <template #append>
        <v-btn size="small" variant="text" @click="reloadPage">Reload</v-btn>
      </template>
    </v-alert>

    <p class="text-caption text-medium-emphasis mt-4">
      Core updates can run from this panel for published releases. The web-server
      user must own the application files and PHP CLI must be available.
      Command-line and deployment-pipeline updates are still supported.
    </p>

    <v-dialog v-model="confirmOpen" max-width="560" persistent>
      <v-card>
        <v-card-title>Update core</v-card-title>
        <v-card-text>
          <p class="mb-3">
            Install <strong>{{ info?.changeset?.id }}</strong> over
            <strong>{{ version.value }}</strong>.
          </p>

          <v-checkbox
            v-model="backup"
            label="Create a backup before updating"
            hint="Recommended. The backup is stored under cache/web-update."
            persistent-hint
            class="mb-4"
          />

          <v-alert type="warning" variant="tonal" density="compact">
            The application will be briefly unavailable while files are replaced
            and the database schema is updated. Keep this tab open and do not
            refresh until the progress reaches 100%.
          </v-alert>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="startingUpdate" @click="confirmOpen = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="startingUpdate" @click="startUpdate">
            Update now
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useTransientRef } from '../../composables/useTransientRef';
import api from '../../api/client';
import type { CoreUpdateStatus, UpdateInfo } from '../../api/legacyEndpoints';
import { useSmoothProgress } from '../../composables/useSmoothProgress';
import { describePluginUpdates, summarisePluginUpdates } from '../../utils/pluginUpdates';
import { describeVersion } from '../../utils/updateVersion';

const props = defineProps<{
  /** Release answer the shell already holds; a seeded panel opens on it. */
  initialInfo?: UpdateInfo | null;
}>();

const emit = defineEmits<{ (e: 'info', value: UpdateInfo): void }>();

const info = ref<UpdateInfo | null>(props.initialInfo ?? null);
const checking = ref(false);
const updatingPlugins = ref(false);
const checked = ref(false);
const message = useTransientRef();
const messageType = ref<'success' | 'error' | 'info'>('success');
/** Stays until the page is reloaded or the warning is dismissed. */
const recoveryWarning = ref('');
const backup = ref(true);
const confirmOpen = ref(false);
const startingUpdate = ref(false);
const updateStatus = ref<CoreUpdateStatus | null>(null);

/**
 * Tag this panel installed, set only when an update started here reached
 * success. `updatecorestatus` also reports the last successful web update, which
 * a manual deployment or rollback can move past, so a persisted success is not
 * evidence of what is running now.
 */
const sessionUpdateTag = ref('');

/**
 * True once this panel has seen the job in `running`. That is the evidence that
 * the `success` it later reports belongs to an update this panel watched, not to
 * one persisted from an earlier session or a manual deployment.
 */
const sawUpdateRunning = ref(false);

/** The in-memory release answer predates the update this panel installed. */
const versionPendingRefresh = ref(false);
let pollTimer: ReturnType<typeof setInterval> | null = null;
let pollFailures = 0;
let pollSequence = 0;

const pluginNames = computed(() => info.value?.plugins ?? []);
const updateRunning = computed(() => updateStatus.value?.state === 'running');
const progressTarget = computed(() =>
  updateStatus.value?.state === 'success'
    ? 100
    : updateStatus.value?.progress ?? 0
);
const { value: progress, snapTo: snapProgress } = useSmoothProgress(progressTarget);
const updateComplete = computed(
  () => updateStatus.value?.state === 'success' && progress.value >= 100
);
// Hold the displayed percentage below 100 until the bar actually finishes, so
// the number never claims completion while the spinner is still visible.
const progressPercent = computed(() =>
  updateComplete.value ? 100 : Math.min(99, Math.round(progress.value))
);

/**
 * Apply a status response. A panel opened after the update finished snaps the
 * bar to 100 instead of replaying the whole animation.
 */
const applyStatus = (status: CoreUpdateStatus) => {
  if (status.state === 'running') sawUpdateRunning.value = true;

  if (updateStatus.value === null && status.state === 'success') {
    snapProgress(100);
  }
  updateStatus.value = status;
};

// Keep the card on screen while a successful update finishes its last stretch
// and briefly at 100%, then let the success notice take over.
const successSettled = ref(false);
let successTimer: ReturnType<typeof setTimeout> | null = null;
const clearSuccessTimer = () => {
  if (successTimer !== null) {
    clearTimeout(successTimer);
    successTimer = null;
  }
};
watch(
  [() => updateStatus.value?.state, progress],
  ([state, value]) => {
    if (state === 'success' && value >= 100) {
      if (successTimer === null) {
        successTimer = setTimeout(() => {
          successSettled.value = true;
          successTimer = null;
        }, 600);
      }
      return;
    }
    clearSuccessTimer();
    successSettled.value = false;
  },
  { immediate: true }
);
const showUpdateCard = computed(
  () =>
    updateRunning.value ||
    (updateStatus.value?.state === 'success' &&
      progressTarget.value >= 100 &&
      !successSettled.value)
);
const statusTag = computed(() => updateStatus.value?.tag || info.value?.changeset?.id || '');

const publishedLabel = computed(() => {
  const raw = info.value?.latest_release?.published_at;
  if (!raw) return '';
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? raw : date.toLocaleString();
});

/** Cumulative notes for every release newer than the running version. */
const releaseNotes = computed(() => {
  const notes = (info.value?.releases ?? [])
    .map(release => release.body.trim())
    .filter(body => body !== '');

  if (notes.length > 0) return notes;

  const latest = info.value?.latest_release?.body.trim();
  return latest ? [latest] : [];
});

/**
 * Same rule as RPC::_version_number(): the tag is the last hyphen-separated
 * segment, optionally prefixed with "v", and a bare hash never reads as one.
 */
const versionParts = (version: string | null | undefined): number[] | null => {
  const trimmed = (version ?? '').trim();
  const segment = trimmed.slice(trimmed.lastIndexOf('-') + 1).replace(/^v/i, '');

  if (segment === '' || !/^[0-9.]+$/.test(segment)) return null;
  const parts = segment.split('.');
  if (parts.some((part) => part === '')) return null;

  return parts.map(Number);
};

/** Orders like PHP's `version_compare`: `1.26` is older than `1.26.0`. */
const compareVersions = (left: number[], right: number[]): number => {
  const pendingLeft = [...left];
  const pendingRight = [...right];

  while (pendingLeft.length > 0 && pendingRight.length > 0) {
    const a = pendingLeft.shift() ?? 0;
    const b = pendingRight.shift() ?? 0;
    if (a !== b) return a - b;
  }

  return left.length - right.length;
};

/** Version of the code that rendered this page (see include/vue_shell.php). */
const pageVersion = (() => {
  const win = window as unknown as Record<string, unknown>;
  return typeof win.__ttrss_version === 'string' ? win.__ttrss_version : '';
})();

/**
 * Value and label for the version line. The backend answer is the only source
 * that describes the running server; a finished update and the shell version
 * are labelled as what they are, so neither can pass for it.
 */
const version = computed(() =>
  describeVersion(
    versionPendingRefresh.value ? '' : info.value?.current_version,
    sessionUpdateTag.value,
    pageVersion
  )
);

/**
 * A failed status from an older release survives in the cache after a manual
 * update. Hide it once the running version has moved past that release so it
 * cannot cover the next update button.
 */
const pruneStaleStatus = (): void => {
  const status = updateStatus.value;
  const current = info.value?.current_version;

  if (!status || !current || status.state === 'running') return;

  // This page was rendered by the code the status reports as installed, so the
  // reload already happened: acknowledge it once instead of asking again.
  if (status.state === 'success' && pageVersion !== '' && status.tag === pageVersion) {
    updateStatus.value = null;
    stopPolling();
    void api.clearCoreUpdateStatus();
    return;
  }

  // "Update complete" for the version that was just installed must not hide a
  // newer release. Drop the success notice so the Update now button is shown.
  const latest = info.value?.changeset?.id;
  if (status.state === 'success' && latest && latest !== status.tag) {
    updateStatus.value = null;
    stopPolling();
    return;
  }

  const currentParts = versionParts(current);
  const statusParts = versionParts(status.tag);

  if (currentParts && statusParts && compareVersions(currentParts, statusParts) > 0) {
    updateStatus.value = null;
    stopPolling();
  }
};

const stopPolling = () => {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
};

/** Schedule the next status request only after the current one finishes. */
const scheduleNextPoll = () => {
  stopPolling();
  pollTimer = setTimeout(() => {
    pollTimer = null;
    void pollUpdate();
  }, 1200);
};

const finishUpdate = async (status: CoreUpdateStatus) => {
  stopPolling();
  applyStatus(status);
  pruneStaleStatus();

  if (!updateStatus.value) return;

  if (status.state === 'success') {
    message.value = '';

    // Only an update this panel watched run may claim the installed version; a
    // success that was already stored belongs to some earlier session.
    if (sawUpdateRunning.value) {
      sessionUpdateTag.value = status.tag;
      // The release answer in memory predates the update. Hide it until the
      // follow-up check returns, so the pre-update version is not shown as the
      // current one while that request is in flight.
      versionPendingRefresh.value = true;
    }

    // The release is installed, so the pending changeset is stale. Clear it
    // before the post-update check so the success notice is not replaced by an
    // "update available" offer while that request is in flight.
    if (info.value) {
      info.value = { ...info.value, changeset: null };
      emit('info', info.value);
    }
    await check(true);
  } else if (status.state === 'failed') {
    message.value = status.message || 'The core update failed.';
    messageType.value = 'error';
  }
};

const pollUpdate = async () => {
  const requestId = ++pollSequence;
  try {
    const response = await api.getCoreUpdateStatus();
    // A slower earlier request must not overwrite a newer status.
    if (requestId !== pollSequence) return;

    if (response.status !== 0) {
      pollFailures++;
      if (pollFailures >= 15) {
        stopPolling();
        if (updateStatus.value?.state === 'running') {
          recoveryWarning.value = 'Lost contact with the updater after the files were replaced. Reload the page to check the result.';
        }
        return;
      }
      scheduleNextPoll();
      return;
    }

    pollFailures = 0;
    applyStatus(response.content);
    pruneStaleStatus();

    if (!updateStatus.value) return;

    if (response.content.state === 'running') {
      scheduleNextPoll();
      return;
    }

    if (response.content.state === 'success' || response.content.state === 'failed') {
      await finishUpdate(response.content);
    }
  } catch (err) {
    console.error('Failed to read the update status:', err);
    pollFailures++;
    if (pollFailures < 15) {
      scheduleNextPoll();
    } else if (updateStatus.value?.state === 'running') {
      stopPolling();
          recoveryWarning.value = 'Lost contact with the updater after the files were replaced. Reload the page to check the result.';
    }
  }
};

/**
 * A quiet refresh reads the server's hour-long cache, which drops the release
 * when GitHub cannot be reached. Keep the offer the toolbar is still announcing,
 * but only where the server would still act on it: `RPC::_is_newer_release()`
 * treats a version it cannot read as never newer, so an untagged build gets no
 * offer from either side and the Update button cannot be dead.
 */
/** True only when both versions read as releases and `candidate` is the later one. */
const isNewer = (candidate: string | null | undefined, current: string | null | undefined): boolean => {
  const left = versionParts(candidate);
  const right = versionParts(current);
  return Boolean(left && right) && compareVersions(left, right) > 0;
};

const mergeReleaseAnswer = (known: UpdateInfo | null, answer: UpdateInfo): UpdateInfo => {
  if (!answer.check_failed || !known) return answer;

  // The notes the panel already loaded are better than none, but a release the
  // server has moved past must not be labelled "Latest release".
  const notes = {
    latest_release: answer.latest_release
      ?? (isNewer(answer.current_version, known.latest_release?.tag_name) ? null : known.latest_release),
    releases: answer.releases.length > 0 ? answer.releases : known.releases,
  };

  // A changeset the server sent wins over the panel's copy of an older one.
  if (answer.changeset || !known.changeset) return { ...answer, ...notes };
  if (!isNewer(known.changeset.id, answer.current_version)) return { ...answer, ...notes };

  return { ...answer, ...notes, changeset: known.changeset };
};

/** Answers arrive out of order when a quiet refresh overlaps a manual check. */
let checkSequence = 0;

const check = async (force = false, quiet = false) => {
  if (updateRunning.value) return;

  const request = ++checkSequence;
  if (!quiet) {
    checking.value = true;
    message.value = '';
  }
  try {
    const response = await api.checkForUpdates(force);
    if (request !== checkSequence) return;

    if (response.status === 0) {
      info.value = mergeReleaseAnswer(info.value, response.content);
      versionPendingRefresh.value = false;
      pruneStaleStatus();
      // Only an answer says anything about the release state; a transport error
      // must not be read as "you are running the latest release".
      checked.value = true;
      emit('info', info.value);
    } else {
      message.value = response.error ?? 'Could not check for updates.';
      messageType.value = 'error';
    }
  } finally {
    if (request === checkSequence && !quiet) checking.value = false;
  }
};

const startUpdate = async () => {
  startingUpdate.value = true;
  message.value = '';

  try {
    const response = await api.updateCore(backup.value);
    if (response.status !== 0) {
      message.value = response.error ?? 'Could not start the core update.';
      messageType.value = 'error';
      return;
    }

    // Invalidate any status poll that was already in flight.
    pollSequence++;
    applyStatus(response.content);
    pollFailures = 0;
    confirmOpen.value = false;

    if (response.content.state === 'running') {
      stopPolling();
      void pollUpdate();
    } else if (response.content.state === 'failed') {
      message.value = response.content.message || 'Could not start the core update.';
      messageType.value = 'error';
    }
  } finally {
    startingUpdate.value = false;
  }
};

const updatePlugins = async () => {
  updatingPlugins.value = true;
  message.value = '';
  try {
    const response = await api.updateLocalPlugins([]);
    if (response.status === 0) {
      const summary = summarisePluginUpdates(response.content);
      const result = describePluginUpdates(summary) || 'No local plugin needed an update.';
      // check() clears the message, so refresh first and report afterwards.
      await check(true);
      const refreshError = messageType.value === 'error' ? message.value : '';
      message.value = refreshError
        ? `${result} The update list could not be refreshed: ${refreshError}`
        : result;
      messageType.value = summary.failed.length || refreshError ? 'error' : 'success';
    } else {
      message.value = response.error ?? 'Could not update local plugins.';
      messageType.value = 'error';
    }
  } finally {
    updatingPlugins.value = false;
  }
};

const reloadPage = () => {
  window.location.reload();
};

onMounted(async () => {
  // A seeded panel already shows the release the toolbar announced, so it
  // refreshes from the cached answer without a spinner and only an unseeded
  // open asks the backend for a fresh list.
  // Only a pending update is worth showing from the seed: with nothing to act
  // on, opening the tab has to ask for a fresh list.
  const seeded = Boolean(props.initialInfo?.changeset) || Boolean(props.initialInfo?.plugins.length);
  await check(!seeded, seeded);
  await pollUpdate();
});

onUnmounted(() => {
  stopPolling();
  clearSuccessTimer();
});
</script>

<style scoped>
.release-notes {
  margin: 12px 0 0;
  padding: 8px 10px;
  max-height: 240px;
  overflow: auto;
  border-radius: 4px;
  background: rgba(var(--v-theme-on-surface), 0.06);
}

.release-notes pre {
  margin: 0;
  padding: 0;
  background: transparent;
  font-family: inherit;
  font-size: 0.8125rem;
  line-height: 1.45;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.release-notes pre + pre {
  margin-top: 12px;
}
.plugin-list {
  margin: 0;
  padding-left: 18px;
}

.gap-2 {
  gap: 8px;
}

.min-width-0 {
  min-width: 0;
}

.update-card {
  border: 1px solid rgba(var(--v-theme-primary), 0.28);
}

.update-percent {
  color: rgb(var(--v-theme-primary));
  font-size: 1.35rem;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  white-space: nowrap;
}

.update-stage {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.update-result {
  border-width: 1px;
}

.log-panels {
  background: transparent;
}

.update-log {
  max-height: 220px;
  margin: 0;
  overflow: auto;
  font-size: 12px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
