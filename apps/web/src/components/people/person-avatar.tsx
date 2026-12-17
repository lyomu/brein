'use client';

import { Avatar, AvatarFallback } from '@company-brain/design-system';

import { usePresence } from '@/lib/realtime';

/** A person's avatar with their live presence dot. */
export function PersonAvatar({ membershipId, name, size }: { membershipId: string; name: string; size?: 'sm' | 'md' | 'lg' }) {
  const presence = usePresence(membershipId);
  return (
    <Avatar presence={presence} size={size}>
      <AvatarFallback name={name} />
    </Avatar>
  );
}
