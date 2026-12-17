import { computed, effect, inject, Injectable, Injector, NgZone, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { FinanceStore } from './finance.store';
import { FynvoDeviceNative } from './fynvo-device.plugin';

@Injectable({ providedIn: 'root' })
export class PinService {
  private readonly store = inject(FinanceStore);
  private readonly injector = inject(Injector);
  private readonly ngZone = inject(NgZone);
  private readonly _unlocked = signal(true);
  private lifecycleInitialized = false;
  private resumePromptTimer: ReturnType<typeof setTimeout> | null = null;

  readonly isAndroidNative =
    Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

  readonly biometricSupported = signal(false);
  readonly deviceCredentialSupported = signal(false);
  readonly biometricPromptActive = signal(false);
  readonly appIsActive = signal(true);

  readonly deviceLockEnabled = computed(() =>
    Boolean(
      this.store.settings().deviceLockEnabled ??
        this.store.settings().biometricEnabled ??
        this.store.settings().passcodeHash
    )
  );

  // Kept as alias for any template/caller compatibility
  readonly hasPasscode = this.deviceLockEnabled;
  readonly isLocked = computed(() => this.deviceLockEnabled() && !this._unlocked());

  async initLifecycleProtection(): Promise<void> {
    if (this.lifecycleInitialized) return;
    this.lifecycleInitialized = true;

    effect(
      () => {
        if (!this.store.initialized()) return;
        const enabled = this.deviceLockEnabled() && this.isAndroidNative && this.deviceCredentialSupported();
        void this.syncPrivacyScreen(enabled);
      },
      { injector: this.injector }
    );

    if (!this.isAndroidNative) return;

    await this.syncPrivacyScreen(this.deviceLockEnabled() && this.deviceCredentialSupported());

    void FynvoDeviceNative.addListener('lockRequired', () => {
      this.ngZone.run(() => {
        this.appIsActive.set(false);
        this.clearResumePromptTimer();
        if (!this.biometricPromptActive()) {
          this.lockNow();
        }
      });
    });

    void FynvoDeviceNative.addListener('appResumed', ({ lockRequired }) => {
      this.ngZone.run(() => {
        this.appIsActive.set(true);
        if (lockRequired) {
          this.lockNow();
        }
        this.scheduleForegroundUnlockPrompt();
      });
    });

    void App.addListener('appStateChange', ({ isActive }) => {
      this.ngZone.run(() => {
        this.appIsActive.set(isActive);
        if (!isActive) {
          this.clearResumePromptTimer();
          if (!this.biometricPromptActive()) {
            this.lockNow();
          }
        } else {
          this.scheduleForegroundUnlockPrompt();
        }
      });
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        this.ngZone.run(() => {
          if (document.visibilityState === 'hidden') {
            this.appIsActive.set(false);
            this.clearResumePromptTimer();
            if (!this.biometricPromptActive()) {
              this.lockNow();
            }
          } else {
            this.appIsActive.set(true);
            this.scheduleForegroundUnlockPrompt();
          }
        });
      });
    }
  }

  private async syncPrivacyScreen(enabled: boolean): Promise<void> {
    if (!this.isAndroidNative) return;
    try {
      await FynvoDeviceNative.setPrivacyScreen({ enabled });
    } catch {
      // Ignore outside native shell
    }
  }

  private scheduleForegroundUnlockPrompt(): void {
    this.clearResumePromptTimer();
    if (!this.isLocked() || this.biometricPromptActive()) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    this.resumePromptTimer = setTimeout(() => {
      this.resumePromptTimer = null;
      if (this.isLocked() && this.appIsActive() && !this.biometricPromptActive()) {
        void this.unlockWithDeviceSecurity();
      }
    }, 140);
  }

  private clearResumePromptTimer(): void {
    if (this.resumePromptTimer !== null) {
      clearTimeout(this.resumePromptTimer);
      this.resumePromptTimer = null;
    }
  }

  async refreshDeviceSecuritySupport(): Promise<void> {
    if (!this.isAndroidNative) {
      this.biometricSupported.set(false);
      this.deviceCredentialSupported.set(false);
      return;
    }
    try {
      const res = await FynvoDeviceNative.checkBiometricSupport();
      this.biometricSupported.set(Boolean(res.hasBiometric));
      this.deviceCredentialSupported.set(Boolean(res.hasDeviceCredential || res.hasBiometric));
    } catch {
      this.biometricSupported.set(false);
      this.deviceCredentialSupported.set(false);
    }
  }

  evaluateStartupLock(): void {
    if (!this.deviceLockEnabled()) {
      this._unlocked.set(true);
      return;
    }
    // On non-Android platforms or Android devices without a system screen lock configured,
    // keep the user safely unblocked instead of trapping them behind a native-only dialog.
    if (!this.isAndroidNative || !this.deviceCredentialSupported()) {
      this._unlocked.set(true);
      return;
    }
    this._unlocked.set(false);
  }

  lockNow(): void {
    if (this.deviceLockEnabled() && this.isAndroidNative && this.deviceCredentialSupported()) {
      this._unlocked.set(false);
    }
  }

  async setDeviceLockEnabled(enabled: boolean): Promise<{ ok: boolean; error?: string }> {
    if (!this.isAndroidNative) {
      return {
        ok: false,
        error: 'Native phone lock (Fingerprint, Face, Pattern/PIN) is available on Android devices.'
      };
    }

    await this.refreshDeviceSecuritySupport();
    if (!this.deviceCredentialSupported()) {
      return {
        ok: false,
        error: 'Please set up Fingerprint, Face Unlock, or a Screen Lock in Android Settings first.'
      };
    }

    const subtitle = enabled
      ? 'Verify with fingerprint, face, or phone screen lock to protect Fynvo'
      : 'Verify your identity to turn off Fynvo App Lock';

    const auth = await this.unlockWithDeviceSecurity(subtitle);
    if (!auth.authenticated) {
      return { ok: false, error: auth.error || 'Verification cancelled.' };
    }

    await this.store.updateSettings({
      deviceLockEnabled: enabled,
      biometricEnabled: enabled,
      passcodeHash: null
    });
    this._unlocked.set(true);
    return { ok: true };
  }

  async unlockWithDeviceSecurity(
    subtitle = 'Verify with your fingerprint, face, or phone screen lock'
  ): Promise<{ authenticated: boolean; error?: string }> {
    if (!this.isAndroidNative) {
      this._unlocked.set(true);
      return { authenticated: true };
    }
    if (this.biometricPromptActive()) {
      return { authenticated: false, error: 'Prompt already open.' };
    }

    this.biometricPromptActive.set(true);
    try {
      const res = await FynvoDeviceNative.authenticateBiometric({
        title: 'Unlock Fynvo',
        subtitle,
        allowDeviceCredential: true
      });
      if (res.authenticated) {
        this._unlocked.set(true);
      }
      return { authenticated: Boolean(res.authenticated), error: res.error };
    } catch (err) {
      return {
        authenticated: false,
        error: err instanceof Error ? err.message : 'Device authentication failed'
      };
    } finally {
      this.biometricPromptActive.set(false);
    }
  }
}
