'use client';

import { Button, Icon } from '@company-brain/design-system';

import { AskAiButton } from '@/components/ai/ask-ai-panel';
import { NotificationBell } from '@/components/notifications/notification-bell';

import { AccountMenu } from './account-menu';
import { useMobileChrome } from './mobile-chrome';
import { MobileCreate } from './mobile-create';

/**
 * Slim bar above the content, on the same surface as the sidebar. The
 * workspace menu and account menu live in the sidebar on desktop; on small
 * screens they appear here.
 */
export function TopBar({ onOpenCommand }: { onOpenCommand: () => void }) {
  const { openNav } = useMobileChrome();

  return (
    <header className="flex shrink-0 items-center gap-2 border-b border-border bg-background px-3 pt-safe max-md:min-h-[calc(3.25rem+env(safe-area-inset-top))] md:h-14 md:gap-3 md:px-6">
      <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open navigation" onClick={openNav}>
        <Icon name="menu" size={22} />
      </Button>

      {/* Command centre trigger, styled as a search field */}
      <button
        type="button"
        onClick={onOpenCommand}
        className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm text-muted-foreground transition-colors hover:border-input hover:text-body focus-visible:ring-2 focus-visible:ring-ring md:mx-auto md:max-w-xl"
      >
        <Icon name="search" size={18} />
        <span className="flex-1 truncate text-left"><span className="sm:hidden">Search or ask…</span><span className="max-sm:hidden">Search or ask Company AI…</span></span>
        <kbd className="hidden touch:!hidden rounded border border-border bg-background px-1.5 py-0.5 font-sans text-xs sm:inline">⌘K</kbd>
      </button>

      <div className="flex items-center gap-1">
        <AskAiButton />
        <MobileCreate />
        <NotificationBell />
        <div className="md:hidden">
          <AccountMenu side="bottom" />
        </div>
      </div>
    </header>
  );
}
