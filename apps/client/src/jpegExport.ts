import { exifOrientation } from "@wonboard/document";

// EXIF, XMP and IPTC can all contain location data. Keep the compressed
// scans and colour profiles intact, replacing metadata with just IFD0 orientation.
export function publicJpeg(buffer: ArrayBuffer): ArrayBuffer {
  const bytes = new Uint8Array(buffer), view = new DataView(buffer);
  const damaged = () => new Error("damagedPhoto");
  if (view.getUint16(0) !== 0xffd8) throw damaged();
  let pos = 2, start = 0, scan = false, orientation: number | undefined;
  const parts: Uint8Array[] = [];
  while (pos < bytes.length) {
    const markerStart = bytes.indexOf(0xff, pos);
    if (markerStart < 0) throw damaged();
    // Bytes between markers are padding. Inside a scan they are image data.
    if (!scan && markerStart > pos) {
      parts.push(bytes.subarray(start, pos));
      start = markerStart;
    }
    pos = markerStart;
    while (bytes[pos] === 0xff) pos++;
    const marker = bytes[pos++];
    // Stuffed bytes and restart markers never carry a segment length.
    if (marker === 0 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9) {
      if (!parts.length && pos === bytes.length) return buffer;
      parts.push(bytes.subarray(start, pos));
      const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
      let at = 0;
      for (const part of parts) { result.set(part, at); at += part.length; }
      return result.buffer;
    }
    if (marker === 0x01) continue;
    if (pos + 2 > bytes.length) throw damaged();
    const length = view.getUint16(pos);
    if (length < 2 || pos + length > bytes.length) throw damaged();
    if (marker === 0xe1 || marker === 0xed || marker === 0xfe) {
      parts.push(bytes.subarray(start, markerStart));
      start = pos + length;
      if (marker === 0xe1 && orientation === undefined) {
        orientation = exifOrientation(view, pos, length, "export");
        if (orientation && orientation !== 1) {
          parts.push(Uint8Array.of(
            0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0,
            73, 73, 42, 0, 8, 0, 0, 0, 1, 0,
            0x12, 1, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0,
          ));
        }
      }
    }
    pos += length;
    scan = marker === 0xda;
  }
  throw damaged();
}
