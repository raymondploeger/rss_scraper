// This verifier intentionally reads only the persisted cache state after the
// cleanup transaction.  A rebuild promise is not proof: a busy lease can make
// profileCacheService.rebuildAll() resolve with only skipped results.
export async function verifySecurityFeaturesCleanupProfileCaches(prisma, { profileIds }) {
  const states = await prisma.centralBankCacheState.findMany({
    where: { id: { in: profileIds } },
    select: {
      id: true,
      refreshGeneration: true,
      activeBuildId: true,
      lastError: true,
      leaseOwner: true,
      leaseExpiresAt: true,
      activeBuild: { select: { id: true, generatedAt: true } },
    },
  });
  return {
    profiles: states.map((state) => ({
      profileId: state.id,
      generation: state.refreshGeneration,
      activeBuildId: state.activeBuildId,
      activeBuildGeneratedAt: state.activeBuild?.generatedAt || null,
      leaseOwner: state.leaseOwner,
      leaseExpiresAt: state.leaseExpiresAt,
      lastError: state.lastError,
    })),
  };
}
