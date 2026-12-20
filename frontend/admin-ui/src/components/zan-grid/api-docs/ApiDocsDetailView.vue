<script setup lang="ts">
import { computed } from 'vue';
import { NButton, NEmpty, NScrollbar, NTabPane, NTabs, NTag } from 'naive-ui';
import { type ApiEndpoint, authTagType, buildCurlPreview, methodTagType } from './api-docs-parser';
import ApiDocsTryPanel from './ApiDocsTryPanel.vue';

defineOptions({ name: 'ApiDocsDetailView' });

const props = defineProps<{
  endpoint: ApiEndpoint | null;
  activeTab: string;
}>();

const emit = defineEmits<{
  'update:activeTab': [tab: string];
  copy: [text: string, label: string];
}>();

const activeBodyParams = computed(() => (props.endpoint?.params || []).filter(p => p.in === 'body'));

const curlPreview = computed(() => {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:8099';
  return buildCurlPreview(props.endpoint, origin);
});
</script>

<template>
  <div class="apidocs-detail">
    <NScrollbar v-if="endpoint" class="h-full">
      <div class="detail-inner">
        <!-- Header card -->
        <div class="endpoint-hero">
          <div class="hero-line">
            <NTag size="medium" :type="methodTagType(endpoint.method)" strong>
              {{ endpoint.method }}
            </NTag>
            <code class="hero-path">{{ endpoint.path }}</code>
            <NButton size="tiny" quaternary type="primary" @click="emit('copy', endpoint.path, '已复制路径')">
              复制路径
            </NButton>
            <NTag size="small" :type="authTagType(endpoint.authText)" :bordered="false">
              {{ endpoint.authText }}
            </NTag>
          </div>
          <div class="hero-summary">{{ endpoint.title }}</div>
          <div v-if="endpoint.action" class="hero-meta">
            <span>所属模块：<strong>{{ endpoint.block }}</strong></span>
            <span class="mx-8px text-#ccc">|</span>
            <span>控制器动作：<code>{{ endpoint.action }}</code></span>
          </div>
        </div>

        <NTabs
          :value="activeTab"
          type="line"
          size="small"
          class="mt-12px"
          @update:value="val => emit('update:activeTab', String(val))"
        >
          <NTabPane name="doc" tab="接口文档">
            <!-- Request Parameters -->
            <div class="doc-section">
              <div class="doc-section-title">请求参数</div>
              <table v-if="endpoint.params.length > 0" class="doc-table">
                <thead>
                  <tr>
                    <th style="width: 180px">参数名</th>
                    <th style="width: 90px">位置</th>
                    <th style="width: 110px">类型</th>
                    <th style="width: 80px">必填</th>
                    <th>默认值 / 说明</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="p in endpoint.params" :key="`${p.in}:${p.name}`">
                    <td><code>{{ p.name }}</code></td>
                    <td><NTag size="tiny" :bordered="false">{{ p.in }}</NTag></td>
                    <td><span class="text-12px text-#666">{{ p.type }}</span></td>
                    <td>
                      <NTag size="tiny" :type="p.required ? 'error' : 'default'" :bordered="false">
                        {{ p.required ? '必填' : '可选' }}
                      </NTag>
                    </td>
                    <td>
                      <span v-if="p.defaultVal">默认：<code>{{ p.defaultVal }}</code></span>
                      <span v-if="p.defaultVal && p.description"> · </span>
                      <span>{{ p.description || (!p.defaultVal ? '—' : '') }}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
              <div v-else class="doc-empty-hint">该接口无需请求参数</div>
            </div>

            <!-- Request Body Example -->
            <div v-if="activeBodyParams.length > 0" class="doc-section">
              <div class="doc-section-header">
                <span class="doc-section-title">请求体示例 (application/json)</span>
                <NButton size="tiny" quaternary @click="emit('copy', endpoint.bodyExample, '已复制请求体')">
                  复制
                </NButton>
              </div>
              <pre class="doc-code">{{ endpoint.bodyExample }}</pre>
            </div>

            <!-- Responses -->
            <div class="doc-section">
              <div class="doc-section-title">响应定义</div>
              <div class="response-list">
                <div v-for="resp in endpoint.responses" :key="resp.status" class="response-card">
                  <div class="response-head">
                    <NTag
                      size="small"
                      :type="resp.status.startsWith('2') ? 'success' : resp.status.startsWith('4') ? 'warning' : 'error'"
                    >
                      {{ resp.status }}
                    </NTag>
                    <span class="response-desc">{{ resp.description }}</span>
                    <span class="response-ct">{{ resp.contentType }}</span>
                  </div>
                  <pre v-if="resp.example" class="doc-code mt-6px">{{ resp.example }}</pre>
                </div>
              </div>
            </div>

            <!-- cURL -->
            <div class="doc-section">
              <div class="doc-section-header">
                <span class="doc-section-title">cURL 示例</span>
                <NButton size="tiny" quaternary @click="emit('copy', curlPreview, '已复制 cURL')">
                  复制 cURL
                </NButton>
              </div>
              <pre class="doc-code">{{ curlPreview }}</pre>
            </div>
          </NTabPane>

          <NTabPane name="try" tab="在线调试">
            <ApiDocsTryPanel :endpoint="endpoint" />
          </NTabPane>
        </NTabs>
      </div>
    </NScrollbar>
    <div v-else class="apidocs-center">
      <NEmpty description="请从左侧选择一个接口查看文档" />
    </div>
  </div>
</template>

<style scoped>
.apidocs-detail {
  flex: 1;
  min-width: 0;
  min-height: 0;
}

.apidocs-center {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 260px;
}

.detail-inner {
  padding: 2px 8px 16px 2px;
}

.endpoint-hero {
  padding: 12px 14px;
  border-radius: 8px;
  border: 1px solid var(--n-border-color, #e5e7eb);
  background: rgba(128, 128, 128, 0.03);
}

.hero-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.hero-path {
  font-size: 14px;
  font-weight: 600;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.hero-summary {
  margin-top: 6px;
  font-size: 14px;
  font-weight: 500;
}

.hero-meta {
  margin-top: 4px;
  font-size: 12px;
  color: #6b7280;
}

.doc-section {
  margin-bottom: 16px;
}

.doc-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}

.doc-section-title {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 6px;
}

.doc-section-header .doc-section-title {
  margin-bottom: 0;
}

.doc-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  border: 1px solid var(--n-border-color, #e5e7eb);
  border-radius: 6px;
}

.doc-table th,
.doc-table td {
  padding: 7px 10px;
  border-bottom: 1px solid var(--n-border-color, #e5e7eb);
  text-align: left;
}

.doc-table th {
  background: rgba(128, 128, 128, 0.05);
  font-weight: 600;
}

.doc-empty-hint {
  font-size: 12px;
  color: #888;
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(128, 128, 128, 0.04);
}

.response-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.response-card {
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--n-border-color, #e5e7eb);
}

.response-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.response-desc {
  font-size: 13px;
  font-weight: 500;
}

.response-ct {
  margin-left: auto;
  font-size: 12px;
  color: #6b7280;
  font-family: monospace;
}

.doc-code {
  margin: 0;
  padding: 10px 12px;
  border-radius: 6px;
  background: rgba(128, 128, 128, 0.07);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
  overflow-x: auto;
  max-height: 240px;
}
</style>
