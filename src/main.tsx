import { createRoot } from 'react-dom/client';
import { lazy, Suspense } from 'react';
import { Capacitor } from '@capacitor/core';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import 'open-props/easings';
import { checkAndroidUpdate } from './androidUpdates';
import { NotesApp } from './NotesApp';
import { shareRoute } from './noteSharing';
import type { Demo } from './demo/Demo';
import { initializeLanguage, useLanguage, t } from './language';
import { initializeTheme } from './theme';
import './tokens.css';
import './styles.css';
import './database.css';
import './databaseControls.css';

document.documentElement.dataset.platform = Capacitor.getPlatform();
initializeTheme();
const root = createRoot(document.getElementById('root')!);
const shareCode = shareRoute.exec(location.pathname)?.[1];
const SharedNoteScreen = lazy(() => import('./SharedNoteScreen'));
function App({demo}: {demo?: Demo}) {
  useLanguage();
  if (!demo && shareCode && !Capacitor.isNativePlatform()) {
    return <Suspense fallback={null}><SharedNoteScreen code={shareCode} /></Suspense>;
  }
  return <NotesApp demo={demo} />;
}

void initializeLanguage().then(async () => {
  let demo: Demo | undefined;
  if (import.meta.env.MODE === 'demo') {
    try {
      demo = await (await import('./demo/Demo')).openDemo();
    } catch {
      root.render(<main className="paper" role="alert">
        {t("Nie udało się otworzyć przykładowego notesu. Włącz pamięć witryny i odśwież stronę.")}
      </main>);
      return;
    }
  }
  root.render(<App demo={demo} />);
  if (Capacitor.getPlatform() === 'android') {
    checkAndroidUpdate();
    window.addEventListener('online', checkAndroidUpdate);
  }

  if (import.meta.env.PROD && !Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/service-worker.js').catch(console.error);
  }
});
