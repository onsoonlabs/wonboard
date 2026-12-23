/** APP1 length includes its own two bytes. Read only IFD0, never the thumbnail. */
export function exifOrientation(view: DataView, offset: number, length: number, mode: "strict" | "export" = "strict") {
  if (length < 16 || view.getUint32(offset + 2) !== 0x45786966 || view.getUint16(offset + 6) !== 0) return;
  const invalid = () => {
    if (mode === "strict") throw new Error("invalidImage");
    return undefined;
  };
  let orientation: number | undefined;
  const tiff = offset + 8, end = offset + length;
  const order = view.getUint16(tiff), little = order === 0x4949;
  if (![0x4949, 0x4d4d].includes(order) || view.getUint16(tiff + 2, little) !== 42) return invalid();
  const directory = tiff + view.getUint32(tiff + 4, little);
  if (directory < tiff + 8 || directory + 2 > end) return invalid();
  const count = view.getUint16(directory, little);
  // Browsers can still rotate an image using complete entries in a truncated IFD.
  const available = Math.floor((end - directory - 2) / 12);
  if (count > available && mode === "strict") throw new Error("invalidImage");
  for (let i = 0; i < Math.min(count, available); i++) {
    const entry = directory + 2 + i * 12;
    if (view.getUint16(entry, little) === 0x112 && view.getUint16(entry + 2, little) === 3 && view.getUint32(entry + 4, little) === 1) {
      orientation = view.getUint16(entry + 8, little);
      if (orientation < 1 || orientation > 8) return invalid();
      if (mode === "export") return orientation;
    }
  }
  return orientation;
}
