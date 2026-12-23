// Build-time switches shared by the API and UI. Never sourced from a request.
export const features = Object.freeze({
  S1: true, // revoke on sign-out
  S2: true, // mask editors
  S3: true, // cookie session
  S4: true, // minimize bank payload
  C1: true, // selective queue acknowledgement
  C2: true, // checked settings saves
  C3: true, // recover drafts
  C4: true, // snapshot details
  C5: true, // household backup
  D1: true, // retain import review
  D2: true, // preview scope and pages
  D3: true, // larger controls and sparse labels
  D4: true, // onboarding and layout
  F1: true, // sync history
  F2: true, // Venmo review
  F3: true, // drill-down
  F4: true, // month review
  E1: true, // operational metrics
  E2: true, // shared cron namespace
});
