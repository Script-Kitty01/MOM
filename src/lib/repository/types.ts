import type { RulebookState } from "@/lib/rulebook";

export interface RulebookRepository {
  load(): Promise<RulebookState | null>;
  save(state: RulebookState): Promise<void>;
}
