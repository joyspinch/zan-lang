import { ref } from 'vue';

/**
 * 表单验证规则 Hook
 */
export function useFormRules() {
  const formRules = {
    userName: [{ required: true, message: '请输入用户名', trigger: 'blur' }],
    password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
    phone: [
      { required: true, message: '请输入手机号', trigger: 'blur' },
      { pattern: /^1[3-9]\d{9}$/, message: '手机号格式不正确', trigger: 'blur' }
    ],
    email: [
      { required: true, message: '请输入邮箱', trigger: 'blur' },
      { type: 'email', message: '邮箱格式不正确', trigger: 'blur' }
    ],
    code: [{ required: true, message: '请输入验证码', trigger: 'blur' }]
  };

  const createConfirmPwdRule = (pwd: string) => [
    { required: true, message: '请再次输入密码', trigger: 'blur' },
    {
      validator: (_rule: unknown, value: string) => {
        if (value !== pwd) {
          return new Error('两次输入的密码不一致');
        }
        return true;
      },
      trigger: 'blur'
    }
  ];

  return {
    formRules,
    createConfirmPwdRule
  };
}

/**
 * Naive UI 表单 Hook
 */
export function useNaiveForm() {
  const formRef = ref();
  const loading = ref(false);

  const validate = async () => {
    try {
      await formRef.value?.validate();
      return true;
    } catch {
      return false;
    }
  };

  const restoreValidation = () => {
    formRef.value?.restoreValidation();
  };

  return {
    formRef,
    loading,
    validate,
    restoreValidation
  };
}
