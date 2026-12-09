import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { DataProvenance } from "@/components/DataProvenance";
import { historyMetadata, type MarketDataMetadata, type MarketTimeframe, type OhlcvBar, type TradeDirection } from "@/services";

interface PriceLineOverlay {
  price: number;
  label: string;
  tone: "breakout" | "stop";
}

interface TradingViewChartProps {
  symbol: string;
  dailyBars: OhlcvBar[];
  weeklyBars: OhlcvBar[];
  monthlyBars?: OhlcvBar[] | undefined;
  metadata?: MarketDataMetadata | undefined;
  height?: number;
  defaultTimeframe?: MarketTimeframe;
  direction?: TradeDirection;
  priceLines?: PriceLineOverlay[];
}

export function TradingViewChart({
  symbol,
  dailyBars,
  weeklyBars,
  monthlyBars = [],
  metadata,
  height = 320,
  defaultTimeframe = "daily",
  direction = "long",
  priceLines = [],
}: TradingViewChartProps) {
  const [timeframe, setTimeframe] = useState<MarketTimeframe>(defaultTimeframe);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const bars = timeframe === "daily" ? dailyBars : timeframe === "weekly" ? weeklyBars : monthlyBars;
  const dataMetadata = historyMetadata(metadata, timeframe, bars);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || bars.length === 0) return;

    let disposed = false;
    let cleanup: (() => void) | undefined;

    void import("lightweight-charts").then((lw) => {
      if (disposed || !el) return;

      // Convert semantic CSS tokens to RGB for the chart library's color parser.
      const styles = getComputedStyle(document.documentElement);
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const context = canvas.getContext("2d");
      if (!context) return;
      const color = (token: string, opacity = 1) => {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = styles.getPropertyValue(`--${token}`).trim();
        context.fillRect(0, 0, 1, 1);
        const pixel = context.getImageData(0, 0, 1, 1).data;
        return `rgba(${pixel[0]}, ${pixel[1]}, ${pixel[2]}, ${opacity * ((pixel[3] ?? 255) / 255)})`;
      };

      const chart = lw.createChart(el, {
        width: el.clientWidth || 640,
        height,
        layout: {
          background: { type: lw.ColorType.Solid, color: color("card") },
          textColor: color("muted-foreground"),
          fontFamily: "IBM Plex Mono, ui-monospace, monospace",
          fontSize: 11,
        },
        grid: {
          vertLines: { color: color("border", 0.4) },
          horzLines: { color: color("border", 0.4) },
        },
        rightPriceScale: { borderColor: color("border") },
        timeScale: { borderColor: color("border"), timeVisible: false },
        crosshair: { mode: 1 },
      });

      const candleSeries = chart.addSeries(lw.CandlestickSeries, {
        upColor: color("bull"),
        downColor: color("bear"),
        borderUpColor: color("bull"),
        borderDownColor: color("bear"),
        wickUpColor: color("bull"),
        wickDownColor: color("bear"),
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
          const volumeColor = isSpike
            ? direction === "short"
              ? color("bear", 0.78)
              : color("bull", 0.78)
            : isDryUp
              ? color("sideways", 0.58)
              : b.close >= b.open
                ? color("bull", 0.28)
                : color("bear", 0.28);
          return { time: b.time, value: b.volume, color: volumeColor };
        }),
      );

      const averages = timeframe === "daily" ? ["ma20", "ma50", "ma200"] as const :
        timeframe === "weekly" ? ["ma50", "ma200"] as const : [];
      for (const key of averages) {
        const data = bars.flatMap((bar) => {
          const value = bar[key];
          return value !== undefined && Number.isFinite(value) ? [{ time: bar.time, value }] : [];
        });
        if (data.length === 0) continue;
        const series = chart.addSeries(lw.LineSeries, {
          color: color(key === "ma20" ? "chart-5" : key === "ma50" ? "primary" : "sideways"),
          lineWidth: 2,
          lineStyle: key === "ma200" ? lw.LineStyle.Dashed : lw.LineStyle.Solid,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        series.setData(data);
      }

      for (const line of timeframe === "monthly" ? [] : priceLines) {
        candleSeries.createPriceLine({
          price: line.price,
          color: color(line.tone === "breakout" ? "bull" : "bear"),
          lineWidth: 1,
          lineStyle: lw.LineStyle.Dotted,
          axisLabelVisible: true,
          title: line.label,
        });
      }

      if (timeframe === "monthly") chart.timeScale().fitContent();
      else chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, bars.length - 110), to: bars.length + 2 });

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
  }, [bars, direction, height, priceLines, timeframe]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="num font-semibold text-foreground">{symbol}</span>
          {timeframe === "daily" && <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 bg-chart-5 inline-block" /> SMA20
          </span>}
          {timeframe !== "monthly" && <><span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 bg-primary inline-block" /> SMA50
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 border-t-2 border-dashed border-sideways inline-block" /> SMA200
          </span></>}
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
          <Button type="button" size="sm" variant={timeframe === "monthly" ? "default" : "ghost"}
            className="h-6 px-2.5 text-xs" onClick={() => setTimeframe("monthly")}>
            Monthly
          </Button>
        </div>
      </div>
      <DataProvenance metadata={dataMetadata} />
      {timeframe === "monthly" && <p className="text-xs text-sideways">Closed monthly history · 4PS phases not yet classified</p>}
      {timeframe !== "monthly" && bars.length < 200 && <p className="text-xs text-sideways">SMA200 unavailable · {bars.length}/200 bars</p>}
      {bars.length === 0 && <p role="status" className="text-sm text-muted-foreground">No closed {timeframe} history available</p>}
      <div
        ref={containerRef}
        aria-label={`${symbol} ${timeframe} price chart`}
        className="w-full overflow-hidden rounded-md border border-border bg-card"
        style={{ height }}
      />
    </div>
  );
}