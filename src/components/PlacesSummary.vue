<template>
  <div
    v-if="tracks.length > 0"
    class="mt-2 pt-2 border-t border-gray-200 dark:border-gray-700 text-xs text-gray-600 dark:text-gray-300"
  >
    <p v-if="countries.length === 0">
      {{ $t("places.none") }}
    </p>
    <details v-else>
      <summary
        class="cursor-pointer font-medium text-gray-800 dark:text-gray-100"
      >
        {{ summary }}
      </summary>
      <dl class="mt-1 max-h-32 overflow-y-auto space-y-1">
        <div v-for="country in countries" :key="country.code">
          <dt class="font-medium">
            {{ countryName(country.code, locale) }}
          </dt>
          <dd v-if="country.cities.length > 0" class="ml-3">
            {{ country.cities.join(", ") }}
          </dd>
          <dd
            v-if="country.passed.length > 0"
            class="ml-3 text-gray-500 dark:text-gray-400"
          >
            {{ $t("places.passed") }} {{ country.passed.join(", ") }}
          </dd>
        </div>
      </dl>
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { countryName, findPlaces } from "@/places";
import { useLocationStore } from "@/store/location";

const locationStore = useLocationStore();
const { t, locale } = useI18n();

const tracks = computed(() =>
  locationStore.shownDevices.map(
    ({ user, device }) => locationStore.locationHistory[user][device]
  )
);

const countries = computed(() =>
  findPlaces(
    tracks.value.map((track) => ({
      track,
      used: locationStore.usedLocations(track),
    }))
  )
);

const summary = computed(() => {
  const cities = countries.value.reduce((n, c) => n + c.cities.length, 0);
  const count = countries.value.length;
  return [
    t("places.countries", { count }, count),
    t("places.cities", { count: cities }, cities),
  ].join(" · ");
});
</script>
