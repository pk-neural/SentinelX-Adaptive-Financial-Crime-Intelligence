export type RiskCategory = 'high' | 'medium' | 'low';
export type Decision = 'suspicious' | 'likely_legitimate' | 'needs_review';

export interface Alert {
  id: string;
  source_row: number;
  timestamp: string;
  timestamp_ms: number;
  from_bank: string;
  to_bank: string;
  sender_account: string;
  receiver_account: string;
  amount_paid: number;
  amount_received: number;
  payment_format: string;
  is_laundering: number;
  label: string;
  risk_score: number;
  risk_category: RiskCategory;
  rank: number;
  model_prediction: string;
}

export interface AlertSummary {
  count: number;
  positives: number;
  label_rate: number;
  avg_risk: number | null;
  max_risk: number | null;
  total_amount: number;
}

export interface AlertListResponse {
  items: Alert[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  summary: AlertSummary;
  sort: string;
  thresholds: { high: number; medium: number };
}

export interface RiskBucket {
  bin_start: number;
  bin_end: number;
  count: number;
  positives: number;
}

export interface Facets {
  banks_from: string[];
  banks_to: string[];
  banks: string[];
  payment_formats: string[];
  payment_format_counts: Record<string, { total: number; positives: number }>;
  date_min: string;
  date_max: string;
  risk_min: number;
  risk_max: number;
  risk_histogram: RiskBucket[];
  label_counts: { laundering: number; not_labeled_laundering: number };
  total_alerts: number;
}

export interface TopFeature {
  feature: string;
  mean_abs_shap: number;
}

export interface ThresholdMetrics {
  threshold: number;
  selected: number;
  not_selected: number;
  precision: number | null;
  recall: number | null;
  f1: number | null;
  confusion: { tp: number; fp: number; tn: number; fn: number };
  scope?: string;
}

export interface TopKRow {
  k: number;
  positives: number;
  precision: number;
  cohort_recall: number | null;
  lift_vs_cohort_base_rate: number | null;
}

export interface ClaimRow {
  claim: string;
  status: 'verified' | 'unverified' | string;
  artifact_value: number | null;
  source: string;
  detail?: string;
}

export interface MissingMetric {
  name: string;
  reason: string;
}

export interface EvaluationResponse {
  supplied: {
    val_pr_auc: number;
    test_pr_auc: number;
    test_roc_auc: number;
    source: string;
  };
  cohort: {
    n: number;
    positives: number;
    negatives: number;
    base_rate: number;
    risk_min: number;
    risk_max: number;
    scope: string;
  };
  top_k: TopKRow[];
  threshold_analysis: {
    selected_threshold: number;
    current: ThresholdMetrics;
    sweep: ThresholdMetrics[];
    scope_note: string;
    suggested_range: [number, number];
  };
  risk_histogram: RiskBucket[];
  pr_curve: { selected: number; recall: number; precision: number }[];
  roc_curve: { fpr: number; tpr: number; threshold: number }[];
  top_features: TopFeature[];
  missing_metrics: MissingMetric[];
  claims: ClaimRow[];
  provenance: Record<string, string>;
  thresholds_default: { high: number; medium: number };
}

export interface ModelInfo {
  available: boolean;
  loaded: boolean;
  artifact: string;
  artifact_sha256: string;
  artifact_size_bytes: number;
  xgboost_version_saved: string;
  booster_name: string | null;
  num_features: number;
  objective: string;
  scale_pos_weight: number;
  base_score: string | null;
  feature_names_available: boolean;
  feature_types_available: boolean;
  per_alert_shap_available: boolean;
  predict_endpoint_available: boolean;
  missing_pipeline_components: string[];
  library_version?: string;
  num_boosted_rounds?: number;
  smoke_check?: { input: string; executed: boolean; purpose: string; raw_output: number };
  load_error?: string;
}

export interface ModelResponse {
  model: ModelInfo;
  evaluation: EvaluationResponse;
  champion_challenger: {
    name: string;
    status: 'measured' | 'unavailable' | string;
    metrics: {
      test_pr_auc: number;
      test_roc_auc: number;
      val_pr_auc: number;
      top_100_cohort_precision: number;
    } | null;
    note: string;
  }[];
  champion_challenger_rule: string;
}

export interface GraphNode {
  id: string;
  in_deg: number;
  out_deg: number;
  degree: number;
  incoming_tx_count: number;
  outgoing_tx_count: number;
  incoming_amount: number;
  outgoing_amount: number;
  max_risk: number | null;
  on_cycle: boolean;
  depth: number | null;
  is_focus: boolean;
  is_anchor?: boolean;
  pagerank: number;
}

export interface GraphEdge {
  source: string;
  target: string;
  tx_count: number;
  total_amt: number;
  max_risk: number;
  alert_ids: string[];
  laundering_alerts: number;
  first_seen: string | null;
  last_seen: string | null;
  on_cycle: boolean;
}

export interface GraphResponse {
  mode: string;
  focus: string;
  seed_accounts?: string[];
  hops: number | null;
  max_nodes: number;
  min_risk: number | null;
  node_count: number;
  edge_count: number;
  total_reachable_within_hops: number;
  truncated: boolean;
  component_count_in_view?: number;
  selection_note: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface CycleEdge {
  source: string;
  target: string;
  present?: boolean;
  tx_count: number;
  total_amt: number;
  max_risk: number | null;
  alert_ids: string[];
  laundering_alerts?: number;
  on_cycle?: boolean;
}

export interface Cycle {
  id: string;
  nodes: string[];
  length: number;
  edges: CycleEdge[];
  complete: boolean;
  tx_count: number;
  amount_total: number;
  max_risk: number | null;
  laundering_alerts?: number;
  first_seen?: string | null;
  last_seen?: string | null;
  evidence_alert_ids?: string[];
}

export interface EntitySummary {
  id: string;
  in_deg: number;
  out_deg: number;
  degree: number;
  incoming_tx_count: number;
  outgoing_tx_count: number;
  incoming_amount: number;
  outgoing_amount: number;
  max_risk: number | null;
  on_cycle: boolean;
  alert_count: number;
  labeled_laundering_alerts: number;
  counterparty_count: number;
  first_seen: string | null;
  last_seen: string | null;
  mean_risk: number | null;
  banks_when_sender: string[];
  banks_when_receiver: string[];
  pagerank: number;
}

export interface EntityResponse {
  account: string;
  summary: EntitySummary;
  cycles: Cycle[];
  incoming_edges: (GraphEdge & { counterparty: string; direction: string })[];
  outgoing_edges: (GraphEdge & { counterparty: string; direction: string })[];
  counterparties: {
    account: string;
    incoming_from: number;
    outgoing_to: number;
    tx_count: number;
    total_amt: number;
    max_risk: number;
  }[];
  alerts: Alert[];
  entity_resolution: {
    available_identifiers: string[];
    unavailable_identifiers: string[];
    note: string;
  };
}

export interface Signal {
  code: string;
  label: string;
  detail: string;
  severity: 'info' | 'notice' | 'attention' | string;
  evidence: Record<string, unknown>;
}

export interface TimelineItem {
  id: string;
  timestamp: string;
  timestamp_ms: number;
  sender_account: string;
  receiver_account: string;
  from_bank: string;
  to_bank: string;
  amount_paid: number;
  payment_format: string;
  risk_score: number;
  is_laundering: number;
  is_current: boolean;
  relationship: string;
}

export interface FeedbackRecord {
  transaction_id: string;
  case_ref: string | null;
  decision: Decision;
  notes: string;
  reviewer_id: string;
  model_score: number;
  model_prediction: string;
  is_laundering: number;
  created_at: string;
  updated_at: string;
}

export interface CaseBrief {
  case_ref: string;
  title: string;
  status: string;
  priority: string;
  assignee: string;
  added_at: string;
}

export interface InvestigationResponse {
  alert: Alert;
  triage: {
    category: RiskCategory;
    rank: number;
    thresholds: { high: number; medium: number };
    rationale: string;
    score_provenance: string;
    local_time: string;
    amount_percentile: number;
    amount_rank_desc: number;
    entity_median_amount: number | null;
    amount_ratio_to_entity_median: number | null;
  };
  graph: {
    sender: EntityResponse;
    receiver: EntityResponse;
    direct_edge: GraphEdge;
    neighborhood: GraphResponse;
    cycles_involving: Cycle[];
    common_counterparties: {
      account: string;
      degree: number;
      max_risk: number | null;
      on_cycle: boolean;
      total_volume: number;
    }[];
    entity_resolution: {
      available_identifiers: string[];
      unavailable_identifiers: string[];
      note: string;
    };
  };
  related_alerts: Alert[];
  related_total: number;
  timeline: TimelineItem[];
  timeline_total: number;
  signals: Signal[];
  recommended_actions: string[];
  workflow: { feedback: FeedbackRecord | null; cases: CaseBrief[] };
}

export interface GroundedClaim {
  id: string;
  statement: string;
  source: string;
  evidence: Record<string, unknown>;
}

export interface AssistantResponse {
  alert_id: string;
  mode: string;
  external_llm_used: boolean;
  generated_at: string;
  question: string | null;
  answer: string;
  grounded_claims: GroundedClaim[];
  evidence: { label: string; value: string; source: string }[];
  limitations: string[];
  follow_up_questions: string[];
}

export interface NlSearchResponse {
  query: string;
  intent: string;
  supported: boolean;
  answer: string;
  interpretation: Record<string, unknown>;
  data: Record<string, unknown> | null;
  navigation: string | null;
  examples: string[];
  method?: string;
}

export interface WindowStats {
  n: number;
  positives: number;
  label_rate: number | null;
  alert_rate: { value: number | null; note: string };
  average_amount_paid: number | null;
  median_amount_paid: number | null;
  total_amount_paid: number | null;
  max_amount_paid: number | null;
  avg_risk: number | null;
  max_risk: number | null;
  unique_accounts: number;
  payment_format_distribution: { format: string; count: number; share: number }[];
  performance_at_threshold: ThresholdMetrics;
  cohort_pr_auc: number | null;
  cohort_roc_auc: number | null;
  performance_note: string;
  direction_note: string;
}

export interface MonitorWindow {
  index: number;
  label: string;
  start: string | null;
  end: string | null;
  selection: string;
  stats: WindowStats;
}

export interface DriftNumericRow {
  feature: string;
  label: string;
  available: boolean;
  psi: number | null;
  ks_statistic: number | null;
  ks_pvalue: number | null;
  ks_significant_005?: boolean;
  interpretation: string;
  baseline_mean?: number;
  current_mean?: number;
  mean_delta_pct?: number | null;
  baseline_median?: number;
  current_median?: number;
  reason?: string;
}

export interface DriftCategoricalRow {
  feature: string;
  label: string;
  available: boolean;
  psi: number | null;
  interpretation: string;
  categories: {
    category: string;
    baseline_share: number;
    current_share: number;
    share_change_pp: number;
  }[];
  reason: string | null;
}

export interface MonitorAlert {
  code: string;
  severity: 'high' | 'medium' | 'low' | 'info';
  title: string;
  detail: string;
  evidence: Record<string, unknown>;
  recommended_action: string;
  window_pair: string;
}

export interface MonitorComparison {
  baseline: string;
  current: string;
  metrics: {
    alert_count: { baseline: number; current: number; delta: number };
    average_amount_paid: { baseline: number | null; current: number | null; delta_pct: number | null };
    label_rate: { baseline: number | null; current: number | null; delta_pp: number | null };
    precision_at_threshold: { threshold: number; baseline: number | null; current: number | null };
    cohort_pr_auc: { baseline: number | null; current: number | null; delta: number | null };
    cohort_roc_auc: { baseline: number | null; current: number | null };
  };
  drift_available: boolean;
  drift_reason: string | null;
  numeric_drift: DriftNumericRow[];
  categorical_drift: DriftCategoricalRow[];
  alerts: MonitorAlert[];
}

export interface MonitorResponse {
  preset: string;
  preset_label: string;
  generated_at: string;
  threshold: number;
  baseline_label: string;
  windows: MonitorWindow[];
  comparisons: MonitorComparison[];
  alerts: MonitorAlert[];
  alert_count: number;
  high_alert_count: number;
  status: 'action_required' | 'review' | 'stable' | string;
  overlap_warnings: string[];
  limitations: string[];
  field_availability: Record<string, boolean>;
}

export interface SnapshotSummary {
  id: number;
  label: string;
  config: Record<string, unknown>;
  note: string;
  created_at: string;
  status: string;
  preset: string;
  preset_label: string;
  alert_count: number;
  high_alert_count: number;
  window_count: number;
  window_labels: string[];
}

export interface SnapshotDetail {
  id: number;
  label: string;
  config: Record<string, unknown>;
  note: string;
  created_at: string;
  result: MonitorResponse;
}

export interface FeedbackAnalytics {
  total_alerts: number;
  reviewed: number;
  unreviewed: number;
  completion_rate: number;
  decisions: Record<Decision, number>;
  needs_review: number;
  cohort_positives: number;
  reviewed_label_positives: number;
  reviewed_label_negatives: number;
  label_coverage: number;
  human_label_evaluation: {
    decisive_reviews: number;
    agreements: number;
    disagreements: number;
    agreement_rate: number | null;
    dismissed_labeled_positives: number;
    cleared_labeled_negatives: number;
    note: string;
  };
  model_human_overlap: {
    flagged_cleared_likely_legitimate: number;
    not_flagged_promoted_suspicious: number;
    note: string;
  };
  by_reviewer: {
    reviewer_id: string;
    total: number;
    suspicious: number;
    likely_legitimate: number;
    needs_review: number;
  }[];
  recent: FeedbackRecord[];
}

export interface FeedbackListResponse {
  items: FeedbackRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface AuditEntry {
  id: number;
  entity_type: string;
  entity_id: string;
  action: string;
  actor: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface AuditResponse {
  items: AuditEntry[];
  total: number;
  limit: number;
  offset: number;
}

export interface CaseSummary {
  case_ref: string;
  title: string;
  status: 'open' | 'in_review' | 'escalated' | 'closed' | string;
  priority: 'low' | 'medium' | 'high' | 'critical' | string;
  assignee: string;
  description: string;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  transaction_count: number | null;
  note_count: number | null;
  evidence_count: number | null;
}

export interface CaseListResponse {
  items: CaseSummary[];
  total: number;
  limit: number;
  offset: number;
  status_counts: Record<string, number>;
  total_cases: number;
}

export interface CaseDetail extends CaseSummary {
  transaction_count: number;
  note_count: number;
  evidence_count: number;
  transactions: (Alert & {
    added_at: string;
    graph_edge: { tx_count: number; total_amt: number; max_risk: number; on_cycle: boolean } | null;
  })[];
  notes: { id: number; author: string; note: string; created_at: string }[];
  evidence: {
    id: number;
    evidence_type: string;
    reference: string;
    description: string;
    created_at: string;
  }[];
  feedback: {
    transaction_id: string;
    decision: string;
    notes: string;
    reviewer_id: string;
    updated_at: string;
  }[];
  audit: AuditEntry[];
}

export interface OverviewResponse {
  generated_at: string;
  version: string;
  governance_notice: string;
  hero: {
    headline: string;
    subline: string;
    cohort_size: number;
    top_alert_id: string;
    top_flow_id: string;
  };
  kpis: {
    supplied_test_pr_auc: number;
    supplied_test_roc_auc: number;
    supplied_val_pr_auc: number;
    top_100_precision: number;
    cohort_alerts: number;
    cohort_positives: number;
    cohort_base_rate: number;
    graph_nodes: number;
    graph_edges: number;
    graph_cycles: number;
    largest_component_share: number;
    reviewed_alerts: number;
    review_completion_rate: number;
    open_cases: number;
    total_cases: number;
    monitoring_snapshots: number;
    high_priority_alerts: number;
    medium_priority_alerts: number;
    low_priority_alerts: number;
  };
  thresholds: { high: number; medium: number };
  recent_alerts: Alert[];
  top_features: TopFeature[];
  model: ModelInfo;
  graph: {
    node_count: number;
    edge_count: number;
    weak_component_count: number;
    largest_component_size: number;
    largest_component_share: number;
    cycle_count: number;
    cycle_node_count: number;
    overview_hub: string;
    top_entities: {
      id: string;
      in_deg: number;
      out_deg: number;
      degree: number;
      incoming_tx_count: number;
      outgoing_tx_count: number;
      incoming_amount: number;
      outgoing_amount: number;
      max_risk: number | null;
      on_cycle: boolean;
      pagerank?: number;
    }[];
    cycles: {
      id: string;
      nodes: string[];
      length: number;
      complete: boolean;
      tx_count: number;
      amount_total: number;
      max_risk: number | null;
    }[];
  };
  feedback: {
    reviewed: number;
    unreviewed: number;
    completion_rate: number;
    decisions: Record<Decision, number>;
    agreement_rate: number | null;
  };
  cases: {
    total: number;
    status_counts: Record<string, number>;
    recent: CaseSummary[];
  };
  snapshots: { total: number; recent: SnapshotSummary[] };
  activity: AuditEntry[];
  integrity: Record<string, boolean | number>;
  claims: ClaimRow[];
  missing_metrics: MissingMetric[];
  modules: { key: string; name: string; status: string; note: string }[];
  artifacts: { name: string; bytes: number; sha256: string; description: string }[];
}

export interface DocIndexItem {
  slug: string;
  title: string;
  summary: string;
  filename: string;
  available: boolean;
  words: number;
  updated_at: string | null;
}

export interface DocDetail {
  slug: string;
  title: string;
  summary: string;
  filename: string;
  content: string;
  words: number;
  updated_at: string;
}
