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
import type { Bootstrap, City, Expense, Flight, Idea, Member, Stay, Trip } from "@/lib/contract";
import { ApiClientError, apiJson } from "./api";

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
  tripMenuOpen: boolean;
  setTripMenuOpen: (open: boolean) => void;
  historyOpen: boolean;
  setHistoryOpen: (open: boolean) => void;
  findPlacesOpen: boolean;
  findPlacesCityId: string | null;
  openFindPlaces: (cityId: string | null) => void;
  closeFindPlaces: () => void;
  requireMember: () => boolean;
  setMe: (member: Member) => void;
  addMemberLocal: (member: Member) => void;
  setTripLocal: (trip: Trip) => void;
  upsertCityLocal: (city: City) => void;
  removeCityLocal: (cityId: string) => void;
  upsertStayLocal: (stay: Stay) => void;
  removeStayLocal: (stayId: string) => void;
  upsertIdeaLocal: (idea: Idea) => void;
  removeIdeaLocal: (ideaId: string) => void;
  upsertExpenseLocal: (expense: Expense) => void;
  showToast: (message: string, options?: { tone?: "default" | "error"; action?: ToastAction }) => void;
  toastUndo: (message: string, changeId: number | null) => void;
  undoChange: (changeId: number, force?: boolean) => Promise<void>;
  toast: ToastItem | null;
  dismissToast: () => void;
};

const TripContext = createContext<TripContextValue | null>(null);

const POLL_MS = 5000;

function sortCities(cities: City[]): City[] {
  return [...cities].sort((a, b) => {
    if (a.startDate && b.startDate && a.startDate !== b.startDate) {
      return a.startDate.localeCompare(b.startDate);
    }
    if (a.startDate && !b.startDate) return -1;
    if (!a.startDate && b.startDate) return 1;
    return a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);
  });
}

function sortStays(stays: Stay[]): Stay[] {
  return [...stays].sort((a, b) => {
    if (a.checkIn && b.checkIn && a.checkIn !== b.checkIn) return a.checkIn.localeCompare(b.checkIn);
    if (a.checkIn && !b.checkIn) return -1;
    if (!a.checkIn && b.checkIn) return 1;
    return a.id.localeCompare(b.id);
  });
}

function sortIdeas(ideas: Idea[]): Idea[] {
  return [...ideas].sort((a, b) => {
    if (a.day !== b.day) {
      if (a.day === null) return 1;
      if (b.day === null) return -1;
      return a.day - b.day;
    }
    if (a.startTime !== b.startTime) {
      if (!a.startTime) return 1;
      if (!b.startTime) return -1;
      return a.startTime.localeCompare(b.startTime);
    }
    return a.sortOrder - b.sortOrder || b.score - a.score || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
  });
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function TripProvider({ children }: { children: ReactNode }) {
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expensesError, setExpensesError] = useState<string | null>(null);
  const [namePickerOpen, setNamePickerOpen] = useState(false);
  const [tripEditorOpen, setTripEditorOpen] = useState(false);
  const [tripMenuOpen, setTripMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [findPlacesOpen, setFindPlacesOpen] = useState(false);
  const [findPlacesCityId, setFindPlacesCityId] = useState<string | null>(null);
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
      }, options?.action ? 8000 : 3800);
    },
    [],
  );

  const refreshExpenses = useCallback(async () => {
    try {
      const data = await apiJson<{ expenses: Expense[] }>("/api/expenses");
      setExpenses((prev) => (sameJson(prev, data.expenses) ? prev : data.expenses));
      setExpensesError(null);
    } catch (err) {
      setExpensesError(err instanceof Error ? err.message : "Could not load expenses.");
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await apiJson<Bootstrap>("/api/bootstrap");
      setBootstrap((prev) => (prev && sameJson(prev, data) ? prev : data));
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

  const undoChange = useCallback(
    async (changeId: number, force = false) => {
      try {
        await apiJson<{ changeId: number | null }>(`/api/changes/${changeId}/undo`, {
          method: "POST",
          body: JSON.stringify(force ? { force: true } : {}),
        });
        await refresh();
        showToast("Undone");
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 409 && err.data?.conflict) {
          const names = err.data.names?.filter(Boolean) ?? [];
          const who = names.length > 0 ? names.join(", ") : "Someone";
          showToast(`${who} changed this since. Undo anyway?`, {
            tone: "error",
            action: {
              label: "Undo anyway",
              onAction: () => undoChange(changeId, true),
            },
          });
          return;
        }
        showToast(err instanceof Error ? err.message : "Could not undo.", { tone: "error" });
      }
    },
    [refresh, showToast],
  );

  const toastUndo = useCallback(
    (message: string, changeId: number | null) => {
      if (changeId === null) {
        showToast(message);
        return;
      }
      showToast(message, {
        action: {
          label: "Undo",
          onAction: () => undoChange(changeId),
        },
      });
    },
    [showToast, undoChange],
  );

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

  const upsertCityLocal = useCallback((city: City) => {
    setBootstrap((prev) => {
      if (!prev) return prev;
      const idx = prev.cities.findIndex((row) => row.id === city.id);
      const next = idx >= 0 ? prev.cities.map((row) => (row.id === city.id ? city : row)) : [...prev.cities, city];
      return { ...prev, cities: sortCities(next) };
    });
  }, []);

  const removeCityLocal = useCallback((cityId: string) => {
    setBootstrap((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        cities: prev.cities.filter((row) => row.id !== cityId),
        stays: prev.stays.filter((row) => row.cityId !== cityId),
        ideas: prev.ideas.filter((row) => row.cityId !== cityId),
      };
    });
  }, []);

  const upsertStayLocal = useCallback((stay: Stay) => {
    setBootstrap((prev) => {
      if (!prev) return prev;
      const idx = prev.stays.findIndex((row) => row.id === stay.id);
      const next = idx >= 0 ? prev.stays.map((row) => (row.id === stay.id ? stay : row)) : [...prev.stays, stay];
      return { ...prev, stays: sortStays(next) };
    });
  }, []);

  const removeStayLocal = useCallback((stayId: string) => {
    setBootstrap((prev) => {
      if (!prev) return prev;
      return { ...prev, stays: prev.stays.filter((row) => row.id !== stayId) };
    });
  }, []);

  const upsertIdeaLocal = useCallback((idea: Idea) => {
    setBootstrap((prev) => {
      if (!prev) return prev;
      const idx = prev.ideas.findIndex((row) => row.id === idea.id);
      const next = idx >= 0 ? prev.ideas.map((row) => (row.id === idea.id ? idea : row)) : [...prev.ideas, idea];
      return { ...prev, ideas: sortIdeas(next) };
    });
  }, []);

  const removeIdeaLocal = useCallback((ideaId: string) => {
    setBootstrap((prev) => {
      if (!prev) return prev;
      return { ...prev, ideas: prev.ideas.filter((row) => row.id !== ideaId) };
    });
  }, []);

  const upsertExpenseLocal = useCallback((expense: Expense) => {
    setExpenses((prev) => {
      const idx = prev.findIndex((e) => e.id === expense.id);
      if (idx >= 0) return prev.map((e) => (e.id === expense.id ? expense : e));
      return [expense, ...prev];
    });
  }, []);

  const openFindPlaces = useCallback((cityId: string | null) => {
    setFindPlacesCityId(cityId);
    setFindPlacesOpen(true);
  }, []);

  const closeFindPlaces = useCallback(() => {
    setFindPlacesOpen(false);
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
      tripMenuOpen,
      setTripMenuOpen,
      historyOpen,
      setHistoryOpen,
      findPlacesOpen,
      findPlacesCityId,
      openFindPlaces,
      closeFindPlaces,
      requireMember,
      setMe,
      addMemberLocal,
      setTripLocal,
      upsertCityLocal,
      removeCityLocal,
      upsertStayLocal,
      removeStayLocal,
      upsertIdeaLocal,
      removeIdeaLocal,
      upsertExpenseLocal,
      showToast,
      toastUndo,
      undoChange,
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
      tripMenuOpen,
      historyOpen,
      findPlacesOpen,
      findPlacesCityId,
      openFindPlaces,
      closeFindPlaces,
      requireMember,
      setMe,
      addMemberLocal,
      setTripLocal,
      upsertCityLocal,
      removeCityLocal,
      upsertStayLocal,
      removeStayLocal,
      upsertIdeaLocal,
      removeIdeaLocal,
      upsertExpenseLocal,
      showToast,
      toastUndo,
      undoChange,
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
