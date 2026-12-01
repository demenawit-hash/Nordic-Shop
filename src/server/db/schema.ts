import { relations } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/* -------------------------------------------------------------------------- */
/* Customers                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * A profile is created for every anonymous browser session (cookie based).
 * Email/phone are only filled in when the customer gives them.
 */
export const profiles = pgTable(
  "profiles",
  {
    id: id(),
    email: text("email"),
    phone: text("phone"),
    name: text("name"),
    firstUtm: jsonb("first_utm").$type<Record<string, string>>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("profiles_email_idx").on(t.email)],
).enableRLS();

export const pets = pgTable(
  "pets",
  {
    id: id(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    name: text("name"),
    species: text("species").$type<"dog" | "cat" | "other" | "unknown">().notNull().default("unknown"),
    uploadKey: text("upload_key").notNull(),
    imageKey: text("image_key"),
    width: integer("width"),
    height: integer("height"),
    /** pending | passed | failed */
    validationStatus: text("validation_status").$type<"pending" | "passed" | "failed">().notNull().default("pending"),
    validation: jsonb("validation").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("pets_profile_idx").on(t.profileId)],
).enableRLS();

/* -------------------------------------------------------------------------- */
/* Characters                                                                 */
/* -------------------------------------------------------------------------- */

export const characters = pgTable("characters", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  tagline: text("tagline").notNull(),
  /** Used to group/describe the character; purely presentational. */
  presentation: text("presentation").$type<"feminine" | "masculine" | "neutral">().notNull().default("neutral"),
  /** Public static image for the picker card (e.g. /characters/royal-king.webp). */
  cardImage: text("card_image"),
  accentColor: text("accent_color").notNull().default("#7c5c3b"),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

/**
 * Versioned generation recipe. Never edit a recipe that has been used;
 * insert a new version and flip `active`.
 */
export const characterRecipes = pgTable(
  "character_recipes",
  {
    id: id(),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id),
    version: integer("version").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    promptTemplate: text("prompt_template").notNull(),
    aspectRatio: text("aspect_ratio").notNull().default("2:3"),
    params: jsonb("params").$type<Record<string, unknown>>().notNull().default({}),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("recipe_character_version_uq").on(t.characterId, t.version)],
).enableRLS();

/* -------------------------------------------------------------------------- */
/* Artwork & generation                                                       */
/* -------------------------------------------------------------------------- */

export const ARTWORK_STATUSES = [
  "queued",
  "generating",
  "evaluating",
  "finalizing",
  "ready",
  "needs_review",
  "failed",
] as const;
export type ArtworkStatus = (typeof ARTWORK_STATUSES)[number];

export const artworks = pgTable(
  "artworks",
  {
    id: id(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    petId: uuid("pet_id")
      .notNull()
      .references(() => pets.id, { onDelete: "cascade" }),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => characterRecipes.id),
    status: text("status").$type<ArtworkStatus>().notNull().default("queued"),
    /** The output the customer sees and buys. Set when finalized. */
    selectedOutputId: uuid("selected_output_id"),
    /** Unguessable token so the customer can reopen the artwork from email / another device. */
    shareToken: text("share_token").notNull().unique(),
    jobRunId: text("job_run_id"),
    failureReason: text("failure_reason"),
    notifyEmail: text("notify_email"),
    readyEmailSentAt: timestamp("ready_email_sent_at", { withTimezone: true }),
    /**
     * 1-based position among this guest's successful generations. Assigned
     * once, when the artwork first produces an image (ready / needs_review);
     * failed artworks never get one and so never use up a free generation.
     */
    generationNumber: integer("generation_number"),
    /** Client-supplied idempotency key so a retried "Generate" request never creates a second artwork. */
    clientRequestId: text("client_request_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    index("artworks_profile_idx").on(t.profileId),
    index("artworks_status_idx").on(t.status, t.updatedAt),
    uniqueIndex("artworks_profile_request_uq").on(t.profileId, t.clientRequestId),
    uniqueIndex("artworks_profile_generation_number_uq").on(t.profileId, t.generationNumber),
  ],
).enableRLS();

export const generations = pgTable(
  "generations",
  {
    id: id(),
    artworkId: uuid("artwork_id")
      .notNull()
      .references(() => artworks.id, { onDelete: "cascade" }),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => characterRecipes.id),
    attempt: integer("attempt").notNull(),
    /** pending | submitted | succeeded | failed */
    status: text("status").$type<"pending" | "submitted" | "succeeded" | "failed">().notNull().default("pending"),
    trigger: text("trigger").$type<"auto" | "auto_retry" | "admin" | "customer">().notNull().default("auto"),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    recipeVersion: integer("recipe_version").notNull(),
    providerJobId: text("provider_job_id"),
    seed: integer("seed"),
    prompt: text("prompt"),
    costCents: doublePrecision("cost_cents").notNull().default(0),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    durationMs: integer("duration_ms"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("generation_artwork_attempt_uq").on(t.artworkId, t.attempt)],
).enableRLS();

export type Evaluation = {
  passed: boolean;
  identity_score: number;
  character_score: number;
  technical_score: number;
  issues: string[];
  evaluator: string;
};

export const generationOutputs = pgTable(
  "generation_outputs",
  {
    id: id(),
    generationId: uuid("generation_id")
      .notNull()
      .unique()
      .references(() => generations.id, { onDelete: "cascade" }),
    artworkId: uuid("artwork_id")
      .notNull()
      .references(() => artworks.id, { onDelete: "cascade" }),
    rawKey: text("raw_key").notNull(),
    rawWidth: integer("raw_width").notNull(),
    rawHeight: integer("raw_height").notNull(),
    evaluation: jsonb("evaluation").$type<Evaluation>(),
    passed: boolean("passed"),
    upscaledKey: text("upscaled_key"),
    upscaledWidth: integer("upscaled_width"),
    upscaledHeight: integer("upscaled_height"),
    printKey: text("print_key"),
    printWidth: integer("print_width"),
    printHeight: integer("print_height"),
    printDpi: integer("print_dpi"),
    printSha256: text("print_sha256"),
    previewKey: text("preview_key"),
    thumbKey: text("thumb_key"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("outputs_artwork_idx").on(t.artworkId)],
).enableRLS();

/* -------------------------------------------------------------------------- */
/* Catalog                                                                    */
/* -------------------------------------------------------------------------- */

export type PrintSpec = { widthMm: number; heightMm: number; dpi: number; marginMm: number; background: string };

export const products = pgTable("products", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

export const productVariants = pgTable("product_variants", {
  id: id(),
  productId: uuid("product_id")
    .notNull()
    .references(() => products.id),
  sku: text("sku").notNull().unique(),
  name: text("name").notNull(),
  priceCents: integer("price_cents").notNull(),
  currency: text("currency").notNull().default("EUR"),
  /** Estimated printing + packaging cost, used for contribution margin. */
  unitCostCents: integer("unit_cost_cents").notNull().default(0),
  printSpec: jsonb("print_spec").$type<PrintSpec>().notNull(),
  active: boolean("active").notNull().default(true),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

export const deliveryMethods = pgTable("delivery_methods", {
  id: id(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  feeCents: integer("fee_cents").notNull().default(0),
  /** Our estimated cost (fuel/time/postage) for margin tracking. */
  costCents: integer("cost_cents").notNull().default(0),
  requiresAddress: boolean("requires_address").notNull().default(true),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

/**
 * Percentage discount codes created in the admin panel. `code` is stored
 * upper-case; orders keep their own copy of the code and the discount, so a
 * code can be deactivated without touching past orders.
 */
export const promoCodes = pgTable("promo_codes", {
  id: id(),
  code: text("code").notNull().unique(),
  percentOff: integer("percent_off").notNull(),
  active: boolean("active").notNull().default(true),
  /** Paid orders allowed with this code; null = unlimited. */
  maxRedemptions: integer("max_redemptions"),
  /** Paid orders that used this code. */
  redemptionCount: integer("redemption_count").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  note: text("note"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

/* -------------------------------------------------------------------------- */
/* Affiliates                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * A business that refers customers with its own link (/?ref=<code>). The code
 * is a readable slug plus a random suffix, so links can't be guessed from a
 * business name. It never changes once the link has been shared.
 */
export const affiliatePartners = pgTable("affiliate_partners", {
  id: id(),
  code: text("code").notNull().unique(),
  businessName: text("business_name").notNull(),
  contactName: text("contact_name"),
  email: text("email"),
  phone: text("phone"),
  location: text("location"),
  /** Commission in basis points of the order's print revenue (2000 = 20%). */
  commissionBps: integer("commission_bps").notNull(),
  active: boolean("active").notNull().default(true),
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

/** One visit through a partner's link (no IP or browser details are kept). */
export const affiliateClicks = pgTable(
  "affiliate_clicks",
  {
    id: id(),
    partnerId: uuid("partner_id")
      .notNull()
      .references(() => affiliatePartners.id),
    landingPath: text("landing_path"),
    createdAt: createdAt(),
  },
  (t) => [index("affiliate_clicks_partner_idx").on(t.partnerId, t.createdAt)],
).enableRLS();

/** A manual payment to a partner, covering one or more commissions. */
export const affiliatePayouts = pgTable(
  "affiliate_payouts",
  {
    id: id(),
    partnerId: uuid("partner_id")
      .notNull()
      .references(() => affiliatePartners.id),
    amountCents: integer("amount_cents").notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull(),
    note: text("note"),
    recordedBy: text("recorded_by").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("affiliate_payouts_partner_idx").on(t.partnerId, t.paidAt)],
).enableRLS();

export const COMMISSION_STATUSES = ["pending", "approved", "paid", "reversed"] as const;
export type CommissionStatus = (typeof COMMISSION_STATUSES)[number];

/**
 * The commission for one paid order. Rate, base and amount are a snapshot
 * taken when the order was placed, so later rate changes never alter it.
 * One row per order (unique), so repeated payment events can't duplicate it.
 */
export const affiliateCommissions = pgTable(
  "affiliate_commissions",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .unique()
      .references(() => orders.id),
    partnerId: uuid("partner_id")
      .notNull()
      .references(() => affiliatePartners.id),
    partnerName: text("partner_name").notNull(),
    orderNumber: integer("order_number").notNull(),
    orderTotalCents: integer("order_total_cents").notNull(),
    /** What the commission is calculated on: the print revenue, i.e. the total without delivery. */
    baseCents: integer("base_cents").notNull(),
    commissionBps: integer("commission_bps").notNull(),
    commissionCents: integer("commission_cents").notNull(),
    currency: text("currency").notNull(),
    status: text("status").$type<CommissionStatus>().notNull().default("pending"),
    orderDate: timestamp("order_date", { withTimezone: true }).notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    payoutId: uuid("payout_id").references(() => affiliatePayouts.id),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reversalReason: text("reversal_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("affiliate_commissions_partner_idx").on(t.partnerId, t.status), index("affiliate_commissions_payout_idx").on(t.payoutId)],
).enableRLS();

/* -------------------------------------------------------------------------- */
/* Orders                                                                     */
/* -------------------------------------------------------------------------- */

/* -------------------------------------------------------------------------- */
/* Gift cards                                                                 */
/* -------------------------------------------------------------------------- */

export const GIFT_CARD_STATUSES = ["pending_payment", "active", "reserved", "redeemed", "cancelled"] as const;
/** pending_payment → active (paid, unused) → reserved (held by an unpaid order) → redeemed (used). */
export type GiftCardStatus = (typeof GIFT_CARD_STATUSES)[number];
export type GiftCardDelivery = "recipient_email" | "buyer_pdf";

/**
 * A prepaid print of one size. The code is generated only once the card is
 * paid. `orderId` is the order holding (reserved) or using (redeemed) it.
 */
export const giftCards = pgTable(
  "gift_cards",
  {
    id: id(),
    code: text("code").unique(),
    status: text("status").$type<GiftCardStatus>().notNull().default("pending_payment"),
    /** The print size the card pays for, and what the buyer paid for it. */
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id),
    variantSku: text("variant_sku").notNull(),
    priceCents: integer("price_cents").notNull(),
    currency: text("currency").notNull().default("EUR"),
    buyerName: text("buyer_name").notNull(),
    buyerEmail: text("buyer_email").notNull(),
    recipientName: text("recipient_name").notNull(),
    /** Only for delivery straight to the recipient. */
    recipientEmail: text("recipient_email"),
    message: text("message"),
    delivery: text("delivery").$type<GiftCardDelivery>().notNull(),
    /** Day (YYYY-MM-DD, Finnish time) the card is emailed to the recipient. */
    sendOn: text("send_on"),
    locale: text("locale").notNull().default("fi"),
    paymentProvider: text("payment_provider").notNull(),
    checkoutSessionId: text("checkout_session_id").unique(),
    paymentIntentId: text("payment_intent_id"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /** When the card itself was emailed (to the recipient or, as a PDF, to the buyer). */
    sentAt: timestamp("sent_at", { withTimezone: true }),
    /** Buyer's receipt for a card that goes to the recipient. */
    receiptSentAt: timestamp("receipt_sent_at", { withTimezone: true }),
    orderId: uuid("order_id"),
    reservedAt: timestamp("reserved_at", { withTimezone: true }),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("gift_cards_status_send_idx").on(t.status, t.sendOn), index("gift_cards_order_idx").on(t.orderId)],
).enableRLS();

export const ORDER_STATUSES = [
  "pending_payment",
  "paid",
  "approved",
  "printing",
  "ready",
  "delivered",
  "on_hold",
  "cancelled",
  "refunded",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type DeliveryAddress = { line1: string; line2?: string; postalCode: string; city: string; country: string; notes?: string };
export type OrderFeedback = {
  wasGift?: boolean;
  liked?: "loved" | "liked" | "neutral" | "disliked";
  wouldBuyAgain?: boolean;
  source?: string;
  notes?: string;
};

export const orders = pgTable(
  "orders",
  {
    id: id(),
    orderNumber: serial("order_number").notNull().unique(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id),
    status: text("status").$type<OrderStatus>().notNull().default("pending_payment"),
    paymentStatus: text("payment_status").$type<"unpaid" | "paid" | "failed" | "refunded">().notNull().default("unpaid"),
    currency: text("currency").notNull().default("EUR"),
    subtotalCents: integer("subtotal_cents").notNull(),
    /** Promo discount taken off the subtotal; totalCents is already net of it. */
    discountCents: integer("discount_cents").notNull().default(0),
    promoCode: text("promo_code"),
    deliveryFeeCents: integer("delivery_fee_cents").notNull(),
    totalCents: integer("total_cents").notNull(),
    deliveryMethodCode: text("delivery_method_code").notNull(),
    deliveryAddress: jsonb("delivery_address").$type<DeliveryAddress | null>(),
    customerName: text("customer_name").notNull(),
    customerEmail: text("customer_email").notNull(),
    customerPhone: text("customer_phone").notNull(),
    /** Site language the customer ordered in; customer emails use it. */
    locale: text("locale").notNull().default("fi"),
    paymentProvider: text("payment_provider").notNull(),
    checkoutSessionId: text("checkout_session_id").unique(),
    paymentIntentId: text("payment_intent_id"),
    utm: jsonb("utm").$type<Record<string, string>>(),
    /** Referring partner (validated server-side from the signed referral cookie) and its rate when the order was placed. */
    affiliatePartnerId: uuid("affiliate_partner_id").references(() => affiliatePartners.id),
    affiliateClickId: uuid("affiliate_click_id").references(() => affiliateClicks.id),
    affiliateCommissionBps: integer("affiliate_commission_bps"),
    /** Gift card paying for (part of) the print, and how much of the subtotal it covered. */
    giftCardId: uuid("gift_card_id").references(() => giftCards.id),
    giftCardCreditCents: integer("gift_card_credit_cents").notNull().default(0),
    /** Gift options chosen at checkout; shown to the packer in the admin. */
    isGift: boolean("is_gift").notNull().default(false),
    giftWrap: boolean("gift_wrap").notNull().default(false),
    giftWrapCents: integer("gift_wrap_cents").notNull().default(0),
    giftMessage: text("gift_message"),
    hidePrices: boolean("hide_prices").notNull().default(false),
    // Cost snapshot for contribution margin (cents). Ad cost is entered manually.
    aiCostCents: doublePrecision("ai_cost_cents").notNull().default(0),
    productCostCents: integer("product_cost_cents").notNull().default(0),
    deliveryCostCents: integer("delivery_cost_cents").notNull().default(0),
    paymentFeeCents: integer("payment_fee_cents"),
    adCostCents: integer("ad_cost_cents"),
    adminNotes: text("admin_notes"),
    feedback: jsonb("feedback").$type<OrderFeedback>(),
    confirmationEmailSentAt: timestamp("confirmation_email_sent_at", { withTimezone: true }),
    readyEmailSentAt: timestamp("ready_email_sent_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  },
  (t) => [index("orders_status_idx").on(t.status, t.createdAt), index("orders_profile_idx").on(t.profileId), index("orders_affiliate_idx").on(t.affiliatePartnerId)],
).enableRLS();

/**
 * Pins the exact image that was paid for. The print key + sha256 are a
 * snapshot taken at payment time; later regenerations never change them
 * unless an admin explicitly re-pins.
 */
export const orderItems = pgTable(
  "order_items",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id),
    artworkId: uuid("artwork_id")
      .notNull()
      .references(() => artworks.id),
    generationOutputId: uuid("generation_output_id")
      .notNull()
      .references(() => generationOutputs.id),
    quantity: integer("quantity").notNull().default(1),
    unitPriceCents: integer("unit_price_cents").notNull(),
    productName: text("product_name").notNull(),
    printKey: text("print_key").notNull(),
    printSha256: text("print_sha256").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("order_items_order_idx").on(t.orderId)],
).enableRLS();

export const SHIPMENT_STATUSES = ["pending", "ready", "out_for_delivery", "delivered"] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

export const shipments = pgTable("shipments", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .unique()
    .references(() => orders.id, { onDelete: "cascade" }),
  method: text("method").notNull(),
  status: text("status").$type<ShipmentStatus>().notNull().default("pending"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
}).enableRLS();

/** Append-only order timeline (status changes, admin actions). */
export const orderEvents = pgTable(
  "order_events",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    actor: text("actor").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index("order_events_order_idx").on(t.orderId, t.createdAt)],
).enableRLS();

/* -------------------------------------------------------------------------- */
/* Infrastructure                                                             */
/* -------------------------------------------------------------------------- */

/** Webhook idempotency. A row exists only once its business transaction committed. */
export const processedEvents = pgTable(
  "processed_events",
  {
    id: id(),
    provider: text("provider").notNull(),
    eventId: text("event_id").notNull(),
    eventType: text("event_type").notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("processed_events_provider_event_uq").on(t.provider, t.eventId)],
).enableRLS();

/** Fixed-window rate limiting in Postgres (no Redis needed at V1 scale). */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull().default(0),
}).enableRLS();

/* -------------------------------------------------------------------------- */
/* Relations                                                                  */
/* -------------------------------------------------------------------------- */

export const profilesRelations = relations(profiles, ({ many }) => ({ pets: many(pets), artworks: many(artworks), orders: many(orders) }));
export const petsRelations = relations(pets, ({ one, many }) => ({
  profile: one(profiles, { fields: [pets.profileId], references: [profiles.id] }),
  artworks: many(artworks),
}));
export const charactersRelations = relations(characters, ({ many }) => ({ recipes: many(characterRecipes) }));
export const recipesRelations = relations(characterRecipes, ({ one }) => ({
  character: one(characters, { fields: [characterRecipes.characterId], references: [characters.id] }),
}));
export const artworksRelations = relations(artworks, ({ one, many }) => ({
  profile: one(profiles, { fields: [artworks.profileId], references: [profiles.id] }),
  pet: one(pets, { fields: [artworks.petId], references: [pets.id] }),
  character: one(characters, { fields: [artworks.characterId], references: [characters.id] }),
  recipe: one(characterRecipes, { fields: [artworks.recipeId], references: [characterRecipes.id] }),
  generations: many(generations),
  outputs: many(generationOutputs),
}));
export const generationsRelations = relations(generations, ({ one }) => ({
  artwork: one(artworks, { fields: [generations.artworkId], references: [artworks.id] }),
  output: one(generationOutputs, { fields: [generations.id], references: [generationOutputs.generationId] }),
}));
export const outputsRelations = relations(generationOutputs, ({ one }) => ({
  generation: one(generations, { fields: [generationOutputs.generationId], references: [generations.id] }),
  artwork: one(artworks, { fields: [generationOutputs.artworkId], references: [artworks.id] }),
}));
export const productsRelations = relations(products, ({ many }) => ({ variants: many(productVariants) }));
export const variantsRelations = relations(productVariants, ({ one }) => ({
  product: one(products, { fields: [productVariants.productId], references: [products.id] }),
}));
export const affiliatePartnersRelations = relations(affiliatePartners, ({ many }) => ({ commissions: many(affiliateCommissions), payouts: many(affiliatePayouts) }));
export const affiliateCommissionsRelations = relations(affiliateCommissions, ({ one }) => ({
  partner: one(affiliatePartners, { fields: [affiliateCommissions.partnerId], references: [affiliatePartners.id] }),
  order: one(orders, { fields: [affiliateCommissions.orderId], references: [orders.id] }),
  payout: one(affiliatePayouts, { fields: [affiliateCommissions.payoutId], references: [affiliatePayouts.id] }),
}));
export const affiliatePayoutsRelations = relations(affiliatePayouts, ({ one, many }) => ({
  partner: one(affiliatePartners, { fields: [affiliatePayouts.partnerId], references: [affiliatePartners.id] }),
  commissions: many(affiliateCommissions),
}));
export const ordersRelations = relations(orders, ({ one, many }) => ({
  profile: one(profiles, { fields: [orders.profileId], references: [profiles.id] }),
  items: many(orderItems),
  shipment: one(shipments, { fields: [orders.id], references: [shipments.orderId] }),
  events: many(orderEvents),
  affiliatePartner: one(affiliatePartners, { fields: [orders.affiliatePartnerId], references: [affiliatePartners.id] }),
  commission: one(affiliateCommissions, { fields: [orders.id], references: [affiliateCommissions.orderId] }),
  giftCard: one(giftCards, { fields: [orders.giftCardId], references: [giftCards.id] }),
}));
export const giftCardsRelations = relations(giftCards, ({ one }) => ({
  variant: one(productVariants, { fields: [giftCards.variantId], references: [productVariants.id] }),
}));
export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  variant: one(productVariants, { fields: [orderItems.variantId], references: [productVariants.id] }),
  artwork: one(artworks, { fields: [orderItems.artworkId], references: [artworks.id] }),
  output: one(generationOutputs, { fields: [orderItems.generationOutputId], references: [generationOutputs.id] }),
}));
export const shipmentsRelations = relations(shipments, ({ one }) => ({ order: one(orders, { fields: [shipments.orderId], references: [orders.id] }) }));
export const orderEventsRelations = relations(orderEvents, ({ one }) => ({ order: one(orders, { fields: [orderEvents.orderId], references: [orders.id] }) }));

