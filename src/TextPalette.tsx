import { editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import type { EditorState } from '@milkdown/kit/prose/state';
import { Highlighter, Type } from 'lucide-react';
import { t } from './language';
import { changeStyle, currentStyle, inkColors } from './textStyle';
import { Button } from './ui';

export function TextPalette({ state, format, close }: {
  state: EditorState; format: (command: (ctx: Ctx) => void) => void; close: () => void;
}) {
  const active = currentStyle(state);
  return <div className="text-palette">
    {(['fg', 'bg'] as const).map(key => {
      const title = key === 'fg' ? t('Kolor tekstu') : t('Tło tekstu');
      return <div className="text-swatches" role="group" key={key} aria-label={title}>
        {key === 'fg' ? <Type size={16} aria-hidden /> : <Highlighter size={16} aria-hidden />}
        {Object.entries({ '': 'Domyślne', ...inkColors }).map(([color, label]) => {
          const name = title + ' · ' + t(label);
          return <Button key={color} aria-label={name} title={name} aria-pressed={active[key] === color}
            onMouseDown={event => event.preventDefault()} onClick={() => {
              format(ctx => changeStyle(ctx.get(editorViewCtx), key, active[key] === color ? '' : color));
              close();
            }}>
            <span className="text-chip" style={color ? { background: 'var(--tone-' + color + ')' } : undefined} />
          </Button>;
        })}
      </div>;
    })}
  </div>;
}
