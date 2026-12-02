import type { ReactNode } from 'react';

export interface OtaUpdateInfo {
  updateId: string | null;
  runtimeVersion: string | null;
  channel: string | null;
  updateTag: string | null;
  gitCommit: string | null;
  createdAt: string | Date | null;
  critical: boolean;
  title: string;
  message: string;
  isEmbeddedLaunch: boolean;
}

export type OtaStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'ready'
  | 'up-to-date'
  | 'dev-skipped'
  | 'disabled'
  | 'error';

export interface OtaCheckOptions {
  checkOnMount?: boolean;
  checkOnForeground?: boolean;
  autoFetch?: boolean;
  autoReloadOnCritical?: boolean;
  autoReloadOnSilent?: boolean;
  allowInDev?: boolean;
  onCriticalUpdate?: (info: OtaUpdateInfo, reload: () => Promise<void>) => void | Promise<void>;
  onUpdateReady?: (info: OtaUpdateInfo, reload: () => Promise<void>) => void | Promise<void>;
  onError?: (error: unknown) => void;
}

export interface OtaCheckResult {
  status: OtaStatus;
  isUpdateAvailable: boolean;
  isCritical: boolean;
  info: OtaUpdateInfo | null;
  error?: unknown;
}

export interface UseOtaUpdateReturn {
  status: OtaStatus;
  isChecking: boolean;
  isDownloading: boolean;
  isUpdateAvailable: boolean;
  isCritical: boolean;
  updateInfo: OtaUpdateInfo;
  error: unknown;
  checkForUpdate: () => Promise<OtaCheckResult>;
  applyUpdate: () => Promise<void>;
}

export function extractManifestInfo(manifest?: Record<string, unknown> | null): OtaUpdateInfo;
export function getOtaTelemetry(): OtaUpdateInfo;
export function checkAndApplyOtaUpdate(options?: OtaCheckOptions): Promise<OtaCheckResult>;
export function useOtaUpdate(options?: OtaCheckOptions): UseOtaUpdateReturn;
export function OtaProvider(props: OtaCheckOptions & { children?: ReactNode }): ReactNode;
