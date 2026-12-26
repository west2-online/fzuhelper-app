import { DarkTheme, DefaultTheme, ThemeProvider as ReactNavigationThemeProvider } from 'expo-router/react-navigation';
import { colorScheme } from 'nativewind';
import React, { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import { ImageSourcePropType, useColorScheme as useSystemColorScheme, type ColorSchemeName } from 'react-native';

import { useAppearanceConfig } from '@/context/app-config';
import {
  checkCustomBackground,
  getBackgroundImagePath,
  removeBackgroundImageFile,
  ThemeSetting,
  writeBackgroundImageFromPath,
} from '@/utils/theme';

type ResolvedTheme = 'light' | 'dark';

type Props = {
  children: React.ReactNode;
};

type ThemeContextValue = {
  /**
   * 主题模式设置，'light' | 'dark' | 'system'
   */
  themeSetting: ThemeSetting;
  /**
   * 当前实际使用的主题，'light' | 'dark'
   */
  currentTheme: ResolvedTheme;
  isDarkTheme: boolean;
  setThemeSetting: (theme: ThemeSetting) => Promise<void>;
  // 背景配置相关
  hasCustomBackground: boolean;
  darkenBackground: boolean;
  setBackgroundImage: (imagePath: string) => Promise<void>;
  deleteBackgroundImage: () => Promise<void>;
  setDarkenBackground: (value: boolean) => Promise<void>;
  getBackgroundImage: (refresh: boolean) => ImageSourcePropType;
  getBackgroundImagePath: () => string;
  refreshBackgroundState: () => Promise<void>;
};

const AppThemeContext = createContext<ThemeContextValue | null>(null);

const resolveTheme = (setting: ThemeSetting, systemTheme: ColorSchemeName): ResolvedTheme => {
  if (setting === 'system') {
    return systemTheme === 'dark' ? 'dark' : 'light';
  }
  return setting;
};

export const AppThemeProvider = ({ children }: Props) => {
  const systemTheme = useSystemColorScheme();
  const { appearance, hydrated, patchAppearance } = useAppearanceConfig();
  const { themeSetting, hasCustomBackground, darkenBackground } = appearance;

  const resolvedTheme = useMemo(() => resolveTheme(themeSetting, systemTheme), [themeSetting, systemTheme]);

  useEffect(() => {
    if (hydrated) {
      colorScheme.set(themeSetting);
    }
  }, [hydrated, themeSetting]);

  // 主题设置
  const setThemeSetting = useCallback(
    async (nextTheme: ThemeSetting) => {
      await patchAppearance({ themeSetting: nextTheme });
      colorScheme.set(nextTheme);
    },
    [patchAppearance],
  );

  // 背景相关方法
  const setBackgroundImage = useCallback(
    async (imagePath: string) => {
      await writeBackgroundImageFromPath(imagePath);
      await patchAppearance({ hasCustomBackground: true });
    },
    [patchAppearance],
  );

  const deleteBackgroundImage = useCallback(async () => {
    await removeBackgroundImageFile();
    await patchAppearance({ hasCustomBackground: false });
  }, [patchAppearance]);

  const setDarkenBackground = useCallback(
    async (value: boolean) => {
      await patchAppearance({ darkenBackground: value });
    },
    [patchAppearance],
  );

  const getBackgroundImage = useCallback((refresh: boolean): ImageSourcePropType => {
    if (refresh) {
      return { uri: getBackgroundImagePath(), cache: 'reload' };
    }
    return { uri: getBackgroundImagePath(), cache: 'default' };
  }, []);

  const refreshBackgroundState = useCallback(async () => {
    const hasBackground = await checkCustomBackground();
    await patchAppearance({ hasCustomBackground: hasBackground });
  }, [patchAppearance]);

  const contextValue = useMemo<ThemeContextValue>(
    () => ({
      themeSetting,
      currentTheme: resolvedTheme,
      isDarkTheme: resolvedTheme === 'dark',
      setThemeSetting,
      hasCustomBackground,
      darkenBackground,
      setBackgroundImage,
      deleteBackgroundImage,
      setDarkenBackground,
      getBackgroundImage,
      getBackgroundImagePath,
      refreshBackgroundState,
    }),
    [
      themeSetting,
      resolvedTheme,
      hasCustomBackground,
      darkenBackground,
      setThemeSetting,
      setBackgroundImage,
      deleteBackgroundImage,
      setDarkenBackground,
      getBackgroundImage,
      refreshBackgroundState,
    ],
  );

  return (
    <AppThemeContext.Provider value={contextValue}>
      <ReactNavigationThemeProvider value={resolvedTheme === 'dark' ? DarkTheme : DefaultTheme}>
        {children}
      </ReactNavigationThemeProvider>
    </AppThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(AppThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within AppThemeProvider');
  }
  return context;
};
