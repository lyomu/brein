'use client';

import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Field,
  Input,
  Textarea,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { EVERYONE_AI, PERMISSIONS, deleteRole, saveRole, saveRoleAi, type PermissionGroup, type RoleView } from '@/lib/access';

const GROUPS: PermissionGroup[] = ['People', 'Organisation', 'Security', 'AI', 'Finance', 'Customers'];

/** What the dialog opens on: a new role (optionally copied from one), an existing custom role, or a built-in one to read. */
export type RoleDialogMode = { kind: 'new'; from?: RoleView } | { kind: 'edit'; role: RoleView } | { kind: 'view'; role: RoleView };

/**
 * Making, changing or reading a role, in a dialog: name, purpose and permissions grouped by area, each with a line on what
 * it allows. Built-in roles can only be read, and copied to make a custom one. You can only give permissions you hold.
 */
export function RoleDialog({ mode, mine, onClose, onSaved, onDuplicate }: {
  mode: RoleDialogMode;
  /** The permissions the person editing holds. */
  mine: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
  onDuplicate: (r: RoleView) => void;
}) {
  const source = mode.kind === 'new' ? mode.from : mode.role;
  const readOnly = mode.kind === 'view';
  // A built-in role's AI abilities can change, except Owner's, which always keeps everything (AC-1).
  const aiOnly = readOnly && !!source && source.key !== 'owner' && mine.includes('roles.manage');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(mode.kind === 'new' ? (mode.from ? `${mode.from.name} (copy)` : '') : mode.role.name);
    setDescription(source?.description ?? '');
    const perms = source?.key === 'owner' ? PERMISSIONS.map((p) => p.key) : source?.permissions ?? [];
    // A copy keeps only what the person copying may give.
    const start = mode.kind === 'new' && !mode.from ? EVERYONE_AI : perms;
    setPicked(mode.kind === 'new' ? start.filter((p) => mine.includes(p)) : perms);
    setError(null);
  }, [mode, source, mine]);

  const toggle = (key: string, on: boolean) => setPicked((p) => (on ? [...new Set([...p, key])] : p.filter((x) => x !== key)));

  const saveAi = async () => {
    if (!source) return;
    setSaving(true);
    try {
      const ai = PERMISSIONS.filter((p) => p.group === 'AI').map((p) => p.key);
      await saveRoleAi(source.key, picked.filter((p) => ai.includes(p)));
      onSaved('AI abilities saved.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await saveRole(mode.kind === 'edit' ? mode.role.key : null, { name: name.trim(), description: description.trim(), permissions: picked });
      onSaved(mode.kind === 'edit' ? 'Role saved.' : 'Role created.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const title = mode.kind === 'new' ? (mode.from ? `Copy of ${mode.from.name}` : 'New role') : mode.kind === 'edit' ? `Edit ${mode.role.name}` : mode.role.name;
  const people = mode.kind === 'new' ? 0 : mode.role.people;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {title}
            {readOnly && <Badge variant="neutral">Built in</Badge>}
          </DialogTitle>
          <DialogDescription>
            {aiOnly
              ? 'Only the AI abilities of a built-in role can change, and they apply to everyone who holds it at once. Copy the role to change anything else.'
              : readOnly
              ? 'Built-in roles can’t be changed. Copy this one to make a role of your own.'
              : people > 0
                ? `${people} ${people === 1 ? 'person holds' : 'people hold'} this role; changes apply to them at once.`
                : 'You can only give permissions you hold yourself.'}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
          {!readOnly && (
            <>
              <Field id="role-name" label="Name"><Input id="role-name" value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} /></Field>
              <Field id="role-desc" label="What it is for"><Textarea id="role-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
            </>
          )}
          {readOnly && source?.description && <p className="text-sm text-muted-foreground">{source.description}</p>}
          {GROUPS.map((g) => {
            const perms = PERMISSIONS.filter((p) => p.group === g);
            return (
              <fieldset key={g} className="space-y-1">
                <legend className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{g}</legend>
                {perms.map((p) => {
                  const on = picked.includes(p.key);
                  const editable = !readOnly || (aiOnly && g === 'AI');
                  const cannot = editable && !mine.includes(p.key);
                  return (
                    <label key={p.key} htmlFor={`perm-${p.key}`} className="flex cursor-pointer items-start gap-3 rounded-md px-2 py-1.5 hover:bg-muted/60 has-[:disabled]:cursor-default has-[:disabled]:hover:bg-transparent">
                      <Checkbox id={`perm-${p.key}`} className="mt-0.5" checked={on} disabled={!editable || (cannot && !on)}
                        onCheckedChange={(v) => toggle(p.key, v === true)} />
                      <span className="min-w-0">
                        <span className="block text-sm text-foreground">{p.label}</span>
                        <span className="block text-xs text-muted-foreground">{cannot && !on ? 'You don’t hold this yourself, so you can’t give it.' : p.description}</span>
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            );
          })}
          <FormError message={error} />
        </div>
        <DialogFooter>
          {readOnly ? (
            <>
              <Button variant="ghost" onClick={onClose}>Close</Button>
              {source && <Button variant={aiOnly ? 'outline' : undefined} onClick={() => onDuplicate(source)}>Copy to customise</Button>}
              {aiOnly && <Button loading={saving} onClick={() => void saveAi()}>Save AI abilities</Button>}
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={onClose}>Cancel</Button>
              <Button disabled={!name.trim() || picked.length === 0} loading={saving} onClick={() => void save()}>
                {mode.kind === 'edit' ? 'Save role' : 'Create role'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Deleting a custom role; people who hold it move to another role first. */
export function DeleteRoleDialog({ role, roles, onClose, onDeleted }: { role: RoleView; roles: RoleView[]; onClose: () => void; onDeleted: () => void }) {
  const others = roles.filter((r) => r.key !== role.key && r.key !== 'owner');
  const [moveTo, setMoveTo] = useState(others.find((r) => r.key === 'member')?.key ?? others[0]?.key ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const held = role.people > 0;
  const go = async () => {
    setBusy(true);
    try {
      await deleteRole(role.key, held ? moveTo : undefined);
      onDeleted();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {role.name}?</DialogTitle>
          <DialogDescription>
            {held
              ? `${role.people} ${role.people === 1 ? 'person holds' : 'people hold'} it. Choose the role they move to.`
              : 'Nobody holds it. This can’t be undone.'}
          </DialogDescription>
        </DialogHeader>
        {held && (
          <Field id="role-move" label="Move them to">
            <Dropdown id="role-move" aria-label="Move them to" value={moveTo} onChange={setMoveTo} options={others.map((r) => ({ value: r.key, label: r.name }))} />
          </Field>
        )}
        <FormError message={error} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="danger" disabled={held && !moveTo} loading={busy} onClick={() => void go()}>Delete role</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
