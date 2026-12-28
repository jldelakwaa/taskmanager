import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(new URL("../app/ui-theme.css", import.meta.url), "utf8");

function luminance(hex) {
  const [r, g, b] = hex.match(/../g).map(pair => {
    const channel = parseInt(pair, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

for (const [mode, selector] of [["light", ":root"], ["dark", 'html[data-theme="dark"]']]) {
  test(`${mode} theme keeps normal text readable on shared surfaces`, () => {
    const block = css.split(selector + " {")[1].split("}")[0];
    const colors = new Map(Array.from(block.matchAll(/--([\w-]+):\s*#([\da-f]{6});/gi),
      ([, token, hex]) => [token, luminance(hex)]));
    function check(foreground, background) {
      const a = colors.get(foreground);
      const b = colors.get(background);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      assert.ok(ratio >= 4.5, `${foreground} on ${background} measured ${ratio.toFixed(2)} to 1`);
    }
    for (const surface of ["background", "card", "secondary", "muted", "shell-sidebar", "surface-toolbar"]) {
      check("foreground", surface);
      check("muted-foreground", surface);
    }
    check("primary-foreground", "primary");
    check("primary-foreground", "primary-hover");
    check("shell-header-foreground", "shell-header");
    check("primary", "card");
  });
}
