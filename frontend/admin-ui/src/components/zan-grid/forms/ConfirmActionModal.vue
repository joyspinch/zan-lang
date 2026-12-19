<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { useLayerCloseGuard } from 'zan-layer';
import { NAlert, NButton, NCard, NInput, NSpace } from 'naive-ui';
import type { InputInst } from 'naive-ui';
import { postDataAsync } from '@/service/api/common';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { useShellStore } from '@/store/modules/shell';
import SvgIcon from '@/components/custom/svg-icon.vue';
import ShowDataAlert from './ShowDataAlert.vue';

interface Props {
  apiObj: string;
  store: string;
  title?: string;
  local?: boolean;
  data?: Record<string, any>;
  params?: Record<string, any>;
  chooseRow?: any[];
  tab?: string;
  innerKey?: string;
  innerName?: string;
  onClose?: () => void;
  onRefresh?: () => void;
}

const props = withDefaults(defineProps<Props>(), {
  title: '操作确认',
  local: false,
  data: () => ({}),
  chooseRow: () => [],
  tab: '',
  innerKey: 'id',
  innerName: '名称',
  onClose: () => {},
  onRefresh: () => {}
});

const shellStore = useShellStore();
const submitting = ref(false);
const answer = ref('');
const mathInputRef = ref<InputInst | null>(null);
const mathQuestion = ref({ num1: 1, num2: 1, correctAnswer: 2 });

const normalizedAction = computed(() => String(props.data?.Action || props.store || '').trim().toLowerCase());
const requireDangerGuard = computed(() => {
  if (typeof props.data?.dangerGuard === 'boolean') return props.data.dangerGuard;
  return normalizedAction.value === 'delete' && props.chooseRow.length >= 2;
});
const isDestructive = computed(() => normalizedAction.value === 'delete' || requireDangerGuard.value);
const needRow = computed(() => {
  if (typeof props.data?.needRow === 'boolean') return props.data.needRow;
  if (typeof props.data?.NeedRow === 'boolean') return props.data.NeedRow;
  return props.chooseRow.length > 0;
});
const confirmText = computed(
  () =>
    String(props.data?.confirmText || props.data?.confirm || '').trim() ||
    (requireDangerGuard.value
      ? `批量操作共影响 ${props.chooseRow.length} 条数据且不可恢复，请校验后执行。`
      : isDestructive.value
        ? `确认删除所选 ${props.chooseRow.length || 1} 条数据吗？删除后可能无法恢复。`
        : `确认对所选 ${props.chooseRow.length || 1} 条数据执行「${props.title}」吗？`)
);

const isAnswerCorrect = computed(() => {
  if (!requireDangerGuard.value) return true;
  const value = answer.value.trim();
  return /^\d+$/.test(value) && Number(value) === mathQuestion.value.correctAnswer;
});

const canConfirm = computed(() => {
  if (!props.apiObj) return false;
  if (needRow.value && props.chooseRow.length === 0) return false;
  return isAnswerCorrect.value;
});

function generateMathQuestion() {
  const num1 = Math.floor(Math.random() * 10) + 1;
  const num2 = Math.floor(Math.random() * 10) + 1;
  mathQuestion.value = { num1, num2, correctAnswer: num1 + num2 };
  answer.value = '';
}

function interpolateTemplate(template: string, row: Record<string, any> = {}) {
  return template.replace(/\{([^}]+)\}/g, (_, key: string) => {
    const val = row[key.trim()];
    return val === undefined || val === null ? '' : String(val);
  });
}

function parseArgsTemplate(template: string, row: Record<string, any> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  const resolved = interpolateTemplate(template, row).trim();
  if (!resolved) return out;
  new URLSearchParams(resolved).forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

function buildPayload() {
  const firstRow = props.chooseRow[0] || {};
  const ids = props.chooseRow
    .map(row => row?.id ?? row?.ID ?? row?.Id ?? row?.[props.innerKey])
    .filter(v => v !== undefined && v !== null && String(v).trim() !== '')
    .map(v => String(v));

  const presetPayload =
    props.data?.payload && typeof props.data.payload === 'object' ? { ...props.data.payload } : {};
  const templateArgs = props.data?.argsTemplate ? parseArgsTemplate(String(props.data.argsTemplate), firstRow) : {};

  const body: Record<string, any> = {
    ...shellStore.contextParams,
    ...(props.params || {}),
    ...presetPayload,
    ...templateArgs
  };

  if (ids.length > 0) {
    body.ids = ids.join(',');
    if (ids.length === 1 && body.id === undefined) {
      body.id = ids[0];
    }
    body.data = props.chooseRow;
  }

  return body;
}

async function handleConfirm() {
  if (!canConfirm.value || submitting.value) return;

  try {
    submitting.value = true;
    const rawTarget = String(
      props.data?.actionUrl ||
        props.data?.ActionUrl ||
        props.data?.deleteUrl ||
        props.data?.DeleteUrl ||
        props.data?.url ||
        (normalizedAction.value === 'delete' ? 'batch' : normalizedAction.value)
    ).trim();
    const targetUrl = resolveCrudActionUrl(props.apiObj, rawTarget);
    const method = String(props.data?.method || 'post').trim().toLowerCase();
    const payload = buildPayload();

    const response =
      method === 'get'
        ? await request<Api.Common.Response<any>>({ url: targetUrl, method: 'get', params: payload })
        : await postDataAsync(props.local, targetUrl, payload);

    if (!response?.error) {
      const payloadData =
        response?.data && typeof response.data === 'object' ? (response.data as Record<string, any>) : null;
      const isSessionSwitch = Boolean(
        payloadData &&
          ((typeof payloadData.token === 'string' && payloadData.token.trim().length > 0) ||
            payloadData.activeTenantId !== undefined)
      );
      if (isSessionSwitch && payloadData) {
        const switchMsg = payloadData.companyName
          ? `已切换至：${String(payloadData.companyName)}`
          : '租户会话已切换';
        window.$message?.success(switchMsg);
        props.onClose?.();
        await shellStore.applySessionSwitch(payloadData);
      } else {
        window.$message?.success('操作成功');
        props.onRefresh?.();
        props.onClose?.();
      }
    } else {
      const message = (response.error as any)?.response?.data?.msg || response.error.message || '操作失败';
      window.$message?.error(message);
      if (requireDangerGuard.value) generateMathQuestion();
    }
  } catch (err: any) {
    window.$message?.error(err?.message || '操作失败');
    if (requireDangerGuard.value) generateMathQuestion();
  } finally {
    submitting.value = false;
  }
}

useLayerCloseGuard(() => !submitting.value);
const cancelButton = ref<InstanceType<typeof NButton>>();
const confirmButton = ref<InstanceType<typeof NButton>>();

onMounted(async () => {
  if (requireDangerGuard.value) generateMathQuestion();
  await nextTick();
  if (requireDangerGuard.value) mathInputRef.value?.focus();
  else (isDestructive.value ? cancelButton : confirmButton).value?.$el.focus();
});
</script>

<template>
  <div class="confirm-action-container">
    <div class="confirm-content">
      <NAlert :type="isDestructive ? 'error' : 'warning'" :show-icon="true" class="mb-12px">
        {{ confirmText }}
      </NAlert>

      <ShowDataAlert
        v-if="chooseRow.length > 0"
        :data-list="chooseRow"
        :inner-key="innerKey"
        :inner-name="innerName || '数据'"
        :title="title"
      />

      <NCard v-if="requireDangerGuard" size="small" class="mt-12px">
        <div class="math-guard">
          <div class="text-13px opacity-75 mb-8px">高危批量操作二次确认，请计算结果：</div>
          <div class="flex items-center gap-8px text-16px font-600 tabular-nums">
            <span>{{ mathQuestion.num1 }}</span>
            <span>+</span>
            <span>{{ mathQuestion.num2 }}</span>
            <span>=</span>
            <NInput
              ref="mathInputRef"
              v-model:value="answer"
              placeholder="?"
              :disabled="submitting"
              :status="answer && !isAnswerCorrect ? 'error' : undefined"
              style="width: 88px"
              @keydown.enter="!$event.isComposing && !$event.repeat && handleConfirm()"
            />
          </div>
          <div v-if="answer && !isAnswerCorrect" class="text-12px text-error mt-6px">
            答案错误，请重新计算
          </div>
        </div>
      </NCard>
    </div>

    <div class="confirm-actions">
      <NSpace>
        <NButton
          ref="confirmButton"
          :type="isDestructive ? 'error' : 'primary'"
          :loading="submitting"
          :disabled="!canConfirm"
          @click="handleConfirm"
        >
          <template #icon>
            <SvgIcon :icon="isDestructive ? 'material-symbols:delete' : 'material-symbols:check'" />
          </template>
          确认执行
        </NButton>
        <NButton ref="cancelButton" :disabled="submitting" @click="onClose?.()">取消</NButton>
      </NSpace>
    </div>
  </div>
</template>

<style scoped>
.confirm-action-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 6px;
}

.confirm-content {
  flex: 1;
  overflow-y: auto;
}

.confirm-actions {
  flex-shrink: 0;
  display: flex;
  justify-content: flex-end;
  padding-top: 10px;
  margin-top: 10px;
  border-top: 1px solid var(--zan-line);
}
</style>
