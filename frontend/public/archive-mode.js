export const ARCHIVE_SCOPES = [30, 90, 180];

export function normalizeArchiveScope(scope) {
  const value = Number(scope);
  return ARCHIVE_SCOPES.includes(value) ? value : 30;
}

export function normalizeArchiveSearch(search) {
  return String(search || "").trim().replace(/\s+/g, " ");
}

function normalizeArchiveFeedIds(feedIds) {
  return Array.from(new Set((Array.isArray(feedIds) ? feedIds : []).map((feedId) => String(feedId || "").trim()).filter(Boolean))).sort();
}

export function getArchiveModeState({ requested, hasProfile, favoritesOnly = false, scope, cursor = null, search = "", feedId = "", feedIds = [], sourceGroup = "all" } = {}) {
  return {
    active: Boolean(requested) && !Boolean(hasProfile) && !Boolean(favoritesOnly),
    scope: normalizeArchiveScope(scope),
    cursor: cursor || null,
    search: normalizeArchiveSearch(search),
    feedId: String(feedId || "").trim(),
    feedIds: normalizeArchiveFeedIds(feedIds),
    sourceGroup: String(sourceGroup || "all").trim() || "all",
  };
}

export function getNextArchivePageState(current, nextCursor) {
  return { ...current, cursor: nextCursor || null };
}

function hasCurrentArchiveSelectedFeed({ selectedFeedIdentity, feedId } = {}) {
  return !String(selectedFeedIdentity || "").trim() || Boolean(String(feedId || "").trim());
}

export function shouldApplyArchiveResponse({ requestId, activeRequestId, requested, hasProfile, favoritesOnly, requestScope, requestCursor, requestSearch, requestFeedId, requestFeedIds, requestSourceGroup, scope, cursor, search, selectedFeedIdentity, feedId, feedIds, sourceGroup } = {}) {
  const mode = getArchiveModeState({ requested, hasProfile, favoritesOnly, scope, cursor, search, feedId, feedIds, sourceGroup });
  return requestId === activeRequestId && mode.active && hasCurrentArchiveSelectedFeed({ selectedFeedIdentity, feedId }) &&
    normalizeArchiveScope(requestScope) === mode.scope &&
    (requestCursor || null) === mode.cursor &&
    normalizeArchiveSearch(requestSearch) === mode.search &&
    String(requestFeedId || "").trim() === mode.feedId &&
    JSON.stringify(normalizeArchiveFeedIds(requestFeedIds)) === JSON.stringify(mode.feedIds) &&
    (String(requestSourceGroup || "all").trim() || "all") === mode.sourceGroup;
}
