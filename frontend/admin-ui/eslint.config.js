import pluginVue from 'eslint-plugin-vue';
import vueParser from 'vue-eslint-parser';
import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import unocss from '@unocss/eslint-config/flat';

const sharedRules = {
  eqeqeq: ['error', 'smart'],
  'no-debugger': 'error',
  'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
  'no-var': 'error',
  'prefer-const': 'error',
  '@typescript-eslint/no-explicit-any': 'error',
  '@typescript-eslint/no-unused-vars': [
    'error',
    {
      argsIgnorePattern: '^_',
      varsIgnorePattern: '^_',
      caughtErrorsIgnorePattern: '^_'
    }
  ],
  'unocss/order': 'off',
  'unocss/order-attributify': 'off'
};

export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'public/**']
  },
  ...pluginVue.configs['flat/essential'],
  unocss,
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.mts'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true }
      }
    },
    plugins: {
      '@typescript-eslint': tsPlugin
    },
    rules: sharedRules
  },
  {
    files: ['**/*.vue'],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        parser: tsParser,
        ecmaVersion: 'latest',
        sourceType: 'module',
        extraFileExtensions: ['.vue'],
        ecmaFeatures: { jsx: true }
      }
    },
    plugins: {
      '@typescript-eslint': tsPlugin
    },
    rules: {
      ...sharedRules,
      'vue/multi-word-component-names': 'off',
      'vue/no-mutating-props': 'off',
      'vue/no-unused-vars': 'error',
      'vue/require-default-prop': 'off'
    }
  },
  {
    files: [
      'src/components/zan-grid/grid/**/*.ts',
      'src/components/zan-grid/grid/**/*.vue',
      '**/*.test.ts',
      '**/*.test.mts',
      '**/*.test.mjs'
    ],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off'
    }
  }
];
