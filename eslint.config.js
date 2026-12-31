import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'smm-crm-hrm-blueprint.md'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
