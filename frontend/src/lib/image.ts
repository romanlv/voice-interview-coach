// Enough to read small print on a full page
const MAX_SIDE = 2200;

/** A smaller JPEG on white: models can't read every image type, and phone photos are huge. */
export async function toJpeg(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("This browser can't open this image. Save it as a JPEG or PDF first.");
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser can't convert images.");
  // Text on a transparent background would end up black on black
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("The image couldn't be converted."))),
      "image/jpeg",
      0.88,
    ),
  );
}
