/** Size of a thumbnail on the map in pixels, including its border. */
export const THUMBNAIL_SIZE = 48;
/** Drawn at twice that size, to be sharp on dense screens. */
export const THUMBNAIL_PIXEL_RATIO = 2;

const BORDER = 3;
const CORNER = 8;

/**
 * Make an image sent along with a location usable as an image source.
 *
 * @param image Base64-encoded image. Browsers go by its contents, so naming
 *   the usual type is enough.
 * @returns Data URI
 */
export const imageDataUri = (image: string): string =>
  `data:image/jpeg;base64,${image}`;

/**
 * Draw a thumbnail to put on the map.
 *
 * @param image Base64-encoded image
 * @param color Border color
 * @returns Pixels, or null if the image cannot be read
 */
export async function drawThumbnail(
  image: string,
  color: string
): Promise<ImageData | null> {
  const source = new Image();
  source.src = imageDataUri(image);
  try {
    await source.decode();
  } catch {
    return null;
  }

  const canvas = document.createElement("canvas");
  canvas.width = THUMBNAIL_SIZE * THUMBNAIL_PIXEL_RATIO;
  canvas.height = canvas.width;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.scale(THUMBNAIL_PIXEL_RATIO, THUMBNAIL_PIXEL_RATIO);

  context.fillStyle = color;
  context.beginPath();
  context.roundRect(0, 0, THUMBNAIL_SIZE, THUMBNAIL_SIZE, CORNER);
  context.fill();

  // Fill the square inside the border with the middle of the picture.
  const inner = THUMBNAIL_SIZE - 2 * BORDER;
  const { naturalWidth: width, naturalHeight: height } = source;
  const side = Math.min(width, height);
  context.beginPath();
  context.roundRect(BORDER, BORDER, inner, inner, CORNER - BORDER);
  context.clip();
  context.drawImage(
    source,
    (width - side) / 2,
    (height - side) / 2,
    side,
    side,
    BORDER,
    BORDER,
    inner,
    inner
  );
  return context.getImageData(0, 0, canvas.width, canvas.height);
}
