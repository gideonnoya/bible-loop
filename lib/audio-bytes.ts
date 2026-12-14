/** True when the bytes look like an MPEG or WAV file long enough to decode. */
export function looksLikeDecodableAudio(bytes: ArrayBuffer) {
  if (bytes.byteLength < 128) return false;
  const view = new Uint8Array(bytes, 0, 4);
  if (view[0] === 0x49 && view[1] === 0x44 && view[2] === 0x33) return true;
  if (view[0] === 0x52 && view[1] === 0x49 && view[2] === 0x46 && view[3] === 0x46) return true;
  return view[0] === 0xff && (view[1] & 0xe0) === 0xe0;
}
