<script lang="ts" setup>
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { useRouterPush } from '@/hooks/common/router';
import { useAppStore } from '@/store/modules/app';
import { $t } from '@/locales';

defineOptions({ name: 'ExceptionBase' });

type ExceptionType = '403' | '404' | '500';

interface Props {
  /**
   * Exception type
   *
   * - 403: no permission
   * - 404: not found
   * - 500: service error
   */
  type: ExceptionType;
}

const props = defineProps<Props>();

const router = useRouter();
const appStore = useAppStore();
const { routerPushByKey } = useRouterPush();

const isEn = computed(() => appStore.locale === 'en-US');

const meta = computed(() => {
  const dict: Record<ExceptionType, { titleZh: string; titleEn: string; descZh: string; descEn: string }> = {
    '403': {
      titleZh: '无权访问该页面',
      titleEn: 'Access Restricted',
      descZh: '当前账号缺少访问该模块所需的权限位，请联系管理员授予对应角色或菜单权限。',
      descEn: 'Your account lacks the required permission to access this module. Contact an administrator if needed.'
    },
    '404': {
      titleZh: '页面不存在',
      titleEn: 'Page Not Found',
      descZh: '你访问的路由地址可能已变更、已下线，或当前租户尚未启用该功能模块。',
      descEn: 'The route you requested may have moved, been removed, or is not enabled for this workspace.'
    },
    '500': {
      titleZh: '服务暂时不可用',
      titleEn: 'Service Unavailable',
      descZh: '后端接口返回了未预期的错误，可稍后重试或前往监控台查看近期错误日志。',
      descEn: 'The server encountered an unexpected error. Please retry shortly or inspect recent logs.'
    }
  };
  const item = dict[props.type];
  return {
    title: isEn.value ? item.titleEn : item.titleZh,
    desc: isEn.value ? item.descEn : item.descZh,
    backLabel: isEn.value ? 'Go Back' : '返回上一页'
  };
});

function handleGoBack() {
  if (window.history.length > 1) {
    router.back();
  } else {
    routerPushByKey('root');
  }
}
</script>

<template>
  <div class="size-full min-h-480px flex-center p-24px">
    <div class="exception-card max-w-460px w-full text-center">
      <div class="exception-code tabular-nums">{{ type }}</div>
      <h2 class="m-0 mt-12px text-20px font-600 tracking--0.015em">{{ meta.title }}</h2>
      <p class="m-0 mt-10px text-13.5px leading-1.65 opacity-68">{{ meta.desc }}</p>
      <div class="mt-24px flex items-center justify-center gap-10px">
        <NButton @click="handleGoBack">{{ meta.backLabel }}</NButton>
        <NButton type="primary" @click="routerPushByKey('root')">{{ $t('common.backToHome') }}</NButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.exception-card {
  padding: 40px 32px;
  border-radius: 14px;
  background: rgb(var(--container-bg-color));
  border: 1px solid rgba(var(--base-text-color), 0.08);
  box-shadow: 0 2px 12px rgba(15, 23, 42, 0.04);
}

:global(.dark) .exception-card {
  border-color: rgba(255, 255, 255, 0.1);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
}

.exception-code {
  font-size: 64px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.04em;
  color: rgb(var(--primary-color));
}
</style>
