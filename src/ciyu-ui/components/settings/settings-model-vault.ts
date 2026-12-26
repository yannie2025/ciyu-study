import { applyCssProps, el, runAsync } from '../../dom';
import { createIcon } from '../../icons';
import { playTactileTick, setTactileSoundEnabled } from '../../tactile';
import { showCiyuToast } from '../../toast';
import { attachLiquidLens } from '../LiquidSegmented';
import type { SettingsViewCallbacks, SettingsViewProps } from '../../types';
import {
  connectionMeta,
  createAppleGroup,
  createAppleSegmented,
  createSquircleIcon,
  createToggleRow,
  type TimerScheduler,
} from './settings-primitives';

/**
 * 分类 C：AI 与本地模型
 */
export function buildModelPane(
  props: SettingsViewProps,
  callbacks: SettingsViewCallbacks,
  scheduleTimer: TimerScheduler
): HTMLElement {
  const modelPane = el('div', 'ciyu-apple-pane');
  modelPane.dataset.applePane = 'model';
  modelPane.appendChild(
    el('h3', 'ciyu-apple-pane-title', props.isMobile ? 'AI 模型（免 Ollama）' : 'AI 与本地模型')
  );

  // 云端 API 模型（免 Ollama · 全端通用，iPad 推荐）
  if (callbacks.onCloudApiChange) {
    const cloud = props.cloudApi ?? {
      enabled: false,
      preset: 'siliconflow' as const,
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'Qwen/Qwen2.5-7B-Instruct',
      apiKey: '',
    };
    const CLOUD_PRESETS: Array<{
      id: 'siliconflow' | 'zhipu' | 'deepseek' | 'custom';
      label: string;
      baseUrl: string;
      model: string;
      keyUrl?: string;
    }> = [
      {
        id: 'siliconflow',
        label: '硅基流动(免费)',
        baseUrl: 'https://api.siliconflow.cn/v1',
        model: 'Qwen/Qwen2.5-7B-Instruct',
        keyUrl: 'https://cloud.siliconflow.cn/account/ak',
      },
      {
        id: 'zhipu',
        label: '智谱(免费·极速)',
        baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
        model: 'glm-4-flash',
        keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
      },
      {
        id: 'deepseek',
        label: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
        keyUrl: 'https://platform.deepseek.com/api_keys',
      },
      { id: 'custom', label: '自定义', baseUrl: cloud.baseUrl || '', model: cloud.model || '' },
    ];
    const activePreset = CLOUD_PRESETS.find((p) => p.id === cloud.preset) ?? CLOUD_PRESETS[0];

    const cloudToggleRow = createToggleRow({
      title: '启用云端 API（免装 Ollama）',
      description: 'iPad 与桌面通用：填一个 API Key 即可随时 AI 翻译与拆词根，彻底不用装 Ollama',
      icon: 'sparkles',
      tone: 'blue',
      checked: Boolean(cloud.enabled),
      onChange: (next) => callbacks.onCloudApiChange?.({ enabled: next }),
    });

    const presetRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    const presetPills = el('div', 'ciyu-toolbar-actions');
    for (const p of CLOUD_PRESETS) {
      const pBtn = el(
        'button',
        cloud.preset === p.id ? 'ciyu-mini-btn ciyu-mini-btn--accent' : 'ciyu-mini-btn',
        p.label
      );
      pBtn.type = 'button';
      pBtn.addEventListener('click', () => {
        callbacks.onCloudApiChange?.(
          p.id === 'custom'
            ? { preset: 'custom' }
            : { preset: p.id, baseUrl: p.baseUrl, model: p.model }
        );
      });
      presetPills.appendChild(pBtn);
    }
    presetRow.appendChild(presetPills);

    const cloudFormRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    const keyRow = el('div', 'ciyu-endpoint-row');
    const keyInput = el('input', 'ciyu-input');
    keyInput.type = 'password';
    keyInput.defaultValue = cloud.apiKey || '';
    keyInput.placeholder = '粘贴 API Key（如 sk-...）';
    keyInput.setAttribute('aria-label', '云端 API Key');
    const keyEyeBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '显示');
    keyEyeBtn.type = 'button';
    keyEyeBtn.setAttribute('aria-pressed', 'false');
    keyEyeBtn.setAttribute('aria-label', '显示或隐藏云端 API Key');
    keyEyeBtn.addEventListener('click', () => {
      const reveal = keyInput.type === 'password';
      keyInput.type = reveal ? 'text' : 'password';
      keyEyeBtn.textContent = reveal ? '隐藏' : '显示';
      keyEyeBtn.setAttribute('aria-pressed', String(reveal));
    });
    keyRow.append(keyInput, keyEyeBtn);

    const modelInput = el('input', 'ciyu-input');
    modelInput.type = 'text';
    modelInput.defaultValue = cloud.model || '';
    modelInput.placeholder = '模型名（如 Qwen/Qwen2.5-7B-Instruct）';
    modelInput.setAttribute('aria-label', '云端模型名称');

    const urlInput = el('input', 'ciyu-input');
    urlInput.type = 'url';
    urlInput.defaultValue = cloud.baseUrl || '';
    urlInput.placeholder = '接口地址（如 https://api.siliconflow.cn/v1）';
    urlInput.setAttribute('aria-label', '云端接口地址');

    const cloudBtnRow = el('div', 'ciyu-toolbar-actions');
    if (activePreset.keyUrl) {
      const getKeyLink = el('a', 'ciyu-mini-btn', '免费领 Key ↗');
      getKeyLink.href = activePreset.keyUrl;
      getKeyLink.target = '_blank';
      getKeyLink.rel = 'noopener noreferrer';
      cloudBtnRow.appendChild(getKeyLink);
    }

    const pasteKeyBtn = el('button', 'ciyu-mini-btn ciyu-mini-btn--accent', '剪贴板一键填入并启用');
    pasteKeyBtn.type = 'button';
    pasteKeyBtn.addEventListener(
      'click',
      runAsync(async () => {
        try {
          const clip = (await navigator.clipboard.readText()).trim();
          if (!clip || clip.length < 10 || /\s/.test(clip)) {
            pasteKeyBtn.textContent = '剪贴板无有效 Key';
            scheduleTimer(() => {
              if (pasteKeyBtn.isConnected) pasteKeyBtn.textContent = '剪贴板一键填入并启用';
            }, 2000);
            return;
          }
          keyInput.value = clip;
          callbacks.onCloudApiChange?.({
            enabled: true,
            apiKey: clip,
            model: modelInput.value.trim() || activePreset.model,
            baseUrl: urlInput.value.trim() || activePreset.baseUrl,
          });
          scheduleTimer(() => callbacks.onTestCloudApi?.(), 150);
        } catch {
          pasteKeyBtn.textContent = '请手动粘贴到上方输入框';
          scheduleTimer(() => {
            if (pasteKeyBtn.isConnected) pasteKeyBtn.textContent = '剪贴板一键填入并启用';
          }, 2200);
        }
      })
    );

    const saveCloudBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '保存配置');
    saveCloudBtn.type = 'button';
    saveCloudBtn.addEventListener('click', () => {
      callbacks.onCloudApiChange?.({
        apiKey: keyInput.value.trim(),
        model: modelInput.value.trim(),
        baseUrl: urlInput.value.trim(),
      });
      showCiyuToast('已保存云端 API 配置', { tone: 'success' });
    });

    const testCloudBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '保存并测试连接');
    testCloudBtn.type = 'button';
    testCloudBtn.addEventListener(
      'click',
      runAsync(async () => {
        callbacks.onCloudApiChange?.({
          enabled: true,
          apiKey: keyInput.value.trim(),
          model: modelInput.value.trim(),
          baseUrl: urlInput.value.trim(),
        });
        scheduleTimer(() => callbacks.onTestCloudApi?.(), 120);
      })
    );
    cloudBtnRow.append(pasteKeyBtn, saveCloudBtn, testCloudBtn);
    cloudFormRow.append(keyRow, modelInput, urlInput, cloudBtnRow);

    modelPane.appendChild(
      createAppleGroup('云端 API 模型（免 Ollama · 支持免费额度）', [
        cloudToggleRow,
        presetRow,
        cloudFormRow,
      ])
    );
  }

  if (callbacks.onTogglePublicFallbackTranslate) {
    const publicFallbackRow = createToggleRow({
      title: '允许公共在线翻译兜底（默认关闭）',
      description:
        '仅在本机模型不可用且未启用云端 API 时，将当前选文（最多 500 字）发送至第三方公开翻译服务（MyMemory / Google）',
      icon: 'alert-circle',
      tone: 'orange',
      checked: props.allowPublicFallbackTranslate === true,
      onChange: (next) => callbacks.onTogglePublicFallbackTranslate?.(next === true),
    });
    modelPane.appendChild(createAppleGroup('公共在线兜底与隐私授权', [publicFallbackRow]));
  }

  // Ollama 连接状态分组
  const connStatusRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
  const connLead = el('div', 'ciyu-apple-row-lead');
  connLead.append(
    createSquircleIcon('sliders', 'indigo'),
    el('span', 'ciyu-toggle-title', 'Ollama 本地服务')
  );
  const meta = connectionMeta(props.connectionStatus);
  const pill = el('span', meta.pillClass);
  pill.append(el('span', meta.dotClass), el('span', undefined, meta.label));
  connStatusRow.append(connLead, pill);

  const epRowWrap = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
  const epRow = el('div', 'ciyu-endpoint-row');
  const epInput = el('input', 'ciyu-input');
  epInput.type = 'url';
  epInput.defaultValue = props.endpoint;
  epInput.placeholder = 'http://127.0.0.1:11434';
  epInput.setAttribute('aria-label', 'Ollama 服务地址');

  const checkBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
  checkBtn.type = 'button';
  checkBtn.disabled = props.connectionStatus === 'checking' || Boolean(props.deletingModelId);
  checkBtn.append(createIcon('refresh-cw', 'sm'), el('span', undefined, '检测'));
  checkBtn.addEventListener('click', () => {
    if (epInput.value.trim() !== props.endpoint) callbacks.onEndpointChange?.(epInput.value.trim());
    else callbacks.onCheckConnection?.();
  });
  epInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      checkBtn.click();
    }
  });
  epRow.append(epInput, checkBtn);
  epRowWrap.appendChild(epRow);

  const connFooterRow = el('div', 'ciyu-apple-row');
  const ollamaBtn = el(
    'button',
    props.connectionStatus === 'connected' ? 'ciyu-mini-btn' : 'ciyu-mini-btn ciyu-mini-btn--accent',
    props.isMobile
      ? 'iPad 局域网接入向导'
      : props.connectionStatus === 'connected'
        ? '启动 / 更新 Ollama'
        : '傻瓜式一键安装 Ollama'
  );
  ollamaBtn.type = 'button';
  ollamaBtn.title = props.isMobile
    ? '查看 iPad 通过同 Wi-Fi 连接电脑 Ollama 的 3 步向导'
    : '已安装直接启动 Ollama；未安装打开傻瓜式一键安装向导';
  ollamaBtn.addEventListener('click', () => callbacks.onInstallOllama?.());
  connFooterRow.append(
    el(
      'span',
      'ciyu-toggle-desc',
      props.connectionDetail ||
        (props.isMobile
          ? '离线查词免装模型；需 AI 翻译时可连电脑 Ollama'
          : '仅连接本机回环地址 127.0.0.1')
    ),
    ollamaBtn
  );

  modelPane.appendChild(createAppleGroup('服务连接', [connStatusRow, epRowWrap, connFooterRow]));

  // 自动发现本机模型（若有）
  if (props.discovery && callbacks.onDiscoverModels) {
    const discTopRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
    const dLead = el('div', 'ciyu-apple-row-lead');
    dLead.append(
      createSquircleIcon('search', 'purple'),
      (() => {
        const t = el('div', 'ciyu-toggle-text');
        t.append(
          el('span', 'ciyu-toggle-title', '自动发现本机模型'),
          el(
            'span',
            'ciyu-toggle-desc',
            props.inference
              ? `当前使用：${props.inference.model}`
              : '检测 Ollama、LM Studio 及兼容端口'
          )
        );
        return t;
      })()
    );
    const searchBtn = el(
      'button',
      'ciyu-btn ciyu-btn--glass ciyu-btn--sm',
      props.discovery.status === 'finding' ? '检测中…' : '搜索本机模型'
    );
    searchBtn.type = 'button';
    searchBtn.disabled = props.discovery.status === 'finding';
    searchBtn.addEventListener('click', () => callbacks.onDiscoverModels?.());
    discTopRow.append(dLead, searchBtn);

    const discRows: HTMLElement[] = [discTopRow];
    if (props.discovery.status === 'ready' && !props.discovery.models.length) {
      const emptyRow = el('div', 'ciyu-apple-row');
      emptyRow.appendChild(
        el('span', 'ciyu-toggle-desc', '未发现可用的本机模型，请先启动本地服务。')
      );
      discRows.push(emptyRow);
    }
    for (const item of props.discovery.models) {
      const row = el('div', 'ciyu-apple-row');
      const info = el('div', 'ciyu-model-info');
      info.append(
        el('strong', 'ciyu-model-name', item.model),
        el('span', 'ciyu-toggle-desc', `${item.label} · ${item.port}`)
      );
      const use = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '接入');
      use.type = 'button';
      use.addEventListener('click', () => callbacks.onUseDiscovered?.(item));
      row.append(info, use);
      discRows.push(row);
    }
    modelPane.appendChild(createAppleGroup('本机兼容推理服务', discRows));
  }

  // 翻译与释义模型列表
  const modelRows: HTMLElement[] = [];
  const curModelRow = el('div', 'ciyu-apple-row');
  curModelRow.append(
    el('span', 'ciyu-toggle-title', '当前选定模型'),
    el(
      'span',
      'ciyu-apple-value',
      'Ollama：' +
        props.selectedModelId +
        (props.models.some((m) => m.id === props.selectedModelId && m.installed) ? '' : '（未安装）')
    )
  );
  modelRows.push(curModelRow);

  for (const model of props.models) {
    const selected = model.id === props.selectedModelId && !props.inference;
    const row = el('div', 'ciyu-apple-row ciyu-model-option');
    row.setAttribute('data-selected', String(selected));
    const info = el('div', 'ciyu-model-info');
    info.append(
      el('span', 'ciyu-model-name', model.name),
      el('span', 'ciyu-model-desc', `${model.sizeLabel} · ${model.recommendation}`)
    );

    if (model.installed) {
      const useBtn = el(
        'button',
        selected ? 'ciyu-btn ciyu-btn--saved ciyu-btn--sm' : 'ciyu-btn ciyu-btn--glass ciyu-btn--sm',
        selected ? '使用中' : '切换'
      );
      useBtn.type = 'button';
      useBtn.setAttribute('aria-pressed', String(selected));
      useBtn.disabled = Boolean(props.deletingModelId);
      useBtn.addEventListener('click', () => callbacks.onSelectModel?.(model.id));
      const actions = el('div', 'ciyu-model-actions');
      actions.appendChild(useBtn);
      let confirmBar: HTMLElement | null = null;
      if (callbacks.onDeleteModel) {
        const deleting = props.deletingModelId === model.id;
        const remove = el(
          'button',
          'ciyu-btn ciyu-btn--danger ciyu-btn--sm',
          deleting ? '删除中…' : '删除'
        );
        remove.type = 'button';
        remove.setAttribute('aria-label', '删除本地模型 ' + model.name);
        remove.disabled =
          Boolean(props.deletingModelId) ||
          props.download.status === 'downloading' ||
          props.connectionStatus !== 'connected';
        const cBar = el('div', 'ciyu-confirm-bar ciyu-dict-confirm-bar');
        cBar.setAttribute('role', 'alertdialog');
        cBar.hidden = true;
        cBar.appendChild(
          el('span', undefined, `确认永久删除本地模型「${model.name}」（${model.sizeLabel}）？`)
        );
        const cActs = el('div', 'ciyu-form-actions');
        const cCancel = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
        cCancel.type = 'button';
        cCancel.addEventListener('click', () => {
          cBar.hidden = true;
        });
        const cOk = el('button', 'ciyu-btn ciyu-btn--danger ciyu-btn--sm', '确认删除');
        cOk.type = 'button';
        cOk.addEventListener('click', () => {
          cBar.hidden = true;
          callbacks.onDeleteModel?.(model.id);
        });
        cActs.append(cCancel, cOk);
        cBar.appendChild(cActs);
        confirmBar = cBar;
        remove.addEventListener('click', () => {
          cBar.hidden = !cBar.hidden;
        });
        actions.appendChild(remove);
      }
      row.append(info, actions);
      if (confirmBar) {
        const wrap = el('div', 'ciyu-dict-row-wrap');
        wrap.append(row, confirmBar);
        modelRows.push(wrap);
        continue;
      }
    } else {
      const isDownloadingThis =
        props.download.status === 'downloading' && props.download.modelId === model.id;
      const dlBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
      dlBtn.type = 'button';
      dlBtn.disabled = props.download.status === 'downloading' || Boolean(props.deletingModelId);
      dlBtn.append(
        createIcon('download', 'sm'),
        el('span', undefined, isDownloadingThis ? '下载中…' : '下载')
      );
      dlBtn.addEventListener('click', () => callbacks.onStartDownload?.(model.id));
      row.append(info, dlBtn);
    }
    modelRows.push(row);
  }

  if (callbacks.onCustomModel) {
    const formRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    const form = el('form', 'ciyu-endpoint-row');
    const custom = el('input', 'ciyu-input');
    custom.placeholder = '输入本地模型名称（如 qwen2.5:1.5b）';
    custom.setAttribute('aria-label', '本地模型名称');
    custom.required = true;
    custom.maxLength = 200;
    const add = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '选择');
    add.type = 'submit';
    form.append(custom, add);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      callbacks.onCustomModel?.(custom.value.trim());
    });
    formRow.appendChild(form);
    modelRows.push(formRow);
  }

  if (props.download.status !== 'idle') {
    const dlRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    const dlBox = el('div', 'ciyu-download-box');
    const dlMeta = el('div', 'ciyu-download-meta');
    if (props.download.status === 'downloading') {
      dlMeta.append(
        el('strong', undefined, `正在拉取 ${props.download.modelId ?? ''}`),
        el('span', undefined, `${props.download.progressPercent}%`)
      );
      const track = el('div', 'ciyu-progress-track');
      track.setAttribute('role', 'progressbar');
      track.setAttribute('aria-valuemin', '0');
      track.setAttribute('aria-valuemax', '100');
      track.setAttribute('aria-valuenow', String(props.download.progressPercent));
      const fill = el('div', 'ciyu-progress-fill');
      applyCssProps(fill, { width: `${props.download.progressPercent}%` });
      track.appendChild(fill);
      const bottom = el('div', 'ciyu-download-meta');
      bottom.appendChild(
        el(
          'span',
          undefined,
          [props.download.downloadedLabel, props.download.speedLabel].filter(Boolean).join(' · ')
        )
      );
      const cancelBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', () => callbacks.onCancelDownload?.());
      bottom.appendChild(cancelBtn);
      dlBox.append(dlMeta, track, bottom);
    } else if (props.download.status === 'completed') {
      dlMeta.append(
        el('span', undefined, `${props.download.modelId ?? '模型'} 已下载就绪`),
        el('span', 'ciyu-status-pill ciyu-status-pill--ok', '100%')
      );
      dlBox.appendChild(dlMeta);
    } else if (props.download.status === 'error') {
      dlMeta.append(
        el('span', undefined, props.download.errorMessage ?? '模型下载中断'),
        el('span', 'ciyu-status-pill ciyu-status-pill--error', '失败')
      );
      const retryBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
      retryBtn.type = 'button';
      retryBtn.append(createIcon('refresh-cw', 'sm'), el('span', undefined, '重试下载'));
      retryBtn.addEventListener('click', () =>
        callbacks.onRetryDownload?.(props.download.modelId ?? props.selectedModelId)
      );
      dlBox.append(dlMeta, retryBtn);
    }
    dlRow.appendChild(dlBox);
    modelRows.push(dlRow);
  }

  modelPane.appendChild(createAppleGroup('翻译与释义模型', modelRows));

  // 测试翻译分组
  const testTopRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
  const testLead = el('div', 'ciyu-apple-row-lead');
  testLead.append(
    createSquircleIcon('sparkles', 'purple'),
    (() => {
      const t = el('div', 'ciyu-toggle-text');
      t.append(
        el('span', 'ciyu-toggle-title', '测试翻译连通性'),
        el('span', 'ciyu-toggle-desc', `测试词：${props.translationTest.sampleText}`)
      );
      return t;
    })()
  );
  const runBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
  runBtn.type = 'button';
  runBtn.disabled = props.translationTest.status === 'running';
  runBtn.append(
    createIcon(props.translationTest.status === 'error' ? 'refresh-cw' : 'sparkles', 'sm'),
    el(
      'span',
      undefined,
      props.translationTest.status === 'running'
        ? '测试中…'
        : props.translationTest.status === 'error'
          ? '重试测试'
          : '运行测试'
    )
  );
  runBtn.addEventListener('click', () => {
    if (props.translationTest.status === 'error') callbacks.onRetryTranslationTest?.();
    else callbacks.onRunTranslationTest?.();
  });
  testTopRow.append(testLead, runBtn);

  const testRows: HTMLElement[] = [testTopRow];
  if (props.translationTest.status === 'success' && props.translationTest.outputText) {
    const okRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    const okBox = el('div', 'ciyu-test-result ciyu-test-result--ok');
    okBox.append(
      el('div', undefined, props.translationTest.outputText),
      el('span', 'ciyu-next-review-tag', `响应正常 · 耗时 ${props.translationTest.latencyMs ?? 420} ms`)
    );
    okRow.appendChild(okBox);
    testRows.push(okRow);
  } else if (props.translationTest.status === 'error') {
    const errRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    const errBox = el('div', 'ciyu-test-result ciyu-test-result--error');
    errBox.setAttribute('role', 'alert');
    errBox.appendChild(
      el(
        'div',
        undefined,
        props.translationTest.errorMessage ?? '翻译测试超时：请检查本地 Ollama 是否已加载对应模型。'
      )
    );
    errRow.appendChild(errBox);
    testRows.push(errRow);
  }
  modelPane.appendChild(createAppleGroup('翻译自检', testRows));

  return modelPane;
}

/**
 * 分类 D：笔记与归档
 */
export function buildVaultPane(
  props: SettingsViewProps,
  callbacks: SettingsViewCallbacks,
  registerCleanup?: (fn: () => void) => void
): HTMLElement {
  const vaultPane = el('div', 'ciyu-apple-pane');
  vaultPane.dataset.applePane = 'vault';
  vaultPane.appendChild(el('h3', 'ciyu-apple-pane-title', '笔记与归档'));

  if (props.archiveFolder !== undefined) {
    const dirRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    const dirLead = el('div', 'ciyu-apple-row-lead');
    dirLead.append(
      createSquircleIcon('calendar-days', 'orange'),
      (() => {
        const t = el('div', 'ciyu-toggle-text');
        t.append(
          el('span', 'ciyu-toggle-title', '每日词汇归档目录'),
          el('span', 'ciyu-toggle-desc', '以「一词一独立块」按日期归档，并支持跨天查重跳转')
        );
        return t;
      })()
    );
    const form = el('form', 'ciyu-endpoint-row');
    const folder = el('input', 'ciyu-input');
    folder.defaultValue = props.archiveFolder;
    folder.setAttribute('aria-label', '每日归档目录');
    folder.required = true;
    const save = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '保存目录');
    save.type = 'submit';
    form.append(folder, save);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      callbacks.onArchiveFolderChange?.(folder.value.trim());
      showCiyuToast('已保存每日词汇归档目录', { tone: 'success' });
    });
    dirRow.append(dirLead, form);

    const dailyGoalVal = Math.max(5, Math.min(100, Number(props.dailyGoalWords) || 10));
    const goalPresets: ReadonlyArray<{ id: string; label: string }> = [
      { id: '5', label: '5 词' },
      { id: '10', label: '10 词' },
      { id: '20', label: '20 词' },
      { id: '30', label: '30 词' },
    ];
    const activeGoalId = goalPresets.some((g) => Number(g.id) === dailyGoalVal)
      ? String(dailyGoalVal)
      : '10';
    const dailyGoalRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon ciyu-apple-row--stack');
    const goalLead = el('div', 'ciyu-apple-row-lead');
    goalLead.append(
      createSquircleIcon('sparkles', 'green'),
      (() => {
        const t = el('div', 'ciyu-toggle-text');
        t.append(
          el('span', 'ciyu-toggle-title', '每日学习目标'),
          el('span', 'ciyu-toggle-desc', '驱动首页学习环与达标庆祝（收词 + 复习合计）')
        );
        return t;
      })()
    );
    dailyGoalRow.append(
      goalLead,
      createAppleSegmented(
        goalPresets,
        activeGoalId,
        (id) => callbacks.onDailyGoalWordsChange?.(Number(id)),
        '每日学习目标',
        registerCleanup
      )
    );

    const vaultRows: HTMLElement[] = [
      dirRow,
      dailyGoalRow,
      createToggleRow({
        title: '归档今日时自动加入生词本',
        description: '开启后点「归档今日」自动同步纳入 FSRS 间隔复习，不再需要点两次',
        icon: 'bookmark',
        tone: 'blue',
        checked: props.archiveAutoAddVocab !== false,
        onChange: (next) => callbacks.onArchiveAutoAddVocabChange?.(next),
      }),
    ];
    if (!props.isMobile) {
      vaultRows.push(
        createToggleRow({
          title: '状态栏待复习提醒',
          description: '在 Obsidian 底部状态栏常驻待复习计数与连胜提醒，点击直达复习',
          icon: 'calendar-days',
          tone: 'green',
          checked: props.showStatusBarReminder !== false,
          onChange: (next) => callbacks.onToggleStatusBarReminder?.(next),
        })
      );
    }
    vaultRows.push(
      createToggleRow({
        title: '划词使用附近上下文',
        description: '将选区附近句子一并交给本地模型提升释义准确度',
        icon: 'file-text',
        tone: 'orange',
        checked: Boolean(props.useContext),
        onChange: (next) => callbacks.onContextChange?.(next),
      }),
      createToggleRow({
        title: '极简词典模式（隐藏底栏「题库」）',
        description: '仅保留查词 / 生词 / 复习 / 归档四枚核心底栏页签，适合专注英语阅读与背词',
        icon: 'sliders',
        tone: 'gray',
        checked: Boolean(props.hideExamTab),
        onChange: (next) => callbacks.onHideExamTabChange?.(next),
      }),
      createToggleRow({
        title: '轻触感微音效',
        description: '翻卡、评分、归档与复习通关时播放极轻的 WebAudio 触感提示音',
        icon: 'volume-2',
        tone: 'blue',
        checked: props.tactileSoundEnabled !== false,
        onChange: (next) => {
          setTactileSoundEnabled(next);
          if (next) playTactileTick('archive');
          callbacks.onTactileSoundChange?.(next);
        },
      })
    );

    if (callbacks.onCopyDiagLog) {
      const diagRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
      const diagLead = el('div', 'ciyu-apple-row-lead');
      const diagCount = props.diagLogCount ?? 0;
      diagLead.append(
        createSquircleIcon('alert-circle', 'gray'),
        (() => {
          const t = el('div', 'ciyu-toggle-text');
          t.append(
            el('span', 'ciyu-toggle-title', '运行诊断日志'),
            el(
              'span',
              'ciyu-toggle-desc',
              diagCount > 0
                ? `最近记录 ${diagCount} 条内部事件/异常（含多端同步合并记录）`
                : '近期运行零异常，遇到问题时可一键复制诊断信息'
            )
          );
          return t;
        })()
      );
      const copyDiagBtn = el('button', 'ciyu-mini-btn', '复制日志');
      copyDiagBtn.type = 'button';
      copyDiagBtn.addEventListener('click', () => callbacks.onCopyDiagLog?.());
      diagRow.append(diagLead, copyDiagBtn);
      vaultRows.push(diagRow);
    }

    vaultPane.appendChild(createAppleGroup('每日归档与学习节律', vaultRows));

    // 记忆调度（FSRS-6 动态记忆引擎 + 考期收敛）
    const schedulerMode = props.reviewScheduler === 'classic' ? 'classic' : 'fsrs';
    const retentionVal = Math.min(
      95,
      Math.max(80, Math.round((props.fsrsDesiredRetention ?? 0.9) * 100))
    );
    const examDateVal = props.examTargetDate ?? '';

    const schedulerRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon ciyu-apple-row--stack');
    const schedulerLead = el('div', 'ciyu-apple-row-lead');
    schedulerLead.append(
      createSquircleIcon('sparkles', 'blue'),
      (() => {
        const t = el('div', 'ciyu-toggle-text');
        t.append(
          el('span', 'ciyu-toggle-title', '记忆调度算法'),
          el('span', 'ciyu-toggle-desc', 'FSRS-6 按难度/稳定度动态排期并自动当轮回炉遗忘词')
        );
        return t;
      })()
    );
    const schedSeg = el('div', 'ciyu-apple-segmented');
    const fsrsBtn = el(
      'button',
      schedulerMode === 'fsrs' ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
      'FSRS-6'
    );
    fsrsBtn.type = 'button';
    const classicBtn = el(
      'button',
      schedulerMode === 'classic' ? 'ciyu-apple-seg-btn ciyu-apple-seg-btn--active' : 'ciyu-apple-seg-btn',
      '经典阶梯'
    );
    classicBtn.type = 'button';
    schedSeg.append(fsrsBtn, classicBtn);
    const schedLens = attachLiquidLens({
      container: schedSeg,
      buttons: [fsrsBtn, classicBtn],
      activeIndex: schedulerMode === 'classic' ? 1 : 0,
      cacheKey: 'ciyu-settings-scheduler',
      onSelect: (idx) => callbacks.onReviewSchedulerChange?.(idx === 1 ? 'classic' : 'fsrs'),
    });
    registerCleanup?.(() => schedLens.destroy?.());
    schedulerRow.append(schedulerLead, schedSeg);

    const fsrsRows: HTMLElement[] = [schedulerRow];
    if (schedulerMode === 'fsrs') {
      const retRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
      const retTop = el('div', 'ciyu-apple-row-top');
      const retLead = el('div', 'ciyu-apple-row-lead');
      retLead.append(
        createSquircleIcon('check', 'green'),
        (() => {
          const t = el('div', 'ciyu-toggle-text');
          t.append(
            el('span', 'ciyu-toggle-title', '目标记忆保留率'),
            el('span', 'ciyu-toggle-desc', '默认 90% 平衡效率与遗忘率；考前冲刺可调至 92%–94%')
          );
          return t;
        })()
      );
      const retValueLabel = el('span', 'ciyu-apple-row-value', `${retentionVal}%`);
      retTop.append(retLead, retValueLabel);

      const retSlider = el('input', 'ciyu-apple-slider');
      retSlider.type = 'range';
      retSlider.min = '80';
      retSlider.max = '95';
      retSlider.step = '1';
      retSlider.value = String(retentionVal);
      retSlider.setAttribute('aria-label', '目标记忆保留率');
      applyCssProps(retSlider, { '--ciyu-slider-pct': `${((retentionVal - 80) / 15) * 100}%` });
      retSlider.addEventListener('input', () => {
        const pct = Number(retSlider.value);
        retValueLabel.textContent = `${pct}%`;
        applyCssProps(retSlider, { '--ciyu-slider-pct': `${((pct - 80) / 15) * 100}%` });
      });
      retSlider.addEventListener('change', () => {
        const pct = Math.min(95, Math.max(80, Number(retSlider.value) || 90));
        callbacks.onFsrsRetentionChange?.(Number((pct / 100).toFixed(2)));
      });
      retRow.append(retTop, retSlider);
      fsrsRows.push(retRow);

      const examRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
      const examLead = el('div', 'ciyu-apple-row-lead');
      examLead.append(
        createSquircleIcon('calendar-days', 'purple'),
        (() => {
          const t = el('div', 'ciyu-toggle-text');
          t.append(
            el('span', 'ciyu-toggle-title', '目标考试日期（可选）'),
            el('span', 'ciyu-toggle-desc', '填写四六级考期后，自动按最优间隔山脊线收敛最大间隔，避免词条排到考后')
          );
          return t;
        })()
      );
      const examForm = el('form', 'ciyu-endpoint-row');
      const dateInput = el('input', 'ciyu-input');
      dateInput.type = 'date';
      dateInput.defaultValue = examDateVal;
      dateInput.value = examDateVal;
      dateInput.setAttribute('aria-label', '目标考试日期');
      const saveDateBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '保存考期');
      saveDateBtn.type = 'submit';
      examForm.append(dateInput, saveDateBtn);
      if (examDateVal) {
        const clearDateBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '清除');
        clearDateBtn.type = 'button';
        clearDateBtn.addEventListener('click', () => callbacks.onExamTargetDateChange?.(''));
        examForm.appendChild(clearDateBtn);
      }
      examForm.addEventListener('submit', (event) => {
        event.preventDefault();
        callbacks.onExamTargetDateChange?.(dateInput.value.trim());
      });
      examRow.append(examLead, examForm);
      fsrsRows.push(examRow);
    }
    vaultPane.appendChild(createAppleGroup('记忆调度（FSRS-6）', fsrsRows));

    // 阅读伴读（Word Wise）与桌面 Alt 悬停速览
    const wwLevel = props.wordWiseLevel ?? 'off';
    const wwRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    const wwLead = el('div', 'ciyu-apple-row-lead');
    wwLead.append(
      createSquircleIcon('book-open', 'green'),
      (() => {
        const t = el('div', 'ciyu-toggle-text');
        t.append(
          el('span', 'ciyu-toggle-title', '行间伴读（Word Wise）'),
          el('span', 'ciyu-toggle-desc', '阅读视图中自动为未掌握的进阶词加轻巧中文行间注音，已掌握词自动隐退')
        );
        return t;
      })()
    );
    const wwOptions: ReadonlyArray<{ id: 'off' | 'vocab' | 'cet6' | 'cet4'; label: string }> = [
      { id: 'off', label: '关闭' },
      { id: 'vocab', label: '生词' },
      { id: 'cet6', label: '六级+' },
      { id: 'cet4', label: '四级+' },
    ];
    const wwSeg = createAppleSegmented(
      wwOptions,
      wwLevel,
      (next) => callbacks.onWordWiseLevelChange?.(next),
      '行间伴读难度级别',
      registerCleanup
    );
    wwRow.append(wwLead, wwSeg);

    const readingAssistRows: HTMLElement[] = [wwRow];
    if ((props.wordWiseKnownCount ?? 0) > 0 && callbacks.onResetWordWiseKnown) {
      const resetKnownRow = el('div', 'ciyu-apple-row');
      const resetLead = el('div', 'ciyu-apple-row-lead');
      resetLead.append(
        createSquircleIcon('check', 'green'),
        (() => {
          const copy = el('div', 'ciyu-toggle-text');
          copy.append(
            el('span', 'ciyu-toggle-title', `伴读已忽略 ${props.wordWiseKnownCount} 个熟词`),
            el('span', 'ciyu-toggle-desc', '已点「我已认识」的词不会再标行间中文，可随时清空恢复')
          );
          return copy;
        })()
      );
      const resetBtn = el('button', 'ciyu-mini-btn', '恢复标注');
      resetBtn.type = 'button';
      resetBtn.addEventListener('click', () => callbacks.onResetWordWiseKnown?.());
      resetKnownRow.append(resetLead, resetBtn);
      readingAssistRows.push(resetKnownRow);
    }
    if (!props.isMobile) {
      readingAssistRows.push(
        createToggleRow({
          title: '按住 ⌥/Alt 悬停查词',
          description: '阅读笔记时按住 Alt 并将光标悬停在英文词上 0.16 秒弹出精简释义卡（不影响 Alt+划词）',
          icon: 'search',
          tone: 'cyan',
          checked: props.desktopAltHoverPeek !== false,
          onChange: (next) => callbacks.onToggleDesktopAltHoverPeek?.(next),
        })
      );
    }
    readingAssistRows.push(
      createToggleRow({
        title: '遇熟词先盲猜（预测试磨砂条）',
        description: '二次查到生词本里尚未掌握的词时，默认轻遮中文释义，点按或按 Space 瞬时掀开（预测试效应提升留存）',
        icon: 'eye',
        tone: 'indigo',
        checked: Boolean(props.pretestBlurVocabGloss),
        onChange: (next) => callbacks.onTogglePretestBlurVocabGloss?.(next),
      })
    );
    vaultPane.appendChild(
      createAppleGroup(
        '伴读与悬停速览',
        readingAssistRows,
        '行间注音已自动忽略代码块、标题与链接，且不参与划词与复制，不会干扰正常查词。'
      )
    );

    if (!props.isMobile) {
      vaultPane.appendChild(
        createAppleGroup('iPadOS 精读与笔尖交互', [
          createToggleRow({
            title: '精读防弹键盘锁',
            description: 'iPad 默认开启：单点查词绝不弹键盘，双击正文立刻切入编辑模式',
            icon: 'book-open',
            tone: 'blue',
            checked: Boolean(props.ipadReadingLock),
            onChange: (next) => callbacks.onToggleReadingLock?.(next),
          }),
          createToggleRow({
            title: '手指点直接编辑（仅锁笔尖）',
            description: '开启后 Apple Pencil 悬停/点词只查词不弹键盘，手指点击正文直接弹出键盘编辑',
            icon: 'sparkles',
            tone: 'purple',
            checked: Boolean(props.ipadPenOnlyLock),
            onChange: (next) => callbacks.onTogglePenOnlyLock?.(next),
          }),
        ])
      );
    }
  } else {
    const emptyVaultRow = el('div', 'ciyu-apple-row');
    emptyVaultRow.appendChild(
      el('span', 'ciyu-toggle-desc', '在 Obsidian 仓库内打开设置即可配置每日归档目录。')
    );
    vaultPane.appendChild(createAppleGroup('每日归档', [emptyVaultRow]));
  }

  return vaultPane;
}
