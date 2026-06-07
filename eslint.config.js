// ESLint flat config (ESLint 9+). ESM, бо корінь — "type": "module".
// Сервер/shared — strict TS; client (browser) ігнорується тут — додамо
// окрему конфігурацію, коли клієнт виросте.
import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/*.tsbuildinfo',
      'packages/client/**',
    ],
  },
  {
    files: ['**/*.{ts,mts,cts}'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      // Базові type-checked правила.
      ...tsPlugin.configs['recommended-type-checked'].rules,

      // Boundary discipline — явні типи на публічних межах.
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/no-explicit-any': 'error',

      // Чисті імпорти.
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'separate-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],

      // console.log заборонений у src (підштовхує до структурованого логера
      // з фази 7). console.warn/error дозволені — для bootstrap і помилок.
      'no-console': ['warn', { allow: ['warn', 'error'] }],

      // Безпека: явні промахи async.
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
    },
  },
  {
    // Boot-скрипти й диагностика — їм console.log потрібен.
    files: [
      '**/check-runtime.ts',
      '**/index.ts',
      'eslint.config.js',
    ],
    rules: {
      'no-console': 'off',
    },
  },
];
