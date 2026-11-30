import { defineConfig } from '@soybeanjs/eslint-config';

export default defineConfig(
  { vue: true, unocss: true },
  {
    rules: {
      'vue/multi-word-component-names': [
        'warn',
        {
          ignores: ['index', 'App', 'Register', '[id]', '[url]']
        }
      ],
      'vue/component-name-in-template-casing': [
        'warn',
        'PascalCase',
        {
          registeredComponentsOnly: false,
          ignores: ['/^icon-/']
        }
      ],
      'unocss/order-attributify': 'off',

      // 将所有错误降级为警告或禁用
      'no-script-url': 'off',
      'no-warning-comments': 'off',
      'no-underscore-dangle': 'off',
      'no-console': 'off',
      'no-nested-ternary': 'off',
      'default-case': 'off',
      'guard-for-in': 'off',
      complexity: 'off',

      // Vue 相关规则
      'vue/no-mutating-props': 'off',
      'vue/no-unused-properties': 'off',
      'vue/require-default-prop': 'off',
      'vue/no-static-inline-styles': 'off',

      // Import 相关规则
      'import/order': 'off'
    }
  },
  {
    // 针对特定文件禁用规则
    files: ['**/CtrlForm.vue'],
    rules: {
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/no-use-before-define': 'off',
      '@typescript-eslint/no-shadow': 'off'
    }
  }
);
