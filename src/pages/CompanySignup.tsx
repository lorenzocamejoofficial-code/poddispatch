import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Truck, ArrowLeft, Shield, FileText, Lock } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { US_STATES } from "@/lib/us-states";
import { isValidNpi, NPI_INVALID_MESSAGE } from "@/lib/npi-luhn";
import { PCRTooltip } from "@/components/pcr/PCRTooltip";
import { normalizePhone } from "@/lib/phone";

const AGREEMENTS = [
  {
    key: "terms_of_service",
    label: "I agree to the",
    linkText: "Terms of Service",
    linkTab: "terms",
    icon: FileText,
    summary:
      "You agree to use PodDispatch in accordance with our operating guidelines, acceptable use policies, and service limitations.",
  },
  {
    key: "privacy_policy",
    label: "I agree to the",
    linkText: "Privacy Policy",
    linkTab: "privacy",
    icon: Lock,
    summary:
      "We collect only the data necessary to provide the service. Your company's patient data is encrypted and never shared with third parties.",
  },
  {
    key: "hipaa_responsibilities",
    label: "I accept the",
    linkText: "Customer Security & HIPAA Responsibilities",
    linkTab: "baa",
    icon: Shield,
    summary:
      "You acknowledge your responsibility to maintain HIPAA compliance within your organization, including proper user access controls, device security, and workforce training.",
  },
] as const;

export default function CompanySignup() {
  const navigate = useNavigate();
  // Restore from sessionStorage so the form survives a side trip to /legal
  const saved = (() => {
    try { return JSON.parse(sessionStorage.getItem("signup_draft") || "{}"); } catch { return {}; }
  })();
  const [step, setStep] = useState<"info" | "profile" | "agreements" | "confirm">(saved.step || "info");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [emailExists, setEmailExists] = useState(false);
  const [npiExists, setNpiExists] = useState(false);
  const [checking, setChecking] = useState(false);

  // Step 1: Account fields
  const [companyName, setCompanyName] = useState(saved.companyName || "");
  const [fullName, setFullName] = useState(saved.fullName || "");
  const [email, setEmail] = useState(saved.email || "");
  const [phone, setPhone] = useState(saved.phone || "");
  const [password, setPassword] = useState(saved.password || "");
  const [confirmPassword, setConfirmPassword] = useState(saved.confirmPassword || "");

  // Step 2: Company profile fields
  const [npiNumber, setNpiNumber] = useState(saved.npiNumber || "");
  const [einNumber, setEinNumber] = useState(saved.einNumber || "");
  const [stateOfOperation, setStateOfOperation] = useState(saved.stateOfOperation || "");
  const [serviceAreaType, setServiceAreaType] = useState(saved.serviceAreaType || "");
  const [addressStreet, setAddressStreet] = useState(saved.addressStreet || "");
  const [addressCity, setAddressCity] = useState(saved.addressCity || "");
  const [addressZip, setAddressZip] = useState(saved.addressZip || "");
  const [truckCount, setTruckCount] = useState(saved.truckCount || "");
  const [payerMix, setPayerMix] = useState(saved.payerMix || { medicare: 40, medicaid: 30, facility: 20, private: 10 });

  // Optional context fields
  const [currentSoftware, setCurrentSoftware] = useState(saved.currentSoftware || "");
  const [yearsInOperation, setYearsInOperation] = useState(saved.yearsInOperation || "");
  const [hasInhouseBiller, setHasInhouseBiller] = useState(!!saved.hasInhouseBiller);
  const [hipaaPrivacyOfficer, setHipaaPrivacyOfficer] = useState(saved.hipaaPrivacyOfficer || "");

  // Agreements
  const [accepted, setAccepted] = useState<Record<string, boolean>>(saved.accepted || {
    terms_of_service: false,
    privacy_policy: false,
    hipaa_responsibilities: false,
  });

  // Persist draft so users can step out to read a legal doc and return
  useEffect(() => {
    const draft = {
      step, companyName, fullName, email, phone, password, confirmPassword,
      npiNumber, einNumber, stateOfOperation, serviceAreaType,
      addressStreet, addressCity, addressZip, truckCount, payerMix,
      currentSoftware, yearsInOperation, hasInhouseBiller, hipaaPrivacyOfficer,
      accepted,
    };
    try { sessionStorage.setItem("signup_draft", JSON.stringify(draft)); } catch { /* ignore */ }
  }, [step, companyName, fullName, email, phone, password, confirmPassword,
      npiNumber, einNumber, stateOfOperation, serviceAreaType,
      addressStreet, addressCity, addressZip, truckCount, payerMix,
      currentSoftware, yearsInOperation, hasInhouseBiller, hipaaPrivacyOfficer,
      accepted]);

  const allAccepted = AGREEMENTS.every((a) => accepted[a.key]);
  const payerTotal = payerMix.medicare + payerMix.medicaid + payerMix.facility + payerMix.private;

  const validateInfo = async () => {
    setError("");
    setEmailExists(false);
    if (!companyName.trim()) return setError("Dispatch name is required.");
    if (!fullName.trim()) return setError("Your full name is required.");
    if (!email.trim()) return setError("Email is required.");
    if (!password || password.length < 8)
      return setError("Password must be at least 8 characters.");
    if (password !== confirmPassword) return setError("Passwords do not match.");
    setChecking(true);
    try {
      const { data } = await supabase.functions.invoke(
        "check-signup-availability",
        { body: { email: email.trim() } }
      );
      if (data?.emailExists) {
        setEmailExists(true);
        setChecking(false);
        return;
      }
    } catch (e) {
      console.warn("availability check failed, advancing:", e);
    }
    setChecking(false);
    setStep("profile");
  };

  const validateProfile = async () => {
    setError("");
    setNpiExists(false);
    if (!npiNumber.trim()) return setError("NPI number is required.");
    if (npiNumber.trim().length !== 10 || !/^\d{10}$/.test(npiNumber.trim()))
      return setError("NPI number must be exactly 10 digits.");
    if (!isValidNpi(npiNumber.trim())) return setError(NPI_INVALID_MESSAGE);
    const einDigits = einNumber.replace(/\D/g, "");
    if (!einDigits) return setError("EIN (Tax ID) is required.");
    if (einDigits.length !== 9) return setError("EIN must be exactly 9 digits (format XX-XXXXXXX).");
    if (!stateOfOperation) return setError("State of operation is required.");
    if (!addressStreet.trim()) return setError("Street address is required.");
    if (!addressCity.trim()) return setError("City is required.");
    if (!/^\d{5}$/.test(addressZip.trim())) return setError("ZIP code must be exactly 5 digits.");
    if (!serviceAreaType) return setError("Service area type is required.");
    if (!truckCount || parseInt(truckCount) < 1) return setError("Number of active trucks is required.");
    if (payerTotal !== 100) return setError(`Payer mix must add up to 100%. Currently ${payerTotal}%.`);
    setChecking(true);
    try {
      const { data } = await supabase.functions.invoke(
        "check-signup-availability",
        { body: { npi: npiNumber.trim() } }
      );
      if (data?.npiExists) {
        setNpiExists(true);
        setError("A company with this NPI is already registered.");
        setChecking(false);
        return;
      }
    } catch (e) {
      console.warn("availability check failed, advancing:", e);
    }
    setChecking(false);
    setStep("agreements");
  };

  const updatePayerSlider = (key: keyof typeof payerMix, value: number) => {
    setPayerMix(prev => ({ ...prev, [key]: value }));
  };

  const handleSubmit = async () => {
    setError("");
    setEmailExists(false);
    setLoading(true);

    try {
      const { data, error: fnError } = await supabase.functions.invoke(
        "company-signup",
        {
          body: {
            email: email.trim(),
            password,
            fullName: fullName.trim(),
            companyName: companyName.trim(),
            phone: normalizePhone(phone),
            agreements: accepted,
            clientIp: null,
            npiNumber: npiNumber.trim(),
            einNumber: einNumber.replace(/\D/g, ""),
            stateOfOperation,
            serviceAreaType,
            addressStreet: addressStreet.trim(),
            addressCity: addressCity.trim(),
            addressZip: addressZip.trim(),
            truckCount: parseInt(truckCount),
            payerMix,
            currentSoftware: currentSoftware || null,
            yearsInOperation: yearsInOperation ? parseInt(yearsInOperation) : null,
            hasInhouseBiller,
            hipaaPrivacyOfficer: hipaaPrivacyOfficer.trim() || null,
          },
        }
      );

      if (fnError) {
        // FunctionsHttpError exposes the response body via .context. Prefer the
        // JSON body's `error`/`code` over the generic "non-2xx status code" message.
        let body: any = null;
        try {
          const ctx: any = (fnError as any).context;
          if (ctx && typeof ctx.json === "function") body = await ctx.json();
          else if (ctx && typeof ctx.text === "function") body = JSON.parse(await ctx.text());
          else body = JSON.parse(fnError.message);
        } catch { /* body stays null */ }
        if (body?.code === "email_exists") {
          setEmailExists(true);
          setStep("info");
          setLoading(false);
          return;
        }
        if (body?.code === "npi_exists") {
          setNpiExists(true);
          throw new Error("A company with this NPI is already registered.");
        }
        throw new Error(body?.error || fnError.message);
      }

      if (data?.error) {
        if (data?.code === "email_exists") {
          setEmailExists(true);
          setStep("info");
          setLoading(false);
          return;
        }
        throw new Error(data.error);
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError) throw new Error(signInError.message);
      try { sessionStorage.removeItem("signup_draft"); } catch { /* ignore */ }
      navigate("/pending-approval");
    } catch (err: any) {
      setError(err.message || "Something went wrong. Please try again.");
    }
    setLoading(false);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md">
        {/* Header */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-lg bg-primary">
            <Truck className="h-7 w-7 text-primary-foreground" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Create Your Dispatch
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            PodDispatch Founding — $799/mo
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        )}

        {emailExists && (
          <div className="mb-4 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            <p>An account with this email already exists. Please sign in instead.</p>
            <Link
              to={`/login?email=${encodeURIComponent(email.trim())}`}
              className="mt-2 inline-block font-medium text-primary hover:underline"
            >
              Go to Sign In →
            </Link>
          </div>
        )}

        {/* Progress indicator */}
        <div className="flex gap-1 mb-6">
          {["info", "profile", "agreements", "confirm"].map((s, i) => (
            <div key={s} className={`h-1 flex-1 rounded-full transition-colors ${
              ["info", "profile", "agreements", "confirm"].indexOf(step) >= i
                ? "bg-primary"
                : "bg-muted"
            }`} />
          ))}
        </div>

        {/* Step 1: Account Info */}
        {step === "info" && (
          <div className="space-y-4">
            <a href="https://thepoddispatch.com/pricing" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-3 w-3" /> Back to pricing
            </a>
            <p className="text-sm font-medium text-foreground">Step 1 of 4 — Account Information</p>
            <div className="space-y-2">
              <Label>Dispatch Name</Label>
              <Input value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="Acme Ambulance LLC" />
            </div>
            <div className="space-y-2">
              <Label>Your Full Name</Label>
              <Input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Jane Doe" />
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input
                type="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); if (emailExists) setEmailExists(false); }}
                placeholder="you@company.com"
                aria-invalid={emailExists}
                className={emailExists ? "border-destructive focus-visible:ring-destructive" : ""}
              />
            </div>
            <div className="space-y-2">
              <Label>Phone (optional)</Label>
              <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(555) 123-4567" />
            </div>
            <div className="space-y-2">
              <Label>Password</Label>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Min 8 characters" />
            </div>
            <div className="space-y-2">
              <Label>Confirm Password</Label>
              <Input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Re-enter password" />
            </div>
            <Button className="w-full" onClick={validateInfo} disabled={checking}>
              {checking ? "Checking..." : "Continue"}
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              Already have an account?{" "}
              <Link to="/login" className="text-primary hover:underline">Sign in</Link>
            </p>
          </div>
        )}

        {/* Step 2: Company Profile */}
        {step === "profile" && (
          <div className="space-y-4">
            <button onClick={() => setStep("info")} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-3 w-3" /> Back
            </button>
            <p className="text-sm font-medium text-foreground">Step 2 of 4 — Dispatch Profile</p>

            <div className="space-y-2">
              <Label>NPI Number *<PCRTooltip text="Your 10-digit National Provider Identifier issued by CMS. Required on every Medicare/Medicaid claim. Find it on your NPPES record or your last remittance." /></Label>
              <Input
                value={npiNumber}
                onChange={(e) => { setNpiNumber(e.target.value.replace(/\D/g, "").slice(0, 10)); if (npiExists) setNpiExists(false); }}
                placeholder="1234567890"
                maxLength={10}
                aria-invalid={npiExists}
                className={npiExists ? "border-destructive focus-visible:ring-destructive" : ""}
              />
              <p className="text-xs text-muted-foreground">Your 10-digit National Provider Identifier</p>
            </div>

            <div className="space-y-2">
              <Label>EIN (Tax ID) *<PCRTooltip text="Your 9-digit IRS Employer Identification Number. Used on 1099s and on every billing claim so payers know who to remit payment to." /></Label>
              <Input
                value={einNumber}
                onChange={(e) => {
                  const raw = e.target.value.replace(/\D/g, "").slice(0, 9);
                  // Auto-format as XX-XXXXXXX once they have at least 3 digits
                  setEinNumber(raw.length > 2 ? `${raw.slice(0, 2)}-${raw.slice(2)}` : raw);
                }}
                placeholder="12-3456789"
                maxLength={10}
              />
              <p className="text-xs text-muted-foreground">Your 9-digit Employer Identification Number (used for billing)</p>
            </div>

            <div className="space-y-2">
              <Label>State of Operation *<PCRTooltip text="The state your company is licensed and primarily operates in. Sets the default Medicaid plan and state-specific compliance rules." /></Label>
              <Select value={stateOfOperation} onValueChange={setStateOfOperation}>
                <SelectTrigger><SelectValue placeholder="Select state" /></SelectTrigger>
                <SelectContent>
                  {US_STATES.map(s => (
                    <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Business Street Address *<PCRTooltip text="Your physical business address on file with CMS. Appears on claims, invoices, and legal agreements (TOS, BAA)." /></Label>
              <Input
                value={addressStreet}
                onChange={(e) => setAddressStreet(e.target.value)}
                placeholder="123 Main St"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-2">
                <Label>City *<PCRTooltip text="City of your physical business address. Must match what is on file with CMS / NPPES." /></Label>
                <Input
                  value={addressCity}
                  onChange={(e) => setAddressCity(e.target.value)}
                  placeholder="Atlanta"
                />
              </div>
              <div className="space-y-2">
                <Label>ZIP Code *<PCRTooltip text="Your 5-digit business ZIP. CMS uses this to set your Medicare ambulance fee schedule tier (urban, rural, or super-rural), which directly affects your reimbursement rates." /></Label>
                <Input
                  value={addressZip}
                  onChange={(e) => setAddressZip(e.target.value.replace(/\D/g, "").slice(0, 5))}
                  placeholder="30303"
                  maxLength={5}
                  inputMode="numeric"
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground -mt-2">
              Your ZIP determines the correct Medicare ambulance fee schedule (urban / rural / super-rural) for your locality.
            </p>

            <div className="space-y-2">
              <Label>Service Area Type *<PCRTooltip text="Urban, suburban, or rural. Determines which Medicare ambulance rate tier applies. Rural and super-rural areas receive higher mileage reimbursement." /></Label>
              <Select value={serviceAreaType} onValueChange={setServiceAreaType}>
                <SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="urban">Urban</SelectItem>
                  <SelectItem value="suburban">Suburban</SelectItem>
                  <SelectItem value="rural">Rural</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Determines which Medicare rate tier applies</p>
            </div>

            <div className="space-y-2">
              <Label>Number of Active Trucks *<PCRTooltip text="How many ambulances you currently run in service. Used to size your account and recommend the right subscription tier. You can add or remove trucks anytime after signup." /></Label>
              <Input type="number" min="1" max="200" value={truckCount} onChange={(e) => setTruckCount(e.target.value)} placeholder="e.g. 5" />
            </div>

            <div className="space-y-3">
              <Label>Primary Payer Mix *<PCRTooltip text="Roughly what percentage of your trips are billed to each payer type. Medicare/Medicaid are government payers; Facility Contract means you bill a hospital or SNF directly; Private Pay means the patient pays out of pocket. Estimates are fine — this does not affect billing." /></Label>
              <p className="text-xs text-muted-foreground">
                Estimate the percentage of your patients covered by each payer type. This helps us understand your business and does not affect billing calculations. If you are unsure, enter your best estimate — you can update this later.
                {payerTotal !== 100 && (
                  <span className="text-destructive font-medium"> Currently {payerTotal}%</span>
                )}
                {payerTotal === 100 && (
                  <span className="text-[hsl(var(--status-green))] font-medium"> ✓ 100%</span>
                )}
              </p>
              {(["medicare", "medicaid", "facility", "private"] as const).map(key => (
                <div key={key} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="capitalize">{key === "private" ? "Private Pay" : key === "facility" ? "Facility Contract" : key}</span>
                    <span className="font-medium">{payerMix[key]}%</span>
                  </div>
                  <Slider
                    value={[payerMix[key]]}
                    onValueChange={([v]) => updatePayerSlider(key, v)}
                    max={100}
                    step={5}
                    className="w-full"
                  />
                </div>
              ))}
            </div>

            {/* Optional context fields */}
            <div className="border-t pt-4 space-y-3">
              <p className="text-xs text-muted-foreground font-medium">Optional — helps us review your application faster</p>

              <div className="space-y-2">
                <Label>Current Software<PCRTooltip text="What you use today to dispatch, chart, or bill. Helps us prepare the right migration path so we can import your existing patients, trips, and claims." /></Label>
                <Select value={currentSoftware} onValueChange={setCurrentSoftware}>
                  <SelectTrigger><SelectValue placeholder="Select current software" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="angeltrack">AngelTrack</SelectItem>
                    <SelectItem value="billing_company_only">Billing Company Only</SelectItem>
                    <SelectItem value="emscharts">emsCharts</SelectItem>
                    <SelectItem value="eso">ESO</SelectItem>
                    <SelectItem value="imagetrend">ImageTrend</SelectItem>
                    <SelectItem value="manual_spreadsheet">Manual / Spreadsheet</SelectItem>
                    <SelectItem value="nemsis">NEMSIS Compatible System</SelectItem>
                    <SelectItem value="nuesoft">Nuesoft</SelectItem>
                    <SelectItem value="sansio">Sansio</SelectItem>
                    <SelectItem value="traumasoft">Traumasoft</SelectItem>
                    <SelectItem value="zoll">Zoll</SelectItem>
                    <SelectItem value="zoll_rescue">Zoll Rescue</SelectItem>
                    <SelectItem value="none">None</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Years in Operation<PCRTooltip text="How long your company has been transporting patients. Used only to understand your business — does not affect approval." /></Label>
                <Input type="number" min="0" max="100" value={yearsInOperation} onChange={(e) => setYearsInOperation(e.target.value)} placeholder="e.g. 5" />
              </div>

              <div className="flex items-center gap-3">
                <Checkbox checked={hasInhouseBiller} onCheckedChange={(v) => setHasInhouseBiller(v === true)} id="inhouse-biller" />
                <Label htmlFor="inhouse-biller" className="cursor-pointer text-sm">We have an in-house biller</Label>
                <PCRTooltip text="Check this if someone on your team handles claim submission and AR follow-up. If unchecked, we assume you use an outside billing company and will tailor onboarding accordingly." />
              </div>

              <div className="space-y-2">
                <Label>HIPAA Privacy Officer Name<PCRTooltip text="The person at your company designated as the HIPAA Privacy Officer — responsible for handling PHI complaints, breach response, and workforce training. Required by 45 CFR § 164.530(a). If you don't have one named yet, the owner is typically listed." /></Label>
                <Input value={hipaaPrivacyOfficer} onChange={(e) => setHipaaPrivacyOfficer(e.target.value)} placeholder="Full name" />
              </div>
            </div>

            <Button className="w-full" onClick={validateProfile} disabled={checking}>
              {checking ? "Checking..." : "Continue to Agreements"}
            </Button>
          </div>
        )}

        {/* Step 3: Legal Agreements */}
        {step === "agreements" && (
          <div className="space-y-4">
            <button onClick={() => setStep("profile")} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-3 w-3" /> Back
            </button>
            <p className="text-sm font-medium text-foreground">Step 3 of 4 — Legal Agreements</p>

            <div className="space-y-3">
              {AGREEMENTS.map((agreement) => (
                <div key={agreement.key} className="rounded-lg border bg-card p-4 space-y-2">
                  <div className="flex items-start gap-3">
                    <Checkbox
                      id={agreement.key}
                      checked={accepted[agreement.key]}
                      onCheckedChange={(v) => setAccepted((prev) => ({ ...prev, [agreement.key]: v === true }))}
                      className="mt-0.5"
                    />
                    <div className="flex-1">
                      <Label htmlFor={agreement.key} className="text-sm font-medium cursor-pointer">
                        {agreement.label}{" "}
                        <a
                          href={`/legal?tab=${agreement.linkTab}&from=signup`}
                          className="text-primary hover:underline"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {agreement.linkText}
                        </a>
                      </Label>
                      <Collapsible>
                        <CollapsibleTrigger className="text-xs text-primary hover:underline mt-1">View summary</CollapsibleTrigger>
                        <CollapsibleContent className="mt-2 text-xs text-muted-foreground">{agreement.summary}</CollapsibleContent>
                      </Collapsible>
                    </div>
                    <a
                      href={`/legal?tab=${agreement.linkTab}&from=signup`}
                      onClick={(e) => e.stopPropagation()}
                      className="text-muted-foreground hover:text-primary shrink-0 mt-0.5"
                      aria-label={`Open ${agreement.linkText}`}
                      title={`Open ${agreement.linkText}`}
                    >
                      <agreement.icon className="h-4 w-4" />
                    </a>
                  </div>
                </div>
              ))}
            </div>

            <Button className="w-full" disabled={!allAccepted} onClick={() => setStep("confirm")}>Continue to Review</Button>
          </div>
        )}

        {/* Step 4: Final Confirmation */}
        {step === "confirm" && (
          <div className="space-y-4">
            <button onClick={() => setStep("agreements")} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-3 w-3" /> Back
            </button>
            <p className="text-sm font-medium text-foreground">Step 4 of 4 — Review & Submit</p>

            <div className="rounded-lg border bg-card p-4 space-y-3 text-sm">
              <h3 className="font-semibold text-foreground">Review Your Signup</h3>
              <div className="space-y-1 text-muted-foreground">
                <p><span className="text-foreground font-medium">Dispatch:</span> {companyName}</p>
                <p><span className="text-foreground font-medium">Owner:</span> {fullName}</p>
                <p><span className="text-foreground font-medium">Email:</span> {email}</p>
                <p><span className="text-foreground font-medium">NPI:</span> {npiNumber}</p>
                <p><span className="text-foreground font-medium">EIN:</span> {einNumber}</p>
                <p><span className="text-foreground font-medium">State:</span> {US_STATES.find(s => s.value === stateOfOperation)?.label}</p>
                <p><span className="text-foreground font-medium">Service Area:</span> {serviceAreaType}</p>
                <p><span className="text-foreground font-medium">Trucks:</span> {truckCount}</p>
                <p><span className="text-foreground font-medium">Payer Mix:</span> Medicare {payerMix.medicare}% / Medicaid {payerMix.medicaid}% / Facility {payerMix.facility}% / Private {payerMix.private}%</p>
                {currentSoftware && <p><span className="text-foreground font-medium">Current Software:</span> {currentSoftware}</p>}
                {yearsInOperation && <p><span className="text-foreground font-medium">Years in Operation:</span> {yearsInOperation}</p>}
                <p><span className="text-foreground font-medium">In-house Biller:</span> {hasInhouseBiller ? "Yes" : "No"}</p>
                {hipaaPrivacyOfficer && <p><span className="text-foreground font-medium">HIPAA Privacy Officer:</span> {hipaaPrivacyOfficer}</p>}
                <p><span className="text-foreground font-medium">Plan:</span> PodDispatch Founding — $799/mo (Build Mode — No Payment Required)</p>
              </div>
              <div className="border-t pt-2">
                <p className="text-xs text-muted-foreground">
                  ✅ Terms of Service accepted<br />
                  ✅ Privacy Policy accepted<br />
                  ✅ HIPAA Responsibilities accepted
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs text-muted-foreground">
              <p className="font-medium text-foreground mb-1">What happens next:</p>
              <ol className="list-decimal list-inside space-y-0.5">
                <li>Your account and dispatch will be created</li>
                <li>Your account will be reviewed and activated by the PodDispatch team</li>
                <li>After approval, a guided setup wizard will help you get operational</li>
              </ol>
            </div>

            <Button className="w-full" onClick={handleSubmit} disabled={loading}>
              {loading ? "Creating account..." : "Create Dispatch & Continue"}
            </Button>
          </div>
        )}

        <div className="mt-6 text-center text-xs text-muted-foreground">
          <a href="/legal?tab=terms" className="hover:underline">Terms of Service</a>
          <span className="mx-1.5">·</span>
          <a href="/legal?tab=privacy" className="hover:underline">Privacy Policy</a>
          <span className="mx-1.5">·</span>
          <a href="mailto:support@thepoddispatch.com" className="hover:underline">Contact</a>
        </div>
      </div>
    </div>
  );
}
