<script setup lang="ts">
import { computed, h, onMounted, ref } from 'vue';
import { NButton, NDataTable, NEmpty, NInput, NText } from 'naive-ui';
import type { DataTableColumns } from 'naive-ui';
import type { ZanTableFilterStrategyItem, ZanTableFilterStrategyProvider, ZanTableFilterStrategyState } from '../table-core/filter-strategy-storage';
import { cloneFilterStrategyState, hasFilterStrategyState, summarizeFilterStrategyState } from '../table-core/filter-strategy-storage';

interface Props {
  provider: ZanTableFilterStrategyProvider;
  tableKey: string;
  currentState: ZanTableFilterStrategyState;
  onApplyState?: (state: ZanTableFilterStrategyState) => void;
  onClose?: () => void;
}

const props = defineProps<Props>();

const loading = ref(false);
const saving = ref(false);
const deletingId = ref('');
const selectedStrategyId = ref('');
const strategyName = ref('');
const strategies = ref<ZanTableFilterStrategyItem[]>([]);

const currentSummary = computed(() => summarizeFilterStrategyState(props.currentState));
const hasCurrentFilterModel = computed(() => hasFilterStrategyState(props.currentState));
const canSaveCurrentModel = computed(() => hasCurrentFilterModel.value && strategyName.value.trim().length > 0);
const selectedStrategy = computed(() => {
  return strategies.value.find(item => item.id === selectedStrategyId.value) || null;
});
const editorTitle = computed(() => selectedStrategy.value ? '编辑过滤策略' : '新过滤策略');

const columns = computed<DataTableColumns<ZanTableFilterStrategyItem>>(() => [
  {
    title: '策略名',
    key: 'name',
    width: 180,
    ellipsis: true
  },
  {
    title: '公式',
    key: 'summary',
    minWidth: 360,
    ellipsis: true,
    render: row => summarizeFilterStrategyState(row.state)
  },
  {
    title: '删除',
    key: 'delete',
    width: 90,
    render: row => {
      return h(NButton, {
        size: 'small',
        type: 'error',
        text: true,
        loading: deletingId.value === row.id,
        onClick: () => removeStrategy(row)
      }, () => '删除');
    }
  }
]);

const loadStrategies = async () => {
  loading.value = true;
  try {
    const result = await props.provider.list({ tableKey: props.tableKey });
    strategies.value = Array.isArray(result) ? result : [];
    if (selectedStrategyId.value && !strategies.value.some(item => item.id === selectedStrategyId.value)) {
      selectedStrategyId.value = '';
    }
  } catch (error) {
    console.error('读取过滤策略失败:', error);
    window.$message?.error('读取过滤策略失败');
  } finally {
    loading.value = false;
  }
};

const applyStrategy = (strategy: ZanTableFilterStrategyItem) => {
  props.onApplyState?.(cloneFilterStrategyState(strategy.state));
  props.onClose?.();
};

const applySelectedStrategy = () => {
  if (!selectedStrategy.value) {
    return;
  }
  applyStrategy(selectedStrategy.value);
};

const selectStrategy = (strategy: ZanTableFilterStrategyItem) => {
  selectedStrategyId.value = strategy.id;
  strategyName.value = strategy.name;
};

const clearStrategySelection = () => {
  selectedStrategyId.value = '';
  strategyName.value = '';
};

const removeStrategy = async (strategy: ZanTableFilterStrategyItem) => {
  deletingId.value = strategy.id;
  try {
    await props.provider.remove({
      tableKey: props.tableKey,
      id: strategy.id
    });
    if (selectedStrategyId.value === strategy.id) {
      clearStrategySelection();
    }
    await loadStrategies();
    window.$message?.success('删除成功');
  } catch (error) {
    console.error('删除过滤策略失败:', error);
    window.$message?.error('删除过滤策略失败');
  } finally {
    deletingId.value = '';
  }
};

const saveCurrentStrategy = async () => {
  if (saving.value) return;
  if (!canSaveCurrentModel.value) {
    return;
  }

  saving.value = true;
  try {
    const now = new Date().toISOString();
    const editingStrategy = selectedStrategy.value;
    await props.provider.save({
      tableKey: props.tableKey,
      strategy: {
        id: editingStrategy?.id || `fts_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        name: strategyName.value.trim(),
        state: cloneFilterStrategyState(props.currentState),
        createdAt: editingStrategy?.createdAt || now,
        updatedAt: now
      }
    });
    await loadStrategies();
    if (editingStrategy) {
      selectedStrategyId.value = editingStrategy.id;
    } else {
      clearStrategySelection();
    }
    window.$message?.success('保存成功');
  } catch (error) {
    console.error('保存过滤策略失败:', error);
    window.$message?.error('保存过滤策略失败');
  } finally {
    saving.value = false;
  }
};

onMounted(() => {
  void loadStrategies();
});
</script>

<template>
  <div class="filter-strategy-content">
    <div class="filter-strategy-content__list">
      <NDataTable
        v-if="strategies.length > 0"
        size="small"
        :columns="columns"
        :data="strategies"
        :loading="loading"
        :pagination="false"
        :single-line="false"
        :single-column="false"
        :row-key="(row) => row.id"
        max-height="320"
        :row-props="(row) => ({ onClick: () => selectStrategy(row), style: row.id === selectedStrategyId ? 'background: var(--n-table-color-hover); cursor: pointer;' : 'cursor: pointer;' })"
      />
      <div v-else class="filter-strategy-content__empty">
        <NEmpty description="暂无过滤策略" />
      </div>
    </div>

    <div class="filter-strategy-content__editor">
      <div class="filter-strategy-content__editor-header">
        <NText depth="3">{{ editorTitle }}</NText>
        <NButton v-if="selectedStrategyId" text type="primary" @click="clearStrategySelection">新建</NButton>
      </div>
      <div class="filter-strategy-content__field">
        <span class="filter-strategy-content__label">当前公式：</span>
        <NInput :value="currentSummary" readonly />
      </div>
      <div class="filter-strategy-content__field">
        <span class="filter-strategy-content__label">策略名：</span>
        <NInput v-model:value="strategyName" placeholder="请输入策略名称" :disabled="saving" @keydown.enter="!$event.isComposing && !$event.repeat && saveCurrentStrategy()" />
      </div>
      <div class="filter-strategy-content__actions">
        <NButton type="primary" ghost :disabled="!selectedStrategy" @click="applySelectedStrategy">
          应用
        </NButton>
        <NButton type="primary" :loading="saving" :disabled="!canSaveCurrentModel" @click="saveCurrentStrategy">
          保存
        </NButton>
        <NButton @click="props.onClose?.()">取消</NButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.filter-strategy-content {
  display: flex;
  flex-direction: column;
  gap: 16px;
  height: 100%;
  padding: 12px;
  background: var(--n-color);
}

.filter-strategy-content__list {
  min-height: 0;
  flex: 1 1 auto;
  border: 1px solid var(--n-border-color);
  border-radius: 6px;
  overflow: hidden;
}

.filter-strategy-content__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 240px;
}

.filter-strategy-content__editor {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--n-border-color);
}

.filter-strategy-content__editor-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.filter-strategy-content__field {
  display: grid;
  grid-template-columns: 72px minmax(0, 1fr);
  gap: 8px;
  align-items: center;
}

.filter-strategy-content__label {
  color: var(--n-text-color-2);
  font-size: 13px;
}

.filter-strategy-content__actions {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  width: 100%;
}

.filter-strategy-content__actions :deep(.n-button) {
  width: 100%;
}
</style>
