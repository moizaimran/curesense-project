// First letter of a person's name for avatars; titles are skipped.
export function initialOf(name, fallback = "?") {
    const clean = String(name || "").replace(/^\s*(dr|mr|mrs|ms)\.?\s+/i, "").trim();
    return (clean.charAt(0) || fallback).toUpperCase();
}
