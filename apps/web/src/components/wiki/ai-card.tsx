'use client';

import { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { Button, Icon, Textarea } from '@company-brain/design-system';

import { ApiError } from '@/lib/api';
import { SKILLS, applyResult, runWikiAi, type WikiAiTask } from '@/lib/wiki/ai';

type Phase = 'words' | 'running' | 'done' | 'error';

/**
 * Shows one AI skill's result for review. Nothing changes in the page until the person chooses
 * Replace or Insert below, and then it goes in through the editor like typing: live co-editors
 * see it, and the server still checks permission and lock. Esc or Discard closes it unchanged.
 */
export function AiCard({
  pageId,
  editor,
  task: initial,
  canEdit,
  onClose,
}: {
  pageId: string;
  editor: Editor | null;
  task: WikiAiTask;
  canEdit: boolean;
  onClose: () => void;
}) {
  const skill = SKILLS[initial.skill === 'write' ? 'edit' : initial.skill];
  const [task, setTask] = useState(initial);
  const [phase, setPhase] = useState<Phase>(skill.needsWords && !initial.instruction ? 'words' : 'running');
  const [words, setWords] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    card.current?.focus();
  }, []);

  useEffect(() => {
    if (phase !== 'running') return;
    const abort = new AbortController();
    setText('');
    (async () => {
      try {
        for await (const e of runWikiAi(pageId, task, abort.signal)) {
          if (e.type === 'delta') setText((t) => t + e.text);
          else if (e.type === 'done') {
            setText(e.text);
            setPhase('done');
          } else {
            setError(e.message);
            setPhase('error');
          }
        }
      } catch (e) {
        if (abort.signal.aborted) return;
        setError(e instanceof ApiError ? e.message : 'AI could not do this. Try again.');
        setPhase('error');
      }
    })();
    return () => abort.abort();
  }, [phase, pageId, task]);

  function apply(mode: 'replace' | 'below') {
    if (!editor) return;
    if (applyResult(editor, task, text, mode)) onClose();
    else setNote('The page changed where you selected, so this result was not applied. Copy it instead, or try again.');
  }

  const changes = skill.changes && canEdit && task.range !== undefined;

  return (
    <div
      ref={card}
      role="dialog"
      aria-label={`AI: ${skill.label}`}
      tabIndex={-1}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      className="fixed right-4 bottom-4 z-50 w-96 max-w-[calc(100vw-2rem)] space-y-2 rounded-lg border border-border bg-popover p-3 text-xs text-popover-foreground shadow-overlay focus:outline-none"
    >
      <div className="flex items-center gap-1.5">
        <Icon name="auto_awesome" size={16} className="text-muted-foreground" />
        <p className="flex-1 font-semibold">{skill.label}</p>
        <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
          <Icon name="close" size={16} />
        </Button>
      </div>

      {phase === 'words' && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!words.trim()) return;
            setTask({ ...task, instruction: words.trim() });
            setPhase('running');
          }}
        >
          <Textarea
            autoFocus
            aria-label={task.skill === 'ask' ? 'Your question about this page' : 'What should change?'}
            placeholder={task.skill === 'ask' ? 'Ask about this page' : 'For example: make this shorter and friendlier'}
            value={words}
            onChange={(e) => setWords(e.target.value)}
            rows={3}
          />
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={!words.trim()}>
              {task.skill === 'ask' ? 'Ask' : 'Edit'}
            </Button>
          </div>
        </form>
      )}

      {(phase === 'running' || phase === 'done') && (
        <div aria-live="polite" aria-busy={phase === 'running'} className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md bg-secondary p-2 text-foreground">
          {text || 'Working on it…'}
        </div>
      )}
      {phase === 'error' && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {note && <p role="status" className="text-muted-foreground">{note}</p>}

      {phase === 'done' && (
        <div className="flex flex-wrap justify-end gap-1.5">
          {changes ? (
            <>
              <Button size="sm" onClick={() => apply('replace')}>Replace</Button>
              <Button size="sm" variant="outline" onClick={() => apply('below')}>Insert below</Button>
            </>
          ) : (
            <Button size="sm" variant="outline" onClick={() => void navigator.clipboard?.writeText(text).then(() => setNote('Copied.'))}>
              Copy
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onClose}>{changes ? 'Discard' : 'Close'}</Button>
        </div>
      )}
      {phase === 'error' && (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" onClick={() => setPhase('running')}>Try again</Button>
        </div>
      )}
    </div>
  );
}
