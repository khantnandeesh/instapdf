/** Errors whose message starts with this are shown to the user as written (after the prefix). */
export const USER_ERROR = "USER:";
/**
 * Not a failure: the run found nothing to do (no annotations of the chosen kinds). The message, after
 * `USER_ERROR + NOTHING_TO_DO`, is shown as a note and the tool goes back to ready; there is nothing to try again.
 */
export const NOTHING_TO_DO = "NOTHING:";
