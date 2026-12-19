<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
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
  NTag,
  useMessage
} from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { copyText } from '@/utils/clipboard';
import { downloadUrlInPlace } from '@/utils/download';

interface MediaItem {
  id: number;
  name: string;
  path: string;
  url: string;
  ext: string;
  size: number;
  sizeText?: string;
  isImage?: boolean;
  uploadedBy?: string;
  createdAt?: string;
}

interface Props {
  apiObj: string;
  conf: Record<string, any>;
}

const props = defineProps<Props>();
const message = useMessage();

const loading = ref(false);
const uploading = ref(false);
const dragging = ref(false);
const keyword = ref('');
const filterKind = ref<'all' | 'image' | 'doc' | 'other'>('all');
const viewMode = ref<'grid' | 'list'>('grid');
const items = shallowRef<MediaItem[]>([]);
const fileInputRef = ref<HTMLInputElement | null>(null);
const previewItem = ref<MediaItem | null>(null);

function isVideoItem(item: MediaItem) {
  return ['mp4', 'webm', 'ogg', 'mov'].includes(String(item.ext || '').toLowerCase());
}

function isAudioItem(item: MediaItem) {
  return ['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(String(item.ext || '').toLowerCase());
}

function openPreview(item: MediaItem) {
  previewItem.value = item;
}

function downloadItem(item: MediaItem) {
  downloadUrlInPlace(item.url, item.name);
}

const title = computed(() => String(props.conf?.title || '媒体库'));
const listUrl = computed(() => resolveCrudActionUrl(props.apiObj, String(props.conf?.listUrl || 'list')));
const uploadUrl = computed(() => resolveCrudActionUrl(props.apiObj, String(props.conf?.uploadUrl || 'upload')));
const deleteUrl = computed(() => resolveCrudActionUrl(props.apiObj, String(props.conf?.deleteUrl || 'delete')));
const allowedText = computed(() => String(props.conf?.allowed || ''));

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp']);
const DOC_EXTS = new Set(['pdf', 'txt', 'md', 'csv', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'json']);

function isImageItem(item: MediaItem) {
  if (typeof item.isImage === 'boolean') return item.isImage;
  return IMAGE_EXTS.has(String(item.ext || '').toLowerCase());
}

function formatSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const filteredItems = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return items.value.filter(it => {
    if (filterKind.value === 'image' && !isImageItem(it)) return false;
    if (filterKind.value === 'doc' && !DOC_EXTS.has(String(it.ext || '').toLowerCase())) return false;
    if (filterKind.value === 'other' && (isImageItem(it) || DOC_EXTS.has(String(it.ext || '').toLowerCase()))) return false;
    if (kw && !String(it.name || '').toLowerCase().includes(kw) && !String(it.ext || '').toLowerCase().includes(kw)) {
      return false;
    }
    return true;
  });
});

async function loadMedia() {
  loading.value = true;
  try {
    const { data, error } = await request({
      url: listUrl.value,
      method: 'POST',
      data: { page: 1, pageSize: 200 }
    });
    if (!error && data) {
      const rows = Array.isArray(data)
        ? data
        : Array.isArray((data as any).Data)
          ? (data as any).Data
          : Array.isArray((data as any).data)
            ? (data as any).data
            : [];
      items.value = rows;
    }
  } finally {
    loading.value = false;
  }
}

function triggerFilePick() {
  fileInputRef.value?.click();
}

async function uploadFiles(files: FileList | File[]) {
  const list = Array.from(files || []);
  if (!list.length) return;
  uploading.value = true;
  let okCount = 0;
  try {
    for (const file of list) {
      const target = `${uploadUrl.value}?name=${encodeURIComponent(file.name)}`;
      const { error } = await request({
        url: target,
        method: 'POST',
        data: file,
        headers: {
          'Content-Type': file.type || 'application/octet-stream'
        }
      });
      if (!error) okCount += 1;
    }
    if (okCount > 0) {
      message.success(`已上传 ${okCount} 个文件`);
      await loadMedia();
    }
  } finally {
    uploading.value = false;
    if (fileInputRef.value) fileInputRef.value.value = '';
  }
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.files?.length) {
    uploadFiles(input.files);
  }
}

function onDrop(event: DragEvent) {
  dragging.value = false;
  if (event.dataTransfer?.files?.length) {
    uploadFiles(event.dataTransfer.files);
  }
}

async function copyUrl(url: string) {
  const ok = await copyText(url);
  if (ok) {
    message.success('已复制访问链接');
  } else {
    message.info(url);
  }
}

async function deleteItem(item: MediaItem) {
  const { error } = await request({
    url: deleteUrl.value,
    method: 'POST',
    data: { id: item.id }
  });
  if (!error) {
    message.success('文件已删除');
    await loadMedia();
  }
}

onMounted(() => {
  loadMedia();
});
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
