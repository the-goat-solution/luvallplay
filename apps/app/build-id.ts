// This build's id (src/lib/build.ts reads it as __APP_BUILD__). What the app
// saves on the device carries it, so a newer build never reads what an older
// one saved in another shape.
//
// The same inputs give the same id: the first-screen size the performance
// budget measures must not move with the clock (a different 8-character time
// stamp gzips a few bytes differently, which made the 152 KB check flaky).
//
//   BUILD_ID                  set by hand: the performance budget builds with
//                             BUILD_ID=budget
//   VERCEL_GIT_COMMIT_SHA     a Vercel build: the commit
//   GITHUB_SHA                a GitHub Actions build: the commit
//   (none)                    a local build: its time, so every build is its own
//
// Releases differ by commit, so a new release still drops what the old one saved.
type Env = Record<string, string | undefined>;

export function buildId(env: Env, now = Date.now()): string {
  for (const name of ["BUILD_ID", "VERCEL_GIT_COMMIT_SHA", "GITHUB_SHA"]) {
    const value = (env[name] ?? "").trim();
    if (value) return name === "BUILD_ID" ? value.slice(0, 40) : value.slice(0, 12);
  }
  return `t${now.toString(36)}`;
}
