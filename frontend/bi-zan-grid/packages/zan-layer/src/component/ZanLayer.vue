<script lang="ts" setup>
import type {
  BtnType,
  ImgListType,
  PropsContentType,
  MoveEndFn,
  ResizeEndFn,
  LayerResizeOptions,
  LayerProps,
} from '../types'

import Shade from './Shade.vue'
import Iframe from './Iframe.vue'
import Title from './Header.vue'
import Footer from './Footer.vue'
import HeaderBtn from './HeaderBtn.vue'
import Photos from './Photos.vue'
import Notifiy from './Notifiy.vue'
import Prompt from './Prompt.vue'
import {
  Ref,
  ref,
  watch,
  computed,
  inject,
  useSlots,
  nextTick,
  onUnmounted,
  StyleValue,
} from 'vue'
import {
  nextId,
  maxArea,
  maxOffset,
  getArea,
  calculateArea,
  calculateOffset,
  calculateType,
  minArea,
  minOffset,
  updateMinArrays,
  getDrawerAnimationClass,
  calculateDrawerArea,
  calculatePhotosArea,
  calculateNotifOffset,
  calculateSizeConstraint,
  refreshNotifyOffsets,
  removeNotifiyFromQueen,
  getNotifyAnimationClass,
  normalizeLayerSizeValue,
  renderContent,
  resolveLayerAreaInput,
} from '../utils'
import { useMove, useResize } from '../composable/useDragable'
import { nextIndex, zIndexKey } from '../tokens'
import ZanRender from './Render.vue'

import { isTopLayer, provideLayerGuards, registerLayer } from '../composable/layerKeyboard'
import '../styles/index.css'

defineOptions({
  name: 'ZanLayer',
})

const props = withDefaults(defineProps<LayerProps>(), {
  modelValue: false,
  type: 1,
  title: '标题',
  titleStyle: '',
  isHtmlFragment: false,
  offset: () => 'auto',
  area: () => 'auto',
  move: true,
  maxmin: false,
  resize: false,
  shade: true,
  shadeClose: true,
  shadeOpacity: '0.1',
  closeBtn: '1',
  btnAlign: 'r',
  contentClass: '',
  anim: 0,
  isOutAnim: true,
  imgList: () => [],
  startIndex: 0,
  animDuration: '0.3s',
  moveOut: false,
  teleport: 'body',
  teleportDisabled: false,
  lastPosition: true,
  time: 0,
  load: 0,
  yesText: '确定',
  formType: 'text',
  value: '',
  placeholder: '请输入内容',
  isMessage: false,
  isFunction: false,
  success: () => {},
  end: () => {},
  beforeClose: () => true,
  close: () => {},
  min: () => {},
  full: () => {},
  revert: () => {},
  moveStart: () => {},
  moving: () => {},
  moveEnd: () => undefined,
  resizeStart: () => {},
  resizing: () => {},
  resizeEnd: () => undefined,
})

const emit = defineEmits(['close', 'update:modelValue', 'opened'])

const canDismiss = provideLayerGuards()
const slots = useSlots()
const max: Ref<boolean> = ref(false)
const min: Ref<boolean> = ref(false)
const id: Ref<string> = ref(props.id || nextId())
const layerRef = ref<HTMLDivElement | null>(null)
const contentRef = ref<HTMLElement | undefined>()
const type: number = calculateType(props.type)
const resolveAreaFromProps = () =>
  calculateArea(
    props.type,
    resolveLayerAreaInput(props.area, props.width, props.height),
    props.offset
  )
const area: Ref<string[]> = ref(
  resolveAreaFromProps()
)
const offset: Ref<string[]> = ref(
  calculateOffset(props.offset, area.value, type)
)
const injectedZIndex = inject(zIndexKey, null)
const index: Ref<number> = ref(99999)
const visible: Ref<boolean> = ref(false)

const w: Ref<string> = ref(area.value[0])
const h: Ref<string> = ref(area.value[1])
const t: Ref<string> = ref(offset.value[0])
const l: Ref<string> = ref(offset.value[1])

const _w: Ref<string> = ref('')
const _h: Ref<string> = ref('')
const _t: Ref<string> = ref('')
const _l: Ref<string> = ref('')
const hasMovedSinceOpen: Ref<boolean> = ref(false)

const getResizeBounds = (useFallbackMinimum = false) => {
  const minWidth = calculateSizeConstraint(
    props.minWidth,
    'width',
    useFallbackMinimum ? 260 : undefined
  )
  const maxWidth = calculateSizeConstraint(props.maxWidth, 'width')
  const minHeight = calculateSizeConstraint(
    props.minHeight,
    'height',
    useFallbackMinimum ? 115 : undefined
  )
  const maxHeight = calculateSizeConstraint(props.maxHeight, 'height')

  return {
    minWidth,
    maxWidth:
      typeof maxWidth === 'number' && typeof minWidth === 'number' && maxWidth < minWidth
        ? minWidth
        : maxWidth,
    minHeight,
    maxHeight:
      typeof maxHeight === 'number' && typeof minHeight === 'number' && maxHeight < minHeight
        ? minHeight
        : maxHeight,
  }
}

const normalizeConstrainedSizeValue = (
  value: LayerResizeOptions['width'],
  axis: 'width' | 'height',
  useFallbackMinimum = false
) => {
  const normalizedValue = normalizeLayerSizeValue(value)
  if (!normalizedValue) {
    return undefined
  }

  const bounds = getResizeBounds(useFallbackMinimum)
  const minValue = axis === 'width' ? bounds.minWidth : bounds.minHeight
  const maxValue = axis === 'width' ? bounds.maxWidth : bounds.maxHeight

  if (minValue === undefined && maxValue === undefined) {
    return normalizedValue
  }

  const fallbackSize =
    axis === 'width'
      ? layerRef.value?.offsetWidth
      : layerRef.value?.offsetHeight
  const resolvedSize = calculateSizeConstraint(
    normalizedValue,
    axis,
    fallbackSize
  )

  if (resolvedSize === undefined) {
    return normalizedValue
  }

  let nextSize = resolvedSize
  if (typeof minValue === 'number') {
    nextSize = Math.max(nextSize, minValue)
  }
  if (typeof maxValue === 'number') {
    nextSize = Math.min(nextSize, maxValue)
  }

  return `${Math.round(nextSize * 100) / 100}px`
}

/**
 * prompt module
 */

const PromptValue = ref(props.value)

watch(
  () => props.value,
  () => {
    PromptValue.value = props.value
  }
)

const setIndex = () => {
  if (typeof props.zIndex === 'number' && Number.isFinite(props.zIndex)) {
    index.value = props.zIndex
    return
  }
  const next = nextIndex()
  const injectedBase = injectedZIndex?.value
  index.value =
    typeof injectedBase === 'number' && Number.isFinite(injectedBase) && next < injectedBase
      ? injectedBase
      : next
}

/**
 * 监听 props 的 zIndex 改变, 更新弹出层元素层级
 */
watch(
  () => props.zIndex,
  () => {
    setIndex()
  },
  { immediate: true }
)

/**
 * 首次打开
 */
const firstOpenDelayCalculation = function () {
  nextTick(async () => {
    if (!visible.value) return
    area.value = resolveAreaFromProps()
    if (type == 5) {
      const list = Array.isArray(props.imgList) ? props.imgList : []
      const safeIdx = Math.max(0, Math.min(props.startIndex ?? 0, list.length - 1))
      const photo = list[safeIdx]
      if (photo?.src) {
        try {
          area.value = await calculatePhotosArea(photo.src, props)
        } catch {
          area.value = ['320px', '240px']
        }
      }
      if (!visible.value) return
    }
    let _area = area.value
    if (_area[0] == undefined || _area[1] == undefined) {
      _area = getArea(layerRef.value)
    }

    if (type == 6) {
      offset.value = calculateNotifOffset(props.offset, _area, id.value)
    } else {
      offset.value = calculateOffset(props.offset, _area, type)
    }

    resetPosition()
    resetArea()
    supportMove()
  })
}

/**
 * Component 模式, 关闭事件（清理状态，不触发 revert 业务回调）
 **/
const beforeCloseSaveData = function () {
  if (min.value) {
    updateMinArrays(id.value, false)
    min.value = false
  }
  if (max.value) {
    max.value = false
  }
  if (type === 6) {
    removeNotifiyFromQueen(id.value)
  }
  _w.value = ''
  _h.value = ''
  _t.value = ''
  _l.value = ''
}

const baseMaxHandle = () => {
  _t.value = t.value
  _l.value = l.value
  _w.value = w.value
  _h.value = h.value
  w.value = maxArea().w
  h.value = maxArea().h
  t.value = maxOffset().t
  l.value = maxOffset().l
}

/**
 * 弹层最大化
 */
const maxHandle = () => {
  if (max.value) {
    w.value = _w.value
    h.value = _h.value
    if (_t.value) t.value = _t.value
    if (_l.value) l.value = _l.value
    max.value = false
    listenDocument()
    props.revert(id.value)
  } else {
    removeListener()
    baseMaxHandle()
    max.value = true
    props.full(id.value)
  }
}

const baseMinHandle = () => {
  const minWidth = 180
  const minHeight = 51
  const bottomGap = 0
  const leftGap = 10

  // 计算当前已有的最小化窗口数量
  const minIndex = updateMinArrays(id.value, true)

  // 计算左侧位置，从左到右排列
  let left = leftGap + (minWidth + 10) * minIndex

  // 如果超出屏幕宽度，换行
  const maxWidth =
    (typeof document !== 'undefined' ? document.documentElement?.clientWidth : 0) || 1024
  if (left + minWidth > maxWidth) {
    left = leftGap
  }

  _w.value = w.value
  _h.value = h.value
  _t.value = t.value
  _l.value = l.value
  h.value = minHeight + 'px'
  w.value = minWidth + 'px'
  t.value = `calc(100% - ${minHeight + bottomGap}px)`
  l.value = left + 'px'
}

/**
 * 弹层最小化
 */
const minHandle = async () => {
  if (min.value) {
    updateMinArrays(id.value, false)
    w.value = _w.value
    h.value = _h.value
    if (_t.value) t.value = _t.value
    if (_l.value) l.value = _l.value
    min.value = false
    setTop()
    listenDocument()
    props.revert(id.value)
  } else {
    removeListener()
    baseMinHandle()
    min.value = true
    props.min(id.value)
  }
}

/**
 * 监听 modalValue 的值 (template 专属)
 */
watch(
  () => props.modelValue,
  (nextModelValue) => {
    if (visible.value !== nextModelValue) {
      visible.value = nextModelValue
    }
  },
  { immediate: true }
)

/**
 * 监听 visible 值
 */
watch(
  () => visible.value,
  (nextVisible, previousVisible) => {
    if (nextVisible === previousVisible) {
      return
    }

    if (!nextVisible && previousVisible === undefined) {
      return
    }

    if (nextVisible) {
      hasMovedSinceOpen.value = false
      firstOpenDelayCalculation()
      setIndex()
      listenDocument()
      nextTick(() => {
        props.success(id.value)
      })
      return
    }

    detachDragListeners()
    removeListener()
    beforeCloseSaveData()
    if (previousVisible !== undefined) {
      props.end(id.value)
    }
  },
  { immediate: true, flush: 'post' }
)

/**
 * 弹层类型
 */
const boxClasses = computed(() => {
  return [
    {
      'zan-layer-dialog': type === 0 || type === 7,
      'zan-layer-page': type === 1,
      'zan-layer-iframe': type === 2,
      'zan-layer-loading': type === 3,
      'zan-layer-drawer': type === 4,
      'zan-layer-photos': type === 5,
      'zan-layer-notifiy': type === 6,
      'zan-layer-msg': props.isMessage,
      'zan-layer-hui': props.isMessage && !props.icon,
    },
    props.layerClasses,
  ]
})

let cleanupMove: (() => void) | null = null
let cleanupResize: (() => void) | null = null

const detachDragListeners = () => {
  cleanupMove?.()
  cleanupMove = null
  cleanupResize?.()
  cleanupResize = null
}

/**
 * 拖拽拉伸（move 与 resize 解耦，并管理解绑生命周期）
 */
const supportMove = function () {
  if (type === 4) {
    detachDragListeners()
    return
  }
  nextTick(() => {
    detachDragListeners()
    if (!layerRef.value || !visible.value) return
    if (props.move) {
      cleanupMove = useMove(
        layerRef.value,
        props.moveOut,
        (left: string, top: string) => {
          l.value = left
          t.value = top
          hasMovedSinceOpen.value = true
          if (!min.value) {
            _l.value = left
            _t.value = top
          }
          props.moving(id.value, { top, left })
        },
        () => {
          const options = {
            left: l.value,
            top: t.value,
            isMin: min.value,
            isMax: max.value,
          }
          const [left, top] = props.moveEnd(id.value, options) || []

          if (top && left) {
            l.value = left
            t.value = top
          }
        },
        () => {
          props.moveStart(id.value)
        }
      )
    }
    if (props.resize) {
      cleanupResize = useResize(
        layerRef.value,
        (width: string, height: string) => {
          h.value = height
          w.value = width
          _h.value = height
          _w.value = width
          props.resizing(id.value, { width: width, height: height })
        },
        () => {
          const options = {
            width: w.value,
            height: h.value,
          }
          const [width, height] = props.resizeEnd(id.value, options) || []

          if (width || height) {
            applyLayerSize(
              {
                width: width || undefined,
                height: height || undefined,
              },
              { applyCurrent: true, persistBase: true }
            )
          }
        },
        () => {
          props.resizeStart(id.value)
        },
        () => getResizeBounds(true)
      )
    }
  })
}

// Register only visible, interactive layers. Minimized windows release keyboard ownership.
watch([visible, min, layerRef], ([shown, minimized, element], _, onCleanup) => {
  if (!shown || minimized || !element || type === 3 || type === 6 || props.isMessage) return
  onCleanup(registerLayer({
    id: id.value, element, modal: !!props.shade,
    dismiss: () => { if (props.closeBtn !== false) closeHandle() }
  }))
}, { immediate: true, flush: 'post' })

const htmlFragmentContent = computed(() => {
  const raw =
    typeof props.content === 'function'
      ? (props.content as () => unknown)()
      : props.content
  return raw == null ? '' : String(raw)
})

const hasExplicitBtnType = computed(() => {
  return Array.isArray(props.btn) && props.btn.some((b) => Boolean(b?.type))
})

/**
 * 弹层样式
 */
const styles = computed<any>(() => {
  let style = {
    position:
      props.teleportDisabled || props.teleport != 'body' ? 'absolute' : 'fixed',
    top: t.value,
    left: l.value,
    height: h.value,
    width: w.value,
    animationDuration: props.animDuration,
    zIndex: index.value,
  }
  return style
})

/**
 * 弹层内容
 */
const contentClasses = computed(() => {
  return [
    type === 3 ? `zan-layer-loading${props.load}` : '',
    props.icon ? 'zan-layer-padding' : '',
    props.contentClass,
  ]
})

/**
 * 关闭操作
 */
const closeHandle = () => {
  if (!canDismiss()) {
    if (min.value) void minHandle()
    return
  }
  if (typeof props.beforeClose === 'function') {
    const result = props.beforeClose(id.value)
    // @ts-ignore
    if (result === undefined || (result != undefined && result === true)) {
      props.close(id.value)
      emit('close')
      emit('update:modelValue', false)

      props.internalDestroy && props.internalDestroy()
      if (min.value) {
        updateMinArrays(id.value, !min.value)
      }
    }
  }
}

/**
 * 确定操作
 */
const yesHandle = (...args: Array<any>) => {
  if (typeof props.yes === 'function') props.yes(...args)
  else closeHandle()
}

/**
 * 遮盖层点击
 */
const shadeHandle = () => {
  if (props.shadeClose) closeHandle()
}

/**
 * 弹层图标
 */
const iconClass = computed(() => {
  return ['zan-icon', `zan-icon-ico${props.icon}`]
})

/**
 * 入场动画
 */
const enterActiveClass = computed(() => {
  if (type === 4) {
    return getDrawerAnimationClass(props.offset)
  }
  if (type === 6) {
    return getNotifyAnimationClass(props.offset)
  }
  return `zan-layer-anim-0${props.anim}`
})

/**
 * 离场动画
 */
const leaveActiveClass = computed(() => {
  if (type === 4) {
    return getDrawerAnimationClass(props.offset, true)
  }
  return props.isOutAnim ? `zan-layer-anim-close` : ''
})

/**
 * 打开弹层
 */
const open = () => {
  visible.value = true
}

/**
 * 关闭弹层
 */
const close = () => {
  visible.value = false

  if (type === 6) {
    removeNotifiyFromQueen(id.value)
  }
}

/**
 * 显示遮盖
 */
const shadeVisible = computed(() => {
  return visible.value && props.shade && !min.value
})

/**
 * 拉伸支持
 */
const showResize = computed(() => {
  return props.resize && !max.value && !min.value
})

/**
 * 显示标题
 */
const showTitle = computed(() => {
  return props.title && type != 3 && type != 5 && type != 6
})

/*
 * 图片弹层重新计算
 */
const resetCalculationPohtosArea = function (photoIndex: number) {
  nextTick(async () => {
    const photo = props.imgList?.[photoIndex]
    if (!photo?.src) return
    try {
      area.value = await calculatePhotosArea(photo.src, props)
    } catch {
      return
    }
    if (!visible.value) return
    offset.value = calculateOffset(props.offset, area.value, type)

    w.value = area.value[0]
    h.value = area.value[1]
    t.value = offset.value[0]
    l.value = offset.value[1]
    _w.value = area.value[0]
    _h.value = area.value[1]
  })
}

/**
 * 激活窗口时同步视觉和键盘层级
 */
const setTop = function () {
  if (!props.zIndex && !isTopLayer(id.value)) {
    index.value = nextIndex()
  }
}

const areOffsetValuesEqual = (
  current: string[] | undefined,
  next: string[] | undefined
) => {
  return (current?.[0] || '') === (next?.[0] || '')
    && (current?.[1] || '') === (next?.[1] || '')
}

const syncOffsetWithCurrentArea = () => {
  if (!layerRef.value) {
    return
  }

  const nextOffset = calculateOffset(
    props.offset,
    getArea(layerRef.value),
    type
  )

  if (!areOffsetValuesEqual(offset.value, nextOffset)) {
    offset.value = nextOffset
  }

  if (hasMovedSinceOpen.value && props.lastPosition) {
    return
  }

  const nextTop = (props.lastPosition && _t.value) || nextOffset[0]
  const nextLeft = (props.lastPosition && _l.value) || nextOffset[1]
  if (t.value !== nextTop) {
    t.value = nextTop
  }
  if (l.value !== nextLeft) {
    l.value = nextLeft
  }
}

const applyLayerSize = (
  size: LayerResizeOptions,
  options: {
    applyCurrent?: boolean
    persistBase?: boolean
  } = {}
) => {
  const nextWidth =
    size.width !== undefined
      ? normalizeConstrainedSizeValue(size.width, 'width')
      : undefined
  const nextHeight =
    size.height !== undefined
      ? normalizeConstrainedSizeValue(size.height, 'height')
      : undefined

  if (!nextWidth && !nextHeight) {
    return
  }

  const applyCurrent = options.applyCurrent ?? true
  const persistBase = options.persistBase ?? true

  if (applyCurrent) {
    if (nextWidth) {
      w.value = nextWidth
    }
    if (nextHeight) {
      h.value = nextHeight
    }
  }

  if (persistBase) {
    if (nextWidth) {
      _w.value = nextWidth
    }
    if (nextHeight) {
      _h.value = nextHeight
    }
  }

  if (visible.value && !max.value && !min.value) {
    nextTick(() => {
      syncOffsetWithCurrentArea()
    })
  }
}

const handleAfterEnter = () => {
  if (type === 6) {
    refreshNotifyOffsets(props.offset)
  }
  emit('opened')
}

onUnmounted(() => {
  detachDragListeners()
  removeListener()
  if (min.value) {
    updateMinArrays(id.value, false)
  }
  if (type === 6) {
    removeNotifiyFromQueen(id.value)
  }
})

let resizeObserver: ResizeObserver | undefined
let pendingResizeFrame = 0

const listenDocument = function () {
  nextTick(() => {
    if (
      !visible.value ||
      max.value ||
      min.value ||
      !contentRef.value ||
      resizeObserver ||
      type == 6 ||
      typeof ResizeObserver === 'undefined'
    ) {
      return
    }

    resizeObserver = new ResizeObserver(() => {
      if (layerRef.value && !max.value && !min.value) {
        if (pendingResizeFrame) {
          cancelAnimationFrame(pendingResizeFrame)
        }
        pendingResizeFrame = requestAnimationFrame(() => {
          pendingResizeFrame = 0
          if (!layerRef.value || max.value || min.value) {
            return
          }
          syncOffsetWithCurrentArea()
        })
      }
    })
    resizeObserver.observe(contentRef.value)
  })
}

/**
 * Remove 删除 document 元素
 */
const removeListener = function () {
  if (pendingResizeFrame) {
    cancelAnimationFrame(pendingResizeFrame)
    pendingResizeFrame = 0
  }
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = undefined
  }
}

/**
 * 重新定位 layer 位置
 */
const resetPosition = function (isRevert = false) {
  t.value = (isRevert && props.lastPosition && _t.value) || offset.value[0]
  l.value = (isRevert && props.lastPosition && _l.value) || offset.value[1]
}

/**
 * 根据 area 重新设置 Dom 尺寸（同时应用 min/max 约束）
 */
const resetArea = function () {
  const nextW =
    area.value[0] && area.value[0] !== 'auto'
      ? normalizeConstrainedSizeValue(area.value[0], 'width') || area.value[0]
      : area.value[0]
  const nextH =
    area.value[1] && area.value[1] !== 'auto'
      ? normalizeConstrainedSizeValue(area.value[1], 'height') || area.value[1]
      : area.value[1]
  w.value = nextW
  h.value = nextH
  _w.value = nextW
  _h.value = nextH
}

/**
 * 重置弹层
 */
const reset = function () {
  updateMinArrays(id.value, false)

  min.value = false
  max.value = false
  hasMovedSinceOpen.value = false
  _t.value = ''
  _l.value = ''
  resetPosition()
  resetArea()
  listenDocument()
  if (!props.modelValue) {
    emit('update:modelValue', true)
  }
}

const full = async function () {
  if (min.value) {
    revert()
    resetPosition(true)
  }
  if (!max.value) {
    await nextTick()
    removeListener()
    baseMaxHandle()
    max.value = true
  }
}

const mini = async function () {
  if (max.value) {
    revert()
    resetPosition(true)
  }
  if (!min.value) {
    await nextTick()
    removeListener()
    baseMinHandle()
    min.value = true
  }
}

const revert = () => {
  updateMinArrays(id.value, false)

  min.value = false
  max.value = false
  setTop()
  w.value = _w.value
  h.value = _h.value
  if (_t.value) t.value = _t.value
  if (_l.value) l.value = _l.value
  listenDocument()
}

const resizeTo = (size: LayerResizeOptions) => {
  applyLayerSize(size, {
    applyCurrent: !max.value && !min.value,
    persistBase: true,
  })
}

defineExpose({ reset, open, close, requestClose: closeHandle, full, min: mini, revert, resize: resizeTo })
</script>

<template>
  <Teleport :to="teleport" :disabled="teleportDisabled">
    <Shade
      :index="index"
      :shade-style="shadeStyle"
      :visible="shadeVisible"
      :opacity="shadeOpacity"
      :teleport="teleport"
      :teleportDisabled="teleportDisabled"
      @shade-click="shadeHandle"
    ></Shade>
    <transition
      :enter-active-class="enterActiveClass"
      :leave-active-class="leaveActiveClass"
      @after-enter="handleAfterEnter"
    >
      <div
        ref="layerRef"
        class="zan-layer zan-layer-border"
        :id="id"
        role="dialog"
        tabindex="-1"
        @pointerdown.capture="setTop"
        :aria-label="typeof title === 'string' ? title : undefined"
        :aria-modal="shade ? 'true' : undefined"
        :class="[boxClasses, { 'zan-layer-min': min }]"
        :style="styles"
        v-if="visible"
      >
        <!-- 标题 -->
        <Title
          v-if="showTitle"
          :title="title"
          :titleStyle="titleStyle"
          :move="move"
        >
          <slot name="title"></slot>
        </Title>
        <!-- 内容 -->
        <div
          ref="contentRef"
          class="zan-layer-content"
          :class="contentClasses"
          :style="min === true ? 'display:none' : ''"
        >
          <template v-if="type === 0 || type === 1 || type === 4">
            <i v-if="icon" :class="iconClass"></i>
            <template v-if="slots.default">
              <div class="slot-fragment">
                <slot></slot>
              </div>
            </template>
            <template v-else>
              <template v-if="isHtmlFragment">
                <div
                  class="html-fragment"
                  v-html="htmlFragmentContent"
                ></div>
              </template>
              <template v-else>
                <ZanRender
                  v-if="props.content"
                  :render="() => renderContent(props.content as PropsContentType)"
                ></ZanRender>
              </template>
            </template>
          </template>
          <template v-if="type === 7">
            <Prompt
              v-model:prompt-value="PromptValue"
              :formType="props.formType"
              :maxLength="props.maxLength"
              :placeholder="props.placeholder"
            ></Prompt>
          </template>
          <Iframe v-if="type === 2" :src="props.content as string"></Iframe>
          <Photos
            v-if="type === 5"
            :imgList="props.imgList"
            :startIndex="props.startIndex"
            @reset-calculation-pohtos-area="resetCalculationPohtosArea"
          ></Photos>
          <Notifiy
            v-if="type === 6"
            @close="closeHandle"
            :title="props.title"
            :content="props.content as PropsContentType"
            :isHtmlFragment="props.isHtmlFragment"
            :icon="props.icon"
            :iconClass="iconClass"
            :offset="props.offset"
          ></Notifiy>
        </div>
        <!-- 工具栏 -->
        <HeaderBtn
          v-if="type != 3 && type != 5 && type != 6"
          :maxmin="maxmin"
          :max="max"
          :min="min"
          :closeBtn="closeBtn"
          @on-min="minHandle"
          @on-max="maxHandle"
          @on-close="closeHandle"
        ></HeaderBtn>
        <!-- 操作栏 -->
        <div :style="min === true ? 'display:none' : ''">
          <template v-if="slots.footer || props.footer">
            <Footer :footer="props.footer!" :footerStyle="props.footerStyle">
              <slot name="footer"></slot>
            </Footer>
          </template>
          <template v-else>
            <!-- 按钮 -->
            <div
              v-if="
                ((btn && btn.length > 0) || type === 0 || type === 7) &&
                !isMessage
              "
              class="zan-layer-btn"
              :class="[`zan-layer-btn-${btnAlign}`]"
            >
              <template v-if="btn && btn.length > 0">
                <template v-for="(b, btnIdx) in btn" :key="btnIdx">
                  <a
                    :style="b.style"
                    :class="[
                      b.class,
                      b.type ? `zan-layer-btn-${b.type}` : (!hasExplicitBtnType ? `zan-layer-btn${btnIdx}` : 'zan-layer-btn-default'),
                      { 'zan-layer-btn-disabled': b.disabled },
                    ]"
                    @click="
                      !b.disabled &&
                        (type === 7
                          ? b.callback(id, PromptValue)
                          : b.callback(id))
                    "
                    >{{ b.text }}</a
                  >
                </template>
              </template>
              <template v-else>
                <template v-if="type === 0 || type === 7">
                  <a
                    class="zan-layer-btn0"
                    @click="yesHandle(id, PromptValue)"
                    >{{ yesText }}</a
                  >
                </template>
              </template>
            </div>
          </template>
        </div>
        <!-- 辅助栏 -->
        <span v-if="showResize" class="zan-layer-resize"></span>
      </div>
    </transition>
  </Teleport>
</template>
