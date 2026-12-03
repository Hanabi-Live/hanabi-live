// The name and recipe of every variant, which the server sends, including the variants that it
// created. The client has no catalog, so the forms that take a variant's name, such as Create Game,
// read these.

import { variantListSchema } from "@hanabi-live/data";
import type { VariantId } from "@hanabi-live/game";
import { variantIdSchema } from "@hanabi-live/game";
import { ReadonlyMap } from "complete-common";
import { useEffect, useState } from "react";
import type * as z from "zod";

/** A variant in the list that the server sends. */
export interface ListedVariant {
  readonly id: VariantId;
  readonly name: string;
  readonly recipe: string;
}

interface VariantNames {
  /** In the order of their IDs. */
  readonly names: readonly string[];
  readonly byId: ReadonlyMap<VariantId, ListedVariant>;
  /** By the lowercase spelling of each name. */
  readonly byLowercaseName: ReadonlyMap<string, ListedVariant>;
}

let loaded: VariantNames | undefined;
let loading: Promise<void> | undefined;

/** Loads the names once. A failed load is tried again the next time. */
export async function loadVariantNames(): Promise<void> {
  loading ??= (async () => {
    const response = await fetch("/api/v1/variants");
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

/** Keeps the variants that the server sent, as `/api/v1/variants` sends them: by ID. */
export function setVariantNames(
  record: z.infer<typeof variantListSchema>,
): void {
  const entries = Object.entries(record)
    .map(([id, { name, recipe }]) => ({
      id: variantIdSchema.parse(Number(id)),
      name,
      recipe,
    }))
    .toSorted((a, b) => a.id - b.id);
  loaded = {
    names: entries.map(({ name }) => name),
    byId: new ReadonlyMap(entries.map((entry) => [entry.id, entry])),
    byLowercaseName: new ReadonlyMap(
      entries.map((entry) => [entry.name.toLowerCase(), entry]),
    ),
  };
}

/** The names of every variant, or none before `loadVariantNames` finishes. */
export function getVariantNames(): readonly string[] {
  return loaded?.names ?? [];
}

export function getVariantName(id: VariantId): string | undefined {
  return loaded?.byId.get(id)?.name;
}

export function getVariantRecipe(id: VariantId): string | undefined {
  return loaded?.byId.get(id)?.recipe;
}

/** The variant that the text names, ignoring case and spaces around it. */
export function findVariant(text: string): ListedVariant | undefined {
  return loaded?.byLowercaseName.get(text.trim().toLowerCase());
}

/** Loads the names, and renders again once they have loaded. */
export function useVariantNames(): void {
  const [, setLoaded] = useState(loaded !== undefined);
  useEffect(() => {
    if (loaded !== undefined) {
      return;
    }
    loadVariantNames()
      .then(() => {
        setLoaded(true);
      })
      .catch((error: unknown) => {
        console.error(error);
      });
  }, []);
}
