/** Aktivera först när databasens härdningsskript har verifierats. */
export const hardeningEnabled = process.env.CLOUD_HARDENING_ENABLED === 'true'
