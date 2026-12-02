"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { profile } from "@/content/profile";
import { buttonClass } from "@/components/ui";
import { cn } from "@/lib/utils";
import { MESSAGE_MAX, NAME_MAX, firstInvalid, formspreeMessage, validateContact, type ContactErrors, type ContactField } from "../contact";
import { track } from "@/lib/telemetry";

/** Props every field gets, wired to its label and error message. */
interface FieldProps {
  id: string;
  name: ContactField;
  required: true;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
  onInput: () => void;
}

type Status = { kind: "idle" } | { kind: "sending" } | { kind: "sent" } | { kind: "error"; detail: string | null };

const fieldClass = cn(
  "mt-2 block w-full rounded-xs border bg-night px-3.5 py-3 text-[0.9375rem] text-paper",
  "placeholder:text-ash transition-colors duration-200 focus:border-mist",
  "aria-[invalid=true]:border-p0/70",
);

/**
 * Posts to Formspree with fetch when JavaScript runs, and as a plain HTML form
 * when it does not. Bots that fill the hidden _gotcha field get a fake success.
 */
export function ContactForm() {
  const id = useId();
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [errors, setErrors] = useState<ContactErrors>({});

  const fieldId = (f: ContactField) => `${id}-${f}`;
  const errorId = (f: ContactField) => `${id}-${f}-error`;

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (status.kind === "sending") return;
    const form = e.currentTarget;
    const data = new FormData(form);
    const values = {
      name: String(data.get("name") ?? ""),
      email: String(data.get("email") ?? ""),
      message: String(data.get("message") ?? ""),
    };
    const next = validateContact(values);
    setErrors(next);
    const bad = firstInvalid(next);
    if (bad) {
      form.querySelector<HTMLElement>(`#${CSS.escape(fieldId(bad))}`)?.focus();
      setStatus({ kind: "idle" });
      return;
    }
    if (String(data.get("_gotcha") ?? "") !== "") {
      form.reset();
      setStatus({ kind: "sent" });
      return;
    }

    setStatus({ kind: "sending" });
    try {
      const res = await fetch(profile.contactFormEndpoint, {
        method: "POST",
        body: data,
        headers: { Accept: "application/json" },
      });
      if (res.ok) {
        form.reset();
        setStatus({ kind: "sent" });
        track("contact_submit", { result: "sent" });
      } else {
        const body: unknown = await res.json().catch(() => null);
        setStatus({ kind: "error", detail: formspreeMessage(body) });
        track("contact_submit", { result: "error", status: res.status });
      }
    } catch {
      setStatus({ kind: "error", detail: null });
      track("contact_submit", { result: "network-error" });
    }
  }

  const clearError = (f: ContactField) => {
    if (errors[f]) setErrors((cur) => ({ ...cur, [f]: undefined }));
  };

  const field = (f: ContactField, label: string, input: (common: FieldProps) => ReactNode) => (
    <div>
      <label htmlFor={fieldId(f)} className="label text-mist">
        {label}
      </label>
      {input({
        id: fieldId(f),
        name: f,
        required: true,
        "aria-invalid": errors[f] ? true : undefined,
        "aria-describedby": errors[f] ? errorId(f) : undefined,
        onInput: () => clearError(f),
      })}
      {errors[f] ? (
        <p id={errorId(f)} className="mt-2 text-xs text-p0">
          {errors[f]}
        </p>
      ) : null}
    </div>
  );

  return (
    <form
      action={profile.contactFormEndpoint}
      method="POST"
      noValidate
      onSubmit={onSubmit}
      aria-labelledby={`${id}-title`}
      // ph-no-capture: what visitors type here never reaches analytics or replay.
      className="ph-no-capture grid gap-5"
    >
      <h3 id={`${id}-title`} className="label text-ash">
        Leave a message
      </h3>
      <div className="grid gap-5 sm:grid-cols-2">
        {field("name", "Name", (p) => (
          <input {...p} type="text" autoComplete="name" maxLength={NAME_MAX} className={cn(fieldClass, "border-rule-strong")} />
        ))}
        {field("email", "Email", (p) => (
          <input
            {...p}
            type="email"
            autoComplete="email"
            inputMode="email"
            spellCheck={false}
            className={cn(fieldClass, "border-rule-strong")}
          />
        ))}
      </div>
      {field("message", "Message", (p) => (
        <textarea {...p} rows={5} maxLength={MESSAGE_MAX} className={cn(fieldClass, "min-h-36 resize-y border-rule-strong")} />
      ))}

      {/* Honeypot: hidden from people and assistive tech, tempting to form bots. */}
      <div aria-hidden="true" className="visually-hidden">
        <label>
          Leave this field empty
          <input type="text" name="_gotcha" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>
      <input type="hidden" name="_subject" value="Message from kushalkv.vercel.app" />

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <button type="submit" className={buttonClass("primary")} disabled={status.kind === "sending"}>
          {status.kind === "sending" ? "Sending…" : "Send"}
        </button>
        <p role="status" aria-live="polite" className="min-h-5 text-sm">
          {status.kind === "sent" ? <span className="text-p2">Sent. Thanks for writing.</span> : null}
          {status.kind === "error" ? (
            <span className="text-p1">
              That didn&apos;t go through{status.detail ? ` (${status.detail})` : ""}. Try again, or write to{" "}
              <a href={`mailto:${profile.email}`} className="underline underline-offset-[0.2em]">
                {profile.email}
              </a>
              .
            </span>
          ) : null}
        </p>
      </div>
    </form>
  );
}
