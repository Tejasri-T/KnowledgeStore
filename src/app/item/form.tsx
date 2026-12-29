import { Stack, useLocalSearchParams } from 'expo-router';

import { ItemFormScreen } from '@/screens/item-form';

/**
 * Thin Expo Router wrapper for the reusable Add / Edit Item form.
 */
export default function ItemFormRoute() {
  const { itemId } = useLocalSearchParams<{ itemId?: string }>();
  const resolvedItemId =
    typeof itemId === 'string' && itemId.length > 0 ? itemId : undefined;

  return (
    <>
      <Stack.Screen
        options={{ title: resolvedItemId ? 'Edit Item' : 'Add Item' }}
      />
      <ItemFormScreen itemId={resolvedItemId} />
    </>
  );
}
