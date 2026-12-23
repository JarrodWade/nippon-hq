"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Bootstrap, Expense, ItineraryItem, Member, Recommendation, Trip } from "@/lib/contract";
import { apiJson } from "./api";

export type ToastAction = {
  label: string;
  onAction: () => void | Promise<void>;
};

export type ToastItem = {
  id: number;
  message: string;
  tone?: "default" | "error";
  action?: ToastAction;
};

type TripContextValue = {
  bootstrap: Bootstrap | null;
  expenses: Expense[];
  loading: boolean;
  error: string | null;
  expensesError: string | null;
  refresh: () => Promise<void>;
  refreshExpenses: () => Promise<void>;
  namePickerOpen: boolean;
  setNamePickerOpen: (open: boolean) => void;
  tripEditorOpen: boolean;
  setTripEditorOpen: (open: boolean) => void;
  requireMember: () => boolean;
  setMe: (member: Member) => void;
  addMemberLocal: (member: Member) => void;
  setTripLocal: (trip: Trip) => void;
  upsertItemLocal: (item: ItineraryItem) => void;
  removeItemLocal: (itemId: string) => void;
  upsertRecommendationLocal: (rec: Recommendation) => void;
  removeRecommendationLocal: (recId: string) => void;
  upsertExpenseLocal: (expense: Expense) => void;
  showToast: (message: string, options?: { tone?: "default" | "error"; action?: ToastAction }) => void;
  toast: ToastItem | null;
  dismissToast: () => void;
};

const TripContext = createContext<TripContextValue | null>(null);

const POLL_MS = 5000;

export function TripProvider({ children }: { children: ReactNode }) {
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expensesError, setExpensesError] = useState<string | null>(null);
  const [namePickerOpen, setNamePickerOpen] = useState(false);
  const [tripEditorOpen, setTripEditorOpen] = useState(false);
  const [toast, setToast] = useState<ToastItem | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastIdRef = useRef(0);
  const promptedOnceRef = useRef(false);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(null);
  }, []);

  const showToast = useCallback(
    (message: string, options?: { tone?: "default" | "error"; action?: ToastAction }) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      const id = ++toastIdRef.current;
      setToast({ id, message, tone: options?.tone ?? "default", action: options?.action });
      toastTimerRef.current = setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, options?.action ? 7000 : 3800);
    },
    [],
  );

  const refreshExpenses = useCallback(async () => {
    try {
      const data = await apiJson<{ expenses: Expense[] }>("/api/expenses");
      setExpenses(data.expenses);
      setExpensesError(null);
    } catch (err) {
      setExpensesError(err instanceof Error ? err.message : "Could not load expenses.");
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await apiJson<Bootstrap>("/api/bootstrap");
      setBootstrap(data);
      setError(null);
      if (!data.me && !promptedOnceRef.current) {
        promptedOnceRef.current = true;
        setNamePickerOpen(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load trip data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    void refreshExpenses();

    let interval: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (interval) return;
      interval = setInterval(() => {
        if (document.visibilityState === "visible") {
          void refresh();
          void refreshExpenses();
        }
      }, POLL_MS);
    };

    const stopPolling = () => {
      if (!interval) return;
      clearInterval(interval);
      interval = null;
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh();
        void refreshExpenses();
        startPolling();
      } else {
        stopPolling();
      }
    };

    startPolling();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopPolling();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh, refreshExpenses]);

  const requireMember = useCallback(() => {
    if (!bootstrap?.me) {
      setNamePickerOpen(true);
      return false;
    }
    return true;
  }, [bootstrap?.me]);

  const setMe = useCallback((member: Member) => {
    setBootstrap((prev) => {
      if (!prev) return prev;
      const exists = prev.members.some((m) => m.id === member.id);
      return {
        ...prev,
        me: member,
        members: exists ? prev.members : [...prev.members, member],
      };
    });
  }, []);

  const addMemberLocal = useCallback((member: Member) => {
    setBootstrap((prev) => {
      if (!prev) return prev;
      if (prev.members.some((m) => m.id === member.id)) return prev;
      return { ...prev, members: [...prev.members, member] };
    });
  }, []);

  const setTripLocal = useCallback((trip: Trip) => {
    setBootstrap((prev) => (prev ? { ...prev, trip } : prev));
  }, []);

  const upsertItemLocal = useCallback((item: ItineraryItem) => {
    setBootstrap((prev) => {
      if (!prev) return prev;
      const idx = prev.items.findIndex((row) => row.id === item.id);
      const next = idx >= 0 ? prev.items.map((row) => (row.id === item.id ? item : row)) : [...prev.items, item];
      next.sort((a, b) => a.dayNumber - b.dayNumber || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
      return { ...prev, items: next };
    });
  }, []);

  const removeItemLocal = useCallback((itemId: string) => {
    setBootstrap((prev) => {
      if (!prev) return prev;
      return { ...prev, items: prev.items.filter((row) => row.id !== itemId) };
    });
  }, []);

  const upsertRecommendationLocal = useCallback((rec: Recommendation) => {
    setBootstrap((prev) => {
      if (!prev) return prev;
      const idx = prev.recommendations.findIndex((row) => row.id === rec.id);
      const next =
        idx >= 0
          ? prev.recommendations.map((row) => (row.id === rec.id ? rec : row))
          : [rec, ...prev.recommendations];
      return { ...prev, recommendations: next };
    });
  }, []);

  const removeRecommendationLocal = useCallback((recId: string) => {
    setBootstrap((prev) => {
      if (!prev) return prev;
      return { ...prev, recommendations: prev.recommendations.filter((row) => row.id !== recId) };
    });
  }, []);

  const upsertExpenseLocal = useCallback((expense: Expense) => {
    setExpenses((prev) => {
      const idx = prev.findIndex((e) => e.id === expense.id);
      if (idx >= 0) return prev.map((e) => (e.id === expense.id ? expense : e));
      return [expense, ...prev];
    });
  }, []);

  const value = useMemo<TripContextValue>(
    () => ({
      bootstrap,
      expenses,
      loading,
      error,
      expensesError,
      refresh,
      refreshExpenses,
      namePickerOpen,
      setNamePickerOpen,
      tripEditorOpen,
      setTripEditorOpen,
      requireMember,
      setMe,
      addMemberLocal,
      setTripLocal,
      upsertItemLocal,
      removeItemLocal,
      upsertRecommendationLocal,
      removeRecommendationLocal,
      upsertExpenseLocal,
      showToast,
      toast,
      dismissToast,
    }),
    [
      bootstrap,
      expenses,
      loading,
      error,
      expensesError,
      refresh,
      refreshExpenses,
      namePickerOpen,
      tripEditorOpen,
      requireMember,
      setMe,
      addMemberLocal,
      setTripLocal,
      upsertItemLocal,
      removeItemLocal,
      upsertRecommendationLocal,
      removeRecommendationLocal,
      upsertExpenseLocal,
      showToast,
      toast,
      dismissToast,
    ],
  );

  return <TripContext.Provider value={value}>{children}</TripContext.Provider>;
}

export function useTrip(): TripContextValue {
  const ctx = useContext(TripContext);
  if (!ctx) throw new Error("useTrip must be used within TripProvider");
  return ctx;
}
