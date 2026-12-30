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
        type="button"
        class="text-gray-500 hover:text-gray-700 text-lg leading-none"
        :aria-label="$t('Close')"
        @pointerdown.stop
        @click="emit('close')"
      >
        ×
      </button>
    </div>
    <div v-if="points.length === 0" class="text-xs text-gray-500 mt-2">
      {{ $t("Select user and device for statistics") }}
    </div>
    <template v-else>
      <svg
        ref="svgEl"
        :viewBox="`0 0 ${width} ${height + 24}`"
        class="w-full mt-2"
        @mousemove="onMove"
        @mouseleave="onLeave"
      >
        <!-- Altitude as filled, terrain-like area; speed as smoothed line. -->
        <path :d="altAreaPath" fill="#93c5fd" fill-opacity="0.4" />
        <path
          :d="speedPath"
          fill="none"
          stroke="#eab308"
          stroke-width="2.5"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
        <line
          v-if="playbackIndex !== null"
          :x1="playbackX"
          :x2="playbackX"
          y1="0"
          :y2="height"
          stroke="#16a34a"
          stroke-width="2"
        />
        <line
          v-if="hoverIndex !== null"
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
        <text :x="4" :y="height + 16" class="fill-gray-500 dark:fill-white" :font-size="axisFontSize">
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
        v-if="hoverIndex !== null"
        class="text-xs text-gray-600 dark:text-gray-300 mt-1"
      >
        {{ hoverTime }} · {{ $t("Altitude") }}: {{ hoverAlt }} ·
        {{ $t("Speed") }}: {{ hoverSpeed }}
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import { useLocationStore } from "@/store/location";
import { humanReadableAltitude, humanReadableSpeed } from "@/util";

const emit = defineEmits(["close"]);
const locationStore = useLocationStore();

const width = 600;
const height = 160;
const maxPoints = 600;
// Vertical amplitude: 80% of the graph height, slightly raised, so the curves
// look less "spiky" and leave room for the axis labels.
const amp = 0.8;
const yBase = height * 0.9;

const containerClass = [
  "fixed bottom-28 left-1/2 -translate-x-1/2 z-[1000]",
  "w-[calc(100%-1.5rem)] max-w-2xl",
  "rounded-xl border px-4 py-3 shadow-xl",
  "bg-white border-gray-200",
  "dark:bg-gray-800 dark:border-gray-700",
].join(" ");

const root = ref<HTMLElement | null>(null);
const svgEl = ref<SVGSVGElement | null>(null);
const svgDisplayWidth = ref(width);
let resizeObserver: ResizeObserver | null = null;
onMounted(() => {
  if (!svgEl.value) return;
  svgDisplayWidth.value = svgEl.value.getBoundingClientRect().width;
  resizeObserver = new ResizeObserver(() => {
    if (svgEl.value) {
      svgDisplayWidth.value = svgEl.value.getBoundingClientRect().width;
    }
  });
  resizeObserver.observe(svgEl.value);
});
onUnmounted(() => resizeObserver?.disconnect());
// Keep axis text readable on small screens: express the font size in viewBox
// units so it stays ~11px on screen regardless of SVG scaling.
const axisFontSize = computed(() =>
  Math.max(10, Math.min(26, (11 * width) / (svgDisplayWidth.value || width)))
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

const history = computed(() => locationStore.selectedDeviceHistory);

// Downsample long histories, then smooth with an adaptive moving average whose
// window grows with the number of points (no fixed window that can exceed the
// available data). Only `track.length` entries are populated.
const series = computed(() => {
  const track = history.value.track;
  if (!track) return null;
  const n = track.length;
  if (n === 0) return null;
  const step = n > maxPoints ? Math.ceil(n / maxPoints) : 1;
  const raw: { tst: number; alt: number; vel: number }[] = [];
  for (let i = 0; i < n; i += step) {
    raw.push({ tst: track.tst[i], alt: track.alt[i], vel: track.vel[i] });
  }
  const m = raw.length;
  const w = m >= 24 ? Math.min(7, Math.max(3, Math.floor(m / 12))) : 1;
  const smooth = (arr: number[]): number[] => {
    if (w <= 1) return arr;
    const out = new Array<number>(m).fill(NaN);
    for (let i = 0; i < m; i++) {
      let sum = 0;
      let cnt = 0;
      for (let j = Math.max(0, i - w + 1); j <= i; j++) {
        if (!Number.isNaN(arr[j])) {
          sum += arr[j];
          cnt++;
        }
      }
      if (cnt) out[i] = sum / cnt;
    }
    return out;
  };
  const alts = smooth(raw.map((r) => r.alt));
  const vels = smooth(raw.map((r) => r.vel));
  let minT = Infinity;
  let maxT = -Infinity;
  let minA = Infinity;
  let maxA = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < m; i++) {
    const tst = raw[i].tst;
    if (tst < minT) minT = tst;
    if (tst > maxT) maxT = tst;
    const alt = alts[i];
    const vel = vels[i];
    if (!Number.isNaN(alt)) {
      if (alt < minA) minA = alt;
      if (alt > maxA) maxA = alt;
    }
    if (!Number.isNaN(vel)) {
      if (vel < minV) minV = vel;
      if (vel > maxV) maxV = vel;
    }
  }
  return {
    tst: raw.map((r) => r.tst),
    alts,
    vels,
    minT,
    maxT,
    minA: minA === Infinity ? 0 : minA,
    maxA: maxA === -Infinity ? 1 : maxA,
    minV: minV === Infinity ? 0 : minV,
    maxV: maxV === -Infinity ? 1 : maxV,
  };
});

const points = computed(() => {
  const s = series.value;
  if (!s) return [];
  const spanT = s.maxT - s.minT || 1;
  const spanA = s.maxA - s.minA || 1;
  const spanV = s.maxV - s.minV || 1;
  return s.tst.map((tst, i) => {
    const alt = s.alts[i];
    const vel = s.vels[i];
    return {
      tst,
      alt,
      vel,
      x: ((tst - s.minT) / spanT) * width,
      yAlt: Number.isNaN(alt)
        ? null
        : yBase - ((alt - s.minA) / spanA) * height * amp,
      ySpeed: Number.isNaN(vel)
        ? null
        : yBase - ((vel - s.minV) / spanV) * height * amp,
    };
  });
});

const altAreaPath = computed(() => {
  const pts = points.value.filter((p) => p.yAlt !== null);
  if (!pts.length) return "";
  let d = `M ${pts[0].x} ${height}`;
  for (const p of pts) d += ` L ${p.x} ${p.yAlt}`;
  d += ` L ${pts[pts.length - 1].x} ${height} Z`;
  return d;
});

const speedPath = computed(() => {
  const pts = points.value.filter((p) => p.ySpeed !== null);
  if (!pts.length) return "";
  return pts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.ySpeed}`)
    .join(" ");
});

// Axis tick values (min / mid / max) at the scaled y positions.
const altTicks = computed(() => {
  const s = series.value;
  if (!s) return [];
  const spanA = s.maxA - s.minA || 1;
  const vals = [s.minA, (s.minA + s.maxA) / 2, s.maxA];
  return vals.map((v) => ({
    v,
    y: yBase - ((v - s.minA) / spanA) * height * amp,
    label: humanReadableAltitude(v, locationStore.units),
  }));
});

const speedTicks = computed(() => {
  const s = series.value;
  if (!s) return [];
  const spanV = s.maxV - s.minV || 1;
  const vals = [s.minV, (s.minV + s.maxV) / 2, s.maxV];
  return vals.map((v) => ({
    v,
    y: yBase - ((v - s.minV) / spanV) * height * amp,
    label: humanReadableSpeed(v, locationStore.units),
  }));
});

const formatShort = (tst: number) =>
  new Date(tst * 1000).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const startTimeLabel = computed(() =>
  series.value ? formatShort(series.value.minT) : ""
);
const endTimeLabel = computed(() =>
  series.value ? formatShort(series.value.maxT) : ""
);
const midTimeLabel = computed(() =>
  series.value ? formatShort((series.value.minT + series.value.maxT) / 2) : ""
);

const avgAltLabel = computed(() => {
  const s = series.value;
  if (!s) return "–";
  const vals = s.alts.filter((v) => !Number.isNaN(v));
  if (!vals.length) return "–";
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  return humanReadableAltitude(avg, locationStore.units);
});
const avgSpeedLabel = computed(() => {
  const s = series.value;
  if (!s) return "–";
  const vals = s.vels.filter((v) => !Number.isNaN(v));
  if (!vals.length) return "–";
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  return humanReadableSpeed(avg, locationStore.units);
});

const playbackIndex = computed(() => {
  const pp = locationStore.playbackPoint;
  if (!pp) return null;
  const idx = points.value.findIndex((p) => p.tst === pp.tst);
  return idx >= 0 ? idx : null;
});
const playbackX = computed(() =>
  playbackIndex.value === null ? 0 : points.value[playbackIndex.value].x
);

const hoverIndex = ref<number | null>(null);
const onMove = (event: MouseEvent) => {
  const svg = event.currentTarget as SVGSVGElement;
  const rect = svg.getBoundingClientRect();
  if (rect.width === 0) return;
  const relX = ((event.clientX - rect.left) / rect.width) * width;
  let best = 0;
  let bestDist = Infinity;
  points.value.forEach((p, i) => {
    const d = Math.abs(p.x - relX);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  hoverIndex.value = best;
};
const onLeave = () => {
  hoverIndex.value = null;
};
const hoverX = computed(() =>
  hoverIndex.value === null ? 0 : points.value[hoverIndex.value].x
);
const hoverTime = computed(() => {
  if (hoverIndex.value === null) return "";
  return new Date(points.value[hoverIndex.value].tst * 1000).toLocaleString();
});
const hoverAlt = computed(() => {
  if (hoverIndex.value === null) return "";
  const p = points.value[hoverIndex.value];
  if (Number.isNaN(p.alt)) return "–";
  return humanReadableAltitude(p.alt, locationStore.units);
});
const hoverSpeed = computed(() => {
  if (hoverIndex.value === null) return "";
  const p = points.value[hoverIndex.value];
  if (Number.isNaN(p.vel)) return "–";
  return humanReadableSpeed(p.vel, locationStore.units);
});
</script>
