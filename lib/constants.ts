export const GOVERNANCE_NOTICE =
  'SentinelX is an investigation-support prototype. Risk scores are supplied XGBoost-derived rankings, not calibrated probabilities of guilt. Graph nodes are pseudonymous account identifiers. No adverse action should be taken without human review and supporting evidence.';

export const ROUTES = {
  overview: '/',
  detect: '/detect/',
  connect: '/connect/',
  monitor: '/monitor/',
  feedback: '/feedback/',
  cases: '/cases/',
  model: '/model/',
  docs: '/docs/',
  pitch: '/pitch/',
} as const;
