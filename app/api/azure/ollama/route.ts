import { workload } from "@/lib/server/azure/workloads"
export const runtime = "nodejs"
export const maxDuration = 60
export const POST = (request: Request) => workload(request, "ollama")
