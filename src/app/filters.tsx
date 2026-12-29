import { router } from 'expo-router';

import { AppButton, RoutePlaceholder } from '@/components';

/**
 * Thin placeholder route for the dedicated Advanced Filters screen (Stage 8).
 */
export default function FiltersRoute() {
  return (
    <RoutePlaceholder
      icon="options-outline"
      stageLabel="Stage 5 · Placeholder"
      title="Advanced Filters"
      description="Multi-criteria category, type, keyword, date range, and sorting filters with explicit Apply semantics will be built in Stage 8."
    >
      <AppButton
        title="Go Back"
        variant="secondary"
        onPress={() => router.back()}
      />
    </RoutePlaceholder>
  );
}
