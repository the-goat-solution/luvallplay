// The Sentry DSN for a store build: the repository variable SENTRY_DSN_APP
// (a DSN is not secret). Empty means Sentry is entirely off in the build.
// A value that isn't an https DSN stops the build: better than shipping a
// store app that silently reports nothing (or to the wrong place).
import { ingestOrigin } from "../../../packages/core/src/crash-config.ts";

export function appDsn(env) {
  const dsn = (env.SENTRY_DSN_APP ?? "").trim();
  if (!dsn) return "";
  if (!ingestOrigin(dsn)) throw new Error("SENTRY_DSN_APP is not an https Sentry DSN (https://<key>@<host>/<project id>).");
  return dsn;
}
