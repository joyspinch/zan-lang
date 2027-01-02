<script setup lang="ts">
import {
  NButton,
  NCard,
  NEmpty,
  NImage,
  NInput,
  NModal,
  NPopconfirm,
  NRadioButton,
  NRadioGroup,
  NSpace,
  NSpin,
  NTag
} from 'naive-ui';
import { useMediaGallery, type MediaGalleryProps } from '../media/useMediaGallery';

const props = defineProps<MediaGalleryProps>();

const {
  loading,
  uploading,
  dragging,
  keyword,
  filterKind,
  viewMode,
  items,
  fileInputRef,
  previewItem,
  title,
  allowedText,
  filteredItems,
  isImageItem,
  isVideoItem,
  isAudioItem,
  formatSize,
  openPreview,
  downloadItem,
  loadMedia,
  triggerFilePick,
  onFileChange,
  onDrop,
  copyUrl,
  deleteItem
} = useMediaGallery(props);
</script>

<template>
  <div
    class="media-gallery-page h-full flex flex-col gap-3 overflow-auto p-4"
    @dragover.prevent="dragging = true"
    @dragleave.prevent="dragging = false"
    @drop.prevent="onDrop"
  >
    <input ref="fileInputRef" type="file" multiple class="hidden" @change="onFileChange" />

    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <h2 class="text-base font-semibold">{{ title }}</h2>
        <NTag size="small" round>{{ filteredItems.length }} / {{ items.length }}</NTag>
      </div>
      <NSpace align="center">
        <NInput v-model:value="keyword" size="small" clearable placeholder="搜索文件名或后缀" style="width: 200px" />
        <NRadioGroup v-model:value="filterKind" size="small">
          <NRadioButton value="all">全部</NRadioButton>
          <NRadioButton value="image">图片</NRadioButton>
          <NRadioButton value="doc">文档</NRadioButton>
          <NRadioButton value="other">其他</NRadioButton>
        </NRadioGroup>
        <NRadioGroup v-model:value="viewMode" size="small">
          <NRadioButton value="grid">网格</NRadioButton>
          <NRadioButton value="list">列表</NRadioButton>
        </NRadioGroup>
        <NButton size="small" @click="loadMedia">刷新</NButton>
        <NButton size="small" type="primary" :loading="uploading" @click="triggerFilePick">
          上传文件
        </NButton>
      </NSpace>
    </div>

    <button
      type="button"
      class="w-full cursor-pointer rounded-lg border-2 border-dashed bg-transparent p-3 text-center text-xs text-inherit transition-colors focus-visible:outline-2 focus-visible:outline-primary"
      :class="dragging ? 'border-primary bg-primary/8' : 'border-black/15 opacity-75 hover:border-primary/60 dark:border-white/20'"
      @click="triggerFilePick"
    >
      拖拽文件到此区域，或点击「上传文件」批量上传
      <span v-if="allowedText" class="ml-1 opacity-65">（支持：{{ allowedText }}）</span>
    </button>

    <NSpin :show="loading" class="min-h-0 flex-1">
      <NEmpty v-if="!filteredItems.length" class="py-16" description="暂无媒体文件" />

      <div v-else-if="viewMode === 'grid'" class="grid grid-cols-2 gap-3 lg:grid-cols-5 md:grid-cols-4 sm:grid-cols-3">
        <NCard v-for="item in filteredItems" :key="item.id" size="small" hoverable class="media-card">
          <div class="mb-2 h-32 flex items-center justify-center overflow-hidden rounded bg-black/4 dark:bg-white/5">
            <NImage
              v-if="isImageItem(item)"
              :src="item.url"
              :alt="item.name"
              object-fit="contain"
              class="max-h-32 max-w-full"
            />
            <NTag v-else type="info" size="large" :bordered="false">
              .{{ (item.ext || 'file').toUpperCase() }}
            </NTag>
          </div>
          <div class="truncate text-xs font-medium" :title="item.name">{{ item.name }}</div>
          <div class="mt-0.5 flex items-center justify-between text-[11px] opacity-60">
            <span>{{ item.sizeText || formatSize(item.size) }}</span>
            <span>{{ item.createdAt || '' }}</span>
          </div>
          <div class="mt-2 flex items-center justify-between gap-1">
            <NSpace :size="4">
              <NButton size="tiny" secondary type="primary" @click="openPreview(item)">预览</NButton>
              <NButton size="tiny" secondary @click="copyUrl(item.url)">复制</NButton>
            </NSpace>
            <NPopconfirm @positive-click="deleteItem(item)">
              <template #trigger>
                <NButton size="tiny" quaternary type="error">删除</NButton>
              </template>
              确定删除「{{ item.name }}」吗？
            </NPopconfirm>
          </div>
        </NCard>
      </div>

      <div v-else class="flex flex-col gap-1.5">
        <div
          v-for="item in filteredItems"
          :key="item.id"
          class="flex items-center justify-between gap-3 rounded border border-black/8 px-3 py-2 text-xs dark:border-white/10"
        >
          <div class="min-w-0 flex flex-1 items-center gap-2.5">
            <NTag size="small" :type="isImageItem(item) ? 'success' : 'info'">.{{ item.ext || 'file' }}</NTag>
            <button
              type="button"
              class="truncate border-0 bg-transparent p-0 text-left text-xs font-medium text-primary cursor-pointer hover:underline"
              @click="openPreview(item)"
            >
              {{ item.name }}
            </button>
          </div>
          <div class="flex shrink-0 items-center gap-3 opacity-70">
            <span>{{ item.sizeText || formatSize(item.size) }}</span>
            <span>{{ item.uploadedBy || '—' }}</span>
            <span>{{ item.createdAt || '' }}</span>
          </div>
          <NSpace :size="6" class="shrink-0">
            <NButton size="tiny" secondary type="primary" @click="openPreview(item)">预览</NButton>
            <NButton size="tiny" secondary @click="copyUrl(item.url)">复制链接</NButton>
            <NButton size="tiny" secondary @click="downloadItem(item)">下载</NButton>
            <NPopconfirm @positive-click="deleteItem(item)">
              <template #trigger>
                <NButton size="tiny" quaternary type="error">删除</NButton>
              </template>
              确定删除「{{ item.name }}」吗？
            </NPopconfirm>
          </NSpace>
        </div>
      </div>
    </NSpin>

    <NModal
      :show="Boolean(previewItem)"
      preset="card"
      :title="previewItem ? `文件预览 · ${previewItem.name}` : '文件预览'"
      style="width: 760px; max-width: 92vw"
      @update:show="val => { if (!val) previewItem = null; }"
    >
      <div v-if="previewItem" class="flex flex-col gap-3">
        <div class="flex min-h-240px max-h-460px items-center justify-center overflow-auto rounded-8px bg-black/4 p-4 dark:bg-white/5">
          <img
            v-if="isImageItem(previewItem)"
            :src="previewItem.url"
            :alt="previewItem.name"
            class="max-h-420px max-w-full rounded object-contain"
          />
          <video
            v-else-if="isVideoItem(previewItem)"
            :src="previewItem.url"
            controls
            class="max-h-420px max-w-full rounded"
          />
          <audio v-else-if="isAudioItem(previewItem)" :src="previewItem.url" controls class="w-full" />
          <div v-else class="flex flex-col items-center gap-2 py-8 text-center">
            <NTag type="info" size="large" :bordered="false">.{{ (previewItem.ext || 'file').toUpperCase() }}</NTag>
            <div class="text-sm font-medium">{{ previewItem.name }}</div>
            <div class="text-xs opacity-65">该文件类型暂不支持内联渲染，可直接静默下载到本地查看</div>
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs opacity-75">
          <span>大小：{{ previewItem.sizeText || formatSize(previewItem.size) }} · 上传人：{{ previewItem.uploadedBy || '—' }} · 时间：{{ previewItem.createdAt || '—' }}</span>
          <NSpace :size="8">
            <NButton size="small" secondary @click="copyUrl(previewItem.url)">复制链接</NButton>
            <NButton size="small" type="primary" @click="downloadItem(previewItem)">下载文件</NButton>
          </NSpace>
        </div>
      </div>
    </NModal>
  </div>
</template>
