"use client";

import Link from "next/link";
import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  ShoppingBag,
  ShoppingCart,
  MessageSquare,
  BellRing,
  Menu,
  X,
  Gamepad2,
  LogOut,
  LayoutDashboard,
  ChevronDown,
  Zap,
  Settings,
  MessagesSquare,
} from "lucide-react";
import { NAV_LINKS } from "@/lib/constants";
import { createClient } from "@/lib/supabase/client";
import { hasEnvVars } from "@/lib/utils";
import { useSellerAccess } from "@/lib/use-seller-access";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";


// Shared look for the navbar's cart / messages / notifications buttons.
const NAV_ICON_BUTTON =
  "group relative flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground " +
  "transition-all duration-200 hover:bg-white/[0.07] hover:text-foreground " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-purple/50 " +
  "active:scale-95";
const NAV_ICON =
  "h-[21px] w-[21px] transition-colors duration-200 group-hover:text-neon-purple";

export default function Navbar() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const router = useRouter();
  const isSeller = useSellerAccess();
  // Cart is not wired up yet; the badge only shows once this is above 0.
  const cartCount = 0;
  // Approved sellers see a link to their dashboard instead of "Become a Seller".
  const navLinks = NAV_LINKS.map((link) =>
    isSeller && link.href === "/become-a-seller"
      ? { label: "Seller Dashboard", href: "/dashboard/seller" }
      : link
  );

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    setMobileMenuOpen(false);
    router.push(q ? `/marketplace?q=${encodeURIComponent(q)}` : "/marketplace");
  };

  const supabase = useMemo(() => (hasEnvVars ? createClient() : null), []);

  useEffect(() => {
    if (!supabase) return;

    const getUser = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      setUser(user);
    };
    getUser();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 20);
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setUser(null);
    window.location.href = "/";
  };

  const handleCartClick = () => {
    if (!user) {
      toast.info("Please log in to view your cart");
      const currentPath = typeof window !== "undefined" ? window.location.pathname : "/marketplace";
      router.push(`/auth/login?redirectedFrom=${encodeURIComponent(currentPath)}`);
      return;
    }
    // Navigate to cart/orders page for logged-in users
    router.push("/dashboard/buyer/orders");
  };

  return (
    <nav
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-500 ${
        isScrolled
          ? "bg-cyber-darker/80 backdrop-blur-2xl border-b border-white/[0.06] shadow-[0_1px_0_0_rgba(255,255,255,0.04)]"
          : "bg-gradient-to-b from-cyber-darker/60 via-cyber-darker/10 to-transparent"
      }`}
    >
      <div className="section-container">
        <div className="flex items-center justify-between h-[72px] lg:h-20">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-2 group shrink-0">
            <div className="relative">
              <Gamepad2 className="w-9 h-9 text-neon-purple transition-all duration-300 group-hover:text-neon-blue" />
              <div className="absolute inset-0 blur-lg bg-neon-purple/30 group-hover:bg-neon-blue/30 transition-all duration-300" />
            </div>
            <span className="font-display text-2xl font-bold text-gradient tracking-tight">
              EZKEY
            </span>
          </Link>

          {/* Desktop Nav Links */}
          <div className="hidden lg:flex items-center gap-1">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="px-4 py-2.5 text-base font-medium text-muted-foreground hover:text-foreground
                           transition-all duration-300 rounded-lg hover:bg-white/[0.05] relative group"
              >
                {link.label}
                <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-0 h-0.5 bg-neon-purple
                               transition-all duration-300 group-hover:w-3/4 rounded-full" />
              </Link>
            ))}
          </div>

          {/* Search Bar */}
          <form onSubmit={handleSearch} className="hidden md:flex flex-1 max-w-md mx-6">
            <div className="relative w-full group">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground
                               group-focus-within:text-neon-purple transition-colors duration-300 pointer-events-none" />
              <input
                type="search"
                placeholder="Search apps, vouchers, keys..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search marketplace"
                className="w-full pl-11 pr-9 py-3 bg-white/[0.04] border border-white/[0.08] rounded-xl
                         text-base text-foreground placeholder:text-muted-foreground/50
                         focus:outline-none focus:border-neon-purple/50 focus:ring-1 focus:ring-neon-purple/20
                         focus:bg-white/[0.06] transition-all duration-300"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2"
                >
                  <X className="w-4 h-4 text-muted-foreground hover:text-foreground" />
                </button>
              )}
            </div>
          </form>

          {/* Right Actions */}
          <div className="flex items-center gap-2">
            {/* Icon group: cart, chat, notifications */}
            <div className="flex items-center gap-0.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-1 backdrop-blur-xl">
              {/* Cart */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={handleCartClick}
                    aria-label={cartCount > 0 ? `Cart, ${cartCount} items` : "Cart"}
                    className={NAV_ICON_BUTTON}
                  >
                    <ShoppingBag className={NAV_ICON} strokeWidth={1.75} />
                    {cartCount > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-br from-neon-purple to-neon-blue text-[10px] font-bold leading-[18px] text-center text-white ring-2 ring-cyber-dark">
                        {cartCount > 99 ? "99+" : cartCount}
                      </span>
                    )}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">Cart</TooltipContent>
              </Tooltip>

              {user && (
                <>
                  {/* Chat */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Link href="/chat" aria-label="Messages" className={NAV_ICON_BUTTON}>
                        <MessagesSquare className={NAV_ICON} strokeWidth={1.75} />
                      </Link>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">Messages</TooltipContent>
                  </Tooltip>

                  {/* Notifications */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button type="button" aria-label="Notifications" className={NAV_ICON_BUTTON}>
                        <BellRing className={NAV_ICON} strokeWidth={1.75} />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">Notifications</TooltipContent>
                  </Tooltip>
                </>
              )}
            </div>

            {user ? (
              <>
                {/* Profile Dropdown */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      className="flex items-center gap-2 px-2 py-1.5 h-auto hover:bg-white/5 rounded-xl
                               border border-transparent hover:border-white/[0.08] transition-all"
                    >
                      <Avatar className="h-10 w-10 rounded-lg bg-gradient-to-br from-neon-purple to-neon-blue shrink-0">
                        <AvatarFallback className="rounded-lg bg-gradient-to-br from-neon-purple to-neon-blue text-white text-base font-bold">
                          {user.email?.[0]?.toUpperCase() || "U"}
                        </AvatarFallback>
                      </Avatar>
                      <ChevronDown className="w-4 h-4 text-muted-foreground hidden sm:block transition-transform duration-200 group-data-[state=open]:rotate-180" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="w-56 bg-cyber-card/90 backdrop-blur-2xl border-white/[0.08] mt-1"
                  >
                    <DropdownMenuLabel className="font-normal">
                      <div className="flex flex-col space-y-1">
                        <p className="text-sm font-medium truncate">{user.email}</p>
                        <p className="text-xs text-muted-foreground">Free Account</p>
                      </div>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator className="bg-white/[0.06]" />
                    <DropdownMenuItem asChild>
                      <Link href="/dashboard" className="flex items-center gap-3 cursor-pointer">
                        <LayoutDashboard className="w-4 h-4" />
                        Dashboard
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/dashboard/buyer/orders" className="flex items-center gap-3 cursor-pointer">
                        <ShoppingCart className="w-4 h-4" />
                        My Orders
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/dashboard/buyer/settings" className="flex items-center gap-3 cursor-pointer">
                        <Settings className="w-4 h-4" />
                        Settings
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator className="bg-white/[0.06]" />
                    <DropdownMenuItem
                      onClick={handleSignOut}
                      className="text-red-400 focus:text-red-400 focus:bg-red-500/10 cursor-pointer flex items-center gap-3"
                    >
                      <LogOut className="w-4 h-4" />
                      Sign Out
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : (
              <div className="hidden sm:flex items-center gap-2">
                <Button
                  variant="ghost"
                  asChild
                  className="text-base px-5 text-muted-foreground hover:text-foreground"
                >
                  <Link href="/auth/login">Log In</Link>
                </Button>
                <Button asChild className="btn-neon border-0 text-base !px-6 !py-2.5">
                  <Link href="/auth/sign-up">
                    <span className="relative z-10 flex items-center gap-1.5">
                      <Zap className="w-4 h-4" />
                      Sign Up
                    </span>
                  </Link>
                </Button>
              </div>
            )}

            {/* Mobile Menu via Sheet */}
            <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="lg:hidden text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-xl"
                >
                  <Menu className="w-5 h-5" />
                  <span className="sr-only">Open menu</span>
                </Button>
              </SheetTrigger>
              <SheetContent
                side="right"
                className="w-[300px] bg-cyber-darker/95 backdrop-blur-2xl border-l border-white/[0.06] p-0"
              >
                <SheetHeader className="px-6 py-5 border-b border-white/[0.06]">
                  <SheetTitle asChild>
                    <Link href="/" className="flex items-center gap-2">
                      <Gamepad2 className="w-6 h-6 text-neon-purple" />
                      <span className="font-display text-lg font-bold text-gradient">EZKEY</span>
                    </Link>
                  </SheetTitle>
                </SheetHeader>

                <form onSubmit={handleSearch} className="px-4 py-3 border-b border-white/[0.06]">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                    <input
                      type="search"
                      placeholder="Search..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      aria-label="Search marketplace"
                      className="w-full pl-10 pr-4 py-2.5 bg-cyber-card/60 border border-white/[0.08] rounded-xl
                               text-base text-foreground placeholder:text-muted-foreground/50
                               focus:outline-none focus:border-neon-purple/50"
                    />
                  </div>
                </form>

                <nav className="px-4 py-4 space-y-1">
                  {navLinks.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      className="flex items-center px-4 py-3 text-sm font-medium text-muted-foreground
                               hover:text-foreground hover:bg-white/5 rounded-lg transition-all"
                    >
                      {link.label}
                    </Link>
                  ))}
                </nav>

                <Separator className="bg-white/[0.06] mx-4 w-auto" />

                {!user && (
                  <div className="flex gap-2 p-4">
                    <Button variant="outline" asChild className="flex-1 border-white/10 hover:bg-white/5">
                      <Link href="/auth/login">Log In</Link>
                    </Button>
                    <Button asChild className="flex-1 btn-neon border-0">
                      <Link href="/auth/sign-up">
                        <span className="relative z-10">Sign Up</span>
                      </Link>
                    </Button>
                  </div>
                )}

                {user && (
                  <div className="p-4 space-y-2">
                    <div className="flex items-center gap-3 px-4 py-3 rounded-lg bg-white/[0.03] border border-white/[0.06]">
                      <Avatar className="h-9 w-9 rounded-lg bg-gradient-to-br from-neon-purple to-neon-blue shrink-0">
                        <AvatarFallback className="rounded-lg bg-gradient-to-br from-neon-purple to-neon-blue text-white font-bold">
                          {user.email?.[0]?.toUpperCase() || "U"}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{user.email}</p>
                        <p className="text-xs text-muted-foreground">Free Account</p>
                      </div>
                    </div>
                    <div className="space-y-1 pt-1">
                      <Link
                        href="/dashboard"
                        className="flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-lg transition-all"
                      >
                        <LayoutDashboard className="w-4 h-4" />
                        Dashboard
                      </Link>
                      <Link
                        href="/chat"
                        className="flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-lg transition-all"
                      >
                        <MessageSquare className="w-4 h-4" />
                        Chat
                      </Link>
                      <Link
                        href="/dashboard/buyer/orders"
                        className="flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-lg transition-all"
                      >
                        <ShoppingCart className="w-4 h-4" />
                        My Orders
                      </Link>
                      <Link
                        href="/dashboard/buyer/settings"
                        className="flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-lg transition-all"
                      >
                        <Settings className="w-4 h-4" />
                        Settings
                      </Link>
                    </div>
                    <Button
                      variant="ghost"
                      className="w-full justify-start gap-3 text-red-400 hover:text-red-400 hover:bg-red-500/10"
                      onClick={handleSignOut}
                    >
                      <LogOut className="w-4 h-4" />
                      Sign Out
                    </Button>
                  </div>
                )}
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </div>
    </nav>
  );
}
