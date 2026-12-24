"use client";
import { useEffect } from "react";
import { applyAppearance } from "./AccountScreens";

/* Applies the saved theme and accent on every screen, including sign-in,
   share and status pages that sit outside the app shell. */
export default function AppearanceBoot() {
  useEffect(() => { applyAppearance(); }, []);
  return null;
}
