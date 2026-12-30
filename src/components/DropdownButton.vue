<template>
  <div ref="dropdownRef" class="relative inline-block text-left">
    <button type="button" class="btn-outline" :title="title" @click="toggle">
      {{ label }}
    </button>
    <div
      v-if="active"
      ref="menuRef"
      :class="[
        inPlace ? '' : 'absolute left-0 z-[100]',
        'mt-2 min-w-[220px] rounded-md shadow-lg bg-white border border-separator',
        'ring-1 ring-black ring-opacity-5 py-1 overflow-hidden focus:outline-none',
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
