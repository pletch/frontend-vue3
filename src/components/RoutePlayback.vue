<template>
  <div v-if="history.length > 0" :class="containerClass">
    <button
      @click="togglePlayback"
      class="touch-target shrink-0 text-primary hover:text-blue-600 dark:text-gray-100 dark:hover:text-blue-300 focus:outline-none transition-colors"
      type="button"
      :title="isPlaying ? $t('Pause') : $t('Play')"
    >
      <PlayIcon v-if="!isPlaying" class="w-6 h-6" />
      <PauseIcon v-else class="w-6 h-6" />
    </button>
    <div class="flex flex-col flex-1 min-w-0 sm:w-64 sm:flex-none">
      <input
        type="range"
        :min="0"
        :max="history.length - 1"
        v-model.number="currentIndex"
        class="w-full h-6 accent-primary"
        :aria-label="$t('Playback position')"
        @input="pausePlayback"
      />
      <div
        v-if="currentTime"
        class="flex items-center justify-center gap-2 text-xs text-gray-500 dark:text-gray-300 mt-1"
      >
        <span class="truncate">{{ currentTime }}</span>
        <span class="shrink-0">{{ $t("Speed") }}</span>
        <select
          v-model.number="playbackSpeed"
          class="rounded border border-gray-300 bg-white text-gray-700 px-1 py-0.5 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-200"
          :aria-label="$t('Playback speed')"
        >
          <option :value="0.25">0.25×</option>
          <option :value="0.5">0.5×</option>
          <option :value="0.75">0.75×</option>
          <option :value="1">1×</option>
          <option :value="1.5">1.5×</option>
          <option :value="2">2×</option>
        </select>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from "vue";
import { useLocationStore } from "@/store/location";
import { PlayIcon, PauseIcon } from "lucide-vue-next";

const locationStore = useLocationStore();

// Sits above the map attribution and clear of the home indicator on phones,
// and spans the width on small screens rather than using a fixed slider width.
import { headerBottom } from "@/ui";
import { useWindowSize } from "@vueuse/core";
const { width, height } = useWindowSize();
const bottomHeaderActive = computed(
  () => headerBottom.value && width.value < 640 && height.value > width.value,
);
const containerClass = computed(() =>
  [
    bottomHeaderActive.value
      ? "fixed bottom-[4.5rem]"
      : "fixed safe-inset-bottom",
    "left-1/2 -translate-x-1/2 z-[1000]",
    "w-[calc(100%-1.5rem)] max-w-md sm:w-auto",
    "flex items-center gap-3 sm:gap-4",
    "rounded-full border px-4 sm:px-6 py-3 shadow-xl",
    "bg-white border-gray-200",
    "dark:bg-gray-800 dark:border-gray-700",
  ].join(" ")
);
const isPlaying = ref(false);
const currentIndex = ref(0);
let interval: ReturnType<typeof setInterval> | null = null;

// The store owns this derivation so that components do not need to know how
// changes to the (columnar, in-place mutated) history are signalled.
const history = computed(() => locationStore.selectedDeviceHistory);

// Locations are materialised one at a time from columnar storage, which is all
// playback ever needs.
const currentPoint = computed(() =>
  history.value.track ? history.value.track.at(currentIndex.value) : null
);

const currentTime = computed(() =>
  currentPoint.value
    ? new Date(currentPoint.value.tst * 1000).toLocaleString()
    : ""
);

// Playback speed factor; the base rate is 100 ms per point.
const playbackSpeed = ref(1);

const pausePlayback = () => {
  isPlaying.value = false;
  if (interval) clearInterval(interval);
  interval = null;
};

const startInterval = () => {
  if (interval) clearInterval(interval);
  const delay = Math.max(10, Math.round(100 / playbackSpeed.value));
  interval = setInterval(() => {
    if (currentIndex.value < history.value.length - 1) {
      currentIndex.value++;
    } else {
      pausePlayback();
    }
  }, delay);
};

const togglePlayback = () => {
  if (isPlaying.value) {
    pausePlayback();
  } else {
    if (currentIndex.value >= history.value.length - 1) {
      currentIndex.value = 0;
    }
    isPlaying.value = true;
    startInterval();
  }
};

// Changing the speed during playback restarts the interval with the new delay.
watch(playbackSpeed, () => {
  if (isPlaying.value) startInterval();
});

onUnmounted(() => {
  if (interval) clearInterval(interval);
});

watch(currentIndex, () => {
  if (currentPoint.value) {
    locationStore.playbackPoint = currentPoint.value;
  }
});

watch(history, (next) => {
  if (next.length === 0) {
    pausePlayback();
    locationStore.playbackPoint = null;
  } else if (currentIndex.value >= next.length) {
    currentIndex.value = 0;
  }
});
</script>
