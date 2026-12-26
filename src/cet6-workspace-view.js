/**
 * 词屿四六级宽屏双栏独立工作区视图（CiyuCet6WorkspaceView）
 * 由 scripts/build.cjs 紧随 cet6-audio.js 拼接加载。
 */
class CiyuCet6WorkspaceView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() { return CET6_WIDE_VIEW; }
  getDisplayText() { return '词屿 · 四六级听力自查与真题'; }
  getIcon() { return 'headphones'; }

  getState() {
    const ctrl = this.plugin?.cet6Controller;
    return {
      subView: ctrl?.subView || 'bank',
      activePaperId: ctrl?.activePaperId || '202606-1',
      listeningSection: ctrl?.listeningSection || 'A',
      listeningGroupId: ctrl?.listeningGroupId || '',
    };
  }

  async setState(state, result) {
    const ctrl = this.plugin?.cet6Controller;
    if (ctrl && state && typeof state === 'object') {
      if (['bank', 'index', 'paper', 'listening', 'mistakes'].includes(state.subView)) {
        ctrl.subView = state.subView;
        if (state.subView === 'index' || state.subView === 'paper') {
          ctrl.workspaceMode = state.subView;
        }
      }
      if (state.examLevel === 'cet4' || state.examLevel === 'cet6') {
        ctrl.examLevel = state.examLevel;
      }
      if (typeof state.activePaperId === 'string' && ALL_EXAM_CATALOG.some(p => p.id === state.activePaperId)) {
        ctrl.activePaperId = state.activePaperId;
        ctrl.examLevel = examLevelOf(state.activePaperId);
      }
      if (['A', 'B', 'C'].includes(state.listeningSection)) {
        ctrl.listeningSection = state.listeningSection;
      }
      if (typeof state.listeningGroupId === 'string') {
        ctrl.listeningGroupId = state.listeningGroupId;
      }
      if (ctrl.subView === 'listening' || ctrl.subView === 'paper') {
        void ctrl.ensurePaperLoaded(ctrl.activePaperId);
      }
      ctrl.notify();
    }
    const baseSetState = /** @type {any} */ (ItemView.prototype).setState;
    if (typeof baseSetState === 'function') await baseSetState.call(this, state, result);
  }

  async onOpen() {
    clearTimeout(this._closeRefresh);
    const generation = this._openGeneration = (this._openGeneration || 0) + 1;
    this.contentEl.addClass('ciyu-view-host');
    this.shell = this.contentEl.createDiv({ cls: 'ciyu-ui cyu ciyu-wide-study-shell' });
    this.detachProMotion = CiyuUI.attachAdaptiveProMotion?.(this.shell, () => {
      if (this.shell) CiyuUI.applyGlassPreferences(this.shell, appearance(this.plugin.settings, this.plugin));
    });
    this.header = this.shell.createDiv({ cls: 'ciyu-wide-study-header' });
    this.body = this.shell.createDiv({ cls: 'ciyu-wide-study-body' });
    try {
      await this.plugin.cet6Controller.syncVaultFiles();
    } catch (err) {
      if (this._openGeneration !== generation) return;
      this.releaseView();
      throw err;
    }
    if (this._openGeneration !== generation || this.plugin.lifecycle?.signal.aborted) return;
    if (this.plugin.cet6Controller.subView === 'listening' || this.plugin.cet6Controller.subView === 'paper') {
      void this.plugin.cet6Controller.ensurePaperLoaded(this.plugin.cet6Controller.activePaperId);
    }
    this.render();
  }

  releaseView() {
    this._openGeneration = (this._openGeneration || 0) + 1;
    this.detachProMotion?.();
    this.detachProMotion = null;
    CiyuUI.disposeGlassPreferences?.(this.shell);
    this.destroyHandles();
    this.shell?.remove?.();
    this.shell = this.header = this.body = null;
  }

  async onClose() {
    this.releaseView();
    clearTimeout(this._closeRefresh);
    this._closeRefresh = setTimeout(() => {
      if (this.plugin.lifecycle?.signal.aborted) return;
      this.plugin.cet6Controller?.notify();
      this.plugin.refresh?.(['exams']);
    }, 50);
  }

  destroyHandles() {
    this._wideLensHandle?.destroy?.();
    this._wideLensHandle = null;
    this._wideTitleEl = null;
    this._wideNavHost = null;
    this._wideNavBtns = null;
    this.bankHandle?.destroy();
    this.workspaceHandle?.destroy();
    this.listeningHandle?.destroy();
    this.mistakesHandle?.destroy();
    this.bankHandle = null;
    this.workspaceHandle = null;
    this.listeningHandle = null;
    this.mistakesHandle = null;
    this._lastHeaderSig = '';
    this._lastAppearanceSig = '';
  }

  render() {
    if (!this.shell || !this.header || !this.body) return;
    const ctrl = this.plugin.cet6Controller;
    const appPrefs = appearance(this.plugin.settings, this.plugin);
    const ct = appPrefs.customTheme;
    const appSig = `${appPrefs.liquidGlass ? 1 : 0}|${appPrefs.reducedTransparency ? 1 : 0}|${appPrefs.reducedMotion ? 1 : 0}|${appPrefs.edgeRefraction ? 1 : 0}|${appPrefs.glassOpacity}|${appPrefs.colorTheme}|${appPrefs.englishSerif ? 1 : 0}|${ct ? `${ct.accent},${ct.canvasBg},${ct.surfaceBg},${ct.textPrimary}` : ''}`;
    if (this._lastAppearanceSig !== appSig) {
      this._lastAppearanceSig = appSig;
      CiyuUI.applyProMotionToRoot?.(this.shell);
      CiyuUI.applyGlassPreferences(this.shell, appPrefs);
    }

    const mistakeCount = ctrl.mistakes().length;
    const examLevel = ctrl.examLevel === 'cet4' ? '四级' : '六级';
    const tabs = [
      ['bank', '选卷'],
      ['paper', '原卷'],
      ['listening', '听力'],
      ['mistakes', mistakeCount ? `错题 ${mistakeCount}` : '错题'],
    ];
    const effectiveSubView = ctrl.subView === 'index' ? 'bank' : ctrl.subView;
    let activeIdx = tabs.findIndex(([id]) => effectiveSubView === id);
    if (activeIdx < 0) activeIdx = 0;

    const headerSig = `${effectiveSubView}::${mistakeCount}::${examLevel}`;
    if (!this._wideNavHost || !this._wideNavHost.isConnected) {
      this._lastHeaderSig = headerSig;
      this._wideLensHandle?.destroy?.();
      this._wideLensHandle = null;
      this.header.empty();

      const titleWrap = this.header.createDiv({ cls: 'ciyu-wide-title-group' });
      this._wideTitleEl = titleWrap.createEl('h1', {
        cls: 'ciyu-wide-large-title',
        text: `${examLevel}真题`,
      });

      const navHost = this.header.createDiv({
        cls: 'ciyu-wide-seg-nav ciyu-liquid-seg-host',
      });
      navHost.setAttribute('role', 'tablist');
      const navBtns = [];
      tabs.forEach(([id, label], idx) => {
        const isActive = idx === activeIdx;
        const btn = navHost.createEl('button', {
          cls: isActive ? 'ciyu-wide-seg-btn ciyu-wide-seg-btn--active' : 'ciyu-wide-seg-btn',
          text: label,
          attr: { type: 'button', role: 'tab', 'aria-selected': String(isActive) },
        });
        navBtns.push(btn);
      });
      this._wideNavHost = navHost;
      this._wideNavBtns = navBtns;
      if (typeof CiyuUI !== 'undefined' && CiyuUI?.attachLiquidLens) {
        this._wideLensHandle = CiyuUI.attachLiquidLens({
          container: navHost,
          buttons: navBtns,
          activeIndex: activeIdx,
          cacheKey: 'cet6-wide-subnav',
          onSelect: (idx) => {
            const picked = tabs[idx]?.[0];
            if (!picked || picked === ctrl.subView) return;
            ctrl.subView = picked;
            if (picked === 'index') ctrl.workspaceMode = 'index';
            if (picked === 'paper') {
              ctrl.workspaceMode = 'paper';
              void ctrl.ensurePaperLoaded(ctrl.activePaperId);
            }
            if (picked === 'listening') void ctrl.ensurePaperLoaded(ctrl.activePaperId);
            ctrl.notify();
          },
        });
      }
    } else if (this._lastHeaderSig !== headerSig) {
      this._lastHeaderSig = headerSig;
      if (this._wideTitleEl) this._wideTitleEl.textContent = `${examLevel}真题`;
      let labelsChanged = false;
      (this._wideNavBtns || []).forEach((btn, idx) => {
        const nextLabel = tabs[idx]?.[1] || '';
        if (btn.textContent !== nextLabel) {
          btn.textContent = nextLabel;
          labelsChanged = true;
        }
        const isActive = idx === activeIdx;
        btn.classList.toggle('ciyu-wide-seg-btn--active', isActive);
        btn.setAttribute('aria-selected', String(isActive));
      });
      if (labelsChanged) {
        this._wideLensHandle?.syncLabels?.();
      }
      this._wideLensHandle?.setActive?.(activeIdx);
    }

    const activeView = effectiveSubView;
    if (activeView === 'bank') {
      if (!this.bankHandle) {
        this.bankHandle = CiyuUI.createExamBankView(ctrl.examBankProps(), ctrl.examBankCallbacks());
        this.body.appendChild(this.bankHandle.element);
      } else {
        this.bankHandle.update(ctrl.examBankProps());
      }
    } else if (activeView === 'paper') {
      if (!this.workspaceHandle) {
        this.workspaceHandle = CiyuUI.createExamWorkspaceView(ctrl.examWorkspaceProps(true), ctrl.examWorkspaceCallbacks(true));
        this.body.appendChild(this.workspaceHandle.element);
      } else {
        this.workspaceHandle.update(ctrl.examWorkspaceProps(true));
      }
    } else if (activeView === 'listening') {
      if (!this.listeningHandle) {
        this.listeningHandle = CiyuUI.createListeningIntensiveView(ctrl.listeningProps(true), ctrl.listeningCallbacks(true));
        this.body.appendChild(this.listeningHandle.element);
      } else {
        this.listeningHandle.update(ctrl.listeningProps(true));
      }
    } else if (activeView === 'mistakes') {
      if (!this.mistakesHandle) {
        this.mistakesHandle = CiyuUI.createMistakeBookView(ctrl.mistakesProps(), ctrl.mistakesCallbacks());
        this.body.appendChild(this.mistakesHandle.element);
      } else {
        this.mistakesHandle.update(ctrl.mistakesProps());
      }
    }

    if (this.bankHandle) this.bankHandle.element.hidden = activeView !== 'bank';
    if (this.workspaceHandle) this.workspaceHandle.element.hidden = activeView !== 'paper';
    if (this.listeningHandle) this.listeningHandle.element.hidden = activeView !== 'listening';
    if (this.mistakesHandle) this.mistakesHandle.element.hidden = activeView !== 'mistakes';
  }
}
