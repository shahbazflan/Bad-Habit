import React, { useState, useRef, useEffect, useCallback, Suspense } from 'react';
import { useCart } from '../context/CartContext';
import { useMember } from '../context/MemberContext';
import {
  getProductSubtitle,
  getProductDisplayImage,
  isEditorialProductImage,
} from '../data/products';
import { normalizePhoneToE164, isValidPhoneNumber } from '../utils/phone';
import { BrandLogo } from './BrandLogo';
import type { PolicyType } from './PolicyModal';
import { CleanPlatePicture } from './CleanPlatePicture';
import { SmartImage } from './SmartImage';
import { OverlayPanelSkeleton } from './LabSkeleton';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import {
  trackInitiateCheckout,
  trackPageView,
  trackPurchase,
} from '../utils/metaPixel';

const PolicyModal = lazyWithRetry(() =>
  import('./PolicyModal').then((m) => ({ default: m.PolicyModal }))
);

const VALID_PROVINCES = [
  'Punjab',
  'Sindh',
  'Islamabad Capital Territory',
  'Khyber Pakhtunkhwa',
  'Balochistan',
  'Gilgit-Baltistan',
  'Azad Kashmir',
] as const;

function normalizeCountryValue(raw?: string | null): string {
  const cleaned = String(raw ?? '').trim();
  if (!cleaned || /^(pk|pak|pakistan)$/i.test(cleaned)) {
    return 'Pakistan';
  }
  return cleaned;
}

function normalizeProvinceValue(raw?: string | null, fallback = 'Punjab'): string {
  const cleaned = String(raw ?? '').trim();
  if (!cleaned) return fallback;
  const exact = VALID_PROVINCES.find((p) => p.toLowerCase() === cleaned.toLowerCase());
  if (exact) return exact;

  const lower = cleaned.toLowerCase();
  if (lower === 'sd' || lower.includes('sindh')) return 'Sindh';
  if (lower === 'pb' || lower.includes('punjab')) return 'Punjab';
  if (lower === 'is' || lower === 'ict' || lower.includes('islamabad')) {
    return 'Islamabad Capital Territory';
  }
  if (lower === 'kp' || lower === 'kpk' || lower === 'nwfp' || lower.includes('khyber')) {
    return 'Khyber Pakhtunkhwa';
  }
  if (lower === 'ba' || lower === 'bl' || lower.includes('baloch')) return 'Balochistan';
  if (lower === 'gb' || lower.includes('gilgit')) return 'Gilgit-Baltistan';
  if (lower === 'jk' || lower === 'ajk' || lower.includes('kashmir')) return 'Azad Kashmir';

  return VALID_PROVINCES.includes(fallback as (typeof VALID_PROVINCES)[number])
    ? fallback
    : 'Punjab';
}

export const CheckoutView: React.FC = () => {
  const {
    items,
    rawSubtotal,
    pairCount,
    pairDiscount,
    subtotal,
    isCheckoutOpen,
    setIsCheckoutOpen,
    clearCart,
    setConfirmedOrder,
    updateQuantity,
    removeFromCart,
  } = useCart();

  const {
    member,
    setIsMemberModalOpen,
    syncMemberSnapshot,
    refreshMember,
    hasOrderedIdentity,
    recordOrderedIdentity,
  } = useMember();

  // Contact State
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [sendOrderSummaryToEmail, setSendOrderSummaryToEmail] = useState(true);
  const [marketingConsent, setMarketingConsent] = useState(false);

  // Member First-Order Promo State ('BH-DETECTED')
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromoCode, setAppliedPromoCode] = useState('');
  const [promoDiscount, setPromoDiscount] = useState(0);
  const [promoStatus, setPromoStatus] = useState<string | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [isValidatingPromo, setIsValidatingPromo] = useState(false);

  // Delivery State
  const [country, setCountry] = useState('Pakistan');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [address, setAddress] = useState('');
  const [apartment, setApartment] = useState('');
  const [city, setCity] = useState('');
  const [province, setProvince] = useState('Punjab');
  const [postalCode, setPostalCode] = useState('');
  const [landmark, setLandmark] = useState('');
  const [instructions, setInstructions] = useState('');

  // Shipping Method State
  const [shippingMethodId, setShippingMethodId] = useState<'standard' | 'express'>('standard');

  // Payment Method State ('cod' | 'bank_transfer')
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'bank_transfer'>('cod');
  const [billingSameAsDelivery, setBillingSameAsDelivery] = useState(true);

  // Terms Agreement
  const [agreedToTerms, setAgreedToTerms] = useState(false);

  // UI / Status State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [policyType, setPolicyType] = useState<PolicyType | null>(null);
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false);

  // Idempotency token to prevent duplicate double-clicks on a single checkout submit
  const generateIdempotencyKey = () => `idemp_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());
  const isSubmittingRef = useRef<boolean>(false);
  const promoAbortRef = useRef<AbortController | null>(null);
  const orderAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef<boolean>(true);
  const hasTrackedCheckoutRef = useRef<boolean>(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      promoAbortRef.current?.abort();
      orderAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!isCheckoutOpen) return;
    void import('./OrderConfirmationView').catch(() => {});

    if (!hasTrackedCheckoutRef.current) {
      hasTrackedCheckoutRef.current = true;
      trackPageView('checkout');
      if (items.length > 0) {
        trackInitiateCheckout(items, subtotal);
      }
    }

    if (items.length === 0) return;
    const validateCtrl = new AbortController();
    void fetch('/api/cart/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
      signal: validateCtrl.signal,
    })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (!mountedRef.current) return;
        if (!ok || data?.valid === false) {
          setSubmissionError(data?.error || 'One or more items in your bag are unavailable. Please review your bag.');
        }
      })
      .catch(() => {
        // Authoritative validation still runs on order submit
      });

    return () => validateCtrl.abort();
  }, [isCheckoutOpen, items, subtotal]);

  // Field refs for error autofocus
  const emailRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const countryRef = useRef<HTMLSelectElement>(null);
  const firstNameRef = useRef<HTMLInputElement>(null);
  const lastNameRef = useRef<HTMLInputElement>(null);
  const addressRef = useRef<HTMLInputElement>(null);
  const cityRef = useRef<HTMLInputElement>(null);
  const provinceRef = useRef<HTMLSelectElement>(null);
  const termsRef = useRef<HTMLInputElement>(null);

  // Scroll to top & assign fresh idempotency key whenever checkout opens; pre-fill member info
  useEffect(() => {
    if (isCheckoutOpen) {
      idempotencyKeyRef.current = generateIdempotencyKey();
      window.scrollTo(0, 0);
      if (member) {
        setEmail((prev) => prev || member.email);
        setPhone((prev) => prev || member.phone);
        if (member.displayName && !firstName) {
          const parts = member.displayName.trim().split(/\s+/);
          if (parts[0]) setFirstName(parts[0]);
          if (parts.length > 1 && !lastName) setLastName(parts.slice(1).join(' '));
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCheckoutOpen, member]);

  const effectiveEmail = (email || member?.email || '').trim();
  const effectivePhone = (phone || member?.phone || '').trim();
  const hasUsedFirstOrder = Boolean(
    (member && (member.firstOrderDiscountUsed || member.orderCount > 0)) ||
      hasOrderedIdentity({
        email: effectiveEmail,
        phone: effectivePhone,
        memberId: member?.id,
      })
  );
  const isFirstOrderEligible = Boolean(member && !hasUsedFirstOrder);

  const validatePromoWithServer = useCallback(
    async (rawCode: string) => {
      const cleaned = rawCode.trim().toUpperCase();
      if (!cleaned) {
        setPromoError('Please enter a promo code.');
        setPromoStatus(null);
        return;
      }
      if (hasUsedFirstOrder) {
        setAppliedPromoCode('');
        setPromoDiscount(0);
        setPromoStatus(null);
        setPromoError('Code BH-DETECTED applies to your first order only and has already been used for this account.');
        return;
      }
      promoAbortRef.current?.abort();
      const controller = new AbortController();
      promoAbortRef.current = controller;
      setIsValidatingPromo(true);
      setPromoError(null);
      setPromoStatus(null);
      try {
        const res = await fetch('/api/promo/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            code: cleaned,
            memberId: member?.id,
            email: effectiveEmail,
            phone: normalizePhoneToE164(effectivePhone) || effectivePhone,
            items,
            clientPriorOrderUsed: hasUsedFirstOrder,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!mountedRef.current) return;
        if (!res.ok || !data?.valid) {
          setAppliedPromoCode('');
          setPromoDiscount(0);
          setPromoError(data?.error || 'This code cannot be applied to your order.');
          if (data?.requiresMembership && !member) {
            setPromoError('Become a member and get a flat 10% off on your first order. Join to unlock your code.');
          }
          if (data?.alreadyUsed) {
            recordOrderedIdentity({
              email: effectiveEmail,
              phone: normalizePhoneToE164(effectivePhone) || effectivePhone,
              memberId: member?.id,
            });
          }
          return;
        }
        setAppliedPromoCode(data.code || 'BH-DETECTED');
        setPromoInput(data.code || 'BH-DETECTED');
        setPromoDiscount(Number(data.discountAmount) || 0);
        setPromoStatus(data.message || '10% first-order discount applied!');
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (mountedRef.current) {
          setPromoError('Could not verify promo code right now. Please try again.');
        }
      } finally {
        if (mountedRef.current) {
          setIsValidatingPromo(false);
        }
      }
    },
    [member, effectiveEmail, effectivePhone, hasUsedFirstOrder, items, recordOrderedIdentity]
  );

  // Immediately revoke any active promo discount if first-order eligibility expires
  useEffect(() => {
    if (!isCheckoutOpen) return;
    if (hasUsedFirstOrder && (appliedPromoCode || promoDiscount > 0)) {
      setAppliedPromoCode('');
      setPromoDiscount(0);
      setPromoStatus(null);
      setPromoError('Code BH-DETECTED applies to your first order only and has already been used for this account.');
    }
  }, [hasUsedFirstOrder, appliedPromoCode, promoDiscount, isCheckoutOpen]);

  // Re-sync discount automatically if cart subtotal, member, or contact identity changes while a promo code is active
  useEffect(() => {
    if (!appliedPromoCode || !isCheckoutOpen || items.length === 0 || hasUsedFirstOrder) return;
    const timer = window.setTimeout(() => {
      void validatePromoWithServer(appliedPromoCode);
    }, 200);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotal, member?.id, member?.orderCount, member?.firstOrderDiscountUsed, effectiveEmail, effectivePhone]);

  if (!isCheckoutOpen) return null;

  // Real store shipping fees
  const SHIPPING_RATES = {
    standard: {
      id: 'standard',
      name: 'Standard Courier Delivery',
      charge: 250,
      estimate: '3–5 business days',
      description: 'Tracked ground dispatch to all cities & towns across Pakistan',
    },
    express: {
      id: 'express',
      name: 'Express Courier Delivery',
      charge: 500,
      estimate: '1–2 business days',
      description: 'Priority courier with direct dispatch to major metropolitan hubs',
    },
  };

  const selectedShipping = SHIPPING_RATES[shippingMethodId];
  const totalArticles = items.reduce((sum, item) => sum + item.quantity, 0);
  const isBankTransfer = paymentMethod === 'bank_transfer';
  const codFee = 0;
  const discountedSubtotal = Math.max(0, subtotal - promoDiscount);
  const shippingCharge = items.length > 0 ? (isBankTransfer ? 0 : selectedShipping.charge) : 0;
  const grandTotal = discountedSubtotal + shippingCharge;

  // Validation
  const validateForm = () => {
    const errors: Record<string, string> = {};
    const safeCountry = normalizeCountryValue(country);
    const safeProvince = normalizeProvinceValue(province);

    if (country !== safeCountry) {
      setCountry(safeCountry);
    }
    if (province !== safeProvince) {
      setProvince(safeProvince);
    }

    if (!email.trim()) {
      errors.email = 'Email address is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = 'Please enter a valid email address.';
    }

    if (!phone.trim()) {
      errors.phone = 'Mobile number is required for courier delivery.';
    } else if (!isValidPhoneNumber(phone)) {
      errors.phone = 'Enter a valid mobile number (e.g. 0300 1234567 or +92 300 1234567).';
    }

    if (safeCountry !== 'Pakistan') {
      errors.country = 'Delivery is currently available exclusively within Pakistan.';
    }
    if (!firstName.trim()) errors.firstName = 'First name is required.';
    if (!lastName.trim()) errors.lastName = 'Last name is required.';
    if (!address.trim()) errors.address = 'Street delivery address is required.';
    if (!city.trim()) errors.city = 'City is required.';
    if (!safeProvince.trim()) errors.province = 'Province / region is required.';

    if (!agreedToTerms) {
      errors.terms = 'Please accept the Terms of Service to place your order.';
    }

    setFieldErrors(errors);

    // Focus and scroll first field with an error into view
    const firstErrorEl =
      (errors.email && emailRef.current) ||
      (errors.phone && phoneRef.current) ||
      (errors.country && countryRef.current) ||
      (errors.firstName && firstNameRef.current) ||
      (errors.lastName && lastNameRef.current) ||
      (errors.address && addressRef.current) ||
      (errors.city && cityRef.current) ||
      (errors.province && provinceRef.current) ||
      (errors.terms && termsRef.current) ||
      null;

    if (firstErrorEl) {
      firstErrorEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      firstErrorEl.focus({ preventScroll: true });
    }

    return errors;
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    setSubmissionError(null);

    if (items.length === 0) {
      setSubmissionError('Your shopping bag is empty. Please add articles before checking out.');
      return;
    }

    const errors = validateForm();
    const errorMessages = Object.values(errors);
    if (errorMessages.length > 0) {
      setSubmissionError(errorMessages.join(' · '));
      return;
    }

    const normalizedPhone = normalizePhoneToE164(phone) || phone.trim();
    const safeCountry = normalizeCountryValue(country);
    const safeProvince = normalizeProvinceValue(province);
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    orderAbortRef.current?.abort();
    const controller = new AbortController();
    orderAbortRef.current = controller;

    try {
      const orderPayload = {
        idempotencyKey: idempotencyKeyRef.current,
        shippingMethodId,
        paymentMethod,
        marketingConsent,
        sendOrderSummaryToEmail,
        promoCode: appliedPromoCode || promoInput.trim().toUpperCase() || undefined,
        memberId: member?.id || undefined,
        clientPriorOrderUsed: hasUsedFirstOrder,
        customer: {
          email: email.trim(),
          phone: normalizedPhone,
          marketingConsent,
        },
        delivery: {
          country: safeCountry,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          address: address.trim(),
          apartment: apartment.trim(),
          city: city.trim(),
          province: safeProvince,
          postalCode: postalCode.trim(),
          landmark: landmark.trim(),
          instructions: instructions.trim(),
        },
        shipping: {
          methodId: shippingMethodId,
          methodName: isBankTransfer ? 'Free Delivery (Bank Transfer)' : selectedShipping.name,
          charge: shippingCharge,
        },
        payment: {
          method: isBankTransfer
            ? 'Transfer to Bank account - Free Delivery'
            : 'Cash on Delivery (COD)',
          codFee,
        },
        items: items.map((it) => ({
          productId: it.productId,
          name: it.name,
          size: it.size,
          quantity: it.quantity,
          price: it.price,
          formattedPrice: it.formattedPrice,
          image: it.image,
        })),
        pricing: {
          subtotal: discountedSubtotal,
          promoCode: appliedPromoCode || undefined,
          promoDiscount,
          shippingCharge,
          codFee,
          grandTotal,
          currency: 'PKR',
        },
        createdAt: new Date().toISOString(),
      };

      const res = await fetch('/api/orders/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(orderPayload),
        signal: controller.signal,
      });

      const rawText = await res.text();
      if (!mountedRef.current) return;
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!res.ok || !data?.success) {
        if (data?.field === 'promoCode') {
          setAppliedPromoCode('');
          setPromoDiscount(0);
          setPromoStatus(null);
          setPromoError(data?.error || 'Code BH-DETECTED applies to your first order only.');
          if (data?.alreadyUsed) {
            recordOrderedIdentity({
              email: email.trim(),
              phone: phone.trim(),
              memberId: member?.id,
            });
          }
          if (member) {
            void refreshMember();
          }
        }
        throw new Error(
          data?.error ||
            (res.status === 404
              ? 'Order service endpoint was not found on this deployment. Please redeploy with the updated backend API configuration.'
              : `Server could not complete the order (HTTP ${res.status}). Please try again.`)
        );
      }

      recordOrderedIdentity({
        email: email.trim(),
        phone: phone.trim(),
        memberId: data?.member?.id || member?.id,
      });

      if (data.member) {
        syncMemberSnapshot(data.member);
      } else if (member) {
        void refreshMember();
      }

      // Success! Trigger Meta Pixel Purchase strictly from server-confirmed order, then transition
      if (data.order?.orderNumber) {
        trackPurchase(data.order, {
          duplicatePrevented: Boolean(data?.duplicatePrevented),
        });
        setConfirmedOrder(data.order);
      } else {
        const orderNum = data.orderId || `BH-26-${Math.floor(10000 + Math.random() * 90000)}`;
        setConfirmedOrder({
          id: `ord_${Date.now()}`,
          orderNumber: orderNum,
          createdAt: new Date().toISOString(),
          customer: {
            email: email.trim(),
            phone: phone.trim(),
          },
          delivery: {
            country: safeCountry,
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            address: address.trim(),
            apartment: apartment.trim(),
            city: city.trim(),
            province: safeProvince,
            postalCode: postalCode.trim(),
            landmark: landmark.trim(),
            instructions: instructions.trim(),
          },
          items: items.map((it) => ({
            productId: it.productId,
            name: it.name,
            size: it.size,
            quantity: it.quantity,
            unitPrice: it.price,
            lineTotal: it.price * it.quantity,
            image: it.image,
          })),
          shippingMethod: {
            id: selectedShipping.id,
            name: isBankTransfer ? 'Free Delivery (Bank Transfer)' : selectedShipping.name,
            charge: shippingCharge,
            estimate: selectedShipping.estimate,
          },
          payment: isBankTransfer
            ? {
                method: 'bank_transfer',
                methodName: 'Transfer to Bank account - Free Delivery',
                status: 'pending_verification',
                statusLabel: 'Send transfer screenshot to 03310266534',
                accountNumber: '01210113983722',
                accountTitle: 'Meezan Bank - Hassan Ahmed',
                confirmationPhone: '03310266534',
              }
            : {
                method: 'cod',
                methodName: 'Cash on Delivery (COD)',
                status: 'pending_delivery',
                statusLabel: 'Payment due on delivery',
                codFee,
              },
          pricing: {
            currency: 'PKR',
            rawSubtotal,
            pairCount,
            pairDiscount,
            promoCode: appliedPromoCode || undefined,
            promoDiscount,
            subtotalAfterPair: subtotal,
            subtotal: discountedSubtotal,
            shippingCharge,
            codFee,
            total: grandTotal,
            formattedRawSubtotal: `PKR ${rawSubtotal.toLocaleString()}`,
            formattedPairDiscount: `PKR ${pairDiscount.toLocaleString()}`,
            formattedPromoDiscount: `PKR ${promoDiscount.toLocaleString()}`,
            formattedSubtotal: `PKR ${discountedSubtotal.toLocaleString()}`,
            formattedShippingCharge: `PKR ${shippingCharge.toLocaleString()}`,
            formattedCodFee: `PKR ${codFee.toLocaleString()}`,
            formattedTotal: `PKR ${grandTotal.toLocaleString()}`,
          },
        });
      }

      idempotencyKeyRef.current = generateIdempotencyKey();
      setAppliedPromoCode('');
      setPromoDiscount(0);
      setPromoInput('');
      setPromoStatus(null);
      setPromoError(null);
      clearCart();
      setIsCheckoutOpen(false);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const message = err instanceof Error ? err.message : 'A network error occurred. Please try again.';
      if (mountedRef.current) {
        setSubmissionError(message);
      }
    } finally {
      isSubmittingRef.current = false;
      if (mountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleReturnToBag = () => {
    setIsCheckoutOpen(false);
  };

  const handleGoHome = () => {
    setIsCheckoutOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto text-white selection:bg-cyan-500/30 flex flex-col justify-between"
      role="dialog"
      aria-modal="true"
      aria-label="BAD HABIT Checkout"
    >
      {/* Universal Website Background: Architectural Runway & Sky (Pristine sky blue continuing from previous pages) */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <CleanPlatePicture
          alt="BAD HABIT architectural background"
          className="w-full h-full object-cover object-center pointer-events-none"
          sizes="100vw"
          loading="eager"
          decoding="async"
        />
      </div>

      {/* Top Header Bar */}
      <header className="sticky top-0 z-30 w-full bg-white/[0.12] border-b border-white/20 backdrop-blur-xl px-5 sm:px-12 py-4 flex items-center justify-between select-none shadow-[0_4px_20px_rgba(4,24,43,0.15)]">
        <BrandLogo onClick={handleGoHome} />

        <button
          type="button"
          onClick={handleReturnToBag}
          className="glass-capsule glass-capsule-hover flex items-center gap-1.5 text-[13px] font-grotesk font-semibold text-white transition-all cursor-pointer outline-none px-3.5 py-1.5 active:scale-95"
        >
          <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          <span>Return to showroom</span>
        </button>
      </header>

      {/* Main Container */}
      <main className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        {/* Mobile Accordion Order Summary Header (< 1024px) */}
        <div className="lg:hidden mb-6">
          <button
            type="button"
            onClick={() => setMobileSummaryOpen(!mobileSummaryOpen)}
            className="w-full rounded-2xl p-4 flex items-center justify-between text-left cursor-pointer border border-white/20 bg-white/[0.12] backdrop-blur-xl shadow-[0_8px_24px_rgba(4,24,43,0.15)]"
            aria-expanded={mobileSummaryOpen}
          >
            <div className="flex items-center gap-2 text-xs font-display text-white/90">
              <div className="w-2 h-2 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.7)]" />
              <span>ORDER SUMMARY ({totalArticles} articles)</span>
              <svg
                className={`w-3.5 h-3.5 transition-transform duration-200 ${mobileSummaryOpen ? 'rotate-180' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
              </svg>
            </div>
            <div className="font-display text-base font-bold text-white tracking-tight">
              PKR {grandTotal.toLocaleString()}
            </div>
          </button>

          {/* Collapsible Mobile Summary Details */}
          {mobileSummaryOpen && (
            <div className="mt-2 rounded-2xl p-5 border border-white/20 bg-white/[0.14] backdrop-blur-xl space-y-4 shadow-xl">
              <div className="divide-y divide-white/10 max-h-72 overflow-y-auto pr-1">
                {items.length === 0 ? (
                  <p className="py-4 text-center text-xs text-white/70 font-display">Bag is currently empty.</p>
                ) : (
                  items.map((item) => {
                    const displaySrc = getProductDisplayImage(item.productId, item.image);
                    const isEditorial = isEditorialProductImage(displaySrc);
                    return (
                    <div key={`${item.productId}-${item.size}`} className="py-3 flex items-center gap-3">
                      <div
                        className={`relative w-12 h-14 shrink-0 bg-white/[0.08] rounded-xl border border-white/15 ${
                          isEditorial ? 'p-0' : 'p-1'
                        } flex items-center justify-center overflow-hidden`}
                      >
                        <SmartImage
                          src={displaySrc}
                          alt={item.name}
                          className={`w-full h-full ${isEditorial ? 'object-cover object-top' : 'object-contain'}`}
                          sizes="56px"
                          skeletonClassName={isEditorial ? 'inset-0 rounded-xl' : 'inset-1 rounded-lg'}
                          skeletonVariant="compact"
                          loading="lazy"
                          decoding="async"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-display text-xs font-bold text-white truncate">{item.name}</p>
                        {getProductSubtitle(item.productId) && (
                          <p className="text-[10.5px] font-sans text-white/70 truncate">
                            {getProductSubtitle(item.productId)}
                          </p>
                        )}
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[11px] text-white/70 font-display">Size {item.size} ·</span>
                          {/* Quantity +/- controls */}
                          <div className="inline-flex items-center gap-1 glass-capsule font-grotesk px-2 py-0.5">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.productId, item.size, item.quantity - 1)}
                              className="w-4.5 h-4.5 rounded-[0.25rem] hover:bg-white/15 text-white flex items-center justify-center text-[13px] font-grotesk font-bold transition-all active:scale-90 cursor-pointer"
                              aria-label="Decrease quantity"
                            >
                              −
                            </button>
                            <span className="text-[12px] font-grotesk text-white font-semibold px-0.5">
                              Qty {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.productId, item.size, item.quantity + 1)}
                              className="w-4.5 h-4.5 rounded-[0.25rem] hover:bg-white/15 text-white flex items-center justify-center text-[13px] font-grotesk font-bold transition-all active:scale-90 cursor-pointer"
                              aria-label="Increase quantity"
                            >
                              +
                            </button>
                          </div>
                        </div>
                        <p className="text-xs font-bold text-white font-display mt-0.5">
                          PKR {(item.price * item.quantity).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    );
                  })
                )}
              </div>

              {/* Promo Code Input Bar (Mobile Summary) */}
              <div className="pt-3 border-t border-white/15 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="checkout-promo-mobile" className="block text-[10px] font-mono uppercase tracking-wider text-cyan-200 font-semibold">
                    Member Promo Code (10% Off 1st Order)
                  </label>
                  {isFirstOrderEligible && !appliedPromoCode && (
                    <button
                      type="button"
                      onClick={() => {
                        setPromoInput('BH-DETECTED');
                        void validatePromoWithServer('BH-DETECTED');
                      }}
                      className="glass-capsule glass-capsule-hover text-[11px] font-grotesk font-bold text-white px-2.5 py-0.5 cursor-pointer transition-colors"
                    >
                      Use BH-DETECTED
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id="checkout-promo-mobile"
                    type="text"
                    value={promoInput}
                    disabled={hasUsedFirstOrder && !appliedPromoCode}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    placeholder={hasUsedFirstOrder ? 'First-order code already used' : 'Enter promo code'}
                    className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-black/35 text-white placeholder:text-white/50 border border-white/25 focus:border-white/60 focus:outline-none text-xs font-mono uppercase tracking-wider disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  {appliedPromoCode ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAppliedPromoCode('');
                        setPromoDiscount(0);
                        setPromoStatus(null);
                        setPromoError(null);
                      }}
                      className="px-3.5 py-2.5 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-display font-bold uppercase cursor-pointer"
                    >
                      Remove
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isValidatingPromo || hasUsedFirstOrder}
                      onClick={() => void validatePromoWithServer(promoInput)}
                      className="px-4 py-2.5 rounded-xl bg-white text-slate-900 text-xs font-display font-bold uppercase cursor-pointer hover:bg-white/90 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isValidatingPromo ? '...' : 'Apply'}
                    </button>
                  )}
                </div>
                {promoStatus && <p className="text-[11px] font-display text-emerald-200">{promoStatus}</p>}
                {promoError && <p className="text-[11px] font-display text-red-300">{promoError}</p>}
                {member && hasUsedFirstOrder && !promoError && (
                  <p className="text-[11px] font-display text-white/75">
                    First-order member discount already used — applies to your first order only.
                  </p>
                )}
                {!member && !promoError && (
                  <p className="text-[11px] font-display text-white/75">
                    Become a member and get a flat 10% off on your first order.{' '}
                    <button
                      type="button"
                      onClick={() => setIsMemberModalOpen(true)}
                      className="underline font-bold text-cyan-200 hover:text-white cursor-pointer"
                    >
                      JOIN AND GET A CODE
                    </button>
                  </p>
                )}
              </div>

              <div className="pt-3 border-t border-white/15 space-y-1.5 text-xs font-display">
                {pairDiscount > 0 && (
                  <>
                    <div className="flex justify-between text-white/75">
                      <span>Articles Total</span>
                      <span>PKR {rawSubtotal.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between text-emerald-200 font-semibold">
                      <span>Pair Discount (15% Off · {pairCount} {pairCount === 1 ? 'pair' : 'pairs'})</span>
                      <span>-PKR {pairDiscount.toLocaleString()}</span>
                    </div>
                  </>
                )}
                {promoDiscount > 0 && (
                  <div className="flex justify-between text-cyan-200 font-semibold">
                    <span>Member Code ({appliedPromoCode || 'BH-DETECTED'} · 10% Off 1st Order)</span>
                    <span>-PKR {promoDiscount.toLocaleString()}</span>
                  </div>
                )}
                <div className="flex justify-between text-white/80">
                  <span>Subtotal</span>
                  <span>PKR {discountedSubtotal.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-white/80">
                  <span>Delivery ({isBankTransfer ? 'Free Delivery · Bank Transfer' : selectedShipping.name})</span>
                  <span>{isBankTransfer ? 'FREE (PKR 0)' : `PKR ${shippingCharge.toLocaleString()}`}</span>
                </div>
                <div className="flex justify-between text-white font-bold text-sm pt-2 border-t border-white/15">
                  <span>Total Amount</span>
                  <span className="text-white font-bold">PKR {grandTotal.toLocaleString()}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Global Error Banner */}
        {submissionError && (
          <div className="mb-6 p-4 rounded-2xl bg-red-950/70 border border-red-400/40 text-red-200 text-sm font-display flex items-start gap-3 backdrop-blur-xl shadow-lg">
            <svg className="w-5 h-5 text-red-400 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <div>
              <p className="font-bold">Order could not be submitted</p>
              <p className="text-xs mt-0.5 text-red-300">{submissionError}</p>
            </div>
          </div>
        )}

        {/* Desktop 2-Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Form in Pristine Sky Blue Theme */}
          <div className="lg:col-span-7 space-y-6">
            <form onSubmit={handleSubmitOrder} noValidate className="space-y-6">
              {/* SECTION 1: CUSTOMER CONTACT */}
              <div className="rounded-3xl p-6 sm:p-8 bg-slate-950/40 border border-white/20 backdrop-blur-xl shadow-[0_8px_32px_rgba(4,24,43,0.3)]">
                <div className="flex items-center justify-between gap-2 mb-6 flex-wrap">
                  <div className="flex items-center gap-2.5">
                    <div className="w-2 h-2 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.7)]" />
                    <h2 className="font-display text-sm sm:text-base uppercase tracking-[0.15em] text-white font-bold drop-shadow-sm">
                      1. Customer Contact
                    </h2>
                  </div>
                  {member ? (
                    <span className="text-[11px] font-display font-semibold tracking-wider uppercase text-cyan-200">
                      {isFirstOrderEligible ? 'Member · 1st Order 10% Eligible' : 'Signed-In Member'}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsMemberModalOpen(true)}
                      className="text-[11px] font-display font-bold tracking-wider uppercase text-cyan-200 hover:text-white underline cursor-pointer"
                    >
                      JOIN AND GET A CODE
                    </button>
                  )}
                </div>

                <div className="space-y-5">
                  <div>
                    <label htmlFor="checkout-email" className="block text-[11px] font-display font-bold tracking-[0.12em] uppercase text-white/90 mb-2">
                      Email Address <span className="text-red-300">*</span>
                    </label>
                    <input
                      ref={emailRef}
                      id="checkout-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: '' }));
                      }}
                      placeholder="e.g. client@example.com"
                      className={`w-full px-5 py-3.5 rounded-2xl bg-black/35 hover:bg-black/45 focus:bg-black/55 text-white placeholder:text-white/55 border ${
                        fieldErrors.email ? 'border-red-400 focus:border-red-300' : 'border-white/25 focus:border-white/60'
                      } focus:outline-none focus:ring-1 focus:ring-white/40 text-sm font-display transition-all backdrop-blur-md shadow-inner`}
                    />
                    {fieldErrors.email && (
                      <p className="text-xs text-red-300 mt-1.5 font-display">{fieldErrors.email}</p>
                    )}
                    <p className="text-[11px] text-white/70 mt-1.5 font-display">
                      Order updates and courier tracking will be sent here.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="checkout-phone" className="block text-[11px] font-display font-bold tracking-[0.12em] uppercase text-white/90 mb-2">
                      Mobile Number <span className="text-red-300">*</span>
                    </label>
                    <input
                      ref={phoneRef}
                      id="checkout-phone"
                      type="tel"
                      autoComplete="tel"
                      required
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        if (fieldErrors.phone) setFieldErrors((prev) => ({ ...prev, phone: '' }));
                      }}
                      placeholder="e.g. 0300 1234567 or +92 300 1234567"
                      className={`w-full px-5 py-3.5 rounded-2xl bg-black/35 hover:bg-black/45 focus:bg-black/55 text-white placeholder:text-white/55 border ${
                        fieldErrors.phone ? 'border-red-400 focus:border-red-300' : 'border-white/25 focus:border-white/60'
                      } focus:outline-none focus:ring-1 focus:ring-white/40 text-sm font-display transition-all backdrop-blur-md shadow-inner`}
                    />
                    {fieldErrors.phone && (
                      <p className="text-xs text-red-300 mt-1.5 font-display">{fieldErrors.phone}</p>
                    )}
                    <p className="text-[11px] text-white/70 mt-1.5 font-display">
                      For courier rider call upon doorstep arrival.
                    </p>
                  </div>

                  {/* Direct Order Summary & Marketing Consent */}
                  <div className="pt-2 space-y-2.5">
                    <label className="flex items-center gap-3 cursor-pointer text-xs text-white/90 font-display select-none">
                      <input
                        type="checkbox"
                        checked={sendOrderSummaryToEmail}
                        onChange={(e) => setSendOrderSummaryToEmail(e.target.checked)}
                        className="rounded border-white/30 bg-white/10 text-slate-900 focus:ring-white cursor-pointer w-4 h-4"
                      />
                      <span>Send order summary directly to my registered email</span>
                    </label>

                    <label className="flex items-center gap-3 cursor-pointer text-xs text-white/80 font-display select-none">
                      <input
                        type="checkbox"
                        checked={marketingConsent}
                        onChange={(e) => setMarketingConsent(e.target.checked)}
                        className="rounded border-white/30 bg-white/10 text-slate-900 focus:ring-white cursor-pointer w-4 h-4"
                      />
                      <span>Email me private previews of future BAD HABIT drops (optional).</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* SECTION 2: DELIVERY ADDRESS */}
              <div className="rounded-3xl p-6 sm:p-8 bg-slate-950/40 border border-white/20 backdrop-blur-xl shadow-[0_8px_32px_rgba(4,24,43,0.3)]">
                <div className="flex items-center justify-between mb-6">
                  <div className="flex items-center gap-2.5">
                    <div className="w-2 h-2 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.7)]" />
                    <h2 className="font-display text-sm sm:text-base uppercase tracking-[0.15em] text-white font-bold drop-shadow-sm">
                      2. Delivery Address
                    </h2>
                  </div>
                  <span className="text-[11px] font-display font-semibold tracking-wider uppercase text-white/70">Pakistan Nationwide</span>
                </div>

                <div className="space-y-4">
                  {/* Country Selector */}
                  <div>
                    <label htmlFor="checkout-country" className="block text-[11px] font-display font-bold tracking-[0.12em] uppercase text-white/90 mb-2">
                      Country / Region <span className="text-red-300">*</span>
                    </label>
                    <div className="relative">
                      <select
                        ref={countryRef}
                        id="checkout-country"
                        autoComplete="off"
                        value={normalizeCountryValue(country)}
                        onChange={(e) => {
                          setCountry(normalizeCountryValue(e.target.value));
                          if (fieldErrors.country) {
                            setFieldErrors((prev) => ({ ...prev, country: '' }));
                          }
                        }}
                        className="w-full px-5 py-3.5 rounded-2xl bg-black/35 hover:bg-black/45 text-white border border-white/25 focus:border-white/60 focus:outline-none focus:ring-1 focus:ring-white/40 text-sm font-display cursor-pointer shadow-inner appearance-none pr-10 backdrop-blur-md"
                      >
                        <option value="Pakistan" className="bg-slate-800 text-white font-display">Pakistan</option>
                      </select>
                      <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-4 text-white/70">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                        </svg>
                      </div>
                    </div>
                    {fieldErrors.country && (
                      <p className="text-xs text-red-300 mt-1 font-display">{fieldErrors.country}</p>
                    )}
                  </div>

                  {/* First & Last Name */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="checkout-firstname" className="block text-[11px] font-display font-bold tracking-[0.12em] uppercase text-white/90 mb-2">
                        First Name <span className="text-red-300">*</span>
                      </label>
                      <input
                        ref={firstNameRef}
                        id="checkout-firstname"
                        type="text"
                        autoComplete="given-name"
                        required
                        value={firstName}
                        onChange={(e) => {
                          setFirstName(e.target.value);
                          if (fieldErrors.firstName) setFieldErrors((prev) => ({ ...prev, firstName: '' }));
                        }}
                        placeholder="e.g. Shahbaz"
                        className={`w-full px-5 py-3.5 rounded-2xl bg-black/35 hover:bg-black/45 focus:bg-black/55 text-white placeholder:text-white/55 border ${
                          fieldErrors.firstName ? 'border-red-400 focus:border-red-300' : 'border-white/25 focus:border-white/60'
                        } focus:outline-none focus:ring-1 focus:ring-white/40 text-sm font-display transition-all backdrop-blur-md shadow-inner`}
                      />
                      {fieldErrors.firstName && (
                        <p className="text-xs text-red-300 mt-1 font-display">{fieldErrors.firstName}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="checkout-lastname" className="block text-[11px] font-display font-bold tracking-[0.12em] uppercase text-white/90 mb-2">
                        Last Name <span className="text-red-300">*</span>
                      </label>
                      <input
                        ref={lastNameRef}
                        id="checkout-lastname"
                        type="text"
                        autoComplete="family-name"
                        required
                        value={lastName}
                        onChange={(e) => {
                          setLastName(e.target.value);
                          if (fieldErrors.lastName) setFieldErrors((prev) => ({ ...prev, lastName: '' }));
                        }}
                        placeholder="e.g. Khan"
                        className={`w-full px-5 py-3.5 rounded-2xl bg-black/35 hover:bg-black/45 focus:bg-black/55 text-white placeholder:text-white/55 border ${
                          fieldErrors.lastName ? 'border-red-400 focus:border-red-300' : 'border-white/25 focus:border-white/60'
                        } focus:outline-none focus:ring-1 focus:ring-white/40 text-sm font-display transition-all backdrop-blur-md shadow-inner`}
                      />
                      {fieldErrors.lastName && (
                        <p className="text-xs text-red-300 mt-1 font-display">{fieldErrors.lastName}</p>
                      )}
                    </div>
                  </div>

                  {/* Street Address */}
                  <div>
                    <label htmlFor="checkout-address" className="block text-[11px] font-display font-bold tracking-[0.12em] uppercase text-white/90 mb-2">
                      Street Address <span className="text-red-300">*</span>
                    </label>
                    <input
                      ref={addressRef}
                      id="checkout-address"
                      type="text"
                      autoComplete="address-line1"
                      required
                      value={address}
                      onChange={(e) => {
                        setAddress(e.target.value);
                        if (fieldErrors.address) setFieldErrors((prev) => ({ ...prev, address: '' }));
                      }}
                      placeholder="House / building number and street name"
                      className={`w-full px-5 py-3.5 rounded-2xl bg-black/35 hover:bg-black/45 focus:bg-black/55 text-white placeholder:text-white/55 border ${
                        fieldErrors.address ? 'border-red-400 focus:border-red-300' : 'border-white/25 focus:border-white/60'
                      } focus:outline-none focus:ring-1 focus:ring-white/40 text-sm font-display transition-all backdrop-blur-md shadow-inner`}
                    />
                    {fieldErrors.address && (
                      <p className="text-xs text-red-300 mt-1 font-display">{fieldErrors.address}</p>
                    )}
                  </div>

                  {/* Apartment, Suite (Optional) */}
                  <div>
                    <label htmlFor="checkout-apartment" className="block text-[11px] font-display font-bold tracking-[0.12em] uppercase text-white/80 mb-2">
                      Apartment, Suite, Unit, Floor (Optional)
                    </label>
                    <input
                      id="checkout-apartment"
                      type="text"
                      autoComplete="address-line2"
                      value={apartment}
                      onChange={(e) => setApartment(e.target.value)}
                      placeholder="e.g. Penthouse 4B, 3rd Floor"
                      className="w-full px-5 py-3.5 rounded-2xl bg-black/35 hover:bg-black/45 focus:bg-black/55 text-white placeholder:text-white/55 border border-white/25 focus:border-white/60 focus:outline-none focus:ring-1 focus:ring-white/40 text-sm font-display transition-all backdrop-blur-md shadow-inner"
                    />
                  </div>

                  {/* City & Province & Postal Code (3-column) */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="checkout-city" className="block text-[11px] font-display font-bold tracking-[0.12em] uppercase text-white/90 mb-2">
                        City <span className="text-red-300">*</span>
                      </label>
                      <input
                        ref={cityRef}
                        id="checkout-city"
                        type="text"
                        autoComplete="address-level2"
                        required
                        value={city}
                        onChange={(e) => {
                          setCity(e.target.value);
                          if (fieldErrors.city) setFieldErrors((prev) => ({ ...prev, city: '' }));
                        }}
                        placeholder="e.g. Lahore"
                        className={`w-full px-5 py-3.5 rounded-2xl bg-black/35 hover:bg-black/45 focus:bg-black/55 text-white placeholder:text-white/55 border ${
                          fieldErrors.city ? 'border-red-400 focus:border-red-300' : 'border-white/25 focus:border-white/60'
                        } focus:outline-none focus:ring-1 focus:ring-white/40 text-sm font-display transition-all backdrop-blur-md shadow-inner`}
                      />
                      {fieldErrors.city && (
                        <p className="text-xs text-red-300 mt-1 font-display">{fieldErrors.city}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="checkout-province" className="block text-[11px] font-display font-bold tracking-[0.12em] uppercase text-white/90 mb-2">
                        Province / Region <span className="text-red-300">*</span>
                      </label>
                      <div className="relative">
                        <select
                          ref={provinceRef}
                          id="checkout-province"
                          autoComplete="address-level1"
                          value={normalizeProvinceValue(province)}
                          onChange={(e) => {
                            setProvince(normalizeProvinceValue(e.target.value, province));
                            if (fieldErrors.province) {
                              setFieldErrors((prev) => ({ ...prev, province: '' }));
                            }
                          }}
                          className="w-full px-5 py-3.5 rounded-2xl bg-black/35 hover:bg-black/45 text-white border border-white/25 focus:border-white/60 focus:outline-none focus:ring-1 focus:ring-white/40 text-sm font-display cursor-pointer shadow-inner appearance-none pr-10 backdrop-blur-md"
                        >
                          <option value="Punjab" className="bg-slate-800 text-white font-display">Punjab</option>
                          <option value="Sindh" className="bg-slate-800 text-white font-display">Sindh</option>
                          <option value="Islamabad Capital Territory" className="bg-slate-800 text-white font-display">Islamabad ICT</option>
                          <option value="Khyber Pakhtunkhwa" className="bg-slate-800 text-white font-display">Khyber Pakhtunkhwa</option>
                          <option value="Balochistan" className="bg-slate-800 text-white font-display">Balochistan</option>
                          <option value="Gilgit-Baltistan" className="bg-slate-800 text-white font-display">Gilgit-Baltistan</option>
                          <option value="Azad Kashmir" className="bg-slate-800 text-white font-display">Azad Kashmir</option>
                        </select>
                        <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-4 text-white/70">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                          </svg>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="checkout-postal" className="block text-[11px] font-display font-bold tracking-[0.12em] uppercase text-white/80 mb-2">
                        Postal Code (Optional)
                      </label>
                      <input
                        id="checkout-postal"
                        type="text"
                        autoComplete="postal-code"
                        value={postalCode}
                        onChange={(e) => setPostalCode(e.target.value)}
                        placeholder="e.g. 54000"
                        className="w-full px-5 py-3.5 rounded-2xl bg-black/35 hover:bg-black/45 focus:bg-black/55 text-white placeholder:text-white/55 border border-white/25 focus:border-white/60 focus:outline-none focus:ring-1 focus:ring-white/40 text-sm font-display transition-all backdrop-blur-md shadow-inner"
                      />
                    </div>
                  </div>

                  {/* Landmark & Instructions (2-column) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="checkout-landmark" className="block text-[11px] font-display font-bold tracking-[0.12em] uppercase text-white/80 mb-2">
                        Nearby Landmark (Optional)
                      </label>
                      <input
                        id="checkout-landmark"
                        type="text"
                        value={landmark}
                        onChange={(e) => setLandmark(e.target.value)}
                        placeholder="e.g. Near Shaukat Khanum / Mall"
                        className="w-full px-5 py-3.5 rounded-2xl bg-black/35 hover:bg-black/45 focus:bg-black/55 text-white placeholder:text-white/55 border border-white/25 focus:border-white/60 focus:outline-none focus:ring-1 focus:ring-white/40 text-sm font-display transition-all backdrop-blur-md shadow-inner"
                      />
                    </div>

                    <div>
                      <label htmlFor="checkout-instructions" className="block text-[11px] font-display font-bold tracking-[0.12em] uppercase text-white/80 mb-2">
                        Delivery Instructions (Optional)
                      </label>
                      <input
                        id="checkout-instructions"
                        type="text"
                        value={instructions}
                        onChange={(e) => setInstructions(e.target.value)}
                        placeholder="e.g. Please call before delivery"
                        className="w-full px-5 py-3.5 rounded-2xl bg-black/35 hover:bg-black/45 focus:bg-black/55 text-white placeholder:text-white/55 border border-white/25 focus:border-white/60 focus:outline-none focus:ring-1 focus:ring-white/40 text-sm font-display transition-all backdrop-blur-md shadow-inner"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION 3: SHIPPING & PAYMENT METHOD */}
              <div className="rounded-3xl p-6 sm:p-8 bg-slate-950/40 border border-white/20 backdrop-blur-xl shadow-[0_8px_32px_rgba(4,24,43,0.3)]">
                <div className="flex items-center justify-between mb-6">
                  <div className="flex items-center gap-2.5">
                    <div className="w-2 h-2 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.7)]" />
                    <h2 className="font-display text-sm sm:text-base uppercase tracking-[0.15em] text-white font-bold drop-shadow-sm">
                      3. Payment & Billing
                    </h2>
                  </div>
                  <span className="text-[11px] font-display font-semibold tracking-wider uppercase text-white/70">
                    {isBankTransfer ? 'Bank Transfer · Free Delivery' : 'Cash on Delivery'}
                  </span>
                </div>

                <div className="space-y-4">
                  {/* Cash On Delivery Option */}
                  <label
                    className={`flex items-start justify-between p-4 rounded-2xl border transition-all cursor-pointer backdrop-blur-md shadow-sm ${
                      paymentMethod === 'cod'
                        ? 'bg-black/50 border-white/55'
                        : 'bg-black/30 hover:bg-black/40 border-white/20'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="paymentMethod"
                        checked={paymentMethod === 'cod'}
                        onChange={() => setPaymentMethod('cod')}
                        className="mt-1 text-slate-900 focus:ring-white cursor-pointer"
                      />
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-display text-sm font-bold text-white tracking-tight">
                            Cash on Delivery (COD)
                          </span>
                          <span className="glass-capsule text-[11px] font-grotesk px-2 py-0.5 text-white font-semibold uppercase tracking-wider">
                            Verified
                          </span>
                        </div>
                        <p className="text-xs text-white/80 font-display mt-0.5">
                          Pay in cash upon physical inspection and doorstep delivery of your package.
                        </p>
                        <p className="text-[11px] text-white/75 font-display mt-1">
                          Delivery charge applies on COD · Bank Transfer includes Free Delivery.
                        </p>
                      </div>
                    </div>
                  </label>

                  {/* Transfer to Bank Account - Free Delivery Option */}
                  <label
                    className={`flex items-start justify-between p-4 rounded-2xl border transition-all cursor-pointer backdrop-blur-md shadow-sm ${
                      paymentMethod === 'bank_transfer'
                        ? 'bg-black/50 border-white/55'
                        : 'bg-black/30 hover:bg-black/40 border-white/20'
                    }`}
                  >
                    <div className="flex items-start gap-3 w-full">
                      <input
                        type="radio"
                        name="paymentMethod"
                        checked={paymentMethod === 'bank_transfer'}
                        onChange={() => setPaymentMethod('bank_transfer')}
                        className="mt-1 text-slate-900 focus:ring-white cursor-pointer"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-display text-sm font-bold text-white tracking-tight">
                            Transfer to Bank account
                          </span>
                          <span className="glass-capsule text-[11px] font-grotesk px-2 py-0.5 text-white font-semibold uppercase tracking-wider">
                            Free Delivery
                          </span>
                        </div>
                        <div className="mt-2.5 p-3 rounded-xl bg-white/[0.08] border border-white/15 space-y-1.5 text-xs font-display">
                          <p className="text-white/95">
                            <span className="text-white/70">Account number:</span>{' '}
                            <span className="font-display font-bold tracking-wider text-white select-all">
                              01210113983722
                            </span>
                          </p>
                          <p className="text-white font-semibold">
                            Meezan Bank - Hassan Ahmed
                          </p>
                          <p className="text-white/95">
                            <span className="text-white/70">Send screenshot to this phone number:</span>{' '}
                            <span className="font-display font-bold tracking-wider text-white select-all">
                              03310266534
                            </span>
                          </p>
                        </div>
                      </div>
                    </div>
                  </label>

                  {/* Billing Address Option */}
                  <div className="pt-2">
                    <label className="flex items-center gap-3 cursor-pointer text-xs text-white/80 font-display select-none">
                      <input
                        type="checkbox"
                        checked={billingSameAsDelivery}
                        onChange={(e) => setBillingSameAsDelivery(e.target.checked)}
                        className="rounded border-white/30 bg-white/10 text-slate-900 focus:ring-white cursor-pointer w-4 h-4"
                      />
                      <span>Billing address is same as delivery address</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* TERMS & ORDER SUBMISSION */}
              <div className="rounded-3xl p-6 sm:p-8 bg-slate-950/40 border border-white/20 backdrop-blur-xl shadow-[0_8px_32px_rgba(4,24,43,0.3)] space-y-5">
                <div>
                  <label className="flex items-start gap-3 cursor-pointer text-xs text-white/90 select-none font-display">
                    <input
                      ref={termsRef}
                      type="checkbox"
                      checked={agreedToTerms}
                      onChange={(e) => {
                        setAgreedToTerms(e.target.checked);
                        if (fieldErrors.terms) setFieldErrors((prev) => ({ ...prev, terms: '' }));
                      }}
                      className="mt-0.5 rounded border-white/30 bg-white/10 text-slate-900 focus:ring-white cursor-pointer w-4 h-4"
                    />
                    <span>
                      I have reviewed my order and agree to the{' '}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          setPolicyType('terms');
                        }}
                        className="underline text-white hover:text-white/80 font-display font-medium"
                      >
                        Terms of Service
                      </button>{' '}
                      and{' '}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          setPolicyType('privacy');
                        }}
                        className="underline text-white hover:text-white/80 font-display font-medium"
                      >
                        Privacy Policy
                      </button>
                      . <span className="text-red-300">*</span>
                    </span>
                  </label>
                  {fieldErrors.terms && (
                    <p className="text-xs text-red-300 mt-1.5 font-display">{fieldErrors.terms}</p>
                  )}
                </div>

                {submissionError && (
                  <div className="p-3.5 rounded-2xl bg-red-950/75 border border-red-400/45 text-red-200 text-xs font-display">
                    <p className="font-bold">Order could not be submitted</p>
                    <p className="mt-0.5 text-red-200/90">{submissionError}</p>
                  </div>
                )}

                {/* Final Submit Button */}
                <button
                  type="submit"
                  disabled={isSubmitting || items.length === 0}
                  className="w-full py-3.5 px-7 text-[16.5px] font-bold tracking-wider text-white selected-reveal-capsule transition-all cursor-pointer outline-none active:scale-98 disabled:opacity-50 uppercase font-grotesk"
                >
                  {isSubmitting ? 'Placing your order…' : 'Place order'}
                </button>

                <p className="text-center text-[11px] font-display text-white/70">
                  {isBankTransfer
                    ? `Bank Transfer · Free Delivery · Send screenshot to 03310266534 · PKR ${grandTotal.toLocaleString()}`
                    : `Cash on Delivery · Payment due upon physical parcel arrival · PKR ${grandTotal.toLocaleString()}`}
                </p>
              </div>
            </form>
          </div>

          {/* Right Column: ORDER SUMMARY */}
          <div className="hidden lg:block lg:col-span-5 sticky top-24">
            <div className="rounded-3xl p-6 sm:p-7 bg-slate-950/40 border border-white/20 backdrop-blur-xl shadow-[0_8px_32px_rgba(4,24,43,0.3)] space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-white/15">
                <div className="flex items-center gap-2.5">
                  <div className="w-2 h-2 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.7)]" />
                  <h3 className="font-display text-base font-bold uppercase tracking-wider text-white">
                    Order Summary
                  </h3>
                </div>
                <span className="text-xs font-display text-white/80 font-semibold">
                  {totalArticles} articles
                </span>
              </div>

              {/* Items List */}
              <div className="divide-y divide-white/10 max-h-96 overflow-y-auto pr-1">
                {items.length === 0 ? (
                  <div className="py-8 text-center text-xs text-white/70 font-display">
                    Your bag is empty. Add products to place an order.
                  </div>
                ) : (
                  items.map((item) => {
                    const lineTotal = item.price * item.quantity;
                    const displaySrc = getProductDisplayImage(item.productId, item.image);
                    const isEditorial = isEditorialProductImage(displaySrc);
                    return (
                      <div key={`${item.productId}-${item.size}`} className="py-4 first:pt-0 flex items-center gap-4">
                        <div
                          className={`relative w-16 h-18 shrink-0 bg-white/[0.08] rounded-2xl border border-white/15 ${
                            isEditorial ? 'p-0' : 'p-2'
                          } flex items-center justify-center overflow-hidden`}
                        >
                          <SmartImage
                            src={displaySrc}
                            alt={item.name}
                            className={`w-full h-full ${isEditorial ? 'object-cover object-top' : 'object-contain'}`}
                            sizes="64px"
                            skeletonClassName={isEditorial ? 'inset-0 rounded-2xl' : 'inset-1 rounded-xl'}
                            skeletonVariant="compact"
                            loading="lazy"
                            decoding="async"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-display text-sm font-bold text-white tracking-tight truncate">
                            {item.name}
                          </p>
                          {getProductSubtitle(item.productId) && (
                            <p className="text-[11px] font-sans text-white/70 truncate">
                              {getProductSubtitle(item.productId)}
                            </p>
                          )}
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-xs font-display text-white/70">
                              Size {item.size} ·
                            </span>
                            {/* Quantity +/- Controls */}
                            <div className="inline-flex items-center gap-1 glass-capsule font-grotesk px-2 py-0.5">
                              <button
                                type="button"
                                onClick={() => updateQuantity(item.productId, item.size, item.quantity - 1)}
                                className="w-4.5 h-4.5 rounded-[0.25rem] hover:bg-white/15 text-white flex items-center justify-center text-[13px] font-grotesk font-bold transition-all active:scale-90 cursor-pointer"
                                title="Subtract 1 article"
                                aria-label="Subtract 1 article"
                              >
                                −
                              </button>
                              <span className="text-[13px] font-grotesk text-white font-semibold px-0.5">
                                Qty {item.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateQuantity(item.productId, item.size, item.quantity + 1)}
                                className="w-4.5 h-4.5 rounded-[0.25rem] hover:bg-white/15 text-white flex items-center justify-center text-[13px] font-grotesk font-bold transition-all active:scale-90 cursor-pointer"
                                title="Add 1 article"
                                aria-label="Add 1 article"
                              >
                                +
                              </button>
                            </div>
                          </div>
                          <p className="text-sm font-bold text-white font-display mt-1">
                            PKR {lineTotal.toLocaleString()}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Promo Code Input Bar (Desktop Order Summary) */}
              <div className="pt-4 border-t border-white/15 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="checkout-promo-desktop" className="text-[11px] font-mono uppercase tracking-wider text-cyan-200 font-semibold">
                    Promo Code (10% Off 1st Order)
                  </label>
                  {isFirstOrderEligible && !appliedPromoCode && (
                    <button
                      type="button"
                      onClick={() => {
                        setPromoInput('BH-DETECTED');
                        void validatePromoWithServer('BH-DETECTED');
                      }}
                      className="glass-capsule glass-capsule-hover text-[12px] font-grotesk font-bold text-white px-2.5 py-0.5 cursor-pointer transition-colors"
                    >
                      Use BH-DETECTED
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    id="checkout-promo-desktop"
                    type="text"
                    value={promoInput}
                    disabled={hasUsedFirstOrder && !appliedPromoCode}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    placeholder={hasUsedFirstOrder ? 'First-order code already used' : 'Enter promo code'}
                    className="flex-1 min-w-0 px-4 py-3 rounded-2xl bg-black/35 hover:bg-black/45 focus:bg-black/55 text-white placeholder:text-white/50 border border-white/25 focus:border-white/60 focus:outline-none text-xs font-mono uppercase tracking-wider disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  {appliedPromoCode ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAppliedPromoCode('');
                        setPromoDiscount(0);
                        setPromoStatus(null);
                        setPromoError(null);
                      }}
                      className="px-4 py-3 rounded-2xl bg-white/20 hover:bg-white/30 text-white text-xs font-display font-bold uppercase cursor-pointer transition-colors"
                    >
                      Remove
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isValidatingPromo || hasUsedFirstOrder}
                      onClick={() => void validatePromoWithServer(promoInput)}
                      className="px-5 py-3 rounded-2xl bg-white text-slate-900 hover:bg-white/90 text-xs font-display font-bold uppercase tracking-wider cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isValidatingPromo ? 'Checking…' : 'Apply'}
                    </button>
                  )}
                </div>

                {promoStatus && (
                  <p className="text-xs font-display text-emerald-200">{promoStatus}</p>
                )}
                {promoError && (
                  <p className="text-xs font-display text-red-300">{promoError}</p>
                )}
                {member && hasUsedFirstOrder && !promoError && (
                  <p className="text-[11px] font-display text-white/75">
                    First-order member discount already used — applies to your first order only.
                  </p>
                )}
                {!member && !promoError && (
                  <p className="text-[11px] font-display text-white/75">
                    Become a member and get a flat 10% off on your first order.{' '}
                    <button
                      type="button"
                      onClick={() => setIsMemberModalOpen(true)}
                      className="underline font-bold text-cyan-200 hover:text-white cursor-pointer"
                    >
                      JOIN AND GET A CODE
                    </button>
                  </p>
                )}
              </div>

              {/* Pricing Breakdown */}
              <div className="space-y-2.5 pt-4 border-t border-white/15 text-xs font-display">
                {pairDiscount > 0 && (
                  <>
                    <div className="flex items-center justify-between text-white/75">
                      <span>Articles Total</span>
                      <span>PKR {rawSubtotal.toLocaleString()}</span>
                    </div>
                    <div className="flex items-center justify-between text-emerald-200 font-semibold">
                      <span>Pair Discount (15% Off · {pairCount} {pairCount === 1 ? 'pair' : 'pairs'})</span>
                      <span>-PKR {pairDiscount.toLocaleString()}</span>
                    </div>
                  </>
                )}

                {promoDiscount > 0 && (
                  <div className="flex items-center justify-between text-cyan-200 font-semibold">
                    <span>Member Code ({appliedPromoCode || 'BH-DETECTED'} · 10% Off 1st Order)</span>
                    <span>-PKR {promoDiscount.toLocaleString()}</span>
                  </div>
                )}

                <div className="flex items-center justify-between text-white/80">
                  <span>Subtotal</span>
                  <span>PKR {discountedSubtotal.toLocaleString()}</span>
                </div>

                <div className="flex items-center justify-between text-white/80">
                  <span>Delivery ({isBankTransfer ? 'Free Delivery · Bank Transfer' : selectedShipping.name})</span>
                  <span>{isBankTransfer ? 'FREE (PKR 0)' : `PKR ${shippingCharge.toLocaleString()}`}</span>
                </div>

                <div className="flex items-center justify-between text-white pt-3 border-t border-white/15 text-base font-bold font-display">
                  <span>Total Amount</span>
                  <span className="text-white font-bold text-xl sm:text-2xl">PKR {grandTotal.toLocaleString()}</span>
                </div>
              </div>

              {/* Real Policy Links */}
              <div className="pt-4 border-t border-white/15 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] font-display text-white/60">
                <button
                  type="button"
                  onClick={() => setPolicyType('shipping')}
                  className="hover:text-white underline cursor-pointer"
                >
                  Shipping
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => setPolicyType('returns')}
                  className="hover:text-white underline cursor-pointer"
                >
                  Returns
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => setPolicyType('privacy')}
                  className="hover:text-white underline cursor-pointer"
                >
                  Privacy
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => setPolicyType('terms')}
                  className="hover:text-white underline cursor-pointer"
                >
                  Terms
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Policy Modal */}
      {policyType && (
        <Suspense fallback={<OverlayPanelSkeleton variant="modal" />}>
          <PolicyModal type={policyType} onClose={() => setPolicyType(null)} />
        </Suspense>
      )}
    </div>
  );
};
