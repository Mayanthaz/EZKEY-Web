"use client";

import { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/seller/dashboard-kit";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { sellerSettingsSchema } from "@/lib/validations/seller";

export default function SellerSettingsPage() {
  const [businessName, setBusinessName] = useState("");
  const [businessEmail, setBusinessEmail] = useState("");
  const [bio, setBio] = useState("");
  const [payoutMethod, setPayoutMethod] = useState<"stripe" | "paypal" | "bank_transfer">("stripe");
  const [paypalEmail, setPaypalEmail] = useState("");
  const [bankAccountInfo, setBankAccountInfo] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/seller/settings");
      const data = await res.json();
      if (res.ok && data.settings) {
        setBusinessName(data.settings.business_name || "");
        setBusinessEmail(data.settings.business_email || "");
        setBio(data.settings.bio || "");
        setPayoutMethod(data.settings.payout_method || "stripe");
        setPaypalEmail(data.settings.paypal_email || "");
        setBankAccountInfo(data.settings.bank_account_info || "");
      }
    } catch {
      toast.error("Failed to load seller settings");
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    const payload = {
      business_name: businessName,
      business_email: businessEmail,
      bio,
      payout_method: payoutMethod,
      paypal_email: paypalEmail || undefined,
      bank_account_info: bankAccountInfo || undefined,
    };

    const validation = sellerSettingsSchema.safeParse(payload);
    if (!validation.success) {
      toast.error(validation.error.issues[0]?.message || "Validation failed");
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch("/api/seller/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update settings");
      }

      toast.success("Settings saved");
    } catch (err: any) {
      toast.error(err.message || "Failed to save settings");
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <>
        <PageHeader title="Settings" subtitle="Loading your store settings…" />
        <div className="sd-panel sd-light" style={{ height: 220 }} aria-busy="true" />
      </>
    );
  }

  return (
    <form onSubmit={handleSave} className="max-w-[1040px]">
      <PageHeader title="Settings" subtitle="How your store appears to buyers, and where your payouts go." />

      <div className="mt-6">
        <section className="sd-section">
          <div>
            <h2 className="sd-section-title">Store profile</h2>
            <p className="sd-section-desc">Buyers see your store name and description on your listings.</p>
          </div>
          <div className="sd-panel sd-light space-y-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="business-name" className="sd-field-label">Store name</label>
                <Input
                  id="business-name"
                  type="text"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="The name buyers will see"
                  required
                />
              </div>
              <div>
                <label htmlFor="business-email" className="sd-field-label">Support email</label>
                <Input
                  id="business-email"
                  type="email"
                  value={businessEmail}
                  onChange={(e) => setBusinessEmail(e.target.value)}
                  placeholder="Where buyers can reach you"
                  required
                />
              </div>
            </div>
            <div>
              <label htmlFor="bio" className="sd-field-label">About your store</label>
              <Textarea
                id="bio"
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="What you sell, when you reply, and what you do if a key fails"
              />
              <p className="sd-field-help">Optional.</p>
            </div>
          </div>
        </section>

        <section className="sd-section">
          <div>
            <h2 className="sd-section-title">Payouts</h2>
            <p className="sd-section-desc">
              Where we send your money when you request a payout. Bank details are stored encrypted.
            </p>
          </div>
          <div className="sd-panel sd-light space-y-4 p-5">
            <div>
              <label className="sd-field-label">Payout method</label>
              <Select value={payoutMethod} onValueChange={(v) => setPayoutMethod(v as any)}>
                <SelectTrigger className="sm:max-w-xs">
                  <SelectValue placeholder="Choose a method" />
                </SelectTrigger>
                <SelectContent className="sd-light">
                  <SelectItem value="stripe">Stripe</SelectItem>
                  <SelectItem value="paypal">PayPal</SelectItem>
                  <SelectItem value="bank_transfer">Local bank transfer</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {payoutMethod === "paypal" && (
              <div>
                <label htmlFor="paypal-email" className="sd-field-label">PayPal email</label>
                <Input
                  id="paypal-email"
                  type="email"
                  value={paypalEmail}
                  onChange={(e) => setPaypalEmail(e.target.value)}
                  placeholder="The email on your PayPal account"
                />
              </div>
            )}

            {payoutMethod === "bank_transfer" && (
              <div>
                <label htmlFor="bank-info" className="sd-field-label">Bank details</label>
                <Input
                  id="bank-info"
                  type="text"
                  value={bankAccountInfo}
                  onChange={(e) => setBankAccountInfo(e.target.value)}
                  placeholder="Account holder, IBAN or account number, SWIFT"
                />
              </div>
            )}
          </div>
        </section>

        <section className="sd-section">
          <div>
            <h2 className="sd-section-title">Verification</h2>
            <p className="sd-section-desc">Your identity check, which lets you sell on EZKEY.</p>
          </div>
          <div className="sd-panel sd-light flex items-center gap-3 p-5">
            <span className="sd-pill sd-pill-good">Verified</span>
            <p className="text-sm" style={{ color: "var(--sd-muted)" }}>
              Your identity is verified and approved. You can list and sell.
            </p>
          </div>
        </section>
      </div>

      <div className="flex justify-end border-t pt-6" style={{ borderColor: "var(--sd-edge)" }}>
        <button type="submit" disabled={isSaving} className="sd-btn-primary">
          {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
          {isSaving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>
  );
}
