import { features as F } from "../lib/features.js";
import {BankReview} from "./BankReview.jsx";
import {settingsClient} from "./settings.js";
import {changes,replay} from "./drafts.js";
import ArchivePanel from "./ArchivePanel.jsx";
import {retentionDays} from "../lib/archive-schema.js";
import MonthReview from "./MonthReview.jsx";
import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Wallet,
  Home,
  List,
  Upload,
  Eye,
  EyeOff,
  Trash2,
  Pencil,
  Search,
  X,
  LogOut,
  TrendingUp,
  Settings,
  Plus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Check,
  GripVertical,
  Car,
  Dog,
  Clapperboard,
  Fuel,
  ShoppingCart,
  Pill,
  Smartphone,
  Landmark,
  Package,
  UtensilsCrossed,
  Wrench,
  ShoppingBag,
  Bus,
  Plane,
  Lightbulb,
  Banknote,
  Gift,
  Coins,
  Tag,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
  ReferenceLine,
  LabelList,
  Cell,
  ComposedChart,
  Line,
  Treemap,
} from "recharts";
import Papa from "papaparse";
import {
  TRANSFER_CATEGORY,
  computeTotalsCore,
  matchPeriod,
  availableYears,
  bucketKey,
  bucketLabel,
  ckCategoryToken,
  descriptionRuleMatches,
  computeDescriptionRuleConflicts,
  findMatchingDescriptionRule,
  matchDescriptionCategoryRule,
  normAccount,
  matchAccountWithAliases,
  resolveImportCategory,
  buildMerchantMemory,
  buildTransactionMerchantGroups,
  merchantFromAccount,
  merchantForTransaction,
  sanitizeMerchantOverrides,
  mergeMerchantGroupOverrides,
  txnFingerprint,
  markDuplicates,
  descWords,
  mergeTransactions,
  repairUnsavableRows,
  isIgnoredSimplefinAccount,
  plaidReviewWarning,
} from "./ledger.js";

// ---------------------------------------------------------------------------
// Domain constants
// ---------------------------------------------------------------------------

// TRANSFER_CATEGORY now lives in src/ledger.js (imported above).

const DEFAULT_EXPENSE_CATEGORIES = [
  "Car",
  "Dog",
  "Entertainment",
  "Fuel",
  "Groceries",
  "Home",
  "Medical",
  "Mobile Phone",
  "Mortgage",
  "Other",
  "Restaurant",
  "Services",
  "Shopping",
  "Transport",
  "Travel",
  "Uncategorized",
  "Utilities",
];
const DEFAULT_INCOME_CATEGORIES = ["Salary", "Bonus", "Bela Income", "Other Income"];
const DEFAULT_ACCOUNTS = [
  "ATT Reward",
  "Advancial",
  "Alaska",
  "Amazon Card",
  "Apple",
  "Bank of America",
  "Capital One",
  "Chase Bela",
  "Chase Preferred",
  "Chase Reserve",
  "Chime",
  "Discover",
  "Ink Biz Cash",
  "Ink Unlimited",
  "Jasper Card",
  "Lowes Card",
  "SoFi",
  "Southwest",
  "T-Mobile",
  "United Explorer",
  "Venmo",
  "Venture X",
];

// Runtime config — seeded with the defaults above, then replaced by
// applyConfig() from /api/config so accounts and categories can be managed
// from the UI without code changes. These are mutable (let) so the pure
// helpers below read current values at call time; React components re-render
// via the `config` state in App (which also calls applyConfig).
let ACCOUNTS = [...DEFAULT_ACCOUNTS];
let EXPENSE_CATEGORIES = [...DEFAULT_EXPENSE_CATEGORIES];
let INCOME_CATEGORIES = [...DEFAULT_INCOME_CATEGORIES];
let CATEGORIES = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES, TRANSFER_CATEGORY];
// SimpleFin accounts the user chose to skip (see isIgnoredSimplefinAccount).
// Unlike the lists above, an EMPTY array is meaningful here — it means "ignore
// nothing" — so applyConfig must not treat empty as "unset".
let IGNORED_SIMPLEFIN_ACCOUNTS = [];
// Manual classification of a SimpleFin account (by accountUrn) as
// "checking" | "savings" | "credit" | "other" — feeds the Home tab's Account
// Balances card grouping (AccountBalancesCard). Accounts with no entry here
// default to "checking". "depository" is a legacy value (pre-v1.59.0, back
// when the only choices were "credit"/"depository") still accepted on read
// and treated as an alias for "checking" — never written by the UI anymore.
// Same "empty object is meaningful" rule as IGNORED_SIMPLEFIN_ACCOUNTS above.
let ACCOUNT_TYPE_OVERRIDES = {};
// accountUrns the user has explicitly acted on in Settings → "SimpleFin
// accounts" (mapped, classified, or ignored/unignored) — used only to
// compute the "new accounts" badge (see App's `sfNewAccountsCount`). Same
// "empty array is meaningful" rule as IGNORED_SIMPLEFIN_ACCOUNTS above.
let SIMPLEFIN_ACKNOWLEDGED_ACCOUNTS = [];
let MERCHANT_OVERRIDES = {};

function applyConfig(cfg) {
  if (Array.isArray(cfg?.accounts) && cfg.accounts.length) ACCOUNTS = [...cfg.accounts];
  if (Array.isArray(cfg?.expenseCategories) && cfg.expenseCategories.length) EXPENSE_CATEGORIES = [...cfg.expenseCategories];
  if (Array.isArray(cfg?.incomeCategories) && cfg.incomeCategories.length) INCOME_CATEGORIES = [...cfg.incomeCategories];
  // "Other Income" is the income bucket the Credit Karma importer maps rows
  // into (see BANK_PROFILES and the CK exporter). Guarantee it is always a
  // recognized income category so imported income (e.g. Apple Daily Cash)
  // is never silently downgraded to the expense "Other" — which would invert
  // its displayed sign in the cash-flow view.
  if (!INCOME_CATEGORIES.includes("Other Income")) INCOME_CATEGORIES = [...INCOME_CATEGORIES, "Other Income"];
  // Same guarantee for "Uncategorized" — the import pipeline's fallback for
  // "nothing classified this row" (resolveImportCategory/mapCkCategory in
  // src/ledger.js, DEFAULT_CATEGORY in lib/simplefin.js). A household whose
  // saved `expenseCategories` predates this category would otherwise never
  // see it as a selectable option even though the pipeline can produce it.
  if (!EXPENSE_CATEGORIES.includes("Uncategorized")) EXPENSE_CATEGORIES = [...EXPENSE_CATEGORIES, "Uncategorized"];
  CATEGORIES = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES, TRANSFER_CATEGORY];
  // No `.length` guard: clearing the last entry must actually clear the list.
  if (Array.isArray(cfg?.ignoredSimplefinAccounts)) IGNORED_SIMPLEFIN_ACCOUNTS = [...cfg.ignoredSimplefinAccounts];
  if (cfg?.accountTypeOverrides && typeof cfg.accountTypeOverrides === "object" && !Array.isArray(cfg.accountTypeOverrides)) {
    ACCOUNT_TYPE_OVERRIDES = { ...cfg.accountTypeOverrides };
  }
  // No `.length` guard: clearing the last entry must actually clear the list.
  if (Array.isArray(cfg?.simplefinAcknowledgedAccounts)) SIMPLEFIN_ACKNOWLEDGED_ACCOUNTS = [...cfg.simplefinAcknowledgedAccounts];
  if (Object.hasOwn(cfg || {}, "merchantOverrides")) MERCHANT_OVERRIDES = sanitizeMerchantOverrides(cfg.merchantOverrides);
}

// The current runtime config as a plain object (for seeding React state).
function currentConfig() {
  return {
    accounts: [...ACCOUNTS],
    expenseCategories: [...EXPENSE_CATEGORIES],
    incomeCategories: [...INCOME_CATEGORIES],
    ignoredSimplefinAccounts: [...IGNORED_SIMPLEFIN_ACCOUNTS],
    accountTypeOverrides: { ...ACCOUNT_TYPE_OVERRIDES },
    simplefinAcknowledgedAccounts: [...SIMPLEFIN_ACKNOWLEDGED_ACCOUNTS],
    merchantOverrides: { ...MERCHANT_OVERRIDES },
  };
}

// Account classification (Option B): map each canonical account to the
// keyword/alias fragments that identify it in a source's own account/card
// field. Matched against the account-identifying value only (never the
// merchant description — the card you paid with is not the store you paid).
// Order matters: the first account with a matching alias wins, so keep the
// more specific names ahead of weaker, collision-prone fragments.
//
// This used to be a fixed constant; it is now a seed (`DEFAULT_ACCOUNT_ALIASES`)
// overridden at runtime by `applyAliasConfig()` from `/api/account-aliases`,
// the same pattern used for ACCOUNTS/EXPENSE_CATEGORIES/INCOME_CATEGORIES via
// `applyConfig()`. Editable from Settings → "Account aliases".
const DEFAULT_ACCOUNT_ALIASES = [
  ["Advancial", ["advancial"]],
  ["Amazon Card", ["amazon", "amzn"]],
  ["Apple", ["applecard", "applecash", "apple", "goldman"]],
  ["Bank of America", ["bankofamerica", "bofa"]],
  // Venture X before Capital One: the co-branded card is the more specific
  // account, even though Capital One issues it.
  ["Venture X", ["venturex", "venture"]],
  ["Capital One", ["capitalone", "capone"]],
  ["Chase Bela", ["chasebela", "bela"]],
  ["Chase Preferred", ["sapphirepreferred", "chasepreferred", "preferred"]],
  ["Chase Reserve", ["sapphirereserve", "chasereserve", "reserve"]],
  ["Ink Biz Cash", ["inkbusinesscash", "inkbizcash", "inkcash"]],
  ["Ink Unlimited", ["inkbusinessunlimited", "inkunlimited"]],
  ["Jasper Card", ["jasper"]],
  ["Lowes Card", ["lowes"]],
  ["United Explorer", ["unitedexplorer", "mileageplus", "united"]],
  ["Southwest", ["southwest", "rapidrewards"]],
  ["T-Mobile", ["tmobile"]],
  ["Alaska", ["alaska"]],
  ["Discover", ["discover"]],
  ["Chime", ["chime"]],
  ["SoFi", ["sofi"]],
  ["Venmo", ["venmo"]],
  ["ATT Reward", ["attreward", "att"]],
];

// Runtime alias table (mutable) — seeded with the defaults above, replaced by
// `applyAliasConfig()` (see below) once `/api/account-aliases` loads. Kept as
// module state (not React state) so the pure `matchAccount` helper always
// reads the current value; components re-render via the `accountAliases`
// state in App.
let ACCOUNT_ALIASES = DEFAULT_ACCOUNT_ALIASES.map(([a, frags]) => [a, [...frags]]);

// Build the alias array from a persisted `{ account: [fragment, ...] }` object,
// falling back to the default fragments for any account not present in it.
// Pure — does not mutate `ACCOUNT_ALIASES` (used by both `applyAliasConfig`
// and the impact-preview UI, which needs to try a draft without committing).
function buildAliasArray(aliasesObj) {
  const merged = new Map(DEFAULT_ACCOUNT_ALIASES.map(([a, frags]) => [a, frags]));
  if (aliasesObj && typeof aliasesObj === "object") {
    for (const [acc, frags] of Object.entries(aliasesObj)) {
      if (Array.isArray(frags)) merged.set(acc, [...frags]);
    }
  }
  // Keep default priority order; append any accounts only known via the
  // persisted object (e.g. an account added after aliases were last saved).
  const order = DEFAULT_ACCOUNT_ALIASES.map(([a]) => a);
  for (const a of merged.keys()) if (!order.includes(a)) order.push(a);
  return order.map((a) => [a, merged.get(a) || []]);
}

function applyAliasConfig(aliasesObj) {
  ACCOUNT_ALIASES = buildAliasArray(aliasesObj);
}

// The current runtime alias table as a plain `{ account: [fragment, ...] }`
// object (for seeding/persisting React state).
function currentAliasConfig() {
  const out = {};
  for (const [a, frags] of ACCOUNT_ALIASES) out[a] = [...frags];
  return out;
}

// Raw Credit Karma category -> ledger category. Mirrors CAT/CATEGORY_MAP in
// tools/credit-karma/bookmarklet.src.js and creditkarma-export.scriptable.js
// (kept 1:1 in sync by hand — those exporters remain untouched). Only the
// EXPENSE-side lookup table lives here; Transfer/Payment and Income are
// resolved by branches ahead of the table lookup in `mapCkCategory`, exactly
// like `mapCat`/`mapCategory` in the exporters.
//
// This used to be baked into the exporters only. It is now also a seed here
// (`DEFAULT_CK_CATEGORY_MAP`) so the ledger can compute/audit the same
// category mapping at IMPORT time (see `buildRow`), overridden at runtime by
// `applyCkCategoryMapConfig()` from `/api/ck-category-map` — same pattern as
// `applyAliasConfig()`/`ACCOUNT_ALIASES` above. Editable from Audit →
// "Category mapping". Changing an entry here only affects future imports —
// no retroactive cascade onto already-imported transactions.
const DEFAULT_CK_CATEGORY_MAP = {
  MORTGAGE_AND_RENT: 'Mortgage',
  HOME_AND_GARDEN: 'Home',
  SHOPPING: 'Shopping',
  AUTO_AND_TRANSPORT: 'Transport',
  FOOD_AND_DINING: 'Restaurant',
  HEALTH_AND_FITNESS: 'Medical',
  TRAVEL_AND_VACATION: 'Travel',
  BILLS_AND_UTILITIES: 'Utilities',
  TAXES: 'Other',
  PETS: 'Dog',
  GROCERIES: 'Groceries',
  FEES_AND_CHARGES: 'Services',
  PERSONAL_CARE: 'Services',
  BUSINESS_SERVICES: 'Services',
  ENTERTAINMENT: 'Entertainment',
  GIFTS: 'Other',
  EDUCATION: 'Other',
  DONATIONS: 'Other',
  MISC_EXPENSES: 'Other',
};

// Runtime CK category map (mutable) — seeded with the defaults above,
// replaced by `applyCkCategoryMapConfig()` once `/api/ck-category-map` loads.
// Module state (not React state) so the pure `mapCkCategory` calls from
// `buildRow` always read the current value; components re-render via the
// `ckCategoryMap` state in App.
let CK_CATEGORY_MAP = { ...DEFAULT_CK_CATEGORY_MAP };

function applyCkCategoryMapConfig(mapObj) {
  CK_CATEGORY_MAP = { ...DEFAULT_CK_CATEGORY_MAP, ...(mapObj && typeof mapObj === "object" ? mapObj : {}) };
}

// The current runtime CK category map as a plain object (for seeding/
// persisting React state).
function currentCkCategoryMapConfig() {
  return { ...CK_CATEGORY_MAP };
}

// ckCategoryToken / mapCkCategory now live in src/ledger.js. `mapCkCategory`
// is no longer called from here at all: the import-time category pipeline that
// used it moved to `resolveImportCategory` (same file).

// ---------------------------------------------------------------------------
// Category-by-description rules (PR: Description rules, Audit tab)
// ---------------------------------------------------------------------------
// Ordered list of override rules that force a destination category when the
// row's description and/or provider (srcAccount/account) contains a substring
// pattern. First matching rule wins (array order is semantic). These OVERRIDE
// the CK category map / CSV category. `destinationCategory` MAY be "Transfer"
// (a rule routing a row INTO Transfer is just an ordinary destination, e.g.
// "MOBILE PYMT" -> Transfer for a SimpleFin credit-card payment).
//
// By default a rule can never de-transfer a row OUT of Transfer: the Transfer
// safety net in buildRow keeps a CK-sourced Transfer as Transfer even when a
// rule matches. A rule MAY opt into `allowTransferOverride: true` (requires a
// non-empty `providerPattern` AND condition) to skip that safety net and
// promote a Transfer row into its destination category on future imports —
// this is the generalization of the former hard-coded Apple Daily Cash
// heuristic. `allowTransferOverride` is unrelated to (and doesn't gate) a
// rule whose destinationCategory is simply "Transfer".
// Seed is empty (no pre-populated rule). Same runtime-override pattern as
// CK_CATEGORY_MAP: module state, replaced by
// applyCategoryDescriptionRulesConfig() once /api/category-description-rules
// loads.
const DEFAULT_CATEGORY_DESCRIPTION_RULES = [];

let CATEGORY_DESCRIPTION_RULES = [...DEFAULT_CATEGORY_DESCRIPTION_RULES];

function applyCategoryDescriptionRulesConfig(rules) {
  CATEGORY_DESCRIPTION_RULES = Array.isArray(rules) ? rules.filter(Boolean) : [];
}

// The current runtime rules as a plain array (for seeding/persisting React state).
function currentCategoryDescriptionRulesConfig() {
  return CATEGORY_DESCRIPTION_RULES.map((r) => ({ ...r }));
}

// True when the row matches the rule's substring pattern on the configured
// field(s). Case-insensitive substring match — no regex.
//
// A rule MAY carry an optional `providerPattern` (an extra AND condition
// against srcAccount||account) — used by rules that were granted the
// `allowTransferOverride` power (formerly the hard-coded Apple Daily Cash
// heuristic, now folded into Description rules). Rules WITHOUT `providerPattern`
// behave bit-for-bit identically to before this change.
// descriptionRuleMatches now lives in src/ledger.js (imported above).

// Pre-save conflict check for the Description rules editor (purely
// informational — never blocks, never reprocesses, never mutates anything).
// Runs the same pure `descriptionRuleMatches(row, rule)` used by the save
// pipeline against the CURRENT transactions and flags two situations where
// the rule's pattern is broader than the user may realize: (1) it also
// matches rows already classified as `Transfer` (which the rule can never
// touch — the Transfer safety net in `buildRow` still applies on future
// imports, so this is just a heads-up, not a warning of a real bug), and
// (2) it also matches rows with `categoryManual === true` (a manual
// correction the user made on purpose, which this rule would NOT retroactively
// change, but might contradict on the next import if the user isn't aware).
// computeDescriptionRuleConflicts / findMatchingDescriptionRule /
// matchDescriptionCategoryRule now live in src/ledger.js (imported above).

// ---------------------------------------------------------------------------
// Bank import profiles
// ---------------------------------------------------------------------------

// Two import methods only. Credit Karma is the day-to-day path (auto-mapped
// from the bookmarklet/Scriptable export); generic CSV is the one-time path
// for backfilling history with manual column mapping.
const BANK_PROFILES = [
  {
    id: 'credit-karma',
    label: 'Credit Karma',
    format: 'csv',
    // CK export columns (see tools/credit-karma): date, description, amount,
    // category, account, ck_account, provider, ck_category, type, account_urn,
    // last4. The account column is run through matchAccount, and ck_category is
    // kept for auditing.
    columnMap: { date: 'date', description: 'description', amount: 'amount', category: 'category', account: 'account', ckCategory: 'ck_category', ckType: 'type', accountUrn: 'account_urn', last4: 'last4', sourceId: 'source_id' },
    defaultAccount: '',
    // Preserve the sign: the CK export writes income always positive and
    // expense in the natural direction — a refund (expense minority sign)
    // arrives negative and nets out. Income clawbacks are corrected manually.
    normalizeAmount: (raw) => parseFloat(String(raw).replace(/[$,]/g, '')) || 0,
  },
  {
    id: 'generic',
    label: 'CSV (manual mapping)',
    format: 'csv',
    columnMap: null,
    defaultAccount: '',
    normalizeAmount: null,
  },
];

const CATEGORY_COLORS = [
  "#60a5fa",
  "#f87171",
  "#34d399",
  "#fbbf24",
  "#a78bfa",
  "#fb923c",
  "#22d3ee",
  "#f472b6",
  "#4ade80",
  "#facc15",
  "#818cf8",
  "#2dd4bf",
  "#e879f9",
  "#fca5a5",
  "#93c5fd",
  "#fdba74",
  "#86efac",
  "#c084fc",
  "#67e8f9",
  "#fde047",
  "#a3e635",
];

const CATEGORY_COLOR_MAP = {
  // Casa
  "Home":        "#f87171",
  "Mortgage":    "#ef4444",
  "Utilities":   "#fca5a5",
  "Services":    "#fb923c",
  // Carro
  "Car":         "#60a5fa",
  "Fuel":        "#3b82f6",
  "Transport":   "#93c5fd",
  // Alimentação
  "Groceries":   "#34d399",
  "Restaurant":  "#4ade80",
  "Dog":         "#86efac",
  // Lazer
  "Entertainment": "#a78bfa",
  "Shopping":    "#c084fc",
  "Travel":      "#e879f9",
  // Finanças/Saúde
  "Mobile Phone": "#fbbf24",
  "Medical":     "#facc15",
  "Other":       "#6b7280",
  // Income (tons verdes)
  "Salary":      "#10b981",
  "Bonus":       "#34d399",
  "Bela Income": "#6ee7b7",
  "Other Income": "#a7f3d0",
};

// Fixed thematic order for CategoryStackedBarCard bars
const CATEGORY_ORDER = [
  // Casa
  "Mortgage", "Home", "Utilities", "Services",
  // Carro
  "Car", "Fuel", "Transport",
  // Alimentação
  "Groceries", "Restaurant", "Dog",
  // Lazer
  "Entertainment", "Shopping", "Travel",
  // Finanças
  "Mobile Phone", "Medical", "Other",
];

const isIncome = (cat) => INCOME_CATEGORIES.includes(cat);
const isTransfer = (cat) => cat === TRANSFER_CATEGORY;

// Derived "type" of a transaction, used by the audit table.
const txnType = (cat) =>
  isTransfer(cat) ? "Transfer" : isIncome(cat) ? "Income" : "Expense";

const TYPE_COLOR = { Income: "#34d399", Expense: "#f87171", Transfer: "#8b94a3" };

// Presentation of a transaction's amount. The rule is simple and category
// independent: the sign comes straight from Credit Karma's `amount` and is
// never altered. Negative → red with a "−"; positive → green, no sign. The
// ONLY category that overrides this is Transfer: gray, no sign.
// Returns { sign, color, value } where value is the (positive) magnitude.
function amountDisplay(t) {
  const raw = Number(t.amount) || 0;
  if (isTransfer(t.category)) return { sign: "", color: TYPE_COLOR.Transfer, value: Math.abs(raw) };
  const negative = raw < 0;
  return {
    sign: negative ? "−" : "",
    color: negative ? TYPE_COLOR.Expense : TYPE_COLOR.Income,
    value: Math.abs(raw),
  };
}

// Tracks whether the viewport is wide enough for the desktop audit layout.
function useMediaWide(px = 900) {
  const [wide, setWide] = useState(
    () => typeof window !== "undefined" && window.innerWidth >= px
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia(`(min-width:${px}px)`);
    const handler = (e) => setWide(e.matches);
    setWide(mq.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [px]);
  return wide;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const uid = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// Local-date ISO helpers. Deliberately NOT toISOString(): that returns the
// UTC date, which in US timezones flips to "tomorrow" during the evening and
// skewed everything derived from "today" (default Home period, M/M cutoffs,
// the Daily Pace "Today" line, Today/Yesterday list headers).
const localISO = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const todayISO = () => localISO(new Date());

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Whole-dollar format (no cents) — used where space is tight, e.g. the
// Dashboard period stat cards that otherwise overflow the row.
const usd0 = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

// ---------------------------------------------------------------------------
// Auth headers (Google-login session token)
// ---------------------------------------------------------------------------
// The client never re-sends the Google ID token (it expires in ~1h and this
// PWA stays open for hours — see lib/auth.js history note). It sends the
// opaque, server-issued session token minted at login instead.

function buildAuthHeaders() {
  const headers = { "Content-Type": "application/json", "X-Ledger": "1" };
  const token = localStorage.getItem("household_session");
  if (!F.S3 && token && token !== "cookie") headers["x-session-token"] = token;
  return headers;
}

// ---------------------------------------------------------------------------
// SimpleFin account balances (Home's AccountBalancesCard + Settings' account
// type classification section share the same GET /api/simplefin-sync result,
// cached in sessionStorage so switching tabs doesn't re-hit the network/
// SimpleFin Bridge every time.)
// ---------------------------------------------------------------------------

const SF_BALANCES_CACHE_KEY = "sf_balances_cache_v1";
const SF_BALANCES_CACHE_TTL_MS = 5 * 60 * 1000;

function readSfBalancesCache() {
  try {
    const raw = sessionStorage.getItem(SF_BALANCES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.fetchedAt !== "number" || !Array.isArray(parsed.accountBalances)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSfBalancesCache(accountBalances, warning = null) {
  if (!localStorage.getItem("household_session")) return;
  try {
    sessionStorage.setItem(
      SF_BALANCES_CACHE_KEY,
      JSON.stringify({ fetchedAt: Date.now(), accountBalances, warning })
    );
  } catch {
    // Private mode / quota — the fetched-once-per-mount fallback still works.
  }
}

// Shared fetch-or-cache for account balances. Returns
// { ok: true, accountBalances } or { ok: false, status?, error }. `force`
// bypasses the cache (used by an explicit refresh action).
async function loadSfBalances({ force = false } = {}) {
  if (!force) {
    const cached = readSfBalancesCache();
    if (cached && Date.now() - cached.fetchedAt < SF_BALANCES_CACHE_TTL_MS) {
      return { ok: true, accountBalances: cached.accountBalances, warning: cached.warning };
    }
  }
  try {
    const res = await fetch(F.S4 || F.F1 ? "/api/simplefin-sync?balances=1" : "/api/simplefin-sync", { headers: buildAuthHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: res.status === 501
          ? "SimpleFin not configured (SIMPLEFIN_ACCESS_URL missing on server)."
          : (data.error || "Failed to fetch account balances."),
      };
    }
    const accountBalances = Array.isArray(data.accountBalances) ? data.accountBalances : [];
    const warning = data.errors?.length ? `Balances may be incomplete: ${data.errors.join("; ")}` : null;
    writeSfBalancesCache(accountBalances, warning);
    return { ok: true, accountBalances, warning };
  } catch (err) {
    return { ok: false, error: `Could not reach the sync endpoint: ${err.message}` };
  }
}

// React hook wrapping loadSfBalances/refresh — lifted to App level (v1.59.0)
// so a single fetch (on top of loadSfBalances's own sessionStorage cache)
// feeds both Settings' consolidated "SimpleFin accounts" card and the
// TabBar's "new accounts" badge, which need the same accountBalances list.
function useSfBalances(enabled) {
  const [state, setState] = useState({ status: "idle", accountBalances: [], error: null, notConfigured: false });
  const refresh = useCallback(async (opts) => {
    const result = await loadSfBalances(opts);
    if (!result.ok) {
      setState({ status: "error", accountBalances: [], error: result.error, notConfigured: result.status === 501 });
    } else {
      setState({ status: "ready", accountBalances: result.accountBalances, error: null, warning: result.warning, notConfigured: false });
    }
  }, []);
  useEffect(() => {
    if (enabled) refresh();
  }, [enabled, refresh]);
  return [state, refresh];
}

// ---------------------------------------------------------------------------
// Idle auto-lock (inactivity timeout)
// ---------------------------------------------------------------------------
// The stored app password used to live in localStorage forever, so anyone
// picking up an unlocked device had the ledger wide open. After
// IDLE_LOGOUT_MS without user interaction the password is dropped and the
// login screen returns (banking-app style auto-lock). This is a client-side
// lock only — the server keeps validating the same shared password per
// request — but it covers the real risk of a device left open/lost.
// The timestamp is shared via localStorage so activity in any tab of the
// same browser counts, and the check runs at boot too (device untouched for
// days → asks for the password on open, not after).

const IDLE_LOGOUT_MS = 30 * 60 * 1000;
const LAST_ACTIVE_KEY = "household_last_active";

function touchLastActive() {
  try {
    localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
  } catch {
    // Private mode / quota — the in-memory session still works.
  }
}

function idleExpired() {
  try {
    const t = Number(localStorage.getItem(LAST_ACTIVE_KEY) || 0);
    // No timestamp (first run after this feature shipped) → not expired;
    // the boot path records one immediately so the clock starts now.
    return t > 0 && Date.now() - t > IDLE_LOGOUT_MS;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Offline pending-save queue
// ---------------------------------------------------------------------------
// A dirty ledger only lived in memory: closing the PWA while offline (or
// after a failed save) lost the edits. Every scheduled save now mirrors the
// pending array to localStorage together with the savedAt it was based on;
// a successful save clears it. On the next boot, the pending copy is
// restored and re-saved — but only when the server's savedAt still equals
// the recorded base (otherwise another device saved in between, and applying
// the stale pending copy would overwrite its changes — same rule as the 409
// path, so the pending copy is discarded with a notice instead).

// Single source for the version shown in the header and in diagnostics.
const APP_VERSION = "v1.82.0";

const PENDING_SAVE_KEY = "household_pending_save";

// Backoff schedule for retrying a transiently-failed save.
const SAVE_RETRY_DELAYS = [2000, 5000, 15000, 30000];

// Per-page-load id sent with every PUT so the server can tell "this same
// page instance wrote last" from "another device wrote". Deliberately NOT
// persisted (localStorage/sessionStorage): after a reload the app re-loads
// fresh server state anyway, and two tabs of the same browser MUST still
// conflict with each other — only the exact page instance whose in-memory
// state produced the stored blob may overwrite it without a 409.
const CLIENT_ID =
  (typeof crypto !== "undefined" && crypto.randomUUID && crypto.randomUUID()) ||
  `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function writePendingSave(transactions, baseSavedAt) {
  try {
    localStorage.setItem(
      PENDING_SAVE_KEY,
      JSON.stringify({ transactions, baseSavedAt: baseSavedAt || null, at: Date.now() })
    );
  } catch {
    // Quota exceeded or private mode — the in-memory flow still works.
  }
}

function clearPendingSave() {
  try {
    localStorage.removeItem(PENDING_SAVE_KEY);
  } catch {
    // ignore
  }
}

function readPendingSave() {
  try {
    const raw = localStorage.getItem(PENDING_SAVE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (p && Array.isArray(p.transactions)) return p;
  } catch {
    // fall through
  }
  clearPendingSave();
  return null;
}

// A render/lifecycle error anywhere in the tab content used to unmount the
// whole React tree with no feedback — the header and tab bar disappeared
// too, reading as a blank/black screen with no way to recover short of a
// hard reload. This boundary catches it, shows the actual error message
// (so it can be reported/screenshotted) plus a reload button, and — keyed
// by `tab` at the call site — resets automatically when the user switches
// tabs. Must be a class component; React has no hook equivalent.
class TabErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error("Tab render error:", error, info.componentStack);
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ ...S.card, margin: 16, borderColor: "rgba(248,113,113,0.35)" }}>
          <div style={{ color: "#f87171", fontWeight: 600, marginBottom: 8 }}>
            Something went wrong rendering this tab.
          </div>
          <div style={{ color: "#8b94a3", fontSize: 12, marginBottom: 12, wordBreak: "break-word" }}>
            {this.state.error.message || String(this.state.error)}
          </div>
          <button style={S.secondaryBtn} onClick={() => window.location.reload()}>
            Reload app
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ===========================================================================
// App
// ===========================================================================

function signOutDevice() {
  const headers = buildAuthHeaders();
  sessionStorage.removeItem(SF_BALANCES_CACHE_KEY);
  localStorage.removeItem("household_session");
  if (F.S1 || F.S3) {
    sessionStorage.setItem("logoutWarning","Locked locally. Server sign-out not confirmed.");
    window.dispatchEvent(new Event("signed-out"));
    fetch("/api/config?logout=1",{method:"POST",headers,keepalive:true}).then(res=>{
      if (res.ok) {
        sessionStorage.removeItem("logoutWarning");
        window.dispatchEvent(new Event("signed-out"));
      }
    }).catch(()=>{});
  }
}

export default function App() {
  const [warning,setWarning] = useState(() => sessionStorage.getItem("logoutWarning"));
  const [sessionGeneration,setSessionGeneration]=useState(0);
  useEffect(() => {
    const update=()=>setWarning(sessionStorage.getItem("logoutWarning"));
    function sync(e) {
      if (F.S1 && (e.key === "household_session" || !e.key) && !localStorage.getItem("household_session")) {
        sessionStorage.removeItem(SF_BALANCES_CACHE_KEY);
        location.reload();
      }
    }
    const locked=()=>{update();setSessionGeneration(v=>v+1);};
    window.addEventListener("locked",locked);
    window.addEventListener("storage",sync);
    window.addEventListener("signed-out",update);
    return ()=>{window.removeEventListener("locked",locked);window.removeEventListener("storage",sync);window.removeEventListener("signed-out",update);};
  },[]);
  return <LedgerApp key={sessionGeneration} warning={warning} />;
}

const Navigation = React.createContext(null);
function LedgerApp({warning}) {
  const [detail,setDetail]=useState(null);
  const mainRef=useRef(null);
  function open(title,rows) {
    const ids=new Set(rows.map(t=>t.id));
    setDetail({title,ids,top:mainRef.current.scrollTop});
  }
  function closeDetail(){
    const top=detail?.top||0;
    setDetail(null);
    requestAnimationFrame(()=>{if(mainRef.current)mainRef.current.scrollTop=top;});
  }
  // Session idled out while the app was closed → require the password again
  // before showing anything. Both initializers read the same pre-purge
  // localStorage state; the actual password removal happens in the mount
  // effect below (initializers stay side-effect free).
  const [authed, setAuthed] = useState(
    () => !!localStorage.getItem("household_session") && !idleExpired()
  );
  // True when the last de-auth was the idle lock (vs. explicit logout /
  // rotated password) — drives the notice on the login screen.
  const [idleLocked, setIdleLocked] = useState(
    () => !!localStorage.getItem("household_session") && idleExpired()
  );
  useEffect(() => {
    if (idleLocked && !authed && localStorage.getItem("household_session")) signOutDevice();
  }, []); // mount only — boot-time purge of an expired session's password
  const [transactions, setTransactions] = useState([]);
  const [tab, setTab] = useState("home");
  useLayoutEffect(()=>{ if(mainRef.current) mainRef.current.scrollTop=0; },[tab]);
  const [visitedImport, setVisitedImport] = useState(false);
  useEffect(()=>{if(tab==="import")setVisitedImport(true);},[tab]);
  // Which Settings screen the tab opens on. The Settings tab is a grouped
  // list with sub-views (v1.75.0) whose state lives inside SettingsTab and is
  // reset by TabErrorBoundary's `key={tab}` remount; this lets Home's
  // "Set up in Settings" link land straight on the SimpleFin accounts
  // sub-view, while any normal TabBar tap goes back to the plain list.
  const [settingsInitialView, setSettingsInitialView] = useState("list");
  const goToTab = useCallback((next) => {
    setDetail(null);
    setSettingsInitialView("list");
    setTab(next);
  }, []);
  const goToSimplefinSettings = useCallback(() => {
    setSettingsInitialView("simplefin");
    setTab("settings");
  }, []);
  const [hideValues, setHideValues] = useState(
    () => localStorage.getItem("household_hide") === "1"
  );
  useEffect(()=>{
    const change=e=>{if(F.S2 && e.key==="household_hide")setHideValues(e.newValue==="1");};
    window.addEventListener("storage",change);
    return ()=>window.removeEventListener("storage",change);
  },[]);
  const [settingErrors,setSettingErrors]=useState({});
  const settingsRequest=useMemo(()=>settingsClient((path,e)=>setSettingErrors(current=>({...current,[path]:e}))),[]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedAt, setSavedAt] = useState(null);

  const loadedRef = useRef(false);
  const debounceRef = useRef(null);
  // Pending transactions restored from localStorage by load(), waiting to be
  // scheduled for save once scheduleSave exists (see effect below).
  const importIds = useRef(new Set());
  const pendingRestoreRef = useRef(null);
  const scope=useRef("");
  const [recovery,setRecovery]=useState(null);
  const recoveryOpen=useRef(false);
  useLayoutEffect(()=>{recoveryOpen.current=!!recovery;},[recovery]);
  const [diskError,setDiskError]=useState(false);
  const [recoverReveal,setRecoverReveal]=useState(false);
  const draftSource=useRef(null);
  const draftRef=useRef(null);
  const persistDraft=useCallback((next)=>{
    if(!scope.current)return;
    try{
      const draft={ops:changes(baseTransactionsRef.current,next),importIds:[...importIds.current],at:Date.now()};
      localStorage.setItem(scope.current,JSON.stringify(draft));
      const old=draftSource.current;
      if(old && old.key!==scope.current && localStorage.getItem(old.key)===old.text) localStorage.removeItem(old.key);
      draftSource.current=null;
      draftRef.current=next;
      setDiskError(false);
    }catch{setDiskError(true);}
  },[]);
  const completeDraft=useCallback((next)=>{
    if(!F.C3){clearPendingSave();return;}
    if(draftRef.current===next){
      try {localStorage.removeItem(scope.current);}catch{}
      draftRef.current=null;
    }else if(draftRef.current)persistDraft(draftRef.current);
  },[persistDraft]);
  const [dirty, setDirty] = useState(false);
  const [saveError, setSaveError] = useState(null);

  // Online / offline status
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  useEffect(() => {
    const up = () => setIsOnline(true);
    const down = () => setIsOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  // Account map: { [accountURN]: "Friendly Account" } — loaded from /api/account-map.
  const [accountMap, setAccountMap] = useState({});
  // User-managed lists (accounts + categories) — loaded from /api/config.
  // Seeded from the module defaults so the UI has values before the fetch.
  const [config, setConfig] = useState(() => currentConfig());

  // SimpleFin account balances — lifted to App level (v1.59.0) so both
  // Settings' consolidated "SimpleFin accounts" card and the TabBar badge
  // below share one fetch (loadSfBalances already caches in sessionStorage).
  const [sfBalances, refreshSfBalances] = useSfBalances(authed);

  // "New, unconfigured SimpleFin account" badge (v1.59.0): an accountUrn
  // present in the last synced accountBalances but absent from every one of
  // accountMap / accountTypeOverrides / ignoredSimplefinAccounts /
  // simplefinAcknowledgedAccounts has never been looked at in Settings.
  // Purely a client-side diff over data already in memory — no new endpoint.
  const sfNewAccountsCount = useMemo(() => {
    const balances = sfBalances.accountBalances || [];
    if (balances.length === 0) return 0;
    const typeOverrides = config.accountTypeOverrides || {};
    const ignored = config.ignoredSimplefinAccounts || [];
    const acknowledged = config.simplefinAcknowledgedAccounts || [];
    let n = 0;
    for (const acc of balances) {
      const urn = acc.accountUrn;
      if (!urn) continue;
      const known = accountMap[urn] || typeOverrides[urn] || ignored.includes(urn) || acknowledged.includes(urn);
      if (!known) n++;
    }
    return n;
  }, [sfBalances.accountBalances, accountMap, config.accountTypeOverrides, config.ignoredSimplefinAccounts, config.simplefinAcknowledgedAccounts]);

  // Import tab's "Sync now" (syncSimpleFin) already fetches GET
  // /api/simplefin-sync directly (it needs the raw transactions for the
  // preview pipeline) instead of going through loadSfBalances — so its
  // response's accountBalances would otherwise never reach the shared
  // sessionStorage cache/sfBalances state above. This callback lets it feed
  // that same result in, keeping the Settings table/badge fresh right after
  // a manual sync instead of waiting up to 5 minutes for the cache to expire.
  const handleSfSynced = useCallback((accountBalances, errors = []) => {
    if (!Array.isArray(accountBalances)) return;
    writeSfBalancesCache(accountBalances, errors.length ? `Balances may be incomplete: ${errors.join("; ")}` : null);
    refreshSfBalances();
  }, [refreshSfBalances]);

  // Import tab's SimpleFin sync preview — lifted to App level (v1.60.0) so
  // it survives switching tabs. `ImportTransactions` only mounts while the
  // Import tab is active, so its own useState was wiping the "Sync now"
  // preview (and the checkbox selection) the moment the user glanced at
  // another tab and came back. The CSV/Credit Karma raw-parse state
  // (rawRows/headers/mapping) deliberately stays local to that component —
  // out of scope here, not worth persisting.
  const [importMethod, setImportMethod] = useState("sf");
  const [importSfRows, setImportSfRows] = useState([]);
  const [importSelected, setImportSelected] = useState(() => new Set());
  const [importFileName, setImportFileName] = useState("");
  const [importError, setImportError] = useState("");
  const [importDone, setImportDone] = useState("");

  function confirmImport(rows) {
    if(!importIds.current.size)return;
    let count=0;
    for(const row of rows)if(importIds.current.delete(row.id))count++;
    if(count>0)setImportDone(`Saved ${count} imported entries.`);
  }

  // Format a money value, respecting the global eye toggle.
  const money = useCallback(
    (n) => (hideValues ? "•••••" : usd.format(n || 0)),
    [hideValues]
  );

  // ---- Load ----------------------------------------------------------------
  // `silent` skips the full-screen loading state — used by the
  // resync-on-return effect below, where flashing the spinner over a page
  // the user is already looking at would be jarring.
  const lastLoadAtRef = useRef(0);
  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      const res = await fetch("/api/transactions", {
        method: "GET",
        headers: buildAuthHeaders(),
        signal: AbortSignal.timeout?.(25000),
      });
      if (res.status === 401 || res.status === 403) {
        setAuthed(false);
        sessionStorage.removeItem(SF_BALANCES_CACHE_KEY);
        localStorage.removeItem("household_session");
        setError("Authentication required.");
        return;
      }
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Load failed (${res.status})`);
      }
      const data = await res.json();
      const serverTxns = Array.isArray(data.transactions) ? data.transactions : [];
      const serverSavedAt = data.savedAt || null;
      if(silent && (dirtyRef.current || saveInFlightRef.current || recoveryOpen.current))return;
      baseTransactionsRef.current = serverTxns;

      // Restore a pending save from a previous session (offline close /
      // failed save), but only if the server hasn't moved since it was based.
      if (F.C3) {
        const prefix=PENDING_SAVE_KEY+":"+(data.draftScope||"local")+":";
        scope.current=prefix+CLIENT_ID;
        let key;
        try {key=Object.keys(localStorage).find(k=>k.startsWith(prefix));}catch{setDiskError(true);}
        if(key && !silent) {
          const text=localStorage.getItem(key);
          draftSource.current={key,text};
          const draft=JSON.parse(text);
          if(!Array.isArray(draft?.ops))throw Error("Could not read the local draft. Preserve browser storage for recovery.");
          const result=replay(draft.ops,serverTxns);
          if(result.conflicts.length) setRecovery({draft,server:serverTxns,choices:{}});
          else if(JSON.stringify(result.rows)!==JSON.stringify(serverTxns)){
            importIds.current=new Set(draft.importIds);
            pendingRestoreRef.current=result.rows;
            setTransactions(result.rows);
            setError("Recovered unsaved changes. Saving…");
          }else{
            if(localStorage.getItem(key)===text)localStorage.removeItem(key);
            setTransactions(serverTxns);
          }
          setSavedAt(serverSavedAt);
          loadedRef.current=true;
          lastLoadAtRef.current=Date.now();
          return;
        }
      }
      const pending = silent ? null : readPendingSave();
      if (pending && (pending.baseSavedAt || null) === serverSavedAt) {
        // Repair rows the server would reject before re-queueing the save.
        // Without this a single malformed row (e.g. a synced transaction that
        // arrived with no date) is terminal: the PUT 400s on the whole
        // ledger, the change lands back in the pending mirror, and the next
        // load restores and re-fails it — "unsaved…" forever, with every
        // later edit stuck behind it too.
        const { transactions: fixed, repaired } = repairUnsavableRows(pending.transactions, todayISO());
        setTransactions(fixed);
        pendingRestoreRef.current = fixed;
        setError(
          repaired > 0
            ? `Unsaved changes from your previous session were restored and will be saved. ${repaired} row(s) had a missing/invalid date or amount that the server rejects — those were repaired so the ledger can save again; check them in the Transactions tab.`
            : "Unsaved changes from your previous session were restored and will be saved."
        );
      } else {
        if (pending) {
          if(F.C3 && JSON.stringify(pending.transactions)!==JSON.stringify(serverTxns)) {
            setRecovery({legacy:pending.transactions,server:serverTxns});
          } else clearPendingSave();
          // A pending copy identical to the server's data means its save DID
          // land and only the response was lost (iOS suspends the page right
          // after the keepalive flush) — nothing was discarded, stay quiet.
          if (!F.C3 && JSON.stringify(pending.transactions) !== JSON.stringify(serverTxns)) {
            setError(
              "Unsaved changes from a previous session were discarded because the ledger was updated elsewhere."
            );
          }
        }
        setTransactions(serverTxns);
      }
      setSavedAt(serverSavedAt);
      loadedRef.current = true;
      lastLoadAtRef.current = Date.now();
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authed) load();
  }, [authed, load]);

  // ---- Save (debounced after mutations) ------------------------------------
  // savedAtRef mirrors the savedAt state so the stable `save` callback always
  // sends the latest value as `expectedSavedAt` (optimistic concurrency): the
  // server rejects the PUT with 409 when another device saved in between,
  // instead of letting this whole-array write silently overwrite it.
  const savedAtRef = useRef(null);
  useEffect(() => {
    savedAtRef.current = savedAt;
  }, [savedAt]);

  // Last transactions state this device knew the SERVER had (set on load and
  // after each successful save) — the `base` of the three-way merge below.
  const baseTransactionsRef = useRef([]);

  // 409 recovery: instead of discarding the local change ("server wins,
  // please redo" — which makes the slower device lose an entire import every
  // time two instances are open), fetch the server state, three-way merge it
  // with what we tried to save, and PUT the result on top of the server's
  // fresh savedAt. Up to 3 attempts (a writer would have to land inside the
  // GET→PUT window every time). Returns { ok: true } when the merge landed,
  // or { ok: false, reason } for the fallback path — `reason` is surfaced in
  // the conflict message so a recurring failure diagnoses itself in the field.
  const tryMergeSave = useCallback(async (localNext) => {
    let reason = "unknown";
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch("/api/transactions", {
          method: "GET",
          headers: buildAuthHeaders(),
          signal: AbortSignal.timeout?.(25000),
        });
        if (!res.ok) {
          reason = `get ${res.status}`;
          continue;
        }
        const data = await res.json();
        const serverTxns = Array.isArray(data.transactions) ? data.transactions : [];
        const serverSavedAt = data.savedAt || null;
        if(F.C3) {
          if(draftRef.current && draftRef.current!==localNext){
            localNext=draftRef.current;
            clearTimeout(debounceRef.current);
            queuedSaveRef.current=null;
          }
          const draft={ops:changes(baseTransactionsRef.current,localNext),importIds:[...importIds.current]};
          if(replay(draft.ops,serverTxns).conflicts.length) {
            setRecovery({draft,server:serverTxns,choices:{}});
            baseTransactionsRef.current=serverTxns;
            savedAtRef.current=serverSavedAt;
            setSavedAt(serverSavedAt);
            return {ok:true};
          }
        }
        const merged = mergeTransactions(
          baseTransactionsRef.current || [],
          localNext,
          serverTxns
        );
        const putRes = await fetch("/api/transactions", {
          method: "PUT",
          headers: buildAuthHeaders(),
          body: JSON.stringify({
            transactions: merged,
            importIds: [...importIds.current],
            expectedSavedAt: serverSavedAt,
            clientId: CLIENT_ID,
          }),
          signal: AbortSignal.timeout?.(25000),
        });
        if (!putRes.ok) {
          reason = `put ${putRes.status}`;
          continue;
        }
        const j = await putRes.json();
        const at = j.savedAt || new Date().toISOString();
        confirmImport(merged);
        baseTransactionsRef.current = merged;
        savedAtRef.current = at;
        setSavedAt(at);
        if(F.C3 && draftRef.current && draftRef.current!==localNext){
          const newer=mergeTransactions(localNext,draftRef.current,merged);
          clearTimeout(debounceRef.current);
          queuedSaveRef.current={next:newer};
          setTransactions(newer);
          persistDraft(newer);
        }else{
          setTransactions(merged);
          completeDraft(localNext);
        }
        setSaveError(null);
        setError("Changes from another device were merged with yours.");
        return { ok: true };
      } catch (err) {
        reason = err?.name === "TimeoutError" ? "timeout" : err?.message || "error";
      }
    }
    return { ok: false, reason };
  }, []);

  // Saves are serialized: one PUT in flight at a time, with a queue of one
  // (only the latest `next` matters — the payload is the whole array). A
  // second save racing a still-in-flight first one used to send the
  // pre-first `expectedSavedAt` and 409 against our own write.
  const saveInFlightRef = useRef(false);
  const queuedSaveRef = useRef(null); // { next, keepalive } | null
  // Automatic retry for a save that failed for a TRANSIENT reason (5xx,
  // network drop, timeout). Without this the only things that ever retried
  // were reconnecting, closing the app, or making another edit — so one
  // transient failure left the ledger dirty forever: the change went back to
  // the pending mirror, the next boot restored it, the save failed again, and
  // the reason vanished with the 5s toast. "unsaved…" with no explanation and
  // no way out. 4xx is excluded on purpose: the payload itself is the
  // problem, so retrying it just fails identically.
  const saveRetryRef = useRef({ attempts: 0, timer: null });
  const cancelSaveRetry = useCallback(() => {
    if (saveRetryRef.current.timer) clearTimeout(saveRetryRef.current.timer);
    saveRetryRef.current = { attempts: 0, timer: null };
  }, []);
  // Row count + payload size of the PUT being attempted, for the failure message.
  const lastSaveShapeRef = useRef("");

  const save = useCallback(async function saveSerialized(next, { keepalive = false } = {}) {
    if (!localStorage.getItem("household_session") || recoveryOpen.current) return;
    if (!navigator.onLine) {
      setSaveError("offline");
      return;
    }
    if (saveInFlightRef.current) {
      queuedSaveRef.current = { next, keepalive };
      return;
    }
    saveInFlightRef.current = true;
    setDirty(false);
    setSaving(true);
    try {
      const body = JSON.stringify({
        transactions: next,
        importIds: [...importIds.current],
        expectedSavedAt: savedAtRef.current,
        clientId: CLIENT_ID,
      });
      // Field diagnostics for a failed save — same idea as the 409 conflict
      // message: a recurring failure should describe itself well enough to
      // act on from a screenshot, instead of just saying "Save failed".
      lastSaveShapeRef.current = `${APP_VERSION} · ${next.length} rows · ${Math.round(body.length / 1024)} KB`;
      const res = await fetch("/api/transactions", {
        method: "PUT",
        headers: buildAuthHeaders(),
        body,
        // keepalive lets the request outlive the page (flush on close), but
        // browsers cap keepalive bodies at ~64 KB — fall back to a normal
        // fetch above that and hope the page survives long enough.
        keepalive: keepalive && body.length < 60000,
        // A fetch left hanging by an iOS page suspension would hold
        // saveInFlightRef forever and wedge every future save. If the PUT
        // actually landed and only the response was lost, the retry's stale
        // expectedSavedAt is forgiven server-side (same clientId).
        // Must exceed api/transactions.js's maxDuration (30s in vercel.json):
        // aborting at 25s turned a slow-but-successful write into a client
        // "failure" while the server kept going.
        signal: AbortSignal.timeout?.(35000),
      });
      if (res.status === 401 || res.status === 403) {
        // Wrong/rotated password — re-authenticating is the only fix. A
        // queued save would just hit the same wall; drop it.
        queuedSaveRef.current = null;
        sessionStorage.removeItem(SF_BALANCES_CACHE_KEY);
        localStorage.removeItem("household_session");
        setAuthed(false);
        return;
      }
      if (res.status === 409) {
        // Another device saved first. Try to MERGE our change with theirs
        // (tryMergeSave above) — a queued save holds newer local state than
        // `next`, so merge that instead when present. Only when the merge
        // also fails (another writer racing us, network) fall back to the
        // old server-wins reload, telling the user to redo the change. The
        // pending mirror and queue are stale either way — the merge/load
        // path rebuilds state from the server.
        const localNext = F.C3 && draftRef.current ? draftRef.current : queuedSaveRef.current ? queuedSaveRef.current.next : next;
        if(F.C3)clearTimeout(debounceRef.current);
        queuedSaveRef.current = null;
        if(!F.C3)clearPendingSave();
        const mergeResult = await tryMergeSave(localNext);
        if (mergeResult.ok) return;
        if(F.C3){
          setDirty(true);
          setSaveError("conflict");
          setError("Conflict unresolved. Your local changes are still pending. Retry online.");
          return;
        }
        // Fallback with field diagnostics: the 409 body carries the stored
        // savedAt + clientId of whoever wrote last — showing them (plus this
        // device's id and why the merge failed) turns a recurring conflict
        // report into an actionable bug report.
        const conflictInfo = await res.json().catch(() => ({}));
        const otherAt = conflictInfo.savedAt
          ? new Date(conflictInfo.savedAt).toLocaleTimeString()
          : "?";
        const otherClient = (conflictInfo.clientId || "old-version-client").slice(0, 8);
        setSaveError("conflict");
        await load();
        setError(
          `This ledger was updated on another device. The latest data was reloaded — please redo your last change. ` +
            `[${APP_VERSION} · this device ${CLIENT_ID.slice(0, 8)} · other write ${otherAt} by ${otherClient} · merge failed: ${mergeResult.reason}]`
        );
        return;
      }
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        const err = new Error(j.error || `Save failed (${res.status})`);
        // 4xx = the payload itself is the problem (e.g. a malformed row the
        // server refuses). Retrying can't fix it, so this must NOT be shown
        // as a 5-second toast the user scrolls past: it blocks every future
        // save until the data is corrected.
        err.permanent = res.status >= 400 && res.status < 500;
        throw err;
      }
      const data = await res.json();
      const at = data.savedAt || new Date().toISOString();
      confirmImport(next);
      baseTransactionsRef.current = next;
      savedAtRef.current = at;
      setSavedAt(at);
      completeDraft(next);
      if(F.C3)clearPendingSave();
      cancelSaveRetry();
      setSaveError(null);
      setError(data.queueWarning ? "Saved. Pending list will be refreshed on the next sync." : "");
      return true;
    } catch (err) {
      // The write did NOT land — mark the ledger dirty again so the
      // online-retry and pagehide/visibilitychange flush paths pick it up.
      // Without this, a failed save (500, network drop with navigator.onLine
      // still true) left dirty=false and the change was silently lost.
      setDirty(true);
      const detail = err.message || "Save failed";
      const shape = lastSaveShapeRef.current;
      setSaveError(detail);
      if (err.permanent) {
        // The payload is the problem — retrying sends the same bytes and
        // fails identically, so stop and say so permanently.
        cancelSaveRetry();
        setError(`The server rejected this ledger, so nothing can be saved until it's fixed: ${detail} [${shape}]`);
      } else {
        const attempt = saveRetryRef.current.attempts + 1;
        if (attempt <= SAVE_RETRY_DELAYS.length) {
          const delay = SAVE_RETRY_DELAYS[attempt - 1];
          saveRetryRef.current.attempts = attempt;
          setError(
            `Save failed (${detail}) — retrying in ${Math.round(delay / 1000)}s… [attempt ${attempt}/${SAVE_RETRY_DELAYS.length} · ${shape}]`
          );
          saveRetryRef.current.timer = setTimeout(() => {
            saveRetryRef.current.timer = null;
            saveSerialized(transactionsRef.current);
          }, delay);
        } else {
          // Out of retries: leave it on screen. The ledger stays dirty and the
          // pending mirror keeps the work, but the user needs to know that
          // nothing is being written and what to report.
          cancelSaveRetry();
          setError(
            `Save keeps failing after ${SAVE_RETRY_DELAYS.length} retries: ${detail}. Your changes are kept locally and will be retried when you reopen the app or reconnect. [${shape}]`
          );
        }
      }
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
      const queued = queuedSaveRef.current;
      if (queued) {
        queuedSaveRef.current = null;
        saveSerialized(queued.next, { keepalive: queued.keepalive });
      }
    }
  }, [load, tryMergeSave, cancelSaveRetry]);

  const scheduleSave = useCallback(
    (next) => {
      setDirty(true);
      setSaveError(null);
      cancelSaveRetry();
      // Mirror the pending array to localStorage so it survives closing the
      // app before the save lands (offline, crash, failed PUT).
      if(F.C3)persistDraft(next);else writePendingSave(next, savedAtRef.current);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => save(next), 800);
    },
    [save, cancelSaveRetry]
  );

  // Re-schedule the save of transactions restored from the pending mirror —
  // load() can't call scheduleSave directly (it's defined before it).
  useEffect(() => {
    if (pendingRestoreRef.current) {
      const txns = pendingRestoreRef.current;
      pendingRestoreRef.current = null;
      scheduleSave(txns);
    }
  });

  // Flush a pending (debounced) save when the page is being hidden or
  // closed. `visibilitychange`/`pagehide` are the events that actually fire
  // on iOS PWAs — `beforeunload` often doesn't there, but is kept for
  // desktop browsers. Refs (not deps) keep the listeners stable so no
  // events are missed while React re-subscribes.
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  const transactionsRef = useRef(transactions);
  useEffect(() => {
    transactionsRef.current = transactions;
  }, [transactions]);

  useEffect(() => {
    const flush = () => {
      if (!navigator.onLine) return;
      if (!recovery && dirtyRef.current && localStorage.getItem("household_session")) {
        if (debounceRef.current) clearTimeout(debounceRef.current);
        save(transactionsRef.current, { keepalive: true });
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
    };
  }, [save,recovery]);

  // ---- Resync on return ----------------------------------------------------
  // The common iPhone flow is: leave the ledger, run the CK bookmarklet in
  // Safari, come back, import. The returning page still holds the savedAt
  // from when it was last here — any write that landed meanwhile (another
  // device, another tab, a spouse's phone) turns the import's save into a
  // 409. Re-fetching on return keeps expectedSavedAt current, so the
  // conflict mostly can't happen in the first place. Only when nothing is
  // unsaved locally (dirty/in-flight saves own the state) and throttled to
  // once per 10s.
  useEffect(() => {
    if (!authed || recovery) return;
    const onVisibleResync = () => {
      if (document.visibilityState !== "visible") return;
      if (!loadedRef.current) return;
      if (dirtyRef.current || saveInFlightRef.current) return;
      if (Date.now() - lastLoadAtRef.current < 10000) return;
      load({ silent: true });
    };
    document.addEventListener("visibilitychange", onVisibleResync);
    window.addEventListener("focus", onVisibleResync);
    return () => {
      document.removeEventListener("visibilitychange", onVisibleResync);
      window.removeEventListener("focus", onVisibleResync);
    };
  }, [authed, load,recovery]);

  // ---- Idle auto-lock ------------------------------------------------------
  // Drop the stored password after IDLE_LOGOUT_MS without interaction. The
  // pending-save mirror is deliberately NOT cleared: unsaved work survives
  // the lock and is restored/saved after the next login (same path as an
  // offline close).
  const lockForIdle = useCallback(() => {
    signOutDevice();
    setIdleLocked(true);
    setAuthed(false);
    setTransactions([]);
  }, []);

  useEffect(() => {
    if (!authed) return;
    touchLastActive(); // login / boot counts as activity — start the clock
    // Throttle the localStorage write: interaction bursts (scrolling,
    // typing) refresh the timestamp at most every 30s.
    let lastTouch = Date.now();
    let lastSessionCheck=lastTouch;
    const touch = () => {
      if(idleExpired()){lockForIdle();return;}
      const now = Date.now();
      if (F.S3 && now-lastSessionCheck>600000 && !idleExpired()) {
        lastSessionCheck=now;
        fetch("/api/config?active=1",{headers:buildAuthHeaders()}).then(res=>{
          if(res.status===401 || res.status===403){
            localStorage.removeItem("household_session");
            sessionStorage.removeItem(SF_BALANCES_CACHE_KEY);
            window.dispatchEvent(new Event("locked"));
          }
        }).catch(()=>{});
      }
      if (now - lastTouch > 30000) {
        lastTouch = now;
        touchLastActive();
      }
    };
    const check = () => {
      if (idleExpired()) lockForIdle();
    };
    // Check BEFORE the browser replays any interaction events: returning to
    // a tab that idled out must land on the login screen, not count the
    // return tap as fresh activity.
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    window.addEventListener("pointerdown", touch, { passive: true });
    window.addEventListener("keydown", touch);
    document.addEventListener("visibilitychange", onVisible);
    // Also lock a tab left open and untouched (not just on return/boot).
    const interval = setInterval(check, 60 * 1000);
    return () => {
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(interval);
    };
  }, [authed, lockForIdle]);

  // Retry the save when connectivity comes back — the offline banner promises
  // "changes will sync when reconnected", this is what actually does it.
  useEffect(() => {
    if (authed && !recovery && isOnline && dirtyRef.current) {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      save(transactionsRef.current);
    }
  }, [isOnline, save,authed,recovery]);

  // ---- Account map load / save ---------------------------------------------
  const loadAccountMap = useCallback(async () => {
    try {
      const res = await settingsRequest("/api/account-map", {
        method: "GET",
        headers: buildAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.map && typeof data.map === "object") setAccountMap(data.map);
    } catch {
      // Silently ignore — the map is non-critical.
    }
  }, []);

  const saveAccountMap = useCallback(async (next) => {
    setAccountMap(next);
    try {
      await settingsRequest("/api/account-map", {
        method: "PUT",
        headers: buildAuthHeaders(),
        body: JSON.stringify({ map: next }),
      });
    } catch {
      // Silently ignore.
    }
  }, []);

  useEffect(() => {
    if (authed) loadAccountMap();
  }, [authed, loadAccountMap]);

  // ---- Account aliases load / save ------------------------------------------
  const [accountAliases, setAccountAliases] = useState(() => currentAliasConfig());

  const loadAccountAliases = useCallback(async () => {
    try {
      const res = await settingsRequest("/api/account-aliases", {
        method: "GET",
        headers: buildAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.aliases && typeof data.aliases === "object") {
        applyAliasConfig(data.aliases);
        setAccountAliases(currentAliasConfig());
      }
    } catch {
      // Silently ignore — defaults already seeded.
    }
  }, []);

  useEffect(() => {
    if (authed) loadAccountAliases();
  }, [authed, loadAccountAliases]);

  // Persist the alias table and reclassify existing transactions that now
  // match a changed/added fragment (mirrors saveAndApplyAccountMap's cascade).
  // URN-mapped rows are left untouched — the card map always wins over aliases.
  const saveAccountAliasesAndApply = useCallback(
    (nextAliasesObj) => {
      applyAliasConfig(nextAliasesObj);
      setAccountAliases(currentAliasConfig());
      settingsRequest("/api/account-aliases", {
        method: "PUT",
        headers: buildAuthHeaders(),
        body: JSON.stringify({ aliases: nextAliasesObj }),
      }).catch(() => {});
      setTransactions((prev) => {
        let changed = false;
        const next = prev.map((t) => {
          if (t.accountUrn && accountMap && accountMap[t.accountUrn]) return t;
          const raw = t.srcAccount || "";
          if (!raw) return t;
          const newAccount = matchAccount(raw); // reads the alias table just applied above
          if (newAccount && newAccount !== t.account) {
            changed = true;
            return { ...t, account: newAccount };
          }
          return t;
        });
        if (changed) scheduleSave(next);
        return changed ? next : prev;
      });
    },
    [accountMap, scheduleSave]
  );

  // ---- Dismissed suggestions load / save -------------------------------------
  // Which "Suggested rules" cards (Settings tab) the user has dismissed.
  // Household-scoped, persisted via /api/dismissed-suggestions so dismissals
  // survive tab switches / reloads / other devices (not just this session).
  const [dismissedSuggestions, setDismissedSuggestions] = useState([]);

  const loadDismissedSuggestions = useCallback(async () => {
    try {
      const res = await settingsRequest("/api/dismissed-suggestions", {
        method: "GET",
        headers: buildAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.dismissed)) setDismissedSuggestions(data.dismissed);
    } catch {
      // Silently ignore — dismissals are non-critical.
    }
  }, []);

  useEffect(() => {
    if (authed) loadDismissedSuggestions();
  }, [authed, loadDismissedSuggestions]);

  // Optimistic local update + persist the full list.
  const dismissSuggestion = useCallback((key) => {
    setDismissedSuggestions((prev) => {
      if (prev.includes(key)) return prev;
      const next = [...prev, key];
      settingsRequest("/api/dismissed-suggestions", {
        method: "PUT",
        headers: buildAuthHeaders(),
        body: JSON.stringify({ dismissed: next }),
      }).catch(() => {});
      return next;
    });
  }, []);

  // ---- Budgets load / save ---------------------------------------------------
  // Monthly limits per expense category: { [category]: number }. The
  // /api/budgets endpoint predates this UI (the old Budgets section left the
  // app in PR #8); reintroduced as bullet bars on Home + editor in Settings.
  const [budgets, setBudgets] = useState({});

  const loadBudgets = useCallback(async () => {
    try {
      const res = await settingsRequest("/api/budgets", {
        method: "GET",
        headers: buildAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.budgets && typeof data.budgets === "object") setBudgets(data.budgets);
    } catch {
      // Silently ignore — budgets are non-critical.
    }
  }, []);

  useEffect(() => {
    if (authed) loadBudgets();
  }, [authed, loadBudgets]);

  const saveBudgets = useCallback(async (next) => {
    try {
      const res=await settingsRequest("/api/budgets", {
        method:"PUT", headers:buildAuthHeaders(), body:JSON.stringify({budgets:next}),
      });
      if(!res.ok)return false;
      setBudgets(next);
      return true;
    } catch {return false;}
  }, [settingsRequest]);

  // ---- CK category map load / save ------------------------------------------
  const [ckCategoryMap, setCkCategoryMap] = useState(() => currentCkCategoryMapConfig());

  const loadCkCategoryMap = useCallback(async () => {
    try {
      const res = await settingsRequest("/api/ck-category-map", {
        method: "GET",
        headers: buildAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.map && typeof data.map === "object") {
        applyCkCategoryMapConfig(data.map);
        setCkCategoryMap(currentCkCategoryMapConfig());
      }
    } catch {
      // Silently ignore — defaults already seeded.
    }
  }, []);

  useEffect(() => {
    if (authed) loadCkCategoryMap();
  }, [authed, loadCkCategoryMap]);

  // Persist the CK->ledger category map. Deliberately no cascade: only new
  // imports (buildRow) are affected — existing transactions keep whatever
  // category they were imported with.
  const saveCkCategoryMap = useCallback((nextMapObj) => {
    applyCkCategoryMapConfig(nextMapObj);
    setCkCategoryMap(currentCkCategoryMapConfig());
    return settingsRequest("/api/ck-category-map", {
      method: "PUT",
      headers: buildAuthHeaders(),
      body: JSON.stringify({ map: nextMapObj }),
    }).catch(() => {});
  }, []);

  // ---- Category description rules load / save --------------------------------
  const [categoryDescriptionRules, setCategoryDescriptionRules] = useState(
    () => currentCategoryDescriptionRulesConfig()
  );

  // One-shot, idempotent migration of the legacy Apple Daily Cash rule into the
  // generalized Description rules system. The former hard-coded heuristic
  // (provider pattern + description keywords, allowed to de-transfer) is now
  // just a Description rule with `allowTransferOverride: true`. We fetch the
  // legacy rule; if it still has a providerPattern + keywords + destination, we
  // create one override rule per keyword (skipping any that already exist for
  // idempotency), PREPEND them to the current rules array (so they win first —
  // "first match wins"), persist the merged rules, and blank out the legacy
  // rule (empty keywords = the "already migrated" marker). Returns the possibly
  // migrated rules array so the caller can apply it.
  const migrateAppleDailyCashRule = useCallback(async (currentRules) => {
    try {
      const res = await settingsRequest("/api/apple-daily-cash-rule", {
        method: "GET",
        headers: buildAuthHeaders(),
      });
      if (!res.ok) return currentRules;
      const data = await res.json();
      const legacy = data && data.rule;
      // `savedAt` is only ever set once something has been PUT to this
      // endpoint — either by the user editing the old dedicated section, or
      // by this very migration blanking it out afterwards (the "already
      // migrated" marker). If it's null, the row was NEVER persisted, which
      // means the household was silently relying on the old hardcoded
      // default (Apple Card / Deposit,Adjustment / Other Income) — that
      // default lived only in code and was deleted along with the dedicated
      // section, so we must fall back to it here or the behavior vanishes
      // for anyone who never opened Settings to customize it.
      const neverSaved = !data || !data.savedAt;
      const providerPattern = neverSaved
        ? "Apple Card"
        : String(legacy?.providerPattern || "").trim();
      const keywords = neverSaved
        ? ["Deposit", "Adjustment"]
        : Array.isArray(legacy?.keywords)
          ? legacy.keywords.map((k) => String(k || "").trim()).filter(Boolean)
          : [];
      const destinationCategory = neverSaved
        ? "Other Income"
        : String(legacy?.destinationCategory || "").trim();
      // Not active / already migrated (blanked-out marker, savedAt set) → nothing to do.
      if (!providerPattern || !keywords.length || !destinationCategory) return currentRules;

      const created = [];
      for (const keyword of keywords) {
        const already = (currentRules || []).some(
          (r) =>
            r &&
            r.allowTransferOverride === true &&
            String(r.providerPattern || "").trim() === providerPattern &&
            String(r.pattern || "") === keyword
        );
        if (already) continue;
        created.push({
          id: uid(),
          matchField: "description",
          pattern: keyword,
          providerPattern,
          allowTransferOverride: true,
          destinationCategory,
        });
      }

      if (!created.length) {
        // Nothing new to create, but the legacy rule is still populated — blank
        // it out so we never re-check on future loads.
        settingsRequest("/api/apple-daily-cash-rule", {
          method: "PUT",
          headers: buildAuthHeaders(),
          body: JSON.stringify({ rule: { providerPattern: "", keywords: [], destinationCategory: "" } }),
        }).catch(() => {});
        return currentRules;
      }

      const merged = [...created, ...(currentRules || [])];
      // Only retire the old rule after a confirmed save.
      await settingsRequest("/api/category-description-rules", {
        method: "PUT",
        headers: buildAuthHeaders(),
        body: JSON.stringify({ rules: merged }),
      });
      settingsRequest("/api/apple-daily-cash-rule", {
        method: "PUT",
        headers: buildAuthHeaders(),
        body: JSON.stringify({ rule: { providerPattern: "", keywords: [], destinationCategory: "" } }),
      }).catch(() => {});
      return merged;
    } catch {
      return currentRules;
    }
  }, []);

  const loadCategoryDescriptionRules = useCallback(async () => {
    try {
      const res = await settingsRequest("/api/category-description-rules", {
        method: "GET",
        headers: buildAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      let rules = Array.isArray(data.rules) ? data.rules : null;
      if (rules) {
        rules = await migrateAppleDailyCashRule(rules);
        applyCategoryDescriptionRulesConfig(rules);
        setCategoryDescriptionRules(currentCategoryDescriptionRulesConfig());
      }
    } catch {
      // Silently ignore — defaults already seeded.
    }
  }, [migrateAppleDailyCashRule]);

  useEffect(() => {
    if (authed) loadCategoryDescriptionRules();
  }, [authed, loadCategoryDescriptionRules]);

  // Persist the description rules. Deliberately no cascade: only new imports
  // (buildRow) are affected — existing transactions keep their category. A
  // rule's destinationCategory MAY be "Transfer" (e.g. "MOBILE PYMT" ->
  // Transfer for a SimpleFin credit-card payment) — that just routes a row
  // INTO Transfer, same as api/category-description-rules.js's sanitize().
  // De-transferring a row still requires the separate allowTransferOverride
  // escape hatch (enforced in the rule editor, see DescriptionRulesSection).
  const saveCategoryDescriptionRules = useCallback((nextRules) => {
    const clean = (Array.isArray(nextRules) ? nextRules : []).filter(
      (r) => r && r.pattern && r.destinationCategory
    );
    applyCategoryDescriptionRulesConfig(clean);
    setCategoryDescriptionRules(currentCategoryDescriptionRulesConfig());
    return settingsRequest("/api/category-description-rules", {
      method: "PUT",
      headers: buildAuthHeaders(),
      body: JSON.stringify({ rules: clean }),
    }).catch(() => {});
  }, []);

  // ---- Config (accounts + categories) load / save --------------------------
  const loadConfig = useCallback(async () => {
    try {
      const res = await settingsRequest("/api/config", {
        method: "GET",
        headers: buildAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.config && typeof data.config === "object") {
        applyConfig(data.config); // update module lists for the pure helpers
        setConfig(currentConfig()); // re-render components with the merged result
      }
    } catch {
      // Silently ignore — defaults already seeded.
    }
  }, []);

  // Persist a partial config patch (one or more lists), merged over current.
  const saveConfig = useCallback((patch) => {
    const next = { ...currentConfig(), ...patch };
    applyConfig(next);
    setConfig(currentConfig());
    settingsRequest("/api/config", {
      method: "PUT",
      headers: buildAuthHeaders(),
      body: JSON.stringify({ config: next }),
    }).catch(() => {});
  }, []);

  // Merchant corrections update the ranking only after confirmed persistence.
  // Keep the editor open on failure so a correction is never silently lost.
  const saveMerchantOverrides = useCallback(async (overrides) => {
    const next = { ...currentConfig(), merchantOverrides: sanitizeMerchantOverrides(overrides) };
    const res = await settingsRequest("/api/config", {
      method: "PUT",
      headers: buildAuthHeaders(),
      body: JSON.stringify({ config: next }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Could not save merchant grouping. Try again.");
    applyConfig({ merchantOverrides: data.config?.merchantOverrides || next.merchantOverrides });
    setConfig(currentConfig());
  }, []);

  useEffect(() => {
    if (authed) loadConfig();
  }, [authed, loadConfig]);

  // ---- Mutations -----------------------------------------------------------
  // Restores the entire ledger from a local backup file, replacing whatever
  // is currently loaded. Saves immediately (not debounced) since this is an
  // explicit, already-confirmed destructive action.
  const restoreTransactions = useCallback(
    async (next) => {
      if (saveInFlightRef.current || dirtyRef.current || !navigator.onLine)throw Error("Save or reconnect first.");
      const res=await fetch("/api/transactions",{method:"PUT",headers:buildAuthHeaders(),body:JSON.stringify({
        transactions:next,expectedSavedAt:savedAtRef.current
      })});
      if(!res.ok)throw Error("Restore failed. Reload before retrying.");
      location.reload();
    },
    [save]
  );

  const addTransactions = useCallback(
    (rows) => {
      rows.forEach(t=>importIds.current.add(t.id));
      setTransactions((prev) => {
        const next = [...rows, ...prev];
        scheduleSave(next);
        return next;
      });
    },
    [scheduleSave]
  );

  const deleteTransaction = useCallback(
    (id) => {
      setTransactions((prev) => {
        const next = prev.filter((t) => t.id !== id);
        scheduleSave(next);
        return next;
      });
    },
    [scheduleSave]
  );

  const deleteSelected = useCallback(
    (ids) => {
      setTransactions((prev) => {
        const idSet = new Set(ids);
        const next = prev.filter((t) => !idSet.has(t.id));
        scheduleSave(next);
        return next;
      });
    },
    [scheduleSave]
  );

  const updateTransaction = useCallback(
    (updated) => {
      setTransactions((prev) => {
        const next = prev.map((t) => (t.id === updated.id ? updated : t));
        scheduleSave(next);
        return next;
      });
    },
    [scheduleSave]
  );

  // "This incoming row IS that existing transaction" — confirmed by the user in
  // the import preview's uncertain band. Records the new row's source id as an
  // alternate id ON THE EXISTING transaction, so the next sync recognizes the
  // pair by id instead of scoring it again (and the uncertainty decays instead
  // of coming back every single time). Additive optional field; goes through
  // the regular updateTransaction path, so it saves and merges like any edit.
  const confirmDuplicateMatch = useCallback(
    (existingId, newSourceId) => {
      if (!existingId || !newSourceId) return;
      const target = transactions.find((t) => t.id === existingId);
      if (!target) return;
      const id = String(newSourceId);
      const alts = Array.isArray(target.altSourceIds) ? target.altSourceIds : [];
      if (alts.includes(id) || String(target.sourceId || "") === id) return;
      updateTransaction({ ...target, altSourceIds: [...alts, id] });
    },
    [transactions, updateTransaction]
  );

  // Bulk-apply a partial patch (e.g. { category } or { account }) to many rows.
  const updateMany = useCallback(
    (ids, patch) => {
      setTransactions((prev) => {
        const idSet = new Set(ids);
        const next = prev.map((t) => (idSet.has(t.id) ? { ...t, ...patch } : t));
        scheduleSave(next);
        return next;
      });
    },
    [scheduleSave]
  );

  // Persist the account map and apply it to existing transactions by URN.
  const saveAndApplyAccountMap = useCallback(
    (nextMap) => {
      saveAccountMap(nextMap);
      setTransactions((prev) => {
        let changed = false;
        const next = prev.map((t) => {
          const mapped = t.accountUrn && nextMap[t.accountUrn];
          if (mapped && mapped !== t.account) {
            changed = true;
            return { ...t, account: mapped };
          }
          return t;
        });
        if (changed) scheduleSave(next);
        return changed ? next : prev;
      });
    },
    [saveAccountMap, scheduleSave]
  );

  // ---- Manage accounts / categories ----------------------------------------
  // Adds/renames/deletes cascade into existing data so nothing is orphaned:
  // renaming an account updates its transactions, account-map values and
  // alias-table entry; renaming a category updates its transactions plus any
  // Description rule / CK-map entry targeting it; deletes re-bucket the rows
  // still using the deleted name (an income category left dangling would be
  // silently counted as an expense by computeTotals).

  // Rewrite every Description rule / CK-map destination that targets
  // `fromName` to `toName` — shared by rename (new name) and delete (fallback
  // bucket). Without this, a rule pointing at a gone category makes future
  // imports fall through to "Other" (or, worse, a ghost category via
  // allowTransferOverride).
  const retargetCategoryRules = useCallback((fromName, toName) => {
    const rules = currentCategoryDescriptionRulesConfig();
    if (rules.some((r) => r.destinationCategory === fromName)) {
      saveCategoryDescriptionRules(
        rules.map((r) => (r.destinationCategory === fromName ? { ...r, destinationCategory: toName } : r))
      );
    }
    const ckMap = currentCkCategoryMapConfig();
    if (Object.values(ckMap).includes(fromName)) {
      const next = {};
      for (const [tok, dest] of Object.entries(ckMap)) next[tok] = dest === fromName ? toName : dest;
      saveCkCategoryMap(next);
    }
  }, [saveCategoryDescriptionRules, saveCkCategoryMap]);

  const addAccount = useCallback((name) => {
    const n = (name || "").trim();
    if (!n || ACCOUNTS.includes(n)) return;
    saveConfig({ accounts: [...ACCOUNTS, n] }); // append; order is user-managed
  }, [saveConfig]);

  const renameAccount = useCallback((oldName, newName) => {
    const nn = (newName || "").trim();
    if (!nn || nn === oldName || ACCOUNTS.includes(nn) || !ACCOUNTS.includes(oldName)) return;
    saveConfig({ accounts: ACCOUNTS.map((a) => (a === oldName ? nn : a)) }); // keep position
    setTransactions((prev) => {
      let ch = false;
      const next = prev.map((t) => (t.account === oldName ? ((ch = true), { ...t, account: nn }) : t));
      if (ch) scheduleSave(next);
      return ch ? next : prev;
    });
    setAccountMap((prevMap) => {
      let ch = false;
      const am = {};
      for (const [k, v] of Object.entries(prevMap)) {
        if (v === oldName) { am[k] = nn; ch = true; } else am[k] = v;
      }
      if (ch) {
        settingsRequest("/api/account-map", { method: "PUT", headers: buildAuthHeaders(), body: JSON.stringify({ map: am }) }).catch(() => {});
        return am;
      }
      return prevMap;
    });
    // Move the alias fragments to the new name. The old key is kept with an
    // empty list (not deleted): buildAliasArray re-merges the default seed by
    // account name, so a deleted key would resurrect the default fragments
    // under the old (now nonexistent) account.
    const aliasesObj = currentAliasConfig();
    const frags = aliasesObj[oldName] || [];
    if (frags.length) {
      saveAccountAliasesAndApply({ ...aliasesObj, [oldName]: [], [nn]: frags });
    }
  }, [saveConfig, scheduleSave, saveAccountAliasesAndApply]);

  const deleteAccount = useCallback((name) => {
    if (!ACCOUNTS.includes(name)) return;
    saveConfig({ accounts: ACCOUNTS.filter((a) => a !== name) });
    // Cascade: rows fall back to Unassigned (srcAccount is kept, so they can
    // be re-classified later), URN mappings to the account are dropped, and
    // its alias fragments are disabled (empty list overrides the default
    // seed) so future imports don't classify into a ghost account.
    setTransactions((prev) => {
      let ch = false;
      const next = prev.map((t) => (t.account === name ? ((ch = true), { ...t, account: "" }) : t));
      if (ch) scheduleSave(next);
      return ch ? next : prev;
    });
    setAccountMap((prevMap) => {
      let ch = false;
      const am = {};
      for (const [k, v] of Object.entries(prevMap)) {
        if (v === name) { ch = true; continue; }
        am[k] = v;
      }
      if (!ch) return prevMap;
      settingsRequest("/api/account-map", { method: "PUT", headers: buildAuthHeaders(), body: JSON.stringify({ map: am }) }).catch(() => {});
      return am;
    });
    const aliasesObj = currentAliasConfig();
    if ((aliasesObj[name] || []).length) {
      saveAccountAliasesAndApply({ ...aliasesObj, [name]: [] });
    }
  }, [saveConfig, scheduleSave, saveAccountAliasesAndApply]);

  const addCategory = useCallback((kind, name) => {
    const n = (name || "").trim();
    if (!n || CATEGORIES.includes(n)) return;
    if (kind === "income") saveConfig({ incomeCategories: [...INCOME_CATEGORIES, n] });
    else saveConfig({ expenseCategories: [...EXPENSE_CATEGORIES, n] }); // append; order user-managed
  }, [saveConfig]);

  const renameCategory = useCallback((oldName, newName) => {
    const nn = (newName || "").trim();
    if (!nn || nn === oldName || CATEGORIES.includes(nn)) return;
    if (EXPENSE_CATEGORIES.includes(oldName)) {
      saveConfig({ expenseCategories: EXPENSE_CATEGORIES.map((c) => (c === oldName ? nn : c)) }); // keep position
    } else if (INCOME_CATEGORIES.includes(oldName)) {
      saveConfig({ incomeCategories: INCOME_CATEGORIES.map((c) => (c === oldName ? nn : c)) });
    } else return;
    setTransactions((prev) => {
      let ch = false;
      const next = prev.map((t) => (t.category === oldName ? ((ch = true), { ...t, category: nn }) : t));
      if (ch) scheduleSave(next);
      return ch ? next : prev;
    });
    retargetCategoryRules(oldName, nn);
  }, [saveConfig, scheduleSave, retargetCategoryRules]);

  const deleteCategory = useCallback((name) => {
    let fallback;
    if (EXPENSE_CATEGORIES.includes(name)) {
      saveConfig({ expenseCategories: EXPENSE_CATEGORIES.filter((c) => c !== name) });
      fallback = "Other";
    } else if (INCOME_CATEGORIES.includes(name)) {
      saveConfig({ incomeCategories: INCOME_CATEGORIES.filter((c) => c !== name) });
      fallback = "Other Income"; // always present — applyConfig guarantees it
    } else return;
    if (name === fallback) return; // deleting the fallback itself: nothing to re-bucket into
    setTransactions((prev) => {
      let ch = false;
      const next = prev.map((t) => (t.category === name ? ((ch = true), { ...t, category: fallback }) : t));
      if (ch) scheduleSave(next);
      return ch ? next : prev;
    });
    retargetCategoryRules(name, fallback);
  }, [saveConfig, scheduleSave, retargetCategoryRules]);

  const reorderAccounts = useCallback((names) => saveConfig({ accounts: names }), [saveConfig]);

  // ---- SimpleFin accounts table (Settings, v1.59.0) ------------------------
  // Consolidates the old three cards (Card mapping / Ignored SimpleFin
  // accounts / Account types) into one table, one row per SimpleFin account
  // (see SimplefinAccountsSection). Any of the three actions below also
  // "acknowledges" the account (adds its urn to simplefinAcknowledgedAccounts)
  // — that's how sfNewAccountsCount's badge clears once the user has looked
  // at a newly-synced account, even if they leave it Unassigned/uncategorized.
  const acknowledgeSfAccount = useCallback(
    (urn) => (SIMPLEFIN_ACKNOWLEDGED_ACCOUNTS.includes(urn) ? SIMPLEFIN_ACKNOWLEDGED_ACCOUNTS : [...SIMPLEFIN_ACKNOWLEDGED_ACCOUNTS, urn]),
    []
  );

  const setSimplefinAccountMapping = useCallback((urn, account) => {
    if (!urn) return;
    const nextMap = { ...accountMap };
    if (account) nextMap[urn] = account; else delete nextMap[urn];
    saveAndApplyAccountMap(nextMap); // persists + cascades onto matching transactions
    saveConfig({ simplefinAcknowledgedAccounts: acknowledgeSfAccount(urn) });
  }, [accountMap, saveAndApplyAccountMap, saveConfig, acknowledgeSfAccount]);

  const setSimplefinAccountType = useCallback((urn, type) => {
    if (!urn) return;
    const nextOverrides = { ...ACCOUNT_TYPE_OVERRIDES };
    if (type === "checking" || type === "savings" || type === "credit" || type === "other") nextOverrides[urn] = type;
    else delete nextOverrides[urn];
    saveConfig({
      accountTypeOverrides: nextOverrides,
      simplefinAcknowledgedAccounts: acknowledgeSfAccount(urn),
    });
  }, [saveConfig, acknowledgeSfAccount]);

  // Ignoring/unignoring is always by the account's EXACT accountUrn (never a
  // free-text fragment the old list used) — can't collide with a
  // differently-named account. Ignoring clears the account's mapping/type
  // (they stop meaning anything once the account is skipped) but — same
  // guarantee the old free-text list always gave — never touches
  // already-imported transactions; it only changes what FUTURE syncs bring
  // in (lib/simplefin.js still just skips a matching account's rows).
  const setSimplefinAccountIgnored = useCallback((urn, ignored) => {
    if (!urn) return;
    const nextIgnored = ignored
      ? (IGNORED_SIMPLEFIN_ACCOUNTS.includes(urn) ? IGNORED_SIMPLEFIN_ACCOUNTS : [...IGNORED_SIMPLEFIN_ACCOUNTS, urn])
      : IGNORED_SIMPLEFIN_ACCOUNTS.filter((p) => p !== urn);
    const nextOverrides = { ...ACCOUNT_TYPE_OVERRIDES };
    if (ignored) delete nextOverrides[urn];
    saveConfig({
      ignoredSimplefinAccounts: nextIgnored,
      accountTypeOverrides: nextOverrides,
      simplefinAcknowledgedAccounts: acknowledgeSfAccount(urn),
    });
    if (ignored && accountMap[urn]) {
      const nextMap = { ...accountMap };
      delete nextMap[urn];
      saveAndApplyAccountMap(nextMap);
    }
  }, [accountMap, saveAndApplyAccountMap, saveConfig, acknowledgeSfAccount]);

  // Removes one or more legacy free-text patterns (pre-v1.59.0, authored
  // before the exact-accountUrn ignore existed) from ignoredSimplefinAccounts
  // — the only way the consolidated table can unignore an account that a
  // legacy pattern still matches (v1.59.1 fix: the first cut of this table
  // just disabled the toggle for that case, leaving no UI path to undo it).
  // Removing a pattern is inherently coarser than the per-urn toggle (a
  // pattern can match more than one account), which is why the row's
  // confirmation text warns about that before this ever runs.
  const removeSimplefinLegacyPatterns = useCallback((urn, patterns) => {
    if (!urn || !patterns || patterns.length === 0) return;
    const removeSet = new Set(patterns);
    const nextIgnored = IGNORED_SIMPLEFIN_ACCOUNTS.filter((p) => !removeSet.has(p));
    saveConfig({
      ignoredSimplefinAccounts: nextIgnored,
      simplefinAcknowledgedAccounts: acknowledgeSfAccount(urn),
    });
  }, [saveConfig, acknowledgeSfAccount]);

  const reorderCategories = useCallback((kind, names) => {
    saveConfig(kind === "income" ? { incomeCategories: names } : { expenseCategories: names });
  }, [saveConfig]);

  // ---- Eye toggle ----------------------------------------------------------
  const toggleHide = useCallback(() => {
    setHideValues((v) => {
      const next = !v;
      localStorage.setItem("household_hide", next ? "1" : "0");
      return next;
    });
  }, []);

  const logout = useCallback(() => {
    signOutDevice();
    window.dispatchEvent(new Event("locked"));
    setAuthed(false);
    setTransactions([]);
  }, []);

  // Desktop gets a wider shell so the audit table has horizontal room.
  const isWide = useMediaWide(900);
  const shellWidth = isWide ? 1180 : 560;

  if (!authed) {
    return (
      <Login
        notice={warning || (idleLocked ? "Signed out after 30 minutes of inactivity." : "")}
        onAuthed={() => {
          touchLastActive();
          if (F.S1) { location.reload(); return; }
          setIdleLocked(false);
          setAuthed(true);
        }}
      />
    );
  }

  if(recovery){
    const {draft,server,choices,legacy}=recovery;
    const result=legacy?null:replay(draft.ops,server,choices);
    const conflict=result?.conflicts[0];
    const finish=(rows)=>{
      setRecovery(null);
      setTransactions(rows);
      if(draft) importIds.current=new Set(draft.importIds);
      scheduleSave(rows);
    };
    const describe=t=>t?[t.date,t.description,t.account,t.category,recoverReveal?usd.format(t.amount):money(t.amount)].join(" · "):"Deleted";
    return <div style={{...S.app,maxWidth:560,padding:20,overflow:"auto"}}>
      <h2>Recover changes</h2>
      {hideValues && <button style={S.reviewLink} onClick={()=>setRecoverReveal(v=>!v)}>{recoverReveal?"Hide":"Reveal"} amounts</button>}
      {legacy ? <>
        <p>This older draft cannot be merged automatically. Export a copy before choosing the saved ledger.</p>
        <button style={S.secondaryBtn} onClick={()=>triggerDownload(new Blob([JSON.stringify({transactions:legacy})]),"local-draft.json")}>Export unmasked draft</button>
        <button style={S.reviewLink} onClick={()=>{if(confirm("Discard this old draft?")){clearPendingSave();setRecovery(null);}}}>Keep server version</button>
      </> : conflict ? <>
        <p>{result.conflicts.length} conflicting entries. Choose a version for this entry.</p>
        {["local","remote"].map(key=><button key={key} style={{...S.secondaryBtn,whiteSpace:"normal"}} onClick={()=>setRecovery({...recovery,choices:{...choices,[conflict.id]:key}})}>
          {key==="local"?"This device":"Server"} · {describe(key==="local"?conflict.after:conflict.now)}
        </button>)}
      </> : <button style={S.primaryBtn} onClick={()=>finish(result.rows)}>Save reviewed changes</button>}
    </div>;
  }

  return (
    <div style={{ ...S.app, maxWidth: shellWidth }}>
      {diskError && <div role="alert" style={S.errorBar}>Local storage unavailable. Keep this page open until saved.</div>}
      <Header
        hideValues={hideValues}
        onToggleHide={toggleHide}
        onLogout={logout}
        saving={saving}
        savedAt={savedAt}
        dirty={dirty}
        saveError={saveError}
      />

      {!isOnline && (
        <div style={S.offlineBanner}>
          Offline — changes will sync when reconnected
        </div>
      )}

      {Object.entries(settingErrors).map(([path,e])=>e && <div key={path} role="alert" style={S.errorBar}>
        {path.slice(5)} · {e.message} {e.retry && <button style={S.reviewLink} onClick={e.retry}>Retry</button>}
      </div>)}
      {error ? <div style={S.errorBar} role="alert">{error}
        {saveError==="conflict" && dirty && <button style={S.reviewLink} onClick={()=>save(transactions)}>Retry</button>}
      </div> : null}

      <Navigation.Provider value={{open,go:goToTab}}>
      {detail && <main style={S.main} key="details">
        <button style={S.reviewLink} onClick={closeDetail}>‹ Back · {detail.title}</button>
        <Transactions transactions={transactions.filter(t=>detail.ids.has(t.id))} money={money} hideValues={hideValues}
          isWide={isWide} onDelete={deleteTransaction} onUpdate={updateTransaction} onDeleteSelected={deleteSelected} onUpdateMany={updateMany}/>
      </main>}
      <main ref={mainRef} hidden={!!detail} style={S.main}>
        {!loading && loadedRef.current && (tab==="import" || (F.D1 && visitedImport)) && <div hidden={tab!=="import"}>
          <TabErrorBoundary>
          <ImportTransactions
            active={tab==="import"} savedAt={savedAt} update={updateTransaction} remove={deleteTransaction} onImport={addTransactions}
            accountMap={accountMap}
            config={config}
            transactions={transactions}
            ckCategoryMap={ckCategoryMap}
            categoryDescriptionRules={categoryDescriptionRules}
            money={money}
            hideValues={hideValues}
            onConfirmDuplicateMatch={confirmDuplicateMatch}
            onSfSynced={handleSfSynced}
            method={importMethod}
            setMethod={setImportMethod}
            sfRows={importSfRows}
            setSfRows={setImportSfRows}
            selected={importSelected}
            setSelected={setImportSelected}
            fileName={importFileName}
            setFileName={setImportFileName}
            error={importError}
            setError={setImportError}
            done={importDone}
            setDone={setImportDone}
          />
          </TabErrorBoundary>
        </div>}
        <TabErrorBoundary key={tab}>
        {loading ? (
          <div style={S.center}>Loading…</div>
        ) : !loadedRef.current ? (
          <button style={S.primaryBtn} onClick={()=>load()}>Retry loading household</button>
        ) : tab === "home" ? (
          <Dashboard transactions={transactions} money={money} hideValues={hideValues} isWide={isWide} budgets={budgets} config={config} accountMap={accountMap} sfBalances={sfBalances} refreshSfBalances={refreshSfBalances} onGoToSettings={goToSimplefinSettings} />
        ) : tab === "transactions" ? (
          <Transactions
            transactions={transactions}
            money={money}
            hideValues={hideValues}
            isWide={isWide}
            onDelete={deleteTransaction}
            onUpdate={updateTransaction}
            onDeleteSelected={deleteSelected}
            onUpdateMany={updateMany}
          />
        ) : tab === "import" ? null : tab === "settings" ? (
          <SettingsTab hideValues={hideValues}
            transactions={transactions}
            accountMap={accountMap}
            accountAliases={accountAliases}
            onSaveAccountAliases={saveAccountAliasesAndApply}
            dismissedSuggestions={dismissedSuggestions}
            onDismissSuggestion={dismissSuggestion}
            ckCategoryMap={ckCategoryMap}
            onSaveCkCategoryMap={saveCkCategoryMap}
            categoryDescriptionRules={categoryDescriptionRules}
            onSaveCategoryDescriptionRules={saveCategoryDescriptionRules}
            config={config}
            money={money}
            sfBalances={sfBalances}
            onSetSimplefinMapping={setSimplefinAccountMapping}
            onSetSimplefinType={setSimplefinAccountType}
            onSetSimplefinIgnored={setSimplefinAccountIgnored}
            onRemoveSimplefinLegacyPatterns={removeSimplefinLegacyPatterns}
            onAddAccount={addAccount}
            onRenameAccount={renameAccount}
            onDeleteAccount={deleteAccount}
            onAddCategory={addCategory}
            onRenameCategory={renameCategory}
            onDeleteCategory={deleteCategory}
            onReorderAccounts={reorderAccounts}
            onReorderCategories={reorderCategories}
            backupBlocked={dirty || saving || !!saveError || Object.values(settingErrors).some(Boolean)} onRestoreTransactions={restoreTransactions}
            budgets={budgets}
            onSaveBudgets={saveBudgets}
            settingsBadge={sfNewAccountsCount}
            onLogout={logout}
            initialView={settingsInitialView}
          />
        ) : (
          <Charts transactions={transactions} hideValues={hideValues} config={config} isWide={isWide} onSaveMerchantOverrides={saveMerchantOverrides} />
        )}
        </TabErrorBoundary>
      </main>
      </Navigation.Provider>

      <TabBar tab={tab} setTab={goToTab} wide={isWide} settingsBadge={sfNewAccountsCount} />
    </div>
  );
}

// ===========================================================================
// Login
// ===========================================================================

// Loads the Google Identity Services script once (script tag, not an npm
// dependency — keeps package.json untouched). Resolves once
// `window.google.accounts.id` is ready; a second call while already loading
// reuses the same in-flight promise.
let gisLoadPromise = null;
function loadGoogleIdentityServices() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;
  gisLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Google Sign-In"));
    document.head.appendChild(script);
  });
  return gisLoadPromise;
}

function Login({ onAuthed, notice = "" }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const buttonRef = useRef(null);

  // Exchanges the Google ID token for this app's own session token — see
  // lib/auth.js for why the ID token itself is never reused after this.
  const handleCredential = useCallback(async (response) => {
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/config?googleLogin=1", {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({ credential: response.credential }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && (data.signedIn || data.token)) {
        localStorage.setItem("household_session", data.signedIn ? "cookie" : data.token);
        sessionStorage.removeItem("logoutWarning");
        onAuthed();
      } else {
        setErr(data.error || `Sign-in failed (${res.status})`);
      }
    } catch (e2) {
      setErr(e2.message || "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }, [onAuthed]);

  useEffect(() => {
    let cancelled = false;
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId) {
      setErr("Google sign-in is not configured (missing VITE_GOOGLE_CLIENT_ID).");
      return;
    }
    loadGoogleIdentityServices()
      .then(() => {
        if (cancelled || !window.google?.accounts?.id) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: handleCredential,
        });
        if (buttonRef.current) {
          window.google.accounts.id.renderButton(buttonRef.current, {
            theme: "filled_black",
            size: "large",
            width: 280,
            text: "signin_with",
          });
        }
      })
      .catch((e2) => !cancelled && setErr(e2.message));
    return () => {
      cancelled = true;
    };
  }, [handleCredential]);

  return (
    <div style={{ ...S.app, justifyContent: "center" }}>
      <div style={S.loginCard}>
        <h1 style={{ margin: "0 0 4px", fontSize: 22 }}>Household Ledger</h1>
        <p style={{ margin: "0 0 20px", color: "#8b94a3", fontSize: 14 }}>
          Sign in with your Google account to continue
        </p>

        {notice ? (
          <div style={{ color: "#fbbf24", fontSize: 13, margin: "0 0 12px" }}>{notice}</div>
        ) : null}

        <div ref={buttonRef} style={{ display: "flex", justifyContent: "center", minHeight: 40 }} />
        {busy ? (
          <div style={{ color: "#8b94a3", fontSize: 13, marginTop: 12, textAlign: "center" }}>
            Signing in…
          </div>
        ) : null}
        {err ? (
          <div style={{ color: "#f87171", fontSize: 13, marginTop: 12, textAlign: "center" }}>
            {err}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ===========================================================================
// Header + TabBar
// ===========================================================================

function SaveIndicator({ saving, dirty, savedAt, saveError }) {
  if (saveError === "offline") {
    return (
      <span style={{ fontSize: 10, color: "#fbbf24", display: "flex", alignItems: "center", gap: 3 }}>
        <span>↻</span>
        <span>Offline</span>
      </span>
    );
  }
  if (saveError === "conflict") {
    return (
      <span style={{ fontSize: 10, color: "#fbbf24", display: "flex", alignItems: "center", gap: 3 }}>
        <span>⇅</span>
        <span>updated elsewhere</span>
      </span>
    );
  }
  if (saveError) {
    return (
      <span style={{ fontSize: 10, color: "#f87171", display: "flex", alignItems: "center", gap: 3 }}>
        <span>✕</span>
        <span style={{ maxWidth: 120, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          Save failed
        </span>
      </span>
    );
  }
  if (saving) {
    return (
      <span style={{ fontSize: 10, color: "#8b94a3", display: "flex", alignItems: "center", gap: 3 }}>
        <span style={{ display: "inline-block", animation: "hl-spin 1s linear infinite" }}>·</span>
        <span>saving…</span>
      </span>
    );
  }
  if (dirty && !saving) {
    return (
      <span style={{ fontSize: 10, color: "#fbbf24", display: "flex", alignItems: "center", gap: 3 }}>
        <span>●</span>
        <span>unsaved…</span>
      </span>
    );
  }
  if (savedAt && !dirty && !saving && !saveError) {
    // Steady state: a quiet green dot instead of a "✓ saved 08:55 PM" string —
    // the exact time stays available as the tooltip / accessible label.
    const timeStr = new Date(savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return <span role="img" title={`Saved ${timeStr}`} aria-label={`Saved ${timeStr}`} style={S.savedDot} />;
  }
  return null;
}

function Header({ hideValues, onToggleHide, onLogout, saving, savedAt, dirty, saveError }) {
  return (
    <header style={S.header}>
      <style>{`@keyframes hl-spin { 0%,100%{opacity:1} 50%{opacity:0.2} }`}</style>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{
            width: 28, height: 28, borderRadius: 9,
            background: "linear-gradient(135deg, rgba(255,255,255,0.25), rgba(255,255,255,0) 60%), linear-gradient(135deg, #0A84FF 0%, #0055cc 100%)",
            display: "grid", placeItems: "center", flexShrink: 0,
            boxShadow: "0 2px 8px rgba(10,132,255,0.35), inset 0 1px 1px rgba(255,255,255,0.3)",
          }}>
            <Wallet size={14} color="#fff" />
          </div>
          <span style={{ fontWeight: 700, fontSize: 15, letterSpacing: -0.5, color: "#e5e7eb" }}>Household</span>
          <span style={{ fontSize: 10, color: "#6b7280", marginLeft: 4, letterSpacing: 0 }}>{APP_VERSION}</span>
        </div>
        <SaveIndicator saving={saving} dirty={dirty} savedAt={savedAt} saveError={saveError} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
        <IconButton onClick={onToggleHide} title={hideValues ? "Show values" : "Hide values"}>
          {hideValues ? <EyeOff size={16} /> : <Eye size={16} />}
        </IconButton>
        {!F.D3 && <IconButton onClick={onLogout} title="Log out"><LogOut size={16} /></IconButton>}
      </div>
    </header>
  );
}

function IconButton({ children, ...props }) {
  return (
    <button
      {...props}
      style={{
        minHeight:F.D3?44:undefined,minWidth:F.D3?44:undefined,
        background: "transparent",
        border: "none",
        color: "#cbd5e1",
        padding: 6,
        borderRadius: 8,
        cursor: "pointer",
        display: "grid",
        placeItems: "center",
      }}
    >
      {children}
    </button>
  );
}

const TABS = [
  { id: "home", label: "Home", Icon: Home },
  { id: "analyze", label: "Trends", Icon: TrendingUp },
  { id: "transactions", label: "Txns", Icon: List },
  { id: "import", label: "Import", Icon: Upload },
  { id: "settings", label: "Settings", Icon: Settings },
];

// `settingsBadge`: count of newly-synced, unconfigured SimpleFin accounts
// (v1.59.0) — shown as a small red dot on the Settings tab icon so it's
// noticed without opening the tab. 0/undefined renders nothing.
function TabBar({ tab, setTab, wide, settingsBadge }) {
  return (
    <nav style={{ ...S.tabBar, maxWidth: wide ? 1180 : 560 }}>
      {TABS.map(({ id, label, Icon }) => {
        const active = tab === id;
        const showDot = id === "settings" && settingsBadge > 0;
        return (
          <button
            key={id}
            onClick={() => setTab(id)}
            aria-label={showDot ? `${label} (${settingsBadge} new)` : label}
            title={label}
            style={{ ...S.tabBtn, color: active ? "#0A84FF" : "#8b94a3", position: "relative" }}
          >
            <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", padding: "3px 14px" }}>
              {active && (
                <div style={{
                  position: "absolute", inset: 0, background: "rgba(10,132,255,0.14)",
                  borderRadius: 9, pointerEvents: "none",
                }} />
              )}
              <Icon size={20} />
              {showDot ? <span style={S.tabBadgeDot} /> : null}
            </div>
            <span style={{ fontSize: 10, marginTop: 2, fontWeight: active ? 600 : 500 }}>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}

// ===========================================================================
// Totals helper
// ===========================================================================

// Thin wrapper binding the pure core (src/ledger.js) to the live runtime
// income-categories list.
function computeTotals(rows) {
  return computeTotalsCore(rows, INCOME_CATEGORIES);
}

// ===========================================================================
// Period filter (month / year)
// ===========================================================================

const MONTHS = [
  { v: "01", l: "Jan" },
  { v: "02", l: "Feb" },
  { v: "03", l: "Mar" },
  { v: "04", l: "Apr" },
  { v: "05", l: "May" },
  { v: "06", l: "Jun" },
  { v: "07", l: "Jul" },
  { v: "08", l: "Aug" },
  { v: "09", l: "Sep" },
  { v: "10", l: "Oct" },
  { v: "11", l: "Nov" },
  { v: "12", l: "Dec" },
];

// availableYears / matchPeriod now live in src/ledger.js (imported above).

function periodLabel(year, month) {
  const m = MONTHS.find((x) => x.v === month);
  if (year === "All" && month === "All") return "All Time";
  if (year === "All") return m ? m.l : "All Time";
  if (month === "All") return year;
  return m ? `${m.l} ${year}` : year;
}

// Single-select chip that IS the trigger for a native <input type="month">,
// stacked transparently on top of the chip. Clicking the chip opens the
// platform's own month/year picker directly — no custom popover/dropdown
// layer in between. `years` is accepted for API compatibility but unused
// (the native picker has no notion of a bounded year list). A small "reset"
// button next to the chip snaps the filter back to the current month/year.
// iOS (incl. iPadOS, which reports as "Mac" with touch support) doesn't
// support <input type="month"> natively — it falls back to a plain text
// field with no picker UI, and showPicker() doesn't help there either. We
// detect iOS once and render two native <select> (Month/Year) instead.
const isIOSDevice = (() => {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  // iPadOS 13+ identifies as "MacIntel" but has touch support.
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
})();

// iOS-style wheel picker column: a vertically scrolling list with
// scroll-snap where the centered item is the "selected" value. Options is
// [{v, l}, ...]. Padding rows above/below let the first/last real option
// reach the centered slot. Mobile/iOS only (see SinglePeriodFilter) —
// desktop keeps the native <input type="month"> untouched, since a prior
// attempt at using this same pattern for both (v1.24.1) was reverted
// (v1.25.0) for not working well with mouse/scroll on desktop.
const WHEEL_ITEM_H = 34;
const WHEEL_VISIBLE = 5; // odd, so there's a single centered row
const WHEEL_PAD = Math.floor(WHEEL_VISIBLE / 2);

function WheelColumn({ options, value, onChange }) {
  const ref = useRef(null);
  const settleTimer = useRef(null);
  const idx = Math.max(0, options.findIndex((o) => o.v === value));

  // Keep the scroll position in sync when the selected value changes from
  // outside this column (e.g. popover just opened, or "reset to today").
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTop = idx * WHEEL_ITEM_H;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, options.length]);

  const handleScroll = () => {
    const el = ref.current;
    if (!el) return;
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      const i = Math.round(el.scrollTop / WHEEL_ITEM_H);
      const clamped = Math.min(Math.max(i, 0), options.length - 1);
      el.scrollTo({ top: clamped * WHEEL_ITEM_H, behavior: "smooth" });
      const opt = options[clamped];
      if (opt && opt.v !== value) onChange(opt.v);
    }, 120);
  };

  const handleClick = (i) => {
    const el = ref.current;
    if (!el) return;
    el.scrollTo({ top: i * WHEEL_ITEM_H, behavior: "smooth" });
  };

  return (
    <div ref={ref} onScroll={handleScroll} style={S.wheelCol}>
      <div style={{ height: WHEEL_PAD * WHEEL_ITEM_H }} />
      {options.map((o, i) => {
        const dist = Math.abs(i - idx);
        return (
          <div key={o.v} onClick={() => handleClick(i)} style={S.wheelItem(dist)}>
            {o.l}
          </div>
        );
      })}
      <div style={{ height: WHEEL_PAD * WHEEL_ITEM_H }} />
    </div>
  );
}

function SinglePeriodFilter({ year, month, setYear, setMonth, years, minMonth, maxMonth }) {
  const inputRef = useRef(null);
  const anchorRef = useRef(null);
  const [wheelOpen, setWheelOpen] = useState(false);
  const inputValue = `${year}-${month}`;
  const todayMonth = todayISO().slice(0, 7);
  const isCurrent = inputValue === todayMonth;

  const handleInputChange = (e) => {
    const v = e.target.value; // "YYYY-MM"
    if (!v) return;
    const [y, m] = v.split("-");
    setYear(y);
    setMonth(m);
  };

  const openPicker = () => {
    const el = inputRef.current;
    if (!el) return;
    if (typeof el.showPicker === "function") {
      try {
        el.showPicker();
        return;
      } catch {
        // fall through to focus() below
      }
    }
    el.focus();
  };

  const resetToToday = () => {
    setYear(todayMonth.slice(0, 4));
    setMonth(todayMonth.slice(5, 7));
  };

  const yearOptions = useMemo(() => {
    const minY = parseInt((minMonth || inputValue).slice(0, 4), 10);
    const maxY = parseInt((maxMonth || inputValue).slice(0, 4), 10);
    const out = [];
    for (let y = maxY; y >= minY; y--) out.push(String(y));
    return out;
  }, [minMonth, maxMonth, inputValue]);

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      {isIOSDevice ? (
        <div ref={anchorRef} style={{ position: "relative" }}>
          <button onClick={() => setWheelOpen((o) => !o)} style={S.chipBtn(true)} title="Filter by period">
            <span>{periodLabel(year, month)}</span>
            <span style={{ fontSize: 9, opacity: 0.7 }}>▼</span>
          </button>
          <Popover
            open={wheelOpen}
            setOpen={setWheelOpen}
            anchorRef={anchorRef}
            style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 160 }}
          >
            <div style={{ position: "relative" }}>
              {/* Center-row highlight band, purely decorative (non-interactive). */}
              <div
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: WHEEL_PAD * WHEEL_ITEM_H,
                  height: WHEEL_ITEM_H,
                  borderTop: "1px solid rgba(255,255,255,0.15)",
                  borderBottom: "1px solid rgba(255,255,255,0.15)",
                  pointerEvents: "none",
                }}
              />
              <div style={{ display: "flex", gap: 4 }}>
                <WheelColumn options={MONTHS} value={month} onChange={setMonth} />
                <WheelColumn
                  options={yearOptions.map((y) => ({ v: y, l: y }))}
                  value={year}
                  onChange={setYear}
                />
              </div>
            </div>
          </Popover>
        </div>
      ) : (
        <div style={{ position: "relative" }}>
          <button onClick={openPicker} style={S.chipBtn(true)} title="Filter by period">
            <span>{periodLabel(year, month)}</span>
            <span style={{ fontSize: 9, opacity: 0.7 }}>▼</span>
          </button>
          <input
            ref={inputRef}
            type="month"
            value={inputValue}
            onChange={handleInputChange}
            min={minMonth}
            max={maxMonth}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              opacity: 0,
              border: 0,
              padding: 0,
              cursor: "pointer",
              pointerEvents: "none",
              colorScheme: "dark",
            }}
          />
        </div>
      )}
      {!isCurrent && (
        <button onClick={resetToToday} style={{ ...S.deleteBtn, width: 26, height: 26, padding: 0 }} title="Reset to current month">
          ⟲
        </button>
      )}
    </div>
  );
}

// Single-select category chip + Popover for the Dashboard (radio semantics —
// picking an option selects it and closes the popover). Mirrors
// SinglePeriodFilter's pattern; `value` is "All" or a single category string.
function SingleCategoryFilter({ value, options, setValue, isWide }) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef(null);
  const active = value !== "All";
  const pick = (v) => {
    setValue(v);
    setOpen(false);
  };

  if (isWide) {
    // Desktop: native <select> styled to match the chip look (S.chipBtn),
    // with a custom arrow overlay (pointerEvents: none so it doesn't block clicks).
    return (
      <div style={{ position: "relative", display: "inline-flex" }}>
        <select
          value={value}
          onChange={(e) => setValue(e.target.value)}
          title="Filter by category"
          style={S.chipSelect(active)}
        >
          <option value="All">All categories</option>
          {options.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
        <span style={S.chipSelectArrow}>▼</span>
      </div>
    );
  }

  return (
    <div ref={anchorRef} style={{ position: "relative" }}>
      <button onClick={() => setOpen((o) => !o)} style={S.chipBtn(active)} title="Filter by category">
        <span>{active ? value : "All categories"}</span>
        <span style={{ fontSize: 9, opacity: 0.7 }}>▼</span>
      </button>
      <Popover open={open} setOpen={setOpen} anchorRef={anchorRef}>
        <button onClick={() => pick("All")} style={S.popItem(!active)}>
          <span style={{ display: "inline-block", width: 14 }}>{!active ? "✓" : ""}</span>
          All categories
        </button>
        {options.map((o) => (
          <button key={o} onClick={() => pick(o)} style={S.popItem(value === o)}>
            <span style={{ display: "inline-block", width: 14 }}>{value === o ? "✓" : ""}</span>
            {o}
          </button>
        ))}
      </Popover>
    </div>
  );
}

// ===========================================================================
// Dashboard
// ===========================================================================

function Dashboard({ transactions, money, hideValues, isWide, budgets, config, accountMap, sfBalances, refreshSfBalances, onGoToSettings }) {
  const {open,go}=React.useContext(Navigation);
  // Default the period to the current month.
  const [year, setYear] = useState(() => todayISO().slice(0, 4));
  const [month, setMonth] = useState(() => todayISO().slice(5, 7));
  const [catFilter, setCatFilter] = useState("All");

  const years = useMemo(() => availableYears(transactions), [transactions]);
  // Bound the native month picker to the range of months with actual data.
  const monthRange = useMemo(() => {
    let min = null;
    let max = null;
    for (const t of transactions) {
      const ym = (t.date || "").slice(0, 7);
      if (!ym) continue;
      if (!min || ym < min) min = ym;
      if (!max || ym > max) max = ym;
    }
    return { min, max };
  }, [transactions]);
  // No-cents money for the tight 3-up stat card row.
  const moneyShort = (n) => (hideValues ? "•••••" : usd0.format(n || 0));

  const availableCats = useMemo(() => {
    const cats = new Set();
    for (const t of transactions) {
      if (!isTransfer(t.category) && !isIncome(t.category)) cats.add(t.category);
    }
    return [...cats].sort();
  }, [transactions]);

  const periodTxns = useMemo(
    () => transactions.filter((t) =>
      matchPeriod(t.date, year, month) &&
      (catFilter === "All" || t.category === catFilter)
    ),
    [transactions, year, month, catFilter]
  );
  const period = useMemo(() => computeTotals(periodTxns), [periodTxns]);

  const periodNetColor = period.net >= 0 ? "#34d399" : "#f87171";
  const label = periodLabel(year, month);

  // ---- Category breakdown for the selected period -------------------------
  // Determine same-day cutoff: if selected month == current month, use today;
  // otherwise use the last day of the selected month (full month).
  const cutoffDay = useMemo(() => {
    const today = todayISO();
    const currentYear = today.slice(0, 4);
    const currentMonth = today.slice(5, 7);
    const isCurrentMonth = year !== "All" && month !== "All" && year === currentYear && month === currentMonth;
    if (isCurrentMonth) {
      return today.slice(8, 10); // DD of today
    }
    if (year !== "All" && month !== "All") {
      // last day of selected month
      const lastDay = new Date(Number(year), Number(month), 0).getDate();
      return String(lastDay).padStart(2, "0");
    }
    return null; // "All" period — no cutoff
  }, [year, month]);

  // M/M and Y/Y totals for the hero card, limited to the same day-of-month
  // cutoff (MTD) as the selected period — same pattern as catChanges/sumCat.
  const heroComparisons = useMemo(() => {
    if (year === "All" || month === "All") return null;
    const prevMonthYear = month === "01" ? String(Number(year) - 1) : year;
    const prevMonthVal = month === "01" ? "12" : String(Number(month) - 1).padStart(2, "0");
    const prevYear = String(Number(year) - 1);
    const mmTxns = transactions.filter((t) => matchPeriod(t.date, prevMonthYear, prevMonthVal) && (catFilter === "All" || t.category === catFilter) && (cutoffDay === null || (t.date || "").slice(8, 10) <= cutoffDay));
    const yyTxns = transactions.filter((t) => matchPeriod(t.date, prevYear, month) && (catFilter === "All" || t.category === catFilter) && (cutoffDay === null || (t.date || "").slice(8, 10) <= cutoffDay));
    const mm = computeTotals(mmTxns);
    const yy = computeTotals(yyTxns);
    const pct = (cur, base) => base === 0 ? null : ((cur - base) / Math.abs(base)) * 100;
    // Expenses are negative — compare magnitudes so +% means more spending.
    const pctExp = (cur, base) => base === 0 ? null : ((-cur - (-base)) / Math.abs(base)) * 100;
    return {
      mm, yy,
      // No transactions at all in the same period last year → the whole "LY"
      // row is noise ($0 / —) and gets dropped from the hero (v1.75.0).
      hasYY: yy.income !== 0 || yy.expenses !== 0,
      mmPctExp: pctExp(period.expenses, mm.expenses),
      yyPctExp: pctExp(period.expenses, yy.expenses),
      mmPctInc: pct(period.income, mm.income),
      yyPctInc: pct(period.income, yy.income),
      mmPctNet: pct(period.net, mm.net),
      yyPctNet: pct(period.net, yy.net),
    };
  }, [transactions, year, month, period, catFilter, cutoffDay]);

  // "day 7 of 30" note in the hero's top-right corner — only meaningful while
  // the selected month is still running (the current one); a past month is
  // complete, so the progress marker would be noise.
  const monthProgress = useMemo(() => {
    const today = todayISO();
    if (year === "All" || month === "All") return null;
    if (year !== today.slice(0, 4) || month !== today.slice(5, 7)) return null;
    const daysInMonth = new Date(Number(year), Number(month), 0).getDate();
    return `day ${Number(today.slice(8, 10))} of ${daysInMonth}`;
  }, [year, month]);

  // Expenses by category for the selected period (up to cutoff day).
  const catExpenses = useMemo(() => {
    const map = new Map();
    for (const t of periodTxns) {
      if (isTransfer(t.category) || isIncome(t.category)) continue;
      // Apply same-day cutoff when relevant.
      if (cutoffDay !== null) {
        const day = (t.date || "").slice(8, 10);
        if (day > cutoffDay) continue;
      }
      const amt = Number(t.amount) || 0;
      map.set(t.category, (map.get(t.category) || 0) + amt);
    }
    // Net signed sum; skip zero; sort ascending (most negative first).
    return [...map.entries()]
      .filter(([, v]) => v !== 0)
      .sort((a, b) => a[1] - b[1]);
  }, [periodTxns, cutoffDay]);

  // Compute M/M and Y/Y pct change for each expense category.
  // base: month prior (M/M) or same month last year (Y/Y), limited to same day.
  const catChanges = useMemo(() => {
    if (year === "All" || month === "All" || cutoffDay === null) return {};

    const prevMonthYear = month === "01" ? String(Number(year) - 1) : year;
    const prevMonthVal = month === "01" ? "12" : String(Number(month) - 1).padStart(2, "0");
    const prevYear = String(Number(year) - 1);

    // Build lookup: category → sum for a given YYYY-MM window up to cutoffDay.
    const sumCat = (targetYear, targetMonth) => {
      const map = new Map();
      for (const t of transactions) {
        if (isTransfer(t.category) || isIncome(t.category)) continue;
        if (catFilter !== "All" && t.category !== catFilter) continue;
        const d = t.date || "";
        if (d.slice(0, 4) !== targetYear || d.slice(5, 7) !== targetMonth) continue;
        const day = d.slice(8, 10);
        if (day > cutoffDay) continue;
        const amt = Number(t.amount) || 0;
        map.set(t.category, (map.get(t.category) || 0) + amt);
      }
      return map;
    };

    // Average of last 12 full months (excluding current month) per category.
    const avg12mMap = (() => {
      // Build list of the 12 YYYY-MM keys prior to the current month.
      const months12 = [];
      let y = Number(year), m = Number(month);
      for (let i = 0; i < 12; i++) {
        m -= 1;
        if (m === 0) { m = 12; y -= 1; }
        months12.push(`${y}-${String(m).padStart(2, "0")}`);
      }
      const sums = new Map();
      const counts = new Map();
      for (const t of transactions) {
        if (isTransfer(t.category) || isIncome(t.category)) continue;
        if (catFilter !== "All" && t.category !== catFilter) continue;
        const d = (t.date || "").slice(0, 7);
        if (!months12.includes(d)) continue;
        const amt = Number(t.amount) || 0;
        sums.set(t.category, (sums.get(t.category) || 0) + amt);
        counts.set(t.category, (counts.get(t.category) || new Set()).add(d));
      }
      const avg = new Map();
      for (const [cat, total] of sums) {
        avg.set(cat, total / counts.get(cat).size);
      }
      return avg;
    })();

    const mmMap = sumCat(prevMonthYear, prevMonthVal);
    const yyMap = sumCat(prevYear, month);

    const result = {};
    for (const [cat, current] of catExpenses) {
      const mmBase = mmMap.get(cat) || 0;
      const yyBase = yyMap.get(cat) || 0;
      result[cat] = {
        mm: mmBase >= 0 ? null : ((-current - (-mmBase)) / (-mmBase)) * 100,
        yy: yyBase >= 0 ? null : ((-current - (-yyBase)) / (-yyBase)) * 100,
        avg12m: avg12mMap.get(cat) ?? null,
      };
    }
    return result;
  }, [catExpenses, transactions, year, month, cutoffDay, catFilter]);

  // Daily pace for Dashboard: driven by the selected month vs the one before.
  const [paceView, setPaceView] = useState("expense");
  // "by Category" presentation: ranked list (default) or treemap.
  const [catView, setCatView] = useState("list");
  const dashboardPaceData = useMemo(() => {
    if (year === "All" || month === "All") return null;
    const curMonthKey = `${year}-${month}`;
    const today = todayISO();
    const todayMonth = today.slice(0, 7);
    const todayDay = parseInt(today.slice(8, 10), 10);
    const cy = Number(year);
    const cm = Number(month);
    const prevDate = new Date(cy, cm - 2, 1);
    const prevMonthKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}`;
    const buildByDay = (monthKey) => {
      const byDay = new Map();
      for (const t of transactions) {
        if (isTransfer(t.category)) continue;
        if (paceView === "income") {
          if (!isIncome(t.category)) continue;
        } else {
          if (isIncome(t.category)) continue;
        }
        if (catFilter !== "All" && t.category !== catFilter) continue;
        if (!t.date || !t.date.startsWith(monthKey)) continue;
        const day = parseInt(t.date.slice(8, 10), 10);
        const signed = Number(t.amount) || 0;
        byDay.set(day, (byDay.get(day) || 0) + (paceView === "income" ? signed : -signed));
      }
      return byDay;
    };
    const curByDay = buildByDay(curMonthKey);
    const prevByDay = buildByDay(prevMonthKey);
    const daysInPrev = new Date(prevDate.getFullYear(), prevDate.getMonth() + 1, 0).getDate();
    const daysInCur = new Date(cy, cm, 0).getDate();
    const curMaxDay = curMonthKey === todayMonth ? todayDay : daysInCur;
    const maxDay = Math.max(daysInPrev, daysInCur);
    const data = [];
    let curRunning = 0;
    let prevRunning = 0;
    for (let d = 1; d <= maxDay; d++) {
      if (d <= curMaxDay) curRunning += curByDay.get(d) || 0;
      if (d <= daysInPrev) prevRunning += prevByDay.get(d) || 0;
      data.push({
        day: d,
        current: d <= curMaxDay ? curRunning : null,
        previous: d <= daysInPrev ? prevRunning : null,
      });
    }
    // Month name only ("Sep") — the "/26" suffix repeated on both legend
    // entries was noise, since the two series are always adjacent months.
    const monthLabel = (key) => {
      const [y, m] = key.split("-").map(Number);
      return new Date(y, m - 1, 1).toLocaleString("default", { month: "short" });
    };
    const isCurrentMonth = curMonthKey === todayMonth;
    return {
      data,
      curLabel: monthLabel(curMonthKey),
      prevLabel: monthLabel(prevMonthKey),
      todayDay: isCurrentMonth ? todayDay : null,
    };
  }, [transactions, year, month, catFilter, paceView]);

  const fmtK = (v) => {
    if (hideValues) return "";
    const abs = Math.abs(Number(v) || 0);
    if (abs < 1000) return `$${Math.round(abs)}`;
    return `$${(abs / 1000).toFixed(1)}K`;
  };

  if(F.D4 && !transactions.length)return <div style={S.col}>
    <h2>Start your household ledger</h2>
    <div style={S.reviewNote}>Sync connected accounts or choose a CSV. Review each entry before saving.</div>
    <button style={S.primaryBtn} onClick={()=>go("import")}>Import transactions</button>
    <button style={S.secondaryBtn} onClick={onGoToSettings}>Connected accounts</button>
  </div>;
  const drill=cat=>open(cat+" · "+label,periodTxns.filter(t=>t.category===cat &&
    !isTransfer(cat) && !isIncome(cat) && (cutoffDay===null||t.date.slice(8,10)<=cutoffDay)));
  return (
    <div style={S.col}>
      {/* Hero balance card — shows the SELECTED period */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-start", flexWrap: "wrap", gap: 8 }}>
        <SinglePeriodFilter year={year} month={month} setYear={setYear} setMonth={setMonth} years={years} minMonth={monthRange.min} maxMonth={monthRange.max} />
        <SingleCategoryFilter value={catFilter} options={availableCats} setValue={setCatFilter} isWide={isWide} />
      </div>

      {F.D4 && !periodTxns.length && <div style={S.reviewNote}>No entries in this period.
        <button style={S.reviewLink} onClick={()=>{setYear("All");setMonth("All");setCatFilter("All");}}>Clear filters</button>
      </div>}
      <div style={{
        background: "linear-gradient(135deg, rgba(255,255,255,0.07), rgba(255,255,255,0) 45%), linear-gradient(145deg, rgba(22,26,32,0.7) 0%, rgba(27,34,54,0.7) 100%)",
        border: "1px solid rgba(255,255,255,0.08)",
        borderRadius: 20,
        padding: "22px 20px 20px",
        position: "relative",
        overflow: "hidden",
        backdropFilter: "blur(16px) saturate(160%)",
        WebkitBackdropFilter: "blur(16px) saturate(160%)",
        boxShadow: "0 4px 24px rgba(0,0,0,0.4), inset 0 1px 1px rgba(255,255,255,0.08)",
      }}>
        <div style={{
          position: "absolute", top: -40, right: -40, width: 120, height: 120,
          background: period.net >= 0 ? "rgba(52,211,153,0.13)" : "rgba(248,113,113,0.13)",
          borderRadius: "50%", filter: "blur(28px)", pointerEvents: "none",
        }} />
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
          <div style={{ fontSize: 10, color: "#8b94a3", fontWeight: 600, letterSpacing: 0.8, textTransform: "uppercase" }}>
            {F.D4?"Net cash flow · ":""}{label}
          </div>
          {monthProgress && (
            <div style={{ fontSize: 11, color: "#636366", whiteSpace: "nowrap" }}>{monthProgress}</div>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 20, marginBottom: 20 }}>
          <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: -1.5, color: periodNetColor, lineHeight: 1.1 }}>
            {moneyShort(period.net)}
          </div>
          {heroComparisons && (
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              {[["LM", heroComparisons.mm.net, heroComparisons.mmPctNet], ...(heroComparisons.hasYY ? [["LY", heroComparisons.yy.net, heroComparisons.yyPctNet]] : [])].map(([tag, refVal, p]) => {
                const fmtPct = (v) => v == null ? null : `${v > 0 ? "+" : ""}${v.toFixed(0)}%`;
                const pctColor = (v) => v == null ? "#6b7280" : v > 0 ? "#34d399" : "#f87171";
                return (
                  <div key={tag} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                    <span style={{ fontSize: 9, color: "#6b7280", fontWeight: 600, minWidth: 14 }}>{tag}</span>
                    <span style={{ fontSize: 10, color: "#6b7280" }}>{hideValues ? "•••••" : usd0.format(refVal || 0)}</span>
                    {fmtPct(p) && <span style={{ fontSize: 10, fontWeight: 700, color: pctColor(p) }}>{hideValues ? "•••" : fmtPct(p)}</span>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div style={{ display: "flex", borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: 16 }}>
          {[
            { lbl: "Income", val: period.income, color: "#34d399", mmVal: heroComparisons?.mm.income, yyVal: heroComparisons?.yy.income, mmPct: heroComparisons?.mmPctInc, yyPct: heroComparisons?.yyPctInc, incomeField: true },
            { lbl: "Expenses", val: period.expenses, color: "#f87171", mmVal: heroComparisons?.mm.expenses, yyVal: heroComparisons?.yy.expenses, mmPct: heroComparisons?.mmPctExp, yyPct: heroComparisons?.yyPctExp, incomeField: false },
          ].map(({ lbl, val, color, mmVal, yyVal, mmPct, yyPct, incomeField }, i) => {
            const fmtPct = (p) => p == null ? null : `${p > 0 ? "+" : ""}${p.toFixed(0)}%`;
            // For expenses: higher = worse (red); for income: higher = better (green)
            const pctColor = (p) => p == null ? "#6b7280" : (p > 0) === incomeField ? "#34d399" : "#f87171";
            return (
              <React.Fragment key={lbl}>
                {i === 1 && <div style={{ width: 1, background: "rgba(255,255,255,0.06)", margin: "0 16px" }} />}
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 10, color: "#8b94a3", fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.5 }}>{lbl}</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color, marginTop: 3 }}>{moneyShort(val)}</div>
                  {heroComparisons && (
                    <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 2 }}>
                      {[["LM", mmVal, mmPct], ...(heroComparisons.hasYY ? [["LY", yyVal, yyPct]] : [])].map(([tag, refVal, p]) => (
                        <div key={tag} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                          <span style={{ fontSize: 9, color: "#6b7280", fontWeight: 600, minWidth: 14 }}>{tag}</span>
                          <span style={{ fontSize: 10, color: "#6b7280" }}>{hideValues ? "•••••" : usd0.format(refVal || 0)}</span>
                          {fmtPct(p) && <span style={{ fontSize: 10, fontWeight: 700, color: pctColor(p) }}>{hideValues ? "•••" : fmtPct(p)}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {F.F4 && year!=="All" && month!=="All" && <MonthReview {...{S,month:year+"-"+month,transactions,budgets,config,open,go,hideValues}}
        headers={buildAuthHeaders} isExpense={t=>!isIncome(t.category)&&!isTransfer(t.category)}/>}
      <div style={F.D4 && isWide && Object.keys(budgets).length && year!=="All" && month!=="All" ? S.columns : S.col}>
      <div style={{...S.col,minWidth:0}}><DailyPaceCard paceData={dashboardPaceData} hideValues={hideValues} fmtK={fmtK} paceView={paceView} setPaceView={setPaceView} /></div>
      <div style={S.col}>
      {/* Budgets — bullet bars for the selected month (set in Settings) */}
      {year !== "All" && month !== "All" && (
        <BudgetsCard drill={drill}
          budgets={budgets}
          catExpenses={catExpenses}
          cutoffDay={cutoffDay}
          year={year}
          month={month}
          money={money}
          hideValues={hideValues}
        />
      )}
      </div></div>

      {/* Category breakdown for the selected period */}
      {year !== "All" && month !== "All" && (
        <>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <h3 style={S.sectionTitle}>By Category</h3>
            <div style={S.segmented}>
              <button onClick={() => setCatView("list")} style={S.segmentedBtn(catView === "list")}>
                List
              </button>
              <button onClick={() => setCatView("map")} style={S.segmentedBtn(catView === "map")}>
                Map
              </button>
            </div>
          </div>
          {catExpenses.length === 0 ? (
            <Empty>No expenses in this period.</Empty>
          ) : catView === "map" ? (
            <CategoryTreemapCard catExpenses={catExpenses} hideValues={hideValues} />
          ) : (
            <div style={{ ...S.card, padding: "8px 0" }}>
              {catExpenses.map(([cat, total], idx) => {
                const changes = catChanges[cat] || { mm: null, yy: null };
                return (
                  <div key={cat} style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    padding: "10px 16px",
                    borderBottom: idx < catExpenses.length - 1 ? "1px solid #1a1f26" : "none",
                  }}>
                    {/* Category avatar */}
                    <CategoryAvatar cat={cat} size={34} />
                    {/* Name + variation pills, on one line (v1.75.0) */}
                    <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 15, color: "#e5e7eb", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {F.F3?<button style={{...S.reviewLink,padding:0}} onClick={()=>drill(cat)}>{cat} ›</button>:cat}
                      </span>
                      {/* Both pills are always mounted, labelled, so it's
                          unambiguous which is which. When there's no base to
                          compare against (e.g. category had $0 last month or
                          didn't exist a year ago), `changes.mm`/`.yy` is null
                          and ChangeBadge renders "<label> —" in muted gray
                          instead of a misleading 0% or a missing badge. */}
                      <ChangeBadge label="M/M" pct={changes.mm} hideValues={hideValues} />
                      <ChangeBadge label="Y/Y" pct={changes.yy} hideValues={hideValues} />
                      <AnomalyBadge total={total} avg12m={changes.avg12m} hideValues={hideValues} />
                    </div>
                    {/* Amount + reference totals */}
                    <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ fontWeight: 700, fontSize: 15, color: total < 0 ? "#f87171" : "#34d399" }}>
                        {moneyShort(total)}
                      </div>
                      {changes.avg12m != null && (
                        <div style={{ fontSize: 11, color: "#636366", marginTop: 2, textAlign: "right" }}>
                          avg {moneyShort(Math.abs(changes.avg12m))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <AccountBalancesCard money={money} hideValues={hideValues} accountTypeOverrides={config?.accountTypeOverrides} accountMap={accountMap} sfBalances={sfBalances} refreshSfBalances={refreshSfBalances} onGoToSettings={onGoToSettings} />


    </div>
  );
}

// Home tab: current balance per SimpleFin-linked account, grouped into
// "Credit Cards" / "Checking & Savings" / "Other" using `accountTypeOverrides`
// (from /api/config, set in Settings → "SimpleFin accounts"). Reads the
// shared `sfBalances`/`refreshSfBalances` from `useSfBalances` (App level,
// v1.59.0) instead of fetching on its own mount (v1.69.0) — this component
// unmounts/remounts on every tab switch, and its old standalone fetch was
// re-hitting GET /api/simplefin-sync every time the user came back to Home.
// The manual refresh button bypasses the 5-min sessionStorage cache
// (loadSfBalances/readSfBalancesCache above) with `{ force: true }`.
function AccountBalancesCard({ money, hideValues, accountTypeOverrides, accountMap, sfBalances, refreshSfBalances, onGoToSettings }) {
  const state = sfBalances;
  const [view, setView] = useState("credit"); // "credit" | "accounts"
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshSfBalances({ force: true });
    } finally {
      setRefreshing(false);
    }
  }, [refreshSfBalances]);

  const { credit, checking, other } = useMemo(() => {
    const overrides = accountTypeOverrides || {};
    const credit = [];
    const checking = [];
    const other = [];
    for (const acc of state.accountBalances) {
      // Ignored accounts (Settings → "SimpleFin accounts") are additive-only
      // in the API response (lib/simplefin.js, v1.59.0) — filter them out
      // here explicitly, or an ignored account would reappear in the Home
      // balance list it was removed from before that change.
      if (acc.ignored) continue;
      const type = overrides[acc.accountUrn]; // "checking" | "savings" | "credit" | "other" | "depository" (legacy) | undefined
      if (type === "credit") credit.push(acc);
      else if (type === "other") other.push(acc);
      else checking.push(acc); // "checking" | "savings" | "depository" (legacy alias) | unset all bucket here
    }
    const byName = (a, b) => (a.name || "").localeCompare(b.name || "");
    credit.sort(byName);
    checking.sort(byName);
    other.sort(byName);
    return { credit, checking, other };
  }, [state.accountBalances, accountTypeOverrides]);

  // Two different SimpleFin accounts (distinct accountUrn) can be mapped to
  // the same app-facing label in Settings (e.g. two physical cards on one
  // account both renamed "Chase Reserve"). Collapse those into a single
  // summed row here rather than showing duplicate lines with the same name.
  const groupByLabel = (accounts) => {
    const order = [];
    const byLabel = new Map();
    for (const acc of accounts) {
      const label = accountMap?.[acc.accountUrn] || (acc.orgName ? `${acc.orgName} — ${acc.name}` : acc.name);
      const existing = byLabel.get(label);
      if (existing) {
        existing.balance = existing.balance == null && acc.balance == null
          ? null
          : (existing.balance || 0) + (acc.balance || 0);
      } else {
        const entry = { key: acc.accountUrn, label, balance: acc.balance };
        byLabel.set(label, entry);
        order.push(entry);
      }
    }
    // Sort by the consolidated label (post-grouping), not by the original
    // account name/order — accountMap overrides or orgName concatenation can
    // make the label differ from the name used for the earlier bucket sort.
    order.sort((a, b) => (a.label || "").localeCompare(b.label || ""));
    return order;
  };

  const renderGroup = (title, accounts, { hideZero } = {}) => {
    const allRows = groupByLabel(accounts);
    // Section total: sum of every consolidated row in this group (post label
    // grouping, so a merged "Chase Reserve" row is counted once, not twice).
    // Rows with a null balance (fetch failure for that account) are treated
    // as 0 for the total rather than making the whole total null, since most
    // rows in a group are typically resolvable. Computed from allRows (not
    // the display-filtered list) so hiding $0 credit cards can never change
    // the total — though a $0 row wouldn't affect it anyway.
    const total = allRows.reduce((sum, row) => sum + (row.balance || 0), 0);
    // $0-balance credit cards are hidden from the row list (still counted in
    // the total above, where they're a no-op). Accounts with an unknown
    // balance (null — fetch failed) are never hidden, only a known $0.
    const rows = hideZero ? allRows.filter((row) => row.balance !== 0) : allRows;
    return (
      <div key={title}>
        <div style={{ ...S.card, padding: "8px 0" }}>
          {rows.map((row, idx) => (
            <div
              key={row.key}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                padding: "10px 16px",
                borderBottom: idx < rows.length - 1 ? "1px solid #1a1f26" : "none",
              }}
            >
              <div style={{ fontSize: 14, color: "#e5e7eb", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {row.label}
              </div>
              <div style={{ fontWeight: 700, fontSize: 14, color: row.balance == null ? "#8b94a3" : (row.balance < 0 ? "#f87171" : "#34d399"), whiteSpace: "nowrap" }}>
                {row.balance == null ? "—" : money(row.balance)}
              </div>
            </div>
          ))}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              padding: "10px 16px",
              marginTop: 2,
              borderTop: "1px solid #2a313c",
            }}
          >
            <div style={{ fontSize: 13, color: "#8b94a3", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4 }}>
              Total
            </div>
            <div style={{ fontWeight: 800, fontSize: 15, color: total < 0 ? "#f87171" : "#34d399", whiteSpace: "nowrap" }}>
              {money(total)}
            </div>
          </div>
        </div>
      </div>
    );
  };

  // Nothing linked yet: a refresh button and a Credit Cards / Accounts
  // switch over an empty list are dead controls — show the setup pointer
  // only (v1.75.0). Still gated on a settled fetch so the card doesn't
  // flash "not set up" while the first request is in flight.
  const notLinked =
    (state.status === "ready" && state.accountBalances.length === 0) ||
    (state.status === "error" && state.notConfigured);

  if (notLinked) {
    return (
      <div style={S.col}>
        <h3 style={{ ...S.sectionTitle, marginBottom: 0 }}>Account Balances</h3>
        <div style={{ ...S.card, padding: "18px 16px", textAlign: "center" }}>
          <div style={{ fontSize: 14, color: "#8b94a3" }}>No SimpleFin accounts yet.</div>
          {onGoToSettings && (
            <button
              onClick={onGoToSettings}
              style={{ ...S.linkBtn, fontSize: 13, marginTop: 8, minHeight: 44, padding: "0 8px" }}
            >
              Set up in Settings
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={S.col}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <h3 style={{ ...S.sectionTitle, marginBottom: 0 }}>Account Balances</h3>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            title="Refresh account balances"
            aria-label="Refresh account balances"
            style={{ ...S.iconBtnSmall, cursor: refreshing ? "not-allowed" : "pointer", opacity: refreshing ? 0.5 : 1 }}
          >
            <RefreshCw size={15} />
          </button>
          <div style={S.segmented}>
            <button onClick={() => setView("credit")} style={S.segmentedBtn(view === "credit")}>
              Credit Cards
            </button>
            <button onClick={() => setView("accounts")} style={S.segmentedBtn(view === "accounts")}>
              Accounts
            </button>
          </div>
        </div>
      </div>
      {state.warning ? <div style={S.syncWarning}>{state.warning}</div> : null}
      {state.status === "loading" || state.status === "idle" ? (
        <div style={{ ...S.card, textAlign: "center", color: "#8b94a3", fontSize: 14, padding: 24 }}>
          Loading account balances…
        </div>
      ) : state.status === "error" ? (
        <Empty>{state.error}</Empty>
      ) : credit.length + checking.length + other.length === 0 ? (
        <Empty>
          {state.accountBalances.length === 0
            ? "No SimpleFin accounts synced yet."
            : "Every synced SimpleFin account is ignored (Settings → SimpleFin accounts)."}
        </Empty>
      ) : view === "credit" ? (
        <div style={S.col}>
          {credit.length > 0 ? (
            renderGroup("Credit Cards", credit, { hideZero: true })
          ) : (
            <Empty>No credit cards.</Empty>
          )}
        </div>
      ) : (
        <div style={S.col}>
          {checking.length + other.length === 0 ? (
            <Empty>No bank accounts.</Empty>
          ) : (
            <>
              {checking.length > 0 && renderGroup("Checking & Savings", checking)}
              {other.length > 0 && renderGroup("Other", other)}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Treemap view of the "by Category" breakdown: rectangle area ∝ net spend
// magnitude, colored with the same getCategoryColor used everywhere else.
// Categories whose refunds net the bucket to ≥ 0 are omitted (no area).
function TreemapNode(props) {
  const { x, y, width, height, name, value, depth, hideValues } = props;
  if (depth === 0 || !name || width <= 0 || height <= 0) return null;
  const color = getCategoryColor(name);
  const showName = width > 56 && height > 26;
  const showValue = !hideValues && width > 56 && height > 42;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={4} fill={color} fillOpacity={0.85} stroke="#0b0d10" strokeWidth={2} />
      {showName && (
        <text x={x + 7} y={y + 17} fill="#fff" fontSize={11} fontWeight={600}>
          {name}
        </text>
      )}
      {showValue && (
        <text x={x + 7} y={y + 32} fill="rgba(255,255,255,0.85)" fontSize={10}>
          {usd0.format(value)}
        </text>
      )}
    </g>
  );
}

function CategoryTreemapCard({ catExpenses, hideValues }) {
  const data = useMemo(
    () =>
      catExpenses
        .filter(([, v]) => v < 0)
        .map(([cat, v]) => ({ name: cat, size: -v })),
    [catExpenses]
  );
  if (data.length === 0) return <Empty>No expenses in this period.</Empty>;
  return (
    <div style={{ ...S.card, padding: 8, height: 300 }}>
      <ResponsiveContainer width="100%" height="100%">
        <Treemap
          data={data}
          dataKey="size"
          nameKey="name"
          isAnimationActive={false}
          content={<TreemapNode hideValues={hideValues} />}
        >
          {!hideValues && (
            <Tooltip
              formatter={(v) => usd.format(v)}
              contentStyle={{ background: "#161a20", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 14, fontSize: 12, boxShadow: "0 8px 24px rgba(0,0,0,0.4)" }}
              itemStyle={{ color: "#e5e7eb" }}
              labelStyle={{ color: "#8b94a3" }}
            />
          )}
        </Treemap>
      </ResponsiveContainer>
    </div>
  );
}

// Average daily-spend-by-day-of-month pattern, over whatever scope Trends
// currently has selected (category filter + year range — the same `scoped`
// array MonthlyBarCard/CategoryStackedBarCard read from; granularity M/Q/H/Y
// doesn't apply here, a day-of-month pattern is granularity-independent).
// For each day 1–31, averages that day's net expense across every month
// present in scope that actually HAS that day (so day 31 divides only by
// 31-day months, not by every month — otherwise it would read artificially
// low). Cell intensity ∝ the average. Pure divs — no chart lib.
function DailyHeatmapCard({ scoped, hideValues, isWide }) {
  const { byDay, topCatsByDay, max, monthCount } = useMemo(() => {
    const daySum = new Map();
    const dayCatSum = new Map(); // day -> Map(cat -> total)
    const monthsSeen = new Set();
    for (const t of scoped) {
      if (isTransfer(t.category) || isIncome(t.category)) continue;
      const d = t.date || "";
      const day = parseInt(d.slice(8, 10), 10);
      const ym = d.slice(0, 7);
      if (!day || !ym) continue;
      monthsSeen.add(ym);
      daySum.set(day, (daySum.get(day) || 0) + (Number(t.amount) || 0));
      if (!dayCatSum.has(day)) dayCatSum.set(day, new Map());
      const catMap = dayCatSum.get(day);
      const cat = t.category || "Uncategorized";
      catMap.set(cat, (catMap.get(cat) || 0) + (Number(t.amount) || 0));
    }
    // Count, per day-of-month, how many of the scoped months actually
    // contain that day (Feb/Apr/Jun/Sep/Nov don't have a 31st, Feb often
    // lacks a 29th/30th) — the divisor for a fair average.
    const monthDayCounts = new Map();
    for (const ym of monthsSeen) {
      const [y, mo] = ym.split("-").map(Number);
      const dim = new Date(y, mo, 0).getDate();
      for (let d = 1; d <= dim; d++) {
        monthDayCounts.set(d, (monthDayCounts.get(d) || 0) + 1);
      }
    }
    const avgByDay = new Map();
    const topCats = new Map();
    let mx = 0;
    for (let d = 1; d <= 31; d++) {
      const count = monthDayCounts.get(d) || 0;
      const total = daySum.get(d) || 0;
      const spend = total < 0 ? -total : 0;
      const avg = count > 0 ? spend / count : 0;
      avgByDay.set(d, avg);
      if (avg > mx) mx = avg;

      const catMap = dayCatSum.get(d);
      if (catMap) {
        const catAvgs = Array.from(catMap.entries())
          .map(([cat, tot]) => ({ cat, avg: tot < 0 ? (-tot / (count || 1)) : 0 }))
          .filter((c) => c.avg > 0)
          .sort((a, b) => b.avg - a.avg)
          .slice(0, 3);
        topCats.set(d, catAvgs);
      }
    }
    return { byDay: avgByDay, topCatsByDay: topCats, max: mx, monthCount: monthsSeen.size };
  }, [scoped]);

  const [activeDay, setActiveDay] = useState(null);
  useEffect(() => {
    setActiveDay(null);
  }, [scoped]);

  if (max === 0) return null;

  const cellBg = (spend) => {
    if (!spend) return "rgba(255,255,255,0.05)";
    const t = Math.sqrt(spend / max); // sqrt eases the skew from one huge day
    return `rgba(249,115,22,${(0.15 + 0.75 * t).toFixed(2)})`;
  };

  const days = Array.from({ length: 31 }, (_, i) => i + 1);
  const fmt = (n) => (hideValues ? "•••••" : usd.format(n));
  const toggleDay = (d) => setActiveDay((prev) => (prev === d ? null : d));

  const activeSpend = activeDay ? byDay.get(activeDay) || 0 : 0;
  const activeCats = activeDay ? topCatsByDay.get(activeDay) || [] : [];

  return (
    <div style={{ ...S.card, padding: "14px 16px" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 10 }}>
        <h3 style={{ ...S.sectionTitle, margin: 0 }}>Daily Spend Pattern</h3>
        <span style={{ fontSize: 10, color: "#6b7280" }}>avg / day, {monthCount} mo</span>
      </div>
      {isWide ? (
        <div style={{ display: "flex", gap: 6 }}>
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", height: 110, width: 34, textAlign: "right" }}>
            {[max, max / 2, 0].map((v, i) => (
              <span key={i} style={{ fontSize: 9, color: "#6b7280", lineHeight: 1 }}>
                {hideValues ? "•••" : usd0.format(v)}
              </span>
            ))}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ position: "relative", display: "flex", alignItems: "flex-end", gap: 2, height: 110 }}>
              <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", pointerEvents: "none" }}>
                <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }} />
                <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }} />
                <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }} />
              </div>
              {days.map((d) => {
                const spend = byDay.get(d) || 0;
                const h = max > 0 ? Math.max(spend > 0 ? 3 : 1, (spend / max) * 100) : 1;
                return (
                  <div
                    key={`bar-${d}`}
                    onClick={() => spend && toggleDay(d)}
                    style={{
                      flex: 1,
                      height: "100%",
                      display: "flex",
                      alignItems: "flex-end",
                      cursor: spend ? "pointer" : "default",
                    }}
                  >
                    <div
                      style={{
                        width: "100%",
                        height: `${h}%`,
                        borderRadius: "3px 3px 0 0",
                        background: cellBg(spend),
                        outline: activeDay === d ? "1px solid rgba(255,255,255,0.5)" : "none",
                      }}
                    />
                  </div>
                );
              })}
            </div>
            <div style={{ display: "flex", gap: 2, marginTop: 4 }}>
              {days.map((d) => (
                <div
                  key={`lbl-${d}`}
                  style={{
                    flex: 1,
                    textAlign: "center",
                    fontSize: 8,
                    color: d === activeDay ? "#e5e7eb" : "#6b7280",
                    fontWeight: d === activeDay ? 700 : 400,
                  }}
                >
                  {d}
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
          {days.map((d) => {
            const spend = byDay.get(d) || 0;
            return (
              <div
                key={`day-${d}`}
                onClick={() => spend && toggleDay(d)}
                style={{
                  aspectRatio: "1",
                  borderRadius: 5,
                  background: cellBg(spend),
                  display: "grid",
                  placeItems: "center",
                  fontSize: 10,
                  color: spend / max > 0.45 ? "#fff" : "#8b94a3",
                  fontWeight: spend ? 600 : 400,
                  cursor: spend ? "pointer" : "default",
                  outline: activeDay === d ? "1px solid rgba(255,255,255,0.5)" : "none",
                }}
              >
                {d}
              </div>
            );
          })}
        </div>
      )}
      {activeDay != null && (
        <div style={{
          marginTop: 10, padding: "10px 12px", borderRadius: 14,
          background: "#1e2329", border: "1px solid rgba(255,255,255,0.08)",
          boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: activeCats.length ? 8 : 0 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: "#e5e7eb" }}>Day {activeDay}</span>
            <span style={{ fontSize: 12, fontWeight: 700, color: "#fbbf24" }}>{fmt(activeSpend)}</span>
          </div>
          {activeCats.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {activeCats.map(({ cat, avg }) => (
                <div key={cat} style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#8b94a3" }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cat}</span>
                  <span style={{ color: "#e5e7eb", marginLeft: 8, whiteSpace: "nowrap" }}>{fmt(avg)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Bullet-style budget bars for the selected month. For each category with a
// budget set (Settings → Monthly budgets): filled bar = spent/budget, thin
// white marker = where spend "should" be at the current day of the month
// (cutoffDay/daysInMonth — full month for past periods). Green on pace,
// amber when >10 pts ahead of pace, red when over budget.
function BudgetsCard({ drill, budgets, catExpenses, cutoffDay, year, month, money, hideValues }) {
  const entries = Object.entries(budgets || {}).filter(([, v]) => Number(v) > 0);
  if (entries.length === 0) return null;
  const spentBy = new Map(catExpenses);
  const daysInMonth = new Date(Number(year), Number(month), 0).getDate();
  const pacePos = cutoffDay != null ? Math.min(Number(cutoffDay) / daysInMonth, 1) : 1;
  const rows = entries
    .map(([cat, limit]) => {
      const raw = spentBy.get(cat) || 0;
      const spent = raw < 0 ? -raw : 0; // refunds can push a bucket ≥ 0 → nothing spent
      const budget = Number(limit);
      return { cat, budget, spent, pct: spent / budget };
    })
    .sort((a, b) => b.pct - a.pct);
  return (
    <>
      <h3 style={S.sectionTitle}>Budgets</h3>
      <div style={{ ...S.card, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
        {rows.map(({ cat, budget, spent, pct }) => {
          const over = pct > 1;
          const ahead = pct > pacePos + 0.1;
          const barColor = over ? "#f87171" : ahead ? "#fbbf24" : "#34d399";
          return (
            <div key={cat}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 5, gap: 8 }}>
                <span style={{ fontSize: 12, color: "#e5e7eb", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{F.F3?<button style={S.reviewLink} onClick={()=>drill(cat)}>{cat} ›</button>:cat}</span>
                <span style={{ fontSize: 11, color: over ? "#f87171" : "#8b94a3", whiteSpace: "nowrap" }}>
                  {money(spent)} / {money(budget)}
                  {!hideValues && (
                    <span style={{ fontWeight: 700, color: barColor, marginLeft: 6 }}>{Math.round(pct * 100)}%</span>
                  )}
                </span>
              </div>
              <div style={{ position: "relative", height: 6, borderRadius: 3, background: "rgba(255,255,255,0.08)" }}>
                <div style={{ position: "absolute", left: 0, top: 0, height: "100%", width: `${Math.min(pct, 1) * 100}%`, borderRadius: 3, background: barColor }} />
                <div style={{ position: "absolute", left: `calc(${pacePos * 100}% - 1px)`, top: -2, width: 2, height: 10, background: "rgba(255,255,255,0.45)", borderRadius: 1 }} />
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

// Amber warning badge when the period's spend in a category is already at
// least 1.5× its 12-month full-month average — an early anomaly signal.
// Conservative on purpose: `total` is month-to-date while `avg12m` is a
// full-month average, so no prorating guesswork and no false alarms early
// in the month. Both values are signed (expenses negative).
function AnomalyBadge({ total, avg12m, hideValues }) {
  if (hideValues) return null;
  if (avg12m == null || avg12m >= 0 || total >= 0) return null;
  const ratio = total / avg12m; // both negative → positive ratio
  if (ratio < 1.5) return null;
  return (
    <span style={{
      fontSize: 9, fontWeight: 700, color: "#fbbf24",
      background: "rgba(251,191,36,0.12)", border: "1px solid rgba(251,191,36,0.35)",
      borderRadius: 5, padding: "1px 5px", whiteSpace: "nowrap",
    }}>
      ⚠ {ratio.toFixed(1)}× avg
    </span>
  );
}

// Inline badge showing M/M or Y/Y percentage change for an expense category.
// For expenses: a rise in spending is bad (red), a drop is good (green).
// pct = null means no comparison data — renders "<label> —" in muted gray
// instead of being omitted, so the label is always present (v1.75.1); pct
// = 0 is a real 0 % change, shown as "<label> 0%".
function ChangeBadge({ label, pct, hideValues }) {
  if (hideValues) return null;
  const noData = pct === null || pct === undefined;
  const color = noData
    ? "#8b94a3"
    : pct > 0
    ? "#f87171"   // more spending → red (worse)
    : pct < 0
    ? "#34d399"   // less spending → green (better)
    : "#8b94a3";  // unchanged → muted
  const bg = noData
    ? "rgba(139,148,163,0.1)"
    : pct > 0
    ? "rgba(248,113,113,0.1)"
    : pct < 0
    ? "rgba(52,211,153,0.1)"
    : "rgba(139,148,163,0.1)";
  const prefix = label ? `${label} ` : "";
  const text = noData ? `${prefix}—` : `${prefix}${pct > 0 ? "+" : ""}${Math.round(pct)}%`;
  return (
    <span style={{
      display: "inline-flex",
      alignItems: "center",
      background: bg,
      color,
      borderRadius: 6,
      padding: "2px 6px",
      fontSize: 10,
      fontWeight: 600,
      letterSpacing: 0.2,
      whiteSpace: "nowrap",
    }}>
      {text}
    </span>
  );
}

// ===========================================================================
// MonthlyBarCard — Income or Expense bars per bucket, with toggle
// ===========================================================================

function MonthlyBarCard({ byBucket, hideValues, fmtK, fmtKTooltip, fmtBucketLabel, granularity, isWide }) {
  const [view, setView] = useState("expense");

  const isInc = view === "income";
  const isNet = view === "net";
  const dataKey = isNet ? "net" : isInc ? "income" : "expenses";
  // Semantic palette (v1.75.0): income green, expenses red, net blue.
  const barColor = isNet ? "#0A84FF" : isInc ? "#34d399" : "#f87171";
  const cardTitle = isNet ? "Net" : isInc ? "Income" : "Expense";
  const axisFmt = isNet ? (fmtKTooltip || fmtK) : fmtK;

  // Net view needs a per-bucket `net = income - expenses` field, and each
  // bar colored by sign (green ≥ 0, red < 0) rather than a single static fill.
  // At monthly granularity, also compute trailing 3M/12M moving averages of
  // the active series (null until the window is complete, so the lines start
  // at the 3rd/12th bucket instead of showing misleading partial averages).
  const showMA = granularity === "M";
  const chartData = useMemo(() => {
    const rows = byBucket.map((row) =>
      isNet ? { ...row, net: (row.income || 0) - (row.expenses || 0) } : { ...row }
    );
    if (showMA) {
      const vals = rows.map((r) => r[dataKey] || 0);
      const trailing = (i, w) =>
        i + 1 >= w ? vals.slice(i + 1 - w, i + 1).reduce((a, b) => a + b, 0) / w : null;
      rows.forEach((r, i) => {
        r.ma3 = trailing(i, 3);
        r.ma12 = trailing(i, 12);
      });
    }
    return rows;
  }, [byBucket, isNet, dataKey, showMA]);
  const hasMa3 = showMA && chartData.length >= 3;
  const hasMa12 = showMA && chartData.length >= 12;

  return (
    <div style={{ ...S.card, padding: 0, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px 0" }}>
        <h3 style={{ ...S.sectionTitle, margin: 0 }}>{cardTitle}</h3>
        <div style={{ display: "flex", gap: 4 }}>
          <button
            onClick={() => setView("expense")}
            style={S.togglePill(view === "expense")}
          >
            Expense
          </button>
          <button
            onClick={() => setView("income")}
            style={S.togglePill(view === "income")}
          >
            Income
          </button>
          <button
            onClick={() => setView("net")}
            style={S.togglePill(view === "net")}
          >
            Net
          </button>
        </div>
      </div>
      {hasMa3 && (
        <div style={{ display: "flex", gap: 14, padding: "8px 16px 0", justifyContent: "center" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10, color: "#8b94a3" }}>
            <span style={{ display: "inline-block", width: 14, height: 2, background: "#e5e7eb", borderRadius: 1 }} />
            3M avg
          </span>
          {hasMa12 && (
            <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10, color: "#8b94a3" }}>
              <span style={{ display: "inline-block", width: 14, borderTop: "1.5px dashed #a78bfa" }} />
              12M avg
            </span>
          )}
        </div>
      )}
      <div style={{ height: 260 }}>
        {byBucket.length === 0 ? (
          <Empty>No data to chart yet.</Empty>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 24, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.05)" />
              <XAxis dataKey="bucket" tick={{ fill: "#6b7280", fontSize: 10 }} tickLine={false} axisLine={false} {...bucketAxisProps(chartData.map((r) => r.bucket), granularity, !isWide)} />
              <YAxis tick={{ fill: "#6b7280", fontSize: 10 }} tickLine={false} axisLine={false} tickFormatter={axisFmt} width={56} />
              {!hideValues && (
                <Tooltip
                  cursor={false}
                  position={{ y: 0 }}
                  content={<ChartTooltip fmtValue={fmtKTooltip || fmtK} formatLabel={fmtBucketLabel} />}
                />
              )}
              <Bar dataKey={dataKey} name={isNet ? "Net" : isInc ? "Income" : "Expenses"} fill={barColor} radius={[4, 4, 0, 0]} activeBar={isNet ? { opacity: 0.75 } : { fill: barColor, opacity: 0.75 }}>
                {isNet &&
                  chartData.map((row, i) => (
                    <Cell key={`net-cell-${i}`} fill={row.net >= 0 ? "#34d399" : "#f87171"} />
                  ))}
                <LabelList
                  dataKey={dataKey}
                  position="top"
                  content={({ x, y, width, value }) =>
                    hideValues || !value || (F.D3 && width<40) ? null : (
                      <text x={x + width / 2} y={y - 4} textAnchor="middle" fill="#6b7280" fontSize={10}>
                        {axisFmt(value)}
                      </text>
                    )
                  }
                />
              </Bar>
              {hasMa3 && (
                <Line
                  type="monotone"
                  dataKey="ma3"
                  name="3M avg"
                  stroke="#e5e7eb"
                  strokeWidth={1.5}
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}
              {hasMa12 && (
                <Line
                  type="monotone"
                  dataKey="ma12"
                  name="12M avg"
                  stroke="#a78bfa"
                  strokeWidth={1.5}
                  strokeDasharray="5 4"
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bucket helpers for Charts granularity
// ---------------------------------------------------------------------------

// bucketKey / bucketLabel now live in src/ledger.js (imported above).

// X-axis tick config for the bucketed Trends charts. On a phone, a monthly
// axis printed as "Feb/26Mar/26Apr/26…" collides into a gray smear, so on
// narrow viewports we (a) thin the ticks out to at most ~6 and (b) drop the
// repeated "/YY" suffix, printing the year once — on the last visible tick
// of each year, which doubles as the boundary marker between years.
// Returns props to spread onto <XAxis>; wide viewports keep the full labels.
function bucketAxisProps(buckets, granularity, narrow) {
  if (!narrow || granularity === "Y" || buckets.length === 0) {
    return { interval: "preserveStartEnd", tickFormatter: bucketLabel };
  }
  const step = Math.max(1, Math.ceil(buckets.length / 6));
  const yearMark = new Map(); // year → index of its last visible tick
  const idxOf = new Map();
  buckets.forEach((bk, i) => {
    idxOf.set(bk, i);
    if (i % step !== 0) return;
    yearMark.set(String(bk).slice(0, 4), i);
  });
  return {
    interval: step - 1,
    tickFormatter: (bk) => {
      const year = String(bk).slice(0, 4);
      const label = String(bucketLabel(bk)).split("/")[0];
      if (yearMark.get(year) === idxOf.get(bk)) return `${label} '${year.slice(2)}`;
      return label;
    },
  };
}

// ===========================================================================
// ChartTooltip — shared tooltip for every Trends chart: sorts series highest
// to lowest and colors each by its own series color. Renders full-height,
// no internal scroll — paired with the `position={{ y: 0 }}` pin on every
// <Tooltip> below, it always grows downward from the top of the chart, so
// it has the whole card's remaining height (chart + legend) to fit in
// instead of racing the cursor's Y position down toward the chart's edge.
// That room matters because every card uses `backdropFilter` (the "Liquid
// Glass" look), which creates a CSS stacking context — a tooltip that still
// overflows past its own card isn't clipped, it gets painted over by the
// next card down, since sibling stacking contexts paint in DOM order.
// `mode: "percent"` shows each series' share of the bucket (Composition
// Evolution); `mode: "currency"` (default) shows `fmtValue(value)`.
// ===========================================================================
function ChartTooltip({ active, payload, label, mode = "currency", fmtValue, formatLabel }) {
  if (!active || !payload || payload.length === 0) return null;
  const total = mode === "percent" ? payload.reduce((s, p) => s + (Number(p.value) || 0), 0) : 0;
  const sorted = [...payload]
    .filter((p) => Number(p.value) > 0)
    .sort((a, b) => (Number(b.value) || 0) - (Number(a.value) || 0));
  if (sorted.length === 0) return null;
  const labelText = formatLabel ? formatLabel(label) : label;
  return (
    <div
      style={{
        background: "#1e2329",
        border: "1px solid rgba(255,255,255,0.12)",
        borderRadius: 14,
        padding: "6px 10px",
        boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
        maxWidth: 200,
      }}
    >
      <div style={{ color: "#8b94a3", marginBottom: 3, fontSize: 11 }}>{labelText}</div>
      {sorted.map((p) => (
        <div
          key={p.dataKey ?? p.name}
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, color: "#e5e7eb", fontSize: 10, lineHeight: "16px" }}
        >
          <span style={{ color: p.color, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</span>
          <span style={{ flexShrink: 0 }}>
            {mode === "percent" ? (total ? `${Math.round((Number(p.value) / total) * 100)}%` : "0%") : fmtValue(p.value)}
          </span>
        </div>
      ))}
    </div>
  );
}

// ===========================================================================
// DailyPaceCard — cumulative daily spending: this month vs previous month
// ===========================================================================

function DailyPaceCard({ paceData, hideValues, fmtK, paceView, setPaceView }) {
  // Defer mounting the ResponsiveContainer until after the mobile layout has
  // settled. On cold load, this card mounts the instant the initial fetch
  // resolves, which can race the browser's first layout pass (toolbar
  // resize, 100lvh resolution). ResponsiveContainer only measures once on
  // mount, so a transient measurement here produces a permanently wrong
  // chart size until something else forces a reflow (tab switch, toggle).
  // A double rAF waits for two full paint cycles before rendering the chart.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let raf1 = requestAnimationFrame(() => {
      raf1 = requestAnimationFrame(() => setReady(true));
    });
    return () => cancelAnimationFrame(raf1);
  }, []);

  if (!paceData || paceData.data.length === 0) return null;
  const { data, curLabel, prevLabel, todayDay } = paceData;
  const isInc = paceView === "income";
  const curColor = isInc ? "#06B6D4" : "#F97316";
  // Cumulative total at the "Today" marker — replaces the old end-of-month
  // projection line, which took a full row for a guess (v1.75.0).
  const todayTotal =
    todayDay == null ? null : data.find((d) => d.day === todayDay)?.current ?? null;
  const todayLabel =
    todayTotal != null && !hideValues ? `Today · ${fmtK(todayTotal)}` : "Today";
  // Keep the (now wider) label inside the plot area: it sits to the right of
  // the marker for most of the month, and flips to its left near month end.
  const todayLabelPos =
    todayDay != null && todayDay / data.length > 0.6 ? "insideTopRight" : "insideTopLeft";

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <h3 style={S.sectionTitle}>Daily Spending Pace</h3>
        <div style={S.segmented}>
          <button
            onClick={() => setPaceView("expense")}
            style={S.segmentedBtn(paceView === "expense")}
          >
            Expense
          </button>
          <button
            onClick={() => setPaceView("income")}
            style={S.segmentedBtn(paceView === "income")}
          >
            Income
          </button>
        </div>
      </div>
      <div style={{ ...S.card, padding: 0, overflow: "hidden" }}>
        {/* Minimal inline legend — colored line swatches, no heavy recharts Legend */}
        <div style={{ display: "flex", gap: 14, padding: "12px 16px 0", justifyContent: "center" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10, color: "#8b94a3" }}>
            <span style={{ display: "inline-block", width: 14, height: 2, background: curColor, borderRadius: 1 }} />
            {curLabel}
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10, color: "#6b7280" }}>
            <span style={{ display: "inline-block", width: 14, borderTop: "1.5px dashed #6b7280" }} />
            {prevLabel}
          </span>
        </div>
        <div style={{ height: 220 }}>
          {ready && (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
              <defs>
                <linearGradient id="curGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={curColor} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={curColor} stopOpacity={0} />
                </linearGradient>
                <linearGradient id="prevGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#6b7280" stopOpacity={0.1} />
                  <stop offset="100%" stopColor="#6b7280" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.05)" />
              <XAxis
                dataKey="day"
                tick={{ fill: "#6b7280", fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                ticks={[1, data[data.length - 1]?.day ?? 1]}
              />
              <YAxis
                tick={{ fill: "#6b7280", fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                tickFormatter={fmtK}
                width={46}
              />
              {!hideValues && (
                <Tooltip
                  cursor={false}
                  formatter={(v, name) => [fmtK(v), name]}
                  labelFormatter={(d) => `Day ${d}`}
                  contentStyle={{ background: "#161a20", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 14, fontSize: 12, boxShadow: "0 8px 24px rgba(0,0,0,0.4)" }}
                  itemStyle={{ color: "#e5e7eb" }}
                  labelStyle={{ color: "#8b94a3" }}
                />
              )}
              {todayDay != null && (
                <ReferenceLine
                  x={todayDay}
                  stroke="rgba(255,255,255,0.18)"
                  strokeDasharray="3 3"
                  label={{ value: todayLabel, fill: "#8b94a3", fontSize: 10, position: todayLabelPos }}
                />
              )}
              <Area
                type="monotone"
                dataKey="previous"
                name={prevLabel}
                stroke="#6b7280"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                fill="url(#prevGrad)"
                dot={false}
                connectNulls={false}
              />
              <Area
                type="monotone"
                dataKey="current"
                name={curLabel}
                stroke={curColor}
                strokeWidth={2}
                fill="url(#curGrad)"
                dot={false}
                connectNulls={false}
              />
            </AreaChart>
          </ResponsiveContainer>
          )}
        </div>
      </div>
    </>
  );
}

// ===========================================================================
// CategoryStackedBarCard — stacked bar chart of expenses by category
// ===========================================================================

function CategoryStackedBarCard({ scoped, granularity, hideValues, fmtK, fmtKFull, isWide }) {
  const [mode, setMode] = useState("expense");

  const { rows, cats } = useMemo(() => {
    const map = new Map();
    const catTotals = {};

    for (const t of scoped) {
      if (mode === "expense") {
        if (isTransfer(t.category) || isIncome(t.category)) continue;
      } else {
        if (isTransfer(t.category) || !isIncome(t.category)) continue;
      }
      const bk = bucketKey(t.date, granularity);
      if (!bk) continue;
      if (!map.has(bk)) map.set(bk, { bucket: bk });
      const entry = map.get(bk);
      const val = Number(t.amount) || 0; // signed: refunds/clawbacks net out
      entry[t.category] = (entry[t.category] || 0) + val;
      catTotals[t.category] = (catTotals[t.category] || 0) + val;
    }

    // Apply Math.abs per category after netting, then recalculate _total from those abs values.
    const rows = [...map.values()]
      .map(({ bucket, ...cats }) => {
        const newRow = { bucket };
        let total = 0;
        for (const [cat, v] of Object.entries(cats)) {
          const absV = Math.abs(v);
          newRow[cat] = absV;
          total += absV;
        }
        newRow._total = total;
        return newRow;
      })
      .sort((a, b) => a.bucket.localeCompare(b.bucket));

    // Sort by thematic group order; unlisted categories go to the end alphabetically
    const cats = Object.keys(catTotals).sort((a, b) => {
      const ia = CATEGORY_ORDER.indexOf(a);
      const ib = CATEGORY_ORDER.indexOf(b);
      if (ia === -1 && ib === -1) return a.localeCompare(b);
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
    return { rows, cats };
  }, [scoped, granularity, mode]);

  if (rows.length === 0) return null;

  return (
    <div style={{ ...S.card, padding: 0, overflow: "visible" }}>
      {/* Header — title + mode toggle */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px 0" }}>
        <h3 style={{ ...S.sectionTitle, margin: 0 }}>By Category</h3>
        <div style={{ display: "flex", gap: 4 }}>
          {["expense", "income"].map(m => (
            <button
              key={m}
              onClick={() => setMode(m)}
              style={S.togglePill(mode === m)}
            >
              {m === "income" ? "Income" : "Expense"}
            </button>
          ))}
        </div>
      </div>
      {/* Chart */}
      <div style={{ height: 260 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 24, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.05)" />
            <XAxis
              dataKey="bucket"
              tick={{ fill: "#6b7280", fontSize: 10 }}
              tickLine={false}
              axisLine={false}
              {...bucketAxisProps(rows.map((r) => r.bucket), granularity, !isWide)}
            />
            <YAxis
              tickFormatter={hideValues ? () => "" : fmtK}
              tick={{ fill: "#6b7280", fontSize: 10 }}
              tickLine={false}
              axisLine={false}
              width={56}
            />
            {!hideValues && (
              <Tooltip
                content={<ChartTooltip fmtValue={fmtKFull} formatLabel={(bk) => bucketLabel(bk)} />}
                cursor={false}
                position={{ y: 0 }}
              />
            )}
            {cats.map((cat, i) => (
              <Bar
                key={cat}
                dataKey={cat}
                name={cat}
                stackId="cat"
                fill={getCategoryColor(cat)}
                radius={i === cats.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                activeBar={{ opacity: 0.8 }}
              >
                {i === cats.length - 1 && (
                  <LabelList
                    dataKey="_total"
                    position="top"
                    content={({ x, y, width, value }) =>
                      hideValues || !value ? null : (
                        <text
                          x={x + width / 2}
                          y={y - 4}
                          textAnchor="middle"
                          fill="#6b7280"
                          fontSize={10}
                        >
                          {fmtK(value)}
                        </text>
                      )
                    }
                  />
                )}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      {/* Legend — below chart, only categories present in the current period */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 12px", padding: "8px 16px 14px", justifyContent: "center" }}>
        {cats.map(cat => (
          <span key={cat} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: "#6b7280" }}>
            <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: getCategoryColor(cat) }} />
            {cat}
          </span>
        ))}
      </div>
    </div>
  );
}

// ===========================================================================
// CompositionEvolutionCard — 100% stacked area of category composition over
// time. Bucketing follows the same `granularity` (M/Q/H/Y) the masthead
// switch already applies to the other Trends cards, so the X axis always
// matches what the user picked up top. Tooltip shows each category's share
// of the bucket (highest to lowest), not raw dollar amounts.
// ===========================================================================

function CompositionEvolutionCard({ scoped, granularity, hideValues, isWide }) {
  const [mode, setMode] = useState("expense");

  const { rows, cats } = useMemo(() => {
    const map = new Map();
    const catTotals = {};
    for (const t of scoped) {
      if (isTransfer(t.category)) continue;
      if (mode === "expense") {
        if (isIncome(t.category)) continue;
      } else {
        if (!isIncome(t.category)) continue;
      }
      const bk = bucketKey(t.date, granularity);
      if (!bk) continue;
      if (!map.has(bk)) map.set(bk, { bucket: bk });
      const entry = map.get(bk);
      const val = Number(t.amount) || 0; // signed: refunds/clawbacks net out
      entry[t.category] = (entry[t.category] || 0) + val;
      catTotals[t.category] = (catTotals[t.category] || 0) + val;
    }

    const cats = Object.keys(catTotals).sort((a, b) => {
      const ia = CATEGORY_ORDER.indexOf(a);
      const ib = CATEGORY_ORDER.indexOf(b);
      if (ia === -1 && ib === -1) return a.localeCompare(b);
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });

    // Every category needs an explicit 0 for buckets where it had no
    // transactions — an absent key (vs. 0) reads as a gap to recharts'
    // monotone-curve stacking, which tears the fill into the jagged black
    // wedges seen when a category goes quiet for a stretch of buckets.
    const rows = [...map.values()]
      .map(({ bucket, ...vals }) => {
        const newRow = { bucket };
        for (const cat of cats) {
          newRow[cat] = Math.abs(vals[cat] || 0);
        }
        return newRow;
      })
      .sort((a, b) => (a.bucket < b.bucket ? -1 : 1));

    return { rows, cats };
  }, [scoped, mode, granularity]);

  if (rows.length === 0) return null;

  return (
    <div style={{ ...S.card, padding: 0, overflow: "visible" }}>
      {/* Header — title + Expense/Income toggle */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px 0" }}>
        <h3 style={{ ...S.sectionTitle, margin: 0 }}>Composition Evolution</h3>
        <div style={{ display: "flex", gap: 4 }}>
          {["expense", "income"].map((m) => (
            <button key={m} onClick={() => setMode(m)} style={S.togglePill(mode === m)}>
              {m === "income" ? "Income" : "Expense"}
            </button>
          ))}
        </div>
      </div>
      {/* Chart */}
      <div style={{ height: 260, marginTop: 8 }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={rows} stackOffset="expand" margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.05)" />
            <XAxis
              dataKey="bucket"
              tick={{ fill: "#6b7280", fontSize: 10 }}
              tickLine={false}
              axisLine={false}
              {...bucketAxisProps(rows.map((r) => r.bucket), granularity, !isWide)}
            />
            <YAxis
              tickFormatter={(v) => (hideValues ? "" : `${Math.round(v * 100)}%`)}
              tick={{ fill: "#6b7280", fontSize: 10 }}
              tickLine={false}
              axisLine={false}
              width={40}
            />
            {!hideValues && (
              <Tooltip
                content={<ChartTooltip mode="percent" formatLabel={(bk) => bucketLabel(bk)} />}
                cursor={false}
                position={{ y: 0 }}
              />
            )}
            {cats.map((cat) => (
              <Area
                key={cat}
                type="monotone"
                dataKey={cat}
                name={cat}
                stackId="comp"
                stroke={getCategoryColor(cat)}
                fill={getCategoryColor(cat)}
                fillOpacity={0.75}
                strokeWidth={1}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {/* Legend — below chart, only categories present in the current period */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 12px", padding: "8px 16px 14px", justifyContent: "center" }}>
        {cats.map((cat) => (
          <span key={cat} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: "#6b7280" }}>
            <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: getCategoryColor(cat) }} />
            {cat}
          </span>
        ))}
      </div>
    </div>
  );
}

// ===========================================================================
// MonthlyAvgByCategoryCard — stacked bar chart of yearly totals divided into
// a monthly average (always Y granularity, always ALL years, ignoring the
// Charts year-range filter — see `scopedAllYears` in Charts).
// ===========================================================================

function MonthlyAvgByCategoryCard({ scopedAllYears, hideValues, fmtK, fmtKFull }) {
  const [mode, setMode] = useState("expense");

  const { rows, cats } = useMemo(() => {
    const map = new Map();
    const catTotals = {};

    for (const t of scopedAllYears) {
      if (isTransfer(t.category)) continue;
      if (mode === "expense") {
        if (isIncome(t.category)) continue;
      } else {
        if (!isIncome(t.category)) continue;
      }
      const bk = bucketKey(t.date, "Y");
      if (!bk) continue;
      if (!map.has(bk)) map.set(bk, { bucket: bk });
      const entry = map.get(bk);
      const val = Number(t.amount) || 0; // signed: refunds/clawbacks net out
      entry[t.category] = (entry[t.category] || 0) + val;
      catTotals[t.category] = (catTotals[t.category] || 0) + val;
    }

    const now = new Date();
    const currentYear = String(now.getFullYear());
    const currentMonth = now.getMonth() + 1; // e.g. July = 7

    // Apply Math.abs per category after netting, then divide by the monthly
    // divisor for that year (current year in progress → month-to-date count;
    // any other year, incl. future years defensively → 12).
    const rows = [...map.values()]
      .map(({ bucket, ...cats }) => {
        const newRow = { bucket };
        const divisor = bucket === currentYear ? currentMonth : 12;
        let total = 0;
        for (const [cat, v] of Object.entries(cats)) {
          const absV = Math.abs(v) / divisor;
          newRow[cat] = absV;
          total += absV;
        }
        newRow._total = total;
        return newRow;
      })
      .sort((a, b) => a.bucket.localeCompare(b.bucket));

    // L12M — trailing 12 full months, excluding the current (partial) month.
    // E.g. today 2026-07-05 → window is 2025-07 through 2026-06. Divisor is
    // always 12 (fixed, unlike the current-year YTD bar). Appended explicitly
    // after the sort above so it always renders last, regardless of its key.
    const pad2 = n => String(n).padStart(2, "0");
    const l12mEndExclusive = new Date(now.getFullYear(), now.getMonth(), 1); // 1st of current month
    const l12mStart = new Date(l12mEndExclusive.getFullYear(), l12mEndExclusive.getMonth() - 12, 1);
    const l12mStartKey = `${l12mStart.getFullYear()}-${pad2(l12mStart.getMonth() + 1)}`;
    const l12mEndKey = `${l12mEndExclusive.getFullYear()}-${pad2(l12mEndExclusive.getMonth() + 1)}`; // exclusive

    const l12mCatTotals = {};
    for (const t of scopedAllYears) {
      if (isTransfer(t.category)) continue;
      if (mode === "expense") {
        if (isIncome(t.category)) continue;
      } else {
        if (!isIncome(t.category)) continue;
      }
      const mk = t.date ? t.date.slice(0, 7) : null;
      if (!mk || mk < l12mStartKey || mk >= l12mEndKey) continue;
      const val = Number(t.amount) || 0; // signed: refunds/clawbacks net out
      l12mCatTotals[t.category] = (l12mCatTotals[t.category] || 0) + val;
    }
    if (Object.keys(l12mCatTotals).length > 0) {
      const l12mRow = { bucket: "L12M" };
      let l12mTotal = 0;
      for (const [cat, v] of Object.entries(l12mCatTotals)) {
        const absV = Math.abs(v) / 12;
        l12mRow[cat] = absV;
        l12mTotal += absV;
      }
      l12mRow._total = l12mTotal;
      rows.push(l12mRow);
    }

    const cats = Object.keys(catTotals).sort((a, b) => {
      const ia = CATEGORY_ORDER.indexOf(a);
      const ib = CATEGORY_ORDER.indexOf(b);
      if (ia === -1 && ib === -1) return a.localeCompare(b);
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
    return { rows, cats };
  }, [scopedAllYears, mode]);

  if (rows.length === 0) return null;

  return (
    <div style={{ ...S.card, padding: 0, overflow: "visible" }}>
      {/* Header — title + mode toggle */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px 0" }}>
        <h3 style={{ ...S.sectionTitle, margin: 0 }}>Monthly Avg by Category</h3>
        <div style={{ display: "flex", gap: 4 }}>
          {["expense", "income"].map(m => (
            <button
              key={m}
              onClick={() => setMode(m)}
              style={S.togglePill(mode === m)}
            >
              {m === "income" ? "Income" : "Expense"}
            </button>
          ))}
        </div>
      </div>
      {/* Chart */}
      <div style={{ height: 260 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 24, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.05)" />
            <XAxis
              dataKey="bucket"
              tickFormatter={bk => (bk === "L12M" ? "L12M" : bucketLabel(bk))}
              tick={{ fill: "#6b7280", fontSize: 10 }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              tickFormatter={hideValues ? () => "" : fmtK}
              tick={{ fill: "#6b7280", fontSize: 10 }}
              tickLine={false}
              axisLine={false}
              width={56}
            />
            {!hideValues && (
              <Tooltip
                content={<ChartTooltip fmtValue={fmtKFull} formatLabel={(bk) => (bk === "L12M" ? "L12M" : bucketLabel(bk))} />}
                cursor={false}
                position={{ y: 0 }}
              />
            )}
            {cats.map((cat, i) => (
              <Bar
                key={cat}
                dataKey={cat}
                name={cat}
                stackId="cat"
                fill={getCategoryColor(cat)}
                radius={i === cats.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                activeBar={{ opacity: 0.8 }}
              >
                {i === cats.length - 1 && (
                  <LabelList
                    dataKey="_total"
                    position="top"
                    content={({ x, y, width, value }) =>
                      hideValues || !value ? null : (
                        <text
                          x={x + width / 2}
                          y={y - 4}
                          textAnchor="middle"
                          fill="#6b7280"
                          fontSize={10}
                        >
                          {fmtK(value)}
                        </text>
                      )
                    }
                  />
                )}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      {/* Legend — below chart, only categories present across all years */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 12px", padding: "8px 16px 14px", justifyContent: "center" }}>
        {cats.map(cat => (
          <span key={cat} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: "#6b7280" }}>
            <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: getCategoryColor(cat) }} />
            {cat}
          </span>
        ))}
      </div>
    </div>
  );
}

// ===========================================================================
// Charts
// ===========================================================================

// Granularity options for the segmented control
const GRANULARITIES = [
  { v: "M", l: "M" },
  { v: "Q", l: "Q" },
  { v: "H", l: "H" },
  { v: "Y", l: "Y" },
];

// Compact duplicate-visibility filter for the Import preview. Uncertain matches
// stay selected and appear under New; the scoring algorithm remains unchanged.
export const DUP_FILTERS = [
  { v: "all", l: "All" },
  { v: "new", l: "New" },
  { v: "dup", l: "Dup" },
];

// SimpleFin is the recurring feed, so its useful first view is what has not
// landed in the ledger yet. File imports keep the complete preview so changing
// their long-standing review flow would not hide any rows unexpectedly.
export const defaultImportDupFilter = (method) => method === "sf" ? "new" : "all";

export const matchesImportDupFilter = (row, filter) =>
  filter === "dup" ? row._dupState === "certain"
    : filter === "new" ? row._dupState !== "certain"
    : true;

export const IMPORT_METHODS = [
  { id: "sf", title: "SimpleFin", desc: "Sync includes Venmo." },
  { id: "ck", title: "Credit Karma", desc: "Auto-mapped CSV." },
  { id: "csv", title: "CSV", desc: "Manual mapping." },
];

// Horizontal drag-to-select year range: a track with two draggable handles
// (pointer events, mouse + touch) mapping X position to the nearest year in
// `years` (ascending). Reuses the caller's existing clamp handlers so From/To
// ordering logic stays in one place.
function YearRangeSlider({ years, fromYear, toYear, onFromYear, onToYear, trackStyle }) {
  const trackRef = useRef(null);
  const [dragging, setDragging] = useState(null); // "from" | "to" | null

  const fromIdx = Math.max(0, years.indexOf(fromYear));
  const toIdx = Math.max(0, years.indexOf(toYear));
  const n = years.length;

  const pctFor = (idx) => (n <= 1 ? 0 : (idx / (n - 1)) * 100);

  const yearFromClientX = (clientX) => {
    const el = trackRef.current;
    if (!el || n <= 1) return years[0];
    const r = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    const idx = Math.round(ratio * (n - 1));
    return years[Math.max(0, Math.min(n - 1, idx))];
  };

  const startDrag = (which) => (e) => {
    e.preventDefault();
    e.target.setPointerCapture?.(e.pointerId);
    setDragging(which);
  };

  const onMove = (e) => {
    if (!dragging) return;
    const y = yearFromClientX(e.clientX);
    if (dragging === "from") onFromYear(y);
    else onToYear(y);
  };

  const endDrag = () => setDragging(null);

  // The year label sits above its handle, horizontally centered by default;
  // near either end of the track that centering would push it past the
  // wrap's edge (clipped by the phone viewport in a popover). Clamp instead
  // of always centering.
  const labelTransform = (pct) => (pct > 82 ? "translateX(-100%)" : pct < 18 ? "translateX(0%)" : "translateX(-50%)");

  if (n === 0) return null;

  return (
    <div style={{ ...S.yearRangeWrap, ...trackStyle }}>
      <div
        style={S.yearRangeTrack}
        ref={trackRef}
        onPointerMove={onMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div
          style={{
            ...S.yearRangeFill,
            left: `${pctFor(Math.min(fromIdx, toIdx))}%`,
            right: `${100 - pctFor(Math.max(fromIdx, toIdx))}%`,
          }}
        />
        <div
          role="slider"
          aria-label="From year"
          aria-valuenow={fromYear}
          onPointerDown={startDrag("from")}
          style={{
            ...S.yearRangeHandle,
            left: `${pctFor(fromIdx)}%`,
            transform: `translate(${fromIdx === toIdx ? "-100%" : "-50%"}, -50%)`,
            zIndex: dragging === "from" ? 3 : 1,
          }}
        >
          {fromIdx === toIdx ? null : (
            <span style={{ ...S.yearRangeLabel, transform: labelTransform(pctFor(fromIdx)) }}>{fromYear}</span>
          )}
        </div>
        <div
          role="slider"
          aria-label="To year"
          aria-valuenow={toYear}
          onPointerDown={startDrag("to")}
          style={{
            ...S.yearRangeHandle,
            left: `${pctFor(toIdx)}%`,
            transform: `translate(${fromIdx === toIdx ? "0%" : "-50%"}, -50%)`,
            zIndex: dragging === "to" ? 3 : 2,
          }}
        >
          <span style={{ ...S.yearRangeLabel, transform: labelTransform(pctFor(toIdx)) }}>{toYear}</span>
        </div>
      </div>
    </div>
  );
}

function Charts({ transactions, hideValues, config, isWide, onSaveMerchantOverrides }) {
  const {go}=React.useContext(Navigation);
  const years = useMemo(() => availableYears(transactions), [transactions]);

  // Year-range filter: default to the most recent year of data on open.
  const minYear = useMemo(() => (years.length ? years[years.length - 1] : ""), [years]);
  const maxYear = useMemo(() => (years.length ? years[0] : ""), [years]);

  const [fromYear, setFromYear] = useState(() => "");
  const [toYear, setToYear] = useState(() => "");

  // Once data arrives (years change), seed the defaults if not yet set.
  // Both From and To default to the most recent year so the app opens on it.
  const fromYearEff = fromYear || maxYear;
  const toYearEff = toYear || maxYear;

  const [granularity, setGranularity] = useState("M");

  // Year-range picker: a single chip in the controls bar opens a popover with
  // the presets + the drag slider (v1.75.0), instead of spending a whole row
  // on an always-visible segmented control and track.
  const [rangeOpen, setRangeOpen] = useState(false);
  const rangeAnchorRef = useRef(null);

  // Category filter: multi-select across expense + income categories (Transfer
  // is never a selectable option — it's always excluded from charts). Empty
  // array = no filter applied (all categories), matching prior behavior.
  const [categoryFilter, setCategoryFilter] = useState([]);
  const categoryOptions = useMemo(() => [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES], [config]);

  // Central setter for the year range: applies the from/to clamp and, when
  // the resulting span exceeds one year, nudges granularity to "Y" as a
  // sensible default (not a lock — the user can still pick M/Q/H afterwards
  // even with a multi-year range). Used by drag handles and the All/L3Y/YTD
  // preset buttons alike, so the rule lives in exactly one place.
  const applyYearRange = (from, to) => {
    setFromYear(from);
    setToYear(to);
    if (from && to && from !== to) setGranularity("Y");
    else if (from && to && from === to) setGranularity("M");
  };

  // Clamp: from can't pass to, and vice versa — each handle stops at the
  // other's position rather than dragging it along.
  const handleFromYear = (v) => {
    const next = toYearEff && v > toYearEff ? toYearEff : v;
    applyYearRange(next, toYearEff);
  };
  const handleToYear = (v) => {
    const next = fromYearEff && v < fromYearEff ? fromYearEff : v;
    applyYearRange(fromYearEff, next);
  };

  // All / L3Y / YTD presets, built from the available years + current date.
  const currentYear = String(new Date().getFullYear());
  const oldestYear = years.length ? years[years.length - 1] : currentYear;
  const newestYear = years.length ? years[0] : currentYear;
  const l3yFrom = (() => {
    const target = String(Number(currentYear) - 2);
    return target > oldestYear ? target : oldestYear;
  })();

  const rangePresets = [
    { v: "all", l: "All", from: oldestYear, to: newestYear },
    { v: "l3y", l: "Last 3 years", from: l3yFrom, to: currentYear },
    { v: "ytd", l: "YTD", from: currentYear, to: currentYear },
  ];
  const activePreset = rangePresets.find((p) => p.from === fromYearEff && p.to === toYearEff)?.v;

  // Filter transactions to the selected year range.
  const scopedByYear = useMemo(() => {
    if (!fromYearEff && !toYearEff) return transactions;
    return transactions.filter((t) => {
      const y = (t.date || "").slice(0, 4);
      if (fromYearEff && y < fromYearEff) return false;
      if (toYearEff && y > toYearEff) return false;
      return true;
    });
  }, [transactions, fromYearEff, toYearEff]);

  // Apply the category filter on top of the year-range scope. Transfer is
  // never in `categoryOptions`, so this can't accidentally re-include it;
  // `isTransfer` exclusion downstream (byBucket, CategoryStackedBarCard)
  // remains independent and intact.
  const scoped = useMemo(() => {
    if (categoryFilter.length === 0) return scopedByYear;
    return scopedByYear.filter((t) => categoryFilter.includes(t.category));
  }, [scopedByYear, categoryFilter]);

  // Category-only scope, ignoring the year-range filter — feeds the
  // Monthly Avg by Category card, which always shows every year.
  const scopedAllYears = useMemo(() => {
    if (categoryFilter.length === 0) return transactions;
    return transactions.filter((t) => categoryFilter.includes(t.category));
  }, [transactions, categoryFilter]);

  // Aggregate into buckets based on granularity.
  const byBucket = useMemo(() => {
    const map = new Map();
    for (const t of scoped) {
      if (isTransfer(t.category)) continue;
      const bk = bucketKey(t.date, granularity);
      if (!bk) continue;
      const entry = map.get(bk) || { bucket: bk, income: 0, expenses: 0 };
      const amt = Number(t.amount) || 0; // signed: refunds/clawbacks net out
      if (isIncome(t.category)) entry.income += amt;
      else entry.expenses += amt;
      map.set(bk, entry);
    }
    // Apply Math.abs to expenses so bars always show magnitude.
    // (Refunds/clawbacks already netted before abs.)
    const rows = [...map.values()].map((r) => ({ ...r, expenses: Math.abs(r.expenses) }));
    return rows.sort((a, b) => (a.bucket < b.bucket ? -1 : 1));
  }, [scoped, granularity]);

  if (transactions.length === 0) {
    return <Empty>No data to chart yet. {F.D4 && <button style={S.reviewLink} onClick={()=>go("import")}>Import transactions</button>}</Empty>;
  }

  // fmtK: format value as $X.XXK, respects hideValues. Values under $1K are
  // shown as a plain rounded dollar amount instead of e.g. "$0.1K".
  const fmtK = (v) => {
    if (hideValues) return "";
    const abs = Math.abs(Number(v) || 0);
    if (abs < 1000) return `$${Math.round(abs)}`;
    return `$${(abs / 1000).toFixed(1)}K`;
  };

  // Tooltip formatter that also handles the value sign (negative income is ok).
  const fmtKFull = (v) => {
    if (hideValues) return "•••••";
    const n = Number(v) || 0;
    const sign = n < 0 ? "-" : "";
    const abs = Math.abs(n);
    if (abs < 1000) return `${sign}$${Math.round(abs)}`;
    return `${sign}$${(abs / 1000).toFixed(1)}K`;
  };

  const rangeLabel =
    fromYearEff && toYearEff && fromYearEff !== toYearEff
      ? `${fromYearEff}–${toYearEff}`
      : fromYearEff || toYearEff || "All Time";

  // Year options for the range selectors (oldest first for the from/to order).
  const yearOptsAsc = [...years].sort((a, b) => (a < b ? -1 : 1));

  const categoryChip = (
    <HeaderFilter
      label="Category"
      value={categoryFilter}
      options={categoryOptions}
      onChange={setCategoryFilter}
      chip
    />
  );

  const granularitySwitch = (
    <div style={S.segmented}>
      {GRANULARITIES.map(({ v, l }) => (
        <button
          key={v}
          onClick={() => setGranularity(v)}
          style={{ ...S.segmentedBtn(granularity === v), padding: "5px 9px" }}
        >
          {l}
        </button>
      ))}
    </div>
  );

  // Chip label mirrors the active choice: a preset name when the range still
  // matches one, otherwise the literal span the slider was dragged to.
  const periodChipLabel =
    activePreset === "all"
      ? "All years"
      : activePreset === "l3y"
      ? "Last 3 years"
      : activePreset === "ytd"
      ? "YTD"
      : fromYearEff && toYearEff && fromYearEff !== toYearEff
      ? `${fromYearEff}–${toYearEff}`
      : fromYearEff || toYearEff || "All years";

  const periodChip = (
    <div ref={rangeAnchorRef} style={{ position: "relative" }}>
      <button
        onClick={() => setRangeOpen((o) => !o)}
        style={{ ...S.chipBtn(true), padding: "7px 11px" }}
        title="Filter by year range"
      >
        <span>{periodChipLabel}</span>
        <span style={{ fontSize: 9, opacity: 0.7 }}>▼</span>
      </button>
      <Popover open={rangeOpen} setOpen={setRangeOpen} anchorRef={rangeAnchorRef} style={{ minWidth: 264, padding: 12 }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {rangePresets.map(({ v, l, from, to }) => (
            <button
              key={v}
              onClick={() => applyYearRange(from, to)}
              style={{ ...S.chipBtn(activePreset === v), padding: "6px 12px", fontSize: 12 }}
            >
              {l}
            </button>
          ))}
        </div>
        <YearRangeSlider
          years={yearOptsAsc}
          fromYear={fromYearEff}
          toYear={toYearEff}
          onFromYear={handleFromYear}
          onToYear={handleToYear}
          trackStyle={{ margin: "26px 0 8px", maxWidth: "none", flex: "none" }}
        />
      </Popover>
    </div>
  );

  return (
    <div style={S.col}>
      {/* Trends controls, one row on every width (v1.75.0): category chip,
          year-range chip (presets + slider live in its popover) and the
          compact M/Q/H/Y granularity switch. Sticky to the top of <main> so
          the filters stay reachable while scrolling through the cards below
          (same sticky-against-the-scroll-parent pattern as importActionsBar). */}
      <div
        style={{
          position: "sticky",
          // `<main>` has 16px of top padding, which the sticky containment
          // rectangle treats as the stick point — without this offset the
          // bar snaps down by that 16px the instant you scroll, briefly
          // exposing the content behind it. Negative `top` cancels it out
          // (paired with the matching negative marginTop below) so the bar
          // stays flush against the app header the whole time.
          top: -16,
          zIndex: 5,
          marginLeft: -16,
          marginRight: -16,
          marginTop: -16,
          paddingLeft: 16,
          paddingRight: 16,
          paddingTop: 16,
          paddingBottom: 12,
          background: "rgba(11,13,16,0.96)",
          backdropFilter: "blur(20px) saturate(180%)",
          WebkitBackdropFilter: "blur(20px) saturate(180%)",
          borderBottom: "1px solid rgba(255,255,255,0.08)",
          display: "flex",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
          rowGap: 8,
        }}
      >
        {categoryChip}
        {periodChip}
        <div style={{ marginLeft: "auto", flexShrink: 0 }}>{granularitySwitch}</div>
      </div>

      {scoped.length === 0 ? <Empty>No data for {rangeLabel}. {F.D4 && <button style={S.reviewLink} onClick={()=>{setCategoryFilter([]);setFromYear("");setToYear("");}}>Clear filters</button>}</Empty> : null}
      <div style={F.D4 && isWide?S.columns:S.col}>

      <div style={{ ...S.card, padding: 0, overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px 0" }}>
          <h3 style={{ ...S.sectionTitle, margin: 0 }}>Income vs Expenses</h3>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: "#6b7280" }}>
              <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: "#34d399" }} />
              Income
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: "#6b7280" }}>
              <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: "#f87171" }} />
              Expenses
            </span>
          </div>
        </div>
        <div style={{ height: 280 }}>
          {byBucket.length === 0 ? (
            <Empty>No data to chart yet.</Empty>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byBucket} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.05)" />
                <XAxis dataKey="bucket" tick={{ fill: "#6b7280", fontSize: 10 }} tickLine={false} axisLine={false} {...bucketAxisProps(byBucket.map((r) => r.bucket), granularity, !isWide)} />
                <YAxis tick={{ fill: "#6b7280", fontSize: 10 }} tickLine={false} axisLine={false} tickFormatter={fmtK} width={56} />
                {!hideValues && (
                  <Tooltip
                    cursor={false}
                    position={{ y: 0 }}
                    content={<ChartTooltip fmtValue={fmtKFull} formatLabel={(v) => bucketLabel(v)} />}
                  />
                )}
                <Bar dataKey="income" name="Income" fill="#34d399" radius={[4, 4, 0, 0]} activeBar={{ fill: "#34d399", opacity: 0.75 }} />
                <Bar dataKey="expenses" name="Expenses" fill="#f87171" radius={[4, 4, 0, 0]} activeBar={{ fill: "#f87171", opacity: 0.75 }} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <MonthlyBarCard
        byBucket={byBucket}
        hideValues={hideValues}
        fmtK={fmtK}
        fmtKTooltip={fmtKFull}
        fmtBucketLabel={bucketLabel}
        granularity={granularity}
        isWide={isWide}
      />

      </div>
      <CategoryStackedBarCard
        scoped={scoped}
        granularity={granularity}
        hideValues={hideValues}
        fmtK={fmtK}
        fmtKFull={fmtKFull}
        isWide={isWide}
      />

      <MonthlyAvgByCategoryCard
        scopedAllYears={scopedAllYears}
        hideValues={hideValues}
        fmtK={fmtK}
        fmtKFull={fmtKFull}
      />

      <CompositionEvolutionCard
        scoped={scoped}
        granularity={granularity}
        hideValues={hideValues}
        isWide={isWide}
      />

      <YearInReviewCard
        transactions={transactions}
        years={years}
        hideValues={hideValues}
        fmtKFull={fmtKFull}
      />

      <ExpensesByMerchantCard
        transactions={transactions}
        years={years}
        config={config}
        hideValues={hideValues}
        isWide={isWide}
        onSaveMerchantOverrides={onSaveMerchantOverrides}
      />

      <DailyHeatmapCard scoped={scoped} hideValues={hideValues} isWide={isWide} />
    </div>
  );
}

// ===========================================================================
// YearInReviewCard — annual summary: KPIs vs previous year (YTD-aligned when
// the selected year is the current one — see cutoffMD below) + a per-category
// horizontal ranking with an Expense/Income toggle. Ignores the masthead
// year-range/granularity scope on purpose — it has its own year selector
// (default: latest year with data).
// ===========================================================================

// How many category rows the ranking shows before "Show N more".
const YIR_TOP_N = 10;

// Build the annual category ranking and attach a year-over-year comparison
// for every row. Callers are responsible for applying the same YTD cutoff to
// both arrays before passing them in, which keeps an in-progress year from
// being compared with all 12 months of the previous year.
export function buildYearCategoryBars(currentTxns, previousTxns, predicate) {
  const totals = (rows) => {
    const map = new Map();
    for (const t of rows) {
      if (isTransfer(t.category) || !predicate(t.category)) continue;
      map.set(t.category, (map.get(t.category) || 0) + (Number(t.amount) || 0));
    }
    return map;
  };
  const current = totals(currentTxns);
  const previous = totals(previousTxns);
  return [...current.entries()]
    .filter(([, value]) => value !== 0)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .map(([name, rawValue]) => {
      const value = Math.abs(rawValue);
      const previousValue = Math.abs(previous.get(name) || 0);
      return {
        name,
        value,
        fill: getCategoryColor(name),
        yoy: previousValue === 0 ? null : ((value - previousValue) / previousValue) * 100,
      };
    });
}

function YearInReviewCard({ transactions, years, hideValues, fmtKFull }) {
  const [yr, setYr] = useState(() => years[0] || "");
  const [view, setView] = useState("expense");
  const [expanded, setExpanded] = useState(false);
  // Keep the selection valid when data changes (e.g. first import).
  useEffect(() => {
    if (!years.includes(yr)) setYr(years[0] || "");
  }, [years, yr]);
  // A long expanded list shouldn't stay expanded when the ranking underneath
  // it changes to a different year / side of the ledger.
  useEffect(() => { setExpanded(false); }, [yr, view]);

  const review = useMemo(() => {
    if (!yr) return null;
    const inYear = (y) => transactions.filter((t) => (t.date || "").slice(0, 4) === y);
    const curYearTxns = inYear(yr);
    const cur = computeTotals(curYearTxns);
    const prevYear = String(Number(yr) - 1);
    const hasPrev = years.includes(prevYear);

    // When reviewing the CURRENT calendar year, a full-year comparison would
    // unfairly stack e.g. 7 months of this year against 12 of last year —
    // clip both sides to the same "day of year" cutoff (YTD vs YTD). A past
    // year (not the current one) compares full year vs full year, since it's
    // already complete on both sides.
    const isCurrentYear = yr === todayISO().slice(0, 4);
    const cutoffMD = isCurrentYear ? todayISO().slice(5, 10) : null; // "MM-DD" or no cutoff
    const withCutoff = (rows) =>
      cutoffMD ? rows.filter((t) => (t.date || "").slice(5, 10) <= cutoffMD) : rows;

    const prevYearTxns = hasPrev ? withCutoff(inYear(prevYear)) : [];
    const prev = hasPrev ? computeTotals(prevYearTxns) : null;
    const curForCompare = cutoffMD ? computeTotals(withCutoff(curYearTxns)) : cur;

    // Per-category totals for the selected year, split by income/expense so
    // the toggle can show either side without mixing scales. Sorted by
    // magnitude descending — the full list; the ranking below shows the top
    // 10 and folds the rest behind "Show N more" (v1.75.0, replacing the old
    // "everything past #9 lumped into Other" bucket, which collided with the
    // real "Other" category).
    const currentComparisonTxns = withCutoff(curYearTxns);
    const buildBars = (predicate) => buildYearCategoryBars(
      currentComparisonTxns,
      prevYearTxns,
      predicate
    );

    return {
      cur, prev, prevYear, isCurrentYear,
      expenseBars: buildBars((c) => !isIncome(c)),
      incomeBars: buildBars((c) => isIncome(c)),
      curForCompare,
    };
  }, [transactions, years, yr]);

  if (!review) return null;
  const { cur, prev, prevYear, isCurrentYear, expenseBars, incomeBars, curForCompare } = review;
  const pct = (c, p) => (p ? ((c - p) / Math.abs(p)) * 100 : null);
  const fmtPct = (p) => (p == null ? "—" : `${p > 0 ? "+" : ""}${p.toFixed(0)}%`);
  // Coluna Y/Y do ranking tem largura fixa (38px): limita a ±999% pra não invadir a coluna Amount.
  const fmtPctCol = (p) => (p != null && Math.abs(p) > 999 ? (p > 0 ? ">999%" : "<-999%") : fmtPct(p));
  const kpis = [
    { lbl: "Income", val: cur.income, p: prev ? pct(curForCompare.income, prev.income) : null, color: "#34d399", higherIsGood: true },
    { lbl: "Expenses", val: cur.expenses, p: prev ? pct(-curForCompare.expenses, -prev.expenses) : null, color: "#f87171", higherIsGood: false },
    { lbl: "Net", val: cur.net, p: prev ? pct(curForCompare.net, prev.net) : null, color: cur.net >= 0 ? "#34d399" : "#f87171", higherIsGood: true },
  ];
  const bars = view === "income" ? incomeBars : expenseBars;
  const maxBar = bars.length ? bars[0].value : 0;
  const visibleBars = expanded ? bars : bars.slice(0, YIR_TOP_N);
  const hiddenCount = bars.length - visibleBars.length;

  return (
    <div style={{ ...S.card, padding: 0, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px 0", flexWrap: "wrap", gap: 8 }}>
        <h3 style={{ ...S.sectionTitle, margin: 0 }}>
          {view === "income" ? "Income" : "Expenses"} by category
        </h3>
        <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
          <select
            value={yr}
            onChange={(e) => setYr(e.target.value)}
            aria-label="Year"
            style={{ ...S.chipSelect(false), padding: "3px 24px 3px 9px", fontSize: 11 }}
          >
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <span style={S.chipSelectArrow}>▼</span>
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, padding: "12px 16px 0" }}>
        {kpis.map(({ lbl, val, p, color, higherIsGood }) => (
          <div key={lbl} style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 9, color: "#8b94a3", fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4 }}>{lbl}</div>
            <div style={{ fontSize: 14, fontWeight: 700, color, marginTop: 2, whiteSpace: "nowrap" }}>
              {hideValues ? "•••••" : usd0.format(val)}
            </div>
            {prev && !hideValues && (
              <div style={{ fontSize: 10, marginTop: 1, color: p == null ? "#6b7280" : (p > 0) === higherIsGood ? "#34d399" : "#f87171" }}>
                {fmtPct(p)} vs {isCurrentYear ? `${prevYear} YTD` : prevYear}
              </div>
            )}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", padding: "10px 16px 0" }}>
        <div style={S.segmented}>
          <button onClick={() => setView("expense")} style={S.segmentedBtn(view === "expense")}>Expense</button>
          <button onClick={() => setView("income")} style={S.segmentedBtn(view === "income")}>Income</button>
        </div>
      </div>
      {/* Horizontal ranking — plain HTML/CSS bars (v1.75.0). recharts' vertical
          bars needed 45°-rotated labels to fit a phone and still overlapped;
          a label / track / value row reads at any width. */}
      {bars.length === 0 ? (
        <Empty>No {view} categories for {yr}.</Empty>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 9, padding: "12px 16px 14px" }}>
          {/* Column legend replaces the old two-line-per-row layout (v1.75.2):
              "Amount" / "Y/Y" (or "YTD Y/Y" for the current, clipped year)
              sit once above the list instead of repeating on every row. */}
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: -2 }}>
            <span style={{ width: 72, flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }} />
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
              <span style={{ width: 50, textAlign: "right", fontSize: 9, fontWeight: 600, color: "#6b7280", textTransform: "uppercase", letterSpacing: 0.4 }}>
                Amount
              </span>
              <span style={{ width: 38, textAlign: "right", fontSize: 9, fontWeight: 600, color: "#6b7280", textTransform: "uppercase", letterSpacing: 0.4, whiteSpace: "nowrap" }}>
                {isCurrentYear ? "YTD Y/Y" : "Y/Y"}
              </span>
            </div>
          </div>
          {visibleBars.map(({ name, value, fill, yoy }) => (
            <div key={name} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12 }}>
              <span
                title={name}
                style={{ width: 72, flexShrink: 0, color: "#cbd5e1", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
              >
                {name}
              </span>
              <div style={{ flex: 1, minWidth: 0, height: 14, borderRadius: 4, background: "rgba(255,255,255,0.05)", overflow: "hidden" }}>
                <div
                  style={{
                    width: `${maxBar > 0 ? Math.max(2, (value / maxBar) * 100) : 0}%`,
                    height: "100%",
                    borderRadius: 4,
                    background: fill,
                  }}
                />
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                <span style={{ width: 50, textAlign: "right", color: "#8b94a3", fontVariantNumeric: "tabular-nums" }}>
                  {hideValues ? "•••" : fmtKFull(value)}
                </span>
                <span
                  title={`${isCurrentYear ? `Year over year through today's date vs ${prevYear}` : `Year over year vs ${prevYear}`}${yoy != null && Math.abs(yoy) > 999 && !hideValues ? ` (${fmtPct(yoy)})` : ""}`}
                  style={{
                    width: 38,
                    textAlign: "right",
                    fontSize: 10,
                    fontWeight: 700,
                    fontVariantNumeric: "tabular-nums",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    color: hideValues || yoy == null || yoy === 0 ? "#6b7280" : (yoy > 0) === (view === "income") ? "#34d399" : "#f87171",
                  }}
                >
                  {hideValues ? "•••" : fmtPctCol(yoy)}
                </span>
              </div>
            </div>
          ))}
          {(hiddenCount > 0 || expanded) && (
            <div style={{ textAlign: "center", marginTop: 3 }}>
              <button onClick={() => setExpanded((v) => !v)} style={{ ...S.linkBtn, padding: "8px 12px" }}>
                {expanded ? "Show less" : `Show ${hiddenCount} more`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ===========================================================================
// Expenses by merchant — independent annual/category filters, like the
// category ranking above. Merchant names reuse the import normalization so
// store/order numbers and payment-processor prefixes don't split the ranking.
// ===========================================================================

const MERCHANT_TOP_N = 10;

export function buildMerchantExpenseBars(transactions, year, category = "All", asOf = todayISO(), groups = null) {
  const merchantGroups = groups || buildTransactionMerchantGroups(transactions
    .filter((t) => !isTransfer(t.category) && !isIncome(t.category)));
  const totals = new Map();
  const previous = new Map();
  const previousYear = String(Number(year) - 1);
  const cutoffMD = year === asOf.slice(0, 4) ? asOf.slice(5, 10) : null;
  for (const t of transactions) {
    if (isTransfer(t.category) || isIncome(t.category)) continue;
    const current = matchPeriod(t.date, year, "All");
    if (!current && !matchPeriod(t.date, previousYear, "All")) continue;
    if (cutoffMD && (t.date || "").slice(5, 10) > cutoffMD) continue;
    if (category !== "All" && t.category !== category) continue;
    const amount = Number(t.amount);
    if (!Number.isFinite(amount)) continue;
    const name = merchantForTransaction(t, merchantGroups);
    const target = current ? totals : previous;
    target.set(name, (target.get(name) || 0) + amount);
  }
  // Net signed refunds against purchases BEFORE converting spend to a
  // positive display value. A net credit isn't spending and isn't ranked.
  return [...totals.entries()]
    .filter(([, amount]) => amount < 0)
    .map(([name, amount]) => {
      const value = -amount;
      const previousValue = -(previous.get(name) || 0);
      return { name, value, yoy: previousValue > 0 ? ((value - previousValue) / previousValue) * 100 : null };
    })
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}

function ExpensesByMerchantCard({ transactions, years, config, hideValues, isWide, onSaveMerchantOverrides }) {
  const [year, setYear] = useState("");
  const [category, setCategory] = useState("All");
  const [expanded, setExpanded] = useState(false);
  const {open}=React.useContext(Navigation);
  const [editingMerchant, setEditingMerchant] = useState(null);
  const closeMerchantEditor = useCallback(() => setEditingMerchant(null), []);
  const effectiveYear = years.includes(year) ? year : years[0] || "";
  const categories = useMemo(() => [...new Set([
    ...EXPENSE_CATEGORIES,
    ...transactions.map((t) => t.category).filter(Boolean),
  ])].filter((c) => !isTransfer(c) && !isIncome(c)).sort(), [transactions, config]);
  const effectiveCategory = categories.includes(category) ? category : "All";
  // Build one identity map across all years/categories so changing a filter
  // cannot change how a merchant is matched to its prior-year counterpart.
  const merchantGroups = useMemo(() => buildTransactionMerchantGroups(transactions
    .filter((t) => !isTransfer(t.category) && !isIncome(t.category)), config?.merchantOverrides), [transactions, config]);
  const merchantDetails = useMemo(() => {
    const groups = new Map();
    const accountRuleCounts = new Map();
    for (const t of transactions) {
      if (isTransfer(t.category) || isIncome(t.category)) continue;
      const description = String(t.description || "");
      const name = merchantForTransaction(t, merchantGroups);
      if (!groups.has(name)) groups.set(name, new Map());
      // Account-assigned rows cannot create description-wide corrections,
      // which would also affect matching descriptions on another card.
      if (merchantFromAccount(t)) { accountRuleCounts.set(name, (accountRuleCounts.get(name) || 0) + 1); continue; }
      const members = groups.get(name);
      members.set(description, (members.get(description) || 0) + 1);
    }
    return { groups, accountRuleCounts };
  }, [transactions, merchantGroups, config]);
  const merchantMembers = merchantDetails.groups;
  const asOf = todayISO();
  const bars = useMemo(
    () => buildMerchantExpenseBars(transactions, effectiveYear, effectiveCategory, asOf, merchantGroups),
    [transactions, effectiveYear, effectiveCategory, asOf, merchantGroups, config]
  );
  useEffect(() => { setExpanded(false); }, [effectiveYear, effectiveCategory]);

  const visibleBars = expanded ? bars : bars.slice(0, MERCHANT_TOP_N);
  const hiddenCount = bars.length - visibleBars.length;
  const maxBar = bars[0]?.value || 0;
  const isCurrentYear = effectiveYear === asOf.slice(0, 4);
  const formatYoy = (value) => value == null ? "—" : Math.abs(value) > 999 ? (value > 0 ? ">999%" : "<-999%") : `${value > 0 ? "+" : ""}${value.toFixed(0)}%`;

  return (
    <section style={{ ...S.card, ...S.merchantCard }} aria-label="Expenses by merchant">
      <div style={S.merchantHeader}>
        <h3 style={{ ...S.sectionTitle, ...S.merchantTitle }}>Expenses by merchant</h3>
        <div style={S.merchantYearWrap}>
          <select
            value={effectiveYear}
            onChange={(e) => setYear(e.target.value)}
            aria-label="Merchant year"
            style={{ ...S.chipSelect(false), ...S.merchantYearSelect }}
          >
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <span style={S.chipSelectArrow}>▼</span>
        </div>
      </div>
      <div style={S.merchantFilters}>
        <SingleCategoryFilter
          value={effectiveCategory}
          options={categories}
          setValue={setCategory}
          isWide={isWide}
        />
      </div>
      <p style={S.merchantHint}>Select a merchant to edit its group.{F.F3?" Tap its amount to review entries.":""}</p>
      {bars.length === 0 ? (
        <Empty>No merchant expenses for {effectiveCategory === "All" ? "all categories" : effectiveCategory} in {effectiveYear}.</Empty>
      ) : (
        <div style={S.merchantRanking}>
          <div style={{ ...S.merchantRow, ...S.merchantColumns }}>
            <span style={S.merchantName}>Merchant</span>
            <span style={S.merchantColumnSpacer} />
            <span style={S.merchantAmount}>Amount</span>
            <span style={S.merchantYoyHeading}>{isCurrentYear ? "YTD Y/Y" : "Y/Y"}</span>
          </div>
          {visibleBars.map(({ name, value, yoy }) => (
            <div key={name} style={S.merchantRow}>
              <button type="button" title={name} aria-label={`Edit merchant ${name}`} onClick={() => setEditingMerchant(name)} style={{ ...S.merchantName, ...S.merchantNameButton }}>{name}</button>
              <div style={S.merchantTrack}>
                <div style={S.merchantBar((value / maxBar) * 100)} />
              </div>
              {F.F3 ? <button style={{...S.reviewLink,...S.merchantAmount,padding:0}} aria-label={"View transactions for "+name} onClick={()=>open(name+" · "+effectiveYear,transactions.filter(t=>
                !isIncome(t.category)&&!isTransfer(t.category)&&t.date.startsWith(effectiveYear+"-")&&(!isCurrentYear||t.date<=asOf)&&
                (effectiveCategory==="All"||effectiveCategory===t.category)&&merchantForTransaction(t,merchantGroups)===name
              ))}>{hideValues?"•••••":usd.format(value)} ›</button> : <span style={S.merchantAmount}>{hideValues ? "•••••" : usd.format(value)}</span>}
              <span
                style={S.merchantYoy(hideValues ? null : yoy)}
                title={hideValues ? undefined : `${isCurrentYear ? `Through ${asOf.slice(5)} vs` : "Year over year vs"} ${Number(effectiveYear) - 1}${yoy == null ? ": no prior spending" : `: ${yoy > 0 ? "+" : ""}${yoy.toFixed(1)}%`}`}
              >
                {hideValues ? "•••" : formatYoy(yoy)}
              </span>
            </div>
          ))}
          {(hiddenCount > 0 || expanded) && (
            <button onClick={() => setExpanded((v) => !v)} style={{ ...S.linkBtn, ...S.merchantMore }} aria-expanded={expanded}>
              {expanded ? "Show less" : `Show ${hiddenCount} more`}
            </button>
          )}
        </div>
      )}
      {editingMerchant !== null && (
        <MerchantGroupEditor
          name={editingMerchant}
          members={merchantMembers.get(editingMerchant) || new Map()}
          groups={merchantMembers}
          overrides={config?.merchantOverrides || {}}
          accountRuleCount={merchantDetails.accountRuleCounts.get(editingMerchant) || 0}
          onSave={onSaveMerchantOverrides}
          onClose={closeMerchantEditor}
        />
      )}
    </section>
  );
}

function MerchantGroupEditor({ name, members, groups, overrides, accountRuleCount = 0, onSave, onClose }) {
  const [selected, setSelected] = useState(() => new Set(members.keys()));
  const [target, setTarget] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dialogRef = useRef(null);
  const nameRef = useRef(null);
  const savingRef = useRef(false);
  savingRef.current = saving;
  const optionsId = React.useId();
  useEffect(() => {
    const prior = document.activeElement;
    (nameRef.current || dialogRef.current?.querySelector("button") || dialogRef.current)?.focus();
    const keydown = (event) => {
      if (event.key === "Escape" && !savingRef.current) onClose();
      if (event.key !== "Tab") return;
      const nodes = [...dialogRef.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled)')];
      if (nodes.length === 0) { event.preventDefault(); dialogRef.current.focus(); return; }
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", keydown);
    return () => { document.removeEventListener("keydown", keydown); prior?.focus(); };
  }, [onClose]);
  useEffect(() => { if (saving) dialogRef.current?.focus(); }, [saving]);

  const submit = async (automatic = false) => {
    if (selected.size === 0 || (!automatic && !target.trim())) return;
    setError("");
    let next = { ...overrides };
    const merchant = target.trim().toUpperCase();
    if (!automatic && merchant.length > 100) {
      setError("Merchant name must be 100 characters or fewer.");
      return;
    }
    if (automatic) {
      for (const description of selected) delete next[description];
    } else {
      next = mergeMerchantGroupOverrides(overrides, selected, merchant, groups);
    }
    const clean = sanitizeMerchantOverrides(next);
    if (!automatic && [...selected].some((description) => clean[description] !== merchant)) {
      setError("One of these descriptions cannot be saved as a grouping rule.");
      return;
    }
    setSaving(true);
    try {
      await onSave(clean);
      onClose();
    } catch (err) {
      setError(err.message || "Could not save merchant grouping. Try again.");
      setSaving(false);
    }
  };

  return createPortal(
    <div style={S.modalOverlay} onClick={() => { if (!saving) onClose(); }}>
      <div ref={dialogRef} tabIndex={-1} style={{ ...S.modalCard, ...S.merchantEditor }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Edit merchant group">
        <div style={S.merchantEditorHeader}>
          <h3 style={S.merchantEditorTitle}>Edit merchant group</h3>
          <button type="button" aria-label="Close merchant editor" disabled={saving} onClick={onClose} style={S.linkBtn}><X size={18} /></button>
        </div>
        {accountRuleCount > 0 && <p style={S.merchantEditorHelp}>{accountRuleCount} {accountRuleCount === 1 ? "transaction is" : "transactions are"} always grouped as {name} by account. {members.size > 0 ? "The descriptions below apply to other accounts." : "This group is assigned by the account rule."}</p>}
        {members.size > 0 && <>
        <p style={S.merchantEditorHelp}>Select descriptions to move together. Choose an existing merchant or enter a new name to separate them. Applies to matching descriptions across all years and categories.</p>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} style={S.merchantEditorForm}>
          <label style={S.merchantEditorLabel} htmlFor={`${optionsId}-name`}>Merchant name</label>
          <input id={`${optionsId}-name`} ref={nameRef} list={optionsId} value={target} maxLength={100} onChange={(e) => setTarget(e.target.value)} disabled={saving} style={S.input} required />
          <datalist id={optionsId}>{[...groups.keys()].sort().map((merchant) => <option key={merchant} value={merchant} />)}</datalist>
          <div style={S.merchantSelectionControls}>
            <span>{selected.size} of {members.size} descriptions selected</span>
            <button type="button" style={S.linkBtn} disabled={saving} onClick={() => setSelected(selected.size === members.size ? new Set() : new Set(members.keys()))}>{selected.size === members.size ? "Clear selection" : "Select all"}</button>
          </div>
          <div style={S.merchantDescriptions}>
            {[...members.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([description, count]) => (
              <label key={description} style={S.merchantDescription}>
                <input type="checkbox" aria-label={description || "No description"} checked={selected.has(description)} disabled={saving} onChange={() => setSelected((prev) => { const next = new Set(prev); if (next.has(description)) next.delete(description); else next.add(description); return next; })} style={S.checkbox} />
                <span style={S.merchantDescriptionText}>{description || "(No description)"}<span style={S.merchantDescriptionCount}>{count} {count === 1 ? "transaction" : "transactions"}{Object.hasOwn(overrides, description) ? " · Custom" : ""}</span></span>
              </label>
            ))}
          </div>
          {error && <p role="alert" style={S.merchantEditorError}>{error}</p>}
          <div style={S.merchantEditorActions}>
            <button type="button" onClick={() => submit(true)} disabled={saving || selected.size === 0} style={S.secondaryBtn}>Use automatic grouping</button>
            <button type="submit" disabled={saving || selected.size === 0 || !target.trim()} style={S.primaryBtn}>{saving ? "Saving…" : "Save grouping"}</button>
          </div>
        </form>
        </>}
      </div>
    </div>, document.body
  );
}

// Line-art icon per category, styled to match the header's glass tile
// (white stroke on a colored gradient) instead of the flat emoji.
const CAT_ICON = {
  "Car": Car, "Dog": Dog, "Entertainment": Clapperboard, "Fuel": Fuel,
  "Groceries": ShoppingCart, "Home": Home, "Medical": Pill, "Mobile Phone": Smartphone,
  "Mortgage": Landmark, "Other": Package, "Restaurant": UtensilsCrossed, "Services": Wrench,
  "Shopping": ShoppingBag, "Transport": Bus, "Travel": Plane, "Utilities": Lightbulb,
  "Salary": Banknote, "Bonus": Gift, "Bela Income": Coins, "Other Income": Coins,
};
function catIcon(cat) { return CAT_ICON[cat] ?? Tag; }

// Shared download helper — creates an object URL for a Blob, triggers a
// browser download via a throwaway <a>, then revokes the URL. Module-level
// (not tied to any single component) so both the Transactions tab (CSV
// export) and the Settings tab (JSON backup) can reuse it without
// duplicating the same 6 lines.
function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

// Maps category name → a stable color from CATEGORY_COLORS palette
function catDotColor(cat) {
  if (!cat) return "#8b94a3";
  let h = 0;
  for (let i = 0; i < cat.length; i++) h = (h * 31 + cat.charCodeAt(i)) & 0xffff;
  return CATEGORY_COLORS[h % CATEGORY_COLORS.length];
}

// Resolves a category's color: prefer the curated map, fallback to the hash-based color
function getCategoryColor(cat) {
  return CATEGORY_COLOR_MAP[cat] || catDotColor(cat);
}

// Rounded category tile (colored gradient + line-art icon), shared by the
// Home "By category" list and every mobile transaction row so both read as
// the same object. `size` drives the icon size proportionally.
function CategoryAvatar({ cat, size = 32 }) {
  const color = getCategoryColor(cat);
  return (
    <div
      style={{
        width: size, height: size, borderRadius: 10, flexShrink: 0,
        background: `linear-gradient(135deg, rgba(255,255,255,0.25), rgba(255,255,255,0) 60%), linear-gradient(135deg, ${color} 0%, ${color}99 100%)`,
        display: "grid", placeItems: "center",
        boxShadow: `0 2px 8px ${color}59, inset 0 1px 1px rgba(255,255,255,0.3)`,
      }}
    >
      {React.createElement(catIcon(cat), { size: Math.round(size * 0.47), color: "#fff" })}
    </div>
  );
}

// ===========================================================================
// Transactions list
// ===========================================================================

function Transactions({ transactions, money, hideValues, isWide, onDelete, onUpdate, onDeleteSelected, onUpdateMany }) {
  const [catFilter, setCatFilter] = useState([]);
  const [acctFilter, setAcctFilter] = useState([]);
  const [typeFilter, setTypeFilter] = useState([]);
  const [query, setQuery] = useState("");
  const [year, setYear] = useState("All");
  const [month, setMonth] = useState("All");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [editing, setEditing] = useState(null);
  // Mobile: collapsible filter panel + opt-in multi-select mode.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);

  // Bulk-select state. Desktop rows always carry a checkbox; on mobile they
  // only appear once `selectMode` is on ("Select" in the summary row). The
  // bulk-edit bar appears as soon as anything is selected, either way.
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [bulkCat, setBulkCat] = useState("");
  const [bulkAcct, setBulkAcct] = useState("");
  // Date column-header / chip filter: multi-select years and/or months.
  // From/To (day-level) stay above the table for both platforms.
  const [dateYears, setDateYears] = useState([]);
  const [dateMonths, setDateMonths] = useState([]);

  // Lazy-loading state: how many filtered rows are currently rendered.
  const [visibleCount, setVisibleCount] = useState(75);
  const sentinelRef = useRef(null);

  const years = useMemo(() => availableYears(transactions), [transactions]);

  // Distinct values present in the data — drive the column-header filters.
  const acctOptions = useMemo(
    () => [...new Set(transactions.map((t) => t.account || "Unassigned"))].sort(),
    [transactions]
  );
  const catOptions = useMemo(
    () => [...new Set(transactions.map((t) => t.category).filter(Boolean))].sort(),
    [transactions]
  );

  const exportRows = (filteredArr) =>
    filteredArr.map((t) => ({
      date: t.date,
      description: t.description,
      amount: t.amount,
      category: t.category,
      account: t.account,
    }));

  const handleExportCSV = (filteredArr) => {
    const rows = exportRows(filteredArr);
    const csv = Papa.unparse(rows);
    triggerDownload(new Blob([csv], { type: "text/csv;charset=utf-8" }), "household-transactions.csv");
  };

  const toggleRowSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = (filteredArr, checked) => {
    if (checked) {
      setSelectedIds(new Set(filteredArr.map((t) => t.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const handleConfirmDelete = () => {
    onDeleteSelected([...selectedIds]);
    setSelectedIds(new Set());
    setConfirmDelete(false);
  };

  // Bulk-apply category/account/transfer to the current selection, then clear
  // the selection so the bulk bar collapses and the action reads as "done".
  const applyBulk = (patch) => {
    if (selectedIds.size === 0) return;
    onUpdateMany([...selectedIds], patch);
    setSelectedIds(new Set());
  };

  // Inline category/account edit from the table row / mobile card dropdown
  // (as opposed to the full EditModal). Same fix as the Import preview's
  // setCategoryOverride and EditModal's submit below: a manual category pick
  // invalidates whatever classifier (rule/memory) produced the OLD category
  // — otherwise isMemoryTrainableRow (src/ledger.js) would keep excluding a
  // genuine correction from training because the row still says 'learned'.
  const handleInlineChange = (t, patch) => {
    const next = { ...t, ...patch };
    if (patch.category !== undefined && patch.category !== t.category) {
      next.categorySource = undefined;
      next.categoryConfidence = undefined;
      next.categoryReason = undefined;
    }
    onUpdate(next);
  };

  // Closes the loop for a row that was never touched during import review
  // (the intended review point — see ImportTransactions): 'learned' rows
  // otherwise stay 'learned' — and excluded from future training, see
  // isMemoryTrainableRow — indefinitely, with no other way to promote them.
  // Confirming doesn't change the category, only its provenance.
  const confirmLearned = (id) => {
    const t = transactions.find((x) => x.id === id);
    if (!t || t.categorySource !== "learned") return;
    onUpdate({ ...t, categorySource: "confirmed" });
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Defensive de-dupe by id before anything else: two transaction objects
    // sharing the same `id` (e.g. a stale duplicate left over from an old
    // import/merge edge case) collide as the React `key` on <tr>/<TxnAuditCard>
    // below. With a duplicate key, the reconciler can keep a stale DOM node
    // (and its already-rendered <select> value) for one of the two rows
    // instead of updating it — which showed up as a row passing the Account
    // filter (its real `t.account` matched) while visually still displaying a
    // sibling row's account. Keeping the LAST occurrence (closest to what a
    // Map-based merge/save would naturally produce) makes every rendered key
    // unique again, independent of whatever produced the duplicate upstream.
    const deduped = [...new Map(transactions.map((t) => [t.id, t])).values()];
    return deduped
      .filter((t) => (catFilter.length === 0 ? true : catFilter.includes(t.category)))
      .filter((t) => (acctFilter.length === 0 ? true : acctFilter.includes(t.account || "Unassigned")))
      .filter((t) => (typeFilter.length === 0 ? true : typeFilter.includes(txnType(t.category))))
      .filter((t) => matchPeriod(t.date, year, month))
      .filter((t) => {
        // From/To filter by day on both platforms.
        if (from && (t.date || "") < from) return false;
        if (to && (t.date || "") > to) return false;
        // Date-header / chip filter: year+month pairs, keyed as "YYYY-MM" —
        // both platforms. Checking a year selects all of its month keys.
        const ym = (t.date || "").slice(0, 7);
        if (dateMonths.length && !dateMonths.includes(ym)) return false;
        return true;
      })
      .filter((t) =>
        q
          ? `${t.description || ""} ${t.category || ""} ${t.account || ""}`
              .toLowerCase()
              .includes(q)
          : true
      )
      .map((t, i) => ({ t, i }))
      // Tie-break by original index (stable) so same-date rows keep a fixed
      // relative order across re-renders instead of reshuffling — `.sort` is
      // not guaranteed stable-independent of engine, and same-date groups are
      // common (e.g. a batch import) where visible reordering reads as a bug.
      .sort((a, b) => (a.t.date < b.t.date ? 1 : a.t.date > b.t.date ? -1 : a.i - b.i))
      .map(({ t }) => t);
  }, [transactions, catFilter, acctFilter, typeFilter, query, year, month, from, to, dateYears, dateMonths, isWide]);

  // Bulk version — respects the CURRENT filters (`filtered`, not just the
  // lazy-loaded `visible` window), same "acts on everything matching, not
  // just what's rendered" semantics as the other bulk actions on this tab.
  const learnedCount = useMemo(
    () => filtered.filter((t) => t.categorySource === "learned").length,
    [filtered]
  );
  const confirmAllVisibleLearned = () => {
    const ids = filtered.filter((t) => t.categorySource === "learned").map((t) => t.id);
    if (ids.length === 0) return;
    onUpdateMany(ids, { categorySource: "confirmed" });
  };

  // Reset visible window whenever filters change.
  useEffect(() => {
    setVisibleCount(75);
  }, [filtered]);

  // IntersectionObserver: load 50 more rows when the sentinel enters the viewport.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setVisibleCount((prev) => prev + 50);
        }
      },
      { rootMargin: "200px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [filtered]); // re-bind whenever filtered changes (sentinel may remount)

  // Audit summary for the filtered set.
  const summary = useMemo(() => {
    let income = 0, expenses = 0, transfer = 0;
    for (const t of filtered) {
      const raw = Number(t.amount) || 0;
      if (isTransfer(t.category)) transfer += Math.abs(raw);
      else if (isIncome(t.category)) income += raw; // signed: refunds/clawbacks net out
      else expenses += raw;
    }
    return { income, expenses, transfer };
  }, [filtered]);

  const hasFilters =
    catFilter.length > 0 ||
    acctFilter.length > 0 ||
    typeFilter.length > 0 ||
    query ||
    year !== "All" ||
    month !== "All" ||
    from ||
    to ||
    dateYears.length > 0 ||
    dateMonths.length > 0;

  const clearFilters = () => {
    setCatFilter([]);
    setAcctFilter([]);
    setTypeFilter([]);
    setQuery("");
    setYear("All");
    setMonth("All");
    setFrom("");
    setTo("");
    setDateYears([]);
    setDateMonths([]);
  };

  const allSelected = filtered.length > 0 && filtered.every((t) => selectedIds.has(t.id));

  // Slice to the currently-visible window (lazy load). All totals/selection
  // logic above continues to operate on the full `filtered` array.
  const visible = filtered.slice(0, visibleCount);

  // Group mobile transactions by date for section headers — only visible rows.
  const groupedByDate = useMemo(() => {
    const groups = [];
    let lastDate = null;
    for (const t of visible) {
      if (t.date !== lastDate) {
        groups.push({ date: t.date, txns: [t] });
        lastDate = t.date;
      } else {
        groups[groups.length - 1].txns.push(t);
      }
    }
    return groups;
  }, [visible]);

  // Abbreviated money format for the one-line audit summary, e.g. "$6.4K" /
  // "-$1.2M". Respects the hideValues eye toggle the same way `money` does.
  const moneyShortK = useCallback(
    (n) => {
      if (hideValues) return "•••••";
      const v = n || 0;
      const sign = v < 0 ? "-" : "";
      const abs = Math.abs(v);
      if (abs < 1000) return `${sign}$${Math.round(abs)}`;
      if (abs < 1000000) return `${sign}$${(abs / 1000).toFixed(1)}K`;
      return `${sign}$${(abs / 1000000).toFixed(1)}M`;
    },
    [hideValues]
  );

  // One removable chip per ACTIVE filter group (type / account / category /
  // date). Also drives the numeric badge on the filter-panel button — the
  // free-text query isn't counted (it's already visible in the search box).
  const activeFilterChips = useMemo(() => {
    const chips = [];
    const many = (arr, noun) => (arr.length === 1 ? arr[0] : `${arr.length} ${noun}`);
    if (typeFilter.length) chips.push({ key: "type", label: many(typeFilter, "types"), clear: () => setTypeFilter([]) });
    if (acctFilter.length) chips.push({ key: "acct", label: many(acctFilter, "accounts"), clear: () => setAcctFilter([]) });
    if (catFilter.length) chips.push({ key: "cat", label: many(catFilter, "categories"), clear: () => setCatFilter([]) });
    const dateActive =
      dateMonths.length > 0 || dateYears.length > 0 || !!from || !!to || year !== "All" || month !== "All";
    if (dateActive) {
      let label;
      if (dateMonths.length === 1) {
        label = new Date(`${dateMonths[0]}-01T00:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" });
      } else if (dateYears.length === 1 && dateMonths.length === 12) {
        label = String(dateYears[0]);
      } else if (dateMonths.length > 1) {
        label = `${dateMonths.length} months`;
      } else if (from || to) {
        label = `${from || "…"} → ${to || "…"}`;
      } else {
        label = periodLabel(year, month);
      }
      chips.push({
        key: "date",
        label,
        clear: () => { setDateMonths([]); setDateYears([]); setFrom(""); setTo(""); setYear("All"); setMonth("All"); },
      });
    }
    return chips;
  }, [typeFilter, acctFilter, catFilter, dateMonths, dateYears, from, to, year, month]);

  // Select mode (mobile): checkboxes stay hidden until the user opts in via
  // the "Select" button; leaving the mode also drops the current selection.
  const toggleSelectMode = () => {
    if (selectMode) {
      setSelectMode(false);
      setSelectedIds(new Set());
    } else {
      setSelectMode(true);
    }
  };

  return (
    <div style={S.txnTab}>
      {/* Fixed controls (capped at half the height, scroll internally if
          taller) over a list that owns the rest of the space and scrolls. */}
      <div style={S.txnControls}>
      {/* Search box + filter panel toggle */}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ ...S.searchWrap, flex: 1, minWidth: 0 }}>
          <Search size={16} color="#8b94a3" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            style={S.searchInput}
          />
          {query ? (
            <button onClick={() => setQuery("")} style={S.deleteBtn} title="Clear search">
              <X size={15} />
            </button>
          ) : null}
        </div>
        {!isWide && (
          <div style={{ position: "relative", flexShrink: 0 }}>
            <button
              onClick={() => setFiltersOpen((o) => !o)}
              style={S.filterToggleBtn(filtersOpen || activeFilterChips.length > 0)}
              title="Filters"
              aria-label="Filters"
              aria-expanded={filtersOpen}
            >
              <SlidersHorizontal size={18} />
            </button>
            {activeFilterChips.length > 0 ? (
              <span style={S.filterCountBadge}>{activeFilterChips.length}</span>
            ) : null}
          </div>
        )}
      </div>

      {/* Collapsible filter panel — mobile only (desktop uses the
          column-header filters inside the table) */}
      {!isWide && filtersOpen && (
        <div style={S.txnFilterPanel}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <HeaderFilter chip label="Type" value={typeFilter} options={["Income", "Expense", "Transfer"]} onChange={setTypeFilter} />
            <HeaderFilter chip label="Account" value={acctFilter} options={acctOptions} onChange={setAcctFilter} />
            <HeaderFilter chip label="Category" value={catFilter} options={catOptions} onChange={setCatFilter} />
            <DateHeaderFilter chip years={years} dateYears={dateYears} setDateYears={setDateYears} dateMonths={dateMonths} setDateMonths={setDateMonths} from={from} setFrom={setFrom} to={to} setTo={setTo} />
          </div>
          {hasFilters ? (
            <button onClick={clearFilters} style={{ ...S.linkBtn, alignSelf: "flex-start" }}>
              Clear all filters
            </button>
          ) : null}
        </div>
      )}

      {/* Active filters as removable chips + the "confirm all learned" chip */}
      {(activeFilterChips.length > 0 || learnedCount > 0) && (
        <div style={S.txnChipsRow}>
          {activeFilterChips.map((c) => (
            <button key={c.key} onClick={c.clear} style={S.txnActiveChip} title={`Clear ${c.label}`}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 150 }}>{c.label}</span>
              <X size={12} style={{ opacity: 0.7, flexShrink: 0 }} />
            </button>
          ))}
          {learnedCount > 0 ? (
            <button onClick={confirmAllVisibleLearned} style={S.txnLearnedChip} title="Confirm all visible learned categories">
              <Check size={13} />
              {learnedCount} learned
            </button>
          ) : null}
        </div>
      )}

      {/* Audit summary — plain text line + select-mode toggle */}
      <div style={S.txnSummaryRow}>
        <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {filtered.length} txn{filtered.length !== 1 ? "s" : ""} ·{" "}
          <span style={{ color: "#34d399" }}>{moneyShortK(summary.income)}</span> in ·{" "}
          <span style={{ color: summary.expenses > 0 ? "#34d399" : "#f87171" }}>{moneyShortK(Math.abs(summary.expenses))}</span> out
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
          {isWide && hasFilters ? (
            <button onClick={clearFilters} style={S.linkBtn}>Clear filters</button>
          ) : null}
          {isWide ? (
            selectedIds.size > 0 ? (
              <button onClick={() => setSelectedIds(new Set())} style={S.linkBtn}>
                Clear selection ({selectedIds.size})
              </button>
            ) : null
          ) : (
            <button
              onClick={toggleSelectMode}
              style={{ ...S.linkBtn, fontSize: 13, fontWeight: 600, padding: "8px 2px 8px 10px" }}
            >
              {selectMode ? "Done" : "Select"}
            </button>
          )}
        </div>
      </div>

      {/* Bulk-edit bar: shown whenever there's a selection */}
      {selectedIds.size > 0 && (
        <div style={S.bulkBar}>
          {!confirmDelete ? (
            <>
              <select value={bulkCat} onChange={(e) => setBulkCat(e.target.value)} style={{ ...S.select, flex: "1 1 0", minWidth: 0 }}>
                <option value="">Category…</option>
                {CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>

              <select value={bulkAcct} onChange={(e) => setBulkAcct(e.target.value)} style={{ ...S.select, flex: "1 1 0", minWidth: 0 }}>
                <option value="">Account…</option>
                {ACCOUNTS.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>

              <button
                disabled={!bulkCat && !bulkAcct}
                title="Apply to selected"
                onClick={() => {
                  const patch = {};
                  if (bulkCat) { patch.category = bulkCat; patch.categoryManual = bulkCat !== TRANSFER_CATEGORY; }
                  if (bulkAcct) patch.account = bulkAcct;
                  applyBulk(patch);
                  setBulkCat(""); setBulkAcct("");
                }}
                style={S.iconBtn(!bulkCat && !bulkAcct)}
              >
                <Check size={15} />
              </button>

              <button onClick={() => setConfirmDelete(true)} style={S.deleteIconBtn} title={`Delete ${selectedIds.size} selected`}>
                <Trash2 size={15} />
              </button>
            </>
          ) : (
            <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "#fca5a5" }}>Delete {selectedIds.size}?</span>
              <button onClick={handleConfirmDelete} style={{ background: "#7f1d1d", border: "1px solid #ef4444", color: "#fff", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>
                Yes
              </button>
              <button onClick={() => setConfirmDelete(false)} style={{ background: "transparent", border: "1px solid #4b5563", color: "#cbd5e1", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 12 }}>
                No
              </button>
            </span>
          )}
        </div>
      )}

      {/* Mobile select-all helper — only while select mode is on
          (desktop uses the table header checkbox) */}
      {!isWide && selectMode && filtered.length > 0 && (
        <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13, color: "#cbd5e1" }}>
          <input type="checkbox" checked={allSelected} onChange={(e) => handleSelectAll(filtered, e.target.checked)} style={S.checkboxLg} />
          Select all ({filtered.length})
        </label>
      )}
      </div>

      <div style={S.txnListScroll}>
      {filtered.length === 0 ? (
        <Empty>{hasFilters ? "No transactions match your filters." : "Nothing here."}</Empty>
      ) : isWide ? (
        <TxnTable
          rows={visible}
          money={money}
          selectedIds={selectedIds}
          allSelected={allSelected}
          onToggleSelect={toggleRowSelect}
          onSelectAll={(checked) => handleSelectAll(filtered, checked)}
          onInlineChange={handleInlineChange}
          onConfirmLearned={confirmLearned}
          onEdit={setEditing}
          onDelete={onDelete}
          typeFilter={typeFilter}
          setTypeFilter={setTypeFilter}
          acctFilter={acctFilter}
          setAcctFilter={setAcctFilter}
          catFilter={catFilter}
          setCatFilter={setCatFilter}
          acctOptions={acctOptions}
          catOptions={catOptions}
          years={years}
          dateYears={dateYears}
          setDateYears={setDateYears}
          dateMonths={dateMonths}
          setDateMonths={setDateMonths}
          from={from}
          setFrom={setFrom}
          to={to}
          setTo={setTo}
        />
      ) : (
        <div style={S.list}>
          {groupedByDate.map(({ date, txns }) => (
            <React.Fragment key={date || "nodate"}>
              <div style={S.dateGroupHeader}>
                <span>{formatDateHeader(date)}</span>
                <span style={{ color: "#4b5563", fontSize: 10 }}>
                  {txns.length} txn{txns.length !== 1 ? "s" : ""}
                </span>
              </div>
              <div style={S.txnGroupCard}>
                {txns.map((t, i) => (
                  <TxnAuditCard
                    key={t.id}
                    t={t}
                    money={money}
                    first={i === 0}
                    selected={selectedIds.has(t.id)}
                    selectMode={selectMode}
                    onToggleSelect={toggleRowSelect}
                    onConfirmLearned={confirmLearned}
                    onEdit={setEditing}
                    onDelete={onDelete}
                  />
                ))}
              </div>
            </React.Fragment>
          ))}
        </div>
      )}
      {/* Sentinel for IntersectionObserver — triggers loading more rows */}
      {filtered.length > 0 && (
        <div ref={sentinelRef} style={{ height: 1, marginTop: 4 }} aria-hidden="true" />
      )}
      {filtered.length > 0 && visible.length < filtered.length && (
        <div style={S.loadMoreHint}>
          Showing {visible.length} of {filtered.length} — scroll for more
        </div>
      )}
      </div>

      {editing ? (
        <EditModal hideValues={hideValues}
          txn={editing}
          onClose={() => setEditing(null)}
          onSave={(updated) => {
            onUpdate(updated);
            setEditing(null);
          }}
        />
      ) : null}
    </div>
  );
}

function formatDateHeader(dateStr) {
  if (!dateStr) return "Unknown";
  const today = todayISO();
  const yesterday = localISO(new Date(Date.now() - 86400000));
  if (dateStr === today) return "Today";
  if (dateStr === yesterday) return "Yesterday";
  return new Date(dateStr + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// Portal-based popover anchored under `anchorRef`. Rendered into document.body
// with position:fixed so it escapes any ancestor with overflow clipping
// (e.g. the txnControls / txnListScroll scroll containers). Closes on an
// outside press; presses inside the anchor or the panel are ignored.
function Popover({ open, setOpen, anchorRef, children, style }) {
  const popRef = useRef(null);
  const [pos, setPos] = useState(null);

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const el = anchorRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      // Use the real rendered width once known (popRef mounted); until then
      // fall back to the declared minWidth as a first estimate so there's no
      // flash at the wrong spot.
      const estWidth = popRef.current?.getBoundingClientRect().width || style?.minWidth || 180;
      const hardMax = window.innerWidth - 16;
      const maxLeft = Math.max(8, window.innerWidth - 8 - estWidth);
      const left = Math.max(8, Math.min(r.left, maxLeft));
      setPos({ top: r.bottom + 6, left, maxWidth: Math.min(hardMax, window.innerWidth - left - 8) });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, anchorRef, style]);

  // Second pass: once the popover is actually mounted, re-clamp against its
  // real measured width (the estimate above may be wrong for popovers whose
  // width depends on content, e.g. the period-range slider). Runs before
  // paint, so no visible flicker.
  useLayoutEffect(() => {
    if (!open || !pos || !popRef.current) return;
    const el = anchorRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const w = popRef.current.getBoundingClientRect().width;
    const maxLeft = Math.max(8, window.innerWidth - 8 - w);
    const left = Math.max(8, Math.min(r.left, maxLeft));
    if (Math.abs(left - pos.left) > 0.5) {
      setPos((p) => (p ? { ...p, left, maxWidth: window.innerWidth - 16 } : p));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pos, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => {
      if (anchorRef.current?.contains(e.target)) return;
      if (popRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("touchstart", onDoc);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("touchstart", onDoc);
    };
  }, [open, anchorRef, setOpen]);

  if (!open || !pos) return null;
  return createPortal(
    <div
      ref={popRef}
      style={{ ...S.headerPop, position: "fixed", top: pos.top, left: pos.left, marginTop: 0, maxWidth: pos.maxWidth, ...style }}
    >
      {children}
    </div>,
    document.body
  );
}

// Clickable column-header filter with MULTI-select (checkbox list). `value` is
// an array of selected options; empty = no filter (all). Highlights when active.
function HeaderFilter({ label, value, options, onChange, chip }) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef(null);
  const active = value.length > 0;
  const toggle = (o) =>
    onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o]);
  const labelText = !active
    ? label
    : value.length === 1
    ? `${label}: ${value[0]}`
    : `${label} (${value.length})`;
  return (
    <div ref={anchorRef} style={{ position: "relative" }}>
      <button onClick={() => setOpen((o) => !o)} style={chip ? S.chipBtn(active) : S.thBtn(active)} title="Filter">
        <span>{labelText}</span>
        <span style={{ fontSize: 9, opacity: 0.7 }}>▼</span>
      </button>
      <Popover open={open} setOpen={setOpen} anchorRef={anchorRef}>
        <button onClick={() => onChange([])} style={S.popItem(!active)}>
          <span style={{ display: "inline-block", width: 14 }}>{!active ? "✓" : ""}</span>
          All
        </button>
        {options.map((o) => {
          const sel = value.includes(o);
          return (
            <button key={o} onClick={() => toggle(o)} style={S.popItem(sel)}>
              <span style={{ display: "inline-block", width: 14 }}>{sel ? "✓" : ""}</span>
              {o}
            </button>
          );
        })}
      </Popover>
    </div>
  );
}

// Date column-header filter: multi-select years and/or months (Excel-style
// tree — a year checkbox selects all its months; "+" expands to pick
// individual months), plus optional From/To day-level range.
function DateHeaderFilter({ years, dateYears, setDateYears, dateMonths, setDateMonths, chip, from, to, setFrom, setTo }) {
  const [open, setOpen] = useState(false);
  const [expandedYears, setExpandedYears] = useState([]);
  const anchorRef = useRef(null);
  const hasRange = !!(from || to);
  const active = dateYears.length > 0 || dateMonths.length > 0 || hasRange;
  const toggle = (arr, set, v) =>
    set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const toggleExpand = (y) => toggleYearExpand(y);
  function toggleYearExpand(y) {
    setExpandedYears((arr) => (arr.includes(y) ? arr.filter((x) => x !== y) : [...arr, y]));
  }
  // Months of a given year, keyed as "YYYY-MM" to disambiguate across years.
  const monthKey = (y, m) => `${y}-${String(m).padStart(2, "0")}`;
  const yearMonthKeys = (y) => MONTHS.map((m) => monthKey(y, m.v));
  const toggleYear = (y) => {
    const keys = yearMonthKeys(y);
    const allSelected = keys.every((k) => dateMonths.includes(k));
    if (dateYears.includes(y) || allSelected) {
      setDateYears(dateYears.filter((x) => x !== y));
      setDateMonths(dateMonths.filter((k) => !keys.includes(k)));
    } else {
      setDateYears(dateYears.includes(y) ? dateYears : [...dateYears, y]);
      setDateMonths([...dateMonths.filter((k) => !keys.includes(k)), ...keys]);
    }
  };
  const toggleMonth = (y, m) => {
    const k = monthKey(y, m);
    const keys = yearMonthKeys(y);
    const nextMonths = dateMonths.includes(k) ? dateMonths.filter((x) => x !== k) : [...dateMonths, k];
    setDateMonths(nextMonths);
    const allSelected = keys.every((kk) => nextMonths.includes(kk));
    setDateYears(allSelected ? (dateYears.includes(y) ? dateYears : [...dateYears, y]) : dateYears.filter((x) => x !== y));
  };
  const labelText = !active
    ? "Date"
    : hasRange && dateYears.length === 0 && dateMonths.length === 0
    ? `Date: ${from || "…"} → ${to || "…"}`
    : `Date (${dateYears.length + dateMonths.length} selected)`;
  return (
    <div ref={anchorRef} style={{ position: "relative" }}>
      <button onClick={() => setOpen((o) => !o)} style={chip ? S.chipBtn(active) : S.thBtn(active)} title="Filter by date">
        <span>{labelText}</span>
        <span style={{ fontSize: 9, opacity: 0.7 }}>▼</span>
      </button>
      <Popover open={open} setOpen={setOpen} anchorRef={anchorRef} style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 220 }}>
          {/* From/To range — only when setFrom/setTo are provided */}
          {setFrom && setTo && (
            <div>
              <div style={S.popHead}>Date range</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "4px 8px" }}>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#8b94a3" }}>
                  <span style={{ width: 28 }}>From</span>
                  <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ ...S.input, flex: 1, padding: "6px 8px", fontSize: 12, fontFamily: S.app.fontFamily }} />
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#8b94a3" }}>
                  <span style={{ width: 28 }}>To</span>
                  <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ ...S.input, flex: 1, padding: "6px 8px", fontSize: 12, fontFamily: S.app.fontFamily }} />
                </label>
              </div>
            </div>
          )}
          <div>
            <div style={S.popHead}>Year / Month</div>
            {years.length === 0 ? <div style={{ ...S.popItem(false), color: "#6b7280" }}>—</div> : null}
            {years.map((y) => {
              const keys = yearMonthKeys(y);
              const allSelected = keys.every((k) => dateMonths.includes(k));
              const someSelected = keys.some((k) => dateMonths.includes(k));
              const expanded = expandedYears.includes(y);
              return (
                <div key={y}>
                  <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                    <button
                      onClick={() => toggleExpand(y)}
                      style={{ ...S.deleteBtn, width: 20, height: 20, padding: 0, flexShrink: 0 }}
                      title={expanded ? "Collapse" : "Expand months"}
                    >
                      {expanded ? "−" : "+"}
                    </button>
                    <button onClick={() => toggleYear(y)} style={{ ...S.popItem(allSelected), flex: 1, textAlign: "left" }}>
                      <span style={{ display: "inline-block", width: 14 }}>{allSelected ? "✓" : someSelected ? "•" : ""}</span>
                      {y}
                    </button>
                  </div>
                  {expanded && (
                    <div style={{ paddingLeft: 24 }}>
                      {MONTHS.map((m) => {
                        const k = monthKey(y, m.v);
                        const sel = dateMonths.includes(k);
                        return (
                          <button key={k} onClick={() => toggleMonth(y, m.v)} style={S.popItem(sel)}>
                            <span style={{ display: "inline-block", width: 14 }}>{sel ? "✓" : ""}</span>
                            {m.l}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
      </Popover>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Audit table (desktop) — inline-editable category/account, type badge,
// row selection for bulk actions.
// ---------------------------------------------------------------------------

function TxnTable({ rows, money, selectedIds, allSelected, onToggleSelect, onSelectAll, onInlineChange, onConfirmLearned, onEdit, onDelete, typeFilter, setTypeFilter, acctFilter, setAcctFilter, catFilter, setCatFilter, acctOptions, catOptions, years, dateYears, setDateYears, dateMonths, setDateMonths, from, setFrom, to, setTo }) {
  return (
    <div style={{ ...S.card, padding: 0, overflow: "visible" }}>
      <table style={S.table}>
        <thead>
          <tr>
            <th style={{ ...S.stickyTh, width: 36, textAlign: "center" }}>
              <input type="checkbox" checked={allSelected} onChange={(e) => onSelectAll(e.target.checked)} style={S.checkbox} />
            </th>
            <th style={S.stickyTh}>
              <DateHeaderFilter years={years} dateYears={dateYears} setDateYears={setDateYears} dateMonths={dateMonths} setDateMonths={setDateMonths} from={from} setFrom={setFrom} to={to} setTo={setTo} />
            </th>
            <th style={S.stickyTh}>Description</th>
            <th style={S.stickyTh}>
              <HeaderFilter label="Account (source)" value={acctFilter} options={acctOptions} onChange={setAcctFilter} />
            </th>
            <th style={S.stickyTh}>
              <HeaderFilter label="Type" value={typeFilter} options={["Income", "Expense", "Transfer"]} onChange={setTypeFilter} />
            </th>
            <th style={S.stickyTh}>
              <HeaderFilter label="Category" value={catFilter} options={catOptions} onChange={setCatFilter} />
            </th>
            <th style={{ ...S.stickyTh, textAlign: "right" }}>Amount</th>
            <th style={{ ...S.stickyTh, width: 70, textAlign: "right" }}></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const type = txnType(t.category);
            const selected = selectedIds.has(t.id);
            const amt = amountDisplay(t);
            return (
              <tr key={t.id} style={{ background: selected ? "#1a1f2e" : "transparent" }}>
                <td style={{ ...S.td, textAlign: "center" }}>
                  <input type="checkbox" checked={selected} onChange={() => onToggleSelect(t.id)} style={S.checkbox} />
                </td>
                <td style={{ ...S.td, color: "#cbd5e1", whiteSpace: "nowrap" }}>{t.date}</td>
                <td style={{ ...S.td, color: "#e5e7eb", whiteSpace: "normal", overflowWrap: "anywhere", minWidth: 280 }}>
                  {t.description || <span style={{ color: "#6b7280" }}>—</span>}
                </td>
                <td style={S.td} title={t.srcAccount ? `Classified from: ${t.srcAccount}` : undefined}>
                  <select
                    value={ACCOUNTS.includes(t.account) ? t.account : ""}
                    onChange={(e) => onInlineChange(t, { account: e.target.value })}
                    style={S.cellSelect}
                  >
                    {!ACCOUNTS.includes(t.account) && (
                      <option value="">{t.account ? `${t.account} (unmapped)` : "—"}</option>
                    )}
                    {ACCOUNTS.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </td>
                <td style={S.td}>
                  <span title={type} style={{ ...S.badge, color: TYPE_COLOR[type], borderColor: TYPE_COLOR[type] }}>{type.charAt(0)}</span>
                </td>
                <td style={S.td}>
                  <select
                    value={CATEGORIES.includes(t.category) ? t.category : "Other"}
                    onChange={(e) => onInlineChange(t, { category: e.target.value })}
                    style={S.cellSelect}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  <ConfirmCategoryButton row={t} onConfirm={onConfirmLearned} />
                </td>
                <td style={{ ...S.td, textAlign: "right", color: amt.color, fontWeight: 600, whiteSpace: "nowrap" }}>
                  {amt.sign}{money(amt.value)}
                </td>
                <td style={{ ...S.td, textAlign: "right", whiteSpace: "nowrap" }}>
                  <button onClick={() => onEdit(t)} style={S.deleteBtn} title="Edit">
                    <Pencil size={14} />
                  </button>
                  {onDelete ? (
                    <button onClick={() => onDelete(t.id)} style={S.deleteBtn} title="Delete">
                      <Trash2 size={14} />
                    </button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function TxnRow({ t, money, onDelete, onEdit, selectMode = false, selected = false, onToggleSelect }) {
  const amt = amountDisplay(t);
  const dotColor = catDotColor(t.category);

  const handleRowClick = selectMode
    ? (e) => {
        // Avoid double-toggle when clicking checkbox itself
        if (e.target.type === "checkbox") return;
        onToggleSelect && onToggleSelect(t.id);
      }
    : undefined;

  return (
    <div
      style={{
        ...S.txnRow,
        cursor: selectMode ? "pointer" : "default",
        outline: selected ? "1px solid #3b82f6" : undefined,
        background: selected ? "#1a1f2e" : "#161a20",
      }}
      onClick={handleRowClick}
    >
      {selectMode ? (
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect && onToggleSelect(t.id)}
          onClick={(e) => e.stopPropagation()}
          style={S.checkbox}
        />
      ) : (
        <div style={{
          width: 36, height: 36, borderRadius: 10, flexShrink: 0,
          background: `${dotColor}1a`,
          border: `1px solid ${dotColor}35`,
          display: "grid", placeItems: "center",
          color: dotColor, fontSize: 13, fontWeight: 700,
        }}>
          {(t.category || "?")[0]}
        </div>
      )}
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: 14, color: "#e5e7eb", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 500 }}>
          {t.description || t.category}
        </div>
        <div style={{ fontSize: 11, color: "#636366", marginTop: 2 }}>
          {t.date} · {t.category}
          {t.account ? ` · ${t.account}` : ""}
        </div>
      </div>
      <div style={{ textAlign: "right", display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ color: amt.color, fontWeight: 700, fontSize: 14, whiteSpace: "nowrap" }}>
          {amt.sign}
          {money(amt.value)}
        </span>
        {onEdit ? (
          <button
            onClick={(e) => { e.stopPropagation(); onEdit(t); }}
            style={S.deleteBtn}
            title="Edit"
          >
            <Pencil size={15} />
          </button>
        ) : null}
        {!selectMode && onDelete ? (
          <button
            onClick={(e) => { e.stopPropagation(); onDelete(t.id); }}
            style={S.deleteBtn}
            title="Delete"
          >
            <Trash2 size={15} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

// Mobile transaction row — a compact, dense line (category avatar,
// description, "{category} · {account}" meta, signed amount) that lives
// inside a per-date group container (see S.txnGroupCard). Account/category
// editing happens in the EditModal (tap the row) or via bulk-edit; the row
// itself only surfaces an amber "learned" pill to confirm an auto-assigned
// category in place.
// Width of the action rail revealed by swiping the row left (two chips).
const SWIPE_ACTION_WIDTH = 132;

function TxnAuditCard({ t, money, selected, selectMode, onToggleSelect, onConfirmLearned, onEdit, onDelete, first }) {
  const amt = amountDisplay(t);
  const mappedAccount = ACCOUNTS.includes(t.account);
  const accountLabel = t.account ? (mappedAccount ? t.account : `${t.account} (unmapped)`) : "—";

  // Swipe-to-reveal: drag the row left to expose Edit/Delete chips. Tracks a
  // horizontal-only gesture so vertical scrolling still works.
  const [dx, setDx] = useState(0);
  const [open, setOpen] = useState(false);
  const start = useRef(null);
  // Set when a gesture actually moved the row, so the synthetic click that
  // follows touchend doesn't also open the edit modal / toggle selection.
  const swiped = useRef(false);

  const onTouchStart = (e) => {
    swiped.current = false;
    start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, base: open ? -SWIPE_ACTION_WIDTH : 0, horiz: null };
  };
  const onTouchMove = (e) => {
    if (!start.current) return;
    const cx = e.touches[0].clientX;
    const cy = e.touches[0].clientY;
    const ddx = cx - start.current.x;
    const ddy = cy - start.current.y;
    // Decide gesture axis once, then only act on horizontal swipes.
    if (start.current.horiz === null && (Math.abs(ddx) > 6 || Math.abs(ddy) > 6)) {
      start.current.horiz = Math.abs(ddx) > Math.abs(ddy);
    }
    if (!start.current.horiz) return;
    let next = start.current.base + ddx;
    next = Math.max(-SWIPE_ACTION_WIDTH, Math.min(0, next)); // clamp to [-width, 0]
    if (next !== start.current.base) swiped.current = true;
    setDx(next);
  };
  const onTouchEnd = () => {
    if (!start.current) return;
    const shouldOpen = dx < -SWIPE_ACTION_WIDTH / 2;
    setOpen(shouldOpen);
    setDx(shouldOpen ? -SWIPE_ACTION_WIDTH : 0);
    start.current = null;
  };

  const translate = start.current ? dx : open ? -SWIPE_ACTION_WIDTH : 0;
  const closeRail = () => { setOpen(false); setDx(0); };

  // Tap: toggles selection in select mode, otherwise opens the edit modal.
  // A tap while the action rail is open just closes the rail.
  const handleClick = () => {
    if (swiped.current) { swiped.current = false; return; }
    if (open) { closeRail(); return; }
    if (selectMode) onToggleSelect(t.id);
    else onEdit(t);
  };

  return (
    <div style={{ position: "relative", overflow: "hidden", borderTop: first ? "none" : "1px solid rgba(255,255,255,0.06)" }}>
      {/* Action rail behind the row */}
      <div style={{ position: "absolute", inset: 0, display: "flex", justifyContent: "flex-end" }}>
        <button
          onClick={() => { closeRail(); onEdit(t); }}
          style={{ ...S.swipeAction, width: SWIPE_ACTION_WIDTH / 2, background: "#1e3a5f", color: "#93c5fd" }}
          title="Edit"
        >
          <Pencil size={17} />
          <span style={{ fontSize: 10, marginTop: 3 }}>Edit</span>
        </button>
        {onDelete ? (
          <button
            onClick={() => { closeRail(); onDelete(t.id); }}
            style={{ ...S.swipeAction, width: SWIPE_ACTION_WIDTH / 2, background: "#7f1d1d", color: "#fca5a5" }}
            title="Delete"
          >
            <Trash2 size={17} />
            <span style={{ fontSize: 10, marginTop: 3 }}>Delete</span>
          </button>
        ) : null}
      </div>

      {/* Foreground row (slides over the rail) */}
      <div
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onClick={handleClick}
        style={{
          ...S.txnCompactRow,
          background: selected ? "#1a1f2e" : "#161a20",
          transform: `translateX(${translate}px)`,
          transition: start.current ? "none" : "transform 0.2s ease",
        }}
      >
        {selectMode ? (
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(t.id)}
            onClick={(e) => e.stopPropagation()}
            style={S.checkboxLg}
          />
        ) : null}
        <CategoryAvatar cat={t.category} size={32} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={S.txnCompactDesc}>{t.description || t.category}</div>
          <div style={S.txnCompactMeta} title={t.srcAccount && !mappedAccount ? `src: ${t.srcAccount}` : undefined}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
              {t.category || "Uncategorized"}
              {t.account || !mappedAccount ? ` · ${accountLabel}` : ""}
            </span>
            {t.categorySource === "learned" ? (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onConfirmLearned(t.id); }}
                title="Confirm this category — helps the memory learn with more confidence"
                style={S.learnedPill}
              >
                learned
              </button>
            ) : null}
          </div>
        </div>
        <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", color: amt.color }}>
          {amt.sign}{money(amt.value)}
        </div>
      </div>
    </div>
  );
}

function Field({ label, children, style }) {
  return (
    <label style={{ display: "block", ...style }}>
      <div style={{ fontSize: 12, color: "#8b94a3", marginBottom: 6 }}>{label}</div>
      {children}
    </label>
  );
}

// ===========================================================================
// Edit transaction (modal)
// ===========================================================================

function EditModal({ txn, onClose, onSave, hideValues }) {
  const [reveal,setReveal]=useState(false);
  useEffect(()=>setReveal(false),[hideValues]);
  const [returnTo]=useState(()=>document.activeElement);
  const dialog=useRef(null);
  useEffect(()=>()=>{if(F.D3)returnTo?.focus?.();},[returnTo]);
  useEffect(()=>{
    if(!F.D3)return;
    const key=e=>{
      if(e.key==="Escape")onClose();
      if(e.key!=="Tab")return;
      const fields=dialog.current?.querySelectorAll("input:not([disabled]),button:not([disabled]),select:not([disabled])");
      if(!fields?.length)return;
      const first=fields[0],last=fields[fields.length-1];
      if(e.shiftKey && document.activeElement===first){e.preventDefault();last.focus();}
      else if(!e.shiftKey && document.activeElement===last){e.preventDefault();first.focus();}
    };
    window.addEventListener("keydown",key);
    return ()=>window.removeEventListener("keydown",key);
  },[onClose]);
  const [date, setDate] = useState(txn.date || todayISO());
  const [description, setDescription] = useState(txn.description || "");
  const [amount, setAmount] = useState(String(Number(txn.amount) || 0));
  const [category, setCategory] = useState(
    CATEGORIES.includes(txn.category) ? txn.category : "Other"
  );
  const [account, setAccount] = useState(
    ACCOUNTS.includes(txn.account) ? txn.account : ""
  );
  const [err, setErr] = useState("");

  const submit = (e) => {
    e.preventDefault();
    const amt = parseFloat(amount);
    if (!Number.isFinite(amt) || amt === 0) {
      setErr("Enter a valid amount.");
      return;
    }
    const next = {
      ...txn,
      date,
      description: description.trim(),
      amount: amt,
      category,
      account,
    };
    // Track manual category corrections (forward-only, explicit flag). Only
    // touch the flag when the category actually changed: correcting to a
    // non-Transfer category flags it as a manual fix (feeds the Audit "manual
    // corrections" suggestions); moving to Transfer clears the flag (becoming
    // a transfer is not a category correction); leaving the category unchanged
    // preserves whatever flag the row already had.
    if (category !== txn.category) {
      next.categoryManual = category !== TRANSFER_CATEGORY;
      // Same fix as the Import preview's setCategoryOverride and the
      // Transactions tab's inline dropdown (handleInlineChange): a manual
      // pick invalidates whatever classifier (rule/memory) produced the OLD
      // category — otherwise isMemoryTrainableRow (src/ledger.js) would keep
      // excluding a genuine human correction from training because the row
      // still says 'learned'.
      next.categorySource = undefined;
      next.categoryConfidence = undefined;
      next.categoryReason = undefined;
    }
    onSave(next);
  };

  return (
    <div ref={dialog} style={S.modalOverlay} onClick={onClose} role="dialog" aria-label="Edit transaction" aria-modal="true">
      <div style={S.modalCard} onClick={(e) => e.stopPropagation()} aria-label="Edit transaction">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
          <h3 style={{ ...S.sectionTitle, margin: 0 }}>Edit Transaction</h3>
          <button onClick={onClose} style={S.deleteBtn} title="Close">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={submit} style={S.col}>
          <Field label="Date">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={S.input} />
          </Field>
          <Field label="Description">
            <input
              autoFocus
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Costco run"
              style={S.input}
            />
          </Field>
          {txn.providerDescription ? (
            <div style={{ fontSize: 12, color: "#8b94a3", marginTop: -6 }}>
              Source description (audit): <span style={{ color: "#cbd5e1" }}>{txn.providerDescription}</span>
            </div>
          ) : null}
          {F.S2 && hideValues && !reveal ? <button type="button" onClick={()=>setReveal(true)} style={S.secondaryBtn}>Reveal amount for this edit</button> : <Field label="Amount (USD)">
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              style={S.input}
            />
            <div style={{ fontSize: 12, color: "#8b94a3", marginTop: 6 }}>
              Use a negative value for a reversal — a refund on an expense or a
              cashback/tax clawback on income — to net it out of that category.
            </div>
          </Field>}
          <Field label="Category">
            <select value={category} onChange={(e) => setCategory(e.target.value)} style={S.input}>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          {txn.ckCategory ? (
            <div style={{ fontSize: 12, color: "#8b94a3", marginTop: -6 }}>
              Source category (audit): <span style={{ color: "#cbd5e1" }}>{txn.ckCategory}</span>
            </div>
          ) : null}
          {/* Informational only — no confirm affordance here on purpose. The
              row-level ✓ in the Transactions list (ConfirmCategoryButton)
              already covers confirming without needing to open this modal;
              adding a second confirm path here would need its own pending
              state distinct from the form's own draft. Changing the select
              above still fixes it: submit() clears categorySource when the
              category actually changes. */}
          {txn.categorySource === "learned" ? (
            <div style={{ fontSize: 12, color: "#8b94a3", marginTop: -6 }}>
              <CategoryBadge row={txn} /> category suggested by memory — confirm or correct it in the transactions list.
            </div>
          ) : null}
          <Field label="Account">
            <select value={account} onChange={(e) => setAccount(e.target.value)} style={S.input}>
              <option value="">— Unassigned —</option>
              {ACCOUNTS.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </Field>
          {txn.srcAccount ? (
            <div style={{ fontSize: 12, color: "#8b94a3", marginTop: -6 }}>
              Source account (audit): <span style={{ color: "#cbd5e1" }}>{txn.srcAccount}</span>
            </div>
          ) : null}
          {err ? <div style={{ color: "#f87171", fontSize: 13 }}>{err}</div> : null}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={onClose} style={S.secondaryBtn}>
              Cancel
            </button>
            <button type="submit" style={S.primaryBtn}>
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Settings sections (SuggestedRulesSection, DescriptionRulesSection, …) each
// wrap themselves in a CollapsibleCard. Since v1.75.0 the Settings tab is an
// iOS-style grouped list whose sub-views already own the header ("‹ Settings"
// + section title), so that one level of chrome is redundant there. This
// context strips it without touching the section components: SettingsTab
// renders a sub-view inside <BareCardContext.Provider value={true}> and the
// outermost CollapsibleCard renders as a plain, always-open container. It
// resets to false for its own children, so any nested collapsible (and every
// CollapsibleCard outside Settings, e.g. the Import column mapping) keeps its
// normal collapse behaviour.
const BareCardContext = React.createContext(false);

// A titled card with a chevron header that collapses its body.
// `id` lets other sections scroll a specific card into view (e.g. the
// "Suggested rules" audit panel jumping to "Account aliases"/"Category
// mapping"). `openSignal` is an opaque value (e.g. a timestamp/nonce) that,
// whenever it changes to a truthy value, forces the card open — used for the
// same "jump here and show the field" flows without any new global state.
function CollapsibleCard({ title, badge, defaultOpen = false, icon: Icon, children, id, openSignal }) {
  const [open, setOpen] = useState(defaultOpen);
  const bare = React.useContext(BareCardContext);
  useEffect(() => {
    if (openSignal) setOpen(true);
  }, [openSignal]);
  if (bare) {
    return (
      <div id={id}>
        <BareCardContext.Provider value={false}>{children}</BareCardContext.Provider>
      </div>
    );
  }
  return (
    <div id={id} style={{
      marginBottom: 10,
      border: "1px solid rgba(255,255,255,0.08)",
      borderRadius: 14,
      overflow: "hidden",
      background: "rgba(22,26,32,0.7)",
      backdropFilter: "blur(16px) saturate(160%)",
      WebkitBackdropFilter: "blur(16px) saturate(160%)",
    }}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "11px 12px", background: "transparent", border: "none", cursor: "pointer", textAlign: "left" }}
      >
        {open ? <ChevronDown size={16} color="#8b94a3" /> : <ChevronRight size={16} color="#8b94a3" />}
        {Icon ? <Icon size={14} style={{ marginRight: 6 }} /> : null}
        <span style={{ ...S.sectionTitle, margin: 0, fontWeight: 600 }}>{title}</span>
        {badge != null ? <span style={{ marginLeft: "auto", fontSize: 11, color: "#8b94a3" }}>{badge}</span> : null}
      </button>
      {open ? <div style={{ padding: "0 14px 16px" }}>{children}</div> : null}
    </div>
  );
}

// Account type choices for the SimpleFin accounts table (v1.59.0) — replaces
// the old binary credit/depository choice. "depository" (legacy, still
// accepted server-side) is treated as an alias for "checking" wherever it's
// displayed, but is never written by this UI.
const SF_ACCOUNT_TYPE_OPTIONS = [
  { value: "checking", label: "Checking" },
  { value: "savings", label: "Savings" },
  { value: "credit", label: "Credit Card" },
  { value: "other", label: "Other" },
];
function sfDisplayType(type) {
  return type === "depository" ? "checking" : (type || "checking");
}

// One row of the consolidated SimpleFin accounts table: identity + card
// mapping + account type + ignore toggle for a single SimpleFin account.
// Every ignore/unignore action requires two clicks (chip turns red and asks
// to confirm, same pattern as ManagedRow's swipe-to-delete — no
// window.confirm) and auto-resets after 2.5s if the second click never comes.
//
// `legacyPatterns`: free-text substring patterns (pre-v1.59.0, authored
// before this table existed) that match this account — NOT the account's
// exact accountUrn. A row ignored only by one or more of these is still
// actionable (v1.59.1 fix — an earlier version of this table locked the
// toggle here entirely, leaving a legacy-ignored account with literally no
// UI path to unignore): confirming removes those exact pattern string(s)
// from `ignoredSimplefinAccounts`, since removing them can affect any OTHER
// account whose name/id happens to also contain that substring — the
// confirmation copy says so up front. Once removed, the row is a normal
// non-ignored row and the clean, collision-free exact-accountUrn toggle
// applies from then on (re-ignoring, if still wanted, goes through that).
const SF_SOURCE_BADGE_STYLE = {
  SimpleFin: { color: "#93c5fd", bg: "rgba(96,165,250,0.12)", border: "rgba(96,165,250,0.3)" },
  "Credit Karma": { color: "#34d399", bg: "rgba(52,211,153,0.12)", border: "rgba(52,211,153,0.3)" },
  Mixed: { color: "#fbbf24", bg: "rgba(251,191,36,0.12)", border: "rgba(251,191,36,0.3)" },
};

function SimplefinAccountRow({ acc, sourceBadge, mappedAccount, type, exactIgnored, legacyPatterns, money, onSetMapping, onSetType, onSetIgnored, onRemoveLegacyPatterns }) {
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 2500);
    return () => clearTimeout(t);
  }, [confirming]);

  const isLegacyIgnored = !exactIgnored && legacyPatterns.length > 0;
  const ignored = exactIgnored || isLegacyIgnored;
  const label = acc.orgName ? `${acc.orgName} — ${acc.name || "—"}` : (acc.name || "—");

  const handleToggle = () => {
    if (!confirming) { setConfirming(true); return; }
    setConfirming(false);
    if (isLegacyIgnored) onRemoveLegacyPatterns(acc.accountUrn, legacyPatterns.map((p) => p.pattern));
    else onSetIgnored(acc.accountUrn, !exactIgnored);
  };

  // Confirmation copy for the legacy-pattern case — spells out exactly which
  // pattern(s) go away and, when a pattern also matches other synced
  // accounts, how many more accounts that removal unignores (so the user
  // isn't surprised by a side effect on an account they weren't looking at).
  const legacyConfirmText = isLegacyIgnored
    ? (legacyPatterns.length === 1
        ? (legacyPatterns[0].otherCount > 0
            ? `Rule "${legacyPatterns[0].pattern}" also unignores ${legacyPatterns[0].otherCount} other account${legacyPatterns[0].otherCount === 1 ? "" : "s"} — remove it?`
            : `Remove rule "${legacyPatterns[0].pattern}"?`)
        : `Remove ${legacyPatterns.length} legacy rules (${legacyPatterns.map((p) => `"${p.pattern}"`).join(", ")})?`)
    : null;

  const buttonLabel = confirming
    ? (isLegacyIgnored ? "Confirm?" : (exactIgnored ? "Confirm unignore?" : "Confirm ignore?"))
    : (exactIgnored ? "Unignore" : isLegacyIgnored ? "Unignore (legacy rule)" : "Ignore");

  return (
    <tr>
      <td style={S.td}>
        <div style={{ fontSize: 13, color: "#e5e7eb", overflowWrap: "anywhere", lineHeight: 1.35, display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
          <span style={{ width: 8, height: 8, borderRadius: "50%", display: "inline-block", background: ignored ? "#8b94a3" : (mappedAccount ? "#34d399" : "#fbbf24"), flexShrink: 0 }} />
          <span>{label} {acc.last4 ? <span style={{ color: "#8b94a3" }}>· ••{acc.last4}</span> : null}</span>
          {isLegacyIgnored ? (
            <span style={{ fontSize: 10, color: "#fbbf24", background: "rgba(251,191,36,0.12)", border: "1px solid rgba(251,191,36,0.3)", borderRadius: 999, padding: "1px 7px" }}>
              Ignored (legacy rule)
            </span>
          ) : null}
        </div>
        {confirming && legacyConfirmText ? (
          <div style={{ fontSize: 11, color: "#fbbf24", lineHeight: 1.4, marginTop: 4 }}>{legacyConfirmText}</div>
        ) : null}
      </td>
      <td style={S.td}>
        <select
          value={mappedAccount}
          disabled={ignored}
          onChange={(e) => onSetMapping(acc.accountUrn, e.target.value)}
          style={{ ...S.cellSelect, opacity: ignored ? 0.5 : 1 }}
        >
          <option value="">— Unassigned —</option>
          {ACCOUNTS.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </td>
      <td style={S.td}>
        <select
          value={sfDisplayType(type)}
          disabled={ignored}
          onChange={(e) => onSetType(acc.accountUrn, e.target.value)}
          style={{ ...S.cellSelect, opacity: ignored ? 0.5 : 1 }}
        >
          {SF_ACCOUNT_TYPE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </td>
      <td style={S.td}>
        {(() => {
          const st = SF_SOURCE_BADGE_STYLE[sourceBadge] || SF_SOURCE_BADGE_STYLE.SimpleFin;
          return (
            <span style={{ fontSize: 10, color: st.color, background: st.bg, border: `1px solid ${st.border}`, borderRadius: 999, padding: "1px 7px", whiteSpace: "nowrap" }}>
              {sourceBadge}
            </span>
          );
        })()}
      </td>
      <td style={{ ...S.td, fontSize: 11, color: "#8b94a3", whiteSpace: "nowrap" }}>
        {acc.count ? `${acc.count} txn${acc.count === 1 ? "" : "s"}` : "No txns"}
        {acc.balance != null ? ` · ${money(acc.balance)}` : ""}
      </td>
      <td style={{ ...S.td, textAlign: "right", whiteSpace: "nowrap" }}>
        <button
          type="button"
          onClick={handleToggle}
          title={isLegacyIgnored && !confirming ? "Ignored by a legacy text pattern — removing it can also unignore other accounts sharing that pattern" : undefined}
          style={{
            ...S.secondaryBtn,
            width: "auto",
            padding: "6px 10px",
            fontSize: 12,
            color: exactIgnored ? "#93c5fd" : (confirming ? "#f87171" : "#cbd5e1"),
            borderColor: exactIgnored ? "rgba(96,165,250,0.4)" : (confirming ? "rgba(248,113,113,0.5)" : undefined),
          }}
        >
          {buttonLabel}
        </button>
      </td>
    </tr>
  );
}

// Settings: single consolidated table of every SimpleFin account the bridge
// has ever synced a balance for — card mapping (accountMap), account type
// (accountTypeOverrides) and ignore state (ignoredSimplefinAccounts) all live
// per-row here (v1.59.0), replacing the three separate cards this used to be
// ("Card mapping" / "Ignored SimpleFin accounts" / "Account types"). The
// master row list comes from `sfBalances` (GET /api/simplefin-sync via
// loadSfBalances/useSfBalances) rather than `transactions`, since it's the
// only source that also sees an account that has synced a balance but never
// had a transaction imported; `transactions` is only used to enrich rows
// with a last4/import count for display.
// Substring haystack for one SimpleFin account — same two fields (display
// name + stable id) isIgnoredSimplefinAccount/accountIsIgnored match a
// pattern against, kept local here since this needs to test ONE pattern at a
// time (to know which specific pattern(s) matched a row), not "does any
// pattern in the list match".
function sfAccountHaystack(acc) {
  return `${acc?.name || ""}\n${acc?.accountUrn || ""}`.toLowerCase();
}
function sfPatternMatchesAccount(pattern, acc) {
  const needle = String(pattern || "").trim().toLowerCase();
  return !!needle && sfAccountHaystack(acc).includes(needle);
}

function SimplefinAccountsSection({ sfBalances, transactions, accountMap, config, money, onSetMapping, onSetType, onSetIgnored, onRemoveLegacyPatterns }) {
  const enriched = useMemo(() => {
    const meta = new Map();
    for (const t of transactions) {
      const urn = t.accountUrn;
      if (!urn) continue;
      const e = meta.get(urn) || { last4: "", count: 0, sources: new Set() };
      e.count++;
      if (!e.last4 && t.last4) e.last4 = t.last4;
      if (t.source) e.sources.add(t.source);
      meta.set(urn, e);
    }
    // Derive a per-account "source" badge from the sources of its matched
    // transactions — there's no persisted source field per account, only
    // per transaction. No matched txns yet, or only "sf" among them, ->
    // "SimpleFin" (the row only exists here because a SimpleFin sync saw the
    // account). Only "ck"/"csv" (imported) -> "Credit Karma" (both treated
    // as the same imported origin for this badge). Both present -> "Mixed".
    const sourceBadgeFor = (sources, acc) => {
      if (acc.source === "plaid" || acc.accountUrn?.startsWith("plaid:")) return "Venmo";
      const hasSf = sources.has("sf");
      const hasImported = sources.has("ck") || sources.has("csv");
      if (hasSf && hasImported) return "Mixed";
      if (hasImported) return "Credit Karma";
      return "SimpleFin";
    };
    return (sfBalances.accountBalances || [])
      .map((acc) => {
        const m = meta.get(acc.accountUrn) || { last4: "", count: 0, sources: new Set() };
        return { ...acc, last4: m.last4, count: m.count, sourceBadge: sourceBadgeFor(m.sources, acc) };
      })
      .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  }, [sfBalances.accountBalances, transactions]);

  const ignoredPatterns = config.ignoredSimplefinAccounts || [];
  const acknowledged = config.simplefinAcknowledgedAccounts || [];
  const typeOverrides = config.accountTypeOverrides || {};

  const unconfigured = useMemo(() => enriched.filter((acc) => {
    const urn = acc.accountUrn;
    return !accountMap[urn] && !typeOverrides[urn] && !ignoredPatterns.includes(urn) && !acknowledged.includes(urn);
  }).length, [enriched, accountMap, typeOverrides, ignoredPatterns, acknowledged]);

  // Legacy (free-text, pre-v1.59.0) patterns that match each account, keyed
  // by urn — excludes any pattern that's actually an exact accountUrn (that
  // case is the ordinary exactIgnored toggle, not a "legacy rule"). For each
  // matching pattern, also count how many OTHER synced accounts it matches,
  // so the row's confirmation copy can warn about a side effect before the
  // user removes a pattern that turns out to also gate another account.
  const legacyPatternsByUrn = useMemo(() => {
    const map = new Map();
    const exactUrns = new Set(ignoredPatterns.filter((p) => enriched.some((a) => a.accountUrn === p)));
    for (const acc of enriched) {
      if (exactUrns.has(acc.accountUrn)) { map.set(acc.accountUrn, []); continue; }
      const matches = ignoredPatterns
        .filter((p) => !exactUrns.has(p) && sfPatternMatchesAccount(p, acc))
        .map((pattern) => ({
          pattern,
          otherCount: enriched.filter((other) => other.accountUrn !== acc.accountUrn && sfPatternMatchesAccount(pattern, other)).length,
        }));
      map.set(acc.accountUrn, matches);
    }
    return map;
  }, [enriched, ignoredPatterns]);

  return (
    <CollapsibleCard
      id="simplefin-accounts-section"
      title="Connected accounts"
      badge={unconfigured > 0 ? `${unconfigured} new` : (enriched.length || undefined)}
    >
      <div style={{ fontSize: 11, color: "#8b94a3", lineHeight: 1.45, marginBottom: 10 }}>
        Accounts synced through SimpleFin and Venmo. Map each one
        to a ledger account, classify it, or ignore it. Ignoring only affects
        FUTURE syncs — nothing already imported is deleted or changed, and
        it's reversible any time.
      </div>
      {sfBalances.warning ? <div style={S.syncWarning}>{sfBalances.warning}</div> : null}
      {sfBalances.status === "loading" || sfBalances.status === "idle" ? (
        <div style={{ fontSize: 13, color: "#8b94a3" }}>Loading synced accounts…</div>
      ) : sfBalances.status === "error" ? (
        <div style={{ fontSize: 13, color: "#8b94a3" }}>{sfBalances.error}</div>
      ) : enriched.length === 0 ? (
        <Empty>No SimpleFin accounts synced yet — visit Home or Import to sync first.</Empty>
      ) : (
        <div style={{ ...S.card, padding: 0, overflow: "auto" }}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={S.th}>Name</th>
                <th style={S.th}>Mapped account</th>
                <th style={S.th}>Type</th>
                <th style={S.th}>Source</th>
                <th style={S.th}>Txns/Balance</th>
                <th style={{ ...S.th, textAlign: "right" }}>Ignore</th>
              </tr>
            </thead>
            <tbody>
              {enriched.map((acc) => {
                const exactIgnored = ignoredPatterns.includes(acc.accountUrn);
                return (
                  <SimplefinAccountRow
                    key={acc.accountUrn}
                    acc={acc}
                    sourceBadge={acc.sourceBadge}
                    mappedAccount={accountMap[acc.accountUrn] || ""}
                    type={typeOverrides[acc.accountUrn] || ""}
                    exactIgnored={exactIgnored}
                    legacyPatterns={legacyPatternsByUrn.get(acc.accountUrn) || []}
                    money={money}
                    onSetMapping={onSetMapping}
                    onSetType={onSetType}
                    onSetIgnored={onSetIgnored}
                    onRemoveLegacyPatterns={onRemoveLegacyPatterns}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </CollapsibleCard>
  );
}

// One account's editable alias fragments: chips with a remove (x) button,
// plus an add box. Lowercased on add to match how they're compared.
function AccountAliasRow({ account, fragments, onChange, suggestedFragment, expanded, onToggle }) {
  const [adding, setAdding] = useState("");
  // "Use this fragment" (Suggested rules panel) pre-fills every account row's
  // add box with the suggested text — the user still picks which account it
  // actually belongs to and clicks its own "+"; nothing is added automatically.
  useEffect(() => {
    if (suggestedFragment && suggestedFragment.fragment) setAdding(suggestedFragment.fragment);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestedFragment && suggestedFragment.nonce]);
  const addFrag = () => {
    const v = adding.trim().toLowerCase();
    if (!v) return;
    if (!fragments.includes(v)) onChange([...fragments, v]);
    setAdding("");
  };
  const removeFrag = (f) => onChange(fragments.filter((x) => x !== f));

  const summary =
    fragments.length === 0
      ? "No aliases"
      : fragments.length <= 2
      ? fragments.join(", ")
      : `${fragments.slice(0, 2).join(", ")} +${fragments.length - 2}`;

  return (
    <div style={S.aliasRow}>
      <button type="button" onClick={onToggle} style={S.aliasRowHeader}>
        <span style={{ fontSize: 13, color: "#e5e7eb", fontWeight: 600 }}>{account}</span>
        <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <span style={{ fontSize: 11, color: "#8b94a3", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 160 }}>
            {summary}
          </span>
          {expanded ? <ChevronDown size={15} color="#8b94a3" /> : <ChevronRight size={15} color="#8b94a3" />}
        </span>
      </button>
      {expanded ? (
        <div style={{ padding: "0 10px 10px" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
            {fragments.length === 0 ? (
              <span style={{ fontSize: 11, color: "#8b94a3" }}>No aliases</span>
            ) : (
              fragments.map((f) => (
                <span
                  key={f}
                  style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "#0f1216", border: "1px solid #2a313c", borderRadius: 999, padding: "3px 8px", fontSize: 11, color: "#cbd5e1" }}
                >
                  {f}
                  <button
                    onClick={() => removeFrag(f)}
                    title="Remove"
                    style={{ background: "transparent", border: "none", color: "#f87171", cursor: "pointer", padding: 0, display: "inline-flex" }}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))
            )}
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              value={adding}
              onChange={(e) => setAdding(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") addFrag(); }}
              placeholder="Add fragment (e.g. reserve)"
              style={{ flex: 1, minWidth: 0, background: "#0f1216", color: "#e5e7eb", border: "1px solid #2a313c", borderRadius: 8, padding: "6px 9px", fontSize: 12 }}
            />
            <button
              onClick={addFrag}
              disabled={!adding.trim()}
              title="Add fragment"
              style={{ flexShrink: 0, display: "grid", placeItems: "center", width: 32, background: "#0A84FF", border: "none", borderRadius: 8, color: "#fff", cursor: "pointer", opacity: adding.trim() ? 1 : 0.4 }}
            >
              <Plus size={14} />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// Editable account aliases (fragments matched against a source's raw
// account/card field when there's no URN card-map entry — see
// `classifyAccount`). Persisted via /api/account-aliases. Before saving, shows
// a client-side preview of which existing transactions would be reclassified
// (computed against the in-memory `transactions`, mirroring the "rename cascades"
// pattern used elsewhere in Settings) — the user must click "Preview impact"
// then confirm with "Confirm & apply" before anything is saved or reclassified.
function AccountAliasesSection({ transactions, accountMap, aliases, onSave, prefillFragment }) {
  const [draft, setDraft] = useState(aliases || {});
  useEffect(() => { setDraft(aliases || {}); }, [aliases]);
  const [showPreview, setShowPreview] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set());
  const toggleExpanded = (a) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(a)) next.delete(a);
      else next.add(a);
      return next;
    });
  };
  // A new "Use this fragment" suggestion (Suggested rules panel) must stay
  // visible even if all rows are collapsed — expand every row so the
  // pre-filled add box is reachable, same fallback used before this section
  // had per-row collapse.
  useEffect(() => {
    if (prefillFragment && prefillFragment.nonce) setExpanded(new Set(ACCOUNTS));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillFragment && prefillFragment.nonce]);

  const setFrags = (account, frags) => {
    setDraft((prev) => ({ ...prev, [account]: frags }));
    setShowPreview(false); // any further edit invalidates a shown preview
  };

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(aliases || {}), [draft, aliases]);

  const impact = useMemo(() => {
    if (!dirty) return [];
    return computeAliasImpact(transactions, accountMap, buildAliasArray(draft));
  }, [dirty, draft, transactions, accountMap]);

  const handlePrimaryClick = () => {
    if (!showPreview) {
      setShowPreview(true);
      return;
    }
    onSave(draft);
    setShowPreview(false);
  };

  return (
    <div id="account-aliases-section">
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <span style={{ ...S.sectionTitle, margin: 0, fontSize: 13, fontWeight: 600 }}>Account aliases</span>
        <span style={{ fontSize: 11, color: "#8b94a3" }}>{ACCOUNTS.length}</span>
      </div>
      <div style={{ fontSize: 12, color: "#8b94a3", margin: "0 0 10px", lineHeight: 1.5 }}>
        Fragments matched (case/punctuation-insensitive) against the source
        account/card field when a transaction has no card mapping for its URN.
        Add or remove fragments per account, then preview the impact on
        existing transactions before saving.
      </div>
      {prefillFragment && prefillFragment.fragment ? (
        <div style={{ background: "#0b2a1f", border: "1px solid #14532d", borderRadius: 10, padding: "8px 10px", margin: "0 0 10px", fontSize: 12, color: "#86efac" }}>
          Suggested fragment "{prefillFragment.fragment}" pre-filled below in
          every account's add box — pick the right account and click "+".
        </div>
      ) : null}
      <div>
        {ACCOUNTS.map((a) => (
          <AccountAliasRow
            key={a}
            account={a}
            fragments={draft[a] || []}
            onChange={(frags) => setFrags(a, frags)}
            suggestedFragment={prefillFragment}
            expanded={expanded.has(a)}
            onToggle={() => toggleExpanded(a)}
          />
        ))}
      </div>
      {dirty && showPreview ? (
        <div style={{ background: "#1a1500", border: "1px solid #4b3a00", borderRadius: 10, padding: 10, margin: "6px 0 10px", fontSize: 12, color: "#fbbf24" }}>
          {impact.length === 0 ? (
            <div>No existing transactions would change account.</div>
          ) : (
            <>
              <div style={{ marginBottom: 6, fontWeight: 600 }}>
                {impact.length} transaction{impact.length === 1 ? "" : "s"} will be reclassified:
              </div>
              <div style={{ maxHeight: 160, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
                {impact.slice(0, 50).map((it) => (
                  <div key={it.id} style={{ color: "#e5e7eb" }}>
                    {it.date} · {it.description || it.srcAccount} —{" "}
                    <span style={{ color: "#8b94a3" }}>{it.from || "Unassigned"}</span> →{" "}
                    <span style={{ color: "#34d399" }}>{it.to}</span>
                  </div>
                ))}
                {impact.length > 50 ? <div style={{ color: "#8b94a3" }}>…and {impact.length - 50} more</div> : null}
              </div>
            </>
          )}
        </div>
      ) : null}
      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          onClick={handlePrimaryClick}
          disabled={!dirty}
          style={{ ...S.primaryBtn, marginTop: 4, opacity: dirty ? 1 : 0.5, cursor: dirty ? "pointer" : "not-allowed" }}
        >
          {showPreview ? "Confirm & apply" : "Preview impact"}
        </button>
        {showPreview ? (
          <button
            type="button"
            onClick={() => setShowPreview(false)}
            style={{ marginTop: 4, background: "transparent", border: "1px solid #2a313c", color: "#cbd5e1", borderRadius: 8, padding: "8px 16px", fontSize: 13, cursor: "pointer" }}
          >
            Cancel
          </button>
        ) : null}
      </div>
    </div>
  );
}

// Manage the user-editable lists (accounts + categories), persisted in Redis
// via /api/config. Renames cascade into existing data (handled in App), and
// items currently used by transactions can't be deleted (only renamed).
// One managed item: swipe left to reveal Edit/Delete, reorder via dragging
// the grip handle, or (when editing) an inline name field with Save/Cancel
// below.
function ManagedRow({ name, used, editing, editVal, setEditVal, onStartEdit, onCommitEdit, onCancelEdit, onDelete, rowRef, yShift, dragging, dragActive, onGripPointerDown, onGripPointerMove, onGripPointerEnd }) {
  const [dx, setDx] = useState(0);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const start = useRef(null);

  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 2500);
    return () => clearTimeout(t);
  }, [confirming]);

  // Any row's drag (not just this one, since a row being shifted to make
  // room for the drop target isn't itself "dragging") should close a
  // leftover swipe-open Edit/Delete rail — otherwise it stays visible
  // underneath the reorder shift. useLayoutEffect (not useEffect) so this
  // resolves before paint, with no visible flash of the open rail.
  useLayoutEffect(() => {
    if (dragActive) { setOpen(false); setDx(0); }
  }, [dragActive]);

  // Pointer Events (not touch-only) so the swipe-to-reveal gesture works
  // with mouse drags on desktop too, not just touch.
  const onRowPointerDown = (e) => {
    start.current = { x: e.clientX, y: e.clientY, base: open ? -SWIPE_ACTION_WIDTH : 0, horiz: null };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
  };
  const onRowPointerMove = (e) => {
    if (!start.current) return;
    const ddx = e.clientX - start.current.x;
    const ddy = e.clientY - start.current.y;
    if (start.current.horiz === null && (Math.abs(ddx) > 6 || Math.abs(ddy) > 6)) start.current.horiz = Math.abs(ddx) > Math.abs(ddy);
    if (!start.current.horiz) return;
    setDx(Math.max(-SWIPE_ACTION_WIDTH, Math.min(0, start.current.base + ddx)));
  };
  const onRowPointerEnd = () => {
    if (!start.current) return;
    const shouldOpen = dx < -SWIPE_ACTION_WIDTH / 2;
    setOpen(shouldOpen);
    setDx(shouldOpen ? -SWIPE_ACTION_WIDTH : 0);
    start.current = null;
  };
  const translate = start.current ? dx : open ? -SWIPE_ACTION_WIDTH : 0;
  const close = () => { setOpen(false); setDx(0); };

  if (editing) {
    return (
      <div style={{ background: "#161a20", border: "1px solid #1e2530", borderRadius: 10, padding: 10 }}>
        <input
          autoFocus
          value={editVal}
          onChange={(e) => setEditVal(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") onCommitEdit(); if (e.key === "Escape") onCancelEdit(); }}
          style={{ width: "100%", boxSizing: "border-box", background: "#0f1216", color: "#e5e7eb", border: "1px solid #2a313c", borderRadius: 8, padding: "9px 11px", fontSize: 14 }}
        />
        <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", marginTop: 6 }}>
          <button onClick={onCommitEdit} style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "#0A84FF", border: "none", color: "#fff", borderRadius: 8, padding: "5px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
            <Check size={13} /> Save
          </button>
          <button onClick={onCancelEdit} style={{ background: "transparent", border: "1px solid #2a313c", color: "#cbd5e1", borderRadius: 8, padding: "5px 12px", fontSize: 12, cursor: "pointer" }}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ position: "relative", borderRadius: 10, overflow: dragActive ? "visible" : "hidden" }}>
      {/* Swipe action rail — only the foreground row is translated during a
          drag (this row's own drag, or another row's shift to make room),
          so this sibling rail would sit exposed at its untransformed spot
          once the foreground slides away from covering it. Hide it
          entirely while any drag is active in the list. */}
      {!dragActive && (
      <div style={{ position: "absolute", inset: 0, display: "flex", justifyContent: "flex-end" }}>
        <button
          onClick={() => { close(); onStartEdit(); }}
          style={{ ...S.swipeAction, width: SWIPE_ACTION_WIDTH / 2, background: "#1e3a5f", color: "#93c5fd" }}
        >
          <Pencil size={16} /><span style={{ fontSize: 10, marginTop: 3 }}>Edit</span>
        </button>
        <button
          onClick={() => {
            if (used) return;
            if (!confirming) { setConfirming(true); }
            else { close(); setConfirming(false); onDelete(); }
          }}
          disabled={!!used}
          title={used ? `In use by ${used} transaction(s) — rename instead` : confirming ? "Click again to confirm" : "Delete"}
          style={{ ...S.swipeAction, width: SWIPE_ACTION_WIDTH / 2, background: "#7f1d1d", color: "#fca5a5", opacity: used ? 0.4 : 1 }}
        >
          <Trash2 size={16} /><span style={{ fontSize: 10, marginTop: 3 }}>{confirming ? "Confirm?" : "Delete"}</span>
        </button>
      </div>
      )}

      {/* Foreground row */}
      <div
        ref={rowRef}
        onPointerDown={onRowPointerDown}
        onPointerMove={onRowPointerMove}
        onPointerUp={onRowPointerEnd}
        onPointerCancel={onRowPointerEnd}
        style={{
          display: "flex", alignItems: "center", gap: 8,
          background: "#161a20", border: "1px solid #1e2530", borderRadius: 10,
          padding: "8px 10px", position: "relative",
          touchAction: "pan-y",
          transform: `translateX(${translate}px) translateY(${yShift || 0}px)`,
          transition: start.current || dragging ? "none" : "transform 0.15s ease",
          zIndex: dragging ? 10 : "auto",
          boxShadow: dragging ? "0 4px 14px rgba(0,0,0,0.4)" : "none",
        }}
      >
        <button
          onPointerDown={(e) => { e.stopPropagation(); onGripPointerDown(e); }}
          onPointerMove={(e) => { e.stopPropagation(); onGripPointerMove(e); }}
          onPointerUp={(e) => { e.stopPropagation(); onGripPointerEnd(e); }}
          onPointerCancel={(e) => { e.stopPropagation(); onGripPointerEnd(e); }}
          title="Drag to reorder"
          style={{ ...S.reorderBtn, flexShrink: 0, cursor: dragging ? "grabbing" : "grab", touchAction: "none" }}
        >
          <GripVertical size={16} />
        </button>
        <div style={{ flex: 1, minWidth: 0, fontSize: 13, color: "#e5e7eb", overflowWrap: "anywhere" }}>
          {name}
          {used ? <span style={{ color: "#8b94a3", fontSize: 11 }}> · {used} txn{used === 1 ? "" : "s"}</span> : null}
        </div>
      </div>
    </div>
  );
}

// `bare`: renders just the subheading + list + add box, without the outer
// CollapsibleCard chrome — used to nest two lists (Expense/Income) inside
// one shared card.
function ManagedList({ title, items, usage, onAdd, onRename, onDelete, onReorder, bare = false }) {
  const [adding, setAdding] = useState("");
  const [editName, setEditName] = useState(null);
  const [editVal, setEditVal] = useState("");
  // Drag-to-reorder: dragged row follows the pointer 1:1 (`delta`), the
  // other rows shift by a full row height to open a gap at `target` — the
  // real `items` order is only committed once, on pointer up.
  const [drag, setDrag] = useState(null); // { idx, startY, delta, height, target }
  const rowRefs = useRef([]);
  rowRefs.current = [];

  const startEdit = (name) => { setEditName(name); setEditVal(name); };
  const cancelEdit = () => { setEditName(null); setEditVal(""); };
  const commitEdit = () => {
    const v = editVal.trim();
    if (v && v !== editName) onRename(editName, v);
    cancelEdit();
  };
  const commitAdd = () => {
    const v = adding.trim();
    if (v) onAdd(v);
    setAdding("");
  };

  const onGripPointerDown = (idx) => (e) => {
    e.preventDefault();
    const height = (rowRefs.current[idx]?.offsetHeight || 40) + 6; // + column gap
    setDrag({ idx, startY: e.clientY, delta: 0, height, target: idx });
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
  };
  const onDragPointerMove = (e) => {
    if (!drag) return;
    const delta = e.clientY - drag.startY;
    const rawTarget = drag.idx + Math.round(delta / drag.height);
    const target = Math.max(0, Math.min(items.length - 1, rawTarget));
    setDrag((d) => (d ? { ...d, delta, target } : d));
  };
  const onDragPointerEnd = () => {
    if (!drag) return;
    if (drag.target !== drag.idx) {
      const next = [...items];
      const [moved] = next.splice(drag.idx, 1);
      next.splice(drag.target, 0, moved);
      onReorder?.(next);
    }
    setDrag(null);
  };
  const dragShiftFor = (idx) => {
    if (!drag) return 0;
    if (idx === drag.idx) return drag.delta;
    if (drag.idx < drag.target && idx > drag.idx && idx <= drag.target) return -drag.height;
    if (drag.idx > drag.target && idx >= drag.target && idx < drag.idx) return drag.height;
    return 0;
  };

  const content = (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {items.map((name, idx) => (
          <ManagedRow
            key={name}
            rowRef={(el) => (rowRefs.current[idx] = el)}
            name={name}
            used={usage[name] || 0}
            editing={editName === name}
            editVal={editVal}
            setEditVal={setEditVal}
            onStartEdit={() => startEdit(name)}
            onCommitEdit={commitEdit}
            onCancelEdit={cancelEdit}
            onDelete={() => onDelete(name)}
            yShift={dragShiftFor(idx)}
            dragging={!!drag && drag.idx === idx}
            dragActive={!!drag}
            onGripPointerDown={onGripPointerDown(idx)}
            onGripPointerMove={onDragPointerMove}
            onGripPointerEnd={onDragPointerEnd}
          />
        ))}
      </div>
      {/* Add box: the text field takes most of the width; compact + button. */}
      <div style={{ display: "flex", gap: 8, alignItems: "stretch", marginTop: 8 }}>
        <input
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") commitAdd(); }}
          placeholder={`Add ${title.toLowerCase()}…`}
          style={{ flex: 1, minWidth: 0, background: "#0f1216", color: "#e5e7eb", border: "1px solid #2a313c", borderRadius: 8, padding: "9px 11px", fontSize: 14 }}
        />
        <button
          onClick={commitAdd}
          disabled={!adding.trim()}
          title="Add"
          style={{ flexShrink: 0, display: "grid", placeItems: "center", width: 42, background: "#0A84FF", border: "none", borderRadius: 8, color: "#fff", cursor: "pointer", opacity: adding.trim() ? 1 : 0.4 }}
        >
          <Plus size={18} />
        </button>
      </div>
    </>
  );

  if (bare) {
    return (
      <div>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "#e5e7eb" }}>{title}</span>
          <span style={{ marginLeft: "auto", fontSize: 11, color: "#8b94a3" }}>{items.length}</span>
        </div>
        {content}
      </div>
    );
  }

  return (
    <CollapsibleCard title={title} badge={items.length}>
      {content}
    </CollapsibleCard>
  );
}

// ===========================================================================
// Audit tab
// ===========================================================================

// "Suggested rules": read-only lists of classification gaps detected purely
// from in-memory `transactions` — Unassigned account fragments (A), "Other"
// tokens with a raw `ckCategory` (B), repeated manual category corrections (C)
// and merchants stuck in "Other" with no source category at all (D, the
// SimpleFin case) — each seen more than once. No auto-write: every action just
// scrolls/pre-fills the
// existing "Account aliases" / "Category mapping" sections so the user picks
// the destination and saves through those sections' own existing flows.
// Dismissal is persisted household-wide via /api/dismissed-suggestions (Redis,
// same auth/scope as the rest of Settings), so it survives tab switches,
// reloads and other devices — not just client-side for the current session.
function SuggestedRulesSection({ suggestedFragments, suggestedTokens, suggestedCorrections, suggestedOtherFragments, dismissedSuggestions, onDismissSuggestion, onUseFragment, onReviewToken, onCreateRule }) {
  const dismissed = useMemo(() => new Set(dismissedSuggestions || []), [dismissedSuggestions]);
  const fragments = suggestedFragments.filter((f) => !dismissed.has(`frag:${f.fragment}`));
  const tokens = suggestedTokens.filter((t) => !dismissed.has(`tok:${t.token}`));
  const corrections = (suggestedCorrections || []).filter((c) => !dismissed.has(`manual:${c.key}`));
  // Group D uses its own dismissal prefix on the same persisted list.
  const otherFragments = (suggestedOtherFragments || []).filter((c) => !dismissed.has(`otherdesc:${c.key}`));
  const total = fragments.length + tokens.length + corrections.length + otherFragments.length;

  const dismiss = (key) => onDismissSuggestion?.(key);

  return (
    <CollapsibleCard title="Suggested rules" badge={total > 0 ? total : undefined} defaultOpen>
      {total === 0 ? (
        <div style={{ fontSize: 13, color: "#8b94a3" }}>Nothing to suggest yet.</div>
      ) : (
      <>
      <div style={{ fontSize: 12, color: "#8b94a3", margin: "0 0 10px", lineHeight: 1.5 }}>
        Patterns detected in your current transactions that repeat often
        enough to be worth turning into a rule. Nothing here is saved
        automatically — each action opens the matching section so you can
        pick the destination and save yourself.
      </div>

      <div style={{ fontSize: 12, color: "#cbd5e1", fontWeight: 600, margin: "4px 0 6px" }}>
        Unassigned account fragments
      </div>
      {fragments.length === 0 ? (
        <div style={{ fontSize: 12, color: "#8b94a3", marginBottom: 10 }}>Nothing repeats enough to suggest.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>
          {fragments.map((f) => (
            <div key={f.fragment} style={{ background: "#161a20", border: "1px solid #1e2530", borderRadius: 10, padding: "8px 10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0, fontSize: 12, fontFamily: "monospace", color: "#e5e7eb", overflowWrap: "anywhere" }}>
                  {f.fragment}
                </div>
                <span style={{ fontSize: 11, color: "#8b94a3", flexShrink: 0 }}>{f.count} unassigned</span>
              </div>
              {f.examples.length ? (
                <div style={{ fontSize: 11, color: "#8b94a3", marginTop: 4, overflowWrap: "anywhere" }}>
                  e.g. {f.examples.join(" · ")}
                </div>
              ) : null}
              <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                <button
                  type="button"
                  onClick={() => onUseFragment(f.fragment)}
                  style={{ background: "#0A84FF", border: "none", color: "#fff", borderRadius: 8, padding: "5px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                >
                  Use this fragment
                </button>
                <button
                  type="button"
                  onClick={() => dismiss(`frag:${f.fragment}`)}
                  title="Dismiss"
                  style={{ background: "transparent", border: "1px solid #2a313c", color: "#8b94a3", borderRadius: 8, padding: "5px 10px", fontSize: 12, cursor: "pointer" }}
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ fontSize: 12, color: "#cbd5e1", fontWeight: 600, margin: "4px 0 6px" }}>
        Category tokens mapped to "Other"
      </div>
      {tokens.length === 0 ? (
        <div style={{ fontSize: 12, color: "#8b94a3" }}>Nothing repeats enough to suggest.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {tokens.map((t) => (
            <div key={t.token} style={{ background: "#161a20", border: "1px solid #1e2530", borderRadius: 10, padding: "8px 10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0, fontSize: 12, fontFamily: "monospace", color: "#e5e7eb", overflowWrap: "anywhere" }}>
                  {t.token}
                </div>
                <span style={{ fontSize: 11, color: "#8b94a3", flexShrink: 0 }}>{t.count} txns in Other</span>
              </div>
              {t.examples.length ? (
                <div style={{ fontSize: 11, color: "#8b94a3", marginTop: 4, overflowWrap: "anywhere" }}>
                  e.g. {t.examples.join(" · ")}
                </div>
              ) : null}
              <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                <button
                  type="button"
                  onClick={() => onReviewToken(t.token)}
                  style={{ background: "#0A84FF", border: "none", color: "#fff", borderRadius: 8, padding: "5px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                >
                  Review this token
                </button>
                <button
                  type="button"
                  onClick={() => dismiss(`tok:${t.token}`)}
                  title="Dismiss"
                  style={{ background: "transparent", border: "1px solid #2a313c", color: "#8b94a3", borderRadius: 8, padding: "5px 10px", fontSize: 12, cursor: "pointer" }}
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ fontSize: 12, color: "#cbd5e1", fontWeight: 600, margin: "12px 0 6px" }}>
        Manual category corrections
      </div>
      {corrections.length === 0 ? (
        <div style={{ fontSize: 12, color: "#8b94a3" }}>No repeated manual corrections yet.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {corrections.map((c) => (
            <div key={c.key} style={{ background: "#161a20", border: "1px solid #1e2530", borderRadius: 10, padding: "8px 10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0, fontSize: 12, fontFamily: "monospace", color: "#e5e7eb", overflowWrap: "anywhere" }}>
                  {c.pattern}
                </div>
                <span style={{ fontSize: 11, color: "#8b94a3", flexShrink: 0 }}>{c.count} corrected → {c.destinationCategory}</span>
              </div>
              {c.examples.length ? (
                <div style={{ fontSize: 11, color: "#8b94a3", marginTop: 4, overflowWrap: "anywhere" }}>
                  {c.examples.map((ex, i) => (
                    <div key={i}>
                      {ex.description}
                      {ex.autoCategory ? (
                        <span style={{ color: "#636366" }}> — was {ex.autoCategory} → you: {ex.category || c.destinationCategory}</span>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
              <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                <button
                  type="button"
                  onClick={() => onCreateRule(c)}
                  style={{ background: "#0A84FF", border: "none", color: "#fff", borderRadius: 8, padding: "5px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                >
                  Create rule from this
                </button>
                <button
                  type="button"
                  onClick={() => dismiss(`manual:${c.key}`)}
                  title="Dismiss"
                  style={{ background: "transparent", border: "1px solid #2a313c", color: "#8b94a3", borderRadius: 8, padding: "5px 10px", fontSize: 12, cursor: "pointer" }}
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ fontSize: 12, color: "#cbd5e1", fontWeight: 600, margin: "12px 0 6px" }}>
        Merchants stuck in "Other"
      </div>
      {otherFragments.length === 0 ? (
        <div style={{ fontSize: 12, color: "#8b94a3" }}>
          Nothing repeats enough to suggest.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {otherFragments.map((c) => (
            <div key={c.key} style={{ background: "#161a20", border: "1px solid #1e2530", borderRadius: 10, padding: "8px 10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0, fontSize: 12, fontFamily: "monospace", color: "#e5e7eb", overflowWrap: "anywhere" }}>
                  {c.pattern}
                </div>
                <span style={{ fontSize: 11, color: "#8b94a3", flexShrink: 0 }}>{c.count} in Other</span>
              </div>
              {c.examples.length ? (
                <div style={{ fontSize: 11, color: "#8b94a3", marginTop: 4, overflowWrap: "anywhere" }}>
                  e.g. {c.examples.join(" · ")}
                </div>
              ) : null}
              <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                <button
                  type="button"
                  onClick={() => onCreateRule(c)}
                  style={{ background: "#0A84FF", border: "none", color: "#fff", borderRadius: 8, padding: "5px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                >
                  Create rule from this
                </button>
                <button
                  type="button"
                  onClick={() => dismiss(`otherdesc:${c.key}`)}
                  title="Dismiss"
                  style={{ background: "transparent", border: "1px solid #2a313c", color: "#8b94a3", borderRadius: 8, padding: "5px 10px", fontSize: 12, cursor: "pointer" }}
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      </>
      )}
    </CollapsibleCard>
  );
}

// Lists the automatic daily Redis snapshots (written on the first save of
// each UTC day, TTL 30 days) and restores one through the normal restore
// flow — the restored array goes through PUT /api/transactions, so
// optimistic concurrency and server-side validation still apply. Restore
// requires a 2-click confirm (same pattern as ManagedRow's delete).
function SnapshotsSection({ onRestore, transactions, blocked }) {
  const [health,setHealth]=useState(null);
  const [retention,setRetention]=useState(retentionDays);
  const [snapshot,setSnapshot]=useState(null);
  const [snapshots, setSnapshots] = useState(null); // null = not loaded yet
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [confirmDate, setConfirmDate] = useState(null);
  const [busyDate, setBusyDate] = useState(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/snapshots", { headers: buildAuthHeaders() });
      if (!res.ok) throw new Error(`Load failed (${res.status})`);
      const data = await res.json();
      setHealth(data.health);
      setRetention(data.retentionDays || retentionDays);
      setSnapshots(Array.isArray(data.snapshots) ? data.snapshots : []);
    } catch (err) {
      setError(err.message || "Failed to load snapshots");
      setSnapshots([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  // 2-click confirm with auto-reset, mirroring the delete chips elsewhere.
  useEffect(() => {
    if (!confirmDate) return;
    const t = setTimeout(() => setConfirmDate(null), 2500);
    return () => clearTimeout(t);
  }, [confirmDate]);

  const restore = async (date) => {
    if (confirmDate !== date) {
      setConfirmDate(date);
      return;
    }
    setConfirmDate(null);
    setBusyDate(date);
    setError("");
    try {
      const res = await fetch(`/api/snapshots?date=${date}`, { headers: buildAuthHeaders() });
      if (!res.ok) throw new Error(`Snapshot fetch failed (${res.status})`);
      const data = await res.json();
      if (!Array.isArray(data.transactions) || data.transactions.length === 0) {
        throw new Error("Snapshot is empty — not restoring");
      }
      if(F.C5){setSnapshot(data);return;}
      if(window.confirm("Replace with "+data.transactions.length+" entries from "+data.savedAt+"?")) await onRestore(data.transactions);
    } catch (err) {
      setError(err.message || "Restore failed");
    } finally {
      setBusyDate(null);
    }
  };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <span style={{ ...S.sectionTitle, margin: 0, fontSize: 13, fontWeight: 600 }}>Daily snapshots</span>
        {snapshots && snapshots.length ? <span style={{ fontSize: 11, color: "#8b94a3" }}>{snapshots.length}</span> : null}
      </div>
      <div style={{ fontSize: 11, color: "#8b94a3", marginBottom: 10 }}>
        Up to {retention} days. The first successful snapshot each UTC day excludes later edits. Restoring can replace your current transactions.
      </div>
      {F.E1 && health && <div style={S.reviewNote}>
        Ledger · {(health.bytes/1048576).toFixed(2)} MiB · Redis {health.memoryPct==null?"usage unavailable":health.memoryPct+"% used"}
        {health.memoryPct>=80 && <p style={{color:"#fbbf24"}}>Low storage. Export a backup and review capacity.</p>}
        {snapshots?.length>0 && <div>Latest copy · {snapshots[0]} UTC</div>}
      </div>}
      {snapshot && <div style={S.card} key={snapshot.savedAt}>
        {F.C4 && <p>{new Date(snapshot.savedAt).toLocaleString()} · {snapshot.transactions.length} entries</p>}
        <ArchivePanel {...{S,transactions,blocked,snapshot}} headers={buildAuthHeaders} download={triggerDownload}/>
      </div>}
      {loading && <div style={{ fontSize: 12, color: "#8b94a3" }}>Loading…</div>}
      {error && <div style={{ fontSize: 12, color: "#f87171", marginBottom: 8 }}>{error}</div>}
      {snapshots && snapshots.length === 0 && !loading && (
        <div style={{ fontSize: 12, color: "#8b94a3" }}>No snapshots yet — they appear after the first save of a day.</div>
      )}
      {snapshots && snapshots.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {snapshots.map((date) => (
            <div key={date} style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ flex: 1, fontSize: 13, color: "#e5e7eb", fontVariantNumeric: "tabular-nums" }}>{date}</span>
              <button
                onClick={() => restore(date)}
                disabled={busyDate !== null}
                style={{
                  ...S.secondaryBtn,
                  fontSize: 11,
                  padding: "4px 10px",
                  color: confirmDate === date ? "#f87171" : undefined,
                  borderColor: confirmDate === date ? "rgba(248,113,113,0.5)" : undefined,
                  opacity: busyDate && busyDate !== date ? 0.5 : 1,
                }}
              >
                {busyDate === date ? "Restoring…" : confirmDate === date ? "Confirm restore?" : "Restore"}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Settings editor for the monthly budgets map ({ [category]: number }).
// Draft is local; "Save budgets" persists only positive numeric values.
function BudgetsSection({ budgets, expenseCategories, onSave, hideValues }) {
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const [reveal,setReveal]=useState(false);
  useEffect(()=>setReveal(false),[hideValues]);
  const [draft, setDraft] = useState(() => ({ ...(budgets || {}) }));
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    setDraft({ ...(budgets || {}) });
    setDirty(false);
  }, [budgets]);
  const setVal = (cat, v) => {
    setDraft((d) => ({ ...d, [cat]: v }));
    setDirty(true);
  };
  const handleSave = async () => {
    const clean = {};
    for (const cat of expenseCategories) {
      const n = parseFloat(draft[cat]);
      if (Number.isFinite(n) && n > 0) clean[cat] = n;
    }
    setBusy(true);
    const ok=await onSave(clean);
    setBusy(false);
    setFailed(!ok);
    if(ok){setDirty(false);setReveal(false);}
  };
  if(F.S2 && hideValues && !reveal) return <button style={S.secondaryBtn} onClick={()=>setReveal(true)}>Reveal budgets for this edit</button>;
  const count = Object.values(budgets || {}).filter((v) => Number(v) > 0).length;
  return (
    <CollapsibleCard title="Monthly budgets" badge={count}>
      <div style={{ fontSize: 11, color: "#8b94a3", marginBottom: 10 }}>
        Monthly spending limit per expense category — leave empty for no
        budget. Categories with a budget show bullet bars on the Home tab for
        the selected month.
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {expenseCategories.map((cat) => (
          <div key={cat} style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ flex: 1, fontSize: 13, color: "#e5e7eb", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cat}</span>
            <input
              type="number"
              min="0"
              step="10"
              inputMode="decimal"
              placeholder="—"
              aria-label={cat+" monthly limit"} disabled={busy}
              value={draft[cat] ?? ""}
              onChange={(e) => setVal(cat, e.target.value)}
              style={{ ...S.input, width: 110, textAlign: "right" }}
            />
          </div>
        ))}
      </div>
      {dirty && (
        <button disabled={busy} onClick={handleSave} style={{ ...S.primaryBtn, marginTop: 12 }}>
          {busy?"Saving…":failed?"Not saved · Retry":"Save budgets"}
        </button>
      )}
    </CollapsibleCard>
  );
}

// One tappable row of the grouped Settings list (iOS-style): title on the
// left, optional count/pill on the right, chevron. `dot` draws the same
// "new SimpleFin accounts" indicator the TabBar badge uses.
function SettingsRow({ label, value, pill, dot, danger, chevron = true, first, onClick }) {
  const interactive = typeof onClick === "function";
  const Tag = interactive ? "button" : "div";
  return (
    <Tag
      {...(interactive ? { type: "button", onClick } : {})}
      style={{
        ...S.settingsRow,
        ...(first ? null : S.settingsRowSep),
        cursor: interactive ? "pointer" : "default",
      }}
    >
      <span style={{ ...S.settingsRowLabel, color: danger ? "#f87171" : "#e5e7eb" }}>{label}</span>
      {dot ? <span style={S.settingsRowDot} /> : null}
      <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
        {pill ? <span style={S.settingsRowPill}>{pill}</span> : null}
        {value != null ? <span style={S.settingsRowValue}>{value}</span> : null}
        {chevron && interactive ? <ChevronRight size={16} color="#636366" /> : null}
      </span>
    </Tag>
  );
}

// The Settings tab is an iOS-style grouped list (v1.75.0): every section lives
// behind a row that opens a full sub-view inside <main>, instead of the old
// stack of 7 collapsible cards. `settingsView` is local UI state only — the
// tab is remounted by TabErrorBoundary's `key={tab}`, so leaving and coming
// back always lands on the list again. The section components themselves are
// unchanged; BareCardContext strips their own CollapsibleCard chrome while
// they render inside a sub-view.
function SettingsTab({ hideValues,
  transactions, accountMap, accountAliases, onSaveAccountAliases,
  dismissedSuggestions, onDismissSuggestion,
  ckCategoryMap, onSaveCkCategoryMap,
  categoryDescriptionRules, onSaveCategoryDescriptionRules,
  config,
  money, sfBalances,
  onSetSimplefinMapping, onSetSimplefinType, onSetSimplefinIgnored, onRemoveSimplefinLegacyPatterns,
  onAddAccount, onRenameAccount, onDeleteAccount,
  onAddCategory, onRenameCategory, onDeleteCategory,
  onReorderAccounts, onReorderCategories,
  backupBlocked, onRestoreTransactions,
  budgets, onSaveBudgets,
  settingsBadge = 0, onLogout, initialView = "list",
}) {
  const usage = useMemo(() => {
    const acc = {}, cat = {};
    for (const t of transactions) {
      if (t.account) acc[t.account] = (acc[t.account] || 0) + 1;
      if (t.category) cat[t.category] = (cat[t.category] || 0) + 1;
    }
    return { acc, cat };
  }, [transactions]);
  const aliasesArray = useMemo(() => buildAliasArray(accountAliases || {}), [accountAliases]);
  const suggestedFragments = useMemo(
    () => detectSuggestedAliasFragments(transactions, aliasesArray),
    [transactions, aliasesArray]
  );
  const suggestedTokens = useMemo(
    () => detectSuggestedCategoryTokens(transactions, ckCategoryMap),
    [transactions, ckCategoryMap]
  );
  const suggestedCorrections = useMemo(
    () => detectManualCategoryCorrections(transactions, categoryDescriptionRules),
    [transactions, categoryDescriptionRules]
  );
  const suggestedOtherFragments = useMemo(
    () => detectOtherDescriptionFragments(transactions, categoryDescriptionRules),
    [transactions, categoryDescriptionRules]
  );
  // Same dismissal filter SuggestedRulesSection applies internally — repeated
  // here (and only here) so the list row can show a "N new" pill without
  // opening the section.
  const suggestedTotal = useMemo(() => {
    const dismissed = new Set(dismissedSuggestions || []);
    return (
      suggestedFragments.filter((f) => !dismissed.has(`frag:${f.fragment}`)).length +
      suggestedTokens.filter((t) => !dismissed.has(`tok:${t.token}`)).length +
      (suggestedCorrections || []).filter((c) => !dismissed.has(`manual:${c.key}`)).length +
      (suggestedOtherFragments || []).filter((c) => !dismissed.has(`otherdesc:${c.key}`)).length
    );
  }, [dismissedSuggestions, suggestedFragments, suggestedTokens, suggestedCorrections, suggestedOtherFragments]);

  // Pre-fill/highlight signals for the "Account aliases"/"Category mapping"/
  // "Description rules" sections below, set by the "Use this fragment"/"Review
  // this token"/"Create rule from this" buttons. Never written anywhere —
  // purely local UI state driving a pre-filled/highlighted field the user
  // still has to act on and save. Each one now also navigates to the matching
  // sub-view (it used to scrollIntoView + force the collapsible open).
  const [aliasPrefill, setAliasPrefill] = useState(null);
  const [categoryHighlight, setCategoryHighlight] = useState(null);
  const [rulePrefill, setRulePrefill] = useState(null);

  const [view, setView] = useState(initialView || "list");
  // Sub-views open at the top: <main> is the only scroll parent, and it keeps
  // whatever offset the list was left at otherwise.
  useEffect(() => {
    document.querySelector("main")?.scrollTo?.({ top: 0 });
  }, [view]);

  const handleUseFragment = (fragment) => {
    setAliasPrefill({ fragment, nonce: Date.now() });
    setView("aliases");
  };
  const handleReviewToken = (token) => {
    setCategoryHighlight({ token, nonce: Date.now() });
    setView("ckmap");
  };
  const handleCreateRule = (correction) => {
    setRulePrefill({
      pattern: correction.pattern,
      matchField: "description",
      destinationCategory: correction.destinationCategory,
      nonce: Date.now(),
    });
    setView("rules");
  };

  const sfAccountCount = (sfBalances?.accountBalances || []).length;
  const budgetCount = Object.values(budgets || {}).filter((v) => Number(v) > 0).length;
  const catalogCount =
    config.accounts.length + config.expenseCategories.length + config.incomeCategories.length;

  const groups = [
    {
      title: "Categorization",
      rows: [
        { id: "suggested", label: "Suggested rules", pill: suggestedTotal > 0 ? `${suggestedTotal} new` : null },
        { id: "rules", label: "Description rules", value: (categoryDescriptionRules || []).length || null },
        { id: "ckmap", label: "Category mapping" },
        { id: "aliases", label: "Account aliases" },
      ],
    },
    {
      title: "Accounts",
      rows: [
        { id: "simplefin", label: "SimpleFin accounts", value: sfAccountCount || null, dot: settingsBadge > 0 },
        { id: "catalog", label: "Accounts & categories", value: catalogCount },
      ],
    },
    { title: "Planning", rows: [{ id: "budgets", label: "Monthly budgets", value: budgetCount || null }] },
    {
      title: "Data",
      rows: [
        { id: "backup", label: "Backup & restore" },
        { id: "snapshots", label: "Daily snapshots" },
      ],
    },
  ];

  const SUB_VIEW_TITLES = {
    suggested: "Suggested rules",
    rules: "Description rules",
    ckmap: "Category mapping",
    aliases: "Account aliases",
    simplefin: "SimpleFin accounts",
    catalog: "Accounts & categories",
    budgets: "Monthly budgets",
    backup: "Backup & restore",
    snapshots: "Daily snapshots",
  };

  const renderSubView = () => {
    switch (view) {
      case "suggested":
        return (
          <SuggestedRulesSection
            suggestedFragments={suggestedFragments}
            suggestedTokens={suggestedTokens}
            suggestedCorrections={suggestedCorrections}
            suggestedOtherFragments={suggestedOtherFragments}
            dismissedSuggestions={dismissedSuggestions}
            onDismissSuggestion={onDismissSuggestion}
            onUseFragment={handleUseFragment}
            onReviewToken={handleReviewToken}
            onCreateRule={handleCreateRule}
          />
        );
      case "rules":
        return (
          <DescriptionRulesSection
            rules={categoryDescriptionRules}
            onSave={onSaveCategoryDescriptionRules}
            config={config}
            prefill={rulePrefill}
            transactions={transactions}
          />
        );
      case "ckmap":
        return (
          <CkCategoryMapSection
            transactions={transactions}
            map={ckCategoryMap}
            onSave={onSaveCkCategoryMap}
            config={config}
            highlightToken={categoryHighlight}
          />
        );
      case "aliases":
        return (
          <AccountAliasesSection
            transactions={transactions}
            accountMap={accountMap}
            aliases={accountAliases}
            onSave={onSaveAccountAliases}
            prefillFragment={aliasPrefill}
          />
        );
      case "simplefin":
        return (
          <SimplefinAccountsSection
            sfBalances={sfBalances}
            transactions={transactions}
            accountMap={accountMap}
            config={config}
            money={money}
            onSetMapping={onSetSimplefinMapping}
            onSetType={onSetSimplefinType}
            onSetIgnored={onSetSimplefinIgnored}
            onRemoveLegacyPatterns={onRemoveSimplefinLegacyPatterns}
          />
        );
      case "catalog":
        return (
          <>
            <ManagedList
              bare
              title="Accounts"
              items={config.accounts}
              usage={usage.acc}
              onAdd={onAddAccount}
              onRename={onRenameAccount}
              onDelete={onDeleteAccount}
              onReorder={onReorderAccounts}
            />
            <div style={{ borderTop: "1px solid #2a313c", margin: "14px 0" }} />
            <ManagedList
              bare
              title="Expense categories"
              items={config.expenseCategories}
              usage={usage.cat}
              onAdd={(n) => onAddCategory("expense", n)}
              onRename={onRenameCategory}
              onDelete={onDeleteCategory}
              onReorder={(names) => onReorderCategories("expense", names)}
            />
            <div style={{ borderTop: "1px solid #2a313c", margin: "14px 0" }} />
            <ManagedList
              bare
              title="Income categories"
              items={config.incomeCategories}
              usage={usage.cat}
              onAdd={(n) => onAddCategory("income", n)}
              onRename={onRenameCategory}
              onDelete={onDeleteCategory}
              onReorder={(names) => onReorderCategories("income", names)}
            />
          </>
        );
      case "budgets":
        return (
          <BudgetsSection hideValues={hideValues}
            budgets={budgets}
            expenseCategories={config.expenseCategories}
            onSave={onSaveBudgets}
          />
        );
      case "backup":
        if(F.C5)return <ArchivePanel S={S} headers={buildAuthHeaders} download={triggerDownload} transactions={transactions} blocked={backupBlocked}/>;
        return <DataBackupSection transactions={transactions} onRestore={onRestoreTransactions} />;
      case "snapshots":
        return <SnapshotsSection transactions={transactions} blocked={backupBlocked} onRestore={onRestoreTransactions} />;
      default:
        return null;
    }
  };

  if (view !== "list") {
    return (
      <div style={S.col}>
        <button type="button" onClick={() => setView("list")} style={S.settingsBackBtn}>
          <ChevronLeft size={18} color="#0A84FF" />
          <span>Settings</span>
        </button>
        {/* SnapshotsSection, AccountAliasesSection and CkCategoryMapSection
            render their own heading (title + count), so they would otherwise
            show two stacked titles. */}
        {view === "snapshots" || view === "aliases" || view === "ckmap" ? null : (
          <h3 style={S.sectionTitle}>{SUB_VIEW_TITLES[view] || "Settings"}</h3>
        )}
        <BareCardContext.Provider value={true}>{renderSubView()}</BareCardContext.Provider>
      </div>
    );
  }

  return (
    <div style={S.col}>
      {groups.map((g) => (
        <div key={g.title}>
          <h3 style={{ ...S.sectionTitle, marginBottom: 8 }}>{g.title}</h3>
          <div style={S.settingsGroup}>
            {g.rows.map((r, i) => (
              <SettingsRow
                key={r.id}
                label={r.label}
                value={r.value}
                pill={r.pill}
                dot={r.dot}
                first={i === 0}
                onClick={() => setView(r.id)}
              />
            ))}
          </div>
        </div>
      ))}
      <div>
        <h3 style={{ ...S.sectionTitle, marginBottom: 8 }}>About</h3>
        <div style={S.settingsGroup}>
          <SettingsRow label="Version" value={APP_VERSION} chevron={false} first />
          <SettingsRow label="Sign out" danger chevron={false} onClick={onLogout} />
        </div>
      </div>
    </div>
  );
}


// Local, client-side backup of the transaction ledger — downloads a JSON
// snapshot of everything currently in memory (the same array that feeds
// GET/PUT /api/transactions), and can restore that same snapshot back,
// replacing whatever is currently loaded. Purely client-side: no new
// endpoint, no change to the Redis-persisted shape.
function DataBackupSection({ transactions, onRestore }) {
  const [justDownloaded, setJustDownloaded] = useState(null);
  const [importStatus, setImportStatus] = useState(null); // { kind: "ok" | "error", text }
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!justDownloaded) return;
    const t = setTimeout(() => setJustDownloaded(null), 2000);
    return () => clearTimeout(t);
  }, [justDownloaded]);

  useEffect(() => {
    if (!importStatus) return;
    const t = setTimeout(() => setImportStatus(null), 4000);
    return () => clearTimeout(t);
  }, [importStatus]);

  const handleBackup = () => {
    if(F.S2 && !window.confirm("This file contains full financial values. Store it privately. Continue?"))return;
    const payload = { transactions, exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    triggerDownload(blob, `household-transactions-backup-${todayISO()}.json`);
    setJustDownloaded(transactions.length);
  };

  const handleImportClick = () => fileInputRef.current?.click();

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file later
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      let rows = Array.isArray(parsed) ? parsed : parsed?.transactions;
      if (!Array.isArray(rows)) throw new Error("File does not contain a transactions array.");
      // Shape check before wiping the ledger with arbitrary JSON: every row
      // must at least look like a transaction (date + finite amount). Rows
      // without an id (hand-edited files) get one assigned.
      const invalid = rows.filter(
        (r) =>
          !r || typeof r !== "object" || Array.isArray(r) ||
          !/^\d{4}-\d{2}-\d{2}/.test(String(r.date || "")) ||
          !Number.isFinite(Number(r.amount))
      ).length;
      if (invalid > 0) {
        throw new Error(`Not a valid backup: ${invalid} row${invalid === 1 ? "" : "s"} missing a date/amount.`);
      }
      rows = rows.map((r) => (r.id ? r : { ...r, id: uid() }));
      const confirmed = window.confirm(
        `Restore ${rows.length} transaction${rows.length === 1 ? "" : "s"} from this backup? ` +
        `This replaces all ${transactions.length} transaction${transactions.length === 1 ? "" : "s"} currently loaded.`
      );
      if (!confirmed) return;
      await onRestore(rows);
      setImportStatus({ kind: "ok", text: `Restored ${rows.length} transaction${rows.length === 1 ? "" : "s"}.` });
    } catch (err) {
      setImportStatus({ kind: "error", text: err.message || "Could not read this file." });
    }
  };

  return (
    <div>
      {/* No inline title: this section now owns a whole Settings sub-view
          ("Backup & restore"), which already renders the heading. */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button type="button" style={S.primaryBtn} onClick={handleBackup}>
          Backup transactions
        </button>
        <button type="button" style={S.secondaryBtn} onClick={handleImportClick}>
          Restore from backup
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json"
          style={{ display: "none" }}
          onChange={handleFileChange}
        />
      </div>
      <div style={{ fontSize: 12, color: importStatus?.kind === "error" ? "#e5484d" : "#8b94a3", marginTop: 8 }}>
        {importStatus
          ? importStatus.text
          : justDownloaded !== null
          ? `Downloaded ${justDownloaded} transaction${justDownloaded === 1 ? "" : "s"}.`
          : "Backup downloads a local JSON copy of all your transactions. Restore replaces all currently loaded transactions with the contents of a backup file."}
      </div>
    </div>
  );
}

// Editable Credit Karma -> ledger category mapping. Lists every token known
// from the seed plus any raw `ckCategory` token seen in already-loaded
// transactions that isn't in the seed (so a category the exporters never
// tokenized before still shows up here for review). Each row's destination is
// a dropdown of current expense/income categories plus "Transfer" and "Other
// Income" (both valid targets per `mapCkCategory`'s Transfer/Income branches).
// Saving is a plain PUT — no impact preview, no retroactive cascade: this
// only changes how NEW imports map `ckCategory` -> `category` from now on.
function CkCategoryMapSection({ transactions, map, onSave, config, highlightToken }) {
  const [draft, setDraft] = useState(map || {});
  useEffect(() => { setDraft(map || {}); }, [map]);

  const destinationOptions = useMemo(() => {
    const expense = config?.expenseCategories || EXPENSE_CATEGORIES;
    const income = config?.incomeCategories || INCOME_CATEGORIES;
    return [...expense, ...income, TRANSFER_CATEGORY];
  }, [config]);

  // Tokens: seed keys ∪ any ckCategory token observed in loaded transactions
  // that isn't already a seed key (surfaces categories the seed doesn't cover
  // yet, e.g. a new Credit Karma category added after the seed was written).
  const tokens = useMemo(() => {
    const seen = new Set(Object.keys(DEFAULT_CK_CATEGORY_MAP));
    const extra = [];
    for (const t of transactions || []) {
      if (!t.ckCategory) continue;
      const tok = ckCategoryToken(t.ckCategory);
      if (tok && !seen.has(tok)) {
        seen.add(tok);
        extra.push(tok);
      }
    }
    extra.sort();
    return [...Object.keys(DEFAULT_CK_CATEGORY_MAP).sort(), ...extra];
  }, [transactions]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(map || {}), [draft, map]);

  const setDestination = (token, dest) => {
    setDraft((prev) => ({ ...prev, [token]: dest }));
  };

  return (
    <div id="category-mapping-section">
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <span style={{ ...S.sectionTitle, margin: 0, fontSize: 13, fontWeight: 600 }}>Category mapping</span>
        <span style={{ fontSize: 11, color: "#8b94a3" }}>{tokens.length}</span>
      </div>
      <div style={{ fontSize: 12, color: "#8b94a3", margin: "0 0 10px", lineHeight: 1.5 }}>
        Where each Credit Karma category token lands in the ledger. Transfer
        and Income (both handled by dedicated rules before this table) are
        also selectable as destinations for special cases. Saving only
        affects future imports — existing transactions keep their current
        category.
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {tokens.map((token) => (
          <div
            key={token}
            style={{
              display: "flex", alignItems: "center", gap: 8, borderRadius: 10, padding: "8px 10px",
              background: highlightToken && highlightToken.token === token ? "#1a1500" : "#161a20",
              border: highlightToken && highlightToken.token === token ? "1px solid #4b3a00" : "1px solid #1e2530",
            }}
          >
            <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: "#e5e7eb", overflowWrap: "anywhere", fontFamily: "monospace" }}>
              {token}
            </div>
            <select
              value={draft[token] || DEFAULT_CK_CATEGORY_MAP[token] || "Uncategorized"}
              onChange={(e) => setDestination(token, e.target.value)}
              style={{ ...S.select, flex: "0 0 auto", maxWidth: 160 }}
            >
              {destinationOptions.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => onSave(draft)}
        disabled={!dirty}
        style={{ ...S.primaryBtn, marginTop: 10, opacity: dirty ? 1 : 0.5, cursor: dirty ? "pointer" : "not-allowed" }}
      >
        Save mapping
      </button>
    </div>
  );
}

// Editable Apple Daily Cash heuristic: Apple Card cashback deposits that
// arrive tagged with the wrong category (often Transfer) get reclassified to
// a destination category when the provider pattern + a description keyword
// both match. Same visual/save pattern as `CkCategoryMapSection` — plain PUT,
// no impact preview, no retroactive cascade: only affects NEW imports.
// Editable, ordered list of category-by-description override rules. Each rule
// forces a destination category when the description and/or provider contains
// a substring pattern; the FIRST matching rule wins, so order is semantic
// (reorder with ↑/↓). These take precedence over the Credit Karma category
// map — EXCEPT they never touch rows that are already Transfer (see the
// Transfer safety net in buildRow). Transfer is deliberately absent from the
// destination dropdown. Same visual/save pattern as the sibling sections —
// plain PUT, no impact preview, no retroactive cascade: only affects NEW
// imports.
function DescriptionRulesSection({ rules, onSave, config, prefill, transactions }) {
  const [draft, setDraft] = useState(() => (rules || []).map((r) => ({ ...r })));
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [newRule, setNewRule] = useState({
    pattern: "", matchField: "both", destinationCategory: "",
    allowTransferOverride: false, providerPattern: "",
  });
  // Pre-save conflict warning (purely informational — see
  // `computeDescriptionRuleConflicts`). Any further edit to `draft` resets
  // this back to false, same pattern as `showPreview` in
  // `AccountAliasesSection`.
  const [showConflicts, setShowConflicts] = useState(false);

  useEffect(() => {
    setDraft((rules || []).map((r) => ({ ...r })));
  }, [rules]);

  // Pre-fill the "add rule" form from a Suggested-rules "Create rule from this"
  // action. The user still reviews and clicks "+" / "Save rules" — nothing is
  // persisted automatically.
  useEffect(() => {
    if (prefill && prefill.nonce) {
      setNewRule({
        pattern: prefill.pattern || "",
        matchField: prefill.matchField || "description",
        destinationCategory: prefill.destinationCategory || "",
        allowTransferOverride: false,
        providerPattern: "",
      });
    }
  }, [prefill]);

  // Destination options: current expense + income categories, PLUS Transfer
  // — a plain rule may route a row INTO Transfer (e.g. "MOBILE PYMT" for a
  // SimpleFin credit-card payment). Moving a row OUT of Transfer still needs
  // the separate `allowTransferOverride` escape hatch below, not this list.
  const destinationOptions = useMemo(() => {
    const expense = config?.expenseCategories || EXPENSE_CATEGORIES;
    const income = config?.incomeCategories || INCOME_CATEGORIES;
    return [...expense, ...income, TRANSFER_CATEGORY];
  }, [config]);

  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify((rules || []).map((r) => ({ ...r }))),
    [draft, rules]
  );

  const updateRule = (idx, patch) => {
    setDraft((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
    setShowConflicts(false); // any further edit invalidates a shown warning
  };

  const deleteRule = (idx) => {
    setDraft((prev) => prev.filter((_, i) => i !== idx));
    setConfirmDelete(null);
    setShowConflicts(false);
  };

  const reorder = (idx, dir) => {
    setDraft((prev) => {
      const next = [...prev];
      const j = idx + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });
    setShowConflicts(false);
  };

  const addRule = () => {
    const pattern = newRule.pattern.trim();
    const destinationCategory = newRule.destinationCategory || destinationOptions[0] || "";
    if (!pattern || !destinationCategory) return;
    const allowTransferOverride = !!newRule.allowTransferOverride;
    const providerPattern = String(newRule.providerPattern || "").trim();
    // A rule that can override Transfer MUST carry a provider pattern.
    if (allowTransferOverride && !providerPattern) return;
    setDraft((prev) => [
      ...prev,
      {
        id: uid(), pattern, matchField: newRule.matchField, destinationCategory,
        ...(allowTransferOverride
          ? { allowTransferOverride: true, providerPattern }
          : {}),
      },
    ]);
    setNewRule({
      pattern: "", matchField: "both", destinationCategory: "",
      allowTransferOverride: false, providerPattern: "",
    });
    setShowConflicts(false);
  };

  // Conflicts per draft rule (only rules with a non-empty pattern), computed
  // eagerly whenever the draft changes so the "Save rules" click can decide
  // synchronously whether to show the warning or save right away.
  const conflictsByRule = useMemo(() => {
    return draft
      .filter((r) => String(r.pattern || "").trim())
      .map((r) => ({ rule: r, conflict: computeDescriptionRuleConflicts(transactions, r) }))
      .filter((e) => e.conflict.transferCount > 0 || e.conflict.manualCount > 0);
  }, [draft, transactions]);

  // Client-side validation: a rule that can override Transfer MUST carry a
  // provider pattern (that AND condition is what makes the special power safe).
  const invalidOverrideRules = useMemo(
    () => draft.filter((r) => r.allowTransferOverride && !String(r.providerPattern || "").trim()),
    [draft]
  );
  const hasInvalidOverride = invalidOverrideRules.length > 0;

  const handleSaveClick = () => {
    if (hasInvalidOverride) return;
    if (!showConflicts && conflictsByRule.length > 0) {
      setShowConflicts(true);
      return;
    }
    onSave(draft);
    setShowConflicts(false);
  };

  return (
    <CollapsibleCard
      id="description-rules-section"
      title="Description rules"
      badge={draft.length}
      openSignal={prefill && prefill.nonce}
    >
      <div style={{ fontSize: 12, color: "#8b94a3", margin: "0 0 10px", lineHeight: 1.5 }}>
        Force a destination category when a transaction's description and/or
        provider contains a text fragment. The first matching rule wins, so
        order matters — reorder with ↑/↓. These take precedence over the Credit
        Karma category map. A rule may route a row INTO Transfer (e.g. a
        recurring credit-card payment) like any other destination, but a plain
        rule can never move a row OUT of Transfer once the source already
        marked it as Transfer — that requires "Allow override" below. Only the
        category is set; the imported amount and its sign are never touched.
        Saving only affects future imports — existing transactions keep their
        current category.
      </div>

      {draft.length === 0 ? (
        <div style={{ fontSize: 12, color: "#636366", padding: "4px 0" }}>No rules yet.</div>
      ) : (
        <div style={{ ...S.card, padding: 0, overflow: "auto" }}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={S.th}>Pattern</th>
                <th style={S.th}>Match field</th>
                <th style={S.th}>Destination</th>
                <th style={S.th}>Allow override</th>
                <th style={{ ...S.th, textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {draft.map((r, idx) => (
                <React.Fragment key={r.id || idx}>
                  <tr style={r.allowTransferOverride ? { background: "rgba(248,113,113,0.06)" } : undefined}>
                    <td style={S.td}>
                      <input
                        type="text"
                        value={r.pattern}
                        onChange={(e) => updateRule(idx, { pattern: e.target.value })}
                        placeholder="e.g. starbucks"
                        style={S.input}
                      />
                    </td>
                    <td style={S.td}>
                      <select
                        value={r.matchField}
                        onChange={(e) => updateRule(idx, { matchField: e.target.value })}
                        style={S.cellSelect}
                      >
                        <option value="description">Description</option>
                        <option value="provider">Provider</option>
                        <option value="both">Both</option>
                      </select>
                    </td>
                    <td style={S.td}>
                      <select
                        value={r.destinationCategory}
                        onChange={(e) => updateRule(idx, { destinationCategory: e.target.value })}
                        style={S.cellSelect}
                      >
                        {destinationOptions.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </td>
                    <td style={S.td}>
                      <label style={{ ...S.overrideCheckboxRow, margin: 0 }}>
                        <input
                          type="checkbox"
                          checked={!!r.allowTransferOverride}
                          onChange={(e) => updateRule(idx, {
                            allowTransferOverride: e.target.checked,
                            ...(e.target.checked ? {} : { providerPattern: "" }),
                          })}
                        />
                      </label>
                    </td>
                    <td style={{ ...S.td, textAlign: "right", whiteSpace: "nowrap" }}>
                      <button
                        type="button"
                        onClick={() => reorder(idx, -1)}
                        disabled={idx === 0}
                        title="Move up"
                        style={{ ...S.iconBtnSmall, opacity: idx === 0 ? 0.35 : 1, cursor: idx === 0 ? "not-allowed" : "pointer" }}
                      >
                        <ChevronUp size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => reorder(idx, 1)}
                        disabled={idx === draft.length - 1}
                        title="Move down"
                        style={{ ...S.iconBtnSmall, opacity: idx === draft.length - 1 ? 0.35 : 1, cursor: idx === draft.length - 1 ? "not-allowed" : "pointer" }}
                      >
                        <ChevronDown size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => (confirmDelete === idx ? deleteRule(idx) : setConfirmDelete(idx))}
                        onBlur={() => setConfirmDelete((c) => (c === idx ? null : c))}
                        title="Delete rule"
                        style={{
                          ...S.iconBtnSmall,
                          color: "#f87171",
                          borderColor: confirmDelete === idx ? "#f87171" : "#232a33",
                          fontSize: 12,
                          width: confirmDelete === idx ? "auto" : undefined,
                          padding: confirmDelete === idx ? "0 8px" : undefined,
                        }}
                      >
                        {confirmDelete === idx ? "Confirm?" : <Trash2 size={15} />}
                      </button>
                    </td>
                  </tr>
                  {r.allowTransferOverride ? (
                    <tr style={{ background: "rgba(248,113,113,0.06)" }}>
                      <td style={S.td} colSpan={5}>
                        <input
                          type="text"
                          value={r.providerPattern || ""}
                          onChange={(e) => updateRule(idx, { providerPattern: e.target.value })}
                          placeholder="Provider/account pattern (e.g. Apple Card)"
                          style={S.input}
                        />
                        <div style={S.overrideNote}>
                          This rule can move a transaction OUT of Transfer on future imports.
                        </div>
                        {!String(r.providerPattern || "").trim() ? (
                          <div style={S.overrideError}>
                            Provider pattern is required when this rule can override Transfer.
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ) : null}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add rule */}
      <div style={{ marginTop: 10, borderTop: "1px solid #1e2530", paddingTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
        <input
          type="text"
          value={newRule.pattern}
          onChange={(e) => setNewRule((p) => ({ ...p, pattern: e.target.value }))}
          placeholder="New rule pattern (e.g. starbucks)"
          style={S.input}
        />
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <select
            value={newRule.matchField}
            onChange={(e) => setNewRule((p) => ({ ...p, matchField: e.target.value }))}
            style={{ ...S.select, flex: 1 }}
          >
            <option value="description">Description</option>
            <option value="provider">Provider</option>
            <option value="both">Both</option>
          </select>
          <select
            value={newRule.destinationCategory || (destinationOptions[0] || "")}
            onChange={(e) => setNewRule((p) => ({ ...p, destinationCategory: e.target.value }))}
            style={{ ...S.select, flex: 1 }}
          >
            {destinationOptions.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={addRule}
            disabled={!newRule.pattern.trim() || (newRule.allowTransferOverride && !String(newRule.providerPattern || "").trim())}
            title="Add rule"
            style={{ ...S.iconBtnSmall, opacity: (newRule.pattern.trim() && !(newRule.allowTransferOverride && !String(newRule.providerPattern || "").trim())) ? 1 : 0.4, cursor: newRule.pattern.trim() ? "pointer" : "not-allowed" }}
          >
            <Plus size={16} />
          </button>
        </div>
        <label style={S.overrideCheckboxRow}>
          <input
            type="checkbox"
            checked={!!newRule.allowTransferOverride}
            onChange={(e) => setNewRule((p) => ({
              ...p,
              allowTransferOverride: e.target.checked,
              ...(e.target.checked ? {} : { providerPattern: "" }),
            }))}
          />
          Allow removing from Transfer
        </label>
        {newRule.allowTransferOverride ? (
          <>
            <input
              type="text"
              value={newRule.providerPattern}
              onChange={(e) => setNewRule((p) => ({ ...p, providerPattern: e.target.value }))}
              placeholder="Provider/account pattern (e.g. Apple Card)"
              style={S.input}
            />
            <div style={S.overrideNote}>
              This rule can move a transaction OUT of Transfer on future imports.
            </div>
            {!String(newRule.providerPattern || "").trim() ? (
              <div style={S.overrideError}>
                Provider pattern is required when this rule can override Transfer.
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      {dirty && showConflicts && conflictsByRule.length > 0 ? (
        <div style={{ background: "#1a1500", border: "1px solid #4b3a00", borderRadius: 10, padding: 10, margin: "6px 0 10px", fontSize: 12, color: "#fbbf24" }}>
          <div style={{ marginBottom: 6, fontWeight: 600 }}>
            Heads up — saving never reprocesses existing transactions; it only
            affects future imports. Rules without "Allow removing from Transfer"
            can never move a transaction out of Transfer; rules that DO have it
            can (see the highlighted note per rule below).
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {conflictsByRule.map(({ rule, conflict }, i) => (
              <div key={rule.id || i}>
                <div style={{ color: "#e5e7eb" }}>
                  "{rule.pattern}" ({rule.matchField}) → {rule.destinationCategory}:{" "}
                  {conflict.transferCount > 0
                    ? `${conflict.transferCount} transaction${conflict.transferCount === 1 ? "" : "s"} already tagged Transfer`
                    : null}
                  {conflict.transferCount > 0 && conflict.manualCount > 0 ? ", " : null}
                  {conflict.manualCount > 0
                    ? `${conflict.manualCount} with a manual correction`
                    : null}
                </div>
                {rule.allowTransferOverride && conflict.transferCount > 0 ? (
                  <div style={{ color: "#f87171", marginTop: 2, fontWeight: 600 }}>
                    This rule WILL be able to move future matching imports out of
                    Transfer — review the examples below carefully.
                  </div>
                ) : null}
                {conflict.transferExamples.length || conflict.manualExamples.length ? (
                  <div style={{ color: "#8b94a3", marginTop: 2 }}>
                    e.g. {[...conflict.transferExamples, ...conflict.manualExamples].slice(0, 5).join("; ")}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {hasInvalidOverride ? (
        <div style={{ ...S.overrideError, marginTop: 8 }}>
          Provider pattern is required when a rule can override Transfer.
        </div>
      ) : null}

      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          onClick={handleSaveClick}
          disabled={!dirty || hasInvalidOverride}
          style={{ ...S.primaryBtn, marginTop: 10, opacity: (dirty && !hasInvalidOverride) ? 1 : 0.5, cursor: (dirty && !hasInvalidOverride) ? "pointer" : "not-allowed" }}
        >
          {showConflicts && conflictsByRule.length > 0 ? "Save anyway" : "Save rules"}
        </button>
        {showConflicts && conflictsByRule.length > 0 ? (
          <button
            type="button"
            onClick={() => setShowConflicts(false)}
            style={{ marginTop: 10, background: "transparent", border: "1px solid #2a313c", color: "#cbd5e1", borderRadius: 8, padding: "8px 16px", fontSize: 13, cursor: "pointer" }}
          >
            Cancel
          </button>
        ) : null}
      </div>
    </CollapsibleCard>
  );
}

// ===========================================================================
// Import (CSV)
// ===========================================================================

// Canonical fields the importer maps CSV columns onto. `aliases` drive the
// initial auto-detection; the user can override any of them in the UI.
const IMPORT_FIELDS = [
  { key: "date", label: "Date", aliases: ["date", "transaction date", "posted date"], required: true },
  { key: "description", label: "Description", aliases: ["description", "memo", "name", "merchant"] },
  { key: "amount", label: "Amount", aliases: ["amount", "value", "amt"], required: true },
  { key: "category", label: "Category", aliases: ["category", "type"] },
  { key: "account", label: "Account", aliases: ["account", "card"] },
  { key: "ckCategory", label: "Source category (audit)", aliases: ["ck_category", "ck category", "source category", "original category"] },
  { key: "ckType", label: "Source type (audit)", aliases: ["type", "ck_type", "ck type"] },
  { key: "accountUrn", label: "Account ID (URN)", aliases: ["account_urn", "account urn", "urn", "account id"] },
  { key: "last4", label: "Card last 4", aliases: ["last4", "last 4", "last_four", "card last 4"] },
  { key: "sourceId", label: "Source ID (dedup)", aliases: ["source_id", "source id", "transaction id", "txn id", "id"] },
];

// Best-guess header for a field from its aliases (case-insensitive).
function guessColumn(headers, aliases) {
  const lower = headers.map((h) => (h || "").trim().toLowerCase());
  for (const a of aliases) {
    const i = lower.indexOf(a);
    if (i !== -1) return headers[i];
  }
  return "";
}

function guessMapping(headers) {
  const map = {};
  for (const f of IMPORT_FIELDS) map[f.key] = guessColumn(headers, f.aliases);
  return map;
}

// Build a canonical transaction from a raw CSV record using the column mapping.
// profile is optional; when provided, its normalizeAmount and defaultAccount are used.
function buildRow(raw, mapping, profile, accountMap, merchantMemory) {
  const val = (key) => {
    const col = mapping[key];
    return col ? String(raw[col] ?? "").trim() : "";
  };

  const rawAmount = val("amount");
  // Preserve the source sign on EVERY import path — no profile and no fallback
  // ever changes it. The CK profile parses the value as-is; the generic CSV
  // path used to apply Math.abs (a sign transformation) and no longer does.
  // Direction in the cash-flow view still comes from the category (income vs
  // expense); a reversal keeps the source's own negative sign.
  let amount;
  if (profile && profile.normalizeAmount) {
    amount = profile.normalizeAmount(rawAmount);
  } else {
    const rawStr = String(rawAmount).trim();
    // Detect accounting-style parentheses notation: (47.50) means -47.50.
    // Some bank exports use this format for debits/negative amounts.
    const parenMatch = rawStr.match(/^\(\$?([0-9.,]+)\)$/);
    if (parenMatch) {
      amount = -(parseFloat(parenMatch[1].replace(/[$,]/g, "")) || 0);
    } else {
      // Skip rows where the amount column contains a non-numeric string that
      // isn't in parentheses notation — this catches repeated CSV header rows
      // that some bank exports insert mid-file to separate account sections.
      // These are silently ignored (counted as skipped, not as errors).
      const cleaned = rawStr.replace(/[$,]/g, "");
      if (rawStr !== "" && isNaN(Number(cleaned)) && !rawStr.startsWith("-") && !rawStr.startsWith("+")) {
        return { _skipped: true };
      }
      amount = parseFloat(cleaned) || 0;
    }
  }
  if (!Number.isFinite(amount) || amount === 0) return null;

  let date = val("date");
  // Coerce common US format MM/DD/YYYY -> YYYY-MM-DD
  const m = date.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    const yyyy = m[3].length === 2 ? `20${m[3]}` : m[3];
    date = `${yyyy}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  if (!date) date = todayISO();

  const rawAccount = (mapping.account && val("account")) || "";
  const accountUrn = mapping.accountUrn ? val("accountUrn") : "";
  const last4 = mapping.last4 ? val("last4") : "";
  const sourceId = mapping.sourceId ? val("sourceId") : "";
  // Classify by URN map first (separates same-named cards), then by alias;
  // otherwise the profile's account. Never default to ACCOUNTS[0] — leave it
  // unmapped so it can be filtered and fixed instead of labeled "ATT Reward".
  const account = (rawAccount || accountUrn)
    ? (classifyAccount(rawAccount, accountUrn, accountMap) || profile?.defaultAccount || "")
    : (profile?.defaultAccount || "");

  // Keep the raw source category (e.g. from Credit Karma) for auditing the
  // category-mapping decisions. Optional — only present when the column maps.
  const ckCategory = mapping.ckCategory ? val("ckCategory") : "";
  const ckType = mapping.ckType ? val("ckType") : "";
  const description = val("description");

  // The whole category decision — editable CK map → first matching description
  // rule → Transfer safety net (PR #111/#135) — now lives in
  // `resolveImportCategory` (src/ledger.js), unchanged, so the SimpleFin path
  // can run the EXACT same pipeline instead of defaulting every synced row to
  // "Other". See that function for the precedence and why a description rule
  // may never de-transfer a row unless it opted into `allowTransferOverride`.
  const { category, categorySource, categoryConfidence, categoryReason } = resolveImportCategory(
    { description, srcAccount: rawAccount, account, category: val("category"), ckCategory, ckType },
    { categories: CATEGORIES, ckCategoryMap: CK_CATEGORY_MAP, descriptionRules: CATEGORY_DESCRIPTION_RULES, merchantMemory }
  );

  const row = {
    id: uid(),
    date,
    description,
    amount,
    category,
    account,
  };
  if (ckCategory) row.ckCategory = ckCategory;
  // The auto-classified category this import computed. Written ONLY here and
  // never rewritten afterwards — used purely by the Audit UI to show "was X →
  // you: Y" once the user manually corrects the category. The manual-correction
  // detection itself does NOT depend on this field.
  row.autoCategory = category;
  // Provenance of the resolved category (Fase 0 of the categorization-memory
  // work — see household-ledger.md): 'rule' | 'none' today, more values
  // (e.g. 'learned') land as the classifier grows. Additive and only written
  // when there's something to say — 'none'/0/"" carries no information yet,
  // so it's omitted rather than bloating every row.
  if (categorySource && categorySource !== "none") {
    row.categorySource = categorySource;
    row.categoryConfidence = categoryConfidence;
    row.categoryReason = categoryReason;
  }
  // Keep the raw source account string for auditing the classification: lets
  // you see what each row was classified from (or why it stayed unmapped).
  if (rawAccount) row.srcAccount = rawAccount;
  // Stable per-card identity from the source, used by the account map UI.
  if (accountUrn) row.accountUrn = accountUrn;
  if (last4) row.last4 = last4;
  // Stable per-transaction id from the source, used for de-duplication.
  if (sourceId) row.sourceId = sourceId;
  // Which feed this row came from ("ck" | "csv" | "sf"). Optional/additive, and
  // read ONLY by markDuplicates: source ids are unique *per source*, so two
  // different ids only prove "two different transactions" when both rows come
  // from the same feed. Without it the same purchase pulled by Credit Karma and
  // then by SimpleFin could never be recognized as one.
  row.source = profile?.id === "credit-karma" ? "ck" : "csv";
  return row;
}

// txnFingerprint / descOverlap / dateToDayInt / markDuplicates now live in
// src/ledger.js (imported above).

// The "uncertain" (review) band's side-by-side compare + confirm button —
// shared between the desktop table and mobile card layouts of the import
// preview (ImportTransactions) so the two don't drift out of sync.
// "today, 8:55 PM" / "yesterday, 7:10 AM" / "Sep 4, 7:10 AM" — the relative
// timestamp on the Import tab's SimpleFin status card.
function relativeSyncLabel(ts) {
  const d = new Date(ts);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const iso = localISO(d);
  if (iso === todayISO()) return `today, ${time}`;
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (iso === localISO(yesterday)) return `yesterday, ${time}`;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${time}`;
}

// Renders WHY a "new" row was NOT matched to the closest same-amount existing
// row (see _dupNearMiss in src/ledger.js) — turns "still shows up as new" bug
// reports into a self-diagnosable fact (date gap vs account vs description)
// instead of a guessing game between the user and whoever reads the report.
function ImportNearMissHint({ nearMiss, fmtMoney, hideValues }) {
  if (!nearMiss) return null;
  const dayLabel = nearMiss.dayDiff === 0 ? "same day" : `${nearMiss.dayDiff} day${nearMiss.dayDiff === 1 ? "" : "s"} apart`;
  const scoreLabel = nearMiss.score == null ? "more than 5 days apart (outside window)" : `score ${nearMiss.score}/100 (minimum 60 for "review")`;
  return (
    <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2, fontStyle: "italic" }}>
      Closest candidate didn't match: {nearMiss.date || "—"} · {nearMiss.account || "Unassigned"}
      {hideValues ? "" : ` · ${fmtMoney(nearMiss.amount)}`} · {dayLabel} · {scoreLabel}
    </div>
  );
}

// Fase 2 of the categorization-memory work: turns a row's categorySource/
// categoryConfidence into a small pill's label + color, so the import
// preview shows WHERE each category came from instead of presenting every
// row as equally certain. `bg`/`border` follow the same rgba(base,0.12) /
// rgba(base,0.3) convention already used for institution badges elsewhere
// in this file. Returns null for a row whose category came straight from
// the import source's own column — that's not a guess, so it needs no
// provenance marker.
const CATEGORY_BADGE_TIERS = {
  rule: { color: "#60a5fa", bg: "rgba(96,165,250,0.12)", border: "rgba(96,165,250,0.3)" },
  confirmed: { color: "#34d399", bg: "rgba(52,211,153,0.12)", border: "rgba(52,211,153,0.3)" },
  high: { color: "#34d399", bg: "rgba(52,211,153,0.12)", border: "rgba(52,211,153,0.3)" },
  medium: { color: "#fbbf24", bg: "rgba(251,191,36,0.12)", border: "rgba(251,191,36,0.3)" },
  low: { color: "#f87171", bg: "rgba(248,113,113,0.12)", border: "rgba(248,113,113,0.3)" },
  none: { color: "#8b94a3", bg: "rgba(139,148,163,0.12)", border: "rgba(139,148,163,0.3)" },
};
function categoryBadge(row) {
  if (row.categorySource === "rule") {
    return { label: "RULE", ...CATEGORY_BADGE_TIERS.rule, title: row.categoryReason };
  }
  if (row.categorySource === "confirmed") {
    return { label: "OK", ...CATEGORY_BADGE_TIERS.confirmed, title: row.categoryReason };
  }
  if (row.categorySource === "learned") {
    const pct = Math.round((row.categoryConfidence || 0) * 100);
    const tier = row.categoryConfidence >= 0.7 ? "high" : row.categoryConfidence >= 0.4 ? "medium" : "low";
    return { label: "L" + pct.toString().padStart(3, "0"), ...CATEGORY_BADGE_TIERS[tier], title: row.categoryReason };
  }
  if (row.category === "Uncategorized") {
    return { label: "?", ...CATEGORY_BADGE_TIERS.none, title: "Nothing classified this row yet" };
  }
  return null;
}

function CategoryBadge({ row }) {
  const badge = categoryBadge(row);
  if (!badge) return null;
  return (
    <span
      title={badge.title || undefined}
      style={{
        marginLeft: 6, fontSize: 10, fontWeight: 700, color: badge.color,
        background: badge.bg, border: `1px solid ${badge.border}`,
        borderRadius: 6, padding: "1px 5px", verticalAlign: "1px", whiteSpace: "nowrap",
      }}
    >
      {badge.label}
    </span>
  );
}

// Only rendered for a row still carrying the memory's OWN unreviewed guess
// ('learned') — once confirmed, `row.categorySource` becomes 'confirmed' and
// the badge above already reflects that, so there's nothing left for this
// button to do (it naturally disappears rather than needing a second state).
function ConfirmCategoryButton({ row, onConfirm }) {
  if (row.categorySource !== "learned") return null;
  return (
    <button
      type="button"
      title="Confirm this category — helps the memory learn with more confidence"
      onClick={(e) => { e.stopPropagation(); onConfirm(row.id); }}
      style={{
        marginLeft: 4, fontSize: 10, fontWeight: 700, color: "#34d399",
        background: "transparent", border: "1px solid rgba(52,211,153,0.3)",
        borderRadius: 6, padding: "1px 5px", cursor: "pointer", verticalAlign: "1px",
      }}
    >
      ✓
    </button>
  );
}

function ImportTransactions({ active, savedAt, update, remove,
  onImport, accountMap, config, transactions, ckCategoryMap, categoryDescriptionRules, money, hideValues, onSfSynced,
  // SimpleFin sync preview state — lifted to App level (v1.60.0) so it
  // survives switching tabs instead of resetting every time this component
  // unmounts (Import only renders while its tab is active). See the App()
  // declaration site for the full rationale.
  method, setMethod, sfRows, setSfRows, selected, setSelected, fileName, setFileName, error, setError, done, setDone,
}) {
  // Three methods, in the order they're actually used now: SimpleFin
  // (on-demand/cron pull via api/simplefin-sync.js — the day-to-day path
  // since v1.56.0, so it leads and is the default), Credit Karma (CSV
  // export, auto-mapped) and CSV (manual mapping, one-time history backfill).
  const profile = BANK_PROFILES.find((p) => p.id === (method === "ck" ? "credit-karma" : "generic"));
  // Every amount rendered by the preview goes through the app's privacy-eye
  // helper (the preview used to print raw usd.format, ignoring the toggle).
  const fmtMoney = money || ((n) => usd.format(n || 0));
  // Same desktop/mobile split as the Transactions tab (TxnTable vs TxnRow) —
  // reusing it here is what makes the preview list match that tab's density.
  const wide = useMediaWide();

  const [rawRows, setRawRows] = useState([]);
  const [headers, setHeaders] = useState([]);
  const [mapping, setMapping] = useState({});
  const [dragOver, setDragOver] = useState(false);

  // SimpleFin-only state: rows come back from the endpoint already shaped
  // like a ledger row (see mapSimpleFinRows below), so they feed the same
  // preview/dedup pipeline as csvRows further down instead of a parallel one.
  const [sfLoading, setSfLoading] = useState(false);
  // Phase 2 (daily cron, v1.49.0): the cron fetches on its own and only
  // queues transactions server-side (household:*:simplefin-pending) — it
  // never writes the ledger. This tracks that queue so the Import tab can
  // surface "N pending" and let the user pull them into this same preview
  // pipeline instead of (or in addition to) a manual "Sync now".
  const [sfPendingCount, setSfPendingCount] = useState(0);
  const [bank,setBank] = useState(null);
  const [page,setPage] = useState(0);
  const [uncertainOnly,setUncertainOnly] = useState(false);
  const [pendingError,setPendingError] = useState(false);
  const activeRequest=useRef(0);

  // "Last sync" status shown above the Sync now button (v1.75.0). Deliberately
  // derived from what the client already knows — the sessionStorage SimpleFin
  // balances cache (written by every loadSfBalances call and by this tab's own
  // sync via onSfSynced) — instead of a new persisted field or endpoint. When
  // this session has never seen a sync, the card says "Not synced yet".
  const [sfStatus, setSfStatus] = useState(() => {
    const cached = readSfBalancesCache();
    return { at: cached?.fetchedAt || null, accounts: (cached?.accountBalances || []).length };
  });
  // "N new since {1st of the current month}": SimpleFin-sourced rows already in
  // the ledger, dated this month. Pure client-side count over `transactions`.
  const sfNewThisMonth = useMemo(() => {
    const now = new Date();
    const first = localISO(new Date(now.getFullYear(), now.getMonth(), 1));
    return transactions.filter((t) => (t.source === "sf" || t.source === "plaid") && !isTransfer(t.category) && (t.date || "") >= first).length;
  }, [transactions]);
  const sfStatusSubtitle = useMemo(() => {
    const parts = [];
    if (sfStatus.accounts > 0) parts.push(`${sfStatus.accounts} account${sfStatus.accounts === 1 ? "" : "s"}`);
    if (sfNewThisMonth > 0) {
      const now = new Date();
      const firstLabel = new Date(now.getFullYear(), now.getMonth(), 1)
        .toLocaleDateString("en-US", { month: "short", day: "numeric" });
      parts.push(`${sfNewThisMonth} in ledger since ${firstLabel}`);
    }
    return parts.length ? parts.join(" · ") : "Ready to sync";
  }, [sfStatus.accounts, sfNewThisMonth]);

  const refreshSfPendingCount = async () => {
    const request=++activeRequest.current;
    try {
      const res = await fetch("/api/simplefin-sync?pending=1", { headers: buildAuthHeaders() });
      const data = await res.json().catch(() => ({}));
      if(request!==activeRequest.current)return;
      setPendingError(!res.ok);
      if (res.ok) {
        setBank(data);
        const mapped = classifySimpleFinRows(data.transactions, accountMap, merchantMemory);
        setSfPendingCount(markDuplicates(mapped, transactions).filter(t => t._dupState !== "certain").length);
      }
    } catch {
      setPendingError(true);
    }
  };
  useEffect(() => {
    if(active)refreshSfPendingCount();
  }, [active,savedAt]);

  const replaceReview = () => !F.D1 || (!sfRows.length && !rawRows.length) ||
    window.confirm("Replace this preview and discard your selections and edits?");
  const resetAll = () => {
    setRawRows([]);
    setHeaders([]);
    setMapping({});
    setFileName("");
    setError("");
    setDone("");
    setSfRows([]);
  };

  // Merchant-memory classifier (Fase 1 of the categorization-memory work),
  // trained on the WHOLE existing ledger. Built once per `transactions`
  // reference change (this component only mounts while the Import tab is
  // active — see the `tab === "import"` render branch — so this doesn't run
  // on every keystroke elsewhere in the app), then handed to every
  // `buildRow`/`classifySimpleFinRows` call for the current batch instead of
  // being rebuilt per row.
  const merchantMemory = useMemo(() => buildMerchantMemory(transactions), [transactions]);

  const selectMethod = (m) => {
    if (m === method) return;
    if (!replaceReview()) return;
    setMethod(m);
    resetAll();
  };

  // Auto-apply column mapping whenever rows/headers/method change.
  useEffect(() => {
    if (!rawRows.length || !headers.length) return;
    if (profile.columnMap) {
      const auto = {};
      for (const [field, col] of Object.entries(profile.columnMap)) {
        if (col && headers.includes(col)) auto[field] = col;
      }
      setMapping(auto);
    } else {
      setMapping(guessMapping(headers));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawRows, headers, method]);

  const parseFile = (file) => {
    if (!replaceReview()) return;
    setError("");
    setDone("");
    setRawRows([]);
    setHeaders([]);
    setMapping({});
    setFileName(file.name || "");
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (result) => {
        const cols = (result.meta?.fields || []).filter(Boolean);
        if (cols.length === 0) {
          setError("No columns detected in this CSV.");
          return;
        }
        if (method === "ck" && !cols.includes("date")) {
          setError("This doesn't look like a Credit Karma export. Use the bookmarklet/Scriptable export, or switch to CSV (manual mapping).");
          return;
        }
        setHeaders(cols);
        setRawRows(result.data);
      },
      error: (err) => setError(err.message),
    });
  };

  const onFile = (e) => {
    const file = e.target.files?.[0];
    if (file) parseFile(file);
  };
  const onDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) parseFile(file);
  };

  const csvIds=useMemo(()=>rawRows.map(()=>uid()),[rawRows]);
  const { csvRows, skippedCount } = useMemo(() => {
    if (method === "sf") return { csvRows: sfRows, skippedCount: 0 };
    if (rawRows.length === 0) return { csvRows: [], skippedCount: 0 };
    const built = rawRows.map((r,i) => {
      const row=buildRow(r,mapping,profile,accountMap,merchantMemory);
      return row && F.D1 ? {...row,id:csvIds[i]} : row;
    });
    let skipped = 0;
    const valid = [];
    for (const row of built) {
      if (!row) continue; // null = amount 0 or invalid
      if (row._skipped) { skipped++; continue; } // repeated header row / non-numeric amount
      valid.push(row);
    }
    return { csvRows: valid, skippedCount: skipped };
    // ckCategoryMap / categoryDescriptionRules aren't read directly here —
    // buildRow reads their module-level mirrors — but they must invalidate
    // this memo so editing a rule in Settings recomputes an already-parsed
    // preview instead of showing stale categories.
  }, [method, sfRows, rawRows, mapping, profile, accountMap, config, ckCategoryMap, categoryDescriptionRules, merchantMemory]);

  // Flag duplicates against existing data + within the batch. Three states now
  // (see markDuplicates): "certain" | "uncertain" | "new".
  const dedupedRows = useMemo(() => markDuplicates(csvRows, transactions || []), [csvRows, transactions]);
  const dupCount = useMemo(() => dedupedRows.filter((r) => r._dupState === "certain").length, [dedupedRows]);

  // Per-row selection. Default: ONLY certain duplicates start unchecked.
  // Everything else — including the "probably a duplicate" review band — starts
  // checked: an unchecked false positive vanishes silently from the ledger,
  // while a duplicate that slips through is visible (and bulk-deletable) in the
  // Transactions tab. Resets whenever the parsed/mapped batch changes.
  // (`selected`/`setSelected` are now props — lifted to App level, see above.)
  // Duplicate-visibility filter for the preview list only ("all" | "new" |
  // "dup"). Independent from `selected` (what actually gets imported).
  const [dupFilter, setDupFilter] = useState(() => defaultImportDupFilter(method));
  // Header-column filters for the desktop preview table, same shape/behavior
  // as the Transactions tab's HeaderFilter/DateHeaderFilter (multi-select for
  // account/category, year/month tree + from/to range for date). Filtering
  // only — never changes what's checked for import — EXCEPT `importAcctFilter`
  // (see below), which is deliberately the one exception to that rule.
  //
  // `importAcctFilter` doubles as the "import only these accounts" scope: it
  // filters the on-screen preview like the others, but it ALSO restricts what
  // confirm() actually imports (via matchesImportAccountScope, near
  // matchesImportHeaderFilters below) and what selectedCount/dupSelectedCount
  // report. This is intentional — Credit Karma exports every linked account
  // in one file, and this filter is how a user reviews/imports one account at
  // a time without having to review the whole batch first. Do NOT "fix" this
  // back to view-only; that would silently reintroduce importing accounts the
  // user explicitly scoped out.
  const [importAcctFilter, setImportAcctFilter] = useState([]);
  const [importCatFilter, setImportCatFilter] = useState([]);
  const [importDateYears, setImportDateYears] = useState([]);
  const [importDateMonths, setImportDateMonths] = useState([]);
  const [importFrom, setImportFrom] = useState("");
  const [importTo, setImportTo] = useState("");
  // Per-row category corrections made in the preview, before import. Keyed
  // by row id -> { category, categoryManual }. Same manual-correction
  // semantics as EditModal (see setCategoryOverride below), so these
  // corrections feed detectManualCategoryCorrections / "Suggested rules"
  // just like edits made after import. Reset whenever the parsed/mapped
  // batch changes (same trigger as `selected`/`dupFilter`).
  const [categoryOverrides, setCategoryOverrides] = useState(() => new Map());
  const reviewRef = useRef({});
  useEffect(() => {
    const batch = method === "sf" ? sfRows : rawRows;
    const before = reviewRef.current;
    const states = new Map(dedupedRows.map(r=>[r.id,r._dupState]));
    reviewRef.current = {batch,states};
    if (F.D1 && before.batch===batch) {
      setSelected(old=>new Set(dedupedRows.filter(r=>before.states.has(r.id) ?
        old.has(r.id) && (r._dupState!=="certain" || before.states.get(r.id)==="certain") :
        r._dupState!=="certain").map(r=>r.id)));
      return;
    }
    setUncertainOnly(false);
    setPage(0);
    setSelected(new Set(dedupedRows.filter((r) => r._dupState !== "certain").map((r) => r.id)));
    setDupFilter(defaultImportDupFilter(method));
    setCategoryOverrides(new Map());
    setImportAcctFilter([]);
    setImportCatFilter([]);
    setImportDateYears([]);
    setImportDateMonths([]);
    setImportFrom("");
    setImportTo("");
  }, [dedupedRows, method]);

  const setCategoryOverride = (id, autoCategory, newCategory) => {
    setCategoryOverrides((prev) => {
      const next = new Map(prev);
      if (newCategory === autoCategory) {
        next.delete(id);
      } else {
        next.set(id, {
          category: newCategory,
          categoryManual: newCategory !== TRANSFER_CATEGORY,
          // A manual pick invalidates whatever classifier produced the OLD
          // guess — 'rule'/'learned' no longer describe this row's ACTUAL
          // category. Without clearing these, isMemoryTrainableRow would
          // wrongly keep excluding a genuine human correction from training
          // (it only excludes 'learned', which a stale value would still say).
          categorySource: undefined,
          categoryConfidence: undefined,
          categoryReason: undefined,
        });
      }
      return next;
    });
  };

  // Rows as they should be shown/imported, with preview-time category
  // corrections applied on top of the deduped/auto-classified rows.
  const displayRows = useMemo(() => {
    if (categoryOverrides.size === 0) return dedupedRows;
    return dedupedRows.map((r) => {
      const ov = categoryOverrides.get(r.id);
      return ov ? { ...r, ...ov } : r;
    });
  }, [dedupedRows, categoryOverrides]);

  // Options for the header-filter dropdowns, derived from the current preview
  // batch (not the whole ledger) — matches what's actually on screen.
  const importAcctOptions = useMemo(
    () => Array.from(new Set(displayRows.map((t) => t.account || "Unassigned"))).sort(),
    [displayRows]
  );
  const importCatOptions = useMemo(
    () => Array.from(new Set(displayRows.map((t) => t.category))).sort(),
    [displayRows]
  );
  const importYears = useMemo(
    () => Array.from(new Set(displayRows.map((t) => (t.date || "").slice(0, 4)).filter(Boolean))).sort(),
    [displayRows]
  );
  const matchesImportHeaderFilters = (t) => {
    if (importAcctFilter.length && !importAcctFilter.includes(t.account || "Unassigned")) return false;
    if (importCatFilter.length && !importCatFilter.includes(t.category)) return false;
    if (importFrom && (t.date || "") < importFrom) return false;
    if (importTo && (t.date || "") > importTo) return false;
    const ym = (t.date || "").slice(0, 7);
    if (importDateMonths.length && !importDateMonths.includes(ym)) return false;
    return true;
  };

  // Unlike matchesImportHeaderFilters above (purely cosmetic — what's shown
  // in the preview), this predicate is what actually restricts confirm() to
  // the account(s) the user picked in importAcctFilter. Kept separate/named
  // rather than folded into matchesImportHeaderFilters so it's obvious at
  // every call site that this one has teeth — see the comment on
  // importAcctFilter's declaration above for why.
  const matchesImportAccountScope = (t) =>
    importAcctFilter.length === 0 || importAcctFilter.includes(t.account || "Unassigned");

  // Filtered preview list. The uncertain score band remains selected and is
  // intentionally grouped with New; only certain duplicates belong in Dup.
  const previewRows = useMemo(() => {
    const rows = displayRows
      .filter((t) => uncertainOnly ? t._dupState==="uncertain" : matchesImportDupFilter(t, dupFilter))
      .filter((t) => matchesImportHeaderFilters(t))
      .map((t, i) => ({ t, i }));
    rows.sort((a, b) => (a.t.date < b.t.date ? 1 : a.t.date > b.t.date ? -1 : a.i - b.i));
    return rows.map(({ t }) => t);
  }, [displayRows, uncertainOnly, dupFilter, importAcctFilter, importCatFilter, importFrom, importTo, importDateMonths]);

  const pageSize = F.D2 ? 100 : 400;
  const lastPage = Math.max(0,Math.ceil(previewRows.length/pageSize)-1);
  const currentPage = Math.min(lastPage,page);
  const shown = previewRows.slice(currentPage*pageSize,(currentPage+1)*pageSize);
  useEffect(()=>setPage(0),[dupFilter,uncertainOnly,importAcctFilter,importCatFilter,importDateMonths,importFrom,importTo]);
  const toggleRow = (id) => setSelected((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });
  const selectAll = () => setSelected(new Set(dedupedRows.map((r) => r.id)));
  const selectNone = () => setSelected(new Set());

  const missingRequired = method === "csv"
    ? IMPORT_FIELDS.filter((f) => f.required && !mapping[f.key])
    : [];

  const setColumn = (key, col) => setMapping((prev) => ({ ...prev, [key]: col }));

  // Checked rows that are also within the current account-import scope (see
  // matchesImportAccountScope) — this is what actually gets imported, so the
  // count shown to the user must match it, not the raw checkbox tally.
  const selectedCount = useMemo(
    () => dedupedRows.reduce((n, r) => n + (selected.has(r.id) && matchesImportAccountScope(r) ? 1 : 0), 0),
    [dedupedRows, selected, importAcctFilter]
  );
  // How many CERTAIN duplicates are currently checked AND in-scope. Normally 0
  // (they start unchecked), but "Select all" or a manual tick puts them back
  // in — and the summary used to keep claiming they were "auto-unchecked"
  // regardless, so the user could import a batch believing the duplicates had
  // been excluded.
  const dupSelectedCount = useMemo(
    () => dedupedRows.reduce((n, r) => n + (r._dupState === "certain" && selected.has(r.id) && matchesImportAccountScope(r) ? 1 : 0), 0),
    [dedupedRows, selected, importAcctFilter]
  );
  const confirm = () => {
    if (selectedCount === 0 || missingRequired.length > 0) return;
    // `raw` (added for the read-only Preview tab / SimpleFin field
    // inspection) must never reach the ledger — it can carry arbitrary,
    // institution-specific blobs that have nothing to do with the fixed
    // transaction shape. The account-scope check is what makes
    // importAcctFilter actually restrict the import, not just the preview —
    // see the comment on its declaration above.
    const toImport = displayRows
      .filter((r) => selected.has(r.id) && matchesImportAccountScope(r))
      .map(({ _dup, _dupState, _dupScore, _dupReasons, _dupMatch, _dupNearMiss, raw, queuedAt, ...t }) => t);
    const ids = new Set(transactions.map(t => t.id));
    if (new Set(toImport.map(t => t.id)).size !== toImport.length || toImport.some(t => ids.has(t.id))) {
      setError("This batch contains duplicate or previously imported IDs. Deselect those entries to continue.");
      return;
    }
    onImport(toImport);
    resetAll();
    setDone(`Added ${toImport.length} to this device. Check save status above.`);
  };

  // SimpleFin sync: hits the server endpoint, then runs the returned rows
  // through the same account-matching / category-fallback buildRow already
  // applies for CSV rows, so they land in the shared preview/dedup pipeline
  // looking exactly like any other imported row.
  const syncSimpleFin = async () => {
    if (!replaceReview()) return;
    setError("");
    setDone("");
    setSfLoading(true);
    try {
      const res = await fetch("/api/simplefin-sync", { headers: buildAuthHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          res.status === 501
            ? "SimpleFin not configured (SIMPLEFIN_ACCESS_URL missing on server)."
            : (data.error || "Failed to sync with SimpleFin.")
        );
        setSfRows([]);
        return;
      }
      const mapped = classifySimpleFinRows(data.transactions, accountMap, merchantMemory);
      setSfRows(mapped);
      setFileName("");
      const warnings = [...(data.errors || []), !F.F2 && plaidReviewWarning(data.transactions, transactions, data.removedSourceIds)].filter(Boolean);
      if (warnings.length) setError(`Sync warnings: ${warnings.join("; ")}`);
      // Feed this fetch's accountBalances into the shared cache Settings'
      // consolidated SimpleFin accounts table / "new accounts" badge read
      // from, so a manual sync surfaces a brand-new account immediately
      // instead of waiting out the cache's TTL.
      activeRequest.current++;
      setBank(data);
      onSfSynced?.(data.accountBalances, data.errors || []);
      setSfStatus((prev) => ({
        at: Date.now(),
        accounts: Array.isArray(data.accountBalances) ? data.accountBalances.length : prev.accounts,
      }));
    } catch (err) {
      setError(`Could not reach the sync endpoint: ${err.message}`);
      setSfRows([]);
    } finally {
      setSfLoading(false);
    }
  };

  // Pulls the cron-queued pending transactions (household:*:simplefin-pending)
  // instead of hitting SimpleFin again, and runs them through the exact same
  // account-matching / category-fallback as a manual sync so they land in the
  // shared preview/dedup pipeline looking identical either way.
  const loadSimpleFinPending = async () => {
    if (!replaceReview()) return;
    setError("");
    setDone("");
    setSfLoading(true);
    try {
      const res = await fetch("/api/simplefin-sync?pending=1", { headers: buildAuthHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Failed to load SimpleFin pending items.");
        return;
      }
      const warnings = [...(data.errors || []), !F.F2 && plaidReviewWarning(data.transactions, transactions, data.removedSourceIds)].filter(Boolean);
      if (warnings.length) setError(`Sync warnings: ${warnings.join("; ")}`);
      const mapped = classifySimpleFinRows(data.transactions, accountMap, merchantMemory);
      setSfRows(mapped);
      setBank(data);
      setFileName("");
    } catch (err) {
      setError(`Could not reach the pending queue: ${err.message}`);
    } finally {
      setSfLoading(false);
    }
  };

  const showPreview = method === "sf" ? sfRows.length > 0 : headers.length > 0;

  return (
    <div style={S.col}>
      <h3 style={S.sectionTitle}>Import</h3>

      {/* Method picker — segmented control (first decision of the flow,
          so it gets a bigger touch target than the Analyze granularity
          picker). Legend below shows the currently selected method's
          description. */}
      <div>
        <div style={S.segmented}>
          {IMPORT_METHODS.map((m) => (
            <button
              key={m.id}
              onClick={() => selectMethod(m.id)}
              style={{ ...S.segmentedBtn(method === m.id), flex: 1, padding: "9px 0", minHeight: F.D3 ? 44 : 40, fontSize: 14, textAlign: "center", whiteSpace: "nowrap" }}
            >
              {m.title}
            </button>
          ))}
        </div>
        {IMPORT_METHODS.find((m) => m.id === method)?.desc ? (
          <div style={{ fontSize: 11, color: "#8b94a3", marginTop: 6, lineHeight: 1.35 }}>
            {IMPORT_METHODS.find((m) => m.id === method)?.desc}
          </div>
        ) : null}
      </div>

      {/* SimpleFin has no file: keep status and its one primary action compact. */}
      {method === "sf" ? (
        <>
          {pendingError && <button style={S.reviewLink} onClick={refreshSfPendingCount}>Pending list unavailable · Retry</button>}
          <BankReview {...{S,bank,transactions,money:fmtMoney,update,remove}} />
          <div style={S.sfStatusRow}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 600, color: "#e5e7eb", overflowWrap: "anywhere" }}>
                  {sfStatus.at ? `${F.F1?"Balances checked":"Last sync"} ${relativeSyncLabel(sfStatus.at)}` : "Not synced yet"}
                </div>
                <div style={{ fontSize: 12, color: "#8b94a3", marginTop: 2, overflowWrap: "anywhere" }}>
                  {sfStatusSubtitle}
                </div>
              </div>
            <button
              onClick={syncSimpleFin}
              disabled={sfLoading}
              style={{ ...S.sfSyncBtn, opacity: sfLoading ? 0.6 : 1, cursor: sfLoading ? "not-allowed" : "pointer" }}
            >
              {sfLoading ? "Syncing…" : "Sync"}
            </button>
          </div>
          {sfPendingCount > 0 ? (
            <button
              type="button"
              onClick={loadSimpleFinPending}
              disabled={sfLoading}
              style={{ ...S.cardRowBtn, opacity: sfLoading ? 0.6 : 1, cursor: sfLoading ? "not-allowed" : "pointer" }}
            >
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 15, fontWeight: 600, color: "#e5e7eb" }}>Pending</span>
                  <span style={S.sfPendingPill}>{sfPendingCount}</span>
                </span>
                <span style={{ display: "block", fontSize: 12, color: "#8b94a3", marginTop: 2 }}>
                  {sfLoading ? "Loading…" : "Review before importing"}
                </span>
              </span>
              <ChevronRight size={18} color="#636366" />
            </button>
          ) : null}
        </>
      ) : (
        <label
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          style={{
            display: "flex", flexDirection: "column", alignItems: "center", gap: 8,
            padding: "26px 16px", borderRadius: 16, cursor: "pointer", textAlign: "center",
            border: `1.5px dashed ${dragOver ? "#0A84FF" : "#2a313c"}`,
            background: dragOver ? "#10243d" : "#12161c",
          }}
        >
          <input type="file" accept=".csv,.tsv,.txt" onChange={onFile} style={{ display: "none" }} />
          <Upload size={22} color="#8b94a3" />
          <span style={{ fontSize: 14, color: "#cbd5e1", overflowWrap: "anywhere" }}>
            {fileName || "Choose a file or drag it here"}
          </span>
          <span style={{ fontSize: 11, color: "#6b7280" }}>CSV</span>
        </label>
      )}

      {error ? <div style={{ color: "#f87171", fontSize: 13 }}>{error}</div> : null}
      {done ? <div style={{ color: "#34d399", fontSize: 13 }}>{done}</div> : null}

      {showPreview ? (
        <>
          {/* Manual column mapping — CSV method only. Collapsed by default
              once the auto-guessed mapping already satisfies the required
              fields; forced open when something still needs attention. */}
          {method === "csv" && (
            <>
              <CollapsibleCard title="Column mapping" defaultOpen={missingRequired.length > 0}>
                <div style={S.col}>
                  {IMPORT_FIELDS.map((f) => {
                    const fallbackHint =
                      f.key === "category" ? "— use default: Other —"
                      : f.key === "account" ? "— use default: Unassigned —"
                      : "— skip —";
                    return (
                      <Field key={f.key} label={f.required ? `${f.label} *` : f.label}>
                        <select value={mapping[f.key] || ""} onChange={(e) => setColumn(f.key, e.target.value)} style={S.input}>
                          <option value="">{f.required ? "— none —" : fallbackHint}</option>
                          {headers.map((h) => (
                            <option key={h} value={h}>{h}</option>
                          ))}
                        </select>
                      </Field>
                    );
                  })}
                </div>
              </CollapsibleCard>
              {missingRequired.length > 0 ? (
                <div style={{ color: "#fbbf24", fontSize: 13 }}>
                  Map a column for: {missingRequired.map((f) => f.label).join(", ")}.
                </div>
              ) : null}
            </>
          )}

          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 12, color: "#8b94a3" }}>
            <span>
              {/* SimpleFin has no file, so `rawRows` is always empty there —
                  showing "0 parsed" was meaningless noise on that path. */}
              {method === "sf" || rawRows.length === csvRows.length
                ? `${csvRows.length} valid`
                : `${rawRows.length} parsed · ${csvRows.length} valid`}
              {skippedCount > 0 ? <span style={{ color: "#fbbf24" }}> · {skippedCount} skipped (non-numeric rows)</span> : null} · <span style={{ color: "#cbd5e1" }}>{selectedCount} selected</span>
              {/* Live state, not a description of the defaults: these counts
                  have to stay true after "Select all" or any manual tick. */}
              {dupCount ? <span style={{ color: "#60a5fa" }}> · {dupCount} duplicate{dupCount === 1 ? "" : "s"}</span> : null}
              {dupSelectedCount > 0 ? (
                <span style={{ color: "#f87171", fontWeight: 600 }}> · ⚠ {dupSelectedCount} duplicate{dupSelectedCount === 1 ? "" : "s"} checked for import</span>
              ) : null}
            </span>
            <button onClick={selectAll} style={S.linkBtn}>Select all</button>
            <button onClick={selectNone} style={S.linkBtn}>Deselect all</button>
            {/* Mobile-only account chip — desktop gets the same filter as a
                column-header dropdown in the table (see the `wide` branch
                below). Only worth showing when the batch actually spans more
                than one account. This is the one import filter that also
                narrows what confirm() imports — see importAcctFilter's
                declaration above. */}
            {!wide && importAcctOptions.length > 1 ? (
              <HeaderFilter chip label="Account" value={importAcctFilter} options={importAcctOptions} onChange={setImportAcctFilter} />
            ) : null}
            <div style={S.importStatusFilter} aria-label="Duplicate filter">
              {DUP_FILTERS.map(({ v, l }) => (
                <button
                  key={v}
                  onClick={() => { setUncertainOnly(false);setDupFilter(v); }}
                  aria-pressed={dupFilter === v}
                  style={S.importStatusFilterBtn(dupFilter === v)}
                >
                  {l}
                </button>
              ))}
            </div>

          </div>
          {F.D2 && <div style={S.reviewNote}>
            Account limits imports. Other filters only change this view. {selectedCount-shown.filter(t=>selected.has(t.id)).length} selected outside this page.
            <div>
              <button style={S.reviewLink} onClick={()=>setSelected(new Set(shown.map(t=>t.id)))}>Select only visible</button>
              {dedupedRows.some(t=>t._dupState==="uncertain") && <button style={S.reviewLink} aria-pressed={uncertainOnly} onClick={()=>setUncertainOnly(v=>!v)}>{uncertainOnly?"Show all matches":"Check possible duplicates"}</button>}
            </div>
            {lastPage>0 && <div>
              <button style={S.reviewLink} disabled={!currentPage} onClick={()=>setPage(currentPage-1)}>Previous</button>
              {currentPage+1} / {lastPage+1}
              <button style={S.reviewLink} disabled={currentPage===lastPage} onClick={()=>setPage(currentPage+1)}>Next</button>
            </div>}
          </div>}
          {(() => {
            if (shown.length === 0) {
              return (
                <div style={S.importEmpty}>
                  <strong>{dupFilter === "new" ? "No new transactions" : "No matches"}</strong>
                  <span>{dupFilter === "new" ? "Try All or Dup." : "Choose another filter."}</span>
                </div>
              );
            }
            const overflowNotice = !F.D2 && previewRows.length > 400 ? (
              <div style={{ fontSize: 11, color: "#fbbf24", padding: "8px 12px", textAlign: "center" }}>
                Preview limited to the first 400 of {previewRows.length} rows — rows beyond it are
                not shown here but are still counted, selected and imported per the totals above.
              </div>
            ) : null;

            // Desktop: the SAME table shape as the Transactions tab (TxnTable)
            // — no internal scroll cap, so it grows with the page's single
            // scroll instead of hiding rows behind a fixed-height box, and
            // reads/edits many more rows per screen than the card layout.
            if (wide) {
              return (
                <div style={{ ...S.card, padding: 0, overflow: "visible" }}>
                  <table style={S.table}>
                    <thead>
                      <tr>
                        <th style={{ ...S.stickyTh, width: 36, textAlign: "center" }} />
                        <th style={S.stickyTh}>
                          <DateHeaderFilter
                            years={importYears}
                            dateYears={importDateYears}
                            setDateYears={setImportDateYears}
                            dateMonths={importDateMonths}
                            setDateMonths={setImportDateMonths}
                            from={importFrom}
                            setFrom={setImportFrom}
                            to={importTo}
                            setTo={setImportTo}
                          />
                        </th>
                        <th style={S.stickyTh}>Description</th>
                        <th style={S.stickyTh}>
                          <HeaderFilter label="Account" value={importAcctFilter} options={importAcctOptions} onChange={setImportAcctFilter} />
                        </th>
                        <th style={S.stickyTh}>
                          <HeaderFilter label="Category" value={importCatFilter} options={importCatOptions} onChange={setImportCatFilter} />
                        </th>
                        <th style={{ ...S.stickyTh, textAlign: "right" }}>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((t) => {
                        const checked = selected.has(t.id);
                        const autoCategory = t.autoCategory ?? t.category;
                        const edited = t.category !== autoCategory;
                        const certain = t._dupState === "certain";
                        const review = t._dupState === "uncertain";
                        const reasons = (t._dupReasons || []).join(" · ");
                        const rowBg = selected.has(t.id) ? "#1a1f2e" : "transparent";
                        return (
                          <React.Fragment key={t.id}>
                            <tr onClick={() => toggleRow(t.id)} style={{ cursor: "pointer", opacity: checked ? 1 : 0.5, background: rowBg }}>
                              <td style={{ ...S.td, textAlign: "center" }}>
                                <input type="checkbox" aria-label={"Import "+t.description} checked={checked} onChange={() => toggleRow(t.id)} onClick={(e) => e.stopPropagation()} style={S.checkbox} />
                              </td>
                              <td style={{ ...S.td, color: "#cbd5e1", whiteSpace: "nowrap" }}>{t.date}</td>
                              <td style={{ ...S.td, color: "#e5e7eb", whiteSpace: "normal", overflowWrap: "anywhere", minWidth: 260 }}>
                                {t.description || t.category}
                                {certain ? <span title={reasons} style={S.dupBadge(false)}>DUP</span> : null}
                                {edited ? <span title={`Auto-detected as ${autoCategory}`} style={{ marginLeft: 6, fontSize: 10, fontWeight: 700, color: "#60a5fa", border: "1px solid #1d3a5f", borderRadius: 6, padding: "1px 5px", verticalAlign: "1px" }}>EDITED</span> : null}
                                {certain && reasons ? (
                                  <div style={{ fontSize: 11, color: "#8b94a3", marginTop: 2, fontWeight: 400, whiteSpace: "normal" }}>{reasons}</div>
                                ) : null}
                                {!certain && !review ? (
                                  <ImportNearMissHint nearMiss={t._dupNearMiss} fmtMoney={fmtMoney} hideValues={hideValues} />
                                ) : null}
                              </td>
                              <td style={S.td}>{t.account || <span style={{ color: "#6b7280" }}>Unassigned</span>}</td>
                              <td style={S.td} onClick={(e) => e.stopPropagation()}>
                                <select
                                  value={t.category}
                                  aria-label={"Category for "+t.description} onChange={(e) => setCategoryOverride(t.id, autoCategory, e.target.value)}
                                  style={S.cellSelect}
                                >
                                  {CATEGORIES.map((c) => (
                                    <option key={c} value={c}>{c}</option>
                                  ))}
                                </select>
                              </td>
                              <td style={{ ...S.td, textAlign: "right", color: "#cbd5e1", whiteSpace: "nowrap" }}>{fmtMoney(t.amount)}</td>
                            </tr>
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                  {overflowNotice}
                </div>
              );
            }

            // Mobile: card-per-row, unchanged from before.
            return (
              <div style={S.list}>
                {shown.map((t) => {
                  const checked = selected.has(t.id);
                  const autoCategory = t.autoCategory ?? t.category;
                  const edited = t.category !== autoCategory;
                  const certain = t._dupState === "certain";
                  const review = t._dupState === "uncertain";
                  const reasons = (t._dupReasons || []).join(" · ");
                  return (
                    <div key={t.id} style={certain ? S.importDupWrap() : undefined}>
                      <div
                        onClick={() => toggleRow(t.id)}
                        style={{ ...S.txnRow, cursor: "pointer", gap: 10, opacity: checked ? 1 : 0.5, border: certain ? "none" : undefined }}
                      >
                        <input type="checkbox" aria-label={"Import "+t.description} checked={checked} onChange={() => toggleRow(t.id)} onClick={(e) => e.stopPropagation()} style={S.checkbox} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 14, color: "#e5e7eb", overflowWrap: "anywhere" }}>
                            {t.description || t.category}
                            {certain ? <span title={reasons} style={S.dupBadge(false)}>DUP</span> : null}
                            {edited ? <span title={`Auto-detected as ${autoCategory}`} style={{ marginLeft: 6, fontSize: 10, fontWeight: 700, color: "#60a5fa", border: "1px solid #1d3a5f", borderRadius: 6, padding: "1px 5px", verticalAlign: "1px" }}>EDITED</span> : null}
                          </div>
                          <div style={{ fontSize: 11, color: "#8b94a3", display: "flex", alignItems: "center", gap: 6, marginTop: 3, flexWrap: "wrap" }}>
                            <span style={{ whiteSpace: "nowrap" }}>{t.date}{t.account ? ` · ${t.account}` : ""}</span>
                            <select
                              value={t.category}
                              onClick={(e) => e.stopPropagation()}
                              aria-label={"Category for "+t.description} onChange={(e) => setCategoryOverride(t.id, autoCategory, e.target.value)}
                              style={S.importCatSelect}
                            >
                              {CATEGORIES.map((c) => (
                                <option key={c} value={c}>{c}</option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <span style={{ fontSize: 14, color: "#cbd5e1", whiteSpace: "nowrap" }}>{fmtMoney(t.amount)}</span>
                      </div>
                      {certain && reasons ? (
                        <div style={S.importDupReasons}>{reasons}</div>
                      ) : null}
                      {!certain && !review ? (
                        <div style={{ padding: "0 4px" }}>
                          <ImportNearMissHint nearMiss={t._dupNearMiss} fmtMoney={fmtMoney} hideValues={hideValues} />
                        </div>
                      ) : null}
                    </div>
                  );
                })}
                {overflowNotice}
              </div>
            );
          })()}
          <div style={S.importActionsBar}>
            {F.D2 && selectedCount>shown.filter(t=>selected.has(t.id)).length && <div style={{...S.reviewNote,background:"#0b0d10",textAlign:"center",padding:6}}>
              Includes {selectedCount-shown.filter(t=>selected.has(t.id)).length} selected outside this page
            </div>}
            <button
              onClick={confirm}
              disabled={selectedCount === 0 || missingRequired.length > 0}
              style={{
                ...S.primaryBtn,
                opacity: selectedCount === 0 || missingRequired.length > 0 ? 0.5 : 1,
                cursor: selectedCount === 0 || missingRequired.length > 0 ? "not-allowed" : "pointer",
              }}
            >
              Import {selectedCount} transaction{selectedCount === 1 ? "" : "s"}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

// matchOption now lives in src/ledger.js (imported above) — the import-time
// category pipeline moved there and both sides must share ONE implementation.

// normAccount / matchAccountWithAliasesReason / matchAccountWithAliases now
// live in src/ledger.js (imported above) and take the accounts list as a
// parameter; the wrappers below bind them to the live module state.

// Same as the pure matcher, using the current live alias table + accounts.
function matchAccount(rawValue) {
  return matchAccountWithAliases(rawValue, ACCOUNT_ALIASES, ACCOUNTS);
}

// Resolve a transaction's account. The user-maintained map keyed on the source
// account's stable URN wins (it can tell apart cards the source labels the same,
// e.g. five Chase "CREDIT CARD"s); otherwise fall back to the alias matcher.
function classifyAccount(rawAccount, accountUrn, accountMap) {
  if (accountUrn && accountMap && accountMap[accountUrn]) return accountMap[accountUrn];
  return matchAccount(rawAccount);
}

// Given a candidate alias table, list existing transactions whose account
// would change if that table were applied. URN-mapped rows are skipped (the
// card map always wins over aliases, so those never change from an alias
// edit). Used both for the pre-save impact preview and could be reused for a
// future cascade audit. Reads `t.srcAccount` (the source's raw account/card
// label kept for audit) — rows without it can't be reclassified by alias.
// Shared classification for SimpleFin queue rows (pending review or a fresh
// sync). Two things it must do exactly like the CSV/CK preview pipeline:
// - resolve the account by the source's stable URN FIRST (`t.accountUrn`,
//   promoted to a top-level field by lib/simplefin.js). Passing "" here meant
//   the card map never applied and every Chase card — all five literally named
//   "CREDIT CARD" — collapsed onto the same alias guess.
// - run the full category pipeline (`resolveImportCategory`) instead of a bare
//   matchOption of SimpleFin's placeholder category, which SimpleFin always
//   sends as "Uncategorized": before this, no synced row could ever be
//   classified by a Description rule — and since Fase 1 (merchant memory,
//   `merchantMemory` param below), a SimpleFin row with no matching rule can
//   now also be classified by what similar merchants were categorized as
//   historically. See resolveImportCategory (src/ledger.js) for precedence.
// Used by ImportTransactions (both "Sync now" and "Revisar pendentes").
function classifySimpleFinRows(transactions, accountMap, merchantMemory) {
  return (transactions || [])
    // Drop accounts the user marked as already covered by another feed, before
    // they ever reach the preview (Settings → "Ignored SimpleFin accounts").
    .filter((t) => !isIgnoredSimplefinAccount(t, IGNORED_SIMPLEFIN_ACCOUNTS))
    .map((t) => {
    const account = classifyAccount(t.srcAccount, t.accountUrn || "", accountMap) || "";
    const { category, categorySource, categoryConfidence, categoryReason } = resolveImportCategory(
      {
        description: t.description,
        srcAccount: t.srcAccount,
        account,
        category: t.category,
        ckCategory: t.ckCategory,
        ckType: t.ckType,
      },
      { categories: CATEGORIES, ckCategoryMap: CK_CATEGORY_MAP, descriptionRules: CATEGORY_DESCRIPTION_RULES, merchantMemory }
    );
    // `source` also set here (not only in lib/simplefin.js) so rows already
    // sitting in the server-side pending queue from before this version still
    // get tagged for the cross-source duplicate check.
    const row = { ...t, account, category, autoCategory: category, source: t.source || "sf" };
    // Same additive provenance fields as buildRow — see that function's
    // comment for why 'none'/0/"" is omitted rather than written.
    if (categorySource && categorySource !== "none") {
      row.categorySource = categorySource;
      row.categoryConfidence = categoryConfidence;
      row.categoryReason = categoryReason;
    }
    return row;
  });
}

function computeAliasImpact(transactions, accountMap, aliasesArray) {
  const impacted = [];
  for (const t of transactions || []) {
    if (t.accountUrn && accountMap && accountMap[t.accountUrn]) continue;
    const raw = t.srcAccount || "";
    if (!raw) continue;
    const to = matchAccountWithAliases(raw, aliasesArray, ACCOUNTS);
    if (to && to !== t.account) {
      impacted.push({ id: t.id, from: t.account || "", to, description: t.description, date: t.date, srcAccount: raw });
    }
  }
  return impacted;
}

// ---------------------------------------------------------------------------
// Suggested rules (Audit → "Suggested rules"): purely client-side detection
// over already-loaded `transactions`, derived data only — no new endpoint, no
// automatic persistence. Both functions are pure and read-only; any resulting
// change still goes through the existing save flows
// (`saveAccountAliasesAndApply` / the Category mapping save button).

// Group A: transactions with no account (`account === ""`, i.e. Unassigned)
// that share a normalized `srcAccount` fragment. Reuses `normAccount` (the
// same normalization `matchAccountWithAliases` matches against) instead of a
// new string heuristic, and skips anything an existing alias would already
// catch. Returns groups with >= 2 occurrences, sorted by count desc.
function detectSuggestedAliasFragments(transactions, aliasesArray) {
  const groups = new Map();
  for (const t of transactions || []) {
    if ((t.account || "") !== "") continue;
    const raw = t.srcAccount || "";
    if (!raw) continue;
    if (matchAccountWithAliases(raw, aliasesArray || [], ACCOUNTS)) continue; // already covered
    const n = normAccount(raw);
    if (!n) continue;
    const e = groups.get(n) || { fragment: n, count: 0, examples: [] };
    e.count++;
    if (e.examples.length < 3 && t.description && !e.examples.includes(t.description)) {
      e.examples.push(t.description);
    }
    groups.set(n, e);
  }
  return [...groups.values()]
    .filter((g) => g.count >= 2)
    .sort((a, b) => b.count - a.count);
}

// Group B: transactions classified as "Other" that still carry a raw
// `ckCategory`, grouped by `ckCategoryToken` (same tokenizer `mapCkCategory`
// uses). Kept only when the token's current mapping resolves to "Other" (or
// is unmapped, which also falls back to "Other" — see `mapCkCategory`), since
// a token already routed elsewhere isn't a classification gap. Returns groups
// with >= 2 occurrences, sorted by count desc.
function detectSuggestedCategoryTokens(transactions, ckCategoryMapObj) {
  const groups = new Map();
  for (const t of transactions || []) {
    if ((t.category || "") !== "Other") continue;
    if (!t.ckCategory) continue;
    const token = ckCategoryToken(t.ckCategory);
    if (!token) continue;
    const mapped = (ckCategoryMapObj && ckCategoryMapObj[token]) || "Other";
    if (mapped !== "Other") continue;
    const e = groups.get(token) || { token, count: 0, examples: [] };
    e.count++;
    if (e.examples.length < 3 && t.description && !e.examples.includes(t.description)) {
      e.examples.push(t.description);
    }
    groups.set(token, e);
  }
  return [...groups.values()]
    .filter((g) => g.count >= 2)
    .sort((a, b) => b.count - a.count);
}

// A short, normalized description fragment used both to group generic-CSV
// manual corrections (no ckCategory) and to seed a description rule's pattern.
// Reuses `descWords` (the dedup tokenizer: >=3 chars, stop words removed),
// drops purely-numeric tokens (store/order numbers vary per transaction), and
// keeps the first up-to-2 significant words joined — e.g. "STARBUCKS #4821" and
// "STARBUCKS STORE 12" both collapse to "starbucks".
// Exported (alongside the default App component) so
// src/App.integration.test.js can exercise it directly — plain named
// exports, no change to the single-file monolith structure.
export function descFragment(desc) {
  const words = descWords(desc).filter((w) => !/^[0-9]+$/.test(w));
  return words.slice(0, 2).join(" ");
}

// Group C (manual category corrections): rows the user explicitly re-categorized
// (categoryManual === true), excluding Transfer. Grouping key is the normalized
// description fragment (the merchant — the same thing the created description
// rule will match on), falling back to the CK category token only when the
// description yields no fragment. Grouping by ckCategory token here would lump
// unrelated merchants that happen to share a source category (e.g. every
// income row corrected in one import) into a single bogus suggestion. Each
// group carries up to 3 examples (each with its own corrected category) and
// the most-frequent destination category (what the user keeps picking) as the
// rule target. Threshold >= 2. Sorted by count desc. Pure — memoized by caller.
// Like Group A (matchAccountWithAliases) and Group B (token already mapped
// away from "Other"), skips rows already covered by an existing Description
// rule — categoryManual is a permanent snapshot on historical rows (never
// rewritten once a rule starts auto-classifying new imports), so without this
// check a group would resurface forever even after the user creates the
// exact rule the suggestion asked for.
export function detectManualCategoryCorrections(transactions, descriptionRules) {
  const groups = new Map();
  for (const t of transactions || []) {
    if (t.categoryManual !== true) continue;
    if (isTransfer(t.category)) continue;
    if (matchDescriptionCategoryRule(t, descriptionRules) === t.category) continue; // already covered
    const key = descFragment(t.description) || (t.ckCategory ? ckCategoryToken(t.ckCategory) : "");
    if (!key) continue;
    let e = groups.get(key);
    if (!e) {
      e = { key, count: 0, examples: [], destCounts: new Map() };
      groups.set(key, e);
    }
    e.count++;
    e.destCounts.set(t.category, (e.destCounts.get(t.category) || 0) + 1);
    if (e.examples.length < 3 && t.description) {
      e.examples.push({ description: t.description, autoCategory: t.autoCategory || "", category: t.category });
    }
  }
  const pickTop = (m) => {
    let best = -1, val = "";
    for (const [k, n] of m) if (n > best) { best = n; val = k; }
    return val;
  };
  return [...groups.values()]
    .filter((g) => g.count >= 2)
    .map((g) => ({
      key: g.key,
      count: g.count,
      examples: g.examples,
      destinationCategory: pickTop(g.destCounts),
      pattern: g.key,
    }))
    .sort((a, b) => b.count - a.count);
}

// Group D (uncategorized merchants): rows that landed in the catch-all
// "Other" OR "Uncategorized" grouped by their description fragment
// (`descFragment`, the same merchant key Group C and the created rule use).
// This is the SimpleFin-shaped gap: those rows arrive with no source category
// at all, so nothing but a description rule can ever classify them — and
// until one exists they pile up invisibly. Both categories are checked
// because the import pipeline's fallback changed from "Other" to
// "Uncategorized" (see resolveImportCategory, src/ledger.js) — pre-existing
// rows stayed "Other" (never rewritten), new ones land in "Uncategorized";
// this panel treats both as the same kind of gap.
// Skips, from the start (not as a follow-up):
// - rows already matched by ANY existing description rule. First-match-wins
//   means a new rule for the same fragment could never fire anyway, and without
//   this the panel would flood with the entire pre-fix SimpleFin history the
//   moment the user creates the very rule it asked for.
// - rows the user manually set to "Other"/"Uncategorized" (categoryManual) —
//   that's a decision, not a gap.
// Threshold >= 2 like the other groups; capped at the top 20 fragments so the
// panel stays a suggestion list instead of a report.
export function detectOtherDescriptionFragments(transactions, descriptionRules) {
  const groups = new Map();
  for (const t of transactions || []) {
    const cat = t.category || "";
    if (cat !== "Other" && cat !== "Uncategorized") continue;
    if (t.categoryManual === true) continue;
    if (findMatchingDescriptionRule(t, descriptionRules)) continue; // already covered
    const key = descFragment(t.description);
    if (!key) continue;
    const e = groups.get(key) || { key, count: 0, examples: [] };
    e.count++;
    if (e.examples.length < 3 && t.description && !e.examples.includes(t.description)) {
      e.examples.push(t.description);
    }
    groups.set(key, e);
  }
  return [...groups.values()]
    .filter((g) => g.count >= 2)
    .map((g) => ({ ...g, pattern: g.key }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);
}

// ===========================================================================
// Small shared bits
// ===========================================================================

function Empty({ children }) {
  return (
    <div style={{ ...S.card, textAlign: "center", color: "#8b94a3", fontSize: 14, padding: 24 }}>
      {children}
    </div>
  );
}

// ===========================================================================
// Styles
// ===========================================================================

// ===========================================================================
// DESIGN SPEC — Household Ledger Mobile (developer-ready)
// Last updated: 2026-06-24 (mobile density redesign)
//
// ── PALETTE (do not alter) ──────────────────────────────────────────────────
//   bg        #0b0d10       app background
//   surface   #161a20       cards, modal backgrounds
//   border    #1e2530       card/modal borders
//   border2   #232a33       input/select borders
//   text      #e5e7eb       primary text
//   text2     #8b94a3       muted / secondary text
//   text3     #636366       disabled / delete icon
//   blue      #0A84FF       primary action, active tab
//   green     #34d399       income, saved indicator
//   red       #f87171       expenses, error indicator
//   gray      #8b94a3       saving indicator
//   amber     #fbbf24       unsaved / offline indicator
//
// ── HEADER ──────────────────────────────────────────────────────────────────
//   Target total height (safe-area = 0): 44–46 px
//   iPhone 16 Pro (safe-area-inset-top ≈ 59px): ~75–77 px  (<25% of 852px ✓)
//
//   padding-top:    calc(env(safe-area-inset-top) + 10px)
//   padding-right:  16px
//   padding-bottom: 8px
//   padding-left:   16px
//   background:     rgba(11,13,16,0.85)
//   backdrop-filter: blur(20px) saturate(180%)
//   border-bottom:  1px solid rgba(255,255,255,0.08)
//   z-index:        10
//
//   Title "Household Ledger"
//     font-size:      15px
//     font-weight:    600
//     letter-spacing: -0.3px
//     color:          #e5e7eb
//
//   Icon buttons (Eye/EyeOff, Settings, LogOut)
//     icon size:  16px
//     padding:    6px  (all sides)
//     border-radius: 8px
//     color default: #cbd5e1
//     color hover:   #e5e7eb  +  background rgba(255,255,255,0.06)
//     NOTE: hover is defined in the spec but not implemented via
//           onMouseEnter/onMouseLeave (app is mobile-first; no regression risk
//           from omitting it; can be added via onMouseEnter/Leave if needed)
//
//   SaveIndicator  font-size: 10px
//     saved:   color #34d399  prefix "✓"
//     saving:  color #8b94a3  animated dot
//     unsaved: color #fbbf24  prefix "●"
//     error:   color #f87171  prefix "✕"
//     offline: color #fbbf24  prefix "↻"
//
// ── TAB BAR ─────────────────────────────────────────────────────────────────
//   Target total height (safe-area = 0): 40–42 px
//   (18px icon + 9px label + 1px gap + 4px top + 4px bottom ≈ ~36–40 px)
//
//   padding-top:    4px
//   padding-bottom: max(4px, env(safe-area-inset-bottom))
//   background:     rgba(11,13,16,0.88)
//   backdrop-filter: blur(20px) saturate(180%)
//   border-top:     1px solid rgba(255,255,255,0.08)
//   z-index:        10
//
//   Tab button
//     padding:       2px  (all sides)
//     flex: 1  (equal width, space-around)
//     layout:        column, centered
//
//   Icon
//     size:  18px
//     color active:   #0A84FF
//     color inactive: #8b94a3
//
//   Label
//     font-size:   9px
//     font-weight: 500
//     margin-top:  1px
//     color active:         #0A84FF
//     color inactive:       #8b94a3
//     color inactive hover: #a1aab8  (desktop; no bg change)
//     NOTE: font-size 9px is below iOS Safari auto-zoom threshold (10px), but
//           index.html already has  maximum-scale=1  in the viewport meta tag
//           so zoom is prevented. No change to index.html needed.
//
// ── TRANSACTIONS — txnControls ──────────────────────────────────────────────
//   max-height:    50%  of <main>  (unchanged — no value change needed)
//   overflow-y:    auto  (internal scroll when filter panel is tall)
//   gap:           8px
//   background:    #0b0d10
//   border-bottom: 1px solid rgba(255,255,255,0.08)
//   With the smaller header+tabbar the txnListScroll gains ~20–28 px of
//   visible space on every device.
//
// ── RESPONSIVE ──────────────────────────────────────────────────────────────
//   Mobile  (<900px)
//     Header: single row, title left / icons right; ≤25% of screen height
//     TabBar: icon+label stacked, safe-area respected; ~40–42 px sans inset
//     txnControls: internal scroll, max 50% of <main>
//   Desktop (≥900px, app maxWidth 1180px via TabBar prop)
//     Same layout; safe-area-inset-top ≈ 0 → padding-top = 8px
//     Labels remain visible; hover states apply (spec only, not implemented)
//
// ── SPACING & RADII ─────────────────────────────────────────────────────────
//   Cards:     border-radius 16px  padding 16px
//   Modals:    border-radius 20px  padding 16px
//   Inputs:    border-radius 12px  padding 12px 14px
//   TxnRow:    border-radius 14px  padding 10px 12px
//   IconBtn:   border-radius 8px   padding 6px
//
// ===========================================================================

// App-wide font stack. Kept as a standalone constant (not just S.app.fontFamily)
// because some elements — e.g. the Popover — are rendered via createPortal
// into document.body, escaping the .app tree that would otherwise cascade
// the font down; those need to restate it explicitly.
const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

// Base `<th>` style, hoisted out of the `S` object literal so `stickyTh`
// below can spread it — `S.th` isn't reachable from inside the literal that
// defines `S` itself (the binding doesn't exist yet during evaluation).
const TH_BASE = {
  padding: "10px 12px",
  color: "#8b94a3",
  fontWeight: 600,
  textAlign: "left",
  borderBottom: "1px solid #1f242c",
  whiteSpace: "nowrap",
};

const S = {
  columns:{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:16},
  reviewLink: {minHeight:44,background:"transparent",border:0,color:"#60a5fa",fontWeight:600,cursor:"pointer",padding:"10px 8px",fontSize:14},
  reviewBlock: {padding:"12px 0",borderTop:"1px solid #303641",fontSize:14,lineHeight:1.6,overflowWrap:"anywhere"},
  reviewNote:{fontSize:13,color:"#a4adbe",lineHeight:1.5},
  merchantCard: { padding: 0, overflow: "hidden" },
  merchantHeader: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px 0", flexWrap: "wrap", gap: 8 },
  merchantTitle: { margin: 0 },
  merchantYearWrap: { position: "relative", display: "inline-flex", alignItems: "center" },
  merchantYearSelect: { padding: "3px 24px 3px 9px", fontSize: 11 },
  merchantFilters: { display: "flex", flexWrap: "wrap", gap: 8, padding: "12px 16px 0" },
  merchantRanking: { display: "flex", flexDirection: "column", gap: 9, padding: "12px 16px 14px" },
  merchantColumns: { fontSize: 9, fontWeight: 600, color: "#6b7280", textTransform: "uppercase", letterSpacing: 0.4 },
  merchantColumnSpacer: { flex: 1, minWidth: 0 },
  merchantRow: { display: "flex", alignItems: "center", gap: 6, fontSize: 12 },
  merchantName: { width: "29%", maxWidth: 240, flexShrink: 0, color: "#cbd5e1", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  merchantTrack: { flex: 1, minWidth: 0, height: 14, borderRadius: 4, background: "rgba(255,255,255,0.05)", overflow: "hidden" },
  merchantBar: (width) => ({ width: `${Math.max(2, width)}%`, height: "100%", borderRadius: 4, background: "#f87171" }),
  merchantAmount: { flexShrink: 0, minWidth: 76, textAlign: "right", color: "#8b94a3", fontVariantNumeric: "tabular-nums" },
  merchantYoyHeading: { width: 44, flexShrink: 0, textAlign: "right", whiteSpace: "nowrap" },
  merchantYoy: (value) => ({ width: 44, flexShrink: 0, textAlign: "right", fontSize: 10, fontWeight: 700, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", color: value == null || value === 0 ? "#6b7280" : value > 0 ? "#f87171" : "#34d399" }),
  merchantMore: { alignSelf: "center", marginTop: 3, padding: "8px 12px" },
  merchantHint: { margin: "8px 16px 0", color: "#8b94a3", fontSize: 11 },
  merchantNameButton: { background: "none", border: "none", padding: "4px 0", textAlign: "left", font: "inherit", color: "#93c5fd", cursor: "pointer", textDecoration: "underline", textDecorationStyle: "dotted", textUnderlineOffset: 3 },
  merchantEditor: { width: "100%", maxWidth: 560, boxSizing: "border-box", fontFamily: FONT_STACK, color: "#e5e7eb" },
  merchantEditorHeader: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 },
  merchantEditorTitle: { margin: 0, fontSize: 16 },
  merchantEditorHelp: { color: "#8b94a3", fontSize: 12, lineHeight: 1.5, margin: "10px 0 16px" },
  merchantEditorForm: { display: "flex", flexDirection: "column", gap: 10 },
  merchantEditorLabel: { color: "#cbd5e1", fontSize: 12, fontWeight: 600 },
  merchantSelectionControls: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, color: "#8b94a3", fontSize: 11 },
  merchantDescriptions: { maxHeight: "35dvh", overflowY: "auto", border: "1px solid #1e2530", borderRadius: 10 },
  merchantDescription: { display: "flex", gap: 10, padding: "12px 10px", alignItems: "flex-start", borderBottom: "1px solid #1e2530", cursor: "pointer" },
  merchantDescriptionText: { flex: 1, minWidth: 0, overflowWrap: "anywhere", fontSize: 12, lineHeight: 1.4 },
  merchantDescriptionCount: { display: "block", marginTop: 3, fontSize: 10, color: "#8b94a3" },
  merchantEditorActions: { display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, marginTop: 6 },
  merchantEditorError: { color: "#f87171", fontSize: 12, margin: 0 },
  syncWarning: { color: "#fbbf24", fontSize: 12, lineHeight: 1.45, marginBottom: 8 },
  app: {
    // Fills #root, which is sized to 100lvh (the full physical screen) in
    // index.html. The tab bar (last flex child) lands on the real bottom edge;
    // its env(safe-area-inset-bottom) padding keeps the icons above the home
    // indicator. (dvh/% gave only the 812pt safe viewport → bottom strip.)
    height: "100%",
    overflow: "hidden",
    background: "#0b0d10",
    color: "#e5e7eb",
    fontFamily: FONT_STACK,
    WebkitFontSmoothing: "antialiased",
    fontFeatureSettings: '"kern" 1',
    display: "flex",
    flexDirection: "column",
    maxWidth: 560,
    margin: "0 auto",
  },
  header: {
    flexShrink: 0,
    zIndex: 10,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "calc(env(safe-area-inset-top) + 18px) 16px 8px",
    background: "rgba(11,13,16,0.85)",
    backdropFilter: "blur(20px) saturate(180%)",
    WebkitBackdropFilter: "blur(20px) saturate(180%)",
    borderBottom: "1px solid rgba(255,255,255,0.08)",
  },
  main: {
    flex: 1,
    minHeight: 0,
    padding: "16px 16px 20px",
    overflowY: "auto",
  },
  errorBar: {
    background: "#3b0d0d",
    color: "#fca5a5",
    padding: "8px 16px",
    fontSize: 13,
  },
  center: { textAlign: "center", color: "#8b94a3", padding: 40 },
  col: { display: "flex", flexDirection: "column", gap: 16 },
  // The Transactions tab flows naturally and scrolls as one block inside
  // <main> (no fixed-height/50% locks — those fought the full-screen layout).
  txnTab: {
    display: "flex",
    flexDirection: "column",
  },
  txnControls: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    paddingBottom: 8,
    borderBottom: "1px solid rgba(255,255,255,0.08)",
  },
  txnListScroll: {
    paddingTop: 10,
  },
  card: {
    background: "rgba(22,26,32,0.7)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 14,
    padding: 16,
    backdropFilter: "blur(16px) saturate(160%)",
    WebkitBackdropFilter: "blur(16px) saturate(160%)",
    boxShadow: "0 2px 12px rgba(0,0,0,0.28)",
  },
  sectionTitle: { margin: "4px 0 0", fontSize: 10, color: "#8b94a3", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1 },
  // --- Settings tab: iOS-style grouped list + sub-view chrome (v1.75.0) ---
  // One card per group, rows separated by hairlines instead of one card per
  // section (the old CollapsibleCard stack).
  settingsGroup: {
    background: "rgba(22,26,32,0.7)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 14,
    overflow: "hidden",
    backdropFilter: "blur(16px) saturate(160%)",
    WebkitBackdropFilter: "blur(16px) saturate(160%)",
    boxShadow: "0 2px 12px rgba(0,0,0,0.28)",
  },
  settingsRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    minHeight: 44,
    padding: "13px 16px",
    background: "transparent",
    border: "none",
    textAlign: "left",
    boxSizing: "border-box",
  },
  settingsRowSep: { borderTop: "1px solid rgba(255,255,255,0.06)" },
  settingsRowLabel: { fontSize: 15, color: "#e5e7eb", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  settingsRowValue: { fontSize: 14, color: "#8b94a3", fontVariantNumeric: "tabular-nums" },
  settingsRowPill: {
    fontSize: 11,
    fontWeight: 700,
    color: "#0A84FF",
    background: "rgba(10,132,255,0.16)",
    borderRadius: 999,
    padding: "2px 8px",
    whiteSpace: "nowrap",
  },
  // Same colour as tabBadgeDot: this is the row the TabBar's "new SimpleFin
  // accounts" badge is pointing at.
  settingsRowDot: {
    width: 7,
    height: 7,
    borderRadius: "50%",
    background: "#f87171",
    flexShrink: 0,
  },
  settingsBackBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 2,
    alignSelf: "flex-start",
    minHeight: 44,
    padding: "0 8px 0 0",
    background: "transparent",
    border: "none",
    color: "#0A84FF",
    fontSize: 15,
    cursor: "pointer",
  },
  // --- Import tab: compact SimpleFin status/action ---
  sfStatusRow: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "4px 0",
  },
  sfSyncBtn: {
    minHeight: 44,
    padding: "0 18px",
    borderRadius: 12,
    border: "1px solid rgba(96,165,250,0.38)",
    background: "rgba(96,165,250,0.12)",
    color: "#93c5fd",
    fontSize: 14,
    fontWeight: 700,
    flexShrink: 0,
  },
  importEmpty: {
    minHeight: 88,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    color: "#cbd5e1",
    fontSize: 13,
    textAlign: "center",
    borderTop: "1px solid #1e2530",
  },
  sfPendingPill: {
    fontSize: 11,
    fontWeight: 700,
    color: "#fbbf24",
    background: "rgba(251,191,36,0.14)",
    borderRadius: 999,
    padding: "2px 8px",
    whiteSpace: "nowrap",
  },
  // Tappable card-row (Import's "Pending review"): title + subtitle + chevron.
  cardRowBtn: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    width: "100%",
    minHeight: 44,
    padding: "12px 16px",
    background: "rgba(22,26,32,0.7)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 14,
    textAlign: "left",
    cursor: "pointer",
    boxSizing: "border-box",
  },
  list: { display: "flex", flexDirection: "column", gap: 8 },
  txnRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    background: "#161a20",
    border: "1px solid #1e2530",
    borderRadius: 14,
    padding: "10px 12px",
    lineHeight: 1.4,
  },
  aliasRow: {
    background: "#161a20",
    border: "1px solid #1e2530",
    borderRadius: 10,
    marginBottom: 6,
    overflow: "hidden",
  },
  aliasRowHeader: {
    width: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    background: "transparent",
    border: "none",
    cursor: "pointer",
    padding: "10px 10px",
    textAlign: "left",
  },
  deleteBtn: {
    background: "transparent",
    border: "none",
    color: "#636366",
    cursor: "pointer",
    padding: 4,
    display: "grid",
    placeItems: "center",
  },
  iconMiniBtn: {
    background: "#161a20",
    border: "1px solid #2a313c",
    color: "#cbd5e1",
    cursor: "pointer",
    borderRadius: 8,
    padding: "6px 8px",
    display: "grid",
    placeItems: "center",
  },
  tabBar: {
    // Normal flex child at the bottom of the 100dvh shell, so it sits at the
    // real screen edge. Bottom padding = the home-indicator clearance, trimmed
    // a little so the icons sit low without being under the indicator.
    flexShrink: 0,
    width: "100%",
    boxSizing: "border-box",
    display: "flex",
    justifyContent: "space-evenly",
    background: "rgba(11,13,16,0.85)",
    backdropFilter: "blur(20px) saturate(180%)",
    WebkitBackdropFilter: "blur(20px) saturate(180%)",
    borderTop: "1px solid rgba(255,255,255,0.08)",
    padding: "8px 8px max(10px, env(safe-area-inset-bottom))",
    zIndex: 10,
    gap: 4,
  },
  tabBtn: {
    background: "transparent",
    border: "none",
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    flex: 1,
    padding: 0,
  },
  // Small notification dot on a TabBar icon (v1.59.0: Settings tab, new
  // SimpleFin accounts) — positioned absolute against the icon's own
  // (already `position: relative`) wrapper div, not the whole tab button, so
  // it sits next to the icon regardless of the button's actual flex width.
  tabBadgeDot: {
    position: "absolute",
    top: -1,
    right: 2,
    width: 8,
    height: 8,
    borderRadius: "50%",
    background: "#f87171",
    border: "1.5px solid #0b0d10",
  },
  input: {
    width: "100%",
    boxSizing: "border-box",
    background: "rgba(15,18,22,0.92)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 12,
    padding: "12px 14px",
    color: "#e5e7eb",
    fontSize: 15,
    outline: "none",
    boxShadow: "inset 0 1px 2px rgba(0,0,0,0.2)",
  },
  select: {
    flex: 1,
    background: "rgba(15,18,22,0.92)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 12,
    padding: "10px 12px",
    color: "#e5e7eb",
    fontSize: 14,
    boxShadow: "inset 0 1px 2px rgba(0,0,0,0.2)",
  },
  // iOS-style wheel picker column (SinglePeriodFilter, mobile/iOS only). Scroll-snap
  // keeps the centered row aligned; rows fade/shrink with distance from center.
  wheelCol: {
    flex: 1,
    height: WHEEL_VISIBLE * WHEEL_ITEM_H,
    overflowY: "scroll",
    scrollSnapType: "y mandatory",
    scrollbarWidth: "none",
    WebkitOverflowScrolling: "touch",
  },
  wheelItem: (dist) => ({
    height: WHEEL_ITEM_H,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    scrollSnapAlign: "center",
    fontSize: dist === 0 ? 16 : 13,
    fontWeight: dist === 0 ? 700 : 400,
    color: dist === 0 ? "#f4f6f8" : dist === 1 ? "#8b94a3" : "#4b5563",
    cursor: "pointer",
    userSelect: "none",
  }),
  // Description rule card (Settings → Description rules). Default state uses the
  // muted surface/border; `overrideRuleCard` swaps to an amber accent while the
  // rule has the special "Allow removing from Transfer" power turned on.
  descRuleCard: {
    display: "flex", flexDirection: "column", gap: 6, borderRadius: 10,
    padding: "8px 10px", background: "#161a20", border: "1px solid #1e2530",
  },
  overrideRuleCard: {
    display: "flex", flexDirection: "column", gap: 6, borderRadius: 10,
    padding: "8px 10px", background: "#1a1500", border: "1px solid #b45309",
  },
  overrideCheckboxRow: {
    display: "flex", alignItems: "center", gap: 6,
    fontSize: 12, color: "#8b94a3", cursor: "pointer",
  },
  overrideNote: {
    fontSize: 11, color: "#fbbf24", lineHeight: 1.4,
  },
  overrideError: {
    fontSize: 11, color: "#f87171", lineHeight: 1.4,
  },
  // Compact category picker inside the Import preview row — same tokens as
  // `select` but sized to sit inline next to the date/account line without
  // breaking the row layout or the sticky import bar below it.
  importCatSelect: {
    minHeight:F.D3?44:undefined,
    flex: "0 1 auto",
    minWidth: 0,
    maxWidth: 130,
    background: "rgba(15,18,22,0.92)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 8,
    padding: "2px 4px",
    color: "#8b94a3",
    fontSize: 11,
    lineHeight: 1.4,
    boxShadow: "inset 0 1px 2px rgba(0,0,0,0.2)",
  },
  importStatusFilter: {
    display: "flex",
    flex: "0 0 auto",
    width: 180,
    padding: 3,
    border: "1px solid #1e2530",
    borderRadius: 10,
    background: "#12161c",
  },
  importStatusFilterBtn: (active) => ({
    flex: 1,
    minHeight: F.D3?44:30,
    padding: "4px 10px",
    border: "none",
    borderRadius: 7,
    background: active ? "#2563b9" : "transparent",
    color: active ? "#f8fafc" : "#8b94a3",
    fontSize: 12,
    fontWeight: active ? 700 : 500,
    cursor: "pointer",
  }),
  // Certain duplicates use the app's blue token instead of a warning color;
  // they are informational because they already start unchecked.
  importDupWrap: () => ({
    background: "transparent",
    border: "1px solid rgba(96,165,250,0.38)",
    borderRadius: 14,
    overflow: "hidden",
    // `overflow: hidden` replaces this flex item's automatic minimum size
    // (min-height: auto) with 0, which lets the default flex-shrink collapse
    // it to a bare border inside the preview's height-capped flex column
    // (S.list + maxHeight). Plain rows keep min-height:auto and never showed
    // this. Pin the shrink instead of dropping overflow, which rounds the
    // corners of the inner row.
    flexShrink: 0,
  }),
  dupBadge: () => ({
    marginLeft: 6,
    fontSize: 10,
    fontWeight: 700,
    color: "#60a5fa",
    background: "rgba(96,165,250,0.1)",
    border: "1px solid rgba(96,165,250,0.38)",
    borderRadius: 6,
    padding: "1px 5px",
    verticalAlign: "1px",
  }),
  importDupReasons: {
    fontSize: 11,
    color: "#8b94a3",
    padding: "0 12px 8px 38px",
    lineHeight: 1.4,
    overflowWrap: "anywhere",
  },
  primaryBtn: {
    width: "100%",
    background: "linear-gradient(135deg, rgba(255,255,255,0.25), rgba(255,255,255,0) 60%), linear-gradient(135deg, #0A84FF 0%, #0055cc 100%)",
    border: "none",
    borderRadius: 12,
    padding: "13px 16px",
    color: "#fff",
    fontSize: 15,
    fontWeight: 600,
    cursor: "pointer",
    boxShadow: "0 2px 8px rgba(10,132,255,0.3), inset 0 1px 1px rgba(255,255,255,0.2)",
  },
  secondaryBtn: {
    width: "100%",
    background: "transparent",
    border: "1px solid rgba(255,255,255,0.14)",
    borderRadius: 12,
    padding: "13px 16px",
    color: "#cbd5e1",
    fontSize: 15,
    fontWeight: 600,
    cursor: "pointer",
  },
  linkBtn: {
    minHeight:F.D3?44:undefined,
    background: "transparent",
    border: "none",
    color: "#0A84FF",
    fontSize: 12,
    cursor: "pointer",
    padding: 0,
  },
  // Keeps the "Import N transactions" CTA reachable without scrolling past
  // the preview list — sticks to the bottom of <main> (the only scroll
  // parent) with a soft gradient so it doesn't clip abruptly over content.
  importActionsBar: {
    position: "sticky",
    bottom: 0,
    marginTop: -4,
    paddingTop: 16,
    paddingBottom: 2,
    background: "linear-gradient(to bottom, rgba(11,13,16,0) 0%, #0b0d10 55%)",
  },
  searchWrap: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    background: "rgba(15,18,22,0.92)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 10,
    padding: "0 10px",
    boxShadow: "inset 0 1px 2px rgba(0,0,0,0.2)",
  },
  searchInput: {
    flex: 1,
    background: "transparent",
    border: "none",
    outline: "none",
    color: "#e5e7eb",
    fontSize: 15,
    padding: "12px 0",
  },
  modalOverlay: {
    position: "fixed",
    inset: 0,
    zIndex: 50,
    background: "rgba(0,0,0,0.6)",
    backdropFilter: "blur(4px)",
    WebkitBackdropFilter: "blur(4px)",
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "center",
    // Always keep clear of the Dynamic Island / status bar at the top and the
    // home indicator at the bottom, so a tall sheet never slides under them.
    padding: "calc(env(safe-area-inset-top) + 12px) 12px max(12px, env(safe-area-inset-bottom))",
  },
  modalCard: {
    width: "100%",
    maxWidth: 536,
    // Explicit cap (not 100% — WebKit resolves a flex item's % max-height
    // inconsistently): viewport minus both safe-area insets and a margin, so a
    // bottom-aligned sheet can never overflow upward under the Dynamic Island,
    // however far its sections expand.
    maxHeight: "calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 28px)",
    overflowY: "auto",
    background: "rgba(22,26,32,0.82)",
    backdropFilter: "blur(20px) saturate(180%)",
    WebkitBackdropFilter: "blur(20px) saturate(180%)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 20,
    padding: 16,
    boxShadow: "0 16px 48px rgba(0,0,0,0.5)",
  },
  loginCard: {
    background: "rgba(22,26,32,0.82)",
    backdropFilter: "blur(20px) saturate(180%)",
    WebkitBackdropFilter: "blur(20px) saturate(180%)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 20,
    padding: 24,
    margin: 16,
    boxShadow: "0 16px 48px rgba(0,0,0,0.5)",
  },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: 12,
  },
  th: TH_BASE,
  // Sticky variant of `th` for the desktop Transactions table and the
  // Import preview table (both scroll inside <main>, the app's only
  // scrolling element). `background` must be OPAQUE — `S.card`'s
  // semi-transparent surface would let table rows show through while
  // scrolling underneath the stuck header. `top: 0` is enough here (unlike
  // the Trends sticky bar, which needed a negative-offset trick to cancel
  // <main>'s padding-top and sit flush against the app header above it —
  // these table headers are fine sitting at the normal padded position).
  // Spreads TH_BASE so it keeps the same padding/color/border as a plain
  // `th` — only adds the sticky positioning + opaque background on top.
  stickyTh: {
    ...TH_BASE,
    position: "sticky",
    top: 0,
    zIndex: 2,
    background: "rgba(11,13,16,0.92)",
    backdropFilter: "blur(20px) saturate(180%)",
    WebkitBackdropFilter: "blur(20px) saturate(180%)",
  },
  td: {
    padding: "9px 12px",
    color: "#8b94a3",
    borderBottom: "1px solid #1a1d23",
    whiteSpace: "nowrap",
  },
  offlineBanner: {
    background: "#7c3a00",
    color: "#ffd580",
    padding: "8px 16px",
    textAlign: "center",
    fontSize: 13,
    fontWeight: 500,
  },
  // Bulk-select feature
  exportBtn: (disabled, active) => ({
    background: active ? "#1e3a5f" : "#1e2328",
    border: active ? "1px solid #3b82f6" : "1px solid #3a3f4a",
    color: active ? "#93c5fd" : "#e0e6f0",
    borderRadius: 6,
    padding: "6px 14px",
    cursor: disabled ? "not-allowed" : "pointer",
    fontSize: 13,
    opacity: disabled ? 0.4 : 1,
    fontWeight: active ? 600 : 400,
  }),
  deleteSelectedBtn: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    background: "#3b0d0d",
    border: "1px solid #7f1d1d",
    color: "#fca5a5",
    borderRadius: 8,
    padding: "8px 14px",
    cursor: "pointer",
    fontSize: 13,
    fontWeight: 600,
    alignSelf: "flex-start",
  },
  // Icon-only bulk-bar buttons (Apply / Delete) — must stay tap-friendly while
  // never shrinking or wrapping in the single-line nowrap bulk bar.
  iconBtn: (disabled) => ({
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    background: "#1e2328",
    border: "1px solid #3a3f4a",
    color: "#e0e6f0",
    borderRadius: 8,
    padding: "9px 11px",
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.4 : 1,
  }),
  deleteIconBtn: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    background: "#3b0d0d",
    border: "1px solid #7f1d1d",
    color: "#fca5a5",
    borderRadius: 8,
    padding: "9px 11px",
    cursor: "pointer",
  },
  checkbox: {
    width: 16,
    height: 16,
    accentColor: "#3b82f6",
    cursor: "pointer",
    flexShrink: 0,
  },
  checkboxLg: {
    width: 20,
    height: 20,
    accentColor: "#3b82f6",
    cursor: "pointer",
    flexShrink: 0,
  },
  // Audit / table view
  filterBar: {
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
    alignItems: "center",
  },
  // Transactions tab (mobile) — one-line text summary, removable filter
  // chips, collapsible filter panel and the dense grouped row list.
  txnSummaryRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    minWidth: 0,
    fontSize: 12,
    color: "#8b94a3",
    padding: "0 2px",
  },
  txnChipsRow: {
    display: "flex",
    gap: 6,
    flexWrap: "nowrap",
    overflowX: "auto",
    scrollbarWidth: "none",
    WebkitOverflowScrolling: "touch",
    paddingBottom: 2,
  },
  txnActiveChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    flexShrink: 0,
    maxWidth: 190,
    background: "rgba(30,58,95,0.75)",
    border: "1px solid #3b82f6",
    color: "#93c5fd",
    borderRadius: 999,
    padding: "5px 11px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
  },
  txnLearnedChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    flexShrink: 0,
    background: "rgba(251,191,36,0.08)",
    border: "1px solid rgba(251,191,36,0.5)",
    color: "#fbbf24",
    borderRadius: 999,
    padding: "5px 11px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
  },
  txnFilterPanel: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    padding: 10,
    background: "rgba(22,26,32,0.7)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 14,
  },
  filterToggleBtn: (active) => ({
    width: 44,
    height: 44,
    borderRadius: 12,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: active ? "rgba(30,58,95,0.75)" : "rgba(15,18,22,0.92)",
    border: active ? "1px solid #3b82f6" : "1px solid rgba(255,255,255,0.08)",
    color: active ? "#93c5fd" : "#8b94a3",
    cursor: "pointer",
    flexShrink: 0,
  }),
  filterCountBadge: {
    position: "absolute",
    top: -6,
    right: -6,
    minWidth: 18,
    height: 18,
    borderRadius: 999,
    background: "#0A84FF",
    color: "#fff",
    fontSize: 11,
    fontWeight: 700,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "0 5px",
    pointerEvents: "none",
  },
  // One container per date group; rows are separated by a hairline instead
  // of each being its own card (density — see v1.75.0 redesign).
  txnGroupCard: {
    background: "#161a20",
    border: "1px solid #1e2530",
    borderRadius: 14,
    overflow: "hidden",
  },
  txnCompactRow: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 12px",
    position: "relative",
    cursor: "pointer",
  },
  txnCompactDesc: {
    fontSize: 14,
    color: "#e5e7eb",
    lineHeight: 1.35,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  txnCompactMeta: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
    fontSize: 11,
    color: "#8b94a3",
    whiteSpace: "nowrap",
    overflow: "hidden",
  },
  learnedPill: {
    flexShrink: 0,
    fontSize: 10,
    fontWeight: 600,
    lineHeight: 1.4,
    color: "#fbbf24",
    background: "rgba(251,191,36,0.14)",
    border: "none",
    borderRadius: 999,
    padding: "2px 7px",
    cursor: "pointer",
  },
  savedDot: {
    display: "inline-block",
    width: 7,
    height: 7,
    borderRadius: 999,
    background: "#34d399",
    boxShadow: "0 0 6px rgba(52,211,153,0.6)",
    flexShrink: 0,
  },
  swipeAction: {
    border: "none",
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: 600,
  },
  reorderBtn: {
    background: "transparent",
    border: "none",
    color: "#8b94a3",
    cursor: "pointer",
    padding: "4px 6px",
    margin: "-4px -6px",
    display: "grid",
    placeItems: "center",
  },
  iconBtnSmall: {
    background: "#161a20",
    border: "1px solid #232a33",
    color: "#8b94a3",
    cursor: "pointer",
    borderRadius: 8,
    height: 30,
    minWidth: 30,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
  },
  dateGroupHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 6,
    paddingBottom: 2,
    fontSize: 11,
    fontWeight: 600,
    color: "#8b94a3",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  bulkBar: {
    display: "flex",
    gap: 8,
    flexWrap: "nowrap",
    alignItems: "center",
    padding: "8px 10px",
    background: "rgba(16,24,38,0.7)",
    border: "1px solid rgba(96,165,250,0.35)",
    borderRadius: 14,
    backdropFilter: "blur(16px) saturate(160%)",
    WebkitBackdropFilter: "blur(16px) saturate(160%)",
  },
  cellSelect: {
    background: "rgba(15,18,22,0.92)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 8,
    padding: "5px 8px",
    color: "#e5e7eb",
    fontSize: 12,
    maxWidth: 170,
    boxShadow: "inset 0 1px 2px rgba(0,0,0,0.2)",
  },
  badge: {
    display: "inline-block",
    border: "1px solid",
    borderRadius: 999,
    padding: "1px 8px",
    fontSize: 11,
    fontWeight: 600,
  },
  thBtn: (active) => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    background: "transparent",
    border: "none",
    padding: 0,
    cursor: "pointer",
    font: "inherit",
    fontWeight: 600,
    color: active ? "#93c5fd" : "#8b94a3",
  }),
  headerPop: {
    position: "absolute",
    top: "100%",
    left: 0,
    marginTop: 6,
    minWidth: 160,
    // Popover is rendered via createPortal into document.body, escaping the
    // .app tree that sets the app-wide font — restate it explicitly so
    // buttons/inputs inside don't fall back to the browser default font.
    fontFamily: FONT_STACK,
    maxHeight: 280,
    overflowY: "auto",
    overflowX: "hidden",
    boxSizing: "border-box",
    background: "rgba(22,26,32,0.82)",
    backdropFilter: "blur(20px) saturate(180%)",
    WebkitBackdropFilter: "blur(20px) saturate(180%)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 10,
    padding: 4,
    zIndex: 40,
    boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
  },
  popItem: (active) => ({
    display: "block",
    width: "100%",
    textAlign: "left",
    background: active ? "#1e3a5f" : "transparent",
    border: "none",
    borderRadius: 7,
    padding: "7px 10px",
    color: active ? "#93c5fd" : "#cbd5e1",
    fontSize: 13,
    fontWeight: active ? 600 : 400,
    cursor: "pointer",
    whiteSpace: "nowrap",
  }),
  popHead: {
    fontSize: 11,
    fontWeight: 600,
    color: "#8b94a3",
    padding: "2px 10px 4px",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  loadMoreHint: {
    textAlign: "center",
    fontSize: 11,
    color: "#4b5563",
    padding: "8px 0 4px",
  },
  chipBtn: (active) => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    background: active ? "rgba(30,58,95,0.75)" : "rgba(30,35,40,0.7)",
    border: active ? "1px solid #3b82f6" : "1px solid #3a3f4a",
    color: active ? "#93c5fd" : "#cbd5e1",
    borderRadius: 999,
    padding: "7px 14px",
    fontSize: 13,
    fontWeight: active ? 600 : 400,
    cursor: "pointer",
  }),
  // Native <select> styled to look like chipBtn (desktop SingleCategoryFilter).
  // appearance: "none" hides the browser's default arrow; chipSelectArrow draws ours.
  chipSelect: (active) => ({
    appearance: "none",
    WebkitAppearance: "none",
    MozAppearance: "none",
    display: "inline-flex",
    alignItems: "center",
    background: active ? "rgba(30,58,95,0.75)" : "rgba(30,35,40,0.7)",
    border: active ? "1px solid #3b82f6" : "1px solid #3a3f4a",
    color: active ? "#93c5fd" : "#cbd5e1",
    borderRadius: 999,
    padding: "7px 26px 7px 14px",
    fontSize: 13,
    fontWeight: active ? 600 : 400,
    cursor: "pointer",
    fontFamily: "inherit",
    colorScheme: "dark",
  }),
  chipSelectArrow: {
    position: "absolute",
    right: 10,
    top: "50%",
    transform: "translateY(-50%)",
    fontSize: 9,
    opacity: 0.7,
    pointerEvents: "none",
  },
  // Toggle pill used in MonthlyBarCard (Income / Expense selector)
  togglePill: (active) => ({
    minHeight:F.D3?44:undefined,
    background: active ? "rgba(10,132,255,0.75)" : "transparent",
    border: active ? "1px solid #0A84FF" : "1px solid #3a3f4a",
    color: active ? "#fff" : "#8b94a3",
    borderRadius: 999,
    padding: "4px 12px",
    fontSize: 12,
    fontWeight: active ? 600 : 400,
    cursor: "pointer",
    transition: "background 0.15s, color 0.15s",
  }),
  // Generic segmented control, same visual pattern as the Analyze
  // granularity picker (GRANULARITIES). Container + per-button style;
  // callers can spread extra overrides (e.g. bigger padding) on top of
  // segmentedBtn's return value.
  segmented: {
    display: "flex",
    gap: 2,
    background: "rgba(15,18,22,0.92)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 10,
    padding: 3,
    boxShadow: "inset 0 1px 2px rgba(0,0,0,0.2)",
  },
  segmentedBtn: (active) => ({
    minHeight:F.D3?44:undefined,
    background: active ? "rgba(10,132,255,0.75)" : "transparent",
    border: "none",
    color: active ? "#fff" : "#8b94a3",
    borderRadius: 7,
    padding: "5px 11px",
    fontSize: 12,
    fontWeight: active ? 700 : 400,
    cursor: "pointer",
    transition: "background 0.15s, color 0.15s",
  }),
  // Year-range drag slider (Charts / Trends), replaces from/to <select>s.
  yearRangeTrack: {
    position: "relative",
    height: 4,
    borderRadius: 999,
    background: "rgba(255,255,255,0.08)",
  },
  yearRangeWrap: {
    position: "relative",
    margin: "18px auto 8px",
    maxWidth: 260,
    flex: "1 1 200px",
    paddingLeft: 12,
    paddingRight: 12,
    boxSizing: "border-box",
  },
  yearRangeFill: {
    position: "absolute",
    top: 0,
    bottom: 0,
    borderRadius: 999,
    background: "rgba(10,132,255,0.75)",
  },
  yearRangeHandle: {
    position: "absolute",
    top: "50%",
    width: 20,
    height: 20,
    borderRadius: "50%",
    background:
      "linear-gradient(135deg, rgba(255,255,255,0.35), rgba(255,255,255,0) 50%), rgba(10,132,255,0.85)",
    border: "1px solid rgba(255,255,255,0.5)",
    backdropFilter: "blur(6px) saturate(160%)",
    WebkitBackdropFilter: "blur(6px) saturate(160%)",
    transform: "translate(-50%, -50%)",
    cursor: "grab",
    touchAction: "none",
    boxShadow: "0 2px 6px rgba(0,0,0,0.4), inset 0 1px 1px rgba(255,255,255,0.35)",
  },
  yearRangeLabel: {
    position: "absolute",
    top: -18,
    fontSize: 11,
    fontWeight: 700,
    color: "#93c5fd",
    whiteSpace: "nowrap",
  },
};
