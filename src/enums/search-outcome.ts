export enum ESearchOutcomeAnswer {
  FOUND_VIA_MLE = 'found_via_mle',
  FOUND_ELSEWHERE = 'found_elsewhere',
  STILL_SEARCHING = 'still_searching',
  NO_LONGER_SEARCHING = 'no_longer_searching',
}

export const SEARCH_OUTCOME_ANSWERS = Object.values(ESearchOutcomeAnswer)

export enum ESearchOutcomeSource {
  EXPIRY_REMINDER = 'expiry_reminder',
  DEACTIVATION = 'deactivation',
}
