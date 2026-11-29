import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { OhlcvBar, TradeDirection } from "@/services";

interface PriceLineOverlay {
  price: number;
  label: string;
  tone: "breakout" | "stop";
}

interface TradingViewChartProps {
  symbol: string;
  dailyBars: OhlcvBar[];
  weeklyBars: OhlcvBar[];
  height?: number;
  defaultTimeframe?: "daily" | "weekly";
  direction?: TradeDirection;
  priceLines?: PriceLineOverlay[];
}

export function TradingViewChart({
  symbol,
  dailyBars,
  weeklyBars,
  height = 320,
  defaultTimeframe = "daily",
  direction = "long",
  priceLines = [],
}: TradingViewChartProps) {
  const [timeframe, setTimeframe] = useState<"daily" | "weekly">(defaultTimeframe);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const bars = timeframe === "daily" ? dailyBars : weeklyBars;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || bars.length === 0) return;

    let disposed = false;
    let cleanup: (() => void) | undefined;

    void import("lightweight-charts").then((lw) => {
      if (disposed || !el) return;

      const chart = lw.createChart(el, {
        width: el.clientWidth || 640,
        height,
        layout: {
          background: { type: lw.ColorType.Solid, color: "#ffffff" },
          textColor: "#475569",
          fontFamily: "IBM Plex Mono, ui-monospace, monospace",
          fontSize: 11,
        },
        grid: {
          vertLines: { color: "#eef2f6" },
          horzLines: { color: "#eef2f6" },
        },
        rightPriceScale: { borderColor: "#e2e8f0" },
        timeScale: { borderColor: "#e2e8f0", timeVisible: false },
        crosshair: { mode: 1 },
      });

      const candleSeries = chart.addSeries(lw.CandlestickSeries, {
        upColor: "#14866d",
        downColor: "#c93b2b",
        borderUpColor: "#14866d",
        borderDownColor: "#c93b2b",
        wickUpColor: "#14866d",
        wickDownColor: "#c93b2b",
      });

      candleSeries.setData(
        bars.map((b) => ({
          time: b.time,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        })),
      );

      const volumeSeries = chart.addSeries(lw.HistogramSeries, {
        priceFormat: { type: "volume" },
        priceScaleId: "",
      });
      volumeSeries.priceScale().applyOptions({
        scaleMargins: { top: 0.8, bottom: 0 },
      });
      volumeSeries.setData(
        bars.map((b, index) => {
          const referenceBars = bars.slice(Math.max(0, index - 50), index);
          const averageVolume =
            referenceBars.length > 0
              ? referenceBars.reduce((sum, bar) => sum + bar.volume, 0) / referenceBars.length
              : 0;
          const ratio = averageVolume > 0 ? b.volume / averageVolume : 1;
          const isSpike = ratio >= 1.5;
          const isDryUp = ratio <= 0.75;
          const color = isSpike
            ? direction === "short"
              ? "rgba(201, 59, 43, 0.78)"
              : "rgba(20, 134, 109, 0.78)"
            : isDryUp
              ? "rgba(180, 123, 30, 0.58)"
              : b.close >= b.open
                ? "rgba(20, 134, 109, 0.28)"
                : "rgba(201, 59, 43, 0.28)";
          return { time: b.time, value: b.volume, color };
        }),
      );

      const ma50Data = bars
        .filter((b): b is OhlcvBar & { ma50: number } => typeof b.ma50 === "number")
        .map((b) => ({ time: b.time, value: b.ma50 }));
      if (ma50Data.length > 0) {
        const ma50Series = chart.addSeries(lw.LineSeries, {
          color: "#224d8c",
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        ma50Series.setData(ma50Data);
      }

      const ma200Data = bars
        .filter((b): b is OhlcvBar & { ma200: number } => typeof b.ma200 === "number")
        .map((b) => ({ time: b.time, value: b.ma200 }));
      if (ma200Data.length > 0) {
        const ma200Series = chart.addSeries(lw.LineSeries, {
          color: "#b47b1e",
          lineWidth: 2,
          lineStyle: lw.LineStyle.Dashed,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        ma200Series.setData(ma200Data);
      }

      for (const line of priceLines) {
        candleSeries.createPriceLine({
          price: line.price,
          color: line.tone === "breakout" ? "#14866d" : "#c93b2b",
          lineWidth: 1,
          lineStyle: lw.LineStyle.Dotted,
          axisLabelVisible: true,
          title: line.label,
        });
      }

      chart.timeScale().fitContent();

      const observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (entry && entry.contentRect.width > 0) {
          chart.applyOptions({ width: Math.floor(entry.contentRect.width) });
        }
      });
      observer.observe(el);

      cleanup = () => {
        observer.disconnect();
        chart.remove();
      };
    });

    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [bars, direction, height, priceLines]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="num font-semibold text-foreground">{symbol}</span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 bg-primary inline-block" /> 50 MA
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 border-t-2 border-dashed border-sideways inline-block" /> 200 MA
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-sideways/70 inline-block" /> Volume dry-up
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className={`h-2 w-2 rounded-sm inline-block ${direction === "short" ? "bg-bear" : "bg-bull"}`}
            />
            ≥1.5x spike
          </span>
        </div>
        <div className="inline-flex rounded-md border border-border bg-surface p-0.5">
          <Button
            type="button"
            size="sm"
            variant={timeframe === "daily" ? "default" : "ghost"}
            className="h-6 px-2.5 text-xs"
            onClick={() => setTimeframe("daily")}
          >
            Daily
          </Button>
          <Button
            type="button"
            size="sm"
            variant={timeframe === "weekly" ? "default" : "ghost"}
            className="h-6 px-2.5 text-xs"
            onClick={() => setTimeframe("weekly")}
          >
            Weekly
          </Button>
        </div>
      </div>
      <div
        ref={containerRef}
        aria-label={`${symbol} ${timeframe} TradingView price chart`}
        className="w-full overflow-hidden rounded-md border border-border bg-card"
        style={{ height }}
      />
    </div>
  );
}