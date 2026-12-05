import React, { useLayoutEffect, useRef } from 'react';
import { deleteVndDigits, formatVndDigits, formatVndEdit } from '../../utils/vnd-input';

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'inputMode'> & {
  value: string | number;
  onValueChange: (digits: string) => void;
};

export function VndAmountInput({ value, onValueChange, onKeyDown, ...props }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingSelection = useRef<ReturnType<typeof formatVndEdit> | null>(null);
  useLayoutEffect(() => {
    const input = inputRef.current;
    const edit = pendingSelection.current;
    pendingSelection.current = null;
    if (input && edit && document.activeElement === input && input.value === edit.formatted) {
      input.setSelectionRange(edit.start, edit.end);
    }
  });

  const update = (input: HTMLInputElement, text: string, start: number, end = start) => {
    const edit = formatVndEdit(text, start, end);
    pendingSelection.current = edit;
    // Also restore immediately for edits that leave the raw amount unchanged.
    input.value = edit.formatted;
    input.setSelectionRange(edit.start, edit.end);
    onValueChange(edit.digits);
  };

  return <input {...props} ref={inputRef} type="text" inputMode="numeric" value={formatVndDigits(value)}
    onChange={event => {
      const input = event.currentTarget;
      update(input, input.value, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length);
    }}
    onKeyDown={event => {
      onKeyDown?.(event);
      const input = event.currentTarget;
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || input.readOnly || event.nativeEvent?.isComposing) return;
      const edit = deleteVndDigits(input.value, input.selectionStart ?? 0, input.selectionEnd ?? 0, event.key);
      if (edit) {
        event.preventDefault();
        update(input, edit.value, edit.caret);
      }
    }} />;
}
