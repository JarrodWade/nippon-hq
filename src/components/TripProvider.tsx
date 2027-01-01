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
import type { Bootstrap, City, Expense, Idea, ManualEstimate, Stay, Trip } from "@/lib/contract";
import { useParams } from "next/navigation";
import { createTripSync } from "./trip-sync";
import { reconcile } from "../../public/vault.js";
import { ApiClientError, apiJson } from "./api";
import { applyOrder, createOrderQueue, type Order } from "./journey-reorder";

export type ToastAction = {
  label: string;
  onAction: () => void | Promise<void | boolean>;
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
  poll: () => Promise<void>;
  reorder: ReturnType<typeof createOrderQueue>;
  savingOrder: boolean;
  refreshExpenses: () => Promise<void>;
  namePickerOpen: boolean;
  setNamePickerOpen: (open: boolean) => void;
  tripEditorOpen: boolean | "cities" | "reminders";
  setTripEditorOpen: (open: boolean | "cities" | "reminders") => void;
  tripMenuOpen: boolean;
  setTripMenuOpen: (open: boolean) => void;
  historyOpen: boolean;
  setHistoryOpen: (open: boolean) => void;
  requireMember: () => boolean;
  setTransitLocal: (memberId: string, visible: boolean) => void;
  setEstimateLocal: (key: string, estimate: ManualEstimate | null) => void;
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
  undoChange: (changeId: number, force?: boolean) => Promise<boolean>;
  toast: ToastItem | null;
  dismissToast: () => void;
};

const TripContext = createContext<TripContextValue | null>(null);

export const POLL_MS = 12_000;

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
    if (a.scheduledDate !== b.scheduledDate) {
      return (a.scheduledDate ?? "z").localeCompare(b.scheduledDate ?? "z");
    }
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
  const { tripId } = useParams<{ tripId: string }>();
  const [saved, setBootstrap] = useState<Bootstrap | null>(null);
  const [pending, setPending] = useState<Order[]>([]);
  const bootstrap = useMemo(() => saved && pending.reduce(applyOrder, saved), [saved, pending]);
  const refreshVersion = useRef(0);
  const refreshFloor = useRef(0);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expensesError, setExpensesError] = useState<string | null>(null);
  const [namePickerOpen, setNamePickerOpen] = useState(false);
  const [tripEditorOpen, setTripEditorOpen] = useState<boolean | "cities" | "reminders">(false);
  const [tripMenuOpen, setTripMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [toast, setToast] = useState<ToastItem | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastIdRef = useRef(0);
  useEffect(() => {
    if (bootstrap?.me?.id) void reconcile(bootstrap.me.id).catch(() => {});
  }, [bootstrap?.me?.id]);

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

  const { refresh, poll } = useMemo(() => {
    let revision = "";
    let lastFull = 0;
    return createTripSync(async (force, signal) => {
      const version = ++refreshVersion.current;
      try {
        // Force a periodic full read even when version hints agree.
        const since = !force && Date.now() - lastFull < 120_000 ? revision : "";
        const response = await apiJson<(Bootstrap & { revision?: string; expenses?: Expense[] | null }) | { unchanged: true }>(
          "/api/bootstrap", { signal, headers: { "x-nippon-trip": tripId, "x-nippon-sync": since || "full", ...(!lastFull && { "x-nippon-initial": "1" }) } },
        );
        if (version < refreshFloor.current) return;
        refreshFloor.current = version;
        setError(null);
        if ("unchanged" in response) return;
        const { revision: next, expenses: bills, ...data } = response;
        revision = bills && next ? next : "";
        lastFull = Date.now();
        setBootstrap(prev => prev && sameJson(prev, data) ? prev : data);
        if (bills) {
          setExpenses(prev => sameJson(prev, bills) ? prev : bills);
          setExpensesError(null);
        } else if (bills === null) setExpensesError("Could not load expenses.");
      } catch (err) {
        if (version < refreshFloor.current) return;
        if (err instanceof ApiClientError && [401, 403, 404].includes(err.status)) {
          revision = "";
          setBootstrap(null);
          setExpenses([]);
        }
        setError(signal.aborted ? "Trip refresh timed out. Check your connection and try again."
          : err instanceof Error ? err.message : "Could not load trip data.");
      } finally {
        if (version >= refreshFloor.current) setLoading(false);
      }
    });
  }, [tripId]);
  const refreshExpenses = refresh;

  const undoChange = useCallback(
    async (changeId: number, force = false) => {
      try {
        await apiJson<{ changeId: number | null }>(`/api/changes/${changeId}/undo`, {
          method: "POST",
          body: JSON.stringify(force ? { force: true } : {}),
        });
        await refresh();
        showToast("Undone");
        return true;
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
          return false;
        }
        showToast(err instanceof Error ? err.message : "Could not undo.", { tone: "error" });
        return false;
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

  const reorder = useMemo(() => createOrderQueue({
    save: ({ id, patch }) => apiJson(`/api/ideas/${encodeURIComponent(id)}`, {
      method: "PATCH", headers: { "x-nippon-trip": tripId }, body: JSON.stringify(patch),
    }),
    publish: (orders, committed) => {
      // A poll started before this write cannot replace its confirmed rank.
      refreshFloor.current = ++refreshVersion.current;
      if (committed) setBootstrap(prev => prev && applyOrder(prev, committed));
      setPending(orders);
    },
    settled: (last, failed) => {
      if (failed) {
        const changeId = last?.changeId;
        showToast(last ? "Some moves failed. Showing the saved order." : "Couldn’t save the move. Order restored.", {
          tone: "error",
          action: changeId != null ? { label: "Undo last save", onAction: () => undoChange(changeId) } : undefined,
        });
      } else if (last) toastUndo("Activity reordered", last.changeId);
      // Reconcile other edits and personal transit estimates independently of PATCH.
      void refresh();
    },
  }), [refresh, showToast, toastUndo, tripId, undoChange]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    function resume() {
      clearInterval(timer);
      if (document.visibilityState !== "visible") return;
      if (navigator.onLine === false) {
        setLoading(false);
        setError("You’re offline. Reconnect to update this trip.");
        return;
      }
      void poll();
      timer = setInterval(() => { void poll(); }, POLL_MS);
    }
    resume();
    window.addEventListener("online", resume);
    window.addEventListener("offline", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", resume);
    };
  }, [poll]);

  const requireMember = useCallback(() => Boolean(bootstrap?.me), [bootstrap?.me]);

  const setTransitLocal = useCallback((memberId: string, visible: boolean) => {
    // Ignore polls started before this preference was saved.
    refreshFloor.current = ++refreshVersion.current;
    setBootstrap(prev => prev?.transit && prev.me?.id === memberId
      ? { ...prev, transit: { ...prev.transit, showTransit: visible } }
      : prev);
  }, []);

  const setEstimateLocal = useCallback((key: string, estimate: ManualEstimate | null) => {
    setBootstrap(prev => {
      if (!prev?.transit) return prev;
      const estimates = { ...prev.transit.estimates };
      if (estimate) estimates[key] = estimate;
      else delete estimates[key];
      return { ...prev, transit: { ...prev.transit, estimates } };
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
        stays: prev.stays.map(row => row.cityId === cityId ? { ...row, cityId: null } : row),
        ideas: prev.ideas.map(row => row.cityId === cityId ? { ...row, cityId: null, day: null } : row),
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

  const value = useMemo<TripContextValue>(
    () => ({
      bootstrap,
      reorder,
      savingOrder: pending.length > 0,
      expenses,
      loading,
      error,
      expensesError,
      refresh,
      poll,
      refreshExpenses,
      namePickerOpen,
      setNamePickerOpen,
      tripEditorOpen,
      setTripEditorOpen,
      tripMenuOpen,
      setTripMenuOpen,
      historyOpen,
      setHistoryOpen,
      requireMember,
      setEstimateLocal,
      setTransitLocal,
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
      reorder,
      pending,
      expenses,
      loading,
      error,
      expensesError,
      refresh,
      poll,
      refreshExpenses,
      namePickerOpen,
      tripEditorOpen,
      tripMenuOpen,
      historyOpen,
      requireMember,
      setEstimateLocal,
      setTransitLocal,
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
