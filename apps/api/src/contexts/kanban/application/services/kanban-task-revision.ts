import { KanbanTaskNotFoundError, KanbanTaskStaleError } from "../../domain/errors/kanban.errors";
import type { KanbanTaskRevision } from "../../domain/repositories/kanban.repositories";

/** Why a revision was refused, per refused outcome: a new outcome has to be named here before anything compiles. */
const REFUSALS: Readonly<Record<Exclude<KanbanTaskRevision, "revised">, (taskId: string) => Error>> = {
	stale: (taskId: string): Error => new KanbanTaskStaleError(taskId),
	missing: (taskId: string): Error => new KanbanTaskNotFoundError(taskId),
};

/** Throws the error a refused revision is answered with (an edit based on an older read, or an item gone meanwhile). */
export function assertRevised(taskId: string, outcome: KanbanTaskRevision): void {
	if (outcome !== "revised") {
		throw REFUSALS[outcome](taskId);
	}
}
