<script setup lang="ts">
import { computed } from 'vue';
import type { VNode } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/store/modules/auth';
import { useAppStore } from '@/store/modules/app';
import { useShellStore } from '@/store/modules/shell';
import { useRouterPush } from '@/hooks/common/router';
import { useSvgIcon } from '@/hooks/common/icon';
import { joinAppBaseUrl } from '@/service/protocol';
import { $t } from '@/locales';

defineOptions({
  name: 'UserAvatar'
});

const router = useRouter();
const authStore = useAuthStore();
const appStore = useAppStore();
const shellStore = useShellStore();
const { routerPushByKey, toLogin } = useRouterPush();
const { SvgIconVNode } = useSvgIcon();

function loginOrRegister() {
  toLogin();
}

type DropdownKey = 'profile' | 'logout' | 'theme';

type DropdownOption =
  | {
      key: DropdownKey;
      label: string;
      icon?: () => VNode;
    }
  | {
      type: 'divider';
      key: string;
    };

const options = computed(() => {
  const opts: DropdownOption[] = [
    {
      label: shellStore.profileLabel || '个人资料',
      key: 'profile',
      icon: SvgIconVNode({ icon: 'mdi:account-circle-outline', fontSize: 18 })
    },
    {
      label: $t('theme.themeDrawerTitle'),
      key: 'theme',
      icon: SvgIconVNode({ icon: 'carbon:settings', fontSize: 18 })
    },
    {
      type: 'divider',
      key: 'd1'
    },
    {
      label: $t('common.logout'),
      key: 'logout',
      icon: SvgIconVNode({ icon: 'ph:sign-out', fontSize: 18 })
    }
  ];

  return opts;
});

function logout() {
  window.$dialog?.info({
    title: $t('common.tip'),
    content: $t('common.logoutConfirm'),
    positiveText: $t('common.confirm'),
    negativeText: $t('common.cancel'),
    onPositiveClick: async () => {
      try {
        await authStore.resetStore(true);
      } catch (error) {
        console.error('Logout error:', error);
        // Force reload to ensure clean state
        window.location.href = joinAppBaseUrl('/login');
      }
    }
  });
}

function handleDropdown(key: DropdownKey) {
  if (key === 'logout') {
    logout();
  } else if (key === 'theme') {
    appStore.openThemeDrawer();
  } else if (key === 'profile') {
    router.push(shellStore.profilePath || '/admin/profile');
  } else {
    // If your other options are jumps from other routes, they will be directly supported here
    routerPushByKey(key);
  }
}
</script>

<template>
  <NButton v-if="!authStore.isLogin" quaternary @click="loginOrRegister">
    {{ $t('page.login.common.loginOrRegister') }}
  </NButton>
  <NDropdown v-else placement="bottom" trigger="click" :options="options" @select="handleDropdown">
    <div>
      <ButtonIcon>
        <SvgIcon icon="ph:user-circle" class="text-icon-large" />
        <span class="text-16px font-medium">{{ authStore.userInfo.UserName }}</span>
      </ButtonIcon>
    </div>
  </NDropdown>
</template>

<style scoped></style>
