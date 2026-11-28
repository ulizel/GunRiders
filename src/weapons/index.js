// Weapon registry for vehicle-specific slots (primary gun, signature special).
// Shared pickup weapons live in Arsenal.js; universal energy moves in EnergyMoves.js.
import { Autocannon } from './Autocannon.js';
import { EmberMortar } from './EmberMortar.js';

export const WEAPONS = {
  autocannon: Autocannon,
  emberMortar: EmberMortar,
};
