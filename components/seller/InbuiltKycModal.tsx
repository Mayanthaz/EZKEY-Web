"use client";

import { useState, useEffect } from "react";
import { ShieldCheck, X, ExternalLink, KeyRound, Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import Link from "next/link";

type InbuiltKycModalProps = {
  isOpen: boolean;
  onClose: () => void;
  diditUrl?: string | null;
  sessionId?: string | null;
  initialMode?: "didit" | "inbuilt";
  applicantName?: string;
  applicantDob?: string;
  applicantDocument?: string;
};

// Shows Didit's hosted identity check. (A built-in camera "scanner" that only simulated a check
// and then self-approved the seller was removed: seller approval is Didit followed by an admin.)
// The applicant* and initialMode props are accepted for compatibility but no longer used.
export function InbuiltKycModal({
  isOpen,
  onClose,
  diditUrl,
  sessionId,
}: InbuiltKycModalProps) {
  const [activeTab, setActiveTab] = useState<"didit" | "guide">(
    diditUrl ? "didit" : "guide"
  );

  // Open on the Didit check whenever a Didit link is available. (The initial state above is set
  // once, before the session exists, so it has to be synced here.)
  useEffect(() => {
    if (isOpen) {
      setActiveTab(diditUrl ? "didit" : "guide");
    }
  }, [isOpen, diditUrl]);

  const [copiedKey, setCopiedKey] = useState(false);

  const statusUrl = `/become-a-seller/kyc-result${
    sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ""
  }`;

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-3xl glass-card border border-cyber-border rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Top Header */}
        <div className="flex flex-wrap items-center justify-between p-4 sm:p-5 border-b border-cyber-border bg-cyber-dark/90 gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-neon-purple/15 border border-neon-purple/30 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-neon-purple" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display text-sm sm:text-base font-bold text-foreground">
                  Identity Verification
                </h3>
                <Badge className="bg-neon-green/20 text-neon-green border-neon-green/30 text-[10px] py-0 px-2">
                  256-bit Encrypted
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Didit AI Biometrics & Document Verification Engine
              </p>
            </div>
          </div>

          {/* Tab Controls & Close */}
          <div className="flex items-center gap-2">
            <div className="flex items-center p-1 rounded-lg border border-cyber-border bg-cyber-surface/60 text-xs">
              {diditUrl && (
                <button
                  type="button"
                  onClick={() => setActiveTab("didit")}
                  className={`px-2.5 py-1 rounded-md font-medium transition-all ${
                    activeTab === "didit"
                      ? "bg-neon-purple text-white shadow"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Didit Hosted
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTab("guide")}
                className={`px-2.5 py-1 rounded-md font-medium transition-all ${
                  activeTab === "guide"
                    ? "bg-neon-purple text-white shadow"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Setup Guide
              </button>
            </div>

            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              className="h-8 w-8 text-muted-foreground hover:text-foreground rounded-lg"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        </div>

        {/* Modal Body Container */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 custom-scrollbar">
          {/* DIDIT HOSTED EMBED (IF URL AVAILABLE) */}
          {activeTab === "didit" && diditUrl && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">
                  Embedded Didit Hosted Verification Webflow
                </span>
                <a
                  href={diditUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-neon-purple hover:underline inline-flex items-center gap-1"
                >
                  Open in New Tab <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="rounded-xl border border-cyber-border overflow-hidden bg-black/90">
                <iframe
                  src={diditUrl}
                  title="Didit Verification"
                  allow="camera; microphone; fullscreen; clipboard-read; clipboard-write;"
                  className="w-full h-[580px] border-0"
                />
              </div>

              <div className="flex justify-end items-center pt-2">
                <Button
                  asChild
                  size="sm"
                  className="bg-neon-green text-black hover:bg-neon-green/90 font-bold text-xs"
                >
                  <Link href={statusUrl}>I&apos;ve finished - check my status</Link>
                </Button>
              </div>
            </div>
          )}

          {/* DIDIT CONSOLE SETUP GUIDE */}
          {activeTab === "guide" && (
            <div className="space-y-5 text-xs">
              <div className="p-4 rounded-xl border border-neon-purple/30 bg-neon-purple/10 flex items-start gap-3">
                <KeyRound className="w-5 h-5 text-neon-purple shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-bold text-foreground text-sm">
                    How to Connect Didit API to EZKEY
                  </h4>
                  <p className="text-muted-foreground mt-0.5 leading-relaxed">
                    Based on your Didit Business Console (at{" "}
                    <code className="text-neon-blue">business.didit.me/console/.../developers/api-keys</code>), follow these 3 quick steps:
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <div className="p-4 rounded-xl border border-cyber-border bg-white/[0.02] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-foreground flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-neon-purple text-white flex items-center justify-center text-[10px]">1</span>
                      Create & Copy Your Secret API Key
                    </span>
                    <Badge variant="outline" className="border-neon-purple/30 text-[10px]">
                      Your Active Screen
                    </Badge>
                  </div>
                  <p className="text-muted-foreground leading-relaxed pl-7">
                    On your active Didit screen under <strong>API keys</strong>, click the blue{" "}
                    <span className="text-neon-blue font-semibold">+ Create key</span> button in the top right. Give it a name (e.g. <code>EZKEY Live</code>), choose <strong>Full access</strong>, and copy the full secret key (it will only be revealed once!).
                  </p>
                </div>

                <div className="p-4 rounded-xl border border-cyber-border bg-white/[0.02] space-y-2">
                  <span className="font-bold text-foreground flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-neon-purple text-white flex items-center justify-center text-[10px]">2</span>
                    Add Key to .env.local and Vercel
                  </span>
                  <p className="text-muted-foreground leading-relaxed pl-7">
                    Paste the copied secret into your project&apos;s <code>.env.local</code> file:
                  </p>
                  <div className="ml-7 p-3 rounded-lg bg-cyber-dark border border-cyber-border font-mono text-[11px] text-neon-green flex items-center justify-between">
                    <code>DIDIT_API_KEY=your_copied_secret_key_here</code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText("DIDIT_API_KEY=");
                        setCopiedKey(true);
                        setTimeout(() => setCopiedKey(false), 2000);
                      }}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      {copiedKey ? <Check className="w-3.5 h-3.5 text-neon-green" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-cyber-border bg-white/[0.02] space-y-2">
                  <span className="font-bold text-foreground flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-neon-purple text-white flex items-center justify-center text-[10px]">3</span>
                    Get Your Workflow ID (Sidebar &gt; Configure &gt; Workflows)
                  </span>
                  <p className="text-muted-foreground leading-relaxed pl-7">
                    In Didit&apos;s left sidebar under <strong>Configure &gt; Workflows</strong>, open your active workflow and copy its UUID into:
                  </p>
                  <div className="ml-7 p-3 rounded-lg bg-cyber-dark border border-cyber-border font-mono text-[11px] text-neon-blue">
                    <code>DIDIT_WORKFLOW_ID=your_workflow_uuid</code>
                  </div>
                </div>
              </div>

            </div>
          )}
        </div>
      </div>
    </div>
  );
}
