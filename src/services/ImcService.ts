import {
  ALTURA_MAXIMA_METROS,
  PESO_MAXIMO_KG,
} from "@/domain/constants";
import type { ImcResult } from "@/domain/types";

// Normaliza números digitados no padrão brasileiro (vírgula ou ponto)
export function parseBrNumber(raw: string | number | null | undefined): number {
  if (typeof raw === "number") return raw;
  if (typeof raw !== "string") return Number.NaN;
  const normalized = raw.trim().replace(",", ".");
  if (!normalized) return Number.NaN;
  return Number(normalized);
}

// Classificação oficial de 8 faixas da OMS
export function calculateImc(heightCm: number, weightKg: number): ImcResult {
  if (
    !Number.isFinite(heightCm) ||
    !Number.isFinite(weightKg) ||
    heightCm <= 0 ||
    weightKg <= 0
  ) {
    return {
      bmi: 0,
      formatted: "0.00",
      category: "Não informado",
      guidance: "Por favor, insira valores válidos para peso e altura.",
      isExtremeLow: false,
      isExtremeHigh: false,
    };
  }

  const alturaMetros = heightCm / 100;
  if (alturaMetros > ALTURA_MAXIMA_METROS || weightKg > PESO_MAXIMO_KG) {
    return {
      bmi: 0,
      formatted: "0.00",
      category: "Fora da faixa",
      guidance: "Por favor, insira valores válidos para peso e altura.",
      isExtremeLow: false,
      isExtremeHigh: false,
    };
  }

  const imc = weightKg / (alturaMetros * alturaMetros);
  const bmi = Number(imc.toFixed(2));
  const formatted = imc.toFixed(2).replace(".", ",");

  let category: string;
  let guidance: string;

  if (imc < 16.0) {
    category = "Magreza grave";
    guidance =
      "IMC muito baixo: priorize avaliação médica/nutricional e treinos leves focados em força e ganho gradual de massa.";
  } else if (imc < 17.0) {
    category = "Magreza moderada";
    guidance =
      "Priorize progressão de carga com foco em ganho de massa magra, boa recuperação e acompanhamento nutricional.";
  } else if (imc < 18.5) {
    category = "Magreza leve";
    guidance =
      "Boa oportunidade para investir em hipertrofia e força com alimentação adequada em proteínas e calorias.";
  } else if (imc < 25.0) {
    category = "Peso normal";
    guidance =
      "Ótima base corporal para evoluir força, hipertrofia ou condicionamento com equilíbrio.";
  } else if (imc < 30.0) {
    category = "Sobrepeso";
    guidance =
      "Combine musculação estruturada com boa densidade de treino para recomposição corporal.";
  } else if (imc < 35.0) {
    category = "Obesidade grau I";
    guidance =
      "Priorize constância semanal, fortalecimento muscular e evolução progressiva de intensidade com baixo impacto.";
  } else if (imc < 40.0) {
    category = "Obesidade grau II (severa)";
    guidance =
      "Priorize exercícios seguros para as articulações, sem saltos de alto impacto, e conte com liberação médica.";
  } else {
    category = "Obesidade grau III (mórbida)";
    guidance =
      "Recomendamos avaliação médica prévia e foco em movimentos controlados de baixo impacto com acompanhamento profissional.";
  }

  return {
    bmi,
    formatted,
    category,
    guidance,
    isExtremeLow: imc < 18.5,
    isExtremeHigh: imc >= 35.0,
  };
}
