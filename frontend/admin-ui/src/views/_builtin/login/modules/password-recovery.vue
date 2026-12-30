<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { requestPasswordCode, resetPassword } from '@/service/api/auth';
import { $t } from '@/locales';

const emit = defineEmits<{ back: [] }>();
const route = useRoute();
const company = computed(() => String(route.query.company || '').trim());
const email = ref('');
const code = ref('');
const password = ref('');
const busy = ref(false);
const remaining = ref(0);
const validEmail = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim()));
let timer: ReturnType<typeof setInterval> | undefined;
let disposed = false;

onUnmounted(() => {
  disposed = true;
  clearInterval(timer);
});

async function send() {
  if (busy.value || remaining.value || !validEmail.value) return;
  busy.value = true;
  try {
    const { error } = await requestPasswordCode(email.value.trim(), company.value);
    if (error || disposed) return;
    window.$message?.success($t('page.login.codeLogin.sendCodeSuccess'));
    remaining.value = 60;
    timer = setInterval(() => {
      remaining.value -= 1;
      if (remaining.value <= 0) clearInterval(timer);
    }, 1000);
  } finally {
    busy.value = false;
  }
}

async function submit() {
  if (busy.value) return;
  if (!validEmail.value || !/^\d{6}$/.test(code.value) || !password.value) {
    window.$message?.warning($t('page.login.resetPwd.invalid'));
    return;
  }
  busy.value = true;
  try {
    const { error } = await resetPassword(email.value.trim(), code.value, password.value, company.value);
    if (error || disposed) return;
    window.$message?.success($t('page.login.resetPwd.success'));
    emit('back');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <NForm size="large" :show-feedback="false" @submit.prevent="submit">
    <div class="mb-16px text-15px font-600">{{ $t('page.login.resetPwd.title') }}</div>
    <NFormItem class="mb-12px" :label="$t('page.login.resetPwd.email')" label-for="reset-email">
      <NInput v-model:value="email" :input-props="{ id: 'reset-email', autocomplete: 'email' }" placeholder="name@company.com" />
    </NFormItem>
    <NFormItem class="mb-12px" :label="$t('page.login.resetPwd.code')" label-for="reset-code">
      <NInputGroup>
        <NInput
          v-model:value="code"
          :input-props="{ id: 'reset-code', autocomplete: 'one-time-code', inputmode: 'numeric' }"
          :maxlength="6"
          :placeholder="$t('page.login.common.codePlaceholder')"
        />
        <NButton :disabled="busy || remaining > 0 || !validEmail" @click="send">
          {{ remaining ? remaining + ' s' : $t('page.login.codeLogin.getCode') }}
        </NButton>
      </NInputGroup>
    </NFormItem>
    <NFormItem class="mb-16px" :label="$t('page.login.resetPwd.password')" label-for="reset-pass">
      <NInput
        v-model:value="password"
        type="password"
        :input-props="{ id: 'reset-pass', autocomplete: 'new-password' }"
        :placeholder="$t('page.login.common.passwordPlaceholder')"
      />
    </NFormItem>
    <NButton type="primary" block attr-type="submit" :loading="busy">{{ $t('page.login.resetPwd.title') }}</NButton>
    <NButton class="mt-16px" text type="primary" :disabled="busy" @click="emit('back')">
      {{ $t('page.login.resetPwd.back') }}
    </NButton>
  </NForm>
</template>
