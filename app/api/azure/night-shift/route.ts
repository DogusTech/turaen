import { nightJobs } from "@/lib/server/azure/night-jobs"
export const runtime = "nodejs"
export const GET = (request: Request) => nightJobs(request)
export const POST = (request: Request) => nightJobs(request)
