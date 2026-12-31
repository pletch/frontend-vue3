<template>
  <div ref="dropdownRef" class="relative inline-block text-left">
    <button
      type="button"
      :class="$slots.icon ? iconClass : 'btn-outline'"
      :title="title"
      :aria-label="$slots.icon ? label : undefined"
      @click="toggle"
    >
      <slot name="icon">{{ label }}</slot>
    </button>
    <div
      v-if="active"
      ref="menuRef"
      :class="[
        inPlace
          ? 'overflow-hidden'
          : 'absolute left-0 z-[100] max-h-[calc(100vh-4rem)] overflow-y-auto',
        'mt-2 min-w-[220px] rounded-md shadow-lg bg-white border border-separator',
        'ring-1 ring-black ring-opacity-5 py-1 focus:outline-none',
      ]"
    >
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref } from "vue";
import { onClickOutside } from "@vueuse/core";

const props = defineProps({
  label: {
    type: String,
    required: true,
  },
  title: {
    type: String,
    default: "",
  },
  // Push the content below down rather than cover it, for use inside a
  // scrolling container, which would cut off a floating menu.
  inPlace: {
    type: Boolean,
    default: false,
  },
});

// For an icon standing in for the label where there is no room for text.
const iconClass = [
  "touch-target flex p-2 hover:bg-white/20 rounded-full transition-colors",
  "text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white",
].join(" ");

const dropdownRef = ref(null);
const menuRef = ref<HTMLElement | null>(null);
const active = ref(false);

const toggle = async () => {
  active.value = !active.value;
  if (active.value && props.inPlace) {
    await nextTick();
    menuRef.value?.scrollIntoView({ block: "nearest" });
  }
};

const hide = () => {
  active.value = false;
};

onClickOutside(dropdownRef, hide);
</script>
