import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { applyCornerStyle, CORNER_STYLES, parseCornerStyle } from "@/lib/preferences/corners";
import { CornerStylePicker } from "@/components/settings/CornerStylePicker";

describe("corner style", () => {
  it("accepts only known ids", () => {
    for (const c of CORNER_STYLES) expect(parseCornerStyle(c.id)).toBe(c.id);
    expect(parseCornerStyle("bogus")).toBeNull();
    expect(parseCornerStyle(null)).toBeNull();
  });

  it("puts the style on the page and removes it for the default", () => {
    const undo = applyCornerStyle("crisp");
    expect(document.documentElement.dataset.corners).toBe("crisp");
    applyCornerStyle("squircle");
    expect(document.documentElement.dataset.corners).toBeUndefined();
    undo();
  });

  it("lists every style and marks the default as chosen", async () => {
    render(<CornerStylePicker />);
    expect(screen.getAllByRole("radio")).toHaveLength(CORNER_STYLES.length);
    expect(screen.getByRole("radio", { name: /^Smooth(?!,).*default/i })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(screen.getByRole("radio", { name: /^Crisp/ }));
    expect(screen.getByRole("radio", { name: /^Crisp/ })).toHaveAttribute("aria-checked", "true");
  });
});
