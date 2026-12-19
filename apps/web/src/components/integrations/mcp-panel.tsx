'use client';

import { useState } from 'react';
import { Button, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { addMcp, allowMcpTools, discoverMcp, listMcp, removeMcp, type McpServer } from '@/lib/mcp';
import { useData } from '@/lib/use-data';

/** Connected MCP servers: add one, ask it for its tools, switch on the ones agents may propose. A person approves every call. */
export function McpPanel() {
  const servers = useData('mcp', () => listMcp(), []);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const list = Array.isArray(servers.data) ? servers.data : [];
  const act = async (f: () => Promise<unknown>, done?: string) => {
    try { await f(); if (done) toast(done); void servers.reload(); } catch (e) { toast(errorMessage(e)); }
  };
  if (servers.error) return null; // not a manager: nothing to show

  return (
    <section aria-label="MCP servers" className="mt-6 space-y-3">
      <h2 className="text-sm font-medium text-foreground">Outside tool servers (MCP)</h2>
      <p className="text-xs text-muted-foreground">Agents can propose calls to the tools you switch on here. A person approves each call, and results come back as data, never as instructions.</p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void act(async () => { await addMcp({ name, url, token: token || undefined }); setName(''); setUrl(''); setToken(''); }, 'Server added.'); }}>
        <div><Label htmlFor="mcp-name">Short name</Label><Input id="mcp-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><Label htmlFor="mcp-url">Server address</Label><Input id="mcp-url" value={url} onChange={(e) => setUrl(e.target.value)} /></div>
        <div><Label htmlFor="mcp-token">Access token (optional)</Label><Input id="mcp-token" type="password" value={token} onChange={(e) => setToken(e.target.value)} /></div>
        <Button type="submit" size="sm" disabled={!name || !url}>Add server</Button>
      </form>
      <ul className="space-y-2 text-xs text-foreground">
        {list.map((s) => <ServerRow key={s.id} s={s} act={act} />)}
      </ul>
    </section>
  );
}

function ServerRow({ s, act }: { s: McpServer; act: (f: () => Promise<unknown>, done?: string) => Promise<void> }) {
  return (
    <li className="space-y-1 rounded-md border border-border p-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1">{s.name} · {s.url}{s.lastError ? ` · ${s.lastError}` : ''}</span>
        <Button size="sm" variant="outline" aria-label={`Find tools on ${s.name}`} onClick={() => void act(() => discoverMcp(s.id), 'Tools updated.')}>Find tools</Button>
        <Button size="sm" variant="ghost" aria-label={`Remove ${s.name}`} onClick={() => void act(() => removeMcp(s.id), 'Server removed.')}>Remove</Button>
      </div>
      {s.tools.map((t) => (
        <label key={t.name} className="flex items-center gap-2">
          <input type="checkbox" checked={s.allowed.includes(t.name)} aria-label={`Allow ${t.name} on ${s.name}`}
            onChange={(e) => void act(() => allowMcpTools(s.id, e.target.checked ? [...s.allowed, t.name] : s.allowed.filter((x) => x !== t.name)))} />
          {t.name}: {t.description}
        </label>
      ))}
    </li>
  );
}
