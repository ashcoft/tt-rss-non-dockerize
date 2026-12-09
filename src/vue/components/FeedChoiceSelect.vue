<template>
  <!-- A page that advertises several feeds: the backend adds nothing until one
       is chosen, so both subscribe forms show this chooser. -->
  <div v-if="feeds.length > 1">
    <v-alert type="info" variant="tonal" density="compact" class="mt-2">
      That page advertises {{ feeds.length }} feeds.
    </v-alert>
    <v-select
      :model-value="modelValue"
      :items="feeds"
      item-title="title"
      item-value="url"
      label="Feed found on that page"
      class="mt-2"
      @update:model-value="emit('update:modelValue', $event)"
    />
    <v-btn
      color="primary"
      :loading="loading"
      :disabled="!modelValue || loading"
      class="mt-2"
      @click="emit('subscribe')"
    >
      Subscribe to selected feed
    </v-btn>
  </div>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    feeds: Array<{ url: string; title: string }>;
    modelValue: string | null;
    loading?: boolean;
  }>(),
  { loading: false }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string | null): void;
  (e: 'subscribe'): void;
}>();
</script>
