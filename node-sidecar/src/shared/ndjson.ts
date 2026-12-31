import readline from "node:readline";

export function writeNdjson(payload: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

export function writeStderrLog(
  service: string,
  level: "INFO" | "WARN" | "ERROR",
  message: string,
): void {
  process.stderr.write(`[${service}] [${level}] ${message}\n`);
}

export function parseNdjsonLine<T = Record<string, unknown>>(
  line: string,
): { ok: true; value: T } | { ok: false; error: string } {
  const trimmed = line.trim();
  if (!trimmed) {
    return { ok: false, error: "empty_line" };
  }
  try {
    const parsed = JSON.parse(trimmed) as T;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ok: false, error: "not_an_object" };
    }
    return { ok: true, value: parsed };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function startNdjsonReader(
  onCommand: (cmd: Record<string, unknown>) => Promise<void> | void,
  onInvalidLine: (raw: string, error: string) => void,
  onClose?: () => void,
): readline.Interface {
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  rl.on("line", (line) => {
    const parsed = parseNdjsonLine(line);
    if (!parsed.ok) {
      if (parsed.error !== "empty_line") {
        onInvalidLine(line, parsed.error);
      }
      return;
    }
    Promise.resolve(onCommand(parsed.value)).catch((err) => {
      onInvalidLine(line, err instanceof Error ? err.message : String(err));
    });
  });

  if (onClose) {
    rl.on("close", onClose);
  }

  return rl;
}
