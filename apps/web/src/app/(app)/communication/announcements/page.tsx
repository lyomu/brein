import { ChatPage } from '@/components/chat/chat-page';

export const metadata = { title: 'Announcements' };

export default function Page() {
  return <ChatPage mode="announcements" />;
}
