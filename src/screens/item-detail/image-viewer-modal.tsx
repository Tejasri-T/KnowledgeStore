import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useCallback, useRef, useState } from 'react';
import {
  FlatList,
  Modal,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components';
import type { ItemImage } from '@/domain/models';
import { useTheme } from '@/hooks/use-theme';
import { resolveItemImageUri } from '@/utils/item-image-storage';

export type ImageViewerModalProps = {
  visible: boolean;
  images: readonly ItemImage[];
  initialIndex: number;
  onClose: () => void;
  onRequestDeleteImage: (image: ItemImage) => void;
};

const VIEWER_BG = '#0E0C0A';
const VIEWER_FG = '#FCF9F4';
const VIEWER_PILL_BG = 'rgba(252, 249, 244, 0.14)';
const VIEWER_PILL_PRESSED_BG = 'rgba(252, 249, 244, 0.24)';

export function ImageViewerModal({
  visible,
  images,
  initialIndex,
  onClose,
  onRequestDeleteImage,
}: ImageViewerModalProps) {
  if (!visible || images.length === 0) {
    return null;
  }

  return (
    <ImageViewerModalContent
      images={images}
      initialIndex={initialIndex}
      onClose={onClose}
      onRequestDeleteImage={onRequestDeleteImage}
    />
  );
}

type ImageViewerModalContentProps = Omit<ImageViewerModalProps, 'visible'>;

function ImageViewerModalContent({
  images,
  initialIndex,
  onClose,
  onRequestDeleteImage,
}: ImageViewerModalContentProps) {
  const { radius, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const listRef = useRef<FlatList<ItemImage>>(null);

  const clampedInitialIndex = Math.min(
    Math.max(initialIndex, 0),
    images.length - 1
  );
  const [activeIndex, setActiveIndex] = useState(clampedInitialIndex);
  const displayIndex = Math.min(activeIndex, images.length - 1);

  const handleMomentumScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (width <= 0) {
        return;
      }
      const nextIndex = Math.round(event.nativeEvent.contentOffset.x / width);
      if (nextIndex >= 0 && nextIndex < images.length) {
        setActiveIndex(nextIndex);
      }
    },
    [images.length, width]
  );

  const getItemLayout = useCallback(
    (_data: ArrayLike<ItemImage> | null | undefined, index: number) => ({
      length: width,
      offset: width * index,
      index,
    }),
    [width]
  );

  const renderItem = useCallback(
    ({ item, index }: { item: ItemImage; index: number }) => {
      const uri = resolveItemImageUri(item.filePath);
      return (
        <View
          style={[
            styles.page,
            {
              width,
              height,
            },
          ]}
        >
          <Image
            source={{ uri }}
            contentFit="contain"
            transition={150}
            accessibilityLabel={`Image ${index + 1} of ${images.length}`}
            style={{ width, height: Math.max(height - 140, 200) }}
          />
        </View>
      );
    },
    [height, images.length, width]
  );

  const currentImage = images[displayIndex] ?? null;

  return (
    <Modal
      visible
      transparent={false}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.container, { backgroundColor: VIEWER_BG }]}>
        <FlatList
          ref={listRef}
          data={images}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={clampedInitialIndex}
          getItemLayout={getItemLayout}
          onMomentumScrollEnd={handleMomentumScrollEnd}
          initialNumToRender={3}
          windowSize={3}
          onScrollToIndexFailed={({ index }) => {
            setTimeout(() => {
              listRef.current?.scrollToIndex({ index, animated: false });
            }, 50);
          }}
        />

        <View
          pointerEvents="box-none"
          style={[
            styles.topBar,
            {
              paddingTop: Math.max(insets.top, spacing.md) + spacing.xs,
              paddingHorizontal: spacing.lg,
              paddingBottom: spacing.md,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close image viewer"
            hitSlop={10}
            onPress={onClose}
            style={({ pressed }) => [
              styles.iconPill,
              {
                backgroundColor: pressed ? VIEWER_PILL_PRESSED_BG : VIEWER_PILL_BG,
                borderRadius: radius.full,
              },
            ]}
          >
            <Ionicons name="close" size={22} color={VIEWER_FG} accessible={false} />
          </Pressable>

          <View
            style={[
              styles.counterPill,
              {
                backgroundColor: VIEWER_PILL_BG,
                borderRadius: radius.full,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.xs,
              },
            ]}
          >
            <AppText variant="label" style={{ color: VIEWER_FG }}>
              {`${displayIndex + 1} / ${images.length}`}
            </AppText>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove this image"
            hitSlop={10}
            disabled={!currentImage}
            onPress={() => {
              if (currentImage) {
                onRequestDeleteImage(currentImage);
              }
            }}
            style={({ pressed }) => [
              styles.iconPill,
              {
                backgroundColor: pressed ? VIEWER_PILL_PRESSED_BG : VIEWER_PILL_BG,
                borderRadius: radius.full,
              },
            ]}
          >
            <Ionicons
              name="trash-outline"
              size={20}
              color={VIEWER_FG}
              accessible={false}
            />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  page: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconPill: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterPill: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
