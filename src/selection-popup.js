/**
 * 词屿划词浮窗与拖拽定位（SelectionPopup + safeUi）
 * 由 scripts/build.cjs 紧随 lookup-session.js 拼接加载。
 */
function safeUi(action) {
  return Promise.resolve().then(action).catch(reportError);
}

class SelectionPopup {
  constructor(plugin, options) {
    this.plugin = plugin;
    this.session = new LookupSession(plugin, options);
    this.document = options.view?.containerEl?.ownerDocument || document;
    this.window = this.document.defaultView;
    this.previousFocus = this.document.activeElement;
    const selection = this.document.getSelection();
    const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0).getBoundingClientRect() : null;
    const editorSelection = options.view?.containerEl?.querySelector('.cm-selectionBackground')?.getBoundingClientRect();
    const anchor = range?.width ? range : editorSelection;
    this.point = options.point || (anchor?.width
      ? { x: anchor.left, y: anchor.bottom } : { x: this.window.innerWidth / 2 - 170, y: this.window.innerHeight / 4 });
    /** @type {number | null} */
    this.placeRafId = null;
    this.session.onUpdate = () => this.render();
  }

  open() {
    this.listening = new AbortController();
    const signal = this.listening.signal;
    this.document.addEventListener('keydown', event => {
      if (!this.host?.isConnected) return;
      if (CiyuUI.isImeComposing(event)) return;
      // 有更上层弹窗/菜单/命令面板/微气泡时交由上层先响应 Esc 与快捷键
      const hasUpperOverlay = CiyuUI.hasBlockingOverlay(
        this.document,
        this.host,
        CiyuUI.CIYU_UPPER_POPOVER_OVERLAY_SELECTOR
      );
      if (event.key === 'Escape') {
        if (hasUpperOverlay) return;
        CiyuUI.consumeEscapeEvent(event);
        this.plugin.closeSelection();
        return;
      }
      if (hasUpperOverlay || event.metaKey || event.ctrlKey || event.shiftKey) return;
      if (this.session.status !== 'success' || !this.session.entry) return;
      const activeEl = this.document.activeElement;
      const inEditable = CiyuUI.isEditableTarget(activeEl);
      // 编辑器聚焦时仅通过 Alt/Option+键 触发快捷操作（兼容 macOS Option 死键），非编辑态/浮窗内直接支持单键 A/S/I/R/P
      const allowBareKey =
        !inEditable ||
        (this.host.contains(activeEl) && !['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl?.tagName || ''));
      if (!allowBareKey && !event.altKey) return;
      const k = CiyuUI.resolveShortcutLetter(event);
      const displayed = this.session.props().result;
      if (!displayed) return;
      const cbs = this.session.callbacks(() => {
        this.plugin.closeSelection(false);
        return safeUi(() => this.plugin.showStudy('settings'));
      });
      if (k === 'a') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        cbs.onSaveToToday?.(displayed);
      } else if (k === 's') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        cbs.onAddToVocabulary?.(displayed);
      } else if (k === 'i') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        cbs.onInsertToNote?.(displayed);
      } else if (k === 'r') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        cbs.onSpeak?.(displayed);
      } else if (k === 'p') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        void this.pinToSidebar();
      }
    }, { capture: true, signal });
    this.document.addEventListener('pointerdown', event => {
      if (
        !this.host?.contains(event.target) &&
        !event.target.closest?.('.modal-container, .ciyu-inline-peek-bubble, .ciyu-incidental-popover')
      ) {
        this.plugin.closeSelection(false);
      }
    }, { signal });
    this.window.addEventListener('resize', () => this.place(), { signal });
    void this.session.search(this.session.initialTerm);
  }

  close(restoreFocus, keepSession = false) {
    this.listening?.abort();
    if (!keepSession) {
      this.session.request?.abort();
      this.session.morphemeRequest?.abort();
      this.session.breakdownRequest?.abort();
    }
    this.session.onUpdate = null;
    this.cancelPlaceRaf();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.handle?.destroy();
    this.host?.remove();
    if (restoreFocus && this.previousFocus?.isConnected) this.previousFocus.focus();
  }

  pinToSidebar() {
    return safeUi(async () => {
      const pinned = this.session;
      if (pinned.target) pinned.target.pinned = true;
      pinned.initialTarget = null;
      pinned.initialTerm = '';
      this.plugin.closeSelection(false, true);
      await this.plugin.showStudy('lookup', pinned);
    });
  }

  bindPendingHeaderDrag(header) {
    let drag = null;
    const commit = () => {
      if (!drag || !this.host) return;
      drag.rafId = null;
      const dx = drag.lastX - drag.baseLeft;
      const dy = drag.lastY - drag.baseTop;
      this.host.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    };
    header.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.target.closest?.('button, a, input, textarea, select') || !this.host) return;
      const rect = this.host.getBoundingClientRect();
      const width = rect.width || 360;
      const height = rect.height || 220;
      const baseLeft = Math.max(8, Math.min(rect.left, this.window.innerWidth - width - 8));
      const baseTop = Math.max(8, Math.min(rect.top, this.window.innerHeight - height - 8));
      drag = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        baseLeft,
        baseTop,
        width,
        height,
        lastX: baseLeft,
        lastY: baseTop,
        rafId: null,
      };
      this.host.dataset.dragging = 'true';
      this.host.style.left = baseLeft + 'px';
      this.host.style.top = baseTop + 'px';
      this.host.style.transform = 'translate3d(0, 0, 0)';
      header.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    });
    header.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id || !this.host) return;
      const rawX = drag.baseLeft + (event.clientX - drag.startX);
      const rawY = drag.baseTop + (event.clientY - drag.startY);
      drag.lastX = Math.max(8, Math.min(this.window.innerWidth - drag.width - 8, rawX));
      drag.lastY = Math.max(8, Math.min(this.window.innerHeight - drag.height - 8, rawY));
      if (drag.rafId === null) {
        drag.rafId = this.window.requestAnimationFrame(commit);
      }
    });
    const stop = event => {
      if (!drag || event.pointerId !== drag.id) return;
      if (drag.rafId !== null) {
        this.window.cancelAnimationFrame(drag.rafId);
        drag.rafId = null;
      }
      if (header.hasPointerCapture?.(event.pointerId)) header.releasePointerCapture(event.pointerId);
      const finalX = Math.round(drag.lastX);
      const finalY = Math.round(drag.lastY);
      this.draggedPos = { x: finalX, y: finalY };
      if (this.host) {
        this.host.style.transform = '';
        this.host.style.left = finalX + 'px';
        this.host.style.top = finalY + 'px';
        delete this.host.dataset.dragging;
      }
      drag = null;
    };
    header.addEventListener('pointerup', stop);
    header.addEventListener('pointercancel', stop);
  }

  cancelPlaceRaf() {
    if (this.placeRafId !== null) {
      this.window?.cancelAnimationFrame?.(this.placeRafId);
      this.placeRafId = null;
    }
  }

  schedulePlaceRaf() {
    if (this.placeRafId !== null || typeof this.window?.requestAnimationFrame !== 'function') return;
    this.placeRafId = this.window.requestAnimationFrame(() => {
      this.placeRafId = null;
      this.place();
    });
  }

  observeHostSize() {
    this.cancelPlaceRaf();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (!this.host || typeof ResizeObserver !== 'function') return;
    this.resizeObserver = new ResizeObserver(() => {
      if (this.host?.dataset?.dragging === 'true') return;
      this.schedulePlaceRaf();
    });
    this.resizeObserver.observe(this.host);
  }

  render() {
    if (this.listening?.signal.aborted) return;
    const props = this.session.props();
    const resolvedEntry = props.result || null;
    const success = props.status === 'success' && Boolean(resolvedEntry);
    let prevHandle = null;
    let prevHost = null;
    if (this.handle && this.success !== success) {
      // 无缝交接：先记录旧浮窗坐标并延迟销毁，等新浮窗挂载落位后再移除，彻底消除 1 帧白闪与跳位
      if (!this.draggedPos && this.host?.isConnected) {
        const prevRect = this.host.getBoundingClientRect();
        if (prevRect.width > 0 && prevRect.height > 0) {
          this.draggedPos = { x: Math.round(prevRect.left), y: Math.round(prevRect.top) };
        }
      }
      prevHandle = this.handle;
      prevHost = this.host;
      this.handle = null;
    }
    const callbacks = this.session.callbacks(() => {
      this.plugin.closeSelection(false);
      return safeUi(() => this.plugin.showStudy('settings'));
    });
    const miniBarActive = this.miniBarMode !== undefined
      ? this.miniBarMode
      : Boolean(this.plugin.settings.miniPeekBar);
    const cardProps = resolvedEntry
      ? { ...props, entry: resolvedEntry, visible: true, miniBarMode: miniBarActive }
      : null;
    const mount = !this.handle;
    if (mount) {
      this.success = success;
      if (success && cardProps) {
        this.handle = CiyuUI.createSelectionPopover(cardProps, {
          ...callbacks,
          onClose: () => this.plugin.closeSelection(),
          onPinToSidebar: () => this.pinToSidebar(),
          onDragMove: pos => { this.draggedPos = pos; },
          onToggleMiniBarMode: nextMini => {
            this.miniBarMode = Boolean(nextMini);
            this.plugin.commitDebounced?.(draft => {
              draft.settings.miniPeekBar = Boolean(nextMini);
            }, [], 350);
            this.place();
            this.schedulePlaceRaf();
          },
        });
        this.host = this.handle.element;
      } else {
        this.host = this.document.body.createDiv({ cls: 'ciyu-ui ciyu-reduced-transparency ciyu-popover-shell ciyu-pending-popup' });
        this.host.dataset.reducedTransparency = 'true';
        this.host.setAttribute('role', 'dialog');
        const header = this.host.createDiv({ cls: 'ciyu-popover-header', attr: { title: '按住顶栏可拖动浮窗位置' } });
        const pill = header.createSpan({ cls: 'ciyu-popover-pill' });
        pill.appendChild(CiyuUI.createIcon('languages', 'sm'));
        pill.createSpan({ text: '划词翻译' });
        header.createSpan({ cls: 'ciyu-popover-drag-grip', attr: { 'aria-hidden': 'true' } });
        const controls = header.createDiv({ cls: 'ciyu-card-tools' });
        const pin = controls.createEl('button', { cls: 'ciyu-icon-btn', attr: { type: 'button', title: '固定到右侧查词栏', 'aria-label': '固定到右侧查词栏' } });
        pin.appendChild(CiyuUI.createIcon('pin', 'sm'));
        pin.addEventListener('click', () => this.pinToSidebar());
        const close = controls.createEl('button', { cls: 'ciyu-icon-btn', attr: { type: 'button', 'aria-label': '关闭划词浮窗' } });
        close.appendChild(CiyuUI.createIcon('x', 'sm'));
        close.addEventListener('click', () => this.plugin.closeSelection());
        this.bindPendingHeaderDrag(header);
        this.handle = CiyuUI.createLookupView(props, {
          ...callbacks, onCancelSearch: () => this.plugin.closeSelection(),
        });
        this.host.createDiv({ cls: 'ciyu-popover-body' }).appendChild(this.handle.element);
      }
      this.host.addClass('ciyu-selection-host');
      this.document.body.appendChild(this.host);
      this.observeHostSize();
    } else if (success && cardProps) {
      /** @type {ReturnType<typeof CiyuUI.createSelectionPopover>} */ (this.handle).update(cardProps);
    } else {
      /** @type {ReturnType<typeof CiyuUI.createLookupView>} */ (this.handle).update(props);
    }
    CiyuUI.applyGlassPreferences(this.host, {
      ...appearance(this.plugin.settings),
      liquidGlass: false,
      reducedTransparency: true,
      edgeRefraction: false,
    });
    this.place();
    if (prevHandle) {
      prevHandle.destroy();
      prevHost?.remove();
    }
    if (mount && !prevHandle) {
      this.host.querySelector('[aria-label="关闭划词浮窗"]')?.focus({ preventScroll: true });
    }
  }

  place() {
    if (!this.host?.isConnected) return;
    const width = this.host.offsetWidth;
    const height = this.host.offsetHeight;
    const baseX = this.draggedPos ? this.draggedPos.x : this.point.x;
    const baseY = this.draggedPos ? this.draggedPos.y : this.point.y + 8;
    this.host.style.left = Math.max(8, Math.min(baseX, this.window.innerWidth - width - 8)) + 'px';
    this.host.style.top = Math.max(8, Math.min(baseY, this.window.innerHeight - height - 8)) + 'px';
  }
}
