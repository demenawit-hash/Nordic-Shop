import { getEnv } from "@/lib/env";
import { LocalStorageProvider } from "./local";
import { SupabaseStorageProvider } from "./supabase";
import type { StorageProvider } from "./types";

let instance: StorageProvider | null = null;

export function getStorage(): StorageProvider {
  if (!instance) instance = getEnv().STORAGE_PROVIDER === "supabase" ? new SupabaseStorageProvider() : new LocalStorageProvider();
  return instance;
}

export function setStorageForTesting(s: StorageProvider | null) {
  instance = s;
}

export { keys } from "./types";
export type { StorageProvider } from "./types";
