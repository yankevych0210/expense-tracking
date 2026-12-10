import type { CapacitorConfig } from '@capacitor/cli';

/** Нативная обёртка (iOS/Android) — ради виджета на главном экране. Веб-версия и PWA от неё не зависят. */
const config: CapacitorConfig = {
  appId: 'app.kopilka.budget',
  appName: 'Копилка',
  webDir: 'dist',
  ios: { contentInset: 'never' },
  android: { allowMixedContent: false }
};

export default config;
