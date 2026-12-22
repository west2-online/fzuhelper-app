import React, { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';

import type { CourseSetting } from '@/api/interface';
import type { CommonSettings } from '@/lib/common-settings';
import {
  configStore,
  type AppConfig,
  type AppearanceConfig,
  type ConfigHydrationStatus,
  type ConfigStore,
} from '@/lib/config-store';
import type { NotificationsSettings } from '@/types/notifications';
import type { ReleaseChannelType } from '@/utils/android-update';

const AppConfigContext = createContext<ConfigStore | null>(null);

type AppConfigProviderProps = {
  children: React.ReactNode;
  store?: ConfigStore;
};

export function AppConfigProvider({ children, store = configStore }: AppConfigProviderProps) {
  useEffect(() => {
    store.hydrate().catch(() => undefined);
  }, [store]);

  return <AppConfigContext.Provider value={store}>{children}</AppConfigContext.Provider>;
}

export function useConfigStore(): ConfigStore {
  const store = useContext(AppConfigContext);
  if (!store) {
    throw new Error('useConfigStore must be used within AppConfigProvider');
  }
  return store;
}

/**
 * 细粒度订阅全局配置的某个字段或分片。
 * 注意：selector 应返回原始值或保持引用稳定的分片对象（如 `s => s.course`），避免每次返回新对象。
 */
export function useAppConfig<T>(selector: (config: AppConfig) => T): T {
  const store = useConfigStore();
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getConfig()),
    () => selector(store.getConfig()),
  );
}

export function useConfigHydrated(): boolean {
  const store = useConfigStore();
  return useSyncExternalStore(store.subscribe, store.isHydrated, store.isHydrated);
}

export function useConfigStatus(): ConfigHydrationStatus {
  const store = useConfigStore();
  return useSyncExternalStore(
    store.subscribe,
    () => store.getSnapshot().status,
    () => store.getSnapshot().status,
  );
}

export function useCourseConfig() {
  const store = useConfigStore();
  const course = useAppConfig(state => state.course);
  const hydrated = useConfigHydrated();
  const patchCourse = useCallback((patch: Partial<CourseSetting>) => store.patchCourse(patch), [store]);

  return useMemo(() => ({ course, hydrated, patchCourse }), [course, hydrated, patchCourse]);
}

export function useAppearanceConfig() {
  const store = useConfigStore();
  const appearance = useAppConfig(state => state.appearance);
  const hydrated = useConfigHydrated();
  const patchAppearance = useCallback((patch: Partial<AppearanceConfig>) => store.patchAppearance(patch), [store]);

  return useMemo(() => ({ appearance, hydrated, patchAppearance }), [appearance, hydrated, patchAppearance]);
}

export function useNotificationsConfig() {
  const store = useConfigStore();
  const notifications = useAppConfig(state => state.notifications);
  const hydrated = useConfigHydrated();
  const patchNotifications = useCallback(
    (patch: Partial<NotificationsSettings>) => store.patchNotifications(patch),
    [store],
  );

  return useMemo(
    () => ({ notifications, hydrated, patchNotifications }),
    [notifications, hydrated, patchNotifications],
  );
}

export function useCommonConfig() {
  const store = useConfigStore();
  const common = useAppConfig(state => state.common);
  const hydrated = useConfigHydrated();
  const patchCommon = useCallback((patch: Partial<CommonSettings>) => store.patchCommon(patch), [store]);
  const setIgnoredAlert = useCallback(
    (alertId: string, ignored: boolean) => store.setIgnoredAlert(alertId, ignored),
    [store],
  );
  const resetIgnoredAlerts = useCallback(() => store.resetIgnoredAlerts(), [store]);

  return useMemo(
    () => ({ common, hydrated, patchCommon, setIgnoredAlert, resetIgnoredAlerts }),
    [common, hydrated, patchCommon, setIgnoredAlert, resetIgnoredAlerts],
  );
}

export function useReleaseChannelConfig() {
  const store = useConfigStore();
  const releaseChannel = useAppConfig(state => state.releaseChannel);
  const hydrated = useConfigHydrated();
  const setReleaseChannel = useCallback((channel: ReleaseChannelType) => store.setReleaseChannel(channel), [store]);

  return useMemo(
    () => ({ releaseChannel, hydrated, setReleaseChannel }),
    [releaseChannel, hydrated, setReleaseChannel],
  );
}

export function useEmptyRoomCampusConfig() {
  const store = useConfigStore();
  const emptyRoomCampus = useAppConfig(state => state.emptyRoomCampus);
  const hydrated = useConfigHydrated();
  const setEmptyRoomCampus = useCallback((campus: string | null) => store.setEmptyRoomCampus(campus), [store]);

  return useMemo(
    () => ({ emptyRoomCampus, hydrated, setEmptyRoomCampus }),
    [emptyRoomCampus, hydrated, setEmptyRoomCampus],
  );
}
