import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { toErrorResponse } from "@/lib/api-error";
import { getWidgetPortfolioSnapshot } from "@/lib/services/widget";

/**
 * Lightweight read-only endpoint backing the Android Home Screen Portfolio
 * Widget (`GET /api/widget/portfolio?portfolioId=all|<uuid>`).
 *
 * Authorized in `proxy.ts` by either an active session cookie OR a scoped
 * `Authorization: Bearer <widget_token>` header (`scope = "widget:read"`).
 */
export async function GET(request: NextRequest) {
  try {
    const portfolioId = request.nextUrl.searchParams.get("portfolioId");
    const cacheOnly = request.nextUrl.searchParams.get("cacheOnly") === "1";

    const payload = await getWidgetPortfolioSnapshot({
      portfolioId,
      cacheOnly,
    });

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "no-store, private",
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
