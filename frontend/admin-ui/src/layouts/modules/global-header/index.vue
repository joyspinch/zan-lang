<script setup lang="ts">
import { defineAsyncComponent, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { onKeyStroke, useFullscreen } from '@vueuse/core';
import { NBadge, NButton, NSelect, NTag } from 'naive-ui';
import { GLOBAL_HEADER_MENU_ID } from '@/constants/app';
import { useAppStore } from '@/store/modules/app';
import { useAuthStore } from '@/store/modules/auth';
import { useThemeStore } from '@/store/modules/theme';
import { useTaskStore } from '@/store/modules/task';
import { useShellStore } from '@/store/modules/shell';
import GlobalLogo from '../global-logo/index.vue';
import GlobalBreadcrumb from '../global-breadcrumb/index.vue';
import GlobalSearch from '../global-search/index.vue';
import ThemeButton from './components/theme-button.vue';
import UserAvatar from './components/user-avatar.vue';

const NotifyBell = defineAsyncComponent(() => import('./components/notify-bell.vue'));
const TaskDrawer = defineAsyncComponent(() => import('./components/task-drawer.vue'));

defineOptions({
  name: 'GlobalHeader'
});

interface Props {
  /** Whether to show the logo */
  showLogo?: App.Global.HeaderProps['showLogo'];
  /** Whether to show the menu toggler */
  showMenuToggler?: App.Global.HeaderProps['showMenuToggler'];
  /** Whether to show the menu */
  showMenu?: App.Global.HeaderProps['showMenu'];
}

defineProps<Props>();

const router = useRouter();
const appStore = useAppStore();
const authStore = useAuthStore();
const themeStore = useThemeStore();
const taskStore = useTaskStore();
const shellStore = useShellStore();
const { isFullscreen, toggle } = useFullscreen();

const displayOptionsOpen = ref(false);
onKeyStroke('Escape', () => {
  displayOptionsOpen.value = false;
});

const taskDrawerMounted = ref(taskStore.drawerVisible);
watch(
  () => taskStore.drawerVisible,
  visible => {
    if (visible) taskDrawerMounted.value = true;
  }
);

const toggleTaskDrawer = () => {
  taskStore.drawerVisible = !taskStore.drawerVisible;
};
</script>

<template>
  <DarkModeContainer class="zan-header h-full flex-y-center px-12px shadow-header">
    <GlobalLogo v-if="showLogo" class="h-full" :style="{ width: themeStore.sider.width + 'px' }" />
    <MenuToggler v-if="showMenuToggler" :collapsed="appStore.siderCollapse" @click="appStore.toggleSiderCollapse" />
    <div v-if="showMenu" :id="GLOBAL_HEADER_MENU_ID" class="h-full flex-y-center flex-1-hidden"></div>
    <div v-else class="h-full flex-y-center flex-1-hidden">
      <GlobalBreadcrumb v-if="!appStore.isMobile" class="ml-12px" />
    </div>
    <div class="header-context">
      <div
        v-if="shellStore.tenantSwitcher && shellStore.tenantSwitcher.options.length > 0"
        id="saas-tenant-switcher"
        class="mr-8px flex items-center gap-6px"
      >
        <span class="text-xs text-gray-500 whitespace-nowrap">
          {{ shellStore.tenantSwitcher.label || '管理视角' }}
        </span>
        <NSelect
          :value="shellStore.tenantSwitcher.currentId"
          :options="shellStore.tenantSwitcher.options"
          :loading="shellStore.impersonateBusy"
          :disabled="shellStore.impersonateBusy"
          size="small"
          filterable
          class="w-200px"
          @update:value="val => shellStore.switchTenantPerspective(Number(val ?? 0))"
        />
        <NTag v-if="shellStore.isImpersonating" type="warning" size="small" round :bordered="false">
          代管中
        </NTag>
        <NButton
          v-if="shellStore.isImpersonating && (shellStore.impersonationExitUrl || shellStore.tenantSwitcher.exitUrl)"
          id="saas-exit-impersonate-btn"
          size="tiny"
          type="warning"
          secondary
          :loading="shellStore.impersonateBusy"
          @click="shellStore.exitImpersonation()"
        >
          退出代管
        </NButton>
      </div>
      <div
        v-else-if="shellStore.multiTenant && shellStore.isImpersonating"
        id="saas-impersonation-bar"
        class="mr-8px flex items-center gap-6px"
      >
        <NTag type="warning" size="small" round :bordered="false">
          代管中：{{ shellStore.companyName || `租户 #${shellStore.tenantId}` }}
        </NTag>
        <NButton
          v-if="shellStore.impersonationExitUrl"
          id="saas-exit-impersonate-btn"
          size="tiny"
          type="warning"
          secondary
          :loading="shellStore.impersonateBusy"
          @click="shellStore.exitImpersonation()"
        >
          退出代管
        </NButton>
      </div>
      <div
        v-else-if="shellStore.multiTenant && shellStore.companyName"
        id="saas-tenant-badge"
        class="mr-8px flex items-center"
      >
        <NTag :type="shellStore.isPlatformHost ? 'info' : 'success'" size="small" round :bordered="false">
          {{ shellStore.companyName }}
        </NTag>
      </div>
      <div
        v-if="shellStore.contextSwitcher && shellStore.contextOptions.length > 0"
        class="mr-8px flex items-center gap-6px"
      >
        <span v-if="shellStore.contextSwitcher.label" class="text-xs text-gray-500 whitespace-nowrap">
          {{ shellStore.contextSwitcher.label }}
        </span>
        <NSelect
          :value="shellStore.contextValue"
          :options="shellStore.contextOptions"
          size="small"
          filterable
          class="w-220px"
          @update:value="val => shellStore.setContextValue(String(val ?? ''))"
        />
      </div>
      <div
        v-if="shellStore.headerBadges.length > 0"
        id="shell-header-badges"
        class="mr-8px flex items-center gap-6px"
      >
        <template v-for="(badge, idx) in shellStore.headerBadges" :key="badge.id || idx">
          <NTag
            v-if="!badge.hideOnMobile || !appStore.isMobile"
            :id="badge.id"
            size="small"
            :bordered="false"
            :type="badge.type || 'info'"
            :class="badge.route ? 'cursor-pointer' : ''"
            round
            @click="badge.route && router.push(badge.route)"
          >
            {{ badge.text }}
          </NTag>
        </template>
      </div>
    </div>
    <div class="header-actions flex-y-center gap-4px">
      <GlobalSearch v-if="themeStore.header.globalSearch.visible" />
      <NotifyBell v-if="authStore.isLogin && shellStore.notifyConfig?.unreadUrl" />
      <div class="relative">
        <ButtonIcon id="task-drawer-btn" tooltip-content="任务与窗口中心" @click="toggleTaskDrawer">
          <icon-lucide-list-checks />
        </ButtonIcon>
        <NBadge
          v-if="taskStore.badgeCount > 0"
          :value="taskStore.badgeCount"
          :max="99"
          class="pointer-events-none absolute -right-1 -top-1"
        />
      </div>
      <ThemeButton />
      <NPopover v-model:show="displayOptionsOpen" trigger="click" placement="bottom-end">
        <template #trigger>
          <NButton quaternary :aria-expanded="displayOptionsOpen" :aria-label="appStore.locale === 'en-US' ? 'Display options' : '显示选项'">
            <icon-lucide-ellipsis class="text-18px" />
          </NButton>
        </template>
        <div class="flex-y-center gap-4px">
          <FullScreen v-if="!appStore.isMobile" :full="isFullscreen" @click="toggle" />
          <LangSwitch
            v-if="themeStore.header.multilingual.visible"
            :lang="appStore.locale"
            :lang-options="appStore.localeOptions"
            @change-lang="appStore.changeLocale"
          />
          <ThemeSchemaSwitch
            :theme-schema="themeStore.themeScheme"
            :is-dark="themeStore.darkMode"
            @switch="themeStore.toggleThemeScheme"
          />
        </div>
      </NPopover>
      <UserAvatar />
    </div>
  </DarkModeContainer>

  <TaskDrawer v-if="taskDrawerMounted" :show="taskStore.drawerVisible" @update:show="val => (taskStore.drawerVisible = val)" />
</template>

<style scoped>
.zan-header { min-width: 0; }
.header-actions { flex: none; }
.header-context { display: flex; align-items: center; overflow: auto; max-width: 48%; }
.header-context > div { flex: none; }
.header-context:empty { display: none; }
@media (max-width: 900px) {
  .header-context:not(:empty) { max-width: clamp(0px, 100vw - 302px, 40%); }
  .header-context :deep(.n-select) { width: 112px; }
  .header-context > div > span.text-xs { display: none; }
  .zan-header { padding-inline: 4px; }
}
@media (max-width: 480px) {
  .zan-header { --mobile-action: clamp(36px, 10.4vw, 42px); }
  .header-actions { gap: 0; }
  .zan-header > :deep(button.n-button),
  .header-actions :deep(button.n-button),
  .header-actions :deep(.profile),
  .header-actions :deep(.zan-search) {
    width: var(--mobile-action);
    height: 40px;
    padding-inline: 0;
    justify-content: center;
  }
  .header-context:not(:empty) { max-width: 40%; }
  #saas-tenant-badge { margin-right: 0; }
  #saas-tenant-badge :deep(.n-tag) { padding-inline: 4px; }
}
</style>
