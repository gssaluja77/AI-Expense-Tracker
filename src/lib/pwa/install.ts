"use client";

import { useSyncExternalStore } from "react";
import { isIos, isPhone, isStandalone } from "@/lib/pwa/device";

/** Chrome, Edge and Samsung Internet only, so it is not in the DOM types. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    __installPrompt?: InstallPromptEvent | null;
  }
}

export type InstallState =
  | "unknown" // server render
  | "installed"
  | "prompt" // one-tap install available
  | "ios" // only possible by hand, through Share
  | "manual"; // through the browser's own menu, if at all

const CHANGE = "trackflow-install";
const DISMISSED_KEY = "trackflow-install-dismissed";
let justInstalled = false;
let dismissedNow = false;

function subscribe(onChange: () => void) {
  const onInstalled = () => {
    justInstalled = true;
    window.__installPrompt = null;
    onChange();
  };
  window.addEventListener(CHANGE, onChange);
  window.addEventListener("appinstalled", onInstalled);
  return () => {
    window.removeEventListener(CHANGE, onChange);
    window.removeEventListener("appinstalled", onInstalled);
  };
}

function getState(): InstallState {
  if (justInstalled || isStandalone()) return "installed";
  if (window.__installPrompt) return "prompt";
  return isIos() ? "ios" : "manual";
}

function getShowCard(): boolean {
  if (dismissedNow || !isPhone()) return false;
  const state = getState();
  // "manual" also covers "already installed", so it gets no card.
  if (state !== "prompt" && state !== "ios") return false;
  try {
    return localStorage.getItem(DISMISSED_KEY) === null;
  } catch {
    return true;
  }
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribe, getState, () => "unknown");
}

export function useShowInstallCard(): boolean {
  return useSyncExternalStore(subscribe, getShowCard, () => false);
}

/** Hide the Overview card for good on this device. */
export function dismissInstallCard() {
  dismissedNow = true;
  try {
    localStorage.setItem(DISMISSED_KEY, "1");
  } catch {
    // Private mode: hidden until the next visit.
  }
  window.dispatchEvent(new Event(CHANGE));
}

/** Open the browser's install window. Each offer can be used only once. */
export async function promptInstall() {
  const offer = window.__installPrompt;
  if (!offer) return;
  try {
    await offer.prompt();
    const { outcome } = await offer.userChoice;
    if (outcome === "accepted") justInstalled = true;
    else dismissInstallCard();
  } catch (err) {
    console.warn("[pwa] install failed", err);
  }
  if (window.__installPrompt === offer) window.__installPrompt = null;
  window.dispatchEvent(new Event(CHANGE));
}
