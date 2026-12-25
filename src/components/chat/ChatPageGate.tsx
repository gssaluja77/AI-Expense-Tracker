"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { ChatView } from "@/components/chat/ChatView";
import { RouteLoadingCircle } from "@/components/layout/RouteLoadingCircle";

/** Server renders whose chat was already shown once in this tab. */
const usedRenders = new Set<string>();

/**
 * The browser keeps visited pages for a while (staleTimes in next.config.ts).
 * That is wrong for chat: a kept page would reopen with an old message list
 * and write new messages over the saved ones. So each server render of the
 * chat page is used once; coming back to a kept one loads a fresh one first.
 */
export function ChatPageGate({ renderId, ...props }: { renderId: string } & ComponentProps<typeof ChatView>) {
  const router = useRouter();
  const [firstId] = useState(renderId);
  const [wasUsed] = useState(() => usedRenders.has(renderId));
  const waiting = wasUsed && renderId === firstId;

  useEffect(() => {
    if (waiting) router.refresh();
    else usedRenders.add(renderId);
  }, [waiting, renderId, router]);

  // No `key`: a refresh while chatting must not reset the open conversation.
  return waiting ? <RouteLoadingCircle /> : <ChatView {...props} />;
}
