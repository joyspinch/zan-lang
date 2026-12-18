<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/store/modules/auth';
import { useShellStore } from '@/store/modules/shell';
import { useRouteStore } from '@/store/modules/route';
import { useTabStore } from '@/store/modules/tab';
import { $t } from '@/locales';

defineOptions({ name: 'HomePage' });
const route = useRoute();
const auth = useAuthStore();
const shell = useShellStore();
const routes = useRouteStore();
const tabs = useTabStore();
const modules = computed(() => {
  const resumed = new Set(tabs.resumeTabs.map(tab => tab.fullPath));
  return routes.searchMenus.filter(menu => menu.routePath !== route.path && !resumed.has(menu.routePath));
});
</script>

<template>
  <main class="min-h-0 overflow-auto">
    <div class="workspace">
      <header class="zan-page-heading flex-y-center gap-12px">
        <SystemLogo class="size-44px" />
        <div>
          <h2>{{ shell.displayBrand || $t('system.title') }}</h2>
          <p>欢迎回来，{{ auth.userInfo.NickName || auth.userInfo.UserName || '管理员' }}</p>
        </div>
      </header>
      <ResumeWork />
      <nav v-if="modules.length" aria-label="业务模块">
        <RouterLink v-for="menu in modules" :key="menu.key" :to="menu.routePath">
          <component :is="menu.icon" v-if="menu.icon" class="text-18px shrink-0 text-primary" />
          <span class="truncate">{{ menu.label }}</span>
          <icon-lucide-arrow-up-right class="ml-auto shrink-0 opacity-60" />
        </RouterLink>
      </nav>
      <NEmpty v-else-if="!tabs.resumeTabs.length" description="当前账号没有其他可用模块，请联系管理员分配权限。" />
    </div>
  </main>
</template>

<style scoped>
.workspace {
  display: grid;
  gap: 20px;
  padding: var(--zan-gutter);
  background: var(--zan-surface);
  border-radius: var(--zan-radius);
  border: 1px solid var(--zan-line);
}
nav { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 10px; }
a { display: flex; align-items: center; gap: 10px; padding: 14px; background: var(--zan-subtle); border-radius: 8px; }
a:hover { background: var(--zan-active); color: var(--zan-accent); }
</style>
