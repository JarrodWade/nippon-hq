import { countries } from "./countries";
import { z } from "zod";
import { isCalendarDate } from "./dates";

export const errorSchema = z.object({ error: z.string() });
export type ApiError = z.infer<typeof errorSchema>;

export const memberSchema = z.object({
  id: z.string(),
  name: z.string(),
  photoUrl: z.string().nullable().optional(),
});
export type Member = z.infer<typeof memberSchema>;

export const calendarDateSchema = z.string().refine(isCalendarDate, "Date must be YYYY-MM-DD");
const countrySchema = z.string().refine(code => countries.includes(code));
const tripDates = {
  destinationCountry: countrySchema.optional(),
  transportMode: z.enum(["transit", "driving", "walking"]).optional(),
  currency: z.enum(["JPY", "USD"]).nullable().optional(),
  startDate: calendarDateSchema.nullable().optional(),
  endDate: calendarDateSchema.nullable().optional(),
};
function orderedDates({ startDate, endDate }: { startDate?: string | null; endDate?: string | null }) {
  return startDate == null ? startDate === endDate : !!endDate && startDate <= endDate;
}

export const tripSchema = z.object({
  ...tripDates,
  name: z.string(),
  windowNote: z.string(),
  /** Expected month, 1 to 12. Cities without dates use it for their typical weather. */
  month: z.number().int().nullable(),
});
export type Trip = z.infer<typeof tripSchema>;

export const httpUrlSchema = z
  .string()
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }, "URL must be http or https");

export const tripDocumentSchema = z.object({
  original: z.literal(true).optional(),
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(160),
  mime: z.string().trim().min(1).max(80),
});
export type TripDocument = z.infer<typeof tripDocumentSchema>;
export const tripDocumentsSchema = z.array(tripDocumentSchema).max(30);

const memberKey = z.string().trim().min(1).max(256);
const memberKeys = z.array(memberKey).max(100);
const riderSchema = z.object({
  memberId: memberKey,
  seat: z.string().trim().max(120).optional(),
  car: z.string().trim().max(120).optional(),
  room: z.string().trim().max(120).optional(),
});
export type Rider = z.infer<typeof riderSchema>;
export const reservationInputSchema = z.object({
  id: memberKey.optional(),
  revision: memberKey.optional(),
  riders: z.array(riderSchema).max(100),
  confirmation: z.string().trim().max(500).optional(),
  confirmationUrl: httpUrlSchema.nullable().optional(),
  documents: tripDocumentsSchema.optional(),
  notes: z.string().max(20000).optional(),
  grantIds: memberKeys.optional(),
  holderIds: memberKeys.optional(),
});
export type ReservationInput = z.infer<typeof reservationInputSchema>;
export const reservationSchema = reservationInputSchema.extend({
  id: memberKey, revision: memberKey, bookerId: memberKey,
  canManage: z.boolean(), canView: z.boolean(), originals: tripDocumentsSchema.optional(),
});
export type Reservation = z.infer<typeof reservationSchema>;
const bookingInput = {
  participantIds: memberKeys.min(1).nullable().optional(),
  reservation: reservationInputSchema.optional(),
};
const bookingOutput = {
  participantIds: memberKeys.nullable().optional(),
  reservations: z.array(reservationSchema).optional(),
  canDelete: z.boolean().optional(),
};

export const extractionStatusSchema = z.enum([
  "idle",
  "queued",
  "reading",
  "ready",
  "needs_attention",
  "failed",
  "applied",
  "skipped",
]);
export type ExtractionStatus = z.infer<typeof extractionStatusSchema>;

export const IDEA_CATEGORY_VALUES = ["food", "coffee", "sites", "events", "travel"] as const;
export type IdeaCategory = (typeof IDEA_CATEGORY_VALUES)[number];

const LEGACY_IDEA_CATEGORIES: Record<string, IdeaCategory> = {
  sight: "sites",
  activity: "events",
  reminder: "events",
};

/** Map retired type names so old rows and imports still load. */
export function normalizeIdeaCategory(value: unknown): { category: IdeaCategory; needsTypeReview: boolean } {
  if (typeof value === "string" && (IDEA_CATEGORY_VALUES as readonly string[]).includes(value)) {
    return { category: value as IdeaCategory, needsTypeReview: false };
  }
  if (typeof value === "string" && value in LEGACY_IDEA_CATEGORIES) {
    return { category: LEGACY_IDEA_CATEGORIES[value]!, needsTypeReview: value === "reminder" };
  }
  return { category: "events", needsTypeReview: true };
}

export const ideaCategorySchema = z.preprocess(
  (value) => (value == null ? value : normalizeIdeaCategory(value).category),
  z.enum(IDEA_CATEGORY_VALUES),
);

export const sectionProgressSchema = z.object({
  start: z.string().optional(),
  end: z.string().optional(),
  uncertain: z.boolean().optional(),
  total: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  pending: z.number().int().nonnegative(),
});
export type SectionProgress = z.infer<typeof sectionProgressSchema>;

export const importItemSchema = z.object({
  proposedStay: z.boolean().optional(),
  stayRange: z.string().max(180).optional(),
  yearHint: z.number().int().min(1900).max(2200).optional(),
  yearRequired: z.boolean().optional(),
  optionalPlan: z.boolean().optional(),
  sectionKey: z.string().max(100).optional(),
  ...bookingInput,
  targetId: memberKey.optional(),
  kind: z.enum(["hotel", "idea", "flight", "train"]),
  title: z.string(),
  city: z.string().nullable(),
  notes: z.string(),
  url: z.string().nullable(),
  checkIn: z.string().nullable(),
  checkOut: z.string().nullable(),
  checkInTime: z.string().nullable().optional(),
  checkOutTime: z.string().nullable().optional(),
  startTime: z.string().nullable().optional(),
  category: ideaCategorySchema.nullable(),
  area: z.string().nullable(),
  airline: z.string().nullable(),
  flightNumber: z.string().nullable(),
  fromPlace: z.string().nullable(),
  toPlace: z.string().nullable(),
  departAt: z.string().nullable(),
  arriveAt: z.string().nullable(),
  confirmation: z.string().nullable(),
  travelers: z.string().nullable(),
  seat: z.string().nullable(),
  trainName: z.string().nullable(),
  trainNumber: z.string().nullable(),
  car: z.string().nullable(),
  sourceDocumentId: z.string().nullable().optional(),
  attachmentDocumentId: z.string().max(100).nullish(),
  sourceIndex: z.number().int().nonnegative().nullable().optional(),
});
export type ImportItem = z.infer<typeof importItemSchema>;

export const tripFolderDocumentSchema = z.object({
  id: z.string(),
  name: z.string(),
  mime: z.string(),
  kind: z.enum(["file", "email"]),
  status: z.enum(["waiting", "kept", "placed"]),
  category: z.enum(["stay", "flight", "activity", "train"]).nullable(),
  imageId: z.string().nullable(),
  body: z.string(),
  createdAt: z.string(),
  attachedKind: z.enum(["stay", "flight", "train", "idea", "city", "day"]).nullable(),
  attachedId: z.string().nullable(),
  attachedLabel: z.string().nullable(),
  extractionStatus: extractionStatusSchema.optional(),
  extractionStartedAt: z.string().nullable().optional(),
  extractedItems: z.array(importItemSchema).optional(),
  extractionWarnings: z.array(z.string()).optional(),
  sectionProgress: sectionProgressSchema.optional(),
  extractionError: z.string().nullable().optional(),
  isDuplicate: z.boolean().optional(),
  sourceInboundId: z.string().nullable().optional(),
  ticketUrl: z.string().nullable().optional(),
});
export type TripFolderDocument = z.infer<typeof tripFolderDocumentSchema>;



/**
 * A city stop. `dayCount` always covers the stop, dated or not. `endDate` is derived:
 * startDate + dayCount - 1. Days are numbered from 1 inside each city.
 */
export const citySchema = z.object({
  countryCode: countrySchema.nullable().optional(),
  id: z.string(),
  name: z.string(),
  region: z.string(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  timeZone: z.string(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  dayCount: z.number().int(),
  notes: z.string(),
  sortOrder: z.number().int(),
  isSample: z.boolean(),
  updatedBy: z.string().nullable(),
});
export type City = z.infer<typeof citySchema>;

const clockTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM");

export const staySchema = z.object({
  proposedStay: z.boolean().optional(),
  ...bookingOutput,
  id: z.string(),
  cityId: z.string().nullable(),
  name: z.string(),
  checkIn: z.string().nullable(),
  checkOut: z.string().nullable(),
  checkInTime: z.string().nullable(),
  checkOutTime: z.string().nullable(),
  url: z.string().nullable(),
  mapUrl: z.string().nullable(),
  confirmationUrl: z.string().nullable(),
  confirmationImageId: z.string().nullable(),
  documents: tripDocumentsSchema,
  notes: z.string(),
  updatedBy: z.string().nullable(),
});
export type Stay = z.infer<typeof staySchema>;



const placement = {
  scheduledDate: calendarDateSchema.nullable().optional(),
  // Flexible activities follow an event, precede all events ("start"), or go last (null).
  afterKey: z.string().trim().min(1).max(256).nullable().optional(),
};

/** Journey uses local dates. day remains available for legacy city-relative plans. */
export const ideaSchema = z.object({
  ...bookingOutput,
  ...placement,
  id: z.string(),
  cityId: z.string().nullable(),
  category: ideaCategorySchema,
  title: z.string(),
  area: z.string(),
  notes: z.string(),
  url: z.string().nullable(),
  mapUrl: z.string().nullable(),
  reservationUrl: z.string().nullable(),
  ticketUrl: z.string().nullable(),
  confirmationImageId: z.string().nullable(),
  documents: tripDocumentsSchema,
  day: z.number().int().nullable(),
  startTime: z.string().nullable(),
  sortOrder: z.number().int(),
  score: z.number().int(),
  myVote: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  isSample: z.boolean(),
  needsTypeReview: z.boolean(),
});
export type Idea = z.infer<typeof ideaSchema>;

export const changeKindSchema = z.enum(["plan", "vote", "expense", "member"]);
export type ChangeKind = z.infer<typeof changeKindSchema>;
export const changeViaSchema = z.enum(["app", "assistant", "undo", "restore", "system"]);
export type ChangeVia = z.infer<typeof changeViaSchema>;

/** One thing a person did. It can touch several rows, and undo reverts all of them together. */
export const changeSchema = z.object({
  id: z.number().int(),
  at: z.string(),
  actor: z.string().nullable(),
  via: changeViaSchema,
  kind: changeKindSchema,
  summary: z.string(),
  details: z.array(z.string()),
  undoable: z.boolean(),
  undoneBy: z.number().int().nullable(),
});
export type Change = z.infer<typeof changeSchema>;
export const changesResponseSchema = z.object({
  changes: z.array(changeSchema),
  nextBefore: z.number().int().nullable(),
});
export type ChangesResponse = z.infer<typeof changesResponseSchema>;
export const undoBodySchema = z.object({ force: z.boolean().optional() });
export const restorePointSchema = z.object({ to: z.number().int().min(0) });
export const restoreBodySchema = restorePointSchema.extend({ revision: z.number().int().min(0) });
/** What restoring to just after change `to` would revert. */
export const restorePreviewSchema = restoreBodySchema.extend({
  changeCount: z.number().int(),
  rowCount: z.number().int(),
  summaries: z.array(z.string()),
});
export type RestorePreview = z.infer<typeof restorePreviewSchema>;

export const chatActionSchema = z.object({
  kind: z.string(),
  label: z.string(),
  itemId: z.string(),
});
export type ChatAction = z.infer<typeof chatActionSchema>;

// The model can describe an admission image. It cannot select a file, an
// activity, a recipient, or cause a write. Those choices stay in the app.
export const chatTicketSchema = z.strictObject({
  name: z.string().trim().min(1).max(120).regex(/^(?!.*(?:https?:|www\.|@|\d{9}))[^\p{Cc}\p{Cf}<>]+$/iu),
  date: calendarDateSchema.nullable(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
  live: z.boolean(),
});
export type ChatTicket = z.infer<typeof chatTicketSchema>;

// Only public labels and local scheduling details enter the private review.
// IDs, participants, payment details and confirmation numbers are never tool arguments.
const photoLabel = chatTicketSchema.shape.name;
export const photoBookingSchema = z.strictObject({
  kind: z.enum(["food", "coffee", "events", "sites", "stay", "train", "flight"]),
  name: photoLabel,
  date: calendarDateSchema.nullable(), time: clockTimeSchema.nullable(),
  endDate: calendarDateSchema.nullable(), endTime: clockTimeSchema.nullable(),
  origin: photoLabel.nullable(), destination: photoLabel.nullable(),
  number: z.string().trim().max(16).regex(/^[A-Za-z0-9 -]*\d[A-Za-z0-9 -]*$/).nullable(),
});
export type PhotoBooking = z.infer<typeof photoBookingSchema>;
export const photoReviewSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("bookings"), pass: z.enum(["static", "live"]).nullable().optional(), items: z.array(photoBookingSchema).min(1).max(8) }),
  z.strictObject({ kind: z.literal("receipt"), shop: photoLabel.max(100).nullable(),
    date: calendarDateSchema.nullable(), currency: z.enum(["JPY", "USD"]).nullable(),
    total: z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/).nullable() }),
]);
export type PhotoReview = z.infer<typeof photoReviewSchema>;

export const placeChoiceSchema = z.object({
  selected: z.array(z.number().int().min(1).max(5)).min(1).max(5).refine(ids => new Set(ids).size === ids.length),
  date: calendarDateSchema.nullable(),
});
export type PlaceChoice = z.infer<typeof placeChoiceSchema>;
export const chatMessageSchema = z.object({
  placeReview: placeChoiceSchema.extend({
    selected: z.array(z.number().int().min(1).max(5)).max(5),
    needsDate: z.boolean().optional(),
    items: z.array(z.object({
      id: z.number(), title: z.string(), category: ideaCategorySchema, area: z.string().optional(), url: z.string().optional(),
    })),
  }).optional(),
  photoReview: photoReviewSchema.optional(),
  ticketDraft: chatTicketSchema.optional(),
  ticketSaved: z.boolean().optional(),
  requestId: z.string().optional(),
  turnStatus: z.enum(["pending", "completed", "failed"]).optional(),
  replyFailure: z.string().optional(),
  id: z.string(),
  author: memberSchema.nullable(),
  role: z.enum(["user", "assistant"]),
  text: z.string(),
  imageUrl: z.string().nullable(),
  expenseId: z.string().nullable(),
  actions: z.array(chatActionSchema),
  isDemo: z.boolean(),
  createdAt: z.string(),
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const expenseStatusSchema = z.enum([
  "draft",
  "sending",
  "sent",
  "logged",
  "failed",
  "discarded",
]);
export type ExpenseStatus = z.infer<typeof expenseStatusSchema>;

export const expenseSplitSchema = z.object({
  name: z.string(),
  jpy: z.number().int(),
  usd: z.number(),
});

export const expenseLineItemSchema = z.object({
  original: z.string(),
  translated: z.string(),
  quantity: z.number(),
  amountJpy: z.number().int(),
});

export const yenPayloadSchema = z.object({
  currency: z.literal("JPY").optional(),
  schema: z.literal("nippon-hq.expense.v1"),
  id: z.string(),
  trip: z.string(),
  description: z.string(),
  merchant: z.object({
    name: z.string(),
    originalName: z.string(),
  }),
  date: z.string(),
  paidBy: z.string(),
  participants: z.array(z.string()),
  splits: z.array(expenseSplitSchema),
  lineItems: z.array(expenseLineItemSchema),
  taxJpy: z.number().int(),
  totalJpy: z.number().int(),
  totalUsd: z.number(),
  fx: z.object({
    rate: z.number(),
    source: z.string(),
    asOf: z.string(),
    isFallback: z.boolean(),
  }),
  notes: z.string(),
  submittedBy: z.string(),
  createdAt: z.string(),
});
export const usdLineItemSchema = expenseLineItemSchema.omit({ amountJpy: true }).extend({
  amountCents: z.number().int(),
}).strict();

export const usdPayloadSchema = yenPayloadSchema.omit({
  totalJpy: true, taxJpy: true, totalUsd: true, fx: true,
}).extend({
  schema: z.literal("nippon-hq.expense.v2"),
  currency: z.literal("USD"),
  totalCents: z.number().int().nonnegative(),
  taxCents: z.number().int().nonnegative(),
  splits: z.array(z.object({ name: z.string(), cents: z.number().int().nonnegative(), jpy: z.never().optional() }).strict()),
  lineItems: z.array(usdLineItemSchema),
}).strict();

export const expensePayloadSchema = z.discriminatedUnion("schema", [yenPayloadSchema, usdPayloadSchema]);
export type ExpensePayload = z.infer<typeof expensePayloadSchema>;

export const expenseSchema = z.object({
  id: z.string(),
  status: expenseStatusSchema,
  revision: z.string().optional(),
  payload: expensePayloadSchema,
  trackerNote: z.string().optional(),
  canSendToTracker: z.boolean().optional(),
  retryAt: z.string().nullable().optional(),
  error: z.string().nullable(),
});
export type Expense = z.infer<typeof expenseSchema>;

export const expensesResponseSchema = z.object({
  expenses: z.array(expenseSchema),
});
export type ExpensesResponse = z.infer<typeof expensesResponseSchema>;

export const appStatusSchema = z.object({
  llm: z.enum(["live", "demo"]),
  legacyTrackerToken: z.boolean().optional(),
  tracker: z.enum(["live", "test"]),
  google: z.enum(["live", "off"]),
});
export type AppStatus = z.infer<typeof appStatusSchema>;

export const flightSchema = z.object({
  ...bookingOutput,
  id: z.string(),
  airline: z.string(),
  flightNumber: z.string(),
  fromPlace: z.string(),
  toPlace: z.string(),
  departAt: z.string().nullable(),
  arriveAt: z.string().nullable(),
  confirmation: z.string(),
  confirmationUrl: z.string().nullable(),
  documents: tripDocumentsSchema,
  notes: z.string(),
  travelers: z.string(),
  updatedBy: z.string().nullable(),
});
export type Flight = z.infer<typeof flightSchema>;

export const unmatchedMailSchema = z.object({
  id: z.string(),
  subject: z.string(),
  fromEmail: z.string(),
  createdAt: z.string(),
  suggestedTripId: z.string().nullable().optional(),
  matchReason: z.string().nullable().optional(),
});
export type UnmatchedMail = z.infer<typeof unmatchedMailSchema>;

export const trainSchema = z.object({
  ...bookingOutput,
  id: z.string(),
  origin: z.string(),
  destination: z.string(),
  date: z.string().nullable(),
  departTime: z.string().nullable(),
  arriveTime: z.string().nullable(),
  arriveDate: z.string().nullable(),
  seat: z.string(),
  trainName: z.string(),
  trainNumber: z.string(),
  car: z.string(),
  confirmation: z.string(),
  confirmationUrl: z.string().nullable(),
  documents: tripDocumentsSchema,
  notes: z.string(),
  travelers: z.string(),
  updatedBy: z.string().nullable(),
});
export type Train = z.infer<typeof trainSchema>;

export const manualEstimateSchema = z.object({
  travel: z.number().int().min(1).max(1440),
  buffer: z.number().int().min(0).max(1439),
  confirmed: z.boolean(),
}).strict().refine(v => v.travel + v.buffer <= 1440);
export type ManualEstimate = z.infer<typeof manualEstimateSchema>;

export const bootstrapSchema = z.object({
  walletIdeaIds: z.array(z.string()).optional(),
  walletRevision: z.string().optional(),
  weather: z.object({ enabled: z.boolean(), unit: z.enum(["c", "f"]) }).optional(),
  trip: tripSchema,
  transit: z.object({
    showTransit: z.boolean().optional(),
    enabled: z.boolean(),
    estimates: z.record(z.string(), manualEstimateSchema),
  }).optional(),
  members: z.array(memberSchema),
  me: memberSchema.nullable(),
  cities: z.array(citySchema),
  stays: z.array(staySchema),
  ideas: z.array(ideaSchema),
  flights: z.array(flightSchema),
  trains: z.array(trainSchema),
  documents: z.array(tripFolderDocumentSchema),
  forwardingAddress: z.string().nullable(),
  memberEmail: z.string().nullable(),
  memberEmailVerified: z.boolean(),
  unmatchedMail: z.array(unmatchedMailSchema),
  pendingMail: z.array(unmatchedMailSchema).optional(),
  status: appStatusSchema,
});
export type Bootstrap = z.infer<typeof bootstrapSchema>;

export const MESSAGE_TEXT_MAX = 4000;
export const messageTextSchema = z.string().max(MESSAGE_TEXT_MAX);
export const memberCreateSchema = z.object({ name: z.string().min(1).max(40) });
export const meBodySchema = z.object({ memberId: z.string() });
export const tripCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  windowNote: z.string().max(200).optional(),
  month: z.number().int().min(1).max(12).nullable().optional(),
  ...tripDates,
}).refine(orderedDates, "Choose a valid start and end date");
export type TripCreate = z.infer<typeof tripCreateSchema>;
export const tripPatchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  windowNote: z.string().max(200).optional(),
  month: z.number().int().min(1).max(12).nullable().optional(),
  ...tripDates,
}).refine(orderedDates, "Choose a valid start and end date");
export type TripPatch = z.infer<typeof tripPatchSchema>;

export const CITY_DAYS_MAX = 60;
const cityFields = {
  countryCode: countrySchema.nullable().optional(),
  name: z.string().trim().min(1).max(80),
  region: z.string().max(120).optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  timeZone: z.string().max(64).optional(),
  startDate: calendarDateSchema.nullable().optional(),
  endDate: calendarDateSchema.nullable().optional(),
  dayCount: z.number().int().min(0).max(CITY_DAYS_MAX).optional(),
  notes: z.string().max(4000).optional(),
  sortOrder: z.number().int().optional(),
};
/** Send startDate with endDate, or startDate with dayCount. endDate wins over dayCount. */
export const cityCreateSchema = z.object(cityFields);
export const cityPatchSchema = z.object(cityFields).partial();
export type CityCreate = z.infer<typeof cityCreateSchema>;
export type CityPatch = z.infer<typeof cityPatchSchema>;

const stayFields = {
  proposedStay: z.boolean().optional(),
  ...bookingInput,
  cityId: z.string().min(1).nullable().optional(),
  name: z.string().trim().min(1).max(160),
  checkIn: calendarDateSchema.nullable().optional(),
  checkOut: calendarDateSchema.nullable().optional(),
  checkInTime: clockTimeSchema.nullable().optional(),
  checkOutTime: clockTimeSchema.nullable().optional(),
  url: httpUrlSchema.nullable().optional(),
  mapUrl: httpUrlSchema.nullable().optional(),
  confirmationUrl: httpUrlSchema.nullable().optional(),
  confirmationImageId: z.string().max(80).nullable().optional(),
  documents: tripDocumentsSchema.optional(),
  notes: z.string().max(4000).optional(),
};
export const stayCreateSchema = z.object(stayFields);
export const stayPatchSchema = z.object(stayFields).partial();
export type StayCreate = z.infer<typeof stayCreateSchema>;
export type StayPatch = z.infer<typeof stayPatchSchema>;

const ideaFields = {
  ...bookingInput,
  ...placement,
  cityId: z.string().min(1).nullable().optional(),
  category: ideaCategorySchema,
  title: z.string().trim().min(1).max(200),
  area: z.string().max(120).optional(),
  notes: z.string().max(4000).optional(),
  url: httpUrlSchema.nullable().optional(),
  mapUrl: httpUrlSchema.nullable().optional(),
  reservationUrl: httpUrlSchema.nullable().optional(),
  ticketUrl: httpUrlSchema.nullable().optional(),
  confirmationImageId: z.string().max(80).nullable().optional(),
  documents: tripDocumentsSchema.optional(),
  day: z.number().int().min(1).max(CITY_DAYS_MAX).nullable().optional(),
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM")
    .nullable()
    .optional(),
  sortOrder: z.number().int().optional(),
};
export const ideaCreateSchema = z.object(ideaFields);
export const ideaPatchSchema = z.object(ideaFields).partial().extend({
  slotOrder: z.array(z.string().min(1).max(256)).min(1).max(500).optional(),
  expectedOrder: z.array(z.object({
    id: z.string().min(1).max(256),
    afterKey: z.string().min(1).max(256).nullable(),
    sortOrder: z.number().int(),
  })).min(1).max(1000).optional(),
});
export type IdeaCreate = z.infer<typeof ideaCreateSchema>;
export type IdeaPatch = z.infer<typeof ideaPatchSchema>;

const flightFields = {
  ...bookingInput,
  airline: z.string().max(80).optional(),
  flightNumber: z.string().max(20).optional(),
  fromPlace: z.string().trim().min(1).max(80),
  toPlace: z.string().trim().min(1).max(80),
  departAt: z.string().max(40).nullable().optional(),
  arriveAt: z.string().max(40).nullable().optional(),
  confirmation: z.string().max(80).optional(),
  confirmationUrl: httpUrlSchema.nullable().optional(),
  documents: tripDocumentsSchema.optional(),
  notes: z.string().max(4000).optional(),
  travelers: z.string().max(200).optional(),
};
export const flightCreateSchema = z.object(flightFields);
export const flightPatchSchema = z.object(flightFields).partial();
export type FlightCreate = z.infer<typeof flightCreateSchema>;
export type FlightPatch = z.infer<typeof flightPatchSchema>;

const trainFields = {
  ...bookingInput,
  origin: z.string().trim().min(1).max(80),
  destination: z.string().trim().min(1).max(80),
  date: calendarDateSchema.nullable().optional(),
  departTime: clockTimeSchema.nullable().optional(),
  arriveTime: clockTimeSchema.nullable().optional(),
  arriveDate: calendarDateSchema.nullable().optional(),
  seat: z.string().max(80).optional(),
  trainName: z.string().max(80).optional(),
  trainNumber: z.string().max(20).optional(),
  car: z.string().max(20).optional(),
  confirmation: z.string().max(80).optional(),
  confirmationUrl: httpUrlSchema.nullable().optional(),
  documents: tripDocumentsSchema.optional(),
  notes: z.string().max(4000).optional(),
  travelers: z.string().max(200).optional(),
};
export const trainCreateSchema = z.object(trainFields);
export const trainPatchSchema = z.object(trainFields).partial();
export type TrainCreate = z.infer<typeof trainCreateSchema>;
export type TrainPatch = z.infer<typeof trainPatchSchema>;



export const voteBodySchema = z.object({
  vote: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
});

export const weatherCurrentSchema = z.object({
  tempC: z.number(),
  weatherCode: z.number().int(),
  precipitationMm: z.number(),
  windKph: z.number(),
  isDay: z.boolean(),
  observedAt: z.string(),
});

export const weatherDaySchema = z.object({
  date: z.string(),
  weatherCode: z.number().int(),
  highC: z.number(),
  lowC: z.number(),
  precipitationChance: z.number().nullable(),
});

/** Past averages for the month of the stop, or the trip's expected month when the city has no dates. */
export const weatherTypicalSchema = z.object({
  monthLabel: z.string(),
  highC: z.number(),
  lowC: z.number(),
  precipitationMm: z.number(),
  snowfallCm: z.number(),
  fromYear: z.number().int(),
  toYear: z.number().int(),
});
export type WeatherTypical = z.infer<typeof weatherTypicalSchema>;

/** `cityId` is null for the live-location reading. */
export const weatherCitySchema = z.object({
  cityId: z.string().nullable(),
  city: z.string(),
  timeZone: z.string(),
  current: weatherCurrentSchema.nullable(),
  days: z.array(weatherDaySchema),
  fetchedAt: z.string().nullable(),
  isStale: z.boolean(),
  typical: weatherTypicalSchema.nullable(),
  averages: z.array(weatherTypicalSchema).optional(),
});
export type WeatherCity = z.infer<typeof weatherCitySchema>;

export const weatherResponseSchema = z.object({
  cities: z.array(weatherCitySchema),
});
export type WeatherResponse = z.infer<typeof weatherResponseSchema>;

/** Sent in a POST body, never a URL, and rounded to 2 decimals before leaving the browser. */
export const coordinatesSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
export type Coordinates = z.infer<typeof coordinatesSchema>;
export const weatherHereResponseSchema = z.object({ here: weatherCitySchema });

export const geocodeResultSchema = z.object({
  countryCode: countrySchema.optional(),
  name: z.string(),
  region: z.string(),
  country: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  timeZone: z.string(),
});
export type GeocodeResult = z.infer<typeof geocodeResultSchema>;

export const partySchema = z.enum(["solo", "group"]);
export type Party = z.infer<typeof partySchema>;
export const placeFindBodySchema = z.object({
  query: z.string().trim().min(1).max(200),
  cityId: z.string().nullable().optional(),
  here: coordinatesSchema.nullable().optional(),
  party: partySchema.nullable().optional(),
});
export type PlaceFindBody = z.infer<typeof placeFindBodySchema>;

/**
 * `basis` says where the verdict came from: "stated" when a source says it outright,
 * "inferred" when Grok read it out of review text, "none" when nothing supports one.
 */
export const partyFitSchema = z.object({
  verdict: z.enum(["good", "mixed", "poor", "unknown"]),
  basis: z.enum(["stated", "inferred", "none"]),
  note: z.string(),
});
export type PartyFit = z.infer<typeof partyFitSchema>;

export const placeSuggestionSchema = z.object({
  name: z.string(),
  localName: z.string().nullable(),
  area: z.string(),
  category: ideaCategorySchema,
  why: z.string(),
  solo: partyFitSchema,
  group: partyFitSchema,
  sources: z.array(z.object({ title: z.string(), url: httpUrlSchema })),
  googleMapsUrl: httpUrlSchema,
  tabelogUrl: httpUrlSchema.nullable(),
});
export type PlaceSuggestion = z.infer<typeof placeSuggestionSchema>;
export const placeFindResponseSchema = z.object({
  places: z.array(placeSuggestionSchema),
  message: z.string().nullable(),
  isDemo: z.boolean(),
});
export type PlaceFindResponse = z.infer<typeof placeFindResponseSchema>;

export const placeSuggestQuerySchema = z.object({
  q: z.string().trim().min(2).max(80),
  city: z.string().trim().max(80).optional(),
});
export const placeSuggestHitSchema = z.object({
  name: z.string(),
  area: z.string(),
  mapsUrl: httpUrlSchema,
});
export type PlaceSuggestHit = z.infer<typeof placeSuggestHitSchema>;
export const placeSuggestResponseSchema = z.object({
  results: z.array(placeSuggestHitSchema),
  source: z.enum(["google", "openstreetmap"]),
});
export type PlaceSuggestResponse = z.infer<typeof placeSuggestResponseSchema>;

export const googlePlaceBodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  area: z.string().max(200).optional(),
  cityId: z.string().nullable().optional(),
});
/** Live from Google Places. Terms forbid storing it or passing it to a model, so it is display only. */
export const googlePlaceSchema = z.object({
  placeId: z.string(),
  name: z.string(),
  mapsUrl: httpUrlSchema,
  rating: z.number().nullable(),
  ratingCount: z.number().int().nullable(),
  priceRange: z.string().nullable(),
  openNow: z.boolean().nullable(),
  goodForGroups: z.boolean().nullable(),
  reservable: z.boolean().nullable(),
  reviewSummary: z
    .object({
      text: z.string(),
      disclosure: z.string(),
      reviewsUrl: httpUrlSchema,
      reportUrl: httpUrlSchema.nullable(),
    })
    .nullable(),
});
export type GooglePlace = z.infer<typeof googlePlaceSchema>;
export const googlePlaceResponseSchema = z.object({ place: googlePlaceSchema.nullable() });
