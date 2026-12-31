/**
 * Helper to recursively extract files (with relative paths) from a DragEvent DataTransfer,
 * supporting both individual files and entire nested folders via the FileSystem Entry API.
 */

export interface DroppedFileEntry {
  file: File;
  relativePath: string;
}

interface MinimalFileSystemEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath?: string;
}

interface MinimalFileEntry extends MinimalFileSystemEntry {
  file: (
    successCallback: (file: File) => void,
    errorCallback?: (error: DOMException) => void
  ) => void;
}

interface MinimalDirectoryReader {
  readEntries: (
    successCallback: (entries: MinimalFileSystemEntry[]) => void,
    errorCallback?: (error: DOMException) => void
  ) => void;
}

interface MinimalDirectoryEntry extends MinimalFileSystemEntry {
  createReader: () => MinimalDirectoryReader;
}

function readAllDirectoryEntries(
  reader: MinimalDirectoryReader
): Promise<MinimalFileSystemEntry[]> {
  return new Promise((resolve) => {
    const collected: MinimalFileSystemEntry[] = [];
    const readBatch = () => {
      try {
        reader.readEntries(
          (batch) => {
            if (!batch || batch.length === 0) {
              resolve(collected);
              return;
            }
            collected.push(...batch);
            readBatch();
          },
          () => resolve(collected)
        );
      } catch {
        resolve(collected);
      }
    };
    readBatch();
  });
}

async function traverseEntry(
  entry: MinimalFileSystemEntry,
  parentPath: string,
  out: DroppedFileEntry[]
): Promise<{ hasDirectory: boolean }> {
  const rel = parentPath ? `${parentPath}/${entry.name}` : entry.name;

  if (entry.isFile) {
    const file = await new Promise<File | null>((resolve) => {
      try {
        (entry as MinimalFileEntry).file(
          (f) => resolve(f),
          () => resolve(null)
        );
      } catch {
        resolve(null);
      }
    });
    if (file) {
      const nativeRel =
        (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
      out.push({
        file,
        relativePath: nativeRel || rel,
      });
    }
    return { hasDirectory: false };
  }

  if (entry.isDirectory) {
    const reader = (entry as MinimalDirectoryEntry).createReader();
    const children = await readAllDirectoryEntries(reader);
    for (const child of children) {
      await traverseEntry(child, rel, out);
    }
    return { hasDirectory: true };
  }

  return { hasDirectory: false };
}

export async function extractDroppedFiles(
  dataTransfer: DataTransfer
): Promise<{ entries: DroppedFileEntry[]; sourceType: 'file' | 'corpus' }> {
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  const fsEntries: MinimalFileSystemEntry[] = [];

  for (const item of items) {
    if (item.kind !== 'file') continue;
    const withEntry = item as DataTransferItem & {
      webkitGetAsEntry?: () => MinimalFileSystemEntry | null;
    };
    if (typeof withEntry.webkitGetAsEntry === 'function') {
      try {
        const entry = withEntry.webkitGetAsEntry();
        if (entry) {
          fsEntries.push(entry);
        }
      } catch {
        // Fallback below
      }
    }
  }

  if (fsEntries.length > 0) {
    const entries: DroppedFileEntry[] = [];
    let hasDirectory = false;
    for (const entry of fsEntries) {
      const res = await traverseEntry(entry, '', entries);
      if (res.hasDirectory) hasDirectory = true;
    }
    if (entries.length > 0) {
      return { entries, sourceType: hasDirectory ? 'corpus' : 'file' };
    }
  }

  // Fallback for browsers without webkitGetAsEntry
  const fallbackFiles = dataTransfer.files ? Array.from(dataTransfer.files) : [];
  const entries = fallbackFiles.map((file) => ({
    file,
    relativePath:
      (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
  }));
  const hasRelFolder = entries.some((e) => e.relativePath.includes('/'));
  return { entries, sourceType: hasRelFolder ? 'corpus' : 'file' };
}
