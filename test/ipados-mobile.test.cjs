const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const project = path.join(__dirname, '..');
const distDir = path.join(project, 'dist', 'ciyu-study');

test('iPadOS / Mobile zero-Node sandbox loads main.js and decompresses real gzip dictionary via Web Streams', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(distDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.isDesktopOnly, false, 'manifest.json must allow Obsidian Mobile / iPadOS');

  const bundleCode = fs.readFileSync(path.join(distDir, 'main.js'), 'utf8');
  const commonGz = fs.readFileSync(path.join(distDir, 'dictionaries', 'common.json.gz'));

  // Simulate iPadOS WKWebView: no process, no Buffer, no Node built-in modules
  const obsidianStub = {
    Plugin: class Plugin {
      constructor(app, m) { this.app = app; this.manifest = m; }
    },
    ItemView: class ItemView {},
    Modal: class Modal {},
    Notice: class Notice {},
    PluginSettingTab: class PluginSettingTab {},
    Setting: class Setting {},
    FuzzySuggestModal: class FuzzySuggestModal {},
    MarkdownView: class MarkdownView {},
    TFile: class TFile {},
    TFolder: class TFolder {},
    normalizePath: p => String(p || '').replace(/\\/g, '/').replace(/\/+/g, '/'),
    loadPdfJs: async () => null,
    addIcon: () => {},
    Platform: {
      isMobile: true,
      isIosApp: true,
      isAndroidApp: false,
      isDesktopApp: false,
      isMacOS: false,
      isWin: false,
    },
    requestUrl: async ({ url }) => {
      if (url.endsWith('/api/tags')) {
        return { status: 200, json: { models: [{ name: 'qwen2.5:1.5b', size: 986000000 }] } };
      }
      return { status: 404, json: {} };
    },
  };

  const sandboxRequire = mod => {
    if (mod === 'obsidian') return obsidianStub;
    throw new Error(`Node module "${mod}" is unavailable on iPadOS`);
  };

  const moduleObj = { exports: {} };
  const context = vm.createContext({
    module: moduleObj,
    exports: moduleObj.exports,
    require: sandboxRequire,
    console,
    setTimeout,
    clearTimeout,
    TextEncoder,
    TextDecoder,
    URL,
    Blob,
    Response,
    DecompressionStream,
    CompressionStream,
    Uint8Array,
    ArrayBuffer,
    AbortController,
    AbortSignal,
    crypto: globalThis.crypto,
    navigator: {
      userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 5,
    },
    window: {},
    document: {},
    process: undefined,
    Buffer: undefined,
  });
  context.globalThis = context;
  context.self = context;

  // Loading main.js in a zero-Node sandbox must NOT throw
  vm.runInContext(bundleCode, context, { filename: 'dist/ciyu-study/main.js' });
  assert.equal(typeof moduleObj.exports, 'function', 'Plugin default export class should load cleanly on iPadOS');

  // Verify Web Streams gzip decompression on the real bundled common.json.gz
  const decompressTestCode = `
    (async () => {
      const bytes = new Uint8Array(__gzBuf);
      const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      const parsed = JSON.parse(text);
      return Object.keys(parsed).length;
    })()
  `;
  context.__gzBuf = commonGz.buffer.slice(commonGz.byteOffset, commonGz.byteOffset + commonGz.byteLength);
  const wordCount = await vm.runInContext(decompressTestCode, context);
  assert.ok(wordCount > 20000, `Expected >20000 words from common.json.gz on iPadOS Web Streams, got ${wordCount}`);

  // Verify Web Streams gzip decompression on bundled pinyin-map.json.gz as well
  const pinyinGz = fs.readFileSync(path.join(distDir, 'dictionaries', 'pinyin-map.json.gz'));
  context.__gzBuf = pinyinGz.buffer.slice(pinyinGz.byteOffset, pinyinGz.byteOffset + pinyinGz.byteLength);
  const pinyinSyllables = await vm.runInContext(`
    (async () => {
      const bytes = new Uint8Array(__gzBuf);
      const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      const parsed = JSON.parse(text);
      return Object.keys(parsed.s || {}).length;
    })()
  `, context);
  assert.ok(pinyinSyllables > 350, `Expected >350 syllables in pinyin-map.json.gz on iPadOS Web Streams, got ${pinyinSyllables}`);

  // Verify Web Streams gzip decompression on bundled wordnet-core.json.gz as well
  const wordNetGz = fs.readFileSync(path.join(distDir, 'dictionaries', 'wordnet-core.json.gz'));
  context.__gzBuf = wordNetGz.buffer.slice(wordNetGz.byteOffset, wordNetGz.byteOffset + wordNetGz.byteLength);
  const wordNetCount = await vm.runInContext(`
    (async () => {
      const bytes = new Uint8Array(__gzBuf);
      const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      const parsed = JSON.parse(text);
      return Object.keys(parsed).length;
    })()
  `, context);
  assert.ok(wordNetCount > 4000, `Expected >4000 words in wordnet-core.json.gz on iPadOS Web Streams, got ${wordNetCount}`);
});

test('iPadOS / Mobile zero-Node sandbox exports DOCX, PPTX, and PDF without Buffer or zlib', () => {
  const docExchangeCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'doc-exchange.js'), 'utf8');
  const context = vm.createContext({
    TextEncoder,
    TextDecoder,
    atob,
    Uint8Array,
    DataView,
    ArrayBuffer,
    Map,
    Set,
    Math,
    Date,
    Number,
    String,
    Array,
    Object,
    JSON,
    Error,
    console,
    localDay: () => '2026-11-30',
    Buffer: undefined,
    process: undefined,
    require: undefined,
  });
  context.globalThis = context;
  vm.runInContext(docExchangeCode + '\n;globalThis.__docExchange = { buildStudyDocx, buildPptxFromSlidePngs, ciyuZipExtract, buildPdfFromJpegPages };', context, {
    filename: 'src/doc-exchange.js',
  });

  const { buildStudyDocx, buildPptxFromSlidePngs, ciyuZipExtract, buildPdfFromJpegPages } = context.__docExchange;
  const sampleRecords = [
    { term: 'serendipity', phonetic: '/ˌserənˈdɪpəti/', partOfSpeech: 'n.', meaningZh: '意外发现珍奇事物的本领', roots: ['serendip'], derivatives: ['serendipitous'], sourceSentence: 'Finding this book was pure serendipity.' },
  ];

  const docxBytes = buildStudyDocx(sampleRecords, { title: 'iPadOS Test' });
  assert.ok(docxBytes instanceof context.Uint8Array);
  assert.equal(docxBytes[0], 0x50); // 'P'
  assert.equal(docxBytes[1], 0x4b); // 'K'
  const docxFiles = ciyuZipExtract(docxBytes);
  assert.ok(docxFiles.has('word/document.xml'));

  const fakePng = new context.Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const pptxBytes = buildPptxFromSlidePngs([{ name: 'slide-01.png', png: fakePng, widthPx: 1920, heightPx: 1080 }]);
  assert.ok(pptxBytes instanceof context.Uint8Array);
  assert.equal(pptxBytes[0], 0x50);
  assert.equal(pptxBytes[1], 0x4b);
  const pptxFiles = ciyuZipExtract(pptxBytes);
  assert.ok(pptxFiles.has('ppt/slides/slide1.xml'));

  const fakeJpeg = new context.Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pdfBytes = buildPdfFromJpegPages([{ jpeg: fakeJpeg, widthPx: 100, heightPx: 100 }]);
  assert.ok(pdfBytes instanceof context.Uint8Array);
  const pdfHead = new TextDecoder('latin1').decode(pdfBytes.subarray(0, 8));
  assert.equal(pdfHead, '%PDF-1.4');
});
