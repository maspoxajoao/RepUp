export interface CatalogExercise {
  id: string;
  name: string;
  muscleGroup: string;
  aliases: string[];
}

export const CATALOG_MUSCLE_GROUPS = [
  "Peito",
  "Costas",
  "Ombros",
  "Bíceps",
  "Tríceps",
  "Pernas",
  "Glúteos",
  "Panturrilha",
  "Core",
  "Cardio",
] as const;

export const EXERCISE_CATALOG: CatalogExercise[] = [
  // Peito
  { id: "supino-reto-barra", name: "Supino reto com barra", muscleGroup: "Peito", aliases: ["supino", "supino reto", "supino barra", "bench press"] },
  { id: "supino-reto-halter", name: "Supino reto com halteres", muscleGroup: "Peito", aliases: ["supino halter", "supino reto halter", "dumbbell bench press"] },
  { id: "supino-inclinado-barra", name: "Supino inclinado com barra", muscleGroup: "Peito", aliases: ["supino inclinado", "inclinado barra", "incline bench"] },
  { id: "supino-inclinado-halter", name: "Supino inclinado com halteres", muscleGroup: "Peito", aliases: ["inclinado halter", "supino inclinado halter", "incline dumbbell"] },
  { id: "supino-declinado", name: "Supino declinado", muscleGroup: "Peito", aliases: ["declinado", "supino declinado barra"] },
  { id: "supino-maquina", name: "Supino na máquina", muscleGroup: "Peito", aliases: ["supino articulado", "chest press", "supino maquina"] },
  { id: "crucifixo-halter", name: "Crucifixo com halteres", muscleGroup: "Peito", aliases: ["crucifixo", "crucifixo reto", "fly"] },
  { id: "crucifixo-maquina", name: "Voador / Peck Deck", muscleGroup: "Peito", aliases: ["voador", "peck deck", "pec deck", "crucifixo maquina"] },
  { id: "crossover-polia", name: "Crossover na polia", muscleGroup: "Peito", aliases: ["crossover", "cabo peito", "cross over", "crucifixo cabo"] },
  { id: "flexao-bracos", name: "Flexão de braços", muscleGroup: "Peito", aliases: ["flexao", "flexao de braco", "push up", "apoio"] },

  // Costas
  { id: "levantamento-terra", name: "Levantamento terra", muscleGroup: "Costas", aliases: ["terra", "deadlift", "terra convencional", "levantamento terra convencional", "barra terra"] },
  { id: "levantamento-terra-sumo", name: "Levantamento terra sumô", muscleGroup: "Costas", aliases: ["terra sumo", "sumo deadlift"] },
  { id: "puxada-frontal", name: "Puxada frontal", muscleGroup: "Costas", aliases: ["puxada alta", "puxada aberta", "puxador frente", "lat pulldown", "puxada"] },
  { id: "puxada-triangulo", name: "Puxada com triângulo", muscleGroup: "Costas", aliases: ["puxada neutra", "puxada fechada", "triangulo"] },
  { id: "puxada-supinada", name: "Puxada supinada", muscleGroup: "Costas", aliases: ["puxada invertida", "puxador supinado"] },
  { id: "pulldown-barra-reta", name: "Pulldown com barra reta", muscleGroup: "Costas", aliases: ["pulldown", "pulldown barra", "pulldown corda", "pull down"] },
  { id: "barra-fixa", name: "Barra fixa", muscleGroup: "Costas", aliases: ["pull up", "barra pronada", "barra fixa pronada"] },
  { id: "barra-graviton", name: "Barra fixa no graviton", muscleGroup: "Costas", aliases: ["graviton", "barra assistida"] },
  { id: "remada-curvada-barra", name: "Remada curvada com barra", muscleGroup: "Costas", aliases: ["remada curvada", "remada barra", "barbell row"] },
  { id: "remada-baixa-triangulo", name: "Remada baixa na polia", muscleGroup: "Costas", aliases: ["remada baixa", "remada sentada", "remada polia", "remada triangulo", "seated row"] },
  { id: "remada-unilateral-halter", name: "Remada unilateral (serrote)", muscleGroup: "Costas", aliases: ["serrote", "remada serrote", "remada unilateral", "remada halter"] },
  { id: "remada-cavalinho", name: "Remada cavalinho (barra T)", muscleGroup: "Costas", aliases: ["cavalinho", "remada t", "t-bar row"] },
  { id: "remada-maquina", name: "Remada articulada na máquina", muscleGroup: "Costas", aliases: ["remada maquina", "remada articulada", "remada apoiada"] },
  { id: "pullover-halter", name: "Pullover com halter", muscleGroup: "Costas", aliases: ["pullover", "pull over"] },

  // Ombros
  { id: "desenvolvimento-halter", name: "Desenvolvimento com halteres", muscleGroup: "Ombros", aliases: ["desenvolvimento", "desenvolvimento halter", "ombro halter", "shoulder press"] },
  { id: "desenvolvimento-barra", name: "Desenvolvimento com barra", muscleGroup: "Ombros", aliases: ["militar", "desenvolvimento militar", "overhead press", "ohp"] },
  { id: "desenvolvimento-arnold", name: "Desenvolvimento Arnold", muscleGroup: "Ombros", aliases: ["arnold press", "arnold"] },
  { id: "desenvolvimento-maquina", name: "Desenvolvimento na máquina", muscleGroup: "Ombros", aliases: ["desenvolvimento maquina", "desenvolvimento articulado"] },
  { id: "elevacao-lateral-halter", name: "Elevação lateral com halteres", muscleGroup: "Ombros", aliases: ["elevacao lateral", "lateral halter", "lateral ombro", "lateral raise"] },
  { id: "elevacao-lateral-polia", name: "Elevação lateral na polia", muscleGroup: "Ombros", aliases: ["lateral polia", "lateral cabo", "elevacao lateral cabo"] },
  { id: "elevacao-frontal", name: "Elevação frontal", muscleGroup: "Ombros", aliases: ["frontal halter", "elevacao frontal halter", "front raise"] },
  { id: "face-pull", name: "Face Pull", muscleGroup: "Ombros", aliases: ["facepull", "puxada rosto", "corda rosto"] },
  { id: "crucifixo-inverso-maquina", name: "Crucifixo inverso na máquina", muscleGroup: "Ombros", aliases: ["voador inverso", "crucifixo invertido", "posterior ombro maquina", "reverse peck deck"] },
  { id: "crucifixo-inverso-halter", name: "Crucifixo inverso com halteres", muscleGroup: "Ombros", aliases: ["elevacao posterior", "posterior halter", "crucifixo inverso"] },
  { id: "encolhimento-trapezio", name: "Encolhimento de ombros", muscleGroup: "Ombros", aliases: ["encolhimento", "trapezio", "shrug"] },

  // Bíceps
  { id: "rosca-direta-barra", name: "Rosca direta com barra", muscleGroup: "Bíceps", aliases: ["rosca direta", "rosca barra", "rosca w", "rosca barra w", "biceps barra"] },
  { id: "rosca-alternada-halter", name: "Rosca alternada com halteres", muscleGroup: "Bíceps", aliases: ["rosca alternada", "rosca halter", "rosca com halteres"] },
  { id: "rosca-martelo", name: "Rosca martelo", muscleGroup: "Bíceps", aliases: ["martelo", "rosca neutra", "hammer curl"] },
  { id: "rosca-scott", name: "Rosca Scott", muscleGroup: "Bíceps", aliases: ["scott", "banco scott", "preacher curl"] },
  { id: "rosca-inclinada", name: "Rosca inclinada com halteres", muscleGroup: "Bíceps", aliases: ["rosca inclinada", "rosca banco 45"] },
  { id: "rosca-polia", name: "Rosca direta na polia", muscleGroup: "Bíceps", aliases: ["rosca cabo", "rosca polia", "rosca baixa"] },
  { id: "rosca-concentrada", name: "Rosca concentrada", muscleGroup: "Bíceps", aliases: ["concentrada", "biceps concentrado"] },

  // Tríceps
  { id: "triceps-corda", name: "Tríceps corda na polia", muscleGroup: "Tríceps", aliases: ["triceps corda", "corda polia", "triceps polia corda"] },
  { id: "triceps-barra-reta", name: "Tríceps na polia com barra", muscleGroup: "Tríceps", aliases: ["triceps barra", "triceps polia", "triceps pushdown", "triceps barra reta", "triceps barra v"] },
  { id: "triceps-testa", name: "Tríceps testa", muscleGroup: "Tríceps", aliases: ["testa", "triceps testa barra", "skull crusher"] },
  { id: "triceps-frances", name: "Tríceps francês", muscleGroup: "Tríceps", aliases: ["frances", "triceps frances halter", "triceps frances polia"] },
  { id: "triceps-mergulho", name: "Mergulho nas paralelas / banco", muscleGroup: "Tríceps", aliases: ["paralela", "mergulho", "triceps banco", "dips"] },
  { id: "triceps-coice", name: "Tríceps coice", muscleGroup: "Tríceps", aliases: ["coice", "kickback"] },

  // Pernas (Quadríceps + Posterior)
  { id: "agachamento-livre", name: "Agachamento livre com barra", muscleGroup: "Pernas", aliases: ["agachamento", "agachamento livre", "agacho", "squat", "back squat"] },
  { id: "agachamento-smith", name: "Agachamento no Smith", muscleGroup: "Pernas", aliases: ["smith", "agachamento smith", "agacho smith"] },
  { id: "agachamento-bulgaro", name: "Agachamento búlgaro", muscleGroup: "Pernas", aliases: ["bulgaro", "agacho bulgaro", "split squat"] },
  { id: "agachamento-hack", name: "Hack Squat", muscleGroup: "Pernas", aliases: ["hack", "agachamento hack", "maquina hack"] },
  { id: "agachamento-goblet", name: "Agachamento Goblet", muscleGroup: "Pernas", aliases: ["goblet", "goblet squat", "agachamento taca"] },
  { id: "agachamento-sumo", name: "Agachamento sumô", muscleGroup: "Pernas", aliases: ["sumo", "agacho sumo"] },
  { id: "leg-press-45", name: "Leg Press 45°", muscleGroup: "Pernas", aliases: ["leg press", "leg 45", "leg", "legpress"] },
  { id: "cadeira-extensora", name: "Cadeira extensora", muscleGroup: "Pernas", aliases: ["extensora", "banco extensor", "quadriceps maquina"] },
  { id: "afundo-passada", name: "Afundo / Passada", muscleGroup: "Pernas", aliases: ["afundo", "passada", "avanço", "avanco", "lunge"] },
  { id: "mesa-flexora", name: "Mesa flexora", muscleGroup: "Pernas", aliases: ["flexora deitada", "flexora mesa", "posterior deitado"] },
  { id: "cadeira-flexora", name: "Cadeira flexora", muscleGroup: "Pernas", aliases: ["flexora sentada", "flexora", "banco flexor"] },
  { id: "flexora-unilateral", name: "Flexora em pé unilateral", muscleGroup: "Pernas", aliases: ["flexora em pe", "flexao de joelho em pe"] },
  { id: "stiff", name: "Stiff com barra / halteres", muscleGroup: "Pernas", aliases: ["stiff", "stiff barra", "stiff halter", "rdl", "terra romeno", "levantamento terra romeno"] },
  { id: "cadeira-adutora", name: "Cadeira adutora", muscleGroup: "Pernas", aliases: ["adutora", "aducao"] },

  // Glúteos
  { id: "elevacao-pelvica", name: "Elevação pélvica", muscleGroup: "Glúteos", aliases: ["hip thrust", "pelvica", "elevacao pelvica barra", "ponte gluteo"] },
  { id: "cadeira-abdutora", name: "Cadeira abdutora", muscleGroup: "Glúteos", aliases: ["abdutora", "abducao", "gluteo maquina"] },
  { id: "gluteo-polia", name: "Coice de glúteo na polia", muscleGroup: "Glúteos", aliases: ["gluteo cabo", "gluteo polia", "coice gluteo", "extensao quadril cabo"] },
  { id: "abducao-polia", name: "Abdução de quadril na polia", muscleGroup: "Glúteos", aliases: ["abducao cabo", "abducao polia"] },
  { id: "step-up", name: "Subida no banco (Step-up)", muscleGroup: "Glúteos", aliases: ["step up", "subida banco", "subida caixa"] },

  // Panturrilha
  { id: "panturrilha-em-pe", name: "Panturrilha em pé", muscleGroup: "Panturrilha", aliases: ["panturrilha", "gemeos em pe", "calf raise"] },
  { id: "panturrilha-sentado", name: "Panturrilha sentado (Gêmeos)", muscleGroup: "Panturrilha", aliases: ["soleo", "panturrilha sentada", "gemeos sentado"] },
  { id: "panturrilha-leg-press", name: "Panturrilha no Leg Press", muscleGroup: "Panturrilha", aliases: ["panturrilha leg", "gemeos leg"] },

  // Core
  { id: "prancha-abdominal", name: "Prancha abdominal", muscleGroup: "Core", aliases: ["prancha", "prancha isometrica", "plank"] },
  { id: "abdominal-infra", name: "Abdominal infra / elevação de pernas", muscleGroup: "Core", aliases: ["infra", "elevacao de pernas", "abdominal barra"] },
  { id: "abdominal-crunch", name: "Abdominal supra (Crunch)", muscleGroup: "Core", aliases: ["abdominal", "crunch", "supra"] },
  { id: "abdominal-polia", name: "Abdominal na polia (Corda)", muscleGroup: "Core", aliases: ["abdominal cabo", "abdominal polia", "cable crunch"] },
  { id: "roda-abdominal", name: "Roda abdominal", muscleGroup: "Core", aliases: ["ab wheel", "rodinha"] },

  // Cardio
  { id: "esteira", name: "Esteira (caminhada / corrida)", muscleGroup: "Cardio", aliases: ["corrida", "caminhada", "esteira", "cardio"] },
  { id: "bicicleta-ergometrica", name: "Bicicleta ergométrica", muscleGroup: "Cardio", aliases: ["bike", "bicicleta", "spinning"] },
  { id: "eliptico", name: "Elíptico / Transport", muscleGroup: "Cardio", aliases: ["eliptico", "transport"] },
  { id: "escada", name: "Escada ergométrica", muscleGroup: "Cardio", aliases: ["escada", "stairmaster"] },
  { id: "remo-ergometrico", name: "Remo ergométrico", muscleGroup: "Cardio", aliases: ["remo indoor", "remo cardio"] },
];

const BY_ID = new Map<string, CatalogExercise>(
  EXERCISE_CATALOG.map((item) => [item.id, item]),
);

export function normalizeTextKey(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const BY_ALIAS = new Map<string, CatalogExercise>();
for (const item of EXERCISE_CATALOG) {
  BY_ALIAS.set(normalizeTextKey(item.name), item);
  for (const alias of item.aliases) {
    const key = normalizeTextKey(alias);
    if (key && !BY_ALIAS.has(key)) {
      BY_ALIAS.set(key, item);
    }
  }
}

export function findCatalogExercise(
  name: string,
  catalogId?: string | null,
): CatalogExercise | null {
  if (catalogId) {
    const direct = BY_ID.get(catalogId.trim());
    if (direct) return direct;
  }
  const normalized = normalizeTextKey(name);
  if (!normalized) return null;
  const exact = BY_ALIAS.get(normalized);
  if (exact) return exact;
  return null;
}

export function searchExerciseCatalog(
  query: string,
  limit = 10,
  muscleFilter?: string | null,
): CatalogExercise[] {
  const normalizedQuery = normalizeTextKey(query);
  const tokens = normalizedQuery ? normalizedQuery.split(" ").filter(Boolean) : [];
  const pool =
    muscleFilter && muscleFilter !== "Todos"
      ? EXERCISE_CATALOG.filter((ex) => ex.muscleGroup === muscleFilter)
      : EXERCISE_CATALOG;

  if (tokens.length === 0) {
    return pool.slice(0, limit);
  }

  const scored: { item: CatalogExercise; score: number }[] = [];
  for (const item of pool) {
    const nameNorm = normalizeTextKey(item.name);
    const aliasNorms = item.aliases.map(normalizeTextKey);
    const haystack = [nameNorm, ...aliasNorms].join(" ");
    const allMatch = tokens.every((tok) => haystack.includes(tok));
    if (!allMatch) continue;

    let score = 0;
    if (nameNorm === normalizedQuery) score += 100;
    else if (aliasNorms.includes(normalizedQuery)) score += 90;
    else if (nameNorm.startsWith(normalizedQuery)) score += 70;
    else if (aliasNorms.some((a) => a.startsWith(normalizedQuery))) score += 60;
    else if (nameNorm.includes(normalizedQuery)) score += 40;
    else score += 20;

    scored.push({ item, score });
  }

  scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name, "pt-BR"));
  return scored.slice(0, limit).map((entry) => entry.item);
}

export interface ExerciseIdentity {
  key: string;
  name: string;
  muscleGroup: string;
  catalogId?: string;
  isStandardized: boolean;
}

// Resolve identidade canônica: sinônimos do catálogo (ex.: "terra" e "Levantamento terra")
// compartilham a mesma chave; exercícios personalizados usam slug normalizado.
export function resolveExerciseIdentity(
  name: string,
  catalogId?: string | null,
  muscleGroup?: string | null,
): ExerciseIdentity {
  const matched = findCatalogExercise(name, catalogId);
  if (matched) {
    return {
      key: matched.id,
      name: matched.name,
      muscleGroup: matched.muscleGroup,
      catalogId: matched.id,
      isStandardized: true,
    };
  }
  const cleanName = name.trim() || "Exercício";
  const slug = normalizeTextKey(cleanName).replace(/\s+/g, "-") || "exercicio";
  return {
    key: `custom:${slug}`,
    name: cleanName,
    muscleGroup: muscleGroup?.trim() || "Geral",
    isStandardized: false,
  };
}
