<script setup lang="ts">
import { computed } from 'vue';
import { useAuthStore } from '@/store/modules/auth';
import { useShellStore } from '@/store/modules/shell';

defineOptions({
  name: 'HomePage'
});

const authStore = useAuthStore();
const shellStore = useShellStore();
const displayName = computed(() => authStore.userInfo.NickName || authStore.userInfo.UserName || '管理员');
const workspaceTitle = computed(() => shellStore.displayBrand || '管理控制台');
</script>

<template>
  <div class="h-full flex-center p-24px">
    <NCard :bordered="false" class="home-welcome-card max-w-560px w-full">
      <div class="flex items-start gap-16px p-8px">
        <SystemLogo class="size-44px shrink-0 mt-2px" />
        <div class="min-w-0 flex-1">
          <div class="text-12px font-600 tracking-0.06em uppercase text-primary opacity-85">
            {{ workspaceTitle }}
          </div>
          <h2 class="m-0 mt-4px text-20px font-600 tracking--0.015em">
            欢迎回来，{{ displayName }}
          </h2>
          <p class="m-0 mt-8px text-13.5px leading-1.6 opacity-70">
            从左侧导航栏选择业务模块开始工作，或按 <kbd class="home-kbd">Ctrl+K</kbd> 快速搜索菜单与业务数据。
          </p>
        </div>
      </div>
    </NCard>
  </div>
</template>

<style scoped>
.home-welcome-card {
  border-radius: 12px;
  border: 1px solid rgba(var(--base-text-color), 0.08);
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
}

:global(.dark) .home-welcome-card {
  border-color: rgba(255, 255, 255, 0.1);
}

.home-kbd {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 5px;
  font-size: 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  background: rgba(var(--base-text-color), 0.06);
  border: 1px solid rgba(var(--base-text-color), 0.14);
}
</style>
