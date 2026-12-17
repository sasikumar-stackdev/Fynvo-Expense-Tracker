import { registerPlugin } from '@capacitor/core';

export interface BiometricSupportResult {
  available: boolean;
  hasBiometric: boolean;
  hasDeviceCredential: boolean;
}

export interface BiometricAuthResult {
  authenticated: boolean;
  error?: string;
  errorCode?: number;
}

export interface PickBackupFolderResult {
  picked: boolean;
  uri?: string;
  displayName?: string;
}

export interface WriteRollingBackupResult {
  saved: boolean;
  mode?: string;
  folderLabel?: string;
  keptCopies?: number;
  error?: string;
}

export interface FynvoDevicePluginInterface {
  checkBiometricSupport(): Promise<BiometricSupportResult>;
  authenticateBiometric(options?: {
    title?: string;
    subtitle?: string;
    allowDeviceCredential?: boolean;
  }): Promise<BiometricAuthResult>;
  setPrivacyScreen(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
  pickBackupFolder(): Promise<PickBackupFolderResult>;
  writeRollingBackup(options: {
    filename: string;
    content: string;
    folderUri?: string | null;
    maxCopies?: number;
  }): Promise<WriteRollingBackupResult>;
  addListener(
    eventName: 'lockRequired',
    listenerFunc: () => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'appResumed',
    listenerFunc: (data: { lockRequired?: boolean }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

export const FynvoDeviceNative = registerPlugin<FynvoDevicePluginInterface>('FynvoDevice');
