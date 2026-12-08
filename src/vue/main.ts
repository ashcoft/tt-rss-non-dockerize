/**
 * Tiny Tiny RSS - Vue 3 Application Entry Point
 * 
 * This is the main entry point for the Vue 3 + Vuetify migration.
 * It bootstraps the Vue application and mounts it to the DOM.
 */

import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { createVuetify } from 'vuetify';
import 'vuetify/styles';
import '@mdi/font/css/materialdesignicons.css';
import './styles/tokens.css';
import './styles/reader.css';
import './styles/motion.css';
import App from './App.vue';
import { api } from './api/client';

// Create Pinia state management
const pinia = createPinia();

// Feedly is this fork's default theme. Each palette mirrors a Feedly CSS
// variant so Vuetify surfaces do not paint over the theme's background. The
// `_auto` variants are resolved at runtime from `prefers-color-scheme`.
const baseColors = {
  primary: '#3399cc',
  secondary: '#66bb55',
  error: '#dd4455',
  info: '#3399cc',
  success: '#66bb55',
  warning: '#ee8844',
};

const lightPalette = (background: string, surface: string, onBackground = '#333333', onSurface = '#222222') => ({
  dark: false,
  colors: { ...baseColors, background, surface, 'on-background': onBackground, 'on-surface': onSurface },
});

const darkPalette = (background: string, surface: string, onBackground = '#e0e0e0', onSurface = '#eeeeee') => ({
  dark: true,
  colors: { ...baseColors, background, surface, 'on-background': onBackground, 'on-surface': onSurface },
});

const vuetify = createVuetify({
  theme: {
    defaultTheme: 'feedly',
    themes: {
      light: lightPalette('#f4f4f4', '#ffffff'),
      night: darkPalette('#303030', '#3a3a3a'),
      feedly: lightPalette('#ffffff', '#ffffff'),
      feedlyNight: darkPalette('#111111', '#171717'),
      feedlySepia: lightPalette('#fdf9ed', '#fffdf5', '#2b2b2b', '#1f1f1f'),
      feedlySepiaNight: darkPalette('#121921', '#18222c', '#e6e6e6'),
      feedlyHighContrast: lightPalette('#ffffff', '#ffffff', '#000000', '#000000'),
      feedlyHighContrastNight: darkPalette('#000000', '#0a0a0a', '#ffffff', '#ffffff'),
      feedlySepiaContrast: lightPalette('#fdf9ed', '#fffdf5', '#000000', '#000000'),
      feedlySepiaContrastNight: darkPalette('#191310', '#221a16', '#ffffff', '#ffffff'),
    },
  },
});

// Initialize API client with CSRF token from backend. A failure here is not
// fatal: the adapter fetches the token on demand before the first request.
try {
  await api.initCsrfToken();
} catch (err) {
  console.warn('[Vue 3] CSRF token unavailable; requests will retry on demand.', err);
}

// Create Vue app instance
const app = createApp(App);

// Use Pinia state management
app.use(pinia);

// Use Vuetify UI framework
app.use(vuetify);

// Mount the app on the #vue-app element the PHP shell renders.
const mountPoint = document.getElementById('vue-app');

if (mountPoint) {
  mountPoint.classList.add('app-mounted');

  try {
    app.mount('#vue-app');

    // Fade out the shell's boot splash once the app is mounted.
    const boot = document.getElementById('app-boot');
    if (boot) {
      boot.classList.add('app-boot-done');
      window.setTimeout(() => {
        boot.remove();
      }, 260);
    }
  } catch (err) {
    console.error('[Vue 3] Failed to mount the app', err);

    // Keep the splash visible and turn it into a readable startup error.
    const hint = document.querySelector<HTMLElement>('#app-boot .app-boot-hint');
    if (hint) hint.textContent = 'Could not start Tiny Tiny RSS. Reload the page.';
  }
} else {
  console.warn('[Vue 3] Mount point #vue-app not found. Vue components will be available for lazy loading.');
}

// Export app instance for debugging
export default app;
