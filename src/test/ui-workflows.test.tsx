import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PositionSizingCalculator } from "@/components/PositionSizingCalculator";

describe("PositionSizingCalculator UI workflow", () => {
  it("computes exact share count at 1% risk and submits a valid Long position", () => {
    const onSubmit = vi.fn();
    render(
      <PositionSizingCalculator
        accountEquity={250_000}
        defaultRiskPct={1.0}
        onSubmitPosition={onSubmit}
      />,
    );

    fireEvent.change(screen.getByLabelText("Ticker"), { target: { value: "axon" } });
    fireEvent.change(screen.getByLabelText("Entry Price ($)"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Initial Stop-Loss ($)"), { target: { value: "90" } });

    expect(screen.getByTestId("calc-shares").textContent).toContain("250 sh");
    expect(screen.getByTestId("calc-dollar-risk").textContent).toContain("$2,500.00");

    fireEvent.click(screen.getByRole("button", { name: "Open Position" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        symbol: "AXON",
        direction: "long",
        entryPrice: 100,
        initialStopLoss: 90,
        shares: 250,
      }),
    );
  });

  it("shows validation alert and blocks submission when Long stop is above entry", () => {
    const onSubmit = vi.fn();
    render(
      <PositionSizingCalculator
        accountEquity={100_000}
        defaultRiskPct={1.0}
        onSubmitPosition={onSubmit}
      />,
    );

    fireEvent.change(screen.getByLabelText("Ticker"), { target: { value: "VRT" } });
    fireEvent.change(screen.getByLabelText("Entry Price ($)"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Initial Stop-Loss ($)"), { target: { value: "110" } });

    expect(screen.getByRole("alert").textContent).toContain("must be below entry price");
    expect(screen.getByRole("button", { name: "Open Position" })).toBeDisabled();
  });
});