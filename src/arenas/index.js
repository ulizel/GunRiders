// Arena registry. Each arena is a self-contained definition file.
import provingPit from './provingPit.js';
import downtown from './downtown.js';

export const ARENAS = { provingPit, downtown };
export const ARENA_ORDER = ['provingPit', 'downtown'];
