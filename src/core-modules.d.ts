// Node.js & Obsidian ambient module declarations for core JS checkJs validation
declare module 'obsidian' {
  export class Plugin {
    app: any;
    manifest: { id: string; version: string; dir?: string; minAppVersion?: string; name?: string };
    loadData(): Promise<any>;
    saveData(data: any): Promise<void>;
    registerView(type: string, creator: (leaf: any) => any): void;
    addCommand(cmd: any): any;
    addRibbonIcon(icon: string, title: string, cb: (evt: MouseEvent) => any): HTMLElement;
    addStatusBarItem(): HTMLElement;
    addSettingTab(tab: any): void;
    registerEvent(eventRef: any): void;
    registerDomEvent(el: any, type: string, cb: any, opts?: any): void;
    registerInterval(id: number): number;
    registerMarkdownPostProcessor(cb: (el: HTMLElement, ctx: any) => any, sortOrder?: number): any;
  }
  export class ItemView {
    app: any;
    leaf: any;
    containerEl: HTMLElement;
    contentEl: HTMLElement;
    constructor(leaf: any);
    getViewType(): string;
    getDisplayText(): string;
    getIcon?(): string;
    onOpen(): Promise<void> | void;
    onClose(): Promise<void> | void;
  }
  export class Modal {
    app: any;
    containerEl: HTMLElement;
    modalEl: HTMLElement;
    titleEl: HTMLElement;
    contentEl: HTMLElement;
    constructor(app: any);
    open(): void;
    close(): void;
    onOpen(): void;
    onClose(): void;
  }
  export class FuzzySuggestModal<T = any> extends Modal {
    setPlaceholder(placeholder: string): void;
    getItems(): T[];
    getItemText(item: T): string;
    onChooseItem(item: T, evt: MouseEvent | KeyboardEvent): void;
  }
  export class PluginSettingTab {
    app: any;
    plugin: any;
    containerEl: HTMLElement;
    constructor(app: any, plugin: any);
    display(): void;
    hide(): void;
  }
  export class Notice {
    noticeEl: HTMLElement;
    constructor(message: string | DocumentFragment, timeout?: number);
    setMessage(message: string | DocumentFragment): this;
    hide(): void;
  }
  export class Menu {
    addItem(cb: (item: any) => any): this;
    addSeparator(): this;
    showAtMouseEvent(evt: MouseEvent): this;
    showAtPosition(pos: { x: number; y: number }): this;
  }
  export class Setting {
    constructor(containerEl: HTMLElement);
    [key: string]: any;
  }
  export class TFile {
    path: string;
    name: string;
    basename: string;
    extension: string;
    parent: TFolder | null;
    stat: { ctime: number; mtime: number; size: number };
  }
  export class TFolder {
    path: string;
    name: string;
    children: Array<TFile | TFolder>;
    parent: TFolder | null;
  }
  export class MarkdownView {
    file: TFile | null;
    editor: any;
    containerEl: HTMLElement;
    contentEl: HTMLElement;
    getMode(): 'source' | 'preview';
    getViewType(): string;
    previewMode?: any;
  }
  export const Platform: {
    isDesktop?: boolean;
    isDesktopApp?: boolean;
    isMobile?: boolean;
    isMobileApp?: boolean;
    isIosApp?: boolean;
    isAndroidApp?: boolean;
    isMacOS?: boolean;
    isWin?: boolean;
    isLinux?: boolean;
    isTablet?: boolean;
    isPhone?: boolean;
  };
  export function normalizePath(path: string): string;
  export function addIcon(iconId: string, svgContent: string): void;
  export function loadPdfJs(plugin?: any): Promise<any>;
  export function requestUrl(req: any): Promise<any>;
}
declare module 'fs' {
  export const existsSync: any;
  export const readFileSync: any;
  export const writeFileSync: any;
  export const mkdirSync: any;
  export const unlinkSync: any;
  export const rmSync: any;
  export const statSync: any;
  export const renameSync: any;
  export const promises: any;
}
declare module 'path' {
  export const join: any;
  export const basename: any;
  export const dirname: any;
  export const extname: any;
  export const resolve: any;
}
declare module 'os' {
  export const homedir: any;
  export const tmpdir: any;
  export const platform: any;
}
declare module 'crypto' {
  export const randomUUID: () => string;
  export const createHash: any;
}
declare module 'zlib' {
  export const crc32: ((data: Uint8Array) => number) | undefined;
  export const gunzipSync: any;
  export const gzipSync: any;
  export const inflateRawSync: any;
  export function deflateRaw(data: Uint8Array, options: { level: number }, callback: (error: Error | null, result: Uint8Array) => void): void;
  export const deflateRawSync: any;
}
declare module 'child_process' {
  export const execFile: any;
  export const execFileSync: any;
  export const spawn: any;
}
declare module 'http' { export const request: any; export const get: any; }
declare module 'https' { export const request: any; export const get: any; }
declare module 'url' { export const pathToFileURL: any; export const fileURLToPath: any; }
declare module 'net' { export const createConnection: any; }
declare module 'util' { export const promisify: any; }
