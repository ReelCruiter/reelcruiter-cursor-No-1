import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * db:deploy-functions must agree with supabase/config.toml and
 * the deploy workflow: Verify JWT OFF for analyze-resume only
 * (it verifies the caller itself), ON for every other function.
 * The script once deployed four functions with --no-verify-jwt
 * and analyze-resume without it, the exact opposite.
 */
describe("db:deploy-functions JWT settings", () => {
  const config = readFileSync("supabase/config.toml", "utf8");
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    scripts: Record<string, string>;
  };
  const script = pkg.scripts["db:deploy-functions"];

  const configJwt = new Map<string, boolean>();
  for (const match of config.matchAll(
    /\[functions\.([\w-]+)\]\s*\nverify_jwt = (true|false)/g,
  )) {
    configJwt.set(match[1], match[2] === "true");
  }

  it("covers every function in config.toml", () => {
    expect(configJwt.size).toBeGreaterThan(0);
    for (const fn of configJwt.keys()) {
      expect(script).toContain(`supabase functions deploy ${fn}`);
    }
  });

  it("passes --no-verify-jwt exactly where config.toml disables it", () => {
    for (const [fn, verifyJwt] of configJwt) {
      const deploy = new RegExp(
        `supabase functions deploy ${fn}( --no-verify-jwt)?( &&|$)`,
      );
      const found = script.match(deploy);
      expect(found, fn).not.toBeNull();
      expect(Boolean(found?.[1]), fn).toBe(!verifyJwt);
    }
  });

  it("analyze-resume is the only function with Verify JWT off", () => {
    const off = [...configJwt].filter(([, v]) => !v).map(([k]) => k);
    expect(off).toEqual(["analyze-resume"]);
    expect(script.match(/--no-verify-jwt/g)).toHaveLength(1);
  });
});
