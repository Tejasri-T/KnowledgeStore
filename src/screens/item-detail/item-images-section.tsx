import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useState } from 'react';
import {
  ActivityIndicator,
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';

import { AppText } from '@/components';
import type { ItemImage } from '@/domain/models';
import { useTheme } from '@/hooks/use-theme';
import { resolveItemImageUri } from '@/utils/item-image-storage';

export type ItemImagesSectionProps = {
  images: readonly ItemImage[];
  adding?: boolean;
  onAddImages: () => void;
  onPressImage: (index: number) => void;
  onRequestDeleteImage: (image: ItemImage) => void;
};

const COLUMNS = 3;

export function ItemImagesSection({
  images,
  adding = false,
  onAddImages,
  onPressImage,
  onRequestDeleteImage,
}: ItemImagesSectionProps) {
  const { borderWidth, colors, radius, shadows, spacing } = useTheme();
  const [gridWidth, setGridWidth] = useState(0);

  const gap = spacing.sm;
  const tileSize =
    gridWidth > 0 ? Math.floor((gridWidth - gap * (COLUMNS - 1)) / COLUMNS) : 0;

  const handleGridLayout = (event: LayoutChangeEvent) => {
    const width = Math.floor(event.nativeEvent.layout.width);
    if (width > 0 && width !== gridWidth) {
      setGridWidth(width);
    }
  };

  return (
    <View
      style={{
        backgroundColor: colors.surface,
        borderRadius: radius.md,
        borderCurve: 'continuous',
        borderWidth: borderWidth.crisp,
        borderColor: colors.borderStrong,
        padding: spacing.lg,
        gap: spacing.sm,
        boxShadow: shadows.card,
      }}
    >
      <View style={styles.headerRow}>
        <AppText variant="label" color="textMuted" style={styles.sectionLabel}>
          {images.length > 0 ? `Images (${images.length})` : 'Images'}
        </AppText>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add images from photo library"
          accessibilityState={{ disabled: adding, busy: adding }}
          disabled={adding}
          hitSlop={10}
          onPress={onAddImages}
          style={({ pressed }) => [
            styles.addAction,
            {
              opacity: adding ? 0.55 : pressed ? 0.6 : 1,
            },
          ]}
        >
          {adding ? (
            <ActivityIndicator size="small" color={colors.accentText} />
          ) : (
            <Ionicons
              name="add-circle-outline"
              size={16}
              color={colors.accentText}
              accessible={false}
            />
          )}
          <AppText variant="label" color="accentText">
            {adding ? 'Adding...' : 'Add Images'}
          </AppText>
        </Pressable>
      </View>

      {images.length === 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add images to this item"
          accessibilityHint="Opens your photo library to select one or more images"
          disabled={adding}
          onPress={onAddImages}
          style={({ pressed }) => [
            styles.emptyDropzone,
            {
              backgroundColor: pressed ? colors.surfaceSubtle : colors.background,
              borderColor: colors.border,
              borderRadius: radius.sm,
              borderCurve: 'continuous',
              borderWidth: borderWidth.hairline,
              paddingVertical: spacing.lg,
              paddingHorizontal: spacing.md,
              gap: spacing.xs,
              opacity: adding ? 0.6 : 1,
            },
          ]}
        >
          <Ionicons
            name="images-outline"
            size={24}
            color={colors.textMuted}
            accessible={false}
          />
          <AppText variant="bodyMedium" color="textSecondary">
            No images added yet
          </AppText>
          <AppText variant="caption" color="textMuted" style={styles.emptyHint}>
            Tap to pick images from your photo library
          </AppText>
        </Pressable>
      ) : (
        <View
          onLayout={handleGridLayout}
          style={[styles.grid, { gap }]}
        >
          {tileSize > 0
            ? images.map((image, index) => {
                const uri = resolveItemImageUri(image.filePath);
                return (
                  <View
                    key={image.id}
                    style={[
                      styles.tile,
                      {
                        width: tileSize,
                        height: tileSize,
                        borderRadius: radius.sm,
                        borderCurve: 'continuous',
                        borderWidth: borderWidth.hairline,
                        borderColor: colors.border,
                        backgroundColor: colors.surfaceSubtle,
                      },
                    ]}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`View image ${index + 1} of ${images.length}`}
                      accessibilityHint="Tap to view full screen, or press and hold to remove"
                      accessibilityActions={[{ name: 'delete', label: 'Remove image' }]}
                      onAccessibilityAction={(event) => {
                        if (event.nativeEvent.actionName === 'delete') {
                          onRequestDeleteImage(image);
                        }
                      }}
                      delayLongPress={400}
                      onPress={() => onPressImage(index)}
                      onLongPress={() => onRequestDeleteImage(image)}
                      style={({ pressed }) => [
                        styles.tilePressable,
                        {
                          opacity: pressed ? 0.8 : 1,
                          transform: [{ scale: pressed ? 0.97 : 1 }],
                        },
                      ]}
                    >
                      <Image
                        source={{ uri }}
                        contentFit="cover"
                        transition={150}
                        style={styles.tileImage}
                        accessibilityIgnoresInvertColors
                      />
                    </Pressable>
                  </View>
                );
              })
            : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionLabel: {
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  addAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  emptyDropzone: {
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyHint: {
    textAlign: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  tile: {
    overflow: 'hidden',
  },
  tilePressable: {
    width: '100%',
    height: '100%',
  },
  tileImage: {
    width: '100%',
    height: '100%',
  },
});
