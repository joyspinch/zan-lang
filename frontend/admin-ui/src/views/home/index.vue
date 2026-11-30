<script setup lang="ts">
import { computed } from 'vue';
import { useAuthStore } from '@/store/modules/auth';

defineOptions({
  name: 'HomePage'
});

const authStore = useAuthStore();
const displayName = computed(() => authStore.userInfo.NickName || authStore.userInfo.UserName || '管理员');
</script>

<template>
  <div class="h-full flex-center p-24px">
    <NCard :bordered="false" class="max-w-560px w-full card-wrapper">
      <NSpace vertical :size="12">
        <h2 class="text-20px font-600">欢迎回来，{{ displayName }}</h2>
        <p class="text-14px text-#666 dark:text-#aaa">
          请从左侧菜单选择业务功能模块。
        </p>
      </NSpace>
    </NCard>
  </div>
</template>
