"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import { PageHeader, money } from "@/components/seller/dashboard-kit";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ImageUploadZone } from "@/components/seller/ImageUploadZone";
import { PLATFORM_LABELS, SITE_CONFIG } from "@/lib/constants";
import { createClient } from "@/lib/supabase/client";
import {
  createListingSchema,
  ALLOWED_PLATFORMS,
  type CreateListingInput,
} from "@/lib/validations/seller";
import { toast } from "sonner";

type ListingFormProps = {
  initialData?: {
    id: string;
    title: string;
    description: string;
    short_description?: string;
    price: number;
    original_price?: number | null;
    category_slug: string;
    platform: string;
    delivery_type: "instant" | "manual" | "service";
    status?: "active" | "draft" | "paused";
    images: string[];
  };
  isEditing?: boolean;
};

export function ListingForm({ initialData, isEditing = false }: ListingFormProps) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [categories, setCategories] = useState<{ slug: string; name: string }[]>([]);

  // Categories come from the database (Admin -> Categories).
  useEffect(() => {
    createClient()
      .from("categories")
      .select("slug, name")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true })
      .then(({ data }) => setCategories(data ?? []));
  }, []);

  const [title, setTitle] = useState(initialData?.title || "");
  const [description, setDescription] = useState(initialData?.description || "");
  const [shortDescription, setShortDescription] = useState(
    initialData?.short_description || ""
  );
  const [price, setPrice] = useState(initialData?.price?.toString() || "");
  const [originalPrice, setOriginalPrice] = useState(
    initialData?.original_price?.toString() || ""
  );
  const [categorySlug, setCategorySlug] = useState(
    initialData?.category_slug || "digital-keys"
  );
  const [platform, setPlatform] = useState(initialData?.platform || "steam");
  const [deliveryType, setDeliveryType] = useState<"instant" | "manual" | "service">(
    initialData?.delivery_type || "instant"
  );
  const [status, setStatus] = useState<"active" | "draft" | "paused">(
    initialData?.status || "active"
  );
  const [images, setImages] = useState<string[]>(initialData?.images || []);
  const [initialKeys, setInitialKeys] = useState("");

  // Live calculations
  const parsedPrice = parseFloat(price) || 0;
  const platformFee = parsedPrice * 0.05;
  const sellerEarnings = Math.max(0, parsedPrice - platformFee);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const keysArray =
      deliveryType === "instant" && !isEditing
        ? initialKeys
            .split("\n")
            .map((k) => k.trim())
            .filter((k) => k.length > 0)
        : undefined;

    const payload: Record<string, any> = {
      title,
      description,
      short_description: shortDescription || undefined,
      price: parsedPrice,
      original_price: originalPrice ? parseFloat(originalPrice) : null,
      category_slug: categorySlug,
      platform,
      delivery_type: deliveryType,
      images,
    };

    if (keysArray && keysArray.length > 0) {
      payload.initial_keys = keysArray;
    }

    if (isEditing) {
      payload.status = status;
    }

    // Validation
    const validation = createListingSchema.safeParse(payload);
    if (!validation.success) {
      const firstError = validation.error.issues[0]?.message || "Validation failed";
      toast.error(firstError);
      return;
    }

    setIsSubmitting(true);
    try {
      const url = isEditing
        ? `/api/seller/listings/${initialData?.id}`
        : `/api/seller/listings`;
      const method = isEditing ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save listing");
      }

      toast.success(
        isEditing
          ? "Changes saved"
          : "Listing created"
      );
      router.push("/dashboard/seller/listings");
      router.refresh();
    } catch (err: any) {
      toast.error(err.message || "An error occurred");
    } finally {
      setIsSubmitting(false);
    }
  };

  const deliveryModes = [
    {
      id: "instant" as const,
      title: "Instant key",
      desc: "Sell keys you store in your encrypted vault. Add them now or later.",
    },
    {
      id: "manual" as const,
      title: "Manual delivery",
      desc: "You send the buyer their item yourself after each order.",
    },
    {
      id: "service" as const,
      title: "Service",
      desc: "You do the work for the buyer, such as an account setup.",
    },
  ];

  return (
    <form onSubmit={handleSubmit} className="max-w-[1040px]">
      <PageHeader
        title={isEditing ? "Edit listing" : "New listing"}
        subtitle={
          isEditing
            ? "Change the details, price, delivery or images."
            : "Fill in the details buyers see, set your price, and choose how you deliver."
        }
        back={
          <Link
            href="/dashboard/seller/listings"
            className="mb-3 inline-flex items-center gap-1.5 text-[13px] transition-colors hover:text-white"
            style={{ color: "var(--sd-faint)" }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Listings
          </Link>
        }
      />

      <div className="mt-6">
        {/* Details */}
        <section className="sd-section">
          <div>
            <h2 className="sd-section-title">Details</h2>
            <p className="sd-section-desc">
              The title and description buyers read before they buy. Include the region and
              how to redeem.
            </p>
          </div>
          <div className="sd-panel sd-light space-y-4 p-5">
            <div>
              <label htmlFor="title" className="sd-field-label">Title</label>
              <Input
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Product name, edition and platform"
                required
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="sd-field-label">Category</label>
                <Select value={categorySlug} onValueChange={setCategorySlug}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose a category" />
                  </SelectTrigger>
                  <SelectContent className="sd-light">
                    {categories.map((cat) => (
                      <SelectItem key={cat.slug} value={cat.slug}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="sd-field-label">Platform</label>
                <Select value={platform} onValueChange={setPlatform}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose a platform" />
                  </SelectTrigger>
                  <SelectContent className="sd-light">
                    {Object.entries(PLATFORM_LABELS).map(([key, label]) => (
                      <SelectItem key={key} value={key}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <label htmlFor="description" className="sd-field-label">Description</label>
              <Textarea
                id="description"
                rows={5}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What the buyer gets, the region it works in, and the steps to redeem it"
                required
              />
            </div>

            <div>
              <label htmlFor="short-description" className="sd-field-label">Short summary</label>
              <Input
                id="short-description"
                value={shortDescription}
                onChange={(e) => setShortDescription(e.target.value)}
                placeholder="One line shown under the title"
              />
              <p className="sd-field-help">Optional.</p>
            </div>
          </div>
        </section>

        {/* Price */}
        <section className="sd-section">
          <div>
            <h2 className="sd-section-title">Price</h2>
            <p className="sd-section-desc">
              EZKEY keeps 5% of each sale. The rest reaches your balance once the buyer
              confirms the key works.
            </p>
          </div>
          <div className="sd-panel sd-light space-y-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="price" className="sd-field-label">Price (USD)</label>
                <Input
                  id="price"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="0.00"
                  className="num"
                  required
                />
              </div>
              <div>
                <label htmlFor="original-price" className="sd-field-label">Was price (USD)</label>
                <Input
                  id="original-price"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={originalPrice}
                  onChange={(e) => setOriginalPrice(e.target.value)}
                  placeholder="0.00"
                  className="num"
                />
                <p className="sd-field-help">Optional. Shown crossed out next to your price.</p>
              </div>
            </div>

            <dl className="sd-well space-y-2 p-4 text-sm">
              <div className="flex justify-between">
                <dt style={{ color: "var(--sd-muted)" }}>Buyer pays</dt>
                <dd className="num">{money(parsedPrice)}</dd>
              </div>
              <div className="flex justify-between">
                <dt style={{ color: "var(--sd-muted)" }}>EZKEY fee (5%)</dt>
                <dd className="num" style={{ color: "var(--sd-muted)" }}>
                  {money(-platformFee)}
                </dd>
              </div>
              <div
                className="flex justify-between border-t pt-2 font-medium"
                style={{ borderColor: "var(--sd-line)" }}
              >
                <dt>You get per sale</dt>
                <dd
                  className="num"
                  style={{ color: sellerEarnings > 0 ? "var(--sd-money)" : "var(--sd-faint)" }}
                >
                  {money(sellerEarnings)}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* Delivery */}
        <section className="sd-section">
          <div>
            <h2 className="sd-section-title">Delivery</h2>
            <p className="sd-section-desc">How the buyer receives what they paid for.</p>
          </div>
          <div className="sd-panel sd-light space-y-4 p-5">
            <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Delivery">
              {deliveryModes.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  role="radio"
                  aria-checked={deliveryType === mode.id}
                  onClick={() => setDeliveryType(mode.id)}
                  className="sd-option"
                >
                  <span className="block text-sm font-medium">{mode.title}</span>
                  <span className="sd-meta mt-1 block">{mode.desc}</span>
                </button>
              ))}
            </div>

            {deliveryType === "instant" && !isEditing && (
              <div>
                <label htmlFor="initial-keys" className="sd-field-label">Keys</label>
                <Textarea
                  id="initial-keys"
                  rows={4}
                  value={initialKeys}
                  onChange={(e) => setInitialKeys(e.target.value)}
                  placeholder="Paste one key per line"
                  className="font-mono text-xs"
                />
                <p className="sd-field-help">
                  Optional. Each key is encrypted when saved. You can add more later from
                  Listings, under Keys.
                </p>
              </div>
            )}

            {isEditing && (
              <div>
                <label className="sd-field-label">Visibility</label>
                <Select value={status} onValueChange={(v) => setStatus(v as any)}>
                  <SelectTrigger className="sm:max-w-xs">
                    <SelectValue placeholder="Choose visibility" />
                  </SelectTrigger>
                  <SelectContent className="sd-light">
                    <SelectItem value="active">Live</SelectItem>
                    <SelectItem value="paused">Paused (hidden for now)</SelectItem>
                    <SelectItem value="draft">Draft (not published)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        </section>

        {/* Images */}
        <section className="sd-section">
          <div>
            <h2 className="sd-section-title">Images</h2>
            <p className="sd-section-desc">
              At least one. The first image is the cover buyers see in the marketplace.
            </p>
          </div>
          <div className="sd-panel sd-light p-5">
            <ImageUploadZone images={images} onChange={setImages} maxImages={6} />
          </div>
        </section>
      </div>

      <div
        className="flex items-center justify-end gap-2 border-t pt-6"
        style={{ borderColor: "var(--sd-edge)" }}
      >
        <button
          type="button"
          className="sd-btn"
          onClick={() => router.push("/dashboard/seller/listings")}
          disabled={isSubmitting}
        >
          Cancel
        </button>
        <button type="submit" className="sd-btn-primary" disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {isSubmitting ? "Saving…" : isEditing ? "Save changes" : "Publish listing"}
        </button>
      </div>
    </form>
  );
}
