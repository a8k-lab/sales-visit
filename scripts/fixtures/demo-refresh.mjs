import { readConfig } from "../database-targets.mjs";
// Offline fixtures only. The real CLI always reads the checked-in configuration
// and rejects the unprovisioned UUID. No resources or remote SQL are dispatched.
import { refresh as implementation } from "../demo-refresh.mjs";
export const demoUUID = "22222222-2222-4222-8222-222222222222";
export function refresh(options) {
  let configuration;
  if (options.target === "dev") {
    configuration = readConfig("dev");
    configuration.d1_databases[1].database_id = demoUUID;
  }
  return implementation({ ...options, configuration });
}
