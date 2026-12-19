import { ChatPage } from '@/components/chat/chat-page';

export const metadata = { title: 'Threads' };

export default function Page() {
  return <ChatPage mode="threads" />;
}
