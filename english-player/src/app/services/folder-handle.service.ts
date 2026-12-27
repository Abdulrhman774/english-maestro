import { Injectable } from '@angular/core';

const DB_NAME = 'english_studio_handles_db';
const STORE_NAME = 'handles';

@Injectable({ providedIn: 'root' })
export class FolderHandleService {
  private dbPromise: Promise<IDBDatabase> | null = null;

  async saveHandle(key: 'videos' | 'notesSync', handle: FileSystemDirectoryHandle): Promise<void> {
    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ key, handle });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getHandle(key: 'videos' | 'notesSync'): Promise<FileSystemDirectoryHandle | null> {
    try {
      const db = await this.openDb();
      const rec = await new Promise<{ key: string; handle: FileSystemDirectoryHandle } | undefined>(
        (resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).get(key);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        }
      );
      return rec?.handle ?? null;
    } catch {
      return null;
    }
  }

  async verifyPermission(
    handle: FileSystemDirectoryHandle,
    mode: 'read' | 'readwrite' = 'read'
  ): Promise<boolean> {
    const h = handle as unknown as {
      queryPermission?: (opts: { mode: string }) => Promise<string>;
      requestPermission?: (opts: { mode: string }) => Promise<string>;
    };
    if (!h.queryPermission || !h.requestPermission) return true;
    if ((await h.queryPermission({ mode })) === 'granted') return true;
    return (await h.requestPermission({ mode })) === 'granted';
  }

  async writeMarkdownFile(
    dirHandle: FileSystemDirectoryHandle,
    filename: string,
    content: string
  ): Promise<void> {
    const safe = filename.replace(/[\\/:*?"<>|]/g, '-').trim() || 'note.md';
    const fileHandle = await dirHandle.getFileHandle(safe.endsWith('.md') ? safe : `${safe}.md`, {
      create: true,
    });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
  }

  private openDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return this.dbPromise;
  }
}
