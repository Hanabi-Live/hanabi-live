// The name and recipe of every variant, which the server sends, including the variants that it
// created. The boxes that take a variant's name, such as the Variant box of a game list, read
// these.

import { API_PREFIX, variantListSchema } from "@hanabi-live/data";
import { getNameRecipe } from "@hanabi-live/game";
import { ReadonlyMap } from "complete-common";
import { useEffect, useSyncExternalStore } from "react";
import type * as z from "zod";

/** A variant in the list that the server sends. */
export interface ListedVariant {
  readonly name: string;
  readonly recipe: string;
}

interface VariantNames {
  /** In the order of `/api/v1/variants`. */
  readonly names: readonly string[];

  /** By the lowercase spelling of each name. */
  readonly byLowercaseName: ReadonlyMap<string, ListedVariant>;
}

let loaded: VariantNames | undefined;
let loading: Promise<void> | undefined;

/** The components that render again once the names load. */
const listeners = new Set<() => void>();

/** Loads the names once. A failed load is tried again the next time. */
export async function loadVariantNames(): Promise<void> {
  if (loaded !== undefined) {
    return;
  }
  loading ??= (async () => {
    const response = await fetch(`${API_PREFIX}/variants`);
    if (!response.ok) {
      throw new Error(
        `Failed to load the variant names: HTTP ${response.status}`,
      );
    }
    setVariantNames(variantListSchema.parse(await response.json()));
  })().catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  await loading;
}

/** Keeps the variants that the server sent, as `/api/v1/variants` sends them. */
export function setVariantNames(
  entries: z.infer<typeof variantListSchema>,
): void {
  loaded = {
    names: entries.map(({ name }) => name),
    byLowercaseName: new ReadonlyMap(
      entries.map((entry) => [entry.name.toLowerCase(), entry]),
    ),
  };
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function isLoaded(): boolean {
  return loaded !== undefined;
}

/** The names of every variant, or none before `loadVariantNames` finishes. */
export function getVariantNames(): readonly string[] {
  return loaded?.names ?? [];
}

/** The variant that the text names, ignoring case and spaces around it. */
export function findVariant(text: string): ListedVariant | undefined {
  return loaded?.byLowercaseName.get(text.trim().toLowerCase());
}

/**
 * The variant that the text names, or else the first variant whose name starts with it, ignoring
 * case and spaces around it.
 */
function findVariantByStart(text: string): ListedVariant | undefined {
  const lowercase = text.trim().toLowerCase();
  if (loaded === undefined || lowercase === "") {
    return undefined;
  }
  const { names, byLowercaseName } = loaded;
  const name =
    names.find((candidate) => candidate.toLowerCase() === lowercase)
    ?? names.find((candidate) => candidate.toLowerCase().startsWith(lowercase));
  return name === undefined
    ? undefined
    : byLowercaseName.get(name.toLowerCase());
}

/**
 * The recipe of the variant that a player typed, for `/setvariant` and the Variant box of the
 * variant builder. It is the variant with this name, even one that no table has used yet.
 * Otherwise, it is the first variant whose name starts with the text. Without the list of variants,
 * such as when it fails to load, only a name that parses can match.
 */
export function findTypedVariantRecipe(text: string): string | undefined {
  return (
    findVariant(text)?.recipe
    ?? getNameRecipe(text)
    ?? findVariantByStart(text)?.recipe
  );
}

/** The notice for a typed name that `findTypedVariantRecipe` does not find. */
export function getNoVariantNotice(text: string): string {
  return `There is no variant named "${text.trim()}".`;
}

/**
 * Loads the names once `wanted` is true. Renders again once they have loaded, by any caller.
 * Returns whether they have loaded.
 */
export function useVariantNames(wanted: boolean): boolean {
  const namesLoaded = useSyncExternalStore(subscribe, isLoaded);
  useEffect(() => {
    if (!wanted || namesLoaded) {
      return;
    }
    loadVariantNames().catch((error: unknown) => {
      console.error(error);
    });
  }, [wanted, namesLoaded]);
  return namesLoaded;
}
