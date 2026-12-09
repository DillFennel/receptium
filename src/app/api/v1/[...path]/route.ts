import { handleApi } from "../../../../server/api.ts";
import { getServices } from "../../../../server/services.ts";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const handler = (request: Request) => handleApi(request, getServices());
export { handler as GET, handler as POST, handler as PUT, handler as DELETE };
