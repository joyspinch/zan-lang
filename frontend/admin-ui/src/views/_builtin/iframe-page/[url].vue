<script setup lang="ts">
import { computed } from 'vue';
import { NResult } from 'naive-ui';
import { isSafeEmbedUrl } from '@/utils/sanitize-html';

interface Props {
  url: string;
}

const props = defineProps<Props>();

const safeUrl = computed(() => (isSafeEmbedUrl(props.url) ? props.url.trim() : ''));
</script>

<template>
  <div class="h-full">
    <iframe
      v-if="safeUrl"
      id="iframePage"
      class="size-full border-0"
      :src="safeUrl"
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
      referrerpolicy="no-referrer"
    ></iframe>
    <div v-else class="h-full flex-center p-24px">
      <NResult status="warning" title="无效的嵌入地址" description="仅支持同源相对路径或 http/https 协议地址。" />
    </div>
  </div>
</template>

<style scoped></style>
