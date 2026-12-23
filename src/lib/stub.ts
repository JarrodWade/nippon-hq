import type {
  AppStatus,
  Bootstrap,
  ChatMessage,
  Expense,
  ItineraryItem,
  Member,
  Recommendation,
  Trip,
} from "./contract";

export const stubMembers: Member[] = [
  { id: "m-jarrod", name: "Jarrod" },
  { id: "m-joel", name: "Joel" },
  { id: "m-robby", name: "Robby" },
];

export const stubTrip: Trip = {
  name: "Nippon V3",
  startDate: null,
  windowNote: "May or July, not decided",
};

export const stubItems: ItineraryItem[] = [
  {
    id: "item-1",
    dayNumber: 1,
    city: "Tokyo",
    startTime: null,
    title: "Arrive in Tokyo",
    notes: "Sample itinerary row for the scaffold.",
    category: "travel",
    mapUrl: null,
    reservationUrl: null,
    ticketUrl: null,
    sortOrder: 0,
    isSample: true,
    updatedBy: null,
  },
];

export const stubRecommendations: Recommendation[] = [
  {
    id: "rec-1",
    title: "Sample ramen counter",
    kind: "restaurant",
    city: "Tokyo",
    note: "Scaffold placeholder.",
    url: null,
    createdBy: null,
    score: 0,
    myVote: 0,
    isSample: true,
  },
];

export const stubStatus: AppStatus = { llm: "demo", tracker: "test" };

export const stubBootstrap: Bootstrap = {
  trip: stubTrip,
  members: stubMembers,
  me: null,
  items: stubItems,
  recommendations: stubRecommendations,
  status: stubStatus,
};

export const stubMessages: ChatMessage[] = [
  {
    id: "msg-welcome",
    author: null,
    role: "assistant",
    text: "Welcome to Nippon HQ.",
    imageUrl: null,
    expenseId: null,
    actions: [],
    isDemo: true,
    createdAt: "2026-12-22T00:00:00.000Z",
  },
];

export const stubExpense: Expense = {
  id: "exp-1",
  status: "draft",
  error: null,
  payload: {
    schema: "nippon-hq.expense.v1",
    id: "exp-1",
    trip: "Nippon V3",
    description: "Sample draft",
    merchant: { name: "", originalName: "" },
    date: "",
    paidBy: "Jarrod",
    participants: ["Joel", "Robby"],
    splits: [
      { name: "Joel", jpy: 0, usd: 0 },
      { name: "Robby", jpy: 0, usd: 0 },
    ],
    lineItems: [],
    taxJpy: 0,
    totalJpy: 0,
    totalUsd: 0,
    fx: { rate: 0, source: "stub", asOf: "", isFallback: true },
    notes: "",
    submittedBy: "Jarrod",
    createdAt: "2026-12-22T00:00:00.000Z",
  },
};
