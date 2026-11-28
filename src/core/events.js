// Minimal event bus. Systems talk through this instead of holding references to each other.
export class Events {
  constructor() { this.map = new Map(); }
  on(type, fn) {
    if (!this.map.has(type)) this.map.set(type, new Set());
    this.map.get(type).add(fn);
    return () => this.map.get(type).delete(fn);
  }
  emit(type, data) {
    const set = this.map.get(type);
    if (set) for (const fn of set) fn(data);
  }
}
