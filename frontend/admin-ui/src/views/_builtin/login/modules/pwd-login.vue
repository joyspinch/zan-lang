<script setup lang="ts">
import { computed, reactive } from 'vue';
import { NButton, NForm, NFormItem, NInput } from 'naive-ui';
import { useAuthStore } from '@/store/modules/auth';
import { useFormRules, useNaiveForm } from '@/hooks/common/form';
import { $t } from '@/locales';

defineOptions({
  name: 'PwdLogin'
});

const authStore = useAuthStore();
const { formRef, validate } = useNaiveForm();

interface FormModel {
  userName: string;
  password: string;
}

const model: FormModel = reactive({
  userName: '',
  password: ''
});

const rules = computed<Record<string, App.Global.FormRule[]>>(() => {
  const { formRules } = useFormRules();

  return {
    userName: formRules.userName,
    password: formRules.password
  };
});

async function handleSubmit() {
  if (authStore.loginLoading) return;
  await validate();
  if (authStore.loginLoading) return;
  const urlCompany = new URLSearchParams(window.location.search).get('company')?.trim() || '';
  await authStore.login(model.userName, model.password, true, urlCompany || undefined);
}
</script>

<template>
  <NForm ref="formRef" :model="model" :rules="rules" size="large" label-placement="top" @submit.prevent="handleSubmit">
    <NFormItem path="userName" :label="$t('page.login.common.userNameLabel')" label-for="zan-user">
      <NInput
        v-model:value="model.userName"
        :input-props="{ id: 'zan-user', autocomplete: 'username' }"
        :placeholder="$t('page.login.common.userNamePlaceholder')"
      />
    </NFormItem>
    <NFormItem path="password" :label="$t('page.login.common.passwordLabel')" label-for="zan-password">
      <NInput
        v-model:value="model.password"
        type="password"
        show-password-on="click"
        :input-props="{ id: 'zan-password', autocomplete: 'current-password' }"
        :placeholder="$t('page.login.common.passwordPlaceholder')"
      />
    </NFormItem>
    <NButton type="primary" size="large" block :loading="authStore.loginLoading" attr-type="submit">
      {{ $t('route.login') }}
    </NButton>
  </NForm>
</template>

<style scoped></style>
