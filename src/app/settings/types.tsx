import { router } from 'expo-router';

import { AppButton, RoutePlaceholder } from '@/components';

/**
 * Thin placeholder route for Manage Types (Stage 9).
 */
export default function ManageTypesRoute() {
  return (
    <RoutePlaceholder
      icon="pricetags-outline"
      stageLabel="Stage 5 · Placeholder"
      title="Manage Types"
      description="Create, rename, and delete non-fallback item types (with reassignment to Other) in Stage 9."
    >
      <AppButton
        title="Go Back"
        variant="secondary"
        onPress={() => router.back()}
      />
    </RoutePlaceholder>
  );
}
