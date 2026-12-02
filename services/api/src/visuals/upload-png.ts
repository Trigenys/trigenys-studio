import { ProblemError } from "../problem.ts";
import { fromBase64 } from "./canonical.ts";

// Restricted raster interchange: static non-interlaced RGB/RGBA PNG, 8-bit,
// verified chunk lengths/CRC, bounded dimensions and inflated scanlines.
// Do not accept executable SVG, animated PNG, palettes or arbitrary files.
// Preserve the pixels and safe colour metadata; strip ancillary metadata.
export const PNG_MAX_BYTES = 2 * 1024 * 1024;
export const PNG_MAX_BASE64 = Math.ceil(PNG_MAX_BYTES * 4 / 3) + 4;
const MAX_PIXELS = 4_194_304;
const signature = [137,80,78,71,13,10,26,10];
const table = Uint32Array.from({length:256}, (_, n) => {
  let c = n;
  for(let i=0;i<8;i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc(bytes: Uint8Array, start: number, end: number): number {
  let c = 0xffffffff;
  for(let i=start;i<end;i++) c = table[(c ^ bytes[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const invalid = (): never => { throw new ProblemError(422, "Unsupported or invalid PNG", {detail:"Use a static 8-bit RGB/RGBA PNG matching the selected format, up to 2 MiB."}); };
export async function checkedPng(base64: string, width: number, height: number): Promise<Uint8Array> {
  if(base64.length > PNG_MAX_BASE64) invalid();
  let bytes: Uint8Array;
  try { bytes = fromBase64(base64); } catch { return invalid(); }
  if(bytes.length > PNG_MAX_BYTES || bytes.length < 45 || !signature.every((v,i)=>bytes[i]===v)) invalid();
  if(width < 1 || height < 1 || width * height > MAX_PIXELS) invalid();
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let offset=8, chunks=0, channels=0, seenData=false, ended=false, dataClosed=false, compressedSize=0;
  const safe: Uint8Array[]=[bytes.subarray(0,8)];
  const data: Uint8Array[]=[];
  const colour = new Map([["sRGB",1],["gAMA",4],["cHRM",32],["pHYs",9]]);
  const metadata=new Set<string>();
  while(offset < bytes.length) {
    if(++chunks>4096 || bytes.length-offset<12) invalid();
    const length=view.getUint32(offset), start=offset+8, end=start+length;
    if(length>PNG_MAX_BYTES || end+4>bytes.length) invalid();
    const type=String.fromCharCode(...bytes.subarray(offset+4,offset+8));
    if(!/^[A-Za-z]{4}$/.test(type) || crc(bytes,offset+4,end)!==view.getUint32(end)) invalid();
    const piece=bytes.subarray(offset,end+4);
    if(chunks===1 && type!=="IHDR") invalid();
    if(type==="IHDR") {
      if(chunks!==1 || length!==13 || view.getUint32(start)!==width || view.getUint32(start+4)!==height ||
        bytes[start+8]!==8 || ![2,6].includes(bytes[start+9]!) || bytes[start+10]!==0 || bytes[start+11]!==0 || bytes[start+12]!==0) invalid();
      channels=bytes[start+9]===6?4:3;
      safe.push(piece);
    } else if(type==="IDAT") {
      if(!channels || dataClosed) invalid();
      seenData=true; compressedSize+=length; data.push(bytes.subarray(start,end)); safe.push(piece);
    } else if(type==="IEND") {
      if(!seenData || length!==0 || end+4!==bytes.length) invalid();
      safe.push(piece); ended=true; break;
    } else {
      if(seenData) dataClosed=true;
      // Transparency palettes and animation change visual semantics; reject.
      if(type==="tRNS" || type==="acTL" || type==="fcTL" || type==="fdAT" || type[0]===type[0]!.toUpperCase()) invalid();
      // Retain only bounded colour/physical metadata; discard text/EXIF/ICC.
      if(colour.has(type)) {
        if(seenData || metadata.has(type) || length!==colour.get(type)) invalid();
        metadata.add(type); safe.push(piece);
      }
    }
    offset=end+4;
  }
  if(!ended || !compressedSize) invalid();
  const compressed=new Uint8Array(compressedSize);
  let cursor=0;
  for(const part of data){compressed.set(part,cursor);cursor+=part.length;}
  const stride=width*channels+1, expected=stride*height;
  const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate"));
  const reader=stream.getReader();
  let total=0;
  try {
    while(true){
      const next=await reader.read();
      if(next.done) break;
      const chunk=next.value;
      if(total+chunk.length>expected) invalid();
      for(let i=(stride-total%stride)%stride;i<chunk.length;i+=stride) if(chunk[i]!>4) invalid();
      total+=chunk.length;
    }
    if(total!==expected) invalid();
  } catch { return invalid(); }
  finally { await reader.cancel().catch(()=>undefined); reader.releaseLock(); }
  const clean=new Uint8Array(safe.reduce((n,c)=>n+c.length,0));
  cursor=0;
  for(const part of safe){clean.set(part,cursor);cursor+=part.length;}
  return clean;
}
