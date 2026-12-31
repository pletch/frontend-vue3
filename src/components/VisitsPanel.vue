<template>
  <section :class="containerClass" :aria-label="$t('visits.title')">
    <div class="flex items-center justify-between gap-2">
      <h2 class="font-semibold text-sm text-gray-800 dark:text-gray-100">
        {{ $t("visits.title") }}
      </h2>
      <button
        type="button"
        class="text-gray-500 hover:text-gray-700 dark:hover:text-gray-200 text-lg leading-none"
        :aria-label="$t('Close')"
        @click="locationStore.visitPlace = null"
      >
        ×
      </button>
    </div>

    <ul v-if="visits.length > 0" class="mt-1 -mx-2 max-h-56 overflow-y-auto">
      <li
        v-for="visit in visits"
        :key="`${visit.user}/${visit.device}/${visit.from}`"
      >
        <button
          type="button"
          class="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-700"
          :title="$t('visits.show')"
          @click="show(visit)"
        >
          <span class="block text-gray-800 dark:text-gray-100">
            {{ formatPeriod(visit) }}
          </span>
          <span class="block text-xs text-gray-500 dark:text-gray-400">
            {{ describe(visit) }}
          </span>
        </button>
      </li>
    </ul>

    <p
      class="mt-1 text-xs text-gray-600 dark:text-gray-300"
      role="status"
      aria-live="polite"
    >
      <template v-if="error">{{ $t("visits.error") }} {{ error }}</template>
      <template v-else-if="searching">{{ progress }}</template>
      <template v-else-if="complete">
        {{ visits.length > 0 ? $t("visits.noMore") : $t("visits.none") }}
      </template>
    </p>
    <button
      v-if="!searching && !complete"
      type="button"
      class="mt-1 text-xs font-medium text-primary hover:underline dark:text-gray-100"
      @click="search"
    >
      {{ error ? $t("visits.retry") : $t("visits.more") }}
    </button>
  </section>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import * as api from "@/api";
import type { DateRange } from "@/dateRange";
import { wholeDays } from "@/dateRange";
import { useLocationStore } from "@/store/location";
import { humanReadableDuration } from "@/util";
import { searchVisits } from "@/visits";
import type { DeviceVisit, VisitsPage } from "@/visits";

/** How many visits to look for at a time. */
const BATCH = 10;

const emit = defineEmits<{ "select-range": [range: DateRange] }>();
const locationStore = useLocationStore();
const { t, locale } = useI18n();

const containerClass = [
  "fixed above-playback left-1/2 -translate-x-1/2 z-[1000]",
  "w-[calc(100%-1.5rem)] max-w-md",
  "rounded-xl border px-4 py-3 shadow-xl",
  "bg-white border-gray-200",
  "dark:bg-gray-800 dark:border-gray-700",
].join(" ");

const visits = ref<DeviceVisit[]>([]);
const searching = ref(false);
const complete = ref(false);
const error = ref("");
const searchedTo = ref<number | null>(null);

// Searching several devices, it has to be said whose visit it was.
const devices = ref<{ user: User; device: Device }[]>([]);

let controller = new AbortController();
let found: ReturnType<typeof searchVisits> | null = null;

/** Look for the next few visits. */
const search = async () => {
  if (!found) return;
  const current = found;
  const { signal } = controller;
  searching.value = true;
  error.value = "";
  try {
    for (let i = 0; i < BATCH; i++) {
      const { value, done } = await current.next();
      if (signal.aborted) return;
      if (done) {
        complete.value = true;
        break;
      }
      visits.value.push(value);
    }
  } catch (caught) {
    if (signal.aborted) return;
    error.value = (caught as Error).message;
    // A generator that has thrown is finished, so another try starts over.
    start(false);
  }
  searching.value = false;
};

/**
 * Prepare a search of the place that was asked about.
 *
 * @param clear Whether to forget what was found
 */
function start(clear: boolean) {
  controller.abort();
  controller = new AbortController();
  const { signal } = controller;
  const place = locationStore.visitPlace;
  if (!place) return;

  devices.value = locationStore.selectedDevices;
  const seen = clear ? [] : visits.value;
  let last: DeviceVisit | undefined = seen[seen.length - 1];
  if (clear) {
    visits.value = [];
    complete.value = false;
    searchedTo.value = null;
  }
  const all = searchVisits(
    devices.value,
    (user, device, cursor): Promise<VisitsPage> =>
      api.getVisits(user, device, place, {
        cursor,
        limit: BATCH,
        accuracy: locationStore.minAccuracy,
        fetchOptions: { signal },
      }),
    (until) => {
      if (!signal.aborted) searchedTo.value = until;
    }
  );
  found = (async function* () {
    for await (const visit of all) {
      // After an error: skip what is on the list already.
      if (last) {
        const { user, device, from } = last;
        if (
          visit.user === user &&
          visit.device === device &&
          visit.from === from
        ) {
          last = undefined;
        }
        continue;
      }
      yield visit;
    }
  })();
}

watch(
  () => locationStore.visitPlace,
  () => {
    start(true);
    void search();
  },
  { immediate: true }
);
onUnmounted(() => controller.abort());

const progress = computed(() =>
  searchedTo.value === null
    ? t("visits.searching")
    : t("visits.searchedTo", {
        month: new Date(searchedTo.value * 1000).toLocaleDateString(
          locale.value,
          { month: "long", year: "numeric" }
        ),
      })
);

const formatPeriod = ({ from, to }: DeviceVisit): string =>
  new Intl.DateTimeFormat(locale.value, {
    dateStyle: "medium",
    timeStyle: "short",
  }).formatRange(from * 1000, to * 1000);

const describe = ({ user, device, from, to, ongoing }: DeviceVisit): string =>
  [
    to - from < 60
      ? t("visits.passing")
      : humanReadableDuration(to - from, locale.value),
    ongoing && t("visits.ongoing"),
    devices.value.length > 1 && `${user} / ${device}`,
  ]
    .filter(Boolean)
    .join(" · ");

const show = ({ from, to }: DeviceVisit) =>
  emit(
    "select-range",
    wholeDays([new Date(from * 1000), new Date(to * 1000)])
  );
</script>
