import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ErrorState, ToastHost } from '@/components';
import { initializeDatabase } from '@/data/database';
import { getRepositories } from '@/data/repositories';
import { useTheme } from '@/hooks/use-theme';
import {
  hydrateVectorSearch,
  startEmbeddingLifecycle,
} from '@/services/embedding';
import { useLibraryStore } from '@/store/library-store';
import { usePreferencesStore } from '@/store/preferences-store';

SplashScreen.preventAutoHideAsync();

type DbBootstrapState =
  | { status: 'initializing' }
  | { status: 'ready' }
  | { status: 'error'; message: string };

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return 'Could not initialize the local SQLite database. Please try again.';
}

export default function RootLayout() {
  const { colors, isDark, typography } = useTheme();
  const [attempt, setAttempt] = useState(0);
  const [dbState, setDbState] = useState<DbBootstrapState>({
    status: 'initializing',
  });

  useEffect(() => {
    let cancelled = false;

    initializeDatabase()
      .then(async () => {
        const repos = getRepositories();
        const [savedTheme, savedViewMode] = await Promise.all([
          repos.preferences.getThemePreference(),
          repos.preferences.getViewMode(),
        ]);

        if (!cancelled) {
          usePreferencesStore.getState().markHydrated(savedTheme);
          useLibraryStore.getState().setViewMode(savedViewMode);
          await hydrateVectorSearch().catch(() => {
            // Vector search hydration failure must never block core offline library startup.
          });
          setDbState({ status: 'ready' });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDbState({
            status: 'error',
            message: getErrorMessage(error),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  useEffect(() => {
    if (dbState.status !== 'initializing') {
      SplashScreen.hideAsync();
    }
  }, [dbState.status]);

  useEffect(() => {
    if (dbState.status !== 'ready') {
      return;
    }
    return startEmbeddingLifecycle();
  }, [dbState.status]);

  const handleRetry = () => {
    setDbState({ status: 'initializing' });
    setAttempt((prev) => prev + 1);
  };

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {dbState.status === 'ready' ? (
        <>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: colors.surface },
              headerTintColor: colors.text,
              headerTitleStyle: {
                fontFamily: typography.heading.fontFamily,
                fontSize: 18,
                fontWeight: typography.heading.fontWeight,
                color: colors.text,
              },
              headerShadowVisible: false,
              headerBackButtonDisplayMode: 'minimal',
              contentStyle: { backgroundColor: colors.background },
            }}
          >
            <Stack.Screen name="(drawer)" options={{ headerShown: false }} />
            <Stack.Screen
              name="item/[id]"
              options={{ title: 'Item Details' }}
            />
            <Stack.Screen
              name="item/form"
              options={{ title: 'Add Item' }}
            />
            <Stack.Screen
              name="collection/[id]"
              options={{ title: 'Collection' }}
            />
            <Stack.Screen
              name="filters"
              options={{ title: 'Filters' }}
            />
            <Stack.Screen
              name="settings/categories"
              options={{ title: 'Manage Categories' }}
            />
            <Stack.Screen
              name="settings/types"
              options={{ title: 'Manage Types' }}
            />
          </Stack>
          <ToastHost />
        </>
      ) : dbState.status === 'error' ? (
        <View
          style={{
            flex: 1,
            backgroundColor: colors.background,
            justifyContent: 'center',
          }}
        >
          <ErrorState
            title="Database unavailable"
            message={dbState.message}
            retryLabel="Try again"
            onRetry={handleRetry}
          />
        </View>
      ) : (
        <View style={{ flex: 1, backgroundColor: colors.background }} />
      )}
    </GestureHandlerRootView>
  );
}
