// Weapon registry: vehicle definitions refer to weapons by id.
import { Autocannon } from './Autocannon.js';
import { EmberMortar } from './EmberMortar.js';
import { SeekerLauncher } from './SeekerLauncher.js';

export const WEAPONS = {
  autocannon: Autocannon,
  emberMortar: EmberMortar,
  seekers: SeekerLauncher,
};
