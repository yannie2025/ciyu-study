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
    label: '记忆黄金（推荐）',
    desc: '高辨识英文词头 + 舒适中文行距，最适合扫读记忆与打印',
    termFont: '"SF Pro Display", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    bodyFont: '"SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
    docxFont: 'PingFang SC',
    termSize: 16,
    bodySize: 14,
    lineHeight: 1.65,
  },
  'apple-clean': {
    id: 'apple-clean',
    label: '极简现代',
    desc: '纯净无衬线紧凑排版，信息密度高',
    termFont: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    bodyFont: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    docxFont: 'Microsoft YaHei',
    termSize: 15,
    bodySize: 13.5,
    lineHeight: 1.55,
  },
  'book-serif': {
    id: 'book-serif',
    label: '纸质词典',
    desc: '经典书刊衬线字体，长句例句阅读更护眼',
    termFont: 'Georgia, "Times New Roman", "Songti SC", "SimSun", serif',
    bodyFont: '"Songti SC", "Noto Serif CJK SC", Georgia, "SimSun", serif',
    docxFont: 'Georgia',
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
  return `/${text}/`;
}

function buildStudyDocx(records, options = {}) {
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
  records.forEach((rec, idx) => {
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
  });

  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${bodyParts.join('')}` +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr>' +
    '</w:body></w:document>';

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

  return ciyuZipCreate([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'word/document.xml', data: documentXml },
  ]);
}

// ---------- 纯 JS PPTX 生成器（将高清 16:9 幻灯片 PNG 嵌入标准 PowerPoint .pptx） ----------
function buildPptxFromSlidePngs(slidePngs) {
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

  return ciyuZipCreate(entries);
}

// ---------- Canvas 高清排版渲染器（PDF A4 页面 & 16:9 PPT 幻灯片照片） ----------
function canvasWrapLines(ctx, text, maxWidth) {
  const lines = [];
  for (const rawPara of String(text || '').split(/\r?\n/u)) {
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

function renderA4PdfJpegPages(records, options = {}) {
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

  const newPage = (isFirst) => {
    if (hasPage) {
      const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      const b64 = dataUrl.split(',')[1] || '';
      pages.push({ jpeg: ciyuBase64ToBytes(b64), widthPx: W, heightPx: H, pageW: 595.28, pageH: 841.89 });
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

  records.forEach((rec, idx) => {
    ctx.font = `400 ${bodyPx}px ${preset.bodyFont}`;
    const meaningLines = rec.meaningZh ? canvasWrapLines(ctx, rec.meaningZh, contentW - 44) : [];
    ctx.font = `400 ${metaPx}px ${preset.bodyFont}`;
    const extraLines = [];
    if (rec.roots?.length) extraLines.push(...canvasWrapLines(ctx, `词根：${rec.roots.join('；')}`, contentW - 44));
    if (rec.derivatives?.length) extraLines.push(...canvasWrapLines(ctx, `派生：${rec.derivatives.join(' · ')}`, contentW - 44));
    if (rec.sourceSentence) extraLines.push(...canvasWrapLines(ctx, `例句：${rec.sourceSentence}`, contentW - 44));

    const cardH = 32 + termPx + 14 + meaningLines.length * lh + (extraLines.length ? 8 + extraLines.length * (metaPx + 10) : 0) + 22;
    if (y + cardH > H - padBottom) {
      newPage(false);
    }

    drawRoundedRect(ctx, padX, y, contentW, cardH, 16);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    let cy = y + 26 + termPx * 0.85;
    ctx.fillStyle = '#111827';
    ctx.font = `700 ${termPx}px ${preset.termFont}`;
    const headText = `${idx + 1}. ${rec.term}`;
    ctx.fillText(headText, padX + 22, cy);
    let hx = padX + 22 + ctx.measureText(headText).width + 14;

    const pdfPh = docFormatPhonetic(rec.phonetic);
    if (pdfPh) {
      ctx.fillStyle = '#6b7280';
      ctx.font = `400 ${metaPx}px ${preset.bodyFont}`;
      ctx.fillText(pdfPh, hx, cy);
      hx += ctx.measureText(pdfPh).width + 12;
    }
    if (rec.partOfSpeech) {
      ctx.fillStyle = '#2563eb';
      ctx.font = `600 ${metaPx}px ${preset.bodyFont}`;
      ctx.fillText(rec.partOfSpeech, hx, cy);
    }
    if (rec.date) {
      ctx.fillStyle = '#9ca3af';
      ctx.font = `400 ${Math.max(16, metaPx - 2)}px ${preset.bodyFont}`;
      const dw = ctx.measureText(rec.date).width;
      ctx.fillText(rec.date, padX + contentW - 22 - dw, cy);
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
        cy += metaPx + 10;
        ctx.fillText(line, padX + 22, cy - 4);
      }
    }

    y += cardH + 16;
  });

  if (hasPage) {
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    const b64 = dataUrl.split(',')[1] || '';
    pages.push({ jpeg: ciyuBase64ToBytes(b64), widthPx: W, heightPx: H, pageW: 595.28, pageH: 841.89 });
  }
  return pages;
}

function renderPptSlidePngs(records, options = {}) {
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
  const totalSlides = totalContentSlides + 1;
  const pngs = [];

  const toPngBuf = c => {
    const b64 = c.toDataURL('image/png').split(',')[1] || '';
    return ciyuBase64ToBytes(b64);
  };

  // Slide 1: Cover Slide
  {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = requireCanvas2d(c);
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
    pngs.push(toPngBuf(c));
  }

  // Content Slides (2 cols x 3 rows)
  const scale = 1.9;
  const termPx = Math.round(typo.termSize * scale);
  const bodyPx = Math.round(typo.bodySize * scale);
  const metaPx = Math.max(20, Math.round((typo.bodySize - 2) * scale));
  const lh = Math.round(bodyPx * typo.lineHeight);

  for (let s = 0; s < totalContentSlides; s++) {
    const slice = records.slice(s * perSlide, (s + 1) * perSlide);
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = requireCanvas2d(c);
    ctx.fillStyle = '#f5f7fb';
    ctx.fillRect(0, 0, W, H);

    // Header
    ctx.fillStyle = '#1e293b';
    ctx.font = `700 34px ${preset.termFont}`;
    ctx.fillText(title, 84, 78);
    ctx.fillStyle = '#64748b';
    ctx.font = `500 26px ${preset.bodyFont}`;
    const pageLabel = `${String(s + 2).padStart(2, '0')} / ${String(totalSlides).padStart(2, '0')}`;
    ctx.fillText(pageLabel, W - 84 - ctx.measureText(pageLabel).width, 78);

    const cols = 2;
    const gapX = 36;
    const gapY = 28;
    const cardW = (W - 84 * 2 - gapX) / cols;
    const cardH = (H - 120 - 64 - gapY * 2) / 3;

    slice.forEach((rec, i) => {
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

      // Left accent pill bar
      drawRoundedRect(ctx, x + 22, y + 28, 6, 36, 3);
      ctx.fillStyle = '#3b82f6';
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.font = `700 ${termPx}px ${preset.termFont}`;
      ctx.fillText(rec.term, x + 44, y + 58);

      let subY = y + 96;
      const metaBits = [docFormatPhonetic(rec.phonetic), rec.partOfSpeech].filter(Boolean).join('  ');
      if (metaBits) {
        ctx.fillStyle = '#3b82f6';
        ctx.font = `500 ${metaPx}px ${preset.bodyFont}`;
        ctx.fillText(metaBits, x + 44, subY);
        subY += metaPx + 14;
      }

      ctx.fillStyle = '#334155';
      ctx.font = `400 ${bodyPx}px ${preset.bodyFont}`;
      const mLines = canvasWrapLines(ctx, rec.meaningZh || '', cardW - 84).slice(0, 3);
      for (const line of mLines) {
        ctx.fillText(line, x + 44, subY + 8);
        subY += lh;
      }

      const foot = rec.roots?.length
        ? `词根：${rec.roots.slice(0, 2).join('；')}`
        : rec.sourceSentence
        ? rec.sourceSentence
        : '';
      if (foot && subY < y + cardH - 18) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = `400 ${Math.max(18, metaPx - 2)}px ${preset.bodyFont}`;
        const fLine = canvasWrapLines(ctx, foot, cardW - 84)[0] || '';
        ctx.fillText(fLine, x + 44, y + cardH - 22);
      }
    });

    pngs.push(toPngBuf(c));
  }

  return pngs;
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

function parseImportedStudyLines(rawText) {
  const lines = String(rawText || '').split(/\r?\n/u).map(l => l.trim()).filter(Boolean);
  const results = [];
  const seen = new Set();

  const pushItem = (term, meaning, phonetic = '', pos = '') => {
    const cleanTerm = String(term || '').replace(/^\d+[.)、\s]+/u, '').replace(/^[-*•\s]+/u, '').trim();
    if (!cleanTerm || !/[A-Za-z]/u.test(cleanTerm) || cleanTerm.length > 60) return;
    if (/^(ciyu|导出时间|共\s*\d+|page\s*\d+|slide\s*\d+|第\s*\d+\s*页)/iu.test(cleanTerm)) return;
    const key = cleanTerm.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      term: cleanTerm,
      meaningZh: String(meaning || '').trim(),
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
        pushItem(numberedHead[1], nextLine, numberedHead[2] || '', numberedHead[3] || '');
        i++;
        continue;
      }
      if (numberedHead[1].split(/\s+/).length <= 3) {
        pushItem(numberedHead[1], '', numberedHead[2] || '', numberedHead[3] || '');
        continue;
      }
    }

    // 2. "word  <tab/dash/colon>  meaning" or "word 中文释义"
    const paired = line.match(/^(?:\d+[.)、]\s*)?([A-Za-z][A-Za-z\s'-]{0,42}?)\s*(?:\t|\s+[-—–:：]\s+|\s+(?=[\p{Script=Han}]))\s*(.+)$/u);
    if (paired) {
      pushItem(paired[1], paired[2]);
      continue;
    }

    // 3. Fallback: extract standalone English words
    const words = line.match(/\b[A-Za-z][A-Za-z'-]{2,32}\b/gu) || [];
    for (const w of words) {
      if (!OCR_STOP_WORDS.has(w.toLowerCase())) pushItem(w, '');
    }
  }
  return results;
}

// ---------- 插件级导出 / 导入控制器 ----------
async function ensureVaultFolderPath(plugin, folderPath) {
  const parts = normalizePath(folderPath).split('/').filter(Boolean);
  let acc = '';
  for (const part of parts) {
    acc = acc ? `${acc}/${part}` : part;
    try {
      if (!plugin.app.vault.getAbstractFileByPath(acc)) {
        await plugin.app.vault.createFolder(acc);
      }
    } catch {}
  }
  return acc;
}

async function writeVaultBinaryFile(plugin, filePath, bytes) {
  const norm = normalizePath(filePath);
  const folder = norm.split('/').slice(0, -1).join('/');
  if (folder) await ensureVaultFolderPath(plugin, folder);
  const adapter = plugin.app.vault.adapter;
  const ab = bytes instanceof ArrayBuffer
    ? bytes
    : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  if (adapter?.writeBinary) {
    await adapter.writeBinary(norm, ab);
  } else {
    const existing = plugin.app.vault.getAbstractFileByPath(norm);
    if (existing) await plugin.app.vault.modifyBinary(existing, ab);
    else await plugin.app.vault.createBinary(norm, ab);
  }
  return norm;
}

async function collectStudyRecordsForScope(plugin, scope) {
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
  for (const file of files) {
    let content = '';
    try { content = await plugin.app.vault.cachedRead(file); } catch { continue; }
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

async function exportStudyDocument(plugin, { scope = 'vocabulary', format = 'pdf' }) {
  const records = await collectStudyRecordsForScope(plugin, scope);
  if (!records.length) {
    throw new Error(scope === 'vocabulary' ? '生词本暂无词条可导出。' : '每日归档暂无记录可导出。');
  }
  const typo = normalizeStudyTypography(plugin.settings?.studyTypography);
  const scopeLabel = scope === 'vocabulary' ? '生词本' : '每日归档';
  const day = localDay();
  const baseDir = '词屿/导出';
  const title = `词屿 · ${scopeLabel}`;

  if (format === 'docx') {
    const buf = buildStudyDocx(records, { title, typography: typo });
    const outPath = await writeVaultBinaryFile(plugin, `${baseDir}/词屿-${scopeLabel}-${day}.docx`, buf);
    return { path: outPath, count: records.length, format };
  }

  if (format === 'pdf') {
    const pages = renderA4PdfJpegPages(records, { title, typography: typo });
    const pdfBuf = buildPdfFromJpegPages(pages);
    const outPath = await writeVaultBinaryFile(plugin, `${baseDir}/词屿-${scopeLabel}-${day}.pdf`, pdfBuf);
    return { path: outPath, count: records.length, pages: pages.length, format };
  }

  if (format === 'ppt-images' || format === 'pptx') {
    const slidePngs = renderPptSlidePngs(records, { title, typography: typo });
    const photoFolder = `${baseDir}/词屿-${scopeLabel}-PPT照片-${day}`;
    const savedPhotos = [];
    for (let i = 0; i < slidePngs.length; i++) {
      const name = `slide-${String(i + 1).padStart(2, '0')}.png`;
      const p = await writeVaultBinaryFile(plugin, `${photoFolder}/${name}`, slidePngs[i]);
      savedPhotos.push(p);
    }
    const albumMd = [
      `# ${title} · PPT 记忆卡片照片（${day}）`,
      '',
      `> 共 ${records.length} 条记录，已生成 ${savedPhotos.length} 张 16:9 高清卡片照片。`,
      '',
      ...savedPhotos.map((p, idx) => `## 第 ${idx + 1} 页\n\n![[${p}]]\n`),
    ].join('\n');
    const albumPath = normalizePath(`${photoFolder}/PPT照片相册.md`);
    const existingAlbum = plugin.app.vault.getAbstractFileByPath(albumPath);
    if (existingAlbum) await plugin.app.vault.modify(existingAlbum, albumMd);
    else await plugin.app.vault.create(albumPath, albumMd);

    let pptxPath = '';
    if (format === 'pptx') {
      const pptxBuf = buildPptxFromSlidePngs(slidePngs);
      pptxPath = await writeVaultBinaryFile(plugin, `${baseDir}/词屿-${scopeLabel}-${day}.pptx`, pptxBuf);
    }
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

async function importStudyDocument(plugin, { scope = 'vocabulary', fileName = '', bytes }) {
  const rawBytes = examBytes(bytes);
  const lower = String(fileName || '').toLowerCase();
  let extractedText = '';
  let savedPptPhotos = [];
  let pptPhotoFolder = '';

  if (lower.endsWith('.docx')) {
    extractedText = (await extractTextFromDocxBytesAsync(rawBytes)).text;
  } else if (lower.endsWith('.pptx')) {
    const ppt = await extractFromPptxBytesAsync(rawBytes);
    extractedText = ppt.text;
    if (ppt.images.length > 0) {
      const stem = clean(fileName.replace(/\.pptx$/iu, ''), 60) || 'PPT';
      pptPhotoFolder = `词屿/导出/${stem}-PPT照片-${localDay()}`;
      for (let i = 0; i < ppt.images.length; i++) {
        const img = ppt.images[i];
        const out = await writeVaultBinaryFile(
          plugin,
          `${pptPhotoFolder}/slide-img-${String(i + 1).padStart(2, '0')}.${img.ext}`,
          img.data
        );
        savedPptPhotos.push(out);
      }
      // 若文字极少且在 macOS，可对前 12 张 PPT 图片自动 OCR 识词
      if (extractedText.trim().length < 20 && detectPlatform().isMacDesktop && typeof ocrImageBytes === 'function') {
        const ocrChunks = [];
        for (const img of ppt.images.slice(0, 12)) {
          try {
            const lines = await ocrImageBytes(plugin, img.data);
            if (Array.isArray(lines) && lines.length) ocrChunks.push(lines.join('\n'));
            else if (typeof lines === 'string' && lines.trim()) ocrChunks.push(lines);
          } catch {}
        }
        if (ocrChunks.length) extractedText = ocrChunks.join('\n');
      }
    }
  } else if (lower.endsWith('.pdf')) {
    try {
      const rawPdfText = await pdfText(rawBytes);
      extractedText = typeof rawPdfText === 'string' ? rawPdfText : '';
    } catch {
      extractedText = '';
    }
    if (extractedText.trim().length < 20 && detectPlatform().isMacDesktop && typeof ocrImageBytes === 'function') {
      throw new Error('该 PDF 暂未提取到可选中文字层，建议转为 Word / PPT / TXT 后再导入。');
    }
  } else {
    extractedText = new TextDecoder('utf-8').decode(rawBytes);
  }

  const parsed = parseImportedStudyLines(extractedText);
  if (!parsed.length && savedPptPhotos.length > 0) {
    return {
      imported: 0,
      skipped: 0,
      photoFolder: pptPhotoFolder,
      photoCount: savedPptPhotos.length,
    };
  }
  if (!parsed.length) {
    throw new Error('未能从文档中识别出有效英文词条，请检查文件内容。');
  }

  let imported = 0;
  let skipped = 0;
  const existingTerms = new Set((plugin.cards || []).map(c => String(c.term || '').toLowerCase()));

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

    if (scope === 'vocabulary') {
      const key = item.term.toLowerCase();
      if (existingTerms.has(key)) {
        skipped++;
        continue;
      }
      existingTerms.add(key);
      await plugin.addCard(
        entryFields({
          term: item.term,
          translation: meaningZh || '（待补充释义）',
          pronunciation: phonetic,
          partOfSpeech,
        }),
        ''
      );
      imported++;
    } else {
      await plugin.archiveEntry(
        entryFields({
          term: item.term,
          translation: meaningZh || '（待补充释义）',
          pronunciation: phonetic,
          partOfSpeech,
        }),
        ''
      );
      imported++;
    }
  }

  return {
    imported,
    skipped,
    photoFolder: pptPhotoFolder,
    photoCount: savedPptPhotos.length,
  };
}
