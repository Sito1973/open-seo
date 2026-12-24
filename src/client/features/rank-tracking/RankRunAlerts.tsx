import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription } from "@/client/components/ui/alert";
import type { useRankRunPolling } from "./useRankRunPolling";

/** What went wrong in the latest check, if anything did. */
export function RankRunAlerts({
  run,
}: {
  run: ReturnType<typeof useRankRunPolling>;
}) {
  if (!run) return null;

  return (
    <>
      {run.maybeStale && (
        <Alert variant="warning">
          <AlertTriangle />
          <AlertDescription className="text-foreground">
            This run may be unresponsive and will be cleaned up automatically.
          </AlertDescription>
        </Alert>
      )}

      {run.status === "failed" && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertDescription className="text-foreground">
            <p>
              <span className="font-medium">Last check failed.</span>{" "}
              {run.errorMessage}
            </p>
          </AlertDescription>
        </Alert>
      )}

      {/* The keywords whose results Google did not return. */}
      {run.status === "completed" && run.errorMessage && (
        <Alert variant="warning">
          <AlertTriangle />
          <AlertDescription className="text-foreground">
            {run.errorMessage}
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
