import { AlertCircle } from "lucide-react";

export function FirebaseSetupBanner() {
  return (
    <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">Firebase Web Configuration Needed</p>
          <p className="mt-1 text-amber-800">
            Copy <code className="px-1 py-0.5 bg-amber-100 rounded">frontend/.env.example</code> to{" "}
            <code className="px-1 py-0.5 bg-amber-100 rounded">frontend/.env</code> and add your
            Firebase Web App credentials to enable live sign-in.
          </p>
        </div>
      </div>
    </div>
  );
}
