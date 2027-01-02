<script lang="ts" setup>
import { computed } from 'vue'

export interface IframeProps {
  src?: string
}

defineOptions({
  name: 'ZanLayerIframe',
})

const props = defineProps<IframeProps>()

const UNSAFE_SCHEME_RE = /^\s*(?:javascript|vbscript|data\s*:\s*text\/html)/i

const src = computed(() => {
  const raw = typeof props.src === 'string' ? props.src.trim() : ''
  if (!raw || UNSAFE_SCHEME_RE.test(raw)) {
    return 'about:blank'
  }
  return raw
})
</script>

<template>
  <iframe
    scrolling="auto"
    class="zan-layer-iframe"
    allowtransparency="true"
    frameborder="0"
    :src="src"
  ></iframe>
</template>
