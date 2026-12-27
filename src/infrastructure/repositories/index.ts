import type { SystemCapabilities } from "@/domain/types";
import { ConfigurationException } from "@/exceptions/RepUpException";
import type { IRepUpRepository } from "@/infrastructure/repositories/IRepUpRepository";
import { LocalFileRepository } from "@/infrastructure/repositories/LocalFileRepository";
import { SupabaseRepository } from "@/infrastructure/repositories/SupabaseRepository";
import { getGeminiConfig } from "@/services/GeminiPlanService";

let cachedRepository: IRepUpRepository | null = null;

export function getRepository(): IRepUpRepository {
  if (cachedRepository) return cachedRepository;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const supabaseAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "";
  const supabaseService = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";

  if (supabaseUrl) {
    if (!supabaseService || !supabaseAnon) {
      throw new ConfigurationException(
        "Configuração incompleta do Supabase: informe NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY.",
      );
    }
    cachedRepository = new SupabaseRepository(
      supabaseUrl,
      supabaseAnon,
      supabaseService,
    );
    return cachedRepository;
  }

  if (
    process.env.NODE_ENV === "production" &&
    process.env.ALLOW_LOCAL_STORE !== "true"
  ) {
    throw new ConfigurationException(
      "Banco de dados não configurado em produção. Configure as variáveis do Supabase (ou ALLOW_LOCAL_STORE=true para testes locais).",
    );
  }

  cachedRepository = new LocalFileRepository({
    seedDemoUsers: process.env.NODE_ENV !== "production",
  });
  return cachedRepository;
}

export function getSystemCapabilities(): SystemCapabilities {
  const repo = getRepository();
  const gemini = getGeminiConfig();
  return {
    storageMode: repo.mode,
    aiMode: gemini.configured ? "gemini" : "fallback",
    geminiModel: gemini.model,
  };
}
