<template>
  <DropdownButton
    :label="$t('Export')"
    :title="$t('Download the location history')"
    :in-place="inPlace"
  >
    <template v-if="!inPlace" #icon>
      <DownloadIcon class="w-5 h-5" aria-hidden="true" role="img" />
    </template>
    <button
      v-for="{ format, label } in EXPORT_FORMATS"
      :key="format"
      type="button"
      :class="optionClass"
      :disabled="!canExport"
      @click="run(format)"
    >
      {{ label }}
    </button>
    <p
      :class="[
        'w-[220px] border-t border-gray-200 mt-1 pt-2 px-4 pb-1',
        'text-xs leading-snug',
        error ? 'text-red-600' : 'text-gray-500',
      ]"
      role="status"
    >
      {{ message }}
    </p>
  </DropdownButton>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { DownloadIcon } from "lucide-vue-next";
import type { ExportFormat } from "@/api";
import DropdownButton from "@/components/DropdownButton.vue";
import { EXPORT_FORMATS, exportHistory } from "@/export";
import { useLocationStore } from "@/store/location";

// In place on small screens, where there is room for a label. The desktop
// header has none to spare, so it only shows the icon.
defineProps<{ inPlace: boolean }>();

const locationStore = useLocationStore();
const { t } = useI18n();

const isExporting = ref(false);
const error = ref<string | null>(null);

const targets = computed(() => locationStore.shownDevices);

// The devices with data are only known once the history has loaded.
const canExport = computed(
  () =>
    !isExporting.value &&
    !locationStore.isLoading &&
    targets.value.length > 0
);

const message = computed(() => {
  if (isExporting.value) return t("Exporting…");
  if (error.value) return t("Export failed: {error}", { error: error.value });
  if (locationStore.isLoading) return t("Loading data, please wait...");
  if (targets.value.length === 0) return t("No location history to export");
  return t("export.hint");
});

const optionClass = [
  "block w-full px-4 py-2 text-left text-sm text-gray-800 transition-colors",
  "hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed",
].join(" ");

const run = async (format: ExportFormat) => {
  isExporting.value = true;
  error.value = null;
  try {
    await exportHistory(
      targets.value,
      locationStore.startDateTime,
      locationStore.endDateTime,
      format
    );
  } catch (caught) {
    error.value = (caught as Error).message || String(caught);
  } finally {
    isExporting.value = false;
  }
};

// A failure says nothing about a different selection.
watch(
  () => [locationStore.selectedUsers, locationStore.selectedDevice],
  () => (error.value = null)
);
</script>
