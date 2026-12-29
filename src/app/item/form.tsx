import { Stack, router, useLocalSearchParams } from 'expo-router';

import { AppButton, RoutePlaceholder } from '@/components';

/**
 * Thin placeholder route for the reusable Add / Edit Item form (Stage 7).
 */
export default function ItemFormRoute() {
  const { itemId } = useLocalSearchParams<{ itemId?: string }>();
  const isEditing = typeof itemId === 'string' && itemId.length > 0;

  return (
    <>
      <Stack.Screen options={{ title: isEditing ? 'Edit Item' : 'Add Item' }} />
      <RoutePlaceholder
        icon={isEditing ? 'create-outline' : 'add-circle-outline'}
        stageLabel="Stage 5 · Placeholder"
        title={isEditing ? 'Edit Item' : 'Add Item'}
        description="Reusable Add/Edit form with inline custom category/type creation, optional URL, and keyword chips will be built in Stage 7."
        meta={isEditing ? `Editing itemId: ${itemId}` : 'Creating a new item'}
      >
        <AppButton
          title="Go Back"
          variant="secondary"
          onPress={() => router.back()}
        />
      </RoutePlaceholder>
    </>
  );
}
