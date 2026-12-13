import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

type KeyboardVisibility = { visible: boolean; keyboardVisible?: boolean; offset?: number };

export const EditorKeyboard = registerPlugin<{
  addListener(event: 'visibilityChange', listener: (event: KeyboardVisibility) => void): Promise<PluginListenerHandle>;
  pickup(): Promise<void>;
  getVisibility(): Promise<KeyboardVisibility>;
}>('EditorKeyboard');
