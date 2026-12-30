<template>
  <div ref="root" :class="containerClass" :style="dragStyle">
    <div
      class="flex items-center justify-between gap-2 cursor-move select-none touch-none"
      @pointerdown="onDragStart"
    >
      <span class="font-semibold text-sm text-gray-800 dark:text-gray-100">
        {{ $t("Statistics") }}
      </span>
      <button
        v-if="zoomed"
        type="button"
        class="ml-auto text-xs font-medium text-primary hover:underline dark:text-gray-100"
        @pointerdown.stop
        @click="emit('reset-zoom')"
      >
        {{ $t("Reset zoom") }}
      </button>
      <button
        type="button"
        class="text-gray-500 hover:text-gray-700 text-lg leading-none"
        :aria-label="$t('Close')"
        @pointerdown.stop
        @click="emit('close')"
      >
        ×
      </button>
    </div>
    <div v-if="!track" class="text-xs text-gray-500 mt-2">
      {{ $t("Select user and device for statistics") }}
    </div>
    <template v-else>
      <svg
        ref="svgEl"
        :viewBox="`0 0 ${width} ${height + 24}`"
        class="w-full mt-2 cursor-crosshair select-none touch-none"
        @pointerdown="onSelectStart"
        @pointermove="onMove"
        @pointerup="onSelectEnd"
        @pointercancel="selection = null"
        @pointerleave="onLeave"
      >
        <!-- Altitude as filled, terrain-like area; speed as a line through the
             averages, over a band reaching the recorded extremes. -->
        <path :d="altAreaPath" fill="#93c5fd" fill-opacity="0.4" />
        <path :d="speedBandPath" fill="#eab308" fill-opacity="0.3" />
        <path
          :d="speedPath"
          fill="none"
          stroke="#eab308"
          stroke-width="2.5"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
        <rect
          v-if="selectionBox"
          :x="selectionBox.x"
          y="0"
          :width="selectionBox.width"
          :height="height"
          class="fill-primary dark:fill-white"
          fill-opacity="0.2"
        />
        <line
          v-if="playbackX !== null"
          :x1="playbackX"
          :x2="playbackX"
          y1="0"
          :y2="height"
          stroke="#16a34a"
          stroke-width="2"
        />
        <line
          v-if="hoverX !== null"
          :x1="hoverX"
          :x2="hoverX"
          y1="0"
          :y2="height"
          stroke="#9ca3af"
          stroke-dasharray="3,3"
        />
        <!-- Axis values: altitude left, speed right, time bottom. -->
        <text
          v-for="tick in altTicks"
          :key="'a' + tick.v"
          :x="4"
          :y="tick.y"
          class="fill-gray-500 dark:fill-white"
          :font-size="axisFontSize"
        >
          {{ tick.label }}
        </text>
        <text
          v-for="tick in speedTicks"
          :key="'s' + tick.v"
          :x="width - 4"
          :y="tick.y"
          text-anchor="end"
          class="fill-gray-500 dark:fill-white"
          :font-size="axisFontSize"
        >
          {{ tick.label }}
        </text>
        <text
          :x="4"
          :y="height + 16"
          class="fill-gray-500 dark:fill-white"
          :font-size="axisFontSize"
        >
          {{ startTimeLabel }}
        </text>
        <text
          :x="width / 2"
          :y="height + 16"
          text-anchor="middle"
          class="fill-gray-500 dark:fill-white"
          :font-size="axisFontSize"
        >
          {{ midTimeLabel }}
        </text>
        <text
          :x="width - 4"
          :y="height + 16"
          text-anchor="end"
          class="fill-gray-500 dark:fill-white"
          :font-size="axisFontSize"
        >
          {{ endTimeLabel }}
        </text>
      </svg>
      <div class="flex justify-between text-xs mt-1">
        <span class="text-blue-600 dark:text-blue-300">
          {{ $t("Altitude") }} Ø {{ avgAltLabel }}
        </span>
        <span class="text-yellow-600 dark:text-yellow-300">
          {{ $t("Speed") }} Ø {{ avgSpeedLabel }}
        </span>
      </div>
      <div
        v-if="hoverPoint"
        class="text-xs text-gray-600 dark:text-gray-300 mt-1"
      >
        {{ hoverTime }} · {{ $t("Altitude") }}: {{ hoverAlt }} ·
        {{ $t("Speed") }}: {{ hoverSpeed }}
      </div>
      <div v-else class="text-xs text-gray-500 dark:text-gray-400 mt-1">
        {{ $t("Drag across the graph to zoom in") }}
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { useResizeObserver } from "@vueuse/core";
import { useLocationStore } from "@/store/location";
import { nearestIndex, selectedRange, summarize } from "@/stats";
import type { StatsSeries } from "@/stats";
import type { DateRange } from "@/dateRange";
import { humanReadableAltitude, humanReadableSpeed } from "@/util";

defineProps<{ zoomed: boolean }>();
const emit = defineEmits<{
  close: [];
  "select-range": [range: DateRange];
  "reset-zoom": [];
}>();
const locationStore = useLocationStore();

const width = 600;
const height = 160;
const maxPoints = 300;
// Vertical amplitude: 80% of the graph height, slightly raised, so the curves
// look less "spiky" and leave room for the axis labels.
const amp = 0.8;
const yBase = height * 0.9;

import { headerBottom } from "@/ui";
import { useWindowSize } from "@vueuse/core";
const { width: winWidth, height: winHeight } = useWindowSize();
const bottomHeaderActive = computed(
  () =>
    headerBottom.value && winWidth.value < 640 && winHeight.value > winWidth.value,
);
const containerClass = computed(() =>
  [
    bottomHeaderActive.value ? "fixed bottom-40" : "fixed bottom-28",
    "left-1/2 -translate-x-1/2 z-[1000]",
    "w-[calc(100%-1.5rem)] max-w-2xl",
    "rounded-xl border px-4 py-3 shadow-xl",
    "bg-white border-gray-200",
    "dark:bg-gray-800 dark:border-gray-700",
  ].join(" ")
);

const root = ref<HTMLElement | null>(null);
const svgEl = ref<SVGSVGElement | null>(null);
const svgDisplayWidth = ref(width);
// The graph only exists once a device is selected, which can be after the
// panel was opened, so follow the element rather than reading it on mount.
useResizeObserver(svgEl, () => {
  if (svgEl.value) {
    svgDisplayWidth.value = svgEl.value.getBoundingClientRect().width;
  }
});
// Keep axis text readable on small screens: express the font size in viewBox
// units so it stays ~11px on screen regardless of SVG scaling.
const axisFontSize = computed(() =>
  Math.max(10, Math.min(26, (11 * width) / (svgDisplayWidth.value || width))),
);
const dragStyle = ref<Record<string, string>>({});
let dragStart: {
  pointerX: number;
  pointerY: number;
  left: number;
  top: number;
} | null = null;

const onDragStart = (event: PointerEvent) => {
  if (!root.value) return;
  const rect = root.value.getBoundingClientRect();
  dragStart = {
    pointerX: event.clientX,
    pointerY: event.clientY,
    left: rect.left,
    top: rect.top,
  };
  dragStyle.value = {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    bottom: "auto",
    transform: "none",
  };
  window.addEventListener("pointermove", onDragMove);
  window.addEventListener("pointerup", onDragEnd);
};

const onDragMove = (event: PointerEvent) => {
  if (!dragStart) return;
  dragStyle.value = {
    ...dragStyle.value,
    left: `${dragStart.left + (event.clientX - dragStart.pointerX)}px`,
    top: `${dragStart.top + (event.clientY - dragStart.pointerY)}px`,
  };
};

const onDragEnd = () => {
  dragStart = null;
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", onDragEnd);
};

// Wrapped, because the track is mutated in place: a new object is what tells
// the computeds below that its contents changed.
const history = computed(() => locationStore.selectedDeviceHistory);
const track = computed(() =>
  history.value.length > 0 ? history.value.track : null,
);

const altitude = computed(() => {
  const { track, length } = history.value;
  return track && length ? summarize(track, "alt", maxPoints) : null;
});
const speed = computed(() => {
  const { track, length } = history.value;
  return track && length ? summarize(track, "vel", maxPoints) : null;
});

const timeRange = computed(() => {
  const { track, length } = history.value;
  return track && length
    ? { start: track.tst[0], end: track.tst[length - 1] }
    : { start: 0, end: 0 };
});

const xAt = (tst: number) => {
  const { start, end } = timeRange.value;
  return ((tst - start) / (end - start || 1)) * width;
};
const yAt = (value: number, { min, max }: StatsSeries) =>
  yBase - ((value - min) / (max - min || 1)) * height * amp;

const altAreaPath = computed(() => {
  const series = altitude.value;
  if (!series) return "";
  const { points } = series;
  const line = points.map((p) => `L ${xAt(p.tst)} ${yAt(p.mean, series)}`);
  const last = points[points.length - 1];
  return [
    `M ${xAt(points[0].tst)} ${height}`,
    ...line,
    `L ${xAt(last.tst)} ${height} Z`,
  ].join(" ");
});

const speedPath = computed(() => {
  const series = speed.value;
  if (!series) return "";
  return series.points
    .map((p, i) => `${i ? "L" : "M"} ${xAt(p.tst)} ${yAt(p.mean, series)}`)
    .join(" ");
});

const speedBandPath = computed(() => {
  const series = speed.value;
  if (!series) return "";
  const { points } = series;
  const top = points.map((p) => `${xAt(p.tst)} ${yAt(p.max, series)}`);
  const bottom = points.map((p) => `${xAt(p.tst)} ${yAt(p.min, series)}`);
  return `M ${[...top, ...bottom.reverse()].join(" L ")} Z`;
});

// Axis values at the scaled y positions: min, mid and max, or just the one
// when the value never changes. None at all without any recorded values.
const ticks = (
  series: StatsSeries | null,
  format: (value: number) => string,
) => {
  if (!series) return [];
  const { min, max } = series;
  const values = min === max ? [min] : [min, (min + max) / 2, max];
  return values.map((v) => ({ v, y: yAt(v, series), label: format(v) }));
};

const formatAltitude = (value: number | undefined) =>
  value === undefined ? "–" : humanReadableAltitude(value, locationStore.units);
const formatSpeed = (value: number | undefined) =>
  value === undefined ? "–" : humanReadableSpeed(value, locationStore.units);

const altTicks = computed(() => ticks(altitude.value, formatAltitude));
const speedTicks = computed(() => ticks(speed.value, formatSpeed));

const formatShort = (tst: number) =>
  new Date(tst * 1000).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const startTimeLabel = computed(() => formatShort(timeRange.value.start));
const endTimeLabel = computed(() => formatShort(timeRange.value.end));
const midTimeLabel = computed(() =>
  formatShort((timeRange.value.start + timeRange.value.end) / 2),
);

const avgAltLabel = computed(() => formatAltitude(altitude.value?.mean));
const avgSpeedLabel = computed(() => formatSpeed(speed.value?.mean));

const playbackX = computed(() => {
  const point = locationStore.playbackPoint;
  const { start, end } = timeRange.value;
  return point && point.tst >= start && point.tst <= end
    ? xAt(point.tst)
    : null;
});

// Hovering is kept as an instant rather than an index, so it stays valid when
// the history is replaced underneath the pointer.
const hoverTst = ref<number | null>(null);
/** The instant under the pointer, kept within the graph. */
const tstAt = (event: PointerEvent): number => {
  const rect = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
  const { start, end } = timeRange.value;
  const position = (event.clientX - rect.left) / (rect.width || 1);
  return start + Math.min(1, Math.max(0, position)) * (end - start);
};

// A drag this short, in pixels, is a click or tap rather than a selection.
const MIN_DRAG = 8;
const selection = ref<{ clientX: number; from: number; to: number } | null>(
  null,
);

const onSelectStart = (event: PointerEvent) => {
  hoverTst.value = tstAt(event);
  if (!event.isPrimary || event.button !== 0) return;
  // Captured, so that the drag can leave the graph and still be finished.
  (event.currentTarget as SVGSVGElement).setPointerCapture(event.pointerId);
  const tst = tstAt(event);
  selection.value = { clientX: event.clientX, from: tst, to: tst };
};
const onMove = (event: PointerEvent) => {
  hoverTst.value = tstAt(event);
  if (selection.value && event.isPrimary) {
    selection.value = { ...selection.value, to: hoverTst.value };
  }
};
const onSelectEnd = (event: PointerEvent) => {
  const selected = selection.value;
  if (!selected || !event.isPrimary) return;
  selection.value = null;
  if (!track.value || Math.abs(event.clientX - selected.clientX) < MIN_DRAG) {
    return;
  }
  const range = selectedRange(track.value, selected.from, tstAt(event));
  if (range) emit("select-range", range);
};
const onLeave = (event: PointerEvent) => {
  // A finger always leaves when lifted; keep showing what was tapped.
  if (event.pointerType !== "touch") hoverTst.value = null;
};

const selectionBox = computed(() => {
  if (!selection.value) return null;
  const a = xAt(selection.value.from);
  const b = xAt(selection.value.to);
  return { x: Math.min(a, b), width: Math.abs(b - a) };
});

/** The recorded point nearest to the pointer. */
const hoverPoint = computed(() => {
  const { track, length } = history.value;
  return track && length && hoverTst.value !== null
    ? track.at(nearestIndex(track, hoverTst.value))
    : null;
});
const hoverX = computed(() =>
  hoverPoint.value ? xAt(hoverPoint.value.tst) : null,
);
const hoverTime = computed(() =>
  hoverPoint.value
    ? new Date(hoverPoint.value.tst * 1000).toLocaleString()
    : "",
);
const hoverAlt = computed(() => formatAltitude(hoverPoint.value?.alt));
const hoverSpeed = computed(() => formatSpeed(hoverPoint.value?.vel));
</script>
