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
  pickBackupFolder(): Promise<PickBackupFolderResult>;
  writeRollingBackup(options: {
    filename: string;
    content: string;
    folderUri?: string | null;
    maxCopies?: number;
  }): Promise<WriteRollingBackupResult>;
}

export const FynvoDeviceNative = registerPlugin<FynvoDevicePluginInterface>('FynvoDevice');
