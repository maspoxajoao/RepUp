export const SUPERSET_GROUPS = ["A", "B", "C", "D", "E", "F"] as const;

const SUPERSET_RE = /^[A-Z]{1,2}$/;

export function normalizeSupersetGroup(
  raw?: string | null,
): string | undefined {
  if (!raw) return undefined;
  const normalized = raw.trim().toUpperCase();
  if (!SUPERSET_RE.test(normalized)) return undefined;
  return normalized;
}

export function getSupersetLabel(count: number): string {
  if (count === 2) return "Bi-set";
  if (count === 3) return "Tri-set";
  return "Conjugado";
}

export interface ExerciseBlockItem<T> {
  exercise: T;
  index: number;
}

export interface ExerciseBlock<T> {
  kind: "single" | "superset";
  group?: string;
  label?: string;
  items: ExerciseBlockItem<T>[];
}

// Agrupa exercícios que compartilham a mesma letra de conjugado (mínimo 2),
// preservando a posição da primeira ocorrência e o índice original de cada item.
export function groupExercisesIntoBlocks<T extends { supersetGroup?: string }>(
  exercises: T[],
): ExerciseBlock<T>[] {
  const membersByGroup = new Map<string, ExerciseBlockItem<T>[]>();

  exercises.forEach((exercise, index) => {
    const group = normalizeSupersetGroup(exercise.supersetGroup);
    if (!group) return;
    const list = membersByGroup.get(group) ?? [];
    list.push({ exercise, index });
    membersByGroup.set(group, list);
  });

  const emittedGroups = new Set<string>();
  const blocks: ExerciseBlock<T>[] = [];

  exercises.forEach((exercise, index) => {
    const group = normalizeSupersetGroup(exercise.supersetGroup);
    const members = group ? membersByGroup.get(group) : undefined;

    if (group && members && members.length >= 2) {
      if (emittedGroups.has(group)) return;
      emittedGroups.add(group);
      blocks.push({
        kind: "superset",
        group,
        label: getSupersetLabel(members.length),
        items: members,
      });
      return;
    }

    blocks.push({
      kind: "single",
      items: [{ exercise, index }],
    });
  });

  return blocks;
}
