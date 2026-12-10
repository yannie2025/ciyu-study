const assert = require('node:assert/strict');
const http = require('node:http');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { test } = require('node:test');

class TFile {
  constructor(path) {
    this.path = path;
    this.name = path.split('/').pop();
    this.basename = this.name.replace(/\.md$/, '');
    this.extension = 'md';
  }
}
class TFolder {
  constructor(path) {
    this.path = path;
    this.children = [];
  }
}

function loadPlugin(nativeOpen, platform = process.platform, options = {}) {
  const file = path.join(__dirname, '../dist/ciyu-study/main.js');
  const source = readFileSync(file, 'utf8');
  const obsidian = {
    Plugin: class {}, ItemView: class {}, Modal: class {}, PluginSettingTab: class {},
    FuzzySuggestModal: class {}, Notice: class {}, TFile, TFolder,
    normalizePath: path => path, ...options,
  };
  const localRequire = createRequire(file);
  const requireMock = name => {
    if (name === 'obsidian') return obsidian;
    if (name === 'child_process' && nativeOpen) return { execFile: nativeOpen };
    return localRequire(name);
  };
  const module = { exports: {} };
  return new Function('require', 'module', 'process', source + `
    return { Plugin: module.exports, CiyuUI, entryFields, localDay, scheduleReview, clozeSentence, cardMemoryMetrics, resolveExamMaxIntervalDays, fsrsForgettingCurve, isSentenceQuery, isChineseLookupQuery, segmentPinyinSyllables, formatPinyinDisplay,
      rankSensesByContext, analyzeSentenceBreakdownOffline, gradeExamWritingOffline, computeWeeklyInsightReport, sanitizeTranslationOutput, isValidTranslationOutput,
      markdownEntry, mergeMarkdownWordEntry, parseVocabImportText, extractMarkdownVocabEntries, speechAudioCandidates, ankiTsv, initialData, modelInventory, pullModel, translateWithModel, LookupSession, ModelSettings, IpadPencilController, ciyuDiagLog, getCiyuDiagnostics, localPort, archiveEntries, displayWord, Dictionaries, discoverLocalModels, nativeQuery, examDestination, importExam, downloadExam, examMarkdown, Cet6StudyController, parseTranscriptMarkdownIntoSegments, normalizeStudyTypography, buildStudyDocx, extractTextFromDocxBytes, extractTextFromDocxBytesAsync, buildPptxFromSlidePngs, extractFromPptxBytes, extractFromPptxBytesAsync, buildPdfFromJpegPages, parseImportedStudyLines, exportStudyDocument, importStudyDocument };
  `)(requireMock, module, { platform });
}

const runtime = loadPlugin();
const word = runtime.entryFields({
  term: 'curiosity', translation: '好奇心', partOfSpeech: '名词',
  derivatives: ['curious — 好奇的'], phrases: ['out of curiosity'], roots: ['curios-'],
  context: 'Her curiosity led to a discovery.',
  examples: ['Curiosity led her to ask. — 好奇心促使她提问。'],
});

async function memoryVault() {
  let saved;
  let failWrite = false;
  let opened;
  const files = new Map();
  const contents = new Map();
  const leaves = [];
  const app = {
    workspace: {
      getLeavesOfType: type => type === 'markdown' ? leaves : [],
      getLeaf: () => ({ openFile: async file => { opened = file; } }),
    },
    vault: {
      getAbstractFileByPath: path => files.get(path),
      createFolder: async path => {
        if (files.has(path)) throw new Error('already exists');
        files.set(path, new TFolder(path));
      },
      create: async (path, value) => {
        if (files.has(path)) throw new Error('already exists');
        const file = new TFile(path);
        files.set(path, file);
        contents.set(path, value);
        files.get(path.split('/').slice(0, -1).join('/'))?.children.push(file);
        return file;
      },
      process: async (file, callback) => {
        const value = callback(contents.get(file.path));
        contents.set(file.path, value);
      },
      read: async file => contents.get(file.path),
      rename: async (file, to) => {
        if (files.has(to)) throw new Error('already exists');
        const from = file.path;
        const body = contents.get(from);
        const parent = path => files.get(path.split('/').slice(0, -1).join('/'));
        parent(from)?.children.splice(parent(from).children.indexOf(file), 1);
        Object.assign(file, new TFile(to));
        parent(to)?.children.push(file);
        files.delete(from);
        contents.delete(from);
        files.set(to, file);
        contents.set(to, body);
      },
      delete: async file => {
        const parent = files.get(file.path.split('/').slice(0, -1).join('/'));
        parent?.children.splice(parent.children.indexOf(file), 1);
        files.delete(file.path);
        contents.delete(file.path);
      },
      adapter: {
        read: async p => readFileSync(p, 'utf8'),
        readBinary: async p => {
          const buf = readFileSync(p);
          return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        },
        write: async (p, value) => { contents.set(p, value); },
        writeBinary: async (p, value) => { contents.set(p, value); },
      },
    },
    fileManager: { generateMarkdownLink: file => `[[${file.basename}]]` },
  };
  function instance() {
    const plugin = new runtime.Plugin();
    plugin.app = app;
    plugin.manifest = { dir: path.join(__dirname, '../dist/ciyu-study') };
    plugin.data = runtime.initialData(saved);
    plugin.pending = Promise.resolve();
    plugin.lifecycle = new AbortController();
    plugin.saveData = async data => {
      if (failWrite) {
        failWrite = false;
        throw new Error('磁盘保存失败');
      }
      saved = structuredClone(data);
    };
    return plugin;
  }
  return { app, instance, contents, leaves, opened: () => opened, failNextWrite: () => { failWrite = true; } };
}

test('two search saves racing for the same card preserve one card and persisted review history', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  const adds = await Promise.allSettled([plugin.addCard(word, '阅读.md'), plugin.addCard(word, '')]);
  assert.deepEqual(adds.map(item => item.status), ['fulfilled', 'rejected']);
  await plugin.addCard({ ...word, translation: '新奇事物' }, '');
  assert.equal(plugin.dueCards().length, 2);
  const original = plugin.cards[0];
  await plugin.editCard(original.id, { ...word, derivatives: ['curious'] });
  await plugin.rateCard(original.id, original.due, 'good');
  await assert.rejects(plugin.rateCard(original.id, original.due, 'good'), /状态已变化/);
  const restarted = store.instance();
  assert.equal(restarted.cards[0].reviews[0].grade, 'good');
  assert.equal(restarted.cards[0].source, '阅读.md');
  assert.equal(restarted.dueCards().length, 1);
  await restarted.removeCard(original.id);
  assert.equal(store.instance().cards.length, 1);
});

test('failed persistence leaves in-memory cards unchanged and permits retry', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  store.failNextWrite();
  await assert.rejects(plugin.addCard(word, ''), /磁盘/);
  assert.equal(plugin.cards.length, 0);
  await plugin.addCard(word, '');
  assert.equal(plugin.cards.length, 1);
});

test('archive first writes race safely, retains markdown edits and is independent of cards', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  await store.app.vault.create('阅读.md', '# Reading\n');
  const [archivePath, samePath] = await Promise.all([
    plugin.archive(word, '阅读.md'),
    plugin.archive({ ...word, term: 'question', translation: '问题' }, '阅读.md'),
  ]);
  assert.equal(archivePath, samePath);
  assert.equal(archivePath, `词屿/每日词汇/${runtime.localDay()}.md`);
  const archive = store.app.vault.getAbstractFileByPath(archivePath);
  await store.app.vault.process(archive, text => text + '\n我的手工笔记\n');
  await plugin.addCard(word, '阅读.md');
  await plugin.removeCard(plugin.cards[0].id);
  const markdown = store.contents.get(archivePath);
  assert.match(markdown, /## 1\. curiosity/);
  assert.match(markdown, /## 2\. question/);
  assert.match(markdown, /\[\[阅读\]\]/);
  assert.match(markdown, /我的手工笔记/);
  assert.equal(plugin.archiveFiles()[0], archive);
  await plugin.openSource('阅读.md');
  assert.equal(store.opened().path, '阅读.md');
});

test('insertion keeps selection text and rejects a modified editor snapshot', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  const file = await store.app.vault.create('阅读.md', 'curiosity');
  let value = 'curiosity';
  let transactionCount = 0;
  const editor = {
    getCursor: () => ({ line: 0, ch: 9 }),
    getValue: () => value,
    replaceRange: (text, position) => {
      value = value.slice(0, position.ch) + text + value.slice(position.ch);
      transactionCount++;
    },
    posToOffset: ({ ch }) => ch,
    offsetToPos: ch => ({ line: 0, ch }),
  };
  const view = { file, editor, getMode: () => 'source' };
  store.leaves.push({ view });
  const target = plugin.targetFor(view);
  await plugin.insert(word, target);
  assert.match(value, /^curiosity\n\n### curiosity/);
  assert.equal(transactionCount, 1);
  value += '手工编辑';
  await assert.rejects(plugin.insert(word, target), /笔记内容已变化/);
  assert.equal(transactionCount, 1);
  store.leaves.length = 0;
  await plugin.insert(word, { file });
  assert.match(store.contents.get('阅读.md'), /^curiosity\n\n### curiosity/);
});

test('review intervals use local dates and cloze matches whole words and punctuation', () => {
  const now = new Date(2026, 10, 27, 23, 58).getTime();
  // 经典阶梯兼容校验
  const classicGood = runtime.scheduleReview({ ...word }, 'good', now, { scheduler: 'classic' });
  assert.equal(classicGood.due, new Date(2026, 10, 28).getTime());
  assert.equal(runtime.scheduleReview(classicGood, 'good', classicGood.due, { scheduler: 'classic' }).due, new Date(2026, 10, 30).getTime());
  assert.equal(runtime.scheduleReview(classicGood, 'again', now, { scheduler: 'classic' }).due, now + 600_000);

  // FSRS-6 动态调度、遗忘同日回炉、考期收敛与两阶段语境挖空
  const fsrsHard = runtime.scheduleReview({ ...word }, 'hard', now);
  const fsrsGood = runtime.scheduleReview({ ...word }, 'good', now);
  const fsrsEasy = runtime.scheduleReview({ ...word }, 'easy', now);
  assert.ok(fsrsHard.fsrs && fsrsGood.fsrs && fsrsEasy.fsrs);
  assert.ok(fsrsHard.due <= fsrsGood.due && fsrsGood.due < fsrsEasy.due);
  assert.equal(fsrsGood.due, new Date(2026, 10, 29).getTime());
  const fsrsAgain = runtime.scheduleReview(fsrsGood, 'again', now);
  assert.equal(fsrsAgain.due, now + 600_000);
  assert.equal(fsrsAgain.fsrs.lapses, 1);
  // 同日回炉答对（FSRS-6 w17–w19）后进入次日跨夜巩固
  const relearned = runtime.scheduleReview(fsrsAgain, 'good', now + 180_000);
  assert.ok(relearned.due >= new Date(2026, 10, 28).getTime());
  // 考期收敛（Cepeda et al. 2008）限制单次最大间隔不超过考前复测窗
  const capped = runtime.scheduleReview(
    { ...word, fsrs: { stability: 90, difficulty: 4, reps: 6, lapses: 0, lastReview: now - 90 * 86_400_000 } },
    'easy',
    now,
    { examTargetDate: '2026-12-12' }
  );
  const cappedDays = Math.round((capped.due - new Date(2026, 10, 27).getTime()) / 86_400_000);
  assert.ok(cappedDays <= 7, `expected exam-capped interval <= 7d, got ${cappedDays}d`);
  // 跨夜巩固判定（Mazza et al. 2016）
  const nextMorning = new Date(2026, 10, 28, 9, 30).getTime();
  const overnightMetrics = runtime.cardMemoryMetrics({ ...word, created: now, step: -1 }, nextMorning);
  assert.equal(overnightMetrics.overnightConsolidated, true);
  // 旧卡（仅含 step/reviews、无 fsrs 字段）无损迁移
  const legacyMetrics = runtime.cardMemoryMetrics({ ...word, step: 3, reviews: [{ at: now - 5 * 86_400_000, grade: 'good', due: now }] }, now);
  assert.equal(legacyMetrics.isNew, false);
  assert.ok(legacyMetrics.retrievability > 0.7 && legacyMetrics.retrievability < 0.99);

  // 两阶段挖空：早期锚定初遇原句，reps>=2 & stability>=3 自动轮换新语境/真题句
  const extraExams = [{ sentence: 'Scientific curiosity drives every breakthrough in modern physics.', sourceLabel: '真题语境 · 2025年6月 六级' }];
  const anchorCloze = runtime.clozeSentence({ ...word }, { extraSentences: extraExams });
  assert.equal(anchorCloze.stage, 'anchor');
  assert.equal(anchorCloze.masked, 'Her _____ led to a discovery.');
  const variedCloze = runtime.clozeSentence(
    { ...word, fsrs: { stability: 5.5, difficulty: 4.8, reps: 3, lapses: 0, lastReview: now } },
    { extraSentences: extraExams }
  );
  assert.equal(variedCloze.stage, 'variation');
  assert.notEqual(variedCloze.masked, 'Her _____ led to a discovery.');

  const mask = card => runtime.clozeSentence(card)?.masked || '';
  assert.equal(mask(word), 'Her _____ led to a discovery.');
  assert.equal(mask({ term: 'cat', examples: ['The cat sat near a catalog.'] }), 'The _____ sat near a catalog.');
  assert.equal(mask({ term: 'C++', context: 'I use C++ daily.' }), 'I use _____ daily.');
  assert.equal(mask({ term: 'other', context: 'another' }), '');
});

test('rateCard supports same-session successive relearning via allowRelearn flag', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  await plugin.addCard(word, '阅读.md');
  const first = plugin.dueCards()[0];
  await plugin.rateCard(first.id, first.due, 'again');
  const lapsed = plugin.cards.find(c => c.id === first.id);
  assert.ok(lapsed.due > Date.now());
  await assert.rejects(plugin.rateCard(lapsed.id, lapsed.due, 'good'), /状态已变化/);
  const updated = await plugin.rateCard(lapsed.id, lapsed.due, 'good', { allowRelearn: true });
  assert.ok(updated.fsrs.reps >= 2);
  assert.ok(updated.due >= new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + 1).getTime());
});

test('Anki export uses UTF-8 TSV, escapes HTML, and keeps a copy under the vault', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  await plugin.addCard({ ...word, term: '<term>', translation: '测试\n第二行 "abc"' }, '');
  const path = await plugin.exportAnki();
  const tsv = store.contents.get(path);
  assert.match(path, /^词屿\/导出\/.+\.tsv$/);
  assert.match(tsv, /^#separator:tab\n#html:true\n#columns:Front\tBack\n/);
  assert.match(tsv, /"&lt;term&gt;"\t"测试<br>第二行 &quot;abc&quot;/);
  assert.match(runtime.markdownEntry({ ...word, term: "<a>don't", translation: '[[wiki]]' }), /&lt;a&gt;don't/);
});

test('Ollama protocol handles model list, streamed pull, valid/malformed JSON and disconnected service', async (t) => {
  let malformed = false;
  let delayReply = false;
  const server = http.createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const payload = body ? JSON.parse(body) : {};
    if (request.url === '/api/tags') return response.end(JSON.stringify({ models: [{ name: 'fixture:1' }] }));
    if (request.url === '/api/pull') {
      assert.equal(payload.model, 'fixture:1');
      response.write('{"status":"pulling","total":100,');
      response.write('"completed":55}\n{"status":"verifying"}\n');
      return response.end('{"status":"success"}');
    }
    assert.equal(request.url, '/api/chat');
    assert.equal(payload.model, 'fixture:1');
    assert.equal(payload.format.properties.derivatives.type, 'array');
    assert.deepEqual(JSON.parse(payload.messages[1].content), { term: word.term, context: word.context });
    if (delayReply) return;
    response.end(JSON.stringify({ message: { content: malformed ? 'invalid JSON' : JSON.stringify(word) } }));
  });
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const settings = { port: server.address().port, model: 'fixture:1' };
  assert.deepEqual(await runtime.modelInventory(settings), [{ id: 'fixture:1', size: 0 }]);
  const statuses = [];
  await runtime.pullModel(settings, update => statuses.push(update.status));
  assert.deepEqual(statuses, ['pulling', 'verifying', 'success']);
  assert.deepEqual(
    await runtime.translateWithModel(settings, word.term, word.context, undefined, true),
    { ...word, partOfSpeech: 'n.' }
  );
  malformed = true;
  await assert.rejects(runtime.translateWithModel(settings, word.term, word.context, undefined, true), /未返回可读取/);
  delayReply = true;
  const controller = new AbortController();
  const request = runtime.translateWithModel(settings, word.term, word.context, controller.signal, true);
  controller.abort();
  await assert.rejects(request, error => error.name === 'AbortError');
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await assert.rejects(runtime.modelInventory(settings), /无法连接本地 Ollama/);
});

test('sidebar search and prefilled selection feed real insertion, archive, and vocabulary actions', async (t) => {
  const inputs = [];
  const server = http.createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const { messages } = JSON.parse(body);
    inputs.push(JSON.parse(messages[1].content));
    response.end(JSON.stringify({ message: { content: JSON.stringify(word) } }));
  });
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const store = await memoryVault();
  const plugin = store.instance();
  plugin.settings.port = server.address().port;
  const file = await store.app.vault.create('阅读.md', '# 原文\n\nHer curiosity.');
  const view = { file, getMode: () => 'preview' };
  plugin.noteView = () => view;

  const search = new runtime.LookupSession(plugin);
  await search.search('curiosity', false, true);
  assert.equal(search.props().status, 'success');
  await search.callbacks().onInsertToNote(search.props().result);
  await search.callbacks().onSaveToToday(search.props().result);
  assert.equal(search.props().result.savedToday, true);
  assert.match(store.contents.get(file.path), /^# 原文\n\nHer curiosity\.\n\n### curiosity/);
  assert.equal(plugin.archiveFiles().length, 1);
  assert.deepEqual(inputs[0], { term: 'curiosity', context: '' });

  const selection = new runtime.LookupSession(plugin, {
    term: word.term, context: word.context, view,
  });
  await selection.search(word.term, false, true);
  await selection.callbacks().onAddToVocabulary(selection.props().result);
  assert.equal(plugin.cards[0].source, file.path);
  assert.equal(plugin.cards[0].context, word.context);
  assert.deepEqual(inputs[1], { term: word.term, context: word.context });
  assert.equal(selection.props().result.inVocabulary, true);
  plugin.settings.useContext = false;
  await selection.search(word.term, false, true);
  assert.equal(inputs[2].context, '');
});

test('archive previews display existing Markdown and ignore code blocks', () => {
  const input = '# 日期\n\n' + runtime.markdownEntry({ ...word, term: 'one [two]', translation: '好 & 学' }, '', 2)
    + '\n~~~md\n## fenced\n\nDo not count\n~~~\n\n## manually added\n\n释义。';
  const result = runtime.archiveEntries(input, '2026-11-27.md');
  assert.deepEqual(result.map(({ term, meaningZh }) => [term, meaningZh]),
    [['one [two]', '好 & 学'], ['manually added', '释义。']]);
  assert.deepEqual(result[0].details.derivatives, word.derivatives);
  assert.equal(result[0].details.context, word.context);
});

test('old cards display their details without a data migration', () => {
  const { note, ...oldCard } = word;
  const data = runtime.initialData({ version: 1, cards: [oldCard],
    settings: { reduceTransparency: true } });
  const card = runtime.displayWord(data.cards[0], 'stable', 'old.md', {});
  assert.deepEqual(card.derivatives[0], { word: 'curious', meaningZh: '好奇的', partOfSpeech: '' });
  assert.equal(card.examples[0].zh, '好奇心促使她提问。');
  assert.equal(card.sourceNotePath, 'old.md');
  assert.equal(data.settings.reduceTransparency, true);
});

test('settings keep model traffic loopback and persist user appearance preferences', async () => {
  assert.equal(runtime.localPort('http://localhost:9876/'), 9876);
  assert.throws(() => runtime.localPort('https://127.0.0.1:9876'));
  assert.throws(() => runtime.localPort('http://127.0.0.1.example.com:9876'));
  const store = await memoryVault();
  const plugin = store.instance();
  const model = new runtime.ModelSettings(plugin);
  await model.setTransparency(true);
  await model.setGlass(true);
  await model.save('edgeRefraction', false);
  assert.equal(store.instance().settings.reduceTransparency, false);
  assert.equal(store.instance().settings.edgeRefraction, false);
});

test('offline word packs use actual ECDICT data, can be enabled and removed, and bypass model HTTP', async () => {
  const { instance } = await memoryVault();
  const plugin = instance();
  plugin.noteView = () => null;
  plugin.settings.port = 1;
  plugin.dictionaries = new runtime.Dictionaries(plugin);
  await plugin.dictionaries.change('cet6', 'primary');
  await plugin.dictionaries.change('common', 'add');
  const search = new runtime.LookupSession(plugin);
  await search.search('Curiosity!');
  assert.equal(search.props().status, 'success');
  assert.match(search.props().result.senses[0].meaningZh, /好奇/);
  assert.match(search.props().result.lookupProvider, /六级|常用/);
  await plugin.dictionaries.change('cet6', 'remove');
  assert.deepEqual(plugin.settings.dictionaryPacks, ['common']);
  assert.equal(Object.keys(await plugin.dictionaries.load('common')).length, 27466);
  assert.equal(Object.keys(await plugin.dictionaries.load('cet6')).length, 5406);
});

test('note insertion and soft deletion can be undone without erasing unrelated edits', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  await plugin.createStudyNote('示例笔记');
  const file = plugin.studyFiles()[0];
  await plugin.insert(word, { file });
  assert.match(store.contents.get(file.path), /curiosity/);
  await plugin.undoNote();
  assert.equal(store.contents.get(file.path), '');
  await store.app.vault.process(file, () => '用户编辑');
  await assert.rejects(plugin.undoNote(), /之后又被编辑/);
  await plugin.removeStudyNote(file);
  assert.match(file.path, /^词屿\/回收站\//);
  await plugin.undoNote();
  assert.equal(file.path, '词屿/笔记/示例笔记.md');
  assert.equal(store.contents.get(file.path), '用户编辑');
});

test('local discovery and model deletion use the real HTTP protocol without deleting other models', async t => {
  let rejectDelete = true;
  let names = ['qwen2.5:1.5b', 'gemma3:1b'];
  const server = http.createServer(async (request, response) => {
    if (request.url === '/api/tags') {
      return response.end(JSON.stringify({ models: names.map(name => ({ name })) }));
    }
    if (request.url === '/api/delete') {
      assert.equal(request.method, 'DELETE');
      let body = '';
      for await (const chunk of request) body += chunk;
      assert.deepEqual(JSON.parse(body), { model: 'qwen2.5:1.5b' });
      if (rejectDelete) {
        response.statusCode = 500;
        return response.end(JSON.stringify({ error: '测试失败' }));
      }
      names = names.filter(name => name !== 'qwen2.5:1.5b');
      response.statusCode = 204;
      return response.end();
    }
    response.statusCode = 404;
    response.end();
  });
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const port = server.address().port;
  const { instance } = await memoryVault();
  const plugin = instance();
  plugin.settings.port = port;
  const model = new runtime.ModelSettings(plugin);
  await model.check();
  assert.equal(model.props().models.filter(item => item.installed).length, 2);
  await assert.rejects(model.deleteModel('qwen2.5:1.5b', port), /测试失败/);
  assert.equal(plugin.settings.model, 'qwen2.5:1.5b');
  rejectDelete = false;
  await model.deleteModel('qwen2.5:1.5b', port);
  assert.equal(plugin.settings.model, 'gemma3:1b');
  assert.deepEqual(model.props().models.filter(item => item.installed).map(item => item.id), names);
  const discovered = await runtime.discoverLocalModels(plugin.settings);
  assert.ok(discovered.some(item => item.port === port && item.model === 'gemma3:1b'));
});

test('OpenAI-compatible local model uses its own port and compact translation payload', async t => {
  const server = http.createServer(async (request, response) => {
    assert.equal(request.url, '/v1/chat/completions');
    let body = '';
    for await (const chunk of request) body += chunk;
    const fields = JSON.parse(body);
    assert.equal(fields.model, 'locally-loaded');
    assert.ok(fields.max_tokens <= 180);
    assert.deepEqual(fields.response_format.json_schema.schema.required, ['translation', 'pronunciation', 'partOfSpeech']);
    response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ translation: '好奇心' }) } }] }));
  });
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const route = { provider: 'openai', port: server.address().port, model: 'locally-loaded' };
  const found = await runtime.translateWithModel({ port: 1, model: 'other', inference: route }, 'curiosity', '');
  assert.equal(found.translation, '好奇心');
});


test('native dictionary actions transfer the term to app schemes and use stdin for the Youdao service', async () => {
  const calls = [];
  const stdin = [];
  const mac = loadPlugin((binary, args, options, done) => {
    calls.push({ binary, args });
    queueMicrotask(done);
    return { stdin: { end(value) { stdin.push(value); }, on() {} } };
  }, 'darwin');
  const plugin = { manifest: { dir: '.obsidian/plugins/ciyu-study' }, app: { vault: {
    adapter: { getFullPath: path => '/vault/' + path },
  } } };
  await mac.nativeQuery('term & other', 'easydict', plugin);
  assert.deepEqual(calls[0], { binary: '/usr/bin/open', args: ['easydict://query?text=term%20%26%20other'] });
  await mac.nativeQuery('curiosity', 'apple', plugin);
  assert.deepEqual(calls[1].args, ['-b', 'com.apple.Dictionary', 'dict://curiosity']);
  await mac.nativeQuery('term & other', 'youdao', plugin);
  assert.deepEqual(calls[2], { binary: '/vault/.obsidian/plugins/ciyu-study/native/youdao-service', args: [] });
  assert.deepEqual(stdin, ['term & other']);
  assert.throws(() => mac.nativeQuery('', 'easydict', plugin), /请先输入/);
});

test('offline misses return immediately and keep native lookup and AI explicit', async () => {
  const { instance } = await memoryVault();
  const plugin = instance();
  plugin.noteView = () => null;
  plugin.settings.port = 1;
  plugin.dictionaries = new runtime.Dictionaries(plugin);
  const search = new runtime.LookupSession(plugin);
  await search.search('zzzzunrecordedwordzzzz');
  assert.equal(search.props().status, 'miss');
  assert.equal(search.props().errorDetail, undefined);
  assert.equal(Object.keys(await plugin.dictionaries.load('common')).length, 27466);
});

test('whole sentences translate automatically with a translation-only response, while single misses stay offline', async t => {
  const requests = [];
  const server = http.createServer(async (request, response) => {
    assert.equal(request.url, '/api/chat');
    let body = '';
    for await (const chunk of request) body += chunk;
    const payload = JSON.parse(body);
    assert.deepEqual(payload.format.required, ['translation']);
    const input = JSON.parse(payload.messages[1].content);
    requests.push(input);
    response.end(JSON.stringify({ message: { content: JSON.stringify({ translation: '她发现了一条新路。' }) } }));
  });
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const { instance } = await memoryVault();
  const plugin = instance();
  plugin.noteView = () => null;
  plugin.settings.port = server.address().port;
  plugin.dictionaries = new runtime.Dictionaries(plugin);
  const session = new runtime.LookupSession(plugin);
  await session.search('zzzzunknownzzzz');
  assert.equal(session.props().status, 'miss');
  assert.equal(requests.length, 0);
  await session.search('She found a new route.');
  assert.equal(session.props().status, 'success');
  assert.equal(session.props().result.kind, 'sentence');
  assert.equal(session.props().result.senses[0].meaningZh, '她发现了一条新路。');
  assert.deepEqual(requests[0], { term: 'She found a new route.', context: '' });
  const source = new runtime.LookupSession(plugin, {
    term: 'Stop now!', context: 'The sign reads: Stop now!',
  });
  await source.search('Stop now!');
  assert.equal(source.props().result.kind, 'sentence');
  assert.deepEqual(requests[1], { term: 'Stop now!', context: 'The sign reads: Stop now!' });
  await session.callbacks().onTranslateSentence('Go now');
  assert.equal(session.props().result.kind, 'sentence');
});

test('exam imports preserve Markdown and never overwrite an existing note', async () => {
  const { instance, contents } = await memoryVault();
  const plugin = instance();
  const folder = runtime.examDestination('学习/六级/');
  assert.equal(folder, '学习/六级');
  assert.equal(runtime.examDestination('/'), '');
  assert.throws(() => runtime.examDestination('../超出库'), /相对文件夹/);
  assert.throws(() => runtime.examDestination('.obsidian/plugins'), /相对文件夹/);
  const run = text => runtime.importExam(plugin, folder,
    { bytes: new TextEncoder().encode(text), name: '真题.md' }, () => {});
  const first = await run('# 真题\n\nRead this passage.');
  assert.equal(first.path, '学习/六级/真题.md');
  assert.equal(await run('# 真题\n\nRead this passage.'), first);
  const next = await run('# 另一套试卷');
  assert.equal(next.path, '学习/六级/真题 (2).md');
  assert.equal(contents.get(first.path), '# 真题\n\nRead this passage.');
});

test('exam file links reject webpages and PDF imports identify textless pages', async () => {
  let requested;
  let destroyed = false;
  const bytes = new TextEncoder().encode('%PDF-1.4');
  const feature = loadPlugin(undefined, process.platform, {
    requestUrl: async ({ url }) => {
      requested = url;
      const html = url.endsWith('.html');
      return {
        status: 200,
        headers: { 'content-type': html ? 'text/html; charset=utf-8' : 'application/pdf' },
        arrayBuffer: bytes.buffer,
      };
    },
    loadPdfJs: async () => ({ getDocument: () => ({
      promise: Promise.resolve({
        numPages: 2,
        getPage: async number => ({
          getTextContent: async () => ({
            items: number === 1 ? [{ str: '1. Read this first.', hasEOL: true }, { str: 'A) Yes.' }] : [],
          }),
          cleanup: () => {},
        }),
      }),
      destroy: async () => { destroyed = true; },
    }) }),
  });
  const { instance, contents } = await memoryVault();
  const input = await feature.downloadExam('https://example.com/%E5%85%AD%E7%BA%A7.pdf');
  const note = await feature.importExam(instance(), '', input, () => {});
  assert.equal(requested, 'https://example.com/%E5%85%AD%E7%BA%A7.pdf');
  assert.equal(note.path, '六级.md');
  assert.match(contents.get(note.path), /以下页面未提取到文字：2/);
  assert.ok(contents.get(note.path).includes('1\\. Read this first.  \nA) Yes.'));
  assert.ok(destroyed);
  await assert.rejects(feature.downloadExam('https://example.com/index.html'), /返回了网页/);
  await assert.rejects(feature.downloadExam('file:///tmp/secret'), /https/);
  assert.throws(() => feature.examMarkdown([''], '空白页', false), /未提取到文字/);
});

test('CET-6 batch delete supports safe trash with undo, permanent delete guard, mistake sync, and listening self-check', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  plugin.cet6Controller = new runtime.Cet6StudyController(plugin);
  const ctrl = plugin.cet6Controller;

  await plugin.ensureFolder('词屿/六级题库/历年真题');
  const p1 = '词屿/六级题库/历年真题/2026 年 6 月六级真题 · 第 1 套.md';
  const p2 = '词屿/六级题库/历年真题/2026 年 6 月六级真题 · 第 2 套.md';
  await store.app.vault.create(p1, '# 2026 年 6 月六级真题 · 第 1 套\n[在线自测](<https://eol.nju.edu.cn/cet6/papers/202606-1.html>)\n');
  await store.app.vault.create(p2, '# 2026 年 6 月六级真题 · 第 2 套\n[在线自测](<https://eol.nju.edu.cn/cet6/papers/202606-2.html>)\n');
  await ctrl.syncVaultFiles();
  assert.equal(ctrl.savedFiles.size, 2);

  // Add a listening self-check mistake with stable block IDs
  await ctrl.addMistakeEntry({
    paperId: '202606-1',
    questionNumber: 3,
    blockId: 'cet6-202606-1-q3',
    questionType: 'listening',
    stemPreview: 'What does the woman suggest?',
    myAnswer: 'B',
    correctAnswer: 'C',
  });
  assert.equal(ctrl.mistakes().length, 1);
  assert.match(ctrl.mistakes()[0].backToQuestionWikiLink, /#\^cet6-202606-1-q3\|回到原题\]\]$/);
  assert.match(store.contents.get('词屿/错题本/六级错题索引.md'), /\^mistake-202606-1-q3/);

  // 1. Safe batch delete to Ciyu Trash + undo restoration
  await ctrl.executeBatchDelete(['202606-1'], {
    mode: 'trash',
    updateIndexNote: true,
    deleteAssociatedMedia: false,
    deleteAssociatedMistakes: false,
    acknowledgePermanent: false,
  });
  assert.equal(ctrl.savedFiles.size, 1);
  assert.equal(ctrl.mistakes().length, 1); // preserved because deleteAssociatedMistakes=false
  await ctrl.undoLastBatchDelete();
  assert.equal(ctrl.savedFiles.size, 2);

  // 2. Permanent delete requires acknowledgment checkbox, then removes file and associated mistakes when requested
  await assert.rejects(
    ctrl.executeBatchDelete(['202606-1', '202606-2'], {
      mode: 'permanent',
      updateIndexNote: true,
      deleteAssociatedMedia: true,
      deleteAssociatedMistakes: true,
      acknowledgePermanent: false,
    }),
    /确认选项/
  );
  await ctrl.executeBatchDelete(['202606-1', '202606-2'], {
    mode: 'permanent',
    updateIndexNote: true,
    deleteAssociatedMedia: true,
    deleteAssociatedMistakes: true,
    acknowledgePermanent: true,
  });
  assert.equal(ctrl.savedFiles.size, 0);
  assert.equal(ctrl.mistakes().length, 0);

  // 3. Transcript timestamp & speaker parser for in-plugin listening self-check
  const parsed = runtime.parseTranscriptMarkdownIntoSegments(
    '[00:12] W: Welcome to the campus library.\n欢迎来到校园图书馆。\n\n[00:24] M: Could I renew these journals?\n我可以续借这些期刊吗？',
    '202606-1',
    [1, 2]
  );
  assert.equal(parsed.timestampLevel, 'paragraph');
  assert.equal(parsed.segments.length, 2);
  assert.equal(parsed.segments[0].startSec, 12);
  assert.equal(parsed.segments[0].translationZh, '欢迎来到校园图书馆。');
});

test('repeated insertion of the same word deduplicates and groups new meanings/contexts into the existing block (including after pinning to sidebar)', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  const file = await store.app.vault.create('真题精读.md', '# 阅读笔记\n\nHer curiosity led to a discovery.');

  // Simulate multi-line CodeMirror editor supporting (text, from, to)
  let value = store.contents.get(file.path);
  const posToOffset = ({ line, ch }) => {
    const lines = value.split('\n');
    let off = 0;
    for (let i = 0; i < line; i++) off += lines[i].length + 1;
    return off + ch;
  };
  const offsetToPos = offset => {
    const head = value.slice(0, offset).split('\n');
    return { line: head.length - 1, ch: head[head.length - 1].length };
  };
  const editor = {
    getCursor: () => offsetToPos(value.length),
    getValue: () => value,
    lastLine: () => value.split('\n').length - 1,
    getLine: n => value.split('\n')[n] || '',
    posToOffset,
    offsetToPos,
    replaceRange: (text, from, to = from) => {
      const start = posToOffset(from);
      const end = posToOffset(to);
      value = value.slice(0, start) + text + value.slice(end);
    },
  };
  const view = { file, editor, getMode: () => 'source' };
  store.leaves.push({ view });

  const target = plugin.targetFor(view);
  target.pinned = true; // Simulate pinned to right sidebar

  // 1st insert -> creates ### curiosity
  assert.equal(await plugin.insert(word, target), 'inserted');
  assert.equal((value.match(/^### curiosity$/gmu) || []).length, 1);

  // 2nd identical insert -> unchanged, zero duplication
  assert.equal(await plugin.insert(word, target), 'unchanged');
  assert.equal((value.match(/^### curiosity$/gmu) || []).length, 1);

  // User edits another part of the note while card is pinned in right sidebar, then inserts enriched/new-context entry for same word (case-insensitive)
  value = '# 阅读笔记（已批注）\n\n' + value.slice('# 阅读笔记\n\n'.length);
  const enriched = runtime.entryFields({
    ...word,
    term: 'Curiosity',
    translation: '新奇事物',
    phrases: ['out of curiosity', 'arouse curiosity — 激起好奇心'],
    context: 'Idle curiosity is not enough.',
  });
  assert.equal(await plugin.insert(enriched, target), 'merged');
  assert.equal((value.match(/^### [Cc]uriosity$/gmu) || []).length, 1);
  assert.match(value, /好奇心；新奇事物/);
  assert.match(value, /\*\*常用搭配\*\*：out of curiosity；arouse curiosity — 激起好奇心/);
  assert.match(value, /\*\*来源句\*\*：Her curiosity led to a discovery\.；Idle curiosity is not enough\./);

  // Vault background / reading mode also merges into single heading instead of duplicating
  store.leaves.length = 0;
  await store.app.vault.process(file, () => value);
  assert.equal(await plugin.insert(enriched, { file }), 'unchanged');
  const withNote = runtime.entryFields({ ...enriched, note: '常考名词辨析' });
  assert.equal(await plugin.insert(withNote, { file }), 'merged');
  const finalMd = store.contents.get(file.path);
  assert.equal((finalMd.match(/^### [Cc]uriosity$/gmu) || []).length, 1);
  assert.match(finalMd, /\*\*个人备注\*\*：常考名词辨析/);
});

test('vocabulary fast import covers plain word lists with offline dictionary auto-fill, CSV/Anki TSV, Markdown extraction, and 1-click selection add', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  plugin.dictionaries = new runtime.Dictionaries(plugin);

  // 1. Plain word list + mixed bilingual lines -> parse + offline ECDICT auto-fill across all packs + batch commit
  const pasted = runtime.parseVocabImportText('1. curiosity\n2. sustainable, resilience\nalleviate — 缓解；减轻');
  assert.deepEqual(pasted.map(i => i.word), ['curiosity', 'sustainable', 'resilience', 'alleviate']);
  assert.equal(pasted[3].meaningZh, '缓解；减轻');

  const hydrated = [];
  for (const item of pasted) {
    const hit = !item.meaningZh ? await plugin.dictionaries.findAnyPack(item.word) : null;
    hydrated.push({
      entry: {
        term: item.word,
        pronunciation: item.phonetic || hit?.entry.pronunciation || '',
        partOfSpeech: item.partOfSpeech || hit?.entry.partOfSpeech || '',
        translation: item.meaningZh || hit?.entry.translation || '',
      },
      source: '批量词单',
    });
  }
  assert.ok(hydrated.every(h => h.entry.translation.length > 0));
  const batchRes = await plugin.addCardsBatch([...hydrated, hydrated[0]]);
  assert.deepEqual(batchRes, { added: 4, skipped: 1 });
  assert.equal(plugin.cards.length, 4);

  // 2. Anki TSV round-trip parsing & CSV header detection
  const exportedTsv = runtime.ankiTsv([plugin.cards[0]]);
  const fromAnki = runtime.parseVocabImportText(exportedTsv, 'anki.tsv');
  assert.equal(fromAnki.length, 1);
  assert.equal(fromAnki[0].word, 'curiosity');
  assert.ok(fromAnki[0].meaningZh.includes('好奇'));

  const fromCsv = runtime.parseVocabImportText('单词,中文释义,音标,例句\n"serendipity","意外发现珍宝的运气","/ˌserənˈdɪpəti/","Pure serendipity."', 'words.csv');
  assert.equal(fromCsv.length, 1);
  assert.equal(fromCsv[0].word, 'serendipity');
  assert.equal(fromCsv[0].meaningZh, '意外发现珍宝的运气');
  assert.equal(fromCsv[0].sourceSentence, 'Pure serendipity.');

  // 3. Extract vocabulary entries from vault Markdown notes while ignoring CET-6 paper headings
  const examMdWithVocab = [
    '# 2026 年 6 月六级真题 · 第 1 套',
    '## Part II · 听力',
    '### Section A · 长对话',
    'Some listening question.',
    '### unprecedented',
    '',
    '空前的；前所未有的',
    '',
    '- **音标**：/ʌnˈpresɪdentɪd/',
    '- **来源句**：An unprecedented breakthrough occurred.',
  ].join('\n');
  const extracted = runtime.extractMarkdownVocabEntries(examMdWithVocab, '词屿/六级题库/历年真题/test.md');
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0].term, 'unprecedented');
  assert.equal(extracted[0].context, 'An unprecedented breakthrough occurred.');

  // 4. 1-click quickAddSelection adds word + context + source note directly to vocabulary
  const noteFile = await store.app.vault.create('阅读.md', 'She showed remarkable perseverance in research.');
  const quickRes = await plugin.quickAddSelection({
    term: 'perseverance',
    context: 'She showed remarkable perseverance in research.',
    view: { file: noteFile },
  });
  assert.equal(quickRes, 'added');
  const addedCard = plugin.cards.find(c => c.term === 'perseverance');
  assert.ok(addedCard);
  assert.equal(addedCard.source, '阅读.md');
  assert.equal(addedCard.context, 'She showed remarkable perseverance in research.');
  assert.equal(await plugin.quickAddSelection({ term: 'perseverance', view: { file: noteFile } }), 'duplicate');
});

test('selectionIn falls back to DOM selection in Live Preview and listening controller clips playback to active group range', async () => {
  const store = await memoryVault();
  const plugin = store.instance();

  // 1. Live Preview DOM fallback when CodeMirror editor selection is empty (e.g., inside Callout/table)
  const noteFile = await store.app.vault.create('真题笔记.md', '> [!check]- 原文\n> remarkable resilience');
  const fakeAnchor = {
    nodeType: 3,
    parentElement: {
      closest: () => ({ textContent: 'remarkable resilience in action' }),
    },
  };
  const fakeView = {
    file: noteFile,
    getMode: () => 'source',
    editor: { getSelection: () => '' },
    containerEl: {
      contains: node => node === fakeAnchor,
      ownerDocument: {
        getSelection: () => ({
          isCollapsed: false,
          anchorNode: fakeAnchor,
          focusNode: fakeAnchor,
          toString: () => 'resilience',
        }),
      },
    },
  };
  const sel = plugin.selectionIn(fakeView);
  assert.equal(sel?.term, 'resilience');
  assert.equal(sel?.context, 'remarkable resilience in action');

  // 2. Listening segment clipping clamps seek & switches cleanly between Section A groups and full track
  const ctrl = new runtime.Cet6StudyController(plugin);
  ctrl.activePaperId = '202606-1';
  ctrl.listeningSection = 'A';
  ctrl.listeningGroupId = '202606-1-grp-1';
  ctrl.audioPaperId = '202606-1';
  ctrl.audioDuration = 1264;
  ctrl.cacheDocument('202606-1', {
    paperId: '202606-1',
    title: '2026 年 6 月六级真题 · 第 1 套',
    audioUrl: 'https://eol.nju.edu.cn/cet6/papers/202606-1.mp3',
    listening: {
      directions: '',
      groups: [
        {
          id: '202606-1-grp-1',
          section: 'A',
          sectionLabel: 'Section A · 长对话',
          title: 'Questions 1-4',
          questionRange: '1–4 题',
          startSec: 33.6,
          endSec: 165.7,
          timeRangeLabel: '00:33–02:45',
          timestampLevel: 'paragraph',
          hasTimestamps: true,
          segments: [],
          questions: [],
        },
        {
          id: '202606-1-grp-2',
          section: 'A',
          sectionLabel: 'Section A · 长对话',
          title: 'Questions 5-8',
          questionRange: '5–8 题',
          startSec: 165.7,
          endSec: 356.4,
          timeRangeLabel: '02:45–05:56',
          timestampLevel: 'paragraph',
          hasTimestamps: true,
          segments: [],
          questions: [],
        },
      ],
    },
    bankedCloze: { questions: [] },
    matching: { questions: [] },
    carefulReading: { passages: [] },
  });

  assert.equal(ctrl.listeningProps().clipMode, 'group');
  ctrl.seekAudio(5);
  assert.equal(ctrl.audioCurrentTime, 33.6);
  ctrl.seekAudio(999);
  assert.equal(ctrl.audioCurrentTime, 165.7);

  // Switching to Group 2 repositions playhead to Group 2 startSec
  ctrl.listeningCallbacks().onSelectGroup('202606-1-grp-2');
  assert.equal(ctrl.listeningGroupId, '202606-1-grp-2');
  assert.equal(ctrl.audioCurrentTime, 165.7);

  // Switching to full track removes group clamp
  ctrl.listeningCallbacks().onToggleClipMode('full');
  assert.equal(ctrl.listeningProps().clipMode, 'full');
  ctrl.seekAudio(10);
  assert.equal(ctrl.audioCurrentTime, 10);

  // 3. Interrupted play() AbortError (e.g., switching group while buffering) must NOT trigger audioError
  let rejectPlay;
  const mockAudio = {
    paused: true,
    readyState: 2,
    currentTime: 33.6,
    pause() { this.paused = true; },
    play() {
      this.paused = false;
      return new Promise((_, reject) => { rejectPlay = reject; });
    },
    addEventListener() {},
  };
  ctrl.audio = mockAudio;
  ctrl.listeningCallbacks().onToggleClipMode('group');
  ctrl.toggleAudioPlay();
  ctrl.listeningCallbacks().onSelectGroup('202606-1-grp-2');
  const abortErr = new Error('The play() request was interrupted by a call to pause(). https://goo.gl/LdLk22');
  abortErr.name = 'AbortError';
  rejectPlay(abortErr);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(ctrl.audioError, '');
  assert.equal(ctrl.listeningProps().audioState, 'ready');
});

test('human English pronunciation routes words to Youdao US/UK studio audio, sentences to natural TTS, and picks enhanced macOS voices offline', async () => {
  const usWord = runtime.speechAudioCandidates('resilience', 'us');
  assert.equal(usWord[0].provider, 'youdao');
  assert.match(usWord[0].url, /dict\.youdao\.com\/dictvoice\?audio=resilience&type=2/);
  assert.equal(usWord[1].provider, 'baidu');
  assert.match(usWord[1].url, /lan=en/);

  const ukPhrase = runtime.speechAudioCandidates('take advantage of', 'uk');
  assert.equal(ukPhrase[0].provider, 'youdao');
  assert.match(ukPhrase[0].url, /type=1/);
  assert.match(ukPhrase[1].url, /lan=uk/);

  const sentence = runtime.speechAudioCandidates('They have helped boost the local economy.', 'us');
  assert.equal(sentence.length, 1);
  assert.equal(sentence[0].provider, 'baidu');
  assert.match(sentence[0].url, /lan=en/);

  assert.deepEqual(runtime.speechAudioCandidates('你好世界', 'us'), []);

  const store = await memoryVault();
  const plugin = store.instance();
  plugin.macVoices = ['Samantha', 'Zoe (Premium)', 'Daniel', 'Jamie (Premium)', 'Tingting'];
  assert.equal(plugin.pickMacVoice('resilience', 'us'), 'Zoe (Premium)');
  assert.equal(plugin.pickMacVoice('resilience', 'uk'), 'Jamie (Premium)');
  assert.equal(plugin.pickMacVoice('你好', 'us'), 'Tingting');
});

test('daily archive isolates each word into a distinct block with roots/derivatives editing, duplicate detection across days, and block jump', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  let jumpedLink = '';
  store.app.workspace.openLinkText = async link => { jumpedLink = link; };

  // 1. Create an earlier day's archive note containing "resilience"
  await plugin.ensureFolder('词屿/每日词汇');
  const prevPath = '词屿/每日词汇/2026-11-20.md';
  await store.app.vault.create(
    prevPath,
    '# 2026-11-20 词汇\n\n---\n\n## resilience\n\n韧性；复原力\n\n- **词根词缀**：\n- **派生词**：\n\n^ciyu-resilience\n'
  );

  // 2. Duplicate check detects the word from an earlier day
  const foundPrev = await plugin.findArchivedWord('Resilience');
  assert.ok(foundPrev);
  assert.equal(foundPrev.date, '2026-11-20');
  assert.equal(foundPrev.notePath, prevPath);
  assert.equal(foundPrev.blockId, 'ciyu-resilience');
  assert.equal(foundPrev.isToday, false);

  // 3. Jump opens exact block anchor
  await plugin.openArchiveEntry(foundPrev.notePath, foundPrev.term, foundPrev.blockId, foundPrev.line);
  assert.equal(jumpedLink, '词屿/每日词汇/2026-11-20#^ciyu-resilience');

  // 4. Archive two new words today -> each word is its own separated block with ---, roots/derivatives slots, and ^ciyu-*
  const todayPath = await plugin.archive({ ...word, term: 'eloquent', translation: '雄辩的', roots: [], derivatives: [] }, '');
  await plugin.archive({ ...word, term: 'ubiquitous', translation: '无处不在的', roots: [], derivatives: [] }, '');
  const todayMd = store.contents.get(todayPath);
  assert.equal((todayMd.match(/^---$/gmu) || []).length, 2);
  assert.match(todayMd, /## 1\. eloquent[\s\S]*- \*\*派生词\*\*：[\s\S]*- \*\*词根词缀\*\*：[\s\S]*\^ciyu-eloquent/);
  assert.match(todayMd, /## 2\. ubiquitous[\s\S]*\^ciyu-ubiquitous/);

  // 5. User adds custom roots/affixes & derivatives to "eloquent" block -> writes back to archive md AND syncs vocab card
  await plugin.addCard({ ...word, term: 'eloquent', translation: '雄辩的', roots: [], derivatives: [] }, '');
  await plugin.updateArchiveWordMeta(todayPath, 'eloquent', {
    roots: ['e-（出）+ loqu-（说）+ -ent（形容词后缀）'],
    derivatives: ['eloquence — 雄辩', 'eloquently — 雄辩地'],
  });
  const updatedMd = store.contents.get(todayPath);
  assert.match(updatedMd, /- \*\*词根词缀\*\*：e-（出）\+ loqu-（说）\+ -ent（形容词后缀）/);
  assert.match(updatedMd, /- \*\*派生词\*\*：\n  - \*\*eloquence\*\* — 雄辩\n  - \*\*eloquently\*\* — 雄辩地/);
  assert.match(updatedMd, /## 2\. ubiquitous[\s\S]*\^ciyu-ubiquitous/);
  const entries = runtime.archiveEntries(updatedMd, todayPath);
  assert.equal(entries.length, 2);

  // 6. Deleting block #1 ("eloquent") removes its block and renumbers "## 2. ubiquitous" -> "## 1. ubiquitous"
  await plugin.removeArchiveWordBlock(todayPath, 'eloquent', 'ciyu-eloquent');
  const afterDelMd = store.contents.get(todayPath);
  assert.doesNotMatch(afterDelMd, /eloquent/);
  assert.match(afterDelMd, /## 1\. ubiquitous[\s\S]*\^ciyu-ubiquitous/);
  const remainingEntries = runtime.archiveEntries(afterDelMd, todayPath);
  assert.equal(remainingEntries.length, 1);
  assert.equal(remainingEntries[0].term, 'ubiquitous');
  assert.deepEqual(entries[0].roots, ['e-（出）+ loqu-（说）+ -ent（形容词后缀）']);
  assert.deepEqual(entries[0].derivatives, ['eloquence — 雄辩', 'eloquently — 雄辩地']);
  assert.equal(entries[0].blockId, 'ciyu-eloquent');
  const syncedCard = plugin.cards.find(c => c.term === 'eloquent');
  assert.deepEqual(syncedCard.roots, ['e-（出）+ loqu-（说）+ -ent（形容词后缀）']);
  assert.deepEqual(syncedCard.derivatives, ['eloquence — 雄辩', 'eloquently — 雄辩地']);
});

test('parseTranscriptMarkdownIntoSegments maps explicit Section A/B/C group headings 1-to-1 and handles mixed-language Chinese translations', () => {
  const sampleMd = [
    '# 2026 年 6 月六级真题 · 第 1 套 · 听力原文',
    '',
    '## Section A · Questions 1-4',
    '',
    'M: Welcome to "Business Matters".',
    '欢迎来到《Business Matters》节目。',
    '',
    'W: One mistake people make is to limit communication only to their bosses.',
    '人们常犯的一个错误是只和上司沟通。',
    '',
    '## Section A · Questions 5-8',
    '',
    'W: Let us review the presentation slides.',
    '我们来核对一下演示文稿。',
    '',
    '## Section B · Questions 9-11',
    '',
    'Researchers found that clothing alters perceptions.',
    '研究人员发现着装会改变他人对佩戴者的看法。',
  ].join('\n');

  const parsed = runtime.parseTranscriptMarkdownIntoSegments(sampleMd, '202606-1');
  assert.ok(parsed.groupedSegments instanceof Map);
  assert.equal(parsed.groupedSegments.get(0).length, 2);
  assert.equal(parsed.groupedSegments.get(0)[0].speaker, '♂ 男士 (M)');
  assert.equal(parsed.groupedSegments.get(0)[0].translationZh, '欢迎来到《Business Matters》节目。');
  assert.equal(parsed.groupedSegments.get(1).length, 1);
  assert.equal(parsed.groupedSegments.get(2).length, 1);
});

test('word lookup automatically calls local model for roots/suffixes/derivatives modules and inserts only user-selected modules into notes and archive', async t => {
  const server = http.createServer(async (request, response) => {
    assert.equal(request.url, '/api/chat');
    let body = '';
    for await (const chunk of request) body += chunk;
    const payload = JSON.parse(body);
    assert.deepEqual(payload.format.required, ['roots', 'derivatives']);
    response.end(JSON.stringify({
      message: {
        content: JSON.stringify({
          roots: ['re-（回、再）', 'sil-（跳跃）', '-ience（名词后缀）'],
          derivatives: ['resilient — adj. 有韧性的', 'resiliently — adv. 有弹性地'],
        }),
      },
    }));
  });
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });

  const store = await memoryVault();
  const plugin = store.instance();
  const noteFile = await store.app.vault.create('学习笔记.md', '# 词汇笔记\n');
  plugin.noteView = () => ({ file: noteFile, getMode: () => 'preview' });
  plugin.settings.port = server.address().port;
  plugin.dictionaries = new runtime.Dictionaries(plugin);

  const session = new runtime.LookupSession(plugin);
  await session.search('resilience');
  assert.equal(session.props().status, 'success');

  // Wait for background local model morpheme assist to finish
  for (let i = 0; i < 40 && session.props().result?.morphemeAssist?.status !== 'ready'; i++) {
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  const assist = session.props().result.morphemeAssist;
  assert.equal(assist.status, 'ready');
  assert.equal(assist.items.length, 5);
  assert.ok(assist.items.every(i => i.selected === false));

  // User clicks to select 1 root/suffix and 1 derivative module
  const cb = session.callbacks();
  const displayed = session.props().result;
  cb.onToggleMorphemeModule(displayed.id, assist.items[0].id);
  cb.onToggleMorphemeModule(displayed.id, assist.items[3].id);

  const afterPick = session.props().result.morphemeAssist.items.filter(i => i.selected);
  assert.equal(afterPick.length, 2);

  // Add selected modules into target note
  await cb.onAddSelectedMorphemes(session.props().result, 'note');
  const noteMd = store.contents.get('学习笔记.md');
  assert.match(noteMd, /### resilience/);
  assert.match(noteMd, /re-（回、再）/);
  assert.match(noteMd, /\*\*resilient\*\* — adj\. 有韧性的/);
  assert.doesNotMatch(noteMd, /resiliently/);

  // Add selected modules into today's daily archive block
  await cb.onAddSelectedMorphemes(session.props().result, 'archive');
  const archiveMd = store.contents.get(`词屿/每日词汇/${runtime.localDay()}.md`);
  assert.match(archiveMd, /## 1\. resilience/);
  assert.match(archiveMd, /re-（回、再）/);
  assert.match(archiveMd, /\*\*resilient\*\* — adj\. 有韧性的/);
  assert.match(archiveMd, /\^ciyu-resilience/);
});

test('parseTranscriptMarkdownIntoSegments parses bold Man/Woman labels, blockquote translations, and per-group numbering', () => {
  const md = [
    '---',
    'paper_id: "202606-1"',
    '---',
    '',
    '# 2026 年 6 月六级真题 · 第 1 套 · 听力原文',
    '',
    '> [!info] 说明',
    '',
    '[[#Section A · 长对话 1 · Questions 1-4|长对话 1]] · [[#Section B · 短文 1 · Questions 9-11|短文 1]]',
    '',
    '## Section A · 长对话 1 · Questions 1-4',
    '',
    '**♂ 男士（M）：** Welcome to Business Matters.',
    '> 译文：欢迎收听《职场纵横》。',
    '',
    '**♀ 女士（W）：** Thank you for having me.',
    '> 译文：感谢邀请。',
    '',
    '**M:** Another turn.',
    '译文：又一句。',
    '',
    '女人：Plain Chinese tag.',
    '> 译文：中文女标签。',
    '',
    '---',
    '',
    '## Section B · 短文 1 · Questions 9-11',
    '',
    '**独白 · 第 1 段：** Makeup can alter perceptions.',
    '> 译文：化妆可以改变他人看法。',
    '',
    'Second paragraph without explicit prefix.',
    '> 译文：没有显式前缀的第二段。',
    '',
    '## Section C · 讲座 1 · Questions 16-18',
    '',
    '**讲座 · 第 1 段：** Good afternoon everyone.',
    '> 译文：各位下午好。',
  ].join('\n');

  const parsed = runtime.parseTranscriptMarkdownIntoSegments(md, '202606-1');
  assert.equal(parsed.segments.length, 7);
  assert.ok(parsed.groupedSegments);
  const g0 = parsed.groupedSegments.get(0);
  const g2 = parsed.groupedSegments.get(2);
  const g4 = parsed.groupedSegments.get(4);
  assert.equal(g0.length, 4);
  assert.equal(g0[0].speaker, '♂ 男士 (M)');
  assert.equal(g0[0].speakerRole, 'b');
  assert.equal(g0[0].textEn, 'Welcome to Business Matters.');
  assert.equal(g0[0].translationZh, '欢迎收听《职场纵横》。');
  assert.equal(g0[1].speaker, '♀ 女士 (W)');
  assert.equal(g0[1].speakerRole, 'a');
  assert.equal(g0[1].translationZh, '感谢邀请。');
  assert.equal(g0[2].speaker, '♂ 男士 (M)');
  assert.equal(g0[2].speakerRole, 'b');
  assert.equal(g0[3].speaker, '♀ 女士 (W)');
  assert.equal(g0[3].speakerRole, 'a');

  assert.equal(g2.length, 2);
  assert.equal(g2[0].speaker, '独白 · 第 1 段');
  assert.equal(g2[0].speakerRole, 'narrator');
  assert.equal(g2[1].speaker, '独白 · 第 2 段');
  assert.equal(g2[1].translationZh, '没有显式前缀的第二段。');

  assert.equal(g4.length, 1);
  assert.equal(g4[0].speaker, '讲座 · 第 1 段');
  assert.equal(g4[0].translationZh, '各位下午好。');
});

test('Cet6StudyController resolves transcripts under 词屿/六级题库/文字版/历年真题/听力原文 when cet6CatalogFolder starts with 词屿/六级题库', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  plugin.settings.cet6CatalogFolder = '词屿/六级题库/文字版/历年真题';
  const trPath = '词屿/六级题库/文字版/历年真题/听力原文/2026 年 6 月六级真题 · 第 1 套 · 听力原文.md';
  await store.app.vault.create(
    trPath,
    '## Section A · 长对话 1 · Questions 1-4\n\n**♂ 男士（M）：** Hello.\n> 译文：你好。\n\n**♀ 女士（W）：** Hi there.\n> 译文：嗨。\n'
  );
  const ctrl = new runtime.Cet6StudyController(plugin);
  const paper1 = { id: '202606-1', sessionId: '202606', set: 1, title: '2026 年 6 月六级真题 · 第 1 套', url: 'https://eol.nju.edu.cn/cet6/papers/202606-1.html' };
  const paper3 = { id: '202606-3', sessionId: '202606', set: 3, title: '2026 年 6 月六级真题 · 第 3 套', url: 'https://eol.nju.edu.cn/cet6/papers/202606-3.html' };

  assert.equal(ctrl.hasSavedTranscript(paper1), true);
  assert.equal(ctrl.transcriptPathFor(paper1), trPath);
  assert.equal(ctrl.hasSavedTranscript(paper3), true);

  // Seed docCache and verify ensurePaperLoaded populates segments with ♂/♀ roles
  ctrl.cacheDocument('202606-1', {
    paperId: '202606-1',
    listening: {
      groups: [{ id: 'g1', section: 'A', segments: [] }],
    },
  });
  const doc = await ctrl.ensurePaperLoaded('202606-1');
  assert.equal(doc.listening.groups[0].segments.length, 2);
  assert.equal(doc.listening.groups[0].segments[0].speaker, '♂ 男士 (M)');
  assert.equal(doc.listening.groups[0].segments[0].speakerRole, 'b');
  assert.equal(doc.listening.groups[0].segments[1].speaker, '♀ 女士 (W)');
  assert.equal(doc.listening.groups[0].segments[1].speakerRole, 'a');
});

test('selecting a listening segment automatically seeks audio while preserving paused or playing state', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  plugin.settings.cet6CatalogFolder = '词屿/六级题库/文字版/历年真题';
  const trPath = '词屿/六级题库/文字版/历年真题/听力原文/2026 年 6 月六级真题 · 第 1 套 · 听力原文.md';
  await store.app.vault.create(
    trPath,
    [
      '## Section A · 长对话 1 · Questions 1-4',
      '',
      '**♂ 男士（M）：** Welcome to Business Matters. Today we have invited a career consultant to talk about getting ahead.',
      '> 译文：欢迎收听。',
      '',
      '**♀ 女士（W）：** One mistake people make is to limit communication only to their bosses.',
      '> 译文：人们常犯的一个错误。',
      '',
      '**♂ 男士（M）：** But some of our co-workers are less senior to us. Is it really necessary to connect with them?',
      '> 译文：真的有必要吗？',
    ].join('\n')
  );

  const ctrl = new runtime.Cet6StudyController(plugin);
  ctrl.activePaperId = '202606-1';
  ctrl.listeningGroupId = 'g1';
  ctrl.cacheDocument('202606-1', {
    paperId: '202606-1',
    audioUrl: 'https://example.com/test.mp3',
    listening: {
      groups: [{ id: 'g1', section: 'A', startSec: 33, endSec: 165, timeRangeLabel: '00:33–02:45', segments: [] }],
    },
  });

  // Mock a paused audio element
  let playCalls = 0;
  ctrl.audio = {
    paused: true,
    readyState: 2,
    currentTime: 33,
    playbackRate: 1,
    play() { playCalls++; this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; },
    addEventListener() {},
  };
  ctrl.audioPaperId = '202606-1';

  const doc = await ctrl.ensurePaperLoaded('202606-1');
  const segs = doc.listening.groups[0].segments;
  assert.equal(segs.length, 3);
  assert.ok(segs[0].startSec >= 33 && segs[0].startSec < segs[1].startSec);
  assert.ok(segs[1].startSec < segs[2].startSec);
  assert.ok(segs[2].startSec < doc.listening.groups[0].questionsAudioStartSec);
  assert.ok(doc.listening.groups[0].questionsAudioStartSec < 165);

  const cb = ctrl.listeningCallbacks(true);

  // Select segment 2 while paused -> jumps audio & scrubber, stays paused
  cb.onSelectSegment(segs[1].id, false);
  assert.equal(ctrl.activeSegmentId, segs[1].id);
  assert.equal(ctrl.audioCurrentTime, segs[1].startSec);
  assert.equal(ctrl.audio.currentTime, segs[1].startSec);
  assert.equal(ctrl.audio.paused, true);
  assert.equal(playCalls, 0);

  // Clicking play afterwards starts from the jumped segment position, not 33
  ctrl.toggleAudioPlay();
  assert.equal(playCalls, 1);
  assert.equal(ctrl.audio.paused, false);
  assert.equal(ctrl.audio.currentTime, segs[1].startSec);

  // Select segment 3 while playing -> jumps audio and keeps playing
  cb.onSelectSegment(segs[2].id, false);
  assert.equal(ctrl.audioCurrentTime, segs[2].startSec);
  assert.equal(ctrl.audio.currentTime, segs[2].startSec);
  assert.equal(ctrl.audio.paused, false);
});

test('color theme presets and custom 4-color theme persist cleanly in ModelSettings and initialData', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  const settingsUi = new runtime.ModelSettings(plugin);
  const cb = settingsUi.callbacks();

  assert.equal(settingsUi.props().preferences.colorTheme, 'system');

  await cb.onSelectColorTheme('catppuccin-mocha');
  assert.equal(plugin.settings.colorTheme, 'catppuccin-mocha');
  assert.equal(settingsUi.props().preferences.colorTheme, 'catppuccin-mocha');

  const custom = {
    accent: '#ff5588',
    canvasBg: '#10141f',
    surfaceBg: '#1b2233',
    textPrimary: '#f1f5f9',
  };
  await cb.onCustomThemeChange(custom);
  assert.equal(plugin.settings.colorTheme, 'custom');
  assert.deepEqual(plugin.settings.customTheme, custom);

  const reloaded = runtime.initialData({ version: 1, settings: plugin.settings, cards: [] });
  assert.equal(reloaded.settings.colorTheme, 'custom');
  assert.deepEqual(reloaded.settings.customTheme, custom);

  await cb.onGlassOpacityChange(36);
  assert.equal(plugin.settings.glassOpacity, 36);
  await cb.onGlassOpacityChange(5);
  assert.equal(plugin.settings.glassOpacity, 20);
  await cb.onGlassOpacityChange(150);
  assert.equal(plugin.settings.glassOpacity, 100);
});

test('offline ECDICT word-family analyzer finds curious/curiously for curiosity even when local model is unavailable', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  plugin.noteView = () => null;
  plugin.settings.port = 1; // unreachable local model port
  plugin.dictionaries = new runtime.Dictionaries(plugin);

  const family = await plugin.dictionaries.analyzeWordFamily('curiosity');
  assert.ok(family.roots.some(r => r.includes('-osity')), 'should detect -osity suffix');
  assert.ok(family.derivatives.some(d => /^curious\s+—\s+adj\./.test(d)), 'should find curious (adj.)');
  assert.ok(family.derivatives.some(d => /^curiously\s+—\s+adv\./.test(d)), 'should find curiously (adv.)');

  // Inflected forms like articulated / articulates / articulating must resolve lemma and expand -ion / in- family
  for (const inflected of ['articulated', 'articulates', 'articulating']) {
    const fam = await plugin.dictionaries.analyzeWordFamily(inflected);
    assert.ok(fam.roots.some(r => r.includes('-ate')), `${inflected} should detect -ate via lemma`);
    assert.ok(fam.derivatives.some(d => /^articulate\s+—/.test(d)), `${inflected} should include articulate`);
    assert.ok(fam.derivatives.some(d => /^articulation\s+—/.test(d)), `${inflected} should include articulation`);
    assert.ok(fam.derivatives.some(d => /^inarticulate\s+—/.test(d)), `${inflected} should include inarticulate`);
  }

  const session = new runtime.LookupSession(plugin);
  await session.search('curiosity');
  for (let i = 0; i < 40 && session.props().result?.morphemeAssist?.status !== 'ready'; i++) {
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  const assist = session.props().result.morphemeAssist;
  assert.equal(assist.status, 'ready');
  assert.ok(assist.items.some(i => i.kind === 'derivative' && i.label === 'curious'));
  assert.ok(assist.items.some(i => i.kind === 'derivative' && i.label === 'curiously'));
});

test('study typography presets and DOCX/PPTX/PDF document import-export round-trip cleanly', async () => {
  const typo = runtime.normalizeStudyTypography({ preset: 'book-serif', termSize: 30, bodySize: 8, lineHeight: 1.72 });
  assert.equal(typo.preset, 'book-serif');
  assert.equal(typo.termSize, 22);
  assert.equal(typo.bodySize, 12);
  assert.equal(typo.lineHeight, 1.72);

  const sampleRecords = [
    {
      term: 'resilient',
      phonetic: '/rɪˈzɪliənt/',
      partOfSpeech: 'adj.',
      meaningZh: '有韧性的；能迅速恢复的',
      roots: ['re- + sil- (跳回)'],
      derivatives: ['resilience — 韧性'],
      sourceSentence: 'Resilient teams adapt quickly.',
      date: '2026-11-30',
    },
    {
      term: 'pragmatic',
      phonetic: '/præɡˈmætɪk/',
      partOfSpeech: 'adj.',
      meaningZh: '务实的；实用的',
      roots: [],
      derivatives: [],
      sourceSentence: '',
      date: '2026-11-30',
    },
  ];

  // 1. Word (.docx) 生成与回读解析（含同步 Node zlib 与异步 Web Streams 解压路径）
  const docxBuf = runtime.buildStudyDocx(sampleRecords, { title: '词屿生词本', typography: typo });
  assert.equal(docxBuf.readUInt32LE(0), 0x04034b50, 'DOCX must be a valid ZIP');
  const extractedDocx = runtime.extractTextFromDocxBytes(docxBuf);
  const extractedDocxAsync = await runtime.extractTextFromDocxBytesAsync(docxBuf);
  assert.equal(extractedDocxAsync.text, extractedDocx.text);
  const parsed = runtime.parseImportedStudyLines(extractedDocx.text);
  assert.ok(parsed.some(p => p.term === 'resilient' && p.meaningZh.includes('韧性')));
  assert.ok(parsed.some(p => p.term === 'pragmatic' && p.meaningZh.includes('务实')));

  // 2. PPTX 打包与内嵌照片提取
  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const pptxBuf = runtime.buildPptxFromSlidePngs([fakePng, fakePng]);
  assert.equal(pptxBuf.readUInt32LE(0), 0x04034b50, 'PPTX must be a valid ZIP');
  const extractedPptx = runtime.extractFromPptxBytes(pptxBuf);
  assert.equal(extractedPptx.slideCount, 2);
  assert.equal(extractedPptx.images.length, 2);

  // 3. PDF 1.4 封装验证
  const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
  const pdfBuf = runtime.buildPdfFromJpegPages([{ jpeg: fakeJpeg, widthPx: 1240, heightPx: 1754 }]);
  const pdfStr = pdfBuf.toString('latin1');
  assert.ok(pdfStr.startsWith('%PDF-1.4'));
  assert.ok(pdfStr.includes('%%EOF'));

  // 4. 导入到生词本端到端验证（含去重）
  const store = await memoryVault();
  const plugin = store.instance();
  const firstImport = await runtime.importStudyDocument(plugin, {
    scope: 'vocabulary',
    fileName: 'cet6-words.docx',
    bytes: docxBuf,
  });
  assert.equal(firstImport.imported, 2);
  assert.equal(firstImport.skipped, 0);
  assert.equal(plugin.cards.length, 2);

  const secondImport = await runtime.importStudyDocument(plugin, {
    scope: 'vocabulary',
    fileName: 'cet6-words.docx',
    bytes: docxBuf,
  });
  assert.equal(secondImport.imported, 0);
  assert.equal(secondImport.skipped, 2);
});

test('offline fuzzy spell-checker ("猜你可能想搜") catches typos on miss and live typing without network', async () => {
  const { instance } = await memoryVault();
  const plugin = instance();
  plugin.noteView = () => null;
  plugin.settings.port = 1;
  plugin.dictionaries = new runtime.Dictionaries(plugin);

  // 1. Direct correction accuracy on common English typos (transpositions, dropped doubles, vowels, phonetic)
  const typoCases = [
    ['accomodate', 'accommodate'],
    ['recieve', 'receive'],
    ['definately', 'definitely'],
    ['enviroment', 'environment'],
    ['articualte', 'articulate'],
    ['seperate', 'separate'],
    ['fysiology', 'physiology'],
    ['knolege', 'knowledge'],
    ['teh', 'the'],
  ];
  for (const [typo, expected] of typoCases) {
    const res = await plugin.dictionaries.suggest(typo, { mode: 'correction', limit: 5 });
    assert.equal(res.kind, 'correction');
    assert.equal(res.items[0]?.word, expected, `"${typo}" should suggest "${expected}" first (got: ${res.items.map(x => x.word).join(', ')})`);
    assert.ok(res.items[0]?.meaningZh, `"${expected}" suggestion should include compact Chinese gloss`);
  }

  // 2. Garbage input yields zero false positives
  const junk = await plugin.dictionaries.suggest('zzzzunrecordedwordzzzz', { mode: 'correction', limit: 5 });
  assert.equal(junk.items.length, 0);

  // 3. Live typing mode: clean prefix vs automatic mid-word fuzzy correction
  const pref = await plugin.dictionaries.suggest('articul', { mode: 'live', limit: 5 });
  assert.equal(pref.kind, 'prefix');
  assert.ok(pref.items.some(i => i.word === 'articulate'));

  const liveTypo = await plugin.dictionaries.suggest('accomod', { mode: 'live', limit: 5 });
  assert.equal(liveTypo.kind, 'correction');
  assert.equal(liveTypo.items[0]?.word, 'accommodate');

  // 4. End-to-end LookupSession miss -> Did-You-Mean -> click suggestion -> instant success
  const session = new runtime.LookupSession(plugin);
  await session.search('accomodate');
  const missProps = session.props();
  assert.equal(missProps.status, 'miss');
  assert.equal(missProps.suggestionsKind, 'correction');
  assert.equal(missProps.suggestions[0]?.word, 'accommodate');

  await session.search(missProps.suggestions[0].word);
  const okProps = session.props();
  assert.equal(okProps.status, 'success');
  assert.equal(okProps.result?.term, 'accommodate');
  assert.equal(okProps.suggestions.length, 0);
});

test('offline Chinese-to-English reverse lookup returns all matching English words ranked by relevance with round-trip inspection', async () => {
  const { instance } = await memoryVault();
  const plugin = instance();
  plugin.noteView = () => null;
  plugin.settings.port = 1;
  plugin.dictionaries = new runtime.Dictionaries(plugin);

  // 1. Direct reverse search covers all words with core exact meanings ranked at the very top
  const importantRes = await plugin.dictionaries.searchByChinese('重要');
  assert.ok(importantRes.totalCount >= 50, `expected >= 50 matches for 重要, got ${importantRes.totalCount}`);
  assert.equal(importantRes.items.length, importantRes.totalCount, 'full reverse lookup must return ALL matching words');
  assert.ok(importantRes.exactCount >= 10);
  assert.ok(
    importantRes.items.slice(0, 5).some(it => it.word === 'important'),
    `expected "important" in top 5 for 重要, got: ${importantRes.items.slice(0, 8).map(x => x.word).join(', ')}`
  );
  assert.ok(importantRes.items.some(it => it.word === 'significant'));
  assert.ok(importantRes.items.some(it => it.word === 'vital'));
  assert.ok(importantRes.items.some(it => it.word === 'crucial'));

  const appleRes = await plugin.dictionaries.searchByChinese('苹果');
  assert.equal(appleRes.items[0]?.word, 'apple');
  assert.ok(appleRes.totalCount >= 5);

  const catRes = await plugin.dictionaries.searchByChinese('猫');
  assert.equal(catRes.items[0]?.word, 'cat');
  assert.ok(catRes.totalCount >= 10);

  const persistRes = await plugin.dictionaries.searchByChinese('坚持');
  assert.ok(persistRes.items.slice(0, 4).some(it => it.word === 'insist'));
  assert.ok(persistRes.items.slice(0, 4).some(it => it.word === 'persist'));
  assert.ok(persistRes.items.some(it => it.word === 'adhere'));

  // Stem normalization: 重要的 still recalls important & all 重要 entries
  const withDeRes = await plugin.dictionaries.searchByChinese('重要的');
  assert.ok(withDeRes.totalCount >= 50);
  assert.ok(withDeRes.items.slice(0, 5).some(it => it.word === 'important'));

  // 2. End-to-end LookupSession: Chinese query -> reverse view -> inspect English word -> return to reverse -> quick add
  const session = new runtime.LookupSession(plugin);
  await session.search('影响');
  const revProps = session.props();
  assert.equal(revProps.status, 'reverse');
  assert.equal(revProps.reverseResult?.query, '影响');
  assert.ok((revProps.reverseResult?.totalCount || 0) >= 40);
  assert.equal(revProps.reverseResult?.items.length, revProps.reverseResult?.totalCount);
  assert.ok(revProps.reverseResult?.items.slice(0, 6).some(it => it.word === 'affect'));
  assert.ok(revProps.recentQueries.includes('影响'));

  // Inspect a word from reverse list and verify back link + round-trip return
  await session.search('affect', false, false, false, true);
  const inspected = session.props();
  assert.equal(inspected.status, 'success');
  assert.equal(inspected.result?.term, 'affect');
  assert.equal(inspected.reverseBackQuery, '影响');
  assert.equal(inspected.reverseBackCount, revProps.reverseResult?.totalCount);

  session.returnToReverse();
  const returned = session.props();
  assert.equal(returned.status, 'reverse');
  assert.equal(returned.query, '影响');
  assert.equal(returned.reverseResult?.totalCount, revProps.reverseResult?.totalCount);

  // Quick-add from reverse list updates inVocabulary live
  await session.quickAddReverseWord('affect');
  const afterAdd = session.props();
  const affectRow = afterAdd.reverseResult?.items.find(it => it.word === 'affect');
  assert.equal(affectRow?.inVocabulary, true);
});

test('Chinese sentence queries route to ZH->EN sentence translation and auto-retry if local model echoes source text', async (t) => {
  const zhSentence = '内容常涉及勤奋、诚信、节俭和待人处事';
  assert.equal(runtime.isSentenceQuery(zhSentence), true);
  assert.equal(runtime.isChineseLookupQuery(zhSentence), false);
  assert.equal(runtime.isSentenceQuery('好奇心'), false);
  assert.equal(runtime.isChineseLookupQuery('好奇心'), true);

  let callCount = 0;
  const server = http.createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    callCount += 1;
    const payload = JSON.parse(body);
    if (callCount === 1) {
      // Simulate small local model echoing original Chinese inside JSON schema
      assert.ok(payload.format, 'first call uses structured JSON format');
      response.end(JSON.stringify({ message: { content: JSON.stringify({ translation: zhSentence }) } }));
      return;
    }
    // Second call is automatic plain-text retry without JSON schema
    assert.equal(payload.format, undefined);
    assert.equal(payload.messages[1].content, zhSentence);
    response.end(JSON.stringify({
      message: { content: 'The content often involves diligence, integrity, thrift, and interpersonal conduct.' },
    }));
  });
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });

  const { instance } = await memoryVault();
  const plugin = instance();
  plugin.noteView = () => null;
  plugin.settings.port = server.address().port;
  plugin.settings.model = 'qwen2.5:1.5b';
  plugin.dictionaries = new runtime.Dictionaries(plugin);

  const session = new runtime.LookupSession(plugin);
  await session.search(zhSentence);
  const p = session.props();
  assert.equal(callCount, 2, 'echoed Chinese output should trigger automatic plain-text retry');
  assert.equal(p.status, 'success');
  assert.equal(p.result?.kind, 'sentence');
  assert.equal(p.result?.partsOfSpeech.length, 0);
  assert.match(p.result?.senses?.[0]?.meaningZh || '', /diligence.*integrity/i);
});

test('offline Pinyin-to-English lookup guesses Chinese words (zeren -> 责任 -> responsibility/duty), supports homophones/polyphones/lv-lu, and never hijacks English words or typos', async () => {
  // 1. Pinyin syllable segmenter accepts valid Mandarin Pinyin & rejects English typo clusters
  assert.deepEqual(runtime.segmentPinyinSyllables('zeren'), ['ze', 'ren']);
  assert.deepEqual(runtime.segmentPinyinSyllables("ze'ren"), ['ze', 'ren']);
  assert.deepEqual(runtime.segmentPinyinSyllables('shijian'), ['shi', 'jian']);
  assert.deepEqual(runtime.segmentPinyinSyllables('zhongyao'), ['zhong', 'yao']);
  assert.equal(runtime.formatPinyinDisplay('zeren'), "ze'ren");
  assert.equal(runtime.segmentPinyinSyllables('accomodate'), null);
  assert.equal(runtime.segmentPinyinSyllables('enviroment'), null);

  const { instance } = await memoryVault();
  const plugin = instance();
  plugin.noteView = () => null;
  plugin.settings.port = 1;
  plugin.dictionaries = new runtime.Dictionaries(plugin);

  // 2. Direct Pinyin search: zeren -> 责任 -> responsibility / duty
  const zerenRes = await plugin.dictionaries.searchByPinyin('zeren', { limit: 8 });
  assert.ok(zerenRes, 'zeren should match 责任');
  assert.equal(zerenRes.matchMode, 'exact');
  assert.equal(zerenRes.selectedZh, '责任');
  assert.equal(zerenRes.formattedPinyin, "ze'ren");
  assert.ok(
    zerenRes.reverseResult.items.some(it => it.word === 'responsibility' || it.word === 'duty'),
    `expected responsibility/duty for zeren, got: ${zerenRes.reverseResult.items.map(i => i.word).join(', ')}`
  );

  // 3. Polyphone disambiguation & lv/lu aliasing
  const bankRes = await plugin.dictionaries.searchByPinyin('yinhang');
  assert.equal(bankRes?.selectedZh, '银行');
  assert.ok(bankRes.reverseResult.items.some(it => it.word === 'bank'));

  const musicRes = await plugin.dictionaries.searchByPinyin('yinyue');
  assert.equal(musicRes?.selectedZh, '音乐');
  assert.ok(musicRes.reverseResult.items.some(it => it.word === 'music'));

  const greenV = await plugin.dictionaries.searchByPinyin('lvse');
  const greenU = await plugin.dictionaries.searchByPinyin('luse');
  assert.equal(greenV?.selectedZh, '绿色');
  assert.equal(greenU?.selectedZh, '绿色');

  const repeatRes = await plugin.dictionaries.searchByPinyin('chongfu');
  assert.equal(repeatRes?.selectedZh, '重复');
  assert.ok(repeatRes.reverseResult.items.some(it => it.word === 'repeat'));

  // 4. Homophones: shijian returns 时间 / 事件 / 实践
  const shijianRes = await plugin.dictionaries.searchByPinyin('shijian');
  assert.ok(shijianRes?.candidates.some(c => c.zh === '时间'));
  assert.ok(shijianRes?.candidates.some(c => c.zh === '事件'));
  assert.ok(shijianRes?.candidates.some(c => c.zh === '实践'));

  // 5. LookupSession live suggestions ("猜你想搜") while typing zeren & partial prefix zere
  const session = new runtime.LookupSession(plugin);
  session.setQuery('zeren');
  await new Promise(resolve => setTimeout(resolve, 140));
  const liveProps = session.props();
  assert.equal(liveProps.status, 'empty');
  assert.equal(liveProps.suggestionsKind, 'pinyin');
  assert.equal(liveProps.suggestionsPinyinZh, '责任');
  assert.ok(liveProps.suggestions.some(s => s.word === 'responsibility' || s.word === 'duty'));

  // Prefix typing zhongy / shijia already hints 重要 / 时间 before finishing the last letters
  session.setQuery('zhongy');
  await new Promise(resolve => setTimeout(resolve, 140));
  const prefixProps = session.props();
  assert.equal(prefixProps.suggestionsKind, 'pinyin');
  assert.equal(prefixProps.suggestionsPinyinZh, '重要');
  assert.ok(prefixProps.suggestions.some(s => s.word === 'important'));

  // 6. Pressing Enter on zeren opens full reverse view for 责任 with Pinyin metadata
  await session.search('zeren');
  const enterZeren = session.props();
  assert.equal(enterZeren.status, 'reverse');
  assert.equal(enterZeren.reverseResult?.query, '责任');
  assert.equal(enterZeren.reverseResult?.pinyinSourceQuery, 'zeren');
  assert.ok(enterZeren.reverseResult?.items.some(it => it.word === 'responsibility'));

  // 7. Homophone switching in reverse view (shijian -> switch to 实践)
  await session.search('shijian');
  const enterShijian = session.props();
  assert.equal(enterShijian.status, 'reverse');
  assert.ok((enterShijian.reverseResult?.pinyinCandidates?.length || 0) >= 3);
  await session.pickPinyinCandidate('实践', true);
  const switched = session.props();
  assert.equal(switched.status, 'reverse');
  assert.equal(switched.reverseResult?.query, '实践');
  assert.ok(switched.reverseResult?.items.some(it => it.word === 'practice'));
  assert.ok((switched.reverseResult?.pinyinCandidates?.length || 0) >= 3, 'switcher persists after homophone switch');

  // 8. Real English words that look like Pinyin (long, can, song, man) are NEVER hijacked!
  for (const enWord of ['long', 'can', 'song', 'man']) {
    session.setQuery(enWord);
    await new Promise(resolve => setTimeout(resolve, 140));
    const lp = session.props();
    assert.equal(lp.suggestionsKind, 'prefix', `${enWord} live suggestions must stay English prefix`);
    assert.equal(lp.suggestions[0]?.word, enWord);

    await session.search(enWord);
    const sp = session.props();
    assert.equal(sp.status, 'success', `${enWord} Enter search must resolve as English word`);
    assert.equal(sp.result?.term, enWord);
  }

  // 9. English typo correction (accomodate -> accommodate) stays intact with zero Pinyin interference
  session.setQuery('accomodate');
  await new Promise(resolve => setTimeout(resolve, 140));
  const typoLive = session.props();
  assert.equal(typoLive.suggestionsKind, 'correction');
  assert.equal(typoLive.suggestions[0]?.word, 'accommodate');

  await session.search('accomodate');
  const typoMiss = session.props();
  assert.equal(typoMiss.status, 'miss');
  assert.equal(typoMiss.suggestionsKind, 'correction');
  assert.equal(typoMiss.suggestions[0]?.word, 'accommodate');
});

test('word mind-map auto-expands offline CET-4/6/KY graph, supports breadcrumb hops, AI diverge, and selective list/Mermaid insertion without duplication', async (t) => {
  const server = http.createServer(async (request, response) => {
    for await (const _chunk of request) {}
    response.end(JSON.stringify({
      message: {
        content: JSON.stringify({
          syn: ['prying — 过度打探的'],
          ant: ['uninterested — 毫无兴趣的'],
          fam: ['curiously — adv. 好奇地'],
          assoc: ['spark curiosity — 激发好奇心'],
        }),
      },
    }));
  });
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });

  const store = await memoryVault();
  const plugin = store.instance();
  const noteFile = await store.app.vault.create('词网笔记.md', '# 词汇笔记\n');
  plugin.noteView = () => null;
  plugin.settings.port = server.address().port;
  plugin.dictionaries = new runtime.Dictionaries(plugin);

  // 1. Offline 4-branch word mind-map builds instantly for core words
  const graph = await plugin.dictionaries.buildWordMindMap('curious');
  assert.ok(graph, 'expected offline mind-map for curious');
  assert.ok(graph.nodes.some(n => n.group === 'syn' && n.word === 'inquisitive'));
  assert.ok(graph.nodes.some(n => n.group === 'ant' && n.word === 'indifferent'));
  assert.ok(graph.nodes.some(n => n.group === 'fam' && n.word === 'curiosity'));
  assert.ok(graph.nodes.some(n => n.group === 'assoc' && n.word === 'furious'));

  // 2. LookupSession auto-loads mind-map & supports breadcrumb jump
  const session = new runtime.LookupSession(plugin);
  session.initialTarget = { file: noteFile };
  session.target = { file: noteFile };
  await session.search('curious');
  await new Promise(resolve => setTimeout(resolve, 40));
  const p1 = session.props();
  assert.equal(p1.status, 'success');
  assert.equal(p1.result?.wordMindMap?.status, 'ready');
  assert.deepEqual(p1.result?.wordMindMap?.trail, ['curious']);

  // Selective check: pick ONLY 1 synonym (inquisitive) and 1 antonym (indifferent)
  const cbs = session.callbacks(() => {});
  const synNode = p1.result.wordMindMap.nodes.find(n => n.group === 'syn' && n.word === 'inquisitive');
  const antNode = p1.result.wordMindMap.nodes.find(n => n.group === 'ant' && n.word === 'indifferent');
  assert.ok(synNode && antNode);
  cbs.onToggleMindMapNode(p1.result.id, synNode.id);
  cbs.onToggleMindMapNode(p1.result.id, antNode.id);

  // 3. Selective list insertion writes ONLY checked nodes (not unchecked ones like nosy / furious)
  await cbs.onInsertSelectedMindMap(session.props().result, 'note', 'list');
  const mdList = store.contents.get(noteFile.path);
  assert.match(mdList, /### curious/);
  assert.match(mdList, /- \*\*近义辨析\*\*：/);
  assert.match(mdList, /\*\*inquisitive\*\*/);
  assert.match(mdList, /- \*\*反义对照\*\*：/);
  assert.match(mdList, /\*\*indifferent\*\*/);
  assert.ok(!mdList.includes('**furious**'), 'unchecked node furious must NOT be inserted');

  // 4. Selective Mermaid insertion adds a valid mindmap fence and updates in place on re-selection without duplication
  await cbs.onInsertSelectedMindMap(session.props().result, 'note', 'mermaid');
  const mdMermaid1 = store.contents.get(noteFile.path);
  assert.equal((mdMermaid1.match(/```mermaid/g) || []).length, 1);
  assert.match(mdMermaid1, /mindmap\n  root\(\(curious\)\)/);
  assert.match(mdMermaid1, /inquisitive/);
  assert.match(mdMermaid1, /indifferent/);

  const famNode = session.props().result.wordMindMap.nodes.find(n => n.group === 'fam' && n.word === 'curiosity');
  assert.ok(famNode);
  cbs.onToggleMindMapNode(session.props().result.id, famNode.id);
  await cbs.onInsertSelectedMindMap(session.props().result, 'note', 'mermaid');
  const mdMermaid2 = store.contents.get(noteFile.path);
  assert.equal((mdMermaid2.match(/```mermaid/g) || []).length, 1, 're-inserting Mermaid updates in place without duplicating');
  assert.match(mdMermaid2, /curiosity/);

  // 5. Optional AI diverge merges new nodes while keeping existing selections
  await session.divergeMindMapAi(session.props().result);
  const afterAi = session.props().result.wordMindMap;
  assert.equal(afterAi.aiEnhanced, true);
  assert.ok(afterAi.nodes.some(n => n.word === 'prying'));
  assert.ok(afterAi.nodes.some(n => n.word === 'spark curiosity'));
  assert.equal(afterAi.nodes.find(n => n.id === synNode.id)?.selected, true);

  // 6. Clicking a mind-map node jumps, exposes back-to-previous-mindmap props, and 1-tap Mermaid works even with 0 blue dots checked
  cbs.onJumpMindMapWord('inquisitive');
  await new Promise(resolve => setTimeout(resolve, 60));
  const p2 = session.props();
  assert.equal(p2.result?.term, 'inquisitive');
  assert.deepEqual(p2.result?.wordMindMap?.trail, ['curious', 'inquisitive']);
  assert.equal(p2.mindMapBackWord, 'curious');
  assert.equal(p2.mindMapRootWord, 'curious');
  await cbs.onInsertSelectedMindMap(p2.result, 'note', 'mermaid', ['syn', 'ant']);
  const mdOneTap = store.contents.get(noteFile.path);
  assert.match(mdOneTap, /### inquisitive/);
  assert.match(mdOneTap, /root\(\(inquisitive\)\)/);

  // Returning to curious restores curious mind-map and clears back bar
  cbs.onJumpMindMapWord('curious');
  await new Promise(resolve => setTimeout(resolve, 60));
  const pBack = session.props();
  assert.equal(pBack.result?.term, 'curious');
  assert.deepEqual(pBack.result?.wordMindMap?.trail, ['curious']);
  assert.equal(pBack.mindMapBackWord, null);

  // 6b. Clicking a star -> "添加到派生词" appends directly to entry.derivatives and writes cleanly into note on onInsertToNote without duplicating into synonyms
  const eagerNode = pBack.result.wordMindMap.nodes.find(n => n.group === 'syn' && n.word === 'eager');
  assert.ok(eagerNode);
  cbs.onToggleMindMapDerivative(pBack.result.id, eagerNode.id);
  const pAfterDeriv = session.props();
  assert.equal(pAfterDeriv.result.wordMindMap.nodes.find(n => n.id === eagerNode.id)?.inDerivatives, true);
  assert.ok(pAfterDeriv.result.derivatives.some(d => d.word === 'eager'));
  await cbs.onInsertToNote(pAfterDeriv.result);
  const mdAfterDeriv = store.contents.get(noteFile.path);
  assert.match(mdAfterDeriv, /- \*\*派生词\*\*：[\s\S]*\*\*eager\*\*/);

  // 7. Strict DOM smoke render of createLookupView + compact starfield card + fullscreen overlay (catches invalid classList.add tokens & SVG errors)
  const makeStrictClassList = () => {
    const set = new Set();
    const check = tok => {
      if (!tok || /\s/.test(tok)) {
        throw new Error(`InvalidCharacterError: invalid classList token "${tok}"`);
      }
    };
    return {
      add(...tokens) { for (const t of tokens) { check(t); set.add(t); } },
      remove(...tokens) { for (const t of tokens) { check(t); set.delete(t); } },
      toggle(tok, force) { check(tok); const on = force === undefined ? !set.has(tok) : Boolean(force); if (on) set.add(tok); else set.delete(tok); return on; },
      contains(tok) { return set.has(tok); },
    };
  };
  const makeNode = tag => {
    const listeners = new Map();
    const node = {
      tagName: String(tag).toUpperCase(),
      children: [],
      attributes: new Map(),
      dataset: {},
      className: '',
      textContent: '',
      hidden: false,
      disabled: false,
      classList: makeStrictClassList(),
      appendChild(child) { this.children.push(child); return child; },
      append(...items) { for (const it of items) this.children.push(it); },
      replaceChildren(...items) { this.children = [...items]; },
      setAttribute(k, v) { this.attributes.set(k, String(v)); },
      getAttribute(k) { return this.attributes.get(k) ?? null; },
      addEventListener(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, []); listeners.get(ev).push(fn); },
      removeEventListener() {},
      dispatchClick() { for (const fn of (listeners.get('click') || [])) fn({ stopPropagation() {}, preventDefault() {} }); },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { width: 1080, height: 620, left: 0, top: 0 }; },
      remove() {},
    };
    return node;
  };
  const findByClass = (root, cls) => {
    if (!root || typeof root !== 'object') return null;
    if (String(root.className || '').split(/\s+/).includes(cls)) return root;
    for (const ch of (root.children || [])) {
      const hit = findByClass(ch, cls);
      if (hit) return hit;
    }
    return null;
  };
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const bodyEl = makeNode('body');
  globalThis.document = {
    body: bodyEl,
    createElement: tag => makeNode(tag),
    createElementNS: (_ns, tag) => makeNode(tag),
    createTextNode: text => ({ nodeType: 3, textContent: String(text) }),
    addEventListener() {},
    removeEventListener() {},
    activeElement: null,
  };
  globalThis.window = { setTimeout, clearTimeout };
  try {
    const view = runtime.CiyuUI.createLookupView(p2, cbs);
    const miniCanvas = findByClass(view.element, 'ciyu-og-mini-canvas');
    assert.ok(miniCanvas, 'compact starfield card must render Obsidian Graph style mini canvas');
    const fsTrigger = findByClass(view.element, 'ciyu-mm-fs-trigger');
    assert.ok(fsTrigger, 'compact starfield card must render fullscreen trigger button');
    fsTrigger.dispatchClick();
    const overlay = bodyEl.children.find(c => String(c.className || '').includes('ciyu-og-fs-backdrop'));
    assert.ok(overlay, 'clicking fullscreen trigger must mount fullscreen starfield overlay on document.body');
    assert.ok(findByClass(overlay, 'ciyu-og-dock'), 'fullscreen overlay must render floating bottom glass dock');
    assert.ok(findByClass(overlay, 'ciyu-og-corner-pill'), 'fullscreen overlay must render corner category legend pills');
    view.update(pBack);
    view.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});


test('noun countability (cn/un) classifies curated, uncountable, regular nouns, infers context hint, and writes ONLY selected scenarios to notes with dedup merge', async () => {
  const store = await memoryVault();
  const plugin = store.instance();
  plugin.noteView = () => null;
  plugin.dictionaries = new runtime.Dictionaries(plugin);
  await plugin.dictionaries.load('common');

  // 1. Curated cn/un noun with context sentence hint
  const expHit = await plugin.dictionaries.find('experience', 'It was an unforgettable experience for our team.');
  assert.ok(expHit, 'experience should exist in common pack');
  const expInfo = await plugin.dictionaries.analyzeNounCountability(expHit.entry, 'It was an unforgettable experience for our team.');
  assert.equal(expInfo.badge, 'cn/un');
  assert.equal(expInfo.source, 'curated');
  assert.equal(expInfo.contextHint?.tag, 'cn');
  assert.equal(expInfo.scenarios.length, 2);
  assert.ok(expInfo.scenarios.some(s => s.tag === 'un' && s.meaningZh.includes('经验')));
  assert.ok(expInfo.scenarios.some(s => s.tag === 'cn' && s.meaningZh.includes('经历')));
  assert.ok(expInfo.scenarios.every(s => s.selected === false), 'scenarios default to unselected');

  // 2. Curated pure uncountable noun
  const infoHit = await plugin.dictionaries.find('information', 'We need more information.');
  const infoState = await plugin.dictionaries.analyzeNounCountability(infoHit.entry, '');
  assert.equal(infoState.badge, 'un');
  assert.equal(infoState.scenarios[0].tag, 'un');

  // 3. Non-noun word must NOT get a cn/un badge
  const curHit = await plugin.dictionaries.find('curious', '');
  const curState = await plugin.dictionaries.analyzeNounCountability(curHit.entry, '');
  assert.equal(curState, null);

  // 4. Regular countable noun via dictionary plural form + plural inflection rule classification (+s / +es / -ies / -ves / irregular / same)
  const stuHit = await plugin.dictionaries.find('student', '');
  const stuState = await plugin.dictionaries.analyzeNounCountability(stuHit.entry, '');
  assert.equal(stuState.badge, 'cn');
  assert.equal(stuState.pluralForm, 'students');

  // Verify plural inflection rule classifier across all English plural patterns
  const ruleS = runtime.CiyuUI.analyzeNounPluralRule('student', 'students', 'cn');
  assert.equal(ruleS.kind, 's');
  assert.equal(ruleS.shortTag, '+s');
  assert.equal(ruleS.stem, 'student');
  assert.equal(ruleS.ending, 's');

  const ruleVowelY = runtime.CiyuUI.analyzeNounPluralRule('survey', 'surveys', 'cn');
  assert.equal(ruleVowelY.kind, 's');
  assert.ok(ruleVowelY.explanation.includes('元音字母 + y'));

  const ruleEs = runtime.CiyuUI.analyzeNounPluralRule('glass', 'glasses', 'cn/un');
  assert.equal(ruleEs.kind, 'es');
  assert.equal(ruleEs.shortTag, '+es');
  assert.equal(ruleEs.stem, 'glass');
  assert.equal(ruleEs.ending, 'es');

  const ruleIes = runtime.CiyuUI.analyzeNounPluralRule('policy', 'policies', 'cn');
  assert.equal(ruleIes.kind, 'ies');
  assert.equal(ruleIes.shortTag, '-ies');
  assert.equal(ruleIes.stem, 'polic');
  assert.equal(ruleIes.ending, 'ies');

  const ruleVes = runtime.CiyuUI.analyzeNounPluralRule('life', 'lives', 'cn/un');
  assert.equal(ruleVes.kind, 'ves');
  assert.equal(ruleVes.shortTag, '-ves');
  assert.equal(ruleVes.stem, 'li');
  assert.equal(ruleVes.ending, 'ves');

  const ruleIsEs = runtime.CiyuUI.analyzeNounPluralRule('crisis', 'crises', 'cn');
  assert.equal(ruleIsEs.kind, 'is_es');
  assert.equal(ruleIsEs.stem, 'cris');
  assert.equal(ruleIsEs.ending, 'es');

  const ruleIrreg = runtime.CiyuUI.analyzeNounPluralRule('child', 'children', 'cn');
  assert.equal(ruleIrreg.kind, 'irregular');
  assert.equal(ruleIrreg.stem, 'child');
  assert.equal(ruleIrreg.ending, 'ren');

  const ruleSame = runtime.CiyuUI.analyzeNounPluralRule('fish', 'fish / fishes', 'cn/un');
  assert.equal(ruleSame.kind, 'same');
  assert.equal(ruleSame.shortTag, '同形');
  assert.deepEqual(ruleSame.altPlurals, ['fishes']);

  const ruleNone = runtime.CiyuUI.analyzeNounPluralRule('information', undefined, 'un');
  assert.equal(ruleNone.kind, 'none');
  assert.equal(ruleNone.ruleLabel, '无复数');

  // Verify offline fallback plural generator produces -ies / -es / -ves / irregular instead of naive +s
  const policyState = await plugin.dictionaries.analyzeNounCountability({ term: 'subsidy', translation: 'n. 补贴' }, '');
  assert.equal(policyState.pluralForm, 'subsidies');
  const boxState = await plugin.dictionaries.analyzeNounCountability({ term: 'watch', translation: 'n. 手表' }, '');
  assert.equal(boxState.pluralForm, 'watches');
  const leafState = await plugin.dictionaries.analyzeNounCountability({ term: 'leaf', translation: 'n. 树叶' }, '');
  assert.equal(leafState.pluralForm, 'leaves');
  const tomatoState = await plugin.dictionaries.analyzeNounCountability({ term: 'tomato', translation: 'n. 西红柿' }, '');
  assert.equal(tomatoState.pluralForm, 'tomatoes');

  // 5. Session end-to-end: inserting with 0 selected scenarios writes NO 可数性 line; selecting 1 writes ONLY that 1; selecting 2nd merges cleanly without duplicate heading
  const noteFile = await store.app.vault.create('notes/grammar.md', '# Grammar Notes\n\n');
  const target = { file: noteFile, source: noteFile.path };
  const session = new runtime.LookupSession(plugin, {
    term: 'experience',
    context: 'It was an unforgettable experience for our team.',
  });
  await session.search('experience');
  await new Promise(r => setTimeout(r, 40));
  session.target = target;
  const p0 = session.props();
  assert.equal(p0.result?.nounCountability?.badge, 'cn/un');

  const cbs = session.callbacks(() => {});
  // Insert with 0 scenarios selected -> must NOT add 可数性
  await cbs.onInsertToNote(p0.result, noteFile.path);
  let noteContent = store.contents.get(noteFile.path);
  assert.ok(noteContent.includes('### experience'), 'word entry must be inserted into note');
  assert.ok(!noteContent.includes('**可数性**'), 'unselected scenarios must not be written to note');

  // Select scenario 0 (un 经验) and write via popover action
  const sc0 = p0.result.nounCountability.scenarios[0];
  const sc1 = p0.result.nounCountability.scenarios[1];
  cbs.onToggleCountabilityScenario(p0.result.id, sc0.id);
  const p1 = session.props();
  assert.equal(p1.result.nounCountability.scenarios[0].selected, true);
  assert.equal(p1.result.nounCountability.scenarios[1].selected, false);
  await cbs.onInsertSelectedCountability(p1.result, 'note');
  noteContent = store.contents.get(noteFile.path);
  assert.ok(noteContent.includes('- **可数性**：'), 'selected scenario must be written under 可数性');
  assert.ok(noteContent.includes('**un** — 经验'), 'selected un scenario must appear');
  assert.ok(!noteContent.includes('一次经历'), 'unselected cn scenario must NOT appear');

  // Now also select scenario 1 (cn 一次经历) and merge into the same word block
  cbs.onToggleCountabilityScenario(p1.result.id, sc1.id);
  const p2 = session.props();
  await cbs.onInsertSelectedCountability(p2.result, 'note');
  noteContent = store.contents.get(noteFile.path);
  assert.equal((noteContent.match(/^### experience$/gm) || []).length, 1, 'merging must not duplicate word heading');
  assert.ok(noteContent.includes('**un** — 经验'));
  assert.ok(noteContent.includes('**cn** — 一次经历'));

  // 6. Strict DOM smoke render of badge + popover click
  const makeNode = (tag) => {
    const node = {
      tagName: String(tag).toUpperCase(),
      children: [],
      attributes: {},
      dataset: {},
      style: { setProperty() {} },
      listeners: {},
      textContent: '',
      _className: '',
      get className() { return this._className; },
      set className(v) { this._className = String(v || ''); },
      classList: {
        add(...tokens) {
          for (const t of tokens) {
            if (!t || /\s/.test(t)) throw new Error('DOMTokenList InvalidCharacterError: ' + JSON.stringify(t));
            const cur = node._className.split(/\s+/).filter(Boolean);
            if (!cur.includes(t)) cur.push(t);
            node._className = cur.join(' ');
          }
        },
        remove(...tokens) {
          const cur = node._className.split(/\s+/).filter(Boolean).filter(x => !tokens.includes(x));
          node._className = cur.join(' ');
        },
        toggle(t, force) {
          if (force) this.add(t); else this.remove(t);
        },
        contains(t) { return node._className.split(/\s+/).includes(t); },
      },
      setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'class') this._className = String(v); },
      get childNodes() { return this.children; },
      get firstChild() { return this.children[0] || null; },
      insertBefore(n, ref) {
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, n);
        else this.children.push(n);
        return n;
      },
      cloneNode() { return makeNode(this.tagName); },
      getBoundingClientRect() { return { left: 0, top: 0, width: 60, height: 28, right: 60, bottom: 28 }; },
      appendChild(c) { this.children.push(c); return c; },
      append(...items) { for (const i of items) this.children.push(i); },
      replaceChildren(...items) { this.children = [...items]; },
      remove() {
        if (bodyEl.children.includes(this)) {
          bodyEl.children = bodyEl.children.filter(c => c !== this);
        }
      },
      addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
      removeEventListener() {},
      dispatchClick() { for (const fn of (this.listeners.click || [])) fn({ stopPropagation() {}, preventDefault() {}, target: this }); },
      querySelector() { return null; },
      querySelectorAll() { return []; },
    };
    return node;
  };
  const findByClass = (root, cls) => {
    if (!root || typeof root !== 'object') return null;
    if (String(root.className || '').split(/\s+/).includes(cls)) return root;
    for (const ch of (root.children || [])) {
      const hit = findByClass(ch, cls);
      if (hit) return hit;
    }
    return null;
  };
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const bodyEl = makeNode('body');
  globalThis.document = {
    body: bodyEl,
    createElement: tag => makeNode(tag),
    createElementNS: (_ns, tag) => makeNode(tag),
    createTextNode: text => ({ nodeType: 3, textContent: String(text), cloneNode() { return { nodeType: 3, textContent: String(text) }; } }),
    addEventListener() {},
    removeEventListener() {},
    activeElement: null,
  };
  globalThis.window = {
    setTimeout,
    clearTimeout,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    addEventListener() {},
    removeEventListener() {},
  };
  try {
    const card = runtime.CiyuUI.createResultCard(
      { entry: p2.result, targetNotePath: noteFile.path, detailsExpanded: true },
      cbs
    );
    const badge = findByClass(card.element, 'ciyu-cn-badge');
    assert.ok(badge, 'noun entry must render cn/un badge beside headword');
    assert.ok(findByClass(badge, 'ciyu-cn-plural-tag'), 'cn/un badge must display compact plural rule tag');
    let docKeydown = null;
    const origAdd = globalThis.document.addEventListener;
    globalThis.document.addEventListener = (ev, fn) => { if (ev === 'keydown') docKeydown = fn; };
    badge.dispatchClick();
    globalThis.document.addEventListener = origAdd;
    const pop = bodyEl.children.find(c => String(c.className || '').includes('ciyu-cn-popover-backdrop'));
    assert.ok(pop, 'clicking cn/un badge must open scenario popover');
    assert.ok(findByClass(pop, 'ciyu-cn-plural-card'), 'popover must render plural inflection rule card');
    assert.ok(findByClass(pop, 'ciyu-cn-plural-ending'), 'popover must highlight plural suffix ending');
    assert.ok(findByClass(pop, 'ciyu-cn-scenario'), 'popover must list selectable countability scenarios');

    // Verify Escape stops propagation so parent SelectionPopover does not close
    let escStopped = false;
    assert.equal(typeof docKeydown, 'function');
    docKeydown({ key: 'Escape', preventDefault() {}, stopPropagation() { escStopped = true; } });
    assert.equal(escStopped, true, 'CountabilityPopover Escape must stopPropagation');
    assert.equal(bodyEl.children.length, 0, 'Escape must close countability popover');

    // Verify VocabularyView renders countability mini-tag & saved scenario list
    const vocabView = runtime.CiyuUI.createVocabularyView({
      items: [{
        id: 'c1',
        word: 'experience',
        partOfSpeech: 'n.',
        meaningZh: '经验；经历',
        countability: ['un · 经验（抽象总称）', 'cn · 经历（具体某次）'],
        nextReviewLabel: '明天',
        dueToday: true,
        createdAt: new Date().toISOString(),
      }],
      searchQuery: '',
      dueTodayCount: 1,
    });
    assert.ok(findByClass(vocabView.element, 'ciyu-cn-mini-tag'), 'VocabularyView must render cn/un mini tag');
    assert.ok(findByClass(vocabView.element, 'ciyu-vocab-cn-list'), 'VocabularyView must render saved countability list');
    vocabView.destroy();

    // Verify ReviewView (revealed) renders countability box
    globalThis.window.requestAnimationFrame = () => 0;
    const reviewView = runtime.CiyuUI.createReviewView({
      status: 'active',
      mode: 'word',
      revealed: true,
      currentIndex: 0,
      totalCount: 1,
      currentCard: {
        id: 'c1',
        word: 'experience',
        partOfSpeech: 'n.',
        meaningZh: '经验；经历',
        countability: ['un · 经验（抽象总称）', 'cn · 经历（具体某次）'],
        sourceSentence: 'She gained valuable experience.',
        intervals: { again: '本轮回炉', hard: '1天', good: '3天', easy: '6天' },
      },
    });
    assert.ok(findByClass(reviewView.element, 'ciyu-review-cn-box'), 'ReviewView must render countability box when revealed');
    reviewView.destroy();

    // Verify EntryEditorModal includes countability field
    const editorModal = runtime.CiyuUI.createEntryEditorModal({
      open: true,
      title: '编辑词条',
      values: {
        term: 'experience',
        translation: '经验；经历',
        pronunciation: '/ɪkˈspɪəriəns/',
        partOfSpeech: 'n.',
        countability: 'un · 经验（抽象总称）',
        otherMeanings: '',
        derivatives: '',
        phrases: '',
        roots: '',
        examples: '',
        forms: '',
        context: '',
        note: '',
      },
    });
    const findText = (node, needle) => {
      if (!node || typeof node !== 'object') return false;
      if (String(node.textContent || '').includes(needle) || String(node.value || '').includes(needle)) return true;
      return (node.children || []).some(ch => findText(ch, needle));
    };
    assert.ok(findText(editorModal.element, '可数性（cn / un）'), 'EntryEditorModal must include countability field label');
    assert.ok(findText(editorModal.element, 'un · 经验（抽象总称）'), 'EntryEditorModal must populate countability value');
    editorModal.destroy();

    card.destroy();
    assert.equal(bodyEl.children.length, 0, 'destroying result card must clean up popover');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});


test('Plans 1–10 engines: context sense ranking, offline sentence breakdown, examiner grading, weekly insight report, and debounced commit', async () => {
  // 1. Plan 4c: Context-aware sense ranking ("本句义")
  const senses = [
    { partOfSpeech: 'n.', meaningZh: '地址；住址' },
    { partOfSpeech: 'v.', meaningZh: '处理，解决；应对' },
    { partOfSpeech: 'v.', meaningZh: '向…发表演说' },
  ];
  const ranked1 = runtime.rankSensesByContext('address', senses, 'Governments must address the climate crisis urgently.');
  assert.equal(ranked1[0].isContextMatch, true);
  assert.match(ranked1[0].meaningZh, /处理|解决/);

  const ranked2 = runtime.rankSensesByContext('address', senses, 'The president will address the audience tonight.');
  assert.equal(ranked2[0].isContextMatch, true);
  assert.match(ranked2[0].meaningZh, /演说/);

  // 2. Plan 4d: 0ms offline long-sentence breakdown
  const bd = runtime.analyzeSentenceBreakdownOffline(
    'Although the economic transition posed substantial challenges, policymakers which embraced renewable innovation ultimately achieved remarkable resilience.',
    w => ({ word: w, meaningZh: `释义:${w}`, examBoost: 5 })
  );
  assert.equal(bd.status, 'ready');
  assert.equal(bd.source, 'offline');
  assert.ok(bd.clauses.length >= 2, 'should split into multiple readable clauses');
  assert.ok(bd.clauses.some(c => c.role.includes('从句')), 'should identify subordinate clause');
  assert.ok(bd.keyWords.length >= 2, 'should surface key exam words');

  // 3. Plan 8: 0ms offline writing/translation examiner diagnostics
  const grade = runtime.gradeExamWritingOffline({
    kind: 'writing',
    draftText: 'More and more people think technology is very important. However, i believe we must strike a balance.',
  });
  assert.equal(grade.status, 'ready');
  assert.ok(grade.score >= 4 && grade.score <= 15);
  assert.ok(grade.issues.length >= 1, 'should catch lowercase i / low word count');
  assert.ok(grade.upgrades.length >= 1, 'should suggest upgrading very important / more and more');
  assert.ok(grade.expressions.length >= 1, 'should offer high-score phrases');

  // 4. Plan 6 + 10: examSourceLabel preservation & weekly insight report
  const examEntry = runtime.entryFields({
    term: 'resilience',
    translation: '韧性；恢复力',
    context: 'Community resilience proved decisive.',
    examSourceLabel: '2026 年 6 月六级真题 · 第 1 套 · 阅读',
  });
  assert.equal(examEntry.examSourceLabel, '2026 年 6 月六级真题 · 第 1 套 · 阅读');

  const now = Date.now();
  const report = runtime.computeWeeklyInsightReport({
    cards: [
      { id: 'c1', term: 'ubiquitous', translation: '无处不在的', created: now - 3600_000, lapses: 3, reviews: [{ at: now - 1000, grade: 'again' }] },
      { id: 'c2', term: 'mitigate', translation: '缓解', created: now - 7200_000, lapses: 0, reviews: [{ at: now - 2000, grade: 'good' }] },
    ],
    mistakes: [
      { id: 'm1', questionType: 'matching', status: 'reviewing' },
      { id: 'm2', questionType: 'matching', status: 'reviewing' },
      { id: 'm3', questionType: 'listening', status: 'mastered' },
    ],
  });
  assert.equal(report.newWordsCount, 2);
  assert.equal(report.reviewedCount, 2);
  assert.equal(report.masteryRatePct, 50);
  assert.equal(report.weakestSection.label, '段落信息匹配');
  assert.equal(report.stubbornWords[0].word, 'ubiquitous');

  // 5. Plan 3: commitDebounced coalesces writes & flushPendingSave commits cleanly
  const store = await memoryVault();
  const plugin = store.instance();
  plugin.commitDebounced(d => { d.settings.miniPeekBar = false; }, [], 500);
  plugin.commitDebounced(d => { d.settings.autoWideExam = true; }, [], 500);
  assert.equal(plugin.settings.miniPeekBar, false);
  assert.equal(plugin.settings.autoWideExam, true);
  await plugin.flushPendingSave();
  const reloaded = store.instance();
  assert.equal(reloaded.settings.miniPeekBar, false);
  assert.equal(reloaded.settings.autoWideExam, true);

  // 6. Short Chinese phrase translation guard (e.g. "高端制造" encyclopedia bloat + loop)
  const bloated = "The term 'high-end manufacturing' refers to the production of goods that are of high quality. It is often associated with electronics. The term 'high-end manufacturing' refers to the production of goods that are of high quality.";
  assert.equal(runtime.sanitizeTranslationOutput('高端制造', bloated, true), 'high-end manufacturing');
  assert.equal(runtime.isValidTranslationOutput('高端制造', 'high-end manufacturing', true), true);
  assert.equal(runtime.isValidTranslationOutput('高端制造', bloated, true), false);
});

test('P0/P1 audit regressions: commit/commitDebounced concurrency, TodayHub ctrl methods, exam-progress persistence, and empty-archive weekly report', async () => {
  // 1. Bug 2: commitDebounced arriving while commit() is awaiting saveData must NOT be overwritten
  const store = await memoryVault();
  const plugin = store.instance();
  let releaseSave;
  const origSave = plugin.saveData.bind(plugin);
  let blockFirst = true;
  plugin.saveData = async payload => {
    if (blockFirst) {
      blockFirst = false;
      await new Promise(resolve => { releaseSave = resolve; });
    }
    return origSave(payload);
  };
  const commitPromise = plugin.commit(d => { d.settings.autoWideExam = true; }, []);
  // Wait a microtask so commit() enters saveData
  await new Promise(r => setTimeout(r, 5));
  plugin.commitDebounced(d => { d.settings.miniPeekBar = false; }, [], 200);
  releaseSave();
  await commitPromise;
  assert.equal(plugin.settings.autoWideExam, true, 'commit change must persist');
  assert.equal(plugin.settings.miniPeekBar, false, 'in-flight commit must NOT wipe concurrent commitDebounced mutation');
  await plugin.flushPendingSave();
  assert.equal(store.instance().settings.miniPeekBar, false, 'flushed disk state must preserve debounced mutation');

  // 2. Bug 1 + Opt 1: Cet6StudyController setSubView / setActiveSection + exam-progress round-trip
  const memFiles = new Map();
  plugin.manifest = { id: 'ciyu-study', dir: '.obsidian/plugins/ciyu-study' };
  plugin.app.vault.adapter = {
    exists: async p => memFiles.has(p),
    read: async p => memFiles.get(p),
    write: async (p, content) => { memFiles.set(p, content); },
  };
  const ctrl = new runtime.Cet6StudyController(plugin);
  plugin.cet6Controller = ctrl;
  ctrl.activePaperId = '202606-1';
  ctrl.setActiveSection('careful_reading');
  ctrl.setSubView('mistakes');
  assert.equal(ctrl.activePaperSection, 'careful_reading');
  assert.equal(ctrl.subView, 'mistakes');
  ctrl.userAnswers('202606-1').set(46, 'A');
  ctrl.userAnswers('202606-1').set(47, 'B');
  const hub = plugin.computeTodayHub();
  assert.equal(hub.resumeExam?.paperId, '202606-1');
  assert.equal(hub.resumeExam?.lastSection, 'careful_reading');
  assert.equal(hub.resumeExam?.answeredCount, 2);
  await ctrl.flushExamProgress();
  // Reload into a fresh controller instance
  const ctrl2 = new runtime.Cet6StudyController(plugin);
  await ctrl2.loadExamProgress();
  assert.equal(ctrl2.activePaperSection, 'careful_reading');
  assert.equal(ctrl2.userAnswers('202606-1').get(46), 'A');
  assert.equal(ctrl2.userAnswers('202606-1').get(47), 'B');
  ctrl.destroy();
  ctrl2.destroy();

  // 3. ArchiveView interactive root/derivative candidate picker
  let savedPatch = null;
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const makeTestNode = tag => {
    const listeners = new Map();
    return {
      tagName: String(tag).toUpperCase(),
      children: [],
      attributes: new Map(),
      dataset: {},
      style: { setProperty() {}, removeProperty() {} },
      className: '',
      textContent: '',
      value: '',
      hidden: false,
      disabled: false,
      classList: {
        add(...t) { this._s ??= new Set(); t.forEach(x => this._s.add(x)); },
        remove(...t) { this._s ??= new Set(); t.forEach(x => this._s.delete(x)); },
        toggle(x, f) { this._s ??= new Set(); const on = f === undefined ? !this._s.has(x) : Boolean(f); if (on) this._s.add(x); else this._s.delete(x); return on; },
        contains(x) { return Boolean(this._s?.has(x)); },
      },
      appendChild(c) { this.children.push(c); return c; },
      append(...items) { for (const it of items) this.children.push(it); },
      replaceChildren(...items) { this.children = [...items]; },
      setAttribute(k, v) { this.attributes.set(k, String(v)); },
      getAttribute(k) { return this.attributes.get(k) ?? null; },
      addEventListener(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, []); listeners.get(ev).push(fn); },
      removeEventListener() {},
      dispatch(ev, payload = { stopPropagation() {}, preventDefault() {} }) {
        for (const fn of (listeners.get(ev) || [])) fn(payload);
      },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      remove() {},
    };
  };
  const nodeText = n => {
    if (!n) return '';
    if (typeof n === 'string') return n;
    let out = n.textContent || '';
    for (const c of (n.children || [])) out += nodeText(c);
    return out;
  };
  globalThis.document = {
    body: makeTestNode('body'),
    createElement: tag => makeTestNode(tag),
    createElementNS: (_ns, tag) => makeTestNode(tag),
    createTextNode: text => ({ nodeType: 3, textContent: String(text) }),
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.window = { setTimeout, clearTimeout };
  try {
    const archiveHost = runtime.CiyuUI.createArchiveView(
      {
        groups: [
          {
            date: '2026-12-10',
            notePath: '英语学习/每日归档/2026-12-10.md',
            entries: [
              {
                id: 'e-authentic',
                term: 'authentic',
                phonetic: "/ɔː'θentɪk/",
                partOfSpeech: 'adj.',
                meaningZh: '真实的，可信的',
                roots: [],
                derivatives: [],
                inVocabulary: false,
              },
            ],
          },
        ],
      },
      {
        onSuggestEntryMorphemes: async () => ({
          roots: ['auth-（作者/权威）', '-ic（形容词后缀）'],
          derivatives: ['authenticity — n. 真实性', 'authenticate — v. 证明…是真实的'],
          sourceLabel: '离线词库构词分析',
        }),
        onUpdateEntryMeta: async (_notePath, _term, patch) => {
          savedPatch = patch;
        },
      }
    );
    const findButtons = (node, pred, out = []) => {
      if (!node || typeof node !== 'object') return out;
      if (node.tagName === 'BUTTON' && pred(node)) out.push(node);
      for (const c of (node.children || [])) findButtons(c, pred, out);
      return out;
    };
    const openBtn = findButtons(archiveHost.element, b => nodeText(b).includes('词根/派生'))[0];
    assert.ok(openBtn, 'should render + 词根/派生 button');
    openBtn.dispatch('click');
    await new Promise(r => setTimeout(r, 15));
    const chips = findButtons(archiveHost.element, b => (b.className || '').includes('ciyu-morpheme-module'));
    assert.equal(chips.length, 4, 'should render 2 root chips + 2 derivative chips');
    // User picks ONLY 1 root and 1 derivative
    chips[0].dispatch('click');
    const chipsAfter = findButtons(archiveHost.element, b => (b.className || '').includes('ciyu-morpheme-module'));
    chipsAfter[2].dispatch('click');
    const form = (function findForm(node) {
      if (!node || typeof node !== 'object') return null;
      if (node.tagName === 'FORM') return node;
      for (const c of (node.children || [])) {
        const f = findForm(c);
        if (f) return f;
      }
      return null;
    })(archiveHost.element);
    assert.ok(form, 'should render inline morpheme form');
    form.dispatch('submit', { preventDefault() {} });
    await new Promise(r => setTimeout(r, 15));
    assert.deepEqual(savedPatch, {
      roots: ['auth-（作者/权威）'],
      derivatives: ['authenticity — n. 真实性'],
    });
    archiveHost.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('iPad Apple Pencil: tap selects single word and drag selects multi-word long sentence even across exam prose', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevElement = globalThis.Element;
  const prevNode = globalThis.Node;

  class MockNode {
    constructor(nodeType) { this.nodeType = nodeType; }
  }
  class MockElement extends MockNode {
    constructor(tag, className = '') {
      super(1);
      this.tagName = String(tag).toUpperCase();
      this.className = className;
      this.children = [];
      this.childNodes = this.children;
      this.parentElement = null;
      this.isConnected = true;
      this.dataset = {};
      this.style = { setProperty() {}, removeProperty() {} };
      this._attrs = new Map();
      this._classes = new Set(String(className).split(/\s+/).filter(Boolean));
      this._listeners = new Map();
      this.classList = {
        add: (...c) => c.forEach(x => this._classes.add(x)),
        remove: (...c) => c.forEach(x => this._classes.delete(x)),
        toggle: (x, f) => { const on = f === undefined ? !this._classes.has(x) : Boolean(f); if (on) this._classes.add(x); else this._classes.delete(x); return on; },
        contains: x => this._classes.has(x),
      };
    }
    appendChild(c) { c.parentElement = this; this.children.push(c); return c; }
    append(...items) { items.forEach(it => this.appendChild(it)); }
    replaceChildren(...items) { this.children = []; this.childNodes = this.children; items.forEach(it => this.appendChild(it)); }
    setAttribute(k, v) { this._attrs.set(k, String(v)); }
    getAttribute(k) { return this._attrs.get(k) ?? null; }
    removeAttribute(k) { this._attrs.delete(k); }
    addEventListener(ev, fn) { if (!this._listeners.has(ev)) this._listeners.set(ev, []); this._listeners.get(ev).push(fn); }
    removeEventListener() {}
    remove() { this.isConnected = false; }
    contains(n) {
      let cur = n;
      while (cur) { if (cur === this) return true; cur = cur.parentElement; }
      return false;
    }
    closest(sel) {
      const parts = sel.split(',').map(s => s.trim()).filter(Boolean);
      let cur = this;
      while (cur && cur.nodeType === 1) {
        for (const p of parts) {
          if (p.startsWith('.') && cur._classes.has(p.slice(1))) return cur;
          if (!p.startsWith('.') && !p.startsWith('[') && cur.tagName === p.toUpperCase()) return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    }
    getBoundingClientRect() { return { left: 20, top: 20, right: 320, bottom: 260, width: 300, height: 240 }; }
  }

  const passageWrap = new MockElement('div', 'ciyu-exam-workspace');
  const paraEl = new MockElement('p', 'ciyu-selectable-prose');
  const sentenceText = 'Authentic curiosity drives lifelong learning across boundaries.';
  const textNode = Object.assign(new MockNode(3), {
    textContent: sentenceText,
    parentElement: paraEl,
  });
  paraEl.textContent = sentenceText;
  paraEl.children.push(textNode);
  passageWrap.appendChild(paraEl);

  const sidebarEl = new MockElement('div', 'ciyu-sidebar');
  const bodyEl = new MockElement('body');
  bodyEl.appendChild(passageWrap);
  bodyEl.appendChild(sidebarEl);

  const docListeners = new Map();
  const winListeners = new Map();
  const makeRange = () => {
    const r = {
      startContainer: textNode,
      startOffset: 0,
      endContainer: textNode,
      endOffset: 0,
      commonAncestorContainer: paraEl,
      setStart(n, o) { this.startContainer = n; this.startOffset = o; },
      setEnd(n, o) { this.endContainer = n; this.endOffset = o; },
      comparePoint(_n, o) { return o < this.startOffset ? -1 : o > this.startOffset ? 1 : 0; },
      toString() { return sentenceText.slice(this.startOffset, this.endOffset); },
      cloneContents() { return { nodeType: 3, textContent: this.toString() }; },
      getClientRects() {
        const x0 = 20 + this.startOffset * 6;
        const x1 = 20 + Math.max(this.startOffset + 1, this.endOffset) * 6;
        return [{ left: x0, top: 40, right: x1, bottom: 60, width: x1 - x0, height: 20 }];
      },
      getBoundingClientRect() { return this.getClientRects()[0]; },
    };
    return r;
  };

  globalThis.Node = MockNode;
  globalThis.Element = MockElement;
  globalThis.document = {
    body: bodyEl,
    activeElement: null,
    createElement: tag => new MockElement(tag),
    createElementNS: (_ns, tag) => new MockElement(tag),
    createDocumentFragment: () => new MockElement('fragment'),
    createTextNode: t => Object.assign(new MockNode(3), { textContent: String(t) }),
    createRange: makeRange,
    caretRangeFromPoint(x) {
      const off = Math.max(0, Math.min(sentenceText.length - 1, Math.round((x - 20) / 6)));
      const r = makeRange();
      r.setStart(textNode, off);
      r.setEnd(textNode, off);
      return r;
    },
    querySelector: sel => (sel === '.ciyu-sidebar' ? sidebarEl : null),
    querySelectorAll: () => [],
    addEventListener(ev, fn) { if (!docListeners.has(ev)) docListeners.set(ev, []); docListeners.get(ev).push(fn); },
    removeEventListener() {},
  };
  globalThis.window = {
    innerWidth: 1180,
    innerHeight: 820,
    setTimeout,
    clearTimeout,
    getSelection: () => ({ toString: () => '', removeAllRanges() {} }),
    addEventListener(ev, fn) { if (!winListeners.has(ev)) winListeners.set(ev, []); winListeners.get(ev).push(fn); },
    removeEventListener() {},
  };

  const lookups = [];
  const mockPlugin = {
    settings: { ipadReadingLock: false, ipadPenOnlyLock: false },
    dictionaries: { findAnyPack: async () => ({ entry: { translation: 'a. 真实的', pronunciation: "/ɔː'θentɪk/" } }) },
    lookupFromSelection: async (term, ctx) => { lookups.push({ term, ctx }); },
    commit: async () => {},
    refresh: () => {},
    app: { workspace: {} },
  };

  try {
    const pencil = new runtime.IpadPencilController(mockPlugin);
    pencil.mount();

    const fireDoc = (ev, payload) => {
      for (const fn of (docListeners.get(ev) || [])) fn(payload);
    };

    // 1. Apple Pencil Tap on "curiosity" (even with readingLock === false inside exam prose!)
    // "curiosity" starts at index 10 -> x = 20 + 13*6 = 98
    let downPrevented = false;
    fireDoc('pointerdown', {
      pointerType: 'pen', clientX: 98, clientY: 50, target: paraEl,
      cancelable: true, preventDefault() { downPrevented = true; },
    });
    assert.equal(downPrevented, true, 'Apple Pencil pointerdown on readable prose must preventDefault to block Scribble/scroll');
    assert.equal(bodyEl.classList.contains('ciyu-pen-dragging'), true);
    fireDoc('pointerup', { pointerType: 'pen', clientX: 99, clientY: 50, target: paraEl });
    await new Promise(r => setTimeout(r, 20));
    assert.equal(bodyEl.classList.contains('ciyu-pen-dragging'), false);
    assert.equal(lookups.length, 1);
    assert.equal(lookups[0].term, 'curiosity', 'Pen tap must select single word "curiosity"');

    // 2. Apple Pencil Drag from "curiosity" (idx 10 -> x=86) to "learning" (idx 36 -> x=240)
    fireDoc('pointerdown', {
      pointerType: 'pen', clientX: 86, clientY: 50, target: paraEl,
      cancelable: true, preventDefault() {},
    });
    let movePrevented = false;
    fireDoc('pointermove', {
      pointerType: 'pen', clientX: 160, clientY: 55, target: paraEl,
      cancelable: true, preventDefault() { movePrevented = true; },
    });
    assert.equal(movePrevented, true, 'Apple Pencil drag must preventDefault to block vertical scroll hijack');
    fireDoc('pointerup', { pointerType: 'pen', clientX: 240, clientY: 52, target: paraEl });
    await new Promise(r => setTimeout(r, 20));
    assert.equal(lookups.length, 2);
    assert.equal(
      lookups[1].term,
      'curiosity drives lifelong learning',
      'Pen drag must snap full word boundaries and select the complete long sentence span'
    );
    assert.ok(pencil.rangeBarEl, 'Pen drag must display floating range action bar alongside highlight');

    pencil.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.Element = prevElement;
    globalThis.Node = prevNode;
  }
});

test('ciyuDiagLog captures errors into a bounded 40-entry diagnostic ring buffer', () => {
  for (let i = 0; i < 45; i += 1) {
    runtime.ciyuDiagLog(`test:scope-${i}`, new Error(`boom-${i}`));
  }
  const entries = runtime.getCiyuDiagnostics();
  assert.equal(entries.length, 40, 'Diagnostic ring buffer must cap at 40 entries');
  assert.equal(entries[0].scope, 'test:scope-5');
  assert.equal(entries[entries.length - 1].scope, 'test:scope-44');
  assert.equal(entries[entries.length - 1].message, 'boom-44');
  assert.ok(entries[0].ts && typeof entries[0].ts === 'string');
});

test('short English phrase translation blocks hallucinated numbered example lists and retries cleanly', async () => {
  const phrase = 'broadcast outlets across the spectrum';
  const bad = '广播覆盖范围从广到窄，如：1. 航空电视；2. 网络视频；3. 广播电台等';
  assert.equal(runtime.isValidTranslationOutput(phrase, bad, false), false);
  assert.equal(
    runtime.sanitizeTranslationOutput(phrase, '意思是：各领域的广播媒体，如：1. 电视台；2. 电台', false),
    '各领域的广播媒体'
  );
  assert.equal(runtime.isValidTranslationOutput(phrase, '各领域的广播媒体', false), true);

  let calls = 0;
  const payloads = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      calls += 1;
      payloads.push(JSON.parse(body || '{}'));
      const content = calls === 1
        ? JSON.stringify({ translation: bad })
        : '各立场的广播媒体';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: { content } }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port;
    const entry = await runtime.translateWithModel(
      { model: 'qwen2.5:1.5b', port, baseUrl: '', inference: null },
      phrase,
      '',
      new AbortController().signal,
      false,
      true
    );
    assert.equal(calls, 2, 'Hallucinated numbered list on short English phrase must trigger concise retry');
    assert.equal(entry.translation, '各立场的广播媒体');
    assert.ok(!/1\.\s*\/\s*2\./.test(payloads[0].messages[0].content), 'Short English phrase prompt must not prime numbered lists');
    assert.ok(payloads[0].options.num_predict <= 64, 'Short English phrase max tokens must be tightly bounded');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
