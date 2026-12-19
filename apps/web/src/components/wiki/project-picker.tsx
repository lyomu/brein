'use client';

import { CommandDialog, CommandEmpty, CommandInput, CommandItem, CommandList, Icon } from '@company-brain/design-system';

import { useData } from '@/lib/use-data';
import { listProjects } from '@/lib/work';

export type PickedProject = { id: string; name: string };

/** Choose one of the projects you can see, to show its tasks inside a wiki page. */
export function ProjectPicker({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (project: PickedProject) => void;
}) {
  const projects = useData(open ? 'wiki-project-picker' : null, () => listProjects(), []);
  const list = (Array.isArray(projects.data) ? projects.data : []).filter((p) => !p.archived);
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Show tasks from a project" description="Search your projects by name or key.">
      <CommandInput placeholder="Search projects…" />
      <CommandList>
        <CommandEmpty>No projects match.</CommandEmpty>
        {list.map((p) => (
          <CommandItem
            key={p.id}
            value={`${p.key} ${p.name} ${p.id}`}
            onSelect={() => {
              onPick({ id: p.id, name: p.name });
              onOpenChange(false);
            }}
          >
            <Icon name="folder_open" size={18} className="text-muted-foreground" /> {p.key} · {p.name}
          </CommandItem>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
