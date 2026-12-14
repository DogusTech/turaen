
import { VerificationStatus, buildVerificationSummary } from "@/lib/verification-summary";

export default function VerificationStatusCard({ status, message }: { status: VerificationStatus; message: string }) {
  return (
    <div className="bg-white border border-gray-200 rounded-lg p-4 shadow-sm">
      <div className="flex justify-between items-start mb-2">
        <h3 className="text-sm font-medium text-gray-900">Verification Status</h3>
        <span className={`px-2 py-1 text-xs rounded-full ${
          status === "passed" ? "bg-green-100 text-green-800" :
          status === "failed" ? "bg-red-100 text-red-800" :
          "bg-yellow-100 text-yellow-800"
        }`}>
          {status}
        </span>
      </div>
      <p className="text-sm text-gray-600">{message}</p>
    </div>
  );
}
