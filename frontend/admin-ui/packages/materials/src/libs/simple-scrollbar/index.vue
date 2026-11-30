<script setup lang="ts">
defineOptions({
  name: 'SimpleScrollbar'
});
</script>

<template>
  <div class="h-full flex-1-hidden">
    <div class="simple-native-scrollbar h-full overflow-x-hidden overflow-y-auto">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.simple-native-scrollbar {
  scrollbar-width: thin;
  scrollbar-color: rgba(144, 147, 153, 0.35) transparent;
}
.simple-native-scrollbar::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
.simple-native-scrollbar::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background-color: rgba(144, 147, 153, 0.3);
}
.simple-native-scrollbar::-webkit-scrollbar-thumb:hover {
  background-color: rgba(144, 147, 153, 0.5);
}
.simple-native-scrollbar::-webkit-scrollbar-track {
  background-color: transparent;
}
</style>
