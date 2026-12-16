import { el } from '../dom';
import { createIcon, type IconName } from '../icons';
import type {
  DictionaryPackItem,
  DictionaryPacksViewCallbacks,
  DictionaryPacksViewProps,
  UIComponentHandle,
} from '../types';

type SquircleTone = 'blue' | 'cyan' | 'pink' | 'indigo' | 'purple' | 'orange' | 'green' | 'gray';

const PACK_META: Record<
  string,
  { group: 'base' | 'domestic' | 'abroad' | 'domain'; tone: SquircleTone; icon: IconName }
> = {
  common: { group: 'base', tone: 'blue', icon: 'database' },
  oxford3000: { group: 'base', tone: 'indigo', icon: 'sparkles' },
  collins: { group: 'base', tone: 'orange', icon: 'book-open' },
  extended: { group: 'base', tone: 'purple', icon: 'layers' },
  zk: { group: 'domestic', tone: 'green', icon: 'book-open' },
  gk: { group: 'domestic', tone: 'green', icon: 'book-open' },
  cet4: { group: 'domestic', tone: 'cyan', icon: 'book-open' },
  cet6: { group: 'domestic', tone: 'indigo', icon: 'book-open' },
  ky: { group: 'domestic', tone: 'orange', icon: 'sparkles' },
  sat: { group: 'abroad', tone: 'blue', icon: 'languages' },
  ielts: { group: 'abroad', tone: 'pink', icon: 'languages' },
  toefl: { group: 'abroad', tone: 'purple', icon: 'languages' },
  gre: { group: 'abroad', tone: 'gray', icon: 'layers' },
  cs: { group: 'domain', tone: 'indigo', icon: 'cpu' },
  econ: { group: 'domain', tone: 'orange', icon: 'layers' },
  law: { group: 'domain', tone: 'gray', icon: 'file-text' },
  med: { group: 'domain', tone: 'pink', icon: 'sparkles' },
  stem: { group: 'domain', tone: 'cyan', icon: 'database' },
};

function createSquircle(icon: IconName, tone: SquircleTone): HTMLSpanElement {
  const badge = el('span', `ciyu-squircle ciyu-squircle--${tone}`);
  badge.setAttribute('aria-hidden', 'true');
  badge.appendChild(createIcon(icon, 'sm'));
  return badge;
}

/**
 * 离线词库管理视图（Apple System Settings Inset Grouped + iOS 27 Layered Squircle 风格）
 */
export function createDictionaryPacksView(
  initialProps: DictionaryPacksViewProps,
  callbacks: DictionaryPacksViewCallbacks = {}
): UIComponentHandle<DictionaryPacksViewProps> {
  let props = initialProps;
  let confirmingDeleteId: string | null = null;
  let deletingId: string | null = null;

  const root = el('section', 'ciyu-dict-packs-view');

  function renderPackRow(pack: DictionaryPackItem): HTMLElement {
    const defaultMeta: { group: 'base' | 'domestic' | 'abroad' | 'domain' | 'custom'; tone: SquircleTone; icon: IconName } =
      pack.isCustom
        ? { group: 'custom', tone: 'purple', icon: 'file-text' }
        : { group: 'base', tone: 'blue', icon: 'book-open' };
    const metaInfo = pack.isCustom ? defaultMeta : (PACK_META[pack.id] ?? defaultMeta);
    const isConfirming = pack.isCustom && confirmingDeleteId === pack.id;
    const isDeleting = deletingId === pack.id;
    const row = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');

    const lead = el('div', 'ciyu-apple-row-lead');
    lead.appendChild(createSquircle(metaInfo.icon, metaInfo.tone));

    const text = el('div', 'ciyu-toggle-text');
    const titleLine = el('div', 'ciyu-paper-info');
    titleLine.appendChild(el('strong', 'ciyu-toggle-title', pack.label));
    if (pack.isPrimary) {
      titleLine.appendChild(el('span', 'ciyu-badge ciyu-badge--ok', '首选'));
    }
    if (pack.downloading) {
      titleLine.appendChild(el('span', 'ciyu-badge ciyu-badge--accent', '下载中…'));
    }
    const descEl = el('span', 'ciyu-toggle-desc');
    if (pack.downloading) {
      descEl.textContent = '正在从镜像高速下载并压缩缓存到本地…';
    } else {
      const rawSrc = pack.sourceLabel ?? 'ECDICT 离线包';
      const sepIdx = rawSrc.lastIndexOf(' · ');
      if (sepIdx > 0) {
        const prefix = `${pack.count.toLocaleString('zh-CN')} 词 · ${rawSrc.slice(0, sepIdx)} `;
        const suffix = rawSrc.slice(sepIdx + 1); // '· 可下载' / '· 内置' / '· 已下载'
        descEl.append(
          document.createTextNode(prefix),
          el('span', 'ciyu-nowrap', suffix)
        );
      } else {
        descEl.textContent = `${pack.count.toLocaleString('zh-CN')} 词 · ${rawSrc}`;
      }
    }
    text.append(titleLine, descEl);
    lead.appendChild(text);

    const actions = el('div', 'ciyu-toolbar-actions');
    if (pack.enabled && !pack.isPrimary && !pack.downloading) {
      const primaryBtn = el('button', 'ciyu-mini-btn', '设为首选');
      primaryBtn.type = 'button';
      primaryBtn.addEventListener('click', () => callbacks.onSetPrimary?.(pack.id));
      actions.appendChild(primaryBtn);
    }
    if (pack.isCustom && callbacks.onDeleteCustomPack) {
      const delBtn = el(
        'button',
        isConfirming ? 'ciyu-icon-btn ciyu-icon-btn--armed' : 'ciyu-icon-btn'
      );
      delBtn.type = 'button';
      delBtn.disabled = isDeleting;
      delBtn.title = isConfirming
        ? `取消删除「${pack.label}」`
        : `删除自定义词库「${pack.label}」（需二次确认）`;
      delBtn.setAttribute('aria-label', `删除自定义词库 ${pack.label}`);
      delBtn.setAttribute('aria-pressed', String(isConfirming));
      delBtn.appendChild(createIcon('trash-2', 'sm'));
      delBtn.addEventListener('click', () => {
        confirmingDeleteId = isConfirming ? null : pack.id;
        render();
      });
      actions.appendChild(delBtn);
    }

    const sw = el('button', 'ciyu-switch');
    sw.type = 'button';
    sw.disabled = Boolean(pack.downloading) || isDeleting;
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(pack.enabled));
    sw.setAttribute('aria-label', `${pack.enabled ? '停用' : '启用'} ${pack.label}`);
    sw.title = pack.enabled ? '点击停用该离线词库（不影响已收藏生词）' : '点击启用该离线词库';
    sw.addEventListener('click', () => {
      if (pack.enabled) callbacks.onRemovePack?.(pack.id);
      else callbacks.onAddPack?.(pack.id);
    });
    actions.appendChild(sw);

    row.append(lead, actions);
    if (!isConfirming) return row;

    const wrap = el('div', 'ciyu-dict-row-wrap');
    const confirmBar = el('div', 'ciyu-confirm-bar ciyu-dict-confirm-bar');
    confirmBar.setAttribute('role', 'alertdialog');
    confirmBar.appendChild(
      el('span', undefined, `确认永久移除「${pack.label}」本地词库文件？（此操作不可撤销）`)
    );
    const barActs = el('div', 'ciyu-form-actions');
    const cancelBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '取消');
    cancelBtn.type = 'button';
    cancelBtn.disabled = isDeleting;
    cancelBtn.addEventListener('click', () => {
      confirmingDeleteId = null;
      render();
    });
    const okBtn = el(
      'button',
      'ciyu-btn ciyu-btn--danger ciyu-btn--sm',
      isDeleting ? '移除中…' : '确认移除'
    );
    okBtn.type = 'button';
    okBtn.disabled = isDeleting;
    okBtn.addEventListener('click', async () => {
      if (deletingId) return;
      deletingId = pack.id;
      render();
      try {
        await callbacks.onDeleteCustomPack?.(pack.id);
      } finally {
        deletingId = null;
        confirmingDeleteId = null;
        render();
      }
    });
    barActs.append(cancelBtn, okBtn);
    confirmBar.appendChild(barActs);
    wrap.append(row, confirmBar);
    return wrap;
  }

  function render(): void {
    root.replaceChildren();
    const enabledPacks = props.packs.filter((p) => p.enabled);
    const primaryPack = props.packs.find((p) => p.isPrimary);
    const totalActiveCount = enabledPacks.reduce((acc, p) => acc + p.count, 0);

    // 1. 苹果无框极简概览副顶栏
    const subbar = el('div', 'ciyu-apple-subbar');
    const leftMeta = el('div', 'ciyu-apple-subbar-left');
    leftMeta.append(
      el('span', 'ciyu-apple-subbar-meta', `已启用 ${enabledPacks.length} / ${props.packs.length} 套`),
      el('span', 'ciyu-apple-subbar-dot', '·'),
      el('span', 'ciyu-apple-subbar-meta', `共 ${totalActiveCount.toLocaleString('zh-CN')} 词条`)
    );
    const rightMeta = el('div', 'ciyu-apple-subbar-right');
    rightMeta.appendChild(
      el(
        'span',
        'ciyu-apple-subbar-meta',
        primaryPack ? `首选：${primaryPack.label}` : '请至少启用一套离线词库'
      )
    );
    subbar.append(leftMeta, rightMeta);
    root.appendChild(subbar);

    // 2. Apple Inset Grouped 分组列表
    const sections: Array<{
      key: 'base' | 'domestic' | 'abroad' | 'domain';
      title: string;
      footer?: string;
    }> = [
      { key: 'base', title: '基础通用与分级词频' },
      { key: 'domestic', title: '国内升学与四六级考研' },
      { key: 'abroad', title: '出国留学考试' },
      {
        key: 'domain',
        title: '专业学科与职场领域',
        footer:
          '点击开关即可按需高速下载并本地 gzip 压缩缓存；启用或停用仅影响查词检索范围，不会修改已收藏的生词本与笔记。',
      },
    ];

    for (const sec of sections) {
      const items = props.packs.filter((p) => !p.isCustom && (PACK_META[p.id]?.group ?? 'base') === sec.key);
      if (items.length === 0) continue;
      const group = el('section', 'ciyu-apple-group');
      group.appendChild(el('h4', 'ciyu-apple-group-header', sec.title));
      const card = el('div', 'ciyu-surface ciyu-apple-group-card');
      for (const pack of items) {
        card.appendChild(renderPackRow(pack));
      }
      group.appendChild(card);
      if (sec.footer) {
        group.appendChild(el('p', 'ciyu-apple-group-footer', sec.footer));
      }
      root.appendChild(group);
    }

    // 3. 欧路 / Mdict 风格自定义离线词库导入区（Apple Inset Grouped）
    const customPacks = props.packs.filter((p) => p.isCustom);
    if (callbacks.onImportCustomPack || customPacks.length > 0) {
      const customGroup = el('section', 'ciyu-apple-group');
      customGroup.appendChild(el('h4', 'ciyu-apple-group-header', '自定义导入词库'));
      const customCard = el('div', 'ciyu-surface ciyu-apple-group-card');
      for (const pack of customPacks) {
        customCard.appendChild(renderPackRow(pack));
      }
      if (callbacks.onImportCustomPack) {
        const importRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
        const lead = el('div', 'ciyu-apple-row-lead');
        lead.appendChild(createSquircle('upload', 'purple'));
        const text = el('div', 'ciyu-toggle-text');
        text.append(
          el('strong', 'ciyu-toggle-title', '导入本地词典文件'),
          el('span', 'ciyu-toggle-desc', '支持 MDX/欧路导出 .txt（</> 分隔）、JSON 或 TSV 词表，本地压缩常驻')
        );
        lead.appendChild(text);

        const fileInput = el('input', 'ciyu-visually-hidden');
        fileInput.type = 'file';
        fileInput.hidden = true;
        fileInput.accept = '.json,.txt,.tsv,.csv';
        fileInput.addEventListener('change', () => {
          const file = fileInput.files?.[0];
          fileInput.value = '';
          if (!file) return;
          void file.text().then((content) => callbacks.onImportCustomPack?.(file.name, content));
        });

        const importBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm ciyu-dict-import-btn', '选择文件');
        importBtn.type = 'button';
        importBtn.addEventListener('click', () => fileInput.click());

        importRow.append(lead, importBtn, fileInput);
        customCard.appendChild(importRow);
      }
      customGroup.appendChild(customCard);
      customGroup.appendChild(
        el(
          'p',
          'ciyu-apple-group-footer',
          '可用 MdxExport / 欧路词典将 .mdx 导出为文本后导入；导入文件会自动 gzip 压缩存在插件目录，iPad 与电脑均完全离线可用。'
        )
      );
      root.appendChild(customGroup);
    }
  }

  render();

  return {
    element: root,
    update(nextProps) {
      props = nextProps;
      render();
    },
    destroy() {
      root.remove();
    },
  };
}
