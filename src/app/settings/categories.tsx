import { router } from 'expo-router';

import { AppButton, RoutePlaceholder } from '@/components';

/**
 * Thin placeholder route for Manage Categories (Stage 9).
 */
export default function ManageCategoriesRoute() {
  return (
    <RoutePlaceholder
      icon="folder-open-outline"
      stageLabel="Stage 5 · Placeholder"
      title="Manage Categories"
      description="Create, rename, and delete non-fallback categories (with reassignment to Others) in Stage 9."
    >
      <AppButton
        title="Go Back"
        variant="secondary"
        onPress={() => router.back()}
      />
    </RoutePlaceholder>
  );
}
