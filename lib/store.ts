"use client";

import { useEffect, useState } from "react";
import { DEFAULT_SETTINGS, type Entry, type Settings } from "./finance";
import type { ActionEntry } from "./myhouse";

// 이 브라우저에만 저장됩니다 (다른 기기와 공유 안 됨)
function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...(fallback as object), ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

export function usePersisted<T>(key: string, fallback: T, merge = true) {
  const [value, setValue] = useState<T>(fallback);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) setValue(merge ? load(key, fallback) : JSON.parse(raw));
    } catch {}
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }, [key, value, ready]);
  return [value, setValue, ready] as const;
}

export const useSettings = () => usePersisted<Settings>("home.settings.v1", DEFAULT_SETTINGS);
export const useEntries = () => usePersisted<Entry[]>("home.entries.v1", [], false);

// 참기·배달 습관: 참으면 마당에 화분, 시키면 집에 먼지요정·거미줄 (금액과 무관)
export type Habits = { pots: number; webs: number };
export const useHabits = () => usePersisted<Habits>("home.habits.v1", { pots: 0, webs: 0 });

// 마이하우스 행동 기록 (참기·저축·사이드 수익·배달)
export const useActions = () => usePersisted<ActionEntry[]>("home.actions.v1", [], false);
