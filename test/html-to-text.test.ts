import { describe, expect, it } from "vitest";
import { htmlToText } from "../src/html-to-text.js";
import { fixtureText } from "./helpers.js";

describe("htmlToText", () => {
  it("drops scripts, styles, comments and the hidden inline XBRL header", () => {
    const html = `<html><head><title>x</title><style>p{}</style></head><body>
      <div style="display:none"><ix:header><ix:hidden>secret-xbrl</ix:hidden></ix:header></div>
      <script>alert(1)</script><!-- note --><p>Visible</p></body></html>`;
    expect(htmlToText(html)).toBe("Visible");
  });

  it("puts each block on its own line and keeps table rows on one line", () => {
    const html = "<p>First</p><p>Second</p><table><tr><td>Revenue</td><td>$100</td></tr></table>";
    expect(htmlToText(html)).toBe("First\nSecond\nRevenue\t$100");
  });

  it("decodes named and numeric entities", () => {
    expect(htmlToText("<p>AT&amp;T&#160;&#8217;s &#x201C;Q4&#x201D; &lt;b&gt;&nbsp;x</p>")).toBe(
      "AT&T ’s “Q4” <b> x",
    );
  });

  it("converts a real EDGAR 8-K", () => {
    const text = htmlToText(fixtureText("aapl-20261102.htm"));
    expect(text).toContain("FORM 8-K");
    expect(text).toContain("Apple Inc.");
    expect(text).toContain("Item 2.02");
    expect(text).not.toMatch(/<[a-z][^>]*>/i);
  });
});
