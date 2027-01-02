import { useLocalSearchParams } from 'expo-router';

import { CollectionDetailScreen } from '@/screens/collection-detail';

/**
 * Thin Expo Router wrapper for the dedicated full-screen Collection Detail page.
 */
export default function CollectionDetailRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const collectionId = typeof id === 'string' ? id : '';

  return <CollectionDetailScreen collectionId={collectionId} />;
}
