import express from 'express';
import compression from 'compression';
import path from 'path';
import fs from 'fs';
import nodemailer from 'nodemailer';

// Official Product Catalogue with Authoritative Prices & Stock
const CATALOG_ITEMS = [
  // Authoritative Trousers Collection
  { id: 'BH-T01', name: 'Midnight Blue', price: 5799, stock: 12 },
  { id: 'BH-T06', name: 'Ivory Trousers', price: 5799, stock: 8 },
  { id: 'BH-T07', name: 'Sage Trousers', price: 5799, stock: 11 },
  { id: 'BH-T08', name: 'Stone Trousers', price: 5799, stock: 10 },
  { id: 'BH-T10', name: 'Classic Brown Trousers', price: 5799, stock: 9 },
  { id: 'BH-T09', name: 'Deep Charcoal Balloon Pants', price: 7999, stock: 9 },
  { id: 'BH-T05', name: 'Ash Baggy', price: 7999, stock: 14 },
  { id: 'BH-T11', name: 'Chocolate Balloon Pants', price: 7999, stock: 0, soldOut: true },

  // Authoritative Hoodies & Sweatshirts Collection
  { id: 'BH-H01', name: 'Storm Blue Sweatshirt', price: 4499, stock: 12 },
  { id: 'BH-H02', name: 'Onyx Hoodie', price: 4499, stock: 15 },
  { id: 'BH-H03', name: 'Ivory Sweatshirt', price: 4499, stock: 10 },
  { id: 'BH-H04', name: 'Dusty Rose Hoodie', price: 4499, stock: 8 },
  { id: 'BH-H05', name: 'Off-White Hoodie', price: 4499, stock: 10 },
  { id: 'BH-H06', name: 'Charcoal Raglan Hoodie', price: 4499, stock: 10 },
  { id: 'BH-H07', name: 'Slate Grey Sweatshirt', price: 4499, stock: 10 },
  { id: 'BH-H08', name: 'Chocolate Hoodie', price: 4499, stock: 10 },
  { id: 'BH-H09', name: 'Oatmeal Hoodie', price: 4499, stock: 12 },

  // Authoritative Shirts Collection
  { id: 'BH-S01', name: 'Foam Shirt', subtitle: 'Rough Cuban collar', price: 4249, stock: 0, soldOut: true },
  { id: 'BH-S02', name: 'Cream Shirt', subtitle: 'Rough Cuban collar', price: 4249, stock: 10 },
  { id: 'BH-S03', name: 'Espresso Shirt', subtitle: 'Rough Cuban collar', price: 4249, stock: 10 },
  { id: 'BH-S04', name: 'Maroon Shirt', subtitle: 'Rough Cuban collar', price: 4249, stock: 14 },
  { id: 'BH-S05', name: 'Magnum Shirt', subtitle: 'Rough Cuban collar', price: 4249, stock: 12 },
  { id: 'BH-S06', name: 'Rough Shirt', subtitle: 'Rough Cuban collar', price: 4249, stock: 11 },

  // Backwards compatibility legacy aliases
  { id: 'BH-001', name: 'Midnight Blue', price: 5799, stock: 12 },
  { id: 'BH-002', name: 'Cream', price: 5799, stock: 8 },
  { id: 'BH-003', name: 'Mocha Essentials', price: 5799, stock: 15 },
  { id: 'BH-004', name: 'Latte Essentials', price: 5799, stock: 10 },
  { id: 'BH-005', name: 'Milk Foam', price: 5799, stock: 6 },
  { id: 'BH-006', name: 'Charcoal Balloon Trousers', price: 7999, stock: 9 },
  { id: 'BH-007', name: 'Ash Baggy', price: 7999, stock: 14 },
  { id: 'BH-008', name: 'Ivory Relaxed Linen', price: 5799, stock: 7 },
  { id: 'BH-009', name: 'Sage', price: 5799, stock: 11 },
  { id: 'BH-010', name: 'Stone', price: 5799, stock: 10 },
  { id: 'BH-011', name: 'Chocolate Balloon Pants', price: 7999, stock: 0, soldOut: true },
];

const SHIPPING_METHODS: Record<string, { id: string; name: string; charge: number; estimate: string; description: string }> = {
  standard: {
    id: 'standard',
    name: 'Standard Courier Delivery',
    charge: 250,
    estimate: '3–5 business days',
    description: 'Tracked ground courier to all cities & towns across Pakistan',
  },
  express: {
    id: 'express',
    name: 'Express Courier Delivery',
    charge: 500,
    estimate: '1–2 business days',
    description: 'Priority courier with direct dispatch to major metropolitan hubs',
  },
};

const VALID_SIZES = ['S', 'M', 'L', 'XL'];
const PAIR_DISCOUNT_RATE = 0.15;

function calculateServerPairPricing(validatedItems: Array<{ productId: string; unitPrice: number; quantity: number }>) {
  const topUnitPrices: number[] = [];
  const trouserUnitPrices: number[] = [];
  let rawSubtotal = 0;

  for (const item of validatedItems) {
    rawSubtotal += item.unitPrice * item.quantity;
    if (item.productId.startsWith('BH-S') || item.productId.startsWith('BH-H')) {
      for (let i = 0; i < item.quantity; i++) topUnitPrices.push(item.unitPrice);
    } else if (item.productId.startsWith('BH-T') || item.productId.startsWith('BH-0')) {
      for (let i = 0; i < item.quantity; i++) trouserUnitPrices.push(item.unitPrice);
    }
  }

  topUnitPrices.sort((a, b) => b - a);
  trouserUnitPrices.sort((a, b) => b - a);

  const pairCount = Math.min(topUnitPrices.length, trouserUnitPrices.length);
  let pairDiscount = 0;
  for (let i = 0; i < pairCount; i++) {
    pairDiscount += Math.round((topUnitPrices[i] + trouserUnitPrices[i]) * PAIR_DISCOUNT_RATE);
  }

  const subtotal = Math.max(0, rawSubtotal - pairDiscount);
  return { rawSubtotal, pairCount, pairDiscount, subtotal };
}

const isServerlessRuntime = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = isServerlessRuntime
  ? path.join('/tmp', 'bad-habit-data')
  : path.join(process.cwd(), 'data');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const MEMBERS_FILE = path.join(DATA_DIR, 'members.json');

const memoryOrders: any[] = [];
const memoryMembers: any[] = [];
let ordersHydrated = false;
let membersHydrated = false;
let tempWriteCounter = 0;

// Async mutex serializing all reads/writes to members & orders so concurrent multi-user traffic has zero races
let storeLockChain: Promise<unknown> = Promise.resolve();
const withStoreLock = <T>(task: () => Promise<T>): Promise<T> => {
  const run = storeLockChain.then(task, task);
  storeLockChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
};

// Bounded idempotency cache (max 500 entries, 30 min TTL) + in-flight promise map to coalesce concurrent identical submits
const IDEMPOTENCY_MAX_ENTRIES = 500;
const IDEMPOTENCY_TTL_MS = 30 * 60 * 1000;
const idempotencyCache = new Map<string, { value: any; expiresAt: number }>();
const idempotencyInFlight = new Map<string, Promise<any>>();

const getCachedIdempotentOrder = (key?: string): any | null => {
  if (!key) return null;
  const entry = idempotencyCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    idempotencyCache.delete(key);
    return null;
  }
  return entry.value;
};

const setCachedIdempotentOrder = (key: string, value: any) => {
  const now = Date.now();
  if (idempotencyCache.size >= IDEMPOTENCY_MAX_ENTRIES) {
    for (const [k, v] of idempotencyCache.entries()) {
      if (now > v.expiresAt || idempotencyCache.size >= IDEMPOTENCY_MAX_ENTRIES) {
        idempotencyCache.delete(k);
        if (idempotencyCache.size < IDEMPOTENCY_MAX_ENTRIES * 0.8) break;
      }
    }
  }
  idempotencyCache.set(key, { value, expiresAt: now + IDEMPOTENCY_TTL_MS });
};

const ensureOrderStoreAsync = async () => {
  try {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    try {
      await fs.promises.access(ORDERS_FILE);
    } catch {
      await fs.promises.writeFile(ORDERS_FILE, JSON.stringify([], null, 2));
    }
    try {
      await fs.promises.access(MEMBERS_FILE);
    } catch {
      await fs.promises.writeFile(MEMBERS_FILE, JSON.stringify([], null, 2));
    }
    return true;
  } catch {
    return false;
  }
};

const atomicWriteJsonFile = async (filePath: string, data: unknown) => {
  const ok = await ensureOrderStoreAsync();
  if (!ok) return;
  tempWriteCounter += 1;
  const tempPath = `${filePath}.tmp.${process.pid}.${tempWriteCounter}`;
  await fs.promises.writeFile(tempPath, JSON.stringify(data, null, 2), 'utf-8');
  await fs.promises.rename(tempPath, filePath);
};

const readOrdersAsync = async (): Promise<any[]> => {
  if (ordersHydrated) {
    return memoryOrders;
  }
  try {
    await ensureOrderStoreAsync();
    const raw = await fs.promises.readFile(ORDERS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      memoryOrders.length = 0;
      memoryOrders.push(...parsed.slice(0, 500));
    }
    ordersHydrated = true;
  } catch {
    ordersHydrated = true;
  }
  return memoryOrders;
};

const saveOrderAsync = async (order: any) => {
  const orders = await readOrdersAsync();
  const filtered = orders.filter((o: any) => o.orderNumber !== order.orderNumber);
  filtered.unshift(order);
  const capped = filtered.slice(0, 500);
  memoryOrders.length = 0;
  memoryOrders.push(...capped);

  try {
    await atomicWriteJsonFile(ORDERS_FILE, capped);
  } catch (err: any) {
    console.warn('[BAD HABIT] Async order persistence skipped:', err?.message || err);
  }
};

const normalizeEmail = (raw: unknown): string => String(raw ?? '').trim().toLowerCase();

/**
 * Canonical E.164 phone normalization (+923XXXXXXXXX for Pakistan, +[1-9]... for international).
 */
const normalizePhoneToE164 = (raw: unknown): string => {
  const input = String(raw ?? '').trim();
  if (!input) return '';
  const hasPlus = input.startsWith('+');
  const digits = input.replace(/[^\d]/g, '');
  if (!digits) return '';

  let cleaned = hasPlus ? `+${digits}` : digits;
  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }

  if (cleaned.startsWith('+92')) {
    const sub = cleaned.slice(3).replace(/^0+/, '');
    return sub ? `+92${sub}` : '+92';
  }
  if (cleaned.startsWith('92') && cleaned.length >= 12) {
    const sub = cleaned.slice(2).replace(/^0+/, '');
    return sub ? `+92${sub}` : '+92';
  }
  if (cleaned.startsWith('03') && cleaned.length === 11) {
    return `+92${cleaned.slice(1)}`;
  }
  if (cleaned.startsWith('3') && cleaned.length === 10) {
    return `+92${cleaned}`;
  }

  if (hasPlus) return `+${digits}`;
  if (digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0')) {
    return `+${digits}`;
  }
  return cleaned;
};

const isValidEmail = (email: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const isValidPhoneNumber = (raw: string): boolean => {
  const e164 = normalizePhoneToE164(raw);
  if (!e164) return false;
  if (e164.startsWith('+92')) {
    return /^\+923[0-9]{9}$/.test(e164);
  }
  return /^\+[1-9][0-9]{7,14}$/.test(e164);
};

const PHONE_CONFLICT_ERROR = 'Email/phone Already registered';
const DUPLICATE_IDENTITY_ERROR = 'Email/phone Already registered';

const MEMBER_PROMO_CODE = 'BH-DETECTED';
const MEMBER_FIRST_ORDER_RATE = 0.10;

const PRODUCT_IMAGE_MAP: Record<string, { image: string; category: string }> = {
  'BH-T01': { image: '/assets/trousers_v2/midnight_blue_front_only_v2.webp', category: 'Trousers' },
  'BH-T06': { image: '/assets/trousers_v2/ivory_trousers_front_only_v2.webp', category: 'Trousers' },
  'BH-T07': { image: '/assets/trousers_v2/sage_trousers_front_only_v2.webp', category: 'Trousers' },
  'BH-T08': { image: '/assets/trousers_v2/stone_trousers_front_only_v2.webp', category: 'Trousers' },
  'BH-T10': { image: '/assets/trousers_v2/classic_brown_front_only_v2.webp', category: 'Trousers' },
  'BH-T09': { image: '/assets/trousers_v2/deep_charcoal_front_only_v2.webp', category: 'Trousers' },
  'BH-T05': { image: '/assets/trousers_v2/ash_baggy_front_only_v2.webp', category: 'Trousers' },
  'BH-T11': { image: '/assets/trousers_v2/chocolate_balloon_front_only_v2.webp', category: 'Trousers' },
  'BH-H01': { image: '/assets/hoodies/storm_blue_front_only_v2.webp', category: 'Hoodies' },
  'BH-H02': { image: '/assets/hoodies/onyx_hoodie_front_only_v2.webp', category: 'Hoodies' },
  'BH-H03': { image: '/assets/hoodies/ivory_sweatshirt_front_only_v2.webp', category: 'Hoodies' },
  'BH-H04': { image: '/assets/hoodies/dusty_rose_hoodie_front_only_v2.webp', category: 'Hoodies' },
  'BH-H05': { image: '/assets/hoodies/off_white_hoodie_front_only_v2.webp', category: 'Hoodies' },
  'BH-H06': { image: '/assets/hoodies/charcoal_raglan_hoodie_front_v2.webp', category: 'Hoodies' },
  'BH-H07': { image: '/assets/hoodies/slate_grey_sweatshirt_front_v2.webp', category: 'Hoodies' },
  'BH-H08': { image: '/assets/hoodies/washed_umber_hoodie_front_v2.webp', category: 'Hoodies' },
  'BH-H09': { image: '/assets/hoodies/oatmeal_hoodie_front_v2.webp', category: 'Hoodies' },
  'BH-S05': { image: '/assets/shirts/magnum_boxy_front_v2.webp', category: 'Shirts' },
  'BH-S06': { image: '/assets/shirts/rough_boxy_front_v2.webp', category: 'Shirts' },
  'BH-S04': { image: '/assets/shirts/maroon_boxy_front_v2.webp', category: 'Shirts' },
  'BH-S03': { image: '/assets/shirts/espresso_boxy_front_v2.webp', category: 'Shirts' },
  'BH-S02': { image: '/assets/shirts/cream_boxy_front_v2.webp', category: 'Shirts' },
  'BH-S01': { image: '/assets/shirts/foam_boxy_front_v2.webp', category: 'Shirts' },
};

const readMembersAsync = async (): Promise<any[]> => {
  if (membersHydrated) {
    return memoryMembers;
  }
  try {
    await ensureOrderStoreAsync();
    const raw = await fs.promises.readFile(MEMBERS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      memoryMembers.length = 0;
      memoryMembers.push(
        ...parsed.slice(0, 1000).map((m: any) => ({
          ...m,
          email: normalizeEmail(m?.email),
          phone: normalizePhoneToE164(m?.phone) || String(m?.phone || ''),
        }))
      );
    }
    membersHydrated = true;
  } catch {
    membersHydrated = true;
  }
  return memoryMembers;
};

const writeMembersAsync = async (members: any[]) => {
  const capped = members.slice(0, 1000);
  memoryMembers.length = 0;
  memoryMembers.push(...capped);

  try {
    await atomicWriteJsonFile(MEMBERS_FILE, capped);
  } catch (err: any) {
    console.warn('[BAD HABIT] Async member persistence skipped:', err?.message || err);
  }
};

const upsertMemberRecordAsync = async (member: any) => {
  const members = await readMembersAsync();
  const normalizedMember = {
    ...member,
    email: normalizeEmail(member?.email),
    phone: normalizePhoneToE164(member?.phone) || String(member?.phone || ''),
  };
  const filtered = members.filter((m: any) => m.id !== normalizedMember.id);
  filtered.unshift(normalizedMember);
  await writeMembersAsync(filtered);
  return normalizedMember;
};

const findMemberByIdInList = (members: any[], memberId?: string) => {
  if (!memberId) return null;
  return members.find((m: any) => m.id === memberId) || null;
};

const findMemberByEmailInList = (members: any[], email?: string) => {
  const normEmail = normalizeEmail(email);
  if (!normEmail) return null;
  return members.find((m: any) => normalizeEmail(m.email) === normEmail) || null;
};

const findMemberByPhoneInList = (members: any[], phone?: string) => {
  const normPhone = normalizePhoneToE164(phone);
  if (!normPhone) return null;
  return members.find((m: any) => normalizePhoneToE164(m.phone) === normPhone) || null;
};

const findAllMatchingMembersInList = (
  members: any[],
  {
    memberId,
    email,
    phone,
  }: {
    memberId?: string;
    email?: string;
    phone?: string;
  }
) => {
  const normEmail = normalizeEmail(email);
  const normPhone = normalizePhoneToE164(phone);

  return members.filter((m: any) => {
    if (memberId && m.id === memberId) return true;
    if (normEmail && normalizeEmail(m.email) === normEmail) return true;
    if (normPhone && normalizePhoneToE164(m.phone) === normPhone) return true;
    return false;
  });
};

const findMemberByIdentityInList = (
  members: any[],
  {
    memberId,
    email,
    phone,
  }: {
    memberId?: string;
    email?: string;
    phone?: string;
  }
) => {
  if (memberId) {
    const byId = findMemberByIdInList(members, memberId);
    if (byId) return byId;
  }
  const byEmail = findMemberByEmailInList(members, email);
  if (byEmail) return byEmail;
  const byPhone = findMemberByPhoneInList(members, phone);
  if (byPhone) return byPhone;
  return null;
};

const hasPriorOrderByIdentityInLists = (
  orders: any[],
  members: any[],
  {
    memberId,
    email,
    phone,
  }: {
    memberId?: string;
    email?: string;
    phone?: string;
  }
): boolean => {
  const normEmail = normalizeEmail(email);
  const normPhone = normalizePhoneToE164(phone);

  const orderedInHistory = orders.some((o: any) => {
    const oEmail = normalizeEmail(o?.customer?.email);
    const oPhone = normalizePhoneToE164(o?.customer?.phone);
    const oMemberId = o?.memberId ? String(o.memberId) : '';
    return (
      (memberId && oMemberId === memberId) ||
      (normEmail && oEmail === normEmail) ||
      (normPhone && oPhone === normPhone)
    );
  });
  if (orderedInHistory) return true;

  return members.some((m: any) => {
    if ((m.orderCount || 0) <= 0 && !m.firstOrderDiscountUsed) return false;
    const mEmail = normalizeEmail(m.email);
    const mPhone = normalizePhoneToE164(m.phone);
    return (
      (memberId && m.id === memberId) ||
      (normEmail && mEmail === normEmail) ||
      (normPhone && mPhone === normPhone)
    );
  });
};

const validateFirstOrderPromoAsync = async ({
  code,
  memberId,
  email,
  phone,
  subtotalAfterPair,
  clientPriorOrderUsed,
  persistFlagIfUsed = true,
}: {
  code?: string;
  memberId?: string;
  email?: string;
  phone?: string;
  subtotalAfterPair: number;
  clientPriorOrderUsed?: boolean;
  persistFlagIfUsed?: boolean;
}) => {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode) {
    return { valid: false, applied: false, discountAmount: 0, error: '' };
  }
  if (normalizedCode !== MEMBER_PROMO_CODE) {
    return {
      valid: false,
      applied: false,
      discountAmount: 0,
      error: `Invalid promo code "${normalizedCode}".`,
    };
  }

  const [members, orders] = await Promise.all([readMembersAsync(), readOrdersAsync()]);
  const matchedMembers = findAllMatchingMembersInList(members, { memberId, email, phone });
  const primaryMember = findMemberByIdentityInList(members, { memberId, email, phone });
  if (!primaryMember || matchedMembers.length === 0) {
    return {
      valid: false,
      applied: false,
      requiresMembership: true,
      discountAmount: 0,
      error: 'Become a member and get a flat 10% off on your first order. Join to unlock your code.',
    };
  }

  const alreadyUsed =
    Boolean(clientPriorOrderUsed) ||
    matchedMembers.some(
      (m: any) =>
        Boolean(m.firstOrderDiscountUsed) ||
        Number(m.orderCount || 0) > 0 ||
        hasPriorOrderByIdentityInLists(orders, members, { memberId: m.id, email: m.email, phone: m.phone })
    ) ||
    hasPriorOrderByIdentityInLists(orders, members, { memberId, email, phone });

  if (alreadyUsed) {
    if (persistFlagIfUsed) {
      for (const m of matchedMembers) {
        if (!m.firstOrderDiscountUsed || Number(m.orderCount || 0) === 0) {
          m.firstOrderDiscountUsed = true;
          m.orderCount = Math.max(1, Number(m.orderCount || 0));
          m.updatedAt = new Date().toISOString();
          await upsertMemberRecordAsync(m);
        }
      }
    }
    return {
      valid: false,
      applied: false,
      alreadyUsed: true,
      discountAmount: 0,
      error: `Code ${MEMBER_PROMO_CODE} applies to your first order only and has already been used for this account.`,
    };
  }

  const discountAmount = Math.round(Math.max(0, subtotalAfterPair) * MEMBER_FIRST_ORDER_RATE);
  return {
    valid: true,
    applied: true,
    code: MEMBER_PROMO_CODE,
    discountRate: MEMBER_FIRST_ORDER_RATE,
    discountAmount,
    memberId: primaryMember.id,
  };
};

const ORDER_NOTIFICATION_EMAIL =
  (process.env.ORDER_NOTIFICATION_EMAIL || '').trim() || 'wear@storebadhabit.com';

const formatFromHeader = (rawAddress: string) => {
  const trimmed = rawAddress.trim();
  if (trimmed.includes('<') && trimmed.includes('>')) return trimmed;
  return `"BAD HABIT" <${trimmed}>`;
};

const getEmailTransportConfig = () => {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const rawSmtpPass = (process.env.SMTP_PASS || '').trim();
  const smtpUser = (
    (process.env.SMTP_USER || '').trim() ||
    (rawSmtpPass ? ORDER_NOTIFICATION_EMAIL : '')
  ).trim();
  const smtpHost = (
    (process.env.SMTP_HOST || '').trim() ||
    (smtpUser.toLowerCase().endsWith('@storebadhabit.com') ? 'smtp.sg.aliyun.com' : '')
  ).toLowerCase();
  const smtpPort = Number(
    (process.env.SMTP_PORT || '').trim() || (smtpHost.includes('aliyun.com') ? 465 : 587)
  );
  const gmailUser = (process.env.GMAIL_USER || '').trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || '').trim();
  const customerEmailEnv = (process.env.CUSTOMER_ORDER_EMAIL_ENABLED || 'true').trim().toLowerCase();
  const customerEmailEnvEnabled = !['false', '0', 'no', 'off'].includes(customerEmailEnv);

  return {
    resendKey,
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass: rawSmtpPass,
    useCustomSmtp: Boolean(smtpHost && smtpUser && rawSmtpPass),
    gmailUser,
    gmailPass,
    useGmailSmtp: Boolean(gmailUser && gmailPass),
    customerEmailEnvEnabled,
  };
};

const resolvePublicAssetUrl = (assetPath?: string, fallbackOrigin?: string) => {
  if (!assetPath) return '';
  if (assetPath.startsWith('http://') || assetPath.startsWith('https://')) return assetPath;
  const envBase = (process.env.APP_URL || '').trim();
  const rawFallback = (fallbackOrigin || '').trim();
  const isPrivateOrAuthOrigin =
    /localhost|127\.0\.0\.1|ais-dev-|ais-pre-|\.run\.app|\.ai\.studio/i.test(rawFallback);
  const base = (
    envBase ||
    (!isPrivateOrAuthOrigin && rawFallback ? rawFallback : 'https://www.storebadhabit.com')
  ).replace(/\/+$/, '');
  return `${base}${assetPath.startsWith('/') ? '' : '/'}${assetPath}`;
};

const escapeHtml = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

interface EmailInlineAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
  contentDisposition: 'inline';
  cid: string;
}

const prepareOrderEmailThumbnails = async (
  order: any,
  baseOrigin?: string
): Promise<{ srcByItemIndex: string[]; attachments: EmailInlineAttachment[] }> => {
  const attachments: EmailInlineAttachment[] = [];
  const cidByProductId = new Map<string, string>();
  const srcByItemIndex: string[] = [];

  for (const item of order.items || []) {
    const productId = String(item.productId || '').trim();
    const existingCid = productId ? cidByProductId.get(productId) : undefined;
    if (existingCid) {
      srcByItemIndex.push(`cid:${existingCid}`);
      continue;
    }

    const thumbRelPath = productId ? `/assets/email-thumbs/${productId}.png` : '';
    const diskThumbPath = thumbRelPath
      ? path.join(process.cwd(), 'public', thumbRelPath.replace(/^\/+/, ''))
      : '';
    const publicThumbUrl = thumbRelPath
      ? resolvePublicAssetUrl(thumbRelPath, baseOrigin)
      : resolvePublicAssetUrl(item.image, baseOrigin);

    let pngBuffer: Buffer | null = null;
    if (diskThumbPath && fs.existsSync(diskThumbPath)) {
      try {
        pngBuffer = fs.readFileSync(diskThumbPath);
      } catch {
        pngBuffer = null;
      }
    }

    if (!pngBuffer && publicThumbUrl && publicThumbUrl.toLowerCase().endsWith('.png')) {
      try {
        const res = await fetch(publicThumbUrl, { signal: AbortSignal.timeout(3000) });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.startsWith('image/')) {
          pngBuffer = Buffer.from(await res.arrayBuffer());
        }
      } catch {
        pngBuffer = null;
      }
    }

    if (pngBuffer && pngBuffer.length > 0 && productId) {
      const cid = `bh-item-${productId.toLowerCase()}@storebadhabit.com`;
      cidByProductId.set(productId, cid);
      attachments.push({
        filename: `${productId}.png`,
        content: pngBuffer,
        contentType: 'image/png',
        contentDisposition: 'inline',
        cid,
      });
      srcByItemIndex.push(`cid:${cid}`);
    } else {
      srcByItemIndex.push(publicThumbUrl || resolvePublicAssetUrl(item.image, baseOrigin));
    }
  }

  return { srcByItemIndex, attachments };
};

const buildOrderSummaryContent = (
  order: any,
  options: { forCustomer?: boolean; baseOrigin?: string; itemImageSrcs?: string[] } = {}
) => {
  const isBankTransfer = order.payment?.method === 'bank_transfer';
  const totalArticlesCount = order.items.reduce((s: number, it: any) => s + (it.quantity || 1), 0);

  const itemsLines = order.items
    .map(
      (it: any) =>
        `- ${it.name} (${it.productId}) | Size: ${it.size} | Qty: ${it.quantity} | Line Total: PKR ${it.lineTotal.toLocaleString()}`
    )
    .join('\n');

  const subject = options.forCustomer
    ? `BAD HABIT · Order #${order.orderNumber} Invoice`
    : `[BAD HABIT Order #${order.orderNumber}] ${order.delivery.firstName} ${order.delivery.lastName} · ${order.pricing.formattedTotal}`;

  const textBody = [
    `BAD HABIT · ORDER INVOICE`,
    `ORDER #${order.orderNumber}`,
    `BAD HABIT DETECTED. Your order has been received.`,
    `Placed At: ${order.createdAt}`,
    `========================================`,
    ``,
    `ORDERED ARTICLES (${totalArticlesCount})`,
    itemsLines,
    ``,
    order.pricing.pairDiscount > 0 ? `Articles Total: ${order.pricing.formattedRawSubtotal}` : '',
    order.pricing.pairDiscount > 0
      ? `Pair Discount (15% Off · ${order.pricing.pairCount} ${order.pricing.pairCount === 1 ? 'pair' : 'pairs'}): -${order.pricing.formattedPairDiscount}`
      : '',
    order.pricing.promoDiscount > 0
      ? `First-Order Member Code (${order.pricing.promoCode || MEMBER_PROMO_CODE} · 10% Off): -${order.pricing.formattedPromoDiscount}`
      : '',
    `Delivery Charge: ${order.pricing.shippingCharge === 0 ? 'FREE (PKR 0)' : order.pricing.formattedShippingCharge}`,
    `Order total: ${order.pricing.formattedTotal}`,
    ``,
    `DELIVERY DESTINATION`,
    `${order.delivery.firstName} ${order.delivery.lastName}`,
    `${order.delivery.address}${order.delivery.apartment ? `, ${order.delivery.apartment}` : ''}`,
    `${order.delivery.city}, ${order.delivery.province}${order.delivery.postalCode ? ` ${order.delivery.postalCode}` : ''}, ${order.delivery.country}`,
    `${order.customer.phone} · ${order.customer.email}`,
    order.delivery.landmark ? `Landmark: ${order.delivery.landmark}` : '',
    order.delivery.instructions ? `Instructions: ${order.delivery.instructions}` : '',
    ``,
    `PAYMENT METHOD`,
    `${order.payment.methodName}`,
    isBankTransfer
      ? `Account number: ${order.payment.accountNumber} (${order.payment.accountTitle || 'Meezan Bank - Hassan Ahmed'}) · Send screenshot to: ${order.payment.confirmationPhone}`
      : `${order.payment.statusLabel} · ${order.shippingMethod.estimate} (${order.shippingMethod.name})`,
    ``,
    `storebadhabit.com`,
  ]
    .filter(Boolean)
    .join('\n');

  const htmlItemsRows = order.items
    .map((it: any, idx: number) => {
      const thumbFallback = it.productId
        ? resolvePublicAssetUrl(`/assets/email-thumbs/${it.productId}.png`, options.baseOrigin)
        : resolvePublicAssetUrl(it.image, options.baseOrigin);
      const imgSrc = options.itemImageSrcs?.[idx] || thumbFallback;
      return `
        <tr>
          <td style="padding:14px 0;border-bottom:1px solid #cbd9e6;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;">
              <tr>
                <td width="56" height="56" valign="middle" style="width:56px;height:56px;background-color:#dbeaf7;padding:0;text-align:center;">
                  ${
                    imgSrc
                      ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(it.name)}" width="56" height="56" style="display:block;width:56px;height:56px;margin:0;border:0;" />`
                      : ''
                  }
                </td>
                <td valign="middle" style="padding-left:16px;">
                  <div style="font-size:16px;font-weight:800;line-height:1.25;color:#133853;">${escapeHtml(it.name)}</div>
                  <div style="font-size:13px;line-height:1.4;color:#2b4c65;margin-top:3px;">Size ${escapeHtml(it.size)} &nbsp;/&nbsp; Qty ${escapeHtml(it.quantity)}</div>
                </td>
                <td valign="middle" align="right" style="padding-left:12px;text-align:right;white-space:nowrap;font-size:15px;font-weight:600;color:#133853;">
                  PKR ${Number(it.lineTotal || 0).toLocaleString()}
                </td>
              </tr>
            </table>
          </td>
        </tr>`;
    })
    .join('');

  const fullAddressLine = [
    order.delivery.address,
    order.delivery.apartment,
    `${order.delivery.city}, ${order.delivery.province}${order.delivery.postalCode ? ` ${order.delivery.postalCode}` : ''}`,
    order.delivery.country,
  ]
    .filter(Boolean)
    .map((part) => escapeHtml(part))
    .join('<br/>');

  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light only" />
  <meta name="supported-color-schemes" content="light only" />
  <title>BAD HABIT · Order #${escapeHtml(order.orderNumber)}</title>
  <style>
    :root { color-scheme: light only; supported-color-schemes: light only; }
    @media (prefers-color-scheme: dark) {
      .bh-top-bar { background-color: #133853 !important; }
      .bh-top-brand { color: #ffffff !important; }
      .bh-top-label { color: #e2edf6 !important; }
      .bh-hero-box { background-color: #173d59 !important; }
      .bh-hero-ink { color: #ffffff !important; }
      .bh-hero-sub { color: #dcecf8 !important; }
    }
    [data-ogsc] .bh-top-bar { background-color: #133853 !important; }
    [data-ogsc] .bh-top-brand { color: #ffffff !important; }
    [data-ogsc] .bh-top-label { color: #e2edf6 !important; }
    [data-ogsc] .bh-hero-box { background-color: #173d59 !important; }
    [data-ogsc] .bh-hero-ink { color: #ffffff !important; }
    [data-ogsc] .bh-hero-sub { color: #dcecf8 !important; }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#eef4f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;color:#133853;-webkit-font-smoothing:antialiased;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#eef4f9;padding:16px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:600px;background-color:#ffffff;border-collapse:collapse;overflow:hidden;">
          <!-- TOP NAVY HEADER BAR -->
          <tr>
            <td class="bh-top-bar" style="background-color:#133853;padding:15px 32px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;">
                <tr>
                  <td align="left" valign="middle" class="bh-top-brand" style="font-size:15px;font-weight:800;letter-spacing:0.05em;color:#ffffff;text-transform:uppercase;">
                    BAD HABIT
                  </td>
                  <td align="right" valign="middle" class="bh-top-label" style="font-size:12px;font-weight:500;letter-spacing:0.08em;color:#e2edf6;text-transform:uppercase;">
                    ORDER INVOICE
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- SKY-BLUE HERO BANNER (Solid dark-mode-safe background so text never washes out) -->
          <tr>
            <td class="bh-hero-box" style="background-color:#a5d1ef;padding:34px 32px 32px;">
              <div class="bh-hero-sub" style="font-size:12px;font-weight:700;letter-spacing:0.06em;color:#0e2c42;text-transform:uppercase;margin-bottom:14px;">
                ORDER #${escapeHtml(order.orderNumber)}
              </div>
              <div class="bh-hero-ink" style="font-size:44px;font-weight:900;line-height:0.98;letter-spacing:-0.01em;color:#0e2c42;text-transform:uppercase;margin:0 0 16px 0;">
                BAD HABIT<br/>DETECTED.
              </div>
              <div class="bh-hero-sub" style="font-size:15px;font-weight:500;line-height:1.4;color:#0e2c42;">
                Your order has been received.
              </div>
            </td>
          </tr>

          <!-- MAIN WHITE BODY -->
          <tr>
            <td style="background-color:#ffffff;padding:28px 32px 26px;">
              <div style="font-size:12px;font-weight:800;letter-spacing:0.05em;color:#133853;text-transform:uppercase;padding-bottom:10px;border-bottom:1px solid #cbd9e6;">
                ORDERED ARTICLES (${totalArticlesCount})
              </div>

              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;">
                ${htmlItemsRows}
              </table>

              ${
                order.pricing.pairDiscount > 0 || order.pricing.promoDiscount > 0 || order.pricing.shippingCharge > 0 || isBankTransfer
                  ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;margin-top:14px;font-size:13px;color:#2b4c65;">
                      ${
                        order.pricing.pairDiscount > 0
                          ? `<tr>
                              <td style="padding:3px 0;">Articles Total</td>
                              <td align="right" style="padding:3px 0;text-align:right;">${escapeHtml(order.pricing.formattedRawSubtotal)}</td>
                            </tr>
                            <tr>
                              <td style="padding:3px 0;color:#0f766e;font-weight:600;">Pair Discount (15% Off · ${order.pricing.pairCount} ${order.pricing.pairCount === 1 ? 'pair' : 'pairs'})</td>
                              <td align="right" style="padding:3px 0;text-align:right;color:#0f766e;font-weight:600;">-${escapeHtml(order.pricing.formattedPairDiscount)}</td>
                            </tr>`
                          : ''
                      }
                      ${
                        order.pricing.promoDiscount > 0
                          ? `<tr>
                              <td style="padding:3px 0;color:#0f766e;font-weight:600;">First-Order Member Code (${escapeHtml(order.pricing.promoCode || MEMBER_PROMO_CODE)} · 10% Off)</td>
                              <td align="right" style="padding:3px 0;text-align:right;color:#0f766e;font-weight:600;">-${escapeHtml(order.pricing.formattedPromoDiscount)}</td>
                            </tr>`
                          : ''
                      }
                      <tr>
                        <td style="padding:3px 0;">Delivery (${escapeHtml(order.shippingMethod.name)})</td>
                        <td align="right" style="padding:3px 0;text-align:right;">${order.pricing.shippingCharge === 0 ? 'FREE (PKR 0)' : escapeHtml(order.pricing.formattedShippingCharge)}</td>
                      </tr>
                    </table>`
                  : ''
              }

              <!-- ORDER TOTAL HIGHLIGHT BOX -->
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;margin-top:16px;background-color:#e9f2f9;">
                <tr>
                  <td align="left" valign="middle" style="padding:16px 18px;font-size:16px;font-weight:800;color:#133853;">
                    Order total
                  </td>
                  <td align="right" valign="middle" style="padding:16px 18px;font-size:19px;font-weight:800;color:#133853;text-align:right;white-space:nowrap;">
                    ${escapeHtml(order.pricing.formattedTotal)}
                  </td>
                </tr>
              </table>

              <!-- DELIVERY DESTINATION -->
              <div style="margin-top:26px;">
                <div style="font-size:12px;font-weight:800;letter-spacing:0.05em;color:#133853;text-transform:uppercase;margin-bottom:6px;">
                  DELIVERY DESTINATION
                </div>
                <div style="font-size:14px;line-height:1.55;color:#1f3f58;">
                  <strong style="color:#133853;">${escapeHtml(order.delivery.firstName)} ${escapeHtml(order.delivery.lastName)}</strong><br/>
                  ${fullAddressLine}<br/>
                  ${escapeHtml(order.customer.phone)} &middot; ${escapeHtml(order.customer.email)}
                  ${order.delivery.landmark ? `<br/>Landmark: ${escapeHtml(order.delivery.landmark)}` : ''}
                  ${order.delivery.instructions ? `<br/>Notes: ${escapeHtml(order.delivery.instructions)}` : ''}
                </div>
              </div>

              <!-- PAYMENT METHOD -->
              <div style="margin-top:22px;">
                <div style="font-size:12px;font-weight:800;letter-spacing:0.05em;color:#133853;text-transform:uppercase;margin-bottom:6px;">
                  PAYMENT METHOD
                </div>
                <div style="font-size:14px;line-height:1.55;color:#1f3f58;">
                  <strong style="color:#133853;">${escapeHtml(order.payment.methodName)}</strong>
                  ${
                    isBankTransfer
                      ? `<br/>Account: <strong>${escapeHtml(order.payment.accountNumber)}</strong> (${escapeHtml(order.payment.accountTitle || 'Meezan Bank - Hassan Ahmed')})<br/>Send transfer screenshot to: <strong>${escapeHtml(order.payment.confirmationPhone)}</strong>`
                      : `<br/>${escapeHtml(order.payment.statusLabel)} &middot; ${escapeHtml(order.shippingMethod.estimate)}`
                  }
                </div>
              </div>
            </td>
          </tr>

          <!-- FOOTER BAR -->
          <tr>
            <td style="background-color:#ffffff;border-top:1px solid #cbd9e6;padding:18px 32px 22px;">
              <a href="https://www.storebadhabit.com" style="font-size:13px;color:#133853;text-decoration:none;font-weight:500;">
                storebadhabit.com
              </a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, textBody, htmlBody, itemsLines, isBankTransfer };
};

const dispatchEmailToRecipient = async ({
  order,
  toEmail,
  replyTo,
  subject,
  textBody,
  htmlBody,
  attachments,
  itemsLines,
  allowRelayFallback,
}: {
  order: any;
  toEmail: string;
  replyTo: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  attachments?: EmailInlineAttachment[];
  itemsLines: string;
  isBankTransfer: boolean;
  allowRelayFallback: boolean;
}): Promise<{ sent: boolean; provider: string; recipient: string; reason?: string; activationRequired?: boolean }> => {
  let lastError = '';
  const cfg = getEmailTransportConfig();
  const rawEmailFrom = (process.env.EMAIL_FROM || '').trim();

  // 1. Direct Resend API (when RESEND_API_KEY is configured)
  if (cfg.resendKey) {
    try {
      const resendBody: Record<string, any> = {
        from: rawEmailFrom || 'BAD HABIT Orders <onboarding@resend.dev>',
        to: [toEmail],
        reply_to: replyTo,
        subject,
        text: textBody,
        html: htmlBody,
      };
      if (attachments && attachments.length > 0) {
        resendBody.attachments = attachments.map((att) => ({
          filename: att.filename,
          content: att.content.toString('base64'),
          content_id: att.cid,
        }));
      }
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(resendBody),
        signal: AbortSignal.timeout(8000),
      });
      if (!resendRes.ok) {
        const errText = await resendRes.text();
        throw new Error(`Resend HTTP ${resendRes.status}: ${errText}`);
      }
      console.log(`[BAD HABIT] Order email sent via Resend to ${toEmail} for ${order.orderNumber}`);
      return { sent: true, provider: 'resend', recipient: toEmail };
    } catch (err: any) {
      lastError = err?.message || String(err);
      console.error(`[BAD HABIT] Failed sending order email via Resend to ${toEmail}:`, lastError);
    }
  }

  // 2A. Direct Domain / Enterprise SMTP (e.g., wear@storebadhabit.com via Aliyun Mail SSL/465)
  if (cfg.useCustomSmtp) {
    try {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpPort === 465,
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 8000,
        tls: { minVersion: 'TLSv1.2' },
        auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
      });

      const safeCustomFrom =
        rawEmailFrom && !rawEmailFrom.toLowerCase().includes('resend.dev')
          ? rawEmailFrom
          : cfg.smtpUser;
      await transporter.sendMail({
        from: formatFromHeader(safeCustomFrom),
        to: toEmail,
        replyTo,
        subject,
        text: textBody,
        html: htmlBody,
        attachments: attachments && attachments.length > 0 ? attachments : undefined,
      });
      console.log(`[BAD HABIT] Order email sent via Custom SMTP (${cfg.smtpHost}) to ${toEmail} for ${order.orderNumber}`);
      return {
        sent: true,
        provider: 'custom_smtp',
        recipient: toEmail,
      };
    } catch (err: any) {
      lastError = err?.message || String(err);
      console.error(`[BAD HABIT] Failed sending order email via Custom SMTP to ${toEmail}:`, lastError);
    }
  }

  // 2B. Gmail SMTP fallback (supports Google App Password)
  if (cfg.useGmailSmtp) {
    try {
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 8000,
        auth: { user: cfg.gmailUser, pass: cfg.gmailPass },
      });

      const safeGmailFrom =
        rawEmailFrom && !rawEmailFrom.toLowerCase().includes('resend.dev')
          ? rawEmailFrom
          : cfg.gmailUser;
      await transporter.sendMail({
        from: formatFromHeader(safeGmailFrom),
        to: toEmail,
        replyTo,
        subject,
        text: textBody,
        html: htmlBody,
        attachments: attachments && attachments.length > 0 ? attachments : undefined,
      });
      console.log(`[BAD HABIT] Order email sent via Gmail SMTP to ${toEmail} for ${order.orderNumber}`);
      return {
        sent: true,
        provider: 'gmail_smtp',
        recipient: toEmail,
      };
    } catch (err: any) {
      lastError = err?.message || String(err);
      console.error(`[BAD HABIT] Failed sending order email via Gmail SMTP to ${toEmail}:`, lastError);
    }
  }

  if (!allowRelayFallback) {
    return {
      sent: false,
      provider: cfg.useCustomSmtp ? 'custom_smtp' : cfg.useGmailSmtp ? 'gmail_smtp' : cfg.resendKey ? 'resend' : 'none',
      recipient: toEmail,
      reason:
        lastError ||
        'Configure SMTP_PASS (or GMAIL_APP_PASSWORD / RESEND_API_KEY) in Environment Variables / Secrets to send confirmations directly to customers.',
    };
  }

  // 3. Zero-config HTTPS FormSubmit relay directly targeting store/automation inbox
  try {
    const originHeader = process.env.APP_URL || 'https://www.storebadhabit.com';
    const relayRes = await fetch(
      `https://formsubmit.co/ajax/${encodeURIComponent(toEmail)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Origin: originHeader,
          Referer: `${originHeader}/`,
        },
        body: JSON.stringify({
          _subject: subject,
          _replyto: replyTo,
          _template: 'table',
          _captcha: 'false',
          Order_Number: order.orderNumber,
          Placed_At: order.createdAt,
          Customer_Name: `${order.delivery.firstName} ${order.delivery.lastName}`,
          Customer_Email: order.customer.email,
          Customer_Phone: order.customer.phone,
          Delivery_Address: `${order.delivery.address}${order.delivery.apartment ? `, ${order.delivery.apartment}` : ''}, ${order.delivery.city}, ${order.delivery.province}${order.delivery.postalCode ? ` (${order.delivery.postalCode})` : ''}, ${order.delivery.country}`,
          Landmark_and_Notes: [order.delivery.landmark, order.delivery.instructions].filter(Boolean).join(' · ') || 'None',
          Payment_Method: order.payment.methodName,
          Shipping_Method: `${order.shippingMethod.name} (${order.shippingMethod.estimate})`,
          Articles_Ordered: itemsLines,
          Pair_Discount: order.pricing.pairDiscount > 0 ? `-${order.pricing.formattedPairDiscount} (${order.pricing.pairCount} pair)` : 'PKR 0',
          Delivery_Charge: order.pricing.shippingCharge === 0 ? 'FREE (PKR 0)' : order.pricing.formattedShippingCharge,
          Total_Amount: order.pricing.formattedTotal,
        }),
        signal: AbortSignal.timeout(8000),
      }
    );

    const relayJson: any = await relayRes.json().catch(() => null);
    const relayOk = relayRes.ok && (relayJson?.success === 'true' || relayJson?.success === true);
    const needsActivation =
      typeof relayJson?.message === 'string' &&
      relayJson.message.toLowerCase().includes('activation');

    if (relayOk) {
      console.log(
        `[BAD HABIT] Order ${order.orderNumber} dispatched via HTTPS relay to ${toEmail}`
      );
      return {
        sent: true,
        provider: 'formsubmit_relay',
        recipient: toEmail,
      };
    }

    console.warn(
      `[BAD HABIT] Relay status for ${toEmail} (${order.orderNumber}):`,
      relayJson?.message || relayRes.status
    );
    return {
      sent: false,
      provider: 'formsubmit_relay',
      recipient: toEmail,
      activationRequired: needsActivation,
      reason: relayJson?.message || `HTTP ${relayRes.status}`,
    };
  } catch (err: any) {
    console.error(`[BAD HABIT] Relay dispatch error for ${toEmail}:`, err?.message || err);
    return {
      sent: false,
      provider: 'none',
      recipient: toEmail,
      reason: err?.message || 'Relay unavailable',
    };
  }
};

const sendOrderNotifications = async (
  order: any,
  sendCustomerSummary: boolean,
  baseOrigin?: string
) => {
  const cfg = getEmailTransportConfig();
  const { srcByItemIndex, attachments } = await prepareOrderEmailThumbnails(order, baseOrigin);
  const storePayload = buildOrderSummaryContent(order, {
    forCustomer: false,
    baseOrigin,
    itemImageSrcs: srcByItemIndex,
  });
  const automationEmail = (process.env.ORDER_AUTOMATION_EMAIL || '').trim();
  const customerEmailEnabled = sendCustomerSummary && cfg.customerEmailEnvEnabled;
  const webhookUrl = (process.env.ORDER_WEBHOOK_URL || '').trim();

  const storePromise = dispatchEmailToRecipient({
    order,
    toEmail: ORDER_NOTIFICATION_EMAIL,
    replyTo: order.customer.email,
    ...storePayload,
    attachments,
    allowRelayFallback: true,
  });

  const automationPromise =
    automationEmail && automationEmail.toLowerCase() !== ORDER_NOTIFICATION_EMAIL.toLowerCase()
      ? dispatchEmailToRecipient({
          order,
          toEmail: automationEmail,
          replyTo: order.customer.email,
          ...storePayload,
          attachments,
          allowRelayFallback: true,
        })
      : Promise.resolve(null);

  const customerPromise =
    customerEmailEnabled && order.customer?.email
      ? dispatchEmailToRecipient({
          order,
          toEmail: order.customer.email,
          replyTo: ORDER_NOTIFICATION_EMAIL,
          ...buildOrderSummaryContent(order, {
            forCustomer: true,
            baseOrigin,
            itemImageSrcs: srcByItemIndex,
          }),
          attachments,
          allowRelayFallback: false,
        })
      : Promise.resolve(null);

  const webhookPromise = webhookUrl
    ? fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'order.created',
          orderNumber: order.orderNumber,
          createdAt: order.createdAt,
          customer: order.customer,
          delivery: order.delivery,
          items: order.items,
          shippingMethod: order.shippingMethod,
          payment: order.payment,
          pricing: order.pricing,
          formattedSummary: storePayload.textBody,
        }),
        signal: AbortSignal.timeout(8000),
      })
        .then((hookRes) => hookRes.ok)
        .catch((err: any) => {
          console.error(
            `[BAD HABIT] Automation webhook failed for ${order.orderNumber}:`,
            err?.message || err
          );
          return false;
        })
    : Promise.resolve(false);

  const [storeNotification, automationNotification, customerNotification, webhookSent] =
    await Promise.all([storePromise, automationPromise, customerPromise, webhookPromise]);

  return {
    storeNotification,
    automationNotification,
    customerNotification,
    webhookSent,
  };
};

// Keep background email/webhook jobs alive on Vercel serverless while responding to the customer immediately
const runInBackground = (promise: Promise<unknown>) => {
  const safePromise = Promise.resolve(promise).catch((err: any) => {
    console.error('[BAD HABIT] Background notification error:', err?.message || err);
  });
  try {
    const requestContext = (globalThis as Record<symbol, any>)[Symbol.for('@vercel/request-context')];
    const ctx = requestContext?.get?.();
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(safePromise);
    }
  } catch {
    // Standard Node/Express keeps running background promises natively
  }
};

// Shared notification sender for non-order events (new member registration, wishlist updates)
const dispatchStoreEventEmail = async ({
  toEmail,
  replyTo,
  subject,
  textBody,
  htmlBody,
  attachments,
  relayFields,
  allowRelayFallback = true,
}: {
  toEmail: string;
  replyTo?: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  attachments?: EmailInlineAttachment[];
  relayFields?: Record<string, string>;
  allowRelayFallback?: boolean;
}) => {
  const cfg = getEmailTransportConfig();
  const rawEmailFrom = (process.env.EMAIL_FROM || '').trim();
  let lastError = '';

  if (cfg.resendKey) {
    try {
      const resendBody: Record<string, any> = {
        from: rawEmailFrom || 'BAD HABIT <onboarding@resend.dev>',
        to: [toEmail],
        ...(replyTo ? { reply_to: replyTo } : {}),
        subject,
        text: textBody,
        html: htmlBody,
      };
      if (attachments && attachments.length > 0) {
        resendBody.attachments = attachments.map((att) => ({
          filename: att.filename,
          content: att.content.toString('base64'),
          content_id: att.cid,
        }));
      }
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(resendBody),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) return { sent: true, provider: 'resend', recipient: toEmail };
      lastError = await res.text();
    } catch (err: any) {
      lastError = err?.message || String(err);
    }
  }

  if (cfg.useCustomSmtp) {
    try {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpPort === 465,
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 8000,
        tls: { minVersion: 'TLSv1.2' },
        auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
      });
      const safeCustomFrom =
        rawEmailFrom && !rawEmailFrom.toLowerCase().includes('resend.dev')
          ? rawEmailFrom
          : cfg.smtpUser;
      await transporter.sendMail({
        from: formatFromHeader(safeCustomFrom),
        to: toEmail,
        replyTo,
        subject,
        text: textBody,
        html: htmlBody,
        attachments: attachments && attachments.length > 0 ? attachments : undefined,
      });
      return { sent: true, provider: 'custom_smtp', recipient: toEmail };
    } catch (err: any) {
      lastError = err?.message || String(err);
    }
  }

  if (cfg.useGmailSmtp) {
    try {
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 8000,
        auth: { user: cfg.gmailUser, pass: cfg.gmailPass },
      });
      const safeGmailFrom =
        rawEmailFrom && !rawEmailFrom.toLowerCase().includes('resend.dev')
          ? rawEmailFrom
          : cfg.gmailUser;
      await transporter.sendMail({
        from: formatFromHeader(safeGmailFrom),
        to: toEmail,
        replyTo,
        subject,
        text: textBody,
        html: htmlBody,
        attachments: attachments && attachments.length > 0 ? attachments : undefined,
      });
      return { sent: true, provider: 'gmail_smtp', recipient: toEmail };
    } catch (err: any) {
      lastError = err?.message || String(err);
    }
  }

  if (!allowRelayFallback) {
    return { sent: false, provider: 'none', recipient: toEmail, reason: lastError || 'Direct SMTP not configured' };
  }

  try {
    const originHeader = process.env.APP_URL || 'https://www.storebadhabit.com';
    const relayRes = await fetch(
      `https://formsubmit.co/ajax/${encodeURIComponent(toEmail)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Origin: originHeader,
          Referer: `${originHeader}/`,
        },
        body: JSON.stringify({
          _subject: subject,
          _replyto: replyTo || toEmail,
          _template: 'table',
          _captcha: 'false',
          ...(relayFields || { Message: textBody }),
        }),
        signal: AbortSignal.timeout(8000),
      }
    );
    const relayJson: any = await relayRes.json().catch(() => null);
    const relayOk = relayRes.ok && (relayJson?.success === 'true' || relayJson?.success === true);
    return {
      sent: relayOk,
      provider: 'formsubmit_relay',
      recipient: toEmail,
      reason: relayOk ? undefined : relayJson?.message || `HTTP ${relayRes.status}`,
    };
  } catch (err: any) {
    return { sent: false, provider: 'none', recipient: toEmail, reason: err?.message || 'Relay unavailable' };
  }
};

const sendMemberSignupNotification = async (member: any, baseOrigin?: string) => {
  const subject = `[BAD HABIT New Member] ${member.email} · ${member.phone}`;
  const textBody = [
    `BAD HABIT · NEW MEMBER REGISTRATION`,
    `Member ID: ${member.id}`,
    member.displayName ? `Name: ${member.displayName}` : '',
    `Email: ${member.email}`,
    `Phone: ${member.phone}`,
    `Promo Code Issued: ${MEMBER_PROMO_CODE} (Flat 10% Off First Order Only)`,
    `Registered At: ${member.createdAt}`,
    `storebadhabit.com`,
  ]
    .filter(Boolean)
    .join('\n');

  const htmlBody = `<!DOCTYPE html>
<html lang="en"><body style="margin:0;padding:16px;background:#eef4f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#133853;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background:#ffffff;border-collapse:collapse;">
    <tr><td style="background:#133853;padding:16px 28px;color:#ffffff;font-weight:800;font-size:15px;letter-spacing:0.06em;">BAD HABIT · NEW MEMBER SIGNUP</td></tr>
    <tr><td style="background:#a5d1ef;padding:28px;color:#0e2c42;">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">MEMBER #${escapeHtml(member.id)}</div>
      <div style="font-size:32px;font-weight:900;line-height:1.05;margin:10px 0;">NEW MEMBER<br/>JOINED.</div>
      <div style="font-size:14px;font-weight:600;">First-Order Code Issued: ${MEMBER_PROMO_CODE} (10% Off First Order Only)</div>
    </td></tr>
    <tr><td style="padding:24px 28px;font-size:14px;line-height:1.6;">
      ${member.displayName ? `<div><strong>Name:</strong> ${escapeHtml(member.displayName)}</div>` : ''}
      <div><strong>Email:</strong> ${escapeHtml(member.email)}</div>
      <div><strong>Phone:</strong> ${escapeHtml(member.phone)}</div>
      <div><strong>Promo Code:</strong> ${MEMBER_PROMO_CODE} (10% off first order only)</div>
      <div><strong>Joined At:</strong> ${escapeHtml(member.createdAt)}</div>
    </td></tr>
    <tr><td style="border-top:1px solid #cbd9e6;padding:14px 28px;font-size:12px;color:#133853;">storebadhabit.com</td></tr>
  </table>
</body></html>`;

  const storePromise = dispatchStoreEventEmail({
    toEmail: ORDER_NOTIFICATION_EMAIL,
    replyTo: member.email,
    subject,
    textBody,
    htmlBody,
    relayFields: {
      Event: 'New Member Account Created',
      Member_ID: member.id,
      Member_Name: member.displayName || 'Customer',
      Member_Email: member.email,
      Member_Phone: member.phone,
      First_Order_Code: `${MEMBER_PROMO_CODE} (10% Off First Order Only)`,
      Joined_At: member.createdAt,
    },
    allowRelayFallback: true,
  });

  const customerWelcomeHtml = `<!DOCTYPE html>
<html lang="en"><body style="margin:0;padding:16px;background:#eef4f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#133853;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background:#ffffff;border-collapse:collapse;">
    <tr><td style="background:#133853;padding:16px 28px;color:#ffffff;font-weight:800;font-size:15px;letter-spacing:0.06em;">BAD HABIT · MEMBERSHIP</td></tr>
    <tr><td style="background:#a5d1ef;padding:30px 28px;color:#0e2c42;">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">YOU KNOW YOU WANT IT</div>
      <div style="font-size:36px;font-weight:900;line-height:1.02;margin:12px 0;">WELCOME TO<br/>BAD HABIT.</div>
      <div style="font-size:15px;font-weight:600;">Enjoy a flat 10% off your first order with your exclusive member code:</div>
    </td></tr>
    <tr><td style="padding:26px 28px;text-align:center;">
      <div style="display:inline-block;padding:14px 28px;background:#133853;color:#ffffff;font-size:22px;font-weight:900;letter-spacing:0.12em;">${MEMBER_PROMO_CODE}</div>
      <p style="font-size:13px;color:#2b4c65;margin-top:14px;">Enter <strong>${MEMBER_PROMO_CODE}</strong> at checkout to unlock 10% off your first order. Valid for first-time member orders only.</p>
    </td></tr>
    <tr><td style="border-top:1px solid #cbd9e6;padding:14px 28px;font-size:12px;color:#133853;"><a href="${escapeHtml(resolvePublicAssetUrl('/', baseOrigin))}" style="color:#133853;text-decoration:none;font-weight:600;">storebadhabit.com</a></td></tr>
  </table>
</body></html>`;

  const customerPromise = dispatchStoreEventEmail({
    toEmail: member.email,
    replyTo: ORDER_NOTIFICATION_EMAIL,
    subject: `Welcome to BAD HABIT · Your 10% Off First-Order Code (${MEMBER_PROMO_CODE})`,
    textBody: `Welcome to BAD HABIT! Enter promo code ${MEMBER_PROMO_CODE} at checkout to get a flat 10% off your first order only.\n\nstorebadhabit.com`,
    htmlBody: customerWelcomeHtml,
    allowRelayFallback: false,
  });

  const [storeNotification, customerNotification] = await Promise.all([storePromise, customerPromise]);
  return { storeNotification, customerNotification };
};

const sendWishlistNotification = async ({
  member,
  item,
  baseOrigin,
}: {
  member: any;
  item: { productId: string; name: string; price: string; image: string; category: string; addedAt: string };
  baseOrigin?: string;
}) => {
  const { srcByItemIndex, attachments } = await prepareOrderEmailThumbnails(
    { items: [{ productId: item.productId, image: item.image }] },
    baseOrigin
  );
  const imgSrc =
    srcByItemIndex[0] ||
    resolvePublicAssetUrl(`/assets/email-thumbs/${item.productId}.png`, baseOrigin) ||
    resolvePublicAssetUrl(item.image, baseOrigin);

  const subject = `[BAD HABIT Wishlist] ${member.email} saved ${item.name}`;
  const textBody = [
    `BAD HABIT · WISHLIST ACTIVITY`,
    `Article Added: ${item.name} (${item.productId})`,
    `Category: ${item.category}`,
    `Price: ${item.price}`,
    `Member Email: ${member.email}`,
    `Member Phone: ${member.phone}`,
    member.displayName ? `Member Name: ${member.displayName}` : '',
    `Total Wishlist Items: ${(member.wishlist || []).length}`,
    `Added At: ${item.addedAt}`,
    `storebadhabit.com`,
  ]
    .filter(Boolean)
    .join('\n');

  const htmlBody = `<!DOCTYPE html>
<html lang="en"><body style="margin:0;padding:16px;background:#eef4f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#133853;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background:#ffffff;border-collapse:collapse;">
    <tr><td style="background:#133853;padding:16px 28px;color:#ffffff;font-weight:800;font-size:15px;letter-spacing:0.06em;">BAD HABIT · WISHLIST ALERT</td></tr>
    <tr><td style="background:#a5d1ef;padding:28px;color:#0e2c42;">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">WISHLIST UPDATE</div>
      <div style="font-size:30px;font-weight:900;line-height:1.05;margin:10px 0;">ARTICLE ADDED<br/>TO WISHLIST.</div>
      <div style="font-size:14px;font-weight:600;">${escapeHtml(member.email)} (${escapeHtml(member.phone)})</div>
    </td></tr>
    <tr><td style="padding:24px 28px;">
      <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;">
        <tr>
          <td width="64" height="64" style="background:#dbeaf7;text-align:center;">
            ${imgSrc ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(item.name)}" width="64" height="64" style="display:block;width:64px;height:64px;border:0;" />` : ''}
          </td>
          <td style="padding-left:16px;">
            <div style="font-size:17px;font-weight:800;color:#133853;">${escapeHtml(item.name)}</div>
            <div style="font-size:13px;color:#2b4c65;margin-top:4px;">${escapeHtml(item.category)} &middot; ${escapeHtml(item.productId)}</div>
            <div style="font-size:15px;font-weight:700;color:#133853;margin-top:4px;">${escapeHtml(item.price)}</div>
          </td>
        </tr>
      </table>
      <div style="margin-top:20px;font-size:13px;line-height:1.6;color:#1f3f58;border-top:1px solid #cbd9e6;padding-top:14px;">
        <div><strong>Member Email:</strong> ${escapeHtml(member.email)}</div>
        <div><strong>Member Phone:</strong> ${escapeHtml(member.phone)}</div>
        <div><strong>Added At:</strong> ${escapeHtml(item.addedAt)}</div>
      </div>
    </td></tr>
    <tr><td style="border-top:1px solid #cbd9e6;padding:14px 28px;font-size:12px;color:#133853;">storebadhabit.com</td></tr>
  </table>
</body></html>`;

  return dispatchStoreEventEmail({
    toEmail: ORDER_NOTIFICATION_EMAIL,
    replyTo: member.email,
    subject,
    textBody,
    htmlBody,
    attachments,
    relayFields: {
      Event: 'Member Added Article To Wishlist',
      Article_Name: `${item.name} (${item.productId})`,
      Article_Price: item.price,
      Article_Category: item.category,
      Member_Email: member.email,
      Member_Phone: member.phone,
      Added_At: item.addedAt,
    },
    allowRelayFallback: true,
  });
};

const apiRouter = express.Router();

apiRouter.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    uptime: process.uptime(),
    isProd: process.env.NODE_ENV === 'production',
    serverless: isServerlessRuntime,
  });
});

// Safe non-secret email configuration check endpoint (for deployment verification)
apiRouter.get('/email-config-status', async (req, res) => {
  const cfg = getEmailTransportConfig();
  const directDeliveryConfigured = cfg.useCustomSmtp || cfg.useGmailSmtp || Boolean(cfg.resendKey);
  const payload: any = {
    storeNotificationRecipient: ORDER_NOTIFICATION_EMAIL,
    customerOrderEmailEnabled: cfg.customerEmailEnvEnabled,
    directDeliveryConfigured,
    providersConfigured: {
      customSmtp: cfg.useCustomSmtp,
      smtpHost: cfg.smtpHost || null,
      smtpPort: cfg.smtpPort || null,
      smtpUserConfigured: Boolean(cfg.smtpUser),
      gmailSmtp: cfg.useGmailSmtp,
      resend: Boolean(cfg.resendKey),
    },
  };

  if (req.query.verify === '1') {
    const checks: Record<string, { ok: boolean; error?: string }> = {};
    if (cfg.useCustomSmtp) {
      try {
        const t = nodemailer.createTransport({
          host: cfg.smtpHost,
          port: cfg.smtpPort,
          secure: cfg.smtpPort === 465,
          connectionTimeout: 8000,
          greetingTimeout: 8000,
          socketTimeout: 8000,
          tls: { minVersion: 'TLSv1.2' },
          auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
        });
        await t.verify();
        checks.customSmtp = { ok: true };
      } catch (err: any) {
        checks.customSmtp = { ok: false, error: err?.message || String(err) };
      }
    }
    if (cfg.useGmailSmtp) {
      try {
        const t = nodemailer.createTransport({
          service: 'gmail',
          connectionTimeout: 8000,
          greetingTimeout: 8000,
          socketTimeout: 8000,
          auth: { user: cfg.gmailUser, pass: cfg.gmailPass },
        });
        await t.verify();
        checks.gmailSmtp = { ok: true };
      } catch (err: any) {
        checks.gmailSmtp = { ok: false, error: err?.message || String(err) };
      }
    }
    payload.smtpVerify = checks;
  }

  res.json(payload);
});

// 1. GET /api/config: Store configuration, shipping rules, payment methods
apiRouter.get('/config', (_req, res) => {
  res.json({
    storeName: 'BAD HABIT',
    tagline: 'YOU KNOW YOU WANT IT',
    supportedCountries: ['Pakistan'],
    defaultCountry: 'Pakistan',
    shippingMethods: Object.values(SHIPPING_METHODS),
    paymentMethods: [
      {
        id: 'cod',
        name: 'Cash on Delivery (COD)',
        enabled: true,
        fee: 0,
        description: 'Payment due on delivery at your doorstep (Delivery charge applies).',
      },
      {
        id: 'bank_transfer',
        name: 'Transfer to Bank account - Free Delivery',
        enabled: true,
        fee: 0,
        freeDelivery: true,
        accountNumber: '01210113983722',
        accountTitle: 'Meezan Bank - Hassan Ahmed',
        confirmationPhone: '03310266534',
        description: 'Transfer to Bank account 01210113983722 (Meezan Bank - Hassan Ahmed) and send screenshot to 03310266534 for Free Delivery.',
      },
    ],
    policies: {
      shipping: 'Standard delivery takes 3–5 business days within Pakistan (PKR 250). Express delivery takes 1–2 business days (PKR 500). Bank Transfer orders receive Free Delivery (PKR 0).',
      returns: 'Articles in original condition with tags and packaging may be exchanged within 7 days of delivery. Cash refunds are provided for manufacturing defects.',
      privacy: 'BAD HABIT respects your privacy. Personal contact and shipping details are used strictly for order fulfilment and tracking.',
      terms: 'By placing an order, you agree to receive the selected luxury garments and complete payment via Cash on Delivery or Bank Transfer.',
    },
  });
});

// 2. POST /api/cart/validate: Server-authoritative price & stock check
apiRouter.post('/cart/validate', (req, res) => {
  const { items } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ valid: false, error: 'Shopping bag is empty.' });
  }

  const validatedItems = [];

  for (const item of items) {
    const product = CATALOG_ITEMS.find((p) => p.id === item.productId) as
      | ((typeof CATALOG_ITEMS)[number] & { soldOut?: boolean })
      | undefined;
    if (!product) {
      return res.status(400).json({ valid: false, error: `Invalid product: ${item.productId}` });
    }
    if (product.soldOut || product.stock <= 0) {
      return res.status(400).json({ valid: false, error: `${product.name} is currently Sold Out.` });
    }

    if (!VALID_SIZES.includes(item.size)) {
      return res.status(400).json({ valid: false, error: `Invalid size ${item.size} for ${product.name}` });
    }

    const qty = Math.max(1, Math.min(Number(item.quantity) || 1, product.stock));
    const lineTotal = product.price * qty;

    validatedItems.push({
      productId: product.id,
      name: product.name,
      size: item.size,
      quantity: qty,
      unitPrice: product.price,
      lineTotal,
      image: item.image,
    });
  }

  const pricing = calculateServerPairPricing(validatedItems);

  res.json({
    valid: true,
    items: validatedItems,
    rawSubtotal: pricing.rawSubtotal,
    pairCount: pricing.pairCount,
    pairDiscount: pricing.pairDiscount,
    subtotal: pricing.subtotal,
    formattedRawSubtotal: `PKR ${pricing.rawSubtotal.toLocaleString()}`,
    formattedPairDiscount: `PKR ${pricing.pairDiscount.toLocaleString()}`,
    formattedSubtotal: `PKR ${pricing.subtotal.toLocaleString()}`,
  });
});

// 3. Member Signup / Login (Phone + Email) with strict 1-account-per-phone & 1-account-per-email enforcement
apiRouter.post('/members/session', async (req, res) => {
  try {
    const { email, phone, displayName, dryRun, clientPriorOrderUsed, mode } = req.body || {};
    const authMode: 'register' | 'signin' = mode === 'signin' ? 'signin' : 'register';
    const normEmail = normalizeEmail(email);
    const normPhone = normalizePhoneToE164(phone);

    if (!normEmail || !isValidEmail(normEmail)) {
      return res.status(400).json({ success: false, field: 'email', error: 'Please enter a valid email address.' });
    }
    if (!normPhone || !isValidPhoneNumber(normPhone)) {
      return res.status(400).json({
        success: false,
        field: 'phone',
        error: 'Please enter a valid mobile number (e.g. 03001234567 or +923001234567).',
      });
    }

    const sessionResult = await withStoreLock(async () => {
      const [members, orders] = await Promise.all([readMembersAsync(), readOrdersAsync()]);
      const existingByEmail = findMemberByEmailInList(members, normEmail);
      const existingByPhone = findMemberByPhoneInList(members, normPhone);
      const now = new Date().toISOString();

      if (authMode === 'register') {
        // Strict uniqueness enforcement: 1 email = 1 account AND 1 phone = 1 account
        if (existingByEmail || existingByPhone) {
          return {
            status: 409 as const,
            payload: {
              success: false,
              field:
                existingByEmail && existingByPhone
                  ? 'both'
                  : existingByEmail
                    ? 'email'
                    : 'phone',
              code:
                existingByEmail && !existingByPhone
                  ? 'EMAIL_ALREADY_REGISTERED'
                  : !existingByEmail && existingByPhone
                    ? 'PHONE_ALREADY_REGISTERED'
                    : 'EMAIL_OR_PHONE_ALREADY_REGISTERED',
              error: DUPLICATE_IDENTITY_ERROR,
            },
          };
        }

        const priorOrdered =
          Boolean(clientPriorOrderUsed) ||
          hasPriorOrderByIdentityInLists(orders, members, { email: normEmail, phone: normPhone });
        const rand = Math.floor(10000 + Math.random() * 90000);
        const newMember = {
          id: `mem_${Date.now()}_${rand}`,
          email: normEmail,
          phone: normPhone,
          displayName: displayName ? String(displayName).trim().slice(0, 100) : '',
          promoCode: MEMBER_PROMO_CODE,
          orderCount: priorOrdered ? 1 : 0,
          firstOrderDiscountUsed: priorOrdered,
          firstOrderNumber: null,
          wishlist: [],
          createdAt: now,
          updatedAt: now,
        };

        const saved = await upsertMemberRecordAsync(newMember);
        return {
          status: 201 as const,
          isNew: true,
          member: saved,
          payload: {
            success: true,
            isNewMember: true,
            member: saved,
          },
        };
      }

      // Sign-in mode: require exact matching account (never overwrite phone or split an email across accounts)
      if (!existingByEmail || !existingByPhone || existingByEmail.id !== existingByPhone.id) {
        return {
          status: 401 as const,
          payload: {
            success: false,
            code: 'ACCOUNT_MISMATCH',
            error: 'No matching account found for this email and phone combination.',
          },
        };
      }

      const emailMatches = findAllMatchingMembersInList(members, {
        memberId: existingByEmail.id,
        email: normEmail,
        phone: normPhone,
      });
      const priorOrdered =
        Boolean(clientPriorOrderUsed) ||
        emailMatches.some(
          (m: any) =>
            Boolean(m.firstOrderDiscountUsed) ||
            Number(m.orderCount || 0) > 0 ||
            hasPriorOrderByIdentityInLists(orders, members, {
              memberId: m.id,
              email: m.email,
              phone: m.phone,
            })
        ) ||
        hasPriorOrderByIdentityInLists(orders, members, { email: normEmail, phone: normPhone });

      let needsSave = false;
      if (priorOrdered && (!existingByEmail.firstOrderDiscountUsed || Number(existingByEmail.orderCount || 0) === 0)) {
        existingByEmail.firstOrderDiscountUsed = true;
        existingByEmail.orderCount = Math.max(1, Number(existingByEmail.orderCount || 0));
        needsSave = true;
      }
      if (displayName && !existingByEmail.displayName) {
        existingByEmail.displayName = String(displayName).trim().slice(0, 100);
        needsSave = true;
      }
      if (needsSave) {
        existingByEmail.updatedAt = now;
      }
      const saved = needsSave ? await upsertMemberRecordAsync(existingByEmail) : existingByEmail;
      return {
        status: 200 as const,
        isNew: false,
        member: saved,
        payload: {
          success: true,
          isNewMember: false,
          member: saved,
        },
      };
    });

    if (sessionResult.status !== 201) {
      return res.status(sessionResult.status).json(sessionResult.payload);
    }

    const host = req.get('x-forwarded-host') || req.get('host');
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const reqOrigin = host ? `${proto}://${host}` : '';

    if (!dryRun && sessionResult.member) {
      runInBackground(sendMemberSignupNotification(sessionResult.member, reqOrigin));
    }

    return res.status(201).json({
      ...sessionResult.payload,
      emailNotification: { sent: false, deferred: true },
    });
  } catch (err: any) {
    console.error('[BAD HABIT] /members/session error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Unable to process member session right now.' });
  }
});

// Phone availability check (privacy-safe: returns availability boolean only, never PII)
apiRouter.post('/members/phone/check', async (req, res) => {
  try {
    const { phone, excludeMemberId } = req.body || {};
    const normPhone = normalizePhoneToE164(phone);
    if (!normPhone || !isValidPhoneNumber(normPhone)) {
      return res.status(400).json({
        success: false,
        available: false,
        error: 'Please enter a valid mobile number (e.g. 03001234567 or +923001234567).',
      });
    }
    const members = await readMembersAsync();
    const owner = findMemberByPhoneInList(members, normPhone);
    const available = !owner || (Boolean(excludeMemberId) && owner.id === String(excludeMemberId));
    return res.json({
      success: true,
      available,
      ...(available ? {} : { code: 'PHONE_ALREADY_REGISTERED', error: PHONE_CONFLICT_ERROR }),
    });
  } catch {
    return res.status(500).json({ success: false, available: false, error: 'Phone verification failed.' });
  }
});

// Member Profile / Contact Update (enforces 1-account-per-phone-number atomically)
const handleProfileUpdate = async (req: express.Request, res: express.Response) => {
  try {
    const { memberId, email, phone, displayName } = req.body || {};
    const normEmail = normalizeEmail(email);
    const normPhone = phone !== undefined ? normalizePhoneToE164(phone) : '';

    if (phone !== undefined && (!normPhone || !isValidPhoneNumber(normPhone))) {
      return res.status(400).json({
        success: false,
        field: 'phone',
        error: 'Please enter a valid mobile number (e.g. 03001234567 or +923001234567).',
      });
    }

    const result = await withStoreLock(async () => {
      const members = await readMembersAsync();
      let target = findMemberByIdInList(members, memberId);
      if (!target && normEmail) {
        target = findMemberByEmailInList(members, normEmail);
      }
      if (!target) {
        return { status: 404 as const, payload: { success: false, error: 'Member account not found.' } };
      }
      if (normEmail && normalizeEmail(target.email) !== normEmail) {
        return { status: 403 as const, payload: { success: false, error: 'Account identity mismatch.' } };
      }

      if (normPhone) {
        const phoneOwner = findMemberByPhoneInList(members, normPhone);
        if (phoneOwner && phoneOwner.id !== target.id) {
          return {
            status: 409 as const,
            payload: {
              success: false,
              field: 'phone',
              code: 'PHONE_ALREADY_REGISTERED',
              error: PHONE_CONFLICT_ERROR,
            },
          };
        }
        target.phone = normPhone;
      }

      if (displayName !== undefined) {
        target.displayName = String(displayName).trim().slice(0, 100);
      }
      target.updatedAt = new Date().toISOString();
      const saved = await upsertMemberRecordAsync(target);
      return { status: 200 as const, payload: { success: true, member: saved } };
    });

    return res.status(result.status).json(result.payload);
  } catch (err: any) {
    console.error('[BAD HABIT] /members/profile error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Unable to update member profile right now.' });
  }
};

apiRouter.post('/members/profile', handleProfileUpdate);
apiRouter.patch('/members/profile', handleProfileUpdate);

apiRouter.post('/members/me', async (req, res) => {
  try {
    const { memberId, email, phone, clientPriorOrderUsed } = req.body || {};
    const result = await withStoreLock(async () => {
      const [members, orders] = await Promise.all([readMembersAsync(), readOrdersAsync()]);
      const matched = findAllMatchingMembersInList(members, { memberId, email, phone });
      const member = findMemberByIdentityInList(members, { memberId, email, phone });
      if (!member) {
        return { status: 404 as const, payload: { success: false, error: 'Member not found.' } };
      }
      const priorOrdered =
        Boolean(clientPriorOrderUsed) ||
        matched.some(
          (m: any) =>
            Boolean(m.firstOrderDiscountUsed) ||
            Number(m.orderCount || 0) > 0 ||
            hasPriorOrderByIdentityInLists(orders, members, { memberId: m.id, email: m.email, phone: m.phone })
        ) ||
        hasPriorOrderByIdentityInLists(orders, members, { memberId, email, phone });
      if (priorOrdered && (!member.firstOrderDiscountUsed || Number(member.orderCount || 0) === 0)) {
        member.firstOrderDiscountUsed = true;
        member.orderCount = Math.max(1, Number(member.orderCount || 0));
        member.updatedAt = new Date().toISOString();
        const saved = await upsertMemberRecordAsync(member);
        return { status: 200 as const, payload: { success: true, member: saved } };
      }
      return { status: 200 as const, payload: { success: true, member } };
    });
    return res.status(result.status).json(result.payload);
  } catch {
    return res.status(500).json({ success: false, error: 'Unable to fetch member session.' });
  }
});

apiRouter.post('/wishlist/add', async (req, res) => {
  try {
    const { memberId, email, phone, displayName, productId, dryRun } = req.body || {};
    const product = CATALOG_ITEMS.find((p) => p.id === productId);
    if (!product) {
      return res.status(404).json({ success: false, error: 'Article not found.' });
    }

    const meta = PRODUCT_IMAGE_MAP[product.id] || {
      image: `/assets/email-thumbs/${product.id}.png`,
      category: 'Collection',
    };
    const now = new Date().toISOString();
    const wishlistEntry = {
      productId: product.id,
      name: product.name,
      price: `PKR ${product.price.toLocaleString()}`,
      image: meta.image,
      category: meta.category,
      addedAt: now,
    };

    const lockResult = await withStoreLock(async () => {
      const [members, orders] = await Promise.all([readMembersAsync(), readOrdersAsync()]);
      const normEmail = normalizeEmail(email);
      const normPhone = normalizePhoneToE164(phone);
      let member = findMemberByIdInList(members, memberId) || findMemberByEmailInList(members, normEmail);

      if (member && normPhone && normalizePhoneToE164(member.phone) !== normPhone) {
        const phoneOwner = findMemberByPhoneInList(members, normPhone);
        if (phoneOwner && phoneOwner.id !== member.id) {
          return {
            status: 409 as const,
            payload: {
              success: false,
              field: 'phone',
              code: 'PHONE_ALREADY_REGISTERED',
              error: DUPLICATE_IDENTITY_ERROR,
            },
          };
        }
      }

      if (!member && normPhone) {
        const phoneOwner = findMemberByPhoneInList(members, normPhone);
        if (phoneOwner && normEmail && normalizeEmail(phoneOwner.email) !== normEmail) {
          return {
            status: 409 as const,
            payload: {
              success: false,
              field: 'phone',
              code: 'PHONE_ALREADY_REGISTERED',
              error: DUPLICATE_IDENTITY_ERROR,
            },
          };
        }
        member = phoneOwner;
      }

      if (!member && normEmail && isValidEmail(normEmail) && normPhone && isValidPhoneNumber(normPhone)) {
        const priorOrdered = hasPriorOrderByIdentityInLists(orders, members, {
          memberId,
          email: normEmail,
          phone: normPhone,
        });
        member = {
          id: memberId || `mem_${Date.now()}_${Math.floor(10000 + Math.random() * 90000)}`,
          email: normEmail,
          phone: normPhone,
          displayName: displayName ? String(displayName).trim().slice(0, 100) : '',
          promoCode: MEMBER_PROMO_CODE,
          orderCount: priorOrdered ? 1 : 0,
          firstOrderDiscountUsed: priorOrdered,
          firstOrderNumber: null,
          wishlist: [],
          createdAt: now,
          updatedAt: now,
        };
      }

      if (!member) {
        return {
          status: 401 as const,
          payload: {
            success: false,
            requiresMembership: true,
            error: 'Please become a member or sign in first to add articles to your wishlist.',
          },
        };
      }

      const currentWishlist = Array.isArray(member.wishlist) ? member.wishlist : [];
      member.wishlist = [
        wishlistEntry,
        ...currentWishlist.filter((w: any) => w.productId !== product.id),
      ];
      member.updatedAt = now;
      const savedMember = await upsertMemberRecordAsync(member);
      return {
        status: 200 as const,
        member: savedMember,
      };
    });

    if (lockResult.status !== 200) {
      return res.status(lockResult.status).json(lockResult.payload);
    }

    const host = req.get('x-forwarded-host') || req.get('host');
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const reqOrigin = host ? `${proto}://${host}` : '';

    if (!dryRun && lockResult.member) {
      runInBackground(
        sendWishlistNotification({
          member: lockResult.member,
          item: wishlistEntry,
          baseOrigin: reqOrigin,
        })
      );
    }

    return res.json({
      success: true,
      member: lockResult.member,
      item: wishlistEntry,
      emailNotification: { sent: false, deferred: true },
    });
  } catch (err: any) {
    console.error('[BAD HABIT] /wishlist/add error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Unable to update wishlist right now.' });
  }
});

apiRouter.post('/wishlist/remove', async (req, res) => {
  try {
    const { memberId, email, phone, productId } = req.body || {};
    const result = await withStoreLock(async () => {
      const members = await readMembersAsync();
      const member = findMemberByIdentityInList(members, { memberId, email, phone });
      if (!member) {
        return { status: 401 as const, payload: { success: false, error: 'Member session not found.' } };
      }
      const currentWishlist = Array.isArray(member.wishlist) ? member.wishlist : [];
      member.wishlist = currentWishlist.filter((w: any) => w.productId !== productId);
      member.updatedAt = new Date().toISOString();
      const savedMember = await upsertMemberRecordAsync(member);
      return { status: 200 as const, payload: { success: true, member: savedMember } };
    });
    return res.status(result.status).json(result.payload);
  } catch {
    return res.status(500).json({ success: false, error: 'Unable to update wishlist right now.' });
  }
});

apiRouter.post('/promo/validate', async (req, res) => {
  try {
    const { code, memberId, email, phone, items, clientPriorOrderUsed } = req.body || {};
    let subtotalAfterPair = 0;

    if (Array.isArray(items) && items.length > 0) {
      const validatedItems = [];
      for (const item of items) {
        const product = CATALOG_ITEMS.find((p) => p.id === item?.productId);
        if (product) {
          const qty = Math.max(1, Math.min(Number(item?.quantity) || 1, product.stock || 5));
          validatedItems.push({ productId: product.id, unitPrice: product.price, quantity: qty });
        }
      }
      subtotalAfterPair = calculateServerPairPricing(validatedItems).subtotal;
    }

    const result = await validateFirstOrderPromoAsync({
      code,
      memberId,
      email,
      phone,
      subtotalAfterPair,
      clientPriorOrderUsed: Boolean(clientPriorOrderUsed),
      persistFlagIfUsed: false,
    });

    if (!result.valid) {
      return res.status(400).json({
        valid: false,
        requiresMembership: Boolean(result.requiresMembership),
        alreadyUsed: Boolean(result.alreadyUsed),
        discountAmount: 0,
        error: result.error,
      });
    }

    const finalSubtotal = Math.max(0, subtotalAfterPair - result.discountAmount);
    return res.json({
      valid: true,
      code: result.code,
      discountRate: result.discountRate,
      discountAmount: result.discountAmount,
      formattedDiscountAmount: `PKR ${result.discountAmount.toLocaleString()}`,
      finalSubtotal,
      formattedFinalSubtotal: `PKR ${finalSubtotal.toLocaleString()}`,
      message: `Code ${MEMBER_PROMO_CODE} applied — 10% off your first order!`,
    });
  } catch {
    return res.status(500).json({ valid: false, discountAmount: 0, error: 'Promo verification unavailable.' });
  }
});

// 4. POST /api/orders & /api/orders/create: Create real order with server-authoritative verification + concurrent idempotency guard
apiRouter.post(['/orders', '/orders/create'], async (req, res) => {
  const body = req.body || {};
  const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';

  const cachedOrder = getCachedIdempotentOrder(idempotencyKey);
  if (cachedOrder) {
    return res.json({
      success: true,
      order: cachedOrder,
      duplicatePrevented: true,
    });
  }

  // Coalesce concurrent requests sharing the same idempotencyKey
  if (idempotencyKey && idempotencyInFlight.has(idempotencyKey)) {
    try {
      const inflightResponse = await idempotencyInFlight.get(idempotencyKey);
      return res.status(inflightResponse.status).json(inflightResponse.payload);
    } catch {
      return res.status(500).json({ success: false, error: 'Order submission could not complete.' });
    }
  }

  const processOrder = async (): Promise<{ status: number; payload: Record<string, any> }> => {
    const {
      contact = body.customer,
      delivery,
      items,
      shippingMethodId = body.shipping?.methodId || 'standard',
      paymentMethod = 'cod',
      marketingConsent = false,
      sendOrderSummaryToEmail = true,
      promoCode = '',
      memberId = '',
      clientPriorOrderUsed = false,
    } = body;

    if (!contact || !contact.email || !contact.phone) {
      return {
        status: 400,
        payload: {
          success: false,
          error: 'Please provide both email address and phone number.',
        },
      };
    }

    const normEmail = normalizeEmail(contact.email);
    if (!isValidEmail(normEmail)) {
      return {
        status: 400,
        payload: {
          success: false,
          field: 'email',
          error: 'Please enter a valid email address.',
        },
      };
    }

    const normPhone = normalizePhoneToE164(contact.phone);
    if (!normPhone || !isValidPhoneNumber(normPhone)) {
      return {
        status: 400,
        payload: {
          success: false,
          field: 'phone',
          error: 'Please enter a valid Pakistani mobile number (e.g. 03001234567 or +923001234567).',
        },
      };
    }

    if (!delivery || !delivery.firstName || !delivery.lastName || !delivery.address || !delivery.city || !delivery.province) {
      return {
        status: 400,
        payload: {
          success: false,
          error: 'Please fill in all required delivery fields (first name, last name, street address, city, and province).',
        },
      };
    }

    const rawCountry = String(delivery.country ?? '').trim();
    if (rawCountry && !/^(pk|pak|pakistan)$/i.test(rawCountry)) {
      return {
        status: 400,
        payload: {
          success: false,
          field: 'country',
          error: 'Delivery is currently available exclusively within Pakistan.',
        },
      };
    }

    if (!Array.isArray(items) || items.length === 0) {
      return {
        status: 400,
        payload: {
          success: false,
          error: 'Cannot place an order with an empty shopping bag.',
        },
      };
    }

    const validatedItems: {
      productId: string;
      name: string;
      size: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
      image: string;
    }[] = [];
    for (const item of items) {
      const product = CATALOG_ITEMS.find((p) => p.id === item?.productId) as
        | ((typeof CATALOG_ITEMS)[number] & { soldOut?: boolean })
        | undefined;
      if (!product) {
        return {
          status: 400,
          payload: {
            success: false,
            error: `Unrecognized product item ${item?.productId}.`,
          },
        };
      }
      if (product.soldOut || product.stock <= 0) {
        return {
          status: 400,
          payload: {
            success: false,
            error: `${product.name} is currently Sold Out.`,
          },
        };
      }
      if (!VALID_SIZES.includes(item?.size)) {
        return {
          status: 400,
          payload: {
            success: false,
            error: `Size ${item?.size} is unavailable for ${product.name}.`,
          },
        };
      }

      const qty = Math.max(1, Math.min(Number(item?.quantity) || 1, product.stock));
      const lineTotal = product.price * qty;

      validatedItems.push({
        productId: product.id,
        name: product.name,
        size: item.size,
        quantity: qty,
        unitPrice: product.price,
        lineTotal,
        image: item.image,
      });
    }

    if (paymentMethod !== 'cod' && paymentMethod !== 'bank_transfer') {
      return {
        status: 400,
        payload: {
          success: false,
          error: 'Unsupported payment method selected.',
        },
      };
    }

    const isBankTransfer = paymentMethod === 'bank_transfer';
    const pairPricing = calculateServerPairPricing(validatedItems);

    // Atomic store lock protects promo redemption, order recording, and member order counts
    const lockStep = await withStoreLock(async () => {
      let appliedPromoCode = '';
      let promoDiscount = 0;

      if (String(promoCode || '').trim()) {
        const promoCheck = await validateFirstOrderPromoAsync({
          code: promoCode,
          memberId,
          email: normEmail,
          phone: normPhone,
          subtotalAfterPair: pairPricing.subtotal,
          clientPriorOrderUsed: Boolean(clientPriorOrderUsed),
          persistFlagIfUsed: true,
        });
        if (!promoCheck.valid) {
          return {
            ok: false as const,
            errorStatus: 400,
            errorPayload: {
              success: false,
              field: 'promoCode',
              alreadyUsed: Boolean(promoCheck.alreadyUsed),
              error: promoCheck.error,
            },
          };
        }
        appliedPromoCode = promoCheck.code || MEMBER_PROMO_CODE;
        promoDiscount = promoCheck.discountAmount;
      }

      const discountedSubtotalAfterPromo = Math.max(0, pairPricing.subtotal - promoDiscount);
      const selectedShipping = SHIPPING_METHODS[shippingMethodId] || SHIPPING_METHODS.standard;
      const shippingCharge = isBankTransfer ? 0 : selectedShipping.charge;
      const codFee = 0;
      const grandTotal = discountedSubtotalAfterPromo + shippingCharge;

      const randomSuffix = Math.floor(10000 + Math.random() * 90000);
      const orderNumber = `BH-26-${randomSuffix}`;
      const orderId = `ord_${Date.now()}_${randomSuffix}`;
      const members = await readMembersAsync();
      const primaryMatchedMember = findMemberByIdentityInList(members, {
        memberId,
        email: normEmail,
        phone: normPhone,
      });

      const newOrder = {
        id: orderId,
        orderNumber,
        memberId: memberId || primaryMatchedMember?.id || undefined,
        createdAt: new Date().toISOString(),
        customer: {
          email: normEmail,
          phone: normPhone,
          marketingConsent: Boolean(marketingConsent),
        },
        delivery: {
          country: 'Pakistan',
          firstName: String(delivery.firstName).trim(),
          lastName: String(delivery.lastName).trim(),
          address: String(delivery.address).trim(),
          apartment: delivery.apartment ? String(delivery.apartment).trim() : '',
          city: String(delivery.city).trim(),
          province: String(delivery.province).trim(),
          postalCode: delivery.postalCode ? String(delivery.postalCode).trim() : '',
          landmark: delivery.landmark ? String(delivery.landmark).trim() : '',
          instructions: delivery.instructions ? String(delivery.instructions).trim() : '',
        },
        items: validatedItems,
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
              charge: 0,
              codFee: 0,
            }
          : {
              method: 'cod',
              methodName: 'Cash on Delivery (COD)',
              status: 'pending_delivery',
              statusLabel: 'Payment due on delivery',
              charge: codFee,
              codFee,
            },
        pricing: {
          currency: 'PKR',
          rawSubtotal: pairPricing.rawSubtotal,
          pairCount: pairPricing.pairCount,
          pairDiscount: pairPricing.pairDiscount,
          promoCode: appliedPromoCode || undefined,
          promoDiscount,
          subtotalAfterPair: pairPricing.subtotal,
          subtotal: discountedSubtotalAfterPromo,
          shippingCharge,
          codFee,
          total: grandTotal,
          formattedRawSubtotal: `PKR ${pairPricing.rawSubtotal.toLocaleString()}`,
          formattedPairDiscount: `PKR ${pairPricing.pairDiscount.toLocaleString()}`,
          formattedPromoDiscount: `PKR ${promoDiscount.toLocaleString()}`,
          formattedSubtotal: `PKR ${discountedSubtotalAfterPromo.toLocaleString()}`,
          formattedShippingCharge: `PKR ${shippingCharge.toLocaleString()}`,
          formattedCodFee: `PKR ${codFee.toLocaleString()}`,
          formattedTotal: `PKR ${grandTotal.toLocaleString()}`,
        },
      };

      await saveOrderAsync(newOrder);

      const matchedMembers = findAllMatchingMembersInList(members, {
        memberId,
        email: newOrder.customer.email,
        phone: newOrder.customer.phone,
      });
      const nowIso = new Date().toISOString();
      let returnedMember: any = null;
      for (const matched of matchedMembers) {
        matched.orderCount = Number(matched.orderCount || 0) + 1;
        matched.firstOrderDiscountUsed = true;
        matched.firstOrderNumber = matched.firstOrderNumber || orderNumber;
        matched.updatedAt = nowIso;
        const saved = await upsertMemberRecordAsync(matched);
        if (!returnedMember || (memberId && saved.id === memberId)) {
          returnedMember = saved;
        }
      }

      return { ok: true as const, newOrder, returnedMember };
    });

    if (!lockStep.ok) {
      return {
        status: lockStep.errorStatus,
        payload: lockStep.errorPayload,
      };
    }

    const { newOrder, returnedMember } = lockStep;
    console.log(
      `[BAD HABIT] Order placed successfully: ${newOrder.orderNumber} for PKR ${newOrder.pricing.total.toLocaleString()} (${newOrder.customer.email})`
    );

    const host = req.get('x-forwarded-host') || req.get('host');
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const reqOrigin = host ? `${proto}://${host}` : '';

    if (idempotencyKey) {
      setCachedIdempotentOrder(idempotencyKey, newOrder);
    }

    // Dispatch order emails & webhook asynchronously so mobile/desktop checkout completes in <50ms
    runInBackground(
      (async () => {
        const {
          storeNotification,
          automationNotification,
          customerNotification,
          webhookSent,
        } = await sendOrderNotifications(newOrder, sendOrderSummaryToEmail !== false, reqOrigin);

        const enrichedOrder = {
          ...newOrder,
          notifications: {
            storeEmailSent: storeNotification.sent,
            customerEmailSent: Boolean(customerNotification?.sent),
            automationEmailSent: Boolean(automationNotification?.sent),
            webhookSent,
            provider: customerNotification?.provider || storeNotification.provider,
            storeResult: storeNotification,
            customerResult: customerNotification,
          },
        };

        await withStoreLock(async () => {
          await saveOrderAsync(enrichedOrder);
        });

        if (idempotencyKey) {
          setCachedIdempotentOrder(idempotencyKey, enrichedOrder);
        }
      })()
    );

    return {
      status: 201,
      payload: {
        success: true,
        order: newOrder,
        member: returnedMember,
        emailNotification: { sent: false, deferred: true },
      },
    };
  };

  const execution = processOrder();
  if (idempotencyKey) {
    idempotencyInFlight.set(idempotencyKey, execution);
  }

  try {
    const result = await execution;
    return res.status(result.status).json(result.payload);
  } catch (err: any) {
    console.error('[BAD HABIT] /orders/create error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Unable to complete order right now. Please try again.' });
  } finally {
    if (idempotencyKey) {
      idempotencyInFlight.delete(idempotencyKey);
    }
  }
});

// 4. GET /api/orders/:orderNumber: Retrieve order for confirmation and verification
apiRouter.get('/orders/:orderNumber', async (req, res) => {
  try {
    const { orderNumber } = req.params;
    const orders = await readOrdersAsync();
    const order = orders.find((o: any) => o.orderNumber === orderNumber || o.id === orderNumber);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found.' });
    }
    return res.json({ success: true, order });
  } catch {
    return res.status(500).json({ success: false, error: 'Unable to look up order.' });
  }
});

const PAGE_SEO_LIST = [
  { id: 'BH-T01', name: 'Midnight Blue', category: 'Trousers', numericPrice: '5799', image: '/assets/trousers_v2/midnight_blue_front_only_v2.webp', description: 'Midnight Blue — Pure washed architectural linen trousers by BAD HABIT. PKR 5,799.' },
  { id: 'BH-T06', name: 'Ivory Trousers', category: 'Trousers', numericPrice: '5799', image: '/assets/trousers_v2/ivory_trousers_front_only_v2.webp', description: 'Ivory Trousers — Natural textured slub linen blend trousers by BAD HABIT. PKR 5,799.' },
  { id: 'BH-T07', name: 'Sage Trousers', category: 'Trousers', numericPrice: '5799', image: '/assets/trousers_v2/sage_trousers_front_only_v2.webp', description: 'Sage Trousers — Garment-dyed cotton-linen weave trousers by BAD HABIT. PKR 5,799.' },
  { id: 'BH-T08', name: 'Stone Trousers', category: 'Trousers', numericPrice: '5799', image: '/assets/trousers_v2/stone_trousers_front_only_v2.webp', description: 'Stone Trousers — Earth-tone washed linen architectural trousers by BAD HABIT. PKR 5,799.' },
  { id: 'BH-T10', name: 'Classic Brown Trousers', category: 'Trousers', numericPrice: '5799', image: '/assets/trousers_v2/classic_brown_front_only_v2.webp', description: 'Classic Brown Trousers — Garment-washed cotton twill by BAD HABIT. PKR 5,799.' },
  { id: 'BH-T09', name: 'Deep Charcoal Balloon Pants', category: 'Trousers', numericPrice: '7999', image: '/assets/trousers_v2/deep_charcoal_front_only_v2.webp', description: 'Deep Charcoal Balloon Pants — Volumetric structured twill by BAD HABIT. PKR 7,999.' },
  { id: 'BH-T05', name: 'Ash Baggy', category: 'Trousers', numericPrice: '7999', image: '/assets/trousers_v2/ash_baggy_front_only_v2.webp', description: 'Ash Baggy Trousers — Wide architectural drape by BAD HABIT. PKR 7,999.' },
  { id: 'BH-T11', name: 'Chocolate Balloon Pants', category: 'Trousers', numericPrice: '7999', image: '/assets/trousers_v2/chocolate_balloon_front_only_v2.webp', description: 'Chocolate Balloon Pants — Volumetric structured heavy-loopback cotton by BAD HABIT. PKR 7,999.' },
  { id: 'BH-H01', name: 'Storm Blue Sweatshirt', category: 'Hoodies', numericPrice: '4499', image: '/assets/hoodies/storm_blue_front_only_v2.webp', description: 'Storm Blue Sweatshirt — Heavyweight loopback French terry by BAD HABIT. PKR 4,499.' },
  { id: 'BH-H02', name: 'Onyx Hoodie', category: 'Hoodies', numericPrice: '4499', image: '/assets/hoodies/onyx_hoodie_front_only_v2.webp', description: 'Onyx Hoodie — 500 GSM heavyweight brushed fleece by BAD HABIT. PKR 4,499.' },
  { id: 'BH-H03', name: 'Ivory Sweatshirt', category: 'Hoodies', numericPrice: '4499', image: '/assets/hoodies/ivory_sweatshirt_front_only_v2.webp', description: 'Ivory Sweatshirt — Heavyweight fleece in natural ivory by BAD HABIT. PKR 4,499.' },
  { id: 'BH-H04', name: 'Dusty Rose Hoodie', category: 'Hoodies', numericPrice: '4499', image: '/assets/hoodies/dusty_rose_hoodie_front_only_v2.webp', description: 'Dusty Rose Hoodie — Peach-finish brushed cotton by BAD HABIT. PKR 4,499.' },
  { id: 'BH-H05', name: 'Off-White Hoodie', category: 'Hoodies', numericPrice: '4499', image: '/assets/hoodies/off_white_hoodie_front_only_v2.webp', description: 'Off-White Hoodie — 480 GSM heavyweight fleece by BAD HABIT. PKR 4,499.' },
  { id: 'BH-H06', name: 'Charcoal Raglan Hoodie', category: 'Hoodies', numericPrice: '4499', image: '/assets/hoodies/charcoal_raglan_hoodie_front_v2.webp', description: 'Charcoal Raglan Hoodie — 500 GSM acid-washed French terry by BAD HABIT. PKR 4,499.' },
  { id: 'BH-H07', name: 'Slate Grey Sweatshirt', category: 'Hoodies', numericPrice: '4499', image: '/assets/hoodies/slate_grey_sweatshirt_front_v2.webp', description: 'Slate Grey Sweatshirt — Pigment-dyed heavyweight cotton by BAD HABIT. PKR 4,499.' },
  { id: 'BH-H08', name: 'Chocolate Hoodie', category: 'Hoodies', numericPrice: '4499', image: '/assets/hoodies/washed_umber_hoodie_front_v2.webp', description: 'Chocolate Hoodie — 480 GSM enzyme-washed brushed cotton fleece by BAD HABIT. PKR 4,499.' },
  { id: 'BH-H09', name: 'Oatmeal Hoodie', category: 'Hoodies', numericPrice: '4499', image: '/assets/hoodies/oatmeal_hoodie_front_v2.webp', description: 'Oatmeal Hoodie — 500 GSM heavyweight brushed fleece by BAD HABIT. PKR 4,499.' },
  { id: 'BH-S05', name: 'Magnum Shirt', category: 'Shirts', numericPrice: '4249', image: '/assets/shirts/magnum_boxy_front_v2.webp', description: 'Magnum Shirt (Rough Cuban collar) — Matte poplin by BAD HABIT. PKR 4,249.' },
  { id: 'BH-S06', name: 'Rough Shirt', category: 'Shirts', numericPrice: '4249', image: '/assets/shirts/rough_boxy_front_v2.webp', description: 'Rough Shirt (Rough Cuban collar) — Textured European poplin by BAD HABIT. PKR 4,249.' },
  { id: 'BH-S04', name: 'Maroon Shirt', category: 'Shirts', numericPrice: '4249', image: '/assets/shirts/maroon_boxy_front_v2.webp', description: 'Maroon Shirt (Rough Cuban collar) — Garment-washed poplin by BAD HABIT. PKR 4,249.' },
  { id: 'BH-S03', name: 'Espresso Shirt', category: 'Shirts', numericPrice: '4249', image: '/assets/shirts/espresso_boxy_front_v2.webp', description: 'Espresso Shirt (Rough Cuban collar) — Washed mulberry silk blend by BAD HABIT. PKR 4,249.' },
  { id: 'BH-S02', name: 'Cream Shirt', category: 'Shirts', numericPrice: '4249', image: '/assets/shirts/cream_boxy_front_v2.webp', description: 'Cream Shirt (Rough Cuban collar) — Textured slub cotton by BAD HABIT. PKR 4,249.' },
  { id: 'BH-S01', name: 'Foam Shirt', category: 'Shirts', numericPrice: '4249', image: '/assets/shirts/foam_boxy_front_v2.webp', description: 'Foam Shirt (Rough Cuban collar) — European poplin cotton by BAD HABIT. PKR 4,249.' },
];

const PAGE_PRODUCT_BY_SLUG = new Map<string, (typeof PAGE_SEO_LIST)[number]>();
for (const item of PAGE_SEO_LIST) {
  const plainSlug = item.name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const canonicalSlug =
    item.category === 'Trousers' && !plainSlug.endsWith('-trousers') && !plainSlug.endsWith('-pants')
      ? `${plainSlug}-trousers`
      : plainSlug;
  PAGE_PRODUCT_BY_SLUG.set(canonicalSlug, item);
  if (!PAGE_PRODUCT_BY_SLUG.has(plainSlug)) PAGE_PRODUCT_BY_SLUG.set(plainSlug, item);
  if (item.id === 'BH-H08') PAGE_PRODUCT_BY_SLUG.set('washed-umber-hoodie', item);
}

apiRouter.get('/page', (req, res) => {
  // Always strip HTTP Range header so Meta Sharing Debugger receives 200 OK instead of 206
  delete req.headers.range;
  const rawPath = typeof req.query.path === 'string' ? req.query.path : req.originalUrl || '/';
  const cleanPath = (rawPath.split('?')[0] || '/').replace(/^\/api\/page\/?/, '/');
  const normalizedPath = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;

  const rawHost = req.get('x-forwarded-host') || req.get('host');
  const host = rawHost ? rawHost.split(',')[0].trim() : 'storebadhabit.com';
  const rawProto = req.get('x-forwarded-proto') || req.protocol || 'https';
  const proto = rawProto.split(',')[0].trim() || 'https';
  const origin = `${proto}://${host}`;
  const ogUrl = `${origin}${normalizedPath}`;
  const ogImageUrl = `${origin}/og-bad-habit.jpg`;

  const candidates = [
    path.join(process.cwd(), 'dist', 'index.html'),
    path.join(process.cwd(), 'index.html'),
  ];
  let html = '';
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      html = fs.readFileSync(candidate, 'utf-8');
      break;
    }
  }

  if (!html) {
    return res
      .status(200)
      .set({
        'Content-Type': 'text/html; charset=utf-8',
        'Accept-Ranges': 'none',
        'Cache-Control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400',
      })
      .send('<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>BAD HABIT</title></head><body>BAD HABIT</body></html>');
  }

  let out = html
    .replace(/https:\/\/storebadhabit\.com\/og-bad-habit\.jpg/g, escapeHtml(ogImageUrl))
    .replace(/https:\/\/storebadhabit\.com\//g, escapeHtml(ogUrl));

  const envFbAppId = (process.env.FB_APP_ID || '').trim();
  if (envFbAppId) {
    if (/<meta\s+property="fb:app_id"/i.test(out)) {
      out = out.replace(/(<meta\s+property="fb:app_id"\s+content=")[^"]*(")/i, `$1${escapeHtml(envFbAppId)}$2`);
    } else {
      out = out.replace(/<meta\s+property="og:site_name"/i, `<meta property="fb:app_id" content="${escapeHtml(envFbAppId)}" />\n    <meta property="og:site_name"`);
    }
  }

  let slug = normalizedPath.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (slug.startsWith('products/')) slug = slug.slice('products/'.length);
  else if (slug.startsWith('product/')) slug = slug.slice('product/'.length);
  const product = slug ? PAGE_PRODUCT_BY_SLUG.get(slug) : undefined;

  if (product) {
    const title = `${product.name} — BAD HABIT`;
    const safeTitle = escapeHtml(title);
    const safeDesc = escapeHtml(product.description);
    out = out
      .replace(/<title>.*?<\/title>/i, `<title>${safeTitle}</title>`)
      .replace(/(<meta\s+name="description"\s+content=")[^"]*(")/i, `$1${safeDesc}$2`)
      .replace(/(<meta\s+property="og:title"\s+content=")[^"]*(")/i, `$1${safeTitle}$2`)
      .replace(/(<meta\s+property="og:description"\s+content=")[^"]*(")/i, `$1${safeDesc}$2`)
      .replace(/(<meta\s+property="og:type"\s+content=")[^"]*(")/i, `$1product$2`)
      .replace(/(<meta\s+name="twitter:title"\s+content=")[^"]*(")/i, `$1${safeTitle}$2`)
      .replace(/(<meta\s+name="twitter:description"\s+content=")[^"]*(")/i, `$1${safeDesc}$2`)
      .replace(
        /<!-- HERO_PRELOAD_START -->[\s\S]*?<!-- HERO_PRELOAD_END -->/,
        `<link rel="preload" as="image" type="image/webp" href="/clean_plate_mobile_hd.webp?v=opt30" media="(max-width: 767px)" fetchpriority="high" />\n    <link rel="preload" as="image" type="image/avif" href="/clean_plate_1376.avif?v=opt26" media="(min-width: 768px)" fetchpriority="high" />\n    <link rel="preload" as="image" type="image/webp" href="${escapeHtml(product.image)}" fetchpriority="high" />\n    <meta property="product:price:amount" content="${product.numericPrice}" />\n    <meta property="product:price:currency" content="PKR" />`
      );
  }

  res.status(200).set({
    'Content-Type': 'text/html; charset=utf-8',
    'Accept-Ranges': 'none',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400',
  });
  return res.send(out);
});

// Global Express JSON & route error handler
apiRouter.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: 'Invalid JSON request payload.' });
  }
  console.error('[BAD HABIT] API middleware error:', err?.message || err);
  return res.status(500).json({ success: false, error: 'Internal server error.' });
});

export function createApiApp() {
  const app = express();
  app.use((req, res, next) => {
    delete req.headers.range;
    res.setHeader('Accept-Ranges', 'none');
    next();
  });
  app.use(compression({ threshold: 1024 }));
  app.use(express.json({ limit: '1mb' }));
  app.get('/healthz', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      uptime: process.uptime(),
      isProd: process.env.NODE_ENV === 'production',
    });
  });
  app.use('/api', apiRouter);
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ success: false, error: 'Invalid JSON request payload.' });
    }
    return res.status(500).json({ success: false, error: 'Internal server error.' });
  });
  return app;
}

// Standalone Express instance exported as default for Vercel Serverless Functions
const vercelApp = express();
vercelApp.use((req, res, next) => {
  delete req.headers.range;
  res.setHeader('Accept-Ranges', 'none');

  // Reconstruct /api/<subpath> when Vercel rewrites /api/(.*) -> /api?__apiPath=$1
  const rawApiPathVal = req.query?.__apiPath;
  const rawApiPath = Array.isArray(rawApiPathVal)
    ? String(rawApiPathVal[0] || '')
    : typeof rawApiPathVal === 'string'
      ? rawApiPathVal
      : '';

  if (rawApiPath) {
    const cleanSub = rawApiPath.replace(/^\/+/, '');
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(req.query)) {
      if (k === '__apiPath') continue;
      if (Array.isArray(v)) {
        for (const item of v) params.append(k, String(item));
      } else if (v !== undefined) {
        params.append(k, String(v));
      }
    }
    delete (req.query as Record<string, unknown>).__apiPath;
    const qs = params.toString();
    req.url = `/api/${cleanSub}${qs ? `?${qs}` : ''}`;
  } else if (
    (req.url === '/api' ||
      req.url.startsWith('/api?') ||
      req.url === '/api/index' ||
      req.url.startsWith('/api/index?')) &&
    req.originalUrl &&
    req.originalUrl.startsWith('/api/') &&
    !req.originalUrl.startsWith('/api/index')
  ) {
    req.url = req.originalUrl;
  }

  next();
});
vercelApp.use(compression({ threshold: 1024 }));
vercelApp.use(express.json({ limit: '1mb' }));
vercelApp.use('/api', apiRouter);
// Fallback mount in case Vercel rewrites strip the /api prefix
vercelApp.use('/', apiRouter);
vercelApp.use((_req, res) => {
  res.status(404).json({ success: false, error: 'API endpoint not found.' });
});
vercelApp.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: 'Invalid JSON request payload.' });
  }
  return res.status(500).json({ success: false, error: 'Internal server error.' });
});

export default vercelApp;
