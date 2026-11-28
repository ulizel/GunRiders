// Arena registry. Each arena is a self-contained definition file.
import provingPit from './provingPit.js';
import downtown from './downtown.js';
import desert from './desert.js';

export const ARENAS = { provingPit, downtown, desert };
export const ARENA_ORDER = ['provingPit', 'downtown', 'desert'];
