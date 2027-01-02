<template>
  <div class="zan-layer-tips" :class="`zan-layer-tips-${direction}`">
    <div class="zan-layer-tips-content">
      {{ content }}
    </div>
    <div class="zan-layer-tips-arrow"></div>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  content: string
  direction: 'top' | 'right' | 'bottom' | 'left'
}>()
</script>

<style>
.zan-layer-tips {
  position: relative;
  background: rgba(0, 0, 0, 0.75);
  color: #fff;
  border-radius: 4px;
  padding: 8px 12px;
  font-size: 12px;
  line-height: 1.5;
  max-width: 250px;
  word-wrap: break-word;
  pointer-events: none;
}

.zan-layer-tips-content {
  position: relative;
  z-index: 1;
}

.zan-layer-tips-arrow {
  position: absolute;
  width: 0;
  height: 0;
  border-style: solid;
}

/* 上方提示 - 箭头在下方 */
.zan-layer-tips-top .zan-layer-tips-arrow {
  bottom: -6px;
  left: 50%;
  transform: translateX(-50%);
  border-width: 6px 6px 0 6px;
  border-color: rgba(0, 0, 0, 0.75) transparent transparent transparent;
}

/* 右侧提示 - 箭头在左方 */
.zan-layer-tips-right .zan-layer-tips-arrow {
  left: -6px;
  top: 50%;
  transform: translateY(-50%);
  border-width: 6px 6px 6px 0;
  border-color: transparent rgba(0, 0, 0, 0.75) transparent transparent;
}

/* 下方提示 - 箭头在上方 */
.zan-layer-tips-bottom .zan-layer-tips-arrow {
  top: -6px;
  left: 50%;
  transform: translateX(-50%);
  border-width: 0 6px 6px 6px;
  border-color: transparent transparent rgba(0, 0, 0, 0.75) transparent;
}

/* 左侧提示 - 箭头在右方 */
.zan-layer-tips-left .zan-layer-tips-arrow {
  right: -6px;
  top: 50%;
  transform: translateY(-50%);
  border-width: 6px 0 6px 6px;
  border-color: transparent transparent transparent rgba(0, 0, 0, 0.75);
}
</style>
