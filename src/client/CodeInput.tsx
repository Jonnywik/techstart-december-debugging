import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { CodeFiles } from '../shared/event';
import { codeCompletions, type CodeSuggestion } from './completion';
import { highlight } from './highlight';

type Suggestions = NonNullable<ReturnType<typeof codeCompletions>> & { source: string; cursor: number; active: number };

export function CodeInput({ file, value, readOnly, onEdit }: {
  file: keyof CodeFiles;
  value: string;
  readOnly: boolean;
  onEdit: (value: string) => void;
}) {
  const [pending, setPending] = useState<Suggestions | null>(null);
  const current = !readOnly && pending?.source === value ? pending : null;
  const listId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const receivedInput = useRef(false);
  const highlightRef = useRef<HTMLPreElement>(null);

  function syncScroll() {
    const input = inputRef.current;
    const layer = highlightRef.current;
    if (!input || !layer) return;
    layer.scrollTop = input.scrollTop;
    layer.scrollLeft = input.scrollLeft;
  }

  // Every render, because new text can move the textarea's scroll position without a scroll event reaching React first.
  useLayoutEffect(syncScroll);

  function suggest(input: HTMLTextAreaElement, explicit = false) {
    const cursor = input.selectionStart;
    const completion = cursor === input.selectionEnd ? codeCompletions(file, input.value, cursor, explicit) : null;
    setPending(completion ? { ...completion, source: input.value, cursor, active: 0 } : null);
  }

  function accept(option: CodeSuggestion) {
    const input = inputRef.current;
    if (!current || !input || input.value !== current.source ||
      input.selectionStart !== current.cursor || input.selectionEnd !== current.cursor) {
      setPending(null);
      return;
    }
    input.focus();
    input.setSelectionRange(current.from, current.to);
    receivedInput.current = false;
    // insertText preserves native undo. Use the standard range API when the command is unavailable.
    if (!input.ownerDocument.execCommand?.('insertText', false, option.insert)) {
      input.setRangeText(option.insert, current.from, current.to, 'end');
    }
    if (!receivedInput.current) onEdit(input.value);
    const caret = current.from + option.caret;
    input.setSelectionRange(caret, caret);
    setPending(null);
  }

  function navigate(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (readOnly || event.nativeEvent.isComposing) return;
    if (event.ctrlKey && event.code === 'Space') {
      event.preventDefault();
      suggest(event.currentTarget, true);
      return;
    }
    if (!current) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
      setPending(null);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const offset = event.key === 'ArrowDown' ? 1 : -1;
      const active = (current.active + offset + current.options.length) % current.options.length;
      setPending({ ...current, active });
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      accept(current.options[current.active]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setPending(null);
    }
  }

  return <div className="code-input">
    <pre ref={highlightRef} aria-hidden="true" className="code code-highlight">
      {highlight(file, value).map((token, index) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: Tokens are stateless text and have no identity beyond position.
        <span key={index} className={`tok-${token.kind}`}>{token.text}</span>)}
      {/* The extra space keeps a trailing newline visible, so the layer scrolls as far as the textarea. */}
      {' '}
    </pre>
    <textarea ref={inputRef} id="workspace-code" aria-label={`${file.toUpperCase()} source`} className="code"
      value={value} readOnly={readOnly} spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off"
      aria-autocomplete={readOnly ? undefined : 'list'} aria-keyshortcuts={readOnly ? undefined : 'Control+Space'}
      aria-controls={current ? listId : undefined}
      aria-activedescendant={current ? `${listId}-${current.active}` : undefined}
      onChange={event => {
        receivedInput.current = true;
        onEdit(event.currentTarget.value);
        const inputEvent = event.nativeEvent as InputEvent;
        if (!inputEvent.isComposing && ['insertText', 'deleteContentBackward', 'deleteContentForward'].includes(inputEvent.inputType)) {
          suggest(event.currentTarget);
        } else {
          setPending(null);
        }
      }}
      onScroll={syncScroll}
      onKeyDown={navigate} onBlur={() => setPending(null)} onCompositionStart={() => setPending(null)}
      onSelect={event => {
        const input = event.currentTarget;
        if (pending && (input.selectionStart !== pending.cursor || input.selectionEnd !== pending.cursor)) setPending(null);
      }} />
    {current && <div className="code-suggestions">
      <div role="listbox" aria-label="Code suggestions" id={listId}>
        {current.options.map((option, index) =>
          // biome-ignore lint/a11y/useKeyWithClickEvents: The source field handles keyboard selection via aria-activedescendant.
          <div role="option" id={`${listId}-${index}`} key={option.label} aria-selected={index === current.active} tabIndex={-1}
            onPointerDown={event => event.preventDefault()} onClick={() => accept(option)}>{option.insert.trimEnd()}</div>)}
      </div>
      <p className="suggestion-shortcuts">Enter or Tab to insert · Esc to dismiss</p>
    </div>}
  </div>;
}
