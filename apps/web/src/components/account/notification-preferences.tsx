'use client';

import { Card, CardDescription, CardHeader, Switch, toast } from '@company-brain/design-system';

import { client, errorMessage, unwrap, type NotificationPreference } from '@/lib/api';
import { sampleNotificationPreferences } from '@/lib/sample-data';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

/** Account → Preferences: per notification type, whether it shows in the app and whether it's emailed. */
export function NotificationPreferences() {
  const me = useMe();
  const prefs = useData(
    'notification-preferences',
    () => unwrap(client.GET('/api/v1/notification-preferences')),
    sampleNotificationPreferences,
  );

  async function update(p: NotificationPreference, change: Partial<Pick<NotificationPreference, 'inApp' | 'email'>>) {
    const next = { inApp: change.inApp ?? p.inApp, email: change.email ?? p.email };
    try {
      await unwrap(client.PUT('/api/v1/notification-preferences/{type}', { params: { path: { type: p.type } }, body: next }));
      void prefs.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <Card padding="none">
      <CardHeader className="px-5 pt-5">
        <h2 className="font-display text-sm font-semibold text-foreground">Notifications</h2>
        <CardDescription>For {me.tenant.name}. You’re never notified about things you did yourself.</CardDescription>
      </CardHeader>
      {prefs.error && (
        <p role="alert" className="px-5 text-sm text-destructive">
          {prefs.error}
        </p>
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            <th scope="col" className="px-5 py-2 text-left font-medium">
              Notify me about
            </th>
            <th scope="col" className="w-20 px-2 py-2 text-center font-medium">
              In app
            </th>
            <th scope="col" className="w-20 px-5 py-2 text-center font-medium">
              Email
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {(prefs.data ?? []).map((p) => (
            <tr key={p.type}>
              <th scope="row" className="px-5 py-3 text-left font-normal">
                <span className="block font-medium text-foreground">{p.label}</span>
                <span className="block text-xs text-muted-foreground">{p.description}</span>
              </th>
              <td className="px-2 py-3 text-center">
                <Switch
                  checked={p.inApp}
                  aria-label={`${p.label} in the app`}
                  onCheckedChange={(v) => void update(p, { inApp: v })}
                />
              </td>
              <td className="px-5 py-3 text-center">
                <Switch checked={p.email} aria-label={`${p.label} by email`} onCheckedChange={(v) => void update(p, { email: v })} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
