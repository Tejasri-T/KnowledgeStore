import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { createId } from '@/utils/id';

export const ITEM_IMAGES_DIR_NAME = 'item-images';

const DIRECT_URI_SCHEME_REGEX = /^(file|content|https?|data|blob):/i;

const MIME_EXTENSION_MAP: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/bmp': 'bmp',
};

export type PickedImageAssetLike = {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
};

export type StoredItemImageMetadata = {
  id: string;
  filePath: string;
  mimeType: string | null;
  width: number | null;
  height: number | null;
};

function sanitizePathSegment(segment: string): string {
  const cleaned = segment.replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned.length > 0 && cleaned !== '.' && cleaned !== '..'
    ? cleaned
    : 'item';
}

function extractExtensionFromName(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const withoutQuery = raw.split(/[?#]/, 1)[0] ?? '';
  const dotIndex = withoutQuery.lastIndexOf('.');
  if (dotIndex < 0 || dotIndex === withoutQuery.length - 1) {
    return null;
  }
  const ext = withoutQuery.slice(dotIndex + 1).toLowerCase();
  if (/^[a-z0-9]{1,8}$/.test(ext)) {
    return ext === 'jpeg' ? 'jpg' : ext;
  }
  return null;
}

export function resolveImageExtension(asset: PickedImageAssetLike): string {
  const fromFileName = extractExtensionFromName(asset.fileName);
  if (fromFileName) {
    return fromFileName;
  }

  const normalizedMime = asset.mimeType?.trim().toLowerCase() ?? '';
  if (normalizedMime in MIME_EXTENSION_MAP) {
    return MIME_EXTENSION_MAP[normalizedMime];
  }

  const fromUri = extractExtensionFromName(asset.uri);
  if (fromUri) {
    return fromUri;
  }

  return 'jpg';
}

/**
 * Resolves a stored `item_images.file_path` into a renderable URI.
 * Relative paths are resolved against `Paths.document` so references stay valid
 * across iOS sandbox container UUID changes.
 */
export function resolveItemImageUri(filePath: string): string {
  if (DIRECT_URI_SCHEME_REGEX.test(filePath)) {
    return filePath;
  }
  if (Platform.OS === 'web') {
    return filePath;
  }
  const segments = filePath.split('/').filter((segment) => segment.length > 0);
  if (segments.length === 0) {
    return filePath;
  }
  return new File(Paths.document, ...segments).uri;
}

/**
 * Copies a picked image into app-private document storage under
 * `item-images/<itemId>/<imageId>.<ext>` on native platforms.
 */
export async function copyPickedImageToStorage(
  itemId: string,
  asset: PickedImageAssetLike
): Promise<StoredItemImageMetadata> {
  const imageId = createId();
  const mimeType = asset.mimeType?.trim() || null;
  const width =
    typeof asset.width === 'number' && asset.width > 0 ? asset.width : null;
  const height =
    typeof asset.height === 'number' && asset.height > 0 ? asset.height : null;

  if (Platform.OS === 'web') {
    return {
      id: imageId,
      filePath: asset.uri,
      mimeType,
      width,
      height,
    };
  }

  const safeItemId = sanitizePathSegment(itemId);
  const ext = resolveImageExtension(asset);
  const fileName = `${imageId}.${ext}`;
  const relativePath = `${ITEM_IMAGES_DIR_NAME}/${safeItemId}/${fileName}`;

  const itemDir = new Directory(Paths.document, ITEM_IMAGES_DIR_NAME, safeItemId);
  itemDir.create({ idempotent: true, intermediates: true });

  const sourceFile = new File(asset.uri);
  const destinationFile = new File(itemDir, fileName);

  await sourceFile.copy(destinationFile, { overwrite: true });

  return {
    id: imageId,
    filePath: relativePath,
    mimeType,
    width,
    height,
  };
}

/**
 * Best-effort deletion of a single stored image file. Missing files are ignored
 * so database deletion always completes cleanly.
 */
export function deleteStoredItemImage(filePath: string): void {
  if (Platform.OS === 'web' || DIRECT_URI_SCHEME_REGEX.test(filePath)) {
    return;
  }
  try {
    const segments = filePath.split('/').filter((segment) => segment.length > 0);
    if (segments.length === 0) {
      return;
    }
    const file = new File(Paths.document, ...segments);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Ignore file cleanup failures so DB state remains consistent.
  }
}

/**
 * Best-effort removal of an item's entire image directory after item deletion.
 */
export function deleteItemImagesDirectory(itemId: string): void {
  if (Platform.OS === 'web') {
    return;
  }
  try {
    const safeItemId = sanitizePathSegment(itemId);
    const itemDir = new Directory(Paths.document, ITEM_IMAGES_DIR_NAME, safeItemId);
    if (itemDir.exists) {
      itemDir.delete();
    }
  } catch {
    // Ignore directory cleanup failures so item deletion remains complete.
  }
}
