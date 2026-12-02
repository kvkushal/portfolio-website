"use client";

import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Phones and narrow windows get the bottom sheet. */
const SHEET_QUERY = "(max-width: 767px)";

function subscribeSheet(onChange: () => void) {
  const mq = window.matchMedia(SHEET_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function useIsSheet(): boolean {
  return useSyncExternalStore(
    subscribeSheet,
    () => window.matchMedia(SHEET_QUERY).matches,
    () => false,
  );
}

/**
 * Modal dialog plumbing: Escape closes, Tab stays inside, focus moves in on
 * open and goes back to whatever opened it (Chip's dock button) on close.
 */
export function useDialogFocus(
  open: boolean,
  dialogRef: RefObject<HTMLElement | null>,
  initialFocus: () => HTMLElement | null,
  onClose: () => void,
) {
  const returnTo = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  const initial = useRef(initialFocus);
  const close = useRef(onClose);

  useEffect(() => {
    initial.current = initialFocus;
    close.current = onClose;
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!open) {
      if (!wasOpen.current) return;
      wasOpen.current = false;
      const target =
        returnTo.current?.isConnected === true
          ? returnTo.current
          : document.querySelector<HTMLElement>('button[aria-haspopup="dialog"][aria-expanded]');
      if (dialog.contains(document.activeElement) || document.activeElement === document.body) target?.focus();
      returnTo.current = null;
      return;
    }

    wasOpen.current = true;
    const active = document.activeElement;
    // Safari does not focus a button on click, so the active element can be
    // <body>; then fall back to the dock button when the panel closes.
    returnTo.current =
      active instanceof HTMLElement && active !== document.body && !dialog.contains(active) ? active : null;
    const frame = requestAnimationFrame(() => (initial.current() ?? dialog).focus({ preventScroll: true }));

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (items.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    // Focus that lands outside (a click on the page behind) is pulled back in.
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Node && !dialog.contains(event.target)) dialog.focus({ preventScroll: true });
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [open, dialogRef]);
}

/**
 * Keeps the bottom sheet above the on-screen keyboard (iOS Safari does not
 * resize the layout viewport) by writing CSS variables, not React state.
 */
export function useKeyboardInset(enabled: boolean, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    const vv = window.visualViewport;
    if (!enabled || !el || !vv) return;
    const update = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      el.style.setProperty("--radio-kb", `${Math.round(inset)}px`);
      el.style.setProperty("--radio-vh", `${Math.round(vv.height)}px`);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      el.style.removeProperty("--radio-kb");
      el.style.removeProperty("--radio-vh");
    };
  }, [enabled, ref]);
}

/**
 * Drag the sheet's grab bar down to close it. Moves the sheet with a CSS
 * transform during the drag; React is not involved until it closes.
 */
export function useSheetDrag(
  enabled: boolean,
  handleRef: RefObject<HTMLElement | null>,
  sheetRef: RefObject<HTMLElement | null>,
  onClose: () => void,
) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    const handle = handleRef.current;
    const sheet = sheetRef.current;
    if (!enabled || !handle || !sheet) return;
    let startY = 0;
    let lastY = 0;
    let lastT = 0;
    let velocity = 0;
    let dragging = false;

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      dragging = true;
      startY = lastY = event.clientY;
      lastT = event.timeStamp;
      velocity = 0;
      handle.setPointerCapture(event.pointerId);
      sheet.style.transition = "none";
    };
    const onMove = (event: PointerEvent) => {
      if (!dragging) return;
      const dy = Math.max(0, event.clientY - startY);
      const dt = Math.max(1, event.timeStamp - lastT);
      velocity = (event.clientY - lastY) / dt;
      lastY = event.clientY;
      lastT = event.timeStamp;
      sheet.style.transform = `translateY(${dy}px)`;
    };
    const onUp = (event: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      const dy = Math.max(0, event.clientY - startY);
      sheet.style.transition = "";
      sheet.style.transform = "";
      if (dy > 96 || velocity > 0.6) close.current();
    };

    handle.addEventListener("pointerdown", onDown);
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
    return () => {
      handle.removeEventListener("pointerdown", onDown);
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
    };
  }, [enabled, handleRef, sheetRef]);
}
