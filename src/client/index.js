'use strict';

/**
 * rn-zero-trust-ota Client SDK
 *
 * Plug-and-play React Native + Expo runtime integration built on `expo-updates` (RFC 0001).
 * Zero Node.js built-ins — safe for Metro bundler across Expo Managed, Prebuild, and Bare RN.
 */

function tryRequire(name) {
  try {
    // eslint-disable-next-line global-require, import/no-dynamic-require
    return require(name);
  } catch {
    return null;
  }
}

function getUpdatesModule(override) {
  return override || tryRequire('expo-updates');
}

function getReactModule(override) {
  return override || tryRequire('react');
}

function getReactNativeModule(override) {
  return override || tryRequire('react-native');
}

/**
 * Extract normalized telemetry & update metadata from an expo-updates manifest.
 * @param {object|null|undefined} manifest
 * @param {object|null|undefined} [updatesModule]
 */
function extractManifestInfo(manifest, updatesModule) {
  const Updates = getUpdatesModule(updatesModule);
  const m = manifest || (Updates && Updates.manifest) || null;
  const extra = (m && m.extra) || {};
  const metadata = (m && m.metadata) || {};

  return {
    updateId: (m && m.id) || (Updates && Updates.updateId) || null,
    runtimeVersion: (m && m.runtimeVersion) || (Updates && Updates.runtimeVersion) || null,
    channel: metadata.channel || (Updates && Updates.channel) || null,
    updateTag: extra.updateTag || metadata.updateTag || null,
    gitCommit: metadata.gitCommit || null,
    createdAt: (m && m.createdAt) || (Updates && Updates.createdAt) || null,
    critical: Boolean(extra.critical),
    title: extra.title || 'Update Ready',
    message: extra.message || 'A new update has been downloaded. Restart to apply.',
    isEmbeddedLaunch: Boolean(Updates && Updates.isEmbeddedLaunch),
  };
}

/**
 * Return current running OTA telemetry for headers, Crashlytics, or in-app badges.
 * @param {object} [options]
 * @param {object} [options.updatesModule]
 */
function getOtaTelemetry(options = {}) {
  const Updates = getUpdatesModule(options.updatesModule);
  return extractManifestInfo(null, Updates);
}

/**
 * Check, download, and optionally apply an OTA update via expo-updates.
 * Safely no-ops in `__DEV__` mode or when `expo-updates` is unavailable/disabled.
 */
async function checkAndApplyOtaUpdate(options = {}) {
  const {
    autoFetch = true,
    autoReloadOnCritical = false,
    autoReloadOnSilent = false,
    onCriticalUpdate,
    onUpdateReady,
    onError,
    updatesModule,
    reactNativeModule,
  } = options;

  const isDev = typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV === 'development';
  if (isDev && !options.allowInDev) {
    return { status: 'dev-skipped', isUpdateAvailable: false, isCritical: false, info: null };
  }

  const Updates = getUpdatesModule(updatesModule);
  if (!Updates || Updates.isEnabled === false) {
    return { status: 'disabled', isUpdateAvailable: false, isCritical: false, info: null };
  }

  try {
    const checkResult = await Updates.checkForUpdateAsync();
    if (!checkResult || !checkResult.isAvailable) {
      return {
        status: 'up-to-date',
        isUpdateAvailable: false,
        isCritical: false,
        info: extractManifestInfo(null, Updates),
      };
    }

    const previewInfo = extractManifestInfo(checkResult.manifest, Updates);

    if (!autoFetch) {
      return {
        status: 'available',
        isUpdateAvailable: true,
        isCritical: previewInfo.critical,
        info: previewInfo,
      };
    }

    const fetchResult = await Updates.fetchUpdateAsync();
    const fetchedInfo = extractManifestInfo(fetchResult && fetchResult.manifest ? fetchResult.manifest : checkResult.manifest, Updates);

    if (fetchedInfo.critical) {
      if (typeof onCriticalUpdate === 'function') {
        await onCriticalUpdate(fetchedInfo, () => Updates.reloadAsync());
      } else if (autoReloadOnCritical) {
        await Updates.reloadAsync();
      } else {
        const RN = getReactNativeModule(reactNativeModule);
        if (RN && RN.Alert && typeof RN.Alert.alert === 'function') {
          RN.Alert.alert(fetchedInfo.title, fetchedInfo.message, [
            {
              text: 'Restart Now',
              onPress: () => {
                Updates.reloadAsync();
              },
            },
          ], { cancelable: false });
        }
      }
      return {
        status: 'ready',
        isUpdateAvailable: true,
        isCritical: true,
        info: fetchedInfo,
      };
    }

    if (typeof onUpdateReady === 'function') {
      await onUpdateReady(fetchedInfo, () => Updates.reloadAsync());
    } else if (autoReloadOnSilent) {
      await Updates.reloadAsync();
    }

    return {
      status: 'ready',
      isUpdateAvailable: true,
      isCritical: false,
      info: fetchedInfo,
    };
  } catch (err) {
    if (typeof onError === 'function') {
      onError(err);
    }
    return {
      status: 'error',
      isUpdateAvailable: false,
      isCritical: false,
      info: null,
      error: err,
    };
  }
}

/**
 * React Hook for plug-and-play OTA checks, status state, and reload control.
 */
function useOtaUpdate(options = {}) {
  const React = getReactModule(options.reactModule);
  const RN = getReactNativeModule(options.reactNativeModule);
  const Updates = getUpdatesModule(options.updatesModule);

  if (!React) {
    throw new Error('react peerDependency is required to use useOtaUpdate().');
  }

  const {
    checkOnMount = true,
    checkOnForeground = true,
    autoFetch = true,
    autoReloadOnCritical = false,
    autoReloadOnSilent = false,
    allowInDev = false,
    onCriticalUpdate,
    onUpdateReady,
    onError,
  } = options;

  const [state, setState] = React.useState(() => ({
    status: 'idle',
    isChecking: false,
    isDownloading: false,
    isUpdateAvailable: false,
    isCritical: false,
    updateInfo: extractManifestInfo(null, Updates),
    error: null,
  }));

  const checkForUpdate = React.useCallback(async () => {
    setState((prev) => ({ ...prev, status: 'checking', isChecking: true, error: null }));

    const result = await checkAndApplyOtaUpdate({
      autoFetch,
      autoReloadOnCritical,
      autoReloadOnSilent,
      allowInDev,
      onCriticalUpdate,
      onUpdateReady,
      onError,
      updatesModule: Updates,
      reactNativeModule: RN,
    });

    setState((prev) => ({
      ...prev,
      status: result.status,
      isChecking: false,
      isDownloading: false,
      isUpdateAvailable: result.isUpdateAvailable,
      isCritical: result.isCritical,
      updateInfo: result.info || prev.updateInfo,
      error: result.error || null,
    }));

    return result;
  }, [autoFetch, autoReloadOnCritical, autoReloadOnSilent, allowInDev, onCriticalUpdate, onUpdateReady, onError, Updates, RN]);

  const applyUpdate = React.useCallback(async () => {
    if (Updates && typeof Updates.reloadAsync === 'function') {
      await Updates.reloadAsync();
    }
  }, [Updates]);

  React.useEffect(() => {
    if (checkOnMount) {
      checkForUpdate();
    }
  }, [checkOnMount, checkForUpdate]);

  React.useEffect(() => {
    if (!checkOnForeground || !RN || !RN.AppState || typeof RN.AppState.addEventListener !== 'function') {
      return undefined;
    }
    let lastState = RN.AppState.currentState || 'active';
    const sub = RN.AppState.addEventListener('change', (nextState) => {
      if (lastState.match(/inactive|background/) && nextState === 'active') {
        checkForUpdate();
      }
      lastState = nextState;
    });
    return () => {
      if (sub && typeof sub.remove === 'function') sub.remove();
    };
  }, [checkOnForeground, checkForUpdate, RN]);

  return {
    ...state,
    checkForUpdate,
    applyUpdate,
  };
}

/**
 * Drop-in provider component that activates background OTA checks and critical update prompts.
 */
function OtaProvider(props) {
  const { children, ...options } = props || {};
  useOtaUpdate(options);
  return children || null;
}

module.exports = {
  extractManifestInfo,
  getOtaTelemetry,
  checkAndApplyOtaUpdate,
  useOtaUpdate,
  OtaProvider,
};
