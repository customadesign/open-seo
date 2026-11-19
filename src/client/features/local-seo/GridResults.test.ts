import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GridRunState } from "./GridRunState";

describe("stored grid visibility", () => {
  it("explains an empty completed run", () => {
    expect(
      renderToStaticMarkup(
        createElement(GridRunState, {
          status: "completed",
          completed: 0,
          total: 25,
        }),
      ),
    ).toContain("No cells were stored");
  });
  it("shows partial progress and the provider error", () => {
    const markup = renderToStaticMarkup(
      createElement(GridRunState, {
        status: "failed",
        completed: 7,
        total: 25,
        error: "Timed out",
      }),
    );
    expect(markup).toContain("7 of 25");
    expect(markup).toContain("Timed out");
  });
});

it("shows a retryable stalled run after the polling window", () => {
  const html = renderToStaticMarkup(
    createElement(GridRunState, {
      status: "running",
      completed: 3,
      total: 25,
      stuck: true,
    }),
  );
  expect(html).toContain("This run looks stuck");
});
