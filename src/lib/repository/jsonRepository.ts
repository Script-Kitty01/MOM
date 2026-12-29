import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { RulebookState } from "@/lib/rulebook";
import type { RulebookRepository } from "./types";

export const DEFAULT_STATE_FILE = path.join(process.cwd(), "data", "state.json");

export function createJsonRepository(
  filePath: string = process.env.MOM_STATE_FILE || DEFAULT_STATE_FILE,
): RulebookRepository {
  return {
    async load(): Promise<RulebookState | null> {
      try {
        const raw = await readFile(filePath, "utf8");
        return JSON.parse(raw) as RulebookState;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "ENOENT") {
          return null;
        }
        throw err;
      }
    },

    async save(state: RulebookState): Promise<void> {
      const dir = path.dirname(filePath);
      await mkdir(dir, { recursive: true });
      const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(tmpPath, JSON.stringify(state, null, 2), "utf8");
      await rename(tmpPath, filePath);
    },
  };
}
