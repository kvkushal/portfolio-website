/**
 * Contact form rules, shared by the form and its tests. The form posts to
 * Formspree (profile.contactFormEndpoint) with the same field names the old
 * site used, plus Formspree's _gotcha honeypot.
 */

export type ContactField = "name" | "email" | "message";
export type ContactErrors = Partial<Record<ContactField, string>>;

export const MESSAGE_MAX = 4000;
export const NAME_MAX = 120;

// Deliberately loose: one @, something on both sides, a dot in the domain.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateContact(values: Record<ContactField, string>): ContactErrors {
  const errors: ContactErrors = {};
  const name = values.name.trim();
  const email = values.email.trim();
  const message = values.message.trim();
  if (!name) errors.name = "Add your name.";
  else if (name.length > NAME_MAX) errors.name = `Keep the name under ${NAME_MAX} characters.`;
  if (!email) errors.email = "Add an email address so I can reply.";
  else if (!EMAIL.test(email)) errors.email = "That email address looks incomplete.";
  if (!message) errors.message = "Write a message.";
  else if (message.length > MESSAGE_MAX) errors.message = `Keep it under ${MESSAGE_MAX.toLocaleString("en-US")} characters.`;
  return errors;
}

/** The first field with an error, in form order. */
export function firstInvalid(errors: ContactErrors): ContactField | null {
  for (const f of ["name", "email", "message"] as const) if (errors[f]) return f;
  return null;
}

/** Formspree's JSON error body: { errors: [{ message }] }. */
export function formspreeMessage(body: unknown): string | null {
  if (!body || typeof body !== "object" || !("errors" in body)) return null;
  const list = (body as { errors: unknown }).errors;
  if (!Array.isArray(list)) return null;
  const first: unknown = list[0];
  if (first && typeof first === "object" && "message" in first && typeof first.message === "string") return first.message;
  return null;
}
