export type Exchange = "NYSE" | "NASDAQ";
export type MarketCapTier = "Large" | "Mid" | "Small" | "Micro";
export type MarketRegimeState = "bull" | "bear" | "sideways";
export type TradeDirection = "long" | "short";
export type CandidateStage = "pre-breakout" | "breakout";
export type ReviewStatus = "pending" | "watchlist" | "dismissed";
export type PriceStructure = "higher-highs-lows" | "lower-highs-lows" | "mixed";
export type TrajectoryDirection = "improving" | "stable" | "deteriorating";

export interface OhlcvBar {
  time: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  ma50?: number;
  ma200?: number;
}

export interface TimeframeSignal {
  timeframe: "daily" | "weekly";
  price: number;
  ma50: number;
  ma200: number;
  ma50Slope: "rising" | "falling" | "flat";
  structure: PriceStructure;
  bias: MarketRegimeState;
}

export interface MarketRegimeSnapshot {
  symbol: "SPX";
  state: MarketRegimeState;
  headline: string;
  actionDirective: string;
  allowedDirection: TradeDirection | "none";
  lastUpdated: string; // ISO timestamp
  daily: TimeframeSignal;
  weekly: TimeframeSignal;
  dailyBars: OhlcvBar[];
  weeklyBars: OhlcvBar[];
}

export interface ScreeningFunnelMetrics {
  universeTotal: number;
  stage1LiquidityPassed: number;
  stage2QualityPassed: number;
  stage3TechnicalMatched: number;
  stage4WatchlistApproved: number;
  lastScanAt: string;
}

export interface DebtProfile {
  profitable: boolean;
  netDebtToEbitda?: number;
  interestCoverage?: number;
  cashRunwayMonths?: number;
  nearestDebtMaturityYear?: number;
  dilutionRisk: "low" | "moderate" | "high";
  passed: boolean;
  summary: string;
}

export interface FundamentalProfile {
  revenueCagr3Y: number; // percentage, e.g. 28.4
  currentlyProfitable: boolean;
  grossMarginPct: number;
  grossMarginTrend: TrajectoryDirection;
  operatingMarginPct: number;
  operatingMarginTrend: TrajectoryDirection;
  freeCashFlowMillions: number;
  fcfTrend: TrajectoryDirection;
  debt: DebtProfile;
  passedQualityGate: boolean;
}

export interface RelativeStrengthProfile {
  rs3m: number; // percentile 1-99 vs S&P 500
  rs6m: number;
  rs12m: number;
  composite: number;
}

export interface VolumeProfile {
  baseDryUpPct: number;
  dryUpDetected: boolean;
  breakoutVolumeConfirmed: boolean;
}

export interface TechnicalSetup {
  direction: TradeDirection;
  stage: CandidateStage;
  weeklyTrendAligned: boolean;
  dailyTrendAligned: boolean;
  consolidationDays: number;
  breakoutLevel: number;
  suggestedStopLoss: number;
  volumeRatio: number; // current vol / 50d avg vol
  distanceToBreakoutPct: number;
  volumeProfile?: VolumeProfile;
}

export interface ManualChecklistState {
  weeklyTrendClean: boolean;
  rsLeadershipConfirmed: boolean;
  tightConsolidationBase: boolean;
  volumeConfirmation: boolean;
  cleanOverheadStructure: boolean;
}

export interface StockCandidate {
  symbol: string;
  name: string;
  sector: string;
  exchange: Exchange;
  marketCapTier: MarketCapTier;
  marketCapBillions: number;
  price: number;
  changePct: number;
  avgDailyDollarVolume: number; // USD
  fundamentals: FundamentalProfile;
  relativeStrength: RelativeStrengthProfile;
  technical: TechnicalSetup;
  reviewStatus: ReviewStatus;
  checklist: ManualChecklistState;
  tags: string[];
  notes: string;
  dailyBars: OhlcvBar[];
  weeklyBars: OhlcvBar[];
}

export interface CandidateReviewUpdate {
  reviewStatus?: ReviewStatus;
  checklist?: ManualChecklistState;
  tags?: string[];
  notes?: string;
}

export interface ScreenerFilters {
  stage?: CandidateStage | "all";
  reviewStatus?: ReviewStatus | "all";
  exchange?: Exchange | "all";
  marketCapTier?: MarketCapTier | "all";
  direction?: TradeDirection | "all";
  query?: string;
  sortBy?: "compositeRs" | "revenueCagr" | "volumeRatio" | "price" | "changePct";
  sortDir?: "asc" | "desc";
}

export interface PortfolioPosition {
  id: string;
  symbol: string;
  name: string;
  direction: TradeDirection;
  entryDate: string; // YYYY-MM-DD
  entryPrice: number;
  currentPrice: number;
  shares: number;
  initialStopLoss: number;
  trailingStop: number;
  notes: string;
}

export interface NewPositionInput {
  symbol: string;
  name: string;
  direction: TradeDirection;
  entryPrice: number;
  shares: number;
  initialStopLoss: number;
  trailingStop?: number;
  notes?: string;
}

export interface AccountSettings {
  accountEquity: number;
  defaultRiskPct: number; // default 1.0
  targetMinPositions: number; // 5
  targetMaxPositions: number; // 10
}

export interface PositionSizingInput {
  direction: TradeDirection;
  accountEquity: number;
  riskPct: number;
  entryPrice: number;
  initialStopLoss: number;
}

export interface PositionSizingResult {
  valid: boolean;
  error?: string;
  shares: number;
  riskPerShare: number;
  stopDistancePct: number;
  dollarRisk: number;
  actualRiskPct: number;
  positionValue: number;
  portfolioWeightPct: number;
}

export interface PositionComputedMetrics {
  positionValue: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  effectiveStop: number;
  openRiskDollars: number;
  openRiskPct: number;
  rMultiple: number;
  profitLocked: boolean;
}

export interface PortfolioSnapshot {
  settings: AccountSettings;
  positions: PortfolioPosition[];
}

export interface ScreenerSnapshot {
  regime: MarketRegimeState;
  funnel: ScreeningFunnelMetrics;
  candidates: StockCandidate[];
}

export type DecisionAlertType = "trailing-stop-violated" | "regime-shifting";

export interface DecisionAlert {
  id: string;
  type: DecisionAlertType;
  severity: "critical" | "warning";
  title: string;
  description: string;
  symbol?: string;
  actionLabel: string;
  actionHref: "/portfolio" | "/screener";
  acknowledgeable: boolean;
}

export interface ApexLedgerService {
  readonly mode: "mock" | "http";
  hydrateFromStorage?(): boolean;
  getMarketRegime(): Promise<MarketRegimeSnapshot>;
  setSimulatedRegime?(state: MarketRegimeState): Promise<MarketRegimeSnapshot>;
  triggerEodScan(): Promise<{ regime: MarketRegimeSnapshot; screener: ScreenerSnapshot }>;
  getScreenerSnapshot(filters?: ScreenerFilters): Promise<ScreenerSnapshot>;
  getCandidate(symbol: string): Promise<StockCandidate | null>;
  updateCandidateReview(symbol: string, update: CandidateReviewUpdate): Promise<StockCandidate>;
  getDecisionAlerts(): Promise<DecisionAlert[]>;
  acknowledgeRegimeChange(): Promise<void>;
  getPortfolio(): Promise<PortfolioSnapshot>;
  updateAccountSettings(settings: Partial<AccountSettings>): Promise<AccountSettings>;
  addPosition(input: NewPositionInput): Promise<PortfolioPosition>;
  updateTrailingStop(positionId: string, trailingStop: number): Promise<PortfolioPosition>;
  closePosition(positionId: string): Promise<void>;
}