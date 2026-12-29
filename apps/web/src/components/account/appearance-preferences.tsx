'use client';

import { Button, Card, CardDescription, CardHeader, Heading, Segmented, useTheme } from '@company-brain/design-system';

import { useNavChoice } from '@/components/shell/nav-choice';
import { navLayouts, useNavLayout } from '@/components/shell/nav-layout';

const themes = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'Match system' },
];

/** How Company Brain looks for you: the navigation design and the colour theme. Saved on this device. */
export function AppearancePreferences() {
  const { layout, setLayout } = useNavLayout();
  const { theme = 'system', setTheme } = useTheme();
  const { openCustomise } = useNavChoice();
  return (
    <Card>
      <CardHeader>
        <Heading size="section">Appearance</Heading>
        <CardDescription>Navigation design and theme are saved on this device. The areas you show are saved to your account.</CardDescription>
      </CardHeader>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-foreground">Navigation</p>
            <p className="text-sm text-muted-foreground">
              {layout === 'rail' ? 'An icon rail, with the area you are in listed beside it.' : 'One sidebar with every area, each opening to its pages.'}
            </p>
          </div>
          <Segmented label="Navigation" value={layout} options={navLayouts} onChange={setLayout} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-foreground">Areas in the menu</p>
            <p className="text-sm text-muted-foreground">Show, hide and reorder the areas. This company only, on every device.</p>
          </div>
          <Button variant="secondary" onClick={openCustomise}>Customise…</Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-foreground">Theme</p>
            <p className="text-sm text-muted-foreground">Match system follows your device’s light or dark setting.</p>
          </div>
          <Segmented label="Theme" value={theme} options={themes} onChange={setTheme} />
        </div>
      </div>
    </Card>
  );
}
