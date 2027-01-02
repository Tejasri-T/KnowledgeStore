import { useLocalSearchParams } from 'expo-router';

import { FiltersScreen } from '@/screens/filters';

export default function FiltersRoute() {
  const { collectionId } = useLocalSearchParams<{ collectionId?: string }>();
  const scopedCollectionId =
    typeof collectionId === 'string' && collectionId.trim().length > 0
      ? collectionId.trim()
      : undefined;

  return <FiltersScreen collectionId={scopedCollectionId} />;
}
