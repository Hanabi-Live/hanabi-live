// The scripts that "uiScreenshots.ts" runs in the page. Playwright sends each function to the page
// as its source code, so a function must not use an import or a value from outside itself.

/**
 * The page's record of the animations that started while it loaded (see `recordLoadAnimations`).
 */
interface LoadAnimations {
  recording: boolean;
  readonly animations: Array<{
    readonly element: Element;
    readonly animation: Animation;
  }>;
}

/**
 * Runs in the page, before its scripts. Records each element that starts an animation while the
 * page loads, until `getLoadAnimations` stops it. An animation such as a fade or a flip says that
 * something just happened, so it must not play when a screen opens on it.
 */
export function recordLoadAnimations(): void {
  const record: LoadAnimations = {
    recording: true,
    animations: [],
  };
  Object.assign(globalThis, { loadAnimations: record });
  const original = Object.getOwnPropertyDescriptor(Element.prototype, "animate")
    ?.value as Element["animate"];
  Element.prototype.animate = function animate(
    this: Element,
    ...args: Parameters<Element["animate"]>
  ) {
    const animation = original.apply(this, args);
    if (record.recording) {
      record.animations.push({
        element: this,
        animation,
      });
    }
    return animation;
  };
}

/**
 * Runs in the page. Stops `recordLoadAnimations`, and describes each element that started an
 * animation while the page loaded, unless the element has the given attribute. An animation that
 * was canceled at once never showed, such as the second run of an effect that React's strict mode
 * makes in development.
 */
export function getLoadAnimations(allowedAttribute: string): readonly string[] {
  const record = (globalThis as unknown as { loadAnimations?: LoadAnimations })
    .loadAnimations;
  if (record === undefined) {
    return [];
  }
  record.recording = false;
  const descriptions = record.animations
    .filter(
      ({ element, animation }) =>
        animation.playState !== "idle"
        && !element.hasAttribute(allowedAttribute),
    )
    .map(({ element }) => {
      const attributes = [...element.attributes]
        .filter(
          (attribute) =>
            attribute.name.startsWith("data-")
            || attribute.name.startsWith("aria-")
            || attribute.name === "id",
        )
        .map((attribute) => `${attribute.name}="${attribute.value}"`);
      const text = element.textContent.trim().slice(0, 40);
      return `<${[element.tagName.toLowerCase(), ...attributes].join(" ")}>${text}`;
    });
  return [...new Set(descriptions)];
}

/** Runs in the page. Shows the dark theme, as the "Dark mode" setting does. */
export function showDarkTheme(): void {
  document.documentElement.dataset["theme"] = "dark";
}

/**
 * Runs in the page. Reads the computed styles of every rendered element and its generated content.
 * Custom properties are left out, because the properties that use them show their effect. The first
 * call keeps them in the page. The second call returns how its styles differ from the kept ones, so
 * that the styles themselves never leave the page.
 */
export function compareStyles(compare: boolean): readonly string[] {
  type Styles = Record<string, Record<string, string>>;
  const store = globalThis as unknown as { uiScreenshotsStyles?: Styles };
  const styles: Styles = {};
  // eslint-disable-next-line unicorn/consistent-function-scoping -- This runs in the page.
  function getPath(element: Element): string {
    const parts: string[] = [];
    for (
      // eslint-disable-next-line unicorn/no-null -- The DOM returns `null`.
      let current: Element | null = element;
      current !== null && current !== document.documentElement;
      current = current.parentElement
    ) {
      const index =
        current.parentElement === null
          ? 0
          : [...current.parentElement.children].indexOf(current);
      const id = current.id === "" ? "" : `#${current.id}`;
      parts.push(`${current.tagName.toLowerCase()}${id}:${index}`);
    }
    return parts.toReversed().join(" > ");
  }
  for (const element of [
    document.documentElement,
    ...document.querySelectorAll("body *"),
  ]) {
    if (!element.checkVisibility()) {
      continue;
    }
    for (const pseudo of [undefined, "::before", "::after"]) {
      const computed = getComputedStyle(element, pseudo);
      if (
        pseudo !== undefined
        && (computed.content === "none" || computed.content === "normal")
      ) {
        continue;
      }
      const properties: Record<string, string> = {};
      for (const property of computed) {
        if (!property.startsWith("--")) {
          properties[property] = computed.getPropertyValue(property);
        }
      }
      styles[`${getPath(element)}${pseudo ?? ""}`] = properties;
    }
  }

  const kept = store.uiScreenshotsStyles;
  if (!compare || kept === undefined) {
    store.uiScreenshotsStyles = styles;
    return [];
  }
  delete store.uiScreenshotsStyles;
  const differences: string[] = [];
  for (const [key, properties] of Object.entries(kept)) {
    const other = styles[key];
    if (other === undefined) {
      differences.push(`${key}: only with the current stylesheets`);
      continue;
    }
    for (const [property, value] of Object.entries(properties)) {
      if (other[property] !== value) {
        differences.push(
          `${key} ${property}: ${String(other[property])} -> ${value}`,
        );
      }
    }
  }
  for (const key of Object.keys(styles)) {
    if (kept[key] === undefined) {
      differences.push(`${key}: only with the compared stylesheets`);
    }
  }
  return differences;
}

/**
 * Runs in the page. In the wide layout of the New UI, returns the tops of the hands, the play
 * stacks, and the discard pile, which must line up. Returns `undefined` on any other screen.
 */
export function getColumnTops():
  | {
      readonly hands: number;
      readonly stacks: number;
      readonly discardPile: number;
    }
  | undefined {
  if (document.querySelector("[data-phone-layout]") !== null) {
    return undefined;
  }
  const hand = document.querySelector("[data-hand]");
  // The first child of the stacks' box holds the stacks. The box itself has no outline.
  const stacks = document.querySelector("[data-play-stacks] > div");
  const discardPile = document.querySelector("[data-discard-pile]");
  if (hand === null || stacks === null || discardPile === null) {
    return undefined;
  }
  return {
    hands: hand.getBoundingClientRect().top,
    stacks: stacks.getBoundingClientRect().top,
    discardPile: discardPile.getBoundingClientRect().top,
  };
}

/**
 * Runs in the page. Whether the New UI's bar along the bottom of the screen has a second row, for
 * the replay controls. Outside the phone layout, the bar must keep one row: when it has no room for
 * one, the status panel in the right column shows instead.
 */
export function hasTwoRowBar(): boolean {
  const bar = document.querySelector("footer[data-own-row]");
  return bar !== null && bar.closest("[data-phone-layout]") === null;
}

/**
 * Runs in the page. Returns each element that sticks out of a box that it is in, such as a button
 * past the edge of a panel. A box is an element that is not inline, that shows its edges with a
 * background or a border, and that lets its content overflow. (A box that clips or scrolls its
 * content means to.) An element that is positioned, or that is in a positioned element inside the
 * box, is placed on purpose, such as a menu or a token that overhangs a card, so it does not count.
 * Neither does an element with a negative margin or a relative offset, or the option of a select,
 * which shows in the select's list. `tolerance` is in CSS pixels.
 */
export function getOverflows(tolerance: number): readonly string[] {
  // eslint-disable-next-line unicorn/consistent-function-scoping -- This runs in the page.
  function pixels(value: string): number {
    return Number(value.replace(/px$/u, ""));
  }

  /** Names an element for the report: its tag, its ID or label, and the start of its text. */
  // eslint-disable-next-line unicorn/consistent-function-scoping -- This runs in the page.
  function describe(element: Element): string {
    const id = element.id === "" ? "" : `#${element.id}`;
    const label = element.getAttribute("aria-label");
    if (label !== null) {
      return `<${element.tagName.toLowerCase()}${id}> [${label}]`;
    }
    const text = element.textContent.trim().replaceAll(/\s+/gu, " ");
    const name = text === "" ? "" : ` "${text.slice(0, 30)}"`;
    return `<${element.tagName.toLowerCase()}${id}>${name}`;
  }

  function isBox(style: CSSStyleDeclaration): boolean {
    const background =
      style.backgroundImage !== "none"
      || !/^(?:transparent|rgba\([^)]*,\s*0\))$/u.test(style.backgroundColor);
    const border = ["top", "right", "bottom", "left"].some(
      (side) =>
        style.getPropertyValue(`border-${side}-style`) !== "none"
        && pixels(style.getPropertyValue(`border-${side}-width`)) > 0,
    );
    // An inline element's box is only its line of text, so an image or a button in the line can be
    // taller than it.
    return (
      style.display !== "inline"
      && (background || border)
      && style.overflowX === "visible"
      && style.overflowY === "visible"
    );
  }

  /** Whether an element is placed on purpose, so that it may stick out of its box. */

  function isPlaced(style: CSSStyleDeclaration): boolean {
    // A negative margin moves an element past its neighbors, such as the image of a pip with a
    // shadow, which is larger than the pip. A relative offset moves it from its place, such as a
    // close button that sits higher.
    const negativeMargin = [
      style.marginTop,
      style.marginRight,
      style.marginBottom,
      style.marginLeft,
    ].some((margin) => pixels(margin) < 0);
    const offset =
      style.position === "relative"
      && [style.top, style.right, style.bottom, style.left].some(
        (value) => value !== "auto" && pixels(value) !== 0,
      );
    return (
      style.position === "absolute"
      || style.position === "fixed"
      || negativeMargin
      || offset
    );
  }

  const overflows: string[] = [];

  /**
   * Checks the elements in `parent` against `box`, and the elements in them. What an element clips
   * does not count, but its own edges do.
   */
  function check(parent: Element, box: Element, outer: DOMRect) {
    for (const element of parent.children) {
      const style = getComputedStyle(element);
      if (
        style.display === "none"
        || isPlaced(style)
        || element instanceof HTMLOptionElement
      ) {
        continue;
      }
      const rect = element.getBoundingClientRect();
      const sides = {
        left: outer.left - rect.left,
        top: outer.top - rect.top,
        right: rect.right - outer.right,
        bottom: rect.bottom - outer.bottom,
      };
      const past = Object.entries(sides)
        .filter(([, distance]) => distance > tolerance)
        .map(([side, distance]) => `${distance.toFixed(1)}px on the ${side}`);
      if (
        past.length > 0
        && style.visibility !== "hidden"
        && rect.width > 0
        && rect.height > 0
      ) {
        overflows.push(
          `${describe(element)} sticks out of ${describe(box)} by ${past.join(" and ")}.`,
        );
      }
      if (style.overflowX === "visible" && style.overflowY === "visible") {
        check(element, box, outer);
      }
    }
  }

  for (const box of document.body.querySelectorAll("*")) {
    if (!isBox(getComputedStyle(box))) {
      continue;
    }
    const outer = box.getBoundingClientRect();
    if (outer.width > 0 && outer.height > 0) {
      check(box, box, outer);
    }
  }
  return overflows;
}

/**
 * Runs in the page. Returns each button that makes a scroll area overflow when it is pressed. A
 * pressed button moves down by "--button-press-depth". In a scroll area that has no room for the
 * move, a press shows a scroll bar, which makes the area narrower and can wrap its content again.
 * The page itself counts as a scroll area.
 */
export function getPressOverflows(): readonly string[] {
  const depth = getComputedStyle(document.documentElement)
    .getPropertyValue("--button-press-depth")
    .trim();
  if (depth === "") {
    return [
      'The page has no "--button-press-depth", so the press check cannot run.',
    ];
  }
  const buttons = document.querySelectorAll<HTMLElement>(
    "button:enabled, input[type='submit']:enabled, input[type='button']:enabled, .button:not(.disabled, .alt)",
  );
  const overflows = new Set<string>();
  for (const button of buttons) {
    const rect = button.getBoundingClientRect();
    if (
      rect.width === 0
      || rect.height === 0
      || getComputedStyle(button).visibility === "hidden"
    ) {
      continue;
    }

    // Only a scroll area that does not overflow yet would show a new scroll bar.
    const areas: Element[] = [];
    for (
      let area = button.parentElement;
      area !== null;
      area = area.parentElement
    ) {
      const { overflowY } = getComputedStyle(area);
      if (
        (overflowY === "auto" || overflowY === "scroll")
        && area.scrollHeight <= area.clientHeight
      ) {
        areas.push(area);
      }
    }
    const page = document.scrollingElement;
    if (page !== null && page.scrollHeight <= page.clientHeight) {
      areas.push(page);
    }

    const { transition, translate } = button.style;
    button.style.transition = "none";
    button.style.translate = `0 ${depth}`;
    for (const area of areas) {
      if (area.scrollHeight <= area.clientHeight) {
        continue;
      }
      const label =
        button.getAttribute("aria-label")
        ?? button.textContent.trim().replaceAll(/\s+/gu, " ").slice(0, 30);
      const name = `<${area.tagName.toLowerCase()}${area.id === "" ? "" : `#${area.id}`}>`;
      overflows.add(
        `A press of "${label}" makes ${name} overflow by ${area.scrollHeight - area.clientHeight}px.`,
      );
    }
    button.style.translate = translate;
    button.style.transition = transition;
  }
  return [...overflows];
}
