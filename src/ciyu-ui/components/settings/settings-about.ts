import {
  CIYU_CHANGELOG,
  CIYU_CHANGELOG_FOREWORD,
  CIYU_VERSION,
  parseChangelogMarkdown,
} from '../../changelog';
import { el } from '../../dom';
import { createBrandLogo, createIcon } from '../../icons';
import { showCiyuToast } from '../../toast';
import type { SettingsViewCallbacks, SettingsViewProps } from '../../types';
import {
  createAppleGroup,
  createSquircleIcon,
  createToggleRow,
  type ChangelogEntry,
} from './settings-primitives';

export interface AboutPaneState {
  changelogExpanded: boolean;
  fullChangelogEntries: ReadonlyArray<ChangelogEntry> | null;
  loadingFullChangelog: boolean;
}

export interface AboutPaneOptions {
  props: SettingsViewProps;
  callbacks: SettingsViewCallbacks;
  state: AboutPaneState;
  onRequestRender: () => void;
}

/**
 * 分类 E：关于词屿（自动更新 + 通用信息 + 完整更新日志）
 */
export function buildAboutPane(options: AboutPaneOptions): HTMLElement {
  const { props, callbacks, state, onRequestRender } = options;

  const aboutPane = el('div', 'ciyu-apple-pane');
  aboutPane.dataset.applePane = 'about';
  aboutPane.appendChild(el('h3', 'ciyu-apple-pane-title', '关于词屿'));

  // 自动更新板块（自动查找 GitHub 最新 Release 并一键覆盖更新，严格保留 data.json）
  const upd = props.pluginUpdate ?? {
    repo: '',
    autoCheck: true,
    status: 'idle' as const,
    currentVersion: CIYU_VERSION,
  };

  const updateStatusRow = el('div', 'ciyu-apple-row ciyu-apple-row--with-icon');
  const updLead = el('div', 'ciyu-apple-row-lead');
  updLead.append(
    createSquircleIcon(
      'refresh-cw',
      upd.status === 'available' || upd.status === 'updated' ? 'green' : 'blue'
    ),
    (() => {
      const t = el('div', 'ciyu-toggle-text');
      const headLine = el('div', 'ciyu-paper-info');
      headLine.appendChild(el('span', 'ciyu-toggle-title', '软件更新'));
      const badgeText =
        upd.status === 'checking'
          ? '检查中…'
          : upd.status === 'updating'
            ? '正在更新…'
            : upd.status === 'available'
              ? `发现 v${upd.latestVersion}`
              : upd.status === 'updated'
                ? '已更新 · 待重载'
                : upd.status === 'up-to-date'
                  ? '已是最新'
                  : upd.status === 'error'
                    ? '检查失败'
                    : `v${upd.currentVersion}`;
      const badgeCls =
        upd.status === 'available' || upd.status === 'updated' || upd.status === 'up-to-date'
          ? 'ciyu-badge ciyu-badge--ok'
          : upd.status === 'error'
            ? 'ciyu-badge ciyu-badge--error'
            : 'ciyu-badge ciyu-badge--neutral';
      headLine.appendChild(el('span', badgeCls, badgeText));
      t.append(
        headLine,
        el(
          'span',
          'ciyu-toggle-desc',
          upd.message ||
            (upd.repo
              ? `当前 v${upd.currentVersion} · 仓库 ${upd.repo}${upd.lastCheckedAt ? ` · 上次检查 ${upd.lastCheckedAt}` : ''}`
              : `当前 v${upd.currentVersion} · 填入 GitHub 仓库（owner/repo）即可自动检查并一键更新`)
        )
      );
      return t;
    })()
  );

  const updActions = el('div', 'ciyu-toolbar-actions');
  if (upd.status === 'updated') {
    const reloadBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm', '立即重载生效');
    reloadBtn.type = 'button';
    reloadBtn.addEventListener('click', () => callbacks.onReloadPlugin?.());
    updActions.appendChild(reloadBtn);
  } else if (upd.status === 'available') {
    const installBtn = el('button', 'ciyu-btn ciyu-btn--primary ciyu-btn--sm');
    installBtn.type = 'button';
    installBtn.append(
      createIcon('download', 'sm'),
      el('span', undefined, `更新到 v${upd.latestVersion}`)
    );
    installBtn.addEventListener('click', () => callbacks.onInstallPluginUpdate?.());
    updActions.appendChild(installBtn);

    if (upd.releaseUrl) {
      const relLinkBtn = el('button', 'ciyu-mini-btn', '查看发布页');
      relLinkBtn.type = 'button';
      relLinkBtn.addEventListener('click', () => {
        if (upd.releaseUrl) window.open(upd.releaseUrl, '_blank', 'noopener');
      });
      updActions.appendChild(relLinkBtn);
    }
  } else {
    const checkBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm');
    checkBtn.type = 'button';
    checkBtn.disabled = upd.status === 'checking' || upd.status === 'updating';
    checkBtn.append(
      createIcon('refresh-cw', 'sm'),
      el('span', undefined, upd.status === 'checking' ? '检查中…' : '检查更新')
    );
    checkBtn.addEventListener('click', () => callbacks.onCheckPluginUpdate?.());
    updActions.appendChild(checkBtn);
  }
  updateStatusRow.append(updLead, updActions);

  const repoRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
  const repoForm = el('form', 'ciyu-endpoint-row');
  const repoInput = el('input', 'ciyu-input');
  repoInput.type = 'text';
  repoInput.defaultValue = upd.repo;
  repoInput.value = upd.repo;
  repoInput.placeholder = 'GitHub 仓库（如 username/ciyu-study 或完整链接）';
  repoInput.setAttribute('aria-label', 'GitHub 仓库地址');
  const repoSaveBtn = el('button', 'ciyu-btn ciyu-btn--glass ciyu-btn--sm', '保存');
  repoSaveBtn.type = 'submit';
  repoForm.append(repoInput, repoSaveBtn);
  repoForm.addEventListener('submit', (e) => {
    e.preventDefault();
    callbacks.onGithubRepoChange?.(repoInput.value.trim());
    showCiyuToast('已保存 GitHub 更新仓库', { tone: 'success' });
  });
  repoRow.append(
    el(
      'span',
      'ciyu-toggle-desc',
      '绑定 GitHub 仓库后，自动读取最新 Release 并安全覆盖 main.js / styles.css / manifest.json（不改动 data.json）'
    ),
    repoForm
  );

  const updateRows: HTMLElement[] = [
    updateStatusRow,
    repoRow,
    createToggleRow({
      title: '启动时自动检查更新',
      description: '打开 Obsidian 时在后台静默检查 GitHub 是否有新版本',
      icon: 'sparkles',
      tone: 'cyan',
      checked: upd.autoCheck,
      onChange: (next) => callbacks.onToggleAutoCheckUpdates?.(next),
    }),
  ];

  if ((upd.status === 'available' || upd.status === 'updated') && upd.releaseNotes) {
    const notesRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    notesRow.append(
      el(
        'span',
        'ciyu-toggle-title',
        `${upd.releaseName || `v${upd.latestVersion}`}${upd.publishedAt ? ` · ${upd.publishedAt}` : ''} 更新内容`
      ),
      el('pre', 'ciyu-vault-tree', upd.releaseNotes)
    );
    updateRows.push(notesRow);
  }

  aboutPane.appendChild(createAppleGroup('自动更新（GitHub）', updateRows));

  const heroRow = el('div', 'ciyu-apple-row ciyu-apple-about-hero');
  const brandIcon = el('span', 'ciyu-apple-about-icon');
  brandIcon.appendChild(createBrandLogo());
  const brandInfo = el('div', 'ciyu-toggle-text');
  brandInfo.append(
    el('strong', 'ciyu-apple-about-name', '词屿 · Ciyu Study'),
    el('span', 'ciyu-toggle-desc', `版本 v${CIYU_VERSION} · Obsidian 英语查词、生词复习与六级精听插件`)
  );
  heroRow.append(brandIcon, brandInfo);

  const githubRow = el('button', 'ciyu-apple-row ciyu-apple-row--with-icon ciyu-apple-row--clickable');
  githubRow.type = 'button';
  const repoSlug = upd.repo || 'yannie2025/ciyu-study';
  const githubLead = el('div', 'ciyu-apple-row-lead');
  githubLead.append(
    createSquircleIcon('book-open', 'gray'),
    (() => {
      const t = el('div', 'ciyu-toggle-text');
      t.append(
        el('span', 'ciyu-toggle-title', '开源仓库（GitHub）'),
        el('span', 'ciyu-toggle-desc', `https://github.com/${repoSlug}`)
      );
      return t;
    })()
  );
  githubRow.append(githubLead, el('span', 'ciyu-apple-value', '打开 ↗'));
  githubRow.addEventListener('click', () =>
    window.open(`https://github.com/${repoSlug}`, '_blank', 'noopener')
  );

  const logToggleRow = el('button', 'ciyu-apple-row ciyu-apple-row--with-icon ciyu-apple-row--clickable');
  logToggleRow.type = 'button';
  logToggleRow.setAttribute('aria-expanded', String(state.changelogExpanded));
  const logLead = el('div', 'ciyu-apple-row-lead');
  logLead.append(
    createSquircleIcon('file-text', 'blue'),
    el('span', 'ciyu-toggle-title', '缘起与完整更新日志')
  );
  const logRight = el(
    'span',
    'ciyu-apple-value',
    state.changelogExpanded ? '收起 ▴' : `v${CIYU_VERSION} ▾`
  );
  logToggleRow.append(logLead, logRight);
  logToggleRow.addEventListener('click', () => {
    state.changelogExpanded = !state.changelogExpanded;
    onRequestRender();
  });

  const aboutRows: HTMLElement[] = [heroRow, githubRow, logToggleRow];
  if (state.changelogExpanded) {
    const logBoxRow = el('div', 'ciyu-apple-row ciyu-apple-row--stack');
    const fw = el('div', 'ciyu-changelog-foreword');
    fw.appendChild(el('strong', 'ciyu-changelog-foreword-title', CIYU_CHANGELOG_FOREWORD.title));
    for (const para of CIYU_CHANGELOG_FOREWORD.paragraphs) {
      fw.appendChild(el('p', 'ciyu-changelog-foreword-text', para));
    }
    const list = el('ol', 'ciyu-changelog-list');
    const displayEntries = state.fullChangelogEntries ?? CIYU_CHANGELOG;
    displayEntries.forEach((entry, idx) => {
      const li = el('li', 'ciyu-changelog-item');
      const head = el('div', 'ciyu-changelog-item-head');
      head.append(
        el(
          'span',
          idx === 0 ? 'ciyu-changelog-ver ciyu-changelog-ver--latest' : 'ciyu-changelog-ver',
          `v${entry.version}`
        ),
        el('span', 'ciyu-changelog-item-title', entry.title),
        el('span', 'ciyu-changelog-date', entry.date)
      );
      const ul = el('ul', 'ciyu-changelog-points');
      for (const pt of entry.highlights) ul.appendChild(el('li', undefined, pt));
      li.append(head, ul);
      list.appendChild(li);
    });
    logBoxRow.append(fw, list);
    if (!state.fullChangelogEntries && callbacks.onLoadFullChangelog) {
      const moreBtn = el(
        'button',
        'ciyu-btn ciyu-btn--glass ciyu-btn--sm',
        state.loadingFullChangelog ? '正在加载完整历史日志…' : '加载全部历史更新日志'
      );
      moreBtn.type = 'button';
      moreBtn.disabled = state.loadingFullChangelog;
      moreBtn.addEventListener('click', () => {
        if (state.loadingFullChangelog) return;
        state.loadingFullChangelog = true;
        onRequestRender();
        void Promise.resolve(callbacks.onLoadFullChangelog?.())
          .then((md) => {
            if (md) {
              const parsed = parseChangelogMarkdown(md);
              if (parsed.length > 0) state.fullChangelogEntries = parsed;
            }
          })
          .catch(() => {})
          .finally(() => {
            state.loadingFullChangelog = false;
            onRequestRender();
          });
      });
      logBoxRow.appendChild(moreBtn);
    }
    aboutRows.push(logBoxRow);
  }

  aboutPane.appendChild(createAppleGroup('通用信息', aboutRows));
  return aboutPane;
}
