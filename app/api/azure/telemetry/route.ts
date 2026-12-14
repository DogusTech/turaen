import { workload } from "@/lib/server/azure/workloads"
export const runtime = "nodejs"
export const POST = (request: Request) => workload(request, "telemetry")
