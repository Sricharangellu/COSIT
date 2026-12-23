/** Set only by /auth/recovery, so an ordinary signed-in session can't use the reset form. */
export const RECOVERY_COOKIE = "cosit-recovery";
export const RECOVERY_MAX_AGE_SECONDS = 15 * 60;
