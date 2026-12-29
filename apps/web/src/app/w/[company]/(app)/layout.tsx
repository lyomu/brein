import { ShellSwitch } from '@/components/support/shell-switch';
import { SessionGate, SessionProvider } from '@/lib/session';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <SessionGate>
        <ShellSwitch>{children}</ShellSwitch>
      </SessionGate>
    </SessionProvider>
  );
}
