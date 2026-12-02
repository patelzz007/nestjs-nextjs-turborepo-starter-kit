/**
 * Resolving a state update the way React's `setState`, TanStack Table and headless-tree pass one: the next value
 * itself, or a function of the previous value. One helper holds that check, so each state handler only says what the
 * previous value is.
 */
export function applyStateUpdate<T>(update: T | ((previous: T) => T), previous: T): T {
	return update instanceof Function ? update(previous) : update;
}
