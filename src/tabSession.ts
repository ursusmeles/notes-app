export type LibrarySection = 'archive' | 'templates';
export type NoteTab = { id: string; target: string | null };
export type TabSession = { tabs: NoteTab[]; active: string };

export function tabLibrarySection(target: string | null): LibrarySection | undefined {
  if (target === ':archive') return 'archive';
  if (target === ':templates') return 'templates';
}

export function readTabSession(storageKey: string): TabSession | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Partial<TabSession> | null;
    if (!Array.isArray(saved?.tabs)) return;
    const seen = new Set<string>();
    const tabs: NoteTab[] = [];
    for (const tab of saved.tabs) {
      if (!tab || typeof tab.id !== 'string' || !tab.id || seen.has(tab.id) ||
          (tab.target !== null && typeof tab.target !== 'string')) continue;
      seen.add(tab.id);
      tabs.push({ id: tab.id, target: tab.target });
    }
    if (tabs.length) return { tabs, active: tabs.find(tab => tab.id === saved.active)?.id ?? tabs[0]!.id };
  } catch { /* An unreadable session does not block startup. */ }
}
