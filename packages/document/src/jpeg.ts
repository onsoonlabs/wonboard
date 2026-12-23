/** APP1 length includes its own two bytes. Read only IFD0, never the thumbnail. */
export function exifOrientation(view: DataView, offset: number, length: number) {
  if (length < 16 || view.getUint32(offset + 2) !== 0x45786966 || view.getUint16(offset + 6) !== 0) return;
  let orientation: number | undefined;
  const tiff = offset + 8, end = offset + length;
  const order = view.getUint16(tiff), little = order === 0x4949;
  if (![0x4949, 0x4d4d].includes(order) || view.getUint16(tiff + 2, little) !== 42) throw new Error("invalidImage");
  const directory = tiff + view.getUint32(tiff + 4, little);
  if (directory < tiff + 8 || directory + 2 > end) throw new Error("invalidImage");
  const count = view.getUint16(directory, little);
  if (directory + 2 + count * 12 > end) throw new Error("invalidImage");
  for (let i = 0; i < count; i++) {
    const entry = directory + 2 + i * 12;
    if (view.getUint16(entry, little) === 0x112 && view.getUint16(entry + 2, little) === 3 && view.getUint32(entry + 4, little) === 1) {
      orientation = view.getUint16(entry + 8, little);
      if (orientation < 1 || orientation > 8) throw new Error("invalidImage");
    }
  }
  return orientation;
}
