<template>
  <div
    class="zan-grid-conditional-cell"
    :class="{
      'has-data-bar': hasDataBar,
      'has-color-scale': hasColorScale,
      'has-icon-set': hasIconSet
    }"
    :style="rootStyle"
    :data-conditional-format-type="activeFormatTypes"
    :data-conditional-format-mode="dataFormatMode"
    :data-conditional-format-ratio="semanticRatio"
    :data-conditional-format-icon-level="iconLevel"
    :data-conditional-format-icon-variant="iconVariant"
    :data-conditional-format-suppress-background="props.suppressBackground ? 'true' : 'false'"
    :data-conditional-format-has-background="hasVisibleBackground ? 'true' : 'false'"
    :data-conditional-format-sign="dataBarSign"
    :data-conditional-format-zero-axis="dataBarZeroAxis"
    :data-conditional-format-bar-start="dataBarStart"
    :data-conditional-format-bar-width="dataBarWidth"
  >
    <div
      v-if="showDataBarZeroAxis"
      class="zan-grid-conditional-zero-axis"
      :style="zeroAxisStyle"
      data-conditional-format-zero-axis-marker="true"
      aria-hidden="true"
    />
    <div
      v-if="hasDataBar && dataBarLayout.width > 0"
      class="zan-grid-conditional-bar"
      :style="barStyle"
      :data-conditional-format-bar="true"
      aria-hidden="true"
    />
    <span
      v-if="hasIconSet && iconGlyph"
      class="zan-grid-conditional-icon"
      :style="{ color: iconSetVisual.color }"
      :data-conditional-format-icon="true"
      aria-hidden="true"
    >
      {{ iconGlyph }}
    </span>
    <span class="zan-grid-cell-content">
      {{ displayText }}
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type {
  ColumnConditionalFormat,
  ColorScaleConditionalFormat,
  ConditionalFormatIconSetVariant,
  ConditionalFormatValueStats,
  DataBarConditionalFormat,
  IconSetConditionalFormat
} from '../types'

const props = defineProps<{
  displayText: string | number | null | undefined
  numericValue: number | null
  format: ColumnConditionalFormat[] | undefined
  stats: ConditionalFormatValueStats | null
  suppressBackground?: boolean
}>()

const displayText = computed(() => {
  const value = props.displayText
  if (value === null || value === undefined) {
    return ''
  }
  return String(value)
})

const formatList = computed<ColumnConditionalFormat[]>(() => {
  return Array.isArray(props.format)
    ? props.format.filter((item): item is ColumnConditionalFormat => !!item)
    : []
})

const isActive = computed(() => {
  return props.numericValue !== null && !!props.stats && formatList.value.length > 0
})

const getLastFormatByType = <T extends ColumnConditionalFormat['type']>(type: T) => {
  for (let index = formatList.value.length - 1; index >= 0; index -= 1) {
    const candidate = formatList.value[index]
    if (candidate.type === type) {
      return candidate as Extract<ColumnConditionalFormat, { type: T }>
    }
  }
  return undefined
}

const dataBarFormat = computed<DataBarConditionalFormat | undefined>(() => getLastFormatByType('dataBar'))
const colorScaleFormat = computed<ColorScaleConditionalFormat | undefined>(() => getLastFormatByType('colorScale'))
const iconSetFormat = computed<IconSetConditionalFormat | undefined>(() => getLastFormatByType('iconSet'))

const clampRatio = (value: number) => {
  if (!Number.isFinite(value)) {
    return 0
  }
  return Math.max(0, Math.min(1, value))
}

const formatSemanticNumber = (value: number | null | undefined) => {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return ''
  }
  return Number(value).toFixed(6)
}

const mixColor = (from: string, to: string, ratio: number) => {
  const normalizedRatio = clampRatio(ratio)
  const parseHex = (color: string) => {
    const normalized = color.replace('#', '').trim()
    const expanded = normalized.length === 3
      ? normalized.split('').map(char => `${char}${char}`).join('')
      : normalized

    if (!/^[0-9a-fA-F]{6}$/.test(expanded)) {
      return null
    }

    return {
      r: parseInt(expanded.slice(0, 2), 16),
      g: parseInt(expanded.slice(2, 4), 16),
      b: parseInt(expanded.slice(4, 6), 16)
    }
  }

  const start = parseHex(from)
  const end = parseHex(to)
  if (!start || !end) {
    return from
  }

  const channel = (left: number, right: number) => Math.round(left + ((right - left) * normalizedRatio))
  return `rgb(${channel(start.r, end.r)}, ${channel(start.g, end.g)}, ${channel(start.b, end.b)})`
}

const normalizedRatio = computed(() => {
  if (!isActive.value || !props.stats || props.numericValue === null) {
    return 0
  }

  const span = props.stats.max - props.stats.min
  if (span <= 0) {
    return props.numericValue > 0 ? 1 : 0
  }

  return clampRatio((props.numericValue - props.stats.min) / span)
})

const dataBarRatio = computed(() => {
  if (!isActive.value || !dataBarFormat.value || !props.stats || props.numericValue === null) {
    return 0
  }

  const mode = dataBarFormat.value.mode || 'percentOfMax'
  if (mode === 'percentOfTotal') {
    const total = props.stats.sumAbs
    if (!total) {
      return 0
    }
    return clampRatio(Math.abs(props.numericValue) / total)
  }

  const max = props.stats.maxAbs
  if (!max) {
    return 0
  }
  return clampRatio(Math.abs(props.numericValue) / max)
})

const dataBarLayout = computed(() => {
  if (!isActive.value || !dataBarFormat.value || !props.stats || props.numericValue === null) {
    return {
      sign: 'none',
      zeroAxis: 0,
      start: 0,
      width: 0,
      showZeroAxis: false
    }
  }

  const value = props.numericValue
  const sign = value > 0
    ? 'positive'
    : value < 0
      ? 'negative'
      : 'zero'

  const hasPositive = props.stats.max > 0
  const hasNegative = props.stats.min < 0
  const mixedSigns = hasPositive && hasNegative
  const ratio = dataBarRatio.value

  if (mixedSigns) {
    const width = clampRatio(ratio * 0.5)
    const start = sign === 'negative'
      ? clampRatio(0.5 - width)
      : 0.5

    return {
      sign,
      zeroAxis: 0.5,
      start: sign === 'zero' ? 0.5 : start,
      width: sign === 'zero' ? 0 : width,
      showZeroAxis: true
    }
  }

  if (hasNegative && !hasPositive) {
    const width = ratio
    return {
      sign,
      zeroAxis: 1,
      start: sign === 'zero' ? 1 : clampRatio(1 - width),
      width: sign === 'zero' ? 0 : width,
      showZeroAxis: false
    }
  }

  return {
    sign,
    zeroAxis: 0,
    start: 0,
    width: sign === 'zero' ? 0 : ratio,
    showZeroAxis: false
  }
})

const dataBarVisual = computed(() => {
  if (!isActive.value || !dataBarFormat.value || props.numericValue === null) {
    return {
      enabled: false,
      color: ''
    }
  }

  const isNegative = props.numericValue < 0
  return {
    enabled: true,
    color: isNegative
      ? (dataBarFormat.value.negativeColor || '#fca5a5')
      : (dataBarFormat.value.color || '#93c5fd')
  }
})

const colorScaleVisual = computed(() => {
  if (!isActive.value || !colorScaleFormat.value || !props.stats || props.numericValue === null) {
    return {
      enabled: false,
      background: 'transparent'
    }
  }

  const minColor = colorScaleFormat.value.minColor || '#ecfeff'
  const midColor = colorScaleFormat.value.midColor || '#fef3c7'
  const maxColor = colorScaleFormat.value.maxColor || '#dcfce7'
  const ratio = normalizedRatio.value
  const background = ratio <= 0.5
    ? mixColor(minColor, midColor, ratio * 2)
    : mixColor(midColor, maxColor, (ratio - 0.5) * 2)

  return {
    enabled: true,
    background
  }
})

const iconSetVisual = computed(() => {
  if (!isActive.value || !iconSetFormat.value || !props.stats || props.numericValue === null) {
    return {
      enabled: false,
      color: '',
      level: -1,
      variant: 'arrows' as ConditionalFormatIconSetVariant
    }
  }

  const ratio = normalizedRatio.value
  const low = typeof iconSetFormat.value.lowThreshold === 'number' ? iconSetFormat.value.lowThreshold : 0.33
  const high = typeof iconSetFormat.value.highThreshold === 'number' ? iconSetFormat.value.highThreshold : 0.66
  const level = ratio >= high ? 2 : (ratio >= low ? 1 : 0)
  const palette = ['#ef4444', '#f59e0b', '#22c55e']

  return {
    enabled: true,
    color: palette[level],
    level,
    variant: iconSetFormat.value.variant || 'arrows'
  }
})

const iconGlyph = computed(() => {
  if (!iconSetVisual.value.enabled) {
    return ''
  }

  const glyphs: Record<ConditionalFormatIconSetVariant, [string, string, string]> = {
    arrows: ['↓', '→', '↑'],
    trafficLights: ['●', '●', '●'],
    signalBars: ['▁', '▅', '█']
  }

  return glyphs[iconSetVisual.value.variant][iconSetVisual.value.level]
})

const dataFormatMode = computed(() => {
  if (!dataBarFormat.value) {
    return ''
  }
  return dataBarFormat.value.mode || 'percentOfMax'
})

const semanticRatio = computed(() => {
  const ratios: string[] = []

  if (dataBarVisual.value.enabled) {
    ratios.push(formatSemanticNumber(dataBarRatio.value))
  }
  if (colorScaleVisual.value.enabled) {
    ratios.push(formatSemanticNumber(normalizedRatio.value))
  }
  if (iconSetVisual.value.enabled) {
    ratios.push(formatSemanticNumber(normalizedRatio.value))
  }

  if (ratios.length <= 1) {
    return ratios[0] || ''
  }

  const entries: string[] = []
  if (dataBarVisual.value.enabled) {
    entries.push(`dataBar:${formatSemanticNumber(dataBarRatio.value)}`)
  }
  if (colorScaleVisual.value.enabled) {
    entries.push(`colorScale:${formatSemanticNumber(normalizedRatio.value)}`)
  }
  if (iconSetVisual.value.enabled) {
    entries.push(`iconSet:${formatSemanticNumber(normalizedRatio.value)}`)
  }
  return entries.join('|')
})

const iconLevel = computed(() => {
  return iconSetVisual.value.enabled
    ? String(iconSetVisual.value.level)
    : ''
})

const iconVariant = computed(() => {
  return iconSetVisual.value.enabled
    ? iconSetVisual.value.variant
    : ''
})

const hasDataBar = computed(() => dataBarVisual.value.enabled)
const hasColorScale = computed(() => colorScaleVisual.value.enabled)
const hasIconSet = computed(() => iconSetVisual.value.enabled)

const activeFormatTypes = computed(() => {
  const types: string[] = []
  if (hasDataBar.value) {
    types.push('dataBar')
  }
  if (hasColorScale.value) {
    types.push('colorScale')
  }
  if (hasIconSet.value) {
    types.push('iconSet')
  }
  return types.join('|')
})

const hasVisibleBackground = computed(() => {
  return colorScaleVisual.value.background !== 'transparent' && !props.suppressBackground
})

const dataBarSign = computed(() => {
  return hasDataBar.value
    ? dataBarLayout.value.sign
    : ''
})

const dataBarZeroAxis = computed(() => {
  return hasDataBar.value
    ? formatSemanticNumber(dataBarLayout.value.zeroAxis)
    : ''
})

const dataBarStart = computed(() => {
  return hasDataBar.value
    ? formatSemanticNumber(dataBarLayout.value.start)
    : ''
})

const dataBarWidth = computed(() => {
  return hasDataBar.value
    ? formatSemanticNumber(dataBarLayout.value.width)
    : ''
})

const showDataBarZeroAxis = computed(() => {
  return hasDataBar.value && dataBarLayout.value.showZeroAxis
})

const rootStyle = computed(() => {
  return {
    background: props.suppressBackground ? 'transparent' : colorScaleVisual.value.background
  }
})

const zeroAxisStyle = computed(() => {
  return {
    left: `${dataBarLayout.value.zeroAxis * 100}%`
  }
})

const barStyle = computed(() => {
  return {
    left: `${dataBarLayout.value.start * 100}%`,
    width: `${dataBarLayout.value.width * 100}%`,
    background: dataBarVisual.value.color
  }
})
</script>

<style scoped>
.zan-grid-conditional-cell {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 0;
  height: 100%;
  padding: 0 2px;
  overflow: hidden;
  border-radius: 4px;
}

.zan-grid-conditional-bar {
  position: absolute;
  top: 50%;
  height: 62%;
  transform: translateY(-50%);
  border-radius: 3px;
  opacity: 0.55;
  pointer-events: none;
}

.zan-grid-conditional-zero-axis {
  position: absolute;
  top: 18%;
  width: 1px;
  height: 64%;
  background: rgba(71, 85, 105, 0.45);
  transform: translateX(-50%);
  pointer-events: none;
}

.zan-grid-conditional-icon {
  position: relative;
  z-index: 1;
  flex: 0 0 auto;
  margin-right: 6px;
  font-size: 12px;
  line-height: 1;
}

.zan-grid-conditional-cell :deep(.zan-grid-cell-content) {
  position: relative;
  z-index: 1;
}
</style>
