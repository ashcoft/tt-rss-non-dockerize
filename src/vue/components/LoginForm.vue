<template>
  <div class="login-wrapper">
    <v-card class="login-card" elevation="8">
      <v-card-title class="login-title">
        <v-icon icon="mdi-rss" size="32" class="mr-2" />
        Tiny Tiny RSS
      </v-card-title>
      <v-card-subtitle>Sign in to continue</v-card-subtitle>

      <v-card-text>
        <v-form v-if="mode === 'login'" @submit.prevent="authStore.otpRequired ? submitOtp() : submit()">
          <!-- Honeypot: hidden from humans, attractive to bots. -->
          <input
            v-model="website"
            class="login-honeypot"
            type="text"
            name="website"
            tabindex="-1"
            autocomplete="off"
            aria-hidden="true"
            aria-label="Leave this field empty"
          />
          <v-text-field
            v-if="!authStore.otpRequired"
            ref="loginUserRef"
            v-model="user"
            label="Username"
            prepend-inner-icon="mdi-account"
            autocomplete="username"
            :disabled="authStore.loggingIn"
            required
          />
          <v-text-field
            v-if="!authStore.otpRequired"
            v-model="password"
            label="Password"
            prepend-inner-icon="mdi-lock"
            type="password"
            autocomplete="current-password"
            :disabled="authStore.loggingIn"
            required
          />
          <v-text-field
            v-if="authStore.otpRequired"
            v-model="otp"
            label="Verification code (OTP)"
            prepend-inner-icon="mdi-shield-key"
            autocomplete="one-time-code"
            :disabled="authStore.loggingIn"
            required
          />
          <div v-if="!authStore.otpRequired" class="login-options">
            <v-checkbox v-model="rememberMe" label="Remember me" density="compact" hide-details />
            <v-checkbox v-model="safeMode" label="Safe mode" density="compact" hide-details />
            <v-checkbox v-model="bwLimit" label="Use less traffic" density="compact" hide-details />
          </div>
          <a
            v-if="!authStore.otpRequired"
            class="forgot-link"
            href="public.php?op=forgotpass"
          >I forgot my password</a>
          <altcha-widget
            v-if="!authStore.otpRequired"
            ref="altchaRef"
            class="login-altcha"
            challenge="public.php?op=loginchallenge"
            name="altcha"
            auto="onload"
            :hidefooter="true"
            @statechange="onAltchaStateChange"
          ></altcha-widget>
          <v-alert
            v-if="authStore.error"
            type="error"
            variant="tonal"
            density="compact"
            class="mb-2"
          >
            {{ authStore.error }}
          </v-alert>
          <v-btn
            type="submit"
            color="primary"
            block
            :loading="authStore.loggingIn"
          >
            {{ authStore.otpRequired ? 'Continue' : 'Log in' }}
          </v-btn>
          <v-btn
            v-if="authStore.otpRequired"
            variant="text"
            block
            class="mt-1"
            @click="authStore.cancelOtp()"
          >
            Back
          </v-btn>
          <v-btn
            v-if="registrationEnabled && !authStore.otpRequired"
            variant="text"
            block
            class="mt-1"
            @click="startRegistration"
          >
            Create account
          </v-btn>
          <!-- HOOK_LOGINFORM_ADDITIONAL_BUTTONS (SSO providers and similar).
               Native forms/links keep working; the fragment is sanitized. -->
          <div v-if="pluginButtonsHtml" class="login-plugin-buttons" v-html="pluginButtonsHtml" />
        </v-form>

        <v-form v-else @submit.prevent="submitRegistration">
          <input
            v-model="website"
            class="login-honeypot"
            type="text"
            name="website"
            tabindex="-1"
            autocomplete="off"
            aria-hidden="true"
            aria-label="Leave this field empty"
          />
          <template v-if="regDone === null">
            <v-text-field
              ref="regLoginRef"
              v-model="regLogin"
              label="Username"
              prepend-inner-icon="mdi-account"
              autocomplete="username"
              :disabled="regBusy"
              required
            />
            <v-text-field
              v-model="regEmail"
              label="Email (optional)"
              prepend-inner-icon="mdi-email-outline"
              type="email"
              autocomplete="email"
              :disabled="regBusy"
            />
            <v-text-field
              v-model="regPassword"
              label="Password"
              prepend-inner-icon="mdi-lock"
              type="password"
              autocomplete="new-password"
              :disabled="regBusy"
              :hint="`At least ${registrationPolicy.min_password_length} characters`"
              persistent-hint
              required
            />
            <v-text-field
              v-model="regConfirm"
              label="Repeat password"
              prepend-inner-icon="mdi-lock-check"
              type="password"
              autocomplete="new-password"
              :disabled="regBusy"
              class="mt-2"
              required
            />
            <altcha-widget
              ref="altchaRef"
              class="login-altcha"
              challenge="public.php?op=loginchallenge"
              name="altcha"
              auto="onload"
              :hidefooter="true"
              @statechange="onAltchaStateChange"
            ></altcha-widget>
            <v-alert
              v-if="regError"
              type="error"
              variant="tonal"
              density="compact"
              class="mb-2"
            >
              {{ regError }}
            </v-alert>
            <v-btn type="submit" color="primary" block :loading="regBusy">Create account</v-btn>
            <v-btn variant="text" block class="mt-1" :disabled="regBusy" @click="backToLogin">
              Back to sign in
            </v-btn>
          </template>
          <v-alert v-else type="success" variant="tonal" density="compact">
            {{ regDone.needsApproval
              ? 'Account created. An administrator has to enable it before you can sign in.'
              : 'Account created. You can sign in now.' }}
            <v-btn variant="text" block class="mt-2" @click="backToLogin">Back to sign in</v-btn>
          </v-alert>
        </v-form>
      </v-card-text>
    </v-card>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import DOMPurify from 'dompurify';
import 'altcha/external';
import 'altcha/altcha.css';
import ShaWorker from 'altcha/workers/sha?worker';
import api from '../api/client';
import { useAuthStore } from '../stores/auth';

type AltchaWidget = HTMLElement & { reset?: () => void };
type AltchaGlobal = { algorithms: Map<string, () => Worker> };

const registerAltchaWorker = () => {
  const altchaGlobal = (globalThis as { $altcha?: AltchaGlobal }).$altcha;

  if (altchaGlobal && !altchaGlobal.algorithms.has('SHA-256')) {
    altchaGlobal.algorithms.set('SHA-256', () => new ShaWorker());
  }
};

registerAltchaWorker();

const authStore = useAuthStore();
const emit = defineEmits<{ (e: 'logged-in'): void }>();

const user = ref('');
const password = ref('');
const rememberMe = ref(false);
const safeMode = ref(false);
const bwLimit = ref(false);
const otp = ref('');
const website = ref('');
const pluginButtonsHtml = ref('');
const altchaRef = ref<AltchaWidget | null>(null);
const altchaPayload = ref('');

type LoginMode = 'login' | 'register';

const mode = ref<LoginMode>('login');

/**
 * Whether the server offers self-registration at all. Off unless an
 * administrator enabled it, so the sign-up entry point stays hidden by default
 * and the form is never shown for an endpoint that would refuse it.
 */
const registrationPolicy = ref({ enabled: false, needs_approval: true, min_password_length: 8 });
const registrationEnabled = computed(() => registrationPolicy.value.enabled);

const regLogin = ref('');
const regEmail = ref('');
const regPassword = ref('');
const regConfirm = ref('');
const regError = ref('');
const regBusy = ref(false);
const regDone = ref<{ needsApproval: boolean } | null>(null);

type FocusableField = { focus: () => void } | null;

const loginUserRef = ref<FocusableField>(null);
const regLoginRef = ref<FocusableField>(null);

/**
 * Swapping the form unmounts the button that was activated, which drops focus to
 * the document body. Move it to the first field of the new view so keyboard and
 * screen-reader users land somewhere deterministic.
 */
const startRegistration = async (): Promise<void> => {
  regError.value = '';
  regDone.value = null;
  mode.value = 'register';
  await nextTick();
  regLoginRef.value?.focus();
};

const backToLogin = async (): Promise<void> => {
  mode.value = 'login';
  await nextTick();
  loginUserRef.value?.focus();
};

const submitRegistration = async (): Promise<void> => {
  if (regBusy.value) return;

  regError.value = '';

  if (regPassword.value !== regConfirm.value) {
    regError.value = 'The passwords do not match.';
    return;
  }

  if (regPassword.value.length < registrationPolicy.value.min_password_length) {
    regError.value = `Use at least ${registrationPolicy.value.min_password_length} characters.`;
    return;
  }

  regBusy.value = true;

  try {
    const response = await api.register({
      login: regLogin.value.trim(),
      password: regPassword.value,
      email: regEmail.value.trim() || undefined,
      honeypot: website.value,
      altcha: altchaPayload.value || undefined,
    });

    if (response.status === 0 && response.content.ok) {
      regDone.value = { needsApproval: response.content.needs_approval };
      regPassword.value = '';
      regConfirm.value = '';
    } else {
      regError.value = response.error || 'Could not create the account.';
      resetAltcha();
    }
  } catch (err) {
    regError.value = err instanceof Error ? err.message : 'Could not create the account.';
    resetAltcha();
  } finally {
    regBusy.value = false;
  }
};

const onAltchaStateChange = (event: Event) => {
  const detail = (event as CustomEvent<unknown>).detail;

  if (detail && typeof detail === 'object') {
    const { state, payload } = detail as { state?: unknown; payload?: unknown };
    altchaPayload.value = state === 'verified' && typeof payload === 'string' ? payload : '';
  }
};

const resetAltcha = () => {
  altchaPayload.value = '';

  if (altchaRef.value?.reset) {
    altchaRef.value.reset();
  } else {
    console.warn('[LoginForm] Altcha widget reset() is not available');
  }
};

onMounted(async () => {
  registerAltchaWorker();

  try {
    const response = await api.getLoginFormButtons();
    if (response.status === 0 && response.content.trim() !== '') {
      pluginButtonsHtml.value = DOMPurify.sanitize(response.content);
    }
  } catch (err) {
    console.warn('Could not load plugin login buttons:', err);
  }

  try {
    const response = await api.getRegistrationPolicy();
    if (response.status === 0) {
      registrationPolicy.value = response.content;
    }
  } catch (err) {
    console.warn('Could not load the registration policy:', err);
  }
});

const submit = async () => {
  if (!user.value || !password.value) return;
  const ok = await authStore.login(user.value, password.value, {
    rememberMe: rememberMe.value,
    safeMode: safeMode.value,
    bwLimit: bwLimit.value,
    honeypot: website.value,
    altcha: altchaPayload.value || undefined,
  });
  if (ok) {
    emit('logged-in');
    authStore.setLoggedIn(true);
  } else {
    resetAltcha();
  }
};

const submitOtp = async () => {
  if (!otp.value) return;
  const ok = await authStore.loginWithOtp(otp.value);
  if (ok) {
    emit('logged-in');
    authStore.setLoggedIn(true);
  }
};
</script>

<style scoped>
/* The login screen renders inside <v-app>, so the Vuetify theme variables are
   available. The card used to be hard-coded white on a hard-coded #f4f4f4 page:
   in the night palettes the theme's on-surface colour is near-white, so every
   label and the subtitle were light text on a white card and unreadable. */
.login-wrapper {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100vh;
  background:
    radial-gradient(circle at 18% 18%, rgba(51, 153, 204, 0.1), transparent 38%),
    radial-gradient(circle at 82% 82%, rgba(102, 187, 85, 0.1), transparent 38%),
    rgb(var(--v-theme-background));
}

.login-card {
  width: 380px;
  border-top: 3px solid #3399cc;
  border-radius: 8px;
  background: rgb(var(--v-theme-surface));
  color: rgb(var(--v-theme-on-surface));
}

.login-title {
  display: flex;
  align-items: center;
  /* on-surface, not primary: the shared primary (#3399cc) is only ~3.2:1 on the
     white and sepia surfaces, below the 4.5:1 this 20px heading needs, and it
     defeats the high-contrast palettes whose on-surface is pure black or white. */
  color: rgb(var(--v-theme-on-surface));
  font-weight: 600;
}

/* Keep the brand accent on the icon, where contrast rules do not apply. */
.login-title :deep(.v-icon) {
  color: rgb(var(--v-theme-primary));
}

/* Vuetify dims the subtitle to 60% opacity, which is too faint on the darker
   palettes; keep it readable while staying secondary. */
.login-card :deep(.v-card-subtitle) {
  opacity: 0.85;
}

.login-options {
  display: flex;
  flex-wrap: wrap;
  gap: 0 16px;
  margin-bottom: 4px;
}

.forgot-link {
  display: inline-block;
  margin-bottom: 12px;
  color: rgb(var(--v-theme-primary));
  font-size: 0.8125rem;
  text-decoration: none;
}

.forgot-link:hover {
  text-decoration: underline;
}

.login-altcha {
  display: block;
  margin: 0 0 12px;
}

.login-honeypot {
  position: absolute;
  left: -9999px;
  width: 1px;
  height: 1px;
  opacity: 0;
}

.login-plugin-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.login-plugin-buttons :deep(button),
.login-plugin-buttons :deep(input[type='submit']) {
  cursor: pointer;
}

/* Plugin login links (SSO providers) inherit the theme stylesheet's colours,
   which were chosen against a white card - the night theme's hover colour drops
   to 1.3:1 once the card follows the dark surface. Pin them to themed colours
   so both states stay readable on every palette. */
.login-plugin-buttons :deep(a) {
  color: rgb(var(--v-theme-primary));
}

.login-plugin-buttons :deep(a:hover),
.login-plugin-buttons :deep(a:focus-visible) {
  color: rgb(var(--v-theme-on-surface));
}
</style>
