'use client';

import { Avatar, AvatarFallback, AvatarImage } from '@company-brain/design-system';

import { photoUrl } from '@/lib/people';
import { usePresence } from '@/lib/realtime';

/** A person's avatar with their photo when they have one, and their live presence dot. */
export function PersonAvatar({
  membershipId,
  name,
  size,
  photoFileId,
  className,
  presence: showPresence = true,
}: {
  membershipId: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
  photoFileId?: string | null;
  className?: string;
  presence?: boolean;
}) {
  const presence = usePresence(membershipId);
  const src = photoUrl(photoFileId);
  return (
    <Avatar presence={showPresence ? presence : undefined} size={size} className={className}>
      {src && <AvatarImage src={src} alt="" className="object-cover" />}
      <AvatarFallback name={name} />
    </Avatar>
  );
}
