import { vi } from "vitest";

/** The text tooltips that are open, such as error tooltips, by the ID of their element. */
export const openTooltipTexts = new Map<string, string>();

/**
 * A stand-in for the site's tooltip in a test. Mock "Tooltip.ts" with it. An open text tooltip is
 * in `openTooltipTexts`, and an open menu is in the page.
 */
export class FakeTooltip {
  private readonly id: string;
  private content: Node | string;
  isOpen = false;
  // The tests do not check the tooltips that open on hover.
  readonly openOnHover = vi.fn();

  constructor(anchor: HTMLElement, options: { content: Node | string }) {
    this.id = anchor.id;
    this.content = options.content;
  }

  setContent(content: string): void {
    this.content = content;
  }

  open(): void {
    this.isOpen = true;
    if (typeof this.content === "string") {
      openTooltipTexts.set(this.id, this.content);
    } else {
      document.body.append(this.content);
    }
  }

  openUntilClickElsewhere(): void {
    this.open();
  }

  openOnSide(): void {
    this.open();
  }

  close(): void {
    this.isOpen = false;
    if (typeof this.content === "string") {
      openTooltipTexts.delete(this.id);
    } else {
      (this.content as ChildNode).remove();
    }
  }

  destroy(): void {
    this.close();
  }
}
