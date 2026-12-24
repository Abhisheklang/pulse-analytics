// One place decides whether APP_SECRET is usable. Production requires a
// long value that is not a known placeholder: the example file value is
// exactly 32 characters, so a length check alone accepted a publicly
// known signing secret when the example was copied verbatim.

const KNOWN_PLACEHOLDERS = new Set([
  "replace-with-a-long-random-value",
  "pulse-development-secret",
  "change-me",
  "change-me-now",
  "changeme",
  "your-secret-here",
  "secret",
]);

export function isKnownPlaceholderSecret(value: string | undefined | null) {
  if (!value) return false;
  return KNOWN_PLACEHOLDERS.has(value.trim().toLowerCase());
}

export function appSecret(): string {
  const value = process.env.APP_SECRET;
  if (process.env.NODE_ENV === "production") {
    if (!value || value.length < 32 || isKnownPlaceholderSecret(value)) {
      throw new Error(
        "APP_SECRET must be set to a long random value in production. "
        + "Generate one with: openssl rand -hex 32",
      );
    }
    return value;
  }
  return value || "pulse-development-secret";
}

// Null instead of throwing, for callers that treat a missing secret as
// "feature unavailable" rather than a hard error.
export function appSecretOrNull(): string | null {
  try {
    return appSecret();
  } catch {
    return null;
  }
}
