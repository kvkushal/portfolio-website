import { describe, expect, it } from "vitest";
import { firstInvalid, formspreeMessage, MESSAGE_MAX, validateContact } from "./contact";

const ok = { name: "Asha", email: "asha@example.com", message: "Hello" };

describe("validateContact", () => {
  it("accepts a complete message", () => {
    expect(validateContact(ok)).toEqual({});
  });

  it("requires every field and trims whitespace", () => {
    const e = validateContact({ name: "  ", email: "", message: "\n" });
    expect(Object.keys(e).sort()).toEqual(["email", "message", "name"]);
    expect(firstInvalid(e)).toBe("name");
  });

  it("checks the email shape loosely", () => {
    expect(validateContact({ ...ok, email: "asha@" }).email).toBeDefined();
    expect(validateContact({ ...ok, email: "asha@example" }).email).toBeDefined();
    expect(validateContact({ ...ok, email: " asha@mail.example.org " }).email).toBeUndefined();
  });

  it("caps the message length", () => {
    expect(validateContact({ ...ok, message: "x".repeat(MESSAGE_MAX + 1) }).message).toMatch(/4,000/);
    expect(firstInvalid(validateContact({ ...ok, message: "" }))).toBe("message");
  });
});

describe("formspreeMessage", () => {
  it("reads the first error", () => {
    expect(formspreeMessage({ errors: [{ message: "Form not found" }] })).toBe("Form not found");
  });

  it("ignores anything else", () => {
    expect(formspreeMessage(null)).toBeNull();
    expect(formspreeMessage({ ok: true })).toBeNull();
    expect(formspreeMessage({ errors: "nope" })).toBeNull();
    expect(formspreeMessage({ errors: [{ code: 1 }] })).toBeNull();
  });
});
