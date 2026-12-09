export class ToolError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ToolError";
  }
}

export function publicError(error: unknown): string {
  if (error instanceof ToolError) return error.message;
  if (error instanceof Error) {
    return `Le service d’IA a refusé ou interrompu la demande : ${error.message}`;
  }
  return "Une erreur inattendue est survenue pendant le traitement.";
}
