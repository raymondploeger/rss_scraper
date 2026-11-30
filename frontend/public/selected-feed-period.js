import {
  getProfileHistoryDateRanges,
  normalizeArticleHistoryScopeForUi,
} from "./profile-history-scope.js";

function toLocalDateInputValue(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getUnprofiledSelectedFeedPeriod({
  hasProfile = false,
  explicitDate = "",
  periodScope = "30",
  now = new Date(),
} = {}) {
  if (hasProfile || String(explicitDate || "").trim()) return null;
  const range = getProfileHistoryDateRanges(
    normalizeArticleHistoryScopeForUi(periodScope, { hasActiveProfile: false }),
    now
  )[0];
  return range?.from ? { from: range.from } : null;
}

export function applyUnprofiledSelectedFeedPeriod(params, options = {}) {
  const period = getUnprofiledSelectedFeedPeriod(options);
  if (period?.from) params.set("from", period.from);
  return params;
}

export function getUnprofiledSelectedFeedPeriodCacheKeyPart(options = {}) {
  const period = getUnprofiledSelectedFeedPeriod(options);
  return period?.from ? `from:${period.from}` : "unscoped";
}

export function isArticleInUnprofiledSelectedFeedPeriod(article, options = {}) {
  const period = getUnprofiledSelectedFeedPeriod(options);
  if (!period?.from) return true;
  const publishedDate = toLocalDateInputValue(article?.pubDate);
  return Boolean(publishedDate && publishedDate >= period.from);
}

export function shouldApplySelectedFeedPeriodResponse({ requestId, activeRequestId } = {}) {
  return Number(requestId) === Number(activeRequestId);
}

export async function runSelectedFeedFullPoolRequest({ loadingKeys, queryKey, requestId, load } = {}) {
  loadingKeys?.add(queryKey);
  try {
    return await load();
  } catch (error) {
    if (error && typeof error === "object") {
      error.selectedFeedFullPoolRequestId = requestId;
    }
    throw error;
  } finally {
    // Keep the registry captured at request start: cache invalidation can replace it
    // while this request is pending.
    loadingKeys?.delete(queryKey);
  }
}

export function handleSelectedFeedFullPoolRequestFailure({
  requestId,
  activeRequestId,
  error,
  onCurrentRequestError,
} = {}) {
  if (!shouldApplySelectedFeedPeriodResponse({ requestId, activeRequestId })) {
    return false;
  }
  onCurrentRequestError?.(error);
  return true;
}

export function shouldStartSelectedFeedFullPoolRequest({ loadingKeys, queryKey } = {}) {
  return !loadingKeys?.has(queryKey);
}
