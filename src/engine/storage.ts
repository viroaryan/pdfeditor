import { openDB, type IDBPDatabase } from 'idb';
import type { CustomFontEntry, SavedSignature } from '../types/pdf';

const DB_NAME = 'pdf-studio-pro-db';
const DB_VERSION = 1;

export interface AutosavedSession {
  id: string;
  name: string;
  pdfBytes: Uint8Array;
  objectsJson: string;
  extractedTextsJson: string;
  bookmarksJson: string;
  layersJson: string;
  metadataJson: string;
  updatedAt: number;
}

export interface RecentDocEntry {
  id: string;
  name: string;
  pageCount: number;
  sizeBytes: number;
  pdfBytes: Uint8Array;
  openedAt: number;
}

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('autosave')) {
          db.createObjectStore('autosave', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('recent')) {
          db.createObjectStore('recent', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('signatures')) {
          db.createObjectStore('signatures', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('fonts')) {
          db.createObjectStore('fonts', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export async function saveAutosaveSession(session: AutosavedSession): Promise<void> {
  try {
    const db = await getDb();
    await db.put('autosave', session);
  } catch {
    // Gracefully ignore in private browsing / SSR
  }
}

export async function loadAutosaveSessions(): Promise<AutosavedSession[]> {
  try {
    const db = await getDb();
    const all = (await db.getAll('autosave')) as AutosavedSession[];
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function deleteAutosaveSession(id: string): Promise<void> {
  try {
    const db = await getDb();
    await db.delete('autosave', id);
  } catch {
    // Ignore
  }
}

export async function saveRecentDoc(entry: RecentDocEntry): Promise<void> {
  try {
    const db = await getDb();
    await db.put('recent', entry);
    // Keep at most 12 recent docs
    const all = ((await db.getAll('recent')) as RecentDocEntry[]).sort(
      (a, b) => b.openedAt - a.openedAt
    );
    for (const stale of all.slice(12)) {
      await db.delete('recent', stale.id);
    }
  } catch {
    // Ignore
  }
}

export async function loadRecentDocs(): Promise<RecentDocEntry[]> {
  try {
    const db = await getDb();
    const all = (await db.getAll('recent')) as RecentDocEntry[];
    return all.sort((a, b) => b.openedAt - a.openedAt);
  } catch {
    return [];
  }
}

export async function saveReusableSignature(sig: SavedSignature): Promise<void> {
  try {
    const db = await getDb();
    await db.put('signatures', sig);
  } catch {
    // Ignore
  }
}

export async function loadReusableSignatures(): Promise<SavedSignature[]> {
  try {
    const db = await getDb();
    return (await db.getAll('signatures')) as SavedSignature[];
  } catch {
    return [];
  }
}

export async function deleteReusableSignature(id: string): Promise<void> {
  try {
    const db = await getDb();
    await db.delete('signatures', id);
  } catch {
    // Ignore
  }
}

export async function saveCustomFont(entry: CustomFontEntry): Promise<void> {
  try {
    const db = await getDb();
    await db.put('fonts', entry);
  } catch {
    // Ignore
  }
}

export async function loadCustomFonts(): Promise<CustomFontEntry[]> {
  try {
    const db = await getDb();
    return (await db.getAll('fonts')) as CustomFontEntry[];
  } catch {
    return [];
  }
}
