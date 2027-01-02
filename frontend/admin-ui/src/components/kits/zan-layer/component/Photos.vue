<template>
  <div class="zan-layer-phimg" v-if="currentImg">
    <img :src="currentImg.src" :alt="currentImg.alt || ''" />
    <div class="zan-layer-imgsee" v-if="imgList.length > 0">
      <span class="zan-layer-imguide" v-if="imgList.length > 1">
        <a
          href="#"
          role="button"
          aria-label="上一张"
          class="zan-layer-iconext zan-layer-imgprev"
          @click.prevent="changeIndex(-1)"
        >‹</a>
        <a
          href="#"
          role="button"
          aria-label="下一张"
          class="zan-layer-iconext zan-layer-imgnext"
          @click.prevent="changeIndex(1)"
        >›</a>
      </span>
      <div
        class="zan-layer-imgbar"
        v-if="imgList.length > 1 || currentImg.alt"
        :style="{ opacity: showLayerImgBar ? 1 : 0 }"
      >
        <div class="thumb-row" v-if="ifSetThumb">
          <div
            class="thumb-box"
            v-for="(item, i) in imgList"
            :key="'thumb-box' + i"
            @click="index = i"
          >
            <img :src="item.thumb || item.src" :alt="item.alt || ''" />
          </div>
          <div
            class="thumb-box-border"
            :style="{
              left: `calc(calc( calc(100% - ${100 * imgList.length}px) / 2) + ${
                index * 100
              }px)`,
            }"
          ></div>
        </div>
        <span class="zan-layer-imgtit" v-else>
          <span v-if="currentImg.alt">{{ currentImg.alt }}</span>
          <em v-if="imgList.length > 1"
            >{{ index + 1 }} / {{ imgList.length }}</em
          >
        </span>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { ImgListType } from '../types'
import { watch, ref, onMounted, onUnmounted, nextTick, computed } from 'vue'

export interface LayPhotoProps {
  imgList: ImgListType[]
  startIndex: number
}

defineOptions({
  name: 'Photos',
})

const emit = defineEmits(['resetCalculationPohtosArea'])
const props = withDefaults(defineProps<LayPhotoProps>(), {
  startIndex: 0,
})

const clampIndex = (raw: number, length: number) => {
  if (length <= 0) return 0
  if (!Number.isFinite(raw)) return 0
  return Math.max(0, Math.min(Math.floor(raw), length - 1))
}

const index = ref(clampIndex(props.startIndex, props.imgList.length))
const currentImg = computed(() => props.imgList[index.value])

watch(
  () => [props.startIndex, props.imgList.length] as const,
  ([nextStart, length]) => {
    const clamped = clampIndex(nextStart, length)
    if (index.value !== clamped) {
      index.value = clamped
    }
  }
)

watch(index, () => {
  if (props.imgList.length > 0) {
    emit('resetCalculationPohtosArea', index.value)
  }
})

const changeIndex = (step: number) => {
  if (props.imgList.length === 0) return
  const nowIndex = index.value
  let next = nowIndex + step
  if (next < 0) {
    next = props.imgList.length - 1
  }
  if (next >= props.imgList.length) {
    next = 0
  }
  index.value = next
}

const showLayerImgBar = ref(false)
let barTimer: ReturnType<typeof setTimeout> | undefined

onMounted(() => {
  nextTick(() => {
    barTimer = setTimeout(() => {
      barTimer = undefined
      showLayerImgBar.value = true
    }, 400)
  })
})

onUnmounted(() => {
  if (barTimer !== undefined) {
    clearTimeout(barTimer)
    barTimer = undefined
  }
})

const ifSetThumb = computed(() => {
  return props.imgList.some((e) => Boolean(e.thumb))
})
</script>
