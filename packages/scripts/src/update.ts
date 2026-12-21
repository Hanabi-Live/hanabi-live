import { updatePackageJSONDependencies } from "complete-node";
import { REPO_ROOT } from "./repoRoot.ts";

await updatePackageJSONDependencies(REPO_ROOT);
