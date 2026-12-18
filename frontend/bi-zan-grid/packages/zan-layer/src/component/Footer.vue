<script lang="ts" setup>
import { PropsContentType } from '../types'
import { StyleValue } from 'vue'
import ZanRender from './Render.vue'
import { renderContent } from '../utils'

export interface FooterProps {
  footer: PropsContentType | boolean
  footerStyle?: string | StyleValue
}

defineOptions({
  name: 'Footer',
})

const props = defineProps<FooterProps>()
</script>

<template>
  <div class="zan-layer-footer" :style="footerStyle">
    <slot>
      <ZanRender :render="() => renderContent(footer as PropsContentType)" />
    </slot>
  </div>
</template>
