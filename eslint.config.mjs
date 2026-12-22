import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'

const config = [
  {
    ignores: ['.claude/**', 'public/**', 'output/**', 'playwright-report/**', 'test-results/**'],
  },
  ...nextCoreWebVitals,
  {
    // eslint-config-next 16 で加わった React Compiler 向けのルールのうち、既存コードが該当するもの。
    // React Compiler は使っていないため、CI を止めずに警告として残す。
    // 既存コードを直したら 'warn' の行を消し、既定の error に戻す。
    files: ['**/*.{js,jsx,mjs,ts,tsx,mts,cts}'],
    rules: {
      'react-hooks/purity': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/static-components': 'warn',
    },
  },
]

export default config
