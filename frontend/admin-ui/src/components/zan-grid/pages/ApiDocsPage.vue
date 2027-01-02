<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  NAlert,
  NButton,
  NInput,
  NRadioButton,
  NRadioGroup,
  NSelect,
  NSpace,
  NSpin,
  NTag
} from 'naive-ui';
import { copyText as copyToClipboard } from '@/utils/browser/clipboard';
import { downloadUrlInPlace } from '@/utils/browser/download';
import { useApiDocsCatalog } from '../api-docs/useApiDocsCatalog';
import ApiDocsSidebar from '../api-docs/ApiDocsSidebar.vue';
import ApiDocsDetailView from '../api-docs/ApiDocsDetailView.vue';

interface Props {
  apiObj: string;
  conf?: { Conf?: { openapiUrl?: string; listUrl?: string }; [key: string]: unknown };
}

const props = withDefaults(defineProps<Props>(), {
  conf: () => ({})
});

const activeDetailTab = ref('doc');
const openapiUrl = computed(() => String(props.conf?.Conf?.openapiUrl || '/api/docs.json'));
const listUrl = computed(() => String(props.conf?.Conf?.listUrl || '/admin/system/docs/list'));

const {
  loading,
  loadError,
  apiMeta,
  endpoints,
  keyword,
  selectedSection,
  selectedMethod,
  selectedAuth,
  selectedKey,
  expandedBlocks,
  sectionTabs,
  filteredEndpoints,
  groupedEndpoints,
  activeEndpoint,
  fetchDocs,
  resetFilters
} = useApiDocsCatalog({ listUrl, openapiUrl });

async function copyText(text: string, label = '已复制') {
  const ok = await copyToClipboard(text);
  if (ok) {
    window.$message?.success(label);
  } else {
    window.$message?.error('复制失败');
  }
}

function downloadOpenApi() {
  downloadUrlInPlace(openapiUrl.value, 'openapi.json');
}

const methodOptions = [
  { label: '全部方法', value: 'ALL' },
  { label: 'GET', value: 'GET' },
  { label: 'POST', value: 'POST' },
  { label: 'PUT', value: 'PUT' },
  { label: 'DELETE', value: 'DELETE' }
];

const authOptions = [
  { label: '全部认证', value: 'ALL' },
  { label: '公开', value: '公开' },
  { label: '需要登录', value: '需要登录' },
  { label: '需要权限', value: '需要权限' }
];
</script>

<template>
  <div class="apidocs-shell">
    <!-- Top filter & toolbar -->
    <div class="apidocs-topbar">
      <div class="apidocs-topbar-row">
        <div class="apidocs-title-area">
          <span class="apidocs-title">接口文档</span>
          <NTag size="small" type="info" :bordered="false">OpenAPI {{ apiMeta.version }}</NTag>
          <NTag size="small" :bordered="false">
            共 {{ filteredEndpoints.length }} / {{ endpoints.length }} 个接口
          </NTag>
        </div>

        <NSpace :size="8" align="center" wrap>
          <NInput
            v-model:value="keyword"
            size="small"
            clearable
            placeholder="搜索路径、摘要、分组或参数..."
            style="width: 240px"
          />
          <NSelect v-model:value="selectedMethod" size="small" :options="methodOptions" style="width: 112px" />
          <NSelect v-model:value="selectedAuth" size="small" :options="authOptions" style="width: 118px" />
          <NButton size="small" @click="resetFilters">重置</NButton>
          <NButton size="small" type="info" secondary @click="downloadOpenApi">导出 OpenAPI JSON</NButton>
          <NButton size="small" :loading="loading" @click="fetchDocs">刷新</NButton>
        </NSpace>
      </div>

      <div v-if="sectionTabs.length > 1" class="apidocs-section-tabs">
        <NRadioGroup v-model:value="selectedSection" size="small">
          <NRadioButton v-for="tab in sectionTabs" :key="tab.value || '__all__'" :value="tab.value">
            {{ tab.label }} ({{ tab.count }})
          </NRadioButton>
        </NRadioGroup>
      </div>
    </div>

    <div v-if="loading && endpoints.length === 0" class="apidocs-center">
      <NSpin size="medium" />
    </div>
    <NAlert v-else-if="loadError" type="error" :title="loadError" class="m-12px" />

    <!-- Dual-pane explorer -->
    <div v-else class="apidocs-body">
      <ApiDocsSidebar
        v-model:expanded-blocks="expandedBlocks"
        :groups="groupedEndpoints"
        :active-key="activeEndpoint?.key || ''"
        @select="key => (selectedKey = key)"
      />

      <ApiDocsDetailView
        v-model:active-tab="activeDetailTab"
        :endpoint="activeEndpoint"
        @copy="copyText"
      />
    </div>
  </div>
</template>

<style scoped>
.apidocs-shell {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 148px);
  min-height: 520px;
  overflow: hidden;
}

.apidocs-topbar {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--n-border-color, #e5e7eb);
}

.apidocs-topbar-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.apidocs-title-area {
  display: flex;
  align-items: center;
  gap: 8px;
}

.apidocs-title {
  font-size: 15px;
  font-weight: 600;
}

.apidocs-section-tabs {
  overflow-x: auto;
  padding-bottom: 2px;
}

.apidocs-center {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 260px;
}

.apidocs-body {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 12px;
  padding-top: 10px;
}
</style>
