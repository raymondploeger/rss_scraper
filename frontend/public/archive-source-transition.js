export function exitArchiveForSourceSelection(filters, { cancelPendingArchiveRequest } = {}) {
  if (!filters?.archiveMode && !filters?.archiveCursor) {
    return false;
  }

  filters.archiveMode = false;
  filters.archiveCursor = null;
  cancelPendingArchiveRequest?.();
  return true;
}

export function shouldShowArticlePeriodControl({ archiveMode = false, hasProfile = false, favoritesOnly = false } = {}) {
  return !archiveMode || Boolean(hasProfile) || Boolean(favoritesOnly);
}
