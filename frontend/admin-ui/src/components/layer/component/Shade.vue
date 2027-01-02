<script lang="ts" setup>
import { computed, StyleValue } from 'vue'

export interface ShadeProps {
  visible: boolean | string
  opacity: string
  index: number | Function
  teleport: string
  teleportDisabled: boolean
  shadeStyle?: StyleValue
}

defineOptions({
  name: 'Shade',
})

const props = defineProps<ShadeProps>()

const emit = defineEmits(['shadeClick'])

const styles = computed<StyleValue>(() => {
  return [
    {
      opacity: props.opacity,
      position:
        props.teleportDisabled || props.teleport !== 'body'
          ? ('absolute' as const)
          : ('fixed' as const),
      zIndex: props.index as number,
    },
    props.shadeStyle,
  ]
})

const shadeClick = () => {
  emit('shadeClick')
}
</script>

<template>
  <div
    class="zan-layer-shade"
    :style="styles"
    @click="shadeClick"
    v-if="visible"
  ></div>
</template>
