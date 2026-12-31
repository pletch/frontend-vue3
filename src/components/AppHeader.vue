<template>
  <header
    :class="[
      'flex items-center justify-between px-4 bg-primary text-white shadow-sm sticky',
      headerAtBottom ? 'header-bottom order-last' : 'h-[50px] top-0',
      // An open menu covers the playback bar and the statistics graph.
      isSmallScreen && showMobileNav ? 'z-[1100]' : 'z-50',
    ]"
  >
    <div v-if="isSmallScreen" class="flex items-center px-2">
      <button
        class="touch-target p-2 hover:bg-white/20 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-white text-white"
        type="button"
        @click="showMobileNav = !showMobileNav"
      >
        <MenuIcon class="w-5 h-5" aria-hidden="true" role="img" />
      </button>
    </div>
    <nav
      v-if="!isSmallScreen || showMobileNav"
      :class="[
        isSmallScreen
          ? mobileNavClass
          : 'flex flex-grow items-center space-x-4 ml-4',
      ]"
    >
      <div class="flex items-center space-x-2 px-2">
        <CrosshairIcon
          v-if="isSmallScreen"
          class="w-5 h-5"
          aria-hidden="true"
          role="img"
        />
        <button
          class="btn-primary py-1.5 px-3 text-sm border border-white"
          type="button"
          :title="
            $t('Automatically center the map view and zoom in to relevant data')
          "
          @click="fitView"
        >
          {{ $t("Fit view") }}
        </button>
      </div>
      <div :class="menuRowClass">
        <LayersIcon class="w-5 h-5" aria-hidden="true" role="img" />
        <DropdownButton
          :label="$t('Display settings')"
          :title="$t('Show/hide layers')"
          :in-place="isSmallScreen"
        >
          <label
            v-for="option in layerSettingsOptions"
            :key="option.layer"
            :class="userOptionClass"
          >
            <input
              type="checkbox"
              class="mr-3 cursor-pointer accent-primary"
              :checked="locationStore.layers[option.layer]"
              @change="
                locationStore.setMapLayerVisibility({
                  layer: option.layer,
                  visibility: ($event.target as HTMLInputElement).checked,
                })
              "
            />
            {{ $t(option.label) }}
          </label>
          <div class="border-t border-gray-200 mt-1 pt-2 px-4 pb-1">
            <label
              :for="unitsSelectId"
              class="flex items-center justify-between gap-3 text-sm text-gray-800"
            >
              <span class="whitespace-nowrap">{{ $t("units.label") }}</span>
              <select
                :id="unitsSelectId"
                :value="locationStore.unitsChoice ?? ''"
                class="rounded border border-gray-300 bg-white px-1 py-0.5 text-sm cursor-pointer"
                @change="
                  onUnitsChange(($event.target as HTMLSelectElement).value)
                "
              >
                <option
                  v-for="option in unitsOptions"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </option>
              </select>
            </label>
          </div>
          <div class="border-t border-gray-200 mt-1 pt-2 px-4 pb-2">
            <label
              :for="accuracyInputId"
              class="flex items-baseline justify-between gap-3 text-sm text-gray-800"
            >
              <span class="whitespace-nowrap">{{ $t("filters.accuracy") }}</span>
              <span class="tabular-nums text-gray-500 whitespace-nowrap">
                {{ accuracyLabel }}
              </span>
            </label>
            <input
              :id="accuracyInputId"
              v-model.number="accuracyIndex"
              type="range"
              min="0"
              :max="ACCURACY_STOPS.length - 1"
              step="1"
              class="w-full mt-1 accent-primary cursor-pointer"
              :title="$t('filters.accuracyHint')"
            />
            <p class="mt-1 text-xs text-gray-500 leading-snug">
              {{ $t("filters.accuracyHint") }}
            </p>
            <label
              v-if="locationStore.minAccuracy !== null"
              class="mt-2 flex items-start gap-2 text-sm text-gray-800 cursor-pointer"
              :title="$t('filters.accuracyByZoomHint')"
            >
              <input
                type="checkbox"
                class="mt-0.5 accent-primary cursor-pointer"
                :checked="locationStore.accuracyByZoom"
                @change="
                  locationStore.setAccuracyByZoom(
                    ($event.target as HTMLInputElement).checked
                  )
                "
              />
              <span>
                {{ $t("filters.accuracyByZoom") }}
                <span
                  v-if="locationStore.accuracyByZoom"
                  class="block text-xs text-gray-500 tabular-nums"
                >
                  {{ drawnAccuracyLabel }}
                </span>
              </span>
            </label>
          </div>
          <div class="border-t border-gray-200 mt-1 pt-2 px-4 pb-2">
            <label
              :for="speedInputId"
              class="flex items-baseline justify-between gap-3 text-sm text-gray-800"
            >
              <span class="whitespace-nowrap">{{ $t("filters.speed") }}</span>
              <span class="tabular-nums text-gray-500 whitespace-nowrap">
                {{ speedLabel }}
              </span>
            </label>
            <input
              :id="speedInputId"
              v-model.number="speedIndex"
              type="range"
              min="0"
              :max="SPEED_STOPS.length - 1"
              step="1"
              class="w-full mt-1 accent-primary cursor-pointer"
              :title="$t('filters.speedHint')"
            />
            <p class="mt-1 text-xs text-gray-500 leading-snug">
              {{ $t("filters.speedHint") }}
            </p>
          </div>
          <div class="border-t border-gray-200 mt-1 pt-2 px-4 pb-2">
            <label
              :for="accentSelectId"
              class="flex items-center justify-between gap-3 text-sm text-gray-800"
            >
              <span class="whitespace-nowrap">{{ $t("Accent color") }}</span>
              <select
                :id="accentSelectId"
                :value="accentColor"
                class="rounded border border-gray-300 bg-white px-1 py-0.5 text-sm cursor-pointer"
                @change="
                  onAccentChange(($event.target as HTMLSelectElement).value)
                "
              >
                <option
                  v-for="option in accentOptions"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </option>
              </select>
            </label>
          </div>
          <div
            v-if="config.api.cache.enabled"
            class="border-t border-gray-200 mt-1 pt-2 px-4 pb-2"
          >
            <button
              type="button"
              class="text-sm text-primary hover:underline disabled:opacity-40"
              :disabled="locationStore.isLoading"
              :title="$t('cache.hint')"
              @click="locationStore.reloadWithoutCache()"
            >
              {{ $t("Clear stored history") }}
            </button>
          </div>
          <div
            v-if="isPortraitPhone"
            class="border-t border-gray-200 mt-1 pt-2 px-4 pb-2"
          >
            <label
              class="flex items-center justify-between gap-3 text-sm text-gray-800"
            >
              <span class="whitespace-nowrap">{{ $t("Header at bottom") }}</span>
              <input
                v-model="headerBottom"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
            </label>
          </div>
        </DropdownButton>
      </div>
      <div
        :class="[
          'flex items-center space-x-1',
          isSmallScreen ? 'w-full px-0' : 'px-2',
        ]"
      >
        <!-- The picker's own input carries a calendar icon, so on small
             screens this one only takes width from the date range. -->
        <CalendarIcon
          v-if="!isSmallScreen"
          class="w-5 h-5 mr-1 shrink-0"
          aria-hidden="true"
          role="img"
        />
        <button
          :class="[
            'touch-target hover:bg-white/20 rounded-full transition-colors',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-white',
            isSmallScreen ? 'p-0' : 'p-1',
          ]"
          type="button"
          :title="$t('Shift backward')"
          @click="shiftDateRange(-1)"
        >
          <ChevronLeftIcon class="w-4 h-4" />
        </button>
        <DatePicker
          :class="isSmallScreen ? 'flex-1 min-w-0' : ''"
          v-model:value="dateTimeRange"
          type="datetime"
          :format="$t('date_time_format')"
          :editable="true"
          :clearable="false"
          confirm
          :show-second="false"
          range
          :range-separator="$t('range_separator')"
          :shortcuts="shortcuts"
          :show-time-panel="showTimeRangePanel"
          @show-time-panel-change="showTimeRangePanel = $event"
          :disabled-date="(date: Date) => date > new Date()"
          @open="showTimeRangePanel = false"
        >
          <template #footer="{ value, emit }">
            <div class="flex gap-1 border-t border-separator">
              <button
                class="mx-btn flex-1 py-1 text-xs font-semibold text-primary hover:bg-gray-50 transition-colors"
                type="button"
                @click.stop.prevent="showTimeRangePanel = !showTimeRangePanel"
              >
                {{ showTimeRangePanel ? $t("Select date") : $t("Select time") }}
              </button>
              <button
                class="mx-btn flex-1 py-1 text-xs font-semibold text-primary hover:bg-gray-50 transition-colors"
                type="button"
                @click.stop.prevent="emit(wholeDays(value))"
              >
                {{ $t("Whole day") }}
              </button>
              <button
                class="mx-btn flex-1 py-1 text-xs font-semibold text-primary hover:bg-gray-50 transition-colors"
                type="button"
                @click.stop.prevent="emit(endingNow(value))"
              >
                {{ $t("End now") }}
              </button>
            </div>
          </template>
        </DatePicker>
        <button
          :class="[
            'touch-target hover:bg-white/20 rounded-full transition-colors',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-white',
            'disabled:opacity-40 disabled:cursor-not-allowed',
            isSmallScreen ? 'p-0' : 'p-1',
          ]"
          type="button"
          :disabled="!canShiftForward"
          :title="$t('Shift forward')"
          @click="shiftDateRange(1)"
        >
          <ChevronRightIcon class="w-4 h-4" />
        </button>
      </div>
      <div class="flex items-center px-1">
        <button
          class="touch-target p-1.5 border border-white hover:bg-white/20 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white text-white"
          type="button"
          :title="
            locationStore.realTimeUpdatesEnabled
              ? $t('Pause real-time updates')
              : $t('Resume real-time updates')
          "
          @click="
            locationStore.realTimeUpdatesEnabled =
              !locationStore.realTimeUpdatesEnabled
          "
        >
          <PauseIcon
            v-if="locationStore.realTimeUpdatesEnabled"
            class="w-4 h-4"
            aria-hidden="true"
            role="img"
          />
          <PlayIcon v-else class="w-4 h-4" aria-hidden="true" role="img" />
        </button>
      </div>
      <div :class="menuRowClass">
        <UserIcon class="w-5 h-5" aria-hidden="true" role="img" />
        <DropdownButton
          :label="userSelectionLabel"
          :title="$t('Select users')"
          :in-place="isSmallScreen"
        >
          <label :class="[userOptionClass, 'border-b border-separator']">
            <input
              type="checkbox"
              class="mr-3 cursor-pointer accent-primary"
              :checked="locationStore.selectedUsers.length === 0"
              @change="locationStore.setSelectedUsers([])"
            />
            {{ $t("Show all") }}
          </label>
          <label
            v-for="user in locationStore.users"
            :key="user"
            class="flex items-center px-4 py-2 hover:bg-gray-50 cursor-pointer transition-colors whitespace-nowrap text-sm text-gray-800"
          >
            <input
              type="checkbox"
              class="mr-3 cursor-pointer accent-primary"
              :checked="locationStore.selectedUsers.includes(user)"
              @change="
                locationStore.toggleSelectedUser(
                  user,
                  ($event.target as HTMLInputElement).checked
                )
              "
            />
            <span
              class="mr-2 inline-block w-3 h-3 rounded-full shrink-0"
              :style="{ backgroundColor: locationStore.userColor(user) }"
              aria-hidden="true"
            ></span>
            {{ user }}
          </label>
        </DropdownButton>
      </div>
      <div
        v-if="locationStore.selectedUser"
        :class="menuRowClass"
      >
        <SmartphoneIcon class="w-5 h-5" aria-hidden="true" role="img" />
        <DropdownButton
          :label="deviceSelectionLabel"
          :title="$t('Select device')"
          :in-place="isSmallScreen"
        >
          <label :class="[userOptionClass, 'border-b border-separator']">
            <input
              type="radio"
              name="device-select"
              class="mr-3 cursor-pointer accent-primary"
              :checked="selectedDevice === null"
              @change="selectedDevice = null"
            />
            {{ $t("Show all") }}
          </label>
          <label
            v-for="device in locationStore.devices[locationStore.selectedUser]"
            :key="`${locationStore.selectedUser}-${device}`"
            :class="userOptionClass"
          >
            <input
              type="radio"
              name="device-select"
              class="mr-3 cursor-pointer accent-primary"
              :checked="selectedDevice === device"
              @change="selectedDevice = device"
            />
            {{ device }}
          </label>
        </DropdownButton>
      </div>
      <div :class="menuRowClass">
        <DownloadIcon
          v-if="isSmallScreen"
          class="w-5 h-5"
          aria-hidden="true"
          role="img"
        />
        <ExportMenu :in-place="isSmallScreen" />
      </div>
    </nav>
    <nav class="flex items-center space-x-2 px-1 sm:space-x-4 sm:px-2">
      <div
        v-if="config.showDistanceTravelled && locationStore.distanceTravelled"
        class="text-right text-xs leading-tight"
      >
        <span :title="$t('Distance travelled')">
          {{
            humanReadableDistance(
              locationStore.distanceTravelled,
              locationStore.units
            )
          }}
        </span>
        <br />
        <span :title="$t('Elevation gain / loss')">
          <ArrowUpIcon class="w-4 h-4 inline mt-[3px]" role="img" />
          {{
            humanReadableDistance(
              locationStore.elevationGain,
              locationStore.units
            )
          }}
          {{ $t("/") }}
          <ArrowDownIcon class="w-4 h-4 inline mt-[3px]" role="img" />
          {{
            humanReadableDistance(
              locationStore.elevationLoss,
              locationStore.units
            )
          }}
        </span>
      </div>
      <div class="flex items-center sm:px-1">
        <button
          class="touch-target p-2 hover:bg-white/20 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-white text-white"
          type="button"
          :title="isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'"
          @click="toggleDark()"
        >
          <MoonIcon
            v-if="!isDark"
            class="w-5 h-5"
            aria-hidden="true"
            role="img"
          />
          <SunIcon v-else class="w-5 h-5" aria-hidden="true" role="img" />
        </button>
      </div>
      <div class="flex items-center sm:px-2">
        <button
          class="touch-target p-2 hover:bg-white/20 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-white text-white"
          type="button"
          :title="$t('Information')"
          @click="locationStore.isInformationModalVisible = true"
        >
          <InfoIcon
            class="w-5 h-5"
            :aria-label="$t('Information')"
            role="img"
          />
        </button>
      </div>
      <div class="flex items-center sm:px-2">
        <button
          class="touch-target p-2 hover:bg-white/20 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-white text-white"
          type="button"
          :title="$t('Statistics')"
          @click="showStats = !showStats"
        >
          <ActivityIcon
            class="w-5 h-5"
            :aria-label="$t('Statistics')"
            role="img"
          />
        </button>
      </div>
    </nav>
  </header>
  <StatsGraph
    v-if="showStats"
    :zoomed="beforeZoom !== null"
    @close="showStats = false"
    @select-range="zoomToRange"
    @reset-zoom="resetZoom"
  />
  <VisitsPanel
    v-if="locationStore.visitPlace"
    @select-range="applyDateRange"
  />
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useLocationStore } from "@/store/location";
import type { LayerName } from "@/store/location";
import { useWindowSize, useDark, useToggle } from "@vueuse/core";
import { useI18n } from "vue-i18n";
import config from "@/config";
import {
  ActivityIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CrosshairIcon,
  DownloadIcon,
  InfoIcon,
  LayersIcon,
  MenuIcon,
  MoonIcon,
  PauseIcon,
  PlayIcon,
  SmartphoneIcon,
  SunIcon,
  UserIcon,
} from "lucide-vue-next";
import DatePicker from "vue-datepicker-next";
import "vue-datepicker-next/index.css";
import DropdownButton from "@/components/DropdownButton.vue";
import ExportMenu from "@/components/ExportMenu.vue";
import StatsGraph from "@/components/StatsGraph.vue";
import VisitsPanel from "@/components/VisitsPanel.vue";
import { ACCENT_OPTIONS, applyAccent, getStoredAccent } from "@/accent";
import { headerAtBottom, headerBottom, isPortraitPhone } from "@/ui";
import { endingNow, shiftRange, wholeDays, wholeMonths } from "@/dateRange";
import type { DateRange } from "@/dateRange";
import {
  getUnitSystem,
  humanReadableDistance,
  humanReadableSpeed,
} from "@/util";
import moment from "moment";

const locationStore = useLocationStore();
const { t } = useI18n();
const { width } = useWindowSize();

const isDark = useDark();
const toggleDark = useToggle(isDark);

const layerSettingsOptions: { layer: LayerName; label: string }[] = [
  { layer: "last", label: "layers.last" },
  { layer: "line", label: "layers.line" },
  { layer: "points", label: "layers.points" },
  { layer: "heatmap", label: "layers.heatmap" },
  { layer: "poi", label: "layers.poi" },
  { layer: "fog", label: "layers.fog" },
  { layer: "hideStale", label: "Hide stale users (> 2 days)" },
];

const showMobileNav = computed({
  get: () => locationStore.isMobileNavOpen,
  set: (value) => (locationStore.isMobileNavOpen = value),
});
const showTimeRangePanel = ref(false);
const showStats = ref(false);
// These two panels are in the same place, so opening one closes the other.
watch(showStats, (shown) => {
  if (shown) locationStore.visitPlace = null;
});
watch(
  () => locationStore.visitPlace,
  (place) => {
    if (place) showStats.value = false;
  }
);

const shortcuts = computed(() => [
  {
    text: t("Today"),
    onClick() {
      const end = new Date();
      end.setHours(23, 59, 59, 0);
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      return [start, end];
    },
  },
  {
    text: t("Yesterday"),
    onClick() {
      const end = new Date();
      end.setDate(end.getDate() - 1);
      end.setHours(23, 59, 59, 0);
      const start = new Date(end);
      start.setHours(0, 0, 0, 0);
      return [start, end];
    },
  },
  {
    text: t("This month"),
    onClick() {
      const start = moment().startOf("month");
      const end = moment().endOf("month");
      return [start.toDate(), end.toDate()];
    },
  },
  {
    text: t("Last month"),
    onClick() {
      const start = moment().subtract(1, "month").startOf("month");
      const end = moment().subtract(1, "month").endOf("month");
      return [start.toDate(), end.toDate()];
    },
  },
  {
    text: t("4 hours"),
    onClick() {
      const end = new Date();
      const start = new Date(end.getTime() - 4 * 60 * 60 * 1000);
      return [start, end];
    },
  },
  {
    text: t("8 hours"),
    onClick() {
      const end = new Date();
      const start = new Date(end.getTime() - 8 * 60 * 60 * 1000);
      return [start, end];
    },
  },
  {
    text: t("12 hours"),
    onClick() {
      const end = new Date();
      const start = new Date(end.getTime() - 12 * 60 * 60 * 1000);
      return [start, end];
    },
  },
  {
    text: t("24 hours"),
    onClick() {
      const end = new Date();
      const start = new Date(end.getTime() - 24 * 60 * 60 * 1000);
      return [start, end];
    },
  },
  {
    text: t("3 days"),
    onClick() {
      const end = new Date();
      end.setHours(23, 59, 59, 0);
      const start = new Date();
      start.setDate(end.getDate() - 3);
      start.setHours(0, 0, 0, 0);
      return [start, end];
    },
  },
  {
    text: t("7 days"),
    onClick() {
      const end = new Date();
      end.setHours(23, 59, 59, 0);
      const start = new Date();
      start.setDate(end.getDate() - 7);
      start.setHours(0, 0, 0, 0);
      return [start, end];
    },
  },
  {
    text: t("15 days"),
    onClick() {
      const end = new Date();
      end.setHours(23, 59, 59, 0);
      const start = new Date();
      start.setDate(end.getDate() - 15);
      start.setHours(0, 0, 0, 0);
      return [start, end];
    },
  },
  {
    text: t("30 days"),
    onClick() {
      const end = new Date();
      end.setHours(23, 59, 59, 0);
      const start = new Date();
      start.setDate(end.getDate() - 30);
      start.setHours(0, 0, 0, 0);
      return [start, end];
    },
  },
  {
    text: t("3 months"),
    onClick() {
      const end = new Date();
      end.setHours(23, 59, 59, 0);
      const start = new Date();
      start.setMonth(end.getMonth() - 3);
      start.setHours(0, 0, 0, 0);
      return [start, end];
    },
  },
  {
    text: t("6 months"),
    onClick() {
      const end = new Date();
      end.setHours(23, 59, 59, 0);
      const start = new Date();
      start.setMonth(end.getMonth() - 6);
      start.setHours(0, 0, 0, 0);
      return [start, end];
    },
  },
  {
    text: t("1 year"),
    onClick() {
      const end = new Date();
      end.setHours(23, 59, 59, 0);
      const start = new Date();
      start.setFullYear(end.getFullYear() - 1);
      start.setHours(0, 0, 0, 0);
      return [start, end];
    },
  },
]);

const isSmallScreen = computed(() => width.value < 1366);

// Opens towards the map from whichever edge the header is on, and scrolls once
// it fills the screen.
const mobileNavClass = computed(() => [
  "absolute left-0 w-full mobile-nav overflow-y-auto overscroll-contain",
  "flex flex-col bg-primary text-white p-4 space-y-4 shadow-md z-40",
  headerAtBottom.value
    ? "bottom-full border-t border-separator"
    : "top-[50px] border-b border-separator",
]);

// A menu opened in place makes its row taller, so the icon lines up with the
// button's text instead of the middle of the row.
const menuRowClass = computed(() =>
  isSmallScreen.value
    ? "flex items-baseline space-x-2 px-2 [&>svg]:shrink-0 [&>svg]:translate-y-1"
    : "flex items-center space-x-2 px-2"
);

// Accuracy thresholds worth offering, strictest first, so the slider reads
// left to right as "keep less" to "keep everything". Metres, because that is
// what the recorder reports; only the label is converted.
const ACCURACY_STOPS: (number | null)[] = [10, 25, 50, 100, 200, 500, null];

const unitsSelectId = "units-system";

/**
 * Apply a units selection. The empty value is "automatic", meaning no choice
 * at all rather than a third unit system.
 *
 * @param value Selected option value
 */
const onUnitsChange = (value: string) => {
  locationStore.setUnits(
    value === "metric" || value === "imperial" ? value : null
  );
};

// "Automatic" is the absence of a choice: the unit system then comes from
// `config.units`, or from the locale when that is unset too. Naming what it
// resolves to saves the reader guessing.
const unitsOptions = computed(() => [
  {
    value: "",
    label: t("units.automatic", {
      system: t(`units.${getUnitSystem(config.units)}`),
    }),
  },
  { value: "metric", label: t("units.metric") },
  { value: "imperial", label: t("units.imperial") },
]);

const accuracyInputId = "accuracy-filter";

/**
 * The slider position for a threshold.
 *
 * A configured value that is not one of the stops snaps to the nearest stop
 * that keeps at least as much data, so the handle always has somewhere to
 * sit. The label reads the real value rather than the stop, so the two never
 * disagree about what is actually being filtered.
 *
 * @param stops Thresholds on offer, ending with null for no filter
 * @param get Reads the active threshold
 * @param set Applies a new one
 */
const useStops = (
  stops: (number | null)[],
  get: () => number | null,
  set: (value: number | null) => void
) =>
  computed({
    get(): number {
      const current = get();
      if (current === null) return stops.length - 1;
      const index = stops.findIndex((stop) => stop !== null && stop >= current);
      return index === -1 ? stops.length - 1 : index;
    },
    set(index: number) {
      set(stops[index] ?? null);
    },
  });

const accuracyIndex = useStops(
  ACCURACY_STOPS,
  () => locationStore.minAccuracy,
  locationStore.setMinAccuracy
);

const accuracyLabel = computed(() => {
  const current = locationStore.minAccuracy;
  if (current === null) return t("filters.accuracyOff");
  return `\u2264 ${humanReadableDistance(current, locationStore.units)}`;
});

const drawnAccuracyLabel = computed(() =>
  t("filters.accuracyNow", {
    accuracy: humanReadableDistance(
      locationStore.drawnMinAccuracy ?? 0,
      locationStore.units
    ),
  })
);

// Speeds in km/h, from above any car to above any airliner with a tailwind.
const SPEED_STOPS: (number | null)[] = [200, 300, 400, 600, 800, 1200, null];

const speedInputId = "speed-filter";

const speedIndex = useStops(
  SPEED_STOPS,
  () => locationStore.maxSpeed,
  locationStore.setMaxSpeed
);

const speedLabel = computed(() => {
  const current = locationStore.maxSpeed;
  if (current === null) return t("filters.accuracyOff");
  return `> ${humanReadableSpeed(current, locationStore.units)}`;
});

const userOptionClass = [
  "flex items-center px-4 py-2 cursor-pointer transition-colors",
  "hover:bg-gray-50 whitespace-nowrap text-sm text-gray-800",
].join(" ");

const userSelectionLabel = computed(() => {
  const selected = locationStore.selectedUsers;
  if (selected.length === 0) {
    return t("All users");
  }
  if (selected.length === 1) {
    return selected[0];
  }
  return t("{count} users", { count: selected.length });
});

const selectedUser = computed({
  get: () => locationStore.selectedUser,
  set: (val) => locationStore.setSelectedUser(val),
});

const selectedDevice = computed({
  get: () => locationStore.selectedDevice,
  set: (val) => locationStore.setSelectedDevice(val),
});

const deviceSelectionLabel = computed(() => {
  const d = locationStore.selectedDevice;
  return d ?? t("Show all");
});

// The end of the selected range when it is made of whole months. Real-time
// updates keep moving the stored end to the present, after which "This month"
// could no longer be told apart from any other range starting on the 1st.
let monthRangeEnd: Date | null = null;

// What was shown before zooming in on the statistics graph. Choosing any other
// range ends the zoom.
const beforeZoom = ref<{ range: DateRange; realTime: boolean } | null>(null);

const applyDateRange = ([start, end]: DateRange) => {
  beforeZoom.value = null;
  monthRangeEnd = wholeMonths([start, end]) > 0 ? end : null;
  if (end < new Date()) {
    locationStore.realTimeUpdatesEnabled = false;
  }
  // Assigned together so that the history is only requested once.
  locationStore.startDateTime = moment.utc(start).format("YYYY-MM-DDTHH:mm:ss");
  locationStore.endDateTime = moment.utc(end).format("YYYY-MM-DDTHH:mm:ss");
  locationStore.reloadData();
};

const dateTimeRange = computed({
  get: () => [
    moment.utc(locationStore.startDateTime).local().toDate(),
    moment.utc(locationStore.endDateTime).local().toDate(),
  ],
  set: ([start, end]) => {
    if (start && end) {
      applyDateRange([start, moment(end).set("seconds", 59).toDate()]);
    }
  },
});

/**
 * Step the shown range backwards or forwards by its own length.
 *
 * Stepping by the whole interval gives contiguous, non-overlapping windows, so
 * repeatedly pressing the arrow walks through history a day (or week, or
 * month) at a time without revisiting what was just shown. Whole calendar
 * months step by month, whatever their length.
 *
 * @param {Number} direction -1 for backwards, 1 for forwards
 */
// Stepping forward past the present would only ever show an empty window.
const canShiftForward = computed(() =>
  moment.utc(locationStore.endDateTime).isBefore(moment.utc())
);

const shiftDateRange = (direction: number) => {
  if (direction > 0 && !canShiftForward.value) {
    return;
  }
  const [start, end] = dateTimeRange.value;
  applyDateRange(shiftRange([start, monthRangeEnd ?? end], direction));
};

const zoomToRange = (range: DateRange) => {
  const [start, end] = dateTimeRange.value;
  // Zooming in further still resets to where the first zoom started.
  const previous = beforeZoom.value ?? {
    range: [start, monthRangeEnd ?? end] as DateRange,
    realTime: locationStore.realTimeUpdatesEnabled,
  };
  applyDateRange(range);
  beforeZoom.value = previous;
};

const resetZoom = () => {
  if (!beforeZoom.value) return;
  const { range, realTime } = beforeZoom.value;
  applyDateRange(range);
  locationStore.realTimeUpdatesEnabled = realTime;
};

// Accent color UI; the actual apply/read logic lives in "@/accent".
const accentSelectId = "accent-color";
const accentColor = ref(getStoredAccent());
const accentOptions = computed(() =>
  ACCENT_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))
);
const onAccentChange = (value: string) => {
  accentColor.value = value;
  applyAccent(value, config.primaryColor);
};

const fitView = () => {
  locationStore.triggerFitView();
};
</script>
