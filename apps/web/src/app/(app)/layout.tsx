import { AppShell } from '@/components/shell/app-shell';
import { RealtimeProvider } from '@/lib/realtime';
import { SessionGate, SessionProvider } from '@/lib/session';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <SessionGate>
        <RealtimeProvider>
          <AppShell>{children}</AppShell>
        </RealtimeProvider>
      </SessionGate>
    </SessionProvider>
  );
}
