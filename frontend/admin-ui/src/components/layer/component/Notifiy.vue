<template>
  <div class="zan-layer-notifiy-wrapper" ref="notifyRef">
    <h2 class="title">
      <i v-if="icon" :class="iconClass"></i>
      <span>{{ title }}</span>
    </h2>
    <div class="content" v-if="!isHtmlFragment && content">
      <ZanRender :render="() => renderContent(props.content)" />
    </div>
    <div class="content" v-else-if="isHtmlFragment && content" v-html="content"></div>
    <i class="zan-icon-close" @click="handleClose">
      <svg viewBox="0 0 1024 1024" width="16" height="16">
        <path d="M810.666667 273.493333L750.506667 213.333333 512 451.84 273.493333 213.333333 213.333333 273.493333 451.84 512 213.333333 750.506667 273.493333 810.666667 512 572.16 750.506667 810.666667 810.666667 750.506667 572.16 512z" fill="currentColor"></path>
      </svg>
    </i>
  </div>
</template>

<script lang="ts" setup>
import type { PropsContentType } from '../types'
import { nextTick, onMounted, onUnmounted, shallowRef } from 'vue'
import { refreshNotifyOffsets, renderContent } from '../utils'
import ZanRender from './Render.vue'

export interface LayNotifyProps {
  title?: string | boolean | PropsContentType
  content: PropsContentType
  isHtmlFragment?: boolean
  icon?: string | number | undefined
  iconClass: string[]
  offset?: string | string[]
}

defineOptions({
  name: 'Notifiy',
})

const props = withDefaults(defineProps<LayNotifyProps>(), {
  isHtmlFragment: false,
})

const emit = defineEmits(['close'])
const notifyRef = shallowRef<HTMLElement | null>(null)
let resizeObserver: ResizeObserver | undefined
let pendingFrame = 0
let mountTimer: ReturnType<typeof setTimeout> | undefined

const handleClose = () => {
  emit('close')
}

const scheduleOffsetRefresh = () => {
  if (pendingFrame) {
    cancelAnimationFrame(pendingFrame)
  }
  pendingFrame = requestAnimationFrame(() => {
    pendingFrame = 0
    refreshNotifyOffsets(props.offset)
  })
}

onMounted(() => {
  nextTick(() => {
    mountTimer = setTimeout(() => {
      mountTimer = undefined
      const layerRoot = notifyRef.value?.parentElement?.parentElement
      if (!layerRoot) return
      layerRoot.classList.add('zan-layer-notifiy-transition')
      scheduleOffsetRefresh()
      if (notifyRef.value && !resizeObserver && typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          scheduleOffsetRefresh()
        })
        resizeObserver.observe(notifyRef.value)
      }
    }, 300)
  })
})

onUnmounted(() => {
  if (mountTimer !== undefined) {
    clearTimeout(mountTimer)
    mountTimer = undefined
  }
  if (pendingFrame) {
    cancelAnimationFrame(pendingFrame)
    pendingFrame = 0
  }
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = undefined
  }
})
</script>
