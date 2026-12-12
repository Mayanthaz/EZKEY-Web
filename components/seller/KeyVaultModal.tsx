"use client";

import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

type KeyVaultModalProps = {
  listingId: string | null;
  listingTitle: string;
  isOpen: boolean;
  onClose: () => void;
  onStockUpdated?: (newStock: number) => void;
};

type VaultKey = {
  id: string;
  masked_code: string;
  status: "available" | "reserved" | "sold";
  created_at: string;
};

export function KeyVaultModal({
  listingId,
  listingTitle,
  isOpen,
  onClose,
  onStockUpdated,
}: KeyVaultModalProps) {
  const [activeTab, setActiveTab] = useState<"view" | "add">("view");
  const [keys, setKeys] = useState<VaultKey[]>([]);
  const [availableCount, setAvailableCount] = useState(0);
  const [soldCount, setSoldCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [bulkInput, setBulkInput] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen && listingId) {
      loadKeys();
    } else {
      setBulkInput("");
      setActiveTab("view");
    }
  }, [isOpen, listingId]);

  const loadKeys = async () => {
    if (!listingId) return;
    setIsLoading(true);
    try {
      const res = await fetch(`/api/seller/listings/${listingId}/keys`);
      const data = await res.json();
      if (res.ok) {
        setKeys(data.keys || []);
        setAvailableCount(data.available || 0);
        setSoldCount(data.sold || 0);
      } else {
        toast.error(data.error || "Failed to load keys");
      }
    } catch {
      toast.error("Failed to connect to Key Vault API");
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddKeys = async () => {
    if (!listingId) return;
    const keyLines = bulkInput
      .split("\n")
      .map((k) => k.trim())
      .filter((k) => k.length > 0);

    if (keyLines.length === 0) {
      toast.error("Please enter at least one license key (one per line).");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/seller/listings/${listingId}/keys`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keys: keyLines }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to add keys");
      }

      toast.success(data.message || `Added ${keyLines.length} key(s) to vault`);
      setBulkInput("");
      setActiveTab("view");
      await loadKeys();
      if (onStockUpdated && typeof data.newStock === "number") {
        onStockUpdated(data.newStock);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to add keys");
    } finally {
      setIsSubmitting(false);
    }
  };

  const parsedKeyCount = bulkInput
    .split("\n")
    .map((k) => k.trim())
    .filter((k) => k.length > 0).length;

  const KEY_STATUS: Record<string, string> = {
    available: "",
    reserved: "sd-pill-warn",
    sold: "sd-pill-info",
    revoked: "sd-pill-bad",
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sd-light bg-white backdrop-blur-none sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">Keys</DialogTitle>
          <DialogDescription className="max-w-sm truncate text-[13px]" style={{ color: "var(--sd-faint)" }}>
            {listingTitle}
          </DialogDescription>
        </DialogHeader>

        <div className="sd-well grid grid-cols-3">
          {[
            { label: "Available", value: availableCount },
            { label: "Sold", value: soldCount },
            { label: "Total", value: keys.length },
          ].map((s, i) => (
            <div
              key={s.label}
              className="px-4 py-3"
              style={{ borderLeft: i ? "1px solid var(--sd-line)" : undefined }}
            >
              <p className="sd-label">{s.label}</p>
              <p className="num text-lg font-semibold">{isLoading ? "—" : s.value}</p>
            </div>
          ))}
        </div>

        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="w-full">
          <TabsList className="grid grid-cols-2">
            <TabsTrigger value="view">In the vault</TabsTrigger>
            <TabsTrigger value="add">Add keys</TabsTrigger>
          </TabsList>

          <TabsContent value="view" className="mt-3 space-y-3">
            {isLoading ? (
              <div className="space-y-2" aria-busy="true">
                {[0, 1, 2].map((i) => (
                  <span key={i} className="sd-bar block" style={{ height: 40 }} />
                ))}
              </div>
            ) : keys.length === 0 ? (
              <p className="sd-well p-4 text-sm" style={{ color: "var(--sd-muted)" }}>
                No keys yet. Open Add keys and paste them in, one per line.
              </p>
            ) : (
              <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                {keys.map((k) => (
                  <div key={k.id} className="sd-well flex items-center justify-between px-3 py-2.5">
                    <span className="font-mono text-xs">{k.masked_code}</span>
                    <span className={`sd-pill ${KEY_STATUS[k.status] ?? ""}`}>
                      {k.status.charAt(0).toUpperCase() + k.status.slice(1)}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <p className="sd-meta">Keys are stored encrypted and shown masked here.</p>
          </TabsContent>

          <TabsContent value="add" className="mt-3 space-y-3">
            <div>
              <label htmlFor="vault-keys" className="sd-field-label">
                Keys, one per line
              </label>
              <Textarea
                id="vault-keys"
                rows={6}
                value={bulkInput}
                onChange={(e) => setBulkInput(e.target.value)}
                placeholder="Paste one key per line"
                className="font-mono text-xs"
              />
              <p className="sd-field-help num">
                {parsedKeyCount === 0
                  ? "Each key you add raises the listing's stock by one."
                  : `${parsedKeyCount} ${parsedKeyCount === 1 ? "key" : "keys"} ready to add.`}
              </p>
            </div>

            <button
              type="button"
              onClick={handleAddKeys}
              disabled={isSubmitting || parsedKeyCount === 0}
              className="sd-btn-primary w-full"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isSubmitting
                ? "Adding…"
                : parsedKeyCount > 0
                ? `Add ${parsedKeyCount} ${parsedKeyCount === 1 ? "key" : "keys"}`
                : "Add keys"}
            </button>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
