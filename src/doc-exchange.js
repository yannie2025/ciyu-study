// ============================================================================
// 词屿（Ciyu Study）多格式文档导入导出引擎（零外部依赖，全平台桌面通用）
// 支持：
// 1. 一键导出：PDF（高清 Retina A4）、Word（.docx）、PPT 幻灯片照片集（16:9 .png + 相册索引）与 PPTX（.pptx）
// 2. 一键导入：PDF / Word (.docx) / PPT (.pptx，含内嵌图片提取为照片) / TXT / MD / CSV
// 3. 所见即所得：严格遵循用户当前选择的生词本/归档排版预设、字号与行距
// ============================================================================

const STUDY_TYPOGRAPHY_PRESETS = {
  'memory-editorial': {
    id: 'memory-editorial',
    label: '六级考卷（推荐）',
    desc: '六级标准 Times New Roman 英文词头 + 清晰中文黑体行距，适合扫读记忆与打印',
    termFont: '"Times New Roman", Times, "Liberation Serif", "PingFang SC", "Microsoft YaHei", serif',
    bodyFont: '"SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
    docxFont: 'Times New Roman',
    termSize: 16,
    bodySize: 14,
    lineHeight: 1.65,
  },
  'apple-clean': {
    id: 'apple-clean',
    label: '紧凑考卷',
    desc: 'Times New Roman 英文词头配紧凑信息密度，适合高密度刷词',
    termFont: '"Times New Roman", Times, "Liberation Serif", "PingFang SC", "Microsoft YaHei", serif',
    bodyFont: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    docxFont: 'Times New Roman',
    termSize: 15,
    bodySize: 13.5,
    lineHeight: 1.55,
  },
  'book-serif': {
    id: 'book-serif',
    label: '纸质真题',
    desc: 'Times New Roman 英文配宋体中文，还原纸质六级试卷排印',
    termFont: '"Times New Roman", Times, "Liberation Serif", "Songti SC", "SimSun", serif',
    bodyFont: '"Times New Roman", "Songti SC", "Noto Serif CJK SC", "SimSun", serif',
    docxFont: 'Times New Roman',
    termSize: 16.5,
    bodySize: 14,
    lineHeight: 1.72,
  },
  'mono-focus': {
    id: 'mono-focus',
    label: '等宽拼写',
    desc: '等宽英文词头字母逐个分明，背拼写不易看混',
    termFont: '"SF Mono", ui-monospace, Menlo, Consolas, monospace',
    bodyFont: '"SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif',
    docxFont: 'Consolas',
    termSize: 15.5,
    bodySize: 13.5,
    lineHeight: 1.62,
  },
};

const DEFAULT_STUDY_TYPOGRAPHY = {
  preset: 'memory-editorial',
  termSize: 16,
  bodySize: 14,
  lineHeight: 1.65,
};

function normalizeStudyTypography(raw) {
  const presetId = raw?.preset && STUDY_TYPOGRAPHY_PRESETS[raw.preset]
    ? raw.preset
    : DEFAULT_STUDY_TYPOGRAPHY.preset;
  const preset = STUDY_TYPOGRAPHY_PRESETS[presetId];
  const termSize = Number.isFinite(Number(raw?.termSize))
    ? Math.max(13, Math.min(22, Math.round(Number(raw.termSize) * 2) / 2))
    : preset.termSize;
  const bodySize = Number.isFinite(Number(raw?.bodySize))
    ? Math.max(12, Math.min(18, Math.round(Number(raw.bodySize) * 2) / 2))
    : preset.bodySize;
  const lineHeight = Number.isFinite(Number(raw?.lineHeight))
    ? Math.max(1.35, Math.min(2.0, Math.round(Number(raw.lineHeight) * 100) / 100))
    : preset.lineHeight;
  return { preset: presetId, termSize, bodySize, lineHeight };
}

// ---------- 纯 JS Uint8Array / 编码工具（桌面与 iPadOS 零 Node 依赖通用） ----------
const ciyuUtf8Encoder = new TextEncoder();
const ciyuUtf8Decoder = new TextDecoder('utf-8');

function ciyuToUint8Array(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return ciyuUtf8Encoder.encode(String(data || ''));
}

function ciyuConcatBytes(parts) {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return typeof Buffer !== 'undefined'
    ? Buffer.from(out.buffer, out.byteOffset, out.byteLength)
    : out;
}

function ciyuLatin1Bytes(str) {
  const s = String(str || '');
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

function ciyuBase64ToBytes(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(clean, 'base64'));
  throw new Error('当前运行环境不支持 Base64 解码。');
}

// ---------- 纯 JS CRC32 + ZIP 读写器（支持 .docx / .pptx） ----------
const CIYU_CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

function ciyuCrc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CIYU_CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function ciyuConcatBytesAsync(parts, signal = null) {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  let sliceStart = nowExportMs();
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    for (let start = 0; start < part.byteLength; start += 524288) {
      const chunk = part.subarray(start, start + 524288);
      out.set(chunk, offset);
      offset += chunk.byteLength;
      if (nowExportMs() - sliceStart >= 8) {
        await yieldExportFrame();
        assertExportNotAborted(signal);
        sliceStart = nowExportMs();
      }
    }
  }
  return typeof Buffer !== 'undefined'
    ? Buffer.from(out.buffer, out.byteOffset, out.byteLength)
    : out;
}

function ciyuZipCreate(entries) {
  let zlib = null;
  try {
    zlib = typeof require === 'function' ? require('zlib') : null;
  } catch {}
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = ciyuUtf8Encoder.encode(String(entry.name));
    const raw = ciyuToUint8Array(entry.data);
    const crc = ciyuCrc32(raw);
    const shouldDeflate = Boolean(zlib && !entry.store && raw.length > 64);
    const body = shouldDeflate && zlib ? ciyuToUint8Array(zlib.deflateRawSync(raw, { level: 6 })) : raw;
    const method = shouldDeflate ? 8 : 0;

    const localHeader = new Uint8Array(30);
    const lView = new DataView(localHeader.buffer);
    lView.setUint32(0, 0x04034b50, true);
    lView.setUint16(4, 20, true);
    lView.setUint16(6, 0x0800, true);
    lView.setUint16(8, method, true);
    lView.setUint16(10, 0, true);
    lView.setUint16(12, 0, true);
    lView.setUint32(14, crc, true);
    lView.setUint32(18, body.length, true);
    lView.setUint32(22, raw.length, true);
    lView.setUint16(26, nameBytes.length, true);
    lView.setUint16(28, 0, true);

    localParts.push(localHeader, nameBytes, body);

    const central = new Uint8Array(46);
    const cView = new DataView(central.buffer);
    cView.setUint32(0, 0x02014b50, true);
    cView.setUint16(4, 20, true);
    cView.setUint16(6, 20, true);
    cView.setUint16(8, 0x0800, true);
    cView.setUint16(10, method, true);
    cView.setUint16(12, 0, true);
    cView.setUint16(14, 0, true);
    cView.setUint32(16, crc, true);
    cView.setUint32(20, body.length, true);
    cView.setUint32(24, raw.length, true);
    cView.setUint16(28, nameBytes.length, true);
    cView.setUint16(30, 0, true);
    cView.setUint16(32, 0, true);
    cView.setUint16(34, 0, true);
    cView.setUint16(36, 0, true);
    cView.setUint32(38, 0, true);
    cView.setUint32(42, offset, true);

    centralParts.push(central, nameBytes);
    offset += localHeader.length + nameBytes.length + body.length;
  }

  const centralBuf = ciyuConcatBytes(centralParts);
  const eocd = new Uint8Array(22);
  const eView = new DataView(eocd.buffer);
  eView.setUint32(0, 0x06054b50, true);
  eView.setUint16(4, 0, true);
  eView.setUint16(6, 0, true);
  eView.setUint16(8, entries.length, true);
  eView.setUint16(10, entries.length, true);
  eView.setUint32(12, centralBuf.length, true);
  eView.setUint32(16, offset, true);
  eView.setUint16(20, 0, true);

  return ciyuConcatBytes([...localParts, centralBuf, eocd]);
}

async function exportCrc32(bytes, signal) {
  let crc = 0xffffffff;
  let since = nowExportMs();
  for (let i = 0; i < bytes.length;) {
    const end = Math.min(bytes.length, i + 131072);
    for (; i < end; i++) crc = CIYU_CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    if (nowExportMs() - since >= 8) {
      await yieldExportFrame();
      assertExportNotAborted(signal);
      since = nowExportMs();
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function ciyuZipCreateAsync(entries, signal = null, blobOutput = false) {
  let zlib = null;
  try {
    zlib = typeof require === 'function' ? require('zlib') : null;
  } catch {}
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  let sliceStart = nowExportMs();

  for (let idx = 0; idx < entries.length; idx++) {
    const entry = entries[idx];
    const nameBytes = ciyuUtf8Encoder.encode(String(entry.name));
    // PNG 只保留原 Blob。桌面端优先用已有的 zlib 校验，其他宿主仍分段处理大图。
    const media = blobOutput && entry.store && typeof entry.data?.arrayBuffer === 'function';
    const raw = media ? new Uint8Array(await entry.data.arrayBuffer()) : ciyuToUint8Array(entry.data);
    assertExportNotAborted(signal);
    const crc = entry.store && typeof zlib?.crc32 === 'function' ? zlib.crc32(raw)
      : raw.length > 131072 ? await exportCrc32(raw, signal) : ciyuCrc32(raw);
    const shouldDeflate = Boolean(zlib && !entry.store && raw.length > 64);
    const body = shouldDeflate && zlib ? ciyuToUint8Array(await new Promise((resolve, reject) => {
      zlib.deflateRaw(raw, { level: 6 }, (err, data) => err ? reject(err) : resolve(data));
    })) : raw;
    const method = shouldDeflate ? 8 : 0;

    const localHeader = new Uint8Array(30);
    const lView = new DataView(localHeader.buffer);
    lView.setUint32(0, 0x04034b50, true);
    lView.setUint16(4, 20, true);
    lView.setUint16(6, 0x0800, true);
    lView.setUint16(8, method, true);
    lView.setUint16(10, 0, true);
    lView.setUint16(12, 0, true);
    lView.setUint32(14, crc, true);
    lView.setUint32(18, body.length, true);
    lView.setUint32(22, raw.length, true);
    lView.setUint16(26, nameBytes.length, true);
    lView.setUint16(28, 0, true);

    localParts.push(localHeader, nameBytes, media ? entry.data : body);

    const central = new Uint8Array(46);
    const cView = new DataView(central.buffer);
    cView.setUint32(0, 0x02014b50, true);
    cView.setUint16(4, 20, true);
    cView.setUint16(6, 20, true);
    cView.setUint16(8, 0x0800, true);
    cView.setUint16(10, method, true);
    cView.setUint16(12, 0, true);
    cView.setUint16(14, 0, true);
    cView.setUint32(16, crc, true);
    cView.setUint32(20, body.length, true);
    cView.setUint32(24, raw.length, true);
    cView.setUint16(28, nameBytes.length, true);
    cView.setUint16(30, 0, true);
    cView.setUint16(32, 0, true);
    cView.setUint16(34, 0, true);
    cView.setUint16(36, 0, true);
    cView.setUint32(38, 0, true);
    cView.setUint32(42, offset, true);

    centralParts.push(central, nameBytes);
    offset += localHeader.length + nameBytes.length + body.length;

    if (nowExportMs() - sliceStart >= 8 && idx + 1 < entries.length) {
      assertExportNotAborted(signal);
      await yieldExportFrame();
      sliceStart = nowExportMs();
    }
  }

  assertExportNotAborted(signal);
  const centralBuf = ciyuConcatBytes(centralParts);
  const eocd = new Uint8Array(22);
  const eView = new DataView(eocd.buffer);
  eView.setUint32(0, 0x06054b50, true);
  eView.setUint16(4, 0, true);
  eView.setUint16(6, 0, true);
  eView.setUint16(8, entries.length, true);
  eView.setUint16(10, entries.length, true);
  eView.setUint32(12, centralBuf.length, true);
  eView.setUint32(16, offset, true);
  eView.setUint16(20, 0, true);

  if (blobOutput) return new Blob([...localParts, centralBuf, eocd]);
  return ciyuConcatBytesAsync([...localParts, centralBuf, eocd], signal);
}

function ciyuZipExtract(bytes) {
  let zlib = null;
  try {
    zlib = typeof require === 'function' ? require('zlib') : null;
  } catch {}
  const buf = ciyuToUint8Array(bytes);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const files = new Map();

  let eocdOffset = -1;
  const minPos = Math.max(0, buf.length - 65558);
  for (let pos = buf.length - 22; pos >= minPos; pos--) {
    if (view.getUint32(pos, true) === 0x06054b50) {
      eocdOffset = pos;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('无效的压缩文档（非标准 ZIP / DOCX / PPTX 格式）。');

  const cdCount = view.getUint16(eocdOffset + 10, true);
  let pos = view.getUint32(eocdOffset + 16, true);

  for (let i = 0; i < cdCount && pos + 46 <= buf.length; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = ciyuUtf8Decoder.decode(buf.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/') || localOffset + 30 > buf.length) continue;
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const compData = buf.subarray(dataStart, dataStart + compSize);
    try {
      if (method === 0) {
        files.set(name, new Uint8Array(compData));
      } else if (method === 8 && zlib) {
        files.set(name, ciyuToUint8Array(zlib.inflateRawSync(compData)));
      }
    } catch {}
  }
  return files;
}

async function ciyuInflateRawAsync(compData) {
  if (typeof DecompressionStream === 'function') {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    void writer.write(compData).then(() => writer.close()).catch(() => {});
    const reader = ds.readable.getReader();
    const chunks = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
    return ciyuConcatBytes(chunks);
  }
  throw new Error('当前设备暂不支持解压 Deflate 压缩文档，请升级至 iPadOS 16.4+ 或使用桌面端。');
}

async function ciyuZipExtractAsync(bytes) {
  let zlib = null;
  try {
    zlib = typeof require === 'function' ? require('zlib') : null;
  } catch {}
  const buf = ciyuToUint8Array(bytes);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const files = new Map();

  let eocdOffset = -1;
  const minPos = Math.max(0, buf.length - 65558);
  for (let pos = buf.length - 22; pos >= minPos; pos--) {
    if (view.getUint32(pos, true) === 0x06054b50) {
      eocdOffset = pos;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('无效的压缩文档（非标准 ZIP / DOCX / PPTX 格式）。');

  const cdCount = view.getUint16(eocdOffset + 10, true);
  let pos = view.getUint32(eocdOffset + 16, true);

  for (let i = 0; i < cdCount && pos + 46 <= buf.length; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = ciyuUtf8Decoder.decode(buf.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/') || localOffset + 30 > buf.length) continue;
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const compData = buf.subarray(dataStart, dataStart + compSize);
    try {
      if (method === 0) {
        files.set(name, new Uint8Array(compData));
      } else if (method === 8) {
        if (zlib) files.set(name, ciyuToUint8Array(zlib.inflateRawSync(compData)));
        else files.set(name, await ciyuInflateRawAsync(compData));
      }
    } catch {}
  }
  return files;
}

function xmlEscape(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlUnescape(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

// ---------- 纯 JS PDF 1.4 封装器（将高清 JPEG 页面封装为标准 PDF） ----------
function buildPdfFromJpegPages(pages) {
  // pages: Array<{ jpeg: Uint8Array, widthPx: number, heightPx: number, pageW?: number, pageH?: number }>
  const chunks = [];
  const offsets = [0];
  let byteLen = 0;

  const pushStr = s => {
    const b = ciyuLatin1Bytes(s);
    chunks.push(b);
    byteLen += b.length;
  };
  const pushBuf = b => {
    const u8 = ciyuToUint8Array(b);
    chunks.push(u8);
    byteLen += u8.length;
  };
  const startObj = id => {
    offsets[id] = byteLen;
    pushStr(`${id} 0 obj\n`);
  };
  const endObj = () => pushStr('\nendobj\n');

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // Obj 1: Catalog, Obj 2: Pages
  // For each page i (0..N-1):
  //   pageObj = 3 + i*3
  //   imgObj  = 4 + i*3
  //   cntObj  = 5 + i*3
  const pageIds = pages.map((_, i) => 3 + i * 3);

  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  endObj();

  pages.forEach((p, i) => {
    const pageObj = 3 + i * 3;
    const imgObj = 4 + i * 3;
    const cntObj = 5 + i * 3;
    const wPt = p.pageW || 595.28; // A4 width in pt
    const hPt = p.pageH || 841.89; // A4 height in pt
    const contentStream = `q\n${wPt.toFixed(2)} 0 0 ${hPt.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`;

    startObj(pageObj);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt.toFixed(2)} ${hPt.toFixed(2)}] ` +
      `/Resources << /XObject << /Im0 ${imgObj} 0 R >> >> /Contents ${cntObj} 0 R >>`
    );
    endObj();

    startObj(imgObj);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${p.widthPx} /Height ${p.heightPx} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`
    );
    pushBuf(p.jpeg);
    pushStr('\nendstream');
    endObj();

    startObj(cntObj);
    const cntBuf = ciyuLatin1Bytes(contentStream);
    pushStr(`<< /Length ${cntBuf.length} >>\nstream\n`);
    pushBuf(cntBuf);
    pushStr('endstream');
    endObj();
  });

  const xrefPos = byteLen;
  const totalObjs = 3 + pages.length * 3;
  pushStr(`xref\n0 ${totalObjs}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id < totalObjs; id++) {
    pushStr(String(offsets[id] || 0).padStart(10, '0') + ' 00000 n \n');
  }
  pushStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);
  return ciyuConcatBytes(chunks);
}

async function buildPdfFromJpegPagesAsync(pages, signal = null) {
  const chunks = [];
  const offsets = [0];
  let byteLen = 0;

  const pushStr = s => {
    const b = ciyuLatin1Bytes(s);
    chunks.push(b);
    byteLen += b.length;
  };
  const pushBuf = b => {
    const u8 = ciyuToUint8Array(b);
    chunks.push(u8);
    byteLen += u8.length;
  };
  const startObj = id => {
    offsets[id] = byteLen;
    pushStr(`${id} 0 obj\n`);
  };
  const endObj = () => pushStr('\nendobj\n');

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');
  const pageIds = pages.map((_, i) => 3 + i * 3);
  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();
  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  endObj();

  let sliceStart = nowExportMs();
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const pageObj = 3 + i * 3;
    const imgObj = 4 + i * 3;
    const cntObj = 5 + i * 3;
    const wPt = p.pageW || 595.28;
    const hPt = p.pageH || 841.89;
    const contentStream = `q\n${wPt.toFixed(2)} 0 0 ${hPt.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`;
    startObj(pageObj);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt.toFixed(2)} ${hPt.toFixed(2)}] ` +
      `/Resources << /XObject << /Im0 ${imgObj} 0 R >> >> /Contents ${cntObj} 0 R >>`
    );
    endObj();
    startObj(imgObj);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${p.widthPx} /Height ${p.heightPx} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`
    );
    pushBuf(p.jpeg);
    pushStr('\nendstream');
    endObj();
    startObj(cntObj);
    const cntBuf = ciyuLatin1Bytes(contentStream);
    pushStr(`<< /Length ${cntBuf.length} >>\nstream\n`);
    pushBuf(cntBuf);
    pushStr('endstream');
    endObj();
    if (nowExportMs() - sliceStart >= 8 && i + 1 < pages.length) {
      assertExportNotAborted(signal);
      await yieldExportFrame();
      sliceStart = nowExportMs();
    }
  }

  assertExportNotAborted(signal);
  const xrefPos = byteLen;
  const totalObjs = 3 + pages.length * 3;
  pushStr(`xref\n0 ${totalObjs}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id < totalObjs; id++) {
    pushStr(String(offsets[id] || 0).padStart(10, '0') + ' 00000 n \n');
  }
  pushStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);
  return ciyuConcatBytesAsync(chunks, signal);
}

// ---------- 纯 JS Word (.docx) 生成器 ----------
/**
 * @param {unknown} raw
 * @returns {string}
 */
function docFormatPhonetic(raw) {
  if (typeof formatPhoneticDisplay === 'function') return formatPhoneticDisplay(raw);
  const text = String(raw ?? '').trim();
  if (!text) return '';
  if (/^\/.*\/$/u.test(text)) {
    const inner = text.replace(/^\/+|\/+$/gu, '').trim();
    return inner ? `/${inner}/` : '';
  }
  if (/^\[.*\]$/u.test(text) || /\/[^/]+\//u.test(text) || /\[[^\]]+\]/u.test(text)) return text;
  const inner = text.replace(/^\/+|\/+$/gu, '').trim();
  return inner ? `/${inner}/` : '';
}

function yieldExportFrame() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

/** @param {AbortSignal | null | undefined} signal */
function assertExportNotAborted(signal) {
  if (signal && signal.aborted) {
    const err = new Error('导出已取消。');
    err.name = 'AbortError';
    throw err;
  }
}

/** @param {HTMLCanvasElement | null | undefined} canvas */
function releaseCanvasMemory(canvas) {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {}
}

function nowExportMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function createDocxBuilder(records, options = {}) {
  const typo = normalizeStudyTypography(options.typography);
  const preset = STUDY_TYPOGRAPHY_PRESETS[typo.preset];
  const fontName = preset.docxFont || 'Microsoft YaHei';
  const termHalfPt = Math.round(typo.termSize * 2);
  const bodyHalfPt = Math.round(typo.bodySize * 2);
  const metaHalfPt = Math.max(18, bodyHalfPt - 4);
  const lineTwips = Math.round(typo.lineHeight * 240);
  const title = options.title || '词屿学习词表';
  const subtitle = options.subtitle || `导出时间：${localDay()} · 共 ${records.length} 条 · 排版预设：${preset.label}`;

  const run = (text, opts = {}) => {
    const rPr = [
      `<w:rFonts w:ascii="${xmlEscape(fontName)}" w:hAnsi="${xmlEscape(fontName)}" w:eastAsia="${xmlEscape(fontName)}"/>`,
      opts.bold ? '<w:b/>' : '',
      opts.italic ? '<w:i/>' : '',
      opts.color ? `<w:color w:val="${opts.color}"/>` : '',
      opts.size ? `<w:sz w:val="${opts.size}"/><w:szCs w:val="${opts.size}"/>` : '',
    ].filter(Boolean).join('');
    return `<w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r>`;
  };

  const para = (runsXml, pOpts = {}) => {
    const before = pOpts.before ?? 0;
    const after = pOpts.after ?? 80;
    const borderBottom = pOpts.divider
      ? '<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="6" w:color="E5E7EB"/></w:pBdr>'
      : '';
    const shading = pOpts.shade
      ? `<w:shd w:val="clear" w:color="auto" w:fill="${pOpts.shade}"/>`
      : '';
    return `<w:p><w:pPr><w:spacing w:before="${before}" w:after="${after}" w:line="${lineTwips}" w:lineRule="auto"/>${borderBottom}${shading}</w:pPr>${runsXml}</w:p>`;
  };

  const bodyParts = [
    para(run(title, { bold: true, size: 40, color: '1D4ED8' }), { before: 40, after: 60 }),
    para(run(subtitle, { size: metaHalfPt, color: '6B7280' }), { after: 220, divider: true }),
  ];

  let lastDate = '';
  const appendRecord = (rec, idx) => {
    if (rec.date && rec.date !== lastDate) {
      lastDate = rec.date;
      bodyParts.push(
        para(run(`📅 ${rec.date}`, { bold: true, size: bodyHalfPt + 4, color: '2563EB' }), {
          before: 200,
          after: 80,
          shade: 'F3F6FC',
        })
      );
    }

    const headRuns = [
      run(`${idx + 1}. ${rec.term}`, { bold: true, size: termHalfPt, color: '111827' }),
    ];
    const displayPh = docFormatPhonetic(rec.phonetic);
    if (displayPh) headRuns.push(run(`  ${displayPh}`, { size: metaHalfPt, color: '6B7280' }));
    if (rec.partOfSpeech) headRuns.push(run(`  [${rec.partOfSpeech}]`, { bold: true, size: metaHalfPt, color: '2563EB' }));
    bodyParts.push(para(headRuns.join(''), { before: 140, after: 40 }));

    if (rec.meaningZh) {
      bodyParts.push(para(run(rec.meaningZh, { size: bodyHalfPt, color: '1F2937' }), { after: 40 }));
    }
    if (rec.roots?.length) {
      bodyParts.push(para(run(`词根词缀：${rec.roots.join('；')}`, { size: metaHalfPt, color: '4B5563' }), { after: 30 }));
    }
    if (rec.derivatives?.length) {
      bodyParts.push(para(run(`派生词：${rec.derivatives.join(' · ')}`, { size: metaHalfPt, color: '4B5563' }), { after: 30 }));
    }
    if (rec.sourceSentence) {
      bodyParts.push(para(run(`例句：${rec.sourceSentence}`, { italic: true, size: metaHalfPt, color: '6B7280' }), { after: 60 }));
    }
    bodyParts.push(para('', { after: 40, divider: true }));
  };

  const finish = () => {
    const documentXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      `<w:body>${bodyParts.join('')}` +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr>' +
      '</w:body></w:document>';
    bodyParts.length = 0;

    const contentTypes =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>';

    const rootRels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>';

    const entries = [
      { name: '[Content_Types].xml', data: contentTypes },
      { name: '_rels/.rels', data: rootRels },
      { name: 'word/document.xml', data: documentXml },
    ];
    return options.asyncZip ? ciyuZipCreateAsync(entries, options.signal) : ciyuZipCreate(entries);
  };

  return { appendRecord, finish };
}

function buildStudyDocx(records, options = {}) {
  const builder = createDocxBuilder(records, options);
  for (let i = 0; i < records.length; i++) {
    builder.appendRecord(records[i], i);
  }
  return builder.finish();
}

async function buildStudyDocxAsync(records, options = {}) {
  const signal = options.signal || null;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const total = records.length;
  assertExportNotAborted(signal);
  const builder = createDocxBuilder(records, { ...options, asyncZip: true });
  const chunkSize = 180;
  let sliceStart = nowExportMs();
  for (let i = 0; i < total; i++) {
    builder.appendRecord(records[i], i);
    if (((i + 1) % chunkSize === 0 || nowExportMs() - sliceStart >= 8) && i + 1 < total) {
      assertExportNotAborted(signal);
      onProgress?.({ phase: 'docx', current: i + 1, total, percent: Math.round(((i + 1) / Math.max(1, total)) * 90) });
      await yieldExportFrame();
      sliceStart = nowExportMs();
    }
  }
  assertExportNotAborted(signal);
  onProgress?.({ phase: 'docx', current: total, total, percent: 95 });
  await yieldExportFrame();
  assertExportNotAborted(signal);
  const out = await builder.finish();
  assertExportNotAborted(signal);
  onProgress?.({ phase: 'docx', current: total, total, percent: 100 });
  return out;
}

// ---------- 纯 JS PPTX 生成器（将高清 16:9 幻灯片 PNG 嵌入标准 PowerPoint .pptx） ----------
function buildPptxEntries(slidePngs) {
  // 16:9 widescreen slide size in EMUs: 12192000 x 6858000 (13.333 in x 7.5 in)
  const cx = 12192000;
  const cy = 6858000;
  const entries = [];

  const slideOverrides = slidePngs.map((_, i) =>
    `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
  ).join('');

  entries.push({
    name: '[Content_Types].xml',
    data:
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="png" ContentType="image/png"/>' +
      '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
      slideOverrides +
      '</Types>',
  });

  entries.push({
    name: '_rels/.rels',
    data:
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>' +
      '</Relationships>',
  });

  const sldIds = slidePngs.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('');
  entries.push({
    name: 'ppt/presentation.xml',
    data:
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
      'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      `<p:sldIdLst>${sldIds}</p:sldIdLst>` +
      `<p:sldSz cx="${cx}" cy="${cy}" type="screen16x9"/>` +
      '<p:notesSz cx="6858000" cy="9144000"/>' +
      '</p:presentation>',
  });

  const presRels = slidePngs.map((_, i) =>
    `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`
  ).join('');
  entries.push({
    name: 'ppt/_rels/presentation.xml.rels',
    data:
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${presRels}</Relationships>`,
  });

  slidePngs.forEach((pngBuf, i) => {
    const idx = i + 1;
    entries.push({ name: `ppt/media/image${idx}.png`, data: pngBuf, store: true });
    entries.push({
      name: `ppt/slides/_rels/slide${idx}.xml.rels`,
      data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${idx}.png"/>` +
        '</Relationships>',
    });
    entries.push({
      name: `ppt/slides/slide${idx}.xml`,
      data:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
        'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
        '<p:cSld><p:spTree>' +
        '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
        '<p:grpSpPr/>' +
        '<p:pic>' +
        `<p:nvPicPr><p:cNvPr id="2" name="Slide ${idx}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
        '<p:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
        `<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
        '</p:pic>' +
        '</p:spTree></p:cSld></p:sld>',
    });
  });

  return entries;
}

function buildPptxFromSlidePngs(slidePngs) {
  return ciyuZipCreate(buildPptxEntries(slidePngs));
}

async function buildPptxFromSlidePngsAsync(slidePngs, signal = null) {
  return ciyuZipCreateAsync(buildPptxEntries(slidePngs), signal);
}

// ---------- Canvas 高清排版渲染器（PDF A4 页面 & 16:9 PPT 幻灯片照片） ----------
function canvasWrapLines(ctx, text, maxWidth) {
  const lines = [];
  for (const rawPara of String(text || '').split(/\r?\n/u)) {
    // 中英文短句先整行测一次。连写文字和组合表情拼合后可能变窄，仍按原规则逐字换行。
    if (rawPara.length <= 256 && /^[\p{Script=Latin}\p{Script=Han}\p{P}0-9 ]+$/u.test(rawPara)
        && ctx.measureText(rawPara).width <= maxWidth) {
      lines.push(rawPara);
      continue;
    }
    let cur = '';
    for (const ch of rawPara) {
      const next = cur + ch;
      if (ctx.measureText(next).width > maxWidth && cur) {
        lines.push(cur);
        cur = ch;
      } else {
        cur = next;
      }
    }
    if (cur) lines.push(cur);
  }
  return lines.length ? lines : [''];
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * @param {HTMLCanvasElement} canvas
 * @returns {CanvasRenderingContext2D}
 */
function requireCanvas2d(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前环境无法创建 2D Canvas 绘图上下文。');
  return ctx;
}

// 每个线程一次只接收一页的快照，排版、页序和落盘仍在主线程处理。
const PAGE_ENCODER_SCRIPT = `
  self.onmessage = async ({ data: { bitmap, mime, quality } }) => {
    let page;
    try {
      page = new OffscreenCanvas(bitmap.width, bitmap.height);
      page.getContext('bitmaprenderer').transferFromImageBitmap(bitmap);
      self.postMessage(await page.convertToBlob({ type: mime, quality }));
    } catch {
      self.postMessage(null);
    } finally {
      bitmap.close();
      if (page) page.width = page.height = 0;
    }
  };`;

function createPageWorker(url, signal) {
  const worker = new Worker(url);
  let cancel;
  function encode(canvas, mime, quality) {
    return new Promise((resolve, reject) => {
      const fail = () => finish(null);
      const timer = setTimeout(fail, canvas.width === 1 ? 1500 : 10000);
      function finish(result) {
        if (cancel !== fail) return;
        cancel = null;
        clearTimeout(timer);
        signal?.removeEventListener('abort', fail);
        worker.removeEventListener('messageerror', fail);
        worker.onmessage = worker.onerror = null;
        if (result?.type === mime && result.size > 0) resolve(result);
        else reject(new Error('导出图片编码失败。'));
      }
      cancel = fail;
      worker.onerror = event => { event.preventDefault(); fail(); };
      worker.addEventListener('messageerror', fail);
      worker.onmessage = event => finish(event.data);
      signal?.addEventListener('abort', fail, { once: true });
      if (signal?.aborted) return fail();
      async function send() {
        const bitmap = await createImageBitmap(canvas);
        if (cancel !== fail) return bitmap.close();
        try { worker.postMessage({ bitmap, mime, quality }, [bitmap]); }
        catch (err) { bitmap.close(); throw err; }
      }
      send().catch(fail);
    });
  }
  return { encode, close: () => { cancel?.(); worker.terminate(); } };
}

function createPageEncoder(mime, asyncMode, signal, keepBlob = false) {
  const quality = mime === 'image/jpeg' ? 0.9 : undefined;
  const pending = [];
  const workers = [];
  let nextWorker = 0;
  let checkDelay = false;
  let encodeDirectly = false;
  let failure;
  let cancelMain;
  function release() {
    // 下一页绘制也可能在 flush 前失败，结束上一页尚未完成的等待。
    cancelMain?.();
    for (const worker of workers.splice(0)) worker.close();
  }
  async function prepare(count) {
    if (!asyncMode || count < 100 || detectPlatform().isMobile) return;
    checkDelay = keepBlob && mime === 'image/png' && typeof Buffer !== 'undefined';
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap !== 'function') return;
    const probe = document.createElement('canvas');
    probe.width = probe.height = 1;
    let url;
    try {
      url = URL.createObjectURL(new Blob([PAGE_ENCODER_SCRIPT], { type: 'text/javascript' }));
      for (let i = 0; i < 2; i++) workers.push(createPageWorker(url, signal));
      await Promise.all(workers.map(worker => worker.encode(probe, mime, quality)));
    } catch {
      // 宿主禁用 Worker 或缺少离屏编码时，绘制前退回原有的逐页 toBlob。
      release();
    } finally {
      releaseCanvasMemory(probe);
      if (url) URL.revokeObjectURL(url);
    }
    assertExportNotAborted(signal);
  }
  async function encodeOnMainThread(canvas) {
    assertExportNotAborted(signal);
    if (encodeDirectly) {
      const png = canvas.toDataURL(mime).split(',')[1];
      return png ? new Blob([new Uint8Array(Buffer.from(png, 'base64'))], { type: mime }) : null;
    }
    // toBlob 无法中止。取消或超时后结束等待，忽略迟到的回调。
    const start = nowExportMs();
    let timer, cancel;
    try {
      const blob = await new Promise((resolve, reject) => {
        cancel = () => resolve(null);
        cancelMain = cancel;
        signal?.addEventListener('abort', cancel, { once: true });
        timer = setTimeout(() => reject(new Error('导出图片编码超时，请重试。')), 10000);
        canvas.toBlob(resolve, mime, quality);
      });
      assertExportNotAborted(signal);
      // 窗口被遮挡时，Electron 可能每秒只回调一次。仅本轮后续 PNG 改为直接编码。
      if (checkDelay && nowExportMs() - start > 100) encodeDirectly = true;
      return blob;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      if (cancelMain === cancel) cancelMain = null;
    }
  }
  function encode(canvas, accept) {
    if (!asyncMode || typeof canvas.toBlob !== 'function' || typeof Blob === 'undefined' ||
        typeof Blob.prototype.arrayBuffer !== 'function') {
      accept(ciyuBase64ToBytes(canvas.toDataURL(mime, quality).split(',')[1] || ''));
      return;
    }
    const job = workers.length
      ? workers[nextWorker++ % workers.length].encode(canvas, mime, quality)
      : encodeOnMainThread(canvas);
    pending.push(job.then(async blob => {
      if (!blob) throw new Error('导出图片编码失败。');
      accept(keepBlob ? blob : new Uint8Array(await blob.arrayBuffer()));
    }).catch(err => { failure = err; }));
  }
  async function flush(morePages = false) {
    // 两个线程交替接收页面。复用线程前先等它上一次的任务，末页则全部等完。
    const keep = morePages && workers.length ? 1 : 0;
    if (pending.length > keep) await Promise.all(pending.splice(0, pending.length - keep));
    assertExportNotAborted(signal);
    if (failure) throw failure;
  }
  return { encode, flush, prepare, release };
}

function createA4PdfRenderer(records, options = {}) {
  if (typeof document === 'undefined') {
    throw new Error('当前环境不支持 Canvas 渲染 PDF 页面。');
  }
  const typo = normalizeStudyTypography(options.typography);
  const preset = STUDY_TYPOGRAPHY_PRESETS[typo.preset];
  const W = 1240;
  const H = 1754;
  const padX = 76;
  const padTop = 76;
  const padBottom = 76;
  const contentW = W - padX * 2;
  const scale = 1.65;
  const termPx = Math.round(typo.termSize * scale);
  const bodyPx = Math.round(typo.bodySize * scale);
  const metaPx = Math.max(18, Math.round((typo.bodySize - 2) * scale));
  const lh = Math.round(bodyPx * typo.lineHeight);
  const title = options.title || '词屿学习词表';
  const subtitle = options.subtitle || `${localDay()} · 共 ${records.length} 条 · ${preset.label}`;

  const pages = [];
  /** @type {HTMLCanvasElement} */
  let canvas = document.createElement('canvas');
  /** @type {CanvasRenderingContext2D} */
  let ctx = requireCanvas2d(canvas);
  let hasPage = false;
  let y = 0;

  const encoder = createPageEncoder('image/jpeg', options.asyncEncoding, options.signal);
  const savePage = () => {
    const page = { jpeg: new Uint8Array(0), widthPx: W, heightPx: H, pageW: 595.28, pageH: 841.89 };
    pages.push(page);
    encoder.encode(canvas, bytes => { page.jpeg = bytes; });
  };

  // 每页落盘后立即释放旧画布显存（width/height 置 0），任意时刻仅驻留 1 张画布（R12 / C10）
  const newPage = (isFirst) => {
    if (hasPage) {
      savePage();
      releaseCanvasMemory(canvas);
      canvas = document.createElement('canvas');
      ctx = requireCanvas2d(canvas);
    }
    hasPage = true;
    canvas.width = W;
    canvas.height = H;
    ctx.fillStyle = '#fbfbfd';
    ctx.fillRect(0, 0, W, H);
    y = padTop;

    if (isFirst) {
      ctx.fillStyle = '#111827';
      ctx.font = `700 42px ${preset.termFont}`;
      ctx.fillText(title, padX, y + 36);
      y += 52;
      ctx.fillStyle = '#6b7280';
      ctx.font = `400 21px ${preset.bodyFont}`;
      ctx.fillText(subtitle, padX, y + 20);
      y += 38;
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(padX, y, contentW, 2);
      y += 28;
    } else {
      ctx.fillStyle = '#9ca3af';
      ctx.font = `500 18px ${preset.bodyFont}`;
      ctx.fillText(`${title} · 第 ${pages.length + 1} 页`, padX, y + 14);
      y += 36;
    }
  };

  newPage(true);

  function* renderRecord(rec, idx) {
    const innerMaxW = contentW - 44;
    const headText = `${idx + 1}. ${rec.term}`;
    const pdfPh = docFormatPhonetic(rec.phonetic);
    let dateW = 0;
    if (rec.date) {
      ctx.font = `400 ${Math.max(16, metaPx - 2)}px ${preset.bodyFont}`;
      dateW = ctx.measureText(rec.date).width;
    }
    const headRightLimit = padX + contentW - 22 - (dateW > 0 ? dateW + 18 : 0);
    const headMaxW = Math.max(120, headRightLimit - (padX + 22));

    ctx.font = `700 ${termPx}px ${preset.termFont}`;
    const rawHeadW = ctx.measureText(headText).width;
    ctx.font = `400 ${metaPx}px ${preset.bodyFont}`;
    const rawPhW = pdfPh ? ctx.measureText(pdfPh).width : 0;
    ctx.font = `600 ${metaPx}px ${preset.bodyFont}`;
    const rawPosW = rec.partOfSpeech ? ctx.measureText(rec.partOfSpeech).width : 0;
    const singleLineInlineEnd = (padX + 22) + rawHeadW
      + (pdfPh ? 14 + rawPhW : 0)
      + (rec.partOfSpeech ? 12 + rawPosW : 0);
    const singleLineHeader = singleLineInlineEnd <= headRightLimit;

    ctx.font = `700 ${termPx}px ${preset.termFont}`;
    const headLines = singleLineHeader ? [headText] : canvasWrapLines(ctx, headText, headMaxW);
    const headLh = Math.round(termPx * 1.28);
    const headerMetaText = !singleLineHeader
      ? [pdfPh, rec.partOfSpeech].filter(Boolean).join('  ')
      : '';
    ctx.font = `400 ${metaPx}px ${preset.bodyFont}`;
    const headerMetaLines = headerMetaText ? canvasWrapLines(ctx, headerMetaText, innerMaxW) : [];
    const metaLh = metaPx + 10;

    ctx.font = `400 ${bodyPx}px ${preset.bodyFont}`;
    const meaningLines = rec.meaningZh ? canvasWrapLines(ctx, rec.meaningZh, innerMaxW) : [];
    ctx.font = `400 ${metaPx}px ${preset.bodyFont}`;
    const extraLines = [];
    if (rec.roots?.length) extraLines.push(...canvasWrapLines(ctx, `词根：${rec.roots.join('；')}`, innerMaxW));
    if (rec.derivatives?.length) extraLines.push(...canvasWrapLines(ctx, `派生：${rec.derivatives.join(' · ')}`, innerMaxW));
    if (rec.sourceSentence) extraLines.push(...canvasWrapLines(ctx, `例句：${rec.sourceSentence}`, innerMaxW));

    const headerBlockH = singleLineHeader
      ? termPx
      : termPx + Math.max(0, headLines.length - 1) * headLh
        + (headerMetaLines.length ? 8 + headerMetaLines.length * metaLh : 0);

    const buildBodyItems = () => {
      /** @type {Array<{ text: string, kind: 'meaning' | 'extra', height: number }>} */
      const items = [];
      for (const line of meaningLines) items.push({ text: line, kind: 'meaning', height: lh });
      for (const line of extraLines) items.push({ text: line, kind: 'extra', height: metaLh });
      return items;
    };

    const fullCardH = 32 + headerBlockH + 14 + meaningLines.length * lh
      + (extraLines.length ? 8 + extraLines.length * metaLh : 0) + 22;

    if (y + fullCardH <= H - padBottom || fullCardH <= H - padTop - padBottom - 40) {
      if (y + fullCardH > H - padBottom) {
        newPage(false);
        yield;
      }

      drawRoundedRect(ctx, padX, y, contentW, fullCardH, 16);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#e5e7eb';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      let cy = y + 26 + termPx * 0.85;
      if (singleLineHeader) {
        ctx.fillStyle = '#111827';
        ctx.font = `700 ${termPx}px ${preset.termFont}`;
        ctx.fillText(headText, padX + 22, cy);
        let hx = padX + 22 + rawHeadW + 14;
        if (pdfPh) {
          ctx.fillStyle = '#6b7280';
          ctx.font = `400 ${metaPx}px ${preset.bodyFont}`;
          ctx.fillText(pdfPh, hx, cy);
          hx += rawPhW + 12;
        }
        if (rec.partOfSpeech) {
          ctx.fillStyle = '#2563eb';
          ctx.font = `600 ${metaPx}px ${preset.bodyFont}`;
          ctx.fillText(rec.partOfSpeech, hx, cy);
        }
        if (rec.date) {
          ctx.fillStyle = '#9ca3af';
          ctx.font = `400 ${Math.max(16, metaPx - 2)}px ${preset.bodyFont}`;
          ctx.fillText(rec.date, padX + contentW - 22 - dateW, cy);
        }
      } else {
        if (rec.date) {
          ctx.fillStyle = '#9ca3af';
          ctx.font = `400 ${Math.max(16, metaPx - 2)}px ${preset.bodyFont}`;
          ctx.fillText(rec.date, padX + contentW - 22 - dateW, cy);
        }
        ctx.fillStyle = '#111827';
        ctx.font = `700 ${termPx}px ${preset.termFont}`;
        headLines.forEach((line, li) => {
          if (li > 0) cy += headLh;
          ctx.fillText(line, padX + 22, cy);
        });
        if (headerMetaLines.length) {
          cy += 8;
          ctx.fillStyle = '#6b7280';
          ctx.font = `400 ${metaPx}px ${preset.bodyFont}`;
          for (const mLine of headerMetaLines) {
            cy += metaLh;
            ctx.fillText(mLine, padX + 22, cy - 4);
          }
        }
      }

      cy += 18;
      ctx.fillStyle = '#1f2937';
      ctx.font = `400 ${bodyPx}px ${preset.bodyFont}`;
      for (const line of meaningLines) {
        cy += lh;
        ctx.fillText(line, padX + 22, cy - 6);
      }
      if (extraLines.length) {
        cy += 8;
        ctx.fillStyle = '#6b7280';
        ctx.font = `400 ${metaPx}px ${preset.bodyFont}`;
        for (const line of extraLines) {
          cy += metaLh;
          ctx.fillText(line, padX + 22, cy - 4);
        }
      }

      y += fullCardH + 16;
      return;
    }

    // 超长单卡自动分页续排，保证每一行都落在页内安全区
    const bodyItems = buildBodyItems();
    let cursor = 0;
    let partIdx = 0;
    while (cursor < bodyItems.length || partIdx === 0) {
      const isFirstPart = partIdx === 0;
      const partHeaderH = isFirstPart ? headerBlockH : termPx;
      const minNeed = 32 + partHeaderH + 14 + lh + 22;
      if (y + minNeed > H - padBottom) {
        newPage(false);
        yield;
      }
      const availForBody = Math.max(lh, (H - padBottom) - y - (32 + partHeaderH + 14 + 22));
      const slice = [];
      let usedBodyH = 0;
      while (cursor < bodyItems.length && (slice.length === 0 || usedBodyH + bodyItems[cursor].height <= availForBody)) {
        slice.push(bodyItems[cursor]);
        usedBodyH += bodyItems[cursor].height;
        cursor++;
      }
      const partH = 32 + partHeaderH + 14 + usedBodyH + 22;
      drawRoundedRect(ctx, padX, y, contentW, partH, 16);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#e5e7eb';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      let cy = y + 26 + termPx * 0.85;
      if (isFirstPart) {
        if (rec.date) {
          ctx.fillStyle = '#9ca3af';
          ctx.font = `400 ${Math.max(16, metaPx - 2)}px ${preset.bodyFont}`;
          ctx.fillText(rec.date, padX + contentW - 22 - dateW, cy);
        }
        ctx.fillStyle = '#111827';
        ctx.font = `700 ${termPx}px ${preset.termFont}`;
        headLines.forEach((line, li) => {
          if (li > 0) cy += headLh;
          ctx.fillText(line, padX + 22, cy);
        });
        if (headerMetaLines.length) {
          cy += 8;
          ctx.fillStyle = '#6b7280';
          ctx.font = `400 ${metaPx}px ${preset.bodyFont}`;
          for (const mLine of headerMetaLines) {
            cy += metaLh;
            ctx.fillText(mLine, padX + 22, cy - 4);
          }
        }
      } else {
        ctx.fillStyle = '#4b5563';
        ctx.font = `600 ${Math.max(20, termPx - 4)}px ${preset.termFont}`;
        const contTitle = canvasWrapLines(ctx, `${headText}（续 ${partIdx + 1}）`, innerMaxW)[0] || `${idx + 1}. （续）`;
        ctx.fillText(contTitle, padX + 22, cy);
      }

      cy += 18;
      for (const item of slice) {
        if (item.kind === 'meaning') {
          ctx.fillStyle = '#1f2937';
          ctx.font = `400 ${bodyPx}px ${preset.bodyFont}`;
          cy += lh;
          ctx.fillText(item.text, padX + 22, cy - 6);
        } else {
          ctx.fillStyle = '#6b7280';
          ctx.font = `400 ${metaPx}px ${preset.bodyFont}`;
          cy += metaLh;
          ctx.fillText(item.text, padX + 22, cy - 4);
        }
      }
      y += partH + 16;
      partIdx++;
    }
  }

  const finish = () => {
    if (hasPage) {
      savePage();
      hasPage = false;
    }
    return pages;
  };

  return {
    renderRecord, finish, prepare: encoder.prepare, flush: encoder.flush, getPageCount: () => pages.length,
    release: () => { encoder.release(); releaseCanvasMemory(canvas); },
  };
}

function renderA4PdfJpegPages(records, options = {}) {
  const renderer = createA4PdfRenderer(records, options);
  try {
    for (let i = 0; i < records.length; i++) {
      for (const _ of renderer.renderRecord(records[i], i)) { /* 同步编码已随换页完成 */ }
    }
    return renderer.finish();
  } finally {
    renderer.release();
  }
}

async function renderA4PdfJpegPagesAsync(records, options = {}) {
  const signal = options.signal || null;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const total = records.length;
  assertExportNotAborted(signal);
  const renderer = createA4PdfRenderer(records, { ...options, asyncEncoding: true });
  try {
    await renderer.prepare(total);
    assertExportNotAborted(signal);
    let lastPageCount = 0;
    let sliceStart = nowExportMs();
    for (let i = 0; i < total; i++) {
      // 单条超长释义也能跨很多页，每次换页都要限制待编码的快照数量。
      for (const _ of renderer.renderRecord(records[i], i)) await renderer.flush(true);
      const pageCount = renderer.getPageCount();
      if ((pageCount !== lastPageCount || nowExportMs() - sliceStart >= 8) && i + 1 < total) {
        lastPageCount = pageCount;
        assertExportNotAborted(signal);
        onProgress?.({ phase: 'pdf', current: i + 1, total, percent: Math.round(((i + 1) / Math.max(1, total)) * 95) });
        assertExportNotAborted(signal);
        await yieldExportFrame();
        assertExportNotAborted(signal);
        sliceStart = nowExportMs();
      }
    }
    assertExportNotAborted(signal);
    const out = renderer.finish();
    await renderer.flush();
    onProgress?.({ phase: 'pdf', current: total, total, percent: 100 });
    assertExportNotAborted(signal);
    return out;
  } finally {
    renderer.release();
  }
}

function createPptSlideRenderer(records, options = {}) {
  if (typeof document === 'undefined') {
    throw new Error('当前环境不支持 Canvas 渲染 PPT 幻灯片照片。');
  }
  const typo = normalizeStudyTypography(options.typography);
  const preset = STUDY_TYPOGRAPHY_PRESETS[typo.preset];
  const W = 1920;
  const H = 1080;
  const title = options.title || '词屿学习词卡';
  const subtitle = options.subtitle || `${localDay()} · 共 ${records.length} 词 · ${preset.label}`;
  const perSlide = 6; // 2 cols x 3 rows
  const totalContentSlides = Math.max(1, Math.ceil(records.length / perSlide));
  const pngs = [];

  const encoder = createPageEncoder('image/png', options.asyncEncoding, options.signal, options.keepBlob);

  const scale = 1.9;
  const termPx = Math.round(typo.termSize * scale);
  const bodyPx = Math.round(typo.bodySize * scale);
  const metaPx = Math.max(20, Math.round((typo.bodySize - 2) * scale));
  const lh = Math.round(bodyPx * typo.lineHeight);
  const cols = 2;
  const gapX = 36;
  const gapY = 28;
  const cardW = (W - 84 * 2 - gapX) / cols;
  const cardH = (H - 120 - 64 - gapY * 2) / 3;

  // 预测量画布与单页幻灯片画布分离；每页编码完成立即释放旧画布显存（width/height 置 0），任意时刻仅驻留 1 张画布（R12 / C10）
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = W;
  measureCanvas.height = H;
  const mCtx = requireCanvas2d(measureCanvas);
  let activeSlideCanvas = null;
  const openSlideCanvas = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    activeSlideCanvas = c;
    return { c, ctx: requireCanvas2d(c) };
  };
  const closeSlideCanvas = (c) => {
    const index = pngs.length;
    pngs.push(null);
    encoder.encode(c, bytes => { pngs[index] = bytes; });
    releaseCanvasMemory(c);
    if (activeSlideCanvas === c) activeSlideCanvas = null;
  };
  const cardInnerW = cardW - 84;
  const detailInnerW = W - 84 * 2 - 112;
  const detailMaxBodyLines = Math.max(4, Math.floor((H - 360) / lh));

  /** @type {Array<{ rec: any, idx: number, termLines: string[], metaLines: string[], mLines: string[], truncated: boolean, detailPageStart: number }>} */
  const cardPlans = [];
  /** @type {Array<{ rec: any, idx: number, part: number, totalParts: number, termLines: string[], metaLines: string[], bodyLines: Array<{ text: string, kind: 'meaning' | 'extra' }> }>} */
  const detailSlidePlans = [];

  const planRecord = (rec, idx) => {
    mCtx.font = `700 ${termPx}px ${preset.termFont}`;
    const termLines = canvasWrapLines(mCtx, rec.term || '', cardInnerW);
    const metaBits = [docFormatPhonetic(rec.phonetic), rec.partOfSpeech].filter(Boolean).join('  ');
    mCtx.font = `500 ${metaPx}px ${preset.bodyFont}`;
    const metaLines = metaBits ? canvasWrapLines(mCtx, metaBits, cardInnerW) : [];
    mCtx.font = `400 ${bodyPx}px ${preset.bodyFont}`;
    const allMeaningLines = canvasWrapLines(mCtx, rec.meaningZh || '', cardInnerW);

    const shownTermCount = Math.min(2, Math.max(1, termLines.length));
    const headerBottomOffset = 58 + (shownTermCount - 1) * Math.round(termPx * 1.16) + 36;
    const afterMetaOffset = headerBottomOffset + (metaLines.length ? metaPx + 14 : 0);
    const maxMeaningLinesInCard = Math.max(1, Math.floor((cardH - 44 - afterMetaOffset) / lh));
    const truncated = termLines.length > 2 || metaLines.length > 1 || allMeaningLines.length > maxMeaningLinesInCard;

    let detailPageStart = 0;
    if (truncated) {
      detailPageStart = 1 + totalContentSlides + detailSlidePlans.length + 1;
      mCtx.font = `700 ${Math.round(termPx * 1.05)}px ${preset.termFont}`;
      const fullTermLines = canvasWrapLines(mCtx, `${idx + 1}. ${rec.term || ''}`, detailInnerW);
      mCtx.font = `500 ${metaPx}px ${preset.bodyFont}`;
      const fullMetaLines = metaBits ? canvasWrapLines(mCtx, metaBits, detailInnerW) : [];
      mCtx.font = `400 ${bodyPx}px ${preset.bodyFont}`;
      const fullMeaningLines = canvasWrapLines(mCtx, rec.meaningZh || '', detailInnerW);
      /** @type {Array<{ text: string, kind: 'meaning' | 'extra' }>} */
      const fullBody = fullMeaningLines.map(text => ({ text, kind: 'meaning' }));
      mCtx.font = `400 ${metaPx}px ${preset.bodyFont}`;
      if (rec.roots?.length) {
        for (const l of canvasWrapLines(mCtx, `词根：${rec.roots.join('；')}`, detailInnerW)) {
          fullBody.push({ text: l, kind: 'extra' });
        }
      }
      if (rec.derivatives?.length) {
        for (const l of canvasWrapLines(mCtx, `派生：${rec.derivatives.join(' · ')}`, detailInnerW)) {
          fullBody.push({ text: l, kind: 'extra' });
        }
      }
      if (rec.sourceSentence) {
        for (const l of canvasWrapLines(mCtx, `例句：${rec.sourceSentence}`, detailInnerW)) {
          fullBody.push({ text: l, kind: 'extra' });
        }
      }
      const chunks = [];
      for (let i = 0; i < fullBody.length; i += detailMaxBodyLines) {
        chunks.push(fullBody.slice(i, i + detailMaxBodyLines));
      }
      if (!chunks.length) chunks.push([]);
      chunks.forEach((chunk, ci) => {
        detailSlidePlans.push({
          rec,
          idx,
          part: ci + 1,
          totalParts: chunks.length,
          termLines: fullTermLines,
          metaLines: fullMetaLines,
          bodyLines: chunk,
        });
      });
    }

    cardPlans.push({
      rec,
      idx,
      termLines,
      metaLines,
      mLines: truncated
        ? allMeaningLines.slice(0, Math.max(1, maxMeaningLinesInCard - 1))
        : allMeaningLines,
      truncated,
      detailPageStart,
    });
  };

  const getTotalSlides = () => 1 + totalContentSlides + detailSlidePlans.length;

  const renderCoverSlide = () => {
    releaseCanvasMemory(measureCanvas);
    const totalSlides = getTotalSlides();
    const { c, ctx } = openSlideCanvas();
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#f4f7fc');
    bg.addColorStop(1, '#e8eef9');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    drawRoundedRect(ctx, 140, 170, W - 280, H - 340, 44);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(37, 99, 235, 0.16)';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#2563eb';
    ctx.font = `700 32px ${preset.termFont}`;
    ctx.fillText('CIYU STUDY · 词屿', 230, 340);

    ctx.fillStyle = '#0f172a';
    ctx.font = `800 84px ${preset.termFont}`;
    ctx.fillText(title, 230, 480);

    ctx.fillStyle = '#475569';
    ctx.font = `400 36px ${preset.bodyFont}`;
    ctx.fillText(subtitle, 230, 580);

    ctx.fillStyle = '#94a3b8';
    ctx.font = `500 28px ${preset.bodyFont}`;
    ctx.fillText(`共 ${totalSlides} 页 · 16:9 高清记忆卡片`, 230, 770);
    closeSlideCanvas(c);
  };

  const renderContentSlide = (s) => {
    const totalSlides = getTotalSlides();
    const slice = cardPlans.slice(s * perSlide, (s + 1) * perSlide);
    const { c, ctx } = openSlideCanvas();
    ctx.fillStyle = '#f5f7fb';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#1e293b';
    ctx.font = `700 34px ${preset.termFont}`;
    ctx.fillText(title, 84, 78);
    ctx.fillStyle = '#64748b';
    ctx.font = `500 26px ${preset.bodyFont}`;
    const pageLabel = `${String(s + 2).padStart(2, '0')} / ${String(totalSlides).padStart(2, '0')}`;
    ctx.fillText(pageLabel, W - 84 - ctx.measureText(pageLabel).width, 78);

    slice.forEach((plan, i) => {
      const { rec, termLines, metaLines, mLines, truncated, detailPageStart } = plan;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = 84 + col * (cardW + gapX);
      const y = 118 + row * (cardH + gapY);

      drawRoundedRect(ctx, x, y, cardW, cardH, 24);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2;
      ctx.stroke();

      drawRoundedRect(ctx, x + 22, y + 28, 6, 36, 3);
      ctx.fillStyle = '#3b82f6';
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.font = `700 ${termPx}px ${preset.termFont}`;
      const visibleTermLines = termLines.slice(0, 2);
      const termStep = Math.round(termPx * 1.16);
      visibleTermLines.forEach((tl, ti) => {
        ctx.fillText(tl, x + 44, y + 58 + ti * termStep);
      });

      let subY = y + 96 + (visibleTermLines.length - 1) * termStep;
      if (metaLines.length) {
        ctx.fillStyle = '#3b82f6';
        ctx.font = `500 ${metaPx}px ${preset.bodyFont}`;
        ctx.fillText(metaLines[0], x + 44, subY);
        subY += metaPx + 14;
      }

      ctx.fillStyle = '#334155';
      ctx.font = `400 ${bodyPx}px ${preset.bodyFont}`;
      for (const line of mLines) {
        ctx.fillText(line, x + 44, subY + 8);
        subY += lh;
      }

      if (truncated) {
        ctx.fillStyle = '#2563eb';
        ctx.font = `500 ${Math.max(18, metaPx - 2)}px ${preset.bodyFont}`;
        ctx.fillText(`…（节选，全文见第 ${detailPageStart} 页）`, x + 44, y + cardH - 22);
      } else {
        const foot = rec.roots?.length
          ? `词根：${rec.roots.slice(0, 2).join('；')}`
          : rec.sourceSentence
          ? rec.sourceSentence
          : '';
        if (foot && subY < y + cardH - 18) {
          ctx.fillStyle = '#94a3b8';
          ctx.font = `400 ${Math.max(18, metaPx - 2)}px ${preset.bodyFont}`;
          const fLine = canvasWrapLines(ctx, foot, cardInnerW)[0] || '';
          ctx.fillText(fLine, x + 44, y + cardH - 22);
        }
      }
    });

    closeSlideCanvas(c);
  };

  const renderDetailSlide = (di) => {
    const plan = detailSlidePlans[di];
    const totalSlides = getTotalSlides();
    const slideNum = 1 + totalContentSlides + di + 1;
    const { c, ctx } = openSlideCanvas();
    ctx.fillStyle = '#f5f7fb';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#1e293b';
    ctx.font = `700 34px ${preset.termFont}`;
    const suffix = plan.totalParts > 1 ? ` · 全文详情（${plan.part}/${plan.totalParts}）` : ' · 全文详情';
    ctx.fillText(`${title}${suffix}`, 84, 78);
    ctx.fillStyle = '#64748b';
    ctx.font = `500 26px ${preset.bodyFont}`;
    const pageLabel = `${String(slideNum).padStart(2, '0')} / ${String(totalSlides).padStart(2, '0')}`;
    ctx.fillText(pageLabel, W - 84 - ctx.measureText(pageLabel).width, 78);

    const bx = 84;
    const by = 118;
    const bw = W - 168;
    const bh = H - 182;
    drawRoundedRect(ctx, bx, by, bw, bh, 28);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.stroke();

    let dy = by + 68;
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 ${Math.round(termPx * 1.05)}px ${preset.termFont}`;
    for (const tl of plan.termLines) {
      ctx.fillText(tl, bx + 56, dy);
      dy += Math.round(termPx * 1.24);
    }
    if (plan.metaLines.length) {
      ctx.fillStyle = '#3b82f6';
      ctx.font = `500 ${metaPx}px ${preset.bodyFont}`;
      for (const ml of plan.metaLines) {
        ctx.fillText(ml, bx + 56, dy);
        dy += metaPx + 14;
      }
    }
    dy += 14;
    for (const row of plan.bodyLines) {
      if (row.kind === 'meaning') {
        ctx.fillStyle = '#1e293b';
        ctx.font = `400 ${bodyPx}px ${preset.bodyFont}`;
        ctx.fillText(row.text, bx + 56, dy);
        dy += lh;
      } else {
        ctx.fillStyle = '#64748b';
        ctx.font = `400 ${metaPx}px ${preset.bodyFont}`;
        ctx.fillText(row.text, bx + 56, dy);
        dy += metaPx + 14;
      }
    }
    closeSlideCanvas(c);
  };

  return {
    planRecord,
    totalContentSlides,
    getDetailCount: () => detailSlidePlans.length,
    getTotalSlides,
    renderCoverSlide,
    renderContentSlide,
    renderDetailSlide,
    prepare: encoder.prepare,
    flush: encoder.flush,
    getPngs: () => pngs,
    release: () => {
      encoder.release();
      releaseCanvasMemory(measureCanvas);
      releaseCanvasMemory(activeSlideCanvas);
      activeSlideCanvas = null;
    },
  };
}

function renderPptSlidePngs(records, options = {}) {
  const renderer = createPptSlideRenderer(records, options);
  try {
    for (let i = 0; i < records.length; i++) renderer.planRecord(records[i], i);
    renderer.renderCoverSlide();
    for (let s = 0; s < renderer.totalContentSlides; s++) renderer.renderContentSlide(s);
    const detailCount = renderer.getDetailCount();
    for (let di = 0; di < detailCount; di++) renderer.renderDetailSlide(di);
    return renderer.getPngs();
  } finally {
    renderer.release();
  }
}

async function renderPptSlidePngsAsync(records, options = {}) {
  const signal = options.signal || null;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const totalRecs = records.length;
  assertExportNotAborted(signal);
  const renderer = createPptSlideRenderer(records, { ...options, asyncEncoding: true });
  try {
    await renderer.prepare(totalRecs);
    assertExportNotAborted(signal);
    let sliceStart = nowExportMs();
    for (let i = 0; i < totalRecs; i++) {
      renderer.planRecord(records[i], i);
      if (nowExportMs() - sliceStart >= 8 && i + 1 < totalRecs) {
        assertExportNotAborted(signal);
        onProgress?.({ phase: 'pptx-plan', current: i + 1, total: totalRecs, percent: Math.round(((i + 1) / Math.max(1, totalRecs)) * 20) });
        await yieldExportFrame();
        sliceStart = nowExportMs();
      }
    }
    assertExportNotAborted(signal);
    const totalSlides = renderer.getTotalSlides();
    renderer.renderCoverSlide();
    await renderer.flush(totalSlides > 1);
    let doneSlides = 1;
    const finishSlide = async () => {
      doneSlides++;
      const more = doneSlides < totalSlides;
      await renderer.flush(more);
      const percent = more ? Math.min(99, 20 + Math.round(doneSlides / totalSlides * 80)) : 100;
      onProgress?.({ phase: 'pptx', current: doneSlides, total: totalSlides, percent });
      assertExportNotAborted(signal);
      // 同步编码回退时也要定期把控制权交还给界面。
      if (nowExportMs() - sliceStart < 8) return;
      await yieldExportFrame();
      sliceStart = nowExportMs();
    };
    await yieldExportFrame();
    for (let s = 0; s < renderer.totalContentSlides; s++) {
      assertExportNotAborted(signal);
      renderer.renderContentSlide(s);
      await finishSlide();
    }
    const detailCount = renderer.getDetailCount();
    for (let di = 0; di < detailCount; di++) {
      assertExportNotAborted(signal);
      renderer.renderDetailSlide(di);
      await finishSlide();
    }
    assertExportNotAborted(signal);
    return renderer.getPngs();
  } finally {
    renderer.release();
  }
}

// ---------- 多格式文档解析器（Word .docx / PPT .pptx / PDF / 文本） ----------
function parseDocxFilesMap(files) {
  const docXml = files.get('word/document.xml');
  if (!docXml) throw new Error('未能从 Word 文档中读取正文（word/document.xml）。');
  const xml = ciyuUtf8Decoder.decode(ciyuToUint8Array(docXml));
  const paras = xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || [];
  const lines = [];
  for (const p of paras) {
    const runs = [...p.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map(m => xmlUnescape(m[1]));
    const line = runs.join('').replace(/\s+/gu, ' ').trim();
    if (line) lines.push(line);
  }
  return { text: lines.join('\n'), images: [] };
}

function parsePptxFilesMap(files) {
  const slideNames = [...files.keys()]
    .filter(name => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      return na - nb;
    });

  const lines = [];
  for (const name of slideNames) {
    const xml = ciyuUtf8Decoder.decode(ciyuToUint8Array(files.get(name)));
    const paras = xml.match(/<a:p\b[\s\S]*?<\/a:p>/g) || [];
    for (const p of paras) {
      const runs = [...p.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)].map(m => xmlUnescape(m[1]));
      const line = runs.join('').replace(/\s+/gu, ' ').trim();
      if (line) lines.push(line);
    }
  }

  const images = [...files.entries()]
    .filter(([name]) => /^ppt\/media\/.*\.(png|jpe?g|webp)$/i.test(name))
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([name, data]) => ({
      name: name.split('/').pop(),
      ext: (name.split('.').pop() || 'png').toLowerCase(),
      data,
    }));

  return { text: lines.join('\n'), images, slideCount: slideNames.length };
}

function extractTextFromDocxBytes(bytes) {
  return parseDocxFilesMap(ciyuZipExtract(bytes));
}

async function extractTextFromDocxBytesAsync(bytes) {
  return parseDocxFilesMap(await ciyuZipExtractAsync(bytes));
}

function extractFromPptxBytes(bytes) {
  return parsePptxFilesMap(ciyuZipExtract(bytes));
}

async function extractFromPptxBytesAsync(bytes) {
  return parsePptxFilesMap(await ciyuZipExtractAsync(bytes));
}

function parseImportedStudyLines(rawText, options = {}) {
  const preserveExactDuplicates = Boolean(options?.preserveExactDuplicates);
  const lines = String(rawText || '').split(/\r?\n/u).map(l => l.trim()).filter(Boolean);
  const results = [];
  const seenStructured = new Set();
  const seenFallbackTerms = new Set();

  const itemIdentityKey = (term, meaning) => {
    if (typeof duplicateKey === 'function') {
      return duplicateKey({ term, translation: meaning });
    }
    const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
    return JSON.stringify([norm(term), norm(meaning)]);
  };

  const pushItem = (term, meaning, phonetic = '', pos = '', isFallback = false) => {
    const cleanTerm = String(term || '').replace(/^\d+[.)、\s]+/u, '').replace(/^[-*•\s]+/u, '').trim();
    if (!cleanTerm || !/[A-Za-z]/u.test(cleanTerm) || cleanTerm.length > 60) return;
    if (/^(ciyu|导出时间|共\s*\d+|page\s*\d+|slide\s*\d+|第\s*\d+\s*页)/iu.test(cleanTerm)) return;
    const cleanMeaning = String(meaning || '').trim();
    const lowerTerm = cleanTerm.toLowerCase();
    if (isFallback) {
      if (seenFallbackTerms.has(lowerTerm)) return;
      seenFallbackTerms.add(lowerTerm);
    } else {
      seenFallbackTerms.add(lowerTerm);
      if (!preserveExactDuplicates) {
        const key = itemIdentityKey(cleanTerm, cleanMeaning);
        if (seenStructured.has(key)) return;
        seenStructured.add(key);
      }
    }
    results.push({
      term: cleanTerm,
      meaningZh: cleanMeaning,
      phonetic: String(phonetic || '').trim(),
      partOfSpeech: String(pos || '').trim(),
    });
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^(#|📅|词屿|导出时间|共\s*\d+|第\s*\d+\s*页|词根|派生|例句|来源)/u.test(line)) continue;

    // 1. "1. word  /phonetic/  [n.]" followed by Chinese line
    const numberedHead = line.match(/^(?:\d+[.)、]\s*)?([A-Za-z][A-Za-z\s'-]{0,42}?)(?:\s+(\/[^/]+\/|\[[^\]]+\]))?(?:\s+\[?((?:n|v|vt|vi|adj|adv|prep|conj|pron)\.?)\]?)?$/u);
    if (numberedHead && !/[\p{Script=Han}]/u.test(line)) {
      const nextLine = lines[i + 1] || '';
      if (nextLine && /[\p{Script=Han}]/u.test(nextLine) && !/^(词根|派生|例句|📅|\d+[.)、])/u.test(nextLine)) {
        pushItem(numberedHead[1], nextLine, numberedHead[2] || '', numberedHead[3] || '', false);
        i++;
        continue;
      }
      if (numberedHead[1].split(/\s+/).length <= 3) {
        pushItem(numberedHead[1], '', numberedHead[2] || '', numberedHead[3] || '', false);
        continue;
      }
    }

    // 2. "word  <tab/dash/colon>  meaning" or "word 中文释义"
    const paired = line.match(/^(?:\d+[.)、]\s*)?([A-Za-z][A-Za-z\s'-]{0,42}?)\s*(?:\t|\s+[-—–:：]\s+|\s+(?=[\p{Script=Han}]))\s*(.+)$/u);
    if (paired) {
      pushItem(paired[1], paired[2], '', '', false);
      continue;
    }

    // 3. Fallback: extract standalone English words
    const words = line.match(/\b[A-Za-z][A-Za-z'-]{2,32}\b/gu) || [];
    for (const w of words) {
      if (!OCR_STOP_WORDS.has(w.toLowerCase())) pushItem(w, '', '', '', true);
    }
  }
  return results;
}

// ---------- 插件级导出 / 导入控制器 ----------
// All open views of a vault share this queue. Keep the original rejection for
// the caller, but never let one failed batch poison the next one.
const exportQueues = new WeakMap();

async function withExportQueue(vault, signal, task) {
  const prior = exportQueues.get(vault) || Promise.resolve();
  let started = false;
  const operation = prior.then(() => {
    started = true;
    assertExportNotAborted(signal);
    return task();
  });
  const tail = operation.catch(() => {});
  exportQueues.set(vault, tail);
  void tail.then(() => {
    if (exportQueues.get(vault) === tail) exportQueues.delete(vault);
  });
  if (!signal) return operation;
  // Cancel a queued job immediately without letting later jobs bypass the head.
  // Once running, cancellation must wait for the batch to finish rollback.
  return new Promise((resolve, reject) => {
    const cancel = () => {
      if (!started) {
        const error = new Error('导出已取消。');
        error.name = 'AbortError';
        reject(error);
      }
    };
    signal.addEventListener('abort', cancel, { once: true });
    operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
  });
}

// Track only provisional creates. The final create is the commit point.
/** @typedef {{ expectedByteLength: number, digest?: Uint8Array, snapshot?: Uint8Array }} ExportProof */
/** @returns {Promise<ExportProof>} */
async function exportProof(ab) {
  const expectedByteLength = ab.byteLength;
  if (globalThis.crypto?.subtle?.digest) {
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', ab));
    if (digest.length !== 32) throw new Error('未能校验导出图片。');
    return { expectedByteLength, digest };
  }
  // Insecure WebViews and older hosts may lack WebCrypto. Preserve exact comparison.
  return { expectedByteLength, snapshot: new Uint8Array(ab.slice(0)) };
}

/** @param {ExportProof | string | null} expected */
function rememberExport(batch, file, path, expected = null) {
  batch.created.push({ file, path, expected, mtime: file?.stat?.mtime, size: file?.stat?.size });
}

async function trackExportCreate(batch, path, create) {
  try {
    return await create();
  } catch (err) {
    // The adapter may have persisted the data before rejecting. No proof of ownership.
    batch?.uncertain.add(path);
    throw err;
  }
}

async function verifyExportContent(vault, entry) {
  const { file, path, expected } = entry;
  if (expected === null) {
    // A stale index can hide a new child. Never rely on children alone.
    if (!Array.isArray(file.children) || file.children.length || !vault.adapter?.list) return false;
    const listing = await vault.adapter.list(path);
    return listing?.files?.length === 0 && listing?.folders?.length === 0;
  }
  if (typeof expected === 'string') {
    return (await vault.read(file)) === expected && (await vault.read(file)) === expected;
  }
  const bytes = (await vault.readBinary(file)).slice(0);
  if (bytes.byteLength !== expected.expectedByteLength) return false;
  const reference = expected.digest || expected.snapshot;
  const actual = expected.digest
    ? new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes))
    : new Uint8Array(bytes);
  if (!reference || actual.length !== reference.length) return false;
  for (let i = 0; i < actual.length; ++i) {
    if (actual[i] !== reference[i]) return false;
  }
  // A same-size edit can happen while digest() is pending. Re-read the current
  // contents and compare synchronously to the verified snapshot, one slide at a time.
  const latest = new Uint8Array(await vault.readBinary(file));
  const verified = new Uint8Array(bytes);
  if (latest.byteLength !== verified.byteLength) return false;
  for (let i = 0; i < latest.length; ++i) {
    if (latest[i] !== verified[i]) return false;
  }
  return true;
}

async function rollbackExport(vault, batch, uncertain) {
  const retained = [];
  for (const entry of batch.created.reverse()) {
    const { file, path, mtime, size, expected } = entry;
    const unchanged = () => file && !batch.touched.has(path) && vault.getAbstractFileByPath(path) === file &&
      file.path === path && file.stat?.mtime === mtime && file.stat?.size === size && !file.children?.length;
    try {
      // Do not remove the album if any earlier cleanup is uncertain. Recheck
      // identity after the async read. Vault offers no atomic compare-and-delete.
      if (!(expected === null && (retained.length || uncertain.some(p => p.startsWith(path + '/')))) && unchanged() &&
          await verifyExportContent(vault, entry) && unchanged()) {
        await vault.delete(file, false);
        continue;
      }
    } catch (err) {
      ciyuDiagLog('export:rollback', err);
    }
    retained.push(path);
  }
  return retained;
}

/** @typedef {{created: any[], folders: Set<string>, uncertain: Set<string>, touched: Set<string>, signal: AbortSignal | null}} ExportBatch */
/** @param {ExportBatch | null} [batch] */
async function ensureVaultFolderPath(plugin, folderPath, batch = null) {
  const vault = plugin.app.vault;
  let acc = '';
  for (const part of normalizePath(folderPath).split('/').filter(Boolean)) {
    acc = acc ? acc + '/' + part : part;
    if (batch?.folders.has(acc)) continue;
    if (!(await vaultPathExists(plugin, acc))) {
      assertExportNotAborted(batch?.signal);
      await vault.createFolder(acc);
    }
    batch?.folders.add(acc);
  }
  return acc;
}

/** @param {ExportBatch | null} [batch] */
async function writeVaultBinaryFile(plugin, filePath, bytes, batch = null) {
  const norm = normalizePath(filePath);
  const folder = norm.split('/').slice(0, -1).join('/');
  if (folder) await ensureVaultFolderPath(plugin, folder, batch);
  const vault = plugin.app.vault;
  const ab = bytes instanceof ArrayBuffer ? bytes :
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  if (await vaultPathExists(plugin, norm)) throw new Error('导出路径已被占用，请重试。');
  assertExportNotAborted(batch?.signal);
  // Only legacy PPTX *imports* have an adapter-only path. Export batches
  // require Vault.createBinary and must never use an overwrite operation.
  if (typeof vault.createBinary === 'function') {
    const proof = batch && norm.endsWith('.png') ? await exportProof(ab) : null;
    assertExportNotAborted(batch?.signal);
    const file = await trackExportCreate(batch, norm, () => vault.createBinary(norm, ab));
    if (proof) rememberExport(batch, file, norm, proof);
  } else if (!batch && typeof vault.adapter?.writeBinary === 'function') {
    await vault.adapter.writeBinary(norm, ab);
  } else {
    throw new Error('当前环境缺少安全创建文件的能力，已停止写入。');
  }
  return norm;
}

async function collectStudyRecordsForScope(plugin, scope, signal) {
  if (scope === 'vocabulary') {
    return [...(plugin.cards || [])]
      .sort((a, b) => b.created - a.created)
      .map(card => ({
        term: card.term,
        phonetic: card.pronunciation || '',
        partOfSpeech: card.partOfSpeech || '',
        meaningZh: card.translation || '',
        roots: card.roots || [],
        derivatives: card.derivatives || [],
        sourceSentence: card.context || '',
        date: '',
      }));
  }
  const files = plugin.archiveFiles ? plugin.archiveFiles() : [];
  const records = [];
  const read = archiveReader(plugin.app);
  for (const file of files) {
    assertExportNotAborted(signal);
    let content;
    try { content = await read(file); } catch (err) {
      assertExportNotAborted(signal);
      ciyuDiagLog('archive:exportRead', err);
      throw new Error('归档读取失败，已停止导出。请检查同步后重试：' + file.path);
    }
    assertExportNotAborted(signal);
    const entries = archiveEntries(content, file.path);
    for (const e of entries) {
      records.push({
        term: e.term,
        phonetic: e.details?.pronunciation || '',
        partOfSpeech: e.details?.partOfSpeech || '',
        meaningZh: e.meaningZh || '',
        roots: e.roots || [],
        derivatives: e.derivatives || [],
        sourceSentence: e.details?.context || '',
        date: file.basename,
      });
    }
  }
  return records;
}

async function vaultPathExists(plugin, targetPath) {
  const norm = normalizePath(targetPath);
  if (plugin?.app?.vault?.getAbstractFileByPath?.(norm)) return true;
  const adapter = plugin.app.vault.adapter;
  if (typeof adapter?.exists !== 'function') throw new Error('无法确认导出路径是否可用，已停止写入。');
  const exists = await adapter.exists(norm);
  if (typeof exists !== 'boolean') throw new Error('导出路径检查结果异常，已停止写入。');
  return exists;
}

async function resolveUniqueVaultExportPath(plugin, baseNoExt, ext = '') {
  const first = normalizePath(`${baseNoExt}${ext}`);
  if (!(await vaultPathExists(plugin, first))) return first;
  for (let i = 2; i < 1000; i++) {
    const candidate = normalizePath(`${baseNoExt}-${i}${ext}`);
    if (!(await vaultPathExists(plugin, candidate))) return candidate;
  }
  throw new Error('同名导出文件过多，请先整理导出目录。');
}

async function resolveUniquePptBatchPaths(plugin, baseDir, scopeLabel, day, includePptx) {
  for (let i = 1; i < 1000; i++) {
    const suffix = i === 1 ? '' : `-${i}`;
    const photoFolder = normalizePath(`${baseDir}/词屿-${scopeLabel}-PPT照片-${day}${suffix}`);
    const pptxPath = normalizePath(`${baseDir}/词屿-${scopeLabel}-${day}${suffix}.pptx`);
    const folderTaken = await vaultPathExists(plugin, photoFolder);
    const pptxTaken = includePptx ? await vaultPathExists(plugin, pptxPath) : false;
    if (!folderTaken && !pptxTaken) {
      return { photoFolder, pptxPath };
    }
  }
  throw new Error('同名相册过多，请先整理导出目录。');
}

/** @param {any} plugin
 * @param {{scope?: string, format?: string, signal?: AbortSignal | null, onProgress?: Function | null}} options */
async function exportStudyDocument(plugin, { scope = 'vocabulary', format = 'pdf', signal = null, onProgress = null }) {
  const lifecycle = plugin.lifecycle?.signal;
  if (!lifecycle || !signal || signal === lifecycle) {
    return startStudyExport(plugin, scope, format, signal || lifecycle, onProgress);
  }
  assertExportNotAborted(lifecycle);
  assertExportNotAborted(signal);
  // AbortSignal.any is unavailable on some supported WebKit versions.
  const combined = new AbortController();
  const cancel = () => combined.abort();
  lifecycle.addEventListener('abort', cancel, { once: true });
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await startStudyExport(plugin, scope, format, combined.signal, onProgress);
  } finally {
    lifecycle.removeEventListener('abort', cancel);
    signal.removeEventListener('abort', cancel);
  }
}

async function startStudyExport(plugin, scope, format, signal, onProgress) {
  assertExportNotAborted(signal);
  const records = await collectStudyRecordsForScope(plugin, scope, signal);
  assertExportNotAborted(signal);
  if (!records.length) {
    throw new Error(scope === 'vocabulary' ? '生词本暂无词条可导出。' : '每日归档暂无记录可导出。');
  }
  const vault = plugin.app.vault;
  if (typeof vault.createBinary !== 'function') throw new Error('当前环境缺少安全创建文件的能力，已停止写入。');
  return withExportQueue(vault, signal, async () => {
    const batch = { created: [], folders: new Set(), uncertain: new Set(), touched: new Set(), signal };
    const refs = [];
    const mark = (file, oldPath) => {
      if (file?.path) batch.touched.add(file.path);
      if (typeof oldPath === 'string') batch.touched.add(oldPath);
    };
    try {
      if (typeof vault.on === 'function' && typeof vault.offref === 'function') {
        for (const event of ['modify', 'rename', 'delete']) refs.push(vault.on(event, mark));
      }
      assertExportNotAborted(signal);
      return await runStudyExport(plugin, records, scope, format, batch, onProgress);
    } catch (err) {
      // Check uncertain writes before directory cleanup too. Even a stale directory
      // listing must not authorize deletion of a possibly committed child.
      const uncertain = [];
      for (const path of batch.uncertain) {
        try {
          if (!(await vaultPathExists(plugin, path))) continue;
        } catch { /* unknown: preserve the path and warn */ }
        uncertain.push(path);
      }
      const retained = [...new Set([...uncertain, ...await rollbackExport(vault, batch, uncertain)])];
      if (retained.length) {
        const message = err?.name === 'AbortError' ? '已停止导出。' : (err?.message || '导出失败。');
        const summary = retained.slice(0, 3).join('、') + (retained.length > 3 ? ' 等' : '');
        const failure = Object.assign(new Error(message + ' 部分文件未能确认清理，请检查：' + summary), {
          name: err?.name || 'Error', retainedPaths: retained, cause: err,
        });
        throw failure;
      }
      throw err;
    } finally {
      for (const ref of refs) {
        try { vault.offref(ref); } catch (err) { ciyuDiagLog('export:offref', err); }
      }
    }
  });
}

async function runStudyExport(plugin, records, scope, format, batch, onProgress) {
  const vault = plugin.app.vault;
  const { signal } = batch;
  const typo = normalizeStudyTypography(plugin.settings?.studyTypography);
  const scopeLabel = scope === 'vocabulary' ? '生词本' : '每日归档';
  const day = localDay();
  const baseDir = '词屿/导出';
  const title = `词屿 · ${scopeLabel}`;

  if (format === 'docx') {
    const buf = await buildStudyDocxAsync(records, { title, typography: typo, signal, onProgress });
    assertExportNotAborted(signal);
    const targetPath = await resolveUniqueVaultExportPath(plugin, `${baseDir}/词屿-${scopeLabel}-${day}`, '.docx');
    const outPath = await writeVaultBinaryFile(plugin, targetPath, buf, batch);
    return { path: outPath, count: records.length, format };
  }

  if (format === 'pdf') {
    const pages = await renderA4PdfJpegPagesAsync(records, { title, typography: typo, signal, onProgress });
    assertExportNotAborted(signal);
    const pageCount = pages.length;
    const pdfBuf = await buildPdfFromJpegPagesAsync(pages, signal);
    pages.length = 0;
    assertExportNotAborted(signal);
    const targetPath = await resolveUniqueVaultExportPath(plugin, `${baseDir}/词屿-${scopeLabel}-${day}`, '.pdf');
    const outPath = await writeVaultBinaryFile(plugin, targetPath, pdfBuf, batch);
    return { path: outPath, count: records.length, pages: pageCount, format };
  }

  if (format === 'ppt-images' || format === 'pptx') {
    const keepBlob = typeof Blob === 'function' && typeof Blob.prototype.arrayBuffer === 'function';
    const slidePngs = await renderPptSlidePngsAsync(records, { title, typography: typo, signal, onProgress, keepBlob });
    assertExportNotAborted(signal);
    // On Blob-capable hosts avoid reserving one contiguous archive until the
    // album commits. Cancelling mid-album never needs the full PPTX buffer.
    const deferredZip = keepBlob && typeof slidePngs[0]?.arrayBuffer === 'function';
    const pptxBuf = format === 'pptx'
      ? await ciyuZipCreateAsync(buildPptxEntries(slidePngs), signal, deferredZip)
      : null;
    assertExportNotAborted(signal);
    const { photoFolder, pptxPath: targetPptxPath } = await resolveUniquePptBatchPaths(
      plugin,
      baseDir,
      scopeLabel,
      day,
      format === 'pptx'
    );
    assertExportNotAborted(signal);
    await ensureVaultFolderPath(plugin, baseDir, batch);
    if (await vaultPathExists(plugin, photoFolder)) throw new Error('导出相册路径已被占用，请重试。');
    assertExportNotAborted(signal);
    rememberExport(batch, await trackExportCreate(batch, photoFolder, () => vault.createFolder(photoFolder)), photoFolder);
    batch.folders.add(photoFolder);
    const savedPhotos = [];
    for (let i = 0; i < slidePngs.length; i++) {
      assertExportNotAborted(signal);
      const name = `slide-${String(i + 1).padStart(2, '0')}.png`;
      const image = slidePngs[i];
      const bytes = typeof image?.arrayBuffer === 'function' ? new Uint8Array(await image.arrayBuffer()) : image;
      assertExportNotAborted(signal);
      const p = await writeVaultBinaryFile(plugin, `${photoFolder}/${name}`, bytes, batch);
      slidePngs[i] = null; // release the slide once its rollback proof is recorded
      savedPhotos.push(p);
      if ((i + 1) % 8 === 0 && i + 1 < slidePngs.length) {
        await yieldExportFrame();
      }
    }
    const albumMd = [
      `# ${title} · PPT 记忆卡片照片（${day}）`,
      '',
      `> 共 ${records.length} 条记录，已生成 ${savedPhotos.length} 张 16:9 高清卡片照片。`,
      '',
      ...savedPhotos.map((p, idx) => `## 第 ${idx + 1} 页\n\n![[${p}]]\n`),
    ].join('\n');
    const albumPath = normalizePath(`${photoFolder}/PPT照片相册.md`);
    if (await vaultPathExists(plugin, albumPath)) throw new Error('相册索引已存在，请重试。');
    assertExportNotAborted(signal);
    const album = await trackExportCreate(batch, albumPath, () => vault.create(albumPath, albumMd));
    if (pptxBuf) rememberExport(batch, album, albumPath, albumMd);
    slidePngs.length = 0;
    // The last create is the commit point. Never report a completed write as cancelled.
    assertExportNotAborted(pptxBuf ? signal : null);
    const archive = pptxBuf && 'arrayBuffer' in pptxBuf
      ? new Uint8Array(await pptxBuf.arrayBuffer()) : pptxBuf;
    const pptxPath = archive ? await writeVaultBinaryFile(plugin, targetPptxPath, archive, batch) : '';
    return {
      path: pptxPath || albumPath,
      photoFolder,
      photoCount: savedPhotos.length,
      count: records.length,
      format,
    };
  }

  throw new Error(`不支持的导出格式：${format}`);
}

async function extractPdfStudyText(bytes) {
  if (typeof readPdfExam !== 'function') {
    throw new Error('当前环境缺少 PDF 文本解析能力，请转为 Word / TXT 后导入。');
  }
  let pages;
  try {
    pages = await readPdfExam(bytes, () => {});
  } catch (err) {
    const detail = err instanceof Error && err.message ? `（${err.message}）` : '';
    throw new Error(`PDF 文件读取失败，请确认文件未损坏或未加密${detail}。`);
  }
  const text = Array.isArray(pages)
    ? pages.map(p => String(p || '').replace(/\u0000/gu, '').trim()).filter(Boolean).join('\n')
    : String(pages || '').trim();
  if (text.length < 20 || !/[A-Za-z]/u.test(text)) {
    throw new Error('该 PDF 暂未提取到可选中文字层（可能为扫描图片版），建议转为 Word / PPT / TXT 后再导入。');
  }
  return text;
}

async function extractImageOcrStudyText(plugin, imageBytes) {
  if (!detectPlatform().isMacDesktop || typeof recognizeImageBytes !== 'function') {
    return { available: false, text: '' };
  }
  /** @type {any} */
  const res = await recognizeImageBytes(plugin, imageBytes);
  if (typeof res === 'string') return { available: true, text: res.trim() };
  if (Array.isArray(res)) return { available: true, text: res.join('\n').trim() };
  if (res && typeof res === 'object') {
    if (typeof res.text === 'string' && res.text.trim()) return { available: true, text: res.text.trim() };
    if (Array.isArray(res.lines) && res.lines.length) return { available: true, text: res.lines.join('\n').trim() };
  }
  return { available: true, text: '' };
}

async function importStudyDocument(plugin, { scope = 'vocabulary', fileName = '', bytes }) {
  const rawBytes = examBytes(bytes);
  const lower = String(fileName || '').toLowerCase();
  let extractedText = '';
  let savedPptPhotos = [];
  let pptPhotoFolder = '';
  let ocrUnavailable = false;

  if (lower.endsWith('.docx')) {
    extractedText = (await extractTextFromDocxBytesAsync(rawBytes)).text;
  } else if (lower.endsWith('.pptx')) {
    const ppt = await extractFromPptxBytesAsync(rawBytes);
    extractedText = ppt.text;
    if (ppt.images.length > 0) {
      const stem = clean(fileName.replace(/\.pptx$/iu, ''), 60) || 'PPT';
      pptPhotoFolder = await resolveUniqueVaultExportPath(plugin, `词屿/导出/${stem}-PPT照片-${localDay()}`);
      for (let i = 0; i < ppt.images.length; i++) {
        const img = ppt.images[i];
        const out = await writeVaultBinaryFile(
          plugin,
          `${pptPhotoFolder}/slide-img-${String(i + 1).padStart(2, '0')}.${img.ext}`,
          img.data
        );
        savedPptPhotos.push(out);
      }
      // 若文字极少，在支持 macOS 原生 Vision OCR 的环境中对前 12 张 PPT 图片自动识词
      if (extractedText.trim().length < 20) {
        if (!detectPlatform().isMacDesktop || typeof recognizeImageBytes !== 'function') {
          ocrUnavailable = true;
        } else {
          const ocrChunks = [];
          for (const img of ppt.images.slice(0, 12)) {
            try {
              const ocr = await extractImageOcrStudyText(plugin, img.data);
              if (ocr.text) ocrChunks.push(ocr.text);
            } catch (err) {
              ciyuDiagLog('docExchange:pptOcr', err);
            }
          }
          if (ocrChunks.length) extractedText = ocrChunks.join('\n');
        }
      }
    }
  } else if (lower.endsWith('.pdf')) {
    extractedText = await extractPdfStudyText(rawBytes);
  } else {
    extractedText = new TextDecoder('utf-8').decode(rawBytes);
  }

  const parsed = parseImportedStudyLines(extractedText, { preserveExactDuplicates: true });
  if (!parsed.length && savedPptPhotos.length > 0) {
    return {
      imported: 0,
      skipped: 0,
      photoFolder: pptPhotoFolder,
      photoCount: savedPptPhotos.length,
      ocrUnavailable,
    };
  }
  if (!parsed.length) {
    throw new Error('未能从文档中识别出有效英文词条，请检查文件内容。');
  }

  let imported = 0;
  let skipped = 0;
  const existingKeys = new Set((plugin.cards || []).map(c => duplicateKey(c)));
  const vocabCandidates = [];

  for (const item of parsed) {
    let meaningZh = item.meaningZh;
    let phonetic = item.phonetic;
    let partOfSpeech = item.partOfSpeech;
    if (!meaningZh && plugin.dictionaries?.findAnyPack) {
      try {
        const hit = await plugin.dictionaries.findAnyPack(item.term, '');
        if (hit?.entry) {
          meaningZh = hit.entry.translation.split(/\r?\n/u).filter(Boolean).join('；');
          if (!phonetic) phonetic = hit.entry.pronunciation || '';
          if (!partOfSpeech) partOfSpeech = hit.entry.partOfSpeech || '';
        }
      } catch {}
    }

    const candidate = entryFields({
      term: item.term,
      translation: meaningZh || '（待补充释义）',
      pronunciation: phonetic,
      partOfSpeech,
    });

    if (scope === 'vocabulary') {
      const key = duplicateKey(candidate);
      if (existingKeys.has(key)) {
        skipped++;
        continue;
      }
      existingKeys.add(key);
      vocabCandidates.push({ entry: candidate, source: '' });
    } else {
      if (typeof plugin.archiveEntry === 'function') {
        await plugin.archiveEntry(candidate, '');
      } else {
        await plugin.archive(candidate, '');
      }
      imported++;
    }
  }

  // P2-09: 解析与词典补全完成后按可控批次入库（默认 200 条/批），复用 addCardsBatch 的去重与跨端冲突合并
  if (scope === 'vocabulary' && vocabCandidates.length > 0) {
    if (typeof plugin.addCardsBatch === 'function') {
      const BATCH_SIZE = 200;
      for (let i = 0; i < vocabCandidates.length; i += BATCH_SIZE) {
        const chunk = vocabCandidates.slice(i, i + BATCH_SIZE);
        const batchRes = await plugin.addCardsBatch(chunk);
        imported += Number(batchRes?.added ?? chunk.length);
        skipped += Number(batchRes?.skipped ?? 0);
      }
    } else {
      for (const item of vocabCandidates) {
        await plugin.addCard(item.entry, item.source);
        imported++;
      }
    }
  }

  return {
    imported,
    skipped,
    photoFolder: pptPhotoFolder,
    photoCount: savedPptPhotos.length,
    ocrUnavailable,
  };
}
