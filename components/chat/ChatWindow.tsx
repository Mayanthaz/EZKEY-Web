"use client";

import { ArrowLeft, Check, CheckCheck, Loader2, MessageSquare, Search, Send } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ChatAvatar, type AvatarStatus } from "@/components/ui/chat-avatar";
import { createClient } from "@/lib/supabase/client";
import { hasEnvVars, timeAgo } from "@/lib/utils";

interface ProfileSummary {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
}

interface ConversationRow {
  id: string;
  listing_id: string | null;
  buyer_id: string;
  seller_id: string;
  created_at: string;
  updated_at: string;
  buyer: ProfileSummary | ProfileSummary[] | null;
  seller: ProfileSummary | ProfileSummary[] | null;
  listing:
    | { id: string; title: string; slug: string }
    | Array<{ id: string; title: string; slug: string }>
    | null;
}

interface Conversation {
  id: string;
  buyerId: string;
  sellerId: string;
  otherUserId: string;
  otherUserName: string;
  otherUserAvatar: string;
  otherUserRole: "Seller" | "Buyer";
  listingId: string | null;
  listingTitle: string | null;
  listingSlug: string | null;
  lastMessage: string;
  lastMessageAt: string;
  unreadCount: number;
}

interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  message_type: "text" | "image" | "system";
  is_read: boolean;
  status: "sent" | "delivered" | "read" | "deleted";
  created_at: string;
}

const CONVERSATION_SELECT = `
  id, listing_id, buyer_id, seller_id, created_at, updated_at,
  buyer:profiles!buyer_id(id, username, display_name, avatar_url),
  seller:profiles!seller_id(id, username, display_name, avatar_url),
  listing:listings(id, title, slug)
`;

function unwrapSingle<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? val[0] ?? null : val;
}

function formatMessageTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function mapConversation(
  row: ConversationRow,
  currentUserId: string,
  lastMsg?: ChatMessage,
  unreadCount = 0,
): Conversation {
  const isCurrentBuyer = row.buyer_id === currentUserId;
  const buyer = unwrapSingle(row.buyer);
  const seller = unwrapSingle(row.seller);
  const listing = unwrapSingle(row.listing);
  const other = isCurrentBuyer ? seller : buyer;

  return {
    id: row.id,
    buyerId: row.buyer_id,
    sellerId: row.seller_id,
    otherUserId: isCurrentBuyer ? row.seller_id : row.buyer_id,
    otherUserName: other?.display_name || other?.username || (isCurrentBuyer ? "Seller" : "Buyer"),
    otherUserAvatar: other?.avatar_url || "",
    otherUserRole: isCurrentBuyer ? "Seller" : "Buyer",
    listingId: row.listing_id,
    listingTitle: listing?.title ?? null,
    listingSlug: listing?.slug ?? null,
    lastMessage: lastMsg?.content ?? (listing?.title ? `Inquiry: ${listing.title}` : "No messages yet"),
    lastMessageAt: lastMsg?.created_at ?? row.updated_at ?? row.created_at,
    unreadCount,
  };
}

export default function ChatWindow({
  height = "calc(100vh - 280px)",
  showHeader = true,
}: {
  height?: string;
  showHeader?: boolean;
}) {
  const searchParams = useSearchParams();
  const paramConversationId = searchParams.get("conversationId");
  const paramSellerId = searchParams.get("sellerId");
  const paramListingId = searchParams.get("listingId");

  const supabase = useMemo(() => (hasEnvVars ? createClient() : null), []);

  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [currentUserProfile, setCurrentUserProfile] = useState<ProfileSummary | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messagesByChat, setMessagesByChat] = useState<Record<string, ChatMessage[]>>({});
  const [selectedChat, setSelectedChat] = useState<string | null>(null);
  const [onlineUsers, setOnlineUsers] = useState<Set<string>>(new Set());

  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [newMessage, setNewMessage] = useState("");
  const [query, setQuery] = useState("");

  const selectedChatRef = useRef<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const handledQueryRef = useRef<string>("");

  useEffect(() => {
    selectedChatRef.current = selectedChat;
  }, [selectedChat]);

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    });
  }, []);

  const markConversationRead = useCallback(
    async (conversationId: string, userId: string) => {
      if (!supabase) return;
      const { error } = await supabase
        .from("messages")
        .update({ is_read: true, status: "read" })
        .eq("conversation_id", conversationId)
        .eq("receiver_id", userId)
        .eq("is_read", false);

      if (!error) {
        setConversations((prev) =>
          prev.map((c) => (c.id === conversationId ? { ...c, unreadCount: 0 } : c)),
        );
        setMessagesByChat((prev) => ({
          ...prev,
          [conversationId]: (prev[conversationId] ?? []).map((m) =>
            m.receiver_id === userId ? { ...m, is_read: true, status: "read" } : m,
          ),
        }));
      }
    },
    [supabase],
  );

  const loadMessagesForChat = useCallback(
    async (conversationId: string, userId: string) => {
      if (!supabase) return;
      setIsLoadingMessages(true);
      const { data, error } = await supabase
        .from("messages")
        .select("id, conversation_id, sender_id, receiver_id, content, message_type, is_read, status, created_at")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: true });

      setIsLoadingMessages(false);

      if (error) {
        toast.error("Failed to load messages", { description: error.message });
        return;
      }

      const loaded = (data ?? []) as ChatMessage[];
      setMessagesByChat((prev) => ({ ...prev, [conversationId]: loaded }));
      scrollToBottom();

      if (loaded.some((m) => m.receiver_id === userId && !m.is_read)) {
        void markConversationRead(conversationId, userId);
      }
    },
    [markConversationRead, scrollToBottom, supabase],
  );

  // Initial load: current user, profile, conversations, latest message summaries
  useEffect(() => {
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;

    async function init() {
      if (!supabase) return;
      setIsLoading(true);

      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (cancelled) return;
      if (authError || !user) {
        setIsLoading(false);
        return;
      }

      setCurrentUserId(user.id);

      const [{ data: profileData }, { data: convData, error: convError }] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, username, display_name, avatar_url")
          .eq("id", user.id)
          .maybeSingle(),
        supabase
          .from("conversations")
          .select(CONVERSATION_SELECT)
          .order("updated_at", { ascending: false }),
      ]);

      if (cancelled) return;
      if (profileData) {
        setCurrentUserProfile(profileData as ProfileSummary);
      }

      if (convError) {
        toast.error("Could not load conversations", { description: convError.message });
        setIsLoading(false);
        return;
      }

      const convRows = (convData ?? []) as unknown as ConversationRow[];
      const convIds = convRows.map((c) => c.id);

      const latestByConv = new Map<string, ChatMessage>();
      const unreadByConv = new Map<string, number>();

      if (convIds.length > 0) {
        const { data: msgData } = await supabase
          .from("messages")
          .select("id, conversation_id, sender_id, receiver_id, content, message_type, is_read, status, created_at")
          .in("conversation_id", convIds)
          .order("created_at", { ascending: false });

        if (!cancelled && msgData) {
          for (const row of msgData as ChatMessage[]) {
            if (!latestByConv.has(row.conversation_id)) {
              latestByConv.set(row.conversation_id, row);
            }
            if (row.receiver_id === user.id && !row.is_read) {
              unreadByConv.set(row.conversation_id, (unreadByConv.get(row.conversation_id) ?? 0) + 1);
            }
          }
        }
      }

      if (cancelled) return;

      const mapped = convRows
        .map((row) =>
          mapConversation(row, user.id, latestByConv.get(row.id), unreadByConv.get(row.id) ?? 0),
        )
        .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());

      setConversations(mapped);
      setIsLoading(false);
    }

    void init();

    return () => {
      cancelled = true;
    };
  }, [supabase]);

  // Handle deep-link query params (?conversationId= or ?sellerId=&listingId=)
  useEffect(() => {
    if (!supabase || !currentUserId || isLoading) return;

    const queryKey = `${paramConversationId ?? ""}|${paramSellerId ?? ""}|${paramListingId ?? ""}`;
    if (!queryKey.replace(/\|/g, "") || handledQueryRef.current === queryKey) return;
    handledQueryRef.current = queryKey;

    async function openFromParams() {
      if (!supabase || !currentUserId) return;

      if (paramConversationId) {
        const match = conversations.find((c) => c.id === paramConversationId);
        if (match) {
          setSelectedChat(match.id);
          void loadMessagesForChat(match.id, currentUserId);
        }
        return;
      }

      if (paramSellerId) {
        if (paramSellerId === currentUserId) {
          toast.info("You cannot start a conversation with yourself");
          return;
        }

        const existing = conversations.find(
          (c) =>
            c.buyerId === currentUserId &&
            c.sellerId === paramSellerId &&
            (!paramListingId || c.listingId === paramListingId),
        );

        if (existing) {
          setSelectedChat(existing.id);
          void loadMessagesForChat(existing.id, currentUserId);
          return;
        }

        const { data: created, error } = await supabase
          .from("conversations")
          .insert({
            buyer_id: currentUserId,
            seller_id: paramSellerId,
            listing_id: paramListingId || null,
          })
          .select(CONVERSATION_SELECT)
          .single();

        if (error || !created) {
          toast.error("Could not start conversation", {
            description: error?.message ?? "Please try again.",
          });
          return;
        }

        const newConv = mapConversation(created as unknown as ConversationRow, currentUserId);
        setConversations((prev) => [newConv, ...prev.filter((c) => c.id !== newConv.id)]);
        setSelectedChat(newConv.id);
        setMessagesByChat((prev) => ({ ...prev, [newConv.id]: [] }));
      }
    }

    void openFromParams();
  }, [
    conversations,
    currentUserId,
    isLoading,
    loadMessagesForChat,
    paramConversationId,
    paramListingId,
    paramSellerId,
    supabase,
  ]);

  // Realtime subscriptions: new messages, read receipts, new conversations, presence
  useEffect(() => {
    if (!supabase || !currentUserId) return;

    const channel = supabase
      .channel(`ezkey-chat:${currentUserId}`, {
        config: { presence: { key: currentUserId } },
      })
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        async (payload) => {
          const msg = payload.new as ChatMessage;
          if (msg.sender_id !== currentUserId && msg.receiver_id !== currentUserId) return;

          const isForOpenChat = selectedChatRef.current === msg.conversation_id;

          setMessagesByChat((prev) => {
            const existing = prev[msg.conversation_id] ?? [];
            if (existing.some((m) => m.id === msg.id)) return prev;
            return { ...prev, [msg.conversation_id]: [...existing, msg] };
          });

          if (isForOpenChat) {
            scrollToBottom();
            if (msg.receiver_id === currentUserId && !msg.is_read) {
              void markConversationRead(msg.conversation_id, currentUserId);
            }
          }

          setConversations((prev) => {
            const idx = prev.findIndex((c) => c.id === msg.conversation_id);
            if (idx === -1) return prev;
            const target = prev[idx];
            const updated: Conversation = {
              ...target,
              lastMessage: msg.content,
              lastMessageAt: msg.created_at,
              unreadCount:
                !isForOpenChat && msg.receiver_id === currentUserId
                  ? target.unreadCount + 1
                  : target.unreadCount,
            };
            const rest = prev.filter((c) => c.id !== msg.conversation_id);
            return [updated, ...rest];
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "messages" },
        (payload) => {
          const updated = payload.new as ChatMessage;
          if (updated.sender_id !== currentUserId && updated.receiver_id !== currentUserId) return;

          setMessagesByChat((prev) => {
            const list = prev[updated.conversation_id];
            if (!list) return prev;
            return {
              ...prev,
              [updated.conversation_id]: list.map((m) => (m.id === updated.id ? updated : m)),
            };
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "conversations" },
        async (payload) => {
          const conv = payload.new as { id: string; buyer_id: string; seller_id: string };
          if (conv.buyer_id !== currentUserId && conv.seller_id !== currentUserId) return;

          const { data } = await supabase
            .from("conversations")
            .select(CONVERSATION_SELECT)
            .eq("id", conv.id)
            .maybeSingle();

          if (!data) return;
          const mapped = mapConversation(data as unknown as ConversationRow, currentUserId);
          setConversations((prev) =>
            prev.some((c) => c.id === mapped.id) ? prev : [mapped, ...prev],
          );
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentUserId, markConversationRead, scrollToBottom, supabase]);

  // Presence: every chat user joins ONE shared channel, so they can see each other.
  // (Presence is per channel; tracking on a per-user channel means nobody else ever sees you.)
  useEffect(() => {
    if (!supabase || !currentUserId) return;

    const presence = supabase.channel("ezkey-chat-presence", {
      config: { presence: { key: currentUserId } },
    });

    const syncOnline = () => {
      setOnlineUsers(new Set(Object.keys(presence.presenceState())));
    };

    presence
      .on("presence", { event: "sync" }, syncOnline)
      .on("presence", { event: "join" }, syncOnline)
      .on("presence", { event: "leave" }, syncOnline)
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await presence.track({ user_id: currentUserId, online_at: new Date().toISOString() });
        }
      });

    // Re-announce when the tab becomes visible again (browsers may drop the socket in background tabs).
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void presence.track({ user_id: currentUserId, online_at: new Date().toISOString() });
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void presence.untrack();
      void supabase.removeChannel(presence);
    };
  }, [currentUserId, supabase]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === selectedChat) ?? null,
    [conversations, selectedChat],
  );
  const activeMessages = selectedChat ? messagesByChat[selectedChat] ?? [] : [];

  const filteredConversations = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.otherUserName.toLowerCase().includes(q) ||
        c.lastMessage.toLowerCase().includes(q) ||
        (c.listingTitle?.toLowerCase().includes(q) ?? false),
    );
  }, [conversations, query]);

  const handleSelectChat = (id: string) => {
    setSelectedChat(id);
    if (currentUserId) {
      void loadMessagesForChat(id, currentUserId);
    }
  };

  const handleSend = async () => {
    const content = newMessage.trim();
    if (!content || !selectedChat || !activeConversation || !currentUserId || !supabase || isSending) {
      return;
    }

    setIsSending(true);
    setNewMessage("");

    const { data, error } = await supabase
      .from("messages")
      .insert({
        conversation_id: selectedChat,
        sender_id: currentUserId,
        receiver_id: activeConversation.otherUserId,
        content,
        message_type: "text",
        status: "sent",
      })
      .select("id, conversation_id, sender_id, receiver_id, content, message_type, is_read, status, created_at")
      .single();

    setIsSending(false);

    if (error || !data) {
      setNewMessage(content);
      toast.error("Failed to send message", {
        description: error?.message ?? "Please try again.",
      });
      return;
    }

    const inserted = data as ChatMessage;
    setMessagesByChat((prev) => {
      const existing = prev[selectedChat] ?? [];
      if (existing.some((m) => m.id === inserted.id)) return prev;
      return { ...prev, [selectedChat]: [...existing, inserted] };
    });

    setConversations((prev) => {
      const rest = prev.filter((c) => c.id !== selectedChat);
      return [
        {
          ...activeConversation,
          lastMessage: inserted.content,
          lastMessageAt: inserted.created_at,
        },
        ...rest,
      ];
    });
    scrollToBottom();
  };

  const getUserStatus = (userId: string): AvatarStatus =>
    onlineUsers.has(userId) ? "online" : "offline";

  const currentUserDisplayName =
    currentUserProfile?.display_name || currentUserProfile?.username || "You";

  return (
    <div className="space-y-6">
      {showHeader && (
        <div>
          <h1 className="font-display text-2xl font-bold">Messages</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Chat with buyers and sellers in real time
          </p>
        </div>
      )}

      <div className="glass-card overflow-hidden" style={{ height }}>
        <div className="flex h-full">
          {/* Conversation List */}
          <div
            className={`${
              selectedChat ? "hidden md:flex" : "flex"
            } w-full md:w-80 border-r border-cyber-border shrink-0 flex-col`}
          >
            <div className="p-3 border-b border-cyber-border">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Search conversations..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="input-neon !pl-9 !py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar">
              {isLoading ? (
                <div className="flex items-center justify-center py-12 text-muted-foreground gap-2 text-xs">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading conversations...
                </div>
              ) : (
                <>
                  {filteredConversations.map((conv) => (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => handleSelectChat(conv.id)}
                      className={`w-full text-left p-4 border-b border-cyber-border/50 transition-all flex items-start gap-3 ${
                        selectedChat === conv.id ? "bg-neon-purple/5" : "hover:bg-white/[0.02]"
                      }`}
                    >
                      <ChatAvatar
                        src={conv.otherUserAvatar}
                        name={conv.otherUserName}
                        status={getUserStatus(conv.otherUserId)}
                        unread={conv.unreadCount > 0}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <span
                            className={`text-sm truncate ${
                              conv.unreadCount > 0
                                ? "font-semibold text-foreground"
                                : "font-medium text-foreground/90"
                            }`}
                          >
                            {conv.otherUserName}
                          </span>
                          <span className="text-[10px] text-muted-foreground shrink-0">
                            {timeAgo(conv.lastMessageAt)}
                          </span>
                        </div>
                        {conv.listingTitle && (
                          <p className="text-[11px] text-neon-blue/90 truncate mb-0.5">
                            {conv.listingTitle}
                          </p>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <p
                            className={`text-xs truncate ${
                              conv.unreadCount > 0 ? "text-foreground/80" : "text-muted-foreground"
                            }`}
                          >
                            {conv.lastMessage}
                          </p>
                          {conv.unreadCount > 0 && (
                            <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-neon-purple text-white shrink-0">
                              {conv.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  ))}

                  {filteredConversations.length === 0 && (
                    <div className="p-6 text-center space-y-2">
                      <p className="text-xs text-muted-foreground">
                        {conversations.length === 0
                          ? "No conversations yet."
                          : "No conversations match your search."}
                      </p>
                      {conversations.length === 0 && (
                        <Link
                          href="/marketplace"
                          className="inline-block text-xs text-neon-blue hover:underline"
                        >
                          Browse marketplace to message a seller
                        </Link>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Chat Area */}
          <div className={`${selectedChat ? "flex" : "hidden md:flex"} flex-1 flex-col min-w-0`}>
            {activeConversation ? (
              <>
                <div className="p-4 border-b border-cyber-border flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedChat(null)}
                      className="md:hidden p-1.5 -ml-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-white/5"
                      aria-label="Back to conversations"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <ChatAvatar
                      src={activeConversation.otherUserAvatar}
                      name={activeConversation.otherUserName}
                      status={getUserStatus(activeConversation.otherUserId)}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold truncate">
                          {activeConversation.otherUserName}
                        </p>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-muted-foreground">
                          {activeConversation.otherUserRole}
                        </span>
                      </div>
                      <p
                        className={`text-xs ${
                          getUserStatus(activeConversation.otherUserId) === "online"
                            ? "text-neon-green"
                            : "text-muted-foreground"
                        }`}
                      >
                        {getUserStatus(activeConversation.otherUserId) === "online"
                          ? "Online"
                          : "Offline"}
                      </p>
                    </div>
                  </div>

                  {activeConversation.listingSlug && activeConversation.listingTitle && (
                    <Link
                      href={`/marketplace/${activeConversation.listingSlug}`}
                      className="hidden sm:inline-flex items-center text-xs text-neon-blue hover:underline truncate max-w-[220px]"
                    >
                      {activeConversation.listingTitle}
                    </Link>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
                  {isLoadingMessages ? (
                    <div className="flex items-center justify-center h-full text-muted-foreground gap-2 text-xs">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Loading messages...
                    </div>
                  ) : activeMessages.length === 0 ? (
                    <div className="flex items-center justify-center h-full text-center text-xs text-muted-foreground">
                      Send a message below to start the conversation.
                    </div>
                  ) : (
                    activeMessages.map((msg) => {
                      const isMine = msg.sender_id === currentUserId;
                      return (
                        <div
                          key={msg.id}
                          className={`flex items-end gap-2 ${isMine ? "justify-end" : "justify-start"}`}
                        >
                          {!isMine && (
                            <ChatAvatar
                              src={activeConversation.otherUserAvatar}
                              name={activeConversation.otherUserName}
                              size="sm"
                            />
                          )}
                          <div
                            className={`max-w-[75%] px-4 py-2.5 rounded-2xl text-sm break-words ${
                              isMine
                                ? "bg-neon-purple/20 text-foreground rounded-br-md"
                                : "bg-cyber-surface border border-cyber-border rounded-bl-md"
                            }`}
                          >
                            <p className="whitespace-pre-wrap">{msg.content}</p>
                            <div className="flex items-center justify-end gap-1 text-[10px] text-muted-foreground mt-1">
                              <span>{formatMessageTime(msg.created_at)}</span>
                              {isMine &&
                                (msg.is_read ? (
                                  <CheckCheck className="w-3 h-3 text-neon-blue" />
                                ) : (
                                  <Check className="w-3 h-3" />
                                ))}
                            </div>
                          </div>
                          {isMine && (
                            <ChatAvatar
                              src={currentUserProfile?.avatar_url ?? undefined}
                              name={currentUserDisplayName}
                              size="sm"
                            />
                          )}
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                <div className="p-4 border-t border-cyber-border">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      placeholder="Type a message..."
                      className="input-neon flex-1"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void handleSend();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn-neon !px-4"
                      onClick={() => void handleSend()}
                      disabled={!newMessage.trim() || isSending}
                      aria-label="Send message"
                    >
                      <span className="relative z-10">
                        {isSending ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                      </span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-center p-6">
                <div>
                  <MessageSquare className="w-12 h-12 text-cyber-border mx-auto mb-3" />
                  <p className="text-sm text-muted-foreground">
                    {conversations.length === 0
                      ? "Your messages will appear here"
                      : "Select a conversation to start chatting"}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
