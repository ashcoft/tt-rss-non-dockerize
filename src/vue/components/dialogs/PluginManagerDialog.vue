<template>
  <div>
    <div class="text-subtitle-2 mb-2">Installed plugins</div>

    <v-text-field
      v-model="search"
      label="Search"
      prepend-inner-icon="mdi-magnify"
      density="compact"
      hide-details
      class="mb-3"
    />

    <div v-if="loading" class="text-center py-6">
      <v-progress-circular indeterminate color="primary" />
    </div>

    <v-list v-else density="compact" class="plugin-list">
      <v-list-item v-for="plugin in filteredPlugins" :key="plugin.name">
        <template #prepend>
          <v-checkbox
            :model-value="enabled.has(plugin.name)"
            :disabled="plugin.is_system"
            hide-details
            density="compact"
            :title="plugin.is_system ? 'System plugins are enabled via global configuration.' : ''"
            @update:model-value="(checked: boolean) => toggle(plugin, checked)"
          />
        </template>
        <v-list-item-title>
          {{ plugin.name }}
          <span class="text-caption text-grey">v{{ plugin.version }}</span>
        </v-list-item-title>
        <v-list-item-subtitle>{{ plugin.description }}</v-list-item-subtitle>
        <template v-if="plugin.more_info" #append>
          <v-btn
            icon="mdi-help-circle-outline"
            size="small"
            variant="text"
            title="More info"
            :href="plugin.more_info"
            target="_blank"
            rel="noopener noreferrer"
          />
        </template>
      </v-list-item>
      <v-list-item v-if="filteredPlugins.length === 0">
        <v-list-item-title>No plugins match.</v-list-item-title>
      </v-list-item>
    </v-list>

    <div class="d-flex align-center mt-3">
      <v-btn color="primary" size="small" :loading="busy" @click="save">Enable selected</v-btn>
      <v-spacer />
      <v-alert
        v-if="message"
        :type="messageType"
        variant="tonal"
        density="compact"
        class="mb-0"
      >
        {{ message }}
      </v-alert>
    </div>

    <v-expansion-panels v-if="isAdmin" variant="accordion" class="mt-4">
      <v-expansion-panel title="Install plugins" @click="loadAvailable">
        <v-expansion-panel-text>
          <v-alert v-if="!installerEnabled" type="info" variant="tonal" density="compact">
            The plugin installer is disabled in the server configuration.
          </v-alert>
          <template v-else>
            <div class="text-subtitle-2 mb-1">
              Available to install ({{ installablePlugins.length }})
            </div>
            <v-list density="compact" class="available-plugins">
              <v-list-item
                v-for="plugin in installablePlugins"
                :key="plugin.name"
              >
                <v-list-item-title>{{ plugin.name }}</v-list-item-title>
                <v-list-item-subtitle>{{ plugin.description }}</v-list-item-subtitle>
                <template #append>
                  <v-btn
                    size="small"
                    variant="tonal"
                    :disabled="busy"
                    @click="install(plugin.name)"
                  >
                    Install
                  </v-btn>
                </template>
              </v-list-item>
              <v-list-item v-if="availablePlugins.length === 0">
                <v-list-item-title>
                  No plugins available — the registry returned no entries.
                </v-list-item-title>
              </v-list-item>
              <v-list-item v-else-if="installablePlugins.length === 0">
                <v-list-item-title>
                  Nothing left to install — every plugin in the registry is already installed.
                </v-list-item-title>
              </v-list-item>
            </v-list>

            <template v-if="alreadyInstalledAvailable.length > 0">
              <div class="text-subtitle-2 mt-4 mb-1">
                Already installed ({{ alreadyInstalledAvailable.length }})
              </div>
              <v-list density="compact" class="installed-plugins">
                <v-list-item
                  v-for="plugin in alreadyInstalledAvailable"
                  :key="`installed-${plugin.name}`"
                >
                  <v-list-item-title>{{ plugin.name }}</v-list-item-title>
                  <v-list-item-subtitle>{{ plugin.description }}</v-list-item-subtitle>
                  <template #append>
                    <v-chip color="success" size="x-small" variant="tonal">Installed</v-chip>
                  </template>
                </v-list-item>
              </v-list>
            </template>
          </template>
        </v-expansion-panel-text>
      </v-expansion-panel>

      <v-expansion-panel title="Local plugin maintenance">
        <v-expansion-panel-text>
          <div class="d-flex flex-wrap ga-2 mb-3">
            <v-btn size="small" variant="tonal" :loading="busy" @click="checkUpdates">Check for updates</v-btn>
            <v-btn
              size="small"
              variant="tonal"
              :loading="busy"
              :disabled="localPlugins.length === 0"
              @click="updatePlugins()"
            >
              Update all local plugins
            </v-btn>
          </div>
          <v-alert v-if="updateResult" type="info" variant="tonal" density="compact" class="mb-3">
            {{ updateResult }}
          </v-alert>
          <v-list density="compact">
            <v-list-item v-for="plugin in localPlugins" :key="plugin.name">
              <v-list-item-title>
                {{ plugin.name }}
                <v-chip
                  v-if="hasPendingUpdate(plugin.name)"
                  size="x-small"
                  color="warning"
                  variant="tonal"
                  class="ml-2"
                >
                  Update available
                </v-chip>
              </v-list-item-title>
              <template #append>
                <v-btn
                  v-if="hasPendingUpdate(plugin.name)"
                  size="small"
                  variant="tonal"
                  color="warning"
                  :disabled="busy"
                  @click="updatePlugins([plugin.name])"
                >
                  Update
                </v-btn>
                <v-btn size="small" variant="text" @click="clearData(plugin.name)">Clear data</v-btn>
                <v-btn size="small" variant="text" color="error" @click="uninstall(plugin.name)">Uninstall</v-btn>
              </template>
            </v-list-item>
            <v-list-item v-if="localPlugins.length === 0">
              <v-list-item-title>No local plugins installed.</v-list-item-title>
            </v-list-item>
          </v-list>
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useTransientRef } from '../../composables/useTransientRef';
import api from '../../api/client';
import type { PluginInfo } from '../../api/client';
import type { AvailablePlugin } from '../../api/legacyEndpoints';
import {
  describePluginUpdates,
  normalisePluginName,
  resolveInstalledPlugin,
  retainInstalledPlugins,
  summarisePluginUpdates,
} from '../../utils/pluginUpdates';

const emit = defineEmits<{
  (e: 'notify', text: string, type: 'success' | 'error' | 'info'): void;
}>();

const plugins = ref<PluginInfo[]>([]);
// The user-enabled set being edited; system plugins are excluded because
// setplugins only manages the per-user list.
const enabled = ref(new Set<string>());
const search = ref('');
const loading = ref(false);
const busy = ref(false);
const message = useTransientRef();
const messageType = ref<'success' | 'error' | 'info'>('success');

/** Show the result inline and as an app-wide snackbar: the plugin list is
 *  scrollable, so the alert at the bottom is often off-screen. */
function notify(text: string, type: 'success' | 'error' | 'info' = 'success'): void {
  message.value = text;
  messageType.value = type;
  emit('notify', text, type);
}
const isAdmin = ref(false);
const installerEnabled = ref(false);
const availablePlugins = ref<AvailablePlugin[]>([]);
const availableLoaded = ref(false);
const updateResult = ref('');
/** Local plugins with commits behind their upstream, as last reported. */
const pendingUpdates = ref(new Set<string>());

const localPlugins = computed(() => plugins.value.filter((plugin) => plugin.is_local));

/** Every plugin this instance already has, bundled and local. */
const installedNames = computed(
  () => new Set(plugins.value.map((plugin) => normalisePluginName(plugin.name)))
);

/**
 * Whether a registry entry is already installed. The registry names an entry
 * after its upstream repository and lists the local class name among its
 * topics, so the names rarely match directly — the legacy installer
 * (`js/PrefHelpers.js`) matches topics for the same reason.
 */
function isInstalledFromRegistry(plugin: AvailablePlugin): boolean {
  if (installedNames.value.has(normalisePluginName(plugin.name))) return true;
  return plugin.topics.some((topic) => installedNames.value.has(normalisePluginName(topic)));
}

/** Registry entries that can still be installed. */
const installablePlugins = computed(() =>
  availablePlugins.value.filter((plugin) => !isInstalledFromRegistry(plugin))
);

/** Registry entries that are already installed, listed for reference only. */
const alreadyInstalledAvailable = computed(() =>
  availablePlugins.value.filter((plugin) => isInstalledFromRegistry(plugin))
);

/** Whether the last check found an update for this plugin. The check reports
 *  directories while this list reports class names, so resolve each pending
 *  name onto an installed plugin first. */
function hasPendingUpdate(name: string): boolean {
  const installed = localPlugins.value.map((plugin) => plugin.name);
  return [...pendingUpdates.value].some(
    (pending) => resolveInstalledPlugin(pending, installed) === name
  );
}

const filteredPlugins = computed(() => {
  const query = search.value.trim().toLowerCase();
  if (!query) return plugins.value;
  return plugins.value.filter(
    (p) =>
      p.name.toLowerCase().includes(query) ||
      p.description.toLowerCase().includes(query)
  );
});

onMounted(load);

async function load(): Promise<void> {
  loading.value = true;
  try {
    const response = await api.getPluginsList();
    if (response.status === 0) {
      plugins.value = response.content.plugins;
      isAdmin.value = response.content.isAdmin;
      enabled.value = new Set(
        response.content.plugins.filter((p) => p.user_enabled).map((p) => p.name)
      );
      // An uninstall removes a plugin that the last check may have listed.
      pendingUpdates.value = retainInstalledPlugins(
        pendingUpdates.value,
        response.content.plugins.filter((p) => p.is_local).map((p) => p.name)
      );

      const params = await api.getInitParams();
      if (params.status === 0) {
        installerEnabled.value = Boolean(params.content.enable_plugin_installer);
      }
    } else {
      notify(response.error ?? 'Failed to load plugins', 'error');
    }
  } catch (err) {
    console.error('Failed to load plugins:', err);
    notify('Failed to load plugins', 'error');
  } finally {
    loading.value = false;
  }
}

function toggle(plugin: PluginInfo, checked: boolean): void {
  if (plugin.is_system) return;
  const next = new Set(enabled.value);
  if (checked) {
    next.add(plugin.name);
  } else {
    next.delete(plugin.name);
  }
  enabled.value = next;
  notify(
    `${plugin.name} will be ${checked ? 'enabled' : 'disabled'}. Click "Enable selected" to apply.`,
    'info'
  );
}

async function save(): Promise<void> {
  busy.value = true;
  try {
    const response = await api.setEnabledPlugins([...enabled.value]);
    if (response.status === 0) {
      notify('Plugins updated. Reload the page to apply.', 'success');
    } else {
      notify(response.error ?? 'Failed to save plugins', 'error');
    }
  } catch (err) {
    console.error('Failed to save plugins:', err);
    notify('Failed to save plugins', 'error');
  } finally {
    busy.value = false;
  }
}

async function loadAvailable(): Promise<void> {
  if (availableLoaded.value || !installerEnabled.value) return;
  try {
    const response = await api.getAvailablePlugins();
    if (response.status === 0) {
      availablePlugins.value = response.content;
      availableLoaded.value = true;
    } else {
      notify(response.error ?? 'Failed to load available plugins', 'error');
    }
  } catch (err) {
    console.error('Failed to load available plugins:', err);
    notify('Failed to load available plugins', 'error');
  }
}

async function install(name: string): Promise<void> {
  if (installedNames.value.has(normalisePluginName(name))) {
    notify(`${name} is already installed.`, 'info');
    return;
  }
  busy.value = true;
  try {
    const previous = new Set(plugins.value.map((plugin) => plugin.name));
    const response = await api.installPlugin(name);

    if (response.status !== 0) {
      notify(response.error ?? `Failed to install ${name}`, 'error');
      return;
    }

    // Refresh the list first: the installer names the plugin after its PHP
    // class, which can differ from the marketplace name we passed in.
    await load();
    const installedName =
      plugins.value.find((plugin) => plugin.name === name)?.name ??
      plugins.value.find((plugin) => !previous.has(plugin.name))?.name ??
      name;

    // Newly installed plugins should be usable immediately: enable the plugin
    // for this user instead of leaving it unticked until the next save.
    const next = new Set(enabled.value);
    next.add(installedName);
    enabled.value = next;

    const enableResponse = await api.setEnabledPlugins([...next]);
    if (enableResponse.status === 0) {
      notify(`Installed and enabled ${installedName}. Reload the page to apply.`, 'success');
      await load();
    } else {
      notify(
        `Installed ${installedName}, but could not enable it: ` +
          (enableResponse.error ?? 'unknown error'),
        'error'
      );
    }
  } catch (err) {
    console.error('Failed to install plugin:', err);
    notify(`Failed to install ${name}`, 'error');
  } finally {
    busy.value = false;
  }
}

async function checkUpdates(): Promise<void> {
  busy.value = true;
  try {
    const names = await fetchPendingUpdates();
    pendingUpdates.value = new Set(names);
    updateResult.value = names.length
      ? `Updates available for: ${names.join(', ')}.`
      : // An empty answer also covers a plugin whose `git fetch` failed, so
        // this must not claim that every plugin is current.
        'No plugin updates were reported.';
    notify(updateResult.value, names.length ? 'info' : 'success');
  } catch (err) {
    console.error('Failed to check for plugin updates:', err);
    updateResult.value = 'Failed to check for updates';
    notify(updateResult.value, 'error');
  } finally {
    busy.value = false;
  }
}

/** Local plugins the backend reports as behind their upstream. */
async function fetchPendingUpdates(): Promise<string[]> {
  const response = await api.checkForPluginUpdates();
  if (response.status !== 0) throw new Error(response.error ?? 'Failed to check for updates');
  return response.content.map((entry) => entry.plugin);
}

async function updatePlugins(names?: string[]): Promise<void> {
  busy.value = true;
  try {
    // No names means "everything the backend finds behind its upstream", which
    // works even when the update check is disabled by configuration.
    const response = await api.updateLocalPlugins(names ?? []);
    if (response.status !== 0) {
      updateResult.value = response.error ?? 'Failed to update plugins';
      notify(updateResult.value, 'error');
      return;
    }

    const summary = summarisePluginUpdates(response.content);
    updateResult.value = describePluginUpdates(summary) || 'No plugins were updated.';
    notify(updateResult.value, summary.failed.length ? 'error' : 'success');

    try {
      pendingUpdates.value = new Set(await fetchPendingUpdates());
    } catch {
      // The check is optional (it can be disabled by configuration), so keep
      // what we know and only drop the plugins this run just handled.
      const handled = new Set([...summary.updated, ...summary.unchanged]);
      pendingUpdates.value = new Set(
        [...pendingUpdates.value].filter((name) => !handled.has(name))
      );
    }
    await load();
  } catch (err) {
    console.error('Failed to update local plugins:', err);
    updateResult.value = 'Failed to update plugins';
    notify(updateResult.value, 'error');
  } finally {
    busy.value = false;
  }
}

async function clearData(name: string): Promise<void> {
  try {
    const response = await api.clearPluginData(name);
    notify(
      response.status === 0 ? `Cleared data for ${name}` : response.error ?? 'Failed to clear plugin data',
      response.status === 0 ? 'success' : 'error'
    );
  } catch (err) {
    console.error('Failed to clear plugin data:', err);
    notify('Failed to clear plugin data', 'error');
  }
}

async function uninstall(name: string): Promise<void> {
  try {
    const response = await api.uninstallPlugin(name);
    notify(
      response.status === 0 ? `Uninstalled ${name}` : response.error ?? `Failed to uninstall ${name}`,
      response.status === 0 ? 'success' : 'error'
    );
    await load();
  } catch (err) {
    console.error('Failed to uninstall plugin:', err);
    notify(`Failed to uninstall ${name}`, 'error');
  }
}
</script>

<style scoped>
.plugin-list {
  max-height: 45vh;
  overflow-y: auto;
}
</style>
