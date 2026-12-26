'use client';

import { useState } from 'react';
import { Button, Card, Field, Heading, Input, PasswordInput, toast } from '@company-brain/design-system';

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
    <Card><section aria-label="MCP servers" className="space-y-3">
      <Heading size="section">Outside tool servers (MCP)</Heading>
      <p className="text-xs text-muted-foreground">Agents can propose calls to the tools you switch on here. A person approves each call, and results come back as data, never as instructions.</p>
      {list.length === 0 ? <p className="text-sm text-muted-foreground">No servers added yet.</p> : (
        <ul aria-label="Servers" className="space-y-2 text-sm text-foreground">
          {list.map((s) => <ServerRow key={s.id} s={s} act={act} />)}
        </ul>
      )}
      <form className="flex flex-wrap items-end gap-4" onSubmit={(e) => { e.preventDefault(); void act(async () => { await addMcp({ name, url, token: token || undefined }); setName(''); setUrl(''); setToken(''); }, 'Server added.'); }}>
        <Field id="mcp-name" label="Short name"><Input id="mcp-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field id="mcp-url" label="Server address"><Input id="mcp-url" value={url} onChange={(e) => setUrl(e.target.value)} /></Field>
        <Field id="mcp-token" label="Access token (optional)"><PasswordInput id="mcp-token" value={token} onChange={(e) => setToken(e.target.value)} /></Field>
        <Button type="submit" size="sm" disabled={!name || !url}>Add server</Button>
      </form>
    </section></Card>
  );
}

function ServerRow({ s, act }: { s: McpServer; act: (f: () => Promise<unknown>, done?: string) => Promise<void> }) {
  return (
    <li className="space-y-1 rounded-md border border-border p-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1">
          <span className="font-medium">{s.name}</span> <span className="break-all text-muted-foreground">{s.url}</span>
          <span className="block text-xs text-muted-foreground">{s.tools.length} {s.tools.length === 1 ? 'tool' : 'tools'}, {s.allowed.length} switched on</span>
          {s.lastError && <span className="block text-xs text-destructive">{s.lastError}</span>}
        </span>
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
