"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BellRing,
  CheckCheck,
  Flag,
  MessageSquare,
  Package,
  Scale,
  Star,
  Wallet,
  Info,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

type Notification = {
  id: string;
  type: "order" | "payment" | "escrow" | "review" | "message" | "system" | "payout";
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
  metadata?: { count?: number } | null;
};

const ICONS: Record<Notification["type"], LucideIcon> = {
  order: Package,
  payment: Wallet,
  escrow: Scale,
  review: Star,
  message: MessageSquare,
  system: Info,
  payout: Wallet,
};

function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/**
 * Navbar bell: newest notifications (orders, payments, disputes, payouts, reviews,
 * reports and chat messages) with an unread badge. Updates live through Supabase
 * Realtime and also refreshes when the tab regains focus.
 */
export default function NotificationBell({ userId, buttonClassName, iconClassName }: {
  userId: string;
  buttonClassName: string;
  iconClassName: string;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("my_notifications", { p_limit: 20 });
    if (error || !data) {
      setLoaded(true);
      return;
    }
    setRows((data.rows as Notification[]) ?? []);
    setUnread(Number(data.unread ?? 0));
    setLoaded(true);
  }, [supabase]);

  useEffect(() => {
    load();
    const channel = supabase
      .channel(`notifications:${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const n = payload.new as Notification;
            const onChat = n.type === "message" && window.location.pathname.startsWith("/chat");
            if (!onChat) toast(n.title, { description: n.body ?? undefined });
          }
          load();
        },
      )
      .subscribe();
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(load, 60_000);
    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener("focus", onFocus);
      window.clearInterval(timer);
    };
  }, [supabase, userId, load]);

  const markRead = async (ids: string[] | null) => {
    setRows((prev) => prev.map((n) => (ids === null || ids.includes(n.id) ? { ...n, is_read: true } : n)));
    setUnread((u) => (ids === null ? 0 : Math.max(0, u - ids.length)));
    await supabase.rpc("mark_notifications_read", { p_ids: ids });
  };

  const open = (n: Notification) => {
    if (!n.is_read) markRead([n.id]);
    if (n.link) router.push(n.link);
  };

  return (
    <DropdownMenu onOpenChange={(o) => o && load()}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
          className={buttonClassName}
        >
          <BellRing className={iconClassName} strokeWidth={1.75} />
          {unread > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-[10px] font-bold leading-[18px] text-center text-white ring-2 ring-cyber-dark">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-[360px] max-w-[calc(100vw-1.5rem)] p-0 bg-cyber-card/95 backdrop-blur-2xl border-white/[0.08] mt-1"
      >
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
          <span className="text-sm font-semibold">Notifications</span>
          {unread > 0 && (
            <button
              type="button"
              onClick={() => markRead(null)}
              className="flex items-center gap-1 text-xs text-neon-purple hover:text-neon-blue"
            >
              <CheckCheck className="h-3.5 w-3.5" /> Mark all read
            </button>
          )}
        </div>
        <div className="max-h-[420px] overflow-y-auto">
          {!loaded ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">Loading…</p>
          ) : rows.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">You&apos;re all caught up.</p>
          ) : (
            rows.map((n) => {
              const Icon = n.title.toLowerCase().includes("report") ? Flag : ICONS[n.type] ?? Info;
              const count = n.type === "message" ? Number(n.metadata?.count ?? 1) : 1;
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => open(n)}
                  className={cn(
                    "flex w-full gap-3 border-b border-white/[0.04] px-4 py-3 text-left transition-colors hover:bg-white/[0.04]",
                    !n.is_read && "bg-neon-purple/[0.06]",
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                      n.is_read ? "bg-white/[0.04] text-muted-foreground" : "bg-neon-purple/15 text-neon-purple",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className={cn("text-sm", !n.is_read && "font-semibold")}>
                        {n.title}
                        {count > 1 && <span className="ml-1 text-xs text-muted-foreground">({count})</span>}
                      </span>
                      {!n.is_read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-neon-purple" />}
                    </span>
                    {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{n.body}</span>}
                    <span className="mt-1 block text-[11px] text-muted-foreground/70">{ago(n.created_at)}</span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
