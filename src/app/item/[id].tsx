import { useLocalSearchParams } from 'expo-router';

import { ItemDetailScreen } from '@/screens/item-detail';

/**
 * Thin Expo Router wrapper for the full-screen Item Detail view.
 */
export default function ItemDetailRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const resolvedId = typeof id === 'string' ? id : '';

  return <ItemDetailScreen itemId={resolvedId} />;
}
