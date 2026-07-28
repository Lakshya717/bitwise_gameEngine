export { LudoEngine } from './LudoEngine.js';
export type { LudoEngineOptions } from './LudoEngine.js';
export { LUDO_ACTION, LUDO_EVENT, LUDO_PHASE } from './actions/types.js';
export {
  TRACK_LENGTH,
  HOME_LENGTH,
  LUDO_COLORS,
  START_INDEX,
  EXIT_INDEX,
  STAR_INDICES,
  isSafeTrackIndex,
  defaultActiveLudoColors,
  normalizeActiveLudoColors,
  resolveActiveLudoColors,
} from './domain/LogicalMap.js';
export type { LudoColor } from './domain/LogicalMap.js';
