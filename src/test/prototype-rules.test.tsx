import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ManualReviewControl, ProviderErrorState } from "@/components/SignalEvidence";
import { PositionSizingCalculator } from "@/components/PositionSizingCalculator";
import { PHASE_VERDICT, analyzeVolumeProfile, appendReview, buildTimeframeEvidence, getDefaultCandidateSortDirection, unknownVerdict, filterAndRankCandidates, summarizeDataHealth } from "@/domain";
import { HttpApexLedgerService, MockApexLedgerService, resetApexLedgerService, setApexLedgerService } from "@/services";

afterEach(() => { resetApexLedgerService(); vi.unstubAllGlobals(); localStorage.clear(); });

describe("Undecided 4PS prototype rules", () => {
  it("D-003 dry-up stays UNKNOWN even at a measured 100% drop", () => {
    const bars = Array.from({ length: 25 }, (_, i) => ({ time: String(i), open: 10, high: 10, low: 10, close: 10, volume: i < 20 ? 100 : 0 }));
    const result = analyzeVolumeProfile(bars, "unknown", 10);
    expect(result.baseDryUpPct).toBe(100);
    expect(result.dryUpVerdict).toEqual(unknownVerdict("D-003"));
  });
  it("D-003 breakout stays UNKNOWN at a measured 10x volume", () => {
    const result = analyzeVolumeProfile([], "breakout", 10);
    expect(result.currentVolumeRatio).toBe(10);
    expect(result.breakoutVerdict).toEqual(unknownVerdict("D-003"));
  });
  it("Phase 1–4 carry D-001…D-004 UNKNOWN verdicts", () => {
    expect(PHASE_VERDICT.status).toBe("unknown");
    expect(PHASE_VERDICT.decisionIds).toEqual(["D-001", "D-002", "D-003", "D-004"]);
  });
  it("D-012 Bear keeps strongest-first long ranking and disallows new entries", async () => {
    const service = new MockApexLedgerService(null);
    const regime = await service.setSimulatedRegime("bear");
    const snapshot = await service.getScreenerSnapshot();
    expect(regime.allowedDirection).toBe("none");
    expect(regime.headline).toContain("D-012");
    expect(getDefaultCandidateSortDirection("bear")).toBe("desc");
    expect(snapshot.candidates.every((c) => c.technical.direction === "long")).toBe(true);
    expect(snapshot.candidates.map((c) => c.relativeStrength.composite)).toEqual(snapshot.candidates.map((c) => c.relativeStrength.composite).sort((a, b) => b - a));
  });
  it("D-013 short input is rejected independently of disabled UI", async () => {
    const service = new MockApexLedgerService(null);
    await expect(service.addPosition({ symbol: "TEST", name: "Test", direction: "short", entryPrice: 100, initialStopLoss: 110, shares: 5 })).rejects.toThrow("D-013");
  });
  it("D-013 short control is disabled even with a short prefill", () => {
    render(<PositionSizingCalculator accountEquity={1000} defaultRiskPct={1} prefill={{ direction: "short" }} onSubmitPosition={vi.fn()} />);
    const short = screen.getByRole("button", { name: /Short · not approved/ });
    expect(short).toBeDisabled();
    fireEvent.click(short);
    expect(short).toBeDisabled();
  });
  it("D-009 trailing stop reports measured prices but never a violation verdict", async () => {
    const service = new MockApexLedgerService(null);
    const p = await service.addPosition({ symbol: "TEST", name: "Test", direction: "long", entryPrice: 100, initialStopLoss: 90, shares: 5 });
    await service.updateTrailingStop(p.id, 110);
    const alert = (await service.getDecisionAlerts()).find((a) => a.id === `trailing-stop-${p.id}`);
    expect(alert?.verdict).toEqual(unknownVerdict("D-009"));
    expect(alert?.description).toContain("price $100.00, trailing stop $110.00");
  });
  it("manual reviews require a reason even for Unknown", () => {
    expect(() => appendReview([], { symbol: "AXON", signal: "phase", status: "unknown", reason: "  " }, "2026-12-09T09:12:00Z", "one")).toThrow("reason");
  });
  it("manual review edits append Pass / Fail / Unknown history and survive reload", async () => {
    const first = new MockApexLedgerService(localStorage);
    const before = await first.getCandidate("AXON");
    for (const status of ["pass", "fail", "unknown"] as const) {
      await first.appendManualReview({ symbol: "AXON", signal: "phase", status, reason: `Evidence ${status}` });
    }
    const reloaded = new MockApexLedgerService(localStorage);
    const all = await reloaded.getManualReviews("AXON");
    expect(all.map((r) => r.status)).toEqual(["pass", "fail", "unknown"]);
    expect(all.every((r) => Number.isFinite(Date.parse(r.createdAt)) && r.reviewer === "Local reviewer")).toBe(true);
    expect((await reloaded.getCandidate("AXON"))?.technical).toEqual(before?.technical);
  });
  it("reason-required review control records and reads back actual user input", async () => {
    setApexLedgerService(new MockApexLedgerService(localStorage));
    render(<QueryClientProvider client={new QueryClient()}><ManualReviewControl symbol="AXON" signal="dry-up" label="Volume dry-up" /></QueryClientProvider>);
    expect(screen.getByRole("button", { name: "Record review" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Pass" }));
    fireEvent.change(screen.getByLabelText("Volume dry-up review reason"), { target: { value: "Reviewed measured volume" } });
    fireEvent.click(screen.getByRole("button", { name: "Record review" }));
    await waitFor(() => expect(screen.getByRole("list", { name: "Volume dry-up review history" }).textContent).toContain("Reviewed measured volume"));
    const service = new MockApexLedgerService(localStorage);
    expect((await service.getManualReviews("AXON"))[0]?.status).toBe("pass");
  });
  it("timeframe evidence is ordered Monthly then Weekly then Daily", async () => {
    const c = await new MockApexLedgerService(null).getCandidate("AXON");
    if (!c) throw new Error("Missing AXON fixture");
    expect(buildTimeframeEvidence(c).map((e) => e.timeframe)).toEqual(["monthly", "weekly", "daily"]);
  });
  it("domain ranking filters shorts even when called in Bear", async () => {
    const service = new MockApexLedgerService(null);
    const long = await service.getCandidate("AXON");
    const short = await service.getCandidate("WOLF");
    if (!long || !short) throw new Error("Missing fixtures");
    expect(filterAndRankCandidates([short, long], "bear").map((c) => c.symbol)).toEqual(["AXON"]);
  });
  it("Data Health measures missing weekdays and stale bars without inventing prices", () => {
    const bars = ["2026-12-07", "2026-12-09"].map((time) => ({ time, open: 10, high: 11, low: 9, close: 10, volume: 100 }));
    const result = summarizeDataHealth("TEST", bars, { source: "Test provider", mode: "live", asOf: "2026-12-09T21:00:00Z", isAdjusted: false, isStale: false, timeframe: "daily" }, Date.parse("2026-12-11T21:00:00Z"));
    expect(result.missingBars).toBe(1);
    expect(result.staleBars).toBe(2);
    expect(result.lastBarDate).toBe("2026-12-09");
  });
  it("provider error state preserves reason/source/time with no mock substitution", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Provider unavailable", { status: 503 })));
    const http = new HttpApexLedgerService("https://provider.test");
    await expect(http.marketData.getQuote("AXON")).rejects.toThrow("503");
    render(<ProviderErrorState source="Provider test" asOf="2026-12-09T09:00:00Z" reason="503 Provider unavailable" />);
    expect(screen.getByRole("alert").textContent).toContain("503 Provider unavailable");
    expect(screen.getByRole("alert").textContent).toContain("Provider test");
    expect(screen.getByRole("alert").textContent).toContain("No simulated data is substituted");
  });
  it("Data Health retains failing symbol as an error row instead of synthetic history", async () => {
    const mock = new MockApexLedgerService(null);
    vi.spyOn(mock.marketData, "getOhlcv").mockRejectedValue(new Error("Provider unavailable"));
    const rows = await mock.getDataHealth();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.error === "Provider unavailable" && r.lastBarDate === null)).toBe(true);
  });
});
