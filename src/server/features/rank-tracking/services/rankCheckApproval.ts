import { getBrightDataSerp } from "@/server/lib/brightDataSerp";
import { AppError } from "@/server/lib/errors";

/** Why a check above its caller's maxCostCredits does not start. */
export async function rankCheckCostApprovalError(
  costCredits: number,
  maxCostCredits: number,
) {
  return new AppError(
    "VALIDATION_ERROR",
    (await getBrightDataSerp())
      ? `This rank check needs a maxCostCredits of at least ${costCredits}, above the ${maxCostCredits} passed. Nothing is billed here, but it sends Bright Data requests from this server's monthly budget: call estimate_rank_tracker_cost again for how many, then retry with its costCredits.`
      : `The current rank check costs ${costCredits} credits, above the approved maximum of ${maxCostCredits}. Call estimate_rank_tracker_cost again and ask the user to approve the updated amount.`,
  );
}
