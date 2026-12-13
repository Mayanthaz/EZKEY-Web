import { Suspense } from "react";
import ChatWindow from "@/components/chat/ChatWindow";

export default function BuyerMessagesPage() {
  return (
    <Suspense
      fallback={
        <div
          className="rounded-xl border border-cyber-border bg-cyber-card animate-pulse"
          style={{ height: "calc(100vh - 280px)" }}
        />
      }
    >
      <ChatWindow />
    </Suspense>
  );
}
