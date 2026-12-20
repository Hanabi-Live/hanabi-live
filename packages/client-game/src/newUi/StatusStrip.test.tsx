// @vitest-environment jsdom

import { store } from "@hanabi-live/client-core/store.ts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@hanabi-live/client-core/modals.ts", () => ({
  isModalVisible: () => false,
}));
vi.mock("@hanabi-live/client-core/utils.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  copyStringToClipboard: vi.fn(async () => {
    await Promise.resolve();
  }),
}));
const { copyStringToClipboard } =
  await import("@hanabi-live/client-core/utils.ts");
const { getPaddingOverlap, StatusStrip } = await import("./StatusStrip.tsx");

/** A stand-in for jsdom, which has no layout. So nothing changes size. */
class NoResizeObserver {
  readonly observe = vi.fn();
  readonly disconnect = vi.fn();
}

/** Gives the component the store, which it reads the settings from. */
function StoreProvider({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return <Provider store={store}>{children}</Provider>;
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderStrip(score: number, maxScore: number, hardVariant = false) {
  return render(
    <StatusStrip
      chatButton={undefined}
      clueLog={undefined}
      colorblindMode={false}
      efficiencyModified={false}
      efficiencyStats={{
        cardsGotten: 0,
        cardsGottenByNotes: undefined,
        modifier: undefined,
        modified: false,
        potentialCluesLost: 0,
        currentEfficiency: undefined,
        cardsNotGotten: 0,
        cluesStillUsableNotRounded: undefined,
        futureEfficiency: undefined,
        spareClues: undefined,
      }}
      futureEfficiency="-"
      getGameInfoTooltip={() => ""}
      hardVariant={hardVariant}
      logTab="clue-log-tab"
      minEfficiency="1.00"
      mode={undefined}
      onEfficiencyClick={vi.fn<() => void>()}
      onLobby={vi.fn<() => void>()}
      onLogTab={vi.fn<() => void>()}
      pace="-"
      paceColor={undefined}
      panel={false}
      phoneLayout
      progress={{
        lastTurn: undefined,
        lowScorePhase: false,
        maxScore,
        numSuits: 5,
        onTurnClick: vi.fn<() => void>(),
        score,
        scoreLabel: "Score",
        turn: 1,
        turnTooltip: "",
      }}
      replayControls={undefined}
      replayToggle={undefined}
      tableMenu={undefined}
      variantName="No Variant"
      viewAsMenu={undefined}
    />,
    { wrapper: StoreProvider },
  );
}

describe("StatusStrip", () => {
  // The invisible "10 / 29" that holds the score's space has its own maximum. The drop of the
  // maximum score once covered that copy instead of the maximum on the screen, so that the old and
  // the new maximum overlapped.
  test("the animations find the maximum score on the screen", () => {
    const { container } = renderStrip(0, 29);
    const maxScores = container.querySelectorAll(
      ":scope [data-score] [data-out-of-max]",
    );
    expect(maxScores).toHaveLength(1);
    expect(maxScores[0]?.closest("[aria-hidden]")).toBeNull();
    expect(maxScores[0]?.textContent).toBe("/ 29");
  });

  test("the copy button copies the name of the variant", () => {
    // A tooltip opens as a popover, which jsdom does not have.
    HTMLElement.prototype.showPopover = vi.fn<() => void>();
    HTMLElement.prototype.hidePopover = vi.fn<() => void>();
    renderStrip(10, 25);
    fireEvent.click(
      screen.getByRole("button", { name: "Copy the name of the variant" }),
    );
    expect(copyStringToClipboard).toHaveBeenCalledWith("No Variant");
  });

  // The color of a "Hard" variant marks the minimum efficiency. It once colored the slash before
  // the number too.
  test("the color of a hard variant marks only the minimum efficiency", () => {
    const { container } = renderStrip(0, 25, true);
    const colored = container.querySelectorAll<HTMLElement>(
      ":scope [data-efficiency] [data-out-of-max] [style*='color']",
    );
    expect(colored).toHaveLength(1);
    expect(colored[0]?.textContent).toBe("1.00");
  });
});

function rect(left: number, right: number): DOMRect {
  return {
    left,
    right,
    width: right - left,
  } as DOMRect;
}

// Safari 26 rounds the width of the bar's contents up to a whole pixel. Contents that reached 0.01
// CSS pixels into the right padding then counted as a pixel, so the replay controls got a row of
// their own. These are the sizes from a 3184px window, where the screen is zoomed by 1.75.
test("the bar ignores contents that reach a fraction of a pixel into its padding", () => {
  const footer = document.createElement("div");
  footer.style.paddingRight = "25.666668px";
  const child = document.createElement("div");
  footer.append(child);
  // The computed style has the padding only when the bar is in the page.
  document.body.append(footer);
  const scale = 3184 / 1819;
  footer.getBoundingClientRect = () => rect(0, 3184);
  child.getBoundingClientRect = () =>
    rect(2530, (1819 - 25.666668 + 0.01) * scale);
  Object.defineProperties(footer, {
    offsetWidth: {
      value: 1819,
    },
    clientWidth: {
      value: 1819,
    },
    scrollWidth: {
      value: 1820,
    },
  });
  expect(getPaddingOverlap(footer)).toBeCloseTo(0.01);
  footer.remove();
});
