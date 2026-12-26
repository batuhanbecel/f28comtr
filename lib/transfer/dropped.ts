/** Files picked or dropped in the browser, folders included. */

export interface PickedFile {
  file: File;
  /** Relative path for a file inside a folder ("Kapak/01.jpg"), else its name. */
  name: string;
}

/** Operating-system litter nobody means to send. */
const JUNK = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);
const isJunk = (name: string) => JUNK.has((name.split('/').pop() ?? '').toLowerCase());

export function fromFileList(list: FileList | null): PickedFile[] {
  return [...(list ?? [])].map((file) => ({ file, name: file.webkitRelativePath || file.name })).filter((f) => !isJunk(f.name));
}

async function walk(entry: FileSystemEntry, prefix: string): Promise<PickedFile[]> {
  const name = prefix + entry.name;
  if (entry.isFile) {
    if (isJunk(name)) return [];
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    return [{ file, name }];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const out: PickedFile[] = [];
  for (;;) {
    // Browsers hand a folder over in batches of 100 until an empty one.
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) return out;
    for (const child of batch) out.push(...(await walk(child, `${name}/`)));
  }
}

/** Call synchronously from the drop event: the entries are gone once it returns. */
export function fromDrop(data: DataTransfer): Promise<PickedFile[]> {
  const entries = [...data.items].flatMap((item) => (item.kind === 'file' ? (item.webkitGetAsEntry?.() ?? []) : []));
  if (entries.length === 0) return Promise.resolve(fromFileList(data.files));
  return Promise.all(entries.map((e) => walk(e, ''))).then((lists) => lists.flat());
}

/** Adds files, skipping ones already listed. */
export function mergeFiles(current: readonly PickedFile[], added: readonly PickedFile[]): PickedFile[] {
  const id = (f: PickedFile) => `${f.name}|${f.file.size}|${f.file.lastModified}`;
  const seen = new Set(current.map(id));
  return [...current, ...added.filter((f) => !seen.has(id(f)) && seen.add(id(f)))];
}
