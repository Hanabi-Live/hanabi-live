import type { z } from "zod";
import type { variantRulesSchema } from "../generated/protocol.ts";

/**
 * The rules of a variant, as the server sends them in `GameInit`: its entry, and the entries of the
 * suits and colors that it uses. Generated from the server's catalog contract.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface VariantRules extends z.infer<typeof variantRulesSchema> {}
