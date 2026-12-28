export enum EContactDeactivationReason {
  NO_AVAILABILITY = 'no_availability',
  TOO_MANY_REQUESTS = 'too_many_requests',
  OTHER_CHANNEL = 'other_channel',
}

export const CONTACT_DEACTIVATION_REASONS = Object.values(EContactDeactivationReason)
