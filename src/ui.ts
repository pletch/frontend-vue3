import { computed, watchEffect } from "vue";
import { useLocalStorage, useMediaQuery } from "@vueuse/core";

/** Whether the header should sit at the bottom on phones held upright. */
export const headerBottom = useLocalStorage("owntracks-header-bottom", false, {
  writeDefaults: false,
});

/** The only layout in which the header can move. */
export const isPortraitPhone = useMediaQuery(
  "(max-width: 639px) and (orientation: portrait)",
);

/** Whether the header is at the bottom right now. */
export const headerAtBottom = computed(
  () => headerBottom.value && isPortraitPhone.value,
);

// The stylesheet derives every bottom offset from this class.
watchEffect(() => {
  document.documentElement.classList.toggle(
    "header-at-bottom",
    headerAtBottom.value,
  );
});
