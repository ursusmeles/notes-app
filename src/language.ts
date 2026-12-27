import { historyEnglish } from './historyEnglish';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { useSyncExternalStore } from 'react';
import { english as base } from './english';
import { editingEnglish } from './editingEnglish';
import { blocksEnglish } from './blocksEnglish';
import { mediaEnglish } from './mediaEnglish';
import { notebookEnglish } from './notebookEnglish';
import { relationsEnglish } from './relationsEnglish';
import { layoutEnglish } from './layoutEnglish';
const english: Readonly<Record<string, string>> = { ...base, ...editingEnglish, ...blocksEnglish, ...mediaEnglish, ...notebookEnglish, ...relationsEnglish, ...layoutEnglish, ...historyEnglish };

export type LanguagePreference = 'system' | 'pl' | 'en';
const key = 'notes-language';
const choices: LanguagePreference[] = ['system', 'pl', 'en'];
const listeners = new Set<() => void>();
const android = Capacitor.getPlatform() === 'android';
const NotesLanguage = registerPlugin<{
  getPreference(): Promise<{ preference: LanguagePreference }>;
  setPreference(options: { preference: LanguagePreference }): Promise<void>;
}>('NotesLanguage');

function savedPreference(): LanguagePreference | undefined {
  try {
    const saved = localStorage.getItem(key) as LanguagePreference | null;
    return saved && choices.includes(saved) ? saved : undefined;
  } catch { return undefined; }
}

function existingWebInstall() {
  try {
    return Boolean(navigator.serviceWorker?.controller) || Object.keys(localStorage).some(name =>
      name.startsWith('notes-') || name.startsWith('offline-notes-'));
  } catch { return false; }
}

let preference: LanguagePreference = savedPreference() ?? (import.meta.env.MODE === 'demo' ? 'en' : existingWebInstall() ? 'pl' : 'system');
let language = resolveLanguage();
let revision = 0;
let nativeWrite = Promise.resolve();

function resolveLanguage() {
  if (preference !== 'system') return preference;
  const system = navigator.languages?.find(tag => /^(pl|en)(-|$)/i.test(tag));
  return system?.toLowerCase().startsWith('pl') ? 'pl' : 'en';
}

export const currentLanguagePreference = () => preference;
export const currentLanguage = () => language;
export const locale = () => language === 'pl' ? 'pl-PL' : 'en-GB';

export function subscribeLanguage(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useLanguage() {
  useSyncExternalStore(subscribeLanguage, () => revision);
  return language;
}

function paintLanguage() {
  document.documentElement.lang = locale();
}

function updateLanguage(next: LanguagePreference) {
  const previous = preference;
  const oldLanguage = language;
  preference = next;
  language = resolveLanguage();
  paintLanguage();
  if (previous === next && oldLanguage === language) return;
  revision++;
  for (const listener of listeners) listener();
}

export function setLanguage(next: LanguagePreference) {
  try { localStorage.setItem(key, next); }
  catch { /* Keep the choice available for this session. */ }
  updateLanguage(next);
  if (android) nativeWrite = nativeWrite.then(() => NotesLanguage.setPreference({ preference: next })).catch(console.error);
}

export async function initializeLanguage() {
  const saved = savedPreference();
  if (android && !saved) {
    const result = await NotesLanguage.getPreference().catch(() => undefined);
    if (result && choices.includes(result.preference)) preference = result.preference;
  }
  setLanguage(preference);
  if (android) await nativeWrite;
  window.addEventListener('languagechange', () => updateLanguage(preference));
  window.addEventListener('storage', event => {
    if (event.key === key || !event.key) updateLanguage(savedPreference() ?? 'system');
  });
}

export function t(source: string, ...args: (string | number)[]) {
  const message = language === 'en' && Object.hasOwn(english, source) ? english[source]! : source;
  return args.length ? message.replace(/\{(\d+)\}/g, (match, index: string) => String(args[Number(index)] ?? match)) : message;
}

const dates = new Map<string, Intl.DateTimeFormat>();
export function dateFormatter(options: Intl.DateTimeFormatOptions) {
  const tag = locale();
  const id = tag + JSON.stringify(options);
  let formatter = dates.get(id);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(tag, options);
    dates.set(id, formatter);
  }
  return formatter;
}
