import { router, useLocalSearchParams } from 'expo-router';

import { AppButton, RoutePlaceholder } from '@/components';

/**
 * Thin placeholder route for the full-screen Item Detail screen (Stage 7).
 */
export default function ItemDetailRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const itemId = typeof id === 'string' ? id : 'unknown';

  return (
    <RoutePlaceholder
      icon="document-text-outline"
      stageLabel="Stage 5 · Placeholder"
      title="Item Details"
      description="Full-screen item view with edit, delete confirmation, open URL, and copy URL actions will be built in Stage 7."
      meta={`Route param id: ${itemId}`}
    >
      <AppButton
        title="Test Edit Mode (/item/form)"
        onPress={() =>
          router.push({ pathname: '/item/form', params: { itemId } })
        }
      />
      <AppButton
        title="Go Back"
        variant="secondary"
        onPress={() => router.back()}
      />
    </RoutePlaceholder>
  );
}
