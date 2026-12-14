import { computed, inject, Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { FinanceStore } from './finance.store';
import { FynvoDeviceNative } from './fynvo-device.plugin';

@Injectable({ providedIn: 'root' })
export class PinService {
  private readonly store = inject(FinanceStore);
  private readonly _unlocked = signal(true);
  readonly isAndroidNative =
    Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

  readonly biometricSupported = signal(false);
  readonly deviceCredentialSupported = signal(false);
  readonly biometricPromptActive = signal(false);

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
