import { ChatPage } from '@/components/chat/chat-page';

export const metadata = { title: 'Direct messages' };

export default function Page() {
  return <ChatPage mode="dms" />;
}
