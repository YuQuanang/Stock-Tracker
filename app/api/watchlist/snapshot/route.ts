import { type NextRequest, NextResponse } from "next/server";
import { toErrorResponse } from "@/lib/api-error";
import { requireSession } from "@/lib/auth/guard";
import { getWatchlistPageSnapshot } from "@/lib/services/watchlist";

export async function GET(request: NextRequest) {
  const denied = requireSession(request);
  if (denied) {
    return denied;
  }

  try {
    const cacheOnly = request.nextUrl.searchParams.get("cacheOnly") === "true";
    const snapshot = await getWatchlistPageSnapshot({ cacheOnly });
    return NextResponse.json(snapshot, {
      headers: { "Cache-Control": "no-store, private" },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
