"use client";

import { useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  AppWindow,
  Building2,
  Camera,
  Check,
  Coins,
  KeyRound,
  Rocket,
  RotateCcw,
  Ticket,
  UserRound,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DiditKycButton } from "@/components/seller/DiditKycButton";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const CATEGORIES = [
  { id: "Digital keys", label: "Digital keys", icon: KeyRound, desc: "Steam, Epic, Xbox, PSN codes" },
  { id: "Digital apps", label: "Digital apps", icon: AppWindow, desc: "Software, utilities and tools" },
  { id: "Vouchers", label: "Vouchers", icon: Ticket, desc: "Gift cards, balance codes" },
  { id: "Accounts", label: "Accounts", icon: UserRound, desc: "Gaming and streaming accounts" },
  { id: "Digital credits", label: "Digital credits", icon: Coins, desc: "In-game coins, wallet top-ups" },
  { id: "Digital services", label: "Digital services", icon: Rocket, desc: "Activation, boosting, setup" },
];

const SELLER_RULES = [
  "Sell only legal, legitimately obtained digital products and services.",
  "Keep inventory, stock counts, delivery time, and listing descriptions accurate.",
  "Upload delivery proof for every order before marking it delivered.",
  "Keep buyer communication and order fulfillment inside EZKEY.",
  "Do not duplicate listings, manipulate search tags, or sell outside the platform.",
  "Cooperate with dispute reviews and support requests within the required response window.",
];

const STEPS = [
  {
    num: 1,
    title: "Store profile",
    desc: "You and your store",
    heading: "Tell us about you and your store",
    intro: "Use your legal details exactly as they appear on your ID. Buyers only see your store name.",
  },
  {
    num: 2,
    title: "Identity",
    desc: "ID and delivery",
    heading: "Identity and delivery",
    intro: "These details are checked against your ID during the Didit verification in the last step.",
  },
  {
    num: 3,
    title: "Payout and review",
    desc: "Get paid, then verify",
    heading: "Payout, review and verify",
    intro: "Tell us where to send your earnings, check your details, then start the identity check.",
  },
];

const PAYOUT_LABELS: Record<string, string> = {
  bank_transfer: "Local bank transfer",
  paypal: "PayPal",
  stripe: "Stripe Connect",
};

const DOCUMENT_LABELS: Record<string, string> = {
  national_id: "National ID card",
  driving_license: "Driver's license",
  passport: "Passport",
};

const inputClass =
  "h-11 bg-white border-zinc-300 text-sm text-foreground placeholder:text-zinc-400 focus-visible:border-violet-500 focus-visible:ring-violet-500/30";
const errorInputClass = "border-red-500 focus-visible:border-red-500 focus-visible:ring-red-500/30";

type FieldProps = {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  children: ReactNode;
};

function Field({ id, label, required, hint, error, className, children }: FieldProps) {
  return (
    <div className={cn("space-y-2", className)}>
      <label htmlFor={id} className="block text-sm font-medium text-foreground">
        {label}
        {required ? (
          <span className="text-red-600" aria-hidden="true"> *</span>
        ) : (
          <span className="ml-1.5 text-xs font-normal text-muted-foreground">Optional</span>
        )}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="flex items-center gap-1.5 text-xs text-red-600">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="text-base font-semibold text-foreground">{children}</h3>;
}

export function BecomeSellerWizard() {
  const [currentStep, setCurrentStep] = useState(1);
  const [furthestStep, setFurthestStep] = useState(1);
  const [showErrors, setShowErrors] = useState<Record<number, boolean>>({});
  const cardRef = useRef<HTMLDivElement>(null);

  // Form State
  const [legalName, setLegalName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState("");
  const [storeName, setStoreName] = useState("");
  const [sellerType, setSellerType] = useState("individual");
  const [selectedCategories, setSelectedCategories] = useState<string[]>([
    "Digital keys",
  ]);

  const [dateOfBirth, setDateOfBirth] = useState("");
  const [documentType, setDocumentType] = useState("national_id");
  const [residentialAddress, setResidentialAddress] = useState("");
  const [deliveryPlan, setDeliveryPlan] = useState(
    "Instant automated key delivery from pre-uploaded inventory vault, with manual customer support."
  );
  const [businessName, setBusinessName] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");

  const [payoutMethod, setPayoutMethod] = useState("bank_transfer");
  const [payoutCountry, setPayoutCountry] = useState("");
  const [accountHolderName, setAccountHolderName] = useState("");
  const [acceptedRules, setAcceptedRules] = useState<string[]>([]);
  const [kycConsent, setKycConsent] = useState(false);

  const handleReset = () => {
    if (!window.confirm("Clear every field and start the application again?")) return;
    setLegalName("");
    setEmail("");
    setPhone("");
    setCountry("");
    setStoreName("");
    setSellerType("individual");
    setSelectedCategories(["Digital keys"]);
    setDateOfBirth("");
    setDocumentType("national_id");
    setResidentialAddress("");
    setDeliveryPlan("");
    setBusinessName("");
    setRegistrationNumber("");
    setPayoutMethod("bank_transfer");
    setPayoutCountry("");
    setAccountHolderName("");
    setAcceptedRules([]);
    setKycConsent(false);
    setShowErrors({});
    setFurthestStep(1);
    setCurrentStep(1);
    toast.info("Application form cleared.");
  };

  const toggleCategory = (cat: string) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const toggleRule = (rule: string) => {
    setAcceptedRules((prev) =>
      prev.includes(rule) ? prev.filter((r) => r !== rule) : [...prev, rule]
    );
  };

  const allRulesAccepted = acceptedRules.length === SELLER_RULES.length;

  const handleSelectAllRules = () => {
    setAcceptedRules(allRulesAccepted ? [] : [...SELLER_RULES]);
  };

  // Field validation: one list drives inline errors, step completion and the final checklist.
  const fieldChecks = [
    { id: "legal_name", step: 1, label: "Legal full name", error: legalName.trim() ? "" : "Enter your legal full name." },
    { id: "email", step: 1, label: "Contact email", error: email.trim().includes("@") ? "" : "Enter a valid email address." },
    { id: "country", step: 1, label: "Country", error: country.trim() ? "" : "Enter your country." },
    { id: "store_name", step: 1, label: "Store name", error: storeName.trim() ? "" : "Choose a public store name." },
    { id: "category-0", step: 1, label: "Product categories", error: selectedCategories.length > 0 ? "" : "Pick at least one category." },
    { id: "date_of_birth", step: 2, label: "Date of birth", error: dateOfBirth.trim() ? "" : "Enter your date of birth." },
    { id: "delivery_plan", step: 2, label: "Delivery plan", error: deliveryPlan.trim() ? "" : "Describe how you will deliver orders." },
    { id: "payout_country", step: 3, label: "Payout country", error: payoutCountry.trim() ? "" : "Enter the country of your payout account." },
    { id: "account_holder_name", step: 3, label: "Account holder name", error: accountHolderName.trim() ? "" : "Enter the account holder's legal name." },
  ];

  const errorFor = (id: string) => {
    const check = fieldChecks.find((c) => c.id === id);
    return check && showErrors[check.step] ? check.error : "";
  };

  const stepValid = (step: number) =>
    fieldChecks.filter((c) => c.step === step).every((c) => !c.error) &&
    (step !== 3 || (allRulesAccepted && kycConsent));

  const missingItems = [
    ...fieldChecks.filter((c) => c.error),
    ...(!allRulesAccepted ? [{ id: "rules", step: 3, label: "Accept the seller rules", error: "x" }] : []),
    ...(!kycConsent ? [{ id: "kyc_consent", step: 3, label: "Agree to the identity check", error: "x" }] : []),
  ];

  const scrollToCard = () => {
    cardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const goToStep = (step: number) => {
    if (!accountHolderName && legalName) setAccountHolderName(legalName);
    if (!payoutCountry && country) setPayoutCountry(country);
    setCurrentStep(step);
    setFurthestStep((prev) => Math.max(prev, step));
    scrollToCard();
  };

  const goToNextStep = () => {
    const firstInvalid = fieldChecks.find((c) => c.step === currentStep && c.error);
    if (firstInvalid) {
      setShowErrors((prev) => ({ ...prev, [currentStep]: true }));
      document.getElementById(firstInvalid.id)?.focus();
      return;
    }
    goToStep(currentStep + 1);
  };

  const jumpToMissing = (step: number, id: string) => {
    setShowErrors((prev) => ({ ...prev, [step]: true }));
    setCurrentStep(step);
    requestAnimationFrame(() => document.getElementById(id)?.focus());
  };

  const currentErrorCount = showErrors[currentStep]
    ? fieldChecks.filter((c) => c.step === currentStep && c.error).length
    : 0;

  const step = STEPS[currentStep - 1];

  return (
    <div
      ref={cardRef}
      className="form-surface-light scroll-mt-28 overflow-hidden rounded-2xl border border-zinc-200 bg-white text-foreground shadow-2xl shadow-black/40"
    >
      {/* Progress stepper */}
      <div className="border-b border-zinc-200 px-5 py-5 sm:px-8">
        <ol className="flex items-center gap-2 sm:gap-3">
          {STEPS.map((s, idx) => {
            const isActive = s.num === currentStep;
            const isDone = s.num !== currentStep && stepValid(s.num) && s.num < furthestStep + 1;
            const reachable = s.num <= furthestStep;
            return (
              <li key={s.num} className="flex flex-1 items-center gap-2 sm:gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => reachable && goToStep(s.num)}
                  disabled={!reachable}
                  aria-current={isActive ? "step" : undefined}
                  className={cn(
                    "group flex min-w-0 items-center gap-3 rounded-lg p-1 -m-1 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-purple/50",
                    reachable ? "cursor-pointer" : "cursor-not-allowed"
                  )}
                >
                  <span
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold transition-colors",
                      isActive
                        ? "bg-neon-purple text-white"
                        : isDone
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-zinc-100 text-muted-foreground"
                    )}
                  >
                    {isDone ? <Check className="h-4 w-4 stroke-[3]" /> : s.num}
                  </span>
                  <span className="hidden min-w-0 sm:block">
                    <span
                      className={cn(
                        "block truncate text-sm font-medium",
                        isActive ? "text-foreground" : "text-muted-foreground group-enabled:group-hover:text-foreground"
                      )}
                    >
                      {s.title}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{s.desc}</span>
                  </span>
                </button>
                {idx < STEPS.length - 1 && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-px flex-1 min-w-4",
                      s.num < furthestStep ? "bg-violet-400" : "bg-zinc-200"
                    )}
                  />
                )}
              </li>
            );
          })}
        </ol>
        <p className="mt-3 text-xs text-muted-foreground sm:hidden">
          Step {currentStep} of 3 · {step.title}
        </p>
      </div>

      {/* All steps stay in the DOM (hidden when inactive) so FormData captures every field at submission. */}
      <form
        id="seller-application-form"
        noValidate
        onSubmit={(e) => e.preventDefault()}
        className="px-5 py-7 sm:px-8 sm:py-8"
      >
        <div className="mb-8 flex flex-col-reverse items-start gap-3 sm:flex-row sm:justify-between sm:gap-4">
          <div>
            <h2 className="text-xl font-semibold text-foreground sm:text-2xl">{step.heading}</h2>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground">
              {step.intro}
            </p>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-zinc-100 hover:text-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Start over
          </button>
        </div>

        {/* STEP 1: Personal & Store Profile */}
        <div className={currentStep === 1 ? "space-y-10 animate-in fade-in duration-300" : "hidden"}>
          <section className="space-y-5">
            <SectionTitle>About you</SectionTitle>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                id="legal_name"
                label="Legal full name"
                required
                hint="As shown on your government ID."
                error={errorFor("legal_name")}
              >
                <Input
                  id="legal_name"
                  name="legal_name"
                  autoComplete="name"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  placeholder="Alexander John Doe"
                  aria-invalid={!!errorFor("legal_name")}
                  className={cn(inputClass, errorFor("legal_name") && errorInputClass)}
                />
              </Field>

              <Field
                id="email"
                label="Contact email"
                required
                hint="Order alerts and payout confirmations go here."
                error={errorFor("email")}
              >
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="seller@yourdomain.com"
                  aria-invalid={!!errorFor("email")}
                  className={cn(inputClass, errorFor("email") && errorInputClass)}
                />
              </Field>

              <Field id="phone" label="Mobile number" hint="For urgent order notifications.">
                <Input
                  id="phone"
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+94 77 123 4567"
                  className={inputClass}
                />
              </Field>

              <Field id="country" label="Country of residence" required error={errorFor("country")}>
                <Input
                  id="country"
                  name="country"
                  autoComplete="country-name"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="Sri Lanka"
                  aria-invalid={!!errorFor("country")}
                  className={cn(inputClass, errorFor("country") && errorInputClass)}
                />
              </Field>
            </div>
          </section>

          <section className="space-y-5">
            <SectionTitle>Your store</SectionTitle>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                id="store_name"
                label="Store name"
                required
                hint="Shown to buyers on your listings and profile."
                error={errorFor("store_name")}
              >
                <Input
                  id="store_name"
                  name="store_name"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="Apex Digital Vault"
                  aria-invalid={!!errorFor("store_name")}
                  className={cn(inputClass, errorFor("store_name") && errorInputClass)}
                />
              </Field>

              <Field id="seller_type" label="Selling as" required hint="Individuals are fully supported.">
                <Select value={sellerType} onValueChange={setSellerType}>
                  <SelectTrigger id="seller_type" className={cn(inputClass, "w-full dark:bg-white dark:hover:bg-zinc-50")}>
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent className="form-surface-light">
                    <SelectItem value="individual">Individual</SelectItem>
                    <SelectItem value="registered_business">Registered business</SelectItem>
                  </SelectContent>
                </Select>
                <input type="hidden" name="seller_type" value={sellerType} />
              </Field>
            </div>

            <fieldset className="space-y-3 pt-1">
              <legend className="flex w-full items-baseline justify-between text-sm font-medium text-foreground">
                <span>
                  What will you sell?<span className="text-red-600" aria-hidden="true"> *</span>
                </span>
                <span className="text-xs font-normal text-muted-foreground">
                  {selectedCategories.length} selected
                </span>
              </legend>

              <div className="grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2 lg:grid-cols-3">
                {CATEGORIES.map((cat, idx) => {
                  const isChecked = selectedCategories.includes(cat.id);
                  const Icon = cat.icon;
                  return (
                    <label
                      key={cat.id}
                      className={cn(
                        "relative flex cursor-pointer select-none items-start gap-3 rounded-xl border p-3.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-neon-purple/50",
                        isChecked
                          ? "border-violet-500 bg-violet-50"
                          : "border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50"
                      )}
                    >
                      <input
                        id={`category-${idx}`}
                        type="checkbox"
                        name="product_categories"
                        value={cat.id}
                        checked={isChecked}
                        onChange={() => toggleCategory(cat.id)}
                        className="sr-only"
                      />
                      <Icon
                        className={cn(
                          "mt-0.5 h-4 w-4 shrink-0",
                          isChecked ? "text-violet-600" : "text-muted-foreground"
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-foreground">{cat.label}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">{cat.desc}</span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                          isChecked ? "border-violet-600 bg-violet-600 text-white" : "border-zinc-300 bg-white"
                        )}
                      >
                        {isChecked && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>
                    </label>
                  );
                })}
              </div>
              {errorFor("category-0") && (
                <p className="flex items-center gap-1.5 text-xs text-red-600">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  {errorFor("category-0")}
                </p>
              )}
            </fieldset>
          </section>
        </div>

        {/* STEP 2: Identity & Fulfilment */}
        <div className={currentStep === 2 ? "space-y-10 animate-in fade-in duration-300" : "hidden"}>
          <section className="space-y-5">
            <SectionTitle>Identity</SectionTitle>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                id="date_of_birth"
                label="Date of birth"
                required
                hint="You must be 18 or older to sell on EZKEY."
                error={errorFor("date_of_birth")}
              >
                <Input
                  id="date_of_birth"
                  name="date_of_birth"
                  type="date"
                  autoComplete="bday"
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  aria-invalid={!!errorFor("date_of_birth")}
                  className={cn(inputClass, "[color-scheme:light]", errorFor("date_of_birth") && errorInputClass)}
                />
              </Field>

              <Field id="document_type" label="ID document you will scan" required hint="Have it with you for the last step.">
                <Select value={documentType} onValueChange={setDocumentType}>
                  <SelectTrigger id="document_type" className={cn(inputClass, "w-full dark:bg-white dark:hover:bg-zinc-50")}>
                    <SelectValue placeholder="Select ID document" />
                  </SelectTrigger>
                  <SelectContent className="form-surface-light">
                    <SelectItem value="national_id">National ID card (NIC)</SelectItem>
                    <SelectItem value="driving_license">Driver&apos;s license</SelectItem>
                    <SelectItem value="passport">Passport</SelectItem>
                  </SelectContent>
                </Select>
                <input type="hidden" name="document_type" value={documentType} />
              </Field>

              <Field id="residential_address" label="Home or business address" className="sm:col-span-2">
                <Input
                  id="residential_address"
                  name="residential_address"
                  autoComplete="street-address"
                  value={residentialAddress}
                  onChange={(e) => setResidentialAddress(e.target.value)}
                  placeholder="Street, city, postal code, country"
                  className={inputClass}
                />
              </Field>
            </div>
          </section>

          {sellerType === "registered_business" && (
            <section className="space-y-5">
              <SectionTitle>
                <span className="inline-flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  Business details
                </span>
              </SectionTitle>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field id="business_name" label="Registered company name">
                  <Input
                    id="business_name"
                    name="business_name"
                    autoComplete="organization"
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="Apex Digital LLC"
                    className={inputClass}
                  />
                </Field>
                <Field id="registration_number" label="Registration or tax number">
                  <Input
                    id="registration_number"
                    name="registration_number"
                    value={registrationNumber}
                    onChange={(e) => setRegistrationNumber(e.target.value)}
                    placeholder="EIN, VAT or company number"
                    className={inputClass}
                  />
                </Field>
              </div>
            </section>
          )}

          <section className="space-y-5">
            <SectionTitle>Delivery</SectionTitle>
            <Field
              id="delivery_plan"
              label="How will you source and deliver orders?"
              required
              hint="For example: automatic delivery from EZKEY's key vault, or manual delivery within a set time."
              error={errorFor("delivery_plan")}
            >
              <Textarea
                id="delivery_plan"
                name="delivery_plan"
                rows={4}
                value={deliveryPlan}
                onChange={(e) => setDeliveryPlan(e.target.value)}
                placeholder="Describe where your keys come from, how you stock them and how buyers receive them."
                aria-invalid={!!errorFor("delivery_plan")}
                className={cn(
                  "bg-white border-zinc-300 text-sm text-foreground placeholder:text-zinc-400 focus-visible:border-violet-500 focus-visible:ring-violet-500/30",
                  errorFor("delivery_plan") && errorInputClass
                )}
              />
            </Field>
          </section>

          <div className="flex items-start gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-sm">
            <Camera className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <p className="leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">Next up: a quick camera check.</span>{" "}
              In the last step Didit will ask you to photograph your ID and take a short selfie video.
              Good lighting helps.
            </p>
          </div>
        </div>

        {/* STEP 3: Payout, Review & Agreement */}
        <div className={currentStep === 3 ? "space-y-10 animate-in fade-in duration-300" : "hidden"}>
          <section className="space-y-5">
            <SectionTitle>Where should we send your earnings?</SectionTitle>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="payout_method" label="Payout method" required>
                <Select value={payoutMethod} onValueChange={setPayoutMethod}>
                  <SelectTrigger id="payout_method" className={cn(inputClass, "w-full dark:bg-white dark:hover:bg-zinc-50")}>
                    <SelectValue placeholder="Select payout method" />
                  </SelectTrigger>
                  <SelectContent className="form-surface-light">
                    <SelectItem value="bank_transfer">Local bank transfer</SelectItem>
                    <SelectItem value="paypal">PayPal</SelectItem>
                    <SelectItem value="stripe">Stripe Connect</SelectItem>
                  </SelectContent>
                </Select>
                <input type="hidden" name="payout_method" value={payoutMethod} />
              </Field>

              <Field id="payout_country" label="Payout account country" required error={errorFor("payout_country")}>
                <Input
                  id="payout_country"
                  name="payout_country"
                  value={payoutCountry}
                  onChange={(e) => setPayoutCountry(e.target.value)}
                  placeholder="Sri Lanka"
                  aria-invalid={!!errorFor("payout_country")}
                  className={cn(inputClass, errorFor("payout_country") && errorInputClass)}
                />
              </Field>

              <Field
                id="account_holder_name"
                label="Account holder name"
                required
                hint="Must match your verified name or business, or the payout will be held for review."
                error={errorFor("account_holder_name")}
                className="sm:col-span-2"
              >
                <Input
                  id="account_holder_name"
                  name="account_holder_name"
                  value={accountHolderName}
                  onChange={(e) => setAccountHolderName(e.target.value)}
                  placeholder="Name on the payout account"
                  aria-invalid={!!errorFor("account_holder_name")}
                  className={cn(inputClass, errorFor("account_holder_name") && errorInputClass)}
                />
              </Field>
            </div>
          </section>

          {/* Review */}
          <section className="space-y-4">
            <SectionTitle>Check your details</SectionTitle>
            <dl className="grid gap-px overflow-hidden rounded-xl border border-zinc-200 bg-zinc-200 sm:grid-cols-2">
              {[
                {
                  term: "Applicant",
                  value: legalName,
                  sub: [email, country].filter(Boolean).join(" · "),
                  step: 1,
                },
                {
                  term: "Store",
                  value: storeName,
                  sub: `${sellerType === "registered_business" ? "Registered business" : "Individual"} · ${
                    selectedCategories.join(", ") || "No categories"
                  }`,
                  step: 1,
                },
                {
                  term: "Identity",
                  value: dateOfBirth ? `Born ${dateOfBirth}` : "",
                  sub: DOCUMENT_LABELS[documentType],
                  step: 2,
                },
                {
                  term: "Payout",
                  value: accountHolderName,
                  sub: `${PAYOUT_LABELS[payoutMethod]}${payoutCountry ? ` · ${payoutCountry}` : ""}`,
                  step: 3,
                },
              ].map((row) => (
                <div
                  key={row.term}
                  className="flex items-start justify-between gap-3 bg-white p-4"
                >
                  <div className="min-w-0">
                    <dt className="text-xs text-muted-foreground">{row.term}</dt>
                    <dd className="mt-1 truncate text-sm font-medium text-foreground">
                      {row.value || <span className="font-normal text-muted-foreground">Not filled in</span>}
                    </dd>
                    {row.sub && <dd className="mt-0.5 truncate text-xs text-muted-foreground">{row.sub}</dd>}
                  </div>
                  {row.step !== 3 && (
                    <button
                      type="button"
                      onClick={() => goToStep(row.step)}
                      className="shrink-0 text-xs font-medium text-violet-600 hover:underline"
                    >
                      Edit
                    </button>
                  )}
                </div>
              ))}
            </dl>
          </section>

          {/* Seller rules */}
          <fieldset className="space-y-3">
            <legend className="flex w-full items-baseline justify-between gap-3">
              <span className="text-base font-semibold text-foreground">Seller rules</span>
              <button
                type="button"
                onClick={handleSelectAllRules}
                className="text-xs font-medium text-violet-600 hover:underline"
              >
                {allRulesAccepted ? "Clear all" : "Accept all"}
              </button>
            </legend>
            <div
              id="rules"
              tabIndex={-1}
              className="divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200 focus:outline-none"
            >
              {SELLER_RULES.map((rule) => {
                const isChecked = acceptedRules.includes(rule);
                return (
                  <label
                    key={rule}
                    className="flex cursor-pointer select-none items-start gap-3 px-4 py-3 text-sm transition-colors hover:bg-zinc-50"
                  >
                    <input
                      type="checkbox"
                      name="seller_rules"
                      value={rule}
                      checked={isChecked}
                      onChange={() => toggleRule(rule)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[#8b5cf6]"
                    />
                    <span className={cn("leading-relaxed", isChecked ? "text-foreground" : "text-muted-foreground")}>
                      {rule}
                    </span>
                  </label>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              {acceptedRules.length} of {SELLER_RULES.length} accepted
            </p>
          </fieldset>

          {/* KYC consent */}
          <label className="flex cursor-pointer select-none items-start gap-3 rounded-xl border border-zinc-200 p-4 text-sm">
            <input
              id="kyc_consent"
              type="checkbox"
              name="kyc_consent"
              value="yes"
              checked={kycConsent}
              onChange={(e) => setKycConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#8b5cf6]"
            />
            <span className="leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">I agree to the identity check.</span>{" "}
              EZKEY may send my application to Didit for face matching, ID document checks and fraud
              screening, and I will follow the EZKEY merchant terms.
            </span>
          </label>

          {/* What is left before submitting */}
          {missingItems.length > 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
              <p className="text-sm font-medium text-foreground">
                {missingItems.length === 1 ? "1 thing left" : `${missingItems.length} things left`} before you can verify
              </p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {missingItems.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => jumpToMissing(item.step, item.id)}
                      className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-zinc-100 hover:text-foreground"
                    >
                      {item.label}
                      {item.step !== currentStep && <span className="text-zinc-400"> · step {item.step}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <p className="leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground">Everything is filled in.</span>{" "}
                Starting verification opens Didit&apos;s camera check. It usually takes 2 to 5 minutes, then an
                EZKEY admin approves your store.
              </p>
            </div>
          )}
        </div>
      </form>

      {/* Action bar */}
      <div className="flex flex-col-reverse gap-3 border-t border-zinc-200 bg-zinc-50 px-5 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-8">
        <div>
          {currentStep > 1 && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => goToStep(currentStep - 1)}
              className="h-11 w-full px-4 text-muted-foreground hover:text-foreground sm:w-auto"
            >
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back
            </Button>
          )}
        </div>

        {currentStep < 3 ? (
          <div className="flex flex-col items-stretch gap-2 sm:items-end">
            <Button
              type="button"
              onClick={goToNextStep}
              className="h-11 bg-[#7c3aed] px-6 text-sm font-semibold text-white hover:bg-[#6d28d9]"
            >
              Continue
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
            {currentErrorCount > 0 && (
              <p className="text-xs text-red-600" role="status">
                {currentErrorCount === 1 ? "1 field needs attention" : `${currentErrorCount} fields need attention`} above.
              </p>
            )}
          </div>
        ) : (
          <DiditKycButton formId="seller-application-form" />
        )}
      </div>
    </div>
  );
}
