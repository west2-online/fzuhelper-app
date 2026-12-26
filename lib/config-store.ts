import AsyncStorage from '@react-native-async-storage/async-storage';

import type { CourseSetting } from '@/api/interface';
import type { CommonSettings } from '@/lib/common-settings';
import {
  ALLOW_PUSH_EVENT_KEYS,
  ANDROID_RELEASE_CHANNEL_KEY,
  COLOR_SCHEME_KEY,
  COMMON_SETTINGS_KEY,
  COURSE_SETTINGS_KEY,
  DARKEN_BACKGROUND_KEY,
  EMPTY_ROOM_SELECTED_CAMPUS_KEY,
  IS_PRIVACY_POLICY_AGREED,
} from '@/lib/constants';
import { DEFAULT_COURSE_COLOR_SCHEME, coursePalettes, type CourseColorScheme } from '@/lib/palettes';
import type { NotificationsSettings } from '@/types/notifications';
import type { ReleaseChannelType } from '@/utils/android-update';
import { checkCustomBackground, removeBackgroundImageFile, type ThemeSetting } from '@/utils/theme';

export type AppearanceConfig = {
  themeSetting: ThemeSetting;
  darkenBackground: boolean;
  hasCustomBackground: boolean;
};

export type AppConfig = {
  course: CourseSetting;
  appearance: AppearanceConfig;
  notifications: NotificationsSettings;
  common: CommonSettings;
  releaseChannel: ReleaseChannelType;
  emptyRoomCampus: string | null;
  privacyAgreed: boolean;
};

export type ConfigHydrationStatus = 'idle' | 'hydrating' | 'ready' | 'error';

export type AppConfigSnapshot = {
  config: AppConfig;
  hydrated: boolean;
  status: ConfigHydrationStatus;
};

export const DEFAULT_COURSE_CONFIG: CourseSetting = {
  colorScheme: DEFAULT_COURSE_COLOR_SCHEME,
  selectedSemester: '',
  calendarExportEnabled: false,
  showNonCurrentWeekCourses: false,
  exportExamToCourseTable: true,
  hiddenCoursesWithoutAttendances: false,
  calendarSubscribeUrl: '',
};

export const DEFAULT_APPEARANCE_CONFIG: AppearanceConfig = {
  themeSetting: 'system',
  darkenBackground: false,
  hasCustomBackground: false,
};

export const DEFAULT_NOTIFICATIONS_CONFIG: NotificationsSettings = {
  allowJWCHTeachingNotice: false,
  allowGradeUpdateNotice: false,
  allowExamNotice: false,
};

export const DEFAULT_COMMON_CONFIG: CommonSettings = {
  ignoredAlerts: {},
};

export const DEFAULT_RELEASE_CHANNEL: ReleaseChannelType = 'release';

export const createDefaultAppConfig = (): AppConfig => ({
  course: { ...DEFAULT_COURSE_CONFIG },
  appearance: { ...DEFAULT_APPEARANCE_CONFIG },
  notifications: { ...DEFAULT_NOTIFICATIONS_CONFIG },
  common: { ignoredAlerts: {} },
  releaseChannel: DEFAULT_RELEASE_CHANNEL,
  emptyRoomCampus: null,
  privacyAgreed: false,
});

const MANAGED_STORAGE_KEYS = [
  COURSE_SETTINGS_KEY,
  COLOR_SCHEME_KEY,
  DARKEN_BACKGROUND_KEY,
  ALLOW_PUSH_EVENT_KEYS,
  COMMON_SETTINGS_KEY,
  ANDROID_RELEASE_CHANNEL_KEY,
  EMPTY_ROOM_SELECTED_CAMPUS_KEY,
  IS_PRIVACY_POLICY_AGREED,
] as const;

const USER_SCOPED_STORAGE_KEYS = [COURSE_SETTINGS_KEY, EMPTY_ROOM_SELECTED_CAMPUS_KEY] as const;

type StoreListener = () => void;
type ChangeListener = (next: AppConfig, prev: AppConfig) => void;

function safeParseJson<T>(raw: string | null | undefined, label: string): Partial<T> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Partial<T>;
    }
    return null;
  } catch (error) {
    console.error(`[ConfigStore] Failed to parse ${label}:`, error);
    return null;
  }
}

function normalizeColorScheme(scheme: unknown): CourseColorScheme {
  if (typeof scheme === 'string' && Object.prototype.hasOwnProperty.call(coursePalettes, scheme)) {
    return scheme as CourseColorScheme;
  }
  return DEFAULT_COURSE_COLOR_SCHEME;
}

function normalizeCourseConfig(raw: Partial<CourseSetting> | null): CourseSetting {
  const merged: CourseSetting = {
    ...DEFAULT_COURSE_CONFIG,
    ...(raw ?? {}),
  };
  merged.colorScheme = normalizeColorScheme(merged.colorScheme);
  return merged;
}

function normalizeThemeSetting(raw: string | null | undefined): ThemeSetting {
  return raw === 'light' || raw === 'dark' ? raw : 'system';
}

function normalizeReleaseChannel(raw: string | null | undefined): ReleaseChannelType {
  return raw === 'beta' ? 'beta' : 'release';
}

function normalizeNotificationsConfig(raw: Partial<NotificationsSettings> | null): NotificationsSettings {
  return {
    allowJWCHTeachingNotice: Boolean(raw?.allowJWCHTeachingNotice),
    allowGradeUpdateNotice: Boolean(raw?.allowGradeUpdateNotice),
    allowExamNotice: Boolean(raw?.allowExamNotice),
  };
}

function normalizeCommonConfig(raw: Partial<CommonSettings> | null): CommonSettings {
  const ignoredAlerts =
    raw?.ignoredAlerts && typeof raw.ignoredAlerts === 'object' && !Array.isArray(raw.ignoredAlerts)
      ? { ...raw.ignoredAlerts }
      : {};
  return { ignoredAlerts };
}

export class ConfigStore {
  private snapshot: AppConfigSnapshot = {
    config: createDefaultAppConfig(),
    hydrated: false,
    status: 'idle',
  };

  private listeners = new Set<StoreListener>();
  private changeListeners = new Set<ChangeListener>();
  private hydratePromise: Promise<AppConfig> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  public getSnapshot = (): AppConfigSnapshot => this.snapshot;

  public getConfig = (): AppConfig => this.snapshot.config;

  public isHydrated = (): boolean => this.snapshot.hydrated;

  public subscribe = (listener: StoreListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public subscribeChange = (listener: ChangeListener): (() => void) => {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  };

  private commit(nextConfig: AppConfig, nextMeta?: Partial<Pick<AppConfigSnapshot, 'hydrated' | 'status'>>) {
    const prevConfig = this.snapshot.config;
    const nextHydrated = nextMeta?.hydrated ?? this.snapshot.hydrated;
    const nextStatus = nextMeta?.status ?? this.snapshot.status;

    if (prevConfig === nextConfig && nextHydrated === this.snapshot.hydrated && nextStatus === this.snapshot.status) {
      return;
    }

    this.snapshot = {
      config: nextConfig,
      hydrated: nextHydrated,
      status: nextStatus,
    };

    this.listeners.forEach(listener => listener());
    if (prevConfig !== nextConfig) {
      this.changeListeners.forEach(listener => listener(nextConfig, prevConfig));
    }
  }

  private enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(
      async () => {
        if (this.hydratePromise) {
          await this.hydratePromise.catch(() => undefined);
        }
        return task();
      },
      async () => {
        if (this.hydratePromise) {
          await this.hydratePromise.catch(() => undefined);
        }
        return task();
      },
    );
    this.writeQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /**
   * 一次性从持久化存储加载全部客户端本地配置（幂等，并发调用会复用同一次读取）。
   */
  public hydrate(force = false): Promise<AppConfig> {
    if (!force) {
      if (this.snapshot.hydrated) {
        return Promise.resolve(this.snapshot.config);
      }
      if (this.hydratePromise) {
        return this.hydratePromise;
      }
    }

    this.commit(this.snapshot.config, { status: 'hydrating' });

    const run = (async () => {
      try {
        const [entries, hasCustomBackground] = await Promise.all([
          AsyncStorage.multiGet(MANAGED_STORAGE_KEYS),
          checkCustomBackground().catch(error => {
            console.error('[ConfigStore] Failed to check custom background:', error);
            return false;
          }),
        ]);

        const rawMap = new Map<string, string | null>(entries);

        const nextConfig: AppConfig = {
          course: normalizeCourseConfig(safeParseJson<CourseSetting>(rawMap.get(COURSE_SETTINGS_KEY), 'course')),
          appearance: {
            themeSetting: normalizeThemeSetting(rawMap.get(COLOR_SCHEME_KEY)),
            darkenBackground: rawMap.get(DARKEN_BACKGROUND_KEY) === 'true',
            hasCustomBackground,
          },
          notifications: normalizeNotificationsConfig(
            safeParseJson<NotificationsSettings>(rawMap.get(ALLOW_PUSH_EVENT_KEYS), 'notifications'),
          ),
          common: normalizeCommonConfig(safeParseJson<CommonSettings>(rawMap.get(COMMON_SETTINGS_KEY), 'common')),
          releaseChannel: normalizeReleaseChannel(rawMap.get(ANDROID_RELEASE_CHANNEL_KEY)),
          emptyRoomCampus: rawMap.get(EMPTY_ROOM_SELECTED_CAMPUS_KEY) ?? null,
          privacyAgreed: Boolean(rawMap.get(IS_PRIVACY_POLICY_AGREED)),
        };

        this.commit(nextConfig, { hydrated: true, status: 'ready' });
        return nextConfig;
      } catch (error) {
        console.error('[ConfigStore] Failed to hydrate config:', error);
        this.commit(this.snapshot.config, { status: 'error' });
        throw error;
      }
    })();

    this.hydratePromise = run;
    const clearHydratePromise = () => {
      if (this.hydratePromise === run) {
        this.hydratePromise = null;
      }
    };
    run.then(clearHydratePromise, clearHydratePromise);
    return run;
  }

  /**
   * 供非 React 模块在读取配置前确保已完成初始化。
   */
  public ready(): Promise<AppConfig> {
    return this.hydrate(false);
  }

  /**
   * 增量更新课表配置。
   * 持久化层沿用 mergeItem 仅存储用户修改过的字段，保证后续默认值升级自动生效。
   */
  public patchCourse(patch: Partial<CourseSetting>): Promise<void> {
    const normalizedPatch: Partial<CourseSetting> = { ...patch };
    if (normalizedPatch.colorScheme !== undefined) {
      normalizedPatch.colorScheme = normalizeColorScheme(normalizedPatch.colorScheme);
    }

    return this.enqueueWrite(async () => {
      const prevCourse = this.snapshot.config.course;
      const nextCourse: CourseSetting = {
        ...prevCourse,
        ...normalizedPatch,
      };
      this.commit({ ...this.snapshot.config, course: nextCourse });

      try {
        await AsyncStorage.mergeItem(COURSE_SETTINGS_KEY, JSON.stringify(normalizedPatch));
      } catch (error) {
        this.commit({ ...this.snapshot.config, course: prevCourse });
        throw error;
      }
    });
  }

  /**
   * 更新外观配置（主题、壁纸压暗、自定义壁纸状态）。
   */
  public patchAppearance(patch: Partial<AppearanceConfig>): Promise<void> {
    return this.enqueueWrite(async () => {
      const prevAppearance = this.snapshot.config.appearance;
      const nextAppearance: AppearanceConfig = {
        ...prevAppearance,
        ...patch,
      };
      this.commit({ ...this.snapshot.config, appearance: nextAppearance });

      try {
        const pairs: [string, string][] = [];
        if (patch.themeSetting !== undefined) {
          pairs.push([COLOR_SCHEME_KEY, patch.themeSetting]);
        }
        if (patch.darkenBackground !== undefined) {
          pairs.push([DARKEN_BACKGROUND_KEY, patch.darkenBackground ? 'true' : 'false']);
        }
        if (pairs.length > 0) {
          await AsyncStorage.multiSet(pairs);
        }
      } catch (error) {
        this.commit({ ...this.snapshot.config, appearance: prevAppearance });
        throw error;
      }
    });
  }

  /**
   * 更新通知推送偏好。
   */
  public patchNotifications(patch: Partial<NotificationsSettings>): Promise<void> {
    return this.enqueueWrite(async () => {
      const prevNotifications = this.snapshot.config.notifications;
      const nextNotifications: NotificationsSettings = {
        ...prevNotifications,
        ...patch,
      };
      this.commit({ ...this.snapshot.config, notifications: nextNotifications });

      try {
        await AsyncStorage.setItem(ALLOW_PUSH_EVENT_KEYS, JSON.stringify(nextNotifications));
      } catch (error) {
        this.commit({ ...this.snapshot.config, notifications: prevNotifications });
        throw error;
      }
    });
  }

  /**
   * 更新通用设置。
   */
  public patchCommon(patch: Partial<CommonSettings>): Promise<void> {
    return this.enqueueWrite(async () => {
      const prevCommon = this.snapshot.config.common;
      const nextCommon: CommonSettings = {
        ignoredAlerts: patch.ignoredAlerts ? { ...patch.ignoredAlerts } : { ...prevCommon.ignoredAlerts },
      };
      this.commit({ ...this.snapshot.config, common: nextCommon });

      try {
        await AsyncStorage.setItem(COMMON_SETTINGS_KEY, JSON.stringify(nextCommon));
      } catch (error) {
        this.commit({ ...this.snapshot.config, common: prevCommon });
        throw error;
      }
    });
  }

  public setIgnoredAlert(alertId: string, ignored: boolean): Promise<void> {
    return this.enqueueWrite(async () => {
      const prevCommon = this.snapshot.config.common;
      const nextCommon: CommonSettings = {
        ignoredAlerts: {
          ...prevCommon.ignoredAlerts,
          [alertId]: ignored,
        },
      };
      this.commit({ ...this.snapshot.config, common: nextCommon });

      try {
        await AsyncStorage.setItem(COMMON_SETTINGS_KEY, JSON.stringify(nextCommon));
      } catch (error) {
        this.commit({ ...this.snapshot.config, common: prevCommon });
        throw error;
      }
    });
  }

  public resetIgnoredAlerts(): Promise<void> {
    return this.patchCommon({ ignoredAlerts: {} });
  }

  public setReleaseChannel(channel: ReleaseChannelType): Promise<void> {
    return this.enqueueWrite(async () => {
      const prevChannel = this.snapshot.config.releaseChannel;
      this.commit({ ...this.snapshot.config, releaseChannel: channel });

      try {
        await AsyncStorage.setItem(ANDROID_RELEASE_CHANNEL_KEY, channel);
      } catch (error) {
        this.commit({ ...this.snapshot.config, releaseChannel: prevChannel });
        throw error;
      }
    });
  }

  public setEmptyRoomCampus(campus: string | null): Promise<void> {
    return this.enqueueWrite(async () => {
      const prevCampus = this.snapshot.config.emptyRoomCampus;
      this.commit({ ...this.snapshot.config, emptyRoomCampus: campus });

      try {
        if (campus === null) {
          await AsyncStorage.removeItem(EMPTY_ROOM_SELECTED_CAMPUS_KEY);
        } else {
          await AsyncStorage.setItem(EMPTY_ROOM_SELECTED_CAMPUS_KEY, campus);
        }
      } catch (error) {
        this.commit({ ...this.snapshot.config, emptyRoomCampus: prevCampus });
        throw error;
      }
    });
  }

  public setPrivacyAgreed(agreed: boolean): Promise<void> {
    return this.enqueueWrite(async () => {
      const prevAgreed = this.snapshot.config.privacyAgreed;
      this.commit({ ...this.snapshot.config, privacyAgreed: agreed });

      try {
        if (agreed) {
          await AsyncStorage.setItem(IS_PRIVACY_POLICY_AGREED, 'true');
        } else {
          await AsyncStorage.removeItem(IS_PRIVACY_POLICY_AGREED);
        }
      } catch (error) {
        this.commit({ ...this.snapshot.config, privacyAgreed: prevAgreed });
        throw error;
      }
    });
  }

  /**
   * 账号登出时调用：清空账号级配置并同步重置内存状态，保留设备级偏好。
   */
  public resetUserScoped(options?: { includeNotifications?: boolean }): Promise<void> {
    return this.enqueueWrite(async () => {
      const keysToRemove: string[] = [...USER_SCOPED_STORAGE_KEYS];
      if (options?.includeNotifications) {
        keysToRemove.push(ALLOW_PUSH_EVENT_KEYS);
      }

      await AsyncStorage.multiRemove(keysToRemove);

      this.commit({
        ...this.snapshot.config,
        course: { ...DEFAULT_COURSE_CONFIG },
        emptyRoomCampus: null,
        ...(options?.includeNotifications ? { notifications: { ...DEFAULT_NOTIFICATIONS_CONFIG } } : {}),
      });
    });
  }

  /**
   * “清除全部数据”时调用：清空所有受管本地配置并重置内存状态。
   */
  public resetAll(options?: { removeBackgroundFile?: boolean }): Promise<void> {
    const shouldRemoveBackground = options?.removeBackgroundFile ?? true;
    return this.enqueueWrite(async () => {
      await AsyncStorage.multiRemove(MANAGED_STORAGE_KEYS);
      if (shouldRemoveBackground) {
        await removeBackgroundImageFile();
      }
      this.commit(createDefaultAppConfig(), { hydrated: true, status: 'ready' });
    });
  }
}

export const configStore = new ConfigStore();
