// Root of the lazily loaded DataForSEO subtree. The section fetchers — and
// the ~3 MB dataforseo-client SDK they statically import — are reached only
// through the single dynamic import in client.ts (loadDataforseoSections), so
// the whole subtree lands in one lazy chunk outside the eager isolate startup
// graph. Never import this barrel or a section file statically from eager
// server code; the leanWorkerBundle vite plugin fails the build if the SDK
// re-enters the eager graph. SDK-free values live in shared.ts instead.

export {
  fetchBusinessListingsSearch,
  fetchGoogleMyBusinessInfo,
  fetchQuestionsAnswers,
} from "@/server/lib/dataforseo/business";

export {
  fetchBacklinksAnchors,
  fetchBacklinksHistory,
  fetchBacklinksRows,
  fetchBacklinksSummary,
  fetchBulkBacklinks,
  fetchBulkRanks,
  fetchBulkReferringDomains,
  fetchDomainPagesSummary,
  fetchReferringDomains,
  fetchTimeseriesNewLostSummary,
} from "@/server/lib/dataforseo/backlinks";

export {
  fetchBulkTrafficEstimation,
  fetchCompetitorsDomain,
  fetchDomainRankOverview,
  fetchHistoricalRankOverview,
  fetchKeywordIdeas,
  fetchKeywordOverview,
  fetchKeywordSuggestions,
  fetchRankedKeywords,
  fetchRelatedKeywords,
  fetchRelevantPages,
  fetchSerpCompetitors,
  fetchSubdomains,
} from "@/server/lib/dataforseo/labs";

export {
  fetchAdsKeywordIdeas,
  fetchAdsSearchVolume,
} from "@/server/lib/dataforseo/google-ads";

export {
  fetchLiveSerp,
  fetchLocalSerp,
  fetchRankCheckSerp,
  fetchRankCheckTaskResult,
  postRankCheckTasks,
} from "@/server/lib/dataforseo/serp";

export { fetchLighthouseResult } from "@/server/lib/dataforseo/lighthouse";

export {
  fetchLlmAggregatedMetrics,
  fetchLlmCrossAggregatedMetrics,
  fetchLlmMentionsSearch,
  fetchLlmResponse,
  fetchLlmTopPages,
} from "@/server/lib/dataforseo/ai";

export {
  fetchAiVisibilityTaskResult,
  postAiVisibilityTasks,
} from "@/server/lib/dataforseo/ai-visibility";
