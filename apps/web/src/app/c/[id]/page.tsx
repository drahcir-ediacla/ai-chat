import { Suspense } from "react";
import { ChatView } from "@/components/chat-view";

export default function ConversationPage({ params }: PageProps<"/c/[id]">) {
  // With cacheComponents on, reading params must happen inside a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <Conversation params={params} />
    </Suspense>
  );
}

async function Conversation({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ChatView conversationId={id} />;
}
