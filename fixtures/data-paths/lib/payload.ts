import config from "@/payload.config";
import { getPayload } from "payload";

// No data calls of its own: a helper of a helper that is not reported.
export const payload = () => getPayload({ config });
