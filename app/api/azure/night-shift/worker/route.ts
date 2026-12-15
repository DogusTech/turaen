import { nightJobs } from "@/lib/server/azure/night-jobs"
export const runtime = "nodejs"
export const maxDuration = 120
export const POST = (request: Request) => nightJobs(request, true)
