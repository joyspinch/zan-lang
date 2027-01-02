<script setup lang="ts">
defineOptions({
  name: 'ZanScrollbar'
});
</script>

<template>
  <div class="h-full flex-1-hidden">
    <div class="zan-native-scrollbar h-full overflow-x-hidden overflow-y-auto">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.zan-native-scrollbar {
  scrollbar-width: thin;
  scrollbar-color: rgba(144, 147, 153, 0.35) transparent;
}
.zan-native-scrollbar::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
.zan-native-scrollbar::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background-color: rgba(144, 147, 153, 0.3);
}
.zan-native-scrollbar::-webkit-scrollbar-thumb:hover {
  background-color: rgba(144, 147, 153, 0.5);
}
.zan-native-scrollbar::-webkit-scrollbar-track {
  background-color: transparent;
}
</style>
