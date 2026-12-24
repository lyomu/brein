'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  PasswordInput,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from '@company-brain/design-system';

import { AuthCard, FormError } from '@/components/auth/auth-card';
import { CodeForm } from '@/components/auth/code-form';
import { MfaEnrol } from '@/components/auth/mfa-enrol';
import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { OperationsPanel } from '@/components/platform/operations-panel';
import { client, errorMessage, unwrap, type PlatformTenant } from '@/lib/api';

type Step = 'loading' | 'password' | 'mfa' | 'enrol' | 'console';

const asError = (e: unknown) => new Error(errorMessage(e));

/**
 * The operator console on admin.<domain>. Separate accounts from tenants, MFA always required,
 * and only tenant lifecycle: platform admins can't open a workspace's content.
 */
export function PlatformConsole() {
  const [step, setStep] = useState<Step>('loading');

  useEffect(() => {
    unwrap(client.GET('/api/v1/platform/auth/me'))
      .then(() => setStep('console'))
      .catch(() => setStep('password'));
  }, []);

  if (step === 'loading') return <AuthCard title="Platform admin">Loading…</AuthCard>;
  if (step === 'password') return <PasswordStep onNext={setStep} />;
  if (step === 'mfa') {
    return (
      <AuthCard title="Two-step verification" description="Enter the code from your authenticator app.">
        <CodeForm
          onSubmit={async (code) => {
            await unwrap(client.POST('/api/v1/platform/auth/mfa/verify', { body: { code } })).catch((e) => Promise.reject(asError(e)));
            setStep('console');
          }}
        />
      </AuthCard>
    );
  }
  if (step === 'enrol') {
    return (
      <AuthCard title="Set up two-step verification" description="Platform admins must use an authenticator app.">
        <MfaEnrol
          start={() => unwrap(client.POST('/api/v1/platform/auth/mfa/setup'))}
          confirm={async (code) => {
            await unwrap(client.POST('/api/v1/platform/auth/mfa/enable', { body: { code } })).catch((e) => Promise.reject(asError(e)));
            setStep('console');
          }}
        />
      </AuthCard>
    );
  }
  return <Tenants onSignOut={() => setStep('password')} />;
}

function PasswordStep({ onNext }: { onNext: (s: Step) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <AuthCard title="Platform admin" description="For Company Brain operators only.">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const r = await unwrap(client.POST('/api/v1/platform/auth/login', { body: { email, password } }));
            onNext(r.next === 'done' ? 'console' : r.next);
          } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
          }
        }}
      >
        <Field id="email" label="Email">
          <Input id="email" type="email" required autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field id="password" label="Password">
          <PasswordInput id="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <FormError message={error} />
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Continue'}
        </Button>
      </form>
    </AuthCard>
  );
}

function Tenants({ onSignOut }: { onSignOut: () => void }) {
  const [tenants, setTenants] = useState<PlatformTenant[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setTenants(await unwrap(client.GET('/api/v1/platform/tenants')));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function setStatus(t: PlatformTenant, action: 'suspend' | 'reactivate') {
    try {
      const path = { params: { path: { id: t.id } } };
      await unwrap(
        action === 'suspend'
          ? client.POST('/api/v1/platform/tenants/{id}/suspend', path)
          : client.POST('/api/v1/platform/tenants/{id}/reactivate', path),
      );
      toast(action === 'suspend' ? `${t.name} is suspended. Its members can’t sign in.` : `${t.name} is active again.`);
      void load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title="Workspaces"
        description="Every customer workspace. You can create, suspend and reactivate them; you can’t open their content."
        actions={
          <>
            <Button
              variant="ghost"
              onClick={async () => {
                await unwrap(client.POST('/api/v1/platform/auth/logout')).catch(() => undefined);
                onSignOut();
              }}
            >
              Sign out
            </Button>
            <Button onClick={() => setCreating(true)}>New workspace</Button>
          </>
        }
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Card padding="none">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Workspace</TableHead>
              <TableHead>Address</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead>Members</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(tenants ?? []).map((t) => (
              <TableRow key={t.id}>
                <TableCell className="font-medium text-foreground">{t.name}</TableCell>
                <TableCell>{t.url.replace(/^https?:\/\//, '')}</TableCell>
                <TableCell className="capitalize">{t.plan}</TableCell>
                <TableCell>{t.members}</TableCell>
                <TableCell>
                  <Badge variant={t.status === 'active' ? 'success' : 'warning'} dot>
                    {t.status === 'active' ? 'Active' : 'Suspended'}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  {t.status === 'active' ? (
                    <Button variant="ghost" size="sm" onClick={() => void setStatus(t, 'suspend')}>
                      Suspend
                    </Button>
                  ) : (
                    <Button variant="ghost" size="sm" onClick={() => void setStatus(t, 'reactivate')}>
                      Reactivate
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <OperationsPanel />
      <CreateTenantDialog open={creating} onOpenChange={setCreating} onCreated={load} />
    </PageContainer>
  );
}

function CreateTenantDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: () => void }) {
  const [form, setForm] = useState({ name: '', subdomain: '', ownerEmail: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function close(o: boolean) {
    onOpenChange(o);
    if (!o) {
      setForm({ name: '', subdomain: '', ownerEmail: '' });
      setError(null);
      setLink(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>New workspace</DialogTitle>
          <DialogDescription>The owner gets an email invitation to set up their account.</DialogDescription>
        </DialogHeader>
        {link ? (
          <div className="space-y-3">
            <p className="text-sm text-body">Workspace created. The email didn’t send, so share the owner’s invitation link:</p>
            <Input readOnly value={link} aria-label="Owner invitation link" onFocus={(e) => e.currentTarget.select()} />
            <DialogFooter>
              <Button onClick={() => close(false)}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              try {
                const r = await unwrap(client.POST('/api/v1/platform/tenants', { body: { ...form, plan: null } }));
                onCreated();
                if (r.mailed) {
                  toast.success(`${form.name} created. Invitation sent to ${form.ownerEmail}.`);
                  close(false);
                } else setLink(r.ownerInviteLink);
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Field id="t-name" label="Company name">
              <Input id="t-name" required autoFocus value={form.name} onChange={set('name')} />
            </Field>
            <Field id="t-sub" label="Address (subdomain)">
              <Input id="t-sub" required minLength={2} maxLength={40} value={form.subdomain} onChange={set('subdomain')} />
            </Field>
            <Field id="t-owner" label="Owner’s email">
              <Input id="t-owner" type="email" required value={form.ownerEmail} onChange={set('ownerEmail')} />
            </Field>
            <FormError message={error} />
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Creating…' : 'Create'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
