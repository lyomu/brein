'use client';

import { useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icon,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from '@company-brain/design-system';

import { errorMessage, type Member } from '@/lib/api';
import { getSharing, putSharing, type Access, type ProjectGrant, type ProjectSharing } from '@/lib/work';

const WORKSPACE: { value: ProjectSharing['workspaceAccess']; label: string }[] = [
  { value: 'editor', label: 'Everyone in the workspace can edit' },
  { value: 'commenter', label: 'Everyone in the workspace can comment' },
  { value: 'viewer', label: 'Everyone in the workspace can view' },
  { value: 'none', label: 'Private: only people added below' },
];
const LEVELS: { value: Access; label: string }[] = [
  { value: 'viewer', label: 'Can view' },
  { value: 'commenter', label: 'Can comment' },
  { value: 'editor', label: 'Can edit' },
  { value: 'owner', label: 'Owner' },
];

/** Who can see and change a project. Owners only; changes apply when saved. */
export function ProjectShare({
  projectId,
  open,
  members,
  onOpenChange,
  onSaved,
}: {
  projectId: string;
  open: boolean;
  members: Member[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [workspace, setWorkspace] = useState<ProjectSharing['workspaceAccess']>('editor');
  const [grants, setGrants] = useState<ProjectGrant[]>([]);
  const [adding, setAdding] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    getSharing(projectId)
      .then((s) => {
        if (!live) return;
        setWorkspace(s.workspaceAccess);
        setGrants(s.grants);
      })
      .catch((e) => toast(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [open, projectId]);

  const addable = members.filter((m) => m.kind === 'member' && m.status === 'active' && !grants.some((g) => g.subjectId === m.membershipId));

  async function save() {
    setBusy(true);
    try {
      await putSharing(projectId, workspace, grants.map(({ subjectType, subjectId, relation }) => ({ subjectType, subjectId, relation })));
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Share project</DialogTitle>
          <DialogDescription>Choose who in the workspace can open it, and add people or teams with their own level.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <label className="block space-y-1 text-xs text-muted-foreground">
            Workspace access
            <Select value={workspace} onValueChange={(v) => setWorkspace(v as ProjectSharing['workspaceAccess'])}>
              <SelectTrigger aria-label="Workspace access">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {WORKSPACE.map((w) => (
                  <SelectItem key={w.value} value={w.value}>
                    {w.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <section aria-label="People and teams">
            <h3 className="mb-1 text-xs font-semibold text-foreground">People and teams</h3>
            <ul className="space-y-1">
              {grants.map((g) => (
                <li key={`${g.subjectType}-${g.subjectId}`} className="flex items-center gap-2 text-sm">
                  <Icon name={g.subjectType === 'team' ? 'groups' : 'person'} size={16} className="text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-foreground">{g.name}</span>
                  <Select
                    value={g.relation}
                    onValueChange={(v) => setGrants((all) => all.map((x) => (x === g ? { ...x, relation: v as Access } : x)))}
                  >
                    <SelectTrigger aria-label={`Access for ${g.name}`} className="w-36">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LEVELS.map((l) => (
                        <SelectItem key={l.value} value={l.value}>
                          {l.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove ${g.name}`} onClick={() => setGrants((all) => all.filter((x) => x !== g))}>
                    <Icon name="close" size={16} />
                  </Button>
                </li>
              ))}
            </ul>
            {addable.length > 0 && (
              <div className="mt-2">
                <Select
                  value={adding}
                  onValueChange={(id) => {
                    const m = addable.find((x) => x.membershipId === id);
                    if (m) setGrants((all) => [...all, { subjectType: 'membership', subjectId: id, name: m.name, relation: 'editor' }]);
                    setAdding('');
                  }}
                >
                  <SelectTrigger aria-label="Add a person">
                    <SelectValue placeholder="Add a person" />
                  </SelectTrigger>
                  <SelectContent>
                    {addable.map((m) => (
                      <SelectItem key={m.membershipId} value={m.membershipId}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </section>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
