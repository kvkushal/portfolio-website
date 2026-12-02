import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RadioText, stripMarkdown, toBlocks } from "./format";

const html = (text: string) => renderToStaticMarkup(<RadioText text={text} />);

describe("toBlocks", () => {
  it("splits paragraphs on blank lines and keeps single line breaks", () => {
    expect(toBlocks("One.\nTwo.\n\nThree.")).toEqual([
      { kind: "p", lines: ["One.", "Two."] },
      { kind: "p", lines: ["Three."] },
    ]);
  });

  it("finds bullet and numbered lists, including a list right after a line", () => {
    expect(toBlocks("He owned:\n- arm firmware\n* chest firmware\n\n1. one\n2) two")).toEqual([
      { kind: "p", lines: ["He owned:"] },
      { kind: "ul", items: ["arm firmware", "chest firmware"] },
      { kind: "ol", items: ["one", "two"] },
    ]);
  });
});

describe("stripMarkdown", () => {
  it("drops headings, emphasis and code markers", () => {
    expect(stripMarkdown("## HALO\n**369.7 ms** on *air*, see `SF9`")).toBe("HALO\n369.7 ms on air, see SF9");
  });

  it("keeps a lone asterisk and bullets", () => {
    expect(stripMarkdown("2 * 3\n* item")).toBe("2 * 3\n* item");
  });
});

describe("RadioText", () => {
  it("escapes HTML from the model", () => {
    const out = html('<img src=x onerror="alert(1)"> <script>alert(1)</script>');
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<script");
    expect(out).toContain("&lt;img");
  });

  it("links only allowlisted addresses", () => {
    const out = html(
      "Email kushalkv2004@gmail.com, see github.com/kvkushal/Project-HALO or https://www.linkedin.com/in/kushal-kv/. Not https://evil.example/phish or javascript:alert(1).",
    );
    expect(out).toContain('href="mailto:kushalkv2004@gmail.com"');
    expect(out).toContain('href="https://github.com/kvkushal/Project-HALO"');
    expect(out).toContain('href="https://www.linkedin.com/in/kushal-kv/"');
    expect(out).not.toContain("evil.example/phish\"");
    expect(out).not.toContain('href="javascript');
    expect(out.match(/<a /g)).toHaveLength(3);
  });

  it("keeps sentence punctuation outside a link", () => {
    expect(html("Mail kushalkv2004@gmail.com.")).toContain(">kushalkv2004@gmail.com</a>.");
  });

  it("links site routes and opens the resume in a new tab", () => {
    const out = html("See /work/halo and /resume/Kushal_KV_Resume.pdf, not /work/streamprobex or /admin.");
    expect(out).toContain('href="/work/halo"');
    expect(out).toMatch(/<a href="\/resume\/Kushal_KV_Resume\.pdf"[^>]* target="_blank" rel="noopener noreferrer">/);
    expect(out).not.toContain('href="/work/streamprobex"');
    expect(out).not.toContain('href="/admin"');
  });

  it("renders lists as list elements", () => {
    expect(html("- one\n- two")).toMatch(/<ul[^>]*><li>one<\/li><li>two<\/li><\/ul>/);
  });
});
