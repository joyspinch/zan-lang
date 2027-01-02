<script setup lang="ts">
import { computed } from 'vue';
import { NEmpty } from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { isSafeEmbedUrl } from '@/utils/browser/sanitize-html';

type UnknownRecord = Record<string, unknown>;

interface Props {
  apiObj: string;
  data?: UnknownRecord;
  chooseRow?: UnknownRecord[];
}

const props = withDefaults(defineProps<Props>(), {
  data: () => ({}),
  chooseRow: () => []
});

function interpolate(template: string, row: UnknownRecord) {
  return template.replace(/\{([^}]+)\}/g, (_, key: string) => {
    const val = row[key.trim()];
    return val === undefined || val === null ? '' : encodeURIComponent(String(val));
  });
}

const resolvedUrl = computed(() => {
  const row = props.chooseRow?.[0] || {};
  const rawUrl = String(props.data?.url || props.data?.Url || props.data?.actionUrl || '').trim();
  if (!rawUrl) return '';

  const base = rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
    ? interpolate(rawUrl, row)
    : resolveCrudActionUrl(props.apiObj, interpolate(rawUrl, row));

  const argsTemplate = String(props.data?.argsTemplate || props.data?.args || '').trim();
  const candidate = !argsTemplate
    ? base
    : (() => {
        const query = interpolate(argsTemplate, row);
        return query ? `${base}${base.includes('?') ? '&' : '?'}${query}` : base;
      })();

  return isSafeEmbedUrl(candidate) ? candidate : '';
});
</script>

<template>
  <div class="iframe-modal-container">
    <iframe
      v-if="resolvedUrl"
      :src="resolvedUrl"
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
      referrerpolicy="no-referrer"
      class="iframe-modal-frame"
    />
    <div v-else class="iframe-modal-empty">
      <NEmpty description="未配置目标页面地址" />
    </div>
  </div>
</template>

<style scoped>
.iframe-modal-container {
  width: 100%;
  height: 100%;
  min-height: 460px;
  display: flex;
}

.iframe-modal-frame {
  width: 100%;
  height: 100%;
  min-height: 460px;
  border: 0;
}

.iframe-modal-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
