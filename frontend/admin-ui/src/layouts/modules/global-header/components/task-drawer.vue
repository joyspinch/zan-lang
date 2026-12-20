<script setup lang="ts">
import { computed } from 'vue';
import {
  NButton,
  NCard,
  NDrawer,
  NDrawerContent,
  NEmpty,
  NProgress,
  NSpace,
  NTag,
  NTimeline,
  NTimelineItem
} from 'naive-ui';
import { useTaskStore } from '@/store/modules/task';
import SvgIcon from '@/components/custom/svg-icon.vue';
import {
  canCancelTask,
  canRetryTask,
  canRollbackTask,
  getTaskProgressStatus,
  getTaskStatusText,
  getTaskStatusType,
  getTaskTimelineEventType,
  isTaskFinished
} from './task-drawer-helpers';

interface Props {
  show: boolean;
}

interface Emits {
  (e: 'update:show', value: boolean): void;
}

defineProps<Props>();
const emit = defineEmits<Emits>();

const taskStore = useTaskStore();

const minimizedLayers = computed(() => taskStore.minimizedLayers);
const backgroundTasks = computed(() => taskStore.backgroundTasks);
const totalCount = computed(() => taskStore.tasks.length);
const hasFinishedTasks = computed(() => backgroundTasks.value.some(t => isTaskFinished(t.status)));

const handleClose = () => {
  emit('update:show', false);
};

// Wait for the drawer to release its focus trap before restoring the window or its draft prompt.
let pendingLayerAction: (() => void) | undefined;
function afterDrawerLeave() {
  const action = pendingLayerAction;
  pendingLayerAction = undefined;
  action?.();
}

const handleRestoreLayer = (id: string) => {
  pendingLayerAction = () => taskStore.restoreMinimizedLayer(id);
  handleClose();
};

const handleCloseLayer = (id: string) => {
  window.$dialog?.warning({
    title: '关闭窗口',
    content: '确定要关闭这个已最小化的窗口吗？',
    positiveText: '确定',
    negativeText: '取消',
    onPositiveClick: () => {
      pendingLayerAction = () => taskStore.closeMinimizedLayer(id);
      handleClose();
    }
  });
};
</script>

<template>
  <NDrawer :show="show" width="min(440px, 100vw)" placement="right" @update:show="handleClose" @after-leave="afterDrawerLeave">
    <NDrawerContent closable>
      <template #header>
        <div class="flex items-center justify-between gap-2 w-full pr-6">
          <div class="flex items-center gap-2">
            <span class="text-base font-semibold">任务与窗口中心</span>
            <NTag v-if="totalCount > 0" :bordered="false" type="info" size="small">
              {{ totalCount }}
            </NTag>
          </div>
          <NButton
            v-if="hasFinishedTasks"
            size="tiny"
            quaternary
            @click="taskStore.clearFinishedTasks()"
          >
            清理已完成
          </NButton>
        </div>
      </template>

      <NEmpty v-if="totalCount === 0" description="暂无最小化窗口或后台任务" class="py-16">
        <template #extra>
          <p class="mx-6 text-xs task-caption leading-relaxed text-center">
            最小化的窗口会收在这里，点击即可还原。后台任务的进度也会在这里更新。
          </p>
        </template>
      </NEmpty>

      <div v-else class="flex flex-col gap-4">
        <div v-if="minimizedLayers.length > 0">
          <div class="mb-2 text-xs font-semibold task-caption">已最小化窗口（点击还原）</div>
          <div class="flex flex-col gap-2">
            <NCard
              v-for="item in minimizedLayers"
              :key="item.id"
              size="small"
              hoverable
              class="cursor-pointer"
              @click="handleRestoreLayer(item.id)"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2 min-w-0">
                  <SvgIcon icon="mdi:window-restore" class="text-primary text-base flex-shrink-0" />
                  <span class="truncate font-medium text-sm">{{ item.name }}</span>
                </div>
                <NSpace :size="6" align="center" class="flex-shrink-0">
                  <NTag size="tiny" :bordered="false" type="primary">{{ item.createDate }}</NTag>
                  <NButton
                    size="tiny"
                    quaternary
                    type="error"
                    @click.stop="handleCloseLayer(item.id)"
                  >
                    关闭
                  </NButton>
                </NSpace>
              </div>
            </NCard>
          </div>
        </div>

        <div v-if="backgroundTasks.length > 0">
          <div class="mb-2 text-xs font-semibold task-caption">后台异步任务</div>
          <div class="flex flex-col gap-3">
            <NCard v-for="task in backgroundTasks" :key="task.id" size="small">
              <div class="flex items-center justify-between gap-2 mb-2">
                <span class="font-medium text-sm truncate">{{ task.name }}</span>
                <NSpace :size="6" align="center" class="flex-shrink-0">
                  <NTag size="tiny" :type="getTaskStatusType(task.status)" :bordered="false">
                    {{ getTaskStatusText(task.status) }}
                  </NTag>
                  <NButton
                    v-if="isTaskFinished(task.status)"
                    size="tiny"
                    quaternary
                    @click="taskStore.removeTask(task.id)"
                  >
                    移除
                  </NButton>
                </NSpace>
              </div>

              <NProgress
                type="line"
                :percentage="task.progress"
                :status="getTaskProgressStatus(task.status)"
                :processing="task.status === 'running'"
                class="mb-2"
              />

              <div class="flex items-center justify-between text-xs task-caption mb-2">
                <span class="truncate">{{ task.msg }}</span>
                <span class="flex-shrink-0 ml-2">{{ task.createDate }}</span>
              </div>

              <NSpace v-if="task.cancelUrl || task.retryUrl || task.rollbackUrl" :size="6" class="mb-2">
                <NButton
                  v-if="canCancelTask(task)"
                  size="tiny"
                  type="warning"
                  secondary
                  @click="taskStore.runTaskAction(task.id, 'cancel')"
                >
                  取消任务
                </NButton>
                <NButton
                  v-if="canRetryTask(task)"
                  size="tiny"
                  type="info"
                  secondary
                  @click="taskStore.runTaskAction(task.id, 'retry')"
                >
                  重试失败
                </NButton>
                <NButton
                  v-if="canRollbackTask(task)"
                  size="tiny"
                  type="error"
                  secondary
                  @click="taskStore.runTaskAction(task.id, 'rollback')"
                >
                  一键回滚
                </NButton>
              </NSpace>

              <div v-if="task.steps && task.steps.length > 0" class="mb-2 flex flex-wrap gap-1.5">
                <NTag
                  v-for="(step, idx) in task.steps"
                  :key="step.seq ?? idx"
                  size="tiny"
                  :type="getTaskStatusType(step.status)"
                  :bordered="false"
                >
                  #{{ step.seq ?? idx + 1 }} {{ step.label }}
                </NTag>
              </div>

              <NTimeline v-if="task.events && task.events.length > 0" size="medium" class="mt-2 max-h-40 overflow-y-auto">
                <NTimelineItem
                  v-for="ev in task.events.slice(-8)"
                  :key="ev.seq"
                  :type="getTaskTimelineEventType(ev.type)"
                  :title="ev.message"
                  :time="ev.time"
                />
              </NTimeline>
            </NCard>
          </div>
        </div>
      </div>
    </NDrawerContent>
  </NDrawer>
</template>

<style scoped>
.task-caption { color: var(--zan-muted); }
</style>
