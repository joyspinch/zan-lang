import pluginVue from 'eslint-plugin-vue';
import vueParser from 'vue-eslint-parser';
import unocss from '@unocss/eslint-config/flat';

export default [
  {
    ignores: ['dist/**', 'node_modules/**']
  },
  ...pluginVue.configs['flat/essential'],
  unocss,
  {
    files: ['**/*.vue', '**/*.ts', '**/*.tsx', '**/*.mts'],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        extraFileExtensions: ['.vue']
      }
    },
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/no-mutating-props': 'off',
      'vue/require-default-prop': 'off',
      'unocss/order': 'off',
      'unocss/order-attributify': 'off'
    }
  }
];
