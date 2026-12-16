import { useLayoutEffect, useRef, useState } from 'react';
import { readTabSession, tabLibrarySection, type NoteTab } from './tabSession';
import type { Note } from './noteModel';

const initial = { id: 'initial', target: null };

export function useNotebookTabs(key: string, desktop: boolean, target: string | null) {
  const [session] = useState(() => readTabSession(key));
  const wasDesktop = useRef(desktop);
  const [tabs, setTabs] = useState<NoteTab[]>(() => session?.tabs ?? [initial]);
  const [activeTab, setActiveTab] = useState(() => session?.active ?? initial.id);
  const [tabsReady, setReady] = useState(false);
  const blankTab = useRef(false);

  function restoreTabs(byId: Map<string, Note>, journals?: Set<string>, requested?: string) {
    const valid = session?.tabs
      .map(tab => tab.target && journals?.has(tab.target) ? {...tab,target:':daily'} : tab)
      .filter(tab => tab.target === null || tab.target === ':tasks' || tab.target === ':daily' || tabLibrarySection(tab.target) || byId.has(tab.target));
    let active = valid?.find(tab => tab.id === session?.active) ?? valid?.[0];
    if (requested && requested !== active?.target) {
      const existing = valid?.find(tab => tab.target === requested);
      active = existing ?? { id: crypto.randomUUID(), target: requested };
      if (!existing) valid?.push(active);
    }
    setTabs(valid?.length ? valid : [active ?? initial]);
    setActiveTab(active?.id ?? initial.id);
    setReady(true);
    return active;
  }

  useLayoutEffect(() => {
    const expanded = desktop && !wasDesktop.current;
    wasDesktop.current = desktop;
    if (!desktop || !tabsReady || tabs.length === 1 && target === null && !blankTab.current) return;
    const changed = tabs.some(tab => tab.id === activeTab && tab.target !== target);
    // Keep the saved workspace intact if another note was opened while narrow.
    if (expanded && changed && tabs.length > 1) {
      const existing = tabs.find(tab => tab.target === target);
      setActiveTab((existing ?? appendTab(target)).id);
      return;
    }
    const stored = changed ? tabs.map(tab => tab.id === activeTab ? { ...tab, target } : tab) : tabs;
    // A lone tab has no tab strip to update. Persist its destination without
    // forcing a second synchronous render of the just-mounted editor.
    if (changed && tabs.length > 1) setTabs(stored);
    try { localStorage.setItem(key, JSON.stringify({ tabs: stored, active: activeTab })); }
    catch { /* Tabs remain available for the current session. */ }
  }, [desktop, tabsReady, key, tabs, activeTab, target]);

  function appendTab(destination: string | null) {
    const tab = { id: crypto.randomUUID(), target: destination };
    setTabs(current => current.length === 1
      ? [{ ...current[0]!, target }, tab]
      : [...current, tab]);
    return tab;
  }

  function removeTab(id: string) {
    const index = tabs.findIndex(tab => tab.id === id);
    if (index < 0 || tabs.length < 2) return;
    setTabs(current => current.filter(tab => tab.id !== id));
    return id === activeTab ? tabs[index + 1] ?? tabs[index - 1] : undefined;
  }

  function moveTab(id: string, target: string) {
    setTabs(current => {
      const next = [...current];
      const from = next.findIndex(tab => tab.id === id);
      const to = next.findIndex(tab => tab.id === target);
      if (from >= 0 && to >= 0) next.splice(to, 0, next.splice(from, 1)[0]!);
      return next;
    });
  }

  return { tabs, activeTab, setActiveTab, tabsReady, blankTab, restoreTabs, appendTab, removeTab, moveTab };
}
