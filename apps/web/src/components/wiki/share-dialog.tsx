'use client';

import { useEffect, useState } from 'react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icon,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from '@company-brain/design-system';

import { PersonAvatar } from '@/components/people/person-avatar';
import { client, errorMessage, unwrap, type WikiGrant, type WikiWorkspaceAccess } from '@/lib/api';
import { PREVIEW } from '@/lib/host';
import { ACCESS_LEVELS } from '@/lib/wiki/api';

type Relation = WikiGrant['relation'];

const WORKSPACE_LEVELS: { value: WikiWorkspaceAccess; label: string }[] = [
  { value: 'none', label: 'Only the people and teams below' },
  { value: 'viewer', label: 'Everyone in the workspace can view' },
  { value: 'commenter', label: 'Everyone in the workspace can comment' },
  { value: 'editor', label: 'Everyone in the workspace can edit' },
];

/** Who can open a page and what they can do. Only people with full access can change it. */
export function ShareDialog({
  open,
  onOpenChange,
  pageId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pageId: string;
  onSaved: () => void;
}) {
  const [workspace, setWorkspace] = useState<WikiWorkspaceAccess>('editor');
  const [grants, setGrants] = useState<WikiGrant[]>([]);
  const [mine, setMine] = useState<Relation>('viewer');
  const [includeSubpages, setIncludeSubpages] = useState(true);
  const [candidates, setCandidates] = useState<{ key: string; type: 'membership' | 'team'; id: string; name: string }[]>([]);
  const [adding, setAdding] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const canChange = mine === 'owner';

  useEffect(() => {
    if (!open || PREVIEW) return;
    setError(null);
    void (async () => {
      try {
        const s = await unwrap(client.GET('/api/v1/wiki/pages/{id}/sharing', { params: { path: { id: pageId } } }));
        setWorkspace(s.workspaceAccess);
        setGrants(s.grants);
        setMine(s.access);
        if (s.access !== 'owner') return;
        const [members, teams] = await Promise.all([
          unwrap(client.GET('/api/v1/members')),
          unwrap(client.GET('/api/v1/teams')),
        ]);
        setCandidates([
          ...members
            .filter((m) => m.status === 'active')
            .map((m) => ({ key: `membership:${m.membershipId}`, type: 'membership' as const, id: m.membershipId, name: m.name })),
          ...teams.map((t) => ({ key: `team:${t.id}`, type: 'team' as const, id: t.id, name: t.name })),
        ]);
      } catch (e) {
        setError(errorMessage(e));
      }
    })();
  }, [open, pageId]);

  const available = candidates.filter((c) => !grants.some((g) => `${g.subjectType}:${g.subjectId}` === c.key));

  function add(key: string) {
    const c = candidates.find((x) => x.key === key);
    if (!c) return;
    setGrants((g) => [...g, { subjectType: c.type, subjectId: c.id, name: c.name, relation: 'editor' }]);
    setAdding('');
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await unwrap(
        client.PUT('/api/v1/wiki/pages/{id}/sharing', {
          params: { path: { id: pageId } },
          body: {
            workspaceAccess: workspace,
            includeSubpages,
            grants: grants.map((g) => ({ subjectType: g.subjectType, subjectId: g.subjectId, relation: g.relation })),
          },
        }),
      );
      toast.success('Sharing updated.');
      onSaved();
      onOpenChange(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Share this page</DialogTitle>
          <DialogDescription>
            {canChange ? 'Choose who can open this page and what they can do.' : 'Only people with full access can change who has access.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="share-workspace">Workspace</Label>
            <Select value={workspace} onValueChange={(v) => setWorkspace(v as WikiWorkspaceAccess)} disabled={!canChange}>
              <SelectTrigger id="share-workspace" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {WORKSPACE_LEVELS.map((l) => (
                  <SelectItem key={l.value} value={l.value}>
                    {l.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">Guests only ever see pages shared with them below.</p>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-foreground">People and teams</p>
            <ul aria-label="People and teams with access" className="space-y-1">
              {grants.map((g) => (
                <li key={`${g.subjectType}:${g.subjectId}`} className="flex items-center gap-2">
                  {g.subjectType === 'membership' ? (
                    <PersonAvatar membershipId={g.subjectId} name={g.name} size="sm" />
                  ) : (
                    <span className="flex size-6 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                      <Icon name="groups" size={14} />
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate text-sm text-foreground">{g.name}</span>
                  <Select
                    value={g.relation}
                    disabled={!canChange}
                    onValueChange={(v) =>
                      setGrants((all) => all.map((x) => (x === g ? { ...x, relation: v as Relation } : x)))
                    }
                  >
                    <SelectTrigger aria-label={`Access for ${g.name}`} className="h-8 w-36">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ACCESS_LEVELS.map((l) => (
                        <SelectItem key={l.value} value={l.value}>
                          {l.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {canChange && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${g.name}`}
                      onClick={() => setGrants((all) => all.filter((x) => x !== g))}
                    >
                      <Icon name="close" size={16} />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {canChange && available.length > 0 && (
              <Select value={adding} onValueChange={add}>
                <SelectTrigger aria-label="Add a person or team" className="w-full">
                  <SelectValue placeholder="Add a person or team…" />
                </SelectTrigger>
                <SelectContent>
                  {available.map((c) => (
                    <SelectItem key={c.key} value={c.key}>
                      {c.type === 'team' ? `${c.name} (team)` : c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {canChange && (
            <div className="flex items-center gap-2">
              <Checkbox id="share-subpages" checked={includeSubpages} onCheckedChange={(v) => setIncludeSubpages(v === true)} />
              <Label htmlFor="share-subpages" className="font-normal">
                Apply to every page inside this one
              </Label>
            </div>
          )}

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {canChange ? 'Cancel' : 'Close'}
          </Button>
          {canChange && (
            <Button onClick={() => void save()} loading={saving}>
              Save
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
