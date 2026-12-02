"use client";

import type { FaqEntry } from "@/content/chip/faq";
import type { ChapterId } from "@/content/types";
import { dispatch } from "@/lib/actions";
import { useSite } from "@/lib/store";
import { buildHistory } from "./history";
import { MAX_MESSAGE_CHARS, toPageAction, toRadioAction, type RadioAction } from "./protocol";
import { radioSignal } from "./signal";
import { appendTurns, nextTurnId, patchChipTurn, useRadio, type ChipTurn } from "./store";
import { track } from "@/lib/telemetry";

/** After this long with no first token the transcript says the model is slow. */
const SLOW_AFTER_MS = 6_000;
/** The route gives up at 25 s; this catches a connection that hangs past that. */
const CLIENT_TIMEOUT_MS = 30_000;

export interface AskContext {
  chapter: ChapterId;
  /** The panel is a bottom sheet (phones): close it after actions that move the page. */
  sheet: boolean;
}

let inflight: { controller: AbortController; turnId: string; stopped: boolean } | null = null;

/** Actions that change what is on screen, so a bottom sheet should get out of the way. */
export function movesPage(action: RadioAction): boolean {
  return action.name !== "openResume";
}

function findChipTurn(id: string): ChipTurn | undefined {
  const turn = useRadio.getState().turns.find((t) => t.id === id);
  return turn?.kind === "chip" ? turn : undefined;
}

function settleChip(hasText: boolean, down = false) {
  if (hasText) return; // The reveal speaks the text; Chip returns to idle once it has played.
  radioSignal.hush(down ? "down" : "standby");
  useSite.getState().setChipState("idle");
}

/** Ask Chip a free-text question through /api/chat. */
export async function ask(text: string, context: AskContext): Promise<void> {
  const question = text.trim().slice(0, MAX_MESSAGE_CHARS);
  const { busy, turns, mode, transport } = useRadio.getState();
  if (!question || busy) return;

  // Analytics get the context only, never the question itself.
  track("radio_question", { kind: "text", chapter: context.chapter, mode, length: question.length });
  const request = { messages: buildHistory(turns, question), mode, chapter: context.chapter };
  const chip: ChipTurn = {
    id: nextTurnId(),
    kind: "chip",
    at: Date.now(),
    origin: "model",
    text: "",
    status: "waiting",
    sources: [],
    actions: [],
    revealed: false,
  };
  appendTurns({ id: nextTurnId(), kind: "user", text: question, at: Date.now() }, chip);
  useRadio.setState({ busy: true });
  useSite.getState().setChipState("thinking");
  radioSignal.set("waiting");

  const controller = new AbortController();
  const state = { controller, turnId: chip.id, stopped: false };
  inflight = state;
  const slow = window.setTimeout(() => {
    if (findChipTurn(chip.id)?.status === "waiting") patchChipTurn(chip.id, { slow: true });
  }, SLOW_AFTER_MS);
  const timeout = window.setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);

  let received = "";
  let ended = false;
  try {
    for await (const event of transport(request, controller.signal)) {
      if (event.type === "text") {
        received += event.delta;
        patchChipTurn(chip.id, { text: received, status: "streaming", slow: false });
      } else if (event.type === "action") {
        const action = toRadioAction(event.name, event.args);
        if (!action) continue;
        patchChipTurn(chip.id, (turn) => ({
          actions: [...turn.actions, action],
          closeWhenRevealed: turn.closeWhenRevealed || (context.sheet && movesPage(action)),
        }));
        dispatch(toPageAction(action));
      } else if (event.type === "sources") {
        patchChipTurn(chip.id, { sources: event.items });
      } else if (event.type === "done") {
        ended = true;
        patchChipTurn(chip.id, { status: "done", model: event.model, ...(event.truncated ? { truncated: true } : {}) });
      } else {
        ended = true;
        // An error after some text keeps the text and marks it cut off.
        patchChipTurn(
          chip.id,
          received
            ? { status: "done", truncated: true }
            : { status: "error", error: event.code, revealed: true, slow: false },
        );
      }
    }
  } catch {
    // A transport bug; treated like a dropped connection below.
  } finally {
    window.clearTimeout(slow);
    window.clearTimeout(timeout);
    if (inflight === state) inflight = null;
    useRadio.setState({ busy: false });
  }

  if (!ended) {
    if (state.stopped) {
      patchChipTurn(chip.id, { status: "stopped", slow: false, ...(received ? {} : { revealed: true }) });
    } else if (received) {
      patchChipTurn(chip.id, { status: "done", truncated: true });
    } else {
      patchChipTurn(chip.id, { status: "error", error: "radio-offline", revealed: true, slow: false });
    }
  }
  const final = findChipTurn(chip.id);
  settleChip(Boolean(final?.text) && final?.status !== "stopped", final?.status === "error" && final.error !== "bad-request");
}

/** Stop the answer in flight. The transcript keeps what was already shown. */
export function stopAnswer(): void {
  if (!inflight) return;
  inflight.stopped = true;
  const id = inflight.turnId;
  inflight.controller.abort();
  patchChipTurn(id, { status: "stopped" });
  radioSignal.hush();
  useSite.getState().setChipState("idle");
}

/** Answer a suggested question from faq.ts, without the API. */
export function askFaq(entry: FaqEntry, context: AskContext): void {
  if (useRadio.getState().busy) return;
  track("radio_question", { kind: "faq", faq: entry.id, chapter: context.chapter });
  const actions = entry.action ? [entry.action] : [];
  appendTurns(
    { id: nextTurnId(), kind: "user", text: entry.question, at: Date.now() },
    {
      id: nextTurnId(),
      kind: "chip",
      at: Date.now(),
      origin: "faq",
      faqId: entry.id,
      text: entry.answer,
      status: "done",
      sources: [...entry.sources],
      actions,
      revealed: false,
      closeWhenRevealed: context.sheet && actions.some(movesPage),
    },
  );
  // Called from the click, so the resume tab is not blocked as a pop-up.
  for (const action of actions) dispatch(toPageAction(action));
}

/** Ask from elsewhere on the site (command palette, a "ask Chip" link): opens the radio first. */
export function askRadio(text: string, chapter?: ChapterId): void {
  const site = useSite.getState();
  site.setRadioOpen(true);
  void ask(text, { chapter: chapter ?? site.chapter, sheet: !window.matchMedia("(min-width: 768px)").matches });
}
