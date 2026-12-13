import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { useEffect, useRef } from 'react';

const shortcuts = registerPlugin<{
  addListener(event:'open', handle:(item:{action:string})=>void):Promise<PluginListenerHandle>;
}>('NotesShortcuts');

export function useShortcuts(ready:boolean,handle:(action:string)=>void) {
  const latest = useRef(handle);
  latest.current = handle;
  useEffect(() => {
    if (!ready || Capacitor.getPlatform() !== 'android') return;
    const subscription = shortcuts.addListener('open', ({action}) => latest.current(action));
    return () => { void subscription.then(listener => listener.remove()); };
  },[ready]);
}
