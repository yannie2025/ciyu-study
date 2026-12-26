/** @param {{ _serifPreview?: { value: boolean } }} [owner] */
function appearance(settings, owner) {
  return {
    liquidGlass: settings.liquidGlass,
    reducedTransparency: settings.reduceTransparency,
    reducedMotion: settings.reducedMotion,
    edgeRefraction: settings.edgeRefraction,
    glassOpacity: typeof settings.glassOpacity === 'number' ? settings.glassOpacity : 68,
    colorTheme: settings.colorTheme || 'system',
    englishSerif: Boolean(owner?._serifPreview?.value ?? (settings.englishSerif !== false)),
    customTheme: {
      ...DEFAULT_SETTINGS.customTheme,
      ...(settings.customTheme || {}),
    },
  };
}

function formatBytes(size) {
  if (!size) return '大小未知';
  return size >= 1_000_000_000
    ? (size / 1_000_000_000).toFixed(1) + ' GB'
    : Math.max(1, Math.round(size / 1_000_000)) + ' MB';
}

function modelName(value) {
  const id = clean(value, 201);
  if (id.length > 200 || !/^[\w][\w./-]*(?::[\w.-]+)?$/u.test(id)) {
    throw new Error('请输入 Ollama 模型名称，例如 qwen2.5:1.5b。');
  }
  if (/(?:[:/-])cloud(?:$|[.-])/iu.test(id)) throw new Error('请选择在本机运行的模型。');
  return id;
}

function localPort(value) {
  const endpoint = new URL(value);
  if (endpoint.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(endpoint.hostname)
      || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash) {
    throw new Error('请使用本机地址，例如 http://127.0.0.1:11434。');
  }
  const port = Number(endpoint.port || '80');
  if (port < 1 || port > 65535) throw new Error('Ollama 端口必须在 1 到 65535 之间。');
  return port;
}

const LIGHT_MODELS = {
  'qwen2.5:0.5b': ['约 398 MB', '更轻量，适合快速释义'],
  'gemma3:1b': ['约 806 MB', '另一款轻量多语言模型'],
};

function normalizeGithubRepo(raw) {
  const text = clean(raw || '', 200).trim();
  if (!text) return '';
  const urlMatch = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/.*)?$/iu.exec(text);
  if (urlMatch) return `${urlMatch[1]}/${urlMatch[2]}`;
  const slugMatch = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/u.exec(text.replace(/^\/+|\/+$/gu, ''));
  if (slugMatch) return `${slugMatch[1]}/${slugMatch[2]}`;
  throw new Error('请输入有效的 GitHub 仓库，例如 owner/ciyu-study 或完整仓库链接。');
}

function compareSemver(a, b) {
  const parse = v => String(v || '').trim().replace(/^v/iu, '').split(/[-+]/u)[0].split('.').map(n => Number.parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

async function fetchGithubText(url, headers = {}) {
  if (typeof requestUrl === 'function') {
    const res = await requestUrl({ url, method: 'GET', headers, throw: false });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`GitHub 返回状态码 ${res.status}`);
    }
    return typeof res.text === 'string' ? res.text : JSON.stringify(res.json ?? '');
  }
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`GitHub 返回状态码 ${res.status}`);
  return res.text();
}

async function fetchGithubBinary(url, headers = {}) {
  if (typeof requestUrl === 'function') {
    const res = await requestUrl({ url, method: 'GET', headers, throw: false });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`GitHub 返回状态码 ${res.status}`);
    }
    if (res.arrayBuffer && res.arrayBuffer.byteLength > 0) {
      return new Uint8Array(res.arrayBuffer);
    }
    if (typeof res.text === 'string' && res.text.length > 0) {
      return new TextEncoder().encode(res.text);
    }
    throw new Error('GitHub 返回空二进制内容');
  }
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`GitHub 返回状态码 ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

class ModelSettings {
  constructor(plugin) {
    this.plugin = plugin;
    this.installed = [];
    this.connectionStatus = 'disconnected';
    this.connectionDetail = '请启动 Ollama 后检测连接。';
    this.download = { status: 'idle', progressPercent: 0 };
    this.translationTest = { status: 'idle', sampleText: 'curiosity' };
    this.updateState = {
      status: 'idle',
      latestVersion: '',
      latestTag: '',
      releaseName: '',
      releaseNotes: '',
      releaseUrl: '',
      publishedAt: '',
      assets: [],
      message: '',
      lastCheckedAt: '',
    };
    this.listeners = new Set();
    /** @type {{ status: string; models: any[] }} */
    this.discovery = { status: 'idle', models: [] };
  }

  props() {
    const settings = this.plugin.settings;
    const ids = new Set([DEFAULT_SETTINGS.model, settings.model, ...Object.keys(LIGHT_MODELS), ...this.installed.map(model => model.id)]);
    const models = [...ids].map(id => {
      const installed = this.installed.find(model => model.id === id);
      return {
        id, name: id, installed: Boolean(installed),
        sizeLabel: installed?.size ? formatBytes(installed.size)
          : id === DEFAULT_SETTINGS.model ? '约 986 MB' : LIGHT_MODELS[id]?.[0] || '大小未知',
        recommendation: id === DEFAULT_SETTINGS.model ? '轻量推荐'
          : installed ? '本地已安装' : LIGHT_MODELS[id]?.[1] || '自选模型',
      };
    });
    return {
      isMobile: detectPlatform().isMobile,
      nativeDictionaries: detectPlatform().isMacDesktop,
      cloudApi: {
        ...DEFAULT_SETTINGS.cloudApi,
        ...(settings.cloudApi || {}),
      },
      allowPublicFallbackTranslate: settings.allowPublicFallbackTranslate === true,
      endpoint: (detectPlatform().isMobile && settings.baseUrl)
        ? settings.baseUrl
        : 'http://127.0.0.1:' + settings.port,
      archiveFolder: settings.archiveFolder,
      archiveAutoAddVocab: settings.archiveAutoAddVocab !== false,
      dailyGoalWords: Math.max(5, Math.min(100, Number(settings.dailyGoalWords) || 10)),
      showStatusBarReminder: settings.showStatusBarReminder !== false,
      useContext: settings.useContext,
      ipadReadingLock: Boolean(this.plugin.ipadPencil?.readingLock ?? settings.ipadReadingLock),
      ipadPenOnlyLock: Boolean(this.plugin.ipadPencil?.penOnlyLock ?? settings.ipadPenOnlyLock),
      speechEngine: settings.speechEngine || 'human',
      speechAccent: settings.speechAccent || 'us',
      autoSpeakOnLookup: Boolean(settings.autoSpeakOnLookup),
      hideExamTab: Boolean(settings.hideExamTab),
      tactileSoundEnabled: settings.tactileSoundEnabled !== false,
      diagLogCount: typeof getCiyuDiagnostics === 'function' ? getCiyuDiagnostics().length : 0,
      reviewScheduler: settings.reviewScheduler === 'classic' ? 'classic' : 'fsrs',
      fsrsDesiredRetention: Number(settings.fsrsDesiredRetention) || FSRS_DEFAULT_RETENTION,
      examTargetDate: clean(settings.examTargetDate || '', 20),
      wordWiseLevel: settings.wordWiseLevel || 'off',
      wordWiseKnownCount: Array.isArray(settings.wordWiseKnownWords) ? settings.wordWiseKnownWords.length : 0,
      desktopAltHoverPeek: settings.desktopAltHoverPeek !== false,
      pretestBlurVocabGloss: Boolean(settings.pretestBlurVocabGloss),
      connectionStatus: this.connectionStatus, connectionDetail: this.connectionDetail,
      models, selectedModelId: settings.model, download: this.download, deletingModelId: this.deletingModelId,
      discovery: this.discovery, inference: settings.inference,
      translationTest: this.translationTest, preferences: appearance(settings, this.plugin),
      hotkeys: this.hotkeyItems(),
      pluginUpdate: {
        repo: settings.githubRepo || DEFAULT_SETTINGS.githubRepo,
        autoCheck: settings.autoCheckUpdates !== false,
        status: this.updateState.status,
        currentVersion: this.plugin.manifest?.version || CiyuUI?.CIYU_VERSION || '0.8.8',
        latestVersion: this.updateState.latestVersion || undefined,
        releaseName: this.updateState.releaseName || undefined,
        releaseNotes: this.updateState.releaseNotes || undefined,
        releaseUrl: this.updateState.releaseUrl || undefined,
        publishedAt: this.updateState.publishedAt || undefined,
        message: this.updateState.message || undefined,
        lastCheckedAt: this.updateState.lastCheckedAt || undefined,
      },
    };
  }

  notify() {
    if (this.plugin.lifecycle.signal.aborted) return;
    this.plugin.refresh(['settings', 'lookup']);
    for (const listener of this.listeners) listener();
  }

  notifyProgressOnly() {
    if (this.plugin.lifecycle.signal.aborted) return;
    for (const listener of this.listeners) listener();
  }

  destroy() {
    this.discoveryRequest?.abort();
    this.deleteModal?.close();
    this.deleteRequest?.abort();
    this.checkRequest?.abort();
    this.downloadRequest?.abort();
    this.testRequest?.abort();
    this.listeners.clear();
  }

  async save(key, value, extraPanels = []) {
    await this.plugin.commit(draft => { draft.settings[key] = value; }, extraPanels);
    this.notify();
  }

  async setGlass(enabled) {
    const prevGlass = this.plugin.settings.liquidGlass;
    const prevReduce = this.plugin.settings.reduceTransparency;
    this.plugin.settings.liquidGlass = enabled;
    if (enabled) this.plugin.settings.reduceTransparency = false;
    this.notify();
    try {
      await this.plugin.commit(draft => {
        draft.settings.liquidGlass = enabled;
        if (enabled) draft.settings.reduceTransparency = false;
      }, []);
    } catch (error) {
      this.plugin.settings.liquidGlass = prevGlass;
      this.plugin.settings.reduceTransparency = prevReduce;
      this.notify();
      throw error;
    }
  }

  async setTransparency(reduced) {
    const prevGlass = this.plugin.settings.liquidGlass;
    const prevReduce = this.plugin.settings.reduceTransparency;
    this.plugin.settings.reduceTransparency = reduced;
    if (!reduced) this.plugin.settings.liquidGlass = true;
    this.notify();
    try {
      await this.plugin.commit(draft => {
        draft.settings.reduceTransparency = reduced;
        if (!reduced) draft.settings.liquidGlass = true;
      }, []);
    } catch (error) {
      this.plugin.settings.liquidGlass = prevGlass;
      this.plugin.settings.reduceTransparency = prevReduce;
      this.notify();
      throw error;
    }
  }

  async setEnglishSerif(enabled) {
    const next = Boolean(enabled);
    // Keep transient intent outside the draft used by other queued commits.
    const intent = { value: next };
    this.plugin._serifPreview = intent;
    try {
      this.notify();
      await this.plugin.commit(draft => {
        draft.settings.englishSerif = next;
      }, ['settings', 'lookup']);
    } finally {
      if (this.plugin._serifPreview === intent) {
        delete this.plugin._serifPreview;
        this.notify();
      }
    }
  }

  async setEndpoint(value) {
    if (this.deletingModelId) throw new Error('请先等待模型删除完成。');
    if (detectPlatform().isMobile) {
      const trimmed = clean(String(value || ''), 300).replace(/\/+$/u, '');
      if (!trimmed) {
        this.installed = [];
        this.connectionStatus = 'disconnected';
        this.connectionDetail = '已清空模型地址，将仅使用离线词典。';
        await this.save('baseUrl', '');
        return;
      }
      if (!/^https?:\/\/[^/\s]+/iu.test(trimmed)) {
        this.connectionDetail = '请填写完整地址，如 http://192.168.1.10:11434 或 https://...';
        this.notify();
        return;
      }
      if (this.plugin.settings.baseUrl !== trimmed) {
        this.checkRequest?.abort();
        this.downloadRequest?.abort();
        this.testRequest?.abort();
        this.installed = [];
        this.connectionStatus = 'disconnected';
        this.download = { status: 'idle', progressPercent: 0 };
        this.translationTest = { status: 'idle', sampleText: this.translationTest.sampleText };
        await this.save('baseUrl', trimmed);
      }
      await this.check();
      return;
    }
    let port;
    try {
      port = localPort(value);
    } catch {
      this.connectionDetail = '请使用本机地址，如 http://127.0.0.1:11434。';
      this.notify();
      return;
    }
    if (this.plugin.settings.port !== port) {
      this.checkRequest?.abort();
      this.downloadRequest?.abort();
      this.testRequest?.abort();
      this.installed = [];
      this.connectionStatus = 'disconnected';
      this.download = { status: 'idle', progressPercent: 0 };
      this.translationTest = { status: 'idle', sampleText: this.translationTest.sampleText };
      await this.save('port', port);
    }
    await this.check();
  }

  async check() {
    this.checkRequest?.abort();
    if (detectPlatform().isMobile && !clean(this.plugin.settings?.baseUrl || '', 300)) {
      this.installed = [];
      this.connectionStatus = 'disconnected';
      this.connectionDetail = '移动端默认纯离线查词；如需 AI 词根/译文，可填写局域网 Ollama 地址（如 http://192.168.x.x:11434）。';
      this.notify();
      return;
    }
    const request = new AbortController();
    this.checkRequest = request;
    this.connectionStatus = 'checking';
    this.connectionDetail = '正在读取本机模型…';
    this.notify();
    try {
      const installed = await modelInventory(this.plugin.settings, request.signal);
      if (request.signal.aborted) return;
      this.installed = installed.filter(model => {
        try { return Boolean(modelName(model.id)); } catch { return false; }
      });
      this.connectionStatus = 'connected';
      this.connectionDetail = '已检测到 ' + this.installed.length + ' 个本地模型。';
      // 若当前配置的默认模型未安装，但本机已有其他已安装模型，自动切换为已安装模型避免误报「模型不可用」
      if (
        this.installed.length > 0 &&
        !this.plugin.settings.inference &&
        !this.installed.some(m => m.id === this.plugin.settings.model)
      ) {
        const preferred =
          this.installed.find(m => /^qwen/iu.test(m.id)) ||
          this.installed.find(m => /^gemma/iu.test(m.id)) ||
          this.installed[0];
        if (preferred?.id) {
          this.plugin.settings.model = preferred.id;
          void this.save('model', preferred.id).catch(() => {});
        }
      }
    } catch (error) {
      if (request.signal.aborted) return;
      // Ollama 默认端口不可达时，自动尝试探测本机其他兼容服务（如 LM Studio / 8080）
      try {
        const discovered = await discoverLocalModels(this.plugin.settings, request.signal);
        if (!request.signal.aborted && discovered.length > 0) {
          const picked = discovered[0];
          this.connectionStatus = 'connected';
          this.connectionDetail = `已自动发现 ${picked.label}（${picked.model}）。`;
          if (picked.provider === 'openai' && !this.plugin.settings.inference) {
            void this.useDiscovered(picked).catch(() => {});
          }
          this.notify();
          return;
        }
      } catch {}
      this.connectionStatus = 'error';
      this.connectionDetail = error.message;
    }
    this.notify();
  }

  async downloadModel(value) {
    if (this.download.status === 'downloading' || this.deletingModelId) return;
    const model = modelName(value);
    if (detectPlatform().isMobile && !clean(this.plugin.settings?.baseUrl || '', 300)) {
      const tip = 'iPad 无法在本机运行 Ollama，因此无法直接下载本机模型。离线查词与六级精听无需模型即可使用；如需 AI 翻译，请在电脑开启 Ollama（OLLAMA_HOST=0.0.0.0）并在上方填入电脑局域网地址（如 http://192.168.x.x:11434）后再拉取。';
      this.download = { status: 'error', modelId: model, progressPercent: 0, errorMessage: tip };
      this.notify();
      return;
    }
    const request = new AbortController();
    this.downloadRequest = request;
    const settings = { ...this.plugin.settings, model };
    const layers = new Map();
    this.download = { status: 'downloading', modelId: model, progressPercent: 0 };
    this.notifyProgressOnly();
    let lastProgressPaintAt = 0;
    try {
      await pullModel(settings, progress => {
        if (request.signal.aborted) return;
        if (progress.total) layers.set(progress.digest || 'model', {
          total: Number(progress.total), completed: Number(progress.completed) || 0,
        });
        let completed = 0;
        let total = 0;
        for (const layer of layers.values()) {
          completed += layer.completed;
          total += layer.total;
        }
        const next = {
          ...this.download,
          progressPercent: total ? Math.min(99, Math.floor(completed * 100 / total)) : 0,
          downloadedLabel: total ? formatBytes(completed) + ' / ' + formatBytes(total) : '准备下载',
        };
        const now = Date.now();
        if ((next.progressPercent !== this.download.progressPercent
          || next.downloadedLabel !== this.download.downloadedLabel)
          && (now - lastProgressPaintAt >= 350 || next.progressPercent === 99)) {
          lastProgressPaintAt = now;
          this.download = next;
          this.notifyProgressOnly();
        }
      }, request.signal);
      if (request.signal.aborted) return;
      this.download = { status: 'completed', modelId: model, progressPercent: 100 };
      this.installed = [...this.installed.filter(item => item.id !== model), { id: model, size: 0 }];
      this.notify();
      await this.check();
    } catch (error) {
      if (request.signal.aborted) return;
      this.download = { status: 'error', modelId: model, progressPercent: 0, errorMessage: error.message };
      this.notify();
    }
  }

  cancelDownload() {
    this.downloadRequest?.abort();
    this.download = { status: 'idle', progressPercent: 0 };
    this.notify();
  }

  confirmDelete(model) {
    if (this.deleteModal || !this.installed.some(item => item.id === model)) return;
    const port = this.plugin.settings.port;
    const modal = new DeleteModelModal(this.plugin.app, model, () => this.deleteModel(model, port));
    this.deleteModal = modal;
    modal.cleanup = () => { this.deleteModal = null; };
    modal.open();
  }

  async deleteModel(value, port) {
    const model = modelName(value);
    if (this.deletingModelId || this.download.status === 'downloading') {
      throw new Error('请等待当前模型操作完成。');
    }
    if (port !== this.plugin.settings.port || !this.installed.some(item => item.id === model)) {
      throw new Error('本机地址或模型列表已变化，请重新选择。');
    }
    this.checkRequest?.abort();
    const request = new AbortController();
    this.deleteRequest = request;
    this.deletingModelId = model;
    this.notify();
    try {
      await removeLocalModel({ port }, model, request.signal);
      if (request.signal.aborted) return;
      this.installed = this.installed.filter(item => item.id !== model);
      if (this.download.modelId === model) this.download = { status: 'idle', progressPercent: 0 };
      if (this.plugin.settings.model === model) {
        this.testRequest?.abort();
        this.translationTest = { status: 'idle', sampleText: this.translationTest.sampleText };
        const replacement = this.installed.find(item => item.id === DEFAULT_SETTINGS.model) || this.installed[0];
        if (replacement) {
          try {
            await this.plugin.commit(draft => {
              if (draft.settings.model === model) draft.settings.model = replacement.id;
            }, []);
          } catch {
            new Notice('模型已删除，切换模型未能保存，请手动选择。');
          }
        }
      }
      await this.check();
      if (!request.signal.aborted) new Notice('已从本机 Ollama 删除 ' + model);
    } finally {
      this.deletingModelId = undefined;
      this.notify();
    }
  }

  async testTranslation() {
    if (this.translationTest.status === 'running') return;
    const request = new AbortController();
    this.testRequest = request;
    const sampleText = this.translationTest.sampleText;
    this.translationTest = { status: 'running', sampleText };
    const started = Date.now();
    this.notify();
    try {
      const entry = await translateWithModel(this.plugin.settings, sampleText, '', request.signal);
      if (request.signal.aborted) return;
      this.translationTest = { status: 'success', sampleText, outputText: entry.translation, latencyMs: Date.now() - started };
      this.connectionStatus = 'connected';
      this.connectionDetail = '本地模型翻译成功。';
    } catch (error) {
      if (request.signal.aborted) return;
      this.translationTest = { status: 'error', sampleText, errorMessage: error.message };
    }
    this.notify();
  }

  async discover() {
    this.discoveryRequest?.abort();
    const request = new AbortController();
    this.discoveryRequest = request;
    this.discovery = { status: 'finding', models: [] };
    this.notify();
    const models = await discoverLocalModels(this.plugin.settings, request.signal);
    if (request.signal.aborted) return;
    this.discovery = { status: 'ready', models };
    this.notify();
  }

  async useDiscovered(item) {
    if (!this.discovery.models.some(model => model.model === item.model
      && model.port === item.port && model.provider === item.provider)) return;
    if (this.deletingModelId || this.download.status === 'downloading') throw new Error('请先等待当前模型操作完成。');
    this.testRequest?.abort();
    this.translationTest = { status: 'idle', sampleText: this.translationTest.sampleText };
    if (item.provider === 'ollama') {
      await this.plugin.commit(draft => {
        draft.settings.model = modelName(item.model);
        draft.settings.port = item.port;
        draft.settings.inference = null;
      }, []);
      await this.check();
    } else {
      await this.save('inference', { provider: 'openai', port: item.port, model: item.model });
    }
    new Notice('已接入 ' + item.model);
  }

  async selectOllama(value) {
    const model = modelName(value);
    this.testRequest?.abort();
    this.translationTest = { status: 'idle', sampleText: this.translationTest.sampleText };
    await this.plugin.commit(draft => {
      draft.settings.model = model;
      draft.settings.inference = null;
    }, []);
    this.notify();
  }

  hotkeyItems() {
    const pluginId = this.plugin.manifest?.id || 'ciyu-study';
    const isMobile = detectPlatform().isMobile;
    const defs = isMobile
      ? [
          { id: 'toggle-ipad-reading-lock', name: '切换精读 / 编辑模式', description: '在防弹键盘精读态与自由编辑态之间一键切换（可固定到 Obsidian 移动工具栏）' },
          { id: 'lookup', name: '打开词屿查词', description: '打开或聚焦右侧「词屿」查词侧边栏' },
          { id: 'translate-selection', name: '翻译选中文字', description: '外接妙控键盘时快速查词或翻译选中词句' },
          { id: 'quick-add-selection', name: '快速加入生词本', description: '一键将当前选中的单词收入生词本' },
        ]
      : [
          ...(detectPlatform().isMacDesktop
            ? [{ id: 'capture-image-ocr', name: '截图识别图片中的单词', description: '呼出系统框选截图并离线识别图片里的英文单词' }]
            : []),
          { id: 'lookup', name: '搜词翻译', description: '打开「词屿」查词侧边栏' },
          { id: 'translate-selection', name: '翻译选中文字', description: '直接查词或翻译当前编辑器选中的词句' },
          { id: 'quick-add-selection', name: '快速加入生词本', description: '一键将当前选中的单词收入生词本' },
          { id: 'study', name: '打开生词本', description: '切换到生词本视图' },
          { id: 'review', name: '开始今日复习', description: '切换到今日间隔重复复习' },
          { id: 'archive', name: '打开每日归档', description: '切换到每日词汇归档视图' },
          { id: 'open-cet6-listening', name: '启动六级听力自查', description: '进入侧栏六级分段听力自查' },
          { id: 'open-cet6-wide-listening', name: '双栏宽屏听力自查', description: '在主阅读区展开左做题右原文的双屏听力' },
          { id: 'open-cet6-mistakes', name: '打开六级错题本', description: '查看六级错题复盘列表' },
          { id: 'undo-note', name: '撤销最近的词屿笔记操作', description: '撤销最近一次写入/删除归档或笔记的操作' },
        ];
    const mgr = this.plugin.app?.hotkeyManager;
    return defs.map(d => {
      const commandId = `${pluginId}:${d.id}`;
      const custom = mgr?.getHotkeys?.(commandId);
      const fallback = custom === undefined ? mgr?.getDefaultHotkeys?.(commandId) : null;
      const list = Array.isArray(custom) ? custom : Array.isArray(fallback) ? fallback : [];
      return {
        commandId,
        name: d.name,
        description: d.description,
        hotkeys: list.map(h => ({
          modifiers: Array.isArray(h?.modifiers) ? h.modifiers : [],
          key: String(h?.key || ''),
        })).filter(h => h.key),
      };
    });
  }

  async setHotkey(commandId, binding) {
    const mgr = this.plugin.app?.hotkeyManager;
    if (!mgr?.setHotkeys) {
      throw new Error('当前环境无法直接写入快捷键，请前往 Obsidian「设置 → 快捷键」搜索「词屿」配置。');
    }
    const mods = Array.isArray(binding?.modifiers) ? binding.modifiers : [];
    const key = String(binding?.key || '').trim();
    if (!key) return;
    mgr.setHotkeys(commandId, [{ modifiers: mods, key }]);
    await mgr.save?.();
    this.notify();
    new Notice('快捷键已绑定并生效');
  }

  async clearHotkey(commandId) {
    const mgr = this.plugin.app?.hotkeyManager;
    if (!mgr) return;
    if (mgr.removeHotkeys) {
      mgr.removeHotkeys(commandId);
    } else if (mgr.setHotkeys) {
      mgr.setHotkeys(commandId, []);
    }
    await mgr.save?.();
    this.notify();
    new Notice('已清除该快捷键');
  }

  openObsidianHotkeys() {
    const setting = this.plugin.app?.setting;
    if (setting?.open && setting?.openTabById) {
      setting.open();
      setting.openTabById('hotkeys');
      setTimeout(() => {
        const doc = setting.containerEl?.ownerDocument || document;
        const input = doc.querySelector('.hotkey-search-container input[type="search"], .setting-tab-content input[type="search"]');
        if (isDomElement(input) && input.tagName === 'INPUT') {
          /** @type {HTMLInputElement} */ (input).value = 'Ciyu Study';
          const InputEventCtor = input.ownerDocument.defaultView?.Event || Event;
          input.dispatchEvent(new InputEventCtor('input', { bubbles: true }));
        }
      }, 80);
      return;
    }
    new Notice('请打开 Obsidian「设置 → 快捷键」搜索「Ciyu Study」或「词屿」。');
  }

  async setGithubRepo(raw) {
    const normalized = normalizeGithubRepo(raw);
    await this.save('githubRepo', normalized);
    this.updateState = {
      ...this.updateState,
      status: 'idle',
      message: normalized ? `已保存仓库：${normalized}` : '已清空 GitHub 仓库配置',
    };
    this.notify();
    if (normalized) {
      new Notice(`已绑定 GitHub 仓库：${normalized}`);
    }
  }

  async checkForUpdates({ silent = false } = {}) {
    const repo = (this.plugin.settings.githubRepo || DEFAULT_SETTINGS.githubRepo || '').trim();
    if (!repo) {
      if (!silent) {
        this.updateState = {
          ...this.updateState,
          status: 'error',
          message: '请先填写 GitHub 仓库地址（格式：owner/repo）后再检查更新。',
        };
        this.notify();
      }
      return null;
    }
    if (this.updateState.status === 'checking' || this.updateState.status === 'updating') return null;

    const currentVersion = this.plugin.manifest?.version || CiyuUI?.CIYU_VERSION || '0.8.8';
    this.updateState = {
      ...this.updateState,
      status: 'checking',
      message: `正在连接 GitHub 检查 ${repo} 最新版本…`,
    };
    this.notify();

    try {
      const text = await fetchGithubText(`https://api.github.com/repos/${repo}/releases/latest`, {
        Accept: 'application/vnd.github+json',
        'User-Agent': `ciyu-study/${currentVersion}`,
      });
      const data = JSON.parse(text);
      const rawTag = String(data?.tag_name || '').trim();
      const latestVersion = rawTag.replace(/^v/iu, '');
      if (!latestVersion) throw new Error('Release 缺少版本号（tag_name）。');

      const assets = Array.isArray(data.assets)
        ? data.assets.map(a => ({ name: String(a?.name || ''), url: String(a?.browser_download_url || '') }))
        : [];
      const hasNewer = compareSemver(latestVersion, currentVersion) > 0;
      const nowLabel = new Date().toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' });

      this.updateState = {
        status: hasNewer ? 'available' : 'up-to-date',
        latestVersion,
        latestTag: rawTag,
        releaseName: String(data?.name || rawTag),
        releaseNotes: String(data?.body || '').trim().slice(0, 1200),
        releaseUrl: String(data?.html_url || `https://github.com/${repo}/releases/latest`),
        publishedAt: data?.published_at ? String(data.published_at).slice(0, 10) : '',
        assets,
        message: hasNewer
          ? `发现新版本 v${latestVersion}（当前 v${currentVersion}）`
          : `当前已是最新版本（v${currentVersion}）`,
        lastCheckedAt: nowLabel,
      };
      this.notify();

      if (hasNewer) {
        new Notice(`发现词屿新版本 v${latestVersion}，可在「设置 → 关于词屿」一键更新。`, 6000);
      } else if (!silent) {
        new Notice(`词屿已是最新版本（v${currentVersion}）`);
      }
      return this.updateState;
    } catch (error) {
      const msg = error?.message || '无法连接 GitHub Releases API';
      this.updateState = {
        ...this.updateState,
        status: 'error',
        message: `检查更新失败：${msg}`,
      };
      this.notify();
      if (!silent) new Notice(`检查更新失败：${msg}`);
      return null;
    }
  }

  async installLatestUpdate() {
    if (this._updateInFlight) {
      throw new Error('更新正在进行中，请勿重复点击。');
    }
    const repo = (this.plugin.settings.githubRepo || DEFAULT_SETTINGS.githubRepo || '').trim();
    if (!repo) throw new Error('请先配置 GitHub 仓库地址。');
    this._updateInFlight = true;
    try {
      if (this.updateState.status !== 'available' || !this.updateState.latestTag) {
        await this.checkForUpdates({ silent: false });
        if (this.updateState.status !== 'available' || !this.updateState.latestTag) return;
      }

      const targetVer = this.updateState.latestVersion;
      const tag = this.updateState.latestTag;
      const assets = this.updateState.assets || [];
      const assetUrl = name =>
        assets.find(a => a.name === name && a.url)?.url
        || `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${name}`;

      this.updateState = {
        ...this.updateState,
        status: 'updating',
        message: `正在下载并校验 v${targetVer} 核心文件与数据资源…`,
      };
      this.notify();

      try {
        const [manifestText, mainJsText, stylesText] = await Promise.all([
          fetchGithubText(assetUrl('manifest.json')),
          fetchGithubText(assetUrl('main.js')),
          fetchGithubText(assetUrl('styles.css')),
        ]);

        let parsedManifest;
        try {
          parsedManifest = JSON.parse(manifestText);
        } catch {
          throw new Error('下载的 manifest.json 格式无效，已取消更新以保护插件。');
        }
        const pluginId = this.plugin.manifest?.id || 'ciyu-study';
        if (!parsedManifest?.id || parsedManifest.id !== pluginId) {
          throw new Error(`manifest.json 插件 ID 不匹配（期望 ${pluginId}），已中止更新。`);
        }
        const manifestVer = String(parsedManifest.version || '').trim().replace(/^v/iu, '');
        const expectedVer = String(targetVer || '').trim().replace(/^v/iu, '');
        if (!manifestVer || (expectedVer && manifestVer !== expectedVer)) {
          throw new Error(`manifest.json 版本号不匹配（期望 ${expectedVer || '有效版本'}，实际 ${manifestVer || '空'}），已中止更新。`);
        }
        if (!mainJsText || mainJsText.length < 1000 || /^\s*<!doctype\s+html/iu.test(mainJsText)) {
          throw new Error('下载的 main.js 内容异常，已中止更新。');
        }
        if (!stylesText || stylesText.trim().length < 8 || /^\s*<!doctype\s+html/iu.test(stylesText)) {
          throw new Error('下载的 styles.css 内容异常，已中止更新。');
        }

        // 0) 校验新版 main.js 与 styles.css 的构建期配对摘要（支持新协议严格校验 + 旧版兼容路径）
        const pairInfo = parseStylePairToken(mainJsText);
        if (pairInfo.status === 'invalid') {
          throw new Error(`下载的 main.js 样式配对标识异常（${pairInfo.reason || 'invalid'}），已中止更新。`);
        }
        if (pairInfo.status === 'valid') {
          const actualCssDigest = await sha256Utf8Hex(stylesText);
          if (actualCssDigest && actualCssDigest !== pairInfo.digest) {
            throw new Error('下载的 main.js 与 styles.css 样式配对摘要不一致，已中止更新以保护现有界面。');
          }
          if (!actualCssDigest) {
            ciyuDiagLog('update:stylePairUnavailable', 'Web Crypto unavailable; skipped pre-write digest check');
          }
        }

        const changelogText = await fetchGithubText(assetUrl('CHANGELOG.md')).catch(() => '');

        // 1) 下载并按严格 Schema 校验与目标 Tag 绑定的全部 4 项外置静态数据表（绝不拉取漂移的 main 分支）
        const encodedTag = encodeURIComponent(tag);
        const requiredExternalAssets = [
          { rel: 'dictionaries/countability-rules.json', validate: validateCountabilityRulesPayload },
          { rel: 'dictionaries/roots-core.json', validate: validateRootsCorePayload },
          { rel: 'transcripts/cet-timings.json', validate: validateCetTimingsPayload },
          { rel: 'transcripts/cet-overrides.json', validate: validateCetOverridesPayload },
        ];

        /** @type {Array<{ rel: string, text?: string, gzBytes?: Uint8Array }>} */
        const stagedAssets = [];
        for (const spec of requiredExternalAssets) {
          const baseName = spec.rel.split('/').pop() || spec.rel;
          const gzAsset = assets.find(a => (a.name === `${baseName}.gz` || a.name === `${spec.rel}.gz`) && a.url);
          const jsonAsset = assets.find(a => (a.name === baseName || a.name === spec.rel) && a.url);
          let staged = null;

          if (gzAsset?.url) {
            try {
              const gzBytes = await fetchGithubBinary(gzAsset.url);
              const decodedText = await gunzipBytesToUtf8(gzBytes);
              const parsedObj = JSON.parse(decodedText);
              if (spec.validate(parsedObj)) {
                // 同时保留已解压并验证的 JSON 文本，确保缺少 writeBinary 时可安全降级写入文本
                staged = { rel: spec.rel, gzBytes, text: decodedText };
              }
            } catch (err) {
              ciyuDiagLog(`update:assetGz:${spec.rel}`, err);
            }
          }

          if (!staged) {
            const rawTagUrl = `https://raw.githubusercontent.com/${repo}/${encodedTag}/${spec.rel}`;
            const candidates = [
              ...(jsonAsset?.url ? [jsonAsset.url] : []),
              rawTagUrl,
              `https://ghfast.top/${rawTagUrl}`,
              `https://gh-proxy.com/${rawTagUrl}`,
            ];
            for (const candidate of candidates) {
              try {
                const t = await fetchGithubText(candidate);
                if (t && t.trim().startsWith('{')) {
                  const parsedObj = JSON.parse(t);
                  if (spec.validate(parsedObj)) {
                    staged = { rel: spec.rel, text: t };
                    break;
                  }
                }
              } catch {}
            }
          }

          if (!staged) {
            throw new Error(`必要数据资源 ${spec.rel}（${tag}）下载或结构校验失败，已中止更新并保留原版本。`);
          }
          stagedAssets.push(staged);
        }

        const pluginDir = normalizePath(pluginDirectory(this.plugin));
        const adapter = this.plugin.app?.vault?.adapter;
        if (!adapter || typeof adapter.write !== 'function') {
          throw new Error('当前环境不支持直接写入插件目录。');
        }
        if (typeof adapter.exists !== 'function' || typeof adapter.read !== 'function') {
          throw new Error('当前环境缺少安全的快照校验能力，已中止更新以保护现有插件文件。');
        }
        const canBinaryRoundTrip = typeof adapter.writeBinary === 'function' && typeof adapter.readBinary === 'function';
        const canRemove = typeof adapter.remove === 'function';

        const assertOwnedPath = (fullPath) => {
          const norm = normalizePath(fullPath);
          if (!norm.startsWith(`${pluginDir}/`) || norm.split('/').includes('..')) {
            throw new Error(`更新路径超出插件目录范围（${norm}），已中止更新。`);
          }
          if (norm === `${pluginDir}/data.json` || norm.endsWith('/data.json')) {
            throw new Error('更新流程禁止覆写或删除用户数据文件 data.json。');
          }
          return norm;
        };

        const strictExists = async (fullPath) => {
          const exists = await adapter.exists(fullPath);
          if (typeof exists !== 'boolean') {
            throw new Error(`无法确认文件存在状态（${fullPath}），已中止更新。`);
          }
          return exists;
        };

        // 2) 在第一笔正式写盘前，完成全部目标操作规划并评估适配器能力
        /** @type {Array<{ kind: 'writeText' | 'writeBinary' | 'remove', path: string, isBinary: boolean, content?: string | Uint8Array, subDir?: string }>} */
        const plan = [];
        let plannedAssetWrites = 0;
        for (const item of stagedAssets) {
          const subDir = item.rel.split('/')[0];
          const jsonPath = assertOwnedPath(`${pluginDir}/${item.rel}`);
          const gzPath = assertOwnedPath(`${jsonPath}.gz`);
          if (item.gzBytes && canBinaryRoundTrip) {
            plan.push({ kind: 'writeBinary', path: gzPath, isBinary: true, content: item.gzBytes, subDir });
            plannedAssetWrites++;
            if (await strictExists(jsonPath)) {
              if (!canRemove) {
                throw new Error(`检测到旧版明文数据表 ${jsonPath} 且当前环境无法安全清理，已中止更新。`);
              }
              plan.push({ kind: 'remove', path: jsonPath, isBinary: false });
            }
          } else if (typeof item.text === 'string') {
            const staleGzExists = await strictExists(gzPath);
            if (staleGzExists && (!canRemove || !canBinaryRoundTrip)) {
              throw new Error(`检测到可能遮蔽新版数据的旧压缩表 ${gzPath}，当前环境缺少安全快照或清理能力，已中止更新。`);
            }
            plan.push({ kind: 'writeText', path: jsonPath, isBinary: false, content: item.text, subDir });
            plannedAssetWrites++;
            if (staleGzExists) {
              plan.push({ kind: 'remove', path: gzPath, isBinary: true });
            }
          } else {
            throw new Error(`必要数据资源 ${item.rel} 无法在当前适配器下写入，已中止更新。`);
          }
        }
        if (plannedAssetWrites !== requiredExternalAssets.length) {
          throw new Error('必要数据资源提交计划不完整，已中止更新。');
        }

        if (changelogText && !/^\s*<!doctype\s+html/iu.test(changelogText)) {
          plan.push({ kind: 'writeText', path: assertOwnedPath(`${pluginDir}/CHANGELOG.md`), isBinary: false, content: changelogText });
        }
        plan.push({ kind: 'writeText', path: assertOwnedPath(`${pluginDir}/styles.css`), isBinary: false, content: stylesText });
        plan.push({ kind: 'writeText', path: assertOwnedPath(`${pluginDir}/main.js`), isBinary: false, content: mainJsText });
        // manifest.json 必须最后提交
        plan.push({ kind: 'writeText', path: assertOwnedPath(`${pluginDir}/manifest.json`), isBinary: false, content: manifestText });

        // 3) 第一笔写入前对全部目标路径建立严格快照（exists/read/readBinary 任一失败立即中止，0 写入 0 删除）
        /** @type {Map<string, { existed: false } | { existed: true, kind: 'text' | 'binary', content: string | Uint8Array }>} */
        const snapshots = new Map();
        for (const op of plan) {
          if (snapshots.has(op.path)) continue;
          const exists = await strictExists(op.path);
          if (!exists) {
            snapshots.set(op.path, { existed: false });
            continue;
          }
          if (op.isBinary) {
            if (!canBinaryRoundTrip) {
              throw new Error(`覆盖或删除既有二进制文件 ${op.path} 需要完整的二进制读写快照能力，已中止更新。`);
            }
            const raw = await adapter.readBinary(op.path);
            let u8;
            if (raw instanceof ArrayBuffer) {
              u8 = new Uint8Array(raw.slice(0));
            } else if (ArrayBuffer.isView(raw)) {
              u8 = new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
            } else {
              throw new Error(`读取二进制快照失败（${op.path}），已中止更新。`);
            }
            snapshots.set(op.path, { existed: true, kind: 'binary', content: u8 });
          } else {
            const text = await adapter.read(op.path);
            if (typeof text !== 'string') {
              throw new Error(`读取文本快照失败（${op.path}），已中止更新。`);
            }
            snapshots.set(op.path, { existed: true, kind: 'text', content: text });
          }
        }

        // 4) 按规划顺序正式提交；任一步失败立即逆序回滚并显式暴露回滚异常
        /** @type {Array<{ path: string, snap: { existed: false } | { existed: true, kind: 'text' | 'binary', content: string | Uint8Array } }>} */
        const rollbackStack = [];
        const trackedPaths = new Set();
        const createdDirs = new Set();
        try {
          for (const op of plan) {
            if (op.subDir && typeof adapter.mkdir === 'function') {
              const dirPath = `${pluginDir}/${op.subDir}`;
              if (!createdDirs.has(dirPath)) {
                createdDirs.add(dirPath);
                await adapter.mkdir(dirPath).catch(() => {});
              }
            }
            const snap = snapshots.get(op.path);
            if (!snap) throw new Error(`内部错误：缺少目标路径快照 ${op.path}`);
            if (!trackedPaths.has(op.path)) {
              trackedPaths.add(op.path);
              rollbackStack.push({ path: op.path, snap });
            }
            if (op.kind === 'writeText') {
              await adapter.write(op.path, String(op.content ?? ''));
            } else if (op.kind === 'writeBinary') {
              const bytes = /** @type {Uint8Array} */ (op.content);
              const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
              await adapter.writeBinary(op.path, ab);
            } else if (op.kind === 'remove') {
              await adapter.remove(op.path);
            }
          }
        } catch (writeErr) {
          /** @type {Array<{ path: string, message: string }>} */
          const rollbackFailures = [];
          for (let i = rollbackStack.length - 1; i >= 0; i--) {
            const rec = rollbackStack[i];
            try {
              if (rec.snap.existed) {
                if (rec.snap.kind === 'binary') {
                  if (typeof adapter.writeBinary !== 'function') {
                    throw new Error('缺少二进制写入能力');
                  }
                  const u8 = /** @type {Uint8Array} */ (rec.snap.content);
                  await adapter.writeBinary(rec.path, u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
                } else {
                  await adapter.write(rec.path, String(rec.snap.content));
                }
              } else {
                const stillThere = await adapter.exists(rec.path);
                if (stillThere) {
                  if (typeof adapter.remove !== 'function') {
                    throw new Error('缺少删除能力以清理新建文件');
                  }
                  await adapter.remove(rec.path);
                }
              }
            } catch (rbErr) {
              const rbMsg = rbErr?.message || String(rbErr);
              ciyuDiagLog(`update:rollback:${rec.path}`, rbErr);
              rollbackFailures.push({ path: rec.path, message: rbMsg });
            }
          }
          if (rollbackFailures.length > 0) {
            const failedList = rollbackFailures.map(f => f.path).join('、');
            const wrapped = Object.assign(
              new Error(`${writeErr?.message || '写入失败'}；回滚时以下文件未能自动恢复：${failedList}`),
              { cause: writeErr, rollbackFailedPaths: rollbackFailures.map(f => f.path) }
            );
            throw wrapped;
          }
          throw writeErr;
        }

        this.updateState = {
          ...this.updateState,
          status: 'updated',
          message: `已成功更新至 v${targetVer}（已完整保留生词与设置数据），点击「立即重载生效」即可启用新版！`,
        };
        this.notify();
        new Notice(`词屿已更新至 v${targetVer}，点击「立即重载生效」即可使用新版！`, 7000);
      } catch (error) {
        const msg = error?.message || '下载或写入失败';
        this.updateState = {
          ...this.updateState,
          status: 'error',
          message: `更新失败：${msg}`,
        };
        this.notify();
        throw error;
      }
    } finally {
      this._updateInFlight = false;
    }
  }

  async reloadPlugin() {
    new Notice('正在重载 Obsidian 以启用新版词屿…', 2000);
    const app = this.plugin.app;
    try { app?.setting?.close?.(); } catch {}
    await new Promise(resolve => setTimeout(resolve, 120));
    if (app?.commands?.executeCommandById?.('app:reload')) return;
    if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
      window.location.reload();
      return;
    }
    const pluginId = this.plugin.manifest?.id || 'ciyu-study';
    const pluginsMgr = app?.plugins;
    if (pluginsMgr?.disablePlugin && pluginsMgr?.enablePlugin) {
      await pluginsMgr.loadManifests?.();
      await pluginsMgr.disablePlugin(pluginId);
      await pluginsMgr.enablePlugin(pluginId);
      return;
    }
    const cmdPaletteKey = detectPlatform().isAppleKeyboard ? '⌘P' : 'Ctrl+P';
    new Notice(`请按 ${cmdPaletteKey} 执行「重新加载应用」以启用新版词屿。`, 6000);
  }

  async saveCloudApi(patch) {
    await this.plugin.commit(draft => {
      draft.settings.cloudApi = {
        ...DEFAULT_SETTINGS.cloudApi,
        ...(draft.settings.cloudApi || {}),
        ...(patch || {}),
      };
    }, ['lookup', 'settings']);
    this.notify();
  }

  async testCloudApi() {
    const cloud = this.plugin.settings?.cloudApi;
    if (!cloud?.baseUrl || !cloud?.model || !cloud?.apiKey) {
      throw new Error('请先填写接口地址、模型名和 API Key。');
    }
    const testSettings = {
      ...this.plugin.settings,
      cloudApi: { ...cloud, enabled: true },
    };
    new Notice(`正在测试云端模型 ${cloud.model}…`, 2500);
    const entry = await translateWithModel(testSettings, 'resilience', '', undefined, false, false);
    if (!cloud.enabled) {
      await this.saveCloudApi({ enabled: true });
    }
    new Notice(`云端模型连接成功！resilience → ${entry.translation}`, 4200);
  }

  async installOllamaOnMac() {
    const plat = detectPlatform();
    if (plat.isMacDesktop) {
      const fs = require('fs');
      const os = require('os');
      const path = require('path');
      const { execFile } = require('child_process');
      const appCandidates = [
        '/Applications/Ollama.app',
        path.join(os.homedir(), 'Applications', 'Ollama.app'),
      ];
      const installedApp = appCandidates.find(p => {
        try { return fs.existsSync(p); } catch { return false; }
      });
      if (installedApp) {
        execFile('/usr/bin/open', ['-a', installedApp], () => {});
        new Notice('已为你启动 Ollama.app，正在自动连接本机模型服务…', 4500);
        for (const delay of [1500, 3500, 6000]) {
          setTimeout(() => {
            if (this.connectionStatus !== 'connected') void this.check();
          }, delay);
        }
        return;
      }
    }
    new OllamaInstallModal(this.plugin.app, this, plat).open();
  }

  callbacks() {
    const launch = task => (...args) => Promise.resolve().then(() => task(...args)).catch(reportError);
    return {
      onEndpointChange: launch(value => this.setEndpoint(value)),
      onInstallOllama: launch(() => this.installOllamaOnMac()),
      onCloudApiChange: launch(patch => this.saveCloudApi(patch)),
      onTogglePublicFallbackTranslate: launch(enabled => this.save('allowPublicFallbackTranslate', enabled === true, ['lookup', 'settings'])),
      onTestCloudApi: launch(() => this.testCloudApi()),
      onCheckConnection: launch(() => this.check()),
      onSetHotkey: launch((commandId, binding) => this.setHotkey(commandId, binding)),
      onClearHotkey: launch(commandId => this.clearHotkey(commandId)),
      onOpenObsidianHotkeys: () => this.openObsidianHotkeys(),
      onGithubRepoChange: launch(repo => this.setGithubRepo(repo)),
      onToggleAutoCheckUpdates: launch(enabled => this.save('autoCheckUpdates', Boolean(enabled))),
      onCheckPluginUpdate: launch(() => this.checkForUpdates({ silent: false })),
      onInstallPluginUpdate: launch(() => this.installLatestUpdate()),
      onReloadPlugin: launch(() => this.reloadPlugin()),
      onLoadFullChangelog: async () => {
        try {
          const path = pluginDirectory(this.plugin) + '/CHANGELOG.md';
          return await this.plugin.app.vault.adapter.read(path);
        } catch {
          return null;
        }
      },
      onCustomModel: launch(value => this.selectOllama(value)),
      onSelectModel: launch(value => this.selectOllama(value)),
      onDiscoverModels: launch(() => this.discover()),
      onUseDiscovered: launch(item => this.useDiscovered(item)),
      onStartDownload: launch(model => this.downloadModel(model)),
      onCancelDownload: () => this.cancelDownload(),
      onDeleteModel: model => this.confirmDelete(model),
      onRetryDownload: launch(model => this.downloadModel(model)),
      onRunTranslationTest: launch(() => this.testTranslation()),
      onRetryTranslationTest: launch(() => this.testTranslation()),
      onToggleLiquidGlass: launch(enabled => this.setGlass(enabled)),
      onToggleReducedTransparency: launch(enabled => this.setTransparency(enabled)),
      onToggleReducedMotion: launch(enabled => this.save('reducedMotion', enabled)),
      onToggleEdgeRefraction: launch(enabled => this.save('edgeRefraction', enabled)),
      onToggleEnglishSerif: launch(enabled => this.setEnglishSerif(enabled)),
      onGlassOpacityChange: launch(pct => {
        const clamped = Math.max(20, Math.min(100, Math.round(Number(pct) || 68)));
        return this.save('glassOpacity', clamped);
      }),
      onSelectColorTheme: launch(async themeId => {
        const nextId = themeId || 'system';
        await this.save('colorTheme', nextId);
        if (nextId === 'apple-dark' || nextId === 'apple-light') {
          const obsidianScheme = nextId === 'apple-dark' ? 'obsidian' : 'moonstone';
          try {
            this.plugin.app?.vault?.setConfig?.('theme', obsidianScheme);
            this.plugin.app?.setTheme?.(obsidianScheme);
            this.plugin.app?.workspace?.trigger?.('css-change');
          } catch {}
        }
      }),
      onCustomThemeChange: launch(colors =>
        this.plugin.commit(draft => {
          draft.settings.colorTheme = 'custom';
          draft.settings.customTheme = {
            ...DEFAULT_SETTINGS.customTheme,
            ...(draft.settings.customTheme || {}),
            ...(colors || {}),
          };
        }, []).then(() => this.notify())
      ),
      onContextChange: launch(enabled => this.save('useContext', enabled)),
      onToggleReadingLock: launch(enabled => this.plugin.ipadPencil?.setReadingLock(enabled, { switchToSource: !enabled })),
      onTogglePenOnlyLock: launch(enabled => this.plugin.ipadPencil?.setPenOnlyLock(enabled)),
      onSpeechEngineChange: launch(engine => this.save('speechEngine', engine === 'system' ? 'system' : 'human')),
      onSpeechAccentChange: launch(accent => this.save('speechAccent', accent === 'uk' ? 'uk' : 'us')),
      onAutoSpeakOnLookupChange: launch(enabled => this.save('autoSpeakOnLookup', Boolean(enabled))),
      onHideExamTabChange: launch(hidden => this.save('hideExamTab', Boolean(hidden), ['lookup'])),
      onTactileSoundChange: launch(enabled => this.save('tactileSoundEnabled', Boolean(enabled), ['lookup', 'review'])),
      onCopyDiagLog: launch(async () => {
        const list = typeof getCiyuDiagnostics === 'function' ? getCiyuDiagnostics() : [];
        const text = list.length
          ? list.map(item => `[${item.ts}] (${item.scope}) ${item.message}`).join('\n')
          : '词屿诊断日志为空（近期运行零异常）。';
        const nav = typeof navigator !== 'undefined' ? navigator : null;
        if (nav?.clipboard?.writeText) {
          await nav.clipboard.writeText(text);
          new Notice(list.length ? `已复制最近 ${list.length} 条诊断日志。` : '近期运行零异常，已复制状态摘要。', 2600);
        } else {
          new Notice(`当前共有 ${list.length} 条诊断记录。`, 2600);
        }
      }),
      onReviewSchedulerChange: launch(mode => this.save('reviewScheduler', mode === 'classic' ? 'classic' : 'fsrs', ['review'])),
      onFsrsRetentionChange: launch(val => {
        const clamped = Math.min(0.95, Math.max(0.8, Number(val) || 0.9));
        return this.save('fsrsDesiredRetention', Number(clamped.toFixed(2)), ['review']);
      }),
      onExamTargetDateChange: launch(dateStr => {
        const cleaned = clean(dateStr || '', 20);
        if (cleaned && !/^\d{4}-\d{2}-\d{2}$/u.test(cleaned)) throw new Error('请输入 YYYY-MM-DD 格式的考试日期。');
        return this.save('examTargetDate', cleaned, ['review']);
      }),
      onWordWiseLevelChange: launch(async level => {
        const safeLevel = ['off', 'vocab', 'cet6', 'cet4'].includes(level) ? level : 'off';
        await this.save('wordWiseLevel', safeLevel, []);
        this.plugin.refreshReadingViewsForWordWise?.();
      }),
      onResetWordWiseKnown: launch(async () => {
        await this.save('wordWiseKnownWords', [], []);
        this.plugin.refreshReadingViewsForWordWise?.();
        new Notice('已清空伴读忽略词表，阅读视图将恢复标注');
      }),
      onToggleDesktopAltHoverPeek: launch(enabled => this.save('desktopAltHoverPeek', Boolean(enabled), [])),
      onTogglePretestBlurVocabGloss: launch(enabled => this.save('pretestBlurVocabGloss', Boolean(enabled), ['lookup'])),
      onPreviewSpeech: launch(sample => this.plugin.speak(sample, { force: true })),
      onArchiveFolderChange: launch(value => {
        if (!value || value.startsWith('/') || value.split('/').some(part => ['.', '..'].includes(part))
            || /[\\:*?"<>|]/u.test(value)) throw new Error('请输入有效的库内相对目录。');
        return this.save('archiveFolder', normalizePath(value), ['archive']);
      }),
      onArchiveAutoAddVocabChange: launch(enabled => this.save('archiveAutoAddVocab', Boolean(enabled), ['lookup', 'settings'])),
      onDailyGoalWordsChange: launch(async goal => {
        const clamped = Math.max(5, Math.min(100, Math.round(Number(goal) || 10)));
        await this.save('dailyGoalWords', clamped, ['lookup', 'review', 'settings']);
        this.plugin.updateStatusBar?.();
      }),
      onToggleStatusBarReminder: launch(async enabled => {
        await this.save('showStatusBarReminder', Boolean(enabled), ['settings']);
        this.plugin.updateStatusBar?.();
      }),
    };
  }
}

class DeleteModelModal extends CiyuModal {
  constructor(app, model, onDelete) {
    super(app);
    this.model = model;
    this.onDelete = onDelete;
  }

  onOpen() {
    super.onOpen();
    this.heading('删除本地模型');
    this.contentEl.createEl('p', { text: '确定从本机 Ollama 删除「' + this.model + '」？' });
    this.contentEl.createEl('p', { text: '其他使用此 Ollama 的应用也将无法调用该模型。需要时可以重新下载。' });
    const status = statusRegion(this.contentEl);
    const actions = this.contentEl.createDiv({ cls: 'ciyu-model-actions' });
    const cancel = action(actions, '取消', () => this.close());
    cancel.focus();
    action(actions, '确认删除', async () => {
      cancel.disabled = true;
      status.setText('正在删除模型…');
      try {
        await this.onDelete();
        this.close();
      } catch (error) {
        status.setText(error.message || '删除失败，请重试。');
      } finally {
        cancel.disabled = false;
      }
    }, { danger: true });
  }
}

class CiyuSettings extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    this.hide();
    this.containerEl.empty();
    const root = this.containerEl.createDiv({ cls: 'ciyu-ui cyu ciyu-settings-host' });
    this.rootEl = root;
    const model = this.plugin.modelUi;
    const dictSlot = document.createElement('section');
    dictSlot.className = 'ciyu-dictionaries-view';
    const renderDictSlot = () => {
      dictSlot.replaceChildren();
      manageWordPacks(dictSlot, this.plugin);
    };
    renderDictSlot();
    this.handle = CiyuUI.createSettingsView(
      { ...model.props(), dictionarySlot: dictSlot },
      model.callbacks()
    );
    root.appendChild(this.handle.element);
    CiyuUI.applyGlassPreferences(root, appearance(this.plugin.settings, this.plugin));
    this.listener = () => {
      renderDictSlot();
      this.handle?.update({ ...model.props(), dictionarySlot: dictSlot });
      CiyuUI.applyGlassPreferences(root, appearance(this.plugin.settings, this.plugin));
    };
    model.listeners.add(this.listener);
    if (model.connectionStatus === 'disconnected') void model.check();
  }

  hide() {
    this.plugin.modelUi.listeners.delete(this.listener);
    CiyuUI.disposeGlassPreferences?.(this.rootEl);
    this.rootEl = null;
    this.handle?.destroy();
    this.handle = null;
  }
}


class OllamaInstallModal extends CiyuModal {
  constructor(app, modelUi, platform) {
    super(app);
    this.modelUi = modelUi;
    this.platform = platform || detectPlatform();
    this.activeChild = null;
    this.installing = false;
  }

  onOpen() {
    const isMobile = this.platform.isMobile;
    const isMac = this.platform.isMacDesktop;
    const isWin = this.platform.platform === 'win32';
    this.titleEl.setText(isMobile ? 'iPad 如何连接电脑上的 Ollama' : '傻瓜式一键安装本地模型引擎（Ollama）');
    const root = this.contentEl;
    root.empty();
    root.classList.add('ciyu-ui', 'cyu');

    if (isMobile) {
      root.createEl('p', {
        cls: 'ciyu-ollama-intro',
        text: 'iPad 本身无法安装 Ollama，但你平时查词、背单词和六级精听都已经内置离线可用。如果希望在 iPad 上也用 AI 整句翻译和深度词根拆解，只要连上同一 Wi-Fi 下电脑里的 Ollama 即可：',
      });

      const stepsBox = root.createDiv({ cls: 'ciyu-ollama-steps' });
      for (const line of [
        '第 1 步（在 Mac / Windows 电脑上）：打开词屿，点右上角「安装 Ollama」一键装好并运行',
        '第 2 步（让电脑允许同 Wi-Fi 访问）：Mac 终端执行一次 launchctl setenv OLLAMA_HOST "0.0.0.0" 后重启 Ollama（Windows 环境变量设 OLLAMA_HOST=0.0.0.0）',
        '第 3 步（回到 iPad）：在下方填入电脑的局域网地址（例如 http://192.168.1.8:11434），点「保存并连接」即可',
      ]) {
        stepsBox.createDiv({ cls: 'ciyu-ollama-step-line', text: line });
      }

      const inputRow = root.createDiv({ cls: 'ciyu-ollama-input-row' });
      const urlInput = inputRow.createEl('input', {
        cls: 'ciyu-ollama-url-input',
        type: 'url',
        placeholder: 'http://192.168.1.8:11434',
        value: this.modelUi.plugin.settings.baseUrl || '',
      });

      const statusEl = root.createDiv({ cls: 'ciyu-ollama-status' });

      const saveBtn = inputRow.createEl('button', {
        cls: 'ciyu-btn ciyu-btn--primary',
        text: '保存并连接',
      });
      saveBtn.type = 'button';
      saveBtn.addEventListener('click', async () => {
        const val = urlInput.value.trim();
        if (!val) {
          statusEl.setText('请先输入电脑的局域网地址，例如 http://192.168.1.8:11434');
          return;
        }
        statusEl.setText('正在保存地址并尝试连接电脑上的 Ollama…');
        try {
          await this.modelUi.setEndpoint(val);
          if (this.modelUi.connectionStatus === 'connected') {
            new Notice('已成功连上电脑的 Ollama！', 3200);
            this.close();
          } else {
            statusEl.setText('暂未连上：请确认电脑与 iPad 在同一 Wi-Fi，且电脑已重启 Ollama 并放行 11434 端口。');
          }
        } catch (err) {
          statusEl.setText(err?.message || '连接失败，请检查地址格式。');
        }
      });
      return;
    }

    root.createEl('p', {
      cls: 'ciyu-ollama-intro',
      text: '离线查词不需要装 Ollama；装上 Ollama 后即可免费本地运行整句翻译、六级题目翻译与 AI 词根拆解（全程本机运行，不上传数据）。',
    });

    const stepsBox = root.createDiv({ cls: 'ciyu-ollama-steps' });
    const stepLines = isMac
      ? [
          '第 1 步：点下方「全自动下载并安装」（自动装进 ~/Applications，无需输密码）',
          '第 2 步：装完会自动启动菜单栏小羊驼图标并自动连上词屿',
          '第 3 步：在「设置 → 本地模型」选 qwen2.5:1.5b 点下载即可用',
        ]
      : isWin
      ? [
          '第 1 步：点下方按钮下载官方 OllamaSetup.exe',
          '第 2 步：双击安装包，一路点「Install」装完即可',
          '第 3 步：右下角托盘出现小羊驼图标后，点下方「立即检测连接」',
        ]
      : [
          '第 1 步：复制下方官方一行安装命令到终端执行',
          '第 2 步：安装完成后点下方「立即检测连接」即可自动连上',
        ];
    for (const line of stepLines) {
      stepsBox.createDiv({ cls: 'ciyu-ollama-step-line', text: line });
    }

    const statusEl = root.createDiv({ cls: 'ciyu-ollama-status' });

    const actions = root.createDiv({ cls: 'ciyu-ollama-actions' });

    if (isMac) {
      const autoBtn = actions.createEl('button', {
        cls: 'ciyu-btn ciyu-btn--primary',
        text: '全自动下载并安装（推荐）',
      });
      autoBtn.type = 'button';
      autoBtn.addEventListener('click', () => {
        if (this.installing) return;
        this.runMacAutoInstall(autoBtn, statusEl);
      });

      const browserBtn = actions.createEl('button', {
        cls: 'ciyu-btn ciyu-btn--glass',
        text: '浏览器下载安装包',
      });
      browserBtn.type = 'button';
      browserBtn.addEventListener('click', () => {
        const { execFile } = require('child_process');
        execFile('/usr/bin/open', ['https://ollama.com/download/Ollama-darwin.zip'], () => {});
        statusEl.setText('已拉起浏览器下载 Ollama-darwin.zip，解压拖进「应用程序」打开后再点检测。');
      });
    } else if (isWin) {
      const winBtn = actions.createEl('button', {
        cls: 'ciyu-btn ciyu-btn--primary',
        text: '一键下载 Windows 安装包（OllamaSetup.exe）',
      });
      winBtn.type = 'button';
      winBtn.addEventListener('click', () => {
        window.open('https://ollama.com/download/OllamaSetup.exe', '_blank', 'noopener');
        statusEl.setText('已开始下载 OllamaSetup.exe，双击安装完成后点右侧「立即检测连接」。');
      });
    } else {
      const cmdBtn = actions.createEl('button', {
        cls: 'ciyu-btn ciyu-btn--primary',
        text: '复制官方一键安装命令',
      });
      cmdBtn.type = 'button';
      cmdBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText('curl -fsSL https://ollama.com/install.sh | sh');
          statusEl.setText('已复制：curl -fsSL https://ollama.com/install.sh | sh');
        } catch {}
      });
    }

    const checkBtn = actions.createEl('button', {
      cls: 'ciyu-btn ciyu-btn--glass',
      text: '我已装好，立即检测连接',
    });
    checkBtn.type = 'button';
    checkBtn.addEventListener('click', async () => {
      statusEl.setText('正在检测本地 Ollama 服务…');
      await this.modelUi.check();
      if (this.modelUi.connectionStatus === 'connected') {
        new Notice('Ollama 已成功连接！', 3000);
        this.close();
      } else {
        statusEl.setText('暂未检测到运行中的 Ollama，请确认已打开 Ollama 应用后再试。');
      }
    });
  }

  runMacAutoInstall(autoBtn, statusEl) {
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const { spawn, execFile } = require('child_process');
    this.installing = true;
    autoBtn.disabled = true;
    autoBtn.setText('正在下载 Ollama…');
    statusEl.setText('正在从官方下载 Ollama-darwin.zip（约 180 MB），请稍候…');

    const tmpZip = path.join(os.tmpdir(), 'ciyu-ollama-darwin.zip');
    const tmpDir = path.join(os.tmpdir(), 'ciyu-ollama-extract');
    const targetDir = path.join(os.homedir(), 'Applications');
    const targetApp = path.join(targetDir, 'Ollama.app');

    try { fs.rmSync(tmpZip, { force: true }); } catch {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}

    const child = spawn('/usr/bin/curl', [
      '-fL',
      '--connect-timeout', '20',
      '-o', tmpZip,
      'https://ollama.com/download/Ollama-darwin.zip',
    ]);
    this.closed = false;
    this.activeChild = child;

    const clearProgress = () => {
      if (this.progressTimer) {
        clearInterval(this.progressTimer);
        this.progressTimer = null;
      }
    };
    clearProgress();
    this.progressTimer = setInterval(() => {
      if (this.closed) { clearProgress(); return; }
      try {
        if (fs.existsSync(tmpZip)) {
          const mb = (fs.statSync(tmpZip).size / (1024 * 1024)).toFixed(1);
          statusEl.setText(`正在下载官方 Ollama-darwin.zip：已下载 ${mb} MB…`);
        }
      } catch {}
    }, 600);

    child.on('error', err => {
      clearProgress();
      this.activeChild = null;
      this.installing = false;
      if (this.closed) return;
      autoBtn.disabled = false;
      autoBtn.setText('重试自动安装');
      statusEl.setText(`自动下载启动失败：${err?.message || '未知错误'}`);
    });

    child.on('close', code => {
      clearProgress();
      this.activeChild = null;
      if (this.closed) {
        this.installing = false;
        return;
      }
      if (code !== 0) {
        this.installing = false;
        autoBtn.disabled = false;
        autoBtn.setText('重试自动安装');
        statusEl.setText('自动下载受阻（可能是网络超时），可点旁边「浏览器下载安装包」手动下载。');
        return;
      }

      autoBtn.setText('正在解压安装…');
      statusEl.setText('下载完成，正在自动解压并安装到 ~/Applications/Ollama.app…');
      try { fs.mkdirSync(targetDir, { recursive: true }); } catch {}

      execFile('/usr/bin/ditto', ['-xk', tmpZip, tmpDir], err => {
        try { fs.rmSync(tmpZip, { force: true }); } catch {}
        if (this.closed) {
          this.installing = false;
          return;
        }
        if (err) {
          this.installing = false;
          autoBtn.disabled = false;
          autoBtn.setText('重试自动安装');
          statusEl.setText(`解压失败：${err.message}`);
          return;
        }
        const extractedApp = path.join(tmpDir, 'Ollama.app');
        if (!fs.existsSync(extractedApp)) {
          this.installing = false;
          autoBtn.disabled = false;
          autoBtn.setText('重试自动安装');
          statusEl.setText('未在压缩包中找到 Ollama.app，请改用浏览器下载。');
          return;
        }
        try {
          fs.rmSync(targetApp, { recursive: true, force: true });
          fs.renameSync(extractedApp, targetApp);
          fs.rmSync(tmpDir, { recursive: true, force: true });
        } catch (moveErr) {
          this.installing = false;
          autoBtn.disabled = false;
          autoBtn.setText('重试自动安装');
          statusEl.setText(`移动应用失败：${moveErr.message}`);
          return;
        }

        statusEl.setText('安装完成！正在启动 Ollama 并自动连接词屿…');
        execFile('/usr/bin/open', ['-a', targetApp], () => {});
        const poll = async attempt => {
          if (this.closed) { this.installing = false; return; }
          await this.modelUi.check();
          if (this.closed) { this.installing = false; return; }
          if (this.modelUi.connectionStatus === 'connected') {
            this.installing = false;
            new Notice('Ollama 已自动装好并连接成功！', 4000);
            this.close();
            return;
          }
          if (attempt < 6) {
            this.pollTimer = setTimeout(() => void poll(attempt + 1), 2000);
          } else {
            this.installing = false;
            autoBtn.disabled = false;
            autoBtn.setText('已完成安装');
            statusEl.setText('Ollama 已启动，若系统弹出安全提示请点「打开」，随后点右侧「立即检测连接」。');
          }
        };
        this.pollTimer = setTimeout(() => void poll(1), 2200);
      });
    });
  }

  onClose() {
    this.closed = true;
    if (this.progressTimer) {
      clearInterval(this.progressTimer);
      this.progressTimer = null;
    }
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.activeChild) {
      try { this.activeChild.kill(); } catch {}
      this.activeChild = null;
    }
    this.installing = false;
  }
}
