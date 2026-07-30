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
export {
  PHYSICAL_BOARD_SIZE,
  TRACK_CELLS,
  HOME_CELLS,
  YARD_BOUNDS,
  CENTER_BOUNDS,
  trackCell,
  homeCell,
  yardSpots,
  finishAnchor,
  cellForTokenPos,
  movePath,
} from './domain/PhysicalMap.js';
export type { BoardCell, YardBounds } from './domain/PhysicalMap.js';
export type { TokenPos } from './domain/Token.js';
