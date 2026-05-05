export const PLAYER_POSITION_OPTIONS = [
  { value: 'setter', label: 'Setter' },
  { value: 'outside_hitter', label: 'Outside Hitter' },
  { value: 'opposite', label: 'Opposite' },
  { value: 'middle_blocker', label: 'Middle Blocker' },
  { value: 'libero', label: 'Libero' },
] as const

export type PlayerPosition = (typeof PLAYER_POSITION_OPTIONS)[number]['value']
