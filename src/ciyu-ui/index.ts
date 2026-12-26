/**
 * 词屿 (Ciyu) UI 组件库总入口
 * 供 Codex 在 Obsidian 插件中直接引入样式与组件。
 */

import './styles/tokens.css';
import './styles/base.css';
import './styles/views-core.css';
import './styles/settings-presets.css';
import './styles/apple-polish.css';
import './styles/mindmap-onboarding.css';
import './styles/ergonomics-v2.css';
import './styles/exam-core.css';
import './styles/exam-apple-v2.css';

export * from './types';
export { CIYU_VERSION, CIYU_CHANGELOG, CIYU_CHANGELOG_FOREWORD, parseChangelogMarkdown } from './changelog';
export {
  CIYU_COLOR_THEMES,
  DEFAULT_CUSTOM_THEME,
  applyColorTheme,
  resolveThemeColors,
  compositeOverHex,
  contrastRatio,
  pickAccessibleForeground,
  auditCustomThemeContrast,
  type CustomThemeContrastAudit,
} from './themes';
export { createIcon, createBrandLogo, CIYU_BRAND_ICON_INNER, type IconName } from './icons';
export { ensureLiquidGlassFilter, applyGlassPreferences, disposeGlassPreferences } from './glass';
export { formatPhonetic, scrollBehaviorFor, scheduleFrame, cancelFrame, syncPortalAccessibility, observePortalAccessibility } from './dom';
export { applyProMotionToRoot, attachAdaptiveProMotion, getProMotionState, probeDisplayRefreshRate, normalizeDragVelocity, type ProMotionState, type RefreshTier } from './promotion';
export {
  CIYU_OVERLAY_SELECTOR,
  CIYU_UPPER_POPOVER_OVERLAY_SELECTOR,
  isImeComposing,
  isEditableTarget,
  hasBlockingOverlay,
  isFocusInScope,
  isVisiblePeerPresent,
  resolveShortcutLetter,
  consumeEscapeEvent,
  resolveTargetDocument,
} from './keyboard';
export { showCiyuToast, destroyCiyuToasts, type CiyuToastTone, type CiyuToastOptions, type CiyuToastHandle } from './toast';
export { createSegmentedNav, type SegmentedNavProps, type SegmentedNavCallbacks } from './components/SegmentedNav';
export { attachLiquidLens } from './components/LiquidSegmented';
export { toggleAppleMenu, closeActiveAppleMenu, type AppleMenuItem, type AppleMenuOptions } from './components/AppleMenu';
export { createResultCard } from './components/ResultCard';
export { analyzeNounPluralRule, type PluralRuleKind, type NounPluralRuleInfo } from './components/CountabilityPopover';
export { createLookupView } from './components/LookupView';
export { createSelectionPopover } from './components/SelectionPopover';
export { createVocabularyView } from './components/VocabularyView';
export { createVocabularyQuickImportModal } from './components/VocabularyQuickImportModal';
export { createReviewView } from './components/ReviewView';
export { createArchiveView } from './components/ArchiveView';
export { createSettingsView } from './components/SettingsView';
export { createExamBankView } from './components/ExamBankView';
export { createExamDownloadImportModal } from './components/ExamDownloadImportModal';
export { createExamDeleteConfirmModal } from './components/ExamDeleteConfirmModal';
export { createListeningIntensiveView } from './components/ListeningIntensiveView';
export { createListeningScoreCalculator } from './components/ListeningScoreCalculator';
export { createExamWorkspaceView } from './components/ExamWorkspaceView';
export { createPaperCompanionView } from './components/PaperCompanionView';
export { createMistakeBookView } from './components/MistakeBookView';
export { createDictionaryPacksView } from './components/DictionaryPacksView';
export { createStudyNotesManagerView } from './components/StudyNotesManagerView';
export { createEntryEditorModal } from './components/EntryEditorModal';
export { createCiyuSidebar } from './components/CiyuSidebar';
