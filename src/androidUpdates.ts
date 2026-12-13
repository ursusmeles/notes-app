import { Capacitor, registerPlugin } from '@capacitor/core';
import { preferredConnection } from './notebooks';

const AndroidUpdates = registerPlugin<{ check(options: { server: string; token: string }): Promise<void> }>('AndroidUpdates');

export function checkAndroidUpdate() {
  if (Capacitor.getPlatform() !== 'android') return;
  const config = preferredConnection();
  if (config) void AndroidUpdates.check({ server: config.server, token: config.token }).catch(console.error);
}
