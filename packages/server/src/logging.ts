/** Compatible with a Pino child logger. Bind the session identity in the host. */
export interface DesktopLogger {
  info(fields: Record<string, unknown>, message: string): void;
}
/** Pass a structured logger for command events. Content logging is off by default because screenshots and commands may contain secrets. */
export interface LoggingOptions {
  logger?: DesktopLogger;
  /** Include prompts, screenshots, act arguments and receipts. Sensitive. */
  logContent?: boolean;
}
export function commandLog(options: LoggingOptions, commandId: number) {
  const { logger, logContent } = options;
  return (
    message: string,
    fields: Record<string, unknown> = {},
    content?: Record<string, unknown>,
  ) => {
    try {
      logger?.info(
        { commandId, ...fields, ...(logContent ? content : undefined) },
        message,
      );
    } catch {
      // A broken sink must never change whether an input is sent.
    }
  };
}
