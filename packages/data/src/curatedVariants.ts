import type { z } from "zod";
import { curatedVariantGroupSchema } from "./generated/protocol.ts";
import curatedVariantsJson from "./json/curatedVariants.json";

/**
 * The variants that players know to be fun, in groups, which the site features, such as in the
 * "Best scores" tab of a profile. See `CuratedVariantGroup`. The server reads the same file.
 */
export const CURATED_VARIANT_GROUPS: ReadonlyArray<
  z.infer<typeof curatedVariantGroupSchema>
> = curatedVariantGroupSchema.array().parse(curatedVariantsJson);
