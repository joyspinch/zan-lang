import { computed, onMounted, ref, shallowRef } from 'vue';
import { useMessage } from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { copyText } from '@/utils/browser/clipboard';
import { downloadUrlInPlace } from '@/utils/browser/download';
import {
  extractMediaRows,
  filterMediaItems,
  formatSize,
  isAudioItem,
  isImageItem,
  isVideoItem,
  type MediaFilterKind,
  type MediaItem,
  type MediaViewMode
} from './media-helpers';

export interface MediaGalleryProps {
  apiObj: string;
  conf: Record<string, unknown>;
}

export function useMediaGallery(props: MediaGalleryProps) {
  const message = useMessage();

  const loading = ref(false);
  const uploading = ref(false);
  const dragging = ref(false);
  const keyword = ref('');
  const filterKind = ref<MediaFilterKind>('all');
  const viewMode = ref<MediaViewMode>('grid');
  const items = shallowRef<MediaItem[]>([]);
  const fileInputRef = ref<HTMLInputElement | null>(null);
  const previewItem = ref<MediaItem | null>(null);

  const title = computed(() => String(props.conf?.title || '媒体库'));
  const listUrl = computed(() => resolveCrudActionUrl(props.apiObj, String(props.conf?.listUrl || 'list')));
  const uploadUrl = computed(() => resolveCrudActionUrl(props.apiObj, String(props.conf?.uploadUrl || 'upload')));
  const deleteUrl = computed(() => resolveCrudActionUrl(props.apiObj, String(props.conf?.deleteUrl || 'delete')));
  const allowedText = computed(() => String(props.conf?.allowed || ''));

  const filteredItems = computed(() => filterMediaItems(items.value, filterKind.value, keyword.value));

  function openPreview(item: MediaItem) {
    previewItem.value = item;
  }

  function downloadItem(item: MediaItem) {
    downloadUrlInPlace(item.url, item.name);
  }

  async function loadMedia() {
    loading.value = true;
    try {
      const { data, error } = await request({
        url: listUrl.value,
        method: 'POST',
        data: { page: 1, pageSize: 200 }
      });
      if (!error && data) {
        items.value = extractMediaRows(data);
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

  return {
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
  };
}
