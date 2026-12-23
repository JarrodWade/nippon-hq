import { z } from "zod";

export const errorSchema = z.object({ error: z.string() });
export type ApiError = z.infer<typeof errorSchema>;

export const memberSchema = z.object({
  id: z.string(),
  name: z.string(),
});
export type Member = z.infer<typeof memberSchema>;

export const tripSchema = z.object({
  name: z.string(),
  startDate: z.string().nullable(),
  windowNote: z.string(),
});
export type Trip = z.infer<typeof tripSchema>;

export const itemCategorySchema = z.enum(["food", "sight", "travel", "stay", "activity"]);
export type ItemCategory = z.infer<typeof itemCategorySchema>;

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

export const itineraryItemSchema = z.object({
  id: z.string(),
  dayNumber: z.number().int(),
  city: z.string(),
  startTime: z.string().nullable(),
  title: z.string(),
  notes: z.string(),
  category: itemCategorySchema,
  mapUrl: z.string().nullable(),
  reservationUrl: z.string().nullable(),
  ticketUrl: z.string().nullable(),
  sortOrder: z.number().int(),
  isSample: z.boolean(),
  updatedBy: z.string().nullable(),
});
export type ItineraryItem = z.infer<typeof itineraryItemSchema>;

export const recommendationKindSchema = z.enum(["restaurant", "spot", "activity"]);
export type RecommendationKind = z.infer<typeof recommendationKindSchema>;

export const recommendationSchema = z.object({
  id: z.string(),
  title: z.string(),
  kind: recommendationKindSchema,
  city: z.string(),
  note: z.string(),
  url: z.string().nullable(),
  createdBy: z.string().nullable(),
  score: z.number().int(),
  myVote: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
  isSample: z.boolean(),
});
export type Recommendation = z.infer<typeof recommendationSchema>;

export const chatActionSchema = z.object({
  kind: z.string(),
  label: z.string(),
  itemId: z.string(),
});
export type ChatAction = z.infer<typeof chatActionSchema>;

export const chatMessageSchema = z.object({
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

export const expensePayloadSchema = z.object({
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
export type ExpensePayload = z.infer<typeof expensePayloadSchema>;

export const expenseSchema = z.object({
  id: z.string(),
  status: expenseStatusSchema,
  payload: expensePayloadSchema,
  error: z.string().nullable(),
});
export type Expense = z.infer<typeof expenseSchema>;

export const expensesResponseSchema = z.object({
  expenses: z.array(expenseSchema),
});
export type ExpensesResponse = z.infer<typeof expensesResponseSchema>;

export const appStatusSchema = z.object({
  llm: z.enum(["live", "demo"]),
  tracker: z.enum(["live", "test"]),
});
export type AppStatus = z.infer<typeof appStatusSchema>;

export const bootstrapSchema = z.object({
  trip: tripSchema,
  members: z.array(memberSchema),
  me: memberSchema.nullable(),
  items: z.array(itineraryItemSchema),
  recommendations: z.array(recommendationSchema),
  status: appStatusSchema,
});
export type Bootstrap = z.infer<typeof bootstrapSchema>;

export const MESSAGE_TEXT_MAX = 4000;
export const messageTextSchema = z.string().max(MESSAGE_TEXT_MAX);
export const unlockBodySchema = z.object({ password: z.string() });
export const memberCreateSchema = z.object({ name: z.string().min(1).max(40) });
export const meBodySchema = z.object({ memberId: z.string() });
export const tripPatchSchema = z.object({
  name: z.string().min(1).optional(),
  startDate: z.string().nullable().optional(),
  windowNote: z.string().optional(),
});
export const itemCreateSchema = z.object({
  dayNumber: z.number().int().min(1),
  city: z.string().min(1),
  startTime: z.string().nullable().optional(),
  title: z.string().min(1),
  notes: z.string().optional(),
  category: itemCategorySchema,
  mapUrl: httpUrlSchema.nullable().optional(),
  reservationUrl: httpUrlSchema.nullable().optional(),
  ticketUrl: httpUrlSchema.nullable().optional(),
  sortOrder: z.number().int().optional(),
});
export const itemPatchSchema = itemCreateSchema.partial();
export const recommendationCreateSchema = z.object({
  title: z.string().min(1),
  kind: recommendationKindSchema,
  city: z.string().min(1),
  note: z.string().optional(),
  url: httpUrlSchema.nullable().optional(),
});
export const recommendationPatchSchema = recommendationCreateSchema.partial();
export const voteBodySchema = z.object({
  vote: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
});
export const expensePatchSchema = z.object({
  payload: expensePayloadSchema.partial().optional(),
});

export const weatherCityNameSchema = z.enum(["Tokyo", "Kyoto", "Osaka"]);
export type WeatherCityName = z.infer<typeof weatherCityNameSchema>;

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

export const weatherTypicalSchema = z.object({
  month: z.enum(["May", "July"]),
  highC: z.number(),
  lowC: z.number(),
  rainfallMm: z.number(),
  fromYear: z.number().int(),
  toYear: z.number().int(),
});

export const weatherCitySchema = z.object({
  city: weatherCityNameSchema,
  current: weatherCurrentSchema.nullable(),
  days: z.array(weatherDaySchema),
  fetchedAt: z.string().nullable(),
  isStale: z.boolean(),
  typical: z.array(weatherTypicalSchema),
});
export type WeatherCity = z.infer<typeof weatherCitySchema>;

export const weatherResponseSchema = z.object({
  cities: z.array(weatherCitySchema),
});
export type WeatherResponse = z.infer<typeof weatherResponseSchema>;
