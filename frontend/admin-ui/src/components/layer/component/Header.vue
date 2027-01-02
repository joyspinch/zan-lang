<script lang="ts" setup>
import { PropsContentType } from '../types'
import { StyleValue, computed } from 'vue'
import ZanRender from './Render.vue'
import { renderContent } from '../utils'

export interface HeaderProps {
  title: PropsContentType | boolean
  titleStyle: string | StyleValue
  move: boolean
}

defineOptions({
  name: 'ZanLayerHeader',
})

const props = defineProps<HeaderProps>()

const titleStyle = computed(() => {
  return [props.move ? 'cursor: move' : '', props.titleStyle]
})
</script>

<template>
  <div class="zan-layer-title" :style="titleStyle">
    <slot>
      <ZanRender :render="() => renderContent(title as PropsContentType)" />
    </slot>
  </div>
</template>
