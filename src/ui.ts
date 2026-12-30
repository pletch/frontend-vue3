import { ref } from "vue";

// Shared UI state for the optional bottom header on portrait phones.
export const headerBottom = ref(
  localStorage.getItem("ot-header-bottom") === "1"
);

function applyHeaderBottomClass(value: boolean) {
  document.documentElement.classList.toggle("header-bottom", value);
}

export function setHeaderBottom(value: boolean) {
  headerBottom.value = value;
  localStorage.setItem("ot-header-bottom", value ? "1" : "0");
  applyHeaderBottomClass(value);
}

applyHeaderBottomClass(headerBottom.value);
