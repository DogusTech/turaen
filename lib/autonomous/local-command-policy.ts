export function allowsLocalCommand(tool: string, command: unknown) {
  if (typeof command !== "string" || command.trim() !== command) return false
  if (tool === "run_command") return ["git status", "git diff --stat"].includes(command)
  if (tool !== "run_tests") return false
  return command === "npm test" || command === "node --test" ||
    /^node --test (?:[a-z0-9_][\w.-]*\/)*[a-z0-9_][\w.-]*\.(?:cjs|mjs|js)$/i.test(command)
}
