// Weapon registry for vehicle-specific slots (primary gun, ultimate ability).
// Shared pickup weapons live in Arsenal.js; universal energy moves in EnergyMoves.js;
// Loadout.js turns both into the one switchable item list.
import { Autocannon } from './Autocannon.js';
import { EmberBarrage } from './EmberBarrage.js';

export const WEAPONS = {
  autocannon: Autocannon,
  emberBarrage: EmberBarrage,
};
