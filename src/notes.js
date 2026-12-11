const STUDY_NOTES = '词屿/笔记';
const CET6_EXAM_BANK = STUDY_NOTES + '/六级题库.md';
const STUDY_TRASH = '词屿/回收站';

function manageStudyNotes(root, plugin) {
  const studySet = new Set(plugin.studyFiles().map(file => file.path));
  const combined = [...plugin.studyFiles(), ...plugin.archiveFiles()];
  const uniqueFiles = [...new Map(combined.map(file => [file.path, file])).values()];

  const buildProps = () => ({
    canUndo: Boolean(plugin.noteUndo?.length),
    trashCount: plugin.trashFiles ? plugin.trashFiles().length : 0,
    notes: uniqueFiles.map(file => ({
      path: file.path,
      basename: file.basename,
      group: /** @type {'study' | 'archive'} */ (studySet.has(file.path) ? 'study' : 'archive'),
      subtitle: file.path,
    })),
  });

  const handle = CiyuUI.createStudyNotesManagerView(buildProps(), {
    onCreateNote: name => plugin.createStudyNote(name),
    onUndoLastAction: () => safeUi(() => plugin.undoNote()),
    onEmptyTrash: () => safeUi(() => plugin.emptyStudyTrash()),
    onOpenNote: path => safeUi(() => plugin.openSource(path)),
    onTrashNote: item => safeUi(async () => {
      const target = plugin.app.vault.getAbstractFileByPath(item.path);
      if (target instanceof TFile) await plugin.removeStudyNote(target);
    }),
  });
  root.appendChild(handle.element);
}

function manageWordPacks(root, plugin) {
  const selected = plugin.settings.dictionaryPacks || [];
  const all = typeof plugin.dictionaries?.allPacks === 'function' ? plugin.dictionaries.allPacks() : WORD_PACKS;
  const packs = all.map(pack => ({
    id: pack.id,
    label: pack.label,
    count: pack.count,
    sourceLabel: pack.sourceLabel || 'ECDICT 离线词库',
    enabled: selected.includes(pack.id),
    isPrimary: selected[0] === pack.id,
    isCustom: Boolean(pack.isCustom),
    downloading: Boolean(plugin.dictionaries?.downloading?.has(pack.id)),
  }));

  const handle = CiyuUI.createDictionaryPacksView({ packs }, {
    onSetPrimary: packId => safeUi(() => plugin.dictionaries.change(packId, 'primary')),
    onAddPack: packId => safeUi(() => plugin.dictionaries.change(packId, 'add')),
    onRemovePack: packId => safeUi(() => plugin.dictionaries.change(packId, 'remove')),
    onImportCustomPack: (fileName, text) => safeUi(async () => {
      const meta = await plugin.dictionaries.importCustomPack(fileName, text);
      new Notice(`已导入自定义词库「${meta.label}」（${meta.count.toLocaleString('zh-CN')} 词）`);
    }),
    onDeleteCustomPack: packId => safeUi(async () => {
      const removed = await plugin.dictionaries.deleteCustomPack(packId);
      if (removed) new Notice(`已删除自定义词库「${removed.label}」`);
    }),
  });
  root.appendChild(handle.element);
}
